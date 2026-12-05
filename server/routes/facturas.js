import { Router } from "express";
import { all, get } from "../db.js";
import { exigirPermissao } from "../auth.js";
import { assegurar, erro400, texto } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import { dadosFactura, listarFacturas, registarImpressao } from "../services/facturas.js";
import { gerarPdfFactura } from "../services/pdfFacturaLayout.js";

const router = Router();
const erros = (fn) => assegurar(fn);

function exigirEmpresa(req) {
  if (!req.auth?.empresaId) throw erro400("Sessao sem empresa associada.");
  return req.auth.empresaId;
}

router.get("/fiscal/facturas", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const dados = listarFacturas(empresaId, {
    q: req.query.q ?? null, tipo: req.query.tipo ?? null, estado: req.query.estado ?? null,
    desde: req.query.desde ?? null, ate: req.query.ate ?? null, limite: req.query.limite ?? null,
  });
  res.json({ dados });
}));

router.get("/fiscal/facturas/:id", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  res.json({ dados: dadosFactura(empresaId, req.params.id) });
}));

router.post("/fiscal/facturas/:id/impressao", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const formato = String(req.body?.formato ?? "a4");
  const resultado = registarImpressao(empresaId, req.params.id, {
    formato, utilizador: req.auth.utilizador, ip: req.ip, acao: "impressao",
  });
  auditar(req, { acao: "imprimir", entidade: "documento_fiscal", entidadeId: req.params.id, detalhes: { formato, via: resultado.via } });
  res.json({ dados: resultado });
}));

router.get("/fiscal/facturas/:id/pdf", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const formato = String(req.query.formato ?? "a4");
  const dados = dadosFactura(empresaId, req.params.id);
  if (dados.documento.estado === "rascunho") throw erro400("Documento ainda nao emitido.");
  const pdf = gerarPdfFactura(dados, formato);
  registarImpressao(empresaId, req.params.id, {
    formato: "pdf", utilizador: req.auth.utilizador, ip: req.ip, acao: "exportacao_pdf",
  });
  auditar(req, { acao: "exportar_pdf", entidade: "documento_fiscal", entidadeId: req.params.id, detalhes: { formato } });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${dados.nome_ficheiro}"`);
  res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
  res.send(pdf);
}));

export default router;
