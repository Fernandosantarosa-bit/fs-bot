import { all, get, hojeISO, novoId, run, transacao } from "../db.js";
import { erro400, erro403, erro404, erro409, inteiro, texto } from "../erros.js";
import { inventarioFilial, registarMovimento, stockFisicoLote } from "./stock.js";
import { alertasInteligentes, criarInventario, obterInventario, stockPorLocal } from "./stock-inteligente.js";

const num = (v) => Number(v ?? 0);
const agora = () => new Date().toISOString();
const id = () => novoId();
const hoje = () => hojeISO();

const TIPOS_SAIDA_COM_DOCUMENTO = [
  "venda", "transferencia", "anulacao_compra", "devolucao_fornecedor", "inventario",
];
const ESTADOS_NAO_COMERCIAIS = ["bloqueado", "recolhido", "quarentena", "danificado", "devolvido"];

function dataValida(valor, campo) {
  if (valor === undefined || valor === null || valor === "") return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(valor))) throw erro400(`O campo "${campo}" deve usar AAAA-MM-DD.`);
  return String(valor);
}

function inicioHaDias(dias) {
  const data = new Date();
  data.setUTCDate(data.getUTCDate() - dias);
  return data.toISOString();
}

export function obterConfig(empresaId) {
  run(
    `INSERT OR IGNORE INTO stock_control_config (empresa_id) VALUES (?)`,
    [empresaId],
  );
  return get(`SELECT * FROM stock_control_config WHERE empresa_id = ?`, [empresaId]);
}

export function actualizarConfig({ empresaId, utilizadorId, dados = {} }) {
  const actual = obterConfig(empresaId);
  const campos = {
    limite_ajuste_unidades: dados.limiteAjusteUnidades ?? actual.limite_ajuste_unidades,
    limite_ajuste_valor_centavos: dados.limiteAjusteValorCentavos ?? actual.limite_ajuste_valor_centavos,
    limite_ajustes_dia: dados.limiteAjustesDia ?? actual.limite_ajustes_dia,
    validade_alerta_dias: dados.validadeAlertaDias ?? actual.validade_alerta_dias,
    movimentos_anormais_dia: dados.movimentosAnormaisDia ?? actual.movimentos_anormais_dia,
  };
  for (const campo of ["limite_ajuste_unidades", "limite_ajuste_valor_centavos", "limite_ajustes_dia", "validade_alerta_dias", "movimentos_anormais_dia"]) {
    const n = Number(campos[campo]);
    if (!Number.isInteger(n) || n < 0) throw erro400(`Configuração inválida: ${campo}.`);
  }
  run(
    `UPDATE stock_control_config
        SET limite_ajuste_unidades = ?, limite_ajuste_valor_centavos = ?,
            limite_ajustes_dia = ?, validade_alerta_dias = ?, movimentos_anormais_dia = ?,
            actualizado_por = ?, actualizado_em = ?
      WHERE empresa_id = ?`,
    [campos.limite_ajuste_unidades, campos.limite_ajuste_valor_centavos,
     campos.limite_ajustes_dia, campos.validade_alerta_dias, campos.movimentos_anormais_dia,
     utilizadorId, agora(), empresaId],
  );
  return obterConfig(empresaId);
}

/* --------------------------- PAINEL FISCALIZAÇÃO -------------------------- */

export function painelFiscalizacao(empresaId, filialId) {
  const cfg = obterConfig(empresaId);
  const produtos = inventarioFilial(empresaId, filialId);
  const stock = produtos.reduce((acc, p) => {
    acc.stock_fisico += num(p.stock_fisico);
    acc.stock_disponivel += num(p.stock_disponivel);
    acc.stock_reservado += num(p.stock_reservado);
    acc.stock_bloqueado += num(p.stock_bloqueado);
    acc.stock_quarentena += num(p.stock_quarentena);
    acc.stock_danificado += num(p.stock_danificado);
    acc.stock_expirado += num(p.stock_expirado);
    acc.stock_recolhido += num(p.stock_recolhido);
    acc.stock_devolvido += num(p.stock_devolvido);
    acc.valor_custo_centavos += num(p.valor_custo_centavos);
    return acc;
  }, {
    stock_fisico: 0, stock_disponivel: 0, stock_reservado: 0, stock_bloqueado: 0,
    stock_quarentena: 0, stock_danificado: 0, stock_expirado: 0, stock_recolhido: 0,
    stock_devolvido: 0, valor_custo_centavos: 0,
  });

  const diferencas = all(
    `SELECT i.id, i.quantidade_sistema, i.quantidade_contada, i.diferenca,
            m.nome AS medicamento, l.numero_lote, inv.numero, inv.estado,
            ABS(i.diferenca) * COALESCE(l.preco_compra_centavos, m.preco_compra_centavos, 0) AS valor_centavos
       FROM inventarios_stock_itens i
       JOIN inventarios_stock inv ON inv.id = i.inventario_id
       JOIN medicamentos m ON m.id = i.medicamento_id
       JOIN lotes l ON l.id = i.lote_id
      WHERE inv.empresa_id = ? AND inv.filial_id = ?
        AND i.diferenca IS NOT NULL AND i.diferenca <> 0 AND i.ajustado = 0
      ORDER BY ABS(i.diferenca) DESC LIMIT 100`,
    [empresaId, filialId],
  );

  const hojeData = hoje();
  const movimentosHoje = all(
    `SELECT tipo, COUNT(*) AS quantidade_movimentos,
            COALESCE(SUM(CASE WHEN quantidade > 0 THEN quantidade ELSE 0 END), 0) AS unidades_entrada,
            COALESCE(SUM(CASE WHEN quantidade < 0 THEN -quantidade ELSE 0 END), 0) AS unidades_saida
       FROM movimentos_stock
      WHERE empresa_id = ? AND filial_id = ? AND substr(criado_em,1,10) = ?
      GROUP BY tipo`,
    [empresaId, filialId, hojeData],
  );

  const perdasPeriodo = get(
    `SELECT COUNT(*) AS movimentos,
            COALESCE(SUM(-ms.quantidade), 0) AS unidades,
            COALESCE(SUM(-ms.quantidade * COALESCE(l.preco_compra_centavos, m.preco_compra_centavos, 0)), 0) AS valor_centavos
       FROM movimentos_stock ms
       JOIN medicamentos m ON m.id = ms.medicamento_id
       JOIN lotes l ON l.id = ms.lote_id
      WHERE ms.empresa_id = ? AND ms.filial_id = ?
        AND ms.tipo IN ('perda','quebra','vencimento','ajuste')
        AND ms.quantidade < 0 AND ms.criado_em >= ?`,
    [empresaId, filialId, inicioHaDias(30)],
  );

  const lotes = all(
    `SELECT q.lote_id, q.quantidade, l.data_validade, l.estado_lote,
            COALESCE(l.preco_compra_centavos, m.preco_compra_centavos, 0) AS custo_centavos
       FROM (
         SELECT lote_id, SUM(quantidade) AS quantidade
           FROM movimentos_stock
          WHERE empresa_id = ? AND filial_id = ?
          GROUP BY lote_id HAVING SUM(quantidade) > 0
       ) q
       JOIN lotes l ON l.id = q.lote_id
       JOIN medicamentos m ON m.id = l.medicamento_id`,
    [empresaId, filialId],
  );
  const limiteValidade = new Date();
  limiteValidade.setUTCDate(limiteValidade.getUTCDate() + num(cfg.validade_alerta_dias));
  const limiteIso = limiteValidade.toISOString().slice(0, 10);
  let expirados = 0;
  let valorExpirado = 0;
  let proximos = 0;
  let valorProximo = 0;
  for (const lote of lotes) {
    const quantidade = num(lote.quantidade);
    const valor = quantidade * num(lote.custo_centavos);
    if (lote.data_validade && lote.data_validade < hojeData) {
      expirados += quantidade;
      valorExpirado += valor;
    } else if (lote.data_validade && lote.data_validade <= limiteIso) {
      proximos += quantidade;
      valorProximo += valor;
    }
  }

  const movimentos = movimentosHoje.reduce((acc, linha) => {
    acc.quantidade += num(linha.quantidade_movimentos);
    acc.entradas += num(linha.unidades_entrada);
    acc.saidas += num(linha.unidades_saida);
    if (linha.tipo === "ajuste") acc.ajustes += num(linha.quantidade_movimentos);
    return acc;
  }, { quantidade: 0, entradas: 0, saidas: 0, ajustes: 0 });

  const vendas30 = all(
    `SELECT medicamento_id, SUM(-quantidade) AS unidades
       FROM movimentos_stock
      WHERE empresa_id = ? AND filial_id = ? AND referencia_tipo = 'venda' AND quantidade < 0
        AND criado_em >= ?
      GROUP BY medicamento_id`,
    [empresaId, filialId, inicioHaDias(30)],
  );
  const vendasMap = new Map(vendas30.map((v) => [v.medicamento_id, num(v.unidades)]));
  const excesso = produtos.map((p) => {
    const vendas = num(vendasMap.get(p.id));
    const mediaDia = vendas / 30;
    const cobertura = mediaDia > 0 ? num(p.stock_disponivel) / mediaDia : null;
    const limite = Math.max(num(p.stock_minimo) * 4, 30);
    const parado = vendas === 0 && num(p.stock_fisico) > limite;
    const excessivo = cobertura !== null && cobertura > 180;
    return {
      medicamento_id: p.id, medicamento: p.nome, stock_fisico: num(p.stock_fisico),
      stock_disponivel: num(p.stock_disponivel), stock_minimo: num(p.stock_minimo),
      vendas_30_dias: vendas, cobertura_dias: cobertura === null ? null : Math.round(cobertura),
      valor_custo_centavos: num(p.valor_custo_centavos), parado, excessivo: parado || excessivo,
    };
  }).filter((p) => p.excesso).sort((a, b) => b.valor_custo_centavos - a.valor_custo_centavos);

  return {
    stock,
    diferencas: {
      total: diferencas.length,
      unidades: diferencas.reduce((s, d) => s + Math.abs(num(d.diferenca)), 0),
      valor_centavos: diferencas.reduce((s, d) => s + num(d.valor_centavos), 0),
      itens: diferencas.slice(0, 20),
    },
    expirados: { unidades: expirados, valor_centavos: valorExpirado },
    proximos_validade: { unidades: proximos, valor_centavos: valorProximo, dias: num(cfg.validade_alerta_dias) },
    movimentos_hoje: movimentos,
    perdas: {
      movimentos: num(perdasPeriodo?.movimentos),
      unidades: num(perdasPeriodo?.unidades),
      valor_movimentos_centavos: num(perdasPeriodo?.valor_centavos),
      valor_stock_expirado_centavos: valorExpirado,
      valor_identificado_centavos: num(perdasPeriodo?.valor_centavos) + valorExpirado,
    },
    excesso_stock: {
      total: excesso.length,
      valor_centavos: excesso.reduce((s, p) => s + p.valor_custo_centavos, 0),
      itens: excesso.slice(0, 20),
    },
    reposicao: alertasInteligentes(empresaId, filialId).reposicao.slice(0, 10),
    config: cfg,
    actualizado_em: agora(),
  };
}

/* ------------------------------ RASTREABILIDADE --------------------------- */

export function listarRastreabilidade(empresaId, filialId, filtros = {}) {
  const condicoes = ["ms.empresa_id = ?", "ms.filial_id = ?"];
  const params = [empresaId, filialId];
  if (filtros.utilizadorId) { condicoes.push("ms.utilizador_id = ?"); params.push(filtros.utilizadorId); }
  if (filtros.tipo) { condicoes.push("ms.tipo = ?"); params.push(filtros.tipo); }
  if (filtros.loteId) { condicoes.push("ms.lote_id = ?"); params.push(filtros.loteId); }
  if (filtros.medicamentoId) { condicoes.push("ms.medicamento_id = ?"); params.push(filtros.medicamentoId); }
  const desde = dataValida(filtros.desde, "desde");
  const ate = dataValida(filtros.ate, "ate");
  if (desde) { condicoes.push("substr(ms.criado_em,1,10) >= ?"); params.push(desde); }
  if (ate) { condicoes.push("substr(ms.criado_em,1,10) <= ?"); params.push(ate); }
  return all(
    `SELECT ms.id, ms.tipo, ms.quantidade, ms.quantidade_antes, ms.quantidade_depois,
            ms.motivo, ms.referencia_tipo, ms.referencia_id, ms.criado_em,
            m.nome AS medicamento, m.codigo_barras, l.numero_lote, l.data_validade,
            u.nome AS funcionario, u.id AS utilizador_id,
            a.nome AS armazem, loc.nome AS localizacao,
            loc.corredor, loc.prateleira, loc.posicao
       FROM movimentos_stock ms
       JOIN medicamentos m ON m.id = ms.medicamento_id
       JOIN lotes l ON l.id = ms.lote_id
       LEFT JOIN utilizadores u ON u.id = ms.utilizador_id
       LEFT JOIN armazens a ON a.id = ms.armazem_id
       LEFT JOIN locais_stock loc ON loc.id = ms.local_stock_id
      WHERE ${condicoes.join(" AND ")}
      ORDER BY ms.criado_em DESC, ms.id DESC LIMIT 500`,
    params,
  );
}

/* --------------------------- DETECÇÃO IRREGULARIDADES --------------------- */

export function detetarIrregularidades(empresaId, filialId) {
  const cfg = obterConfig(empresaId);
  const desde30 = inicioHaDias(30);
  const desde7 = inicioHaDias(7);
  const alertas = [];

  const diferencas = all(
    `SELECT i.id, inv.numero, inv.estado, m.nome AS medicamento, l.numero_lote,
            i.quantidade_sistema, i.quantidade_contada, i.diferenca,
            ABS(i.diferenca) * COALESCE(l.preco_compra_centavos, m.preco_compra_centavos, 0) AS valor_centavos
       FROM inventarios_stock_itens i
       JOIN inventarios_stock inv ON inv.id = i.inventario_id
       JOIN medicamentos m ON m.id = i.medicamento_id
       JOIN lotes l ON l.id = i.lote_id
      WHERE inv.empresa_id = ? AND inv.filial_id = ?
        AND i.diferenca IS NOT NULL AND i.diferenca <> 0 AND i.ajustado = 0
      ORDER BY ABS(i.diferenca) DESC LIMIT 30`,
    [empresaId, filialId],
  );
  for (const d of diferencas) {
    alertas.push({
      chave: `inventario:${d.id}`,
      tipo: "diferenca_inventario",
      severidade: Math.abs(num(d.valor_centavos)) >= num(cfg.limite_ajuste_valor_centavos) ? "alta" : "media",
      titulo: `Diferença de inventário: ${d.medicamento}`,
      detalhe: `Inventário ${d.numero}, lote ${d.numero_lote}: sistema ${d.quantidade_sistema}, contado ${d.quantidade_contada}, diferença ${d.diferenca}.`,
      referencia_tipo: "inventario_item",
      referencia_id: d.id,
    });
  }

  const saidas = all(
    `SELECT ms.id, ms.criado_em, ms.quantidade, ms.tipo, ms.motivo,
            m.nome AS medicamento, u.nome AS funcionario
       FROM movimentos_stock ms
       JOIN medicamentos m ON m.id = ms.medicamento_id
       LEFT JOIN utilizadores u ON u.id = ms.utilizador_id
      WHERE ms.empresa_id = ? AND ms.filial_id = ? AND ms.quantidade < 0
        AND ms.criado_em >= ?
        AND ms.tipo IN ('saida','perda','quebra','vencimento')
        AND (ms.referencia_tipo IS NULL OR ms.referencia_tipo NOT IN (${TIPOS_SAIDA_COM_DOCUMENTO.map(() => "?").join(",")}))
      ORDER BY ms.criado_em DESC LIMIT 30`,
    [empresaId, filialId, desde30, ...TIPOS_SAIDA_COM_DOCUMENTO],
  );
  for (const s of saidas) {
    alertas.push({
      chave: `saida_sem_documento:${s.id}`,
      tipo: "saida_sem_documento",
      severidade: "alta",
      titulo: `Saída sem documento de suporte: ${s.medicamento}`,
      detalhe: `${Math.abs(num(s.quantidade))} unidade(s) por ${s.funcionario ?? "utilizador não identificado"} em ${s.criado_em}. Motivo: ${s.motivo ?? "não indicado"}.`,
      referencia_tipo: "movimento_stock",
      referencia_id: s.id,
    });
  }

  const ajustes = all(
    `SELECT ms.utilizador_id, u.nome AS funcionario, substr(ms.criado_em,1,10) AS dia,
            COUNT(*) AS movimentos, SUM(ABS(ms.quantidade)) AS unidades,
            SUM(ABS(ms.quantidade) * COALESCE(l.preco_compra_centavos, m.preco_compra_centavos, 0)) AS valor_centavos
       FROM movimentos_stock ms
       JOIN medicamentos m ON m.id = ms.medicamento_id
       JOIN lotes l ON l.id = ms.lote_id
       LEFT JOIN utilizadores u ON u.id = ms.utilizador_id
      WHERE ms.empresa_id = ? AND ms.filial_id = ? AND ms.tipo = 'ajuste' AND ms.criado_em >= ?
      GROUP BY ms.utilizador_id, substr(ms.criado_em,1,10)
     HAVING COUNT(*) >= ? OR SUM(ABS(ms.quantidade)) >= ?`,
    [empresaId, filialId, desde30, num(cfg.limite_ajustes_dia), num(cfg.limite_ajuste_unidades) * 2],
  );
  for (const a of ajustes) {
    alertas.push({
      chave: `ajustes_excessivos:${a.utilizador_id ?? "sem-utilizador"}:${a.dia}`,
      tipo: "ajustes_excessivos",
      severidade: "alta",
      titulo: `Volume de ajustes a analisar: ${a.funcionario ?? "utilizador não identificado"}`,
      detalhe: `${a.movimentos} ajuste(s) em ${a.dia}, ${a.unidades} unidade(s), valor de custo ${num(a.valor_centavos)} cêntimos. Limite diário: ${cfg.limite_ajustes_dia}.`,
      referencia_tipo: "utilizador",
      referencia_id: a.utilizador_id,
    });
  }

  const repetidos = all(
    `SELECT ms.utilizador_id, u.nome AS funcionario, ms.lote_id, ms.tipo, ms.quantidade,
            COUNT(*) AS repeticoes, MIN(ms.criado_em) AS primeiro, MAX(ms.criado_em) AS ultimo
       FROM movimentos_stock ms
       LEFT JOIN utilizadores u ON u.id = ms.utilizador_id
      WHERE ms.empresa_id = ? AND ms.filial_id = ? AND ms.criado_em >= ?
      GROUP BY ms.utilizador_id, ms.lote_id, ms.tipo, ms.quantidade, substr(ms.criado_em,1,16)
     HAVING COUNT(*) > 1
      ORDER BY COUNT(*) DESC LIMIT 20`,
    [empresaId, filialId, desde7],
  );
  for (const r of repetidos) {
    alertas.push({
      chave: `movimento_repetido:${r.utilizador_id}:${r.lote_id}:${r.tipo}:${r.quantidade}:${r.primeiro}`,
      tipo: "movimento_repetido",
      severidade: "media",
      titulo: `Movimentos repetidos: ${r.funcionario ?? "utilizador não identificado"}`,
      detalhe: `${r.repeticoes} movimento(s) de ${r.tipo} com ${r.quantidade} unidade(s) no mesmo minuto.`,
      referencia_tipo: "lote",
      referencia_id: r.lote_id,
    });
  }

  const negativos = all(
    `SELECT ms.id, ms.criado_em, ms.quantidade_depois, m.nome AS medicamento, l.numero_lote,
            u.nome AS funcionario
       FROM movimentos_stock ms
       JOIN medicamentos m ON m.id = ms.medicamento_id
       JOIN lotes l ON l.id = ms.lote_id
       LEFT JOIN utilizadores u ON u.id = ms.utilizador_id
      WHERE ms.empresa_id = ? AND ms.filial_id = ? AND ms.quantidade_depois < 0
      ORDER BY ms.criado_em DESC LIMIT 20`,
    [empresaId, filialId],
  );
  for (const n of negativos) {
    alertas.push({
      chave: `stock_negativo:${n.id}`,
      tipo: "venda_acima_disponibilidade",
      severidade: "critica",
      titulo: `Stock negativo registado: ${n.medicamento}`,
      detalhe: `Lote ${n.numero_lote} ficou com ${n.quantidade_depois} unidade(s) após movimento de ${n.funcionario ?? "utilizador não identificado"} em ${n.criado_em}.`,
      referencia_tipo: "movimento_stock",
      referencia_id: n.id,
    });
  }

  const precos = all(
    `SELECT ph.id, ph.criado_em, ph.preco_venda_centavos, ph.motivo, m.nome AS medicamento,
            u.nome AS funcionario, me.papel
       FROM medicamento_precos_historico ph
       JOIN medicamentos m ON m.id = ph.medicamento_id
       LEFT JOIN utilizadores u ON u.id = ph.alterado_por
       LEFT JOIN membros_empresa me ON me.utilizador_id = ph.alterado_por AND me.empresa_id = ph.empresa_id
      WHERE ph.empresa_id = ? AND ph.criado_em >= ?
        AND COALESCE(me.papel, '') NOT IN ('proprietario','diretor_tecnico','superadministrador')
      ORDER BY ph.criado_em DESC LIMIT 20`,
    [empresaId, desde30],
  );
  for (const p of precos) {
    alertas.push({
      chave: `preco_nao_autorizado:${p.id}`,
      tipo: "preco_nao_autorizado",
      severidade: "alta",
      titulo: `Alteração de preço a confirmar: ${p.medicamento}`,
      detalhe: `Preço de venda ${p.preco_venda_centavos} cêntimos alterado por ${p.funcionario ?? "utilizador não identificado"} (${p.papel ?? "perfil não identificado"}). Motivo: ${p.motivo ?? "não indicado"}.`,
      referencia_tipo: "preco_historico",
      referencia_id: p.id,
    });
  }

  const contagemUtilizador = all(
    `SELECT ms.utilizador_id, u.nome AS funcionario, substr(ms.criado_em,1,10) AS dia, COUNT(*) AS total
       FROM movimentos_stock ms
       LEFT JOIN utilizadores u ON u.id = ms.utilizador_id
      WHERE ms.empresa_id = ? AND ms.filial_id = ? AND ms.criado_em >= ?
      GROUP BY ms.utilizador_id, substr(ms.criado_em,1,10)`,
    [empresaId, filialId, desde30],
  );
  const porUtilizador = new Map();
  for (const linha of contagemUtilizador) {
    const chave = linha.utilizador_id ?? "sem-utilizador";
    if (!porUtilizador.has(chave)) {
      porUtilizador.set(chave, { nome: linha.funcionario, dias: [] });
    }
    porUtilizador.get(chave).dias.push({ dia: linha.dia, total: num(linha.total) });
  }
  for (const [utilizadorId, dados] of porUtilizador) {
    if (dados.dias.length < 3) continue;
    const total = dados.dias.reduce((s, d) => s + d.total, 0);
    const media = total / dados.dias.length;
    const ultimo = dados.dias.find((d) => d.dia === hoje());
    if (ultimo && ultimo.total >= num(cfg.movimentos_anormais_dia) && ultimo.total > media * 3) {
      alertas.push({
        chave: `movimentos_anormais:${utilizadorId}:${hoje()}`,
        tipo: "movimentos_anormais",
        severidade: "media",
        titulo: `Movimentos acima do padrão: ${dados.nome ?? "utilizador não identificado"}`,
        detalhe: `${ultimo.total} movimentos hoje contra uma média de ${media.toFixed(1)} por dia ativo nos últimos 30 dias.`,
        referencia_tipo: "utilizador",
        referencia_id: utilizadorId === "sem-utilizador" ? null : utilizadorId,
      });
    }
  }

  return alertas;
}

export function sincronizarAlertas(empresaId, filialId) {
  const detectados = detetarIrregularidades(empresaId, filialId);
  transacao(() => {
    for (const alerta of detectados) {
      run(
        `INSERT INTO stock_control_alertas
           (id, empresa_id, filial_id, chave, tipo, severidade, titulo, detalhe,
            referencia_tipo, referencia_id, estado, criado_em, actualizado_em)
         VALUES (?,?,?,?,?,?,?,?,?,?,'novo',?,?)
         ON CONFLICT(empresa_id, chave) DO UPDATE SET
           severidade = excluded.severidade,
           titulo = excluded.titulo,
           detalhe = excluded.detalhe,
           actualizado_em = excluded.actualizado_em
         WHERE stock_control_alertas.estado = 'novo'`,
        [id(), empresaId, filialId, alerta.chave, alerta.tipo, alerta.severidade,
         alerta.titulo, alerta.detalhe, alerta.referencia_tipo, alerta.referencia_id, agora(), agora()],
      );
    }
  });
  return listarAlertas(empresaId, filialId);
}

export function listarAlertas(empresaId, filialId, { estado = null, tipo = null } = {}) {
  const condicoes = ["empresa_id = ?", "filial_id = ?"];
  const params = [empresaId, filialId];
  if (estado) { condicoes.push("estado = ?"); params.push(estado); }
  if (tipo) { condicoes.push("tipo = ?"); params.push(tipo); }
  return all(
    `SELECT a.*, u.nome AS reconhecido_nome
       FROM stock_control_alertas a
       LEFT JOIN utilizadores u ON u.id = a.reconhecido_por
      WHERE ${condicoes.join(" AND ")}
      ORDER BY CASE severidade WHEN 'critica' THEN 0 WHEN 'alta' THEN 1 WHEN 'media' THEN 2 ELSE 3 END,
               a.criado_em DESC LIMIT 300`,
    params,
  );
}

export function actualizarAlerta({ empresaId, filialId, alertaId, estado, utilizadorId }) {
  if (!["em_analise", "resolvido", "novo"].includes(estado)) throw erro400("Estado de alerta inválido.");
  const alerta = get(
    `SELECT * FROM stock_control_alertas WHERE id = ? AND empresa_id = ? AND filial_id = ?`,
    [alertaId, empresaId, filialId],
  );
  if (!alerta) throw erro404("Alerta não encontrado.");
  run(
    `UPDATE stock_control_alertas SET estado = ?, reconhecido_por = ?, reconhecido_em = ?, actualizado_em = ?
      WHERE id = ?`,
    [estado, utilizadorId, agora(), agora(), alertaId],
  );
  return get(`SELECT * FROM stock_control_alertas WHERE id = ?`, [alertaId]);
}

/* ------------------------------- INVENTÁRIO ------------------------------- */

export function criarInventarioControl({ empresaId, filialId, utilizadorId, dados = {} }) {
  const tipo = dados.tipo ?? "geral";
  if (!["geral", "categoria", "armazem", "prateleira", "lote"].includes(tipo)) {
    throw erro400("Tipo de inventário inválido.");
  }
  return criarInventario({
    empresaId, filialId, utilizadorId,
    armazemId: dados.armazemId ?? null,
    tipo,
    categoriaId: dados.categoriaId ?? null,
    localStockId: dados.localStockId ?? null,
    loteId: dados.loteId ?? null,
    contagemCega: Boolean(dados.contagemCega),
    observacoes: dados.observacoes ?? null,
  });
}

export function obterInventarioControl(empresaId, inventarioId, { revelar = false } = {}) {
  const inventario = obterInventario(empresaId, inventarioId);
  const ocultar = Boolean(inventario.contagem_cega) && !revelar;
  inventario.contagem_oculta = ocultar;
  inventario.aprovacao = inventario.aprovacao_id
    ? get(`SELECT * FROM stock_control_aprovacoes WHERE id = ? AND empresa_id = ?`, [inventario.aprovacao_id, empresaId])
    : null;
  if (ocultar) {
    inventario.itens = inventario.itens.map((item) => {
      const { quantidade_sistema, diferenca, quantidade_primeira_contagem, quantidade_segunda_contagem, ...resto } = item;
      return { ...resto, contagem_cega: true };
    });
    inventario.total_diferenca = null;
    inventario.divergencias = null;
  }
  return inventario;
}

export function procurarProdutoInventario(empresaId, inventarioId, codigo, { revelar = false } = {}) {
  const termo = String(codigo ?? "").trim();
  if (!termo) throw erro400("Introduza o código de barras ou o número do lote.");
  const inventario = obterInventario(empresaId, inventarioId);
  const itens = inventario.itens.filter((item) =>
    item.codigo_barras === termo || item.medicamento_codigo_barras === termo
    || item.numero_lote === termo);
  if (itens.length === 0) throw erro404("Produto ou lote não encontrado neste inventário.");
  const ocultar = Boolean(inventario.contagem_cega) && !revelar;
  return itens.map((item) => {
    if (!ocultar) return item;
    const { quantidade_sistema, diferenca, quantidade_primeira_contagem, quantidade_segunda_contagem, ...resto } = item;
    return { ...resto, contagem_cega: true };
  });
}

function itemDoInventario(empresaId, inventarioId, itemId) {
  const inventario = get(
    `SELECT * FROM inventarios_stock WHERE id = ? AND empresa_id = ?`,
    [inventarioId, empresaId],
  );
  if (!inventario) throw erro404("Inventário não encontrado.");
  if (inventario.estado !== "aberto") throw erro409("Este inventário já não está aberto para contagens.");
  const item = get(
    `SELECT * FROM inventarios_stock_itens WHERE id = ? AND inventario_id = ?`,
    [itemId, inventarioId],
  );
  if (!item) throw erro400("Item de inventário inválido.");
  return { inventario, item };
}

export function registarContagemControl({ empresaId, inventarioId, utilizadorId, dados = {}, revelar = false }) {
  const { inventario } = itemDoInventario(empresaId, inventarioId, dados.itemId);
  const quantidade = inteiro(dados.quantidade, "quantidade", { minimo: 0, obrigatorio: true });
  return transacao(() => {
    run(
      `UPDATE inventarios_stock_itens
          SET quantidade_contada = ?, diferenca = ? - quantidade_sistema,
              quantidade_primeira_contagem = COALESCE(quantidade_primeira_contagem, ?),
              justificacao = COALESCE(?, justificacao),
              contado_por = ?, contado_em = ?
        WHERE id = ? AND inventario_id = ?`,
      [quantidade, quantidade, quantidade, texto(dados.justificacao, "justificacao", { max: 500 }),
       utilizadorId, agora(), dados.itemId, inventarioId],
    );
    run(`UPDATE inventarios_stock SET actualizado_em = ? WHERE id = ?`, [agora(), inventarioId]);
    return obterInventarioControl(empresaId, inventarioId, { revelar });
  });
}

export function registarSegundaContagem({ empresaId, inventarioId, utilizadorId, dados = {}, revelar = false }) {
  const { item } = itemDoInventario(empresaId, inventarioId, dados.itemId);
  const quantidade = inteiro(dados.quantidade, "quantidade", { minimo: 0, obrigatorio: true });
  if (item.quantidade_primeira_contagem === null) {
    throw erro409("A primeira contagem tem de ser registada antes da segunda contagem.");
  }
  run(
    `UPDATE inventarios_stock_itens
        SET quantidade_segunda_contagem = ?, quantidade_contada = ?, diferenca = ? - quantidade_sistema,
            segunda_contagem_por = ?, segunda_contagem_em = ?
      WHERE id = ? AND inventario_id = ?`,
    [quantidade, quantidade, quantidade, utilizadorId, agora(), dados.itemId, inventarioId],
  );
  run(`UPDATE inventarios_stock SET actualizado_em = ? WHERE id = ?`, [agora(), inventarioId]);
  return obterInventarioControl(empresaId, inventarioId, { revelar });
}

function custoUnitario(item) {
  return num(item.lote_custo) || num(item.medicamento_custo) || 0;
}

function stockNoLocal(empresaId, filialId, item) {
  if (item.local_stock_id) {
    const linha = get(
      `SELECT COALESCE(SUM(quantidade), 0) AS quantidade FROM movimentos_stock
        WHERE empresa_id = ? AND filial_id = ? AND lote_id = ? AND local_stock_id = ?`,
      [empresaId, filialId, item.lote_id, item.local_stock_id],
    );
    return num(linha?.quantidade);
  }
  return stockFisicoLote({
    empresaId, filialId, loteId: item.lote_id,
    armazemId: item.armazem_id ?? null,
  });
}

function aplicarAjustesInventario({ empresaId, inventario, itens, utilizadorId, aprovacaoId = null }) {
  return transacao(() => {
    for (const item of itens) {
      if (!item.diferenca || item.ajustado) continue;
      const alvo = num(item.quantidade_contada);
      const actual = stockNoLocal(empresaId, inventario.filial_id, item);
      const delta = alvo - actual;
      if (delta === 0) {
        run(`UPDATE inventarios_stock_itens SET ajustado = 1 WHERE id = ?`, [item.id]);
        continue;
      }
      registarMovimento({
        empresaId,
        filialId: inventario.filial_id,
        medicamentoId: item.medicamento_id,
        loteId: item.lote_id,
        localStockId: item.local_stock_id,
        armazemId: item.armazem_id ?? inventario.armazem_id,
        tipo: "ajuste",
        quantidade: delta,
        motivo: item.justificacao ?? "Ajuste de inventário",
        referenciaTipo: "inventario",
        referenciaId: inventario.id,
        inventarioId: inventario.id,
        utilizadorId,
        idempotenciaChave: `stock-control:${inventario.id}:${item.id}:${aprovacaoId ?? "auto"}`,
      });
      run(`UPDATE inventarios_stock_itens SET ajustado = 1 WHERE id = ?`, [item.id]);
    }
    run(
      `UPDATE inventarios_stock
          SET estado = 'concluido', concluido_em = ?, aprovado_por = COALESCE(aprovado_por, ?),
              aprovado_em = COALESCE(aprovado_em, ?), actualizado_em = ?
        WHERE id = ?`,
      [agora(), utilizadorId, agora(), agora(), inventario.id],
    );
    if (aprovacaoId) {
      run(
        `UPDATE stock_control_aprovacoes
            SET estado = 'aprovada', decidido_por = ?, decidido_em = ?
          WHERE id = ?`,
        [utilizadorId, agora(), aprovacaoId],
      );
    }
    return obterInventario(empresaId, inventario.id);
  });
}

export function finalizarInventarioControl({ empresaId, inventarioId, utilizadorId, observacoes = null }) {
  const cfg = obterConfig(empresaId);
  const inventario = get(
    `SELECT * FROM inventarios_stock WHERE id = ? AND empresa_id = ?`,
    [inventarioId, empresaId],
  );
  if (!inventario) throw erro404("Inventário não encontrado.");
  if (inventario.estado !== "aberto") throw erro409("Este inventário já foi fechado ou aguarda aprovação.");

  const itens = all(
    `SELECT i.*, l.preco_compra_centavos AS lote_custo, m.preco_compra_centavos AS medicamento_custo
       FROM inventarios_stock_itens i
       JOIN lotes l ON l.id = i.lote_id
       JOIN medicamentos m ON m.id = i.medicamento_id
      WHERE i.inventario_id = ?`,
    [inventarioId],
  );
  if (itens.length === 0) throw erro409("O inventário não tem itens para conferir.");
  const naoContados = itens.filter((i) => i.quantidade_contada === null);
  if (naoContados.length > 0) {
    throw erro409(`Existem ${naoContados.length} item(ns) por contar. Conclua a contagem antes de fechar.`, {
      codigo: "INVENTARIO_INCOMPLETO", itens: naoContados.length,
    });
  }

  const relevantes = Math.max(1, Math.min(5, num(cfg.limite_ajuste_unidades)));
  for (const item of itens) {
    if (num(item.diferenca) !== 0 && !item.justificacao) {
      throw erro409(`Justificação obrigatória para a diferença do lote ${item.lote_id}.`, {
        codigo: "JUSTIFICACAO_OBRIGATORIA", itemId: item.id,
      });
    }
    if (Math.abs(num(item.diferenca)) >= relevantes && item.quantidade_segunda_contagem === null) {
      throw erro409(`O item ${item.id} tem uma diferença relevante e exige segunda contagem.`, {
        codigo: "SEGUNDA_CONTAGEM_OBRIGATORIA", itemId: item.id,
      });
    }
  }

  const totalUnidades = itens.reduce((s, i) => s + Math.abs(num(i.diferenca)), 0);
  const totalValor = itens.reduce((s, i) => s + Math.abs(num(i.diferenca)) * custoUnitario(i), 0);
  const exigeAprovacao = totalUnidades > num(cfg.limite_ajuste_unidades)
    || totalValor > num(cfg.limite_ajuste_valor_centavos);

  if (exigeAprovacao) {
    const aprovacaoId = id();
    transacao(() => {
      run(
        `INSERT INTO stock_control_aprovacoes
           (id, empresa_id, filial_id, tipo, referencia_tipo, referencia_id, resumo, dados,
            valor_centavos, estado, solicitado_por, solicitado_em)
         VALUES (?,?,?,'ajuste_inventario','inventario',?,?,?,?,'pendente',?,?)`,
        [aprovacaoId, empresaId, inventario.filial_id, inventarioId,
         `Inventário ${inventario.numero}: ${totalUnidades} unidade(s) de diferença`,
         JSON.stringify({ inventarioId, totalUnidades, totalValor }),
         totalValor, utilizadorId, agora()],
      );
      run(
        `UPDATE inventarios_stock
            SET estado = 'aguarda_aprovacao', aprovacao_id = ?, observacoes = COALESCE(?, observacoes),
                actualizado_em = ?
          WHERE id = ?`,
        [aprovacaoId, texto(observacoes, "observacoes", { max: 500 }), agora(), inventarioId],
      );
    });
    return obterInventarioControl(empresaId, inventarioId, { revelar: true });
  }

  return aplicarAjustesInventario({ empresaId, inventario, itens, utilizadorId });
}

export function listarAprovacoes(empresaId, filialId, { estado = "pendente" } = {}) {
  const condicoes = ["a.empresa_id = ?", "a.filial_id = ?"];
  const params = [empresaId, filialId];
  if (estado && estado !== "todas") { condicoes.push("a.estado = ?"); params.push(estado); }
  return all(
    `SELECT a.*, s.nome AS solicitado_nome, d.nome AS decidido_nome, i.numero AS inventario_numero
       FROM stock_control_aprovacoes a
       LEFT JOIN utilizadores s ON s.id = a.solicitado_por
       LEFT JOIN utilizadores d ON d.id = a.decidido_por
       LEFT JOIN inventarios_stock i ON i.id = a.referencia_id AND a.referencia_tipo = 'inventario'
      WHERE ${condicoes.join(" AND ")}
      ORDER BY a.solicitado_em DESC LIMIT 100`,
    params,
  );
}

export function decidirAprovacao({ empresaId, filialId, aprovacaoId, utilizadorId, decisao, motivo = null }) {
  if (!["aprovada", "rejeitada"].includes(decisao)) throw erro400("Decisão inválida.");
  const aprovacao = get(
    `SELECT * FROM stock_control_aprovacoes WHERE id = ? AND empresa_id = ? AND filial_id = ?`,
    [aprovacaoId, empresaId, filialId],
  );
  if (!aprovacao) throw erro404("Aprovação não encontrada.");
  if (aprovacao.estado !== "pendente") throw erro409("Esta aprovação já foi decidida.");
  if (aprovacao.solicitado_por === utilizadorId) {
    throw erro403("A aprovação tem de ser feita por um utilizador diferente de quem solicitou.");
  }
  if (decisao === "rejeitada") {
    transacao(() => {
      run(
        `UPDATE stock_control_aprovacoes
            SET estado = 'rejeitada', decidido_por = ?, decidido_em = ?, decisao_motivo = ?
          WHERE id = ?`,
        [utilizadorId, agora(), texto(motivo, "motivo", { max: 500 }), aprovacaoId],
      );
      if (aprovacao.referencia_tipo === "inventario") {
        run(
          `UPDATE inventarios_stock SET estado = 'rejeitado', actualizado_em = ? WHERE id = ?`,
          [agora(), aprovacao.referencia_id],
        );
      }
    });
    return get(`SELECT * FROM stock_control_aprovacoes WHERE id = ?`, [aprovacaoId]);
  }

  if (aprovacao.referencia_tipo === "inventario") {
    const inventario = get(
      `SELECT * FROM inventarios_stock WHERE id = ? AND empresa_id = ?`,
      [aprovacao.referencia_id, empresaId],
    );
    if (!inventario) throw erro404("Inventário associado não encontrado.");
    if (inventario.estado !== "aguarda_aprovacao") throw erro409("O inventário não está a aguardar aprovação.");
    const itens = all(
      `SELECT i.*, l.preco_compra_centavos AS lote_custo, m.preco_compra_centavos AS medicamento_custo
         FROM inventarios_stock_itens i
         JOIN lotes l ON l.id = i.lote_id
         JOIN medicamentos m ON m.id = i.medicamento_id
        WHERE i.inventario_id = ?`,
      [inventario.id],
    );
    return aplicarAjustesInventario({
      empresaId, inventario, itens, utilizadorId, aprovacaoId,
    });
  }

  if (aprovacao.referencia_tipo === "lote" && aprovacao.tipo === "ajuste_manual") {
    let dados;
    try { dados = JSON.parse(aprovacao.dados || "{}"); } catch { dados = {}; }
    const lote = get(
      `SELECT * FROM lotes WHERE id = ? AND empresa_id = ?`,
      [dados.loteId ?? aprovacao.referencia_id, empresaId],
    );
    if (!lote) throw erro404("Lote associado não encontrado.");
    const actual = stockFisicoLote({
      empresaId, filialId, loteId: lote.id, armazemId: dados.armazemId ?? null,
    });
    const delta = num(dados.quantidadeContada) - actual;
    transacao(() => {
      if (delta !== 0) {
        registarMovimento({
          empresaId, filialId, medicamentoId: lote.medicamento_id, loteId: lote.id,
          armazemId: dados.armazemId ?? null, tipo: "ajuste", quantidade: delta,
          motivo: dados.justificacao ?? "Ajuste manual aprovado",
          referenciaTipo: "ajuste_manual", referenciaId: aprovacaoId, utilizadorId,
          idempotenciaChave: `stock-control:aprovacao:${aprovacaoId}`,
        });
      }
      run(
        `UPDATE stock_control_aprovacoes
            SET estado = 'aprovada', decidido_por = ?, decidido_em = ?, decisao_motivo = ?
          WHERE id = ?`,
        [utilizadorId, agora(), texto(motivo, "motivo", { max: 500 }), aprovacaoId],
      );
    });
    return get(`SELECT * FROM stock_control_aprovacoes WHERE id = ?`, [aprovacaoId]);
  }

  throw erro409("Tipo de aprovação ainda não suportado por este fluxo.");
}

/* ---------------------------- AJUSTE CONTROLADO --------------------------- */

export function criarAjusteControl({
  empresaId, filialId, utilizadorId, dados = {},
}) {
  const justificacao = texto(dados.justificacao, "justificacao", { max: 500 });
  if (!justificacao) throw erro400("A justificação do ajuste é obrigatória.");
  const lote = get(
    `SELECT l.*, m.preco_compra_centavos AS medicamento_custo
       FROM lotes l JOIN medicamentos m ON m.id = l.medicamento_id
      WHERE l.id = ? AND l.empresa_id = ?`,
    [dados.loteId, empresaId],
  );
  if (!lote) throw erro404("Lote não encontrado.");
  const alvo = inteiro(dados.quantidadeContada, "quantidadeContada", { minimo: 0, obrigatorio: true });
  const armazemId = dados.armazemId ?? lote.armazem_id ?? null;
  if (!armazemId) throw erro400("Indique o armazém do ajuste.");
  const armazem = get(
    `SELECT id FROM armazens WHERE id = ? AND empresa_id = ? AND filial_id = ?`,
    [armazemId, empresaId, filialId],
  );
  if (!armazem) throw erro400("Armazém inválido para esta filial.");
  const actual = stockFisicoLote({ empresaId, filialId, loteId: lote.id, armazemId });
  const delta = alvo - actual;
  if (delta === 0) throw erro409("A quantidade contada é igual ao stock físico atual; não há ajuste a registar.");
  const custo = num(lote.preco_compra_centavos) || num(lote.medicamento_custo);
  const valor = Math.abs(delta) * custo;
  const cfg = obterConfig(empresaId);
  const exigeAprovacao = Math.abs(delta) > num(cfg.limite_ajuste_unidades)
    || valor > num(cfg.limite_ajuste_valor_centavos);

  if (exigeAprovacao) {
    const aprovacaoId = id();
    run(
      `INSERT INTO stock_control_aprovacoes
         (id, empresa_id, filial_id, tipo, referencia_tipo, referencia_id, resumo, dados,
          valor_centavos, estado, solicitado_por, solicitado_em)
       VALUES (?,?,?,'ajuste_manual','lote',?,?,?,?,'pendente',?,?)`,
      [aprovacaoId, empresaId, filialId, lote.id,
       `Ajuste manual do lote ${lote.numero_lote}: ${delta} unidade(s)`,
       JSON.stringify({ loteId: lote.id, armazemId, quantidadeContada: alvo, delta, justificacao, custo }),
       valor, utilizadorId, agora()],
    );
    return {
      estado: "aguarda_aprovacao", aprovacao_id: aprovacaoId, delta,
      mensagem: "Ajuste relevante registado para aprovação independente.",
    };
  }

  return registarMovimento({
    empresaId, filialId, medicamentoId: lote.medicamento_id, loteId: lote.id,
    armazemId, tipo: "ajuste", quantidade: delta, motivo: justificacao,
    referenciaTipo: "ajuste_manual", referenciaId: null, utilizadorId,
    idempotenciaChave: `stock-control:ajuste:${id()}`,
  });
}

/* --------------------------------- ESTORNOS ------------------------------- */

export function estornarMovimento({ empresaId, filialId, movimentoId, utilizadorId, justificacao }) {
  const original = get(
    `SELECT * FROM movimentos_stock WHERE id = ? AND empresa_id = ? AND filial_id = ?`,
    [movimentoId, empresaId, filialId],
  );
  if (!original) throw erro404("Movimento não encontrado.");
  if (original.tipo === "estorno") throw erro409("Um estorno não pode ser estornado.");
  if (["venda", "transferencia_saida", "transferencia_entrada"].includes(original.tipo)) {
    throw erro409("Movimentos de venda ou transferência estornam-se pelo documento de origem.");
  }
  const motivo = texto(justificacao, "justificacao", { max: 500 });
  if (!motivo) throw erro400("A justificação do estorno é obrigatória.");
  const existente = get(
    `SELECT id FROM movimentos_stock
      WHERE empresa_id = ? AND referencia_tipo = 'estorno' AND referencia_id = ?`,
    [empresaId, original.id],
  );
  if (existente) throw erro409("Este movimento já foi estornado.", { codigo: "MOVIMENTO_JA_ESTORNADO", estornoId: existente.id });
  const chave = `stock-control:estorno:${original.id}`;
  registarMovimento({
    empresaId, filialId,
    medicamentoId: original.medicamento_id,
    loteId: original.lote_id,
    localStockId: original.local_stock_id ?? null,
    armazemId: original.armazem_id ?? null,
    tipo: "estorno",
    quantidade: -num(original.quantidade),
    motivo,
    referenciaTipo: "estorno",
    referenciaId: original.id,
    utilizadorId,
    idempotenciaChave: chave,
  });
  return get(
    `SELECT * FROM movimentos_stock WHERE empresa_id = ? AND idempotencia_chave = ?`,
    [empresaId, chave],
  );
}

/* --------------------------------- RELATÓRIOS ----------------------------- */

export function relatorioControl(empresaId, filialId, { tipo, desde = null, ate = null } = {}) {
  const inicio = dataValida(desde, "desde") ?? new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
  const fim = dataValida(ate, "ate") ?? hoje();
  const params = [empresaId, filialId, inicio, fim];
  const comPeriodo = (condicao, extras = []) => [condicao, [...params, ...extras]];

  const relatorios = {
    diferencas_inventario: () => {
      const [filtro, p] = comPeriodo(
        `inv.empresa_id = ? AND inv.filial_id = ? AND substr(inv.iniciado_em,1,10) BETWEEN ? AND ?`,
      );
      return {
        titulo: "Diferenças de inventário",
        colunas: ["Inventário", "Data", "Produto", "Lote", "Sistema", "Contado", "Diferença", "Valor (cêntimos)", "Estado"],
        linhas: all(
          `SELECT inv.numero, substr(inv.iniciado_em,1,10) AS data, m.nome AS produto,
                  l.numero_lote, i.quantidade_sistema, i.quantidade_contada, i.diferenca,
                  ABS(i.diferenca) * COALESCE(l.preco_compra_centavos, m.preco_compra_centavos, 0) AS valor_centavos,
                  inv.estado
             FROM inventarios_stock_itens i
             JOIN inventarios_stock inv ON inv.id = i.inventario_id
             JOIN medicamentos m ON m.id = i.medicamento_id
             JOIN lotes l ON l.id = i.lote_id
            WHERE ${filtro} AND i.diferenca <> 0
            ORDER BY ABS(i.diferenca) DESC`,
          p,
        ).map((r) => [r.numero, r.data, r.produto, r.numero_lote, r.quantidade_sistema, r.quantidade_contada, r.diferenca, num(r.valor_centavos), r.estado]),
      };
    },
    movimentos_funcionario: () => {
      const [filtro, p] = comPeriodo(
        `ms.empresa_id = ? AND ms.filial_id = ? AND substr(ms.criado_em,1,10) BETWEEN ? AND ?`,
      );
      return {
        titulo: "Movimentos por funcionário",
        colunas: ["Funcionário", "Perfil", "Movimentos", "Entradas", "Saídas", "Ajustes", "Unidades movimentadas"],
        linhas: all(
          `SELECT COALESCE(u.nome, 'Não identificado') AS funcionario, COALESCE(me.papel, '—') AS papel,
                  COUNT(*) AS movimentos,
                  SUM(CASE WHEN ms.quantidade > 0 THEN 1 ELSE 0 END) AS entradas,
                  SUM(CASE WHEN ms.quantidade < 0 THEN 1 ELSE 0 END) AS saidas,
                  SUM(CASE WHEN ms.tipo = 'ajuste' THEN 1 ELSE 0 END) AS ajustes,
                  SUM(ABS(ms.quantidade)) AS unidades
             FROM movimentos_stock ms
             LEFT JOIN utilizadores u ON u.id = ms.utilizador_id
             LEFT JOIN membros_empresa me ON me.utilizador_id = ms.utilizador_id AND me.empresa_id = ms.empresa_id
            WHERE ${filtro}
            GROUP BY ms.utilizador_id ORDER BY movimentos DESC`,
          p,
        ).map((r) => [r.funcionario, r.papel, r.movimentos, num(r.entradas), num(r.saidas), num(r.ajustes), num(r.unidades)]),
      };
    },
    perdas_periodo: () => {
      const [filtro, p] = comPeriodo(
        `ms.empresa_id = ? AND ms.filial_id = ? AND substr(ms.criado_em,1,10) BETWEEN ? AND ? AND ms.quantidade < 0`,
      );
      return {
        titulo: "Perdas por período",
        colunas: ["Data", "Produto", "Lote", "Tipo", "Unidades", "Valor (cêntimos)", "Funcionário", "Justificação"],
        linhas: all(
          `SELECT substr(ms.criado_em,1,10) AS data, m.nome AS produto, l.numero_lote, ms.tipo,
                  -ms.quantidade AS unidades,
                  -ms.quantidade * COALESCE(l.preco_compra_centavos, m.preco_compra_centavos, 0) AS valor_centavos,
                  COALESCE(u.nome, '—') AS funcionario, COALESCE(ms.motivo, '—') AS motivo
             FROM movimentos_stock ms
             JOIN medicamentos m ON m.id = ms.medicamento_id
             JOIN lotes l ON l.id = ms.lote_id
             LEFT JOIN utilizadores u ON u.id = ms.utilizador_id
            WHERE ${filtro} AND ms.tipo IN ('perda','quebra','vencimento','ajuste')
            ORDER BY ms.criado_em DESC`,
          p,
        ).map((r) => [r.data, r.produto, r.numero_lote, r.tipo, num(r.unidades), num(r.valor_centavos), r.funcionario, r.motivo]),
      };
    },
    expirados: () => ({
      titulo: "Produtos expirados",
      colunas: ["Produto", "Lote", "Validade", "Armazém", "Localização", "Quantidade", "Valor (cêntimos)"],
      linhas: lotesComStock(empresaId, filialId, { expirados: true }).map((r) => [
        r.medicamento, r.numero_lote, r.data_validade, r.armazem, r.localizacao,
        num(r.quantidade), num(r.valor_centavos),
      ]),
    }),
    proximos_validade: () => ({
      titulo: "Produtos próximos do vencimento",
      colunas: ["Produto", "Lote", "Validade", "Dias", "Armazém", "Quantidade", "Valor (cêntimos)"],
      linhas: lotesComStock(empresaId, filialId, { proximos: num(obterConfig(empresaId).validade_alerta_dias) }).map((r) => [
        r.medicamento, r.numero_lote, r.data_validade, r.dias, r.armazem,
        num(r.quantidade), num(r.valor_centavos),
      ]),
    }),
    sem_movimentacao: () => ({
      titulo: "Produtos sem movimentação",
      colunas: ["Produto", "Categoria", "Stock físico", "Último movimento", "Dias parado", "Valor (cêntimos)"],
      linhas: inventarioFilial(empresaId, filialId).map((p) => {
        const ultimo = get(
          `SELECT MAX(criado_em) AS ultimo FROM movimentos_stock
            WHERE empresa_id = ? AND filial_id = ? AND medicamento_id = ?`,
          [empresaId, filialId, p.id],
        )?.ultimo;
        const dias = ultimo ? Math.floor((Date.now() - new Date(ultimo).getTime()) / 86400000) : null;
        return { ...p, ultimo, dias };
      }).filter((p) => num(p.stock_fisico) > 0 && (p.dias === null || p.dias >= 90))
        .map((p) => [p.nome, p.categoria ?? "—", num(p.stock_fisico), p.ultimo ?? "Sem movimentos", p.dias ?? "—", num(p.valor_custo_centavos)]),
    }),
    historico_ajustes: () => {
      const [filtro, p] = comPeriodo(
        `ms.empresa_id = ? AND ms.filial_id = ? AND substr(ms.criado_em,1,10) BETWEEN ? AND ? AND ms.tipo = 'ajuste'`,
      );
      return {
        titulo: "Histórico de ajustes",
        colunas: ["Data/Hora", "Produto", "Lote", "Armazém", "Quantidade", "Antes", "Depois", "Funcionário", "Justificação", "Referência"],
        linhas: all(
          `SELECT ms.criado_em, m.nome AS produto, l.numero_lote, COALESCE(a.nome, '—') AS armazem,
                  ms.quantidade, ms.quantidade_antes, ms.quantidade_depois,
                  COALESCE(u.nome, '—') AS funcionario, COALESCE(ms.motivo, '—') AS motivo,
                  COALESCE(ms.referencia_tipo, '—') AS referencia
             FROM movimentos_stock ms
             JOIN medicamentos m ON m.id = ms.medicamento_id
             JOIN lotes l ON l.id = ms.lote_id
             LEFT JOIN armazens a ON a.id = ms.armazem_id
             LEFT JOIN utilizadores u ON u.id = ms.utilizador_id
            WHERE ${filtro} ORDER BY ms.criado_em DESC`,
          p,
        ).map((r) => [r.criado_em, r.produto, r.numero_lote, r.armazem, r.quantidade, r.quantidade_antes, r.quantidade_depois, r.funcionario, r.motivo, r.referencia]),
      };
    },
    danificados_devolvidos: () => ({
      titulo: "Produtos danificados e devolvidos",
      colunas: ["Produto", "Lote", "Validade", "Estado", "Armazém", "Quantidade", "Valor (cêntimos)"],
      linhas: all(
        `SELECT m.nome AS medicamento, l.numero_lote, l.data_validade, l.estado_lote,
                COALESCE(a.nome, '—') AS armazem, q.quantidade,
                q.quantidade * COALESCE(l.preco_compra_centavos, m.preco_compra_centavos, 0) AS valor_centavos
           FROM (
             SELECT lote_id, COALESCE(armazem_id, '') AS armazem_id, SUM(quantidade) AS quantidade
               FROM movimentos_stock
              WHERE empresa_id = ? AND filial_id = ?
              GROUP BY lote_id, armazem_id HAVING SUM(quantidade) > 0
           ) q
           JOIN lotes l ON l.id = q.lote_id
           JOIN medicamentos m ON m.id = l.medicamento_id
           LEFT JOIN armazens a ON a.id = q.armazem_id
          WHERE l.empresa_id = ? AND l.estado_lote IN ('danificado','devolvido','quarentena','recolhido')
          ORDER BY l.estado_lote, m.nome`,
        [empresaId, filialId, empresaId],
      ).map((r) => [r.medicamento, r.numero_lote, r.data_validade, r.estado_lote, r.armazem, num(r.quantidade), num(r.valor_centavos)]),
    }),
    desempenho_armazem: () => {
      const [filtro, p] = comPeriodo(
        `ms.empresa_id = ? AND ms.filial_id = ? AND substr(ms.criado_em,1,10) BETWEEN ? AND ?`,
      );
      const movimentos = all(
        `SELECT COALESCE(a.nome, 'Sem armazém') AS armazem, COUNT(*) AS movimentos,
                SUM(CASE WHEN ms.quantidade > 0 THEN ms.quantidade ELSE 0 END) AS entradas,
                SUM(CASE WHEN ms.quantidade < 0 THEN -ms.quantidade ELSE 0 END) AS saidas,
                SUM(CASE WHEN ms.tipo = 'ajuste' THEN 1 ELSE 0 END) AS ajustes
           FROM movimentos_stock ms LEFT JOIN armazens a ON a.id = ms.armazem_id
          WHERE ${filtro} GROUP BY a.id ORDER BY movimentos DESC`,
        p,
      );
      const stock = stockPorLocal(empresaId, filialId);
      return {
        titulo: "Desempenho do stock por armazém",
        colunas: ["Armazém", "Movimentos", "Entradas", "Saídas", "Ajustes", "Stock físico atual"],
        linhas: movimentos.map((m) => [
          m.armazem, m.movimentos, num(m.entradas), num(m.saidas), num(m.ajustes),
          stock.filter((s) => s.armazem_nome === m.armazem).reduce((t, s) => t + num(s.quantidade), 0),
        ]),
      };
    },
  };

  const gerar = relatorios[tipo];
  if (!gerar) throw erro400("Relatório de stock inválido.");
  return { tipo, desde: inicio, ate: fim, ...gerar() };
}

function lotesComStock(empresaId, filialId, { expirados = false, proximos = null } = {}) {
  const hojeData = hoje();
  const limite = new Date();
  limite.setUTCDate(limite.getUTCDate() + num(proximos));
  const limiteIso = limite.toISOString().slice(0, 10);
  return all(
    `SELECT m.nome AS medicamento, l.numero_lote, l.data_validade,
            COALESCE(a.nome, '—') AS armazem, COALESCE(loc.nome, '—') AS localizacao,
            q.quantidade,
            q.quantidade * COALESCE(l.preco_compra_centavos, m.preco_compra_centavos, 0) AS valor_centavos,
            CAST(julianday(l.data_validade) - julianday(?) AS INTEGER) AS dias
       FROM (
         SELECT lote_id, COALESCE(armazem_id, '') AS armazem_id, local_stock_id, SUM(quantidade) AS quantidade
           FROM movimentos_stock
          WHERE empresa_id = ? AND filial_id = ?
          GROUP BY lote_id, armazem_id, local_stock_id HAVING SUM(quantidade) > 0
       ) q
       JOIN lotes l ON l.id = q.lote_id
       JOIN medicamentos m ON m.id = l.medicamento_id
       LEFT JOIN armazens a ON a.id = q.armazem_id
       LEFT JOIN locais_stock loc ON loc.id = q.local_stock_id
      WHERE l.data_validade IS NOT NULL
        ${expirados ? "AND l.data_validade < ?" : ""}
        ${!expirados && proximos !== null ? "AND l.data_validade >= ? AND l.data_validade <= ?" : ""}
      ORDER BY l.data_validade`,
    expirados
      ? [hojeData, empresaId, filialId, hojeData]
      : proximos !== null
        ? [hojeData, empresaId, filialId, hojeData, limiteIso]
        : [hojeData, empresaId, filialId],
  );
}
