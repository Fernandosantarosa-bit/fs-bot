import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/registos-fs-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-registos-fs-exclusivo";
process.env.FARMGEST_MFA_KEY = "chave-mfa-registos-fs-exclusiva";
process.env.NODE_ENV = "test";

const { app } = await import("../index.js");
const { get } = await import("../db.js");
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

test("provisiona superadministrador FS", () => {
  const r = provisionarAdministradorPlataforma({
    nome: "Super Administrador", email: "fstrading362@gmail.com",
    palavraPasse: "FS-LUGAFARMA-2026-TESTE", empresaNome: "FS TRADING — Soluções Inteligentes",
  });
  ctx.empresaId = r.empresaId;
});

test("login do superadministrador", async () => {
  const r = await pedir("POST", "/api/auth/login", { corpo: { email: "fstrading362@gmail.com", palavraPasse: "FS-LUGAFARMA-2026-TESTE", ambito: "plataforma" } });
  assert.equal(r.status, 200);
  ctx.adminToken = r.dados.token;
});

test("registo cria pedido e utilizador inactivo", async () => {
  const r = await pedir("POST", "/api/auth/registo-fs", {
    corpo: { nome: "Novo Membro", email: "novo@teste.ao", palavraPasse: "LUGAFARMA2026", confirmacaoPalavraPasse: "LUGAFARMA2026", funcaoPretendida: "tecnico", justificacao: "pedido de teste" },
  });
  assert.equal(r.status, 201, JSON.stringify(r.dados));
  assert.equal(r.dados.dados.pedido.estado, "pendente_confirmacao_email");
  ctx.token = r.dados.dados.token_confirmacao;
  ctx.pedidoId = r.dados.dados.pedido.id;
  const u = get(`SELECT ativo FROM utilizadores WHERE email='novo@teste.ao'`);
  assert.equal(Number(u.ativo), 0);
});

test("confirmação de email muda estado para email_confirmado", async () => {
  const r = await pedir("POST", "/api/auth/confirmar-email-fs", { corpo: { token: ctx.token } });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  assert.equal(r.dados.dados.estado, "email_confirmado");
});

test("login de plataforma bloqueado antes da aprovação", async () => {
  const r = await pedir("POST", "/api/auth/login", { corpo: { email: "novo@teste.ao", palavraPasse: "LUGAFARMA2026", ambito: "plataforma" } });
  assert.notEqual(r.status, 200);
});

test("superadmin vê a candidatura", async () => {
  const r = await pedir("GET", "/api/admin/registos-fs", { token: ctx.adminToken });
  assert.equal(r.status, 200);
  const p = r.dados.dados.find((x) => x.id === ctx.pedidoId);
  assert.ok(p);
  assert.equal(p.estado, "email_confirmado");
});

test("aprovação cria membro e activa utilizador", async () => {
  const r = await pedir("POST", `/api/admin/registos-fs/${ctx.pedidoId}/aprovar`, {
    token: ctx.adminToken, corpo: { papel: "tecnico_fs" },
  });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  assert.equal(r.dados.dados.estado, "aprovado");
  const u = get(`SELECT ativo FROM utilizadores WHERE email='novo@teste.ao'`);
  assert.equal(Number(u.ativo), 1);
  const a = get(`SELECT papel, ativo FROM administradores_plataforma WHERE utilizador_id=(SELECT id FROM utilizadores WHERE email='novo@teste.ao')`);
  assert.equal(a.papel, "tecnico_fs");
  assert.equal(Number(a.ativo), 1);
});

test("login após aprovação funciona com permissões de técnico", async () => {
  const r = await pedir("POST", "/api/auth/login", { corpo: { email: "novo@teste.ao", palavraPasse: "LUGAFARMA2026", ambito: "plataforma" } });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  assert.equal(r.dados.papel, "tecnico_fs");
  assert.ok(!r.dados.permissoes.includes("plataforma:financeiro"));
});

test("rejeição bloqueia acesso", async () => {
  // novo candidato
  const reg = await pedir("POST", "/api/auth/registo-fs", {
    corpo: { nome: "Rejeitado", email: "rej@teste.ao", palavraPasse: "LUGAFARMA2026", confirmacaoPalavraPasse: "LUGAFARMA2026" },
  });
  const tok = reg.dados.dados.token_confirmacao;
  await pedir("POST", "/api/auth/confirmar-email-fs", { corpo: { token: tok } });
  const pid = reg.dados.dados.pedido.id;
  const rej = await pedir("POST", `/api/admin/registos-fs/${pid}/rejeitar`, { token: ctx.adminToken, corpo: { motivo: "teste" } });
  assert.equal(rej.status, 200);
  const login = await pedir("POST", "/api/auth/login", { corpo: { email: "rej@teste.ao", palavraPasse: "LUGAFARMA2026", ambito: "plataforma" } });
  assert.notEqual(login.status, 200);
});

test("suspensão e revogação", async () => {
  const reg = await pedir("POST", "/api/auth/registo-fs", {
    corpo: { nome: "Susp", email: "susp@teste.ao", palavraPasse: "LUGAFARMA2026", confirmacaoPalavraPasse: "LUGAFARMA2026" },
  });
  const tok = reg.dados.dados.token_confirmacao;
  await pedir("POST", "/api/auth/confirmar-email-fs", { corpo: { token: tok } });
  const pid = reg.dados.dados.pedido.id;
  await pedir("POST", `/api/admin/registos-fs/${pid}/aprovar`, { token: ctx.adminToken, corpo: { papel: "tecnico_fs" } });
  const susp = await pedir("POST", `/api/admin/registos-fs/${pid}/suspender`, { token: ctx.adminToken, corpo: { motivo: "teste" } });
  assert.equal(susp.status, 200);
  const login1 = await pedir("POST", "/api/auth/login", { corpo: { email: "susp@teste.ao", palavraPasse: "LUGAFARMA2026", ambito: "plataforma" } });
  assert.notEqual(login1.status, 200);
  // reativar via aprovação não existe; revogar a partir de suspenso
  const rev = await pedir("POST", `/api/admin/registos-fs/${pid}/revogar`, { token: ctx.adminToken, corpo: { motivo: "teste" } });
  assert.equal(rev.status, 200);
});

test("registo duplicado bloqueado", async () => {
  const r = await pedir("POST", "/api/auth/registo-fs", {
    corpo: { nome: "Dup", email: "novo@teste.ao", palavraPasse: "LUGAFARMA2026", confirmacaoPalavraPasse: "LUGAFARMA2026" },
  });
  assert.equal(r.status, 409);
});

test("confirmação com token inválido falha", async () => {
  const r = await pedir("POST", "/api/auth/confirmar-email-fs", { corpo: { token: "invalido" } });
  assert.notEqual(r.status, 200);
});
