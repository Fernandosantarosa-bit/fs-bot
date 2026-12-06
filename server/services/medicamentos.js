import { all, get, run, transacao } from "../db.js";
import { agoraISO, novoId } from "../db.js";

export function verificarCodigoDuplicado(empresaId, codigo, excluirMedicamentoId) {
  if (!codigo) return null;
  let sql = `SELECT m.id, m.nome FROM medicamentos m
              WHERE m.empresa_id = ? AND (m.codigo_barras = ? OR lower(trim(m.codigo_interno)) = lower(trim(?)))`;
  const params = [empresaId, codigo, codigo];
  if (excluirMedicamentoId) { sql += ` AND m.id != ?`; params.push(excluirMedicamentoId); }
  const m = get(sql, params);
  if (m) return { tipo: "medicamento", id: m.id, nome: m.nome };
  const c = get(`SELECT mc.id, mc.medicamento_id, m.nome FROM medicamento_codigos mc JOIN medicamentos m ON m.id = mc.medicamento_id WHERE mc.empresa_id = ? AND mc.codigo = ?`, [empresaId, codigo]);
  if (c) return { tipo: "codigo", id: c.medicamento_id, nome: c.nome };
  return null;
}

export function pesquisaInteligente(empresaId, termo, filtros = {}) {
  const t = `%${(termo || "").trim().toLowerCase()}%`;
  let sql = `SELECT m.*, c.nome AS categoria_nome FROM medicamentos m LEFT JOIN categorias c ON c.id = m.categoria_id WHERE m.empresa_id = ? AND m.ativo = 1`;
  const params = [empresaId];
  if (termo) {
    sql += ` AND (LOWER(m.nome) LIKE ? OR LOWER(m.dci) LIKE ? OR LOWER(m.principio_activo) LIKE ? OR m.codigo_barras LIKE ? OR m.codigo_interno LIKE ? OR LOWER(m.dosagem) LIKE ?)`;
    params.push(t, t, t, `%${termo}%`, `%${termo}%`, t);
  }
  if (filtros.categoriaId) { sql += ` AND m.categoria_id = ?`; params.push(filtros.categoriaId); }
  if (filtros.formaFarmaceutica) { sql += ` AND m.forma_farmaceutica = ?`; params.push(filtros.formaFarmaceutica); }
  if (filtros.controlado !== undefined) { sql += ` AND m.controlado = ?`; params.push(filtros.controlado ? 1 : 0); }
  if (filtros.requerReceita !== undefined) { sql += ` AND m.requer_receita = ?`; params.push(filtros.requerReceita ? 1 : 0); }
  sql += ` ORDER BY m.nome LIMIT ?`;
  params.push(filtros.limite ?? 100);
  return all(sql, params);
}

export function lotesFEFO(empresaId, medicamentoId) {
  return all(
    `SELECT l.*, m.nome AS medicamento_nome FROM lotes l JOIN medicamentos m ON m.id = l.medicamento_id
     WHERE l.empresa_id = ? AND l.medicamento_id = ? AND l.bloqueado = 0 AND COALESCE(l.estado_lote,'activo') = 'activo'
     ORDER BY l.data_validade ASC, l.criado_em ASC`,
    [empresaId, medicamentoId],
  );
}

export function alertasValidade(empresaId, diasProximo = 30) {
  const hoje = new Date().toISOString().slice(0, 10);
  const limite = new Date(Date.now() + diasProximo * 86400000).toISOString().slice(0, 10);
  const expirados = all(
    `SELECT l.id AS lote_id, l.medicamento_id, m.nome AS medicamento_nome, l.numero_lote, l.data_validade, l.bloqueado
     FROM lotes l JOIN medicamentos m ON m.id = l.medicamento_id
     WHERE l.empresa_id = ? AND l.data_validade < ?`,
    [empresaId, hoje],
  );
  const proximos = all(
    `SELECT l.id AS lote_id, l.medicamento_id, m.nome AS medicamento_nome, l.numero_lote, l.data_validade
     FROM lotes l JOIN medicamentos m ON m.id = l.medicamento_id
     WHERE l.empresa_id = ? AND l.data_validade >= ? AND l.data_validade <= ?`,
    [empresaId, hoje, limite],
  );
  return { expirados, proximos };
}

export function bloquearLoteExpirado(empresaId) {
  const hoje = new Date().toISOString().slice(0, 10);
  run(
    `UPDATE lotes SET bloqueado = 1, motivo_bloqueio = 'Lote expirado' WHERE empresa_id = ? AND data_validade < ? AND bloqueado = 0 AND COALESCE(estado_lote,'activo') = 'activo'`,
    [empresaId, hoje],
  );
}

export function calcularMargem(precoCompra, precoVenda) {
  if (!precoCompra || precoCompra <= 0) return 0;
  return ((precoVenda - precoCompra) / precoCompra) * 100;
}

export function registarHistoricoPreco(empresaId, medicamentoId, precoCompra, precoVenda, utilizadorId, motivo, extra = {}) {
  const margem = calcularMargem(precoCompra, precoVenda);
  run(
    `INSERT INTO medicamento_precos_historico (id, empresa_id, medicamento_id, preco_compra_centavos, preco_venda_centavos, margem_percentagem, percentagem_lucro, ajuste_manual, alterado_por, motivo, criado_em)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [
      novoId(), empresaId, medicamentoId, precoCompra, precoVenda, margem,
      extra.percentagemLucro ?? null, extra.ajusteManual ? 1 : 0,
      utilizadorId ?? null, motivo ?? null, agoraISO(),
    ],
  );
}

export function validarImportacaoCSV(linhas) {
  const erros = [];
  const validos = [];
  const vistos = new Set();
  linhas.forEach((linha, idx) => {
    const errosLinha = [];
    if (!linha.nome || !String(linha.nome).trim()) errosLinha.push("nome obrigatorio");
    if (linha.codigoBarras && vistos.has(String(linha.codigoBarras))) errosLinha.push("codigo de barras duplicado no ficheiro");
    if (linha.codigoBarras) vistos.add(String(linha.codigoBarras));
    if (errosLinha.length > 0) {
      erros.push({ linha: idx + 2, erros: errosLinha, dados: linha });
    } else {
      validos.push(linha);
    }
  });
  return { validos, erros, total: linhas.length };
}

export function importarMedicamentos(empresaId, linhas, utilizadorId) {
  let inseridos = 0;
  const erros = [];
  for (const linha of linhas) {
    try {
      const id = novoId();
      run(
        `INSERT INTO medicamentos (id, empresa_id, nome, dci, principio_activo, categoria_id, forma_farmaceutica, dosagem, unidade, preco_compra_centavos, preco_venda_centavos, iva_percentagem, stock_minimo, requer_receita, codigo_barras, codigo_interno, ativo, criado_em)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?)`,
        [id, empresaId, linha.nome, linha.dci ?? null, linha.principioActivo ?? null, linha.categoriaId ?? null,
         linha.formaFarmaceutica ?? null, linha.dosagem ?? null, linha.unidade ?? "unidade",
         linha.precoCompraCentavos ?? 0, linha.precoVendaCentavos ?? 0, linha.ivaPercentagem ?? 14,
         linha.stockMinimo ?? 0, linha.requerReceita ? 1 : 0, linha.codigoBarras ?? null, linha.codigoInterno ?? null, agoraISO()],
      );
      registarHistoricoPreco(empresaId, id, linha.precoCompraCentavos ?? 0, linha.precoVendaCentavos ?? 0, utilizadorId, "importacao");
      inseridos++;
    } catch (e) {
      erros.push({ nome: linha.nome, erro: e.message });
    }
  }
  return { inseridos, erros };
}

export function sugestoesReposicao(empresaId) {
  // Medicamentos com stock abaixo do minimo
  return all(
    `SELECT m.id, m.nome, m.stock_minimo, COALESCE(SUM(ls.quantidade),0) AS stock_actual
     FROM medicamentos m
     LEFT JOIN locais_stock ls ON ls.medicamento_id = m.id
     WHERE m.empresa_id = ? AND m.ativo = 1
     GROUP BY m.id
     HAVING stock_actual < m.stock_minimo
     ORDER BY (m.stock_minimo - stock_actual) DESC
     LIMIT 50`,
    [empresaId],
  );
}

export function produtosSemRotacao(empresaId, dias = 90) {
  const limite = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);
  return all(
    `SELECT m.id, m.nome, m.criado_em
     FROM medicamentos m
     WHERE m.empresa_id = ? AND m.ativo = 1
       AND NOT EXISTS (SELECT 1 FROM itens_venda iv JOIN vendas v ON v.id = iv.venda_id WHERE iv.medicamento_id = m.id AND v.criado_em >= ?)
     ORDER BY m.nome`,
    [empresaId, limite],
  );
}
