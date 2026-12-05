import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/anexos-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-anexos-exclusivo";
process.env.FARMGEST_MFA_KEY = "chave-mfa-anexos-exclusiva";
process.env.NODE_ENV = "test";

const { app } = await import("../index.js");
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
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  const texto = await resposta.text();
  let dados = null;
  try { dados = texto ? JSON.parse(texto) : null; } catch { dados = texto; }
  return { status: resposta.status, dados };
}

const ctx = {};

test("provisiona e regista farmácia", async () => {
  provisionarAdministradorPlataforma({ nome: "Admin", email: "admin@anexos.ao", palavraPasse: "FS-ANEXOS-2026", empresaNome: "FS TRADING — Soluções Inteligentes" });
  const login = await pedir("POST", "/api/auth/login", { corpo: { email: "admin@anexos.ao", palavraPasse: "FS-ANEXOS-2026", ambito: "plataforma" } });
  assert.equal(login.status, 200);
  ctx.adminToken = login.dados.token;
  const r = await pedir("POST", "/api/auth/registo", { corpo: { empresaNome: "Farmácia Anexos", nome: "Gestor", email: "g@anexos.ao", palavraPasse: "LUGAFARMA2026" } });
  assert.equal(r.status, 201);
  const l = await pedir("POST", "/api/auth/login", { corpo: { email: "g@anexos.ao", palavraPasse: "LUGAFARMA2026" } });
  assert.equal(l.status, 200);
  ctx.farmToken = l.dados.token;
  const t = await pedir("POST", "/api/suporte/tickets", { token: ctx.farmToken, corpo: { assunto: "Com anexo", descricao: "desc", categoria: "outro", prioridade: "media" } });
  assert.equal(t.status, 201);
  ctx.ticketId = t.dados.dados.id;
});

test("upload de anexo", async () => {
  const r = await pedir("POST", `/api/suporte/tickets/${ctx.ticketId}/anexos`, { token: ctx.farmToken, corpo: { nome: "nota.txt", tipo: "text/plain", dadosBase64: "SGVsbG8=" } });
  assert.equal(r.status, 201);
  assert.ok(r.dados.dados.id);
  ctx.anexoId = r.dados.dados.id;
});

test("listagem de anexos", async () => {
  const r = await pedir("GET", `/api/suporte/tickets/${ctx.ticketId}/anexos`, { token: ctx.farmToken });
  assert.equal(r.status, 200);
  assert.equal(r.dados.dados.length, 1);
  assert.equal(r.dados.dados[0].nome, "nota.txt");
});

test("download de anexo", async () => {
  const r = await pedir("GET", `/api/suporte/tickets/${ctx.ticketId}/anexos/${ctx.anexoId}`, { token: ctx.farmToken });
  assert.equal(r.status, 200);
  assert.equal(r.dados.dados.dadosBase64, "SGVsbG8=");
});

test("anexo exige autenticação", async () => {
  const r = await pedir("POST", `/api/suporte/tickets/${ctx.ticketId}/anexos`, { corpo: { nome: "x", dadosBase64: "QQ==" } });
  assert.equal(r.status, 401);
});

test("admin lista anexos no detalhe", async () => {
  const r = await pedir("GET", `/api/admin/tickets/${ctx.ticketId}`, { token: ctx.adminToken });
  assert.equal(r.status, 200);
  assert.equal((r.dados.dados.anexos || []).length, 1);
});

test("ficheiro vazio é rejeitado", async () => {
  const r = await pedir("POST", `/api/suporte/tickets/${ctx.ticketId}/anexos`, { token: ctx.farmToken, corpo: { nome: "vazio", dadosBase64: "" } });
  assert.notEqual(r.status, 201);
});
