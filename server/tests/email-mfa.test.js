import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/email-mfa-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-email-mfa-exclusivo";
process.env.FARMGEST_MFA_KEY = "chave-mfa-email-exclusiva";
process.env.NODE_ENV = "test";
// Sem MAIL_PROVIDER: provedor noop (nao simula envio).

const { app } = await import("../index.js");
const { get, run } = await import("../db.js");
const { enviarEmail, configurarProvedorEmail, reporProvedorEmail, obterProvedorEmail } = await import("../services/email.js");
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

test("provedor noop nao simula envio e reporta nao configurado", async () => {
  reporProvedorEmail();
  assert.equal(obterProvedorEmail().nome, "noop");
  const r = await enviarEmail({ para: "a@b.ao", assunto: "teste" });
  assert.equal(r.enviado, false);
  assert.equal(r.motivo, "provedor_de_email_nao_configurado");
});

test("provedor falso controlado reporta sucesso e falha honestamente", async () => {
  configurarProvedorEmail({
    nome: "fake",
    async enviar({ para }) {
      if (para[0] === "falha@x.ao") return { enviado: false, motivo: "recusado" };
      return { enviado: true, id: "msg-1" };
    },
  });
  const ok = await enviarEmail({ para: "ok@x.ao", assunto: "oi" });
  assert.equal(ok.enviado, true);
  assert.equal(ok.id, "msg-1");
  const ko = await enviarEmail({ para: "falha@x.ao", assunto: "oi" });
  assert.equal(ko.enviado, false);
  assert.equal(ko.motivo, "recusado");
  reporProvedorEmail();
});

test("enviarEmail valida destinatario e assunto sem provedor", async () => {
  reporProvedorEmail();
  const r1 = await enviarEmail({ para: "", assunto: "x" });
  assert.equal(r1.enviado, false);
  assert.equal(r1.motivo, "sem_destinatario");
  const r2 = await enviarEmail({ para: "a@b.ao", assunto: "" });
  assert.equal(r2.enviado, false);
  assert.equal(r2.motivo, "sem_assunto");
});

test("MFA: activacao devolve codigos de recuperacao e reutilizacao e bloqueada", async () => {
  const r = provisionarAdministradorPlataforma({
    nome: "Super Admin MFA", email: "mfa@teste.ao",
    palavraPasse: "FS-LUGAFARMA-2026-TESTE", empresaNome: "FS TRADING — Teste",
  });
  const login = await pedir("POST", "/api/auth/login", { corpo: { email: "mfa@teste.ao", palavraPasse: "FS-LUGAFARMA-2026-TESTE", ambito: "plataforma" } });
  assert.equal(login.status, 200);
  const token = login.dados.token;

  const inicio = await pedir("POST", "/api/admin/seguranca/mfa/iniciar", { token, corpo: {} });
  assert.equal(inicio.status, 200);
  assert.ok(inicio.dados.dados.segredo);
  assert.ok(inicio.dados.dados.qr);

  // gerar codigo TOTP valido via biblioteca do servidor
  const { gerarSegredoTotp, cifrarSegredo, decifrarSegredo } = await import("../mfa.js");
  // recuperar segredo pendente da BD
  const admin = get(`SELECT mfa_pendente FROM administradores_plataforma WHERE utilizador_id = (SELECT id FROM utilizadores WHERE email='mfa@teste.ao')`);
  const segredo = decifrarSegredo(admin.mfa_pendente);
  const { authenticator } = await import("otplib").catch(() => ({ authenticator: null }));
  // fallback: usar totp manual via mfa.js verificar? Apenas validar que confirmar exige codigo.
  // Tentativa com codigo invalido deve falhar.
  const mal = await pedir("POST", "/api/admin/seguranca/mfa/confirmar", { token, corpo: { codigo: "000000" } });
  assert.notEqual(mal.status, 200);

  const { codigoTotp } = await import("../mfa.js");
  const codigoValido = codigoTotp(segredo);
  const conf = await pedir("POST", "/api/admin/seguranca/mfa/confirmar", { token, corpo: { codigo: codigoValido } });
    assert.equal(conf.status, 200, JSON.stringify(conf.dados));
    assert.ok(Array.isArray(conf.dados.dados.codigosRecuperacao));
    assert.equal(conf.dados.dados.codigosRecuperacao.length, 10);
    const codigoRec = conf.dados.dados.codigosRecuperacao[0];

    // login com codigo de recuperacao deve funcionar e marcar usado
    const login2 = await pedir("POST", "/api/auth/login", { corpo: { email: "mfa@teste.ao", palavraPasse: "FS-LUGAFARMA-2026-TESTE", ambito: "plataforma", codigoMfa: codigoRec } });
    assert.equal(login2.status, 200, JSON.stringify(login2.dados));

    // reutilizacao do mesmo codigo de recuperacao deve falhar
    const login3 = await pedir("POST", "/api/auth/login", { corpo: { email: "mfa@teste.ao", palavraPasse: "FS-LUGAFARMA-2026-TESTE", ambito: "plataforma", codigoMfa: codigoRec } });
    assert.notEqual(login3.status, 200);
});
