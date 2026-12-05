import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ficheiroTeste = path.resolve(process.cwd(), `data/assinaturas-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-assinaturas-exclusivo";
process.env.FARMGEST_MFA_KEY = "chave-mfa-assinaturas-exclusiva";
process.env.NODE_ENV = "test";
process.env.FARMGEST_WEBHOOK_SECRET = "segredo-webhook-teste";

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

function assinar(corpo) {
  return crypto.createHmac("sha256", "segredo-webhook-teste").update(JSON.stringify(corpo)).digest("hex");
}

test("provisiona admin e regista duas farmácias", async () => {
  provisionarAdministradorPlataforma({
    nome: "Admin FS",
    email: "admin@fs.ao",
    palavraPasse: "FS-LUGAFARMA-2026",
    empresaNome: "FS TRADING",
  });
  const loginAdmin = await pedir("POST", "/api/auth/login", { corpo: { email: "admin@fs.ao", palavraPasse: "FS-LUGAFARMA-2026", ambito: "plataforma" } });
  assert.equal(loginAdmin.status, 200);
  ctx.adminToken = loginAdmin.dados.token;

  for (const [email, nome] of [["a@farm.ao", "Farmácia A"], ["b@farm.ao", "Farmácia B"]]) {
    const r = await pedir("POST", "/api/auth/registo", { corpo: { empresaNome: nome, nome: "Gestor", email, palavraPasse: "LUGAFARMA2026" } });
    assert.equal(r.status, 201);
    const login = await pedir("POST", "/api/auth/login", { corpo: { email, palavraPasse: "LUGAFARMA2026" } });
    ctx[email] = { token: login.dados.token, empresa: r.dados.empresa, utilizador: r.dados };
  }
});

test("criação de plano e duplicado bloqueado", async () => {
  const plano = await pedir("POST", "/api/admin/planos", {
    token: ctx.adminToken,
    corpo: { codigo: "BASICO", nome: "Plano Básico", precoCentavos: 100000, periodicidade: "mensal" },
  });
  assert.equal(plano.status, 201);
  ctx.planoId = plano.dados.dados.id;
  const dup = await pedir("POST", "/api/admin/planos", {
    token: ctx.adminToken,
    corpo: { codigo: "BASICO", nome: "Dup", precoCentavos: 1, periodicidade: "mensal" },
  });
  assert.equal(dup.status, 409);
});

test("farmácia não acede a pagamentos admin", async () => {
  const r = await pedir("GET", "/api/admin/pagamentos-subscricao", { token: ctx["a@farm.ao"].token });
  assert.equal(r.status, 403);
});

test("adesão: admin cria subscrição activa", async () => {
  const sub = await pedir("POST", "/api/admin/subscricoes", {
    token: ctx.adminToken,
    corpo: { empresaId: ctx["a@farm.ao"].empresa.id, planoId: ctx.planoId, inicio: new Date().toISOString().slice(0, 10), estado: "activa" },
  });
  assert.equal(sub.status, 201);
  assert.equal(sub.dados.dados.estado, "activa");
  ctx.subId = sub.dados.dados.id;
});

test("farmácia consulta subscrição actual", async () => {
  const r = await pedir("GET", "/api/subscricoes/actual", { token: ctx["a@farm.ao"].token });
  assert.equal(r.status, 200);
  assert.equal(r.dados.dados.subscricao.estado, "activa");
  assert.equal(r.dados.dados.subscricao.plano_nome, "Plano Básico");
});

test("pagamento confirmado activa subscrição", async () => {
  // cria subscrição pendente para farmácia B
  const subB = await pedir("POST", "/api/admin/subscricoes", {
    token: ctx.adminToken,
    corpo: { empresaId: ctx["b@farm.ao"].empresa.id, planoId: ctx.planoId, inicio: new Date().toISOString().slice(0, 10), estado: "pendente" },
  });
  assert.equal(subB.status, 201);

  const pg = await pedir("POST", "/api/subscricoes/pagamentos", {
    token: ctx["b@farm.ao"].token,
    corpo: { valorCentavos: 100000, metodo: "referencia", referencia: "REF123" },
  });
  assert.equal(pg.status, 201);
  assert.equal(pg.dados.dados.estado, "pendente");
  ctx.pgId = pg.dados.dados.id;

  const validar = await pedir("POST", `/api/admin/pagamentos-subscricao/${ctx.pgId}/validar`, { token: ctx.adminToken, corpo: {} });
  assert.equal(validar.status, 200);

  const sub = await pedir("GET", "/api/subscricoes/actual", { token: ctx["b@farm.ao"].token });
  assert.equal(sub.dados.dados.subscricao.estado, "activa");

  const pgs = await pedir("GET", "/api/subscricoes/actual", { token: ctx["b@farm.ao"].token });
  const confirmado = pgs.dados.dados.pagamentos.find((p) => p.id === ctx.pgId);
  assert.equal(confirmado.estado, "confirmado");
});

test("pagamento duplicado por idempotência", async () => {
  const pg1 = await pedir("POST", "/api/subscricoes/pagamentos", {
    token: ctx["b@farm.ao"].token,
    corpo: { valorCentavos: 50000, metodo: "referencia", idempotenciaChave: "dup-key-1" },
  });
  assert.equal(pg1.status, 201);
  const pg2 = await pedir("POST", "/api/subscricoes/pagamentos", {
    token: ctx["b@farm.ao"].token,
    corpo: { valorCentavos: 50000, metodo: "referencia", idempotenciaChave: "dup-key-1" },
  });
  assert.equal(pg2.status, 200);
  assert.equal(pg2.dados.duplicado, true);
  assert.equal(pg2.dados.dados.id, pg1.dados.dados.id);
});

test("pagamento recusado", async () => {
  const pg = await pedir("POST", "/api/subscricoes/pagamentos", {
    token: ctx["a@farm.ao"].token,
    corpo: { valorCentavos: 100000, metodo: "referencia" },
  });
  assert.equal(pg.status, 201);
  const recusar = await pedir("POST", `/api/admin/pagamentos-subscricao/${pg.dados.dados.id}/recusar`, {
    token: ctx.adminToken, corpo: { motivo: "Comprovativo inválido" },
  });
  assert.equal(recusar.status, 200);
  const r = await pedir("GET", "/api/subscricoes/actual", { token: ctx["a@farm.ao"].token });
  const p = r.dados.dados.pagamentos.find((x) => x.id === pg.dados.dados.id);
  assert.equal(p.estado, "recusado");
});

test("pagamento com valor zero é rejeitado", async () => {
  const pg = await pedir("POST", "/api/subscricoes/pagamentos", {
    token: ctx["a@farm.ao"].token,
    corpo: { valorCentavos: 0, metodo: "referencia" },
  });
  assert.equal(pg.status, 400);
});

test("suspensão por expiração e reactivação", async () => {
  // criar subscrição expirada no passado para farmácia A
  const sub = await pedir("POST", "/api/admin/subscricoes", {
    token: ctx.adminToken,
    corpo: { empresaId: ctx["a@farm.ao"].empresa.id, planoId: ctx.planoId, inicio: "2020-01-01", fim: "2020-01-02", estado: "activa", toleranciaDias: 0 },
  });
  assert.equal(sub.status, 201);
  // forçar tolerancia_dias 0 directamente
  run(`UPDATE subscricoes SET tolerancia_dias = 0, fim = '2020-01-02' WHERE id = ?`, [sub.dados.dados.id]);
  const ver = await pedir("POST", "/api/admin/subscricoes/verificar-expiracoes", { token: ctx.adminToken, corpo: {} });
  assert.equal(ver.status, 200);
  const r = await pedir("GET", "/api/subscricoes/actual", { token: ctx["a@farm.ao"].token });
  assert.ok(["expirada", "suspensa_pagamento"].includes(r.dados.dados.subscricao.estado));
  // reactivar
  const reat = await pedir("PATCH", `/api/admin/subscricoes/${sub.dados.dados.id}/reactivar`, { token: ctx.adminToken, corpo: {} });
  assert.equal(reat.status, 200);
});

test("mudança de plano e cancelamento", async () => {
  const mud = await pedir("POST", "/api/subscricoes/solicitar-mudanca", {
    token: ctx["a@farm.ao"].token,
    corpo: { planoId: ctx.planoId, motivo: "Upgrade" },
  });
  assert.equal(mud.status, 201);
  assert.equal(mud.dados.dados.estado, "pendente");

  const canc = await pedir("POST", "/api/subscricoes/cancelar", {
    token: ctx["a@farm.ao"].token,
    corpo: { motivo: "Teste" },
  });
  assert.equal(canc.status, 200);
});

test("isolamento: farmácia B não vê pagamentos de A", async () => {
  const rA = await pedir("GET", "/api/subscricoes/actual", { token: ctx["a@farm.ao"].token });
  const rB = await pedir("GET", "/api/subscricoes/actual", { token: ctx["b@farm.ao"].token });
  const idsA = new Set(rA.dados.dados.pagamentos.map((p) => p.id));
  for (const p of rB.dados.dados.pagamentos) {
    assert.equal(idsA.has(p.id), false, "Pagamento de A apareceu em B");
  }
});

test("desconto CRUD", async () => {
  const d = await pedir("POST", "/api/admin/descontos", {
    token: ctx.adminToken,
    corpo: { codigo: "DESC10", nome: "Desconto 10%", tipo: "percentagem", valor: 10 },
  });
  assert.equal(d.status, 201);
  const dup = await pedir("POST", "/api/admin/descontos", {
    token: ctx.adminToken,
    corpo: { codigo: "DESC10", nome: "Dup", tipo: "percentagem", valor: 5 },
  });
  assert.equal(dup.status, 409);
  const lista = await pedir("GET", "/api/admin/descontos", { token: ctx.adminToken });
  assert.equal(lista.status, 200);
  assert.ok(lista.dados.dados.some((x) => x.codigo === "DESC10"));
});

test("webhook idempotente", async () => {
  const payload = { eventoId: "evt-1", tipo: "pagamento_confirmado", empresaId: ctx["a@farm.ao"].empresa.id, planoId: ctx.planoId, valorCentavos: 100000 };
  const r1 = await fetch(`${base}/api/webhooks/pagamentos/stripe`, { method: "POST", headers: { "Content-Type": "application/json", "x-signature": assinar(payload) }, body: JSON.stringify(payload) });
  assert.equal(r1.status, 200);
  const r2 = await fetch(`${base}/api/webhooks/pagamentos/stripe`, { method: "POST", headers: { "Content-Type": "application/json", "x-signature": assinar(payload) }, body: JSON.stringify(payload) });
  assert.equal(r2.status, 200);
  const d2 = await r2.json();
  assert.equal(d2.estado, "duplicado");
});

test("webhook com assinatura válida é aceite", async () => {
  const payload = { eventoId: "evt-valid", tipo: "pagamento_confirmado", empresaId: ctx["b@farm.ao"].empresa.id, planoId: ctx.planoId, valorCentavos: 100000 };
  const r = await fetch(`${base}/api/webhooks/pagamentos/stripe`, { method: "POST", headers: { "Content-Type": "application/json", "x-signature": assinar(payload) }, body: JSON.stringify(payload) });
  assert.equal(r.status, 200);
});

test("webhook com assinatura inválida é rejeitado", async () => {
  const payload = { eventoId: "evt-invalid", tipo: "pagamento_confirmado", empresaId: ctx["b@farm.ao"].empresa.id, planoId: ctx.planoId, valorCentavos: 100000 };
  const r = await fetch(`${base}/api/webhooks/pagamentos/stripe`, { method: "POST", headers: { "Content-Type": "application/json", "x-signature": "00".repeat(32) }, body: JSON.stringify(payload) });
  assert.equal(r.status, 401);
});

test("webhook sem assinatura é rejeitado", async () => {
  const payload = { eventoId: "evt-missing", tipo: "pagamento_confirmado", empresaId: ctx["b@farm.ao"].empresa.id, planoId: ctx.planoId, valorCentavos: 100000 };
  const r = await fetch(`${base}/api/webhooks/pagamentos/stripe`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  assert.equal(r.status, 401);
});

test("webhook sem eventoId é rejeitado", async () => {
  const payload = { tipo: "x" };
  const r = await fetch(`${base}/api/webhooks/pagamentos/stripe`, { method: "POST", headers: { "Content-Type": "application/json", "x-signature": assinar(payload) }, body: JSON.stringify(payload) });
  assert.equal(r.status, 400);
});

test("webhook em produção sem segredo é rejeitado", async () => {
  const anterior = process.env.FARMGEST_WEBHOOK_SECRET;
  const anteriorNode = process.env.NODE_ENV;
  delete process.env.FARMGEST_WEBHOOK_SECRET;
  process.env.NODE_ENV = "production";
  try {
    const payload = { eventoId: "evt-prod", tipo: "x" };
    const r = await fetch(`${base}/api/webhooks/pagamentos/stripe`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    assert.equal(r.status, 503);
  } finally {
    process.env.FARMGEST_WEBHOOK_SECRET = anterior;
    process.env.NODE_ENV = anteriorNode;
  }
});

test("export pagamentos CSV", async () => {
  const r = await fetch(`${base}/api/admin/export/pagamentos-subscricao`, { headers: { Authorization: `Bearer ${ctx.adminToken}` } });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type") ?? "", /text\/csv/);
});

test("receita efectiva reflecte pagamentos confirmados", async () => {
  const r = await pedir("GET", "/api/admin/dashboard", { token: ctx.adminToken });
  assert.equal(r.status, 200);
  assert.notEqual(r.dados.dados.receita_efectiva.valor_centavos, null);
});
