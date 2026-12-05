import { Router } from "express";
import { all, get, run } from "../db.js";
import { exigirPermissao } from "../auth.js";
import { assegurar, erro400, erro404, texto } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import {
  agtAtivo, agtAmbiente, agtConfigurado, listarTransmissoes, obterTransmissaoPorDocumento,
  processarFila, consultarEstadoTransmissao, prepararCorreccao, submeterDocumento,
} from "../services/agt.js";
import { exigirContribuinteCompleto } from "../services/fiscal.js";

const router = Router();
const erros = (fn) => assegurar(fn);

function exigirEmpresa(req) {
  if (!req.auth?.empresaId) throw erro400("Sessao sem empresa associada.");
  return req.auth.empresaId;
}

/* Estado da configuracao AGT (credenciais em falta). */
router.get("/fiscal/agt/configuracao", exigirPermissao("fiscal:ler"), erros((_req, res) => {
  const cfg = agtConfigurado();
  res.json({
    ativo: agtAtivo(),
    ambiente: agtAmbiente(),
    configurado: cfg.ok,
    faltas: cfg.faltas,
    urls: {
      homologacao: "https://sifphml.minfin.gov.ao/sigt/fe/v1",
      producao: "https://sifp.minfin.gov.ao/sigt/fe/v1",
    },
  });
}));

/* Enfileira um documento para transmissao AGT. */
router.post("/fiscal/agt/enfileirar", exigirPermissao("fiscal:escrever"), erros(async (req, res) => {
  const empresaId = exigirEmpresa(req);
  const documentoId = texto(req.body?.documentoId, "documentoId", { max: 64 });
  if (!documentoId) throw erro400("documentoId obrigatorio.");
  const doc = get(`SELECT * FROM documentos_fiscais WHERE id = ? AND empresa_id = ?`, [documentoId, empresaId]);
  if (!doc) throw erro404("Documento fiscal nao encontrado.");
  exigirContribuinteCompleto(empresaId);

  // Evitar duplicacao: se ja existe transmissao pendente/submetida, devolver a existente.
  const existente = obterTransmissaoPorDocumento(documentoId);
  if (existente && ["pendente", "pendente_local", "submetido", "em_processamento"].includes(existente.estado)) {
    return res.json({ dados: existente, duplicado: true });
  }

  const linhas = all(`SELECT * FROM documentos_fiscais_linhas WHERE documento_id = ? ORDER BY ordem`, [documentoId]);
  const resultado = await submeterDocumento(doc, linhas);
  auditar(req, {
    acao: "fiscal.agt.enfileirar", entidade: "agt_transmissao", entidadeId: resultado.id,
    detalhes: { documentoId, submissionUuid: resultado.submissionUuid },
  });
  res.status(201).json({ dados: resultado });
}));

/* Processa a fila (submete pendentes + consulta estados). */
router.post("/fiscal/agt/processar-fila", exigirPermissao("fiscal:escrever"), erros(async (req, res) => {
  const empresaId = exigirEmpresa(req);
  const limite = Number(req.body?.limite ?? 10);
  const r = await processarFila(Math.min(Math.max(limite, 1), 50));
  auditar(req, {
    acao: "fiscal.agt.processar_fila", entidade: "agt_fila", detalhes: { empresaId, ...r },
  });
  res.json({ dados: r });
}));

/* Lista transmissoes. */
router.get("/fiscal/agt/transmissoes", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const estado = req.query.estado ? String(req.query.estado) : undefined;
  const documentoId = req.query.documentoId ? String(req.query.documentoId) : undefined;
  const limite = req.query.limite ? Number(req.query.limite) : 50;
  const dados = listarTransmissoes(empresaId, { estado, documentoId, limite });
  res.json({ dados });
}));

/* Detalhe de uma transmissao. */
router.get("/fiscal/agt/transmissao/:id", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const t = get(`SELECT * FROM agt_transmissoes WHERE id = ? AND empresa_id = ?`, [req.params.id, empresaId]);
  if (!t) throw erro404("Transmissao nao encontrada.");
  const eventos = all(`SELECT * FROM agt_transmissoes_eventos WHERE transmissao_id = ? ORDER BY criado_em ASC`, [t.id]);
  res.json({ dados: t, eventos });
}));

/* Transmissao associada a um documento. */
router.get("/fiscal/agt/transmissao-documento/:documentoId", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const doc = get(`SELECT id FROM documentos_fiscais WHERE id = ? AND empresa_id = ?`, [req.params.documentoId, empresaId]);
  if (!doc) throw erro404("Documento nao encontrado.");
  const t = obterTransmissaoPorDocumento(req.params.documentoId);
  const eventos = t ? all(`SELECT * FROM agt_transmissoes_eventos WHERE transmissao_id = ? ORDER BY criado_em ASC`, [t.id]) : [];
  res.json({ dados: t, eventos });
}));

/* Consulta estado real de uma transmissao (polling). */
router.post("/fiscal/agt/consultar/:id", exigirPermissao("fiscal:escrever"), erros(async (req, res) => {
  const empresaId = exigirEmpresa(req);
  const t = get(`SELECT * FROM agt_transmissoes WHERE id = ? AND empresa_id = ?`, [req.params.id, empresaId]);
  if (!t) throw erro404("Transmissao nao encontrada.");
  const r = await consultarEstadoTransmissao(t.id);
  auditar(req, {
    acao: "fiscal.agt.consultar", entidade: "agt_transmissao", entidadeId: t.id,
    detalhes: { transmissaoId: t.id, estado: r.estado },
  });
  res.json({ dados: r });
}));

/* Prepara correcção documental. */
router.post("/fiscal/agt/corrigir", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const documentoOriginalId = texto(req.body?.documentoOriginalId, "documentoOriginalId", { max: 64 });
  const novoDocumentoId = texto(req.body?.novoDocumentoId, "novoDocumentoId", { max: 64 });
  if (!documentoOriginalId || !novoDocumentoId) throw erro400("documentoOriginalId e novoDocumentoId obrigatorios.");
  const doc = get(`SELECT id FROM documentos_fiscais WHERE id = ? AND empresa_id = ?`, [documentoOriginalId, empresaId]);
  if (!doc) throw erro404("Documento original nao encontrado.");
  const r = prepararCorreccao(documentoOriginalId, novoDocumentoId, req.auth);
  auditar(req, {
    acao: "fiscal.agt.corrigir", entidade: "documento_fiscal", entidadeId: novoDocumentoId,
    detalhes: { documentoOriginalId, novoDocumentoId },
  });
  res.json({ dados: r });
}));

export default router;
