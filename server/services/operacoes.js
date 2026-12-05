import { all, get, run, transacao, hojeISO } from "../db.js";
import { erro400, erro404, erro409 } from "../erros.js";
import { proximoNumero } from "./numeracao.js";
import { alocarFEFO, registarMovimento, stockPorLote } from "./stock.js";

/* ------------------------------- COMPRAS ------------------------------- */

export function listarCompras(empresaId, filialId, { estado = null } = {}) {
  const filtros = ["c.empresa_id = ?"];
  const params = [empresaId];
  if (filialId) { filtros.push("c.filial_id = ?"); params.push(filialId); }
  if (estado) { filtros.push("c.estado = ?"); params.push(estado); }
  return all(
    `SELECT c.*, f.nome AS fornecedor_nome, fl.nome AS filial_nome, u.nome AS utilizador_nome
       FROM compras c
       JOIN fornecedores f ON f.id = c.fornecedor_id
       LEFT JOIN filiais fl ON fl.id = c.filial_id
       LEFT JOIN utilizadores u ON u.id = c.utilizador_id
      WHERE ${filtros.join(" AND ")}
      ORDER BY c.criado_em DESC LIMIT 200`,
    params,
  );
}

export function obterCompra(empresaId, compraId) {
  const compra = get(`SELECT * FROM compras WHERE id = ? AND empresa_id = ?`, [compraId, empresaId]);
  if (!compra) throw erro404("Compra nao encontrada.");
  compra.itens = all(
    `SELECT i.*, m.nome AS medicamento_nome FROM itens_compra i
       JOIN medicamentos m ON m.id = i.medicamento_id WHERE i.compra_id = ?`,
    [compraId],
  );
  return compra;
}

export function criarCompra({
  empresaId, filialId, utilizadorId, fornecedorId, documentoFornecedor = null,
  observacoes = null, itens = [], operacaoId = null,
}) {
  if (!fornecedorId) throw erro400("Selecione o fornecedor.");
  if (!Array.isArray(itens) || itens.length === 0) throw erro400("A compra tem de ter pelo menos um item.");
  const fornecedor = get(`SELECT id FROM fornecedores WHERE id = ? AND empresa_id = ?`, [fornecedorId, empresaId]);
  if (!fornecedor) throw erro400("Fornecedor invalido.");

  return transacao(() => {
    if (operacaoId) {
      const existente = get(`SELECT id FROM compras WHERE operacao_id = ?`, [operacaoId]);
      if (existente) return { ...obterCompra(empresaId, existente.id), duplicada: true };
    }
    let total = 0;
    const preparados = itens.map((item) => {
      const medicamento = get(
        `SELECT id, nome FROM medicamentos WHERE id = ? AND empresa_id = ? AND ativo = 1`,
        [item.medicamentoId, empresaId],
      );
      if (!medicamento) throw erro400("Medicamento inexistente ou inactivo na compra.");
      const quantidade = Number(item.quantidade);
      if (!Number.isInteger(quantidade) || quantidade <= 0) throw erro400("Quantidade invalida na compra.");
      const preco = Number(item.precoCentavos ?? 0);
      if (!Number.isInteger(preco) || preco < 0) throw erro400("Preco invalido na compra.");
      const dataValidade = item.dataValidade ? String(item.dataValidade).slice(0, 10) : null;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dataValidade ?? "")) {
        throw erro400(`Indique a data de validade do lote de "${medicamento.nome}".`);
      }
      const numeroLote = String(item.numeroLote ?? "").trim();
      if (!numeroLote) throw erro400(`Indique o numero de lote de "${medicamento.nome}".`);
      const subtotal = quantidade * preco;
      total += subtotal;
      return { ...item, medicamento, quantidade, preco, dataValidade, numeroLote, subtotal };
    });

    const compraId = crypto.randomUUID().replace(/-/g, "");
    const numero = proximoNumero(empresaId, filialId, "compra");
    run(
      `INSERT INTO compras (id, empresa_id, filial_id, fornecedor_id, numero, documento_fornecedor,
         estado, total_centavos, observacoes, utilizador_id, operacao_id)
       VALUES (?,?,?,?,?,?,'rascunho',?,?,?,?)`,
      [compraId, empresaId, filialId, fornecedorId, numero, documentoFornecedor, total,
       observacoes, utilizadorId, operacaoId],
    );
    for (const item of preparados) {
      run(
        `INSERT INTO itens_compra (compra_id, medicamento_id, numero_lote, data_validade, quantidade,
           preco_unitario_centavos, total_centavos) VALUES (?,?,?,?,?,?,?)`,
        [compraId, item.medicamento.id, item.numeroLote, item.dataValidade, item.quantidade, item.preco, item.subtotal],
      );
    }
    return { ...obterCompra(empresaId, compraId), duplicada: false };
  });
}

/** Recepcao da compra: cria lotes quando necessario e da entrada no stock. */
export function receberCompra({ empresaId, compraId, utilizadorId }) {
  return transacao(() => {
    const compra = get(`SELECT * FROM compras WHERE id = ? AND empresa_id = ?`, [compraId, empresaId]);
    if (!compra) throw erro404("Compra nao encontrada.");
    if (compra.estado !== "rascunho") throw erro409("Apenas compras em rascunho podem ser recebidas.");
    const itens = all(`SELECT * FROM itens_compra WHERE compra_id = ?`, [compraId]);
    if (itens.length === 0) throw erro409("A compra nao tem itens.");

    for (const item of itens) {
      let lote = get(
        `SELECT id FROM lotes WHERE empresa_id = ? AND medicamento_id = ? AND numero_lote = ? AND data_validade = ?`,
        [empresaId, item.medicamento_id, item.numero_lote, item.data_validade],
      );
      if (!lote) {
        const loteId = crypto.randomUUID().replace(/-/g, "");
        run(
          `INSERT INTO lotes (id, empresa_id, medicamento_id, numero_lote, data_validade, preco_compra_centavos)
           VALUES (?,?,?,?,?,?)`,
          [loteId, empresaId, item.medicamento_id, item.numero_lote, item.data_validade, item.preco_unitario_centavos],
        );
        lote = { id: loteId };
      }
      run(`UPDATE itens_compra SET lote_id = ? WHERE id = ?`, [lote.id, item.id]);
      registarMovimento({
        empresaId, filialId: compra.filial_id, medicamentoId: item.medicamento_id, loteId: lote.id,
        tipo: "entrada", quantidade: item.quantidade,
        motivo: `Recepcao da compra ${compra.numero}`, referenciaTipo: "compra",
        referenciaId: compra.id, utilizadorId,
      });
    }
    run(`UPDATE compras SET estado = 'recebida', recebida_em = ? WHERE id = ?`, [new Date().toISOString(), compraId]);
    return obterCompra(empresaId, compraId);
  });
}

export function anularCompra({ empresaId, compraId, utilizadorId, motivo }) {
  if (!motivo || String(motivo).trim().length < 5) throw erro400("Indique o motivo da anulacao.");
  return transacao(() => {
    const compra = get(`SELECT * FROM compras WHERE id = ? AND empresa_id = ?`, [compraId, empresaId]);
    if (!compra) throw erro404("Compra nao encontrada.");
    if (compra.estado === "anulada") throw erro409("Compra ja anulada.");
    if (compra.estado === "recebida") {
      const itens = all(`SELECT * FROM itens_compra WHERE compra_id = ?`, [compraId]);
      for (const item of itens) {
        const linhas = stockPorLote(empresaId, compra.filial_id, item.medicamento_id);
        const lote = linhas.find((l) => l.lote_id === item.lote_id);
        if (!lote || lote.quantidade < item.quantidade) {
          throw erro409(
            "Nao e possivel anular: parte do stock desta compra ja foi vendida ou transferida.",
            { medicamentoId: item.medicamento_id },
          );
        }
      }
      for (const item of itens) {
        registarMovimento({
          empresaId, filialId: compra.filial_id, medicamentoId: item.medicamento_id, loteId: item.lote_id,
          tipo: "saida", quantidade: -item.quantidade,
          motivo: `Anulacao da compra ${compra.numero}: ${motivo}`, referenciaTipo: "anulacao_compra",
          referenciaId: compra.id, utilizadorId,
        });
      }
    }
    run(
      `UPDATE compras SET estado = 'anulada', anulada_em = ?, anulada_por = ?, motivo_anulacao = ? WHERE id = ?`,
      [new Date().toISOString(), utilizadorId, motivo, compraId],
    );
    return obterCompra(empresaId, compraId);
  });
}

/* ----------------------------- TRANSFERENCIAS ----------------------------- */

export function transferirStock({ empresaId, filialOrigemId, filialDestinoId, utilizadorId, itens = [], motivo = null }) {
  if (!filialOrigemId || !filialDestinoId) throw erro400("Indique a filial de origem e de destino.");
  if (filialOrigemId === filialDestinoId) throw erro400("A filial de origem e de destino devem ser diferentes.");
  if (!Array.isArray(itens) || itens.length === 0) throw erro400("Indique os medicamentos a transferir.");
  const destino = get(`SELECT id FROM filiais WHERE id = ? AND empresa_id = ? AND ativo = 1`, [filialDestinoId, empresaId]);
  if (!destino) throw erro400("Filial de destino invalida.");

  return transacao(() => {
    const numero = proximoNumero(empresaId, filialDestinoId, "transferencia");
    const movimentos = [];
    for (const item of itens) {
      const medicamento = get(`SELECT nome FROM medicamentos WHERE id = ? AND empresa_id = ?`, [item.medicamentoId, empresaId]);
      if (!medicamento) throw erro400("Medicamento invalido na transferencia.");
      const quantidade = Number(item.quantidade);
      if (!Number.isInteger(quantidade) || quantidade <= 0) throw erro400("Quantidade invalida na transferencia.");
      const alocacoes = alocarFEFO({
        empresaId, filialId: filialOrigemId, medicamentoId: item.medicamentoId,
        quantidade, nome: medicamento.nome,
      });
      for (const alocacao of alocacoes) {
        registarMovimento({
          empresaId, filialId: filialOrigemId, medicamentoId: item.medicamentoId, loteId: alocacao.lote_id,
          tipo: "transferencia_saida", quantidade: -alocacao.quantidade,
          motivo: motivo ?? `Transferencia ${numero}`, referenciaTipo: "transferencia",
          referenciaId: numero, utilizadorId,
        });
        registarMovimento({
          empresaId, filialId: filialDestinoId, medicamentoId: item.medicamentoId, loteId: alocacao.lote_id,
          tipo: "transferencia_entrada", quantidade: alocacao.quantidade,
          motivo: motivo ?? `Transferencia ${numero}`, referenciaTipo: "transferencia",
          referenciaId: numero, utilizadorId,
        });
        movimentos.push({ medicamentoId: item.medicamentoId, lote: alocacao.numero_lote, quantidade: alocacao.quantidade });
      }
    }
    return { numero, movimentos };
  });
}

/* -------------------------------- INVENTARIO ------------------------------- */

export function ajustarInventario({ empresaId, filialId, utilizadorId, loteId, quantidadeContada, motivo }) {
  if (!motivo || String(motivo).trim().length < 5) throw erro400("Indique o motivo do ajuste de inventario.");
  const contada = Number(quantidadeContada);
  if (!Number.isInteger(contada) || contada < 0) throw erro400("Quantidade contada invalida.");

  return transacao(() => {
    const lote = get(`SELECT * FROM lotes WHERE id = ? AND empresa_id = ?`, [loteId, empresaId]);
    if (!lote) throw erro404("Lote nao encontrado.");
    const lancamentos = get(
      `SELECT COALESCE(SUM(quantidade),0) AS q FROM movimentos_stock WHERE lote_id = ? AND filial_id = ?`,
      [loteId, filialId],
    );
    const atual = Number(lancamentos?.q ?? 0);
    const delta = contada - atual;
    if (delta === 0) return { ajustado: false, quantidade: atual };
    registarMovimento({
      empresaId, filialId, medicamentoId: lote.medicamento_id, loteId,
      tipo: "ajuste", quantidade: delta, motivo, referenciaTipo: "inventario",
      referenciaId: loteId, utilizadorId,
    });
    return { ajustado: true, quantidade_anterior: atual, quantidade_nova: contada, delta };
  });
}

/* ---------------------------------- CAIXA --------------------------------- */

export function listarCaixas(empresaId, filialId) {
  return all(
    `SELECT cx.*, u.nome AS aberta_por_nome,
            (SELECT COALESCE(SUM(p.valor_centavos),0) FROM pagamentos p
               JOIN vendas v ON v.id = p.venda_id
              WHERE v.caixa_id = cx.id AND v.estado = 'concluida') AS total_recebido
       FROM caixas cx LEFT JOIN utilizadores u ON u.id = cx.aberta_por
      WHERE cx.empresa_id = ? ${filialId ? "AND cx.filial_id = ?" : ""}
      ORDER BY cx.aberta_em DESC NULLS LAST LIMIT 60`,
    filialId ? [empresaId, filialId] : [empresaId],
  );
}

export function abrirCaixa({ empresaId, filialId, utilizadorId, nome = "Caixa principal", saldoInicialCentavos = 0 }) {
  const aberta = get(`SELECT id FROM caixas WHERE empresa_id = ? AND filial_id = ? AND estado = 'aberta'`, [empresaId, filialId]);
  if (aberta) throw erro409("Ja existe uma caixa aberta nesta filial. Feche-a primeiro.");
  const id = crypto.randomUUID().replace(/-/g, "");
  run(
    `INSERT INTO caixas (id, empresa_id, filial_id, nome, estado, saldo_inicial_centavos, aberta_por, aberta_em)
     VALUES (?,?,?,?, 'aberta', ?, ?, ?)`,
    [id, empresaId, filialId, nome, Number(saldoInicialCentavos) || 0, utilizadorId, new Date().toISOString()],
  );
  return get(`SELECT * FROM caixas WHERE id = ?`, [id]);
}

export function fecharCaixa({ empresaId, caixaId, utilizadorId, saldoContadoCentavos = null, observacoes = null }) {
  return transacao(() => {
    const caixa = get(`SELECT * FROM caixas WHERE id = ? AND empresa_id = ?`, [caixaId, empresaId]);
    if (!caixa) throw erro404("Caixa nao encontrada.");
    if (caixa.estado !== "aberta") throw erro409("A caixa ja esta fechada.");
    const resumo = resumoCaixa(empresaId, caixaId);
    const saldoFinal = saldoContadoCentavos === null
      ? caixa.saldo_inicial_centavos + resumo.total_dinheiro_centavos
      : Number(saldoContadoCentavos);
    run(
      `UPDATE caixas SET estado = 'fechada', fechada_por = ?, fechada_em = ?, saldo_final_centavos = ?, observacoes = ?
        WHERE id = ?`,
      [utilizadorId, new Date().toISOString(), saldoFinal, observacoes, caixaId],
    );
    return { ...get(`SELECT * FROM caixas WHERE id = ?`, [caixaId]), resumo };
  });
}

export function resumoCaixa(empresaId, caixaId) {
  const porMetodo = all(
    `SELECT p.metodo, COALESCE(SUM(p.valor_centavos),0) AS total_centavos
       FROM pagamentos p JOIN vendas v ON v.id = p.venda_id
      WHERE v.caixa_id = ? AND v.empresa_id = ? AND v.estado = 'concluida'
      GROUP BY p.metodo`,
    [caixaId, empresaId],
  );
  const totais = get(
    `SELECT COUNT(*) AS vendas, COALESCE(SUM(total_centavos),0) AS total_centavos
       FROM vendas WHERE caixa_id = ? AND empresa_id = ? AND estado = 'concluida'`,
    [caixaId, empresaId],
  );
  const dinheiro = porMetodo.find((m) => m.metodo === "dinheiro")?.total_centavos ?? 0;
  return {
    por_metodo: porMetodo,
    vendas: Number(totais?.vendas ?? 0),
    total_centavos: Number(totais?.total_centavos ?? 0),
    total_dinheiro_centavos: Number(dinheiro),
  };
}

export const hoje = hojeISO;
