import { Router } from "express";
import { agoraISO, all, get, novoId, run, transacao } from "../db.js";
import { autenticar } from "../auth.js";
import { assegurar, erro400, erro403, erro404, texto, inteiro } from "../erros.js";
import { notificarTicketCriado } from "../services/notificacoes-suporte.js";

const router = Router();
const erros = (fn) => assegurar(fn);

const ESTADOS = ["aberto", "recebido", "em_analise", "em_atendimento", "aguarda_cliente", "resolvido", "encerrado"];
const CATEGORIAS = ["acesso", "pos", "stock", "faturacao", "compras", "rh", "relatorios", "outro"];
const PRIORIDADES = ["baixa", "media", "alta", "critica"];

function numeroTicket() {
  const n = get(`SELECT COUNT(*) AS n FROM tickets_suporte`).n + 1;
  return `SUP-${String(n).padStart(6, "0")}`;
}

router.get("/suporte/tickets", autenticar, erros((req, res) => {
  if (req.auth.ambito !== "farmacia") throw erro403("Apenas farmácias podem consultar os seus tickets.");
  const dados = all(
    `SELECT * FROM tickets_suporte WHERE empresa_id = ? ORDER BY criado_em DESC`,
    [req.auth.empresaId],
  );
  res.json({ dados });
}));

router.post("/suporte/tickets", autenticar, erros((req, res) => {
  if (req.auth.ambito !== "farmacia") throw erro403("Apenas farmácias podem abrir tickets.");
  const categoria = String(req.body?.categoria ?? "outro");
  if (!CATEGORIAS.includes(categoria)) throw erro400("Categoria inválida.");
  const assunto = texto(req.body?.assunto, "assunto", { obrigatorio: true, max: 200 });
  const descricao = texto(req.body?.descricao, "descricao", { obrigatorio: true, max: 4000 });
  const prioridade = String(req.body?.prioridade ?? "media");
  if (!PRIORIDADES.includes(prioridade)) throw erro400("Prioridade inválida.");
  const modulo = texto(req.body?.modulo, "modulo", { max: 60 });
  const id = novoId();
  const numero = numeroTicket();
  transacao(() => {
    run(
      `INSERT INTO tickets_suporte (id, empresa_id, numero, categoria, assunto, descricao, prioridade, estado, criado_por, criado_em, actualizado_em)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [id, req.auth.empresaId, numero, categoria, assunto, descricao, prioridade, "aberto", req.auth.utilizador.id, agoraISO(), agoraISO()],
    );
    run(
      `INSERT INTO tickets_respostas (id, ticket_id, utilizador_id, utilizador_nome, mensagem, interno, criado_em)
       VALUES (?,?,?,?,?,?,?)`,
      [novoId(), id, req.auth.utilizador.id, req.auth.utilizador.nome, descricao, 0, agoraISO()],
    );
  });
  // guardar modulo na descricao? usar campo? tickets_suporte não tem modulo; anexar em assunto? keep simple.
  // Notificacao por e-mail (provedor no-op por defeito: nao finge entrega).
  void notificarTicketCriado({ para: req.auth.utilizador.email, numero, assunto }).catch(() => {});
  res.status(201).json({ dados: { id, numero } });
}));

router.get("/suporte/tickets/:id", autenticar, erros((req, res) => {
  const ticket = get(`SELECT * FROM tickets_suporte WHERE id = ?`, [req.params.id]);
  if (!ticket) throw erro404("Ticket não encontrado.");
  if (ticket.empresa_id !== req.auth.empresaId) throw erro403("Sem acesso a este ticket.");
  const respostas = all(
    `SELECT id, utilizador_nome, mensagem, interno, criado_em FROM tickets_respostas WHERE ticket_id = ? ORDER BY criado_em`,
    [ticket.id],
  ).filter((r) => !(r.interno === 1 && req.auth.ambito !== "plataforma"));
  res.json({ dados: { ticket, respostas } });
}));

router.post("/suporte/tickets/:id/respostas", autenticar, erros((req, res) => {
  const ticket = get(`SELECT * FROM tickets_suporte WHERE id = ?`, [req.params.id]);
  if (!ticket) throw erro404("Ticket não encontrado.");
  if (ticket.empresa_id !== req.auth.empresaId) throw erro403("Sem acesso a este ticket.");
  if (ticket.estado === "encerrado") throw erro400("Ticket encerrado.");
  const mensagem = texto(req.body?.mensagem, "mensagem", { obrigatorio: true, max: 4000 });
  run(
    `INSERT INTO tickets_respostas (id, ticket_id, utilizador_id, utilizador_nome, mensagem, interno, criado_em)
     VALUES (?,?,?,?,?,?,?)`,
    [novoId(), ticket.id, req.auth.utilizador.id, req.auth.utilizador.nome, mensagem, 0, agoraISO()],
  );
  run(`UPDATE tickets_suporte SET estado = 'aguarda_cliente', actualizado_em = ? WHERE id = ?`, [agoraISO(), ticket.id]);
  res.status(201).json({ dados: { ok: true } });
}));

router.post("/suporte/tickets/:id/anexos", autenticar, erros((req, res) => {
  if (req.auth.ambito !== "farmacia") throw erro403("Apenas farmácias podem anexar ficheiros.");
  const ticket = get(`SELECT * FROM tickets_suporte WHERE id = ?`, [req.params.id]);
  if (!ticket) throw erro404("Ticket não encontrado.");
  if (ticket.empresa_id !== req.auth.empresaId) throw erro403("Sem acesso a este ticket.");
  const nome = texto(req.body?.nome, "nome", { obrigatorio: true, max: 200 });
  const tipo = texto(req.body?.tipo, "tipo", { max: 80 });
  const dados = String(req.body?.dadosBase64 ?? "");
  if (!dados) throw erro400("Ficheiro inválido.");
  if (dados.length > 7_000_000) throw erro400("Ficheiro demasiado grande (máx. ~5 MB).");
  const id = novoId();
  run(
    `INSERT INTO ticket_anexos (id, ticket_id, empresa_id, nome, tipo, tamanho, dados_base64, criado_por, criado_em)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [id, ticket.id, req.auth.empresaId, nome, tipo || null, dados.length, dados, req.auth.utilizador.id, agoraISO()],
  );
  res.status(201).json({ dados: { id, nome } });
}));

router.get("/suporte/tickets/:id/anexos", autenticar, erros((req, res) => {
  if (req.auth.ambito !== "farmacia") throw erro403("Apenas farmácias.");
  const ticket = get(`SELECT * FROM tickets_suporte WHERE id = ?`, [req.params.id]);
  if (!ticket) throw erro404("Ticket não encontrado.");
  if (ticket.empresa_id !== req.auth.empresaId) throw erro403("Sem acesso a este ticket.");
  const dados = all(
    `SELECT id, nome, tipo, tamanho, criado_em FROM ticket_anexos WHERE ticket_id = ? ORDER BY criado_em`,
    [ticket.id],
  );
  res.json({ dados });
}));

router.get("/suporte/tickets/:id/anexos/:anexoId", autenticar, erros((req, res) => {
  if (req.auth.ambito !== "farmacia") throw erro403("Apenas farmácias.");
  const ticket = get(`SELECT * FROM tickets_suporte WHERE id = ?`, [req.params.id]);
  if (!ticket) throw erro404("Ticket não encontrado.");
  if (ticket.empresa_id !== req.auth.empresaId) throw erro403("Sem acesso a este ticket.");
  const anexo = get(`SELECT * FROM ticket_anexos WHERE id = ? AND ticket_id = ?`, [req.params.anexoId, ticket.id]);
  if (!anexo) throw erro404("Anexo não encontrado.");
  res.json({ dados: { id: anexo.id, nome: anexo.nome, tipo: anexo.tipo, dadosBase64: anexo.dados_base64 } });
}));

export default router;
