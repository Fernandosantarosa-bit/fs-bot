import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/teste-precificacao-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-de-teste-precificacao";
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

const estado = { sequencia: 0 };
const codigoBarras = () => `7893${String(++estado.sequencia).padStart(8, "0")}`;

async function novaFarmacia(nome, email) {
  const resposta = await pedir("POST", "/api/auth/registo", {
    corpo: { empresaNome: nome, nome: `Gestor ${nome}`, email, palavraPasse: "LUGAFARMA2026" },
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
  const membro = get(
    `SELECT m.empresa_id, m.utilizador_id, m.id AS membro_id
       FROM membros_empresa m JOIN utilizadores u ON u.id = m.utilizador_id
      WHERE u.email = ?`,
    [email],
  );
  return {
    token: resposta.dados.token,
    filial: resposta.dados.filial_id,
    empresa: membro.empresa_id,
    utilizador: membro.utilizador_id,
  };
}

const A = await novaFarmacia("Farmacia Precificacao A", "precificacao-a@teste.ao");
let medicamentoId;
let categoriaId;

test("configuração de precificação começa nos valores por omissão", async () => {
  const configuracao = await pedir("GET", "/api/precificacao/configuracao", { token: A.token });
  assert.equal(configuracao.status, 200, JSON.stringify(configuracao.dados));
  assert.equal(configuracao.dados.dados.lucroPadraoPercentagem, 0);
  assert.equal(configuracao.dados.dados.arredondamentoCentavos, 0);
  assert.equal(configuracao.dados.dados.arredondamentoModo, "nenhum");
});

test("empresa define percentagem padrão e arredondamento", async () => {
  const guardado = await pedir("PATCH", "/api/precificacao/configuracao", {
    token: A.token,
    corpo: { lucroPadraoPercentagem: 25, arredondamentoCentavos: 50, arredondamentoModo: "cima" },
  });
  assert.equal(guardado.status, 200, JSON.stringify(guardado.dados));
  assert.equal(guardado.dados.dados.lucroPadraoPercentagem, 25);
  assert.equal(guardado.dados.dados.arredondamentoCentavos, 50);
  assert.equal(guardado.dados.dados.arredondamentoModo, "cima");

  const configuracao = await pedir("GET", "/api/precificacao/configuracao", { token: A.token });
  assert.equal(configuracao.dados.dados.lucroPadraoPercentagem, 25);
});

test("aquisição de 1.000 Kz com 30% resulta em 1.300 Kz", async () => {
  const criado = await pedir("POST", "/api/medicamentos", {
    token: A.token,
    corpo: {
      nome: "Paracetamol 500 mg",
      codigoBarras: codigoBarras(),
      precoCompraCentavos: 100000,
      percentagemLucro: 30,
    },
  });
  assert.equal(criado.status, 201, JSON.stringify(criado.dados));
  medicamentoId = criado.dados.dados.id;
  const medicamento = criado.dados.dados;
  assert.equal(medicamento.preco_compra_centavos, 100000);
  assert.equal(medicamento.percentagem_lucro, 30);
  assert.equal(medicamento.preco_venda_centavos, 130000);
  assert.equal(medicamento.margem_percentagem, 30);
  assert.equal(medicamento.preco_ajustado_manualmente, 0);

  const simulacao = await pedir("POST", "/api/precificacao/simular", {
    token: A.token,
    corpo: { precoCompraCentavos: 100000, percentagemLucro: 30 },
  });
  assert.equal(simulacao.status, 200, JSON.stringify(simulacao.dados));
  assert.equal(simulacao.dados.dados.precoVendaCentavos, 130000);
  assert.equal(simulacao.dados.dados.lucroUnitarioCentavos, 30000);
});

test("alterar a percentagem ou o custo recalcula imediatamente o preço", async () => {
  const percentagem = await pedir("PATCH", `/api/medicamentos/${medicamentoId}`, {
    token: A.token,
    corpo: { percentagemLucro: 20 },
  });
  assert.equal(percentagem.status, 200, JSON.stringify(percentagem.dados));
  assert.equal(percentagem.dados.dados.preco_venda_centavos, 120000);

  /* Alterar apenas o custo mantém a percentagem guardada do produto. */
  const custo = await pedir("PATCH", `/api/medicamentos/${medicamentoId}`, {
    token: A.token,
    corpo: { precoCompraCentavos: 150000 },
  });
  assert.equal(custo.status, 200, JSON.stringify(custo.dados));
  assert.equal(custo.dados.dados.percentagem_lucro, 20);
  assert.equal(custo.dados.dados.preco_venda_centavos, 180000);

  const ambos = await pedir("PATCH", `/api/medicamentos/${medicamentoId}`, {
    token: A.token,
    corpo: { precoCompraCentavos: 100000, percentagemLucro: 33.33 },
  });
  assert.equal(ambos.status, 200, JSON.stringify(ambos.dados));
  assert.equal(ambos.dados.dados.preco_venda_centavos, 133350);
  assert.equal(ambos.dados.dados.margem_percentagem, 33.35);
});

test("arredondamento configurável em kwanzas", async () => {
  await pedir("PATCH", "/api/precificacao/configuracao", {
    token: A.token,
    corpo: { arredondamentoCentavos: 1000, arredondamentoModo: "cima" },
  });
  const calculado = await pedir("PATCH", `/api/medicamentos/${medicamentoId}`, {
    token: A.token,
    corpo: { precoCompraCentavos: 100000, percentagemLucro: 12.34 },
  });
  assert.equal(calculado.status, 200, JSON.stringify(calculado.dados));
  assert.equal(calculado.dados.dados.preco_venda_centavos, 113000);

  await pedir("PATCH", "/api/precificacao/configuracao", {
    token: A.token,
    corpo: { arredondamentoCentavos: 50, arredondamentoModo: "cima" },
  });
});

test("ajuste manual do preço exige permissão e fica assinalado", async () => {
  const manual = await pedir("PATCH", `/api/medicamentos/${medicamentoId}`, {
    token: A.token,
    corpo: { ajusteManualPreco: true, precoVendaCentavos: 200000 },
  });
  assert.equal(manual.status, 200, JSON.stringify(manual.dados));
  assert.equal(manual.dados.dados.preco_venda_centavos, 200000);
  assert.equal(manual.dados.dados.preco_ajustado_manualmente, 1);

  const criado = await pedir("POST", "/api/utilizadores", {
    token: A.token,
    corpo: {
      nome: "Farmaceutico Precificacao",
      email: "precificacao-farmaceutico@teste.ao",
      papel: "farmaceutico",
      palavraPasse: "LUGAFARMA2026",
    },
  });
  assert.equal(criado.status, 201, JSON.stringify(criado.dados));
  const login = await pedir("POST", "/api/auth/login", {
    corpo: { email: "precificacao-farmaceutico@teste.ao", palavraPasse: "LUGAFARMA2026" },
  });
  assert.equal(login.status, 200, JSON.stringify(login.dados));
  const tokenFarmaceutico = login.dados.token;

  const proibido = await pedir("PATCH", `/api/medicamentos/${medicamentoId}`, {
    token: tokenFarmaceutico,
    corpo: { ajusteManualPreco: true, precoVendaCentavos: 210000 },
  });
  assert.equal(proibido.status, 403, JSON.stringify(proibido.dados));
  assert.equal(proibido.dados.detalhes.codigo, "AJUSTE_MANUAL_SEM_PERMISSAO");

  /* O mesmo perfil pode recalcular pela percentagem, sem ajuste manual. */
  const recalculo = await pedir("PATCH", `/api/medicamentos/${medicamentoId}`, {
    token: tokenFarmaceutico,
    corpo: { precoCompraCentavos: 100000, percentagemLucro: 10 },
  });
  assert.equal(recalculo.status, 200, JSON.stringify(recalculo.dados));
  assert.equal(recalculo.dados.dados.preco_venda_centavos, 110000);
  assert.equal(recalculo.dados.dados.preco_ajustado_manualmente, 0);
});

test("percentagem por categoria e percentagem padrão da empresa", async () => {
  const categoria = await pedir("POST", "/api/categorias", {
    token: A.token,
    corpo: { nome: "Analgesicos", margemPercentagem: 40 },
  });
  assert.equal(categoria.status, 201, JSON.stringify(categoria.dados));
  categoriaId = categoria.dados.dados.id;
  assert.equal(categoria.dados.dados.margem_percentagem, 40);

  const porCategoria = await pedir("POST", "/api/medicamentos", {
    token: A.token,
    corpo: { nome: "Ibuprofeno 400 mg", codigoBarras: codigoBarras(), categoriaId, precoCompraCentavos: 100000 },
  });
  assert.equal(porCategoria.status, 201, JSON.stringify(porCategoria.dados));
  assert.equal(porCategoria.dados.dados.percentagem_lucro, 40);
  assert.equal(porCategoria.dados.dados.preco_venda_centavos, 140000);

  const porEmpresa = await pedir("POST", "/api/medicamentos", {
    token: A.token,
    corpo: { nome: "Dipirona 500 mg", codigoBarras: codigoBarras(), precoCompraCentavos: 100000 },
  });
  assert.equal(porEmpresa.status, 201, JSON.stringify(porEmpresa.dados));
  assert.equal(porEmpresa.dados.dados.percentagem_lucro, 25);
  assert.equal(porEmpresa.dados.dados.preco_venda_centavos, 125000);
});

test("valores inválidos são recusados no backend", async () => {
  const percentagemNegativa = await pedir("PATCH", `/api/medicamentos/${medicamentoId}`, {
    token: A.token, corpo: { percentagemLucro: -5 },
  });
  assert.equal(percentagemNegativa.status, 400, JSON.stringify(percentagemNegativa.dados));

  const percentagemExcessiva = await pedir("PATCH", `/api/medicamentos/${medicamentoId}`, {
    token: A.token, corpo: { percentagemLucro: 5000 },
  });
  assert.equal(percentagemExcessiva.status, 400, JSON.stringify(percentagemExcessiva.dados));

  const custoNegativo = await pedir("PATCH", `/api/medicamentos/${medicamentoId}`, {
    token: A.token, corpo: { precoCompraCentavos: -100 },
  });
  assert.equal(custoNegativo.status, 400, JSON.stringify(custoNegativo.dados));

  const vendaInvalida = await pedir("PATCH", `/api/medicamentos/${medicamentoId}`, {
    token: A.token, corpo: { ajusteManualPreco: true, precoVendaCentavos: 0 },
  });
  assert.equal(vendaInvalida.status, 400, JSON.stringify(vendaInvalida.dados));

  const semPreco = await pedir("PATCH", `/api/medicamentos/${medicamentoId}`, {
    token: A.token, corpo: { ajusteManualPreco: true },
  });
  assert.equal(semPreco.status, 400, JSON.stringify(semPreco.dados));

  const configuracaoInvalida = await pedir("PATCH", "/api/precificacao/configuracao", {
    token: A.token, corpo: { arredondamentoModo: "aleatorio" },
  });
  assert.equal(configuracaoInvalida.status, 400, JSON.stringify(configuracaoInvalida.dados));
});

test("o preço calculado é usado nas vendas e os históricos não mudam", async () => {
  const precoActual = get(`SELECT preco_venda_centavos FROM medicamentos WHERE id = ?`, [medicamentoId]);
  assert.equal(precoActual.preco_venda_centavos, 110000);

  const loteId = `lote-${Date.now()}`;
  run(
    `INSERT INTO lotes (id, empresa_id, medicamento_id, numero_lote, data_validade, quantidade_recebida)
     VALUES (?,?,?,?,?,?)`,
    [loteId, A.empresa, medicamentoId, "L-PRECO", "2030-12-31", 20],
  );
  run(
    `INSERT INTO movimentos_stock (empresa_id, filial_id, medicamento_id, lote_id, tipo, quantidade, motivo)
     VALUES (?,?,?,?, 'entrada', ?, 'Carga inicial de teste')`,
    [A.empresa, A.filial, medicamentoId, loteId, 20],
  );

  const venda = await pedir("POST", "/api/vendas", {
    token: A.token,
    filial: A.filial,
    corpo: {
      filialId: A.filial,
      itens: [{ medicamentoId, quantidade: 1 }],
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 110000 }],
      operacaoId: `op-precificacao-${Date.now()}`,
    },
  });
  assert.equal(venda.status, 201, JSON.stringify(venda.dados));
  const vendaId = venda.dados.dados.id;
  const item = get(`SELECT preco_unitario_centavos FROM itens_venda WHERE venda_id = ?`, [vendaId]);
  assert.equal(item.preco_unitario_centavos, 110000);

  /* Alterar o preço depois da venda não pode mexer no documento já emitido. */
  await pedir("PATCH", `/api/medicamentos/${medicamentoId}`, {
    token: A.token, corpo: { precoCompraCentavos: 120000, percentagemLucro: 30 },
  });
  const vendido = get(`SELECT preco_unitario_centavos FROM itens_venda WHERE venda_id = ?`, [vendaId]);
  assert.equal(vendido.preco_unitario_centavos, 110000);

  const historico = await pedir("GET", `/api/medicamentos/${medicamentoId}/precos/historico`, { token: A.token });
  assert.equal(historico.status, 200, JSON.stringify(historico.dados));
  const registos = historico.dados.dados;
  assert.ok(registos.length >= 6, `esperava histórico com várias entradas, obteve ${registos.length}`);
  const vendas = registos.map((r) => r.preco_venda_centavos);
  assert.ok(vendas.includes(130000), "o preço inicial de 1.300 Kz deve permanecer no histórico");
  assert.ok(vendas.includes(200000), "o ajuste manual deve permanecer no histórico");
  assert.equal(registos[0].preco_venda_centavos, 156000);
  assert.equal(registos[0].percentagem_lucro, 30);
  assert.ok(registos.some((r) => r.ajuste_manual === 1), "o ajuste manual deve ficar assinalado no histórico");
  assert.ok(registos.every((r) => r.alterado_por), "cada alteração deve identificar o utilizador");
});

test("endpoint de preços aplica a mesma fórmula", async () => {
  const resposta = await pedir("POST", `/api/medicamentos/${medicamentoId}/precos`, {
    token: A.token,
    corpo: { percentagemLucro: 15, motivo: "Revisão de tabela" },
  });
  assert.equal(resposta.status, 200, JSON.stringify(resposta.dados));
  assert.equal(resposta.dados.dados.precoVendaCentavos, 138000);
  assert.equal(resposta.dados.dados.lucroUnitarioCentavos, 18000);
});

test("as configurações de uma empresa não afectam outra", async () => {
  const B = await novaFarmacia("Farmacia Precificacao B", "precificacao-b@teste.ao");

  const configuracaoB = await pedir("GET", "/api/precificacao/configuracao", { token: B.token });
  assert.equal(configuracaoB.status, 200, JSON.stringify(configuracaoB.dados));
  assert.equal(configuracaoB.dados.dados.lucroPadraoPercentagem, 0);

  const guardadoB = await pedir("PATCH", "/api/precificacao/configuracao", {
    token: B.token,
    corpo: { lucroPadraoPercentagem: 60 },
  });
  assert.equal(guardadoB.status, 200, JSON.stringify(guardadoB.dados));

  const configuracaoA = await pedir("GET", "/api/precificacao/configuracao", { token: A.token });
  assert.equal(configuracaoA.dados.dados.lucroPadraoPercentagem, 25);

  const catalogoB = await pedir("GET", "/api/medicamentos", { token: B.token });
  assert.equal(catalogoB.status, 200);
  assert.ok(!catalogoB.dados.dados.some((m) => m.id === medicamentoId));

  const intrusao = await pedir("PATCH", `/api/medicamentos/${medicamentoId}`, {
    token: B.token, corpo: { percentagemLucro: 90 },
  });
  assert.equal(intrusao.status, 404, JSON.stringify(intrusao.dados));

  const produtoB = await pedir("POST", "/api/medicamentos", {
    token: B.token,
    corpo: { nome: "Produto B", codigoBarras: codigoBarras(), precoCompraCentavos: 100000 },
  });
  assert.equal(produtoB.status, 201, JSON.stringify(produtoB.dados));
  assert.equal(produtoB.dados.dados.percentagem_lucro, 60);
  assert.equal(produtoB.dados.dados.preco_venda_centavos, 160000);

  const naoAlterado = get(`SELECT percentagem_lucro, preco_venda_centavos FROM medicamentos WHERE id = ?`, [medicamentoId]);
  assert.equal(naoAlterado.percentagem_lucro, 15);
  assert.equal(naoAlterado.preco_venda_centavos, 138000);
});

test("recepção actualiza o custo, mantém o preço de venda e sugere revisão", async () => {
  const fornecedor = await pedir("POST", "/api/fornecedores", {
    token: A.token, corpo: { nome: "Fornecedor Preco", nif: "5417000777" },
  });
  assert.equal(fornecedor.status, 201, JSON.stringify(fornecedor.dados));

  const produto = await pedir("POST", "/api/medicamentos", {
    token: A.token,
    corpo: {
      nome: "Cetirizina 10 mg", codigoBarras: codigoBarras(),
      precoCompraCentavos: 100000, percentagemLucro: 30,
    },
  });
  assert.equal(produto.status, 201, JSON.stringify(produto.dados));
  const produtoId = produto.dados.dados.id;
  assert.equal(produto.dados.dados.preco_venda_centavos, 130000);

  async function receber(quantidade, custoUnitario, numeroLote) {
    const requisicao = await pedir("POST", "/api/compras/requisicoes", {
      token: A.token,
      corpo: {
        fornecedorId: fornecedor.dados.dados.id,
        itens: [{ medicamentoId: produtoId, quantidade, precoCentavos: custoUnitario, ivaPercentagem: 14 }],
      },
    });
    assert.equal(requisicao.status, 201, JSON.stringify(requisicao.dados));
    const aprovada = await pedir("POST", `/api/compras/requisicoes/${requisicao.dados.dados.id}/aprovar`, {
      token: A.token, corpo: {},
    });
    assert.equal(aprovada.status, 200, JSON.stringify(aprovada.dados));
    const ordem = await pedir("POST", `/api/compras/requisicoes/${requisicao.dados.dados.id}/ordem`, {
      token: A.token, corpo: { operacaoId: `conv-${numeroLote}` },
    });
    assert.equal(ordem.status, 201, JSON.stringify(ordem.dados));
    const recepcao = await pedir("POST", "/api/compras/recepcoes", {
      token: A.token,
      corpo: {
        ordemId: ordem.dados.dados.id,
        operacaoId: `rec-${numeroLote}`,
        itens: [{
          itemId: ordem.dados.dados.itens[0].id, quantidadeRecebida: quantidade,
          numeroLote, dataValidade: "2030-12-31", custoUnitarioCentavos: custoUnitario,
        }],
      },
    });
    assert.equal(recepcao.status, 201, JSON.stringify(recepcao.dados));
    return recepcao.dados.dados;
  }

  const primeira = await receber(10, 120000, "CET-1");
  assert.ok(Array.isArray(primeira.precosARevisar), "a recepção deve devolver os preços a rever");
  assert.equal(primeira.precosARevisar.length, 1);
  const revisao = primeira.precosARevisar[0];
  assert.equal(revisao.custoAnteriorCentavos, 100000);
  assert.equal(revisao.custoNovoCentavos, 120000);
  assert.equal(revisao.precoVendaCentavos, 130000);
  assert.equal(revisao.precoVendaSugeridoCentavos, 156000);
  assert.equal(revisao.percentagemLucro, 30);
  assert.equal(revisao.precoDesactualizado, true);
  assert.equal(revisao.vendeAbaixoDoCusto, false);

  const guardado = get(
    `SELECT preco_compra_centavos, preco_venda_centavos, percentagem_lucro, preco_ajustado_manualmente
       FROM medicamentos WHERE id = ?`,
    [produtoId],
  );
  assert.equal(guardado.preco_compra_centavos, 120000);
  assert.equal(guardado.preco_venda_centavos, 130000, "a recepção não pode alterar o preço de venda");
  assert.equal(guardado.percentagem_lucro, 30, "a compra não pode alterar a percentagem guardada");
  assert.equal(guardado.preco_ajustado_manualmente, 0);

  const historico = await pedir("GET", `/api/medicamentos/${produtoId}/precos/historico`, { token: A.token });
  const ultimo = historico.dados.dados[0];
  assert.equal(ultimo.preco_compra_centavos, 120000);
  assert.equal(ultimo.preco_venda_centavos, 130000);
  assert.equal(ultimo.percentagem_lucro, 30);
  assert.equal(ultimo.margem_percentagem, 8.33);
  assert.match(String(ultimo.motivo), /custo de aquisição actualizado/i);

  /* Segunda entrada mais cara: o custo médio sobe acima do preço praticado. */
  const segunda = await receber(5, 200000, "CET-2");
  const revisao2 = segunda.precosARevisar[0];
  assert.equal(revisao2.custoNovoCentavos, 146667);
  assert.equal(revisao2.precoVendaCentavos, 130000);
  assert.equal(revisao2.vendeAbaixoDoCusto, true, "vender abaixo do custo tem de ser assinalado");
  assert.equal(revisao2.precoVendaSugeridoCentavos, 190700);

  /* A revisão é explícita: aplicar a percentagem actualiza o preço. */
  const actualizado = await pedir("PATCH", `/api/medicamentos/${produtoId}`, {
    token: A.token, corpo: { percentagemLucro: 30 },
  });
  assert.equal(actualizado.status, 200, JSON.stringify(actualizado.dados));
  assert.equal(actualizado.dados.dados.preco_venda_centavos, 190700);
});
