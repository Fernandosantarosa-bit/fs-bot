import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/suporte-centro-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-suporte-centro-exclusivo";
process.env.FARMGEST_MFA_KEY = "chave-mfa-suporte-centro-exclusiva";
process.env.NODE_ENV = "test";

const { app } = await import("../index.js");
const { run, novoId, agoraISO, get } = await import("../db.js");
const { provisionarAdministradorPlataforma } = await import("../services/plataforma.js");

const servidor = app.listen(0, "127.0.0.1");
await once(servidor, "listening");
const base = `http://127.0.0.1:${servidor.address().port}`;

test.after(() => {
  servidor.close();
  for (const sufixo of ["", "-wal", "-shm"]) {
    if (fs.existsSync(ficheiroTeste + sufixo)) fs.rmSync(ficheiroTeste + sufixo);
  }
});

async function pedir(metodo, rota, { token, corpo } = {}) {
  const resposta = await fetch(`${base}${rota}`, {
    method: metodo,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  const texto = await resposta.text();
  let dados = null;
  try { dados = texto ? JSON.parse(texto) : null; } catch { dados = texto; }
  return { status: resposta.status, dados };
}

const ctx = {};

test("provisiona admin FS e regista duas farmácias", async () => {
  provisionarAdministradorPlataforma({
    nome: "Admin Suporte",
    email: "admin@suporte.ao",
    palavraPasse: "FS-SUPORTE-2026",
    empresaNome: "FS TRADING — Soluções Inteligentes",
  });
  const login = await pedir("POST", "/api/auth/login", { corpo: { email: "admin@suporte.ao", palavraPasse: "FS-SUPORTE-2026", ambito: "plataforma" } });
  assert.equal(login.status, 200);
  ctx.adminToken = login.dados.token;

  for (const n of [1, 2]) {
    const r = await pedir("POST", "/api/auth/registo", { corpo: { empresaNome: `Farmácia ${n}`, nome: `Gestor ${n}`, email: `g${n}@teste.ao`, palavraPasse: "LUGAFARMA2026" } });
    assert.equal(r.status, 201);
    const l = await pedir("POST", "/api/auth/login", { corpo: { email: `g${n}@teste.ao`, palavraPasse: "LUGAFARMA2026" } });
    ctx[`farm${n}Token`] = l.dados.token;
    ctx[`farm${n}EmpresaId`] = r.dados.empresa.id;
  }
});

test("criação de ticket e isolamento entre farmácias", async () => {
  const t1 = await pedir("POST", "/api/suporte/tickets", { token: ctx.farm1Token, corpo: { assunto: "Problema 1", descricao: "Desc 1", categoria: "acesso", prioridade: "media" } });
  assert.equal(t1.status, 201);
  const id1 = t1.dados.dados.id;

  const list2 = await pedir("GET", "/api/suporte/tickets", { token: ctx.farm2Token });
  assert.equal(list2.status, 200);
  assert.equal((list2.dados.dados || []).length, 0);

  const get2 = await pedir("GET", `/api/suporte/tickets/${id1}`, { token: ctx.farm2Token });
  assert.equal(get2.status, 403);
  ctx.ticketId = id1;
});

test("admin responde ao ticket", async () => {
  const r = await pedir("POST", `/api/admin/tickets/${ctx.ticketId}/respostas`, { token: ctx.adminToken, corpo: { mensagem: "Resposta admin", interno: false } });
  assert.equal(r.status, 201);
  const d = await pedir("GET", `/api/admin/tickets/${ctx.ticketId}`, { token: ctx.adminToken });
  assert.equal(d.status, 200);
  assert.ok((d.dados.dados.respostas || []).length >= 1);
});

test("avaliação submetida e duplicado bloqueado", async () => {
  await pedir("PATCH", `/api/admin/tickets/${ctx.ticketId}`, { token: ctx.adminToken, corpo: { estado: "resolvido" } });
  const av = await pedir("POST", "/api/avaliacoes/suporte", { token: ctx.farm1Token, corpo: { ticketId: ctx.ticketId, qualidade_atendimento: 5, rapidez_resposta: 4, conhecimento_tecnico: 5, clareza_explicacoes: 4, resolucao_problema: 5, problemaResolvido: true } });
  assert.equal(av.status, 201);
  const dup = await pedir("POST", "/api/avaliacoes/suporte", { token: ctx.farm1Token, corpo: { ticketId: ctx.ticketId, qualidade_atendimento: 5, rapidez_resposta: 4, conhecimento_tecnico: 5, clareza_explicacoes: 4, resolucao_problema: 5 } });
  assert.notEqual(dup.status, 201);
  await pedir("POST", "/api/avaliacoes/lugafarma", { token: ctx.farm1Token, corpo: { npsScore: 9, satisfacao_geral: 4 } });
});

test("pesquisa de artigos", async () => {
  const r = await pedir("GET", "/api/ajuda/artigos?q=POS", { token: ctx.farm1Token });
  assert.equal(r.status, 200);
  assert.ok((r.dados.dados || []).length >= 1);
  const r2 = await pedir("GET", "/api/ajuda/artigos?modulo=/app/pos", { token: ctx.farm1Token });
  assert.equal(r2.status, 200);
  assert.ok((r2.dados.dados || []).length >= 1);
});

test("métricas de qualidade do suporte e LUGAFARMA", async () => {
  const qs = await pedir("GET", "/api/admin/avaliacoes/suporte", { token: ctx.adminToken });
  assert.equal(qs.status, 200);
  assert.ok(typeof qs.dados.dados.total === "number");
  assert.equal(qs.dados.dados.total, 1);
  const ql = await pedir("GET", "/api/admin/avaliacoes/lugafarma", { token: ctx.adminToken });
  assert.equal(ql.status, 200);
  assert.ok(typeof ql.dados.dados.total === "number");
});

test("isolamento de tickets entre farmácias (lista)", async () => {
  const list1 = await pedir("GET", "/api/suporte/tickets", { token: ctx.farm1Token });
  assert.equal(list1.status, 200);
  assert.ok((list1.dados.dados || []).length >= 1);
  const list2 = await pedir("GET", "/api/suporte/tickets", { token: ctx.farm2Token });
  assert.equal(list2.status, 200);
  assert.equal((list2.dados.dados || []).length, 0);
});
