import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/teste-stock-inteligente-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-de-teste-stock-inteligente";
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

const ctx = { lotes: {} };
let sequencia = 0;
const opId = (prefixo = "stock") => `${prefixo}-${Date.now()}-${++sequencia}`;
const futuro = (dias) => new Date(Date.now() + dias * 86400000).toISOString().slice(0, 10);
const passado = (dias) => new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);

function criarLote(medicamentoId, numeroLote, dataValidade, quantidade, estado = "activo", bloqueado = 0) {
  const loteId = crypto.randomUUID().replace(/-/g, "");
  run(
    `INSERT INTO lotes
       (id, empresa_id, medicamento_id, numero_lote, data_validade, data_entrada, fabricante,
        quantidade_recebida, bloqueado, estado_lote)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [loteId, ctx.empresa, medicamentoId, numeroLote, dataValidade, futuro(-10), "Fabricante Teste",
     quantidade, bloqueado, estado],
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
      nome, categoriaId: ctx.categoria,
      precoCompraCentavos: 8000, precoVendaCentavos: 25000,
      codigoBarras: `78910000${String(++sequencia).padStart(4, "0")}`, ...extra,
    },
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
  return resposta.dados.dados.id;
}

async function vender(medicamentoId, quantidade, extra = {}) {
  return pedir("POST", "/api/vendas", {
    token: ctx.token,
    corpo: {
      operacaoId: extra.operacaoId ?? opId("venda"),
      itens: [{ medicamentoId, quantidade }],
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 25000 * quantidade }],
      ...(extra.reservaIds ? { reservaIds: extra.reservaIds } : {}),
    },
  });
}

async function painel() {
  const resposta = await pedir("GET", "/api/stock/painel", { token: ctx.token });
  assert.equal(resposta.status, 200, JSON.stringify(resposta.dados));
  return resposta.dados.dados;
}

test("prepara farmacia com armazem principal, produtos e lotes reais", async () => {
  const registo = await pedir("POST", "/api/auth/registo", {
    corpo: { empresaNome: "Farmacia Stock Inteligente", nome: "Gestor Stock", email: "stock@teste.ao", palavraPasse: "LUGAFARMA2027" },
  });
  assert.equal(registo.status, 201, JSON.stringify(registo.dados));
  ctx.token = registo.dados.token;
  ctx.filial = registo.dados.filial_id;
  const membro = get(
    `SELECT m.empresa_id, m.utilizador_id FROM membros_empresa m JOIN utilizadores u ON u.id = m.utilizador_id WHERE u.email = ?`,
    ["stock@teste.ao"],
  );
  ctx.empresa = membro.empresa_id;
  ctx.utilizador = membro.utilizador_id;

  const categoria = await pedir("POST", "/api/categorias", { token: ctx.token, corpo: { nome: "Stock Inteligente" } });
  ctx.categoria = categoria.dados.dados.id;

  ctx.medA = await criarMedicamento("Paracetamol Stock", { dci: "Paracetamol", dosagem: "500 mg" });
  ctx.medB = await criarMedicamento("Amoxicilina Stock", { dci: "Amoxicilina" });
  ctx.medExp = await criarMedicamento("Loratadina Stock", { dci: "Loratadina" });

  ctx.lotes.a1 = criarLote(ctx.medA, "SI-A1", futuro(20), 10);
  ctx.lotes.a2 = criarLote(ctx.medA, "SI-A2", futuro(300), 10);
  ctx.lotes.b1 = criarLote(ctx.medB, "SI-B1", futuro(120), 10);
  ctx.lotes.exp = criarLote(ctx.medExp, "SI-EXP", passado(2), 5);

  const armazens = await pedir("GET", "/api/stock/armazens", { token: ctx.token });
  assert.equal(armazens.status, 200, JSON.stringify(armazens.dados));
  assert.equal(armazens.dados.dados.length, 1);
  assert.equal(armazens.dados.dados[0].codigo, "PRINCIPAL");
  ctx.armazemPrincipal = armazens.dados.dados[0].id;
});

test("painel separa fisico, reservado e disponivel sem dupla contagem", async () => {
  const dados = await painel();
  const a = dados.produtos.find((p) => p.id === ctx.medA);
  assert.equal(a.stock_fisico, 20);
  assert.equal(a.stock_reservado, 0);
  assert.equal(a.stock_disponivel, 20);
  assert.equal(dados.kpis.stock_expirado, 5);
  assert.equal(dados.kpis.stock_disponivel, 30);

  const reserva = await pedir("POST", "/api/stock/reservas", {
    token: ctx.token,
    corpo: { medicamentoId: ctx.medA, quantidade: 4, expiraEm: futuro(5), origemTipo: "encomenda", motivo: "Encomenda cliente" },
  });
  assert.equal(reserva.status, 201, JSON.stringify(reserva.dados));
  assert.equal(reserva.dados.dados.quantidade, 4);
  ctx.reserva = reserva.dados.dados.reservas[0];

  const depois = await painel();
  const aDepois = depois.produtos.find((p) => p.id === ctx.medA);
  assert.equal(aDepois.stock_fisico, 20);
  assert.equal(aDepois.stock_reservado, 4);
  assert.equal(aDepois.stock_disponivel, 16);

  const excesso = await pedir("POST", "/api/stock/reservas", {
    token: ctx.token,
    corpo: { medicamentoId: ctx.medA, quantidade: 17, expiraEm: futuro(5) },
  });
  assert.equal(excesso.status, 409);
});

test("reserva idempotente nao duplica disponibilidade", async () => {
  const chave = opId("reserva-idem");
  const primeira = await pedir("POST", "/api/stock/reservas", {
    token: ctx.token,
    corpo: { medicamentoId: ctx.medB, quantidade: 2, expiraEm: futuro(3), operacaoId: chave },
  });
  assert.equal(primeira.status, 201, JSON.stringify(primeira.dados));
  const segunda = await pedir("POST", "/api/stock/reservas", {
    token: ctx.token,
    corpo: { medicamentoId: ctx.medB, quantidade: 2, expiraEm: futuro(3), operacaoId: chave },
  });
  assert.equal(segunda.status, 200);
  const linhas = get(
    `SELECT COUNT(*) AS n FROM reservas_stock WHERE empresa_id = ? AND operacao_id LIKE ?`,
    [ctx.empresa, `${chave}%`],
  );
  assert.equal(linhas.n, 1);
  await pedir("POST", `/api/stock/reservas/${primeira.dados.dados.reservas[0].id}/cancelar`, {
    token: ctx.token, corpo: { motivo: "Teste concluído" },
  });
});

test("venda usa FEFO, consome a reserva e nao reduz stock fisico duas vezes", async () => {
  const semReserva = await vender(ctx.medA, 5);
  assert.equal(semReserva.status, 201, JSON.stringify(semReserva.dados));
  const itens = semReserva.dados.dados.itens;
  assert.equal(itens[0].lote_id, ctx.lotes.a1, "FEFO deve usar o lote que expira primeiro");

  const comReserva = await vender(ctx.medA, 4, { reservaIds: [ctx.reserva.id] });
  assert.equal(comReserva.status, 201, JSON.stringify(comReserva.dados));

  const dados = await painel();
  const a = dados.produtos.find((p) => p.id === ctx.medA);
  assert.equal(a.stock_fisico, 11);
  assert.equal(a.stock_reservado, 0);
  assert.equal(a.stock_disponivel, 11);
  const reserva = get(`SELECT estado, quantidade_consumida FROM reservas_stock WHERE id = ?`, [ctx.reserva.id]);
  assert.equal(reserva.estado, "consumida");
  assert.equal(reserva.quantidade_consumida, 4);
});

test("lotes expirados e bloqueados ficam fora da venda no backend", async () => {
  const expirado = await vender(ctx.medExp, 1);
  assert.equal(expirado.status, 409);
  assert.match(expirado.dados.erro, /dispon/i);

  ctx.lotes.bloqueado = criarLote(ctx.medB, "SI-BLOQ", futuro(100), 5, "quarentena", 1);
  const dados = await painel();
  const b = dados.produtos.find((p) => p.id === ctx.medB);
  assert.ok(b.stock_bloqueado >= 5);
  assert.equal(b.stock_disponivel, 10);
});

test("duas reservas simultaneas nao ultrapassam o disponivel", async () => {
  const [r1, r2] = await Promise.all([
    pedir("POST", "/api/stock/reservas", {
      token: ctx.token, corpo: { medicamentoId: ctx.medB, quantidade: 6, expiraEm: futuro(2) },
    }),
    pedir("POST", "/api/stock/reservas", {
      token: ctx.token, corpo: { medicamentoId: ctx.medB, quantidade: 6, expiraEm: futuro(2) },
    }),
  ]);
  const estados = [r1.status, r2.status].sort();
  assert.deepEqual(estados, [201, 409]);
  for (const resposta of [r1, r2]) {
    if (resposta.status === 201) {
      for (const reserva of resposta.dados.dados.reservas) {
        await pedir("POST", `/api/stock/reservas/${reserva.id}/cancelar`, {
          token: ctx.token, corpo: { motivo: "Limpeza do teste" },
        });
      }
    }
  }
});

test("transferencia exige expedicao e confirmacao de recepcao no destino", async () => {
  const secundario = await pedir("POST", "/api/stock/armazens", {
    token: ctx.token,
    corpo: { nome: "Armazém Secundário", codigo: "ARM-SEC", tipo: "secundario" },
  });
  assert.equal(secundario.status, 201, JSON.stringify(secundario.dados));
  ctx.armazemSecundario = secundario.dados.dados.id;

  const criada = await pedir("POST", "/api/stock/transferencias-armazem", {
    token: ctx.token,
    corpo: {
      armazemOrigemId: ctx.armazemPrincipal, armazemDestinoId: ctx.armazemSecundario,
      itens: [{ medicamentoId: ctx.medB, quantidade: 3 }], observacoes: "Reposição do balcão",
      operacaoId: opId("transf"),
    },
  });
  assert.equal(criada.status, 201, JSON.stringify(criada.dados));
  assert.equal(criada.dados.dados.estado, "rascunho");
  ctx.transferencia = criada.dados.dados;

  const antes = await painel();
  const bAntes = antes.produtos.find((p) => p.id === ctx.medB);
  assert.equal(bAntes.stock_fisico, 15);

  const expedida = await pedir("POST", `/api/stock/transferencias/${ctx.transferencia.id}/expedir`, { token: ctx.token });
  assert.equal(expedida.status, 200, JSON.stringify(expedida.dados));
  assert.equal(expedida.dados.dados.estado, "expedida");
  assert.equal(expedida.dados.dados.quantidade_recebida, 0);

  const durante = await painel();
  const bDurante = durante.produtos.find((p) => p.id === ctx.medB);
  assert.equal(bDurante.stock_fisico, 12);
  assert.equal(durante.kpis.em_transito, 3);

  const recebida = await pedir("POST", `/api/stock/transferencias/${ctx.transferencia.id}/receber`, { token: ctx.token });
  assert.equal(recebida.status, 200, JSON.stringify(recebida.dados));
  assert.equal(recebida.dados.dados.estado, "recebida");
  assert.equal(recebida.dados.dados.quantidade_recebida, 3);

  const repetida = await pedir("POST", `/api/stock/transferencias/${ctx.transferencia.id}/receber`, { token: ctx.token });
  assert.equal(repetida.status, 409);

  const final = await painel();
  const bFinal = final.produtos.find((p) => p.id === ctx.medB);
  assert.equal(bFinal.stock_fisico, 15);

  const armazens = await pedir("GET", "/api/stock/armazens", { token: ctx.token });
  const destino = armazens.dados.dados.find((a) => a.id === ctx.armazemSecundario);
  assert.equal(destino.stock_fisico, 3);

  const porLocal = await pedir("GET", "/api/stock/por-local", { token: ctx.token });
  assert.equal(porLocal.status, 200, JSON.stringify(porLocal.dados));
  assert.ok(porLocal.dados.dados.some((l) => l.armazem_nome === "Armazém Secundário" && l.quantidade === 3));
});

test("cancelar transferencia expedida devolve o stock a origem", async () => {
  const criada = await pedir("POST", "/api/stock/transferencias-armazem", {
    token: ctx.token,
    corpo: {
      armazemOrigemId: ctx.armazemPrincipal, armazemDestinoId: ctx.armazemSecundario,
      itens: [{ medicamentoId: ctx.medB, quantidade: 2 }], expedir: true,
    },
  });
  assert.equal(criada.status, 201, JSON.stringify(criada.dados));
  const cancelada = await pedir("POST", `/api/stock/transferencias/${criada.dados.dados.id}/cancelar`, {
    token: ctx.token, corpo: { motivo: "Pedido do balcão anulado" },
  });
  assert.equal(cancelada.status, 200, JSON.stringify(cancelada.dados));
  assert.equal(cancelada.dados.dados.estado, "cancelada");
  const dados = await painel();
  const b = dados.produtos.find((p) => p.id === ctx.medB);
  assert.equal(b.stock_fisico, 15);
});

test("inventario exige justificacao e ajusta o stock fisico", async () => {
  const aberto = await pedir("POST", "/api/stock/inventarios", {
    token: ctx.token,
    corpo: { armazemId: ctx.armazemPrincipal, observacoes: "Contagem do teste" },
  });
  assert.equal(aberto.status, 201, JSON.stringify(aberto.dados));
  const inventario = aberto.dados.dados;
  ctx.inventarioId = inventario.id;
  assert.ok(inventario.itens.length > 0);
  const item = inventario.itens.find((i) => i.lote_id === ctx.lotes.a2);
  assert.ok(item, "o inventário deve incluir o lote com stock");

  const contado = Number(item.quantidade_sistema) - 1;
  const semJustificacao = await pedir("POST", `/api/stock/inventarios/${inventario.id}/contagens`, {
    token: ctx.token, corpo: { contagens: [{ itemId: item.id, quantidadeContada: contado }] },
  });
  assert.equal(semJustificacao.status, 200);
  const fechoSemJustificacao = await pedir("POST", `/api/stock/inventarios/${inventario.id}/finalizar`, {
    token: ctx.token, corpo: {},
  });
  assert.equal(fechoSemJustificacao.status, 400);

  const comJustificacao = await pedir("POST", `/api/stock/inventarios/${inventario.id}/contagens`, {
    token: ctx.token,
    corpo: { contagens: [{ itemId: item.id, quantidadeContada: contado, justificacao: "Uma embalagem danificada na prateleira" }] },
  });
  assert.equal(comJustificacao.status, 200, JSON.stringify(comJustificacao.dados));

  const fecho = await pedir("POST", `/api/stock/inventarios/${inventario.id}/finalizar`, {
    token: ctx.token, corpo: { observacoes: "Ajuste aprovado pelo gestor" },
  });
  assert.equal(fecho.status, 200, JSON.stringify(fecho.dados));
  assert.equal(fecho.dados.dados.estado, "concluido");

  const dados = await painel();
  const a = dados.produtos.find((p) => p.id === ctx.medA);
  assert.equal(a.stock_fisico, 10);
});

test("devolucao em avaliacao nao volta ao stock disponivel antes da decisao", async () => {
  const venda = await vender(ctx.medA, 2);
  assert.equal(venda.status, 201, JSON.stringify(venda.dados));
  const itensVenda = venda.dados.dados.itens;

  const devolucao = await pedir("POST", `/api/vendas/${venda.dados.dados.id}/devolucoes`, {
    token: ctx.token,
    corpo: {
      motivo: "Cliente devolveu embalagem fechada",
      itens: itensVenda.map((item) => ({ itemVendaId: item.id, quantidade: item.quantidade })),
      avaliar: true,
    },
  });
  assert.equal(devolucao.status, 201, JSON.stringify(devolucao.dados));

  const pendente = await pedir("GET", "/api/stock/devolucoes-avaliacao", { token: ctx.token });
  assert.equal(pendente.status, 200);
  assert.equal(pendente.dados.dados.length, 2);

  const durante = await painel();
  const aDurante = durante.produtos.find((p) => p.id === ctx.medA);
  assert.equal(aDurante.stock_disponivel, 8);
  assert.ok(aDurante.stock_quarentena >= 2);

  for (const avaliacao of pendente.dados.dados) {
    const reintegrada = await pedir("POST", `/api/stock/devolucoes-avaliacao/${avaliacao.id}/avaliar`, {
      token: ctx.token, corpo: { decisao: "reintegrar", motivo: "Embalagem íntegra" },
    });
    assert.equal(reintegrada.status, 200, JSON.stringify(reintegrada.dados));
    assert.equal(reintegrada.dados.dados.estado, "reintegrado");
  }

  const depois = await painel();
  const aDepois = depois.produtos.find((p) => p.id === ctx.medA);
  assert.equal(aDepois.stock_disponivel, 10);
  assert.equal(aDepois.stock_quarentena, 0);
});

test("alertas inteligentes incluem reposicao, validade e lotes bloqueados", async () => {
  const resposta = await pedir("GET", "/api/stock/alertas-inteligentes", { token: ctx.token });
  assert.equal(resposta.status, 200, JSON.stringify(resposta.dados));
  const alertas = resposta.dados.dados;
  assert.ok(Array.isArray(alertas.stock_minimo));
  assert.ok(alertas.proximos_validade.length > 0);
  assert.ok(alertas.bloqueados.some((l) => l.lote_id === ctx.lotes.bloqueado));
  assert.ok(alertas.total >= 3);
});

test("relatorios exportam CSV, Excel e PDF imprimivel", async () => {
  for (const formato of ["csv", "xls", "pdf"]) {
    const resposta = await fetch(
      `${base}/api/stock/relatorios/entradas_saidas/exportar?formato=${formato}`,
      { headers: { Authorization: `Bearer ${ctx.token}`, "X-Filial-Id": ctx.filial } },
    );
    assert.equal(resposta.status, 200, formato);
    const texto = await resposta.text();
    assert.ok(texto.length > 50, formato);
    if (formato === "csv") assert.match(texto, /Data;Tipo/);
    if (formato === "pdf") assert.match(texto, /window\.print/);
  }
});

test("isolamento impede outra farmacia de ler ou mover stock alheio", async () => {
  const registo = await pedir("POST", "/api/auth/registo", {
    corpo: { empresaNome: "Farmacia Isolada", nome: "Outro Gestor", email: "isolado@teste.ao", palavraPasse: "LUGAFARMA2027" },
  });
  assert.equal(registo.status, 201, JSON.stringify(registo.dados));
  const outroToken = registo.dados.token;

  const inventario = await pedir("GET", `/api/stock/inventarios/${ctx.inventarioId}`, { token: outroToken });
  assert.equal(inventario.status, 404);

  const transferencia = await pedir("POST", "/api/stock/transferencias-armazem", {
    token: outroToken,
    corpo: {
      armazemOrigemId: ctx.armazemPrincipal, armazemDestinoId: ctx.armazemPrincipal,
      itens: [{ medicamentoId: ctx.medA, quantidade: 1 }],
    },
  });
  assert.ok([400, 404].includes(transferencia.status), JSON.stringify(transferencia.dados));

  const armazens = await pedir("GET", "/api/stock/armazens", { token: outroToken });
  assert.equal(armazens.status, 200);
  assert.equal(armazens.dados.dados.length, 1);
  assert.notEqual(armazens.dados.dados[0].id, ctx.armazemPrincipal);
});
