import { Router } from "express";
import { all, get, run, transacao, agoraISO, novoId } from "../db.js";
import { texto, erro400, erro404 } from "../erros.js";
import { exigirAcessoPlataforma, exigirPermissaoPlataforma } from "../auth.js";
import { auditar } from "../services/auditoria.js";

const router = Router();
router.use("/admin/fs-mensagens", exigirAcessoPlataforma);

function empresaPlataformaId() {
  const e = get(`SELECT id FROM empresas WHERE tipo = 'plataforma' AND ativo = 1 ORDER BY criado_em LIMIT 1`);
  if (!e) throw erro400("Organizacao FS TRADING nao encontrada.");
  return e.id;
}

function assegurar(fn) {
  return (req, res, next) => {
    try {
      fn(req, res, next);
    } catch (e) {
      next(e);
    }
  };
}

// Listar mensagens (admin)
router.get("/admin/fs-mensagens", exigirPermissaoPlataforma("fs_trading.invoices.view"), assegurar((req, res) => {
  const empresaId = empresaPlataformaId();
  const estado = req.query.estado ?? null;
  const q = req.query.q ? String(req.query.q).trim() : null;
  let sql = `SELECT * FROM mensagens_fs WHERE empresa_id = ?`;
  const params = [empresaId];
  if (estado) { sql += ` AND estado = ?`; params.push(estado); }
  if (q) { sql += ` AND (titulo LIKE ? OR conteudo LIKE ?)`; params.push(`%${q}%`, `%${q}%`); }
  sql += ` ORDER BY criado_em DESC`;
  const rows = all(sql, params);
  const dados = rows.map((r) => ({
    ...r,
    destinatario_ids: r.destinatario_ids ? JSON.parse(r.destinatario_ids) : null,
    respostas_count: get(`SELECT COUNT(*) as c FROM mensagens_fs_respostas WHERE mensagem_id = ?`, [r.id])?.c ?? 0,
    leituras_count: get(`SELECT COUNT(*) as c FROM mensagens_fs_leituras WHERE mensagem_id = ? AND lido = 1`, [r.id])?.c ?? 0,
    total_destinatarios: r.destinatario_tipo === "todas"
      ? get(`SELECT COUNT(*) as c FROM empresas WHERE tipo = 'farmacia' AND ativo = 1`, [])?.c ?? 0
      : (r.destinatario_ids ? JSON.parse(r.destinatario_ids).length : 0),
  }));
  res.json({ dados });
}));

// Obter mensagem por id (admin)
router.get("/admin/fs-mensagens/:id", exigirPermissaoPlataforma("fs_trading.invoices.view"), assegurar((req, res) => {
  const empresaId = empresaPlataformaId();
  const msg = get(`SELECT * FROM mensagens_fs WHERE id = ? AND empresa_id = ?`, [req.params.id, empresaId]);
  if (!msg) throw erro404("Mensagem nao encontrada.");
  msg.destinatario_ids = msg.destinatario_ids ? JSON.parse(msg.destinatario_ids) : null;
  const respostas = all(`SELECT * FROM mensagens_fs_respostas WHERE mensagem_id = ? ORDER BY criado_em`, [msg.id]);
  const leituras = all(`SELECT * FROM mensagens_fs_leituras WHERE mensagem_id = ?`, [msg.id]);
  res.json({ dados: { ...msg, respostas, leituras } });
}));

// Criar mensagem (rascunho ou envio)
router.post("/admin/fs-mensagens", exigirPermissaoPlataforma("fs_trading.invoices.create"), assegurar((req, res) => {
  const empresaId = empresaPlataformaId();
  const b = req.body ?? {};
  const titulo = texto(b.titulo, "titulo", { obrigatorio: true, max: 200 });
  const conteudo = texto(b.conteudo, "conteudo", { obrigatorio: true, max: 10000 });
  const prioridade = b.prioridade ?? "normal";
  const destinatarioTipo = b.destinatarioTipo ?? "todas";
  const destinatarioIds = b.destinatarioIds ? JSON.stringify(b.destinatarioIds) : null;
  const enviar = b.enviar === true;
  const estado = enviar ? "enviado" : "rascunho";
  const id = novoId();
  const agora = agoraISO();
  run(`INSERT INTO mensagens_fs (id, empresa_id, titulo, conteudo, prioridade, destinatario_tipo, destinatario_ids, estado, criado_por_id, criado_por_nome, criado_em, enviado_em)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, empresaId, titulo, conteudo, prioridade, destinatarioTipo, destinatarioIds, estado, req.auth.utilizador.id, req.auth.utilizador.nome, agora, enviar ? agora : null]);
  if (enviar) {
    // Criar leituras para destinatários
    let farmaciaIds = [];
    if (destinatarioTipo === "todas") {
      farmaciaIds = all(`SELECT id FROM empresas WHERE tipo = 'farmacia' AND ativo = 1`, []).map((e) => e.id);
    } else if (destinatarioIds) {
      farmaciaIds = JSON.parse(destinatarioIds);
    }
    transacao(() => {
      farmaciaIds.forEach((fid) => {
        run(`INSERT OR IGNORE INTO mensagens_fs_leituras (id, mensagem_id, empresa_id, lido, lido_em) VALUES (?,?,?,?,?)`,
          [novoId(), id, fid, 0, null]);
      });
    });
  }
  auditar(req, { acao: enviar ? "enviar" : "criar_rascunho", entidade: "mensagem_fs", entidadeId: id, detalhes: { titulo, destinatarioTipo } });
  res.status(201).json({ dados: { id, estado } });
}));

// Editar rascunho
router.put("/admin/fs-mensagens/:id", exigirPermissaoPlataforma("fs_trading.invoices.create"), assegurar((req, res) => {
  const empresaId = empresaPlataformaId();
  const msg = get(`SELECT * FROM mensagens_fs WHERE id = ? AND empresa_id = ?`, [req.params.id, empresaId]);
  if (!msg) throw erro404("Mensagem nao encontrada.");
  if (msg.estado !== "rascunho") throw erro400("Apenas rascunhos podem ser editados.");
  const b = req.body ?? {};
  const titulo = b.titulo !== undefined ? texto(b.titulo, "titulo", { obrigatorio: true, max: 200 }) : msg.titulo;
  const conteudo = b.conteudo !== undefined ? texto(b.conteudo, "conteudo", { obrigatorio: true, max: 10000 }) : msg.conteudo;
  const prioridade = b.prioridade ?? msg.prioridade;
  const destinatarioTipo = b.destinatarioTipo ?? msg.destinatario_tipo;
  const destinatarioIds = b.destinatarioIds !== undefined ? (b.destinatarioIds ? JSON.stringify(b.destinatarioIds) : null) : msg.destinatario_ids;
  const enviar = b.enviar === true;
  const novoEstado = enviar ? "enviado" : "rascunho";
  const agora = agoraISO();
  run(`UPDATE mensagens_fs SET titulo=?, conteudo=?, prioridade=?, destinatario_tipo=?, destinatario_ids=?, estado=?, enviado_em=?, actualizado_em=? WHERE id=?`,
    [titulo, conteudo, prioridade, destinatarioTipo, destinatarioIds, novoEstado, enviar ? agora : msg.enviado_em, agora, msg.id]);
  if (enviar && msg.estado === "rascunho") {
    let farmaciaIds = [];
    if (destinatarioTipo === "todas") {
      farmaciaIds = all(`SELECT id FROM empresas WHERE tipo = 'farmacia' AND ativo = 1`, []).map((e) => e.id);
    } else if (destinatarioIds) {
      farmaciaIds = JSON.parse(destinatarioIds);
    }
    transacao(() => {
      farmaciaIds.forEach((fid) => {
        run(`INSERT OR IGNORE INTO mensagens_fs_leituras (id, mensagem_id, empresa_id, lido, lido_em) VALUES (?,?,?,?,?)`,
          [novoId(), msg.id, fid, 0, null]);
      });
    });
  }
  auditar(req, { acao: enviar ? "enviar" : "editar_rascunho", entidade: "mensagem_fs", entidadeId: msg.id });
  res.json({ dados: { id: msg.id, estado: novoEstado } });
}));

// Publicar correção de mensagem enviada
router.post("/admin/fs-mensagens/:id/corrigir", exigirPermissaoPlataforma("fs_trading.invoices.create"), assegurar((req, res) => {
  const empresaId = empresaPlataformaId();
  const original = get(`SELECT * FROM mensagens_fs WHERE id = ? AND empresa_id = ?`, [req.params.id, empresaId]);
  if (!original) throw erro404("Mensagem nao encontrada.");
  if (original.estado !== "enviado") throw erro400("Apenas mensagens enviadas podem ser corrigidas.");
  const b = req.body ?? {};
  const titulo = texto(b.titulo ?? `Correção: ${original.titulo}`, "titulo", { obrigatorio: true, max: 200 });
  const conteudo = texto(b.conteudo, "conteudo", { obrigatorio: true, max: 10000 });
  const prioridade = b.prioridade ?? original.prioridade;
  const id = novoId();
  const agora = agoraISO();
  run(`INSERT INTO mensagens_fs (id, empresa_id, titulo, conteudo, prioridade, destinatario_tipo, destinatario_ids, estado, corrigida_por_id, criado_por_id, criado_por_nome, criado_em, enviado_em)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, empresaId, titulo, conteudo, prioridade, original.destinatario_tipo, original.destinatario_ids, "enviado", original.id, req.auth.utilizador.id, req.auth.utilizador.nome, agora, agora]);
  // Criar leituras
  let farmaciaIds = [];
  if (original.destinatario_tipo === "todas") {
    farmaciaIds = all(`SELECT id FROM empresas WHERE tipo = 'farmacia' AND ativo = 1`, []).map((e) => e.id);
  } else if (original.destinatario_ids) {
    farmaciaIds = JSON.parse(original.destinatario_ids);
  }
  transacao(() => {
    farmaciaIds.forEach((fid) => {
      run(`INSERT OR IGNORE INTO mensagens_fs_leituras (id, mensagem_id, empresa_id, lido, lido_em) VALUES (?,?,?,?,?)`,
        [novoId(), id, fid, 0, null]);
    });
  });
  auditar(req, { acao: "corrigir_mensagem", entidade: "mensagem_fs", entidadeId: id, detalhes: { original: original.id } });
  res.status(201).json({ dados: { id, estado: "enviado" } });
}));

// Listar farmácias para seleção de destinatários
router.get("/admin/fs-mensagens/farmacias", exigirPermissaoPlataforma("fs_trading.invoices.view"), assegurar((req, res) => {
  const farmacias = all(`SELECT id, nome, nif FROM empresas WHERE tipo = 'farmacia' AND ativo = 1 ORDER BY nome`, []);
  res.json({ dados: farmacias });
}));

router.delete("/admin/fs-mensagens/limpar-testes", exigirAcessoPlataforma, assegurar((req, res) => {
  const empresaId = empresaPlataformaId();
  run(`DELETE FROM mensagens_fs_respostas WHERE mensagem_id IN (SELECT id FROM mensagens_fs WHERE empresa_id = ?)`, [empresaId]);
  run(`DELETE FROM mensagens_fs_leituras WHERE mensagem_id IN (SELECT id FROM mensagens_fs WHERE empresa_id = ?)`, [empresaId]);
  run(`DELETE FROM mensagens_fs WHERE empresa_id = ?`, [empresaId]);
  res.json({ dados: { mensagem: "Dados de teste eliminados." } });
}));

export default router;