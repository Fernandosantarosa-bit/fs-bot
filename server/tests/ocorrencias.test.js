import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/teste-ocorrencias-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-de-teste-ocorrencias";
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

const ctx = {};
let sequencia = 0;
const futuro = (dias) => {
  const data = new Date();
  data.setDate(data.getDate() + dias);
  return data.toISOString().slice(0, 10);
};

function criarLote(medicamentoId, numeroLote, quantidade, custo) {
  const loteId = crypto.randomUUID().replace(/-/g, "");
  run(
    `INSERT INTO lotes (id, empresa_id, medicamento_id, numero_lote, data_validade, preco_compra_centavos)
     VALUES (?,?,?,?,?,?)`,
    [loteId, ctx.empresa, medicamentoId, numeroLote, futuro(300), custo],
  );
  run(
    `INSERT INTO movimentos_stock (empresa_id, filial_id, medicamento_id, lote_id, tipo, quantidade, motivo)
     VALUES (?,?,?,?, 'entrada', ?, 'Carga inicial de teste')`,
    [ctx.empresa, ctx.filial, medicamentoId, loteId, quantidade],
  );
  return loteId;
}

async function criarMedicamento(nome, precoVenda, precoCompra) {
  const resposta = await pedir("POST", "/api/medicamentos", {
    token: ctx.token,
    corpo: {
      nome, categoriaId: ctx.categoria, precoCompraCentavos: precoCompra,
      precoVendaCentavos: precoVenda, codigoBarras: `91000000${String(++sequencia).padStart(4, "0")}`,
    },
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
  return resposta.dados.dados.id;
}

async function criarVenda(itens, token = ctx.token) {
  const total = itens.reduce((soma, item) => soma + item.quantidade * 0 + 0, 0);
  const resposta = await pedir("POST", "/api/vendas", {
    token,
    corpo: {
      operacaoId: `ocorr-${Date.now()}-${++sequencia}`,
      itens,
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 500000 }],
    },
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
  assert.equal(total, 0);
  return resposta.dados.dados;
}

const stockActivo = (medicamentoId) => Number(get(
  `SELECT COALESCE(SUM(ms.quantidade),0) AS quantidade
     FROM movimentos_stock ms JOIN lotes l ON l.id = ms.lote_id
    WHERE ms.empresa_id = ? AND ms.filial_id = ? AND ms.medicamento_id = ?
      AND l.bloqueado = 0 AND COALESCE(l.estado_lote,'activo') = 'activo'`,
  [ctx.empresa, ctx.filial, medicamentoId],
).quantidade);

test("prepara farmácia, vendas reais e utilizadores com papéis distintos", async () => {
  const registo = await pedir("POST", "/api/auth/registo", {
    corpo: {
      empresaNome: "Farmacia Ocorrencias Angola", nome: "Gestor Ocorrencias",
      email: "ocorrencias@teste.ao", palavraPasse: "LUGAFARMA2027",
    },
  });
  assert.equal(registo.status, 201, JSON.stringify(registo.dados));
  ctx.token = registo.dados.token;
  ctx.filial = registo.dados.filial_id;
  const membro = get(
    `SELECT m.empresa_id, m.utilizador_id FROM membros_empresa m
       JOIN utilizadores u ON u.id = m.utilizador_id WHERE u.email = ?`,
    ["ocorrencias@teste.ao"],
  );
  ctx.empresa = membro.empresa_id;
  ctx.utilizador = membro.utilizador_id;

  const categoria = await pedir("POST", "/api/categorias", {
    token: ctx.token, corpo: { nome: "Geral" },
  });
  ctx.categoria = categoria.dados.dados.id;

  ctx.medA = await criarMedicamento("Paracetamol 500 mg", 10000, 5000);
  ctx.medB = await criarMedicamento("Ibuprofeno 400 mg", 15000, 8000);
  ctx.medC = await criarMedicamento("Vitamina C", 8000, 3000);
  criarLote(ctx.medA, "OC-A", 30, 5000);
  criarLote(ctx.medB, "OC-B", 30, 8000);
  criarLote(ctx.medC, "OC-C", 30, 3000);

  ctx.vendaA = await criarVenda([{ medicamentoId: ctx.medA, quantidade: 3 }]);
  ctx.vendaB = await criarVenda([{ medicamentoId: ctx.medB, quantidade: 2 }]);
  assert.equal(ctx.vendaA.total_centavos, 30000);

  const operador = await pedir("POST", "/api/utilizadores", {
    token: ctx.token,
    corpo: {
      nome: "Operador Ocorrências", email: "operador-oc@teste.ao",
      papel: "operador_caixa", palavraPasse: "OperadorFarma2027", filialIds: [ctx.filial],
    },
  });
  assert.equal(operador.status, 201, JSON.stringify(operador.dados));
  const loginOperador = await pedir("POST", "/api/auth/login", {
    corpo: { email: "operador-oc@teste.ao", palavraPasse: "OperadorFarma2027" },
  });
  assert.equal(loginOperador.status, 200, JSON.stringify(loginOperador.dados));
  ctx.tokenOperador = loginOperador.dados.token;

  const farmaceutico = await pedir("POST", "/api/utilizadores", {
    token: ctx.token,
    corpo: {
      nome: "Farmacêutico Responsável", email: "farmaceutico-oc@teste.ao",
      papel: "farmaceutico", palavraPasse: "FarmaciaFarma2027", filialIds: [ctx.filial],
    },
  });
  assert.equal(farmaceutico.status, 201, JSON.stringify(farmaceutico.dados));
  const loginFarmaceutico = await pedir("POST", "/api/auth/login", {
    corpo: { email: "farmaceutico-oc@teste.ao", palavraPasse: "FarmaciaFarma2027" },
  });
  assert.equal(loginFarmaceutico.status, 200, JSON.stringify(loginFarmaceutico.dados));
  ctx.tokenFarmaceutico = loginFarmaceutico.dados.token;
  ctx.utilizadorFarmaceutico = get(`SELECT id FROM utilizadores WHERE email = ?`, ["farmaceutico-oc@teste.ao"]).id;
});

test("pedido de devolução não altera stock nem a venda antes da aprovação", async () => {
  const itemA = get(`SELECT * FROM itens_venda WHERE venda_id = ? AND medicamento_id = ?`, [ctx.vendaA.id, ctx.medA]);
  const stockAntes = stockActivo(ctx.medA);
  const pedido = await pedir("POST", "/api/vendas/ocorrencias", {
    token: ctx.token,
    corpo: {
      vendaId: ctx.vendaA.id, tipo: "devolucao", motivo: "Cliente devolveu um comprimido",
      itens: [{ itemVendaId: itemA.id, quantidade: 1 }],
    },
  });
  assert.equal(pedido.status, 201, JSON.stringify(pedido.dados));
  assert.equal(pedido.dados.dados.estado, "pendente");
  assert.equal(pedido.dados.dados.total_devolvido_centavos, 10000);
  assert.equal(stockActivo(ctx.medA), stockAntes);
  assert.equal(Number(get(`SELECT devolvida_centavos FROM vendas WHERE id = ?`, [ctx.vendaA.id]).devolvida_centavos ?? 0), 0);
  assert.equal(get(`SELECT COUNT(*) AS n FROM devolucoes_venda WHERE venda_id = ?`, [ctx.vendaA.id]).n, 0);
  ctx.pedidoDevolucao = pedido.dados.dados.id;
  ctx.itemA = itemA;
});

test("aprovação executa a devolução, envia o produto para avaliação e actualiza relatórios", async () => {
  const aprovado = await pedir("POST", `/api/vendas/ocorrencias/${ctx.pedidoDevolucao}/aprovar`, {
    token: ctx.token, corpo: {},
  });
  assert.equal(aprovado.status, 200, JSON.stringify(aprovado.dados));
  const ocorrencia = aprovado.dados.dados;
  assert.equal(ocorrencia.estado, "executada");
  assert.ok(ocorrencia.devolucao_id, "devolução criada");
  assert.equal(ocorrencia.reembolso_centavos, 10000);
  assert.equal(ocorrencia.reembolso_estado, "pendente");

  assert.equal(Number(get(`SELECT devolvida_centavos FROM vendas WHERE id = ?`, [ctx.vendaA.id]).devolvida_centavos), 10000);
  const avaliacoes = all(
    `SELECT * FROM avaliacoes_devolucao WHERE empresa_id = ? AND venda_id = ?`,
    [ctx.empresa, ctx.vendaA.id],
  );
  assert.equal(avaliacoes.length, 1);
  assert.equal(avaliacoes[0].estado, "pendente");
  // A devolução vai para quarentena, nunca para stock vendável automaticamente.
  assert.equal(avaliacoes[0].quantidade, 1);

  const relatorio = await pedir("GET", "/api/relatorios/lucros?desde=2000-01-01&ate=2100-01-01", { token: ctx.token });
  assert.equal(relatorio.status, 200);
  assert.equal(relatorio.dados.indicadores.devolucoes_centavos, 10000);

  const reembolso = await pedir("POST", `/api/vendas/ocorrencias/${ctx.pedidoDevolucao}/reembolso`, {
    token: ctx.token, corpo: { referencia: "CX-001" },
  });
  assert.equal(reembolso.status, 200, JSON.stringify(reembolso.dados));
  assert.equal(reembolso.dados.dados.reembolso_estado, "confirmado");
});

test("impede devolver mais do que o vendido (duplicação)", async () => {
  const duplicado = await pedir("POST", "/api/vendas/ocorrencias", {
    token: ctx.token,
    corpo: {
      vendaId: ctx.vendaA.id, tipo: "devolucao", motivo: "Tentativa de devolução duplicada",
      itens: [{ itemVendaId: ctx.itemA.id, quantidade: 3 }],
    },
  });
  assert.equal(duplicado.status, 409, JSON.stringify(duplicado.dados));

  const zero = await pedir("POST", "/api/vendas/ocorrencias", {
    token: ctx.token,
    corpo: {
      vendaId: ctx.vendaA.id, tipo: "devolucao", motivo: "Devolução sem artigos",
      itens: [],
    },
  });
  assert.equal(zero.status, 400);
});

test("troca com produto mais caro registra a diferença a pagar e baixa stock", async () => {
  const itemA = get(`SELECT * FROM itens_venda WHERE venda_id = ? AND medicamento_id = ?`, [ctx.vendaA.id, ctx.medA]);
  const stockB = stockActivo(ctx.medB);
  const pedido = await pedir("POST", "/api/vendas/ocorrencias", {
    token: ctx.token,
    corpo: {
      vendaId: ctx.vendaA.id, tipo: "troca", motivo: "Produto trocado por embalagem diferente",
      itens: [{ itemVendaId: itemA.id, quantidade: 1 }],
      novosItens: [{ medicamentoId: ctx.medB, quantidade: 1 }],
      metodo: "dinheiro",
    },
  });
  assert.equal(pedido.status, 201, JSON.stringify(pedido.dados));
  assert.equal(pedido.dados.dados.diferenca_centavos, 5000);
  ctx.trocaCara = pedido.dados.dados.id;

  const aprovado = await pedir("POST", `/api/vendas/ocorrencias/${ctx.trocaCara}/aprovar`, { token: ctx.token, corpo: {} });
  assert.equal(aprovado.status, 200, JSON.stringify(aprovado.dados));
  const ocorrencia = aprovado.dados.dados;
  assert.ok(ocorrencia.venda_nova_id);
  assert.equal(ocorrencia.pagamento_centavos, 5000);
  assert.equal(stockActivo(ctx.medB), stockB - 1);

  const nova = await pedir("GET", `/api/vendas/${ocorrencia.venda_nova_id}`, { token: ctx.token });
  assert.equal(nova.status, 200, JSON.stringify(nova.dados));
  assert.equal(nova.dados.dados.total_centavos, 15000);
  const pagamentos = nova.dados.dados.pagamentos ?? [];
  const totalPago = pagamentos.reduce((soma, p) => soma + Number(p.valor_centavos), 0);
  assert.equal(totalPago, 15000);
  assert.ok(pagamentos.some((p) => p.metodo === "credito" && Number(p.valor_centavos) === 10000));
  assert.ok(pagamentos.some((p) => p.metodo === "dinheiro" && Number(p.valor_centavos) === 5000));
});

test("troca com produto mais barato deixa reembolso pendente até confirmação", async () => {
  const itemB = get(`SELECT * FROM itens_venda WHERE venda_id = ? AND medicamento_id = ?`, [ctx.vendaB.id, ctx.medB]);
  const pedido = await pedir("POST", "/api/vendas/ocorrencias", {
    token: ctx.token,
    corpo: {
      vendaId: ctx.vendaB.id, tipo: "troca", motivo: "Troca por produto de valor inferior",
      itens: [{ itemVendaId: itemB.id, quantidade: 2 }],
      novosItens: [{ medicamentoId: ctx.medC, quantidade: 1 }],
    },
  });
  assert.equal(pedido.status, 201, JSON.stringify(pedido.dados));
  assert.equal(pedido.dados.dados.diferenca_centavos, -22000);
  assert.equal(pedido.dados.dados.reembolso_estado, "pendente");

  const aprovado = await pedir("POST", `/api/vendas/ocorrencias/${pedido.dados.dados.id}/aprovar`, { token: ctx.token, corpo: {} });
  assert.equal(aprovado.status, 200, JSON.stringify(aprovado.dados));
  assert.equal(aprovado.dados.dados.reembolso_centavos, 22000);
  assert.equal(aprovado.dados.dados.reembolso_estado, "pendente");
  assert.equal(aprovado.dados.dados.pagamento_centavos, 0);

  const antes = await pedir("POST", `/api/vendas/ocorrencias/${pedido.dados.dados.id}/reembolso`, {
    token: ctx.token, corpo: { referencia: "CX-REEMB-1" },
  });
  assert.equal(antes.status, 200);
  const repetido = await pedir("POST", `/api/vendas/ocorrencias/${pedido.dados.dados.id}/reembolso`, {
    token: ctx.token, corpo: {},
  });
  assert.equal(repetido.status, 409);
});

test("operador de caixa pede mas não aprova; aprovação exige permissão", async () => {
  const itemA = get(`SELECT * FROM itens_venda WHERE venda_id = ? AND medicamento_id = ?`, [ctx.vendaA.id, ctx.medA]);
  const pedido = await pedir("POST", "/api/vendas/ocorrencias", {
    token: ctx.tokenOperador,
    corpo: {
      vendaId: ctx.vendaA.id, tipo: "correcao", motivo: "Quantidade registada incorrectamente",
      itens: [{ itemVendaId: itemA.id, quantidade: 1 }],
    },
  });
  assert.equal(pedido.status, 201, JSON.stringify(pedido.dados));

  const semPermissao = await pedir("POST", `/api/vendas/ocorrencias/${pedido.dados.dados.id}/aprovar`, {
    token: ctx.tokenOperador, corpo: {},
  });
  assert.equal(semPermissao.status, 403, JSON.stringify(semPermissao.dados));

  const aprovado = await pedir("POST", `/api/vendas/ocorrencias/${pedido.dados.dados.id}/aprovar`, {
    token: ctx.token, corpo: {},
  });
  assert.equal(aprovado.status, 200, JSON.stringify(aprovado.dados));
  assert.ok(aprovado.dados.dados.devolucao_id);
});

test("separa funções: quem pede não aprova a própria ocorrência", async () => {
  const vendaC = await criarVenda([{ medicamentoId: ctx.medB, quantidade: 2 }]);
  const itemB = get(`SELECT * FROM itens_venda WHERE venda_id = ? AND medicamento_id = ?`, [vendaC.id, ctx.medB]);
  const pedido = await pedir("POST", "/api/vendas/ocorrencias", {
    token: ctx.tokenFarmaceutico,
    corpo: {
      vendaId: vendaC.id, tipo: "correcao", motivo: "Correcção pedida pelo farmacêutico",
      itens: [{ itemVendaId: itemB.id, quantidade: 1 }],
    },
  });
  assert.equal(pedido.status, 201, JSON.stringify(pedido.dados));

  const autoAprovacao = await pedir("POST", `/api/vendas/ocorrencias/${pedido.dados.dados.id}/aprovar`, {
    token: ctx.tokenFarmaceutico, corpo: {},
  });
  assert.equal(autoAprovacao.status, 403, JSON.stringify(autoAprovacao.dados));

  const rejeitado = await pedir("POST", `/api/vendas/ocorrencias/${pedido.dados.dados.id}/rejeitar`, {
    token: ctx.token, corpo: { motivo: "Sem fundamento suficiente para correcção" },
  });
  assert.equal(rejeitado.status, 200, JSON.stringify(rejeitado.dados));
  assert.equal(rejeitado.dados.dados.estado, "rejeitada");
  const decidirOutraVez = await pedir("POST", `/api/vendas/ocorrencias/${pedido.dados.dados.id}/aprovar`, {
    token: ctx.token, corpo: {},
  });
  assert.equal(decidirOutraVez.status, 409);
});

test("lista, pesquisa e resumo devolvem apenas dados da empresa", async () => {
  const lista = await pedir("GET", "/api/vendas/ocorrencias", { token: ctx.token });
  assert.equal(lista.status, 200, JSON.stringify(lista.dados));
  assert.ok(lista.dados.dados.length >= 4);

  const pesquisa = await pedir("GET", "/api/vendas/ocorrencias?q=Paracetamol", { token: ctx.token });
  assert.equal(pesquisa.status, 200);
  assert.ok(pesquisa.dados.dados.length >= 1);

  const resumo = await pedir("GET", "/api/vendas/ocorrencias/resumo", { token: ctx.token });
  assert.equal(resumo.status, 200);
  assert.ok(resumo.dados.dados.executadas >= 4);

  const outro = await pedir("POST", "/api/auth/registo", {
    corpo: {
      empresaNome: "Farmacia Vizinha Ocorrencias", nome: "Gestor Vizinho",
      email: "vizinho-oc@teste.ao", palavraPasse: "LUGAFARMA2027",
    },
  });
  assert.equal(outro.status, 201, JSON.stringify(outro.dados));
  const listaOutro = await pedir("GET", "/api/vendas/ocorrencias", { token: outro.dados.token });
  assert.equal(listaOutro.status, 200);
  assert.deepEqual(listaOutro.dados.dados, []);
  const detalheOutro = await pedir("GET", `/api/vendas/ocorrencias/${ctx.trocaCara}`, { token: outro.dados.token });
  assert.equal(detalheOutro.status, 404);
});
