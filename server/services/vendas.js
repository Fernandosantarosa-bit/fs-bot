import { all, get, run, transacao } from "../db.js";
import { erro400, erro403, erro404, erro409 } from "../erros.js";
import { proximoNumero } from "./numeracao.js";
import { alocarFEFO, registarMovimento, stockPorLote } from "./stock.js";
import { consumirReservas, registarAvaliacaoDevolucao } from "./stock-inteligente.js";
import { acumularPontosVenda, reverterPontosDevolucao, reverterPontosVenda } from "./clientes.js";
import {
  TIPOS_DOCUMENTO, exigirContribuinteCompleto, hashDoDocumento, registarEvento,
  reservarNumero, tipoValido, ultimoHash,
} from "./fiscal.js";

const METODOS_BASE = [
  "dinheiro", "transferencia", "multicaixa", "multicaixa_express", "tpa", "cartao", "credito", "outro",
];
const METODOS_ELECTRONICOS = ["transferencia", "multicaixa", "multicaixa_express", "tpa", "cartao"];
const LIMITE_DESCONTO_SEM_AUTORIZACAO_PCT = 10;

export const ETIQUETAS_METODOS = {
  dinheiro: "Dinheiro",
  transferencia: "Transferência bancária",
  multicaixa: "Multicaixa",
  multicaixa_express: "Multicaixa Express",
  tpa: "TPA",
  cartao: "Cartão",
  credito: "Crédito / conta corrente",
  outro: "Outro",
};

export function configuracoesPos(empresaId) {
  const config = get(`SELECT * FROM configuracoes_pos WHERE empresa_id = ?`, [empresaId]);
  let metodos = METODOS_BASE;
  if (config?.metodos_pagamento) {
    try {
      const lista = JSON.parse(config.metodos_pagamento);
      if (Array.isArray(lista) && lista.length > 0) {
        metodos = lista.filter((m) => METODOS_BASE.includes(m));
      }
    } catch {
      metodos = METODOS_BASE;
    }
  }
  return {
    limite_desconto_pct: Number(config?.limite_desconto_pct ?? LIMITE_DESCONTO_SEM_AUTORIZACAO_PCT),
    metodos_pagamento: metodos.length > 0 ? metodos : METODOS_BASE,
    validade_receita_dias: Number(config?.validade_receita_dias ?? 30),
  };
}

export function guardarConfiguracoesPos({ empresaId, limiteDescontoPct, metodosPagamento, validadeReceitaDias }) {
  const actual = configuracoesPos(empresaId);
  const limite = limiteDescontoPct === undefined ? actual.limite_desconto_pct : Number(limiteDescontoPct);
  if (!Number.isFinite(limite) || limite < 0 || limite > 100) throw erro400("Limite de desconto inválido (0 a 100).");
  let metodos = actual.metodos_pagamento;
  if (metodosPagamento !== undefined) {
    if (!Array.isArray(metodosPagamento) || metodosPagamento.length === 0) {
      throw erro400("Indique pelo menos um método de pagamento.");
    }
    const invalidos = metodosPagamento.filter((m) => !METODOS_BASE.includes(m));
    if (invalidos.length > 0) throw erro400(`Métodos de pagamento inválidos: ${invalidos.join(", ")}.`);
    metodos = metodosPagamento;
  }
  const validade = validadeReceitaDias === undefined ? actual.validade_receita_dias : Number(validadeReceitaDias);
  run(
    `INSERT INTO configuracoes_pos (empresa_id, limite_desconto_pct, metodos_pagamento, validade_receita_dias, actualizado_em)
     VALUES (?,?,?,?,?)
     ON CONFLICT(empresa_id) DO UPDATE SET limite_desconto_pct = excluded.limite_desconto_pct,
       metodos_pagamento = excluded.metodos_pagamento, validade_receita_dias = excluded.validade_receita_dias,
       actualizado_em = excluded.actualizado_em`,
    [empresaId, limite, JSON.stringify(metodos), validade, new Date().toISOString()],
  );
  return configuracoesPos(empresaId);
}

function registarEventoVenda({ empresaId, vendaId, acao, detalhe, utilizador }) {
  run(
    `INSERT INTO vendas_eventos (empresa_id, venda_id, acao, detalhe, utilizador_id, utilizador_nome)
     VALUES (?,?,?,?,?,?)`,
    [empresaId, vendaId, acao, detalhe ? JSON.stringify(detalhe) : null,
     utilizador?.id ?? null, utilizador?.nome ?? null],
  );
}

export function obterVenda(empresaId, vendaId) {
  const venda = get(
    `SELECT v.*, f.nome AS filial_nome, u.nome AS utilizador_nome, c.nome AS cliente_nome,
            c.nif AS cliente_nif, c.telefone AS cliente_telefone, cx.nome AS caixa_nome,
            r.numero AS receita_numero,
            d.tipo AS documento_tipo, d.numero AS documento_numero, d.serie AS documento_serie,
            d.estado AS documento_estado, d.emitido_em AS documento_emitido_em
       FROM vendas v
       LEFT JOIN filiais f ON f.id = v.filial_id
       LEFT JOIN utilizadores u ON u.id = v.utilizador_id
       LEFT JOIN clientes c ON c.id = v.cliente_id
       LEFT JOIN caixas cx ON cx.id = v.caixa_id
       LEFT JOIN receitas r ON r.id = v.receita_id
       LEFT JOIN documentos_fiscais d ON d.id = v.documento_fiscal_id
      WHERE v.id = ? AND v.empresa_id = ?`,
    [vendaId, empresaId],
  );
  if (!venda) throw erro404("Venda nao encontrada.");
  venda.itens = all(
    `SELECT i.*, m.dci, m.forma_farmaceutica, m.dosagem, l.numero_lote, l.data_validade,
            l.bloqueado AS lote_bloqueado
       FROM itens_venda i
       LEFT JOIN medicamentos m ON m.id = i.medicamento_id
       LEFT JOIN lotes l ON l.id = i.lote_id
      WHERE i.venda_id = ?`,
    [vendaId],
  );
  venda.pagamentos = all(
    `SELECT p.*, u.nome AS confirmado_por_nome FROM pagamentos p
       LEFT JOIN utilizadores u ON u.id = p.confirmado_por
      WHERE p.venda_id = ? ORDER BY p.criado_em`,
    [vendaId],
  );
  venda.devolucoes = all(
    `SELECT * FROM devolucoes_venda WHERE venda_id = ? AND empresa_id = ? ORDER BY criado_em DESC`,
    [vendaId, empresaId],
  );
  venda.eventos = all(
    `SELECT * FROM vendas_eventos WHERE venda_id = ? ORDER BY criado_em`,
    [vendaId],
  );
  return venda;
}

export function listarVendas(empresaId, filialId, { desde = null, ate = null, estado = null, termo = null, limite = 100 } = {}) {
  const filtros = ["v.empresa_id = ?"];
  const params = [empresaId];
  if (filialId) { filtros.push("v.filial_id = ?"); params.push(filialId); }
  if (termo) {
    const q = `%${String(termo).trim()}%`;
    filtros.push("(v.numero LIKE ? OR IFNULL(c.nome,'') LIKE ? OR IFNULL(u.nome,'') LIKE ?)");
    params.push(q, q, q);
  }
  if (desde) { filtros.push("date(v.criado_em) >= date(?)"); params.push(desde); }
  if (ate) { filtros.push("date(v.criado_em) <= date(?)"); params.push(ate); }
  if (estado) { filtros.push("v.estado = ?"); params.push(estado); }
  params.push(Math.min(Number(limite) || 100, 500));
  return all(
    `SELECT v.id, v.numero, v.total_centavos, v.desconto_centavos, v.estado, v.origem,
            v.estado_pagamento, v.devolvida_centavos, v.criado_em, v.sincronizada_em, v.operacao_id,
            v.documento_fiscal_id,
            u.nome AS utilizador_nome, c.nome AS cliente_nome, f.nome AS filial_nome,
            (SELECT COUNT(*) FROM itens_venda i WHERE i.venda_id = v.id) AS total_itens,
            (SELECT numero FROM documentos_fiscais d WHERE d.id = v.documento_fiscal_id) AS documento_numero
       FROM vendas v
       LEFT JOIN utilizadores u ON u.id = v.utilizador_id
       LEFT JOIN clientes c ON c.id = v.cliente_id
       LEFT JOIN filiais f ON f.id = v.filial_id
      WHERE ${filtros.join(" AND ")}
      ORDER BY v.criado_em DESC
      LIMIT ?`,
    params,
  );
}

/**
 * Cria uma venda com baixa de stock por lote (FEFO) e validacao integral no servidor.
 * operacaoId garante idempotencia: repetir a mesma operacao devolve a venda original.
 */
export function criarVenda({
  empresaId, filialId, utilizadorId, caixaId = null, clienteId = null,
  itens = [], pagamentos = [], descontoCentavos = 0, operacaoId,
  origem = "online", podeAutorizar = false, podeConfirmarPagamento = false,
  podeDispensarControlados = false, observacoes = null, receitaId = null,
  sincronizadaEm = null, utilizadorNome = null, reservaIds = [],
}) {
  if (!operacaoId || typeof operacaoId !== "string" || operacaoId.length < 8) {
    throw erro400("Identificador da operacao (operacaoId) e obrigatorio.");
  }
  if (!Array.isArray(itens) || itens.length === 0) {
    throw erro400("A venda tem de ter pelo menos um item.");
  }
  if (!filialId) throw erro400("Selecione a filial onde a venda e registada.");

  return transacao(() => {
    const existente = get(`SELECT id FROM vendas WHERE operacao_id = ?`, [operacaoId]);
    if (existente) {
      return { ...obterVenda(empresaId, existente.id), duplicada: true };
    }

    if (clienteId && !get(`SELECT id FROM clientes WHERE id = ? AND empresa_id = ?`, [clienteId, empresaId])) {
      throw erro400("Cliente invalido para esta farmacia.");
    }
    let receita = null;
    if (receitaId) {
      receita = get(`SELECT * FROM receitas WHERE id = ? AND empresa_id = ?`, [receitaId, empresaId]);
      if (!receita) throw erro400("Receita invalida para esta farmacia.");
      if (receita.estado !== "activa") throw erro409("A receita selecionada nao esta activa.");
      if (clienteId && receita.cliente_id && receita.cliente_id !== clienteId) {
        throw erro400("A receita pertence a outro cliente.");
      }
    }

    let subtotal = 0;
    const linhas = [];
    const exigeReceita = [];
    for (const item of itens) {
      const medicamento = get(
        `SELECT * FROM medicamentos WHERE id = ? AND empresa_id = ? AND ativo = 1`,
        [item.medicamentoId, empresaId],
      );
      if (!medicamento) throw erro400("Medicamento inexistente ou inactivo.", { medicamentoId: item.medicamentoId });

      const quantidade = Number(item.quantidade);
      if (!Number.isInteger(quantidade) || quantidade <= 0) {
        throw erro400(`Quantidade invalida para "${medicamento.nome}".`, { medicamentoId: medicamento.id });
      }
      const preco = Number(item.precoCentavos ?? medicamento.preco_venda_centavos);
      if (!Number.isInteger(preco) || preco < 0) {
        throw erro400(`Preco invalido para "${medicamento.nome}".`);
      }
      if (preco !== medicamento.preco_venda_centavos && !podeAutorizar) {
        throw erro403(`Alterar o preco de "${medicamento.nome}" requer autorizacao.`);
      }
      const descontoLinha = Number(item.descontoCentavos ?? 0);
      if (!Number.isInteger(descontoLinha) || descontoLinha < 0 || descontoExcedeLinha(descontoLinha, preco, quantidade)) {
        throw erro400(`Desconto invalido no item "${medicamento.nome}".`);
      }
      if (medicamento.controlado && !podeDispensarControlados) {
        throw erro403(`"${medicamento.nome}" e um medicamento controlado: a dispensa exige perfil autorizado.`);
      }
      if (medicamento.requer_receita || medicamento.controlado) exigeReceita.push(medicamento.nome);
      const regimeCodigo = item.regimeCodigo ? String(item.regimeCodigo).slice(0, 40) : null;
      const totalLinha = preco * quantidade - descontoLinha;
      subtotal += totalLinha;
      linhas.push({ medicamento, quantidade, preco, descontoLinha, totalLinha, regimeCodigo });
    }

    if (exigeReceita.length > 0 && !receita) {
      throw erro409(
        `Dispensa sujeita a receita: ${exigeReceita.join(", ")}. Registe ou selecione uma receita valida antes de concluir.`,
        { codigo: "RECEITA_OBRIGATORIA", medicamentos: exigeReceita },
      );
    }

    const desconto = Number(descontoCentavos) || 0;
    if (!Number.isInteger(desconto) || desconto < 0) throw erro400("Desconto invalido.");
    if (desconto > subtotal) throw erro400("O desconto nao pode exceder o subtotal.");
    const config = configuracoesPos(empresaId);
    if (subtotal > 0 && !podeAutorizar) {
      const percentagem = (desconto / subtotal) * 100;
      if (percentagem > config.limite_desconto_pct) {
        throw erro403(
          `Descontos superiores a ${config.limite_desconto_pct}% requerem autorizacao de gerente ou farmaceutico.`,
        );
      }
    }
    const total = subtotal - desconto;

    const listaPagamentos = Array.isArray(pagamentos) ? pagamentos : [];
    const normalizados = listaPagamentos.map((p) => {
      const metodo = String(p.metodo ?? "");
      if (!config.metodos_pagamento.includes(metodo)) {
        throw erro400(`Metodo de pagamento invalido ou desactivado: ${metodo || "(vazio)"}.`);
      }
      const valor = Number(p.valorCentavos);
      if (!Number.isInteger(valor) || valor <= 0) throw erro400("Valor de pagamento invalido.");
      const referencia = p.referencia ? String(p.referencia).trim().slice(0, 120) : null;
      let estado = "confirmado";
      if (METODOS_ELECTRONICOS.includes(metodo) || metodo === "credito" || metodo === "outro") {
        estado = p.confirmado === true && podeConfirmarPagamento ? "confirmado" : "pendente";
      }
      return {
        metodo, valor, referencia, estado,
        comprovativo: p.comprovativo ? String(p.comprovativo).slice(0, 200) : null,
        referenciaEstado: p.referenciaEstado ? String(p.referenciaEstado).slice(0, 40) : (estado === "confirmado" ? "confirmado" : "aguarda_confirmacao"),
      };
    });
    const totalPago = normalizados.reduce((soma, p) => soma + p.valor, 0);
    const totalDinheiro = normalizados.filter((p) => p.metodo === "dinheiro").reduce((soma, p) => soma + p.valor, 0);
    if (normalizados.length > 0) {
      if (totalPago < total) throw erro400("O valor pago e inferior ao total da venda.", { total, totalPago });
      const excesso = totalPago - total;
      if (excesso > 0 && totalDinheiro < excesso) {
        throw erro400("O troco so pode resultar de pagamento em dinheiro.", { total, totalPago, totalDinheiro });
      }
    }
    const estadoPagamento = normalizados.length > 0
      && normalizados.every((p) => p.estado === "confirmado")
      && totalPago >= total
      ? "confirmado"
      : "pendente";

    const numero = proximoNumero(empresaId, filialId, "venda");
    const vendaId = crypto.randomUUID().replace(/-/g, "");
    const agora = new Date().toISOString();
    const reservasValidas = Array.isArray(reservaIds)
      ? reservaIds.filter((r) => typeof r === "string" && r.length > 0)
      : [];
    const quantidadePorMedicamento = new Map();

    run(
      `INSERT INTO vendas
         (id, empresa_id, filial_id, caixa_id, cliente_id, utilizador_id, numero,
          subtotal_centavos, desconto_centavos, total_centavos, iva_centavos,
          estado, origem, operacao_id, sincronizada_em, observacoes, receita_id, estado_pagamento)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [vendaId, empresaId, filialId, caixaId, clienteId, utilizadorId, numero,
       subtotal, desconto, total, 0, "concluida", origem, operacaoId,
       sincronizadaEm ?? (origem === "offline" ? agora : null),
       observacoes ? String(observacoes).slice(0, 500) : null, receita?.id ?? null, estadoPagamento],
    );

    for (const linha of linhas) {
      const alocacoes = alocarFEFO({
        empresaId, filialId, medicamentoId: linha.medicamento.id,
        quantidade: linha.quantidade, nome: linha.medicamento.nome,
        reservaIds: reservasValidas,
      });
      quantidadePorMedicamento.set(
        linha.medicamento.id,
        (quantidadePorMedicamento.get(linha.medicamento.id) ?? 0) + linha.quantidade,
      );
      let descontoPendente = linha.descontoLinha;
      alocacoes.forEach((alocacao, indice) => {
        const descontoAlocado = indice === 0 ? descontoPendente : 0;
        descontoPendente -= descontoAlocado;
        const subtotalAlocado = linha.preco * alocacao.quantidade - descontoAlocado;
        run(
          `INSERT INTO itens_venda
             (venda_id, medicamento_id, lote_id, descricao, quantidade,
              preco_unitario_centavos, desconto_centavos, total_centavos, regime_codigo)
           VALUES (?,?,?,?,?,?,?,?,?)`,
          [vendaId, linha.medicamento.id, alocacao.lote_id,
           `${linha.medicamento.nome} — lote ${alocacao.numero_lote}`,
           alocacao.quantidade, linha.preco, descontoAlocado, subtotalAlocado, linha.regimeCodigo],
        );
        registarMovimento({
          empresaId, filialId, medicamentoId: linha.medicamento.id, loteId: alocacao.lote_id,
          tipo: "saida", quantidade: -alocacao.quantidade,
          motivo: `Venda ${numero}`, referenciaTipo: "venda", referenciaId: vendaId,
          utilizadorId, operacaoId,
        });
      });
    }

    if (reservasValidas.length > 0) {
      for (const [medicamentoId, quantidade] of quantidadePorMedicamento) {
        consumirReservas({
          empresaId, filialId, medicamentoId, quantidade, reservaIds: reservasValidas,
        });
      }
    }

    for (const p of normalizados) {
      run(
        `INSERT INTO pagamentos (venda_id, metodo, valor_centavos, referencia, estado, referencia_estado, comprovativo)
         VALUES (?,?,?,?,?,?,?)`,
        [vendaId, p.metodo, p.valor, p.referencia, p.estado, p.referenciaEstado, p.comprovativo],
      );
    }

    if (receita) {
      run(
        `UPDATE receitas SET estado = 'dispensada' WHERE id = ? AND estado = 'activa'`,
        [receita.id],
      );
    }
    if (clienteId) {
      try {
        acumularPontosVenda({
          empresaId, clienteId, vendaId, totalCentavos: total, utilizadorId,
        });
      } catch {
        /* fidelizacao nunca bloqueia a venda */
      }
    }
    registarEventoVenda({
      empresaId, vendaId, acao: "venda_concluida",
      detalhe: {
        total, estado_pagamento: estadoPagamento, origem,
        receita: receita?.numero ?? null, operador: utilizadorId,
      },
      utilizador: { id: utilizadorId, nome: utilizadorNome },
    });

    return {
      ...obterVenda(empresaId, vendaId),
      duplicada: false,
      troco_centavos: Math.max(0, totalPago - total),
    };
  });
}

function descontoExcedeLinha(desconto, preco, quantidade) {
  return desconto > preco * quantidade;
}

/** Anulacao auditavel: repoe o stock e marca a venda, sem eliminar registos. */
export function anularVenda({ empresaId, vendaId, utilizadorId, motivo, utilizadorNome = null, documento = null }) {
  if (!motivo || String(motivo).trim().length < 5) {
    throw erro400("Indique o motivo da anulacao (minimo 5 caracteres).");
  }
  return transacao(() => {
    const venda = get(`SELECT * FROM vendas WHERE id = ? AND empresa_id = ?`, [vendaId, empresaId]);
    if (!venda) throw erro404("Venda nao encontrada.");
    if (venda.estado === "anulada") throw erro409("Esta venda ja se encontra anulada.");
    if (venda.documento_fiscal_id) {
      throw erro409(
        "Esta venda tem um documento fiscal emitido e nao pode ser anulada. Emita uma nota de credito no modulo de facturacao.",
      );
    }

    const itens = all(`SELECT * FROM itens_venda WHERE venda_id = ?`, [vendaId]);
    for (const item of itens) {
      if (!item.lote_id) continue;
      const pendente = Number(item.quantidade) - Number(item.quantidade_devolvida ?? 0);
      if (pendente <= 0) continue;
      registarMovimento({
        empresaId, filialId: venda.filial_id, medicamentoId: item.medicamento_id,
        loteId: item.lote_id, tipo: "devolucao", quantidade: pendente,
        motivo: `Anulacao da venda ${venda.numero}: ${motivo}`,
        referenciaTipo: "anulacao", referenciaId: vendaId, utilizadorId,
      });
    }
    run(
      `UPDATE vendas SET estado = 'anulada', anulada_em = ?, anulada_por = ?, motivo_anulacao = ?,
         anulacao_documento = ? WHERE id = ?`,
      [new Date().toISOString(), utilizadorId, motivo,
       documento ? String(documento).slice(0, 120) : null, vendaId],
    );
    if (venda.cliente_id) {
      reverterPontosVenda({
        empresaId, vendaId, motivo: `Anulação da venda ${venda.numero}: ${motivo}`, utilizadorId,
      });
    }
    registarEventoVenda({
      empresaId, vendaId, acao: "venda_anulada", detalhe: { motivo, documento },
      utilizador: { id: utilizadorId, nome: utilizadorNome },
    });
    return obterVenda(empresaId, vendaId);
  });
}

/** Devolucao total ou parcial, com reposicao de stock no lote original. */
export function devolverVenda({
  empresaId, vendaId, utilizadorId, utilizadorNome = null, motivo, documento = null,
  itens = [], operacaoId = null, avaliar = true,
}) {
  if (!motivo || String(motivo).trim().length < 5) {
    throw erro400("Indique o motivo da devolucao (minimo 5 caracteres).");
  }
  if (!Array.isArray(itens) || itens.length === 0) {
    throw erro400("Selecione os artigos a devolver.");
  }
  return transacao(() => {
    if (operacaoId) {
      const existente = get(
        `SELECT * FROM devolucoes_venda WHERE operacao_id = ? AND empresa_id = ?`,
        [operacaoId, empresaId],
      );
      if (existente) return obterDevolucao(empresaId, existente.id);
    }
    const venda = get(`SELECT * FROM vendas WHERE id = ? AND empresa_id = ?`, [vendaId, empresaId]);
    if (!venda) throw erro404("Venda nao encontrada.");
    if (venda.estado === "anulada") throw erro409("A venda esta anulada; nao aceita devolucoes.");

    const linhasVenda = all(`SELECT * FROM itens_venda WHERE venda_id = ?`, [vendaId]);
    const porId = new Map(linhasVenda.map((l) => [l.id, l]));
    const devolucoes = [];
    let total = 0;
    for (const pedido of itens) {
      const linha = porId.get(pedido.itemVendaId);
      if (!linha) throw erro400("Artigo da venda invalido.", { itemVendaId: pedido.itemVendaId });
      const quantidade = Number(pedido.quantidade);
      if (!Number.isInteger(quantidade) || quantidade <= 0) throw erro400("Quantidade a devolver invalida.");
      const disponivel = Number(linha.quantidade) - Number(linha.quantidade_devolvida ?? 0);
      if (quantidade > disponivel) {
        throw erro409(`Quantidade a devolver excede o vendido em "${linha.descricao}".`, {
          disponivel, pedida: quantidade,
        });
      }
      const valor = Math.round((Number(linha.total_centavos) / Number(linha.quantidade)) * quantidade);
      total += valor;
      devolucoes.push({ linha, quantidade, valor });
    }

    const totalVendido = Number(venda.total_centavos) - Number(venda.devolvida_centavos ?? 0);
    if (total > totalVendido) {
      throw erro409("O valor da devolucao excede o valor ainda nao devolvido da venda.");
    }
    const numero = proximoNumero(empresaId, venda.filial_id, "devolucao_venda");
    const devolucaoId = crypto.randomUUID().replace(/-/g, "");
    const devolveTudo = devolucoes.every((d) =>
      Number(d.linha.quantidade_devolvida ?? 0) + d.quantidade >= Number(d.linha.quantidade));
    run(
      `INSERT INTO devolucoes_venda
         (id, empresa_id, filial_id, venda_id, numero, tipo, motivo, documento, total_centavos,
          operacao_id, utilizador_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [devolucaoId, empresaId, venda.filial_id, venda.id, numero, devolveTudo ? "total" : "parcial",
       String(motivo).slice(0, 300), documento ? String(documento).slice(0, 120) : null, total,
       operacaoId ?? null, utilizadorId],
    );
    for (const devolucao of devolucoes) {
      run(
        `INSERT INTO devolucoes_venda_itens
           (devolucao_id, item_venda_id, medicamento_id, lote_id, quantidade, valor_centavos)
         VALUES (?,?,?,?,?,?)`,
        [devolucaoId, devolucao.linha.id, devolucao.linha.medicamento_id, devolucao.linha.lote_id,
         devolucao.quantidade, devolucao.valor],
      );
      run(
        `UPDATE itens_venda SET quantidade_devolvida = COALESCE(quantidade_devolvida, 0) + ? WHERE id = ?`,
        [devolucao.quantidade, devolucao.linha.id],
      );
      if (devolucao.linha.lote_id) {
        if (avaliar) {
          registarAvaliacaoDevolucao({
            empresaId, filialId: venda.filial_id, vendaId: venda.id, devolucaoId,
            medicamentoId: devolucao.linha.medicamento_id, loteOriginalId: devolucao.linha.lote_id,
            quantidade: devolucao.quantidade, motivo, utilizadorId,
          });
        } else {
          registarMovimento({
            empresaId, filialId: venda.filial_id, medicamentoId: devolucao.linha.medicamento_id,
            loteId: devolucao.linha.lote_id, tipo: "devolucao", quantidade: devolucao.quantidade,
            motivo: `Devolucao ${numero} da venda ${venda.numero}: ${motivo}`,
            referenciaTipo: "devolucao_venda", referenciaId: devolucaoId, utilizadorId,
          });
          const lote = get(`SELECT * FROM lotes WHERE id = ?`, [devolucao.linha.lote_id]);
          const hoje = new Date().toISOString().slice(0, 10);
          if (lote && !lote.bloqueado && lote.data_validade < hoje) {
            run(`UPDATE lotes SET bloqueado = 1, motivo_bloqueio = ? WHERE id = ?`, [
              `Devolucao ${numero}: lote expirado, nao pode voltar a ser vendido.`, lote.id,
            ]);
          }
        }
      }
    }
    run(`UPDATE vendas SET devolvida_centavos = COALESCE(devolvida_centavos, 0) + ? WHERE id = ?`, [total, venda.id]);
    if (venda.cliente_id) {
      reverterPontosDevolucao({
        empresaId, vendaId: venda.id, devolucaoId, valorDevolvido: total, utilizadorId,
      });
    }
    registarEventoVenda({
      empresaId, vendaId, acao: "devolucao_registada",
      detalhe: { numero, total, tipo: devolveTudo ? "total" : "parcial", motivo },
      utilizador: { id: utilizadorId, nome: utilizadorNome },
    });
    return obterDevolucao(empresaId, devolucaoId);
  });
}

export function obterDevolucao(empresaId, devolucaoId) {
  const devolucao = get(
    `SELECT d.*, v.numero AS venda_numero, v.total_centavos AS venda_total_centavos,
            u.nome AS utilizador_nome
       FROM devolucoes_venda d
       LEFT JOIN vendas v ON v.id = d.venda_id
       LEFT JOIN utilizadores u ON u.id = d.utilizador_id
      WHERE d.id = ? AND d.empresa_id = ?`,
    [devolucaoId, empresaId],
  );
  if (!devolucao) throw erro404("Devolucao nao encontrada.");
  devolucao.itens = all(
    `SELECT di.*, m.nome AS medicamento_nome, l.numero_lote, l.data_validade
       FROM devolucoes_venda_itens di
       LEFT JOIN medicamentos m ON m.id = di.medicamento_id
       LEFT JOIN lotes l ON l.id = di.lote_id
      WHERE di.devolucao_id = ?`,
    [devolucaoId],
  );
  return devolucao;
}

export function listarDevolucoes(empresaId, { desde = null, ate = null, limite = 100 } = {}) {
  const filtros = ["d.empresa_id = ?"];
  const params = [empresaId];
  if (desde) { filtros.push("date(d.criado_em) >= date(?)"); params.push(desde); }
  if (ate) { filtros.push("date(d.criado_em) <= date(?)"); params.push(ate); }
  params.push(Math.min(Number(limite) || 100, 300));
  return all(
    `SELECT d.*, v.numero AS venda_numero, u.nome AS utilizador_nome
       FROM devolucoes_venda d
       LEFT JOIN vendas v ON v.id = d.venda_id
       LEFT JOIN utilizadores u ON u.id = d.utilizador_id
      WHERE ${filtros.join(" AND ")}
      ORDER BY d.criado_em DESC LIMIT ?`,
    params,
  );
}

/** Confirmacao efectiva de pagamento electronico, com registo de quem confirmou. */
export function confirmarPagamentoVenda({
  empresaId, vendaId, pagamentoId, utilizadorId, referencia = null, referenciaEstado = "confirmado",
}) {
  return transacao(() => {
    const pagamento = get(
      `SELECT p.* FROM pagamentos p JOIN vendas v ON v.id = p.venda_id
        WHERE p.id = ? AND p.venda_id = ? AND v.empresa_id = ?`,
      [pagamentoId, vendaId, empresaId],
    );
    if (!pagamento) throw erro404("Pagamento nao encontrado nesta venda.");
    if (pagamento.estado === "confirmado") throw erro409("Este pagamento ja esta confirmado.");
    if (pagamento.metodo === "dinheiro") throw erro400("Pagamentos em dinheiro sao confirmados no momento da venda.");
    run(
      `UPDATE pagamentos SET estado = 'confirmado', referencia = COALESCE(?, referencia),
         referencia_estado = ?, confirmado_em = ?, confirmado_por = ? WHERE id = ?`,
      [referencia ? String(referencia).slice(0, 120) : null, String(referenciaEstado).slice(0, 40),
       new Date().toISOString(), utilizadorId, pagamento.id],
    );
    const pendentes = get(
      `SELECT COUNT(*) AS total FROM pagamentos WHERE venda_id = ? AND estado <> 'confirmado'`,
      [vendaId],
    )?.total ?? 0;
    if (pendentes === 0) {
      run(`UPDATE vendas SET estado_pagamento = 'confirmado' WHERE id = ?`, [vendaId]);
    }
    registarEventoVenda({
      empresaId, vendaId, acao: "pagamento_confirmado",
      detalhe: { pagamentoId, metodo: pagamento.metodo, valor: pagamento.valor_centavos },
      utilizador: { id: utilizadorId },
    });
    return obterVenda(empresaId, vendaId);
  });
}

/* ---------------------------- VENDAS EM ESPERA ---------------------------- */

export function criarEspera({
  empresaId, filialId, utilizadorId, clienteId = null, itens = [], descontoCentavos = 0,
  observacoes = null, referencia = null,
}) {
  if (!Array.isArray(itens) || itens.length === 0) throw erro400("A venda em espera precisa de artigos.");
  if (clienteId && !get(`SELECT id FROM clientes WHERE id = ? AND empresa_id = ?`, [clienteId, empresaId])) {
    throw erro400("Cliente invalido.");
  }
  let total = 0;
  const normalizados = itens.map((i) => {
    const medicamento = get(`SELECT * FROM medicamentos WHERE id = ? AND empresa_id = ?`, [i.medicamentoId, empresaId]);
    if (!medicamento) throw erro400("Medicamento invalido na venda em espera.");
    const quantidade = Number(i.quantidade);
    if (!Number.isInteger(quantidade) || quantidade <= 0) throw erro400("Quantidade invalida.");
    const preco = Number(i.precoCentavos ?? medicamento.preco_venda_centavos);
    const desconto = Number(i.descontoCentavos ?? 0);
    total += preco * quantidade - desconto;
    return { medicamentoId: medicamento.id, nome: medicamento.nome, quantidade, precoCentavos: preco, descontoCentavos: desconto };
  });
  const numero = `ESP-${new Date().getFullYear()}-${String(
    (get(`SELECT COUNT(*) AS c FROM vendas_espera WHERE empresa_id = ?`, [empresaId])?.c ?? 0) + 1,
  ).padStart(5, "0")}`;
  const id = crypto.randomUUID().replace(/-/g, "");
  run(
    `INSERT INTO vendas_espera
       (id, empresa_id, filial_id, utilizador_id, cliente_id, referencia, itens,
        desconto_centavos, total_estimado_centavos, observacoes)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [id, empresaId, filialId, utilizadorId, clienteId, referencia ? String(referencia).slice(0, 80) : numero,
     JSON.stringify(normalizados), Number(descontoCentavos) || 0, total,
     observacoes ? String(observacoes).slice(0, 400) : null],
  );
  return obterEspera(empresaId, id);
}

export function obterEspera(empresaId, id) {
  const espera = get(
    `SELECT e.*, u.nome AS utilizador_nome, c.nome AS cliente_nome, r.nome AS retomada_por_nome
       FROM vendas_espera e
       LEFT JOIN utilizadores u ON u.id = e.utilizador_id
       LEFT JOIN utilizadores r ON r.id = e.retomada_por
       LEFT JOIN clientes c ON c.id = e.cliente_id
      WHERE e.id = ? AND e.empresa_id = ?`,
    [id, empresaId],
  );
  if (!espera) throw erro404("Venda em espera nao encontrada.");
  espera.itens = JSON.parse(espera.itens || "[]");
  return espera;
}

export function listarEsperas(empresaId, { estado = "em_espera", utilizadorId = null, todas = false } = {}) {
  const filtros = ["e.empresa_id = ?"];
  const params = [empresaId];
  if (estado) { filtros.push("e.estado = ?"); params.push(estado); }
  if (utilizadorId && !todas) { filtros.push("(e.utilizador_id = ? OR e.retomada_por = ?)"); params.push(utilizadorId, utilizadorId); }
  return all(
    `SELECT e.*, u.nome AS utilizador_nome, c.nome AS cliente_nome
       FROM vendas_espera e
       LEFT JOIN utilizadores u ON u.id = e.utilizador_id
       LEFT JOIN clientes c ON c.id = e.cliente_id
      WHERE ${filtros.join(" AND ")}
      ORDER BY e.criado_em DESC LIMIT 100`,
    params,
  ).map((e) => ({ ...e, itens: JSON.parse(e.itens || "[]") }));
}

export function retomarEspera({ empresaId, id, utilizadorId }) {
  const espera = obterEspera(empresaId, id);
  if (espera.estado !== "em_espera") throw erro409("Esta venda em espera ja foi retomada ou cancelada.");
  run(
    `UPDATE vendas_espera SET estado = 'retomada', retomada_por = ?, retomada_em = ? WHERE id = ?`,
    [utilizadorId, new Date().toISOString(), id],
  );
  return obterEspera(empresaId, id);
}

export function cancelarEspera({ empresaId, id, utilizadorId, motivo }) {
  if (!motivo || String(motivo).trim().length < 5) throw erro400("Indique o motivo do cancelamento.");
  const espera = obterEspera(empresaId, id);
  if (espera.estado !== "em_espera") throw erro409("Apenas vendas em espera podem ser canceladas.");
  run(
    `UPDATE vendas_espera SET estado = 'cancelada', motivo_cancelamento = ? WHERE id = ?`,
    [String(motivo).slice(0, 300), id],
  );
  return obterEspera(empresaId, id);
}

/* ------------------------------- CATALOGO -------------------------------- */

/** Pesquisa de catalogo para o POS (nome, DCI, principio activo ou codigo de barras). */
export function pesquisarCatalogo(empresaId, filialId, termo, { categoriaId = null, limite = 25 } = {}) {
  const q = `%${String(termo ?? "").trim()}%`;
  const filtros = ["m.empresa_id = ?", "m.ativo = 1"];
  const params = [empresaId];
  if (termo) {
    filtros.push("(m.nome LIKE ? OR IFNULL(m.dci,'') LIKE ? OR IFNULL(m.principio_activo,'') LIKE ? OR IFNULL(m.codigo_barras,'') LIKE ? OR IFNULL(m.codigo_interno,'') LIKE ?)");
    params.push(q, q, q, q, q);
  }
  if (categoriaId) { filtros.push("m.categoria_id = ?"); params.push(categoriaId); }
  return all(
    `SELECT m.id, m.nome, m.dci, m.principio_activo, m.codigo_barras, m.codigo_interno,
            m.dosagem, m.forma_farmaceutica, m.apresentacao, m.concentracao, m.fabricante,
            m.preco_venda_centavos, m.stock_minimo, m.requer_receita, m.controlado, m.dispensa_classificada,
            m.categoria_controlo, m.imagem_url, c.nome AS categoria, c.id AS categoria_id,
            (SELECT COALESCE(SUM(ms.quantidade),0)
               FROM movimentos_stock ms JOIN lotes l ON l.id = ms.lote_id
              WHERE ms.medicamento_id = m.id AND ms.filial_id = ?
                AND l.data_validade >= date('now') AND l.bloqueado = 0 AND COALESCE(l.estado_lote,'activo') = 'activo') AS stock_valido
       FROM medicamentos m
       LEFT JOIN categorias c ON c.id = m.categoria_id
      WHERE ${filtros.join(" AND ")}
      ORDER BY m.nome
      LIMIT ?`,
    [filialId, ...params, Math.min(Number(limite) || 25, 100)],
  );
}

export function categoriasPos(empresaId) {
  return all(
    `SELECT c.id, c.nome, COUNT(m.id) AS total
       FROM categorias c LEFT JOIN medicamentos m ON m.categoria_id = c.id AND m.ativo = 1
      WHERE c.empresa_id = ? GROUP BY c.id, c.nome ORDER BY c.nome`,
    [empresaId],
  );
}

export function lotesVenda(empresaId, filialId, medicamentoId) {
  const hoje = new Date().toISOString().slice(0, 10);
  return stockPorLote(empresaId, filialId, medicamentoId)
    .filter((l) => Number(l.quantidade) > 0 && Number(l.bloqueado) === 0 && l.data_validade >= hoje)
    .sort((a, b) => String(a.data_validade).localeCompare(String(b.data_validade)))
    .map((l) => ({
      lote_id: l.lote_id ?? l.id,
      numero_lote: l.numero_lote,
      data_validade: l.data_validade,
      quantidade: l.quantidade,
      dias_para_expirar: Math.ceil((new Date(l.data_validade) - new Date(hoje)) / 86400000),
    }));
}

/* --------------------------------- PAINEL -------------------------------- */

export function painelVendas(empresaId, { desde = null, ate = null, filialId = null } = {}) {
  const hoje = new Date().toISOString().slice(0, 10);
  const inicioMes = `${hoje.slice(0, 7)}-01`;
  const de = desde ? String(desde).slice(0, 10) : inicioMes;
  const ateFinal = ate ? String(ate).slice(0, 10) : hoje;
  const filtroFilial = filialId ? " AND v.filial_id = ?" : "";
  const paramsFilial = filialId ? [filialId] : [];

  const resumo = (condicao, params) => get(
    `SELECT COUNT(*) AS transaccoes, COALESCE(SUM(v.total_centavos),0) AS total
       FROM vendas v WHERE v.empresa_id = ? AND v.estado = 'concluida' ${condicao} ${filtroFilial}`,
    [empresaId, ...params, ...paramsFilial],
  );

  const doDia = resumo("AND date(v.criado_em) = date(?)", [hoje]);
  const doMes = resumo("AND date(v.criado_em) >= date(?) AND date(v.criado_em) <= date(?)", [inicioMes, hoje]);
  const periodo = resumo("AND date(v.criado_em) >= date(?) AND date(v.criado_em) <= date(?)", [de, ateFinal]);

  const metodos = all(
    `SELECT p.metodo, COUNT(DISTINCT v.id) AS vendas, COALESCE(SUM(p.valor_centavos),0) AS total
       FROM pagamentos p JOIN vendas v ON v.id = p.venda_id
      WHERE v.empresa_id = ? AND v.estado = 'concluida'
        AND date(v.criado_em) >= date(?) AND date(v.criado_em) <= date(?) ${filtroFilial}
      GROUP BY p.metodo ORDER BY total DESC`,
    [empresaId, de, ateFinal, ...paramsFilial],
  );

  const produtos = all(
    `SELECT i.medicamento_id, m.nome, SUM(i.quantidade) AS quantidade,
            COALESCE(SUM(i.total_centavos),0) AS total
       FROM itens_venda i JOIN vendas v ON v.id = i.venda_id
       LEFT JOIN medicamentos m ON m.id = i.medicamento_id
      WHERE v.empresa_id = ? AND v.estado = 'concluida'
        AND date(v.criado_em) >= date(?) AND date(v.criado_em) <= date(?) ${filtroFilial}
      GROUP BY i.medicamento_id, m.nome ORDER BY quantidade DESC LIMIT 10`,
    [empresaId, de, ateFinal, ...paramsFilial],
  );

  const operadores = all(
    `SELECT v.utilizador_id, u.nome AS utilizador_nome, COUNT(*) AS vendas,
            COALESCE(SUM(v.total_centavos),0) AS total
       FROM vendas v LEFT JOIN utilizadores u ON u.id = v.utilizador_id
      WHERE v.empresa_id = ? AND v.estado = 'concluida'
        AND date(v.criado_em) >= date(?) AND date(v.criado_em) <= date(?) ${filtroFilial}
      GROUP BY v.utilizador_id, u.nome ORDER BY total DESC`,
    [empresaId, de, ateFinal, ...paramsFilial],
  );

  const devolucoes = get(
    `SELECT COUNT(*) AS total, COALESCE(SUM(d.total_centavos),0) AS valor
       FROM devolucoes_venda d
      WHERE d.empresa_id = ? AND date(d.criado_em) >= date(?) AND date(d.criado_em) <= date(?)`,
    [empresaId, de, ateFinal],
  );

  const pendentes = get(
    `SELECT COUNT(*) AS total, COALESCE(SUM(v.total_centavos),0) AS valor
       FROM vendas v WHERE v.empresa_id = ? AND v.estado = 'concluida'
        AND v.estado_pagamento <> 'confirmado' ${filtroFilial}`,
    [empresaId, ...paramsFilial],
  );
  const emEspera = get(
    `SELECT COUNT(*) AS total FROM vendas_espera e
      WHERE e.empresa_id = ? AND e.estado = 'em_espera' ${filialId ? "AND e.filial_id = ?" : ""}`,
    [empresaId, ...paramsFilial],
  );

  const serie = all(
    `SELECT date(v.criado_em) AS dia, COUNT(*) AS vendas, COALESCE(SUM(v.total_centavos),0) AS total
       FROM vendas v WHERE v.empresa_id = ? AND v.estado = 'concluida'
        AND date(v.criado_em) >= date(?) AND date(v.criado_em) <= date(?) ${filtroFilial}
      GROUP BY date(v.criado_em) ORDER BY dia`,
    [empresaId, de, ateFinal, ...paramsFilial],
  );

  return {
    periodo: { desde: de, ate: ateFinal },
    hoje: doDia,
    mes: doMes,
    periodo_resumo: periodo,
    ticket_medio_centavos: periodo.transaccoes > 0 ? Math.round(periodo.total / periodo.transaccoes) : 0,
    metodos_pagamento: metodos,
    produtos_mais_vendidos: produtos,
    operadores,
    devolucoes,
    pendentes: { ...pendentes, vendas_em_espera: emEspera.total },
    serie_diaria: serie,
  };
}

export function historicoCliente(empresaId, clienteId) {
  const cliente = get(
    `SELECT id, nome, nif, telefone, email, endereco, criado_em FROM clientes WHERE id = ? AND empresa_id = ?`,
    [clienteId, empresaId],
  );
  if (!cliente) throw erro404("Cliente nao encontrado.");
  const vendas = all(
    `SELECT v.id, v.numero, v.total_centavos, v.estado, v.estado_pagamento, v.criado_em,
            v.documento_fiscal_id, d.numero AS documento_numero, d.tipo AS documento_tipo
       FROM vendas v LEFT JOIN documentos_fiscais d ON d.id = v.documento_fiscal_id
      WHERE v.empresa_id = ? AND v.cliente_id = ? ORDER BY v.criado_em DESC LIMIT 100`,
    [empresaId, clienteId],
  );
  const devolucoes = all(
    `SELECT d.*, v.numero AS venda_numero FROM devolucoes_venda d
       JOIN vendas v ON v.id = d.venda_id
      WHERE d.empresa_id = ? AND v.cliente_id = ? ORDER BY d.criado_em DESC LIMIT 100`,
    [empresaId, clienteId],
  );
  const documentos = all(
    `SELECT d.id, d.tipo, d.serie, d.numero, d.total_centavos, d.estado, d.emitido_em
       FROM documentos_fiscais d JOIN vendas v ON v.documento_fiscal_id = d.id
      WHERE v.empresa_id = ? AND v.cliente_id = ? ORDER BY d.emitido_em DESC LIMIT 100`,
    [empresaId, clienteId],
  );
  const saldo = get(
    `SELECT COALESCE(SUM(v.total_centavos),0) AS valor FROM vendas v
      WHERE v.empresa_id = ? AND v.cliente_id = ? AND v.estado = 'concluida'
        AND v.estado_pagamento <> 'confirmado'`,
    [empresaId, clienteId],
  );
  return {
    cliente,
    vendas,
    devolucoes,
    documentos,
    saldo_pendente_centavos: saldo?.valor ?? 0,
    total_compras_centavos: vendas
      .filter((v) => v.estado === "concluida")
      .reduce((soma, v) => soma + v.total_centavos, 0),
  };
}

/* --------------------------- DOCUMENTO FISCAL ---------------------------- */

/**
 * Emite o documento fiscal da venda a partir das linhas reais.
 * Usa apenas a configuracao fiscal existente; nunca inventa series, regimes,
 * numeros, hashes de validacao ou respostas da AGT.
 */
export function emitirDocumentoVenda({
  empresaId, vendaId, utilizador, tipo = "factura_recibo", serieId = null,
  adquirenteNome = null, adquirenteNif = null, regimeCodigo = null,
  motivoIsencao = null, localOperacao = null,
}) {
  const tipoDocumento = String(tipo || "").trim();
  if (!tipoValido(tipoDocumento)) throw erro400("Tipo de documento fiscal invalido.");

  return transacao(() => {
    const venda = obterVenda(empresaId, vendaId);
    if (venda.estado !== "concluida") throw erro409("Apenas vendas concluidas podem gerar documento fiscal.");
    if (venda.documento_fiscal_id) throw erro409("Esta venda ja tem documento fiscal emitido.");
    if (venda.itens.length === 0) throw erro400("A venda nao tem linhas.");

    const contribuinte = exigirContribuinteCompleto(empresaId);
    const cliente = venda.cliente_id
      ? get(`SELECT * FROM clientes WHERE id = ? AND empresa_id = ?`, [venda.cliente_id, empresaId])
      : null;
    const nome = String(cliente?.nome ?? adquirenteNome ?? "").trim();
    const nif = String(cliente?.nif ?? adquirenteNif ?? "").trim() || null;
    if (!nome) throw erro400("Indique o adquirente do documento fiscal.");
    if (tipoDocumento === "factura" && !nif) throw erro400("A factura exige o NIF do adquirente.");

    const regimes = all(`SELECT * FROM regimes_fiscais WHERE empresa_id = ? AND activo = 1`, [empresaId]);
    const porCodigo = new Map(regimes.map((r) => [r.codigo, r]));
    const ano = Number(new Date().toISOString().slice(0, 4));
    let serie = null;
    if (serieId) {
      serie = get(
        `SELECT * FROM series_fiscais WHERE id = ? AND empresa_id = ? AND activo = 1`,
        [serieId, empresaId],
      );
      if (!serie) throw erro400("Serie fiscal invalida ou inactiva.");
      if (serie.tipo_documento !== tipoDocumento) throw erro400("A serie pertence a outro tipo de documento.");
      if (Number(serie.ano) !== ano) throw erro400(`A serie selecionada nao pertence ao ano ${ano}.`);
    } else {
      const series = all(
        `SELECT * FROM series_fiscais WHERE empresa_id = ? AND tipo_documento = ? AND ano = ? AND activo = 1
          ORDER BY criado_em LIMIT 2`,
        [empresaId, tipoDocumento, ano],
      );
      if (series.length !== 1) {
        throw erro400(
          series.length === 0
            ? "Nao existe serie fiscal activa para este tipo de documento no ano corrente. Configure-a em Facturacao."
            : "Existe mais de uma serie fiscal activa; selecione a serie.",
        );
      }
      serie = series[0];
    }

    const linhas = [];
    let descontoRestante = Number(venda.desconto_centavos ?? 0);
    venda.itens.forEach((item, indice) => {
      const codigoRegime = item.regime_codigo || regimeCodigo || null;
      let taxa = 0;
      let motivo = null;
      if (codigoRegime) {
        const regime = porCodigo.get(codigoRegime);
        if (!regime) throw erro400(`Regime fiscal "${codigoRegime}" nao configurado nesta farmacia.`);
        taxa = Number(regime.taxa_percentagem);
        motivo = regime.motivo_nao_liquidacao ?? null;
      } else if (motivoIsencao) {
        motivo = String(motivoIsencao).slice(0, 180);
      } else {
        throw erro400(
          `Linha ${indice + 1}: indique o regime fiscal do produto ou o motivo legal de nao liquidacao. ` +
          "O LUGAFARMA nao assume o tratamento fiscal dos medicamentos.",
        );
      }
      let valor = Number(item.total_centavos);
      if (descontoRestante > 0) {
        const parte = indice === venda.itens.length - 1
          ? descontoRestante
          : Math.min(descontoRestante, Math.round((venda.desconto_centavos * valor) / Math.max(1, venda.subtotal_centavos)));
        valor -= parte;
        descontoRestante -= parte;
      }
      const base = taxa > 0 ? Math.round((valor * 100) / (100 + taxa)) : valor;
      const imposto = valor - base;
      linhas.push({
        descricao: item.descricao,
        quantidade: Number(item.quantidade),
        precoUnitarioCentavos: Math.round(valor / Number(item.quantidade)),
        baseCentavos: base,
        impostoCentavos: imposto,
        totalCentavos: valor,
        taxa,
        regimeCodigo: codigoRegime,
        motivoIsencao: motivo,
      });
    });

    const subtotal = linhas.reduce((s, l) => s + l.baseCentavos, 0);
    const impostoTotal = linhas.reduce((s, l) => s + l.impostoCentavos, 0);
    const total = linhas.reduce((s, l) => s + l.totalCentavos, 0);
    const { sequencial, numero } = reservarNumero(serie.id, empresaId);
    const hashAnterior = ultimoHash(empresaId);
    const emitidoEm = new Date().toISOString();
    const dataEmissao = emitidoEm.slice(0, 10);
    const hash = hashDoDocumento({
      empresa: contribuinte.nif,
      tipo: tipoDocumento,
      serie: serie.prefixo,
      ano: serie.ano,
      numero: sequencial,
      data: dataEmissao,
      adquirente: nif,
      total,
      imposto: impostoTotal,
      moeda: "AOA",
    }, hashAnterior);
    const documentoId = crypto.randomUUID().replace(/-/g, "");
    const formaPagamento = (venda.pagamentos ?? []).map((p) => p.metodo).join(",") || null;
    run(
      `INSERT INTO documentos_fiscais
         (id, empresa_id, filial_id, estabelecimento_id, serie_id, tipo, serie, numero, numero_sequencial,
          ano, data_emissao, emitido_em, local_operacao, adquirente_nome, adquirente_nif, adquirente_endereco,
          adquirente_telefone, adquirente_email, moeda, subtotal_centavos, imposto_centavos, total_centavos,
          estado, hash_integridade, hash_anterior, software_nome, software_versao, utilizador_id, utilizador_nome,
          venda_id, forma_pagamento)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [documentoId, empresaId, venda.filial_id, serie.estabelecimento_id, serie.id, tipoDocumento,
       serie.prefixo, numero, sequencial, serie.ano, dataEmissao, emitidoEm,
       localOperacao ? String(localOperacao).slice(0, 180) : contribuinte.sede_fiscal ?? null,
       nome, nif, cliente?.endereco ?? null, cliente?.telefone ?? null, cliente?.email ?? null,
       "AOA", subtotal, impostoTotal, total, "emitido", hash, hashAnterior,
       contribuinte.software_nome, contribuinte.software_versao, utilizador.id, utilizador.nome,
       venda.id, formaPagamento],
    );
    linhas.forEach((linha, indice) => {
      run(
        `INSERT INTO documentos_fiscais_linhas
           (documento_id, ordem, descricao, quantidade_milesimos, unidade, preco_unitario_centavos,
            desconto_centavos, regime_codigo, taxa_imposto, motivo_isencao, base_centavos, imposto_centavos, total_centavos)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [documentoId, indice + 1, linha.descricao, linha.quantidade * 1000, "UN",
         linha.precoUnitarioCentavos, 0, linha.regimeCodigo, linha.taxa, linha.motivoIsencao,
         linha.baseCentavos, linha.impostoCentavos, linha.totalCentavos],
      );
    });
    run(`UPDATE vendas SET documento_fiscal_id = ? WHERE id = ?`, [documentoId, venda.id]);
    registarEvento({
      documentoId, empresaId, acao: "emitir", estadoNovo: "emitido",
      motivo: `Documento da venda ${venda.numero}`, utilizador,
    });
    registarEventoVenda({
      empresaId, vendaId: venda.id, acao: "documento_emitido",
      detalhe: { documentoId, numero, tipo: tipoDocumento }, utilizador,
    });
    return {
      documento: get(`SELECT * FROM documentos_fiscais WHERE id = ?`, [documentoId]),
      linhas: all(`SELECT * FROM documentos_fiscais_linhas WHERE documento_id = ? ORDER BY ordem`, [documentoId]),
      venda: obterVenda(empresaId, venda.id),
      aviso:
        "Documento emitido localmente com numeracao e hash internos. A validacao pela AGT so deve ser registada " +
        "apos confirmacao oficial; este sistema nao simula essa confirmacao.",
      tipos: Object.entries(TIPOS_DOCUMENTO).map(([chave, valor]) => ({ chave, ...valor })),
    };
  });
}
