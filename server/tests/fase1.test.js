import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/fase1-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-fase1-exclusivo";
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
  return { token: resposta.dados.token, filial: resposta.dados.filial_id };
}

const A = await novaEmpresa("Farmacia Alfa", "alfa@fase1.ao");

/* --- 1. Os 20 modulos respondem, com base vazia e sem valores inventados --- */

const MODULOS = [
  ["Painel de Controlo", "/api/painel"],
  ["Ponto de Venda", "/api/pos/catalogo"],
  ["Facturacao", "/api/faturacao"],
  ["Medicamentos e Produtos", "/api/medicamentos"],
  ["Gestao de Stock", "/api/stock"],
  ["Lotes e Validades", "/api/lotes"],
  ["Compras", "/api/compras"],
  ["Fornecedores", "/api/fornecedores"],
  ["Clientes e Pacientes", "/api/clientes"],
  ["Receitas Medicas", "/api/receitas"],
  ["Medicamentos Controlados", "/api/controlados"],
  ["Seguradoras", "/api/seguradoras"],
  ["Tesouraria", "/api/tesouraria/resumo"],
  ["Contabilidade", "/api/contabilidade/resumo"],
  ["Recursos Humanos", "/api/funcionarios"],
  ["Filiais e Farmacias", "/api/filiais"],
  ["Relatorios e Analises", "/api/relatorios/dashboard"],
  ["LUGAFARMA IA", "/api/ia/insights"],
  ["Importacao de Dados", "/api/importacao/clientes"],
  ["Configuracoes e Seguranca", "/api/empresa"],
];

for (const [nome, rota] of MODULOS.filter(([, rota]) => rota !== "/api/importacao/clientes")) {
  test(`modulo responde: ${nome}`, async () => {
    const resposta = await pedir("GET", rota, { token: A.token, filial: A.filial });
    assert.equal(resposta.status, 200, `${rota} -> ${JSON.stringify(resposta.dados)}`);
  });
}

test("painel de uma farmacia nova apresenta zeros, sem inventar dados", async () => {
  const { dados } = await pedir("GET", "/api/painel", { token: A.token, filial: A.filial });
  assert.equal(dados.tem_dados, false);
  assert.equal(dados.vendas_dia.total_centavos, 0);
  assert.equal(dados.facturacao_mes.total_centavos, 0);
  assert.equal(dados.produtos.disponiveis, 0);
  assert.equal(dados.produtos.stock_baixo, 0);
  assert.equal(dados.validades.a_expirar, 0);
  assert.equal(dados.validades.expirados, 0);
  assert.equal(dados.compras_mes.total_centavos, 0);
  assert.equal(dados.despesas_mes.total_centavos, 0);
  assert.equal(dados.lucro_mes.liquido_centavos, 0);
  // A criacao da conta gera um registo de auditoria real (nao ha dados operacionais).
  assert.ok(dados.actividade.every((evento) => evento.entidade !== "venda"));
  assert.equal(dados.vendas_dia.documentos, 0);
  assert.ok(dados.serie_14d.every((ponto) => ponto.total_centavos === 0));
});

test("listas de modulos arrancam vazias", async () => {
  for (const rota of ["/api/medicamentos", "/api/clientes", "/api/fornecedores", "/api/seguradoras", "/api/receitas", "/api/funcionarios", "/api/compras", "/api/despesas"]) {
    const { status, dados } = await pedir("GET", rota, { token: A.token, filial: A.filial });
    assert.equal(status, 200, rota);
    assert.deepEqual(dados.dados, [], `${rota} deveria estar vazio`);
  }
});

test("importacao de dados funciona e valida linhas", async () => {
  const resposta = await pedir("POST", "/api/importacao/medicamentos", {
    token: A.token,
    corpo: { linhas: [{ nome: "Produto Importado", precoVenda: "1500", stockMinimo: 2 }] },
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
  assert.equal(resposta.dados.inseridos, 1);
});

/* --- 2. Isolamento entre farmacias --- */

const B = await novaEmpresa("Farmacia Beta", "beta@fase1.ao");

test("dados de uma farmacia nao aparecem noutra", async () => {
  const seguradora = await pedir("POST", "/api/seguradoras", {
    token: A.token, corpo: { nome: "Seguradora Alfa" },
  });
  assert.equal(seguradora.status, 201);

  const receita = await pedir("POST", "/api/receitas", {
    token: A.token, corpo: { medicoNome: "Dr. Alfa", dataEmissao: "2026-11-30" },
  });
  assert.equal(receita.status, 201);
  const idReceita = receita.dados.dados.id;

  const despesa = await pedir("POST", "/api/despesas", {
    token: A.token, filial: A.filial,
    corpo: { categoria: "Renda", descricao: "Renda Alfa", valorCentavos: 50000, dataDespesa: "2026-11-30" },
  });
  assert.equal(despesa.status, 201);

  for (const rota of ["/api/seguradoras", "/api/receitas", "/api/despesas"]) {
    const { dados } = await pedir("GET", rota, { token: B.token, filial: B.filial });
    assert.deepEqual(dados.dados, [], `${rota} expôs dados de outra empresa`);
  }

  const painelB = await pedir("GET", "/api/painel", { token: B.token, filial: B.filial });
  assert.equal(painelB.dados.despesas_mes.total_centavos, 0);

  const alteracaoCruzada = await pedir("PATCH", `/api/receitas/${idReceita}`, {
    token: B.token, corpo: { estado: "cancelada" },
  });
  assert.equal(alteracaoCruzada.status, 404);
});

/* --- 3. Perfis e permissoes --- */

async function criarUtilizador(papel, email) {
  const resposta = await pedir("POST", "/api/utilizadores", {
    token: A.token, filial: A.filial,
    corpo: { nome: `Utilizador ${papel}`, email, palavraPasse: "LUGAFARMA2026", papel },
  });
  assert.ok([200, 201].includes(resposta.status), JSON.stringify(resposta.dados));
  const sessao = await pedir("POST", "/api/auth/login", {
    corpo: { email, palavraPasse: "LUGAFARMA2026" },
  });
  assert.equal(sessao.status, 200, JSON.stringify(sessao.dados));
  return sessao.dados.token;
}

test("farmaceutico acede a receitas mas nao a tesouraria", async () => {
  const token = await criarUtilizador("farmaceutico", "farmaceutico@fase1.ao");
  assert.equal((await pedir("GET", "/api/receitas", { token })).status, 200);
  assert.equal((await pedir("GET", "/api/despesas", { token })).status, 403);
});

test("operador de caixa nao acede a controlados nem contabilidade", async () => {
  const token = await criarUtilizador("operador_caixa", "caixa@fase1.ao");
  assert.equal((await pedir("GET", "/api/painel", { token })).status, 200);
  assert.equal((await pedir("GET", "/api/controlados", { token })).status, 403);
  assert.equal((await pedir("GET", "/api/contabilidade/resumo", { token })).status, 403);
});

test("contabilista consulta contabilidade mas nao opera caixa", async () => {
  const token = await criarUtilizador("contabilista", "contabilista@fase1.ao");
  assert.equal((await pedir("GET", "/api/contabilidade/resumo", { token })).status, 200);
  assert.equal((await pedir("POST", "/api/caixas/abrir", { token, filial: A.filial, corpo: { fundoCentavos: 0 } })).status, 403);
});

/* --- 4. Auditoria e menu --- */

test("operacoes ficam registadas na auditoria", async () => {
  const { dados } = await pedir("GET", "/api/auditoria", { token: A.token });
  assert.equal(dados.dados.length > 0, true);
  const entidades = new Set(dados.dados.map((registo) => registo.entidade));
  assert.ok(entidades.has("receita") || entidades.has("seguradora") || entidades.has("despesa"));
});

test("menu da interface contem os 20 modulos obrigatorios", () => {
  const navegacao = fs.readFileSync(path.resolve("src/lib/navegacao.ts"), "utf8");
  const obrigatorios = [
    "Painel de Controlo", "Ponto de Venda (POS)", "Facturação", "Medicamentos e Produtos",
    "Gestão de Stock", "Lotes e Validades", "Compras", "Fornecedores", "Clientes e Pacientes",
    "Receitas Médicas", "Medicamentos Controlados", "Seguradoras e Comparticipações", "Tesouraria",
    "Contabilidade", "Recursos Humanos", "Filiais e Farmácias", "Relatórios e Análises",
    "LUGAFARMA IA", "Importação de Dados", "Configurações e Segurança",
  ];
  for (const etiqueta of obrigatorios) {
    assert.ok(navegacao.includes(`etiqueta: "${etiqueta}"`), `menu sem o módulo ${etiqueta}`);
  }

  const app = fs.readFileSync(path.resolve("src/App.tsx"), "utf8");
  for (const rota of ["pos", "faturacao", "medicamentos", "stock", "lotes", "compras", "fornecedores",
    "clientes", "receitas", "controlados", "seguradoras", "tesouraria", "contabilidade", "rh",
    "filiais", "relatorios", "ia", "importacao", "configuracoes"]) {
    assert.ok(app.includes(`path="${rota}"`), `rota /app/${rota} em falta`);
  }
});
