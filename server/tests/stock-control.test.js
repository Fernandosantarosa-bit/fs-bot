import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/teste-stock-control-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-de-teste-stock-control";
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
  return { status: resposta.status, dados, headers: resposta.headers };
}

const ctx = { lotes: {} };
let sequencia = 0;
const futuro = (dias) => new Date(Date.now() + dias * 86400000).toISOString().slice(0, 10);

function criarLote(medicamentoId, numeroLote, dataValidade, quantidade) {
  const loteId = crypto.randomUUID().replace(/-/g, "");
  run(
    `INSERT INTO lotes
       (id, empresa_id, medicamento_id, numero_lote, data_validade, data_entrada, fabricante,
        quantidade_recebida, bloqueado, estado_lote)
     VALUES (?,?,?,?,?,?,?,?,0,'activo')`,
    [loteId, ctx.empresa, medicamentoId, numeroLote, dataValidade, futuro(-5), "Fabricante Teste", quantidade],
  );
  run(
    `INSERT INTO movimentos_stock (empresa_id, filial_id, medicamento_id, lote_id, tipo, quantidade, motivo)
     VALUES (?,?,?,?, 'entrada', ?, 'Carga inicial')`,
    [ctx.empresa, ctx.filial, medicamentoId, loteId, quantidade],
  );
  return loteId;
}

async function criarMedicamento(nome, extra = {}) {
  const resposta = await pedir("POST", "/api/medicamentos", {
    token: ctx.token,
    corpo: {
      nome, categoriaId: ctx.categoria, precoCompraCentavos: 8000, precoVendaCentavos: 25000,
      codigoBarras: `79020000${String(++sequencia).padStart(4, "0")}`, ...extra,
    },
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
  return resposta.dados.dados;
}

async function criarUtilizador(nome, email, papel) {
  const resposta = await pedir("POST", "/api/utilizadores", {
    token: ctx.token,
    corpo: { nome, email, papel, palavraPasse: "LUGAFARMA2026" },
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
  const login = await pedir("POST", "/api/auth/login", {
    corpo: { email, palavraPasse: "LUGAFARMA2026" },
  });
  assert.equal(login.status, 200, JSON.stringify(login.dados));
  return { token: login.dados.token, id: resposta.dados.dados.utilizador_id };
}

test("prepara farmácia, produtos e utilizadores do controlo", async () => {
  const registo = await pedir("POST", "/api/auth/registo", {
    corpo: {
      empresaNome: "Farmácia Stock Control", nome: "Administrador Controlo",
      email: "controlo@teste.ao", palavraPasse: "LUGAFARMA2027",
    },
  });
  assert.equal(registo.status, 201, JSON.stringify(registo.dados));
  ctx.token = registo.dados.token;
  ctx.filial = registo.dados.filial_id;
  const membro = get(
    `SELECT m.empresa_id, m.utilizador_id FROM membros_empresa m
      JOIN utilizadores u ON u.id = m.utilizador_id WHERE u.email = ?`,
    ["controlo@teste.ao"],
  );
  ctx.empresa = membro.empresa_id;
  ctx.utilizador = membro.utilizador_id;

  const categoria = await pedir("POST", "/api/categorias", { token: ctx.token, corpo: { nome: "Controlo" } });
  ctx.categoria = categoria.dados.dados.id;
  const med = await criarMedicamento("Paracetamol Controlo", { dci: "Paracetamol" });
  ctx.medicamento = med.id;
  ctx.codigoBarras = med.codigo_barras;
  ctx.lotes.a1 = criarLote(med.id, "SC-A1", futuro(200), 100);
  ctx.lotes.b1 = criarLote(med.id, "SC-B1", futuro(400), 50);

  const armazens = await pedir("GET", "/api/stock/armazens", { token: ctx.token });
  assert.equal(armazens.status, 200, JSON.stringify(armazens.dados));
  ctx.armazem = armazens.dados.dados[0].id;

  ctx.operador = await criarUtilizador("Operador Stock", "operador.controlo@teste.ao", "operador_stock");
  ctx.aprovador = await criarUtilizador("Responsável Armazém", "aprovador.controlo@teste.ao", "responsavel_armazem");
});

test("painel de fiscalização apresenta todos os indicadores e valores a custo", async () => {
  const resposta = await pedir("GET", "/api/stock-control/painel", { token: ctx.token });
  assert.equal(resposta.status, 200, JSON.stringify(resposta.dados));
  const dados = resposta.dados.dados;
  assert.equal(dados.stock.stock_fisico, 150);
  assert.equal(dados.stock.stock_disponivel, 150);
  assert.equal(dados.stock.stock_reservado, 0);
  assert.equal(dados.stock.stock_bloqueado, 0);
  assert.equal(dados.stock.valor_custo_centavos, 150 * 8000);
  assert.equal(dados.movimentos_hoje.entradas, 150);
  assert.ok(dados.perdas);
  assert.ok(dados.expirados);
  assert.ok(dados.proximos_validade);
});

test("contagem cega não revela a quantidade esperada ao operador", async () => {
  const criado = await pedir("POST", "/api/stock-control/inventarios", {
    token: ctx.token,
    corpo: { tipo: "geral", contagemCega: true, observacoes: "Conferência trimestral" },
  });
  assert.equal(criado.status, 201, JSON.stringify(criado.dados));
  ctx.inventario = criado.dados.dados;
  assert.equal(ctx.inventario.contagem_cega, 1);
  assert.equal(ctx.inventario.itens.length, 2);
  assert.ok(ctx.inventario.itens[0].quantidade_sistema !== undefined);

  const operador = await pedir("GET", `/api/stock-control/inventarios/${ctx.inventario.id}`, {
    token: ctx.operador.token,
  });
  assert.equal(operador.status, 200, JSON.stringify(operador.dados));
  assert.equal(operador.dados.dados.contagem_oculta, true);
  assert.equal(operador.dados.dados.itens[0].quantidade_sistema, undefined);
  assert.equal(operador.dados.dados.itens[0].diferenca, undefined);

  const procura = await pedir("GET", `/api/stock-control/inventarios/${ctx.inventario.id}/procurar?codigo=SC-A1`, {
    token: ctx.operador.token,
  });
  assert.equal(procura.status, 200, JSON.stringify(procura.dados));
  assert.equal(procura.dados.dados.length, 1);
  assert.equal(procura.dados.dados[0].quantidade_sistema, undefined);
  ctx.itemA = procura.dados.dados[0];
});

test("segunda contagem é obrigatória para diferença relevante", async () => {
  const detalhe = await pedir("GET", `/api/stock-control/inventarios/${ctx.inventario.id}`, { token: ctx.token });
  const itemB = detalhe.dados.dados.itens.find((i) => i.id !== ctx.itemA.id);
  assert.ok(itemB);
  const contagemB = await pedir("POST", `/api/stock-control/inventarios/${ctx.inventario.id}/contagens`, {
    token: ctx.operador.token,
    corpo: { itemId: itemB.id, quantidade: 50 },
  });
  assert.equal(contagemB.status, 200, JSON.stringify(contagemB.dados));

  const contagem = await pedir("POST", `/api/stock-control/inventarios/${ctx.inventario.id}/contagens`, {
    token: ctx.operador.token,
    corpo: { itemId: ctx.itemA.id, quantidade: 80, justificacao: "Unidades danificadas na prateleira" },
  });
  assert.equal(contagem.status, 200, JSON.stringify(contagem.dados));

  const semSegunda = await pedir("POST", `/api/stock-control/inventarios/${ctx.inventario.id}/finalizar`, {
    token: ctx.token,
    corpo: {},
  });
  assert.equal(semSegunda.status, 409);
  assert.equal(semSegunda.dados.detalhes.codigo, "SEGUNDA_CONTAGEM_OBRIGATORIA");

  const segunda = await pedir("POST", `/api/stock-control/inventarios/${ctx.inventario.id}/segunda-contagem`, {
    token: ctx.operador.token,
    corpo: { itemId: ctx.itemA.id, quantidade: 80 },
  });
  assert.equal(segunda.status, 200, JSON.stringify(segunda.dados));
});

test("diferença relevante fica pendente e exige aprovação independente", async () => {
  const alertas = await pedir("GET", "/api/stock-control/alertas", { token: ctx.token });
  assert.equal(alertas.status, 200, JSON.stringify(alertas.dados));
  assert.ok(alertas.dados.dados.some((a) => a.tipo === "diferenca_inventario"));

  const finalizado = await pedir("POST", `/api/stock-control/inventarios/${ctx.inventario.id}/finalizar`, {
    token: ctx.token,
    corpo: { observacoes: "Submeter para aprovação" },
  });
  assert.equal(finalizado.status, 200, JSON.stringify(finalizado.dados));
  assert.equal(finalizado.dados.dados.estado, "aguarda_aprovacao");
  assert.ok(finalizado.dados.dados.aprovacao_id);
  ctx.aprovacao = finalizado.dados.dados.aprovacao_id;

  const proprio = await pedir("POST", `/api/stock-control/aprovacoes/${ctx.aprovacao}/decidir`, {
    token: ctx.token, corpo: { decisao: "aprovada" },
  });
  assert.equal(proprio.status, 403);

  const operador = await pedir("POST", `/api/stock-control/aprovacoes/${ctx.aprovacao}/decidir`, {
    token: ctx.operador.token, corpo: { decisao: "aprovada" },
  });
  assert.equal(operador.status, 403);

  const aprovado = await pedir("POST", `/api/stock-control/aprovacoes/${ctx.aprovacao}/decidir`, {
    token: ctx.aprovador.token, corpo: { decisao: "aprovada", motivo: "Contagem confirmada" },
  });
  assert.equal(aprovado.status, 200, JSON.stringify(aprovado.dados));
  assert.equal(aprovado.dados.dados.estado, "concluido");

  const painel = await pedir("GET", "/api/stock-control/painel", { token: ctx.token });
  assert.equal(painel.dados.dados.stock.stock_fisico, 130);
});

test("rastreabilidade regista antes, quantidade, depois, funcionário e localização", async () => {
  const resposta = await pedir("GET", "/api/stock-control/rastreabilidade?tipo=ajuste", { token: ctx.token });
  assert.equal(resposta.status, 200, JSON.stringify(resposta.dados));
  const movimento = resposta.dados.dados.find((m) => m.quantidade === -20);
  assert.ok(movimento);
  assert.equal(movimento.quantidade_antes, 100);
  assert.equal(movimento.quantidade_depois, 80);
  assert.equal(movimento.funcionario, "Responsável Armazém");
  assert.equal(movimento.referencia_tipo, "inventario");
});

test("movimento confirmado não é apagado: o estorno é um novo movimento auditável", async () => {
  const antes = await pedir("GET", "/api/stock-control/rastreabilidade?tipo=ajuste", { token: ctx.token });
  const original = antes.dados.dados.find((m) => m.quantidade === -20);
  assert.ok(original);

  const semJustificacao = await pedir("POST", `/api/stock-control/movimentos/${original.id}/estorno`, {
    token: ctx.token, corpo: {},
  });
  assert.equal(semJustificacao.status, 400);

  const estorno = await pedir("POST", `/api/stock-control/movimentos/${original.id}/estorno`, {
    token: ctx.token, corpo: { justificacao: "Correcção autorizada da contagem" },
  });
  assert.equal(estorno.status, 201, JSON.stringify(estorno.dados));
  assert.equal(estorno.dados.dados.tipo, "estorno");
  assert.equal(estorno.dados.dados.quantidade, 20);
  assert.equal(estorno.dados.dados.referencia_id, original.id);

  const originalAindaExiste = get(
    `SELECT COUNT(*) AS n FROM movimentos_stock WHERE id = ?`, [original.id],
  );
  assert.equal(originalAindaExiste.n, 1);

  const repetido = await pedir("POST", `/api/stock-control/movimentos/${original.id}/estorno`, {
    token: ctx.token, corpo: { justificacao: "Repetição indevida" },
  });
  assert.equal(repetido.status, 409);

  const painel = await pedir("GET", "/api/stock-control/painel", { token: ctx.token });
  assert.equal(painel.dados.dados.stock.stock_fisico, 150);
});

test("ajuste manual relevante também exige aprovação independente", async () => {
  const pedido = await pedir("POST", "/api/stock-control/ajustes", {
    token: ctx.operador.token,
    corpo: {
      loteId: ctx.lotes.b1, armazemId: ctx.armazem, quantidadeContada: 100,
      justificacao: "Recontagem física autorizada",
    },
  });
  assert.equal(pedido.status, 202, JSON.stringify(pedido.dados));
  assert.equal(pedido.dados.dados.estado, "aguarda_aprovacao");

  const decisao = await pedir("POST", `/api/stock-control/aprovacoes/${pedido.dados.dados.aprovacao_id}/decidir`, {
    token: ctx.aprovador.token, corpo: { decisao: "aprovada" },
  });
  assert.equal(decisao.status, 200, JSON.stringify(decisao.dados));

  const linha = get(
    `SELECT COALESCE(SUM(quantidade),0) AS stock FROM movimentos_stock
      WHERE empresa_id = ? AND filial_id = ? AND lote_id = ?`,
    [ctx.empresa, ctx.filial, ctx.lotes.b1],
  );
  assert.equal(linha.stock, 100);
});

test("relatórios e exportações incluem diferenças e histórico", async () => {
  const diferencas = await pedir("GET", "/api/stock-control/relatorios/diferencas_inventario", { token: ctx.token });
  assert.equal(diferencas.status, 200, JSON.stringify(diferencas.dados));
  assert.ok(diferencas.dados.dados.linhas.some((l) => l[6] === -20));

  const historico = await pedir("GET", "/api/stock-control/relatorios/historico_ajustes", { token: ctx.token });
  assert.equal(historico.status, 200, JSON.stringify(historico.dados));
  assert.ok(historico.dados.dados.linhas.length >= 1);

  const danificados = await pedir("GET", "/api/stock-control/relatorios/danificados_devolvidos", { token: ctx.token });
  assert.equal(danificados.status, 200, JSON.stringify(danificados.dados));
  assert.ok(Array.isArray(danificados.dados.dados.linhas));

  for (const formato of ["xls", "pdf"]) {
    const exportado = await pedir("GET", `/api/stock-control/relatorios/diferencas_inventario/exportar?formato=${formato}`, {
      token: ctx.token,
    });
    assert.equal(exportado.status, 200, JSON.stringify(exportado.dados));
    assert.ok(String(exportado.headers.get("content-type")).includes(formato === "xls" ? "ms-excel" : "text/html"));
  }
});

test("alertas podem ser analisados sem acusação automática", async () => {
  const lista = await pedir("GET", "/api/stock-control/alertas", { token: ctx.token });
  const alerta = lista.dados.dados[0];
  assert.ok(alerta);
  const actualizado = await pedir("PATCH", `/api/stock-control/alertas/${alerta.id}`, {
    token: ctx.token, corpo: { estado: "em_analise" },
  });
  assert.equal(actualizado.status, 200, JSON.stringify(actualizado.dados));
  assert.equal(actualizado.dados.dados.estado, "em_analise");
});

test("configuração de limites é persistida e auditável", async () => {
  const config = await pedir("PATCH", "/api/stock-control/config", {
    token: ctx.token,
    corpo: { limiteAjusteUnidades: 4, limiteAjusteValorCentavos: 250000, validadeAlertaDias: 60 },
  });
  assert.equal(config.status, 200, JSON.stringify(config.dados));
  assert.equal(config.dados.dados.limite_ajuste_unidades, 4);
  const relido = await pedir("GET", "/api/stock-control/config", { token: ctx.token });
  assert.equal(relido.dados.dados.validade_alerta_dias, 60);
});

test("isolamento impede outra farmácia de ler inventário alheio", async () => {
  const outra = await pedir("POST", "/api/auth/registo", {
    corpo: {
      empresaNome: "Outra Farmácia Controlo", nome: "Outro Gestor",
      email: "outro.controlo@teste.ao", palavraPasse: "LUGAFARMA2027",
    },
  });
  assert.equal(outra.status, 201, JSON.stringify(outra.dados));
  const leitura = await pedir("GET", `/api/stock-control/inventarios/${ctx.inventario.id}`, {
    token: outra.dados.token,
  });
  assert.equal(leitura.status, 404);
});
