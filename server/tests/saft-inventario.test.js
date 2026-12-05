import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/saft-inventario-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-saft-inventario-exclusivo";
process.env.NODE_ENV = "test";

const { app } = await import("../index.js");
const { run, novoId, get } = await import("../db.js");

const servidor = app.listen(0, "127.0.0.1");
await once(servidor, "listening");
const base = `http://127.0.0.1:${servidor.address().port}`;
const hoje = new Date().toISOString().slice(0, 10);

test.after(() => {
  servidor.close();
  for (const sufixo of ["", "-wal", "-shm"]) {
    if (fs.existsSync(ficheiroTeste + sufixo)) fs.rmSync(ficheiroTeste + sufixo);
  }
});

async function pedir(metodo, rota, { token, corpo, filial } = {}) {
  const resposta = await fetch(`${base}${rota}`, {
    method: metodo,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(filial ? { "x-filial-id": filial } : {}),
    },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  const texto = await resposta.text();
  let dados = null;
  try { dados = texto ? JSON.parse(texto) : null; } catch { dados = texto; }
  return { status: resposta.status, dados };
}

async function novaEmpresa(nome, email) {
  const resposta = await pedir("POST", "/api/auth/registo", {
    corpo: { empresaNome: nome, nome: `Gestor ${nome}`, email, palavraPasse: "LUGAFARMA2026" },
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
  return {
    token: resposta.dados.token,
    filial: resposta.dados.filial_id,
    empresaId: resposta.dados.empresa.id,
  };
}

const A = await novaEmpresa("Farmacia Inventario", "inventario@teste.ao");
let produtoId;
let loteId;

test("produto com código interno e stock real", async () => {
  const produto = await pedir("POST", "/api/medicamentos", {
    token: A.token,
    corpo: {
      nome: "Paracetamol 500mg",
      codigoInterno: "MED-INV-001",
      codigoBarras: "7890000000999",
      unidade: "CX",
      precoCompraCentavos: 1000,
      precoVendaCentavos: 1500,
      stockMinimo: 2,
      stockMaximo: 50,
    },
  });
  assert.equal(produto.status, 201, JSON.stringify(produto.dados));
  produtoId = produto.dados.dados.id;
  assert.equal(produto.dados.dados.stock_maximo, 50);

  let armazem = get(`SELECT id FROM armazens WHERE empresa_id = ? LIMIT 1`, [A.empresaId]);
  if (!armazem) {
    armazem = { id: novoId() };
    run(
      `INSERT INTO armazens (id, empresa_id, filial_id, nome, codigo, tipo)
       VALUES (?,?,?,'Armazem principal','PRINCIPAL','principal')`,
      [armazem.id, A.empresaId, A.filial],
    );
  }
  let local = get(
    `SELECT id FROM locais_stock WHERE empresa_id = ? AND armazem_id = ? LIMIT 1`,
    [A.empresaId, armazem.id],
  );
  if (!local) {
    local = { id: novoId() };
    run(
      `INSERT INTO locais_stock (id, empresa_id, filial_id, nome, tipo, armazem_id, codigo)
       VALUES (?,?,?,'Armazem principal','armazem',?,'PRINCIPAL')`,
      [local.id, A.empresaId, A.filial, armazem.id],
    );
  }
  loteId = novoId();
  run(
    `INSERT INTO lotes
       (id, empresa_id, medicamento_id, numero_lote, data_validade, data_entrada,
        preco_compra_centavos, quantidade_recebida, armazem_id, local_stock_id)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [loteId, A.empresaId, produtoId, "LOTE-INV-1", "2027-12-31", hoje, 1000, 2, armazem.id, local.id],
  );
  run(
    `INSERT INTO movimentos_stock
       (id, empresa_id, filial_id, medicamento_id, lote_id, local_stock_id, armazem_id,
        tipo, quantidade, referencia_tipo)
     VALUES (?,?,?,?,?,?,?,'entrada',2,'inventario_teste')`,
    [novoId(), A.empresaId, A.filial, produtoId, loteId, local.id, armazem.id],
  );
});

test("inventário exige cadastro fiscal e devolve valores reais", async () => {
  const semCadastro = await pedir("POST", "/api/fiscal/saft/inventario/validar", {
    token: A.token, corpo: { dataReferencia: hoje },
  });
  assert.equal(semCadastro.status, 200);
  assert.equal(semCadastro.dados.dados.ok, false);
  assert.match(semCadastro.dados.dados.erros.join(" "), /Cadastro fiscal/i);

  const contribuinte = await pedir("PUT", "/api/fiscal/contribuinte", {
    token: A.token,
    corpo: {
      denominacaoSocial: "Farmacia Inventario Lda",
      nif: "5000000002",
      sedeFiscal: "Luanda, Ingombota",
      regimeIva: "Regime geral",
    },
  });
  assert.equal(contribuinte.status, 200, JSON.stringify(contribuinte.dados));

  const validacao = await pedir("POST", "/api/fiscal/saft/inventario/validar", {
    token: A.token, corpo: { dataReferencia: hoje },
  });
  assert.equal(validacao.status, 200, JSON.stringify(validacao.dados));
  const dados = validacao.dados.dados;
  assert.equal(dados.ok, true);
  assert.equal(dados.totalProdutos, 1);
  assert.equal(dados.totalUnidades, 2);
  assert.equal(dados.totalValorCentavos, 2000);
  assert.equal(dados.linhas[0].codigo, "MED-INV-001");
  assert.equal(dados.linhas[0].unidade, "CX");
  assert.match(dados.aviso, /não constitui certificação/i);
});

test("exportação SAF-T de inventário gera XML, registra histórico e audita", async () => {
  const gerado = await pedir("POST", "/api/fiscal/saft/inventario/gerar", {
    token: A.token, corpo: { dataReferencia: hoje },
  });
  assert.equal(gerado.status, 201, JSON.stringify(gerado.dados));
  const dados = gerado.dados.dados;
  assert.equal(dados.tipo, "I");
  assert.equal(dados.ficheiroNome, `SAFT-I-${hoje}.xml`);
  assert.equal(dados.totalProdutos, 1);
  assert.equal(dados.totalValorCentavos, 2000);
  assert.match(dados.xml, /<InventoryQuantity>2\.000<\/InventoryQuantity>/);
  assert.match(dados.xml, /<InventoryValue>20\.00<\/InventoryValue>/);
  assert.match(dados.xml, /<InventoryValuationMethod>CMP<\/InventoryValuationMethod>/);

  const lista = await pedir("GET", "/api/fiscal/saft/exportacoes?tipo=I", { token: A.token });
  assert.equal(lista.status, 200);
  assert.equal(lista.dados.dados.length, 1);
  assert.equal(lista.dados.dados[0].total_valor, 2000);
  assert.equal(lista.dados.dados[0].ficheiro_nome, `SAFT-I-${hoje}.xml`);

  const auditoria = await pedir("GET", "/api/auditoria", { token: A.token });
  assert.equal(auditoria.status, 200);
  assert.ok(
    auditoria.dados.dados.some((evento) => evento.acao === "fiscal.saft.inventario.gerar"),
    "ação de geração não registada na auditoria",
  );
});

test("isolamento: outra farmácia não vê a exportação e o futuro é recusado", async () => {
  const B = await novaEmpresa("Farmacia Beta Inventario", "beta-inventario@teste.ao");
  const lista = await pedir("GET", "/api/fiscal/saft/exportacoes?tipo=I", { token: A.token });
  const exportacaoId = lista.dados.dados[0].id;
  const espiar = await pedir("GET", `/api/fiscal/saft/exportacao/${exportacaoId}`, { token: B.token });
  assert.equal(espiar.status, 404);

  const futuro = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const recusado = await pedir("POST", "/api/fiscal/saft/inventario/validar", {
    token: A.token, corpo: { dataReferencia: futuro },
  });
  assert.equal(recusado.status, 400);
  assert.match(recusado.dados.erro, /futuro/i);
});
