import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/teste-compras-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-de-teste-compras";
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
  return { status: resposta.status, dados, cabecalhos: resposta.headers };
}

const ctx = {};

test("prepara empresa, produto e fornecedor com validacao de NIF", async () => {
  const registo = await pedir("POST", "/api/auth/registo", {
    corpo: {
      empresaNome: "Farmacia Compras", nome: "Gestor Compras",
      email: "compras@teste.ao", palavraPasse: "LUGAFARMA2026",
    },
  });
  assert.equal(registo.status, 201, JSON.stringify(registo.dados));
  ctx.token = registo.dados.token;
  ctx.filial = registo.dados.filial_id;

  const categoria = await pedir("POST", "/api/categorias", {
    token: ctx.token, corpo: { nome: "Antibioticos" },
  });
  const medicamento = await pedir("POST", "/api/medicamentos", {
    token: ctx.token,
    corpo: {
      nome: "Amoxicilina 500 mg", codigoBarras: "7890000000999",
      categoriaId: categoria.dados.dados.id, precoCompraCentavos: 8000, precoVendaCentavos: 15000,
    },
  });
  assert.equal(medicamento.status, 201, JSON.stringify(medicamento.dados));
  ctx.medicamento = medicamento.dados.dados.id;

  const fornecedor = await pedir("POST", "/api/fornecedores", {
    token: ctx.token,
    corpo: {
      nome: "MedSupply Angola", razaoSocial: "MedSupply Angola, Lda", nif: "5417000123",
      telefone: "+244923000111", email: "geral@medsupply.ao", pais: "Angola",
      pessoaContacto: "Ana Silva", condicoesPagamento: "30 dias", prazoEntregaDias: 7,
    },
  });
  assert.equal(fornecedor.status, 201, JSON.stringify(fornecedor.dados));
  ctx.fornecedor = fornecedor.dados.dados.id;
  assert.equal(fornecedor.dados.dados.pais, "Angola");

  const duplicado = await pedir("POST", "/api/fornecedores", {
    token: ctx.token, corpo: { nome: "Outro nome", nif: "5417000123" },
  });
  assert.equal(duplicado.status, 409, "NIF duplicado deve ser rejeitado");
});

test("requisicao e aprovada e convertida em encomenda", async () => {
  const requisicao = await pedir("POST", "/api/compras/requisicoes", {
    token: ctx.token,
    corpo: {
      fornecedorId: ctx.fornecedor,
      prazoEntrega: "2027-01-15",
      observacoes: "Reposicao trimestral",
      itens: [{ medicamentoId: ctx.medicamento, quantidade: 10, precoCentavos: 10000, ivaPercentagem: 14 }],
    },
  });
  assert.equal(requisicao.status, 201, JSON.stringify(requisicao.dados));
  assert.equal(requisicao.dados.dados.estado, "pendente");
  assert.match(requisicao.dados.dados.numero, /^REQ-/);
  ctx.requisicao = requisicao.dados.dados.id;

  const conversaoAntes = await pedir("POST", `/api/compras/requisicoes/${ctx.requisicao}/ordem`, {
    token: ctx.token, corpo: {},
  });
  assert.equal(conversaoAntes.status, 409, "Requisicao nao aprovada nao pode gerar encomenda");

  const aprovada = await pedir("POST", `/api/compras/requisicoes/${ctx.requisicao}/aprovar`, {
    token: ctx.token, corpo: {},
  });
  assert.equal(aprovada.status, 200, JSON.stringify(aprovada.dados));
  assert.equal(aprovada.dados.dados.estado, "aprovada");

  const ordem = await pedir("POST", `/api/compras/requisicoes/${ctx.requisicao}/ordem`, {
    token: ctx.token, corpo: { operacaoId: "conv-req-1" },
  });
  assert.equal(ordem.status, 201, JSON.stringify(ordem.dados));
  assert.equal(ordem.dados.dados.estado, "pendente");
  assert.match(ordem.dados.dados.numero, /^CMP-/);
  assert.equal(ordem.dados.dados.total_centavos, 114000);
  ctx.ordem = ordem.dados.dados.id;
  ctx.item = ordem.dados.dados.itens[0].id;

  const repetida = await pedir("POST", `/api/compras/requisicoes/${ctx.requisicao}/ordem`, {
    token: ctx.token, corpo: { operacaoId: "conv-req-1" },
  });
  assert.equal(repetida.status, 200);
  assert.equal(repetida.dados.dados.duplicada, true, "Conversao repetida nao deve duplicar encomenda");
});

test("recepcao parcial cria lote e entrada de stock sem duplicar", async () => {
  const parcial = await pedir("POST", "/api/compras/recepcoes", {
    token: ctx.token,
    corpo: {
      ordemId: ctx.ordem,
      operacaoId: "rec-parcial-1",
      documento: "GR 2026/01",
      itens: [{
        itemId: ctx.item, quantidadeRecebida: 5, numeroLote: "AMX-001",
        dataFabrico: "2026-06-01", dataValidade: "2028-06-30", custoUnitarioCentavos: 9500,
      }],
    },
  });
  assert.equal(parcial.status, 201, JSON.stringify(parcial.dados));
  assert.equal(parcial.dados.dados.ordem.estado, "parcial");
  assert.equal(parcial.dados.dados.ordem.itens[0].quantidade_recebida, 5);
  ctx.lote = parcial.dados.dados.recepcao.itens[0].lote_id;
  assert.ok(ctx.lote);

  const stock = await pedir("GET", "/api/stock", { token: ctx.token });
  const linha = stock.dados.dados.find((m) => m.id === ctx.medicamento);
  assert.equal(Number(linha.stock_total), 5);
  assert.equal(Number(linha.stock_valido), 5);

  const repetida = await pedir("POST", "/api/compras/recepcoes", {
    token: ctx.token,
    corpo: {
      ordemId: ctx.ordem, operacaoId: "rec-parcial-1",
      itens: [{ itemId: ctx.item, quantidadeRecebida: 5, numeroLote: "AMX-001", dataValidade: "2028-06-30" }],
    },
  });
  assert.equal(repetida.status, 200);
  assert.equal(repetida.dados.dados.duplicada, true);

  const stockDepois = await pedir("GET", "/api/stock", { token: ctx.token });
  const linhaDepois = stockDepois.dados.dados.find((m) => m.id === ctx.medicamento);
  assert.equal(Number(linhaDepois.stock_total), 5, "Recepcao duplicada nao pode somar stock");

  const excesso = await pedir("POST", "/api/compras/recepcoes", {
    token: ctx.token,
    corpo: {
      ordemId: ctx.ordem, operacaoId: "rec-excesso",
      itens: [{ itemId: ctx.item, quantidadeRecebida: 50, numeroLote: "AMX-001", dataValidade: "2028-06-30" }],
    },
  });
  assert.equal(excesso.status, 409, "Nao pode receber acima do pendente");
});

test("segunda entrega completa a encomenda e associa fornecedor ao lote", async () => {
  const total = await pedir("POST", "/api/compras/recepcoes", {
    token: ctx.token,
    corpo: {
      ordemId: ctx.ordem, operacaoId: "rec-final",
      itens: [{
        itemId: ctx.item, quantidadeRecebida: 4, quantidadeDanificada: 1,
        numeroLote: "AMX-002", dataValidade: "2029-01-31", custoUnitarioCentavos: 9600,
      }],
    },
  });
  assert.equal(total.status, 201, JSON.stringify(total.dados));
  assert.equal(total.dados.dados.ordem.estado, "recebida");
  assert.equal(total.dados.dados.ordem.itens[0].quantidade_recebida, 10);

  const detalhe = await pedir("GET", `/api/compras/ordens/${ctx.ordem}`, { token: ctx.token });
  assert.equal(detalhe.dados.dados.rececoes.length, 2);
  assert.equal(detalhe.dados.dados.itens[0].quantidade_danificada, 1);

  const stock = await pedir("GET", "/api/stock", { token: ctx.token });
  const linha = stock.dados.dados.find((m) => m.id === ctx.medicamento);
  assert.equal(Number(linha.stock_total), 9, "Produto danificado nao entra no stock disponivel");
});

test("factura do fornecedor e pagamentos parciais sem duplicar lancamentos", async () => {
  const fatura = await pedir("POST", "/api/compras/faturas", {
    token: ctx.token,
    corpo: {
      fornecedorId: ctx.fornecedor, compraId: ctx.ordem, numero: "FT 2026/001",
      numeroFornecedor: "MS-2026-001", dataEmissao: "2026-12-01", dataVencimento: "2026-12-31",
      subtotalCentavos: 100000, impostoCentavos: 14000, anexoNome: "factura.pdf",
    },
  });
  assert.equal(fatura.status, 201, JSON.stringify(fatura.dados));
  assert.equal(fatura.dados.dados.total_centavos, 114000);
  assert.equal(fatura.dados.dados.estado_pagamento, "pendente");
  ctx.fatura = fatura.dados.dados.id;

  const duplicada = await pedir("POST", "/api/compras/faturas", {
    token: ctx.token,
    corpo: { fornecedorId: ctx.fornecedor, numero: "ft 2026/001", dataEmissao: "2026-12-01", subtotalCentavos: 1000 },
  });
  assert.equal(duplicada.status, 409, "Numero de factura duplicado deve ser rejeitado");

  const parcial = await pedir("POST", "/api/compras/pagamentos", {
    token: ctx.token,
    corpo: {
      faturaId: ctx.fatura, valorCentavos: 57000, dataPagamento: "2026-12-02",
      metodo: "transferencia", referencia: "TRF-001", operacaoId: "pag-1",
    },
  });
  assert.equal(parcial.status, 201, JSON.stringify(parcial.dados));
  assert.equal(parcial.dados.dados.fatura.estado_pagamento, "parcial");
  assert.equal(parcial.dados.dados.fatura.saldo_centavos, 57000);

  const repetido = await pedir("POST", "/api/compras/pagamentos", {
    token: ctx.token,
    corpo: { faturaId: ctx.fatura, valorCentavos: 57000, dataPagamento: "2026-12-02", metodo: "transferencia", operacaoId: "pag-1" },
  });
  assert.equal(repetido.status, 200);
  assert.equal(repetido.dados.dados.duplicada, true);

  const excesso = await pedir("POST", "/api/compras/pagamentos", {
    token: ctx.token,
    corpo: { faturaId: ctx.fatura, valorCentavos: 60000, dataPagamento: "2026-12-02", metodo: "dinheiro" },
  });
  assert.equal(excesso.status, 409, "Pagamento acima do saldo deve ser rejeitado");

  const final = await pedir("POST", "/api/compras/pagamentos", {
    token: ctx.token,
    corpo: { faturaId: ctx.fatura, valorCentavos: 57000, dataPagamento: "2026-12-02", metodo: "dinheiro", operacaoId: "pag-2" },
  });
  assert.equal(final.status, 201);
  assert.equal(final.dados.dados.fatura.estado_pagamento, "paga");
  assert.equal(final.dados.dados.fatura.saldo_centavos, 0);

  const contabilidade = await pedir("GET", "/api/contabilidade/resumo", { token: ctx.token });
  assert.equal(contabilidade.status, 200);
  const corpoContabilidade = JSON.stringify(contabilidade.dados);
  assert.match(corpoContabilidade, /Compras - fornecedores/, "O pagamento deve aparecer na contabilidade");
  assert.match(corpoContabilidade, /114000/, "O valor pago deve aparecer uma unica vez");

  const fornecedores = await pedir("GET", "/api/compras/fornecedores", { token: ctx.token });
  const fornecedor = fornecedores.dados.dados.find((f) => f.id === ctx.fornecedor);
  assert.equal(Number(fornecedor.saldo_divida_centavos), 0);
  assert.equal(Number(fornecedor.total_pago_centavos), 114000);
});

test("devolucao ao fornecedor reduz stock e impede quantidades invalidas", async () => {
  const devolucao = await pedir("POST", "/api/compras/devolucoes", {
    token: ctx.token,
    corpo: {
      fornecedorId: ctx.fornecedor, compraId: ctx.ordem, motivoTipo: "danificado",
      motivo: "Embalagens danificadas na entrega", documento: "DEV-001", operacaoId: "dev-1",
      itens: [{ loteId: ctx.lote, quantidade: 2 }],
    },
  });
  assert.equal(devolucao.status, 201, JSON.stringify(devolucao.dados));
  assert.equal(devolucao.dados.dados.devolucao.total_centavos, 19000);

  const stock = await pedir("GET", "/api/stock", { token: ctx.token });
  const linha = stock.dados.dados.find((m) => m.id === ctx.medicamento);
  assert.equal(Number(linha.stock_total), 7);

  const excesso = await pedir("POST", "/api/compras/devolucoes", {
    token: ctx.token,
    corpo: {
      fornecedorId: ctx.fornecedor, motivoTipo: "fora_validade", motivo: "Lote vencido",
      itens: [{ loteId: ctx.lote, quantidade: 500 }],
    },
  });
  assert.equal(excesso.status, 409, "Devolucao acima do stock deve ser rejeitada");

  const stockFinal = await pedir("GET", "/api/stock", { token: ctx.token });
  assert.equal(Number(stockFinal.dados.dados.find((m) => m.id === ctx.medicamento).stock_total), 7);
});

test("painel e relatorios usam apenas dados reais", async () => {
  const painel = await pedir("GET", "/api/compras/painel", { token: ctx.token });
  assert.equal(painel.status, 200);
  assert.equal(painel.dados.indicadores.total_compras, 1);
  assert.equal(painel.dados.indicadores.recebidas, 1);
  assert.equal(painel.dados.indicadores.divida_centavos, 0);
  assert.equal(painel.dados.produtos_mais_comprados[0].nome, "Amoxicilina 500 mg");
  assert.equal(Number(painel.dados.produtos_mais_comprados[0].quantidade), 10);

  const relatorio = await pedir("GET", "/api/compras/relatorios/produtos", { token: ctx.token });
  assert.equal(relatorio.status, 200);
  assert.equal(relatorio.dados.total_linhas, 1);

  const csv = await pedir("GET", "/api/compras/exportar/produtos?formato=csv", { token: ctx.token });
  assert.equal(csv.status, 200);
  assert.match(String(csv.cabecalhos.get("content-type")), /text\/csv/);

  const xls = await pedir("GET", "/api/compras/exportar/fornecedor?formato=xls", { token: ctx.token });
  assert.equal(xls.status, 200);
  assert.match(String(xls.cabecalhos.get("content-type")), /ms-excel/);
});

test("permissoes e isolamento entre farmacias", async () => {
  const operador = await pedir("POST", "/api/utilizadores", {
    token: ctx.token,
    corpo: {
      nome: "Operador Caixa", email: "caixa@teste.ao",
      palavraPasse: "CaixaFarma123", papel: "operador_caixa",
    },
  });
  assert.equal(operador.status, 201, JSON.stringify(operador.dados));

  const login = await pedir("POST", "/api/auth/login", {
    corpo: { email: "caixa@teste.ao", palavraPasse: "CaixaFarma123" },
  });
  assert.equal(login.status, 200, JSON.stringify(login.dados));
  const tokenCaixa = login.dados.token;

  const tentarCriar = await pedir("POST", "/api/compras/ordens", {
    token: tokenCaixa,
    corpo: { fornecedorId: ctx.fornecedor, itens: [{ medicamentoId: ctx.medicamento, quantidade: 1, precoCentavos: 100 }] },
  });
  assert.equal(tentarCriar.status, 403);

  const tentarAprovar = await pedir("POST", `/api/compras/requisicoes/${ctx.requisicao}/aprovar`, {
    token: tokenCaixa, corpo: {},
  });
  assert.equal(tentarAprovar.status, 403);

  const lerPainel = await pedir("GET", "/api/compras/painel", { token: tokenCaixa });
  assert.equal(lerPainel.status, 403, "Operador de caixa nao tem acesso ao painel de compras");

  const outra = await pedir("POST", "/api/auth/registo", {
    corpo: {
      empresaNome: "Farmacia Isolada", nome: "Dono Isolado",
      email: "isolada@teste.ao", palavraPasse: "LUGAFARMA2026",
    },
  });
  assert.equal(outra.status, 201, JSON.stringify(outra.dados));
  const tokenOutra = outra.dados.token;

  const ordemAlheia = await pedir("GET", `/api/compras/ordens/${ctx.ordem}`, { token: tokenOutra });
  assert.equal(ordemAlheia.status, 404, "Encomenda de outra empresa nao pode ser visivel");

  const fornecedoresAlheios = await pedir("GET", "/api/compras/fornecedores", { token: tokenOutra });
  assert.equal(fornecedoresAlheios.dados.dados.length, 0);

  const stockAlheio = await pedir("GET", "/api/stock", { token: tokenOutra });
  assert.equal(stockAlheio.dados.dados.length, 0);
});
