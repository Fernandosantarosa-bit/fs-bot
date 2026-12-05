import { Router } from "express";
import { all, get, run, agoraISO, novoId } from "../db.js";
import { texto, erro400, erro404 } from "../erros.js";
import { exigirAutenticacao } from "../auth.js";
import { auditar } from "../services/auditoria.js";

const router = Router();
router.use("/mensagens-fs", exigirAutenticacao);

// Listar mensagens recebidas pela farmacia
router.get("/mensagens-fs", (req, res, next) => {
  try {
    const empresaId = req.auth.empresaId;
    const msgs = all(`SELECT m.*, l.lido, l.lido_em FROM mensagens_fs m
      LEFT JOIN mensagens_fs_leituras l ON l.mensagem_id = m.id AND l.empresa_id = ?
      WHERE m.estado = 'enviado' AND (m.destinatario_tipo = 'todas' OR m.destinatario_ids LIKE ?)
      ORDER BY m.enviado_em DESC`, [empresaId, `%${empresaId}%`]);
    // Filter properly for selecionadas/especifica
    const filtradas = msgs.filter((m) => {
      if (m.destinatario_tipo === "todas") return true;
      try { const ids = JSON.parse(m.destinatario_ids); return ids.includes(empresaId); } catch { return false; }
    });
    const dados = filtradas.map((m) => ({
      id: m.id,
      titulo: m.titulo,
      conteudo: m.conteudo,
      prioridade: m.prioridade,
      estado: m.estado,
      criado_por_nome: m.criado_por_nome,
      criado_em: m.criado_em,
      enviado_em: m.enviado_em,
      lido: m.lido === 1,
      lido_em: m.lido_em,
      respostas_count: get(`SELECT COUNT(*) as c FROM mensagens_fs_respostas WHERE mensagem_id = ? AND empresa_id = ?`, [m.id, empresaId])?.c ?? 0,
    }));
    res.json({ dados });
  } catch (e) { next(e); }
});

// Obter mensagem por id
router.get("/mensagens-fs/:id", (req, res, next) => {
  try {
    const empresaId = req.auth.empresaId;
    const msg = get(`SELECT m.*, l.lido, l.lido_em FROM mensagens_fs m
      LEFT JOIN mensagens_fs_leituras l ON l.mensagem_id = m.id AND l.empresa_id = ?
      WHERE m.id = ? AND m.estado = 'enviado'`, [empresaId, req.params.id]);
    if (!msg) throw erro404("Mensagem nao encontrada.");
    // Check access
    if (msg.destinatario_tipo !== "todas") {
      try { const ids = JSON.parse(msg.destinatario_ids); if (!ids.includes(empresaId)) throw erro404("Mensagem nao encontrada."); } catch { throw erro404("Mensagem nao encontrada."); }
    }
    const respostas = all(`SELECT * FROM mensagens_fs_respostas WHERE mensagem_id = ? ORDER BY criado_em`, [msg.id]);
    // Mark as read
    run(`UPDATE mensagens_fs_leituras SET lido = 1, lido_em = ? WHERE mensagem_id = ? AND empresa_id = ? AND lido = 0`,
      [agoraISO(), msg.id, empresaId]);
    res.json({ dados: { ...msg, destinatario_ids: msg.destinatario_ids ? JSON.parse(msg.destinatario_ids) : null, respostas, lido: true } });
  } catch (e) { next(e); }
});

// Responder a mensagem
router.post("/mensagens-fs/:id/responder", (req, res, next) => {
  try {
    const empresaId = req.auth.empresaId;
    const msg = get(`SELECT * FROM mensagens_fs WHERE id = ? AND estado = 'enviado'`, [req.params.id]);
    if (!msg) throw erro404("Mensagem nao encontrada.");
    if (msg.destinatario_tipo !== "todas") {
      try { const ids = JSON.parse(msg.destinatario_ids); if (!ids.includes(empresaId)) throw erro404("Mensagem nao encontrada."); } catch { throw erro404("Mensagem nao encontrada."); }
    }
    const conteudo = texto(req.body?.conteudo, "conteudo", { obrigatorio: true, max: 5000 });
    const id = novoId();
    const agora = agoraISO();
    run(`INSERT INTO mensagens_fs_respostas (id, mensagem_id, empresa_id, utilizador_id, utilizador_nome, conteudo, criado_em)
         VALUES (?,?,?,?,?,?,?)`,
      [id, msg.id, empresaId, req.auth.utilizador.id, req.auth.utilizador.nome, conteudo, agora]);
    res.status(201).json({ dados: { id } });
  } catch (e) { next(e); }
});

export default router;