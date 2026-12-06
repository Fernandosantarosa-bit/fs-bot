import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/teste-dispensa-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-de-teste-dispensa";
process.env.NODE_ENV = "test";

const { app } = await import("../index.js");
const { get, run } = await import("../db.js");

const servidor = app.listen(0, "127.0.0.1");
await once(servidor, "listening");
const base = `http://127.0.0.1:${servidor.address().port}`;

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

const seq = { n: 0 };
const codigo = () => `7894${String(++seq.n).padStart(8, "0")}`;

async function novaFarmacia(nome, email) {
  const resposta = await pedir("POST", "/api/auth/registo", {
    corpo: { empresaNome: nome, nome: `Gestor ${nome}`, email, palavraPasse: "LUGAFARMA2026" },
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
  const membro = get(
    `SELECT m.empresa_id, m.utilizador_id FROM membros_empresa m
       JOIN utilizadores u ON u.id = m.utilizador_id WHERE u.email = ?`,
    [email],
  );
  return { token: resposta.dados.token, filial: resposta.dados.filial_id, empresa: membro.empresa_id };
}

function darStock(empresaId, filialId, medicamentoId, quantidade) {
  const loteId = `lote-disp-${medicamentoId}`;
  run(
    `INSERT INTO lotes (id, empresa_id, medicamento_id, numero_lote, data_validade, quantidade_recebida)
     VALUES (?,?,?,?,?,?)`,
    [loteId, empresaId, medicamentoId, `L-${medicamentoId.slice(0, 6)}`, "2030-12-31", quantidade],
  );
  run(
    `INSERT INTO movimentos_stock (empresa_id, filial_id, medicamento_id, lote_id, tipo, quantidade, motivo)
     VALUES (?,?,?,?, 'entrada', ?, 'Carga inicial de teste')`,
    [empresaId, filialId, medicamentoId, loteId, quantidade],
  );
}

const A = await novaFarmacia("Farmacia Dispensa A", "dispensa-a@teste.ao");
let comReceitaId;
let semReceitaId;
let pendenteId;

test("cadastro sem classificação fica pendente e não presume dispensa sem receita", async () => {
  const criado = await pedir("POST", "/api/medicamentos", {
    token: A.token,
    corpo: { nome: "Produto sem classificação", codigoBarras: codigo(), precoCompraCentavos: 100000, percentagemLucro: 20 },
  });
  assert.equal(criado.status, 201, JSON.stringify(criado.dados));
  pendenteId = criado.dados.dados.id;
  assert.equal(criado.dados.dados.requer_receita, 0);
  assert.equal(criado.dados.dados.dispensa_classificada, 0);

  const historico = await pedir("GET", `/api/medicamentos/${pendenteId}/dispensa/historico`, { token: A.token });
  assert.equal(historico.status, 200);
  assert.equal(historico.dados.dados.length, 0, "sem classificação validada não há histórico");
});

test("cadastro exige e grava o tipo de dispensa escolhido", async () => {
  const exige = await pedir("POST", "/api/medicamentos", {
    token: A.token,
    corpo: {
      nome: "Amoxicilina 500 mg", codigoBarras: codigo(),
      precoCompraCentavos: 100000, percentagemLucro: 30, requerReceita: true,
    },
  });
  assert.equal(exige.status, 201, JSON.stringify(exige.dados));
  comReceitaId = exige.dados.dados.id;
  assert.equal(exige.dados.dados.requer_receita, 1);
  assert.equal(exige.dados.dados.dispensa_classificada, 1);

  const sem = await pedir("POST", "/api/medicamentos", {
    token: A.token,
    corpo: {
      nome: "Paracetamol 500 mg", codigoBarras: codigo(),
      precoCompraCentavos: 100000, percentagemLucro: 30, requerReceita: false,
    },
  });
  assert.equal(sem.status, 201, JSON.stringify(sem.dados));
  semReceitaId = sem.dados.dados.id;
  assert.equal(sem.dados.dados.requer_receita, 0);
  assert.equal(sem.dados.dados.dispensa_classificada, 1);

  const historico = await pedir("GET", `/api/medicamentos/${semReceitaId}/dispensa/historico`, { token: A.token });
  assert.equal(historico.dados.dados.length, 1);
  assert.equal(historico.dados.dados[0].classificacao_anterior, null);
  assert.equal(historico.dados.dados[0].classificacao_nova, 0);
  assert.ok(historico.dados.dados[0].alterado_por);
});

test("correção da classificação fica registada no histórico", async () => {
  const corrigido = await pedir("PATCH", `/api/medicamentos/${semReceitaId}`, {
    token: A.token,
    corpo: { requerReceita: true, motivoClassificacao: "Revisão da lista legal" },
  });
  assert.equal(corrigido.status, 200, JSON.stringify(corrigido.dados));
  assert.equal(corrigido.dados.dados.requer_receita, 1);

  const historico = await pedir("GET", `/api/medicamentos/${semReceitaId}/dispensa/historico`, { token: A.token });
  assert.equal(historico.dados.dados.length, 2);
  assert.equal(historico.dados.dados[0].classificacao_anterior, 0);
  assert.equal(historico.dados.dados[0].classificacao_nova, 1);
  assert.match(String(historico.dados.dados[0].motivo), /Revisão da lista legal/);

  /* Repor "sem receita" para o teste de venda. */
  const reposto = await pedir("PATCH", `/api/medicamentos/${semReceitaId}`, {
    token: A.token, corpo: { requerReceita: false },
  });
  assert.equal(reposto.status, 200);
});

test("editar outros campos não altera a classificação validada", async () => {
  const editado = await pedir("PATCH", `/api/medicamentos/${semReceitaId}`, {
    token: A.token, corpo: { nome: "Paracetamol 500 mg (nova embalagem)" },
  });
  assert.equal(editado.status, 200, JSON.stringify(editado.dados));
  assert.equal(editado.dados.dados.requer_receita, 0);
  assert.equal(editado.dados.dados.dispensa_classificada, 1);

  const pendente = await pedir("PATCH", `/api/medicamentos/${pendenteId}`, {
    token: A.token, corpo: { nome: "Produto sem classificação (editado)" },
  });
  assert.equal(pendente.dados.dados.dispensa_classificada, 0, "editar não valida a classificação");
});

test("venda bloqueia medicamento com receita e não aceita a classificação do cliente", async () => {
  darStock(A.empresa, A.filial, comReceitaId, 20);
  darStock(A.empresa, A.filial, semReceitaId, 20);

  const bloqueada = await pedir("POST", "/api/vendas", {
    token: A.token,
    filial: A.filial,
    corpo: {
      filialId: A.filial,
      itens: [{ medicamentoId: comReceitaId, quantidade: 1, requerReceita: false, dispensaClassificada: 0 }],
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 130000 }],
      operacaoId: `op-disp-${Date.now()}`,
    },
  });
  assert.equal(bloqueada.status, 409, JSON.stringify(bloqueada.dados));
  assert.equal(bloqueada.dados.detalhes.codigo, "RECEITA_OBRIGATORIA");

  const guardado = get(`SELECT requer_receita, dispensa_classificada FROM medicamentos WHERE id = ?`, [comReceitaId]);
  assert.equal(guardado.requer_receita, 1, "a venda não pode alterar a classificação");
  assert.equal(guardado.dispensa_classificada, 1);

  const permitida = await pedir("POST", "/api/vendas", {
    token: A.token,
    filial: A.filial,
    corpo: {
      filialId: A.filial,
      itens: [{ medicamentoId: semReceitaId, quantidade: 2 }],
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 260000 }],
      operacaoId: `op-disp-livre-${Date.now()}`,
    },
  });
  assert.equal(permitida.status, 201, JSON.stringify(permitida.dados));
  assert.equal(permitida.dados.dados.itens[0].quantidade, 2);
});

test("o catálogo do POS expõe a classificação de dispensa", async () => {
  const catalogo = await pedir("GET", "/api/pos/catalogo?q=Paracetamol", { token: A.token, filial: A.filial });
  assert.equal(catalogo.status, 200, JSON.stringify(catalogo.dados));
  const linha = catalogo.dados.dados.find((item) => item.id === semReceitaId);
  assert.ok(linha);
  assert.equal(Number(linha.requer_receita), 0);
  assert.equal(Number(linha.dispensa_classificada), 1);
});

test("apenas utilizadores autorizados corrigem a classificação", async () => {
  const criado = await pedir("POST", "/api/utilizadores", {
    token: A.token,
    corpo: {
      nome: "Operador Caixa Dispensa", email: "dispensa-caixa@teste.ao",
      papel: "operador_caixa", palavraPasse: "LUGAFARMA2026",
    },
  });
  assert.equal(criado.status, 201, JSON.stringify(criado.dados));
  const login = await pedir("POST", "/api/auth/login", {
    corpo: { email: "dispensa-caixa@teste.ao", palavraPasse: "LUGAFARMA2026" },
  });
  assert.equal(login.status, 200, JSON.stringify(login.dados));

  const proibido = await pedir("PATCH", `/api/medicamentos/${semReceitaId}`, {
    token: login.dados.token, corpo: { requerReceita: true },
  });
  assert.equal(proibido.status, 403, JSON.stringify(proibido.dados));

  const leitura = await pedir("GET", `/api/medicamentos/${semReceitaId}/dispensa/historico`, {
    token: login.dados.token,
  });
  assert.equal(leitura.status, 200, "consulta permitida a quem tem medicamentos:ler");
});

test("isolamento entre farmácias no histórico de dispensa", async () => {
  const B = await novaFarmacia("Farmacia Dispensa B", "dispensa-b@teste.ao");

  const historico = await pedir("GET", `/api/medicamentos/${semReceitaId}/dispensa/historico`, { token: B.token });
  assert.equal(historico.status, 404, JSON.stringify(historico.dados));

  const intrusao = await pedir("PATCH", `/api/medicamentos/${semReceitaId}`, {
    token: B.token, corpo: { requerReceita: true },
  });
  assert.equal(intrusao.status, 404, JSON.stringify(intrusao.dados));

  const catalogoB = await pedir("GET", "/api/medicamentos", { token: B.token });
  assert.equal(catalogoB.status, 200);
  assert.ok(!catalogoB.dados.dados.some((m) => m.id === semReceitaId));
});
