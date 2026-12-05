import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";

const ficheiroTeste = path.resolve(process.cwd(), `data/teste-crm-${Date.now()}.db`);
process.env.FARMGEST_DB = ficheiroTeste;
process.env.FARMGEST_JWT_SECRET = "segredo-de-teste-crm-fase8";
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
let seq = 0;
const opId = (p = "crm") => `${p}-${Date.now()}-${++seq}`;
const hoje = new Date().toISOString().slice(0, 10);
const futuro = (dias) => {
  const data = new Date();
  data.setDate(data.getDate() + dias);
  return data.toISOString().slice(0, 10);
};

async function criarCliente(corpo) {
  return pedir("POST", "/api/clientes", { token: ctx.token, corpo });
}

test("prepara empresa, produtos e programa de fidelização", async () => {
  const registo = await pedir("POST", "/api/auth/registo", {
    corpo: {
      empresaNome: "Farmacia CRM Angola", nome: "Gestor CRM",
      email: "crm@teste.ao", palavraPasse: "LUGAFARMA2028",
    },
  });
  assert.equal(registo.status, 201, JSON.stringify(registo.dados));
  ctx.token = registo.dados.token;
  ctx.filial = registo.dados.filial_id;
  const membro = get(
    `SELECT m.empresa_id, m.utilizador_id FROM membros_empresa m
       JOIN utilizadores u ON u.id = m.utilizador_id WHERE u.email = ?`,
    ["crm@teste.ao"],
  );
  ctx.empresa = membro.empresa_id;
  ctx.utilizador = membro.utilizador_id;

  const categoria = await pedir("POST", "/api/categorias", {
    token: ctx.token, corpo: { nome: "Farmacia CRM" },
  });
  const medicamento = await pedir("POST", "/api/medicamentos", {
    token: ctx.token,
    corpo: {
      nome: "Paracetamol CRM 500 mg", categoriaId: categoria.dados.dados.id,
      precoCompraCentavos: 8000, precoVendaCentavos: 25000, codigoBarras: "7890000099001",
    },
  });
  assert.equal(medicamento.status, 201, JSON.stringify(medicamento.dados));
  ctx.medicamento = medicamento.dados.dados.id;
  const loteId = crypto.randomUUID().replace(/-/g, "");
  run(`INSERT INTO lotes (id, empresa_id, medicamento_id, numero_lote, data_validade) VALUES (?,?,?,?,?)`,
    [loteId, ctx.empresa, ctx.medicamento, "CRM-L1", futuro(300)]);
  run(
    `INSERT INTO movimentos_stock (empresa_id, filial_id, medicamento_id, lote_id, tipo, quantidade, motivo)
     VALUES (?,?,?,?, 'entrada', 200, 'Carga inicial de teste')`,
    [ctx.empresa, ctx.filial, ctx.medicamento, loteId],
  );

  const config = await pedir("PUT", "/api/clientes/fidelizacao/config", {
    token: ctx.token,
    corpo: { activo: true, pontosPor1000Kz: 10, validadeDias: 365, minimoResgate: 1, valorPontoCentavos: 100 },
  });
  assert.equal(config.status, 200, JSON.stringify(config.dados));
  ctx.recompensa = (await pedir("POST", "/api/clientes/fidelizacao/recompensas", {
    token: ctx.token, corpo: { nome: "Vale 5.000 Kz", pontos: 3, descontoCentavos: 5000 },
  })).dados.dados.id;

  const operador = await pedir("POST", "/api/utilizadores", {
    token: ctx.token,
    corpo: {
      nome: "Operador CRM", email: "operador-crm@teste.ao", papel: "operador_caixa",
      palavraPasse: "CaixaCrm2028", filialIds: [ctx.filial],
    },
  });
  assert.equal(operador.status, 201, JSON.stringify(operador.dados));
  const login = await pedir("POST", "/api/auth/login", {
    corpo: { email: "operador-crm@teste.ao", palavraPasse: "CaixaCrm2028" },
  });
  ctx.tokenOperador = login.dados.token;
});

test("cadastro completo gera código automático e valida finalidade", async () => {
  const semFinalidade = await criarCliente({
    nome: "Cliente Sem Finalidade", dataNascimento: "1990-05-10",
  });
  assert.equal(semFinalidade.status, 400);
  assert.match(semFinalidade.dados.erro, /finalidade/i);

  const resposta = await criarCliente({
    nome: "Ana Paula Domingos", tipo: "paciente", nif: "5417000777",
    telefone: "+244 923 555 111", email: "ANA.CRM@teste.ao",
    endereco: "Rua das Flores, 12", municipio: "Belas", provincia: "Luanda", pais: "Angola",
    dataNascimento: "1992-03-14", sexo: "F", documentoNumero: "BI-00998877",
    finalidadeDados: "Prestação de cuidados farmacêuticos e histórico de compras",
    observacoesAdministrativas: "Prefere atendimento no balcão 1",
    preferenciasAtendimento: "Contacto por telefone",
    consentimentoComercial: true, consentimentoDados: true,
    canaisComunicacao: ["telefone", "whatsapp"], fidelizacaoInscrito: true,
  });
  assert.equal(resposta.status, 201, JSON.stringify(resposta.dados));
  const cliente = resposta.dados.dados;
  assert.match(cliente.codigo_cliente, /^CLI-/);
  assert.equal(cliente.finalidade_dados, "Prestação de cuidados farmacêuticos e histórico de compras");
  assert.equal(cliente.consentimento_comercial, 1);
  assert.equal(cliente.fidelizacao_inscrito, 1);
  assert.equal(cliente.anonimizado, 0);
  ctx.clienteA = cliente.id;
  ctx.codigoA = cliente.codigo_cliente;

  const minimo = await criarCliente({ nome: "Cliente Ocasional CRM", telefone: "923555222" });
  assert.equal(minimo.status, 201, JSON.stringify(minimo.dados));
  ctx.clienteB = minimo.dados.dados.id;
});

test("impede duplicados por NIF, telefone e email, mesmo em concorrência", async () => {
  const porNif = await criarCliente({ nome: "Outro Nome", nif: "5417000777" });
  assert.equal(porNif.status, 409);
  assert.equal(porNif.dados.detalhes.campo, "NIF");

  const porTelefone = await criarCliente({ nome: "Outro Telefone", telefone: "923555111" });
  assert.equal(porTelefone.status, 409);
  assert.equal(porTelefone.dados.detalhes.campo, "telefone");

  const porEmail = await criarCliente({ nome: "Outro Email", email: "ana.crm@teste.ao" });
  assert.equal(porEmail.status, 409);
  assert.equal(porEmail.dados.detalhes.campo, "email");

  const [primeiro, segundo] = await Promise.all([
    criarCliente({ nome: "Concorrente Um", nif: "5417000888", telefone: "923700001" }),
    criarCliente({ nome: "Concorrente Dois", nif: "5417000888", telefone: "923700002" }),
  ]);
  const estados = [primeiro.status, segundo.status].sort((a, b) => a - b);
  assert.deepEqual(estados, [201, 409], JSON.stringify([primeiro.dados, segundo.dados]));
});

test("edição valida campos, impede duplicação e mantém histórico de consentimento", async () => {
  const edicao = await pedir("PATCH", `/api/clientes/${ctx.clienteA}`, {
    token: ctx.token,
    corpo: {
      telefone: "+244 923 555 999", municipio: "Talatona",
      observacoesAdministrativas: "Actualizado no CRM", consentimentoComercial: false,
    },
  });
  assert.equal(edicao.status, 200, JSON.stringify(edicao.dados));
  assert.equal(edicao.dados.dados.telefone, "+244 923 555 999");
  assert.equal(edicao.dados.dados.municipio, "Talatona");
  assert.equal(edicao.dados.dados.consentimento_comercial, 0);

  const nifB = await pedir("PATCH", `/api/clientes/${ctx.clienteB}`, {
    token: ctx.token, corpo: { nif: "5417000999" },
  });
  assert.equal(nifB.status, 200, JSON.stringify(nifB.dados));

  const duplicar = await pedir("PATCH", `/api/clientes/${ctx.clienteA}`, {
    token: ctx.token, corpo: { nif: "5417000999" },
  });
  assert.equal(duplicar.status, 409);

  const invalido = await pedir("PATCH", `/api/clientes/${ctx.clienteA}`, {
    token: ctx.token, corpo: { email: "email-invalido" },
  });
  assert.equal(invalido.status, 400);

  const perfil = await pedir("GET", `/api/clientes/${ctx.clienteA}/perfil`, { token: ctx.token });
  assert.equal(perfil.status, 200, JSON.stringify(perfil.dados));
  assert.ok(perfil.dados.dados.consentimentos.some((c) => c.tipo === "comercial" && c.accao === "revogado"));
});

test("pesquisa por nome, código, telefone, email, NIF e documento com paginação", async () => {
  const porNome = await pedir("GET", "/api/clientes?q=Ana%20Paula", { token: ctx.token });
  assert.equal(porNome.status, 200);
  assert.equal(porNome.dados.dados[0].id, ctx.clienteA);

  const porCodigo = await pedir("GET", `/api/clientes?q=${encodeURIComponent(ctx.codigoA)}`, { token: ctx.token });
  assert.equal(porCodigo.dados.dados[0].id, ctx.clienteA);

  const porTelefone = await pedir("GET", "/api/clientes?q=923555999", { token: ctx.token });
  assert.equal(porTelefone.dados.dados[0].id, ctx.clienteA);

  const porEmail = await pedir("GET", "/api/clientes?q=ana.crm%40teste.ao", { token: ctx.token });
  assert.equal(porEmail.dados.dados[0].id, ctx.clienteA);

  const porNif = await pedir("GET", "/api/clientes?q=5417000777", { token: ctx.token });
  assert.equal(porNif.dados.dados[0].id, ctx.clienteA);

  const porDocumento = await pedir("GET", "/api/clientes?q=BI-00998877", { token: ctx.token });
  assert.equal(porDocumento.dados.dados[0].id, ctx.clienteA);

  const paginado = await pedir("GET", "/api/clientes?limite=1&pagina=1", { token: ctx.token });
  assert.equal(paginado.dados.limite, 1);
  assert.equal(paginado.dados.dados.length, 1);
  assert.ok(paginado.dados.total >= 2);
  assert.ok(paginado.dados.paginas >= 2);

  const semCompras = await pedir("GET", "/api/clientes?segmento=sem_compras", { token: ctx.token });
  assert.ok(semCompras.dados.dados.every((c) => Number(c.total_compras) === 0));
});

test("painel de clientes apresenta indicadores reais e evolução", async () => {
  const painel = await pedir("GET", `/api/clientes/painel?desde=${hoje}&ate=${hoje}`, { token: ctx.token });
  assert.equal(painel.status, 200, JSON.stringify(painel.dados));
  const dados = painel.dados.dados;
  assert.ok(dados.indicadores.total_clientes >= 3);
  assert.ok(dados.indicadores.novos >= 3);
  assert.ok(dados.indicadores.activos >= 0);
  assert.ok(dados.indicadores.sem_compras_recentes >= 1);
  assert.equal(dados.indicadores.transaccoes_periodo, 0);
  assert.equal(dados.indicadores.valor_medio_cliente_centavos, 0);
  assert.ok(Array.isArray(dados.evolucao));
  assert.ok(dados.evolucao.length >= 1);
  assert.ok(Array.isArray(dados.segmentos));
});

test("venda no POS acumula pontos e histórico; anulação reverte pontos", async () => {
  const venda = await pedir("POST", "/api/vendas", {
    token: ctx.token,
    corpo: {
      operacaoId: opId("venda-crm"),
      clienteId: ctx.clienteA,
      itens: [{ medicamentoId: ctx.medicamento, quantidade: 2 }],
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 50000 }],
    },
  });
  assert.equal(venda.status, 201, JSON.stringify(venda.dados));
  ctx.venda = venda.dados.dados.id;

  const fidelizacao = await pedir("GET", `/api/clientes/${ctx.clienteA}/fidelizacao`, { token: ctx.token });
  assert.equal(fidelizacao.status, 200);
  assert.equal(fidelizacao.dados.dados.saldo, 5);
  assert.ok(fidelizacao.dados.dados.historico.some((m) => m.tipo === "acumulacao" && m.pontos === 5));

  const perfil = await pedir("GET", `/api/clientes/${ctx.clienteA}/perfil`, { token: ctx.token });
  const dados = perfil.dados.dados;
  assert.equal(dados.agregados.total_compras, 1);
  assert.equal(dados.agregados.total_centavos, 50000);
  assert.equal(dados.agregados.ticket_medio_centavos, 50000);
  assert.equal(dados.vendas[0].filial_nome, "Filial principal");
  assert.equal(dados.vendas[0].metodos, "dinheiro");
  assert.equal(dados.vendas[0].estado, "concluida");
  assert.ok(dados.acessos.some((a) => a.acao === "visualizar_perfil"));

  const anulada = await pedir("POST", `/api/vendas/${ctx.venda}/anular`, {
    token: ctx.token, corpo: { motivo: "Venda de teste para reverter pontos" },
  });
  assert.equal(anulada.status, 200, JSON.stringify(anulada.dados));
  const depois = await pedir("GET", `/api/clientes/${ctx.clienteA}/fidelizacao`, { token: ctx.token });
  assert.equal(depois.dados.dados.saldo, 0);
  assert.ok(depois.dados.dados.historico.some((m) => m.tipo === "reversao_anulacao" && m.pontos === -5));
});

test("devolução parcial reverte pontos proporcionalmente e resgate respeita saldo", async () => {
  const venda = await pedir("POST", "/api/vendas", {
    token: ctx.token,
    corpo: {
      operacaoId: opId("venda-devolucao"),
      clienteId: ctx.clienteA,
      itens: [{ medicamentoId: ctx.medicamento, quantidade: 2 }],
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 50000 }],
    },
  });
  assert.equal(venda.status, 201, JSON.stringify(venda.dados));
  const detalhe = venda.dados.dados;
  assert.ok(detalhe.itens[0].id);

  const devolucao = await pedir("POST", `/api/vendas/${detalhe.id}/devolucoes`, {
    token: ctx.token,
    corpo: { motivo: "Devolução parcial de teste", itens: [{ itemVendaId: detalhe.itens[0].id, quantidade: 1 }] },
  });
  assert.equal(devolucao.status, 201, JSON.stringify(devolucao.dados));

  const fidelizacao = await pedir("GET", `/api/clientes/${ctx.clienteA}/fidelizacao`, { token: ctx.token });
  assert.equal(fidelizacao.dados.dados.saldo, 2);
  assert.ok(fidelizacao.dados.dados.historico.some((m) => m.tipo === "reversao_devolucao" && m.pontos < 0));

  const resgate = await pedir("POST", `/api/clientes/${ctx.clienteA}/fidelizacao/resgatar`, {
    token: ctx.token, corpo: { recompensaId: ctx.recompensa },
  });
  assert.equal(resgate.status, 409, "saldo insuficiente deve ser bloqueado");

  const venda2 = await pedir("POST", "/api/vendas", {
    token: ctx.token,
    corpo: {
      operacaoId: opId("venda-pontos"),
      clienteId: ctx.clienteA,
      itens: [{ medicamentoId: ctx.medicamento, quantidade: 2 }],
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 50000 }],
    },
  });
  assert.equal(venda2.status, 201, JSON.stringify(venda2.dados));
  const resgateOk = await pedir("POST", `/api/clientes/${ctx.clienteA}/fidelizacao/resgatar`, {
    token: ctx.token, corpo: { recompensaId: ctx.recompensa },
  });
  assert.equal(resgateOk.status, 201, JSON.stringify(resgateOk.dados));
  assert.match(resgateOk.dados.dados.resgate.codigo, /^RES-/);
  assert.equal(resgateOk.dados.dados.resgate.desconto_centavos, 5000);
  assert.equal(resgateOk.dados.dados.saldo, 4);
  ctx.resgate = resgateOk.dados.dados.resgate.id;

  const utilizacao = await pedir("PATCH", `/api/clientes/${ctx.clienteA}/fidelizacao/resgates/${ctx.resgate}/utilizar`, {
    token: ctx.token, corpo: { vendaId: venda2.dados.dados.id },
  });
  assert.equal(utilizacao.status, 200, JSON.stringify(utilizacao.dados));
  assert.equal(utilizacao.dados.dados.estado, "utilizado");
});

test("operações offline sincronizam pontos sem duplicar", async () => {
  const antes = await pedir("GET", `/api/clientes/${ctx.clienteA}/fidelizacao`, { token: ctx.token });
  const operacaoId = opId("offline-crm");
  const operacao = {
    operacaoId, tipo: "venda", clienteId: ctx.clienteA,
    itens: [{ medicamentoId: ctx.medicamento, quantidade: 1 }],
    pagamentos: [{ metodo: "dinheiro", valorCentavos: 25000 }],
  };
  const sincronizacao = await pedir("POST", "/api/sync/operacoes", {
    token: ctx.token,
    corpo: { dispositivo: { identificador: "crm-offline-1", nome: "POS CRM" }, operacoes: [operacao] },
  });
  assert.equal(sincronizacao.status, 200, JSON.stringify(sincronizacao.dados));
  assert.equal(sincronizacao.dados.resultados[0].estado, "aplicada");

  const depois = await pedir("GET", `/api/clientes/${ctx.clienteA}/fidelizacao`, { token: ctx.token });
  assert.equal(depois.dados.dados.saldo, antes.dados.dados.saldo + 2);

  const repetida = await pedir("POST", "/api/sync/operacoes", {
    token: ctx.token,
    corpo: { dispositivo: { identificador: "crm-offline-1" }, operacoes: [operacao] },
  });
  assert.equal(repetida.dados.resultados[0].estado, "duplicada");
  const final = await pedir("GET", `/api/clientes/${ctx.clienteA}/fidelizacao`, { token: ctx.token });
  assert.equal(final.dados.dados.saldo, depois.dados.dados.saldo);
});

test("devolução parcial seguida de anulação não deixa pontos residuais", async () => {
  const cliente = await criarCliente({
    nome: "Cliente Reversao Combinada", telefone: "923888444",
    fidelizacaoInscrito: true, consentimentoDados: true,
  });
  assert.equal(cliente.status, 201, JSON.stringify(cliente.dados));
  const clienteId = cliente.dados.dados.id;
  const venda = await pedir("POST", "/api/vendas", {
    token: ctx.token,
    corpo: {
      operacaoId: opId("venda-combinada"), clienteId,
      itens: [{ medicamentoId: ctx.medicamento, quantidade: 2 }],
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 50000 }],
    },
  });
  assert.equal(venda.status, 201, JSON.stringify(venda.dados));
  assert.equal((await pedir("GET", `/api/clientes/${clienteId}/fidelizacao`, { token: ctx.token })).dados.dados.saldo, 5);

  const devolucao = await pedir("POST", `/api/vendas/${venda.dados.dados.id}/devolucoes`, {
    token: ctx.token,
    corpo: { motivo: "Devolução parcial antes da anulação", itens: [{ itemVendaId: venda.dados.dados.itens[0].id, quantidade: 1 }] },
  });
  assert.equal(devolucao.status, 201, JSON.stringify(devolucao.dados));
  assert.equal((await pedir("GET", `/api/clientes/${clienteId}/fidelizacao`, { token: ctx.token })).dados.dados.saldo, 2);

  const anulacao = await pedir("POST", `/api/vendas/${venda.dados.dados.id}/anular`, {
    token: ctx.token, corpo: { motivo: "Anulação do remanescente após devolução" },
  });
  assert.equal(anulacao.status, 200, JSON.stringify(anulacao.dados));
  const final = await pedir("GET", `/api/clientes/${clienteId}/fidelizacao`, { token: ctx.token });
  assert.equal(final.dados.dados.saldo, 0);
  assert.ok(final.dados.dados.historico.some((m) => m.tipo === "reversao_devolucao"));
  assert.ok(final.dados.dados.historico.some((m) => m.tipo === "reversao_anulacao"));
});

test("consentimento, comunicação e opt-out são respeitados", async () => {
  const campanhaSemConsentimento = await pedir("POST", `/api/clientes/${ctx.clienteB}/comunicacoes`, {
    token: ctx.token,
    corpo: { canal: "email", mensagem: "Campanha de teste", campanha: true },
  });
  assert.equal(campanhaSemConsentimento.status, 409);

  const administrativa = await pedir("POST", `/api/clientes/${ctx.clienteB}/comunicacoes`, {
    token: ctx.token,
    corpo: { canal: "telefone", direccao: "saida", assunto: "Confirmação", mensagem: "Contacto administrativo registado" },
  });
  assert.equal(administrativa.status, 201, JSON.stringify(administrativa.dados));
  assert.equal(administrativa.dados.dados.estado, "registado");
  assert.equal(administrativa.dados.dados.consentimento, 0);

  const consentimento = await pedir("POST", `/api/clientes/${ctx.clienteB}/consentimentos`, {
    token: ctx.token,
    corpo: { tipo: "comercial", accao: "concedido", finalidade: "Campanhas informativas autorizadas", canal: "email" },
  });
  assert.equal(consentimento.status, 201, JSON.stringify(consentimento.dados));

  const campanha = await pedir("POST", `/api/clientes/${ctx.clienteB}/comunicacoes`, {
    token: ctx.token,
    corpo: { canal: "email", mensagem: "Campanha autorizada", campanha: true },
  });
  assert.equal(campanha.status, 201, JSON.stringify(campanha.dados));
  assert.equal(campanha.dados.dados.consentimento, 1);

  const envio = await pedir("POST", `/api/clientes/${ctx.clienteB}/comunicacoes`, {
    token: ctx.token,
    corpo: { canal: "whatsapp", mensagem: "Mensagem automática", campanha: true, enviar: true },
  });
  assert.equal(envio.status, 409);
  assert.match(envio.dados.erro, /integração|integração oficial|configurad/i);

  const optOut = await pedir("POST", `/api/clientes/${ctx.clienteB}/consentimentos`, {
    token: ctx.token,
    corpo: { tipo: "comercial", accao: "revogado", finalidade: "Pedido de cancelamento de comunicações" },
  });
  assert.equal(optOut.status, 201);
  const aposOptOut = await pedir("POST", `/api/clientes/${ctx.clienteB}/comunicacoes`, {
    token: ctx.token, corpo: { canal: "email", mensagem: "Nova campanha", campanha: true },
  });
  assert.equal(aposOptOut.status, 409);

  const historico = await pedir("GET", `/api/clientes/${ctx.clienteB}/comunicacoes`, { token: ctx.token });
  assert.ok(historico.dados.dados.length >= 2);
  const perfil = await pedir("GET", `/api/clientes/${ctx.clienteB}/perfil`, { token: ctx.token });
  assert.ok(perfil.dados.dados.consentimentos.some((c) => c.accao === "revogado"));
});

test("privacidade: acesso registado, exportação, anexos e anonimização legal", async () => {
  const documento = await pedir("POST", `/api/clientes/${ctx.clienteA}/documentos`, {
    token: ctx.token,
    corpo: {
      nome: "Cartao de beneficiario.pdf", tipo: "pdf",
      finalidade: "Comprovativo de beneficiário para facturação",
      conteudoBase64: Buffer.from("documento confidencial de teste").toString("base64"),
    },
  });
  assert.equal(documento.status, 201, JSON.stringify(documento.dados));
  assert.ok(documento.dados.dados.tamanho_bytes > 0);

  const lista = await pedir("GET", `/api/clientes/${ctx.clienteA}/documentos`, { token: ctx.token });
  assert.equal(lista.dados.dados.length, 1);

  const operadorDocs = await pedir("GET", `/api/clientes/${ctx.clienteA}/documentos`, { token: ctx.tokenOperador });
  assert.equal(operadorDocs.status, 403);

  const exportacao = await pedir("GET", `/api/clientes/${ctx.clienteA}/exportar`, { token: ctx.token });
  assert.equal(exportacao.status, 200, JSON.stringify(exportacao.dados));
  assert.ok(exportacao.dados.dados.cliente.nome);
  assert.ok(exportacao.dados.dados.vendas.length >= 1);
  assert.ok(exportacao.dados.dados.consentimentos.length >= 1);

  const operadorExport = await pedir("GET", `/api/clientes/${ctx.clienteA}/exportar`, { token: ctx.tokenOperador });
  assert.equal(operadorExport.status, 403);

  const config = await pedir("PUT", "/api/clientes/privacidade/config", {
    token: ctx.token, corpo: { retencaoMeses: 60, finalidadePadrao: "Gestão da relação e obrigações legais" },
  });
  assert.equal(config.status, 200, JSON.stringify(config.dados));
  assert.equal(config.dados.dados.retencao_meses, 60);

  const anonimizarB = await pedir("POST", `/api/clientes/${ctx.clienteB}/anonimizar`, {
    token: ctx.token, corpo: { motivo: "Pedido de eliminação de dados pessoais pelo titular" },
  });
  assert.equal(anonimizarB.status, 200, JSON.stringify(anonimizarB.dados));
  assert.equal(anonimizarB.dados.dados.nome, "Cliente anonimizado");
  assert.equal(anonimizarB.dados.dados.telefone, null);
  assert.equal(anonimizarB.dados.dados.anonimizado, 1);

  const repetir = await pedir("POST", `/api/clientes/${ctx.clienteB}/anonimizar`, {
    token: ctx.token, corpo: { motivo: "Repetir pedido" },
  });
  assert.equal(repetir.status, 409);
  const editarAnonimo = await pedir("PATCH", `/api/clientes/${ctx.clienteB}`, {
    token: ctx.token, corpo: { nome: "Nome Reintroduzido" },
  });
  assert.equal(editarAnonimo.status, 409);
});

test("anonimização bloqueada por retenção fiscal", async () => {
  const cliente = await criarCliente({ nome: "Cliente Com Factura", nif: "5417000666" });
  assert.equal(cliente.status, 201);
  const id = cliente.dados.dados.id;
  const venda = await pedir("POST", "/api/vendas", {
    token: ctx.token,
    corpo: {
      operacaoId: opId("venda-fiscal-crm"), clienteId: id,
      itens: [{ medicamentoId: ctx.medicamento, quantidade: 1 }],
      pagamentos: [{ metodo: "dinheiro", valorCentavos: 25000 }],
    },
  });
  assert.equal(venda.status, 201, JSON.stringify(venda.dados));
  const documentoId = crypto.randomUUID().replace(/-/g, "");
  run(
    `INSERT INTO documentos_fiscais (id, empresa_id, tipo, numero, estado, total_centavos)
     VALUES (?,?, 'factura_recibo', 'FRP/TESTE/1', 'emitido', 25000)`,
    [documentoId, ctx.empresa],
  );
  run(`UPDATE vendas SET documento_fiscal_id = ? WHERE id = ?`, [documentoId, venda.dados.dados.id]);

  const bloqueado = await pedir("POST", `/api/clientes/${id}/anonimizar`, {
    token: ctx.token, corpo: { motivo: "Pedido do titular com factura emitida" },
  });
  assert.equal(bloqueado.status, 409);
  assert.match(bloqueado.dados.erro, /documentos fiscais|conserva/i);
});

test("permissões por perfil limitam fidelização, privacidade e exportação", async () => {
  const listar = await pedir("GET", "/api/clientes", { token: ctx.tokenOperador });
  assert.equal(listar.status, 200);

  const config = await pedir("PUT", "/api/clientes/fidelizacao/config", {
    token: ctx.tokenOperador, corpo: { activo: true },
  });
  assert.equal(config.status, 403);

  const resgate = await pedir("POST", `/api/clientes/${ctx.clienteA}/fidelizacao/resgatar`, {
    token: ctx.tokenOperador, corpo: { recompensaId: ctx.recompensa },
  });
  assert.equal(resgate.status, 403);

  const comunicacao = await pedir("POST", `/api/cliente/${ctx.clienteA}/comunicacoes`, {
    token: ctx.tokenOperador, corpo: { canal: "telefone", mensagem: "Teste" },
  });
  assert.equal(comunicacao.status, 404);

  const comunicacaoReal = await pedir("POST", `/api/clientes/${ctx.clienteA}/comunicacoes`, {
    token: ctx.tokenOperador, corpo: { canal: "telefone", mensagem: "Teste" },
  });
  assert.equal(comunicacaoReal.status, 403);

  const anonimizar = await pedir("POST", `/api/clientes/${ctx.clienteA}/anonimizar`, {
    token: ctx.tokenOperador, corpo: { motivo: "Tentativa sem permissão" },
  });
  assert.equal(anonimizar.status, 403);

  const relatorio = await pedir("GET", "/api/clientes/relatorios/novos", { token: ctx.tokenOperador });
  assert.equal(relatorio.status, 403);

  const perfilOperador = await pedir("GET", `/api/clientes/${ctx.clienteA}/perfil`, { token: ctx.tokenOperador });
  assert.equal(perfilOperador.status, 200);
  assert.equal(perfilOperador.dados.dados.pode_clinico, false);
  assert.deepEqual(perfilOperador.dados.dados.acessos, []);
  assert.deepEqual(perfilOperador.dados.dados.documentos_pessoais, []);
});

test("isolamento absoluto entre organizações", async () => {
  const outra = await pedir("POST", "/api/auth/registo", {
    corpo: {
      empresaNome: "Organizacao Isolada CRM", nome: "Gestor Isolado",
      email: "isolado-crm@teste.ao", palavraPasse: "LUGAFARMA2028",
    },
  });
  assert.equal(outra.status, 201);
  const tokenB = outra.dados.token;

  const perfil = await pedir("GET", `/api/clientes/${ctx.clienteA}/perfil`, { token: tokenB });
  assert.equal(perfil.status, 404);
  const exportacao = await pedir("GET", `/api/clientes/${ctx.clienteA}/exportar`, { token: tokenB });
  assert.equal(exportacao.status, 404);
  const lista = await pedir("GET", "/api/clientes", { token: tokenB });
  assert.equal(lista.dados.total, 0);
  const painel = await pedir("GET", "/api/clientes/painel", { token: tokenB });
  assert.equal(painel.dados.dados.indicadores.total_clientes, 0);
});

test("relatórios exportam CSV e Excel com dados reais", async () => {
  const csv = await fetch(`${base}/api/clientes/relatorios/novos?desde=${hoje}&ate=${hoje}&formato=csv`, {
    headers: { Authorization: `Bearer ${ctx.token}` },
  });
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get("content-type"), /text\/csv/);
  const texto = await csv.text();
  assert.match(texto, /Ana Paula Domingos/);
  assert.match(texto, /CLI-/);

  const valorMedio = await fetch(`${base}/api/clientes/relatorios/valor_medio?formato=csv`, {
    headers: { Authorization: `Bearer ${ctx.token}` },
  });
  assert.equal(valorMedio.status, 200);
  assert.match(await valorMedio.text(), /Média por compra/);

  const xls = await fetch(`${base}/api/clientes/relatorios/fidelizacao?formato=xls`, {
    headers: { Authorization: `Bearer ${ctx.token}` },
  });
  assert.equal(xls.status, 200);
  assert.match(xls.headers.get("content-type"), /ms-excel/);
  const html = await xls.text();
  assert.match(html, /<table/);
  assert.match(html, /Saldo de pontos/);

  const pontos = await pedir("GET", `/api/clientes/relatorios/pontos?formato=csv`, { token: ctx.token });
  assert.equal(pontos.status, 200);
  assert.match(String(pontos.dados), /acumulacao|reversao|resgate/i);
});
