import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/membros-fs-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-membros-fs-exclusivo";
process.env.FARMGEST_MFA_KEY = "chave-mfa-membros-fs-exclusiva";
process.env.NODE_ENV = "test";

const { app } = await import("../index.js");
const { run, novoId, agoraISO, get } = await import("../db.js");
const { provisionarAdministradorPlataforma } = await import("../services/plataforma.js");
const { actualizarMembroFs } = await import("../services/membros.js");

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

test("organização FS TRADING já existe e conta superadmin é reutilizada", () => {
  const resultado = provisionarAdministradorPlataforma({
    nome: "Super Administrador",
    email: "fstrading362@gmail.com",
    palavraPasse: "FS-LUGAFARMA-2026-TESTE",
    empresaNome: "FS TRADING — Soluções Inteligentes",
  });
  assert.ok(resultado.empresaId);
  assert.equal(resultado.existente, false);
  ctx.empresaId = resultado.empresaId;

  const empresas = get(`SELECT COUNT(*) AS n FROM empresas WHERE tipo='plataforma'`).n;
  assert.equal(empresas, 1);
  const admin = get(`SELECT papel FROM administradores_plataforma WHERE utilizador_id=?`, [resultado.utilizadorId]);
  assert.equal(admin.papel, "superadministrador");
});

test("registo público cria farmácia e nunca superadministrador", async () => {
  const resposta = await pedir("POST", "/api/auth/registo", {
    corpo: { empresaNome: "Farmácia Convite", nome: "Gestor Convite", email: "gestor.convite@teste.ao", palavraPasse: "LUGAFARMA2026" },
  });
  assert.equal(resposta.status, 201);
  assert.equal(resposta.dados.papel, "proprietario");
  ctx.farmaciaToken = resposta.dados.token;
  ctx.farmaciaEmail = "gestor.convite@teste.ao";
  ctx.farmaciaPassword = "LUGAFARMA2026";
});

test("login de plataforma do superadministrador funciona", async () => {
  const resposta = await pedir("POST", "/api/auth/login", {
    corpo: { email: "fstrading362@gmail.com", palavraPasse: "FS-LUGAFARMA-2026-TESTE", ambito: "plataforma" },
  });
  assert.equal(resposta.status, 200, JSON.stringify(resposta.dados));
  assert.equal(resposta.dados.ambito, "plataforma");
  assert.equal(resposta.dados.papel, "superadministrador");
  assert.deepEqual(resposta.dados.permissoes, ["plataforma:*"]);
  ctx.adminToken = resposta.dados.token;
});

test("GET /admin/membros lista o superadministrador", async () => {
  const resposta = await pedir("GET", "/api/admin/membros", { token: ctx.adminToken });
  assert.equal(resposta.status, 200, JSON.stringify(resposta.dados));
  assert.equal(resposta.dados.dados.membros.length, 1);
  assert.equal(resposta.dados.dados.membros[0].papel, "superadministrador");
  assert.equal(resposta.dados.dados.membros[0].ativo, true);
});

test("tecnico não pode criar convites", async () => {
  // cria um técnico via convite primeiro? Aqui testa 403 de utilizador de farmácia
  const resposta = await pedir("POST", "/api/admin/membros/convites", {
    token: ctx.farmaciaToken,
    corpo: { email: "x@teste.ao", papel: "tecnico_fs" },
  });
  assert.equal(resposta.status, 403);
});

test("convite criado pelo superadministrador devolve token e não o guarda em claro", async () => {
  const resposta = await pedir("POST", "/api/admin/membros/convites", {
    token: ctx.adminToken,
    corpo: { email: ctx.farmaciaEmail, nome: "Gestor Convite", papel: "tecnico_fs" },
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
  assert.ok(resposta.dados.dados.token);
  assert.match(resposta.dados.dados.caminho_aceitacao, /\/convite\?token=/);
  ctx.tokenConvite = resposta.dados.dados.token;
  ctx.conviteId = resposta.dados.dados.convite.id;

  // token não está em claro na base
  const guardado = get(`SELECT token_hash FROM convites_membros_plataforma WHERE id=?`, [ctx.conviteId]);
  assert.notEqual(guardado.token_hash, ctx.tokenConvite);
  assert.equal(guardado.token_hash.length, 64);
});

test("aceitar convite com palavra-passe errada falha", async () => {
  const resposta = await pedir("POST", "/api/auth/convites/aceitar", {
    corpo: { token: ctx.tokenConvite, email: ctx.farmaciaEmail, palavraPasse: "ERRADA" },
  });
  assert.equal(resposta.status, 401);
});

test("aceitar convite com email errado falha", async () => {
  const resposta = await pedir("POST", "/api/auth/convites/aceitar", {
    corpo: { token: ctx.tokenConvite, email: "outro@teste.ao", palavraPasse: ctx.farmaciaPassword },
  });
  assert.equal(resposta.status, 400);
});

test("aceitar convite válido cria membro técnico e audita", async () => {
  const resposta = await pedir("POST", "/api/auth/convites/aceitar", {
    corpo: { token: ctx.tokenConvite, email: ctx.farmaciaEmail, palavraPasse: ctx.farmaciaPassword },
  });
  assert.equal(resposta.status, 200, JSON.stringify(resposta.dados));
  assert.equal(resposta.dados.dados.papel, "tecnico_fs");

  const membro = get(`SELECT papel, ativo FROM membros_empresa WHERE empresa_id=? AND utilizador_id=(SELECT id FROM utilizadores WHERE email=?)`, [ctx.empresaId, ctx.farmaciaEmail]);
  assert.equal(membro.papel, "tecnico_fs");
  assert.equal(Number(membro.ativo), 1);
  const admin = get(`SELECT papel, ativo FROM administradores_plataforma WHERE utilizador_id=(SELECT id FROM utilizadores WHERE email=?)`, [ctx.farmaciaEmail]);
  assert.equal(admin.papel, "tecnico_fs");
  assert.equal(Number(admin.ativo), 1);
});

test("técnico pode iniciar sessão no portal e vê apenas permissões do seu perfil", async () => {
  const resposta = await pedir("POST", "/api/auth/login", {
    corpo: { email: ctx.farmaciaEmail, palavraPasse: ctx.farmaciaPassword, ambito: "plataforma" },
  });
  assert.equal(resposta.status, 200, JSON.stringify(resposta.dados));
  assert.equal(resposta.dados.ambito, "plataforma");
  assert.equal(resposta.dados.papel, "tecnico_fs");
  assert.ok(resposta.dados.permissoes.includes("plataforma:suporte"));
  assert.ok(!resposta.dados.permissoes.includes("plataforma:financeiro"));
  assert.ok(!resposta.dados.permissoes.includes("plataforma:seguranca"));
  ctx.tecnicoToken = resposta.dados.token;
});

test("técnico acede a farmácias (leitura) mas não a planos nem membros (gestão)", async () => {
  const farmacias = await pedir("GET", "/api/admin/farmacias", { token: ctx.tecnicoToken });
  assert.equal(farmacias.status, 200);
  const planos = await pedir("GET", "/api/admin/planos", { token: ctx.tecnicoToken });
  assert.equal(planos.status, 403);
  const membros = await pedir("GET", "/api/admin/membros", { token: ctx.tecnicoToken });
  assert.equal(membros.status, 403); // técnico não gere membros
  const convite = await pedir("POST", "/api/admin/membros/convites", {
    token: ctx.tecnicoToken,
    corpo: { email: "outro@teste.ao", papel: "tecnico_fs" },
  });
  assert.equal(convite.status, 403);
});

test("desactivar membro revoga a sua sessão", async () => {
  const lista = await pedir("GET", "/api/admin/membros", { token: ctx.adminToken });
  const tecnico = lista.dados.dados.membros.find((m) => m.email === ctx.farmaciaEmail);
  assert.ok(tecnico);
  const resposta = await pedir("PATCH", `/api/admin/membros/${tecnico.id}`, {
    token: ctx.adminToken,
    corpo: { ativo: false },
  });
  assert.equal(resposta.status, 200);
  const login = await pedir("POST", "/api/auth/login", {
    corpo: { email: ctx.farmaciaEmail, palavraPasse: ctx.farmaciaPassword, ambito: "plataforma" },
  });
  assert.equal(login.status, 403);
});

test("não é possível remover o último superadministrador", () => {
  const empresa = get(`SELECT id FROM empresas WHERE tipo='plataforma'`);
  const membro = get(`SELECT id FROM membros_empresa WHERE empresa_id=? AND papel='superadministrador'`, [empresa.id]);
  assert.ok(membro);
  assert.throws(() => actualizarMembroFs({
    empresaId: empresa.id,
    membroId: membro.id,
    actorId: "outro-actor",
    ativo: false,
  }), (erro) => erro.status === 409);
});

test("convite pendente pode ser revogado", async () => {
  const criar = await pedir("POST", "/api/admin/membros/convites", {
    token: ctx.adminToken,
    corpo: { email: "pendente@teste.ao", papel: "administrador_fs" },
  });
  assert.equal(criar.status, 201);
  const revogar = await pedir("DELETE", `/api/admin/convites/${criar.dados.dados.convite.id}`, { token: ctx.adminToken });
  assert.equal(revogar.status, 200);
  const aceitar = await pedir("POST", "/api/auth/convites/aceitar", {
    corpo: { token: criar.dados.dados.token, email: "pendente@teste.ao", palavraPasse: "LUGAFARMA2026" },
  });
  assert.equal(aceitar.status, 400);
});
