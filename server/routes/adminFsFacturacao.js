import { Router } from "express";
import { all, get, run, novoId } from "../db.js";
import { exigirAcessoPlataforma, exigirPermissaoPlataforma } from "../auth.js";
import { assegurar, erro400, texto } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import { contribuinteDaEmpresa, TIPOS_DOCUMENTO, tipoValido } from "../services/fiscal.js";
import { emitirDocumentoFs } from "../services/fiscalFs.js";
import { dadosFactura, listarFacturas, registarImpressao } from "../services/facturas.js";
import { gerarPdfFactura } from "../services/pdfFacturaLayout.js";

const router = Router();
const erros = (fn) => assegurar(fn);

function empresaPlataformaId() {
  const e = get(`SELECT id FROM empresas WHERE tipo = 'plataforma' AND ativo = 1 ORDER BY criado_em LIMIT 1`);
  if (!e) throw erro400("Organizacao FS TRADING nao encontrada.");
  return e.id;
}

router.use("/admin/fs-facturacao", exigirAcessoPlataforma);

router.get("/admin/fs-facturacao/overview", exigirPermissaoPlataforma("fs_trading.invoices.view"), erros((req, res) => {
  const empresaId = empresaPlataformaId();
  const contribuinte = contribuinteDaEmpresa(empresaId);
  const estabelecimentos = all(`SELECT * FROM estabelecimentos_fiscais WHERE empresa_id = ? ORDER BY codigo`, [empresaId]);
  const series = all(`SELECT * FROM series_fiscais WHERE empresa_id = ? ORDER BY ano DESC, prefixo`, [empresaId]);
  const regimes = all(`SELECT * FROM regimes_fiscais WHERE empresa_id = ? ORDER BY codigo`, [empresaId]);
  const documentos = all(`SELECT COUNT(*) AS n, COALESCE(SUM(total_centavos),0) AS total FROM documentos_fiscais WHERE empresa_id = ?`, [empresaId]);
  const porEstado = all(`SELECT estado, COUNT(*) AS n FROM documentos_fiscais WHERE empresa_id = ? GROUP BY estado`, [empresaId]);
  res.json({ dados: { empresaId, contribuinte, estabelecimentos, series, regimes, documentos: documentos[0], porEstado } });
}));

router.get("/admin/fs-facturacao/contribuinte", exigirPermissaoPlataforma("fs_trading.invoices.view"), erros((req, res) => {
  res.json({ dados: contribuinteDaEmpresa(empresaPlataformaId()) });
}));

router.post("/admin/fs-facturacao/contribuinte", exigirPermissaoPlataforma("fs_trading.invoices.manage_settings"), erros((req, res) => {
  const empresaId = empresaPlataformaId();
  const b = req.body ?? {};
  const existente = contribuinteDaEmpresa(empresaId);
  if (existente) {
    // update
    const campos = ["denominacao_social", "nome_comercial", "nif", "natureza_juridica", "sede_fiscal", "endereco", "telefone", "email", "regime_iva", "actividade_economica", "software_nome", "software_versao", "estado_validacao"];
    const sets = []; const vals = [];
    campos.forEach((c) => { if (b[c] !== undefined) { sets.push(`${c} = ?`); vals.push(b[c]); } });
    if (sets.length === 0) throw erro400("Nada para actualizar.");
    vals.push(empresaId);
    run(`UPDATE contribuintes_fiscais SET ${sets.join(", ")} WHERE empresa_id = ?`, vals);
  } else {
    run(`INSERT INTO contribuintes_fiscais (empresa_id, denominacao_social, nome_comercial, nif, natureza_juridica, sede_fiscal, endereco, telefone, email, regime_iva, actividade_economica, software_nome, software_versao, estado_validacao)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [empresaId, b.denominacao_social ?? null, b.nome_comercial ?? "FS TRADING", b.nif ?? null, b.natureza_juridica ?? null,
       b.sede_fiscal ?? null, b.endereco ?? null, b.telefone ?? null, b.email ?? null, b.regime_iva ?? null, b.actividade_economica ?? null,
       b.software_nome ?? "LUGAFARMA", b.software_versao ?? "1.0", b.estado_validacao ?? "nao_submetido"]);
  }
  auditar(req, { acao: "actualizar", entidade: "contribuinte_fiscal", entidadeId: empresaId, detalhes: { campos: Object.keys(b) } });
  res.json({ dados: contribuinteDaEmpresa(empresaId) });
}));

router.get("/admin/fs-facturacao/estabelecimentos", exigirPermissaoPlataforma("fs_trading.invoices.view"), erros((req, res) => {
  const empresaId = empresaPlataformaId();
  res.json({ dados: all(`SELECT * FROM estabelecimentos_fiscais WHERE empresa_id = ? ORDER BY codigo`, [empresaId]) });
}));

router.post("/admin/fs-facturacao/estabelecimentos", exigirPermissaoPlataforma("fs_trading.invoices.manage_settings"), erros((req, res) => {
  const empresaId = empresaPlataformaId();
  const b = req.body ?? {};
  if (!b.codigo || !b.designacao) throw erro400("Codigo e designacao obrigatorios.");
  const id = novoId();
  run(`INSERT INTO estabelecimentos_fiscais (id, empresa_id, codigo, designacao, endereco, activo) VALUES (?,?,?,?,?,1)`,
    [id, empresaId, String(b.codigo).trim(), String(b.designacao).trim(), b.endereco ?? null]);
  res.json({ dados: { id } });
}));

router.get("/admin/fs-facturacao/series", exigirPermissaoPlataforma("fs_trading.invoices.view"), erros((req, res) => {
  const empresaId = empresaPlataformaId();
  res.json({ dados: all(`SELECT * FROM series_fiscais WHERE empresa_id = ? ORDER BY ano DESC, prefixo`, [empresaId]) });
}));

router.post("/admin/fs-facturacao/series", exigirPermissaoPlataforma("fs_trading.invoices.manage_series"), erros((req, res) => {
  const empresaId = empresaPlataformaId();
  const b = req.body ?? {};
  if (!b.tipoDocumento || !b.prefixo || !b.ano) throw erro400("tipoDocumento, prefixo e ano obrigatorios.");
  if (!tipoValido(b.tipoDocumento)) throw erro400("Tipo de documento invalido.");
  const id = novoId();
  run(`INSERT INTO series_fiscais (id, empresa_id, estabelecimento_id, tipo_documento, prefixo, ano, proximo_numero, activo)
       VALUES (?,?,?,?,?,?,1,1)`,
    [id, empresaId, b.estabelecimentoId ?? null, b.tipoDocumento, String(b.prefixo).trim(), Number(b.ano)]);
  res.json({ dados: { id } });
}));

router.get("/admin/fs-facturacao/regimes", exigirPermissaoPlataforma("fs_trading.invoices.view"), erros((req, res) => {
  const empresaId = empresaPlataformaId();
  res.json({ dados: all(`SELECT * FROM regimes_fiscais WHERE empresa_id = ? ORDER BY codigo`, [empresaId]) });
}));

router.post("/admin/fs-facturacao/regimes", exigirPermissaoPlataforma("fs_trading.invoices.manage_settings"), erros((req, res) => {
  const empresaId = empresaPlataformaId();
  const b = req.body ?? {};
  if (!b.codigo || b.taxa_percentagem === undefined) throw erro400("codigo e taxa_percentagem obrigatorios.");
  const id = novoId();
  run(`INSERT INTO regimes_fiscais (id, empresa_id, codigo, designacao, taxa_percentagem, motivo_nao_liquidacao, activo)
       VALUES (?,?,?,?,?,?,1)`,
    [id, empresaId, String(b.codigo).trim(), b.designacao ?? null, Number(b.taxa_percentagem), b.motivo_nao_liquidacao ?? null]);
  res.json({ dados: { id } });
}));

router.get("/admin/fs-facturacao/facturas", exigirPermissaoPlataforma("fs_trading.invoices.view"), erros((req, res) => {
  const empresaId = empresaPlataformaId();
  const dados = listarFacturas(empresaId, {
    q: req.query.q ?? null, tipo: req.query.tipo ?? null, estado: req.query.estado ?? null,
    desde: req.query.desde ?? null, ate: req.query.ate ?? null, limite: req.query.limite ?? null,
  });
  res.json({ dados });
}));

router.get("/admin/fs-facturacao/facturas/:id", exigirPermissaoPlataforma("fs_trading.invoices.view"), erros((req, res) => {
  const empresaId = empresaPlataformaId();
  res.json({ dados: dadosFactura(empresaId, req.params.id) });
}));

router.post("/admin/fs-facturacao/documentos", exigirPermissaoPlataforma("fs_trading.invoices.create"), erros((req, res) => {
  const empresaId = empresaPlataformaId();
  const resultado = emitirDocumentoFs(empresaId, req.auth.utilizador, req.body ?? {});
  auditar(req, { acao: "emitir", entidade: "documento_fiscal_fs", entidadeId: resultado.id, detalhes: { tipo: req.body?.tipo } });
  res.status(201).json({ dados: resultado });
}));

router.post("/admin/fs-facturacao/facturas/:id/impressao", exigirPermissaoPlataforma("fs_trading.invoices.print"), erros((req, res) => {
  const empresaId = empresaPlataformaId();
  const formato = String(req.body?.formato ?? "a4");
  const resultado = registarImpressao(empresaId, req.params.id, { formato, utilizador: req.auth.utilizador, ip: req.ip, acao: "impressao" });
  auditar(req, { acao: "imprimir", entidade: "documento_fiscal_fs", entidadeId: req.params.id, detalhes: { formato, via: resultado.via } });
  res.json({ dados: resultado });
}));

router.get("/admin/fs-facturacao/facturas/:id/pdf", exigirPermissaoPlataforma("fs_trading.invoices.export"), erros((req, res) => {
  const empresaId = empresaPlataformaId();
  const formato = String(req.query.formato ?? "a4");
  const dados = dadosFactura(empresaId, req.params.id);
  if (dados.documento.estado === "rascunho") throw erro400("Documento ainda nao emitido.");
  const pdf = gerarPdfFactura(dados, formato);
  registarImpressao(empresaId, req.params.id, { formato: "pdf", utilizador: req.auth.utilizador, ip: req.ip, acao: "exportacao_pdf" });
  auditar(req, { acao: "exportar_pdf", entidade: "documento_fiscal_fs", entidadeId: req.params.id, detalhes: { formato } });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${dados.nome_ficheiro}"`);
  res.send(pdf);
}));

router.delete("/admin/fs-facturacao/limpar-testes", exigirPermissaoPlataforma("fs_trading.invoices.manage_settings"), erros((req, res) => {
  const empresaId = empresaPlataformaId();
  run(`DELETE FROM documentos_fiscais_linhas WHERE documento_id IN (SELECT id FROM documentos_fiscais WHERE empresa_id = ?)`, [empresaId]);
  run(`DELETE FROM documentos_fiscais_eventos WHERE documento_id IN (SELECT id FROM documentos_fiscais WHERE empresa_id = ?)`, [empresaId]);
  run(`DELETE FROM documentos_fiscais WHERE empresa_id = ?`, [empresaId]);
  run(`DELETE FROM series_fiscais WHERE empresa_id = ?`, [empresaId]);
  run(`DELETE FROM estabelecimentos_fiscais WHERE empresa_id = ?`, [empresaId]);
  run(`DELETE FROM contribuintes_fiscais WHERE empresa_id = ?`, [empresaId]);
  run(`DELETE FROM regimes_fiscais WHERE empresa_id = ?`, [empresaId]);
  res.json({ dados: { mensagem: "Dados de teste eliminados." } });
}));

export default router;
