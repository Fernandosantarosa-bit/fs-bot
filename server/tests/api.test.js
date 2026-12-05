import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/teste-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-de-teste-exclusivo";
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

const id = (prefixo) => `${prefixo}-${Math.random().toString(36).slice(2, 10)}`;
const contexto = {};

test("registo cria empresa, filial e proprietario", async () => {
  const resposta = await pedir("POST", "/api/auth/registo", {
    corpo: {
      empresaNome: "Farmacia Teste", nome: "Gestor Teste",
      email: "gestor@teste.ao", palavraPasse: "LUGAFARMA2026",
    },
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
  assert.ok(resposta.dados.token);
  assert.equal(resposta.dados.papel, "proprietario");
  assert.equal(resposta.dados.filiais.length, 1);
  contexto.token = resposta.dados.token;
  contexto.filial = resposta.dados.filial_id;
});

test("credenciais invalidas sao rejeitadas", async () => {
  const resposta = await pedir("POST", "/api/auth/login", {
    corpo: { email: "gestor@teste.ao", palavraPasse: "errada1234" },
  });
  assert.equal(resposta.status, 401);
});

test("acesso sem token e bloqueado", async () => {
  const resposta = await pedir("GET", "/api/medicamentos");
  assert.equal(resposta.status, 401);
});

test("cria categoria e medicamento", async () => {
  const categoria = await pedir("POST", "/api/categorias", {
    token: contexto.token, corpo: { nome: "Analgesicos", descricao: "Dor e febre" },
  });
  assert.equal(categoria.status, 201, JSON.stringify(categoria.dados));
  contexto.categoria = categoria.dados.dados.id;

  const medicamento = await pedir("POST", "/api/medicamentos", {
    token: contexto.token,
    corpo: {
      nome: "Paracetamol 500 mg", dci: "Paracetamol", codigoBarras: "7890000000011",
      categoriaId: contexto.categoria, precoCompraCentavos: 10000, precoVendaCentavos: 25000,
      stockMinimo: 5, dosagem: "500 mg",
    },
  });
  assert.equal(medicamento.status, 201, JSON.stringify(medicamento.dados));
  contexto.medicamento = medicamento.dados.dados.id;
});

test("medicamento invalido e validado", async () => {
  const resposta = await pedir("POST", "/api/medicamentos", { token: contexto.token, corpo: { nome: "" } });
  assert.equal(resposta.status, 400);
});

test("compra recebida gera stock por lote", async () => {
  const fornecedor = await pedir("POST", "/api/fornecedores", {
    token: contexto.token, corpo: { nome: "Fornecedor Teste", nif: "5000000001" },
  });
  assert.equal(fornecedor.status, 201);
  const fornecedorId = fornecedor.dados.dados.id;

  const compra = await pedir("POST", "/api/compras", {
    token: contexto.token,
    corpo: {
      fornecedorId,
      itens: [{
        medicamentoId: contexto.medicamento, quantidade: 10, precoCentavos: 10000,
        numeroLote: "LT-A", dataValidade: "2027-06-30",
      }, {
        medicamentoId: contexto.medicamento, quantidade: 10, precoCentavos: 10000,
        numeroLote: "LT-B", dataValidade: "2028-01-31",
      }],
    },
  });
  assert.equal(compra.status, 201, JSON.stringify(compra.dados));

  const recebida = await pedir("POST", `/api/compras/${compra.dados.dados.id}/receber`, { token: contexto.token });
  assert.equal(recebida.status, 200, JSON.stringify(recebida.dados));
  assert.equal(recebida.dados.dados.estado, "recebida");

  const stock = await pedir("GET", "/api/stock", { token: contexto.token });
  const linha = stock.dados.dados.find((m) => m.id === contexto.medicamento);
  assert.equal(linha.stock_valido, 20);
});

test("venda aplica FEFO e actualiza stock", async () => {
  const venda = await pedir("POST", "/api/vendas", {
    token: contexto.token,
    corpo: {
      operacaoId: id("op"),
      itens: [{ medicamentoId: contexto.medicamento, quantidade: 12 }],
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 300000 }],
    },
  });
  assert.equal(venda.status, 201, JSON.stringify(venda.dados));
  const dados = venda.dados.dados;
  assert.equal(dados.total_centavos, 300000);
  assert.equal(dados.troco_centavos, 0);
  const loteInicial = dados.itens.find((i) => i.numero_lote === "LT-A");
  assert.equal(loteInicial.quantidade, 10, "o lote que expira primeiro deve sair primeiro");
  const loteSeguinte = dados.itens.find((i) => i.numero_lote === "LT-B");
  assert.equal(loteSeguinte.quantidade, 2);
  contexto.venda = dados.id;

  const stock = await pedir("GET", "/api/stock/medicamento/" + contexto.medicamento, { token: contexto.token });
  const total = stock.dados.dados.lotes.reduce((soma, l) => soma + l.quantidade, 0);
  assert.equal(total, 8);
});

test("venda repetida com o mesmo operacaoId nao duplica", async () => {
  const operacaoId = id("op-idem");
  const corpo = {
    operacaoId,
    itens: [{ medicamentoId: contexto.medicamento, quantidade: 1 }],
    pagamentos: [{ metodo: "dinheiro", valorCentavos: 25000 }],
  };
  const primeira = await pedir("POST", "/api/vendas", { token: contexto.token, corpo });
  const segunda = await pedir("POST", "/api/vendas", { token: contexto.token, corpo });
  assert.equal(primeira.status, 201);
  assert.equal(segunda.status, 200);
  assert.equal(segunda.dados.dados.id, primeira.dados.dados.id);
  assert.equal(segunda.dados.dados.duplicada, true);

  const stock = await pedir("GET", "/api/stock/medicamento/" + contexto.medicamento, { token: contexto.token });
  assert.equal(stock.dados.dados.lotes.reduce((s, l) => s + l.quantidade, 0), 7);
});

test("stock insuficiente e rejeitado", async () => {
  const resposta = await pedir("POST", "/api/vendas", {
    token: contexto.token,
    corpo: {
      operacaoId: id("op-sem-stock"),
      itens: [{ medicamentoId: contexto.medicamento, quantidade: 500 }],
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 99999999 }],
    },
  });
  assert.equal(resposta.status, 409);
  assert.equal(resposta.dados.detalhes.codigo, "STOCK_INSUFICIENTE");
});

test("medicamento vencido nao pode ser vendido", async () => {
  const medicamento = await pedir("POST", "/api/medicamentos", {
    token: contexto.token,
    corpo: { nome: "Xarope Vencido", precoVendaCentavos: 15000 },
  });
  const medicamentoVencido = medicamento.dados.dados.id;
  const fornecedor = await pedir("GET", "/api/fornecedores", { token: contexto.token });
  const fornecedorId = fornecedor.dados.dados[0].id;

  const compra = await pedir("POST", "/api/compras", {
    token: contexto.token,
    corpo: {
      fornecedorId,
      itens: [{
        medicamentoId: medicamentoVencido, quantidade: 5, precoCentavos: 5000,
        numeroLote: "LT-VENCIDO", dataValidade: "2020-01-01",
      }],
    },
  });
  await pedir("POST", `/api/compras/${compra.dados.dados.id}/receber`, { token: contexto.token });

  const venda = await pedir("POST", "/api/vendas", {
    token: contexto.token,
    corpo: {
      operacaoId: id("op-vencido"),
      itens: [{ medicamentoId: medicamentoVencido, quantidade: 1 }],
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 15000 }],
    },
  });
  assert.equal(venda.status, 409);

  const alertas = await pedir("GET", "/api/stock/alertas", { token: contexto.token });
  assert.ok(alertas.dados.vencidos.some((l) => l.numero_lote === "LT-VENCIDO"));
});

test("anulacao repoe stock e mantem historico", async () => {
  const anulacao = await pedir("POST", `/api/vendas/${contexto.venda}/anular`, {
    token: contexto.token, corpo: { motivo: "Erro de registo no balcao" },
  });
  assert.equal(anulacao.status, 200, JSON.stringify(anulacao.dados));
  assert.equal(anulacao.dados.dados.estado, "anulada");

  const stock = await pedir("GET", "/api/stock/medicamento/" + contexto.medicamento, { token: contexto.token });
  assert.equal(stock.dados.dados.lotes.reduce((s, l) => s + l.quantidade, 0), 19);

  const lista = await pedir("GET", "/api/vendas", { token: contexto.token });
  assert.ok(lista.dados.dados.some((v) => v.id === contexto.venda && v.estado === "anulada"));
});

test("permissoes: operador de caixa nao gere medicamentos", async () => {
  const criado = await pedir("POST", "/api/utilizadores", {
    token: contexto.token,
    corpo: { nome: "Operador Caixa", email: "caixa@teste.ao", papel: "operador_caixa", palavraPasse: "LUGAFARMA2026" },
  });
  assert.equal(criado.status, 201, JSON.stringify(criado.dados));

  const login = await pedir("POST", "/api/auth/login", {
    corpo: { email: "caixa@teste.ao", palavraPasse: "LUGAFARMA2026" },
  });
  assert.equal(login.status, 200);
  const tokenCaixa = login.dados.token;

  const proibido = await pedir("POST", "/api/medicamentos", { token: tokenCaixa, corpo: { nome: "Proibido" } });
  assert.equal(proibido.status, 403);

  const venda = await pedir("POST", "/api/vendas", {
    token: tokenCaixa,
    corpo: {
      operacaoId: id("op-caixa"),
      itens: [{ medicamentoId: contexto.medicamento, quantidade: 1 }],
      pagamentos: [{ metodo: "multicaixa", valorCentavos: 25000 }],
    },
  });
  assert.equal(venda.status, 201, JSON.stringify(venda.dados));

  const anular = await pedir("POST", `/api/vendas/${venda.dados.dados.id}/anular`, {
    token: tokenCaixa, corpo: { motivo: "tentativa sem permissao" },
  });
  assert.equal(anular.status, 403);

  const auditoria = await pedir("GET", "/api/auditoria", { token: tokenCaixa });
  assert.equal(auditoria.status, 403);
});

test("desconto acima do limite exige autorizacao", async () => {
  const resposta = await pedir("POST", "/api/vendas", {
    token: contexto.token,
    corpo: {
      operacaoId: id("op-desconto"),
      itens: [{ medicamentoId: contexto.medicamento, quantidade: 2 }],
      descontoCentavos: 20000,
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 30000 }],
    },
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
});

test("isolamento entre empresas", async () => {
  const outra = await pedir("POST", "/api/auth/registo", {
    corpo: {
      empresaNome: "Farmacia Rival", nome: "Outro Gestor",
      email: "outro@teste.ao", palavraPasse: "LUGAFARMA2026",
    },
  });
  const medicamentos = await pedir("GET", "/api/medicamentos", { token: outra.dados.token });
  assert.equal(medicamentos.status, 200);
  assert.equal(medicamentos.dados.dados.length, 0);

  const vendaCruzada = await pedir("GET", `/api/vendas/${contexto.venda}`, { token: outra.dados.token });
  assert.equal(vendaCruzada.status, 404);
});

test("sincronizacao offline e idempotente", async () => {
  const operacao = {
    operacaoId: id("offline"),
    itens: [{ medicamentoId: contexto.medicamento, quantidade: 1 }],
    pagamentos: [{ metodo: "dinheiro", valorCentavos: 25000 }],
  };
  const envio = await pedir("POST", "/api/sync/operacoes", {
    token: contexto.token,
    corpo: { dispositivo: { identificador: "tablet-teste", nome: "Tablet Balcao" }, operacoes: [operacao] },
  });
  assert.equal(envio.status, 200, JSON.stringify(envio.dados));
  assert.equal(envio.dados.resultados[0].estado, "aplicada");

  const reenvio = await pedir("POST", "/api/sync/operacoes", {
    token: contexto.token,
    corpo: { dispositivo: { identificador: "tablet-teste" }, operacoes: [operacao] },
  });
  assert.equal(reenvio.dados.resultados[0].estado, "duplicada");

  const estado = await pedir("GET", "/api/sync/estado", { token: contexto.token });
  assert.equal(estado.dados.dispositivos.length, 1);
});

test("dashboard e relatorios respondem com dados reais", async () => {
  const dashboard = await pedir("GET", "/api/relatorios/dashboard", { token: contexto.token });
  assert.equal(dashboard.status, 200, JSON.stringify(dashboard.dados));
  assert.equal(dashboard.dados.serie.length, 14);
  assert.ok(dashboard.dados.hoje.vendas >= 1);

  const relatorio = await pedir("GET", "/api/relatorios/vendas", { token: contexto.token });
  assert.equal(relatorio.status, 200);
  assert.ok(relatorio.dados.resumo.total_centavos > 0);
});

test("auditoria registou as operacoes", async () => {
  const resposta = await pedir("GET", "/api/auditoria", { token: contexto.token });
  assert.equal(resposta.status, 200);
  const acoes = resposta.dados.dados.map((r) => r.acao);
  for (const esperada of ["criar", "vender", "anular", "login"]) {
    assert.ok(acoes.includes(esperada), `auditoria sem a accao "${esperada}"`);
  }
});

test("caixa abre, recebe venda e fecha com resumo", async () => {
  const aberta = await pedir("POST", "/api/caixas/abrir", {
    token: contexto.token, corpo: { saldoInicialCentavos: 100000 },
  });
  assert.equal(aberta.status, 201, JSON.stringify(aberta.dados));
  const caixaId = aberta.dados.dados.id;

  await pedir("POST", "/api/vendas", {
    token: contexto.token,
    corpo: {
      caixaId,
      operacaoId: id("op-caixa-turno"),
      itens: [{ medicamentoId: contexto.medicamento, quantidade: 1 }],
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 25000 }],
    },
  });

  const resumo = await pedir("GET", `/api/caixas/${caixaId}/resumo`, { token: contexto.token });
  assert.equal(resumo.dados.dados.total_dinheiro_centavos, 25000);

  const fecho = await pedir("POST", `/api/caixas/${caixaId}/fechar`, { token: contexto.token, corpo: {} });
  assert.equal(fecho.status, 200);
  assert.equal(fecho.dados.dados.estado, "fechada");
  assert.equal(fecho.dados.dados.saldo_final_centavos, 125000);
});

test("painel devolve indicadores coerentes com os dados reais", async () => {
  const resposta = await pedir("GET", "/api/painel", { token: contexto.token, filial: contexto.filial });
  assert.equal(resposta.status, 200);
  assert.ok(typeof resposta.dados.vendas_dia.total_centavos === "number");
  assert.ok(resposta.dados.produtos.disponiveis >= 0);
  assert.equal(resposta.dados.serie_14d.length, 14);
  assert.ok(Array.isArray(resposta.dados.actividade));
});

test("seguradora, despesa e tesouraria funcionam em conjunto", async () => {
  const seguradora = await pedir("POST", "/api/seguradoras", {
    token: contexto.token,
    corpo: { nome: "Seguradora Teste", percentagemPadrao: 40 },
  });
  assert.equal(seguradora.status, 201, JSON.stringify(seguradora.dados));

  const despesa = await pedir("POST", "/api/despesas", {
    token: contexto.token,
    filial: contexto.filial,
    corpo: { categoria: "Instalações", descricao: "Renda", valorCentavos: 125000, dataDespesa: "2026-11-30" },
  });
  assert.equal(despesa.status, 201, JSON.stringify(despesa.dados));

  const resumo = await pedir("GET", "/api/tesouraria/resumo?dias=365", { token: contexto.token, filial: contexto.filial });
  assert.equal(resumo.status, 200);
  assert.equal(resumo.dados.despesas.total_centavos, 125000);
});

test("receita e registada e pode ser dispensada", async () => {
  const criacao = await pedir("POST", "/api/receitas", {
    token: contexto.token,
    corpo: { medicoNome: "Dr. Teste", dataEmissao: "2026-11-28" },
  });
  assert.equal(criacao.status, 201, JSON.stringify(criacao.dados));
  assert.match(criacao.dados.dados.numero, /^RCT-/);

  const actualizacao = await pedir("PATCH", `/api/receitas/${criacao.dados.dados.id}`, {
    token: contexto.token,
    corpo: { estado: "dispensada" },
  });
  assert.equal(actualizacao.status, 200);
  assert.equal(actualizacao.dados.dados.estado, "dispensada");
});

test("LUGAFARMA IA analisa apenas dados reais", async () => {
  const resposta = await pedir("GET", "/api/ia/insights", { token: contexto.token });
  assert.equal(resposta.status, 200);
  assert.equal(resposta.dados.tipo_analise, "deterministica");
  assert.ok(Array.isArray(resposta.dados.insights));
  assert.ok(resposta.dados.base.produtos >= 1);
});

test("importacao cria registos e reporta linhas invalidas", async () => {
  const resposta = await pedir("POST", "/api/importacao/clientes", {
    token: contexto.token,
    corpo: {
      linhas: [
        { nome: "Cliente Importado", telefone: "923000111" },
        { telefone: "923000222" },
      ],
    },
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
  assert.equal(resposta.dados.inseridos, 1);
  assert.equal(resposta.dados.ignorados, 1);
});

test("contabilidade e controlado por permissao", async () => {
  const utilizador = await pedir("POST", "/api/utilizadores", {
    token: contexto.token,
    filial: contexto.filial,
    corpo: {
      nome: "Caixa Teste", email: "caixa.teste@farmgest.ao",
      palavraPasse: "LUGAFARMA2026", papel: "operador_caixa",
    },
  });
  assert.ok([201, 200].includes(utilizador.status), JSON.stringify(utilizador.dados));

  const sessao = await pedir("POST", "/api/auth/login", {
    corpo: { email: "caixa.teste@farmgest.ao", palavraPasse: "LUGAFARMA2026" },
  });
  assert.equal(sessao.status, 200, JSON.stringify(sessao.dados));

  const negado = await pedir("GET", "/api/contabilidade/resumo", { token: sessao.dados.token });
  assert.equal(negado.status, 403);

  const permitido = await pedir("GET", "/api/painel", { token: sessao.dados.token });
  assert.equal(permitido.status, 200);
});
