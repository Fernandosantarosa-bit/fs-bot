import { all, get, hojeISO, run } from "../db.js";
import { erro409 } from "../erros.js";

const num = (v) => Number(v ?? 0);
const agoraISO = () => new Date().toISOString();

/** Estados comerciais de um lote. A prioridade evita dupla contagem. */
export function estadoComercialLote(lote, hoje = hojeISO()) {
  if (!lote) return "bloqueado";
  if (lote.data_validade && lote.data_validade < hoje) return "expirado";
  const estado = String(lote.estado_lote ?? "activo").toLowerCase();
  if (["quarentena", "danificado", "devolvido", "recolhido"].includes(estado)) return estado;
  if (Number(lote.bloqueado) === 1 || estado === "bloqueado") return "bloqueado";
  return "activo";
}

export function loteVendavel(lote, hoje = hojeISO()) {
  return estadoComercialLote(lote, hoje) === "activo";
}

function reservasPorLote(empresaId, filialId, medicamentoId, { ignorarReservaIds = [] } = {}) {
  const ignorar = Array.isArray(ignorarReservaIds) ? ignorarReservaIds.filter(Boolean) : [];
  const filtro = ignorar.length ? `AND id NOT IN (${ignorar.map(() => "?").join(",")})` : "";
  const linhas = all(
    `SELECT lote_id, SUM(quantidade - quantidade_consumida) AS quantidade
       FROM reservas_stock
      WHERE empresa_id = ? AND filial_id = ? AND medicamento_id = ?
        AND estado IN ('activa','confirmada') AND expira_em > ? ${filtro}
      GROUP BY lote_id`,
    [empresaId, filialId, medicamentoId, agoraISO(), ...ignorar],
  );
  return new Map(linhas.map((l) => [l.lote_id, num(l.quantidade)]));
}

/**
 * Posição por lote. `quantidade` mantém o significado legado (stock físico);
 * `quantidade_disponivel` desconta reservas activas e lotes não comerciais.
 */
export function stockPorLote(empresaId, filialId, medicamentoId, { reservaId = null, reservaIds = [], ignorarReservaIds = [] } = {}) {
  const hoje = hojeISO();
  const linhas = all(
    `SELECT l.id AS lote_id, l.numero_lote, l.data_validade, l.data_fabrico, l.data_entrada,
            l.fabricante, l.bloqueado, l.motivo_bloqueio, l.estado_lote,
            l.recolhido_em, l.quarentena_em, l.preco_compra_centavos, l.quantidade_recebida,
            l.armazem_id, l.local_stock_id,
            COALESCE(SUM(ms.quantidade), 0) AS quantidade
       FROM lotes l
       LEFT JOIN movimentos_stock ms
              ON ms.lote_id = l.id AND ms.filial_id = ?
      WHERE l.empresa_id = ? AND l.medicamento_id = ?
      GROUP BY l.id
      ORDER BY l.data_validade ASC, l.numero_lote ASC`,
    [filialId, empresaId, medicamentoId],
  );
  const ignorar = [...(Array.isArray(reservaIds) ? reservaIds : []), ...(Array.isArray(ignorarReservaIds) ? ignorarReservaIds : [])];
  if (reservaId) ignorar.push(reservaId);
  const reservas = reservasPorLote(empresaId, filialId, medicamentoId, { ignorarReservaIds: ignorar });
  return linhas.map((lote) => {
    const fisica = num(lote.quantidade);
    const estado = estadoComercialLote(lote, hoje);
    const reservada = Math.min(Math.max(fisica, 0), num(reservas.get(lote.lote_id)));
    return {
      ...lote,
      quantidade: fisica,
      quantidade_fisica: fisica,
      quantidade_reservada: reservada,
      quantidade_disponivel: estado === "activo" ? Math.max(0, fisica - reservada) : 0,
      estado_comercial: estado,
      vendavel: estado === "activo" && fisica - reservada > 0,
    };
  });
}

/** Stock disponível para venda (físico comercial menos reservas). */
export function stockDisponivel(empresaId, filialId, medicamentoId) {
  return stockPorLote(empresaId, filialId, medicamentoId)
    .reduce((soma, lote) => soma + lote.quantidade_disponivel, 0);
}

/** Stock físico em lotes comerciais (sem descontar reservas). */
export function stockValido(empresaId, filialId, medicamentoId) {
  return stockPorLote(empresaId, filialId, medicamentoId)
    .filter((lote) => lote.estado_comercial === "activo")
    .reduce((soma, lote) => soma + lote.quantidade_fisica, 0);
}

/** Regra FEFO: primeiro a expirar, primeiro a sair. Exclui lotes não comerciais. */
export function lotesFEFO(empresaId, filialId, medicamentoId, { reservaId = null, reservaIds = [] } = {}) {
  return stockPorLote(empresaId, filialId, medicamentoId, { reservaId, reservaIds })
    .filter((lote) => lote.quantidade_disponivel > 0 && lote.estado_comercial === "activo");
}

/**
 * Aloca uma quantidade pelos lotes disponíveis seguindo FEFO.
 * Quando `reservaId` é indicado, a própria reserva pode ser consumida.
 */
export function alocarFEFO({ empresaId, filialId, medicamentoId, quantidade, nome, reservaId = null, reservaIds = [] }) {
  const lotes = lotesFEFO(empresaId, filialId, medicamentoId, { reservaId, reservaIds });
  const disponivel = lotes.reduce((soma, l) => soma + l.quantidade_disponivel, 0);
  if (disponivel < quantidade) {
    throw erro409(
      `Stock disponível insuficiente para "${nome ?? medicamentoId}". Disponível: ${disponivel}, pedido: ${quantidade}.`,
      { medicamentoId, disponivel, pedido: quantidade, codigo: "STOCK_INSUFICIENTE" },
    );
  }
  const alocacoes = [];
  let restante = quantidade;
  for (const lote of lotes) {
    if (restante <= 0) break;
    const usar = Math.min(restante, lote.quantidade_disponivel);
    alocacoes.push({
      lote_id: lote.lote_id, numero_lote: lote.numero_lote,
      data_validade: lote.data_validade, quantidade: usar,
      armazem_id: lote.armazem_id ?? null, local_stock_id: lote.local_stock_id ?? null,
    });
    restante -= usar;
  }
  return alocacoes;
}

function armazemPadraoId(empresaId, filialId) {
  return get(
    `SELECT id FROM armazens WHERE empresa_id = ? AND filial_id = ?
      ORDER BY CASE WHEN codigo = 'PRINCIPAL' THEN 0 ELSE 1 END, nome LIMIT 1`,
    [empresaId, filialId],
  )?.id ?? `arm-${filialId}`;
}

/** Stock físico de um lote numa filial (e opcionalmente num armazém). */
export function stockFisicoLote({ empresaId, filialId, loteId, armazemId = null }) {
  if (!armazemId) {
    const linha = get(
      `SELECT COALESCE(SUM(quantidade),0) AS q FROM movimentos_stock
        WHERE empresa_id = ? AND filial_id = ? AND lote_id = ?`,
      [empresaId, filialId, loteId],
    );
    return num(linha?.q);
  }
  const padrao = armazemPadraoId(empresaId, filialId);
  const incluirSemArmazem = armazemId === padrao;
  const linha = get(
    `SELECT COALESCE(SUM(quantidade),0) AS q FROM movimentos_stock
      WHERE empresa_id = ? AND filial_id = ? AND lote_id = ?
        AND (armazem_id = ? ${incluirSemArmazem ? "OR armazem_id IS NULL" : ""})`,
    [empresaId, filialId, loteId, armazemId],
  );
  return num(linha?.q);
}

export function registarMovimento({
  empresaId, filialId, medicamentoId, loteId, localStockId = null, armazemId = null, tipo, quantidade,
  motivo = null, referenciaTipo = null, referenciaId = null, utilizadorId = null, operacaoId = null,
  idempotenciaChave = null, transferenciaId = null, inventarioId = null, loteEstado = null,
}) {
  if (!Number.isInteger(quantidade) || quantidade === 0) {
    throw erro409("Quantidade de movimento inválida.", { quantidade });
  }
  if (idempotenciaChave) {
    const existente = get(
      `SELECT * FROM movimentos_stock WHERE empresa_id = ? AND idempotencia_chave = ?`,
      [empresaId, idempotenciaChave],
    );
    if (existente) return { ...existente, duplicado: true };
  }
  const lote = get(`SELECT * FROM lotes WHERE id = ? AND empresa_id = ?`, [loteId, empresaId]);
  if (!lote) throw erro409("Lote inválido para o movimento de stock.", { loteId });

  /* Resolve a localização física sem quebrar os fluxos antigos que não a indicam. */
  if (localStockId) {
    const local = get(`SELECT armazem_id FROM locais_stock WHERE id = ? AND empresa_id = ?`, [localStockId, empresaId]);
    if (local?.armazem_id && !armazemId) armazemId = local.armazem_id;
  }
  const padraoId = armazemPadraoId(empresaId, filialId);
  const armazemPadrao = () => lote.armazem_id ?? padraoId;
  if (!localStockId) {
    localStockId = lote.local_stock_id
      ?? get(`SELECT id FROM locais_stock WHERE empresa_id = ? AND filial_id = ? ORDER BY CASE WHEN codigo = 'PRINCIPAL' THEN 0 ELSE 1 END LIMIT 1`, [empresaId, filialId])?.id
      ?? `loc-${filialId}`;
  }

  const estado = estadoComercialLote(lote);
  if (quantidade < 0 && estado !== "activo"
      && !["saida", "ajuste", "perda", "transferencia_saida", "devolucao"].includes(tipo)) {
    throw erro409(`O lote ${lote.numero_lote} está ${estado} e não pode ser movimentado.`, {
      codigo: "LOTE_NAO_COMERCIAL", estado,
    });
  }

  /* Distribui saídas pelos armazéns que efectivamente têm o lote. */
  let partes;
  if (quantidade < 0 && !armazemId) {
    const porArmazem = all(
      `SELECT COALESCE(armazem_id, ?) AS armazem_id, SUM(quantidade) AS q FROM movimentos_stock
        WHERE empresa_id = ? AND filial_id = ? AND lote_id = ?
        GROUP BY COALESCE(armazem_id, ?) HAVING SUM(quantidade) > 0
        ORDER BY q DESC`,
      [padraoId, empresaId, filialId, loteId, padraoId],
    );
    let restante = Math.abs(quantidade);
    partes = [];
    for (const linha of porArmazem) {
      if (restante <= 0) break;
      const usar = Math.min(restante, num(linha.q));
      partes.push({ armazemId: linha.armazem_id, quantidade: -usar });
      restante -= usar;
    }
    if (restante > 0) {
      throw erro409(
        `Stock físico insuficiente no lote ${lote.numero_lote}. Disponível: ${Math.abs(quantidade) - restante}, pedido: ${Math.abs(quantidade)}.`,
        { codigo: "STOCK_FISICO_INSUFICIENTE", loteId, disponivel: Math.abs(quantidade) - restante, pedido: Math.abs(quantidade) },
      );
    }
  } else {
    armazemId = armazemId ?? armazemPadrao();
    const anterior = stockFisicoLote({ empresaId, filialId, loteId, armazemId });
    if (anterior + quantidade < 0) {
      throw erro409(
        `Stock físico insuficiente no lote ${lote.numero_lote}. Disponível: ${anterior}, pedido: ${Math.abs(quantidade)}.`,
        { codigo: "STOCK_FISICO_INSUFICIENTE", loteId, disponivel: anterior, pedido: Math.abs(quantidade) },
      );
    }
    partes = [{ armazemId, quantidade }];
  }

  if (partes.length === 1) {
    const localValido = localStockId
      ? get(`SELECT id FROM locais_stock WHERE id = ? AND empresa_id = ? AND armazem_id = ?`, [localStockId, empresaId, partes[0].armazemId])
      : null;
    if (!localValido) {
      localStockId = get(
        `SELECT id FROM locais_stock WHERE empresa_id = ? AND filial_id = ? AND armazem_id = ? AND ativo = 1
          ORDER BY CASE WHEN codigo = 'PRINCIPAL' THEN 0 ELSE 1 END, nome LIMIT 1`,
        [empresaId, filialId, partes[0].armazemId],
      )?.id ?? null;
    }
  }

  let primeiroId = null;
  let primeiraAntes = 0;
  let primeiroDepois = 0;
  partes.forEach((parte, indice) => {
    const antes = stockFisicoLote({ empresaId, filialId, loteId, armazemId: parte.armazemId });
    const depois = antes + parte.quantidade;
    const chave = idempotenciaChave
      ? (indice === 0 ? idempotenciaChave : `${idempotenciaChave}:parte:${indice}`)
      : null;
    const resultado = run(
      `INSERT INTO movimentos_stock
         (empresa_id, filial_id, medicamento_id, lote_id, local_stock_id, armazem_id, tipo, quantidade,
          quantidade_antes, quantidade_depois, lote_estado, motivo, referencia_tipo, referencia_id,
          transferencia_id, inventario_id, idempotencia_chave, utilizador_id, operacao_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [empresaId, filialId, medicamentoId, loteId, partes.length === 1 ? localStockId : null,
       parte.armazemId, tipo, parte.quantidade, antes, depois, loteEstado ?? estado, motivo,
       referenciaTipo, referenciaId, transferenciaId, inventarioId, chave, utilizadorId, operacaoId],
    );
    if (indice === 0) {
      primeiroId = resultado.lastInsertRowid;
      primeiraAntes = antes;
      primeiroDepois = depois;
    }
  });

  if (quantidade > 0 && tipo === "entrada") {
    run(
      `UPDATE lotes SET quantidade_recebida = COALESCE(quantidade_recebida,0) + ?,
              data_entrada = COALESCE(data_entrada, ?),
              fabricante = COALESCE(NULLIF(fabricante,''), (SELECT NULLIF(fabricante,'') FROM medicamentos WHERE id = ?)),
              armazem_id = COALESCE(armazem_id, ?)
        WHERE id = ?`,
      [quantidade, hojeISO(), medicamentoId, partes[0].armazemId, loteId],
    );
  }
  return { id: primeiroId, quantidade_antes: primeiraAntes, quantidade_depois: primeiroDepois, armazem_id: partes[0].armazemId };
}

/** Stock agregado por medicamento, com todas as categorias separadas. */
export function inventarioFilial(empresaId, filialId, { pesquisa = null, categoriaId = null, armazemId = null, validadeAte = null } = {}) {
  const filtro = pesquisa ? `AND (m.nome LIKE ? OR m.dci LIKE ? OR m.codigo_barras LIKE ?)` : "";
  const hoje = hojeISO();
  const params = [agoraISO(), filialId];
  const q = `%${pesquisa ?? ""}%`;
  if (armazemId) params.push(armazemId, armazemId, empresaId, filialId);
  params.push(empresaId);
  if (categoriaId) params.push(categoriaId);
  if (pesquisa) params.push(q, q, q);
  const lotes = all(
    `SELECT m.id, m.nome, m.dci, m.codigo_barras, m.forma_farmaceutica, m.dosagem,
            m.preco_venda_centavos, m.preco_compra_centavos, m.stock_minimo,
            c.nome AS categoria, c.id AS categoria_id,
            l.id AS lote_id, l.numero_lote, l.data_validade, l.bloqueado, l.estado_lote,
            l.preco_compra_centavos AS lote_custo, l.armazem_id,
            COALESCE(SUM(ms.quantidade), 0) AS quantidade_fisica,
            COALESCE((
              SELECT SUM(r.quantidade - r.quantidade_consumida)
                FROM reservas_stock r
               WHERE r.lote_id = l.id AND r.estado IN ('activa','confirmada') AND r.expira_em > ?
            ), 0) AS quantidade_reservada
       FROM medicamentos m
       LEFT JOIN categorias c ON c.id = m.categoria_id
       LEFT JOIN lotes l ON l.medicamento_id = m.id
       LEFT JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
        ${armazemId ? "AND (ms.armazem_id = ? OR (ms.armazem_id IS NULL AND ? = (SELECT id FROM armazens WHERE empresa_id = ? AND filial_id = ? ORDER BY CASE WHEN codigo = 'PRINCIPAL' THEN 0 ELSE 1 END LIMIT 1)))" : ""}
      WHERE m.empresa_id = ? AND m.ativo = 1
        ${categoriaId ? "AND m.categoria_id = ?" : ""}
        ${filtro}
      GROUP BY m.id, l.id
      ORDER BY m.nome, l.data_validade`,
    params,
  );

  const mapa = new Map();
  for (const linha of lotes) {
    if (!mapa.has(linha.id)) {
      mapa.set(linha.id, {
        id: linha.id, nome: linha.nome, dci: linha.dci, codigo_barras: linha.codigo_barras,
        forma_farmaceutica: linha.forma_farmaceutica, dosagem: linha.dosagem,
        preco_venda_centavos: num(linha.preco_venda_centavos), preco_compra_centavos: num(linha.preco_compra_centavos),
        stock_minimo: num(linha.stock_minimo), categoria: linha.categoria, categoria_id: linha.categoria_id,
        stock_fisico: 0, stock_valido: 0, stock_reservado: 0, stock_disponivel: 0,
        stock_bloqueado: 0, stock_expirado: 0, stock_quarentena: 0, stock_danificado: 0,
        stock_devolvido: 0, stock_recolhido: 0, stock_em_transito: 0,
        valor_custo_centavos: 0, proxima_validade: null, lotes: [],
      });
    }
    const item = mapa.get(linha.id);
    if (!linha.lote_id) continue;
    const fisica = num(linha.quantidade_fisica);
    if (fisica === 0 && num(linha.quantidade_reservada) === 0) continue;
    if (validadeAte && linha.data_validade && linha.data_validade > validadeAte) continue;
    const estado = estadoComercialLote(linha, hoje);
    const reservada = Math.min(Math.max(fisica, 0), num(linha.quantidade_reservada));
    const custo = num(linha.lote_custo) || num(linha.preco_compra_centavos);
    item.stock_fisico += fisica;
    item.stock_reservado += reservada;
    item.valor_custo_centavos += fisica * custo;
    item.lotes.push({
      lote_id: linha.lote_id, numero_lote: linha.numero_lote, data_validade: linha.data_validade,
      quantidade_fisica: fisica, quantidade_reservada: reservada,
      quantidade_disponivel: estado === "activo" ? Math.max(0, fisica - reservada) : 0,
      estado_comercial: estado, armazem_id: linha.armazem_id,
    });
    if (estado === "activo") {
      item.stock_valido += fisica;
      item.stock_disponivel += Math.max(0, fisica - reservada);
      if (!item.proxima_validade || linha.data_validade < item.proxima_validade) item.proxima_validade = linha.data_validade;
    } else if (estado === "expirado") item.stock_expirado += fisica;
    else if (estado === "quarentena") item.stock_quarentena += fisica;
    else if (estado === "danificado") item.stock_danificado += fisica;
    else if (estado === "devolvido") item.stock_devolvido += fisica;
    else if (estado === "recolhido") item.stock_recolhido += fisica;
    if (estado !== "activo") item.stock_bloqueado += fisica;
  }
  return [...mapa.values()].map((item) => ({
    ...item,
    stock_total: item.stock_fisico,
    estado: item.stock_disponivel <= 0 ? "sem_stock" : item.stock_disponivel <= item.stock_minimo ? "stock_minimo" : "normal",
  }));
}

/** Alertas operacionais de stock e validade para a filial. */
export function alertasFilial(empresaId, filialId) {
  const hoje = hojeISO();
  const limite = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
  const vencidos = all(
    `SELECT l.id AS lote_id, l.numero_lote, l.data_validade, m.nome AS medicamento,
            SUM(ms.quantidade) AS quantidade
       FROM lotes l
       JOIN medicamentos m ON m.id = l.medicamento_id
       JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
      WHERE l.empresa_id = ? AND l.data_validade < ?
      GROUP BY l.id HAVING SUM(ms.quantidade) > 0
      ORDER BY l.data_validade`,
    [filialId, empresaId, hoje],
  );
  const aExpirar = all(
    `SELECT l.id AS lote_id, l.numero_lote, l.data_validade, m.nome AS medicamento,
            SUM(ms.quantidade) AS quantidade
       FROM lotes l
       JOIN medicamentos m ON m.id = l.medicamento_id
       JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
      WHERE l.empresa_id = ? AND l.data_validade >= ? AND l.data_validade <= ?
      GROUP BY l.id HAVING SUM(ms.quantidade) > 0
      ORDER BY l.data_validade`,
    [filialId, empresaId, hoje, limite],
  );
  const stockMinimo = inventarioFilial(empresaId, filialId).filter(
    (m) => m.estado === "stock_minimo" || m.estado === "sem_stock",
  );
  return { vencidos, aExpirar, stockMinimo };
}

/** Dashboard de stock com indicadores reais e valor a custo. */
export function dashboardStock(empresaId, filialId) {
  const inventario = inventarioFilial(empresaId, filialId);
  const soma = (campo) => inventario.reduce((total, m) => total + num(m[campo]), 0);
  const stockBaixo = inventario.filter((m) => m.estado === "stock_minimo").length;
  const semStock = inventario.filter((m) => m.estado === "sem_stock").length;
  const alertas = alertasFilial(empresaId, filialId);
  const movRecentes = get(
    `SELECT COUNT(*) AS n FROM movimentos_stock WHERE empresa_id = ? AND filial_id = ? AND criado_em >= datetime('now','-7 days')`,
    [empresaId, filialId],
  ).n;
  return {
    totalProdutos: inventario.length,
    comStock: inventario.length - semStock,
    semStock,
    stockBaixo,
    proximosValidade: alertas.aExpirar.length,
    expirados: alertas.vencidos.length,
    stockFisico: soma("stock_fisico"),
    stockDisponivel: soma("stock_disponivel"),
    stockReservado: soma("stock_reservado"),
    stockBloqueado: soma("stock_bloqueado"),
    stockQuarentena: soma("stock_quarentena"),
    valorInventario: soma("valor_custo_centavos"),
    movRecentes,
  };
}

/** Alertas de validade configuráveis por dias. */
export function alertasValidade(empresaId, filialId, dias = 60) {
  const hoje = hojeISO();
  const limite = new Date(Date.now() + dias * 86400000).toISOString().slice(0, 10);
  const linhas = all(
    `SELECT l.id AS lote_id, l.numero_lote, l.data_validade, l.bloqueado, l.estado_lote, m.id AS medicamento_id,
            m.nome AS medicamento, m.dosagem, loc.nome AS armazem,
            SUM(ms.quantidade) AS quantidade
       FROM lotes l
       JOIN medicamentos m ON m.id = l.medicamento_id
       JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
       LEFT JOIN locais_stock loc ON loc.id = ms.local_stock_id
      WHERE l.empresa_id = ? AND l.data_validade >= ? AND l.data_validade <= ?
      GROUP BY l.id HAVING SUM(ms.quantidade) > 0
      ORDER BY l.data_validade ASC`,
    [filialId, empresaId, hoje, limite],
  );
  const expirados = all(
    `SELECT l.id AS lote_id, l.numero_lote, l.data_validade, l.bloqueado, l.estado_lote, m.id AS medicamento_id,
            m.nome AS medicamento, m.dosagem, loc.nome AS armazem,
            SUM(ms.quantidade) AS quantidade
       FROM lotes l
       JOIN medicamentos m ON m.id = l.medicamento_id
       JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
       LEFT JOIN locais_stock loc ON loc.id = ms.local_stock_id
      WHERE l.empresa_id = ? AND l.data_validade < ?
      GROUP BY l.id HAVING SUM(ms.quantidade) > 0
      ORDER BY l.data_validade ASC`,
    [filialId, empresaId, hoje],
  );
  const hojeDate = new Date(hoje);
  const calcularDias = (data) => Math.ceil((new Date(data) - hojeDate) / 86400000);
  return {
    expirados: expirados.map((l) => ({ ...l, diasRestantes: calcularDias(l.data_validade), estado: "expirado" })),
    proximos: linhas.map((l) => ({ ...l, diasRestantes: calcularDias(l.data_validade), estado: calcularDias(l.data_validade) <= 30 ? "critico" : calcularDias(l.data_validade) <= 90 ? "atencao" : "preventivo" })),
    dias,
  };
}

/** Pesquisa inteligente de stock por múltiplos campos. */
export function pesquisaStock(empresaId, filialId, termo) {
  if (!termo || termo.length < 2) return [];
  const q = `%${termo}%`;
  return all(
    `SELECT DISTINCT m.id, m.nome, m.dci, m.principio_activo, m.codigo_barras, m.codigo_interno, m.dosagem,
            m.forma_farmaceutica, c.nome AS categoria,
            COALESCE(SUM(CASE WHEN l.data_validade >= ? AND l.bloqueado = 0 AND COALESCE(l.estado_lote,'activo') = 'activo' THEN ms.quantidade ELSE 0 END),0) AS stock_valido
       FROM medicamentos m
       LEFT JOIN categorias c ON c.id = m.categoria_id
       LEFT JOIN lotes l ON l.medicamento_id = m.id
       LEFT JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
       LEFT JOIN lotes l2 ON l2.medicamento_id = m.id
      WHERE m.empresa_id = ? AND m.ativo = 1
        AND (m.nome LIKE ? OR m.dci LIKE ? OR m.principio_activo LIKE ? OR m.codigo_barras LIKE ? OR m.codigo_interno LIKE ? OR l2.numero_lote LIKE ?)
      GROUP BY m.id
      ORDER BY m.nome LIMIT 20`,
    [hojeISO(), filialId, empresaId, q, q, q, q, q, q],
  );
}

/** Previsão de reposição: média de vendas, dias de cobertura, sugestão e produtos parados. */
export function previsaoReposicao(empresaId, filialId, diasHistorico = 30) {
  const hoje = hojeISO();
  const desde = new Date(Date.now() - diasHistorico * 86400000).toISOString().slice(0, 10);
  const vendasPorMed = all(
    `SELECT i.medicamento_id AS medicamento_id,
            COALESCE(SUM(i.quantidade), 0) AS qtd_vendida
       FROM itens_venda i
       JOIN vendas v ON v.id = i.venda_id
      WHERE v.empresa_id = ? AND v.filial_id = ? AND v.estado = 'concluida'
        AND substr(v.criado_em, 1, 10) BETWEEN ? AND ?
      GROUP BY i.medicamento_id`,
    [empresaId, filialId, desde, hoje],
  );
  const mapa = new Map(vendasPorMed.map((r) => [r.medicamento_id, Number(r.qtd_vendida)]));
  const inventario = inventarioFilial(empresaId, filialId);
  const resultado = inventario.map((m) => {
    const qtdVendida = mapa.get(m.id) ?? 0;
    const mediaDia = qtdVendida / diasHistorico;
    const cobertura = mediaDia > 0 ? Math.round(m.stock_disponivel / mediaDia) : (m.stock_disponivel > 0 ? 999 : 0);
    const sugestao = mediaDia > 0 ? Math.ceil(mediaDia * 30) : (m.stock_minimo || 0);
    const parado = qtdVendida === 0 && m.stock_disponivel > 0;
    return {
      medicamento_id: m.id,
      nome: m.nome,
      dosagem: m.dosagem,
      stock_valido: m.stock_disponivel,
      stock_fisico: m.stock_fisico,
      stock_reservado: m.stock_reservado,
      stock_minimo: m.stock_minimo,
      qtd_vendida_periodo: qtdVendida,
      media_venda_dia: Number(mediaDia.toFixed(2)),
      dias_cobertura: cobertura,
      sugestao_reposicao: sugestao,
      parado,
      estado: m.estado,
    };
  });
  return {
    periodo_dias: diasHistorico,
    total: resultado.length,
    parados: resultado.filter((r) => r.parado).length,
    precisam_reposicao: resultado.filter((r) => r.dias_cobertura <= 15 || r.estado !== "normal").length,
    itens: resultado.sort((a, b) => a.dias_cobertura - b.dias_cobertura),
  };
}
