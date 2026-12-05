import { Router } from "express";
import { get } from "../db.js";
import { exigirPermissao } from "../auth.js";
import { assegurar, erro400, erro404, texto, dataISO } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import {
  verificarIntegridade, operacoesBloqueadas, bloquearOperacoesFiscais, desbloquearOperacoesFiscais,
  registarIncidente, listarIncidentes, resolverIncidente, gerarBackupVerificavel, listarBackups,
  exportacaoExacta,
} from "../services/integridade.js";

const router = Router();
const erros = (fn) => assegurar(fn);

function exigirEmpresa(req) {
  if (!req.auth?.empresaId) throw erro400("Sessao sem empresa associada.");
  return req.auth.empresaId;
}

router.get("/fiscal/integridade/verificar", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const r = verificarIntegridade(empresaId);
  if (!r.ok && r.problemas.length > 0) {
    registarIncidente({
      empresaId, tipo: "integridade", severidade: "alta",
      descricao: "Falha de integridade detectada.", detalhe: r.problemas.join("; "),
      bloqueante: 0, utilizador: req.auth,
    });
  }
  res.json({ dados: r });
}));

router.get("/fiscal/integridade/bloqueio", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  res.json({ dados: operacoesBloqueadas(empresaId) });
}));

router.post("/fiscal/integridade/bloquear", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const motivo = texto(req.body?.motivo, "motivo", { max: 400 });
  if (!motivo) throw erro400("motivo obrigatorio.");
  const id = bloquearOperacoesFiscais(empresaId, motivo, null, req.auth);
  auditar(req, {
    acao: "fiscal.integridade.bloquear", entidade: "bloqueio_fiscal", entidadeId: id,
    detalhes: { bloqueioId: id, motivo },
  });
  res.status(201).json({ dados: { bloqueioId: id } });
}));

router.post("/fiscal/integridade/desbloquear", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  desbloquearOperacoesFiscais(empresaId, req.auth);
  auditar(req, {
    acao: "fiscal.integridade.desbloquear", entidade: "bloqueio_fiscal", detalhes: { empresaId },
  });
  res.json({ dados: { ok: true } });
}));

router.get("/fiscal/integridade/incidentes", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const estado = req.query.estado ? String(req.query.estado) : undefined;
  const severidade = req.query.severidade ? String(req.query.severidade) : undefined;
  const limite = req.query.limite ? Number(req.query.limite) : 50;
  const dados = listarIncidentes(empresaId, { estado, severidade, limite });
  res.json({ dados });
}));

router.post("/fiscal/integridade/incidentes", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const tipo = texto(req.body?.tipo, "tipo", { max: 40 }) || "anomalia";
  const severidade = texto(req.body?.severidade, "severidade", { max: 20 }) || "media";
  const descricao = texto(req.body?.descricao, "descricao", { max: 400 });
  if (!descricao) throw erro400("descricao obrigatoria.");
  const detalhe = texto(req.body?.detalhe, "detalhe", { max: 2000 });
  const bloqueante = !!req.body?.bloqueante;
  const id = registarIncidente({ empresaId, tipo, severidade, descricao, detalhe, bloqueante, utilizador: req.auth });
  if (bloqueante) bloquearOperacoesFiscais(empresaId, descricao, id, req.auth);
  auditar(req, {
    acao: "fiscal.integridade.incidente", entidade: "auditoria_incidente", entidadeId: id,
    detalhes: { incidenteId: id, tipo, severidade },
  });
  res.status(201).json({ dados: { incidenteId: id } });
}));

router.post("/fiscal/integridade/incidentes/:id/resolver", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const inc = get(`SELECT * FROM auditoria_incidentes WHERE id = ? AND empresa_id = ?`, [req.params.id, empresaId]);
  if (!inc) throw erro404("Incidente nao encontrado.");
  const resolucao = texto(req.body?.resolucao, "resolucao", { max: 2000 });
  if (!resolucao) throw erro400("resolucao obrigatoria.");
  resolverIncidente(req.params.id, resolucao, req.auth);
  auditar(req, {
    acao: "fiscal.integridade.resolver", entidade: "auditoria_incidente", entidadeId: req.params.id,
    detalhes: { incidenteId: req.params.id },
  });
  res.json({ dados: { ok: true } });
}));

router.post("/fiscal/integridade/backup", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const periodoInicio = dataISO(req.body?.periodoInicio, "periodoInicio");
  const periodoFim = dataISO(req.body?.periodoFim, "periodoFim");
  if (!periodoInicio || !periodoFim) throw erro400("periodoInicio e periodoFim obrigatorios.");
  const r = gerarBackupVerificavel(empresaId, periodoInicio, periodoFim);
  auditar(req, {
    acao: "fiscal.integridade.backup", entidade: "backup_fiscal", entidadeId: r.id,
    detalhes: { backupId: r.id, hash: r.hash },
  });
  res.status(201).json({ dados: { backupId: r.id, hash: r.hash, tamanho: r.tamanho } });
}));

router.get("/fiscal/integridade/backups", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const limite = req.query.limite ? Number(req.query.limite) : 50;
  const dados = listarBackups(empresaId, { limite });
  res.json({ dados });
}));

router.get("/fiscal/integridade/exportacao-exacta", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const periodoInicio = dataISO(req.query.periodoInicio, "periodoInicio");
  const periodoFim = dataISO(req.query.periodoFim, "periodoFim");
  if (!periodoInicio || !periodoFim) throw erro400("periodoInicio e periodoFim obrigatorios.");
  const r = exportacaoExacta(empresaId, periodoInicio, periodoFim);
  res.json({ dados: r });
}));

export default router;
