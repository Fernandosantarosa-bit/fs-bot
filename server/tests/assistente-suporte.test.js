import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/assistente-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-assistente-exclusivo";
process.env.FARMGEST_MFA_KEY = "chave-mfa-assistente-exclusiva";
process.env.NODE_ENV = "test";

const { app } = await import("../index.js");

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

test("registo e login", async () => {
  const r = await pedir("POST", "/api/auth/registo", { corpo: { empresaNome: "Farmácia Assistente", nome: "Gestor", email: "g@assistente.ao", palavraPasse: "LUGAFARMA2026" } });
  assert.equal(r.status, 201);
  const l = await pedir("POST", "/api/auth/login", { corpo: { email: "g@assistente.ao", palavraPasse: "LUGAFARMA2026" } });
  assert.equal(l.status, 200);
  globalThis.__tok = l.dados.token;
});

test("assistente exige autenticação", async () => {
  const r = await pedir("POST", "/api/ajuda/assistente", { corpo: { pergunta: "como vender" } });
  assert.equal(r.status, 401);
});

test("assistente responde com artigos", async () => {
  const r = await pedir("POST", "/api/ajuda/assistente", { token: globalThis.__tok, corpo: { pergunta: "POS venda" } });
  assert.equal(r.status, 200);
  assert.equal(typeof r.dados.dados.resposta, "string");
  assert.ok(Array.isArray(r.dados.dados.artigos));
});

test("assistente valida pergunta vazia", async () => {
  const r = await pedir("POST", "/api/ajuda/assistente", { token: globalThis.__tok, corpo: { pergunta: "" } });
  assert.notEqual(r.status, 200);
});

test("assistente sem correspondência orienta para ticket", async () => {
  const r = await pedir("POST", "/api/ajuda/assistente", { token: globalThis.__tok, corpo: { pergunta: "xyzqwertyinexistente" } });
  assert.equal(r.status, 200);
  assert.match(r.dados.dados.resposta, /ticket/i);
});
