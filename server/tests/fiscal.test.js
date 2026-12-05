import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/fiscal-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-fiscal-exclusivo";
process.env.NODE_ENV = "test";

const { app } = await import("../index.js");
const servidor = app.listen(0, "127.0.0.1");
await once(servidor, "listening");
const base = `http://127.0.0.1:${servidor.address().port}`;
const ANO = new Date().getFullYear();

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
  const r = await pedir("POST", "/api/auth/registo", {
    corpo: { empresaNome: nome, nome: `Gestor ${nome}`, email, palavraPasse: "LUGAFARMA2026" },
  });
  assert.equal(r.status, 201, JSON.stringify(r.dados));
  return { token: r.dados.token, filial: r.dados.filial_id };
}

const A = await novaEmpresa("Farmacia Fiscal", "fiscal@teste.ao");

test("contribuinte arranca vazio e emissao exige cadastro", async () => {
  const vazio = await pedir("GET", "/api/fiscal/contribuinte", { token: A.token });
  assert.equal(vazio.status, 200);
  assert.equal(vazio.dados.dados, null);

  const semCadastro = await pedir("POST", "/api/fiscal/documentos", {
    token: A.token,
    corpo: { tipo: "factura", linhas: [{ descricao: "Teste", quantidade: 1, precoUnitarioCentavos: 1000, motivoIsencao: "Isento" }] },
  });
  assert.equal(semCadastro.status, 201); // rascunho pode existir antes do cadastro
  const emitir = await pedir("POST", `/api/fiscal/documentos/${semCadastro.dados.dados.id}/emitir`, { token: A.token });
  assert.equal(emitir.status, 400);
  assert.match(emitir.dados.erro, /cadastro fiscal/i);
});

test("cadastro fiscal valida NIF e nao aceita estado validado sem referencia", async () => {
  const incompleto = await pedir("PUT", "/api/fiscal/contribuinte", {
    token: A.token, corpo: { denominacaoSocial: "Farmacia Fiscal Lda" },
  });
  assert.equal(incompleto.status, 200);

  const nifInvalido = await pedir("PUT", "/api/fiscal/contribuinte", {
    token: A.token, corpo: { nif: "123" },
  });
  assert.equal(nifInvalido.status, 400);

  const validadoSemRef = await pedir("PUT", "/api/fiscal/contribuinte", {
    token: A.token, corpo: { estadoValidacao: "validado" },
  });
  assert.equal(validadoSemRef.status, 409);
});

test("cadastro completo com dados reais do contribuinte", async () => {
  const r = await pedir("PUT", "/api/fiscal/contribuinte", {
    token: A.token,
    corpo: {
      denominacaoSocial: "Farmacia Fiscal Lda",
      nif: "5000000001",
      sedeFiscal: "Luanda, Ingombota",
      endereco: "Rua da Missao, 12",
      regimeIva: "Regime geral",
      actividadeEconomica: "Comercio a retalho de produtos farmaceuticos",
    },
  });
  assert.equal(r.status, 200, JSON.stringify(r.dados));
  assert.equal(r.dados.dados.estado_validacao, "nao_submetido");
  assert.equal(r.dados.dados.numero_certificado, null);
});

let estabelecimentoId;
let serieFT;
let serieNC;
let serieFR;

test("estabelecimento, serie e regimes fiscais configurados pelo contribuinte", async () => {
  const estab = await pedir("POST", "/api/fiscal/estabelecimentos", {
    token: A.token, corpo: { codigo: "SEDE", designacao: "Sede fiscal", endereco: "Rua da Missao, 12" },
  });
  assert.equal(estab.status, 201, JSON.stringify(estab.dados));
  estabelecimentoId = estab.dados.dados.id;

  const ft = await pedir("POST", "/api/fiscal/series", {
    token: A.token, corpo: { tipoDocumento: "factura", ano: ANO, prefixo: "FTP", estabelecimentoId },
  });
  assert.equal(ft.status, 201, JSON.stringify(ft.dados));
  serieFT = ft.dados.dados.id;

  const fr = await pedir("POST", "/api/fiscal/series", {
    token: A.token, corpo: { tipoDocumento: "factura_recibo", ano: ANO, prefixo: "FRP", estabelecimentoId },
  });
  assert.equal(fr.status, 201, JSON.stringify(fr.dados));
  serieFR = fr.dados.dados.id;

  const nc = await pedir("POST", "/api/fiscal/series", {
    token: A.token, corpo: { tipoDocumento: "nota_credito", ano: ANO, prefixo: "NCP", estabelecimentoId },
  });
  assert.equal(nc.status, 201);
  serieNC = nc.dados.dados.id;

  const normal = await pedir("POST", "/api/fiscal/regimes", {
    token: A.token, corpo: { codigo: "NOR", designacao: "Taxa normal", taxaPercentagem: 14 },
  });
  assert.equal(normal.status, 201);

  const isento = await pedir("POST", "/api/fiscal/regimes", {
    token: A.token,
    corpo: { codigo: "ISE", designacao: "Isencao", taxaPercentagem: 0, motivoNaoLiquidacao: "Isencao indicada pelo contribuinte" },
  });
  assert.equal(isento.status, 201);

  const serieDuplicada = await pedir("POST", "/api/fiscal/series", {
    token: A.token, corpo: { tipoDocumento: "factura", ano: ANO, prefixo: "FTP", estabelecimentoId },
  });
  assert.equal(serieDuplicada.status, 409);
});

test("linha sem regime fiscal nao e assumida como tributada", async () => {
  const r = await pedir("POST", "/api/fiscal/documentos", {
    token: A.token,
    corpo: { tipo: "factura", serieId: serieFT, linhas: [{ descricao: "Paracetamol", quantidade: 2, precoUnitarioCentavos: 500 }] },
  });
  assert.equal(r.status, 400);
  assert.match(r.dados.erro, /tratamento fiscal/i);
});

function linha(descricao = "Paracetamol 500mg", preco = 1500) {
  return { descricao, quantidade: 2, unidade: "CX", precoUnitarioCentavos: preco, regimeCodigo: "NOR" };
}

test("emissao numera sequencialmente por serie e encadeia o hash", async () => {
  const primeiro = await pedir("POST", "/api/fiscal/documentos", {
    token: A.token, corpo: { tipo: "factura", serieId: serieFT, localOperacao: "Luanda", linhas: [linha()] },
  });
  assert.equal(primeiro.status, 201, JSON.stringify(primeiro.dados));
  const id1 = primeiro.dados.dados.id;

  const semSerie = await pedir("POST", `/api/fiscal/documentos/${id1}/emitir`, { token: A.token });
  assert.equal(semSerie.status, 200, JSON.stringify(semSerie.dados));

  const doc1 = semSerie.dados.dados;
  assert.equal(doc1.estado, "emitido");
  assert.equal(doc1.numero, `FTP/${ANO}/000001`);
  assert.match(doc1.hash_integridade, /^[a-f0-9]{64}$/);
  assert.equal(doc1.total_centavos, 3420); // 2 x 1500 + 14%
  assert.equal(doc1.imposto_centavos, 420);

  const segundo = await pedir("POST", "/api/fiscal/documentos", {
    token: A.token, corpo: { tipo: "factura", serieId: serieFT, linhas: [linha("Ibuprofeno", 1000)] },
  });
  const emitido2 = await pedir("POST", `/api/fiscal/documentos/${segundo.dados.dados.id}/emitir`, { token: A.token });
  assert.equal(emitido2.dados.dados.numero, `FTP/${ANO}/000002`);
  assert.equal(emitido2.dados.dados.hash_anterior, doc1.hash_integridade);

  const reemitir = await pedir("POST", `/api/fiscal/documentos/${id1}/emitir`, { token: A.token });
  assert.equal(reemitir.status, 409);
});

test("documento emitido e imutavel e nao pode ser eliminado", async () => {
  const lista = await pedir("GET", "/api/fiscal/documentos", { token: A.token });
  const emitido = lista.dados.dados.find((d) => d.numero === `FTP/${ANO}/000001`);

  const alterar = await pedir("PATCH", `/api/fiscal/documentos/${emitido.id}`, {
    token: A.token, corpo: { linhas: [linha("Alterado")] },
  });
  assert.equal(alterar.status, 409);

  const eliminar = await pedir("DELETE", `/api/fiscal/documentos/${emitido.id}`, { token: A.token });
  assert.equal(eliminar.status, 404);

  const confirmar = await pedir("GET", `/api/fiscal/documentos/${emitido.id}`, { token: A.token });
  assert.equal(confirmar.status, 200);
  assert.equal(confirmar.dados.dados.estado, "emitido");
  assert.equal(confirmar.dados.linhas.length, 1);
  assert.equal(confirmar.dados.eventos[0].acao, "criar_rascunho");
});

test("validado exige confirmacao oficial e respeita a sequencia de estados", async () => {
  const lista = await pedir("GET", "/api/fiscal/documentos", { token: A.token });
  const alvo = lista.dados.dados.find((d) => d.numero === `FTP/${ANO}/000002`);

  const salto = await pedir("POST", `/api/fiscal/documentos/${alvo.id}/estado`, {
    token: A.token, corpo: { estado: "validado" },
  });
  assert.equal(salto.status, 409);

  const pendente = await pedir("POST", `/api/fiscal/documentos/${alvo.id}/estado`, {
    token: A.token, corpo: { estado: "pendente_comunicacao" },
  });
  assert.equal(pendente.status, 200);

  const emValidacao = await pedir("POST", `/api/fiscal/documentos/${alvo.id}/estado`, {
    token: A.token, corpo: { estado: "em_validacao" },
  });
  assert.equal(emValidacao.status, 200);

  const semDados = await pedir("POST", `/api/fiscal/documentos/${alvo.id}/estado`, {
    token: A.token, corpo: { estado: "validado" },
  });
  assert.equal(semDados.status, 409);

  const comDados = await pedir("POST", `/api/fiscal/documentos/${alvo.id}/estado`, {
    token: A.token,
    corpo: {
      estado: "validado",
      numeroValidacao: "REF-INTERNA-0001",
      dataValidacao: new Date().toISOString().slice(0, 10),
      referenciaValidacao: "Confirmacao registada manualmente pela farmacia",
    },
  });
  assert.equal(comDados.status, 200, JSON.stringify(comDados.dados));
  assert.equal(comDados.dados.dados.estado, "validado");
  assert.equal(comDados.dados.dados.numero_validacao, "REF-INTERNA-0001");

  const historico = await pedir("GET", `/api/fiscal/documentos/${alvo.id}`, { token: A.token });
  const estados = historico.dados.eventos.map((e) => e.estado_novo);
  assert.deepEqual(estados, ["rascunho", "emitido", "pendente_comunicacao", "em_validacao", "validado"]);
});

test("correccao por nota de credito sem apagar o documento original", async () => {
  const doc = await pedir("POST", "/api/fiscal/documentos", {
    token: A.token, corpo: { tipo: "factura_recibo", serieId: serieFR, linhas: [linha("Amoxicilina", 2000)] },
  });
  const emitido = await pedir("POST", `/api/fiscal/documentos/${doc.dados.dados.id}/emitir`, { token: A.token });
  assert.equal(emitido.status, 200);

  const semMotivo = await pedir("POST", `/api/fiscal/documentos/${emitido.dados.dados.id}/nota-credito`, {
    token: A.token, corpo: { serieId: serieNC },
  });
  assert.equal(semMotivo.status, 400);

  const nc = await pedir("POST", `/api/fiscal/documentos/${emitido.dados.dados.id}/nota-credito`, {
    token: A.token, corpo: { serieId: serieNC, motivo: "Devolucao total ao cliente" },
  });
  assert.equal(nc.status, 201, JSON.stringify(nc.dados));
  assert.equal(nc.dados.dados.tipo, "nota_credito");
  assert.equal(nc.dados.dados.numero, `NCP/${ANO}/000001`);
  assert.equal(nc.dados.dados.documento_origem_id, emitido.dados.dados.id);
  assert.equal(nc.dados.origem.estado, "corrigido");

  const original = await pedir("GET", `/api/fiscal/documentos/${emitido.dados.dados.id}`, { token: A.token });
  assert.equal(original.dados.dados.total_centavos, 4560);
  const acoes = original.dados.eventos.map((e) => e.acao);
  assert.ok(acoes.includes("corrigido_por_nota_credito"));
});

test("documentos fiscais de uma farmacia nao sao visiveis noutra", async () => {
  const B = await novaEmpresa("Farmacia Beta Fiscal", "beta-fiscal@teste.ao");
  const listaB = await pedir("GET", "/api/fiscal/documentos", { token: B.token });
  assert.equal(listaB.status, 200);
  assert.deepEqual(listaB.dados.dados, []);

  const doA = await pedir("GET", "/api/fiscal/documentos", { token: A.token });
  const idA = doA.dados.dados[0].id;
  const espiar = await pedir("GET", `/api/fiscal/documentos/${idA}`, { token: B.token });
  assert.equal(espiar.status, 404);

  const contribuinteB = await pedir("GET", "/api/fiscal/contribuinte", { token: B.token });
  assert.equal(contribuinteB.dados.dados, null);
});

async function utilizador(papel, email) {
  const criado = await pedir("POST", "/api/utilizadores", {
    token: A.token, corpo: { nome: `Utilizador ${papel}`, email, palavraPasse: "LUGAFARMA2026", papel },
  });
  assert.ok([200, 201].includes(criado.status), JSON.stringify(criado.dados));
  const sessao = await pedir("POST", "/api/auth/login", { corpo: { email, palavraPasse: "LUGAFARMA2026" } });
  assert.equal(sessao.status, 200);
  return sessao.dados.token;
}

test("perfis: caixa sem acesso fiscal, farmaceutico apenas leitura", async () => {
  const caixa = await utilizador("operador_caixa", "caixa-fiscal@teste.ao");
  assert.equal((await pedir("GET", "/api/fiscal/documentos", { token: caixa })).status, 403);

  const farmaceutico = await utilizador("farmaceutico", "farmaceutico-fiscal@teste.ao");
  assert.equal((await pedir("GET", "/api/fiscal/documentos", { token: farmaceutico })).status, 200);
  assert.equal((await pedir("GET", "/api/fiscal/documentacao", { token: farmaceutico })).status, 200);
  const criarSerie = await pedir("POST", "/api/fiscal/series", {
    token: farmaceutico, corpo: { tipoDocumento: "recibo", ano: ANO, prefixo: "RCX", estabelecimentoId },
  });
  assert.equal(criarSerie.status, 403);
});

test("resumo fiscal e documentacao nao afirmam certificacao", async () => {
  const resumo = await pedir("GET", "/api/fiscal/resumo", { token: A.token });
  assert.equal(resumo.status, 200);
  assert.equal(resumo.dados.contribuinte_completo, true);
  assert.equal(resumo.dados.estado_software, "nao_submetido");
  assert.equal(resumo.dados.numero_certificado, null);

  const documentacao = await pedir("GET", "/api/fiscal/documentacao", { token: A.token });
  assert.match(documentacao.dados.aviso, /nao esta certificado/i);
  assert.ok(documentacao.dados.pendente.length > 0);
});
