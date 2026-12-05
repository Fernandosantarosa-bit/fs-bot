import { Router } from "express";
import { agoraISO, all, get, novoId, run, transacao } from "../db.js";
import { autenticar, exigirAdminPlataforma } from "../auth.js";
import { assegurar, erro400, erro403, erro404, texto, inteiro } from "../erros.js";

const router = Router();
const erros = (fn) => assegurar(fn);

// ---------- CATEGORIAS ----------
router.get("/ajuda/categorias", autenticar, erros((_req, res) => {
  const dados = all(`SELECT * FROM ajuda_categorias WHERE ativo = 1 ORDER BY ordem, nome`);
  res.json({ dados });
}));

// ---------- ARTIGOS ----------
router.get("/ajuda/artigos", autenticar, erros((req, res) => {
  const q = String(req.query.q ?? "").trim();
  const categoria = req.query.categoria ? String(req.query.categoria) : null;
  const modulo = req.query.modulo ? String(req.query.modulo) : null;
  const condicoes = ["estado = 'publicado'"];
  const parametros = [];
  if (categoria) { condicoes.push("categoria_id = ?"); parametros.push(categoria); }
  if (modulo) { condicoes.push("modulo = ?"); parametros.push(modulo); }
  if (q) {
    condicoes.push("(titulo LIKE ? OR descricao LIKE ? OR conteudo LIKE ? OR palavras_chave LIKE ?)");
    const t = `%${q}%`;
    parametros.push(t, t, t, t);
  }
  const where = condicoes.join(" AND ");
  const dados = all(
    `SELECT id, categoria_id, titulo, descricao, palavras_chave, modulo, versao_sistema, autor, actualizado_em, criado_em
       FROM ajuda_artigos WHERE ${where} ORDER BY actualizado_em DESC`,
    parametros,
  );
  res.json({ dados });
}));

router.get("/ajuda/artigos/:id", autenticar, erros((req, res) => {
  const artigo = get(`SELECT * FROM ajuda_artigos WHERE id = ? AND estado = 'publicado'`, [req.params.id]);
  if (!artigo) throw erro404("Artigo não encontrado.");
  const relacionados = all(
    `SELECT a.id, a.titulo, a.descricao FROM ajuda_artigos_relacionados r
       JOIN ajuda_artigos a ON a.id = r.relacionado_id
      WHERE r.artigo_id = ? AND a.estado = 'publicado'`,
    [artigo.id],
  );
  // progresso
  const prog = get(
    `SELECT concluido FROM ajuda_progresso WHERE utilizador_id = ? AND artigo_id = ?`,
    [req.auth.utilizador.id, artigo.id],
  );
  res.json({ dados: { ...artigo, relacionados, concluido: prog ? Number(prog.concluido) === 1 : false } });
}));

router.post("/ajuda/artigos/:id/concluir", autenticar, erros((req, res) => {
  const artigo = get(`SELECT id FROM ajuda_artigos WHERE id = ? AND estado = 'publicado'`, [req.params.id]);
  if (!artigo) throw erro404("Artigo não encontrado.");
  run(
    `INSERT INTO ajuda_progresso (id, utilizador_id, artigo_id, concluido, concluido_em)
     VALUES (?,?,?,?,?)
     ON CONFLICT(utilizador_id, artigo_id) DO UPDATE SET concluido = excluded.concluido, concluido_em = excluded.concluido_em`,
    [novoId(), req.auth.utilizador.id, artigo.id, 1, agoraISO()],
  );
  res.json({ dados: { ok: true } });
}));

// ---------- ADMIN: gestão de artigos ----------
router.get("/admin/ajuda/artigos", exigirAdminPlataforma, erros((_req, res) => {
  const dados = all(`SELECT * FROM ajuda_artigos ORDER BY criado_em DESC`);
  res.json({ dados });
}));

router.post("/admin/ajuda/artigos", exigirAdminPlataforma, erros((req, res) => {
  const titulo = texto(req.body?.titulo, "titulo", { obrigatorio: true, max: 200 });
  const conteudo = texto(req.body?.conteudo, "conteudo", { obrigatorio: true, max: 50000 });
  const descricao = texto(req.body?.descricao, "descricao", { max: 500 });
  const categoriaId = texto(req.body?.categoriaId, "categoriaId");
  const palavras = texto(req.body?.palavrasChave, "palavrasChave", { max: 500 });
  const modulo = texto(req.body?.modulo, "modulo", { max: 60 });
  const estado = String(req.body?.estado ?? "rascunho");
  if (!["rascunho", "em_revisao", "publicado", "arquivado"].includes(estado)) throw erro400("Estado inválido.");
  const versao = texto(req.body?.versaoSistema, "versaoSistema", { max: 30 });
  const autor = texto(req.body?.autor, "autor", { max: 120 });
  const id = novoId();
  run(
    `INSERT INTO ajuda_artigos (id, categoria_id, titulo, descricao, conteudo, palavras_chave, modulo, estado, versao_sistema, autor, criado_em, actualizado_em)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, categoriaId, titulo, descricao, conteudo, palavras, modulo, estado, versao, autor, agoraISO(), agoraISO()],
  );
  res.status(201).json({ dados: get(`SELECT * FROM ajuda_artigos WHERE id = ?`, [id]) });
}));

router.patch("/admin/ajuda/artigos/:id", exigirAdminPlataforma, erros((req, res) => {
  const artigo = get(`SELECT * FROM ajuda_artigos WHERE id = ?`, [req.params.id]);
  if (!artigo) throw erro404("Artigo não encontrado.");
  const campos = {};
  if (req.body?.titulo !== undefined) campos.titulo = texto(req.body.titulo, "titulo", { obrigatorio: true, max: 200 });
  if (req.body?.conteudo !== undefined) campos.conteudo = texto(req.body.conteudo, "conteudo", { obrigatorio: true, max: 50000 });
  if (req.body?.descricao !== undefined) campos.descricao = texto(req.body.descricao, "descricao", { max: 500 });
  if (req.body?.categoriaId !== undefined) campos.categoria_id = texto(req.body.categoriaId, "categoriaId");
  if (req.body?.palavrasChave !== undefined) campos.palavras_chave = texto(req.body.palavrasChave, "palavrasChave", { max: 500 });
  if (req.body?.modulo !== undefined) campos.modulo = texto(req.body.modulo, "modulo", { max: 60 });
  if (req.body?.estado !== undefined) {
    const e = String(req.body.estado);
    if (!["rascunho", "em_revisao", "publicado", "arquivado"].includes(e)) throw erro400("Estado inválido.");
    campos.estado = e;
  }
  if (req.body?.versaoSistema !== undefined) campos.versao_sistema = texto(req.body.versaoSistema, "versaoSistema", { max: 30 });
  if (req.body?.revisor !== undefined) campos.revisor = texto(req.body.revisor, "revisor", { max: 120 });
  const colunas = Object.keys(campos);
  if (colunas.length === 0) throw erro400("Nenhum campo para actualizar.");
  run(
    `UPDATE ajuda_artigos SET ${colunas.map((c) => `${c} = ?`).join(", ")}, actualizado_em = ? WHERE id = ?`,
    [...colunas.map((c) => campos[c]), agoraISO(), artigo.id],
  );
  res.json({ dados: get(`SELECT * FROM ajuda_artigos WHERE id = ?`, [artigo.id]) });
}));

router.post("/admin/ajuda/categorias", exigirAdminPlataforma, erros((req, res) => {
  const nome = texto(req.body?.nome, "nome", { obrigatorio: true, max: 120 });
  const descricao = texto(req.body?.descricao, "descricao", { max: 500 });
  const ordem = inteiro(req.body?.ordem ?? 0, "ordem", { minimo: 0 });
  const id = novoId();
  run(`INSERT INTO ajuda_categorias (id, nome, descricao, ordem, ativo, criado_em) VALUES (?,?,?,?,1,?)`,
    [id, nome, descricao, ordem, agoraISO()]);
  res.status(201).json({ dados: get(`SELECT * FROM ajuda_categorias WHERE id = ?`, [id]) });
}));

// ---------- ASSISTENTE DE SUPORTE (IA determinística) ----------
router.post("/ajuda/assistente", autenticar, erros((req, res) => {
  const pergunta = texto(req.body?.pergunta, "pergunta", { obrigatorio: true, max: 500 });
  const modulo = req.body?.modulo ? texto(req.body.modulo, "modulo", { max: 60 }) : null;
  const tokens = pergunta
    .toLowerCase()
    .split(/[^a-záàâãéèêíïóôõúçñ0-9]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);
  const artigos = all(
    `SELECT id, titulo, descricao, conteudo, palavras_chave, modulo FROM ajuda_artigos WHERE estado = 'publicado'`,
  );
  const pontuados = artigos
    .map((a) => {
      const haystack = `${a.titulo} ${a.descricao ?? ""} ${a.conteudo ?? ""} ${a.palavras_chave ?? ""} ${a.modulo ?? ""}`.toLowerCase();
      let pontuacao = 0;
      for (const tok of tokens) {
        if (a.titulo.toLowerCase().includes(tok)) pontuacao += 3;
        if (String(a.palavras_chave ?? "").toLowerCase().includes(tok)) pontuacao += 2;
        if (haystack.includes(tok)) pontuacao += 1;
      }
      if (modulo && a.modulo === modulo) pontuacao += 2;
      return { artigo: a, pontuacao };
    })
    .filter((x) => x.pontuacao > 0)
    .sort((a, b) => b.pontuacao - a.pontuacao)
    .slice(0, 5);

  const encontrados = pontuados.map((x) => ({
    id: x.artigo.id,
    titulo: x.artigo.titulo,
    trecho: String(x.artigo.conteudo ?? "").slice(0, 220),
  }));

  let resposta;
  if (encontrados.length === 0) {
    resposta =
      "Não encontrei artigos que respondam directamente à sua pergunta. " +
      "Pode reformular a pergunta ou abrir um ticket no Centro de Apoio para assistência da equipa técnica.";
  } else {
    const titulos = encontrados.map((a) => `• ${a.titulo}`).join("\n");
    resposta =
      `Encontrei ${encontrados.length} artigo(s) relevante(s) na base de conhecimento:\n${titulos}\n\n` +
      `Sugestão: abra o artigo mais adequado para instruções detalhadas. Se o problema persistir, abra um ticket.`;
  }
  res.json({ dados: { resposta, artigos: encontrados } });
}));

// ---------- SERVIÇO DE ESTADO ----------
router.get("/estado", autenticar, erros((_req, res) => {
  let dbOk = false;
  try { get("SELECT 1 AS ok"); dbOk = true; } catch { dbOk = false; }
  res.json({
    dados: {
      aplicacao: "operacional",
      autenticacao: "operacional",
      base_dados: dbOk ? "operacional" : "indisponivel",
      sincronizacao: "nao_verificado",
      integracoes: "nao_configurado",
      verificado_em: agoraISO(),
    },
  });
}));

export default router;
