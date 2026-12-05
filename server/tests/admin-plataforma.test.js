import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/admin-plataforma-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-admin-plataforma-exclusivo";
process.env.FARMGEST_MFA_KEY = "chave-mfa-admin-plataforma-exclusiva";
process.env.NODE_ENV = "test";

const { app } = await import("../index.js");
const { run, novoId, agoraISO, get } = await import("../db.js");
const { provisionarAdministradorPlataforma } = await import("../services/plataforma.js");
const { codigoTotp } = await import("../mfa.js");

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

const contexto = {};

test("registo público nunca cria superadministrador", async () => {
  const resposta = await pedir("POST", "/api/auth/registo", {
    corpo: {
      empresaNome: "Farmácia Portal",
      nome: "Gestor Portal",
      email: "gestor@portal.ao",
      palavraPasse: "LUGAFARMA2026",
      papel: "superadministrador",
    },
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
  assert.equal(resposta.dados.papel, "proprietario");
  assert.equal(resposta.dados.ambito, "farmacia");
  contexto.farmacia = resposta.dados;
});

test("provisiona administrador FS sem credenciais por omissão", async () => {
  const resultado = provisionarAdministradorPlataforma({
    nome: "Administrador FS",
    email: "admin@fstrading.ao",
    palavraPasse: "FS-LUGAFARMA-2026",
    empresaNome: "FS TRADING — Soluções Inteligentes",
  });
  assert.ok(resultado.utilizadorId);
  assert.ok(resultado.empresaId);
  assert.equal(resultado.existente, false);
  contexto.adminId = resultado.utilizadorId;
  contexto.plataformaId = resultado.empresaId;
});

test("login de plataforma exige âmbito e devolve empresa FS", async () => {
  const resposta = await pedir("POST", "/api/auth/login", {
    corpo: { email: "admin@fstrading.ao", palavraPasse: "FS-LUGAFARMA-2026", ambito: "plataforma" },
  });
  assert.equal(resposta.status, 200, JSON.stringify(resposta.dados));
  assert.equal(resposta.dados.ambito, "plataforma");
  assert.equal(resposta.dados.empresa.tipo, "plataforma");
  assert.equal(resposta.dados.papel, "superadministrador");
  contexto.adminToken = resposta.dados.token;
});

test("farmácia não consegue autenticar-se no portal FS", async () => {
  const resposta = await pedir("POST", "/api/auth/login", {
    corpo: { email: "gestor@portal.ao", palavraPasse: "LUGAFARMA2026", ambito: "plataforma" },
  });
  assert.equal(resposta.status, 403);
});

test("farmácia não acede à API administrativa, mesmo com sessão válida", async () => {
  const resposta = await pedir("GET", "/api/admin/dashboard", { token: contexto.farmacia.token });
  assert.equal(resposta.status, 403);
});

test("sessão de plataforma não atravessa rotas operacionais de farmácia", async () => {
  for (const rota of ["/api/painel", "/api/vendas", "/api/clientes", "/api/relatorios/dashboard"]) {
    const resposta = await pedir("GET", rota, { token: contexto.adminToken });
    assert.equal(resposta.status, 403, `${rota}: ${JSON.stringify(resposta.dados)}`);
  }
});

test("dashboard usa dados reais e não inventa receita", async () => {
  const resposta = await pedir("GET", "/api/admin/dashboard", { token: contexto.adminToken });
  assert.equal(resposta.status, 200, JSON.stringify(resposta.dados));
  assert.equal(resposta.dados.dados.farmacias.total, 1);
  assert.equal(resposta.dados.dados.farmacias.activas, 1);
  assert.equal(resposta.dados.dados.farmacias.suspensas, 0);
  assert.equal(resposta.dados.dados.receita_efectiva.valor_centavos, null);
  assert.equal(resposta.dados.dados.receita_efectiva.estado, "indisponivel");
  assert.ok(Array.isArray(resposta.dados.dados.servicos));
});

test("detalhe da farmácia não expõe dados clínicos, fiscais ou operacionais", async () => {
  const lista = await pedir("GET", "/api/admin/farmacias", { token: contexto.adminToken });
  assert.equal(lista.status, 200);
  assert.equal(lista.dados.dados.length, 1);
  const farmacia = lista.dados.dados[0];
  assert.equal(farmacia.nome, "Farmácia Portal");
  const detalhe = await pedir("GET", `/api/admin/farmacias/${farmacia.id}`, { token: contexto.adminToken });
  assert.equal(detalhe.status, 200);
  const texto = JSON.stringify(detalhe.dados);
  assert.equal(texto.includes("receitas"), false);
  assert.equal(texto.includes("vendas"), false);
  assert.equal(texto.includes("fatura"), false);
  assert.equal(texto.includes("stock"), false);
  assert.equal(detalhe.dados.dados.agregados.utilizadores, 1);
});

test("gestão de planos, subscrições e licenças funciona e audita", async () => {
  const plano = await pedir("POST", "/api/admin/planos", {
    token: contexto.adminToken,
    corpo: { codigo: "PORTAL", nome: "Plano Portal", precoCentavos: 250000, periodicidade: "mensal" },
  });
  assert.equal(plano.status, 201, JSON.stringify(plano.dados));
  const planoId = plano.dados.dados.id;

  const subscricao = await pedir("POST", "/api/admin/subscricoes", {
    token: contexto.adminToken,
    corpo: {
      empresaId: contexto.farmacia.empresa.id,
      planoId,
      inicio: new Date().toISOString().slice(0, 10),
      estado: "activa",
    },
  });
  assert.equal(subscricao.status, 201, JSON.stringify(subscricao.dados));
  assert.equal(subscricao.dados.dados.estado, "activa");

  const licenca = await pedir("POST", "/api/admin/licencas", {
    token: contexto.adminToken,
    corpo: { empresaId: contexto.farmacia.empresa.id },
  });
  assert.equal(licenca.status, 201, JSON.stringify(licenca.dados));
  assert.match(licenca.dados.dados.chave, /^TF-[A-F0-9]{10}-[A-F0-9]{10}$/);
  contexto.licencaId = licenca.dados.dados.id;

  const lista = await pedir("GET", "/api/admin/licencas", { token: contexto.adminToken });
  assert.equal(lista.status, 200);
  assert.equal(lista.dados.dados.length, 1);
});

test("suspensão bloqueia o login da farmácia e a reactivação repõe", async () => {
  const suspender = await pedir("PATCH", `/api/admin/farmacias/${contexto.farmacia.empresa.id}/suspender`, {
    token: contexto.adminToken,
    corpo: { motivo: "Teste de suspensão administrativa" },
  });
  assert.equal(suspender.status, 200);

  const login = await pedir("POST", "/api/auth/login", {
    corpo: { email: "gestor@portal.ao", palavraPasse: "LUGAFARMA2026" },
  });
  assert.equal(login.status, 403);

  const reativar = await pedir("PATCH", `/api/admin/farmacias/${contexto.farmacia.empresa.id}/reativar`, {
    token: contexto.adminToken,
    corpo: {},
  });
  assert.equal(reativar.status, 200);

  const auditoria = await pedir("GET", "/api/admin/auditoria?acao=admin.farmacia", { token: contexto.adminToken });
  assert.equal(auditoria.status, 200);
  assert.ok(auditoria.dados.dados.some((evento) => evento.acao === "admin.farmacia.suspender"));
});

test("suporte regista resposta da administração sem expor dados de farmácia", async () => {
  const ticketId = novoId();
  run(
    `INSERT INTO tickets_suporte
       (id, empresa_id, numero, categoria, assunto, descricao, prioridade, estado, criado_em)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [ticketId, contexto.farmacia.empresa.id, "SUP-0001", "acesso", "Pedido de apoio", "Preciso de ajuda com o acesso.", "media", "aberto", agoraISO()],
  );
  const resposta = await pedir("POST", `/api/admin/tickets/${ticketId}/respostas`, {
    token: contexto.adminToken,
    corpo: { mensagem: "Pedido recebido. Vamos verificar." },
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
  const detalhe = await pedir("GET", `/api/admin/tickets/${ticketId}`, { token: contexto.adminToken });
  assert.equal(detalhe.status, 200);
  assert.equal(detalhe.dados.dados.respostas.length, 1);
  assert.equal(detalhe.dados.dados.respostas[0].utilizador_nome, "Administrador FS");
});

test("MFA TOTP protege o login seguinte", async () => {
  const iniciar = await pedir("POST", "/api/admin/seguranca/mfa/iniciar", {
    token: contexto.adminToken,
    corpo: {},
  });
  assert.equal(iniciar.status, 200, JSON.stringify(iniciar.dados));
  const segredo = iniciar.dados.dados.segredo;
  const confirmar = await pedir("POST", "/api/admin/seguranca/mfa/confirmar", {
    token: contexto.adminToken,
    corpo: { codigo: codigoTotp(segredo) },
  });
  assert.equal(confirmar.status, 200, JSON.stringify(confirmar.dados));

  const semCodigo = await pedir("POST", "/api/auth/login", {
    corpo: { email: "admin@fstrading.ao", palavraPasse: "FS-LUGAFARMA-2026", ambito: "plataforma" },
  });
  assert.equal(semCodigo.status, 401);
  assert.equal(semCodigo.dados.detalhes.codigo, "MFA_NECESSARIO");

  const comCodigo = await pedir("POST", "/api/auth/login", {
    corpo: {
      email: "admin@fstrading.ao",
      palavraPasse: "FS-LUGAFARMA-2026",
      ambito: "plataforma",
      codigoMfa: codigoTotp(segredo),
    },
  });
  assert.equal(comCodigo.status, 200, JSON.stringify(comCodigo.dados));
  assert.equal(comCodigo.dados.ambito, "plataforma");
});

test("acesso excepcional é limitado, auditado e revogável", async () => {
  const hoje = new Date().toISOString().slice(0, 10);
  const concessao = await pedir("POST", "/api/admin/acessos-excepcionais", {
    token: contexto.adminToken,
    corpo: { empresaId: contexto.farmacia.empresa.id, motivo: "Apoio técnico autorizado", fim: hoje },
  });
  assert.equal(concessao.status, 201, JSON.stringify(concessao.dados));
  const id = concessao.dados.dados.id;
  const seguranca = await pedir("GET", "/api/admin/seguranca", { token: contexto.adminToken });
  assert.equal(seguranca.status, 200);
  assert.ok(seguranca.dados.dados.acessos.some((acesso) => acesso.id === id));
  const revogar = await pedir("PATCH", `/api/admin/acessos-excepcionais/${id}/revogar`, {
    token: contexto.adminToken,
    corpo: {},
  });
  assert.equal(revogar.status, 200);
  assert.equal(get(`SELECT revogado FROM acessos_excepcionais WHERE id = ?`, [id]).revogado, 1);
});

test("exportação de relatório não contém dados clínicos", async () => {
  const resposta = await fetch(`${base}/api/admin/relatorios/export`, {
    headers: { Authorization: `Bearer ${contexto.adminToken}` },
  });
  assert.equal(resposta.status, 200);
  assert.match(resposta.headers.get("content-type") ?? "", /text\/csv/);
  const texto = await resposta.text();
  assert.match(texto, /Farmácias registadas/);
  assert.equal(texto.includes("Paracetamol"), false);
  assert.equal(texto.includes("receita"), false);
});
