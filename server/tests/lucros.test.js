import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/teste-lucros-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-de-teste-lucros";
process.env.NODE_ENV = "test";

const { app } = await import("../index.js");
const { all, get, run } = await import("../db.js");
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

const ctx = { lotes: {} };
let sequencia = 0;
const hoje = new Date().toISOString().slice(0, 10);
const deslocar = (dias) => {
  const data = new Date();
  data.setUTCDate(data.getUTCDate() + dias);
  return data.toISOString().slice(0, 10);
};
const desde = deslocar(-2);
const ate = deslocar(2);

function criarLote(medicamentoId, numeroLote, quantidade, custoCentavos, validade) {
  const loteId = crypto.randomUUID().replace(/-/g, "");
  run(
    `INSERT INTO lotes (id, empresa_id, medicamento_id, numero_lote, data_validade, preco_compra_centavos)
     VALUES (?,?,?,?,?,?)`,
    [loteId, ctx.empresa, medicamentoId, numeroLote, validade, custoCentavos],
  );
  run(
    `INSERT INTO movimentos_stock (empresa_id, filial_id, medicamento_id, lote_id, tipo, quantidade, motivo)
     VALUES (?,?,?,?, 'entrada', ?, 'Carga inicial de teste')`,
    [ctx.empresa, ctx.filial, medicamentoId, loteId, quantidade],
  );
  return loteId;
}

async function criarMedicamento(nome, precoVendaCentavos, extra = {}) {
  const resposta = await pedir("POST", "/api/medicamentos", {
    token: ctx.token,
    corpo: {
      nome, categoriaId: ctx.categoria, precoCompraCentavos: 1000,
      precoVendaCentavos, codigoBarras: `90000000${String(++sequencia).padStart(4, "0")}`, ...extra,
    },
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
  return resposta.dados.dados.id;
}

async function criarVenda(itens, descontoCentavos = 0) {
  const resposta = await pedir("POST", "/api/vendas", {
    token: ctx.token,
    corpo: {
      operacaoId: `lucros-${Date.now()}-${++sequencia}`,
      itens,
      descontoCentavos,
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 500000 }],
    },
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
  return resposta.dados.dados;
}

test("prepara farmácia com lotes de custo conhecido", async () => {
  const registo = await pedir("POST", "/api/auth/registo", {
    corpo: {
      empresaNome: "Farmacia Lucros Angola", nome: "Gestor Lucros",
      email: "lucros@teste.ao", palavraPasse: "LUGAFARMA2027",
    },
  });
  assert.equal(registo.status, 201, JSON.stringify(registo.dados));
  ctx.token = registo.dados.token;
  ctx.filial = registo.dados.filial_id;
  const membro = get(
    `SELECT m.empresa_id, m.utilizador_id FROM membros_empresa m
       JOIN utilizadores u ON u.id = m.utilizador_id WHERE u.email = ?`,
    ["lucros@teste.ao"],
  );
  ctx.empresa = membro.empresa_id;
  ctx.utilizador = membro.utilizador_id;

  const categoria = await pedir("POST", "/api/categorias", {
    token: ctx.token, corpo: { nome: "Analgésicos" },
  });
  assert.equal(categoria.status, 201, JSON.stringify(categoria.dados));
  ctx.categoria = categoria.dados.dados.id;

  ctx.medA = await criarMedicamento("Paracetamol 500 mg", 13000, { dosagem: "500 mg" });
  ctx.medB = await criarMedicamento("Amoxicilina 500 mg", 26000, { dosagem: "500 mg" });

  ctx.lotes.a = criarLote(ctx.medA, "LUC-A", 10, 5000, deslocar(200));
  ctx.lotes.b = criarLote(ctx.medB, "LUC-B", 10, 12000, deslocar(200));

  // Venda 1: 2 x 13.000 = 26.000 (sem desconto de linha).
  ctx.vendaA = await criarVenda([{ medicamentoId: ctx.medA, quantidade: 2 }]);
  // Venda 2: 3 x 26.000 = 78.000 com desconto global de 2.000.
  ctx.vendaB = await criarVenda([{ medicamentoId: ctx.medB, quantidade: 3 }], 2000);

  // Devolução real de 1 unidade do primeiro lote (13.000 devolvidos, 5.000 de custo).
  const itemA = get(
    `SELECT i.id, i.lote_id FROM itens_venda i JOIN vendas v ON v.id = i.venda_id
      WHERE v.id = ? AND i.medicamento_id = ?`,
    [ctx.vendaA.id, ctx.medA],
  );
  const devolucaoId = crypto.randomUUID().replace(/-/g, "");
  run(
    `INSERT INTO devolucoes_venda
       (id, empresa_id, filial_id, venda_id, numero, tipo, motivo, estado, total_centavos, utilizador_id)
     VALUES (?,?,?,?,?, 'parcial', 'Devolução de teste', 'registada', 13000, ?)`,
    [devolucaoId, ctx.empresa, ctx.filial, ctx.vendaA.id, "DEV-TESTE-1", ctx.utilizador],
  );
  run(
    `INSERT INTO devolucoes_venda_itens (devolucao_id, item_venda_id, medicamento_id, lote_id, quantidade, valor_centavos)
     VALUES (?,?,?,?,1,13000)`,
    [devolucaoId, itemA.id, ctx.medA, itemA.lote_id],
  );
  ctx.devolucaoId = devolucaoId;

  // Despesa paga e despesa pendente (via API, com o campo pago).
  const paga = await pedir("POST", "/api/despesas", {
    token: ctx.token,
    corpo: {
      categoria: "Instalações", descricao: "Renda do mês", valorCentavos: 30000,
      dataDespesa: hoje, metodo: "transferencia", pago: true, dataPagamento: hoje,
    },
  });
  assert.equal(paga.status, 201, JSON.stringify(paga.dados));
  assert.equal(Number(paga.dados.dados.pago), 1);
  const pendente = await pedir("POST", "/api/despesas", {
    token: ctx.token,
    corpo: {
      categoria: "Salários", descricao: "Subsídio de transporte", valorCentavos: 20000,
      dataDespesa: hoje, metodo: "dinheiro", pago: false,
    },
  });
  assert.equal(pendente.status, 201, JSON.stringify(pendente.dados));
  assert.equal(Number(pendente.dados.dados.pago), 0);
  ctx.despesaPendente = pendente.dados.dados.id;
});

test("relatório reconcilia receita, custo dos lotes, devoluções e despesas com as vendas reais", async () => {
  const resposta = await pedir("GET", `/api/relatorios/lucros?desde=${desde}&ate=${ate}`, { token: ctx.token });
  assert.equal(resposta.status, 200, JSON.stringify(resposta.dados));
  const { indicadores, reconciliacao, produtos, categorias, serie, mensal, tem_dados } = resposta.dados;

  const somaCabecalhos = Number(get(
    `SELECT COALESCE(SUM(total_centavos),0) AS total FROM vendas
      WHERE empresa_id = ? AND estado = 'concluida'`,
    [ctx.empresa],
  ).total);
  assert.equal(indicadores.receita_centavos, somaCabecalhos);
  assert.equal(indicadores.receita_centavos, 102000);
  assert.equal(indicadores.receita_produtos_centavos, 104000);
  assert.equal(indicadores.desconto_global_centavos, 2000);
  assert.equal(reconciliacao.diferenca_centavos, 0);
  assert.equal(reconciliacao.vendas_sem_custo_centavos, 0);

  // Custo pelos lotes dispensados: 2 x 5.000 + 3 x 12.000 = 46.000, menos 5.000 devolvidos.
  assert.equal(indicadores.custo_centavos, 41000);
  assert.equal(indicadores.devolucoes_centavos, 13000);
  assert.equal(indicadores.devolucoes_custo_centavos, 5000);
  assert.equal(indicadores.receita_liquida_centavos, 89000);
  assert.equal(indicadores.lucro_bruto_centavos, 48000);
  assert.equal(indicadores.quantidade_vendas, 2);
  assert.equal(indicadores.unidades_vendidas, 5);
  assert.equal(indicadores.ticket_medio_centavos, 51000);

  assert.equal(indicadores.despesas_centavos, 50000);
  assert.equal(indicadores.despesas_pagas_centavos, 30000);
  assert.equal(indicadores.despesas_pendentes_centavos, 20000);
  assert.equal(indicadores.lucro_liquido_centavos, -2000);
  assert.equal(indicadores.margem_bruta_percentagem, 53.93);
  assert.equal(indicadores.margem_liquida_percentagem, -2.25);

  assert.equal(tem_dados, true);
  assert.equal(produtos.length, 2);
  const paracetamol = produtos.find((p) => p.medicamento_id === ctx.medA);
  const amoxicilina = produtos.find((p) => p.medicamento_id === ctx.medB);
  assert.equal(paracetamol.receita_centavos, 26000);
  assert.equal(paracetamol.custo_centavos, 10000);
  assert.equal(paracetamol.lucro_centavos, 16000);
  assert.equal(amoxicilina.receita_centavos, 78000);
  assert.equal(amoxicilina.custo_centavos, 36000);
  assert.equal(amoxicilina.lucro_centavos, 42000);
  assert.equal(categorias[0].categoria, "Analgésicos");
  assert.equal(categorias[0].receita_centavos, 104000);
  assert.equal(categorias[0].lucro_centavos, 58000);

  assert.equal(serie.length, 1);
  assert.equal(serie[0].receita_centavos, 89000);
  assert.equal(serie[0].custo_centavos, 41000);
  assert.equal(serie[0].lucro_bruto_centavos, 48000);
  assert.equal(serie[0].despesas_centavos, 50000);
  assert.equal(mensal.at(-1).receita_centavos, 102000);
  assert.equal(resposta.dados.despesas_por_categoria.length, 2);
});

test("marcar a despesa como paga move o valor de pendente para pago", async () => {
  const pagamento = await pedir("PATCH", `/api/despesas/${ctx.despesaPendente}`, {
    token: ctx.token, corpo: { pago: true, dataPagamento: hoje },
  });
  assert.equal(pagamento.status, 200, JSON.stringify(pagamento.dados));

  const resposta = await pedir("GET", `/api/relatorios/lucros?desde=${desde}&ate=${ate}`, { token: ctx.token });
  assert.equal(resposta.status, 200);
  assert.equal(resposta.dados.indicadores.despesas_pagas_centavos, 50000);
  assert.equal(resposta.dados.indicadores.despesas_pendentes_centavos, 0);
  assert.equal(resposta.dados.indicadores.lucro_liquido_centavos, -2000);
});

test("período sem movimentos devolve zeros e sinaliza ausência de dados", async () => {
  const resposta = await pedir("GET", "/api/relatorios/lucros?desde=2000-01-01&ate=2000-01-31", { token: ctx.token });
  assert.equal(resposta.status, 200, JSON.stringify(resposta.dados));
  assert.equal(resposta.dados.tem_dados, false);
  assert.equal(resposta.dados.indicadores.receita_centavos, 0);
  assert.equal(resposta.dados.indicadores.lucro_bruto_centavos, 0);
  assert.equal(resposta.dados.indicadores.lucro_liquido_centavos, 0);
  assert.equal(resposta.dados.indicadores.margem_bruta_percentagem, 0);
  assert.deepEqual(resposta.dados.produtos, []);
  assert.deepEqual(resposta.dados.serie, []);
});

test("rejeita intervalos inválidos e isola os dados por empresa", async () => {
  const invalido = await pedir("GET", "/api/relatorios/lucros?desde=2026-05-10&ate=2026-05-01", { token: ctx.token });
  assert.equal(invalido.status, 400);

  const formato = await pedir("GET", "/api/relatorios/lucros?desde=10/05/2026&ate=2026-05-01", { token: ctx.token });
  assert.equal(formato.status, 400);

  const outro = await pedir("POST", "/api/auth/registo", {
    corpo: {
      empresaNome: "Farmacia Vizinha", nome: "Gestor Vizinho",
      email: "vizinho@teste.ao", palavraPasse: "LUGAFARMA2027",
    },
  });
  assert.equal(outro.status, 201, JSON.stringify(outro.dados));
  const resposta = await pedir("GET", `/api/relatorios/lucros?desde=${desde}&ate=${ate}`, { token: outro.dados.token });
  assert.equal(resposta.status, 200);
  assert.equal(resposta.dados.tem_dados, false);
  assert.equal(resposta.dados.indicadores.receita_centavos, 0);

  const semSessao = await pedir("GET", `/api/relatorios/lucros?desde=${desde}&ate=${ate}`);
  assert.equal(semSessao.status, 401);
});
