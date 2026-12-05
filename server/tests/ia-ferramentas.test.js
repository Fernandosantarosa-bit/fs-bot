import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import jwt from "jsonwebtoken";

const ficheiroTeste = path.resolve(process.cwd(), `data/iaferr-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-iaferr-exclusivo";
process.env.FARMGEST_MFA_KEY = "chave-mfa-iaferr-exclusiva";
process.env.NODE_ENV = "test";
delete process.env.OPENAI_API_KEY;

const { app } = await import("../index.js");
const { run, get, all } = await import("../db.js");
const { executarFerramenta } = await import("../routes/ia.js");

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

test("regista farmácia e cria dados de stock", async () => {
  const r = await pedir("POST", "/api/auth/registo", { corpo: { empresaNome: "Farm IA Ferr", nome: "Gestor", email: "g@iaferr.ao", palavraPasse: "LUGAFARMA2026" } });
  assert.equal(r.status, 201);
  const l = await pedir("POST", "/api/auth/login", { corpo: { email: "g@iaferr.ao", palavraPasse: "LUGAFARMA2026" } });
  assert.equal(l.status, 200);
  const token = l.dados.token;
  const decoded = jwt.verify(token, process.env.FARMGEST_JWT_SECRET);
  ctx.empresaId = decoded.empresaId;
  const filial = get("SELECT id FROM filiais WHERE empresa_id = ?", [ctx.empresaId]);
  ctx.filialId = filial.id;

  // medicamento
  run("INSERT INTO medicamentos (id, empresa_id, nome, ativo) VALUES (?,?,?,1)", ["med-1", ctx.empresaId, "Paracetamol 500mg"]);
  // lote válido
  run("INSERT INTO lotes (id, empresa_id, medicamento_id, numero_lote, data_validade, bloqueado) VALUES (?,?,?,?,?,0)", ["lote-1", ctx.empresaId, "med-1", "L1", "2099-12-31"]);
  // movimento de entrada
  run("INSERT INTO movimentos_stock (id, empresa_id, filial_id, medicamento_id, lote_id, tipo, quantidade) VALUES (?,?,?,?,?,?,?)", ["mov-1", ctx.empresaId, ctx.filialId, "med-1", "lote-1", "entrada", 42]);
});

test("consultar_stock devolve stock correcto (ordem de parâmetros)", () => {
  const res = executarFerramenta("consultar_stock", { termo: "Paracetamol" }, { empresaId: ctx.empresaId, filialId: ctx.filialId, permissoes: ["stock:ler"] });
  assert.ok(!res.erro, res.erro);
  assert.equal(res.resultados.length, 1);
  assert.equal(res.resultados[0].nome, "Paracetamol 500mg");
  assert.equal(res.resultados[0].stock, 42);
});

test("consultar_stock sem permissão devolve erro", () => {
  const res = executarFerramenta("consultar_stock", {}, { empresaId: ctx.empresaId, filialId: ctx.filialId, permissoes: [] });
  assert.ok(res.erro);
});

test("consultar_stock sem termo lista todos", () => {
  const res = executarFerramenta("consultar_stock", {}, { empresaId: ctx.empresaId, filialId: ctx.filialId, permissoes: ["stock:ler"] });
  assert.ok(!res.erro, res.erro);
  assert.equal(res.resultados.length, 1);
});
