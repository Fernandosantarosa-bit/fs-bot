import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/teste-pos-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-de-teste-pos-fase7";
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

const ctx = { vendas: {}, lotes: {} };
let sequencia = 0;
const opId = (prefixo = "pos") => `${prefixo}-${Date.now()}-${++sequencia}`;
const ANO = new Date().getFullYear();
const hoje = new Date().toISOString().slice(0, 10);
const futuro = (dias) => {
  const data = new Date();
  data.setDate(data.getDate() + dias);
  return data.toISOString().slice(0, 10);
};

function criarLote(medicamentoId, numeroLote, dataValidade, quantidade, bloqueado = 0) {
  const loteId = crypto.randomUUID().replace(/-/g, "");
  run(
    `INSERT INTO lotes (id, empresa_id, medicamento_id, numero_lote, data_validade, bloqueado)
     VALUES (?,?,?,?,?,?)`,
    [loteId, ctx.empresa, medicamentoId, numeroLote, dataValidade, bloqueado],
  );
  run(
    `INSERT INTO movimentos_stock (empresa_id, filial_id, medicamento_id, lote_id, tipo, quantidade, motivo)
     VALUES (?,?,?,?, 'entrada', ?, 'Carga inicial de teste')`,
    [ctx.empresa, ctx.filial, medicamentoId, loteId, quantidade],
  );
  return loteId;
}

async function criarMedicamento(nome, extra = {}) {
  const resposta = await pedir("POST", "/api/medicamentos", {
    token: ctx.token,
    corpo: {
      nome, categoriaId: ctx.categoria, precoCompraCentavos: 8000, precoVendaCentavos: 25000,
      codigoBarras: `78900000${String(++sequencia).padStart(4, "0")}`, ...extra,
    },
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
  return resposta.dados.dados.id;
}

test("prepara farmacia A com medicamentos, lotes e configuracao fiscal real", async () => {
  const registo = await pedir("POST", "/api/auth/registo", {
    corpo: {
      empresaNome: "Farmacia POS Angola", nome: "Gestor POS",
      email: "pos@teste.ao", palavraPasse: "LUGAFARMA2027",
    },
  });
  assert.equal(registo.status, 201, JSON.stringify(registo.dados));
  ctx.token = registo.dados.token;
  ctx.filial = registo.dados.filial_id;
  const membro = get(
    `SELECT m.empresa_id, m.utilizador_id FROM membros_empresa m
       JOIN utilizadores u ON u.id = m.utilizador_id WHERE u.email = ?`,
    ["pos@teste.ao"],
  );
  ctx.empresa = membro.empresa_id;
  ctx.utilizador = membro.utilizador_id;

  const categoria = await pedir("POST", "/api/categorias", {
    token: ctx.token, corpo: { nome: "Farmacia POS" },
  });
  ctx.categoria = categoria.dados.dados.id;

  ctx.medA = await criarMedicamento("Paracetamol 500 mg", {
    dci: "Paracetamol", apresentacao: "Blister 20 comprimidos", dosagem: "500 mg",
  });
  ctx.medB = await criarMedicamento("Amoxicilina 500 mg", {
    dci: "Amoxicilina", apresentacao: "Caixa 16 capsulas", dosagem: "500 mg",
  });
  ctx.medExpirado = await criarMedicamento("Loratadina 10 mg", { dci: "Loratadina" });
  ctx.medBloqueado = await criarMedicamento("Cetirizina 10 mg", { dci: "Cetirizina" });
  ctx.medControlado = await criarMedicamento("Morfina 10 mg", { dci: "Morfina", requerReceita: true });
  run(`UPDATE medicamentos SET controlado = 1, categoria_controlo = 'Estupefaciente' WHERE id = ?`, [ctx.medControlado]);
  ctx.medConcorrencia = await criarMedicamento("Ibuprofeno 400 mg", { dci: "Ibuprofeno" });

  ctx.lotes.a1 = criarLote(ctx.medA, "L-A1", futuro(20), 3);
  ctx.lotes.a2 = criarLote(ctx.medA, "L-A2", futuro(300), 50);
  ctx.lotes.b1 = criarLote(ctx.medB, "L-B1", futuro(150), 100);
  ctx.lotes.expirado = criarLote(ctx.medExpirado, "L-EXP", "2020-01-01", 10);
  ctx.lotes.bloqueado = criarLote(ctx.medBloqueado, "L-BLOQ", futuro(150), 10, 1);
  ctx.lotes.controlado = criarLote(ctx.medControlado, "L-MOR", futuro(200), 10);
  ctx.lotes.concorrencia = criarLote(ctx.medConcorrencia, "L-CONC", futuro(120), 1);

  const cliente = await pedir("POST", "/api/clientes", {
    token: ctx.token, corpo: { nome: "Cliente POS Real", nif: "5417000999", telefone: "+244923111222" },
  });
  assert.equal(cliente.status, 201, JSON.stringify(cliente.dados));
  ctx.cliente = cliente.dados.dados.id;

  const contribuinte = await pedir("PUT", "/api/fiscal/contribuinte", {
    token: ctx.token,
    corpo: {
      denominacaoSocial: "Farmacia POS Angola Lda", nif: "5000000123",
      sedeFiscal: "Luanda, Talatona", endereco: "Rua do POS, 10",
      regimeIva: "Regime geral", actividadeEconomia: "Farmacia",
      actividadeEconomica: "Comercio a retalho de produtos farmaceuticos",
    },
  });
  assert.equal(contribuinte.status, 200, JSON.stringify(contribuinte.dados));
  const estabelecimento = await pedir("POST", "/api/fiscal/estabelecimentos", {
    token: ctx.token, corpo: { codigo: "SEDE", designacao: "Sede", endereco: "Rua do POS, 10" },
  });
  ctx.estabelecimento = estabelecimento.dados.dados.id;
  const serie = await pedir("POST", "/api/fiscal/series", {
    token: ctx.token,
    corpo: { tipoDocumento: "factura_recibo", ano: ANO, prefixo: "FRP", estabelecimentoId: ctx.estabelecimento },
  });
  assert.equal(serie.status, 201, JSON.stringify(serie.dados));
  ctx.serie = serie.dados.dados.id;
  const regime = await pedir("POST", "/api/fiscal/regimes", {
    token: ctx.token, corpo: { codigo: "NOR", designacao: "Taxa normal", taxaPercentagem: 14 },
  });
  assert.equal(regime.status, 201, JSON.stringify(regime.dados));
});

test("POS devolve contexto, catalogo pesquisavel e lotes FEFO reais", async () => {
  const contexto = await pedir("GET", "/api/pos/contexto", { token: ctx.token, filial: ctx.filial });
  assert.equal(contexto.status, 200, JSON.stringify(contexto.dados));
  assert.equal(contexto.dados.limite_desconto_pct, 10);
  assert.ok(contexto.dados.metodos_pagamento.includes("multicaixa_express"));
  assert.ok(contexto.dados.series_fiscais.some((s) => s.prefixo === "FRP"));
  assert.ok(contexto.dados.regimes_fiscais.some((r) => r.codigo === "NOR"));

  const porDci = await pedir("GET", "/api/pos/catalogo?q=Paracetamol", { token: ctx.token, filial: ctx.filial });
  assert.equal(porDci.status, 200);
  assert.equal(porDci.dados.dados[0].id, ctx.medA);
  assert.equal(porDci.dados.dados[0].stock_valido, 53);

  ctx.codigoBarrasA = porDci.dados.dados[0].codigo_barras;
  const porBarras = await pedir("GET", `/api/pos/catalogo?q=${ctx.codigoBarrasA}`, { token: ctx.token, filial: ctx.filial });
  assert.equal(porBarras.status, 200);
  assert.equal(porBarras.dados.dados[0].id, ctx.medA);

  const lotes = await pedir("GET", `/api/pos/lotes/${ctx.medA}`, { token: ctx.token, filial: ctx.filial });
  assert.equal(lotes.status, 200);
  assert.deepEqual(lotes.dados.dados.map((l) => l.numero_lote), ["L-A1", "L-A2"]);
  assert.equal(lotes.dados.dados[0].quantidade, 3);

  const categorias = await pedir("GET", "/api/pos/categorias", { token: ctx.token, filial: ctx.filial });
  assert.equal(categorias.status, 200);
  assert.ok(categorias.dados.dados.length > 0);
});

test("venda em dinheiro usa o lote FEFO e calcula troco", async () => {
  const venda = await pedir("POST", "/api/vendas", {
    token: ctx.token,
    corpo: {
      operacaoId: opId("venda-a"),
      itens: [{ medicamentoId: ctx.medA, quantidade: 2 }],
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 60000 }],
    },
  });
  assert.equal(venda.status, 201, JSON.stringify(venda.dados));
  const dados = venda.dados.dados;
  assert.equal(dados.total_centavos, 50000);
  assert.equal(dados.troco_centavos, 10000);
  assert.equal(dados.estado_pagamento, "confirmado");
  assert.equal(dados.itens.length, 1);
  assert.equal(dados.itens[0].numero_lote, "L-A1");
  assert.equal(dados.itens[0].quantidade, 2);
  assert.equal(dados.pagamentos[0].estado, "confirmado");
  ctx.vendas.a = dados.id;
});

test("venda com varios produtos distribui por varios lotes e guarda rastreabilidade", async () => {
  const venda = await pedir("POST", "/api/vendas", {
    token: ctx.token,
    corpo: {
      operacaoId: opId("venda-b"),
      clienteId: ctx.cliente,
      itens: [
        { medicamentoId: ctx.medA, quantidade: 4 },
        { medicamentoId: ctx.medB, quantidade: 1 },
      ],
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 125000 }],
      observacoes: "Venda multi-lote",
    },
  });
  assert.equal(venda.status, 201, JSON.stringify(venda.dados));
  const dados = venda.dados.dados;
  assert.equal(dados.total_centavos, 125000);
  const doParacetamol = dados.itens.filter((i) => i.medicamento_id === ctx.medA)
    .sort((x, y) => x.data_validade.localeCompare(y.data_validade));
  assert.equal(doParacetamol.length, 2);
  assert.equal(doParacetamol[0].numero_lote, "L-A1");
  assert.equal(doParacetamol[0].quantidade, 1);
  assert.equal(doParacetamol[1].numero_lote, "L-A2");
  assert.equal(doParacetamol[1].quantidade, 3);
  assert.equal(dados.cliente_nome, "Cliente POS Real");
  ctx.vendas.b = dados.id;

  const historico = await pedir("GET", `/api/vendas/clientes/${ctx.cliente}/historico`, { token: ctx.token });
  assert.equal(historico.status, 200);
  assert.equal(historico.dados.dados.vendas.length, 1);
  assert.equal(historico.dados.dados.vendas[0].id, ctx.vendas.b);
  assert.equal(historico.dados.dados.cliente.nif, "5417000999");

  const catalogo = await pedir("GET", "/api/pos/catalogo?q=Paracetamol", { token: ctx.token, filial: ctx.filial });
  assert.equal(catalogo.dados.dados[0].stock_valido, 47);
});

test("lotes expirados e bloqueados nao podem ser vendidos", async () => {
  const expirado = await pedir("POST", "/api/vendas", {
    token: ctx.token,
    corpo: { operacaoId: opId("expirado"), itens: [{ medicamentoId: ctx.medExpirado, quantidade: 1 }], pagamentos: [{ metodo: "dinheiro", valorCentavos: 25000 }] },
  });
  assert.equal(expirado.status, 409, JSON.stringify(expirado.dados));

  const bloqueado = await pedir("POST", "/api/vendas", {
    token: ctx.token,
    corpo: { operacaoId: opId("bloqueado"), itens: [{ medicamentoId: ctx.medBloqueado, quantidade: 1 }], pagamentos: [{ metodo: "dinheiro", valorCentavos: 25000 }] },
  });
  assert.equal(bloqueado.status, 409, JSON.stringify(bloqueado.dados));

  const stock = await pedir("GET", `/api/pos/lotes/${ctx.medBloqueado}`, { token: ctx.token, filial: ctx.filial });
  assert.equal(stock.dados.dados.length, 0);
});

test("pagamento misto electronico fica pendente e so confirma com accao autorizada", async () => {
  const venda = await pedir("POST", "/api/vendas", {
    token: ctx.token,
    corpo: {
      operacaoId: opId("misto"),
      itens: [{ medicamentoId: ctx.medB, quantidade: 1 }],
      pagamentos: [
        { metodo: "dinheiro", valorCentavos: 5000 },
        { metodo: "multicaixa_express", valorCentavos: 20000, referencia: "MCX-2026-0001" },
      ],
    },
  });
  assert.equal(venda.status, 201, JSON.stringify(venda.dados));
  const dados = venda.dados.dados;
  assert.equal(dados.total_centavos, 25000);
  assert.equal(dados.estado_pagamento, "pendente");
  const electronico = dados.pagamentos.find((p) => p.metodo === "multicaixa_express");
  assert.equal(electronico.estado, "pendente");
  assert.equal(electronico.referencia, "MCX-2026-0001");
  assert.equal(dados.pagamentos.find((p) => p.metodo === "dinheiro").estado, "confirmado");
  ctx.vendas.c = dados.id;
  ctx.pagamentoC = electronico.id;

  const confirmar = await pedir("POST", `/api/vendas/${dados.id}/pagamentos/${electronico.id}/confirmar`, {
    token: ctx.token, corpo: { referencia: "MCX-2026-0001" },
  });
  assert.equal(confirmar.status, 200, JSON.stringify(confirmar.dados));
  assert.equal(confirmar.dados.dados.estado_pagamento, "confirmado");
  const confirmado = confirmar.dados.dados.pagamentos.find((p) => p.id === electronico.id);
  assert.equal(confirmado.estado, "confirmado");
  assert.ok(confirmado.confirmado_em);
  assert.equal(confirmado.confirmado_por, ctx.utilizador);

  const repetir = await pedir("POST", `/api/vendas/${dados.id}/pagamentos/${electronico.id}/confirmar`, { token: ctx.token });
  assert.equal(repetir.status, 409);
});

test("medicamento sujeito a receita exige receita activa e fica registado", async () => {
  const semReceita = await pedir("POST", "/api/vendas", {
    token: ctx.token,
    corpo: { operacaoId: opId("controlado-sem"), itens: [{ medicamentoId: ctx.medControlado, quantidade: 1 }], pagamentos: [{ metodo: "dinheiro", valorCentavos: 50000 }] },
  });
  assert.equal(semReceita.status, 409, JSON.stringify(semReceita.dados));
  assert.match(semReceita.dados.erro, /receita/i);

  const receita = await pedir("POST", "/api/receitas", {
    token: ctx.token,
    corpo: { clienteId: ctx.cliente, medicoNome: "Dr. Teste", dataEmissao: hoje, validade: futuro(30) },
  });
  assert.equal(receita.status, 201, JSON.stringify(receita.dados));
  ctx.receita = receita.dados.dados.id;

  const venda = await pedir("POST", "/api/vendas", {
    token: ctx.token,
    corpo: {
      operacaoId: opId("controlado-com"), clienteId: ctx.cliente, receitaId: ctx.receita,
      itens: [{ medicamentoId: ctx.medControlado, quantidade: 1 }],
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 50000 }],
    },
  });
  assert.equal(venda.status, 201, JSON.stringify(venda.dados));
  assert.equal(venda.dados.dados.receita_id, ctx.receita);
  const receitaDepois = await pedir("GET", "/api/receitas", { token: ctx.token });
  assert.equal(receitaDepois.dados.dados.find((r) => r.id === ctx.receita).estado, "dispensada");
});

test("emissao de documento fiscal da venda usa serie e regime configurados", async () => {
  const documento = await pedir("POST", `/api/vendas/${ctx.vendas.c}/documento`, {
    token: ctx.token,
    corpo: { tipo: "factura_recibo", adquirenteNome: "Consumidor final", regimeCodigo: "NOR" },
  });
  assert.equal(documento.status, 201, JSON.stringify(documento.dados));
  const dados = documento.dados.dados;
  assert.equal(dados.documento.tipo, "factura_recibo");
  assert.equal(dados.documento.estado, "emitido");
  assert.match(dados.documento.numero, /^FRP/);
  assert.equal(dados.documento.total_centavos, 25000);
  assert.equal(dados.documento.subtotal_centavos + dados.documento.imposto_centavos, 25000);
  assert.ok(dados.documento.imposto_centavos > 0);
  assert.match(dados.documento.hash_integridade, /^[a-f0-9]{64}$/);
  assert.equal(dados.documento.numero_validacao, null);
  assert.match(dados.aviso, /nao simula|apos confirmacao oficial/i);

  const repetido = await pedir("POST", `/api/vendas/${ctx.vendas.c}/documento`, {
    token: ctx.token, corpo: { tipo: "factura_recibo", adquirenteNome: "Consumidor final", regimeCodigo: "NOR" },
  });
  assert.equal(repetido.status, 409);

  const venda = await pedir("GET", `/api/vendas/${ctx.vendas.c}`, { token: ctx.token });
  assert.equal(venda.dados.dados.documento_fiscal_id, dados.documento.id);
  assert.equal(venda.dados.dados.documento_numero, dados.documento.numero);
  assert.ok(venda.dados.dados.eventos.some((e) => e.acao === "documento_emitido"));

  const anular = await pedir("POST", `/api/vendas/${ctx.vendas.c}/anular`, {
    token: ctx.token, corpo: { motivo: "Tentativa indevida de anulacao" },
  });
  assert.equal(anular.status, 409);
  assert.match(anular.dados.erro, /nota de credito/i);
});

test("devolucao parcial repoe stock no lote original sem apagar a venda", async () => {
  const detalhe = await pedir("GET", `/api/vendas/${ctx.vendas.b}`, { token: ctx.token });
  const paracetamol = detalhe.dados.dados.itens.find((i) => i.medicamento_id === ctx.medA);
  const amoxicilina = detalhe.dados.dados.itens.find((i) => i.medicamento_id === ctx.medB);

  const devolucao = await pedir("POST", `/api/vendas/${ctx.vendas.b}/devolucoes`, {
    token: ctx.token,
    corpo: {
      motivo: "Cliente devolveu embalagem fechada",
      documento: "REC-DEV-001",
      avaliar: false, // compatibilidade: reposição imediata explícita (o fluxo novo usa avaliação)
      itens: [
        { itemVendaId: paracetamol.id, quantidade: 1 },
        { itemVendaId: amoxicilina.id, quantidade: 1 },
      ],
    },
  });
  assert.equal(devolucao.status, 201, JSON.stringify(devolucao.dados));
  assert.match(devolucao.dados.dados.numero, /^DVV-/);
  assert.equal(devolucao.dados.dados.itens.length, 2);
  assert.equal(devolucao.dados.dados.total_centavos, 50000);

  const venda = await pedir("GET", `/api/vendas/${ctx.vendas.b}`, { token: ctx.token });
  assert.equal(venda.dados.dados.estado, "concluida");
  assert.equal(venda.dados.dados.devolvida_centavos, 50000);
  assert.equal(venda.dados.dados.devolucoes.length, 1);

  const lotes = await pedir("GET", `/api/pos/lotes/${ctx.medA}`, { token: ctx.token, filial: ctx.filial });
  assert.equal(lotes.dados.dados[0].quantidade, 1);

  const excesso = await pedir("POST", `/api/vendas/${ctx.vendas.b}/devolucoes`, {
    token: ctx.token,
    corpo: { motivo: "Tentativa acima do vendido", itens: [{ itemVendaId: amoxicilina.id, quantidade: 5 }] },
  });
  assert.equal(excesso.status, 409);

  const semMotivo = await pedir("POST", `/api/vendas/${ctx.vendas.b}/devolucoes`, {
    token: ctx.token, corpo: { itens: [{ itemVendaId: paracetamol.id, quantidade: 1 }] },
  });
  assert.equal(semMotivo.status, 400);

  const lista = await pedir("GET", "/api/vendas/devolucoes", { token: ctx.token });
  assert.equal(lista.status, 200);
  assert.equal(lista.dados.dados[0].venda_numero, detalhe.dados.dados.numero);
});

test("anulacao autorizada exige motivo, repoe stock e e idempotente em estado", async () => {
  const semMotivo = await pedir("POST", `/api/vendas/${ctx.vendas.a}/anular`, {
    token: ctx.token, corpo: { motivo: "" },
  });
  assert.equal(semMotivo.status, 400);

  const anulada = await pedir("POST", `/api/vendas/${ctx.vendas.a}/anular`, {
    token: ctx.token, corpo: { motivo: "Registo duplicado no balcao" },
  });
  assert.equal(anulada.status, 200, JSON.stringify(anulada.dados));
  assert.equal(anulada.dados.dados.estado, "anulada");
  assert.equal(anulada.dados.dados.motivo_anulacao, "Registo duplicado no balcao");

  const repetir = await pedir("POST", `/api/vendas/${ctx.vendas.a}/anular`, {
    token: ctx.token, corpo: { motivo: "Repetir anulacao" },
  });
  assert.equal(repetir.status, 409);

  const catalogo = await pedir("GET", "/api/pos/catalogo?q=Paracetamol", { token: ctx.token, filial: ctx.filial });
  assert.equal(catalogo.dados.dados[0].stock_valido, 50);
});

test("vendas em espera sao recuperaveis pelo operador e controlam estado", async () => {
  const espera = await pedir("POST", "/api/vendas/espera", {
    token: ctx.token,
    corpo: {
      clienteId: ctx.cliente,
      itens: [{ medicamentoId: ctx.medA, quantidade: 2, precoCentavos: 25000 }],
      observacoes: "Cliente foi buscar receita",
    },
  });
  assert.equal(espera.status, 201, JSON.stringify(espera.dados));
  assert.equal(espera.dados.dados.estado, "em_espera");
  assert.equal(espera.dados.dados.total_estimado_centavos, 50000);
  assert.equal(espera.dados.dados.itens[0].nome, "Paracetamol 500 mg");
  ctx.espera = espera.dados.dados.id;

  const lista = await pedir("GET", "/api/vendas/espera", { token: ctx.token });
  assert.equal(lista.status, 200);
  assert.ok(lista.dados.dados.some((e) => e.id === ctx.espera));

  const retomada = await pedir("POST", `/api/vendas/espera/${ctx.espera}/retomar`, { token: ctx.token });
  assert.equal(retomada.status, 200, JSON.stringify(retomada.dados));
  assert.equal(retomada.dados.dados.estado, "retomada");
  assert.equal(retomada.dados.dados.retomada_por, ctx.utilizador);

  const segunda = await pedir("POST", `/api/vendas/espera/${ctx.espera}/retomar`, { token: ctx.token });
  assert.equal(segunda.status, 409);
});

test("operacao offline e sincronizacao nao duplicam vendas", async () => {
  const operacaoId = opId("offline");
  const corpo = {
    operacaoId, origem: "offline",
    itens: [{ medicamentoId: ctx.medA, quantidade: 1 }],
    pagamentos: [{ metodo: "dinheiro", valorCentavos: 25000 }],
  };
  const offline = await pedir("POST", "/api/vendas", { token: ctx.token, corpo });
  assert.equal(offline.status, 201, JSON.stringify(offline.dados));
  assert.equal(offline.dados.dados.origem, "offline");
  assert.ok(offline.dados.dados.sincronizada_em);

  const repetida = await pedir("POST", "/api/vendas", { token: ctx.token, corpo });
  assert.equal(repetida.status, 200);
  assert.equal(repetida.dados.dados.duplicada, true);
  assert.equal(repetida.dados.dados.id, offline.dados.dados.id);

  const sincronizacao = await pedir("POST", "/api/sync/operacoes", {
    token: ctx.token,
    corpo: {
      dispositivo: { identificador: "pos-teste-1", nome: "POS Balcao 1", plataforma: "web" },
      operacoes: [{ operacaoId, tipo: "venda", itens: corpo.itens, pagamentos: corpo.pagamentos }],
    },
  });
  assert.equal(sincronizacao.status, 200, JSON.stringify(sincronizacao.dados));
  assert.equal(sincronizacao.dados.resultados[0].estado, "duplicada");
  assert.equal(sincronizacao.dados.resultados[0].resultado.vendaId, offline.dados.dados.id);

  const estado = await pedir("GET", "/api/sync/estado", { token: ctx.token });
  assert.equal(estado.status, 200);
});

test("duas vendas simultaneas da ultima unidade nao deixam stock negativo", async () => {
  const corpo = {
    operacaoId: opId("concorrencia"),
    itens: [{ medicamentoId: ctx.medConcorrencia, quantidade: 1 }],
    pagamentos: [{ metodo: "dinheiro", valorCentavos: 25000 }],
  };
  const [primeira, segunda] = await Promise.all([
    pedir("POST", "/api/vendas", { token: ctx.token, corpo }),
    pedir("POST", "/api/vendas", { token: ctx.token, corpo: { ...corpo, operacaoId: opId("concorrencia-2") } }),
  ]);
  const estados = [primeira.status, segunda.status].sort((a, b) => a - b);
  assert.deepEqual(estados, [201, 409], JSON.stringify([primeira.dados, segunda.dados]));
  const lotes = await pedir("GET", `/api/pos/lotes/${ctx.medConcorrencia}`, { token: ctx.token, filial: ctx.filial });
  assert.equal(lotes.dados.dados.length, 0);
});

test("dados de vendas ficam isolados entre farmacias", async () => {
  const outra = await pedir("POST", "/api/auth/registo", {
    corpo: {
      empresaNome: "Farmacia Isolada", nome: "Gestor Isolado",
      email: "isolada@teste.ao", palavraPasse: "LUGAFARMA2027",
    },
  });
  assert.equal(outra.status, 201);
  const tokenB = outra.dados.token;
  ctx.tokenB = tokenB;

  const vendaAlheia = await pedir("GET", `/api/vendas/${ctx.vendas.b}`, { token: tokenB });
  assert.equal(vendaAlheia.status, 404);

  const clienteAlheio = await pedir("GET", `/api/vendas/clientes/${ctx.cliente}/historico`, { token: tokenB });
  assert.equal(clienteAlheio.status, 404);

  const venderProdutoAlheio = await pedir("POST", "/api/vendas", {
    token: tokenB,
    corpo: { operacaoId: opId("isolada"), itens: [{ medicamentoId: ctx.medA, quantidade: 1 }], pagamentos: [{ metodo: "dinheiro", valorCentavos: 25000 }] },
  });
  assert.equal(venderProdutoAlheio.status, 400);

  const painelB = await pedir("GET", "/api/vendas/painel", { token: tokenB });
  assert.equal(painelB.status, 200);
  assert.equal(painelB.dados.dados.periodo_resumo.transaccoes, 0);
  assert.equal(painelB.dados.dados.periodo_resumo.total, 0);
  assert.equal(painelB.dados.dados.ticket_medio_centavos, 0);
  assert.deepEqual(painelB.dados.dados.produtos_mais_vendidos, []);
});

test("perfil de caixa vende mas nao anula, devolve nem confirma pagamentos", async () => {
  const utilizador = await pedir("POST", "/api/utilizadores", {
    token: ctx.token,
    corpo: {
      nome: "Operador Caixa POS", email: "caixa-pos@teste.ao",
      papel: "operador_caixa", palavraPasse: "CaixaFarma2027", filialIds: [ctx.filial],
    },
  });
  assert.equal(utilizador.status, 201, JSON.stringify(utilizador.dados));
  const login = await pedir("POST", "/api/auth/login", {
    corpo: { email: "caixa-pos@teste.ao", palavraPasse: "CaixaFarma2027" },
  });
  assert.equal(login.status, 200, JSON.stringify(login.dados));
  const tokenCaixa = login.dados.token;

  const venda = await pedir("POST", "/api/vendas", {
    token: tokenCaixa,
    corpo: { operacaoId: opId("caixa"), itens: [{ medicamentoId: ctx.medA, quantidade: 1 }], pagamentos: [{ metodo: "dinheiro", valorCentavos: 25000 }] },
  });
  assert.equal(venda.status, 201, JSON.stringify(venda.dados));

  const anular = await pedir("POST", `/api/vendas/${venda.dados.dados.id}/anular`, {
    token: tokenCaixa, corpo: { motivo: "Tentativa sem permissao" },
  });
  assert.equal(anular.status, 403);

  const devolver = await pedir("POST", `/api/vendas/${venda.dados.dados.id}/devolucoes`, {
    token: tokenCaixa, corpo: { motivo: "Tentativa sem permissao", itens: [] },
  });
  assert.equal(devolver.status, 403);

  const confirmar = await pedir("POST", `/api/vendas/${ctx.vendas.c}/pagamentos/${ctx.pagamentoC}/confirmar`, {
    token: tokenCaixa,
  });
  assert.equal(confirmar.status, 403);

  const documento = await pedir("POST", `/api/vendas/${venda.dados.dados.id}/documento`, {
    token: tokenCaixa, corpo: { tipo: "factura_recibo", adquirenteNome: "Consumidor final", regimeCodigo: "NOR" },
  });
  assert.equal(documento.status, 403);

  const controlado = await pedir("POST", "/api/vendas", {
    token: tokenCaixa,
    corpo: { operacaoId: opId("caixa-controlado"), itens: [{ medicamentoId: ctx.medControlado, quantidade: 1 }], pagamentos: [{ metodo: "dinheiro", valorCentavos: 50000 }] },
  });
  assert.equal(controlado.status, 403);
});

test("painel de vendas apresenta dados reais e exporta base para PDF/Excel", async () => {
  const painel = await pedir("GET", `/api/vendas/painel?desde=2000-01-01&ate=${futuro(1)}`, { token: ctx.token });
  assert.equal(painel.status, 200, JSON.stringify(painel.dados));
  const dados = painel.dados.dados;
  assert.ok(dados.periodo_resumo.transaccoes >= 6);
  assert.ok(dados.periodo_resumo.total > 0);
  assert.ok(dados.ticket_medio_centavos > 0);
  assert.ok(dados.metodos_pagamento.some((m) => m.metodo === "dinheiro"));
  assert.ok(dados.operadores.length >= 2);
  assert.equal(dados.devolucoes.total, 1);
  assert.equal(dados.devolucoes.valor, 50000);
  assert.equal(dados.pendentes.total, 0);
  assert.ok(dados.serie_diaria.length >= 1);
  assert.ok(dados.produtos_mais_vendidos.length >= 1);
});
