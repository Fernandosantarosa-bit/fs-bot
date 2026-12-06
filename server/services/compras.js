import { all, get, hojeISO, run, transacao } from "../db.js";
import { dataISO, decimal, erro400, erro403, erro404, erro409, inteiro, texto } from "../erros.js";
import { proximoNumero } from "./numeracao.js";
import { registarMovimento } from "./stock.js";
import { analisarPrecoVenda, obterConfiguracao } from "./precificacao.js";

/* ------------------------------------------------------------------------- */
/* Utilitarios                                                               */
/* ------------------------------------------------------------------------- */

const agora = () => new Date().toISOString();
const idNovo = () => crypto.randomUUID().replace(/-/g, "");

const ESTADOS_ORDEM_ABERTA = ["rascunho", "pendente", "parcial"];

export function configuracoesCompras(empresaId) {
  let config = get(`SELECT * FROM configuracoes_compras WHERE empresa_id = ?`, [empresaId]);
  if (!config) {
    run(
      `INSERT INTO configuracoes_compras (empresa_id, limite_aprovacao_centavos, metodo_custo, actualizado_em)
       VALUES (?, 0, 'medio', ?)`,
      [empresaId, agora()],
    );
    config = get(`SELECT * FROM configuracoes_compras WHERE empresa_id = ?`, [empresaId]);
  }
  return config;
}

export function guardarConfiguracoes({ empresaId, limiteAprovacaoCentavos, metodoCusto }) {
  configuracoesCompras(empresaId);
  const limite = inteiro(limiteAprovacaoCentavos ?? 0, "limiteAprovacaoCentavos", { minimo: 0 });
  const metodo = String(metodoCusto ?? "medio");
  if (!["medio", "ultimo"].includes(metodo)) throw erro400("Metodo de custo invalido (medio | ultimo).");
  run(
    `UPDATE configuracoes_compras SET limite_aprovacao_centavos = ?, metodo_custo = ?, actualizado_em = ?
      WHERE empresa_id = ?`,
    [limite, metodo, agora(), empresaId],
  );
  return configuracoesCompras(empresaId);
}

function registarEvento({ empresaId, entidade, entidadeId, acao, estadoAnterior = null, estadoNovo = null, detalhe = null, utilizadorId = null }) {
  const utilizador = utilizadorId ? get(`SELECT nome FROM utilizadores WHERE id = ?`, [utilizadorId]) : null;
  run(
    `INSERT INTO compras_eventos
       (empresa_id, entidade, entidade_id, acao, estado_anterior, estado_novo, detalhe, utilizador_id, utilizador_nome)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [empresaId, entidade, entidadeId, acao, estadoAnterior, estadoNovo,
     detalhe ? JSON.stringify(detalhe) : null, utilizadorId, utilizador?.nome ?? null],
  );
}

function fornecedorDaEmpresa(empresaId, fornecedorId) {
  const fornecedor = get(`SELECT * FROM fornecedores WHERE id = ? AND empresa_id = ?`, [fornecedorId, empresaId]);
  if (!fornecedor) throw erro400("Fornecedor invalido para esta empresa.");
  if (Number(fornecedor.ativo) !== 1) throw erro409("O fornecedor esta desactivado.", { codigo: "FORNECEDOR_INACTIVO" });
  return fornecedor;
}

function medicamentoDaEmpresa(empresaId, medicamentoId) {
  const medicamento = get(
    `SELECT id, nome, preco_compra_centavos FROM medicamentos WHERE id = ? AND empresa_id = ? AND ativo = 1`,
    [medicamentoId, empresaId],
  );
  if (!medicamento) throw erro400("Medicamento inexistente ou inactivo.");
  return medicamento;
}

function calcularLinha({ quantidade, precoCentavos, descontoCentavos = 0, ivaPercentagem = 0 }) {
  const bruto = quantidade * precoCentavos;
  const desconto = Math.min(descontoCentavos, bruto);
  const base = bruto - desconto;
  const imposto = Math.round((base * ivaPercentagem) / 100);
  return { bruto, desconto, base, imposto, total: base + imposto };
}

function prepararItens(empresaId, itens, { exigirPreco = false } = {}) {
  if (!Array.isArray(itens) || itens.length === 0) throw erro400("Indique pelo menos um produto.");
  return itens.map((item) => {
    const medicamento = medicamentoDaEmpresa(empresaId, item.medicamentoId);
    const quantidade = inteiro(item.quantidade, "quantidade", { minimo: 1, obrigatorio: true });
    if (quantidade <= 0) throw erro400("A quantidade tem de ser maior do que zero.");
    const preco = inteiro(item.precoCentavos ?? item.precoUnitarioCentavos ?? 0, "precoCentavos", { minimo: 0, obrigatorio: exigirPreco });
    const desconto = inteiro(item.descontoCentavos ?? 0, "descontoCentavos", { minimo: 0 });
    const iva = decimal(item.ivaPercentagem ?? 0, "ivaPercentagem", { minimo: 0, maximo: 100 });
    const calculo = calcularLinha({
      quantidade, precoCentavos: preco ?? 0, descontoCentavos: desconto ?? 0, ivaPercentagem: iva ?? 0,
    });
    return { medicamento, quantidade, preco: preco ?? 0, desconto: desconto ?? 0, iva: iva ?? 0, ...calculo };
  });
}

function somarItens(preparados) {
  return preparados.reduce(
    (total, item) => ({
      subtotal: total.subtotal + item.bruto,
      desconto: total.desconto + item.desconto,
      imposto: total.imposto + item.imposto,
      total: total.total + item.total,
    }),
    { subtotal: 0, desconto: 0, imposto: 0, total: 0 },
  );
}

/** Garante idempotencia: devolve o registo existente quando a operacao ja foi aplicada. */
function porOperacao(tabela, empresaId, operacaoId, carregar) {
  if (!operacaoId) return null;
  const existente = get(`SELECT id FROM ${tabela} WHERE empresa_id = ? AND operacao_id = ?`, [empresaId, operacaoId]);
  if (!existente) return null;
  return { ...carregar(existente.id), duplicada: true };
}

/* ------------------------------------------------------------------------- */
/* Fornecedores: saldo, historico e desempenho                               */
/* ------------------------------------------------------------------------- */

export function fornecedoresComSaldo(empresaId) {
  return all(
    `SELECT f.id, f.nome, f.razao_social, f.nif, f.telefone, f.telefone_contacto, f.email, f.endereco,
            f.pais, f.pessoa_contacto, f.condicoes_pagamento, f.prazo_entrega_dias, f.observacoes,
            f.ativo, f.criado_em,
            (SELECT COUNT(*) FROM compras c WHERE c.fornecedor_id = f.id) AS total_encomendas,
            (SELECT COALESCE(SUM(c.total_centavos),0) FROM compras c
              WHERE c.fornecedor_id = f.id AND c.estado <> 'anulada') AS total_compras_centavos,
            (SELECT MAX(c.criado_em) FROM compras c WHERE c.fornecedor_id = f.id) AS ultima_compra,
            (SELECT COALESCE(SUM(ff.total_centavos),0) FROM faturas_fornecedor ff
              WHERE ff.fornecedor_id = f.id AND ff.estado_pagamento <> 'anulada') AS total_faturado_centavos,
            (SELECT COALESCE(SUM(pf.valor_centavos),0) FROM pagamentos_fornecedor pf
              WHERE pf.fornecedor_id = f.id AND pf.estado = 'registado') AS total_pago_centavos,
            (SELECT COALESCE(SUM(dv.total_centavos),0) FROM devolucoes_fornecedor dv
              WHERE dv.fornecedor_id = f.id AND dv.estado = 'registada') AS total_devolvido_centavos
       FROM fornecedores f
      WHERE f.empresa_id = ?
      ORDER BY f.nome`,
    [empresaId],
  ).map((linha) => ({
    ...linha,
    saldo_divida_centavos: Math.max(0, Number(linha.total_faturado_centavos) - Number(linha.total_pago_centavos)),
  }));
}

export function historicoFornecedor(empresaId, fornecedorId) {
  const fornecedor = get(`SELECT * FROM fornecedores WHERE id = ? AND empresa_id = ?`, [fornecedorId, empresaId]);
  if (!fornecedor) throw erro404("Fornecedor nao encontrado.");
  return {
    fornecedor,
    encomendas: all(
      `SELECT c.id, c.numero, c.estado, c.total_centavos, c.criado_em, c.prazo_entrega,
              (SELECT COUNT(*) FROM rececoes_compra r WHERE r.compra_id = c.id AND r.estado = 'confirmada') AS recepcoes
         FROM compras c WHERE c.empresa_id = ? AND c.fornecedor_id = ?
        ORDER BY c.criado_em DESC LIMIT 100`,
      [empresaId, fornecedorId],
    ),
    faturas: all(
      `SELECT ff.id, ff.numero, ff.numero_fornecedor, ff.data_emissao, ff.data_vencimento,
              ff.total_centavos, ff.estado_pagamento,
              (SELECT COALESCE(SUM(p.valor_centavos),0) FROM pagamentos_fornecedor p
                WHERE p.fatura_id = ff.id AND p.estado = 'registado') AS pago_centavos
         FROM faturas_fornecedor ff WHERE ff.empresa_id = ? AND ff.fornecedor_id = ?
        ORDER BY ff.data_emissao DESC LIMIT 100`,
      [empresaId, fornecedorId],
    ),
    pagamentos: all(
      `SELECT pf.id, pf.valor_centavos, pf.data_pagamento, pf.metodo, pf.referencia, pf.estado,
              ff.numero AS fatura_numero
         FROM pagamentos_fornecedor pf JOIN faturas_fornecedor ff ON ff.id = pf.fatura_id
        WHERE pf.empresa_id = ? AND pf.fornecedor_id = ?
        ORDER BY pf.data_pagamento DESC LIMIT 100`,
      [empresaId, fornecedorId],
    ),
    devolucoes: all(
      `SELECT d.id, d.numero, d.motivo_tipo, d.motivo, d.estado, d.total_centavos, d.criado_em
         FROM devolucoes_fornecedor d WHERE d.empresa_id = ? AND d.fornecedor_id = ?
        ORDER BY d.criado_em DESC LIMIT 100`,
      [empresaId, fornecedorId],
    ),
  };
}

/* ------------------------------------------------------------------------- */
/* Requisicoes                                                               */
/* ------------------------------------------------------------------------- */

function carregarRequisicao(empresaId, requisicaoId) {
  const requisicao = get(
    `SELECT r.*, f.nome AS fornecedor_nome, u.nome AS utilizador_nome, a.nome AS aprovado_por_nome
       FROM requisicoes_compra r
       LEFT JOIN fornecedores f ON f.id = r.fornecedor_id
       LEFT JOIN utilizadores u ON u.id = r.utilizador_id
       LEFT JOIN utilizadores a ON a.id = r.aprovado_por
      WHERE r.id = ? AND r.empresa_id = ?`,
    [requisicaoId, empresaId],
  );
  if (!requisicao) throw erro404("Requisicao nao encontrada.");
  requisicao.itens = all(
    `SELECT i.*, m.nome AS medicamento_nome FROM requisicoes_compra_itens i
       JOIN medicamentos m ON m.id = i.medicamento_id
      WHERE i.requisicao_id = ? ORDER BY i.rowid`,
    [requisicaoId],
  );
  requisicao.eventos = all(
    `SELECT * FROM compras_eventos WHERE empresa_id = ? AND entidade = 'requisicao' AND entidade_id = ?
      ORDER BY criado_em DESC LIMIT 50`,
    [empresaId, requisicaoId],
  );
  return requisicao;
}

export function listarRequisicoes(empresaId, { estado = null, desde = null, ate = null, filialId = null } = {}) {
  const filtros = ["r.empresa_id = ?"];
  const params = [empresaId];
  if (estado) { filtros.push("r.estado = ?"); params.push(estado); }
  if (desde) { filtros.push("substr(r.criado_em,1,10) >= ?"); params.push(desde); }
  if (ate) { filtros.push("substr(r.criado_em,1,10) <= ?"); params.push(ate); }
  if (filialId) { filtros.push("r.filial_id = ?"); params.push(filialId); }
  return all(
    `SELECT r.*, f.nome AS fornecedor_nome, u.nome AS utilizador_nome,
            (SELECT COUNT(*) FROM requisicoes_compra_itens i WHERE i.requisicao_id = r.id) AS total_itens
       FROM requisicoes_compra r
       LEFT JOIN fornecedores f ON f.id = r.fornecedor_id
       LEFT JOIN utilizadores u ON u.id = r.utilizador_id
      WHERE ${filtros.join(" AND ")}
      ORDER BY r.criado_em DESC LIMIT 300`,
    params,
  );
}

export function obterRequisicao(empresaId, requisicaoId) {
  return carregarRequisicao(empresaId, requisicaoId);
}

export function criarRequisicao({
  empresaId, filialId, utilizadorId, fornecedorId = null, itens = [],
  prazoEntrega = null, observacoes = null, rascunho = false,
}) {
  if (fornecedorId) fornecedorDaEmpresa(empresaId, fornecedorId);
  const preparados = prepararItens(empresaId, itens);
  const totais = somarItens(preparados);
  const prazo = prazoEntrega ? dataISO(prazoEntrega, "prazoEntrega") : null;

  return transacao(() => {
    const id = idNovo();
    const numero = proximoNumero(empresaId, filialId, "requisicao");
    const estado = rascunho ? "rascunho" : "pendente";
    run(
      `INSERT INTO requisicoes_compra
         (id, empresa_id, filial_id, fornecedor_id, numero, estado, subtotal_centavos,
          desconto_centavos, imposto_centavos, total_centavos, prazo_entrega, observacoes, utilizador_id, criado_em)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, empresaId, filialId, fornecedorId, numero, estado, totais.subtotal,
       totais.desconto, totais.imposto, totais.total, prazo, observacoes, utilizadorId, agora()],
    );
    for (const item of preparados) {
      run(
        `INSERT INTO requisicoes_compra_itens
           (requisicao_id, medicamento_id, quantidade, preco_unitario_centavos, desconto_centavos, iva_percentagem, total_centavos)
         VALUES (?,?,?,?,?,?,?)`,
        [id, item.medicamento.id, item.quantidade, item.preco, item.desconto, item.iva, item.total],
      );
    }
    registarEvento({
      empresaId, entidade: "requisicao", entidadeId: id, acao: "criar",
      estadoNovo: estado, detalhe: { numero, total: totais.total }, utilizadorId,
    });
    return carregarRequisicao(empresaId, id);
  });
}

export function aprovarRequisicao({ empresaId, requisicaoId, utilizadorId }) {
  return transacao(() => {
    const requisicao = get(`SELECT * FROM requisicoes_compra WHERE id = ? AND empresa_id = ?`, [requisicaoId, empresaId]);
    if (!requisicao) throw erro404("Requisicao nao encontrada.");
    if (!["pendente", "rascunho"].includes(requisicao.estado)) {
      throw erro409("Apenas requisicoes pendentes podem ser aprovadas.");
    }
    run(
      `UPDATE requisicoes_compra SET estado = 'aprovada', aprovado_por = ?, aprovado_em = ?, actualizado_em = ?
        WHERE id = ?`,
      [utilizadorId, agora(), agora(), requisicaoId],
    );
    registarEvento({
      empresaId, entidade: "requisicao", entidadeId: requisicaoId, acao: "aprovar",
      estadoAnterior: requisicao.estado, estadoNovo: "aprovada", utilizadorId,
    });
    return carregarRequisicao(empresaId, requisicaoId);
  });
}

export function rejeitarRequisicao({ empresaId, requisicaoId, utilizadorId, motivo }) {
  const razao = texto(motivo, "motivo", { obrigatorio: true, max: 300 });
  return transacao(() => {
    const requisicao = get(`SELECT * FROM requisicoes_compra WHERE id = ? AND empresa_id = ?`, [requisicaoId, empresaId]);
    if (!requisicao) throw erro404("Requisicao nao encontrada.");
    if (!["pendente", "rascunho", "aprovada"].includes(requisicao.estado)) {
      throw erro409("Esta requisicao ja nao pode ser rejeitada.");
    }
    run(
      `UPDATE requisicoes_compra SET estado = 'rejeitada', motivo_rejeicao = ?, actualizado_em = ? WHERE id = ?`,
      [razao, agora(), requisicaoId],
    );
    registarEvento({
      empresaId, entidade: "requisicao", entidadeId: requisicaoId, acao: "rejeitar",
      estadoAnterior: requisicao.estado, estadoNovo: "rejeitada", detalhe: { motivo: razao }, utilizadorId,
    });
    return carregarRequisicao(empresaId, requisicaoId);
  });
}

/* ------------------------------------------------------------------------- */
/* Encomendas (tabela compras)                                               */
/* ------------------------------------------------------------------------- */

export function listarOrdens(empresaId, { estado = null, desde = null, ate = null, fornecedorId = null, filialId = null } = {}) {
  const filtros = ["c.empresa_id = ?"];
  const params = [empresaId];
  if (estado) { filtros.push("c.estado = ?"); params.push(estado); }
  if (desde) { filtros.push("substr(c.criado_em,1,10) >= ?"); params.push(desde); }
  if (ate) { filtros.push("substr(c.criado_em,1,10) <= ?"); params.push(ate); }
  if (fornecedorId) { filtros.push("c.fornecedor_id = ?"); params.push(fornecedorId); }
  if (filialId) { filtros.push("c.filial_id = ?"); params.push(filialId); }
  return all(
    `SELECT c.id, c.numero, c.estado, c.total_centavos, c.prazo_entrega, c.condicoes_pagamento,
            c.observacoes, c.documento_fornecedor, c.criado_em, c.recebida_em, c.requisicao_id,
            f.nome AS fornecedor_nome, fl.nome AS filial_nome, u.nome AS utilizador_nome,
            (SELECT COUNT(*) FROM itens_compra i WHERE i.compra_id = c.id) AS total_itens,
            (SELECT COUNT(*) FROM rececoes_compra r WHERE r.compra_id = c.id AND r.estado = 'confirmada') AS total_rececoes,
            (SELECT COALESCE(SUM(i.quantidade),0) FROM itens_compra i WHERE i.compra_id = c.id) AS quantidade_pedida,
            (SELECT COALESCE(SUM(i.quantidade_recebida),0) FROM itens_compra i WHERE i.compra_id = c.id) AS quantidade_recebida,
            (SELECT COALESCE(SUM(ff.total_centavos),0) FROM faturas_fornecedor ff
              WHERE ff.compra_id = c.id AND ff.estado_pagamento <> 'anulada') AS total_faturado_centavos
       FROM compras c
       JOIN fornecedores f ON f.id = c.fornecedor_id
       LEFT JOIN filiais fl ON fl.id = c.filial_id
       LEFT JOIN utilizadores u ON u.id = c.utilizador_id
      WHERE ${filtros.join(" AND ")}
      ORDER BY c.criado_em DESC LIMIT 300`,
    params,
  );
}

export function obterOrdem(empresaId, ordemId) {
  const ordem = get(
    `SELECT c.*, f.nome AS fornecedor_nome, f.nif AS fornecedor_nif, f.telefone AS fornecedor_telefone,
            f.email AS fornecedor_email, f.condicoes_pagamento AS fornecedor_condicoes,
            fl.nome AS filial_nome, u.nome AS utilizador_nome, a.nome AS aprovado_por_nome
       FROM compras c
       JOIN fornecedores f ON f.id = c.fornecedor_id
       LEFT JOIN filiais fl ON fl.id = c.filial_id
       LEFT JOIN utilizadores u ON u.id = c.utilizador_id
       LEFT JOIN utilizadores a ON a.id = c.aprovado_por
      WHERE c.id = ? AND c.empresa_id = ?`,
    [ordemId, empresaId],
  );
  if (!ordem) throw erro404("Encomenda nao encontrada.");
  ordem.itens = all(
    `SELECT i.*, m.nome AS medicamento_nome, m.dosagem, m.unidade,
            (i.quantidade - i.quantidade_recebida) AS quantidade_pendente
       FROM itens_compra i JOIN medicamentos m ON m.id = i.medicamento_id
      WHERE i.compra_id = ? ORDER BY i.rowid`,
    [ordemId],
  );
  ordem.rececoes = all(
    `SELECT r.*, u.nome AS utilizador_nome FROM rececoes_compra r
       LEFT JOIN utilizadores u ON u.id = r.utilizador_id
      WHERE r.compra_id = ? AND r.empresa_id = ? ORDER BY r.criado_em DESC`,
    [ordemId, empresaId],
  );
  for (const recepcao of ordem.rececoes) {
    recepcao.itens = all(
      `SELECT ri.*, m.nome AS medicamento_nome FROM rececoes_compra_itens ri
         JOIN medicamentos m ON m.id = ri.medicamento_id
        WHERE ri.recepcao_id = ? ORDER BY ri.rowid`,
      [recepcao.id],
    );
  }
  ordem.faturas = all(
    `SELECT * FROM faturas_fornecedor WHERE compra_id = ? AND empresa_id = ? ORDER BY data_emissao DESC`,
    [ordemId, empresaId],
  );
  ordem.devolucoes = all(
    `SELECT d.*, f.nome AS fornecedor_nome FROM devolucoes_fornecedor d
       JOIN fornecedores f ON f.id = d.fornecedor_id
      WHERE d.compra_id = ? AND d.empresa_id = ? ORDER BY d.criado_em DESC`,
    [ordemId, empresaId],
  );
  ordem.eventos = all(
    `SELECT * FROM compras_eventos WHERE empresa_id = ? AND entidade = 'ordem' AND entidade_id = ?
      ORDER BY criado_em DESC LIMIT 50`,
    [empresaId, ordemId],
  );
  return ordem;
}

export function criarOrdem({
  empresaId, filialId, utilizadorId, fornecedorId, itens = [], prazoEntrega = null,
  condicoesPagamento = null, observacoes = null, requisicaoId = null, operacaoId = null, aprovadorId = null,
}) {
  const fornecedor = fornecedorDaEmpresa(empresaId, fornecedorId);
  const preparados = prepararItens(empresaId, itens, { exigirPreco: true });
  const totais = somarItens(preparados);
  const prazo = prazoEntrega ? dataISO(prazoEntrega, "prazoEntrega") : null;
  const config = configuracoesCompras(empresaId);
  if (Number(config.limite_aprovacao_centavos) > 0 && totais.total > Number(config.limite_aprovacao_centavos) && !aprovadorId) {
    throw erro403(
      `O valor da encomenda excede o limite de aprovacao de ${(Number(config.limite_aprovacao_centavos) / 100).toFixed(2)} Kz. E necessaria aprovacao.`,
      { codigo: "APROVACAO_NECESSARIA", limite_centavos: config.limite_aprovacao_centavos },
    );
  }

  return transacao(() => {
    const duplicada = porOperacao("compras", empresaId, operacaoId, (id) => obterOrdem(empresaId, id));
    if (duplicada) return duplicada;

    const id = idNovo();
    const numero = proximoNumero(empresaId, filialId, "compra");
    run(
      `INSERT INTO compras
         (id, empresa_id, filial_id, fornecedor_id, numero, documento_fornecedor, estado,
          subtotal_centavos, desconto_centavos, imposto_centavos, total_centavos,
          prazo_entrega, condicoes_pagamento, observacoes, requisicao_id, utilizador_id,
          aprovado_por, aprovado_em, operacao_id)
       VALUES (?,?,?,?,?,NULL,'pendente',?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, empresaId, filialId, fornecedor.id, numero, totais.subtotal, totais.desconto,
       totais.imposto, totais.total, prazo, condicoesPagamento ?? fornecedor.condicoes_pagamento ?? null,
       observacoes, requisicaoId, utilizadorId, aprovadorId, aprovadorId ? agora() : null, operacaoId],
    );
    for (const item of preparados) {
      run(
        `INSERT INTO itens_compra
           (compra_id, medicamento_id, quantidade, quantidade_recebida, preco_unitario_centavos,
            desconto_centavos, iva_percentagem, total_centavos)
         VALUES (?,?,?,0,?,?,?,?)`,
        [id, item.medicamento.id, item.quantidade, item.preco, item.desconto, item.iva, item.total],
      );
    }
    registarEvento({
      empresaId, entidade: "ordem", entidadeId: id, acao: "criar", estadoNovo: "pendente",
      detalhe: { numero, total: totais.total }, utilizadorId,
    });
    return obterOrdem(empresaId, id);
  });
}

export function converterRequisicaoEmOrdem({ empresaId, requisicaoId, utilizadorId, aprovadorId = null, operacaoId = null }) {
  return transacao(() => {
    const requisicao = get(`SELECT * FROM requisicoes_compra WHERE id = ? AND empresa_id = ?`, [requisicaoId, empresaId]);
    if (!requisicao) throw erro404("Requisicao nao encontrada.");
    /* Idempotencia: converter de novo devolve a encomenda ja gerada. */
    if (requisicao.ordem_id) {
      return { ...obterOrdem(empresaId, requisicao.ordem_id), duplicada: true, requisicao_numero: requisicao.numero };
    }
    if (requisicao.estado !== "aprovada") throw erro409("A requisicao tem de estar aprovada antes de gerar encomenda.");
    if (!requisicao.fornecedor_id) throw erro400("Indique o fornecedor na requisicao antes de converter.");
    const itens = all(`SELECT * FROM requisicoes_compra_itens WHERE requisicao_id = ? ORDER BY rowid`, [requisicaoId]);
    const ordem = criarOrdem({
      empresaId,
      filialId: requisicao.filial_id,
      utilizadorId,
      fornecedorId: requisicao.fornecedor_id,
      itens: itens.map((item) => ({
        medicamentoId: item.medicamento_id,
        quantidade: item.quantidade,
        precoCentavos: item.preco_unitario_centavos,
        descontoCentavos: item.desconto_centavos,
        ivaPercentagem: item.iva_percentagem,
      })),
      prazoEntrega: requisicao.prazo_entrega,
      observacoes: requisicao.observacoes,
      requisicaoId,
      operacaoId,
      aprovadorId,
    });
    run(
      `UPDATE requisicoes_compra SET estado = 'convertida', ordem_id = ?, actualizado_em = ? WHERE id = ?`,
      [ordem.id, agora(), requisicaoId],
    );
    registarEvento({
      empresaId, entidade: "requisicao", entidadeId: requisicaoId, acao: "converter",
      estadoAnterior: "aprovada", estadoNovo: "convertida", detalhe: { ordem: ordem.numero }, utilizadorId,
    });
    return { ...ordem, requisicao_numero: requisicao.numero };
  });
}

export function anularOrdem({ empresaId, ordemId, utilizadorId, motivo }) {
  const razao = texto(motivo, "motivo", { obrigatorio: true, max: 300 });
  return transacao(() => {
    const ordem = get(`SELECT * FROM compras WHERE id = ? AND empresa_id = ?`, [ordemId, empresaId]);
    if (!ordem) throw erro404("Encomenda nao encontrada.");
    if (ordem.estado === "anulada") throw erro409("A encomenda ja esta anulada.");
    const recepcoes = get(
      `SELECT COUNT(*) AS n FROM rececoes_compra WHERE compra_id = ? AND estado = 'confirmada'`,
      [ordemId],
    );
    if (Number(recepcoes.n) > 0) {
      throw erro409(
        "Esta encomenda ja tem mercadoria recebida. Registe uma devolucao ao fornecedor em vez de a anular.",
        { codigo: "ORDEM_COM_RECEPCOES" },
      );
    }
    run(
      `UPDATE compras SET estado = 'anulada', anulada_em = ?, anulada_por = ?, motivo_anulacao = ?, actualizado_em = ?
        WHERE id = ?`,
      [agora(), utilizadorId, razao, agora(), ordemId],
    );
    registarEvento({
      empresaId, entidade: "ordem", entidadeId: ordemId, acao: "anular",
      estadoAnterior: ordem.estado, estadoNovo: "anulada", detalhe: { motivo: razao }, utilizadorId,
    });
    return obterOrdem(empresaId, ordemId);
  });
}

/* ------------------------------------------------------------------------- */
/* Recepcao de mercadorias                                                   */
/* ------------------------------------------------------------------------- */

/**
 * Actualiza o custo de aquisição após uma recepção de mercadoria.
 *
 * O preço de venda e a percentagem guardada NÃO são alterados: uma entrada de
 * stock não pode mudar em silêncio o preço cobrado ao balcão. Devolve o
 * diagnóstico para que a recepção avise o utilizador e sugira o preço segundo
 * a percentagem configurada.
 */
function atualizarCustoMedicamento({ empresaId, medicamentoId, custoUnitario, metodo, utilizadorId, referencia }) {
  const medicamento = get(`SELECT * FROM medicamentos WHERE id = ? AND empresa_id = ?`, [medicamentoId, empresaId]);
  if (!medicamento) return null;
  let novoCusto = custoUnitario;
  if (metodo !== "ultimo") {
    const valor = get(
      `SELECT COALESCE(SUM(ms.quantidade * l.preco_compra_centavos),0) AS valor,
              COALESCE(SUM(ms.quantidade),0) AS quantidade
         FROM movimentos_stock ms JOIN lotes l ON l.id = ms.lote_id
        WHERE ms.empresa_id = ? AND ms.medicamento_id = ?`,
      [empresaId, medicamentoId],
    );
    const quantidade = Number(valor.quantidade ?? 0);
    if (quantidade > 0) novoCusto = Math.round(Number(valor.valor) / quantidade);
  }
  if (novoCusto === Number(medicamento.preco_compra_centavos)) return null;

  run(`UPDATE medicamentos SET preco_compra_centavos = ? WHERE id = ? AND empresa_id = ?`, [novoCusto, medicamentoId, empresaId]);

  const actualizado = get(`SELECT * FROM medicamentos WHERE id = ?`, [medicamentoId]);
  const analise = analisarPrecoVenda(actualizado, obterConfiguracao(empresaId));
  run(
    `INSERT INTO medicamento_precos_historico
       (empresa_id, medicamento_id, preco_compra_centavos, preco_venda_centavos, margem_percentagem,
        percentagem_lucro, ajuste_manual, alterado_por, motivo, criado_em)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [
      empresaId, medicamentoId, novoCusto, analise.precoVendaCentavos, analise.margemPercentagem,
      analise.percentagemLucro, analise.ajusteManual ? 1 : 0, utilizadorId,
      `Recepcao ${referencia} — custo de aquisição actualizado`, agora(),
    ],
  );

  return {
    medicamentoId,
    medicamentoNome: actualizado.nome,
    custoAnteriorCentavos: Number(medicamento.preco_compra_centavos),
    custoNovoCentavos: novoCusto,
    ...analise,
  };
}

function registarAlertaValidade({ empresaId, loteId, medicamentoId, dataValidade, numeroLote }) {
  if (!dataValidade) return;
  const limite = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
  if (dataValidade > limite) return;
  const existente = get(
    `SELECT id FROM alertas_validade WHERE empresa_id = ? AND lote_id = ? AND tipo IN ('proximo_validade','expirado') AND resolvido = 0`,
    [empresaId, loteId],
  );
  if (existente) return;
  const expirado = dataValidade < hojeISO();
  run(
    `INSERT INTO alertas_validade (empresa_id, lote_id, medicamento_id, tipo, mensagem, criado_em)
     VALUES (?,?,?,?,?,?)`,
    [empresaId, loteId, medicamentoId, expirado ? "expirado" : "proximo_validade",
     `Lote ${numeroLote} ${expirado ? "expirado" : "a expirar"} em ${dataValidade}`, agora()],
  );
}

export function criarRecepcao({
  empresaId, filialId, ordemId, utilizadorId, operacaoId = null, documento = null,
  observacoes = null, itens = [],
}) {
  if (!Array.isArray(itens) || itens.length === 0) throw erro400("Indique os produtos recebidos.");

  return transacao(() => {
    const duplicada = porOperacao("rececoes_compra", empresaId, operacaoId, (id) => {
      const recepcao = get(`SELECT * FROM rececoes_compra WHERE id = ?`, [id]);
      recepcao.itens = all(`SELECT * FROM rececoes_compra_itens WHERE recepcao_id = ?`, [id]);
      return { recepcao, ordem: obterOrdem(empresaId, recepcao.compra_id) };
    });
    if (duplicada) return duplicada;

    const ordem = get(`SELECT * FROM compras WHERE id = ? AND empresa_id = ?`, [ordemId, empresaId]);
    if (!ordem) throw erro404("Encomenda nao encontrada.");
    if (ordem.estado === "anulada") throw erro409("A encomenda esta anulada.");
    if (!ESTADOS_ORDEM_ABERTA.includes(ordem.estado)) {
      throw erro409("Esta encomenda ja foi totalmente recebida.");
    }
    const config = configuracoesCompras(empresaId);
    const recepcaoId = idNovo();
    const numero = proximoNumero(empresaId, ordem.filial_id, "recepcao");

    run(
      `INSERT INTO rececoes_compra
         (id, empresa_id, filial_id, compra_id, numero, documento, observacoes, estado, utilizador_id, operacao_id, criado_em)
       VALUES (?,?,?,?,?,?,?,'confirmada',?,?,?)`,
      [recepcaoId, empresaId, ordem.filial_id, ordemId, numero, documento, observacoes,
       utilizadorId, operacaoId, agora()],
    );

    let linhasValidas = 0;
    const precosARevisar = [];
    for (const entrada of itens) {
      const item = get(
        `SELECT * FROM itens_compra WHERE id = ? AND compra_id = ?`,
        [entrada.itemId, ordemId],
      );
      if (!item) throw erro400("Item de encomenda invalido.");
      const recebida = inteiro(entrada.quantidadeRecebida ?? 0, "quantidadeRecebida", { minimo: 0 }) ?? 0;
      const danificada = inteiro(entrada.quantidadeDanificada ?? 0, "quantidadeDanificada", { minimo: 0 }) ?? 0;
      const emFalta = inteiro(entrada.quantidadeEmFalta ?? 0, "quantidadeEmFalta", { minimo: 0 }) ?? 0;
      if (recebida + danificada === 0 && emFalta === 0) continue;
      const pendente = Number(item.quantidade) - Number(item.quantidade_recebida);
      if (recebida + danificada > pendente) {
        throw erro409(
          `A quantidade recebida excede a pendente (${pendente}) para o produto ${item.medicamento_id}.`,
          { codigo: "QUANTIDADE_EXCEDIDA", pendente },
        );
      }
      const custo = inteiro(entrada.custoUnitarioCentavos ?? item.preco_unitario_centavos, "custoUnitarioCentavos", { minimo: 0 }) ?? 0;
      let loteId = null;
      let numeroLote = null;
      let dataValidade = null;
      if (recebida > 0) {
        numeroLote = texto(entrada.numeroLote, "numeroLote", { obrigatorio: true, max: 60 });
        dataValidade = dataISO(entrada.dataValidade, "dataValidade", { obrigatorio: true });
        const dataFabrico = entrada.dataFabrico ? dataISO(entrada.dataFabrico, "dataFabrico") : null;
        let lote = get(
          `SELECT id FROM lotes WHERE empresa_id = ? AND medicamento_id = ? AND numero_lote = ? AND data_validade = ?`,
          [empresaId, item.medicamento_id, numeroLote, dataValidade],
        );
        if (!lote) {
          loteId = idNovo();
          run(
            `INSERT INTO lotes
               (id, empresa_id, medicamento_id, numero_lote, data_validade, data_fabrico,
                preco_compra_centavos, fornecedor_id, origem_tipo, origem_id, criado_em)
             VALUES (?,?,?,?,?,?,?,?,'recepcao_compra',?,?)`,
            [loteId, empresaId, item.medicamento_id, numeroLote, dataValidade, dataFabrico,
             custo, ordem.fornecedor_id, recepcaoId, agora()],
          );
          lote = { id: loteId };
        } else {
          loteId = lote.id;
        }
        const localStockId = entrada.localStockId
          ? get(`SELECT id FROM locais_stock WHERE id = ? AND empresa_id = ? AND filial_id = ?`,
              [entrada.localStockId, empresaId, ordem.filial_id])?.id ?? null
          : null;
        registarMovimento({
          empresaId, filialId: ordem.filial_id, medicamentoId: item.medicamento_id, loteId,
          localStockId, tipo: "entrada", quantidade: recebida,
          motivo: `Recepcao ${numero} da encomenda ${ordem.numero}`,
          referenciaTipo: "recepcao_compra", referenciaId: recepcaoId,
          utilizadorId, operacaoId: operacaoId ? `${operacaoId}:${item.id}` : null,
        });
        registarAlertaValidade({
          empresaId, loteId, medicamentoId: item.medicamento_id, dataValidade, numeroLote,
        });
        if (custo > 0) {
          const revisao = atualizarCustoMedicamento({
            empresaId, medicamentoId: item.medicamento_id, custoUnitario: custo,
            metodo: config.metodo_custo, utilizadorId, referencia: numero,
          });
          if (revisao) precosARevisar.push(revisao);
        }
      }
      run(
        `INSERT INTO rececoes_compra_itens
           (recepcao_id, item_compra_id, medicamento_id, quantidade_recebida, quantidade_em_falta,
            quantidade_danificada, preco_ordem_centavos, custo_unitario_centavos, lote_id,
            numero_lote, data_fabrico, data_validade, local_stock_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [recepcaoId, item.id, item.medicamento_id, recebida, emFalta, danificada,
         item.preco_unitario_centavos, custo, loteId, numeroLote,
         entrada.dataFabrico ? String(entrada.dataFabrico).slice(0, 10) : null, dataValidade,
         entrada.localStockId ?? null],
      );
      run(
        `UPDATE itens_compra SET quantidade_recebida = quantidade_recebida + ?,
                quantidade_danificada = quantidade_danificada + ? WHERE id = ?`,
        [recebida + danificada, danificada, item.id],
      );
      linhasValidas += 1;
    }
    if (linhasValidas === 0) throw erro400("Nenhuma quantidade foi indicada na recepcao.");

    const itensActualizados = all(`SELECT * FROM itens_compra WHERE compra_id = ?`, [ordemId]);
    const tudoRecebido = itensActualizados.every((item) => Number(item.quantidade_recebida) >= Number(item.quantidade));
    const algoRecebido = itensActualizados.some((item) => Number(item.quantidade_recebida) > 0);
    const novoEstado = tudoRecebido ? "recebida" : algoRecebido ? "parcial" : "pendente";
    run(
      `UPDATE compras SET estado = ?, recebida_em = ?, actualizado_em = ? WHERE id = ?`,
      [novoEstado, tudoRecebido ? agora() : null, agora(), ordemId],
    );
    registarEvento({
      empresaId, entidade: "ordem", entidadeId: ordemId, acao: "receber",
      estadoAnterior: ordem.estado, estadoNovo: novoEstado,
      detalhe: { recepcao: numero, linhas: linhasValidas }, utilizadorId,
    });
    registarEvento({
      empresaId, entidade: "recepcao", entidadeId: recepcaoId, acao: "confirmar",
      estadoNovo: "confirmada", detalhe: { ordem: ordem.numero }, utilizadorId,
    });
    const recepcao = get(`SELECT * FROM rececoes_compra WHERE id = ?`, [recepcaoId]);
    recepcao.itens = all(`SELECT * FROM rececoes_compra_itens WHERE recepcao_id = ?`, [recepcaoId]);
    return { recepcao, ordem: obterOrdem(empresaId, ordemId), duplicada: false, precosARevisar };
  });
}

export function listarRecepcoes(empresaId, { ordemId = null, desde = null, ate = null, filialId = null } = {}) {
  const filtros = ["r.empresa_id = ?"];
  const params = [empresaId];
  if (ordemId) { filtros.push("r.compra_id = ?"); params.push(ordemId); }
  if (desde) { filtros.push("substr(r.criado_em,1,10) >= ?"); params.push(desde); }
  if (ate) { filtros.push("substr(r.criado_em,1,10) <= ?"); params.push(ate); }
  if (filialId) { filtros.push("r.filial_id = ?"); params.push(filialId); }
  const recepcoes = all(
    `SELECT r.*, c.numero AS ordem_numero, f.nome AS fornecedor_nome, fl.nome AS filial_nome,
            u.nome AS utilizador_nome,
            (SELECT COUNT(*) FROM rececoes_compra_itens i WHERE i.recepcao_id = r.id) AS total_itens,
            (SELECT COALESCE(SUM(i.quantidade_recebida),0) FROM rececoes_compra_itens i WHERE i.recepcao_id = r.id) AS quantidade_recebida,
            (SELECT COALESCE(SUM(i.quantidade_danificada),0) FROM rececoes_compra_itens i WHERE i.recepcao_id = r.id) AS quantidade_danificada,
            (SELECT COALESCE(SUM(i.quantidade_em_falta),0) FROM rececoes_compra_itens i WHERE i.recepcao_id = r.id) AS quantidade_em_falta
       FROM rececoes_compra r
       JOIN compras c ON c.id = r.compra_id
       JOIN fornecedores f ON f.id = c.fornecedor_id
       LEFT JOIN filiais fl ON fl.id = r.filial_id
       LEFT JOIN utilizadores u ON u.id = r.utilizador_id
      WHERE ${filtros.join(" AND ")}
      ORDER BY r.criado_em DESC LIMIT 300`,
    params,
  );
  for (const recepcao of recepcoes) {
    recepcao.itens = all(
      `SELECT ri.*, m.nome AS medicamento_nome FROM rececoes_compra_itens ri
         JOIN medicamentos m ON m.id = ri.medicamento_id
        WHERE ri.recepcao_id = ? ORDER BY ri.rowid`,
      [recepcao.id],
    );
  }
  return recepcoes;
}

/* ------------------------------------------------------------------------- */
/* Facturas de fornecedor                                                    */
/* ------------------------------------------------------------------------- */

function carregarFatura(empresaId, faturaId) {
  const fatura = get(
    `SELECT ff.*, f.nome AS fornecedor_nome, f.nif AS fornecedor_nif, c.numero AS ordem_numero,
            u.nome AS utilizador_nome
       FROM faturas_fornecedor ff
       JOIN fornecedores f ON f.id = ff.fornecedor_id
       LEFT JOIN compras c ON c.id = ff.compra_id
       LEFT JOIN utilizadores u ON u.id = ff.utilizador_id
      WHERE ff.id = ? AND ff.empresa_id = ?`,
    [faturaId, empresaId],
  );
  if (!fatura) throw erro404("Factura nao encontrada.");
  fatura.itens = all(
    `SELECT i.*, m.nome AS medicamento_nome FROM faturas_fornecedor_itens i
       LEFT JOIN medicamentos m ON m.id = i.medicamento_id
      WHERE i.fatura_id = ? ORDER BY i.rowid`,
    [faturaId],
  );
  const pago = get(
    `SELECT COALESCE(SUM(valor_centavos),0) AS total FROM pagamentos_fornecedor
      WHERE fatura_id = ? AND estado = 'registado'`,
    [faturaId],
  );
  fatura.pago_centavos = Number(pago.total);
  fatura.saldo_centavos = Math.max(0, Number(fatura.total_centavos) - fatura.pago_centavos);
  fatura.pagamentos = all(
    `SELECT * FROM pagamentos_fornecedor WHERE fatura_id = ? ORDER BY data_pagamento DESC`,
    [faturaId],
  );
  return fatura;
}

export function listarFaturas(empresaId, { fornecedorId = null, estado = null, desde = null, ate = null, filialId = null } = {}) {
  const filtros = ["ff.empresa_id = ?"];
  const params = [empresaId];
  if (fornecedorId) { filtros.push("ff.fornecedor_id = ?"); params.push(fornecedorId); }
  if (estado) { filtros.push("ff.estado_pagamento = ?"); params.push(estado); }
  if (desde) { filtros.push("ff.data_emissao >= ?"); params.push(desde); }
  if (ate) { filtros.push("ff.data_emissao <= ?"); params.push(ate); }
  if (filialId) { filtros.push("ff.filial_id = ?"); params.push(filialId); }
  const linhas = all(
    `SELECT ff.*, f.nome AS fornecedor_nome, c.numero AS ordem_numero,
            (SELECT COALESCE(SUM(p.valor_centavos),0) FROM pagamentos_fornecedor p
              WHERE p.fatura_id = ff.id AND p.estado = 'registado') AS pago_centavos
       FROM faturas_fornecedor ff
       JOIN fornecedores f ON f.id = ff.fornecedor_id
       LEFT JOIN compras c ON c.id = ff.compra_id
      WHERE ${filtros.join(" AND ")}
      ORDER BY ff.data_emissao DESC, ff.criado_em DESC LIMIT 300`,
    params,
  );
  return linhas.map((linha) => ({
    ...linha,
    saldo_centavos: Math.max(0, Number(linha.total_centavos) - Number(linha.pago_centavos)),
  }));
}

export function obterFatura(empresaId, faturaId) {
  return carregarFatura(empresaId, faturaId);
}

export function criarFatura({
  empresaId, filialId, utilizadorId, fornecedorId, numero, numeroFornecedor = null,
  dataEmissao, dataVencimento = null, compraId = null, anexoNome = null, anexoReferencia = null,
  observacoes = null, itens = [], subtotalCentavos = null, descontoCentavos = 0, impostoCentavos = null,
}) {
  const fornecedor = fornecedorDaEmpresa(empresaId, fornecedorId);
  const numeroFactura = texto(numero, "numero", { obrigatorio: true, max: 60 });
  const emissao = dataISO(dataEmissao, "dataEmissao", { obrigatorio: true });
  const vencimento = dataVencimento ? dataISO(dataVencimento, "dataVencimento") : null;
  if (vencimento && vencimento < emissao) throw erro400("A data de vencimento nao pode ser anterior a emissao.");

  const duplicada = get(
    `SELECT id FROM faturas_fornecedor WHERE empresa_id = ? AND fornecedor_id = ? AND lower(numero) = lower(?)`,
    [empresaId, fornecedorId, numeroFactura],
  );
  if (duplicada) throw erro409("Ja existe uma factura com este numero para o fornecedor.", { codigo: "FATURA_DUPLICADA" });

  let ordem = null;
  if (compraId) {
    ordem = get(`SELECT * FROM compras WHERE id = ? AND empresa_id = ?`, [compraId, empresaId]);
    if (!ordem) throw erro404("Encomenda nao encontrada.");
    if (ordem.fornecedor_id !== fornecedorId) throw erro400("A encomenda pertence a outro fornecedor.");
  }

  return transacao(() => {
    let preparados = [];
    let totais;
    if (Array.isArray(itens) && itens.length > 0) {
      preparados = itens.map((item) => {
        const quantidade = inteiro(item.quantidade, "quantidade", { minimo: 1, obrigatorio: true });
        const preco = inteiro(item.precoCentavos ?? 0, "precoCentavos", { minimo: 0 });
        const desconto = inteiro(item.descontoCentavos ?? 0, "descontoCentavos", { minimo: 0 });
        const iva = decimal(item.ivaPercentagem ?? 0, "ivaPercentagem", { minimo: 0, maximo: 100 });
        const calculo = calcularLinha({ quantidade, precoCentavos: preco ?? 0, descontoCentavos: desconto ?? 0, ivaPercentagem: iva ?? 0 });
        return { item, quantidade, preco: preco ?? 0, desconto: desconto ?? 0, iva: iva ?? 0, ...calculo };
      });
      totais = somarItens(preparados);
    } else {
      const subtotal = inteiro(subtotalCentavos ?? 0, "subtotalCentavos", { minimo: 0 }) ?? 0;
      const desconto = inteiro(descontoCentavos ?? 0, "descontoCentavos", { minimo: 0 }) ?? 0;
      const imposto = inteiro(impostoCentavos ?? 0, "impostoCentavos", { minimo: 0 }) ?? 0;
      totais = { subtotal, desconto, imposto, total: subtotal - desconto + imposto };
    }
    if (totais.total <= 0) throw erro400("O total da factura tem de ser superior a zero.");

    const id = idNovo();
    run(
      `INSERT INTO faturas_fornecedor
         (id, empresa_id, filial_id, fornecedor_id, compra_id, numero, numero_fornecedor,
          data_emissao, data_vencimento, subtotal_centavos, desconto_centavos, imposto_centavos,
          total_centavos, estado_pagamento, anexo_nome, anexo_referencia, observacoes, utilizador_id, criado_em)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'pendente',?,?,?,?,?)`,
      [id, empresaId, filialId, fornecedor.id, compraId, numeroFactura, numeroFornecedor,
       emissao, vencimento, totais.subtotal, totais.desconto, totais.imposto, totais.total,
       anexoNome, anexoReferencia, observacoes, utilizadorId, agora()],
    );
    for (const linha of preparados) {
      const medicamentoId = linha.item.medicamentoId
        ? medicamentoDaEmpresa(empresaId, linha.item.medicamentoId).id
        : null;
      run(
        `INSERT INTO faturas_fornecedor_itens
           (fatura_id, medicamento_id, descricao, quantidade, preco_unitario_centavos,
            desconto_centavos, iva_percentagem, total_centavos)
         VALUES (?,?,?,?,?,?,?,?)`,
        [id, medicamentoId, linha.item.descricao ? String(linha.item.descricao).slice(0, 200) : null,
         linha.quantidade, linha.preco, linha.desconto, linha.iva, linha.total],
      );
    }
    registarEvento({
      empresaId, entidade: "fatura", entidadeId: id, acao: "criar", estadoNovo: "pendente",
      detalhe: { numero: numeroFactura, total: totais.total, fornecedor: fornecedor.nome }, utilizadorId,
    });
    return carregarFatura(empresaId, id);
  });
}

export function anularFatura({ empresaId, faturaId, utilizadorId, motivo }) {
  const razao = texto(motivo, "motivo", { obrigatorio: true, max: 300 });
  return transacao(() => {
    const fatura = get(`SELECT * FROM faturas_fornecedor WHERE id = ? AND empresa_id = ?`, [faturaId, empresaId]);
    if (!fatura) throw erro404("Factura nao encontrada.");
    if (fatura.estado_pagamento === "anulada") throw erro409("A factura ja esta anulada.");
    const pagamentos = get(
      `SELECT COUNT(*) AS n FROM pagamentos_fornecedor WHERE fatura_id = ? AND estado = 'registado'`,
      [faturaId],
    );
    if (Number(pagamentos.n) > 0) throw erro409("Anule primeiro os pagamentos associados a esta factura.");
    run(`UPDATE faturas_fornecedor SET estado_pagamento = 'anulada', actualizado_em = ? WHERE id = ?`, [agora(), faturaId]);
    registarEvento({
      empresaId, entidade: "fatura", entidadeId: faturaId, acao: "anular",
      estadoAnterior: fatura.estado_pagamento, estadoNovo: "anulada", detalhe: { motivo: razao }, utilizadorId,
    });
    return carregarFatura(empresaId, faturaId);
  });
}

/* ------------------------------------------------------------------------- */
/* Pagamentos a fornecedores                                                 */
/* ------------------------------------------------------------------------- */

function recalcularEstadoFatura(empresaId, faturaId) {
  const fatura = get(`SELECT total_centavos, estado_pagamento FROM faturas_fornecedor WHERE id = ? AND empresa_id = ?`, [faturaId, empresaId]);
  if (!fatura || fatura.estado_pagamento === "anulada") return;
  const pago = get(
    `SELECT COALESCE(SUM(valor_centavos),0) AS total FROM pagamentos_fornecedor
      WHERE fatura_id = ? AND estado = 'registado'`,
    [faturaId],
  );
  const total = Number(fatura.total_centavos);
  const valorPago = Number(pago.total);
  const estado = valorPago <= 0 ? "pendente" : valorPago >= total ? "paga" : "parcial";
  run(`UPDATE faturas_fornecedor SET estado_pagamento = ?, actualizado_em = ? WHERE id = ?`, [estado, agora(), faturaId]);
}

export function listarPagamentos(empresaId, { fornecedorId = null, faturaId = null, desde = null, ate = null } = {}) {
  const filtros = ["pf.empresa_id = ?"];
  const params = [empresaId];
  if (fornecedorId) { filtros.push("pf.fornecedor_id = ?"); params.push(fornecedorId); }
  if (faturaId) { filtros.push("pf.fatura_id = ?"); params.push(faturaId); }
  if (desde) { filtros.push("pf.data_pagamento >= ?"); params.push(desde); }
  if (ate) { filtros.push("pf.data_pagamento <= ?"); params.push(ate); }
  return all(
    `SELECT pf.*, f.nome AS fornecedor_nome, ff.numero AS fatura_numero,
            ff.numero_fornecedor, ff.total_centavos AS fatura_total_centavos,
            u.nome AS utilizador_nome
       FROM pagamentos_fornecedor pf
       JOIN fornecedores f ON f.id = pf.fornecedor_id
       JOIN faturas_fornecedor ff ON ff.id = pf.fatura_id
       LEFT JOIN utilizadores u ON u.id = pf.utilizador_id
      WHERE ${filtros.join(" AND ")}
      ORDER BY pf.data_pagamento DESC, pf.criado_em DESC LIMIT 300`,
    params,
  );
}

export function registarPagamento({
  empresaId, filialId, utilizadorId, faturaId, valorCentavos, dataPagamento,
  metodo = "dinheiro", referencia = null, comprovativo = null, operacaoId = null,
}) {
  const valor = inteiro(valorCentavos, "valorCentavos", { minimo: 1, obrigatorio: true });
  const data = dataISO(dataPagamento, "dataPagamento", { obrigatorio: true });
  const forma = texto(metodo, "metodo", { obrigatorio: true, max: 40 });

  return transacao(() => {
    if (operacaoId) {
      const existente = get(
        `SELECT id FROM pagamentos_fornecedor WHERE empresa_id = ? AND operacao_id = ?`,
        [empresaId, operacaoId],
      );
      if (existente) {
        return { pagamento: get(`SELECT * FROM pagamentos_fornecedor WHERE id = ?`, [existente.id]), duplicada: true };
      }
    }
    const fatura = get(`SELECT * FROM faturas_fornecedor WHERE id = ? AND empresa_id = ?`, [faturaId, empresaId]);
    if (!fatura) throw erro404("Factura nao encontrada.");
    if (fatura.estado_pagamento === "anulada") throw erro409("A factura esta anulada.");
    const pago = get(
      `SELECT COALESCE(SUM(valor_centavos),0) AS total FROM pagamentos_fornecedor
        WHERE fatura_id = ? AND estado = 'registado'`,
      [faturaId],
    );
    const saldo = Number(fatura.total_centavos) - Number(pago.total);
    if (valor > saldo) {
      throw erro409(`O valor excede o saldo pendente da factura (${(saldo / 100).toFixed(2)} Kz).`, {
        codigo: "PAGAMENTO_EXCEDE_SALDO", saldo_centavos: saldo,
      });
    }
    const id = idNovo();
    run(
      `INSERT INTO pagamentos_fornecedor
         (id, empresa_id, filial_id, fatura_id, fornecedor_id, valor_centavos, data_pagamento,
          metodo, referencia, comprovativo, estado, operacao_id, utilizador_id, criado_em)
       VALUES (?,?,?,?,?,?,?,?,?,?,'registado',?,?,?)`,
      [id, empresaId, filialId, faturaId, fatura.fornecedor_id, valor, data, forma,
       referencia, comprovativo, operacaoId, utilizadorId, agora()],
    );
    recalcularEstadoFatura(empresaId, faturaId);
    /* Espelho em tesouraria/contabilidade: uma unica despesa por pagamento. */
    const referenciaDespesa = `pagforn:${id}`;
    const jaEspelhado = get(
      `SELECT id FROM despesas WHERE empresa_id = ? AND referencia = ?`,
      [empresaId, referenciaDespesa],
    );
    if (!jaEspelhado) {
      run(
        `INSERT INTO despesas
           (id, empresa_id, filial_id, categoria, descricao, valor_centavos, data_despesa,
            metodo, referencia, utilizador_id, criado_em)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [idNovo(), empresaId, filialId, "Compras - fornecedores",
         `Pagamento fatura ${fatura.numero_fornecedor || fatura.numero} (${fatura.fornecedor_id})`,
         valor, data, forma, referenciaDespesa, utilizadorId, agora()],
      );
    }
    registarEvento({
      empresaId, entidade: "pagamento", entidadeId: id, acao: "registar", estadoNovo: "registado",
      detalhe: { fatura: fatura.numero, valor, metodo: forma }, utilizadorId,
    });
    return { pagamento: get(`SELECT * FROM pagamentos_fornecedor WHERE id = ?`, [id]), fatura: carregarFatura(empresaId, faturaId), duplicada: false };
  });
}

export function anularPagamento({ empresaId, pagamentoId, utilizadorId, motivo }) {
  const razao = texto(motivo, "motivo", { obrigatorio: true, max: 300 });
  return transacao(() => {
    const pagamento = get(`SELECT * FROM pagamentos_fornecedor WHERE id = ? AND empresa_id = ?`, [pagamentoId, empresaId]);
    if (!pagamento) throw erro404("Pagamento nao encontrado.");
    if (pagamento.estado === "anulado") throw erro409("O pagamento ja esta anulado.");
    run(
      `UPDATE pagamentos_fornecedor SET estado = 'anulado', motivo_anulacao = ?, anulado_em = ? WHERE id = ?`,
      [razao, agora(), pagamentoId],
    );
    run(`DELETE FROM despesas WHERE empresa_id = ? AND referencia = ?`, [empresaId, `pagforn:${pagamentoId}`]);
    recalcularEstadoFatura(empresaId, pagamento.fatura_id);
    registarEvento({
      empresaId, entidade: "pagamento", entidadeId: pagamentoId, acao: "anular",
      estadoAnterior: "registado", estadoNovo: "anulado", detalhe: { motivo: razao }, utilizadorId,
    });
    return carregarFatura(empresaId, pagamento.fatura_id);
  });
}

/* ------------------------------------------------------------------------- */
/* Devolucoes ao fornecedor                                                  */
/* ------------------------------------------------------------------------- */

export function listarDevolucoes(empresaId, { fornecedorId = null, desde = null, ate = null } = {}) {
  const filtros = ["d.empresa_id = ?"];
  const params = [empresaId];
  if (fornecedorId) { filtros.push("d.fornecedor_id = ?"); params.push(fornecedorId); }
  if (desde) { filtros.push("substr(d.criado_em,1,10) >= ?"); params.push(desde); }
  if (ate) { filtros.push("substr(d.criado_em,1,10) <= ?"); params.push(ate); }
  const devolucoes = all(
    `SELECT d.*, f.nome AS fornecedor_nome, c.numero AS ordem_numero, u.nome AS utilizador_nome,
            (SELECT COUNT(*) FROM devolucoes_fornecedor_itens i WHERE i.devolucao_id = d.id) AS total_itens
       FROM devolucoes_fornecedor d
       JOIN fornecedores f ON f.id = d.fornecedor_id
       LEFT JOIN compras c ON c.id = d.compra_id
       LEFT JOIN utilizadores u ON u.id = d.utilizador_id
      WHERE ${filtros.join(" AND ")}
      ORDER BY d.criado_em DESC LIMIT 300`,
    params,
  );
  for (const devolucao of devolucoes) {
    devolucao.itens = all(
      `SELECT i.*, m.nome AS medicamento_nome, l.numero_lote
         FROM devolucoes_fornecedor_itens i
         JOIN medicamentos m ON m.id = i.medicamento_id
         LEFT JOIN lotes l ON l.id = i.lote_id
        WHERE i.devolucao_id = ? ORDER BY i.rowid`,
      [devolucao.id],
    );
  }
  return devolucoes;
}

export function criarDevolucao({
  empresaId, filialId, utilizadorId, fornecedorId, compraId = null, faturaId = null,
  motivoTipo, motivo, documento = null, itens = [], operacaoId = null,
}) {
  const fornecedor = fornecedorDaEmpresa(empresaId, fornecedorId);
  const tipo = String(motivoTipo ?? "");
  if (!["danificado", "incorrecto", "fora_validade", "recolhido", "outro"].includes(tipo)) {
    throw erro400("Motivo da devolucao invalido.");
  }
  const razao = texto(motivo, "motivo", { obrigatorio: true, max: 300 });
  if (!Array.isArray(itens) || itens.length === 0) throw erro400("Indique os lotes a devolver.");

  return transacao(() => {
    if (operacaoId) {
      const existente = get(
        `SELECT id FROM devolucoes_fornecedor WHERE empresa_id = ? AND operacao_id = ?`,
        [empresaId, operacaoId],
      );
      if (existente) {
        return { devolucao: get(`SELECT * FROM devolucoes_fornecedor WHERE id = ?`, [existente.id]), duplicada: true };
      }
    }
    const id = idNovo();
    const numero = proximoNumero(empresaId, filialId, "devolucao_fornecedor");
    let total = 0;
    const preparados = itens.map((item) => {
      const lote = get(`SELECT * FROM lotes WHERE id = ? AND empresa_id = ?`, [item.loteId, empresaId]);
      if (!lote) throw erro400("Lote invalido na devolucao.");
      const quantidade = inteiro(item.quantidade, "quantidade", { minimo: 1, obrigatorio: true });
      const disponivel = get(
        `SELECT COALESCE(SUM(quantidade),0) AS q FROM movimentos_stock
          WHERE lote_id = ? AND filial_id = ? AND empresa_id = ?`,
        [lote.id, filialId, empresaId],
      );
      const stock = Number(disponivel.q);
      if (stock < quantidade) {
        throw erro409(
          `Stock insuficiente no lote ${lote.numero_lote} para devolver ${quantidade} (disponivel: ${stock}).`,
          { codigo: "STOCK_INSUFICIENTE", lote: lote.numero_lote },
        );
      }
      const custo = Number(lote.preco_compra_centavos ?? 0);
      total += quantidade * custo;
      return { lote, quantidade, custo };
    });

    run(
      `INSERT INTO devolucoes_fornecedor
         (id, empresa_id, filial_id, fornecedor_id, compra_id, fatura_id, numero, motivo_tipo,
          motivo, documento, estado, total_centavos, operacao_id, utilizador_id, criado_em)
       VALUES (?,?,?,?,?,?,?,?,?,?,'registada',?,?,?,?)`,
      [id, empresaId, filialId, fornecedor.id, compraId, faturaId, numero, tipo, razao,
       documento, total, operacaoId, utilizadorId, agora()],
    );
    for (const linha of preparados) {
      run(
        `INSERT INTO devolucoes_fornecedor_itens
           (devolucao_id, medicamento_id, lote_id, quantidade, custo_unitario_centavos, total_centavos)
         VALUES (?,?,?,?,?,?)`,
        [id, linha.lote.medicamento_id, linha.lote.id, linha.quantidade, linha.custo, linha.quantidade * linha.custo],
      );
      registarMovimento({
        empresaId, filialId, medicamentoId: linha.lote.medicamento_id, loteId: linha.lote.id,
        tipo: "devolucao", quantidade: -linha.quantidade,
        motivo: `Devolucao ${numero} ao fornecedor ${fornecedor.nome}: ${razao}`,
        referenciaTipo: "devolucao_fornecedor", referenciaId: id,
        utilizadorId, operacaoId: operacaoId ? `${operacaoId}:${linha.lote.id}` : null,
      });
    }
    registarEvento({
      empresaId, entidade: "devolucao", entidadeId: id, acao: "criar", estadoNovo: "registada",
      detalhe: { numero, motivo: tipo, total, fornecedor: fornecedor.nome }, utilizadorId,
    });
    return { devolucao: get(`SELECT * FROM devolucoes_fornecedor WHERE id = ?`, [id]), duplicada: false };
  });
}

/* ------------------------------------------------------------------------- */
/* Painel, indicadores e relatorios                                          */
/* ------------------------------------------------------------------------- */

export function dashboardCompras(empresaId, { desde = null, ate = null, filialId = null } = {}) {
  const inicio = desde || `${hojeISO().slice(0, 7)}-01`;
  const fim = ate || hojeISO();
  const filtroFilial = filialId ? " AND c.filial_id = ?" : "";
  const paramsFilial = filialId ? [filialId] : [];

  const totais = get(
    `SELECT COUNT(*) AS total_compras,
            COALESCE(SUM(c.total_centavos),0) AS valor_total_centavos
       FROM compras c
      WHERE c.empresa_id = ? AND c.estado <> 'anulada'
        AND substr(c.criado_em,1,10) BETWEEN ? AND ? ${filtroFilial}`,
    [empresaId, inicio, fim, ...paramsFilial],
  );

  const porEstado = all(
    `SELECT c.estado, COUNT(*) AS quantidade, COALESCE(SUM(c.total_centavos),0) AS valor_centavos
       FROM compras c
      WHERE c.empresa_id = ? AND substr(c.criado_em,1,10) BETWEEN ? AND ? ${filtroFilial}
      GROUP BY c.estado`,
    [empresaId, inicio, fim, ...paramsFilial],
  );
  const estado = (nome) => porEstado.find((linha) => linha.estado === nome) ?? { quantidade: 0, valor_centavos: 0 };
  const pendentes = porEstado
    .filter((linha) => ESTADOS_ORDEM_ABERTA.includes(linha.estado))
    .reduce((soma, linha) => soma + Number(linha.quantidade), 0);

  const divida = get(
    `SELECT
       (SELECT COALESCE(SUM(ff.total_centavos),0) FROM faturas_fornecedor ff
         WHERE ff.empresa_id = ? AND ff.estado_pagamento <> 'anulada' ${filialId ? "AND ff.filial_id = ?" : ""}) AS faturado,
       (SELECT COALESCE(SUM(p.valor_centavos),0) FROM pagamentos_fornecedor p
         WHERE p.empresa_id = ? AND p.estado = 'registado' ${filialId ? "AND p.filial_id = ?" : ""}) AS pago`,
    [empresaId, ...paramsFilial, empresaId, ...paramsFilial],
  );

  const pagamentos = get(
    `SELECT COUNT(*) AS quantidade, COALESCE(SUM(valor_centavos),0) AS valor_centavos
       FROM pagamentos_fornecedor
      WHERE empresa_id = ? AND estado = 'registado' AND data_pagamento BETWEEN ? AND ? ${filialId ? "AND filial_id = ?" : ""}`,
    [empresaId, inicio, fim, ...paramsFilial],
  );

  const produtos = all(
    `SELECT m.id, m.nome, SUM(i.quantidade) AS quantidade,
            COALESCE(SUM(i.total_centavos),0) AS valor_centavos
       FROM itens_compra i
       JOIN compras c ON c.id = i.compra_id
       JOIN medicamentos m ON m.id = i.medicamento_id
      WHERE c.empresa_id = ? AND c.estado <> 'anulada'
        AND substr(c.criado_em,1,10) BETWEEN ? AND ? ${filtroFilial}
      GROUP BY m.id ORDER BY quantidade DESC LIMIT 10`,
    [empresaId, inicio, fim, ...paramsFilial],
  );

  const fornecedores = all(
    `SELECT f.id, f.nome, COUNT(*) AS encomendas, COALESCE(SUM(c.total_centavos),0) AS valor_centavos
       FROM compras c JOIN fornecedores f ON f.id = c.fornecedor_id
      WHERE c.empresa_id = ? AND c.estado <> 'anulada'
        AND substr(c.criado_em,1,10) BETWEEN ? AND ? ${filtroFilial}
      GROUP BY f.id ORDER BY valor_centavos DESC LIMIT 10`,
    [empresaId, inicio, fim, ...paramsFilial],
  );

  const serie = all(
    `SELECT substr(c.criado_em,1,7) AS mes, COUNT(*) AS encomendas,
            COALESCE(SUM(c.total_centavos),0) AS valor_centavos
       FROM compras c
      WHERE c.empresa_id = ? AND c.estado <> 'anulada' ${filtroFilial}
      GROUP BY mes ORDER BY mes DESC LIMIT 12`,
    [empresaId, ...paramsFilial],
  ).reverse();

  const devolucoes = get(
    `SELECT COUNT(*) AS quantidade, COALESCE(SUM(total_centavos),0) AS valor_centavos
       FROM devolucoes_fornecedor
      WHERE empresa_id = ? AND estado = 'registada' ${filialId ? "AND filial_id = ?" : ""}`,
    [empresaId, ...paramsFilial],
  );

  return {
    periodo: { desde: inicio, ate: fim, filial_id: filialId },
    indicadores: {
      total_compras: Number(totais.total_compras),
      valor_total_centavos: Number(totais.valor_total_centavos),
      pendentes,
      recebidas: Number(estado("recebida").quantidade),
      parciais: Number(estado("parcial").quantidade),
      canceladas: Number(estado("anulada").quantidade),
      divida_centavos: Math.max(0, Number(divida.faturado) - Number(divida.pago)),
      pagamentos_quantidade: Number(pagamentos.quantidade),
      pagamentos_centavos: Number(pagamentos.valor_centavos),
      devolucoes_quantidade: Number(devolucoes.quantidade),
      devolucoes_centavos: Number(devolucoes.valor_centavos),
    },
    por_estado: porEstado,
    produtos_mais_comprados: produtos,
    fornecedores_mais_utilizados: fornecedores,
    serie_mensal: serie,
  };
}

const RELATORIOS = {
  periodo: {
    titulo: "Compras por periodo",
    sql: (empresaId, { desde, ate, filialId }) => all(
      `SELECT c.numero AS documento, c.criado_em AS data, f.nome AS fornecedor,
              c.estado, c.total_centavos AS total_centavos
         FROM compras c JOIN fornecedores f ON f.id = c.fornecedor_id
        WHERE c.empresa_id = ? AND substr(c.criado_em,1,10) BETWEEN ? AND ?
          ${filialId ? "AND c.filial_id = ?" : ""}
        ORDER BY c.criado_em DESC`,
      [empresaId, desde, ate, ...(filialId ? [filialId] : [])],
    ),
  },
  fornecedor: {
    titulo: "Compras por fornecedor",
    sql: (empresaId, { desde, ate, filialId }) => all(
      `SELECT f.nome AS fornecedor, COUNT(*) AS encomendas,
              COALESCE(SUM(c.total_centavos),0) AS total_centavos,
              MAX(c.criado_em) AS ultima_compra
         FROM compras c JOIN fornecedores f ON f.id = c.fornecedor_id
        WHERE c.empresa_id = ? AND c.estado <> 'anulada' AND substr(c.criado_em,1,10) BETWEEN ? AND ?
          ${filialId ? "AND c.filial_id = ?" : ""}
        GROUP BY f.id ORDER BY total_centavos DESC`,
      [empresaId, desde, ate, ...(filialId ? [filialId] : [])],
    ),
  },
  produtos: {
    titulo: "Produtos mais comprados",
    sql: (empresaId, { desde, ate, filialId }) => all(
      `SELECT m.nome AS produto, SUM(i.quantidade) AS quantidade,
              COALESCE(SUM(i.total_centavos),0) AS total_centavos
         FROM itens_compra i
         JOIN compras c ON c.id = i.compra_id
         JOIN medicamentos m ON m.id = i.medicamento_id
        WHERE c.empresa_id = ? AND c.estado <> 'anulada' AND substr(c.criado_em,1,10) BETWEEN ? AND ?
          ${filialId ? "AND c.filial_id = ?" : ""}
        GROUP BY m.id ORDER BY quantidade DESC`,
      [empresaId, desde, ate, ...(filialId ? [filialId] : [])],
    ),
  },
  custos: {
    titulo: "Evolucao dos custos",
    sql: (empresaId, { desde, ate, filialId }) => all(
      `SELECT substr(c.criado_em,1,7) AS mes, COUNT(*) AS encomendas,
              COALESCE(SUM(c.total_centavos),0) AS total_centavos,
              COALESCE(SUM(i.quantidade),0) AS unidades
         FROM compras c LEFT JOIN itens_compra i ON i.compra_id = c.id
        WHERE c.empresa_id = ? AND c.estado <> 'anulada' AND substr(c.criado_em,1,10) BETWEEN ? AND ?
          ${filialId ? "AND c.filial_id = ?" : ""}
        GROUP BY mes ORDER BY mes`,
      [empresaId, desde, ate, ...(filialId ? [filialId] : [])],
    ),
  },
  dividas: {
    titulo: "Dividas a fornecedores",
    sql: (empresaId, { desde, ate, filialId }) => all(
      `SELECT f.nome AS fornecedor, ff.numero AS fatura, ff.data_emissao, ff.data_vencimento,
              ff.total_centavos,
              (SELECT COALESCE(SUM(p.valor_centavos),0) FROM pagamentos_fornecedor p
                WHERE p.fatura_id = ff.id AND p.estado = 'registado') AS pago_centavos,
              ff.total_centavos - (SELECT COALESCE(SUM(p.valor_centavos),0) FROM pagamentos_fornecedor p
                WHERE p.fatura_id = ff.id AND p.estado = 'registado') AS saldo_centavos,
              ff.estado_pagamento
         FROM faturas_fornecedor ff JOIN fornecedores f ON f.id = ff.fornecedor_id
        WHERE ff.empresa_id = ? AND ff.estado_pagamento <> 'anulada'
          AND ff.data_emissao BETWEEN ? AND ? ${filialId ? "AND ff.filial_id = ?" : ""}
        ORDER BY ff.data_vencimento`,
      [empresaId, desde, ate, ...(filialId ? [filialId] : [])],
    ),
  },
  pagamentos: {
    titulo: "Pagamentos efectuados",
    sql: (empresaId, { desde, ate, filialId }) => all(
      `SELECT p.data_pagamento, f.nome AS fornecedor, ff.numero AS fatura, p.metodo,
              p.referencia, p.valor_centavos, p.estado
         FROM pagamentos_fornecedor p
         JOIN fornecedores f ON f.id = p.fornecedor_id
         JOIN faturas_fornecedor ff ON ff.id = p.fatura_id
        WHERE p.empresa_id = ? AND p.data_pagamento BETWEEN ? AND ?
          ${filialId ? "AND p.filial_id = ?" : ""}
        ORDER BY p.data_pagamento DESC`,
      [empresaId, desde, ate, ...(filialId ? [filialId] : [])],
    ),
  },
  pendentes: {
    titulo: "Compras pendentes",
    sql: (empresaId, { desde, ate, filialId }) => all(
      `SELECT c.numero AS documento, c.criado_em AS data, f.nome AS fornecedor, c.estado,
              c.total_centavos,
              (SELECT COALESCE(SUM(i.quantidade),0) FROM itens_compra i WHERE i.compra_id = c.id) AS quantidade_pedida,
              (SELECT COALESCE(SUM(i.quantidade_recebida),0) FROM itens_compra i WHERE i.compra_id = c.id) AS quantidade_recebida
         FROM compras c JOIN fornecedores f ON f.id = c.fornecedor_id
        WHERE c.empresa_id = ? AND c.estado IN ('rascunho','pendente','parcial')
          AND substr(c.criado_em,1,10) BETWEEN ? AND ? ${filialId ? "AND c.filial_id = ?" : ""}
        ORDER BY c.criado_em`,
      [empresaId, desde, ate, ...(filialId ? [filialId] : [])],
    ),
  },
  devolucoes: {
    titulo: "Devolucoes a fornecedores",
    sql: (empresaId, { desde, ate, filialId }) => all(
      `SELECT d.numero, d.criado_em AS data, f.nome AS fornecedor, d.motivo_tipo, d.estado,
              d.total_centavos
         FROM devolucoes_fornecedor d JOIN fornecedores f ON f.id = d.fornecedor_id
        WHERE d.empresa_id = ? AND substr(d.criado_em,1,10) BETWEEN ? AND ?
          ${filialId ? "AND d.filial_id = ?" : ""}
        ORDER BY d.criado_em DESC`,
      [empresaId, desde, ate, ...(filialId ? [filialId] : [])],
    ),
  },
  recepcoes: {
    titulo: "Recepcoes parciais",
    sql: (empresaId, { desde, ate, filialId }) => all(
      `SELECT r.numero, r.criado_em AS data, c.numero AS encomenda, f.nome AS fornecedor,
              c.estado AS estado_encomenda,
              (SELECT COALESCE(SUM(i.quantidade),0) FROM itens_compra i WHERE i.compra_id = c.id) AS quantidade_pedida,
              (SELECT COALESCE(SUM(i.quantidade_recebida),0) FROM itens_compra i WHERE i.compra_id = c.id) AS quantidade_recebida
         FROM rececoes_compra r
         JOIN compras c ON c.id = r.compra_id
         JOIN fornecedores f ON f.id = c.fornecedor_id
        WHERE r.empresa_id = ? AND substr(r.criado_em,1,10) BETWEEN ? AND ?
          ${filialId ? "AND r.filial_id = ?" : ""}
        ORDER BY r.criado_em DESC`,
      [empresaId, desde, ate, ...(filialId ? [filialId] : [])],
    ),
  },
};

export function tiposRelatorio() {
  return Object.entries(RELATORIOS).map(([chave, valor]) => ({ chave, titulo: valor.titulo }));
}

export function relatorioCompras(empresaId, tipo, { desde = null, ate = null, filialId = null } = {}) {
  const definicao = RELATORIOS[tipo];
  if (!definicao) throw erro404("Relatorio desconhecido.");
  const inicio = desde || `${hojeISO().slice(0, 4)}-01-01`;
  const fim = ate || hojeISO();
  const linhas = definicao.sql(empresaId, { desde: inicio, ate: fim, filialId });
  return {
    tipo,
    titulo: definicao.titulo,
    periodo: { desde: inicio, ate: fim },
    colunas: linhas.length > 0 ? Object.keys(linhas[0]) : [],
    linhas,
    total_linhas: linhas.length,
  };
}
