import { all, get, hojeISO, novoId, run, transacao } from "../db.js";
import { dataISO, erro400, erro404, erro409, inteiro, texto } from "../erros.js";
import { proximoNumero } from "./numeracao.js";
import {
  alocarFEFO, estadoComercialLote, inventarioFilial, lotesFEFO,
  registarMovimento, stockFisicoLote, stockPorLote,
} from "./stock.js";

const num = (v) => Number(v ?? 0);
const agora = () => new Date().toISOString();
const id = () => novoId();

/* ------------------------------- ARMAZÉNS -------------------------------- */

export function armazemPrincipal(empresaId, filialId) {
  const existente = get(
    `SELECT * FROM armazens WHERE empresa_id = ? AND filial_id = ? AND codigo = 'PRINCIPAL'`,
    [empresaId, filialId],
  );
  if (existente) return existente;
  const filial = get(`SELECT * FROM filiais WHERE id = ? AND empresa_id = ?`, [filialId, empresaId]);
  if (!filial) throw erro404("Filial não encontrada.");
  const armazemId = `arm-${filialId}`;
  run(
    `INSERT OR IGNORE INTO armazens (id, empresa_id, filial_id, nome, codigo, tipo, criado_em, actualizado_em)
     VALUES (?,?,?,?,?,'principal',?,?)`,
    [armazemId, empresaId, filialId, "Armazém principal", "PRINCIPAL", agora(), agora()],
  );
  run(
    `INSERT OR IGNORE INTO locais_stock (id, empresa_id, filial_id, nome, tipo, armazem_id, codigo, ativo, actualizado_em)
     VALUES (?,?,?,?, 'armazem', ?, 'PRINCIPAL', 1, ?)`,
    [`loc-${filialId}`, empresaId, filialId, "Armazém principal", armazemId, agora()],
  );
  return get(`SELECT * FROM armazens WHERE id = ?`, [armazemId]);
}

export function listarArmazens(empresaId, filialId) {
  armazemPrincipal(empresaId, filialId);
  return all(
    `SELECT a.*, f.nome AS filial_nome, u.nome AS responsavel_nome,
            (SELECT COUNT(*) FROM locais_stock l WHERE l.armazem_id = a.id AND l.ativo = 1) AS total_locais,
            COALESCE((
              SELECT SUM(ms.quantidade) FROM movimentos_stock ms
               WHERE ms.empresa_id = a.empresa_id AND ms.filial_id = a.filial_id
                 AND (ms.armazem_id = a.id OR (ms.armazem_id IS NULL AND a.codigo = 'PRINCIPAL'))
            ),0) AS stock_fisico,
            COALESCE((
              SELECT SUM(ms.quantidade) FROM movimentos_stock ms
                JOIN lotes l ON l.id = ms.lote_id
               WHERE ms.empresa_id = a.empresa_id AND ms.filial_id = a.filial_id
                 AND (ms.armazem_id = a.id OR (ms.armazem_id IS NULL AND a.codigo = 'PRINCIPAL'))
                 AND l.data_validade >= ?
                 AND l.bloqueado = 0 AND COALESCE(l.estado_lote,'activo') = 'activo'
            ),0) AS stock_disponivel
       FROM armazens a
       JOIN filiais f ON f.id = a.filial_id
       LEFT JOIN utilizadores u ON u.id = a.responsavel_id
      WHERE a.empresa_id = ? AND a.filial_id = ?
      ORDER BY CASE WHEN a.codigo = 'PRINCIPAL' THEN 0 ELSE 1 END, a.nome`,
    [hojeISO(), empresaId, filialId],
  );
}

export function criarArmazem({ empresaId, filialId, nome, codigo, tipo, endereco, responsavelId, utilizadorId }) {
  const filial = get(`SELECT id FROM filiais WHERE id = ? AND empresa_id = ?`, [filialId, empresaId]);
  if (!filial) throw erro400("Filial inválida para o armazém.");
  const nomeLimpo = texto(nome, "nome", { obrigatorio: true, max: 120 });
  const codigoLimpo = String(texto(codigo, "codigo", { obrigatorio: true, max: 30 })).toUpperCase();
  if (get(`SELECT id FROM armazens WHERE empresa_id = ? AND filial_id = ? AND codigo = ?`, [empresaId, filialId, codigoLimpo])) {
    throw erro409("Já existe um armazém com este código nesta filial.");
  }
  const armazemId = id();
  run(
    `INSERT INTO armazens (id, empresa_id, filial_id, nome, codigo, tipo, endereco, responsavel_id, criado_em, actualizado_em)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [armazemId, empresaId, filialId, nomeLimpo, codigoLimpo, texto(tipo, "tipo", { max: 30 }) ?? "secundario",
     texto(endereco, "endereco", { max: 300 }), responsavelId ?? utilizadorId ?? null, agora(), agora()],
  );
  return get(`SELECT * FROM armazens WHERE id = ?`, [armazemId]);
}

export function actualizarArmazem({ empresaId, armazemId, dados = {} }) {
  const armazem = get(`SELECT * FROM armazens WHERE id = ? AND empresa_id = ?`, [armazemId, empresaId]);
  if (!armazem) throw erro404("Armazém não encontrado.");
  const nome = dados.nome === undefined ? armazem.nome : texto(dados.nome, "nome", { obrigatorio: true, max: 120 });
  const endereco = dados.endereco === undefined ? armazem.endereco : texto(dados.endereco, "endereco", { max: 300 });
  const tipo = dados.tipo === undefined ? armazem.tipo : (texto(dados.tipo, "tipo", { max: 30 }) ?? armazem.tipo);
  const ativo = dados.ativo === undefined ? armazem.ativo : (dados.ativo ? 1 : 0);
  const responsavelId = dados.responsavelId === undefined ? armazem.responsavel_id : dados.responsavelId;
  run(
    `UPDATE armazens SET nome = ?, endereco = ?, tipo = ?, ativo = ?, responsavel_id = ?, actualizado_em = ? WHERE id = ?`,
    [nome, endereco, tipo, ativo, responsavelId ?? null, agora(), armazemId],
  );
  return get(`SELECT * FROM armazens WHERE id = ?`, [armazemId]);
}

export function listarLocais(empresaId, filialId, armazemId = null) {
  return all(
    `SELECT l.*, a.nome AS armazem_nome, u.nome AS responsavel_nome
       FROM locais_stock l
       LEFT JOIN armazens a ON a.id = l.armazem_id
       LEFT JOIN utilizadores u ON u.id = l.responsavel_id
      WHERE l.empresa_id = ? AND l.filial_id = ? ${armazemId ? "AND l.armazem_id = ?" : ""}
      ORDER BY a.nome, l.corredor, l.prateleira, l.posicao, l.nome`,
    armazemId ? [empresaId, filialId, armazemId] : [empresaId, filialId],
  );
}

export function criarLocal({ empresaId, filialId, armazemId, nome, codigo, tipo, corredor, prateleira, posicao, responsavelId, utilizadorId }) {
  const armazem = get(`SELECT id FROM armazens WHERE id = ? AND empresa_id = ? AND filial_id = ?`, [armazemId, empresaId, filialId]);
  if (!armazem) throw erro400("Armazém inválido para a localização.");
  const localId = id();
  run(
    `INSERT INTO locais_stock
      (id, empresa_id, filial_id, nome, tipo, armazem_id, codigo, corredor, prateleira, posicao, responsavel_id, ativo, actualizado_em)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?)`,
    [localId, empresaId, filialId, texto(nome, "nome", { obrigatorio: true, max: 120 }),
     texto(tipo, "tipo", { max: 30 }) ?? "prateleira", armazemId,
     texto(codigo, "codigo", { max: 40 }), texto(corredor, "corredor", { max: 40 }),
     texto(prateleira, "prateleira", { max: 40 }), texto(posicao, "posicao", { max: 40 }),
     responsavelId ?? utilizadorId ?? null, agora()],
  );
  return get(`SELECT * FROM locais_stock WHERE id = ?`, [localId]);
}

/* ------------------------------- PAINEL ---------------------------------- */

export function painelStock({
  empresaId, filialId, pesquisa = null, categoriaId = null, medicamentoId = null,
  loteId = null, loteNumero = null, validadeDe = null, validadeAte = null, armazemId = null, desde = null, ate = null,
}) {
  let produtos = inventarioFilial(empresaId, filialId, {
    pesquisa, categoriaId, armazemId, validadeAte,
  });
  if (medicamentoId) produtos = produtos.filter((p) => p.id === medicamentoId);
  if (loteId) produtos = produtos.filter((p) => p.lotes.some((l) => l.lote_id === loteId));
  if (loteNumero) {
    const termo = String(loteNumero).toLowerCase();
    produtos = produtos.filter((p) => p.lotes.some((l) => String(l.numero_lote ?? "").toLowerCase().includes(termo)));
  }
  if (validadeDe) {
    produtos = produtos.filter((p) => p.lotes.some((l) => l.data_validade >= validadeDe && l.quantidade_fisica > 0));
  }
  const soma = (campo) => produtos.reduce((total, p) => total + num(p[campo]), 0);
  const filtroMovimentos = [];
  const paramsMov = [empresaId, filialId];
  if (desde) { filtroMovimentos.push("substr(ms.criado_em,1,10) >= ?"); paramsMov.push(desde); }
  if (ate) { filtroMovimentos.push("substr(ms.criado_em,1,10) <= ?"); paramsMov.push(ate); }
  const movimentosPeriodo = get(
    `SELECT COUNT(*) AS n, COALESCE(SUM(ABS(ms.quantidade)),0) AS quantidade
       FROM movimentos_stock ms
      WHERE ms.empresa_id = ? AND ms.filial_id = ? ${filtroMovimentos.length ? `AND ${filtroMovimentos.join(" AND ")}` : ""}`,
    paramsMov,
  );
  const emTransito = get(
    `SELECT COALESCE(SUM(i.quantidade - i.quantidade_recebida),0) AS q
       FROM transferencias_stock_itens i
       JOIN transferencias_stock t ON t.id = i.transferencia_id
      WHERE t.empresa_id = ? AND t.filial_id = ? AND t.estado IN ('expedida','parcial')`,
    [empresaId, filialId],
  );
  const reservas = get(
    `SELECT COUNT(*) AS n, COALESCE(SUM(quantidade - quantidade_consumida),0) AS q
       FROM reservas_stock
      WHERE empresa_id = ? AND filial_id = ? AND estado IN ('activa','confirmada') AND expira_em > ?`,
    [empresaId, filialId, agora()],
  );
  const proximos = produtos.filter((p) => p.proxima_validade && p.proxima_validade <= new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10));
  return {
    kpis: {
      stock_fisico: soma("stock_fisico"),
      stock_disponivel: soma("stock_disponivel"),
      stock_reservado: soma("stock_reservado"),
      stock_bloqueado: soma("stock_bloqueado"),
      stock_quarentena: soma("stock_quarentena"),
      stock_danificado: soma("stock_danificado"),
      stock_expirado: soma("stock_expirado"),
      stock_devolvido: soma("stock_devolvido"),
      valor_custo_centavos: soma("valor_custo_centavos"),
      produtos: produtos.length,
      abaixo_minimo: produtos.filter((p) => p.stock_disponivel <= p.stock_minimo).length,
      proximos_validade: proximos.length,
      expirados: produtos.filter((p) => p.stock_expirado > 0).length,
      reservas_activas: num(reservas?.n),
      quantidade_reservada: num(reservas?.q),
      em_transito: num(emTransito?.q),
      movimentos_periodo: num(movimentosPeriodo?.n),
      quantidade_movimentada: num(movimentosPeriodo?.quantidade),
    },
    filtros: { pesquisa, categoriaId, medicamentoId, loteId, loteNumero, validadeDe, validadeAte, armazemId, desde, ate },
    produtos,
  };
}

export function stockPorLocal(empresaId, filialId, armazemId = null) {
  return all(
    `SELECT COALESCE(loc.id, loc_padrao.id, 'sem-local') AS local_id,
            COALESCE(loc.nome, loc_padrao.nome, 'Sem localização atribuída') AS local_nome,
            COALESCE(loc.codigo, loc_padrao.codigo, '—') AS local_codigo,
            COALESCE(loc.corredor, loc_padrao.corredor) AS corredor,
            COALESCE(loc.prateleira, loc_padrao.prateleira) AS prateleira,
            COALESCE(loc.posicao, loc_padrao.posicao) AS posicao,
            COALESCE(a.nome, '—') AS armazem_nome,
            m.id AS medicamento_id, m.nome AS medicamento, l.id AS lote_id,
            l.numero_lote, l.data_validade, l.estado_lote, l.bloqueado,
            SUM(ms.quantidade) AS quantidade
       FROM movimentos_stock ms
       JOIN lotes l ON l.id = ms.lote_id
       JOIN medicamentos m ON m.id = ms.medicamento_id
       LEFT JOIN locais_stock loc ON loc.id = ms.local_stock_id
       LEFT JOIN armazens a ON a.id = COALESCE(ms.armazem_id, loc.armazem_id, (
         SELECT id FROM armazens WHERE empresa_id = ms.empresa_id AND filial_id = ms.filial_id
          ORDER BY CASE WHEN codigo = 'PRINCIPAL' THEN 0 ELSE 1 END LIMIT 1
       ))
       LEFT JOIN locais_stock loc_padrao ON loc_padrao.id = (
         SELECT id FROM locais_stock WHERE armazem_id = a.id AND ativo = 1
          ORDER BY CASE WHEN codigo = 'PRINCIPAL' THEN 0 ELSE 1 END, nome LIMIT 1
       )
      WHERE ms.empresa_id = ? AND ms.filial_id = ?
        ${armazemId ? "AND a.id = ?" : ""}
      GROUP BY COALESCE(loc.id, loc_padrao.id, 'sem-local'), l.id, a.id
      HAVING SUM(ms.quantidade) > 0
      ORDER BY armazem_nome, local_nome, m.nome, l.data_validade`,
    armazemId ? [empresaId, filialId, armazemId] : [empresaId, filialId],
  );
}

/* ------------------------------- RESERVAS -------------------------------- */

function normalizarExpiracao(valor) {
  if (!valor) throw erro400("Indique o prazo de validade da reserva.");
  const bruto = String(valor);
  const data = /^\d{4}-\d{2}-\d{2}$/.test(bruto) ? new Date(`${bruto}T23:59:59.000Z`) : new Date(bruto);
  if (Number.isNaN(data.getTime())) throw erro400("Prazo de validade da reserva inválido.");
  if (data.getTime() <= Date.now()) throw erro400("O prazo da reserva tem de ser futuro.");
  return data.toISOString();
}

export function criarReserva({
  empresaId, filialId, medicamentoId, loteId = null, quantidade, expiraEm,
  origemTipo = "encomenda", origemId = null, motivo = null, utilizadorId, operacaoId = null,
}) {
  const qtd = inteiro(quantidade, "quantidade", { minimo: 1, obrigatorio: true });
  const expira = normalizarExpiracao(expiraEm);
  const medicamento = get(`SELECT * FROM medicamentos WHERE id = ? AND empresa_id = ? AND ativo = 1`, [medicamentoId, empresaId]);
  if (!medicamento) throw erro404("Medicamento não encontrado.");
  if (operacaoId) {
    const existentes = all(`SELECT * FROM reservas_stock WHERE empresa_id = ? AND operacao_id LIKE ?`, [empresaId, `${operacaoId}%`]);
    if (existentes.length) return { reservas: existentes, duplicada: true };
  }
  return transacao(() => {
    let alocacoes;
    if (loteId) {
      const lote = stockPorLote(empresaId, filialId, medicamentoId).find((l) => l.lote_id === loteId);
      if (!lote) throw erro404("Lote não encontrado para este medicamento.");
      if (lote.quantidade_disponivel < qtd) {
        throw erro409(`Disponível no lote ${lote.numero_lote}: ${lote.quantidade_disponivel}; pedido: ${qtd}.`, {
          codigo: "RESERVA_EXCEDE_DISPONIVEL", disponivel: lote.quantidade_disponivel, pedido: qtd,
        });
      }
      alocacoes = [{ lote_id: lote.lote_id, quantidade: qtd }];
    } else {
      alocacoes = alocarFEFO({
        empresaId, filialId, medicamentoId, quantidade: qtd, nome: medicamento.nome,
      });
    }
    const criadas = [];
    for (const alocacao of alocacoes) {
      const reservaId = id();
      run(
        `INSERT INTO reservas_stock
           (id, empresa_id, filial_id, medicamento_id, lote_id, quantidade, quantidade_consumida,
            estado, expira_em, origem_tipo, origem_id, motivo, operacao_id, criado_por, criado_em, actualizado_em)
         VALUES (?,?,?,?,?,?,0,'activa',?,?,?,?,?,?,?,?)`,
        [reservaId, empresaId, filialId, medicamentoId, alocacao.lote_id, alocacao.quantidade,
         expira, texto(origemTipo, "origemTipo", { max: 30 }) ?? "encomenda",
         texto(origemId, "origemId", { max: 80 }), texto(motivo, "motivo", { max: 300 }),
         operacaoId ? `${operacaoId}:${alocacao.lote_id}` : null, utilizadorId, agora(), agora()],
      );
      criadas.push(get(`SELECT * FROM reservas_stock WHERE id = ?`, [reservaId]));
    }
    return { reservas: criadas, quantidade: qtd, expira_em: expira };
  });
}

export function listarReservas(empresaId, filialId, { estado = null, medicamentoId = null, limite = 200 } = {}) {
  const filtros = ["r.empresa_id = ?", "r.filial_id = ?"];
  const params = [empresaId, filialId];
  if (estado) { filtros.push("r.estado = ?"); params.push(estado); }
  if (medicamentoId) { filtros.push("r.medicamento_id = ?"); params.push(medicamentoId); }
  params.push(Math.min(Math.max(Number(limite) || 200, 1), 1000));
  return all(
    `SELECT r.*, m.nome AS medicamento, m.dosagem, l.numero_lote, l.data_validade,
            u.nome AS criado_por_nome,
            CASE WHEN r.estado IN ('activa','confirmada') AND r.expira_em <= ? THEN 1 ELSE 0 END AS expirada
       FROM reservas_stock r
       JOIN medicamentos m ON m.id = r.medicamento_id
       JOIN lotes l ON l.id = r.lote_id
       LEFT JOIN utilizadores u ON u.id = r.criado_por
      WHERE ${filtros.join(" AND ")}
      ORDER BY CASE WHEN r.estado IN ('activa','confirmada') THEN 0 ELSE 1 END, r.expira_em ASC
      LIMIT ?`,
    [agora(), ...params],
  );
}

export function confirmarReserva({ empresaId, id: reservaId }) {
  const reserva = get(`SELECT * FROM reservas_stock WHERE id = ? AND empresa_id = ?`, [reservaId, empresaId]);
  if (!reserva) throw erro404("Reserva não encontrada.");
  if (reserva.estado !== "activa") throw erro409("Apenas reservas activas podem ser confirmadas.");
  run(`UPDATE reservas_stock SET estado = 'confirmada', actualizado_em = ? WHERE id = ?`, [agora(), reservaId]);
  return get(`SELECT * FROM reservas_stock WHERE id = ?`, [reservaId]);
}

export function cancelarReserva({ empresaId, id: reservaId, motivo = null }) {
  const reserva = get(`SELECT * FROM reservas_stock WHERE id = ? AND empresa_id = ?`, [reservaId, empresaId]);
  if (!reserva) throw erro404("Reserva não encontrada.");
  if (!["activa", "confirmada"].includes(reserva.estado)) throw erro409("Esta reserva já não está activa.");
  run(
    `UPDATE reservas_stock SET estado = 'cancelada', motivo = COALESCE(?, motivo), actualizado_em = ? WHERE id = ?`,
    [texto(motivo, "motivo", { max: 300 }), agora(), reservaId],
  );
  return get(`SELECT * FROM reservas_stock WHERE id = ?`, [reservaId]);
}

export function expirarReservas({ empresaId, filialId }) {
  const resultado = run(
    `UPDATE reservas_stock SET estado = 'expirada', actualizado_em = ?
      WHERE empresa_id = ? AND filial_id = ? AND estado IN ('activa','confirmada') AND expira_em <= ?`,
    [agora(), empresaId, filialId, agora()],
  );
  return { expiradas: Number(resultado.changes ?? 0) };
}

/**
 * Consome reservas activas de um medicamento, por ordem de expiração.
 * Usado por vendas quando o pedido indica `reservaIds`.
 */
export function consumirReservas({ empresaId, filialId, medicamentoId, quantidade, reservaIds = null }) {
  if (!Array.isArray(reservaIds) || reservaIds.length === 0) return [];
  let restante = Number(quantidade);
  const consumidas = [];
  for (const reservaId of reservaIds) {
    if (restante <= 0) break;
    const reserva = get(
      `SELECT * FROM reservas_stock WHERE id = ? AND empresa_id = ? AND filial_id = ? AND medicamento_id = ?
         AND estado IN ('activa','confirmada')`,
      [reservaId, empresaId, filialId, medicamentoId],
    );
    if (!reserva) continue;
    const disponivel = num(reserva.quantidade) - num(reserva.quantidade_consumida);
    const usar = Math.min(restante, disponivel);
    if (usar <= 0) continue;
    const novaConsumida = num(reserva.quantidade_consumida) + usar;
    run(
      `UPDATE reservas_stock SET quantidade_consumida = ?, estado = ?, actualizado_em = ? WHERE id = ?`,
      [novaConsumida, novaConsumida >= num(reserva.quantidade) ? "consumida" : reserva.estado, agora(), reserva.id],
    );
    consumidas.push({ reserva_id: reserva.id, lote_id: reserva.lote_id, quantidade: usar });
    restante -= usar;
  }
  if (restante > 0) {
    throw erro409(`As reservas indicadas não cobrem a quantidade pedida. Em falta: ${restante}.`, {
      codigo: "RESERVA_INSUFICIENTE", em_falta: restante,
    });
  }
  return consumidas;
}

/* --------------------- DEVOLUÇÕES EM AVALIAÇÃO --------------------------- */

function armazemQuarentena(empresaId, filialId) {
  let armazem = get(`SELECT * FROM armazens WHERE empresa_id = ? AND filial_id = ? AND tipo = 'quarentena' LIMIT 1`, [empresaId, filialId]);
  if (!armazem) {
    const novo = id();
    run(
      `INSERT INTO armazens (id, empresa_id, filial_id, nome, codigo, tipo, criado_em, actualizado_em)
       VALUES (?,?,?,?,?,'quarentena',?,?)`,
      [novo, empresaId, filialId, "Quarentena / devoluções", "QUARENTENA", agora(), agora()],
    );
    run(
      `INSERT INTO locais_stock (id, empresa_id, filial_id, nome, tipo, armazem_id, codigo, ativo, actualizado_em)
       VALUES (?,?,?,?, 'quarentena', ?, 'QUARENTENA', 1, ?)`,
      [id(), empresaId, filialId, "Quarentena / devoluções", novo, agora()],
    );
    armazem = get(`SELECT * FROM armazens WHERE id = ?`, [novo]);
  }
  return armazem;
}

/** Coloca uma devolução de venda em quarentena para avaliação (não fica vendável). */
export function registarAvaliacaoDevolucao({
  empresaId, filialId, vendaId, devolucaoId, medicamentoId, loteOriginalId, quantidade, motivo, utilizadorId,
}) {
  const original = get(`SELECT * FROM lotes WHERE id = ? AND empresa_id = ?`, [loteOriginalId, empresaId]);
  if (!original) throw erro404("Lote original da devolução não encontrado.");
  const quarentena = armazemQuarentena(empresaId, filialId);
  const local = get(`SELECT id FROM locais_stock WHERE armazem_id = ? LIMIT 1`, [quarentena.id]);
  const novoLoteId = id();
  run(
    `INSERT INTO lotes
       (id, empresa_id, medicamento_id, numero_lote, data_validade, data_fabrico, data_entrada, fabricante,
        quantidade_recebida, preco_compra_centavos, armazem_id, local_stock_id, bloqueado, motivo_bloqueio,
        estado_lote, quarentena_em, criado_em)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,?,'quarentena',?,?)`,
    [novoLoteId, empresaId, medicamentoId,
     `${original.numero_lote}-DEV-${String(devolucaoId).slice(0, 6).toUpperCase()}`,
     original.data_validade, original.data_fabrico, hojeISO(), original.fabricante,
     quantidade, num(original.preco_compra_centavos), quarentena.id, local?.id ?? null,
     `Devolução em avaliação: ${String(motivo).slice(0, 180)}`, agora(), agora()],
  );
  registarMovimento({
    empresaId, filialId, medicamentoId, loteId: novoLoteId, armazemId: quarentena.id,
    localStockId: local?.id ?? null, tipo: "devolucao", quantidade,
    motivo: `Devolução em avaliação ${devolucaoId}`, referenciaTipo: "devolucao_venda",
    referenciaId: devolucaoId, utilizadorId, idempotenciaChave: `avaliacao:${devolucaoId}:${novoLoteId}`,
    loteEstado: "quarentena",
  });
  const avaliacaoId = id();
  run(
    `INSERT INTO avaliacoes_devolucao
       (id, empresa_id, filial_id, venda_id, devolucao_id, medicamento_id, lote_id, quantidade, estado, motivo, criado_em)
     VALUES (?,?,?,?,?,?,?,?,'pendente',?,?)`,
    [avaliacaoId, empresaId, filialId, vendaId, devolucaoId, medicamentoId, novoLoteId,
     quantidade, texto(motivo, "motivo", { max: 300 }), agora()],
  );
  return get(`SELECT * FROM avaliacoes_devolucao WHERE id = ?`, [avaliacaoId]);
}

export function listarAvaliacoesDevolucao(empresaId, filialId, estado = "pendente") {
  return all(
    `SELECT a.*, m.nome AS medicamento, m.dosagem, l.numero_lote, l.data_validade,
            dv.numero AS devolucao_numero, v.numero AS venda_numero, u.nome AS avaliado_por_nome
       FROM avaliacoes_devolucao a
       JOIN medicamentos m ON m.id = a.medicamento_id
       JOIN lotes l ON l.id = a.lote_id
       LEFT JOIN devolucoes_venda dv ON dv.id = a.devolucao_id
       LEFT JOIN vendas v ON v.id = a.venda_id
       LEFT JOIN utilizadores u ON u.id = a.avaliado_por
      WHERE a.empresa_id = ? AND a.filial_id = ? ${estado ? "AND a.estado = ?" : ""}
      ORDER BY a.criado_em DESC LIMIT 300`,
    estado ? [empresaId, filialId, estado] : [empresaId, filialId],
  );
}

/** Decide o destino de uma devolução: reintegrar no stock vendável ou rejeitar/danificar. */
export function resolverAvaliacaoDevolucao({ empresaId, avaliacaoId, decisao, motivo = null, utilizadorId }) {
  const avaliacao = get(`SELECT * FROM avaliacoes_devolucao WHERE id = ? AND empresa_id = ?`, [avaliacaoId, empresaId]);
  if (!avaliacao) throw erro404("Avaliação de devolução não encontrada.");
  if (avaliacao.estado !== "pendente") throw erro409("Esta devolução já foi avaliada.");
  const escolha = String(decisao ?? "").toLowerCase();
  if (!["reintegrar", "rejeitar", "danificado"].includes(escolha)) {
    throw erro400("Decisão inválida: use reintegrar, rejeitar ou danificado.");
  }
  const justificacao = texto(motivo, "motivo", { max: 300 });
  return transacao(() => {
    const lote = get(`SELECT * FROM lotes WHERE id = ?`, [avaliacao.lote_id]);
    if (escolha === "reintegrar") {
      const quarentena = get(`SELECT armazem_id FROM movimentos_stock WHERE lote_id = ? AND quantidade > 0 LIMIT 1`, [avaliacao.lote_id]);
      const principal = armazemPrincipal(empresaId, avaliacao.filial_id);
      run(`UPDATE lotes SET estado_lote = 'activo', bloqueado = 0, motivo_bloqueio = NULL, armazem_id = ?, local_stock_id = NULL WHERE id = ?`, [principal.id, lote.id]);
      if (quarentena?.armazem_id && quarentena.armazem_id !== principal.id) {
        registarMovimento({
          empresaId, filialId: avaliacao.filial_id, medicamentoId: avaliacao.medicamento_id,
          loteId: lote.id, armazemId: quarentena.armazem_id, tipo: "transferencia_saida",
          quantidade: -avaliacao.quantidade, motivo: `Reintegração da devolução ${avaliacao.id}`,
          referenciaTipo: "avaliacao_devolucao", referenciaId: avaliacao.id, utilizadorId,
          idempotenciaChave: `avaliacao-saida:${avaliacao.id}`, loteEstado: "activo",
        });
        registarMovimento({
          empresaId, filialId: avaliacao.filial_id, medicamentoId: avaliacao.medicamento_id,
          loteId: lote.id, armazemId: principal.id, tipo: "entrada",
          quantidade: avaliacao.quantidade, motivo: `Reintegração da devolução ${avaliacao.id}`,
          referenciaTipo: "avaliacao_devolucao", referenciaId: avaliacao.id, utilizadorId,
          idempotenciaChave: `avaliacao-entrada:${avaliacao.id}`,
        });
      }
    } else {
      run(`UPDATE lotes SET estado_lote = 'danificado', bloqueado = 1, motivo_bloqueio = ? WHERE id = ?`, [
        justificacao ?? `Devolução rejeitada ${avaliacao.id}`, lote.id,
      ]);
    }
    run(
      `UPDATE avaliacoes_devolucao SET estado = ?, destino_estado = ?, motivo = COALESCE(?, motivo),
              avaliado_por = ?, avaliado_em = ? WHERE id = ?`,
      [escolha === "reintegrar" ? "reintegrado" : "rejeitado",
       escolha === "reintegrar" ? "activo" : "danificado", justificacao, utilizadorId, agora(), avaliacao.id],
    );
    return get(`SELECT * FROM avaliacoes_devolucao WHERE id = ?`, [avaliacao.id]);
  });
}

/* ---------------------------- TRANSFERÊNCIAS ----------------------------- */

function lotesDisponiveisArmazem(empresaId, filialId, medicamentoId, armazemId) {
  return stockPorLote(empresaId, filialId, medicamentoId)
    .map((lote) => ({
      ...lote,
      quantidade_armazem: stockFisicoLote({ empresaId, filialId, loteId: lote.lote_id, armazemId }),
    }))
    .filter((lote) => lote.estado_comercial === "activo")
    .map((lote) => ({ ...lote, quantidade_disponivel: Math.min(lote.quantidade_disponivel, lote.quantidade_armazem) }))
    .filter((lote) => lote.quantidade_disponivel > 0)
    .sort((a, b) => String(a.data_validade).localeCompare(String(b.data_validade)));
}

export function criarTransferencia({
  empresaId, filialId, armazemOrigemId, armazemDestinoId, itens = [],
  observacoes = null, utilizadorId, operacaoId = null, expedirAgora = false,
}) {
  if (!Array.isArray(itens) || itens.length === 0) throw erro400("Indique os produtos a transferir.");
  const origem = get(`SELECT * FROM armazens WHERE id = ? AND empresa_id = ?`, [armazemOrigemId, empresaId]);
  const destino = get(`SELECT * FROM armazens WHERE id = ? AND empresa_id = ?`, [armazemDestinoId, empresaId]);
  if (!origem || !destino) throw erro400("Armazém de origem ou destino inválido.");
  if (origem.id === destino.id) throw erro400("O armazém de origem e destino devem ser diferentes.");
  if (!destino.ativo) throw erro400("O armazém de destino está inactivo.");
  if (operacaoId) {
    const existente = get(`SELECT * FROM transferencias_stock WHERE empresa_id = ? AND operacao_id = ?`, [empresaId, operacaoId]);
    if (existente) return obterTransferencia(empresaId, existente.id);
  }
  return transacao(() => {
    const numero = proximoNumero(empresaId, origem.filial_id, "transferencia");
    const transferenciaId = id();
    run(
      `INSERT INTO transferencias_stock
         (id, empresa_id, filial_id, numero, armazem_origem_id, armazem_destino_id, estado,
          observacoes, operacao_id, criado_por, criado_em, actualizado_em)
       VALUES (?,?,?,?,?,?,'rascunho',?,?,?,?,?)`,
      [transferenciaId, empresaId, origem.filial_id, numero, origem.id, destino.id,
       texto(observacoes, "observacoes", { max: 500 }), operacaoId, utilizadorId, agora(), agora()],
    );
    for (const item of itens) {
      const medicamento = get(`SELECT * FROM medicamentos WHERE id = ? AND empresa_id = ?`, [item.medicamentoId, empresaId]);
      if (!medicamento) throw erro400("Medicamento inválido na transferência.");
      const qtd = inteiro(item.quantidade, "quantidade", { minimo: 1, obrigatorio: true });
      let alocacoes;
      if (item.loteId) {
        const lote = stockPorLote(empresaId, origem.filial_id, medicamento.id).find((l) => l.lote_id === item.loteId);
        if (!lote) throw erro404("Lote inválido para a transferência.");
        const armazemQtd = stockFisicoLote({ empresaId, filialId: origem.filial_id, loteId: lote.lote_id, armazemId: origem.id });
        const disponivel = lote.estado_comercial === "activo" ? Math.min(armazemQtd, lote.quantidade_disponivel) : 0;
        if (disponivel < qtd) throw erro409(`Stock insuficiente no lote ${lote.numero_lote}: ${disponivel}.`);
        alocacoes = [{ lote, quantidade: qtd }];
      } else {
        const disponiveis = lotesDisponiveisArmazem(empresaId, origem.filial_id, medicamento.id, origem.id);
        const total = disponiveis.reduce((soma, l) => soma + l.quantidade_disponivel, 0);
        if (total < qtd) {
          throw erro409(`Stock insuficiente no armazém de origem para "${medicamento.nome}". Disponível: ${total}.`, {
            codigo: "STOCK_INSUFICIENTE", disponivel: total, pedido: qtd,
          });
        }
        alocacoes = [];
        let restante = qtd;
        for (const lote of disponiveis) {
          if (restante <= 0) break;
          const usar = Math.min(restante, lote.quantidade_disponivel);
          alocacoes.push({ lote, quantidade: usar });
          restante -= usar;
        }
      }
      for (const alocacao of alocacoes) {
        run(
          `INSERT INTO transferencias_stock_itens
             (id, transferencia_id, medicamento_id, lote_id, quantidade, custo_unitario_centavos)
           VALUES (?,?,?,?,?,?)`,
          [id(), transferenciaId, medicamento.id, alocacao.lote.lote_id, alocacao.quantidade,
           num(alocacao.lote.preco_compra_centavos)],
        );
      }
    }
    if (expedirAgora) expedirTransferencia({ empresaId, id: transferenciaId, utilizadorId });
    return obterTransferencia(empresaId, transferenciaId);
  });
}

export function expedirTransferencia({ empresaId, id: transferenciaId, utilizadorId }) {
  const transferencia = get(`SELECT * FROM transferencias_stock WHERE id = ? AND empresa_id = ?`, [transferenciaId, empresaId]);
  if (!transferencia) throw erro404("Transferência não encontrada.");
  if (transferencia.estado !== "rascunho") throw erro409("Apenas transferências em rascunho podem ser expedidas.");
  return transacao(() => {
    const itens = all(`SELECT * FROM transferencias_stock_itens WHERE transferencia_id = ?`, [transferenciaId]);
    for (const item of itens) {
      const fisico = stockFisicoLote({
        empresaId, filialId: transferencia.filial_id, loteId: item.lote_id, armazemId: transferencia.armazem_origem_id,
      });
      if (fisico < num(item.quantidade)) {
        throw erro409(`Stock insuficiente no armazém de origem para o lote ${item.lote_id}. Disponível: ${fisico}.`, {
          codigo: "STOCK_FISICO_INSUFICIENTE", disponivel: fisico, pedido: item.quantidade,
        });
      }
      const lote = get(`SELECT * FROM lotes WHERE id = ?`, [item.lote_id]);
      const estado = estadoComercialLote(lote);
      if (estado !== "activo") {
        throw erro409(`O lote ${lote.numero_lote} está ${estado} e não pode ser transferido para venda.`, {
          codigo: "LOTE_NAO_COMERCIAL",
        });
      }
      registarMovimento({
        empresaId, filialId: transferencia.filial_id, medicamentoId: item.medicamento_id,
        loteId: item.lote_id, armazemId: transferencia.armazem_origem_id, tipo: "transferencia_saida",
        quantidade: -item.quantidade, motivo: `Expedição ${transferencia.numero}`,
        referenciaTipo: "transferencia", referenciaId: transferenciaId, transferenciaId,
        utilizadorId, idempotenciaChave: `${transferenciaId}:saida:${item.id}`,
      });
    }
    run(
      `UPDATE transferencias_stock SET estado = 'expedida', responsavel_envio_id = ?, expedida_em = ?, actualizado_em = ? WHERE id = ?`,
      [utilizadorId, agora(), agora(), transferenciaId],
    );
    return obterTransferencia(empresaId, transferenciaId);
  });
}

export function receberTransferencia({ empresaId, id: transferenciaId, itens = null, utilizadorId }) {
  const transferencia = get(`SELECT * FROM transferencias_stock WHERE id = ? AND empresa_id = ?`, [transferenciaId, empresaId]);
  if (!transferencia) throw erro404("Transferência não encontrada.");
  if (!["expedida", "parcial"].includes(transferencia.estado)) {
    throw erro409("Esta transferência não está em trânsito.");
  }
  const destino = get(`SELECT * FROM armazens WHERE id = ? AND empresa_id = ?`, [transferencia.armazem_destino_id, empresaId]);
  if (!destino) throw erro404("Armazém de destino não encontrado.");
  return transacao(() => {
    const linhas = all(`SELECT * FROM transferencias_stock_itens WHERE transferencia_id = ?`, [transferenciaId]);
    const mapa = new Map((Array.isArray(itens) ? itens : []).map((i) => [i.itemId, i]));
    for (const item of linhas) {
      const pendente = num(item.quantidade) - num(item.quantidade_recebida);
      if (pendente <= 0) continue;
      const entrada = mapa.get(item.id);
      const receber = entrada ? inteiro(entrada.quantidadeRecebida, "quantidadeRecebida", { minimo: 0 }) : pendente;
      if (!receber || receber <= 0) continue;
      if (receber > pendente) throw erro409(`Quantidade recebida excede a pendente (${pendente}).`);
      registarMovimento({
        empresaId, filialId: destino.filial_id, medicamentoId: item.medicamento_id,
        loteId: item.lote_id, armazemId: transferencia.armazem_destino_id, tipo: "transferencia_entrada",
        quantidade: receber, motivo: `Recepção ${transferencia.numero}`,
        referenciaTipo: "transferencia", referenciaId: transferenciaId, transferenciaId,
        utilizadorId, idempotenciaChave: `${transferenciaId}:entrada:${item.id}:${num(item.quantidade_recebida)}`,
      });
      run(`UPDATE transferencias_stock_itens SET quantidade_recebida = quantidade_recebida + ? WHERE id = ?`, [receber, item.id]);
    }
    const actualizadas = all(`SELECT * FROM transferencias_stock_itens WHERE transferencia_id = ?`, [transferenciaId]);
    const totalRecebido = actualizadas.every((i) => num(i.quantidade_recebida) >= num(i.quantidade));
    run(
      `UPDATE transferencias_stock SET estado = ?, responsavel_recepcao_id = ?, recebida_em = ?, actualizado_em = ? WHERE id = ?`,
      [totalRecebido ? "recebida" : "parcial", utilizadorId, totalRecebido ? agora() : null, agora(), transferenciaId],
    );
    return obterTransferencia(empresaId, transferenciaId);
  });
}

export function cancelarTransferencia({ empresaId, id: transferenciaId, motivo, utilizadorId }) {
  const transferencia = get(`SELECT * FROM transferencias_stock WHERE id = ? AND empresa_id = ?`, [transferenciaId, empresaId]);
  if (!transferencia) throw erro404("Transferência não encontrada.");
  if (transferencia.estado === "recebida") throw erro409("Uma transferência recebida não pode ser cancelada.");
  if (transferencia.estado === "cancelada") return obterTransferencia(empresaId, transferenciaId);
  const justificacao = texto(motivo, "motivo", { obrigatorio: true, max: 300 });
  return transacao(() => {
    if (["expedida", "parcial"].includes(transferencia.estado)) {
      const itens = all(`SELECT * FROM transferencias_stock_itens WHERE transferencia_id = ?`, [transferenciaId]);
      for (const item of itens) {
        const porReceber = num(item.quantidade) - num(item.quantidade_recebida);
        if (porReceber <= 0) continue;
        registarMovimento({
          empresaId, filialId: transferencia.filial_id, medicamentoId: item.medicamento_id,
          loteId: item.lote_id, armazemId: transferencia.armazem_origem_id,
          tipo: "transferencia_entrada", quantidade: porReceber,
          motivo: `Cancelamento ${transferencia.numero}: ${justificacao}`,
          referenciaTipo: "transferencia_cancelamento", referenciaId: transferenciaId, transferenciaId,
          utilizadorId, idempotenciaChave: `${transferenciaId}:cancelamento:${item.id}`,
        });
      }
    }
    run(
      `UPDATE transferencias_stock SET estado = 'cancelada', motivo_cancelamento = ?, cancelada_em = ?, actualizado_em = ? WHERE id = ?`,
      [justificacao, agora(), agora(), transferenciaId],
    );
    return obterTransferencia(empresaId, transferenciaId);
  });
}

export function listarTransferencias(empresaId, filialId, { estado = null, limite = 100 } = {}) {
  return all(
    `SELECT t.*, ao.nome AS origem_nome, ad.nome AS destino_nome,
            ue.nome AS responsavel_envio_nome, ur.nome AS responsavel_recepcao_nome,
            (SELECT COUNT(*) FROM transferencias_stock_itens i WHERE i.transferencia_id = t.id) AS total_itens,
            (SELECT COALESCE(SUM(i.quantidade),0) FROM transferencias_stock_itens i WHERE i.transferencia_id = t.id) AS quantidade_total,
            (SELECT COALESCE(SUM(i.quantidade_recebida),0) FROM transferencias_stock_itens i WHERE i.transferencia_id = t.id) AS quantidade_recebida
       FROM transferencias_stock t
       JOIN armazens ao ON ao.id = t.armazem_origem_id
       JOIN armazens ad ON ad.id = t.armazem_destino_id
       LEFT JOIN utilizadores ue ON ue.id = t.responsavel_envio_id
       LEFT JOIN utilizadores ur ON ur.id = t.responsavel_recepcao_id
      WHERE t.empresa_id = ? AND (t.filial_id = ? OR ad.filial_id = ?) ${estado ? "AND t.estado = ?" : ""}
      ORDER BY t.criado_em DESC LIMIT ?`,
    estado
      ? [empresaId, filialId, filialId, estado, Math.min(Number(limite) || 100, 500)]
      : [empresaId, filialId, filialId, Math.min(Number(limite) || 100, 500)],
  );
}

export function obterTransferencia(empresaId, transferenciaId) {
  const transferencia = get(
    `SELECT t.*, ao.nome AS origem_nome, ad.nome AS destino_nome
       FROM transferencias_stock t
       JOIN armazens ao ON ao.id = t.armazem_origem_id
       JOIN armazens ad ON ad.id = t.armazem_destino_id
      WHERE t.id = ? AND t.empresa_id = ?`,
    [transferenciaId, empresaId],
  );
  if (!transferencia) throw erro404("Transferência não encontrada.");
  transferencia.itens = all(
    `SELECT i.*, m.nome AS medicamento, m.dosagem, l.numero_lote, l.data_validade
       FROM transferencias_stock_itens i
       JOIN medicamentos m ON m.id = i.medicamento_id
       JOIN lotes l ON l.id = i.lote_id
      WHERE i.transferencia_id = ?`,
    [transferenciaId],
  );
  transferencia.quantidade_total = transferencia.itens.reduce((soma, i) => soma + num(i.quantidade), 0);
  transferencia.quantidade_recebida = transferencia.itens.reduce((soma, i) => soma + num(i.quantidade_recebida), 0);
  return transferencia;
}

/* ------------------------------- INVENTÁRIO ------------------------------ */

export function criarInventario({
  empresaId, filialId, armazemId = null, observacoes = null, utilizadorId,
  tipo = "geral", categoriaId = null, localStockId = null, loteId = null, contagemCega = false,
}) {
  const principal = armazemPrincipal(empresaId, filialId);
  const efectivo = armazemId || principal.id;
  const armazem = get(`SELECT * FROM armazens WHERE id = ? AND empresa_id = ? AND filial_id = ?`, [efectivo, empresaId, filialId]);
  if (!armazem) throw erro400("Armazém inválido para o inventário.");
  if (tipo === "prateleira" && !localStockId) throw erro400("Indique a prateleira/localização a inventariar.");
  if (tipo === "lote" && !loteId) throw erro400("Indique o lote a inventariar.");
  return transacao(() => {
    const inventarioId = id();
    const numero = proximoNumero(empresaId, filialId, "inventario");
    const filtros = { tipo, categoriaId, localStockId, loteId, armazemId: tipo === "geral" ? null : efectivo };
    run(
      `INSERT INTO inventarios_stock
         (id, empresa_id, filial_id, armazem_id, numero, estado, tipo, filtros, contagem_cega,
          observacoes, responsavel_id, criado_por, iniciado_em, actualizado_em)
       VALUES (?,?,?,?,?,'aberto',?,?,?,?,?,?,?,?)`,
      [inventarioId, empresaId, filialId, efectivo, numero, tipo, JSON.stringify(filtros), contagemCega ? 1 : 0,
       texto(observacoes, "observacoes", { max: 500 }), utilizadorId, utilizadorId, agora(), agora()],
    );
    const condicoes = ["ms.empresa_id = ?", "ms.filial_id = ?"];
    const params = [principal.id, empresaId, filialId];
    if (tipo !== "geral") {
      condicoes.push("COALESCE(ms.armazem_id, ?) = ?");
      params.push(principal.id, efectivo);
    }
    if (categoriaId) { condicoes.push("m.categoria_id = ?"); params.push(categoriaId); }
    if (localStockId) { condicoes.push("ms.local_stock_id = ?"); params.push(localStockId); }
    if (loteId) { condicoes.push("l.id = ?"); params.push(loteId); }
    const linhas = all(
      `SELECT l.id AS lote_id, l.medicamento_id, COALESCE(ms.armazem_id, ?) AS armazem_id,
              ms.local_stock_id, m.codigo_barras, SUM(ms.quantidade) AS quantidade
         FROM movimentos_stock ms
         JOIN lotes l ON l.id = ms.lote_id
         JOIN medicamentos m ON m.id = l.medicamento_id
        WHERE ${condicoes.join(" AND ")}
        GROUP BY l.id, ms.local_stock_id, COALESCE(ms.armazem_id, ?)
        HAVING SUM(ms.quantidade) > 0`,
      [...params, principal.id],
    );
    for (const linha of linhas) {
      run(
        `INSERT INTO inventarios_stock_itens
           (id, inventario_id, medicamento_id, lote_id, armazem_id, local_stock_id, codigo_barras, quantidade_sistema)
         VALUES (?,?,?,?,?,?,?,?)`,
        [id(), inventarioId, linha.medicamento_id, linha.lote_id, linha.armazem_id,
         linha.local_stock_id, linha.codigo_barras, num(linha.quantidade)],
      );
    }
    return obterInventario(empresaId, inventarioId);
  });
}

export function listarInventarios(empresaId, filialId) {
  return all(
    `SELECT i.*, a.nome AS armazem_nome, u.nome AS responsavel_nome,
            (SELECT COUNT(*) FROM inventarios_stock_itens x WHERE x.inventario_id = i.id) AS total_itens,
            (SELECT COUNT(*) FROM inventarios_stock_itens x WHERE x.inventario_id = i.id AND x.quantidade_contada IS NOT NULL) AS contados,
            (SELECT COUNT(*) FROM inventarios_stock_itens x WHERE x.inventario_id = i.id AND x.diferenca <> 0 AND x.ajustado = 0) AS divergencias
       FROM inventarios_stock i
       JOIN armazens a ON a.id = i.armazem_id
       LEFT JOIN utilizadores u ON u.id = i.responsavel_id
      WHERE i.empresa_id = ? AND i.filial_id = ?
      ORDER BY i.iniciado_em DESC LIMIT 100`,
    [empresaId, filialId],
  );
}

export function obterInventario(empresaId, inventarioId) {
  const inventario = get(
    `SELECT i.*, a.nome AS armazem_nome FROM inventarios_stock i JOIN armazens a ON a.id = i.armazem_id
      WHERE i.id = ? AND i.empresa_id = ?`,
    [inventarioId, empresaId],
  );
  if (!inventario) throw erro404("Inventário não encontrado.");
  inventario.itens = all(
    `SELECT i.*, m.nome AS medicamento, m.dosagem, m.codigo_barras AS medicamento_codigo_barras,
            l.numero_lote, l.data_validade,
            loc.nome AS local_nome, loc.corredor, loc.prateleira, loc.posicao,
            ia.nome AS item_armazem_nome
       FROM inventarios_stock_itens i
       JOIN medicamentos m ON m.id = i.medicamento_id
       JOIN lotes l ON l.id = i.lote_id
       LEFT JOIN locais_stock loc ON loc.id = i.local_stock_id
       LEFT JOIN armazens ia ON ia.id = i.armazem_id
      WHERE i.inventario_id = ?
      ORDER BY m.nome, l.data_validade`,
    [inventarioId],
  );
  inventario.total_itens = inventario.itens.length;
  inventario.contados = inventario.itens.filter((i) => i.quantidade_contada !== null).length;
  inventario.divergencias = inventario.itens.filter((i) => Number(i.diferenca ?? 0) !== 0 && !i.ajustado).length;
  inventario.total_diferenca = inventario.itens.reduce((soma, i) => soma + Math.abs(Number(i.diferenca ?? 0)), 0);
  return inventario;
}

export function registarContagens({ empresaId, inventarioId, contagens = [], utilizadorId }) {
  const inventario = get(`SELECT * FROM inventarios_stock WHERE id = ? AND empresa_id = ?`, [inventarioId, empresaId]);
  if (!inventario) throw erro404("Inventário não encontrado.");
  if (inventario.estado !== "aberto") throw erro409("Este inventário já está fechado.");
  if (!Array.isArray(contagens) || contagens.length === 0) throw erro400("Indique as contagens.");
  return transacao(() => {
    for (const linha of contagens) {
      const item = get(`SELECT * FROM inventarios_stock_itens WHERE id = ? AND inventario_id = ?`, [linha.itemId, inventarioId]);
      if (!item) throw erro400("Item de inventário inválido.");
      const contada = inteiro(linha.quantidadeContada, "quantidadeContada", { minimo: 0, obrigatorio: true });
      run(
        `UPDATE inventarios_stock_itens
            SET quantidade_contada = ?, diferenca = ? - quantidade_sistema, justificacao = ?,
                quantidade_primeira_contagem = COALESCE(quantidade_primeira_contagem, ?),
                contado_por = ?, contado_em = ?
          WHERE id = ?`,
        [contada, contada, texto(linha.justificacao, "justificacao", { max: 500 }), contada, utilizadorId, agora(), item.id],
      );
    }
    run(`UPDATE inventarios_stock SET actualizado_em = ? WHERE id = ?`, [agora(), inventarioId]);
    return obterInventario(empresaId, inventarioId);
  });
}

export function finalizarInventario({ empresaId, inventarioId, utilizadorId, observacoes = null }) {
  const inventario = get(`SELECT * FROM inventarios_stock WHERE id = ? AND empresa_id = ?`, [inventarioId, empresaId]);
  if (!inventario) throw erro404("Inventário não encontrado.");
  if (inventario.estado !== "aberto") throw erro409("Este inventário já está fechado.");
  return transacao(() => {
    const itens = all(`SELECT * FROM inventarios_stock_itens WHERE inventario_id = ?`, [inventarioId]);
    const contados = itens.filter((i) => i.quantidade_contada !== null);
    if (contados.length === 0) throw erro400("Nenhum item foi contado.");
    for (const item of contados) {
      const diferenca = num(item.quantidade_contada) - num(item.quantidade_sistema);
      if (diferenca === 0) continue;
      if (!item.justificacao || String(item.justificacao).trim().length < 5) {
        throw erro400(`Indique a justificação do ajuste do lote ${item.lote_id}.`);
      }
      registarMovimento({
        empresaId, filialId: inventario.filial_id, medicamentoId: item.medicamento_id,
        loteId: item.lote_id, localStockId: item.local_stock_id, armazemId: inventario.armazem_id,
        tipo: "ajuste", quantidade: diferenca, motivo: item.justificacao,
        referenciaTipo: "inventario", referenciaId: inventarioId, inventarioId,
        utilizadorId, idempotenciaChave: `${inventarioId}:${item.id}`,
      });
      run(`UPDATE inventarios_stock_itens SET ajustado = 1 WHERE id = ?`, [item.id]);
    }
    run(
      `UPDATE inventarios_stock SET estado = 'concluido', observacoes = COALESCE(?, observacoes),
              concluido_em = ?, actualizado_em = ? WHERE id = ?`,
      [texto(observacoes, "observacoes", { max: 500 }), agora(), agora(), inventarioId],
    );
    return obterInventario(empresaId, inventarioId);
  });
}

export function cancelarInventario({ empresaId, inventarioId, utilizadorId }) {
  const inventario = get(`SELECT * FROM inventarios_stock WHERE id = ? AND empresa_id = ?`, [inventarioId, empresaId]);
  if (!inventario) throw erro404("Inventário não encontrado.");
  if (inventario.estado !== "aberto") throw erro409("Apenas inventários abertos podem ser cancelados.");
  run(
    `UPDATE inventarios_stock SET estado = 'cancelado', responsavel_id = COALESCE(responsavel_id, ?), actualizado_em = ? WHERE id = ?`,
    [utilizadorId, agora(), inventarioId],
  );
  return obterInventario(empresaId, inventarioId);
}

/* -------------------------------- ALERTAS -------------------------------- */

export function alertasInteligentes(empresaId, filialId) {
  const hoje = hojeISO();
  const limite = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
  const inventario = inventarioFilial(empresaId, filialId);
  const stockMinimo = inventario.filter((m) => m.stock_disponivel <= m.stock_minimo);
  const proximos = all(
    `SELECT l.id AS lote_id, l.numero_lote, l.data_validade, l.estado_lote, l.bloqueado,
            m.nome AS medicamento, SUM(ms.quantidade) AS quantidade
       FROM lotes l JOIN medicamentos m ON m.id = l.medicamento_id
       JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
      WHERE l.empresa_id = ? AND l.data_validade >= ? AND l.data_validade <= ?
        AND l.bloqueado = 0 AND COALESCE(l.estado_lote,'activo') = 'activo'
      GROUP BY l.id HAVING SUM(ms.quantidade) > 0
      ORDER BY l.data_validade`,
    [filialId, empresaId, hoje, limite],
  );
  const expirados = all(
    `SELECT l.id AS lote_id, l.numero_lote, l.data_validade, m.nome AS medicamento,
            SUM(ms.quantidade) AS quantidade
       FROM lotes l JOIN medicamentos m ON m.id = l.medicamento_id
       JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
      WHERE l.empresa_id = ? AND l.data_validade < ?
      GROUP BY l.id HAVING SUM(ms.quantidade) > 0
      ORDER BY l.data_validade`,
    [filialId, empresaId, hoje],
  );
  const bloqueados = all(
    `SELECT l.id AS lote_id, l.numero_lote, l.data_validade, l.estado_lote, l.motivo_bloqueio,
            m.nome AS medicamento, SUM(ms.quantidade) AS quantidade
       FROM lotes l JOIN medicamentos m ON m.id = l.medicamento_id
       JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
      WHERE l.empresa_id = ? AND (l.bloqueado = 1 OR COALESCE(l.estado_lote,'activo') <> 'activo')
      GROUP BY l.id HAVING SUM(ms.quantidade) > 0
      ORDER BY l.estado_lote, l.data_validade`,
    [filialId, empresaId],
  );
  const reservas = all(
    `SELECT r.*, m.nome AS medicamento, l.numero_lote,
            CASE WHEN r.expira_em <= ? THEN 1 ELSE 0 END AS expirada
       FROM reservas_stock r JOIN medicamentos m ON m.id = r.medicamento_id JOIN lotes l ON l.id = r.lote_id
      WHERE r.empresa_id = ? AND r.filial_id = ? AND r.estado IN ('activa','confirmada')
        AND r.expira_em <= ?
      ORDER BY r.expira_em`,
    [agora(), empresaId, filialId, new Date(Date.now() + 24 * 3600000).toISOString()],
  );
  const discrepancias = all(
    `SELECT i.*, inv.numero AS inventario_numero, m.nome AS medicamento, l.numero_lote
       FROM inventarios_stock_itens i
       JOIN inventarios_stock inv ON inv.id = i.inventario_id
       JOIN medicamentos m ON m.id = i.medicamento_id
       JOIN lotes l ON l.id = i.lote_id
      WHERE inv.empresa_id = ? AND inv.filial_id = ? AND inv.estado = 'aberto'
        AND i.diferenca IS NOT NULL AND i.diferenca <> 0 AND i.ajustado = 0`,
    [empresaId, filialId],
  );
  const mediaFornecedor = get(
    `SELECT COALESCE(AVG(NULLIF(prazo_entrega_dias,0)), 7) AS dias FROM fornecedores WHERE empresa_id = ? AND ativo = 1`,
    [empresaId],
  );
  const vendas = all(
    `SELECT i.medicamento_id, SUM(i.quantidade) AS qtd
       FROM itens_venda i JOIN vendas v ON v.id = i.venda_id
      WHERE v.empresa_id = ? AND v.filial_id = ? AND v.estado = 'concluida'
        AND substr(v.criado_em,1,10) >= ?
      GROUP BY i.medicamento_id`,
    [empresaId, filialId, new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10)],
  );
  const vendasMap = new Map(vendas.map((v) => [v.medicamento_id, num(v.qtd)]));
  const lead = Math.max(1, Math.round(num(mediaFornecedor?.dias)));
  const reposicao = inventario
    .map((m) => {
      const mediaDia = num(vendasMap.get(m.id)) / 30;
      const cobertura = mediaDia > 0 ? m.stock_disponivel / mediaDia : null;
      const necessario = Math.ceil(mediaDia * (lead + 30)) - m.stock_disponivel;
      return {
        medicamento_id: m.id, medicamento: m.nome, stock_disponivel: m.stock_disponivel,
        stock_minimo: m.stock_minimo, media_venda_dia: Number(mediaDia.toFixed(2)),
        dias_cobertura: cobertura === null ? null : Math.round(cobertura),
        prazo_fornecimento_dias: lead,
        sugestao_quantidade: Math.max(0, necessario),
      };
    })
    .filter((m) => m.sugestao_quantidade > 0 && (m.stock_disponivel <= m.stock_minimo || (m.dias_cobertura !== null && m.dias_cobertura <= lead + 7)))
    .sort((a, b) => (a.dias_cobertura ?? 9999) - (b.dias_cobertura ?? 9999))
    .slice(0, 50);
  const total = stockMinimo.length + proximos.length + expirados.length + bloqueados.length + reservas.length + discrepancias.length + reposicao.length;
  return {
    total,
    stock_minimo: stockMinimo,
    proximos_validade: proximos,
    expirados,
    bloqueados,
    reservas,
    discrepancias,
    reposicao,
  };
}

/* -------------------------------- RELATÓRIOS ----------------------------- */

export function relatorioStock(empresaId, filialId, tipo, { desde = null, ate = null, limite = 2000 } = {}) {
  const inicio = desde ?? new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
  const fim = ate ?? hojeISO();
  const max = Math.min(Math.max(Number(limite) || 2000, 1), 5000);
  if (tipo === "entradas_saidas") {
    const linhas = all(
      `SELECT ms.criado_em AS data, ms.tipo, m.nome AS medicamento, l.numero_lote,
              ms.quantidade, ms.quantidade_antes, ms.quantidade_depois, ms.motivo,
              u.nome AS utilizador, a.nome AS armazem
         FROM movimentos_stock ms
         JOIN medicamentos m ON m.id = ms.medicamento_id
         JOIN lotes l ON l.id = ms.lote_id
         LEFT JOIN utilizadores u ON u.id = ms.utilizador_id
         LEFT JOIN armazens a ON a.id = ms.armazem_id
        WHERE ms.empresa_id = ? AND ms.filial_id = ?
          AND substr(ms.criado_em,1,10) BETWEEN ? AND ?
        ORDER BY ms.criado_em DESC LIMIT ?`,
      [empresaId, filialId, inicio, fim, max],
    );
    return {
      tipo, titulo: "Relatório de entradas e saídas", desde: inicio, ate: fim,
      colunas: ["Data", "Tipo", "Medicamento", "Lote", "Quantidade", "Antes", "Depois", "Armazém", "Utilizador", "Motivo"],
      linhas: linhas.map((l) => [l.data, l.tipo, l.medicamento, l.numero_lote, l.quantidade, l.quantidade_antes, l.quantidade_depois, l.armazem ?? "", l.utilizador ?? "", l.motivo ?? ""]),
    };
  }
  if (tipo === "perdas_expirados") {
    const linhas = all(
      `SELECT l.data_validade, m.nome AS medicamento, l.numero_lote, l.estado_lote,
              l.motivo_bloqueio, SUM(ms.quantidade) AS quantidade,
              SUM(ms.quantidade * COALESCE(l.preco_compra_centavos, m.preco_compra_centavos, 0)) AS valor_centavos
         FROM lotes l JOIN medicamentos m ON m.id = l.medicamento_id
         JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
        WHERE l.empresa_id = ? AND (l.data_validade < ? OR COALESCE(l.estado_lote,'activo') IN ('danificado','recolhido','quarentena','devolvido'))
        GROUP BY l.id HAVING SUM(ms.quantidade) > 0
        ORDER BY l.data_validade`,
      [filialId, empresaId, hojeISO()],
    );
    return {
      tipo, titulo: "Relatório de perdas e produtos expirados", desde: inicio, ate: fim,
      colunas: ["Validade", "Medicamento", "Lote", "Estado", "Motivo", "Quantidade", "Valor a custo (centavos)"],
      linhas: linhas.map((l) => [l.data_validade, l.medicamento, l.numero_lote, l.estado_lote, l.motivo_bloqueio ?? "", l.quantidade, l.valor_centavos]),
    };
  }
  if (tipo === "reservas") {
    const linhas = listarReservas(empresaId, filialId, { limite: max });
    return {
      tipo, titulo: "Relatório de reservas", desde: inicio, ate: fim,
      colunas: ["Criada", "Medicamento", "Lote", "Quantidade", "Consumida", "Estado", "Expira", "Origem"],
      linhas: linhas.map((l) => [l.criado_em, l.medicamento, l.numero_lote, l.quantidade, l.quantidade_consumida, l.estado, l.expira_em, l.origem_tipo]),
    };
  }
  if (tipo === "transferencias") {
    const linhas = listarTransferencias(empresaId, filialId, { limite: max });
    return {
      tipo, titulo: "Relatório de transferências", desde: inicio, ate: fim,
      colunas: ["Número", "Criada", "Origem", "Destino", "Estado", "Quantidade", "Recebida", "Expedida em", "Recebida em"],
      linhas: linhas.map((l) => [l.numero, l.criado_em, l.origem_nome, l.destino_nome, l.estado, l.quantidade_total, l.quantidade_recebida, l.expedida_em ?? "", l.recebida_em ?? ""]),
    };
  }
  throw erro400("Tipo de relatório de stock inválido.");
}
