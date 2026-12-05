import { Router } from "express";
import { all, get, run } from "../db.js";
import { exigirPermissao, temPermissao } from "../auth.js";
import { assegurar, erro403, erro404 } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import {
  SEGMENTOS, actualizarCliente, actualizarRecompensa, anonimizarCliente, configFidelizacao,
  configPrivacidade, criarCliente, criarRecompensa, desactivarDocumentoCliente,
  exportarDadosCliente, guardarConfigFidelizacao, guardarConfigPrivacidade,
  guardarDocumentoCliente, listarClientes, obterClienteSimples, obterDocumentoCliente,
  obterFidelizacao, obterPerfilCliente, painelClientes, registarComunicacao,
  registarConsentimento, relatorioClientes, resgatarPontos, expirarPontosCliente,
  utilizarResgate,
} from "../services/clientes.js";

const router = Router();

function qualquerPermissao(...permissoes) {
  return (req, _res, next) => {
    if (!permissoes.some((permissao) => temPermissao(req.auth.papel, permissao))) {
      return next(erro403("Sem permissão para esta operação sobre dados de clientes."));
    }
    return next();
  };
}

function csvDe(colunas, linhas) {
  const escapar = (valor) => {
    let texto = String(valor ?? "");
    // Impede que uma celula seja interpretada como formula pelo Excel/LibreOffice.
    if (typeof valor === "string" && /^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
    return `"${texto.replace(/"/g, '""')}"`;
  };
  return [colunas, ...linhas].map((linha) => linha.map(escapar).join(";")).join("\n");
}

function htmlDe(titulo, colunas, linhas) {
  const escapar = (valor) => String(valor ?? "").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<html><head><meta charset="utf-8" /><title>${escapar(titulo)}</title></head><body>
    <table border="1"><thead><tr>${colunas.map((c) => `<th>${escapar(c)}</th>`).join("")}</tr></thead>
    <tbody>${linhas.map((linha) => `<tr>${linha.map((c) => `<td>${escapar(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>
  </body></html>`;
}

/* --------------------------------- PAINEL -------------------------------- */

router.get("/clientes/painel", exigirPermissao("clientes:ler"), assegurar((req, res) => {
  res.json({
    dados: painelClientes(req.auth.empresaId, {
      desde: req.query.desde ?? null,
      ate: req.query.ate ?? null,
    }),
    segmentos: SEGMENTOS,
  });
}));

router.get("/clientes/segmentos", exigirPermissao("clientes:ler"), assegurar((req, res) => {
  res.json({ dados: SEGMENTOS });
}));

/* -------------------------- FIDELIZACAO (CONFIG) ------------------------- */

router.get("/clientes/fidelizacao/config", exigirPermissao("clientes:ler"), assegurar((req, res) => {
  res.json({ dados: configFidelizacao(req.auth.empresaId) });
}));

router.put("/clientes/fidelizacao/config", exigirPermissao("clientes:fidelizacao"), assegurar((req, res) => {
  const config = guardarConfigFidelizacao({
    empresaId: req.auth.empresaId,
    activo: req.body?.activo,
    pontosPor1000Kz: req.body?.pontosPor1000Kz,
    valorPontoCentavos: req.body?.valorPontoCentavos,
    validadeDias: req.body?.validadeDias,
    minimoResgate: req.body?.minimoResgate,
  });
  auditar(req, { acao: "configurar", entidade: "fidelizacao", entidadeId: req.auth.empresaId, detalhes: config });
  res.json({ dados: config });
}));

router.get("/clientes/fidelizacao/recompensas", exigirPermissao("clientes:ler"), assegurar((req, res) => {
  res.json({
    dados: all(
      `SELECT * FROM fidelizacao_recompensas WHERE empresa_id = ? AND activo = 1 ORDER BY pontos`,
      [req.auth.empresaId],
    ),
  });
}));

router.post("/clientes/fidelizacao/recompensas", exigirPermissao("clientes:fidelizacao"), assegurar((req, res) => {
  const recompensa = criarRecompensa({
    empresaId: req.auth.empresaId,
    nome: req.body?.nome,
    descricao: req.body?.descricao ?? null,
    pontos: req.body?.pontos,
    descontoCentavos: req.body?.descontoCentavos ?? 0,
  });
  auditar(req, {
    acao: "criar", entidade: "recompensa_fidelizacao", entidadeId: recompensa.id,
    detalhes: { nome: recompensa.nome, pontos: recompensa.pontos },
  });
  res.status(201).json({ dados: recompensa });
}));

router.patch("/clientes/fidelizacao/recompensas/:recompensaId", exigirPermissao("clientes:fidelizacao"), assegurar((req, res) => {
  const recompensa = actualizarRecompensa({
    empresaId: req.auth.empresaId, recompensaId: req.params.recompensaId, corpo: req.body ?? {},
  });
  auditar(req, {
    acao: "actualizar", entidade: "recompensa_fidelizacao", entidadeId: recompensa.id,
    detalhes: { activo: recompensa.activo, pontos: recompensa.pontos },
  });
  res.json({ dados: recompensa });
}));

/* ------------------------------ PRIVACIDADE ------------------------------ */

router.get("/clientes/privacidade/config", exigirPermissao("clientes:privacidade"), assegurar((req, res) => {
  res.json({ dados: configPrivacidade(req.auth.empresaId) });
}));

router.put("/clientes/privacidade/config", exigirPermissao("clientes:privacidade"), assegurar((req, res) => {
  const config = guardarConfigPrivacidade({
    empresaId: req.auth.empresaId,
    retencaoMeses: req.body?.retencaoMeses,
    finalidadePadrao: req.body?.finalidadePadrao,
  });
  auditar(req, { acao: "configurar", entidade: "privacidade_clientes", entidadeId: req.auth.empresaId, detalhes: config });
  res.json({ dados: config });
}));

/* -------------------------------- RELATORIOS ----------------------------- */

router.get("/clientes/relatorios/:tipo", exigirPermissao("clientes:exportar"), assegurar((req, res) => {
  const tipo = String(req.params.tipo);
  const relatorio = relatorioClientes(req.auth.empresaId, tipo, {
    desde: req.query.desde ?? null,
    ate: req.query.ate ?? null,
  });
  const formato = req.query.formato === "xls" ? "xls" : "csv";
  auditar(req, {
    acao: "exportar", entidade: "relatorio_clientes", entidadeId: tipo,
    detalhes: { formato, linhas: relatorio.linhas.length },
  });
  if (formato === "xls") {
    res.setHeader("Content-Type", "application/vnd.ms-excel; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="clientes-${tipo}.xls"`);
    return res.send(htmlDe(`Clientes — ${tipo}`, relatorio.colunas, relatorio.linhas));
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="clientes-${tipo}.csv"`);
  return res.send(`\ufeff${csvDe(relatorio.colunas, relatorio.linhas)}`);
}));

/* --------------------------------- CLIENTES ------------------------------ */

router.get("/clientes", exigirPermissao("clientes:ler"), assegurar((req, res) => {
  res.json(listarClientes(req.auth.empresaId, {
    q: req.query.q ?? "",
    segmento: req.query.segmento ?? "",
    inscrito: req.query.inscrito ?? null,
    ativo: req.query.todos === "1" ? null : (req.query.ativo ?? "1"),
    desde: req.query.desde ?? null,
    ate: req.query.ate ?? null,
    pagina: req.query.pagina ?? 1,
    limite: req.query.limite ?? 25,
    ordenar: req.query.ordenar ?? "nome",
  }));
}));

router.post("/clientes", exigirPermissao("clientes:escrever"), assegurar((req, res) => {
  const cliente = criarCliente({
    empresaId: req.auth.empresaId,
    utilizadorId: req.auth.utilizador.id,
    nome: req.body?.nome,
    tipo: req.body?.tipo,
    nif: req.body?.nif ?? null,
    telefone: req.body?.telefone ?? null,
    email: req.body?.email ?? null,
    endereco: req.body?.endereco ?? null,
    municipio: req.body?.municipio ?? null,
    provincia: req.body?.provincia ?? null,
    pais: req.body?.pais ?? "Angola",
    dataNascimento: req.body?.dataNascimento ?? null,
    sexo: req.body?.sexo ?? null,
    notas: req.body?.notas ?? null,
    observacoesAdministrativas: req.body?.observacoesAdministrativas ?? null,
    preferenciasAtendimento: req.body?.preferenciasAtendimento ?? null,
    finalidadeDados: req.body?.finalidadeDados ?? null,
    consentimentoComercial: req.body?.consentimentoComercial ?? false,
    consentimentoDados: req.body?.consentimentoDados ?? false,
    canaisComunicacao: req.body?.canaisComunicacao ?? [],
    fidelizacaoInscrito: req.body?.fidelizacaoInscrito ?? false,
    documentoNumero: req.body?.documentoNumero ?? null,
  });
  auditar(req, {
    acao: "criar", entidade: "cliente", entidadeId: cliente.id,
    detalhes: { codigo: cliente.codigo_cliente, nome: cliente.nome, finalidade: cliente.finalidade_dados },
  });
  res.status(201).json({ dados: cliente });
}));

router.get("/clientes/:id", exigirPermissao("clientes:ler"), assegurar((req, res) => {
  const cliente = obterClienteSimples(req.auth.empresaId, req.params.id);
  const resumo = get(
    `SELECT COUNT(*) AS total_compras, COALESCE(SUM(total_centavos),0) AS total_centavos,
            MAX(criado_em) AS ultima_compra
       FROM vendas WHERE empresa_id = ? AND cliente_id = ? AND estado = 'concluida'`,
    [req.auth.empresaId, cliente.id],
  );
  res.json({
    dados: {
      ...cliente,
      ...resumo,
      pontos_saldo: obterFidelizacao(req.auth.empresaId, cliente.id).saldo,
    },
  });
}));

router.get("/clientes/:id/perfil", exigirPermissao("clientes:ler"), assegurar((req, res) => {
  const perfil = obterPerfilCliente(req.auth.empresaId, req.params.id, {
    utilizadorId: req.auth.utilizador.id,
    utilizadorNome: req.auth.utilizador.nome,
    podeClinico: temPermissao(req.auth.papel, "controlados:ler") || temPermissao(req.auth.papel, "clientes:privacidade"),
    incluirPrivacidade: temPermissao(req.auth.papel, "clientes:privacidade"),
  });
  res.json({ dados: perfil });
}));

router.patch("/clientes/:id", exigirPermissao("clientes:escrever"), assegurar((req, res) => {
  const cliente = actualizarCliente({
    empresaId: req.auth.empresaId,
    clienteId: req.params.id,
    utilizadorId: req.auth.utilizador.id,
    utilizadorNome: req.auth.utilizador.nome,
    corpo: req.body ?? {},
  });
  auditar(req, {
    acao: "actualizar", entidade: "cliente", entidadeId: cliente.id,
    detalhes: { campos: Object.keys(req.body ?? {}) },
  });
  res.json({ dados: cliente });
}));

router.delete("/clientes/:id", exigirPermissao("clientes:escrever"), assegurar((req, res) => {
  const cliente = obterClienteSimples(req.auth.empresaId, req.params.id);
  if (cliente.anonimizado) throw erro404("Cliente anonimizado não pode ser desactivado novamente.");
  run(
    `UPDATE clientes SET ativo = 0, estado_relacionamento = 'inactivo', actualizado_em = ?, actualizado_por = ?
      WHERE id = ? AND empresa_id = ?`,
    [new Date().toISOString(), req.auth.utilizador.id, cliente.id, req.auth.empresaId],
  );
  auditar(req, { acao: "arquivar", entidade: "cliente", entidadeId: cliente.id });
  res.json({ ok: true, dados: obterClienteSimples(req.auth.empresaId, cliente.id) });
}));

/* -------------------------------- FIDELIZACAO ---------------------------- */

router.get("/clientes/:id/fidelizacao", exigirPermissao("clientes:ler"), assegurar((req, res) => {
  res.json({ dados: obterFidelizacao(req.auth.empresaId, req.params.id, { expirar: true }) });
}));

router.post("/clientes/:id/fidelizacao/inscricao", qualquerPermissao("clientes:fidelizacao", "clientes:escrever"), assegurar((req, res) => {
  const cliente = actualizarCliente({
    empresaId: req.auth.empresaId,
    clienteId: req.params.id,
    utilizadorId: req.auth.utilizador.id,
    utilizadorNome: req.auth.utilizador.nome,
    corpo: { fidelizacaoInscrito: req.body?.inscrito === true },
  });
  auditar(req, {
    acao: req.body?.inscrito === true ? "inscrever_fidelizacao" : "retirar_fidelizacao",
    entidade: "cliente", entidadeId: cliente.id,
  });
  res.json({ dados: obterFidelizacao(req.auth.empresaId, cliente.id) });
}));

router.post("/clientes/:id/fidelizacao/resgatar", exigirPermissao("clientes:fidelizacao"), assegurar((req, res) => {
  const resultado = resgatarPontos({
    empresaId: req.auth.empresaId,
    clienteId: req.params.id,
    recompensaId: req.body?.recompensaId,
    utilizadorId: req.auth.utilizador.id,
  });
  auditar(req, {
    acao: "resgatar_pontos", entidade: "cliente", entidadeId: req.params.id,
    detalhes: { pontos: resultado.resgate.pontos, codigo: resultado.resgate.codigo },
  });
  res.status(201).json({ dados: resultado });
}));

router.post("/clientes/:id/fidelizacao/expirar", exigirPermissao("clientes:fidelizacao"), assegurar((req, res) => {
  const expirados = expirarPontosCliente(req.auth.empresaId, req.params.id);
  auditar(req, {
    acao: "expirar_pontos", entidade: "cliente", entidadeId: req.params.id,
    detalhes: { pontos: expirados },
  });
  res.json({ dados: { expirados, saldo: obterFidelizacao(req.auth.empresaId, req.params.id).saldo } });
}));

router.patch("/clientes/:id/fidelizacao/resgates/:resgateId/utilizar", exigirPermissao("clientes:fidelizacao"), assegurar((req, res) => {
  const resgate = utilizarResgate({
    empresaId: req.auth.empresaId, clienteId: req.params.id,
    resgateId: req.params.resgateId, vendaId: req.body?.vendaId ?? null,
  });
  auditar(req, {
    acao: "utilizar_resgate", entidade: "cliente", entidadeId: req.params.id,
    detalhes: { resgate: resgate.codigo, vendaId: resgate.venda_id },
  });
  res.json({ dados: resgate });
}));

/* ------------------------------ COMUNICACOES ----------------------------- */

router.get("/clientes/:id/comunicacoes", exigirPermissao("clientes:ler"), assegurar((req, res) => {
  res.json({
    dados: all(
      `SELECT * FROM comunicacoes_cliente WHERE empresa_id = ? AND cliente_id = ?
        ORDER BY criado_em DESC LIMIT 200`,
      [req.auth.empresaId, req.params.id],
    ),
  });
}));

router.post("/clientes/:id/comunicacoes", exigirPermissao("clientes:comunicar"), assegurar((req, res) => {
  const comunicacao = registarComunicacao({
    empresaId: req.auth.empresaId,
    clienteId: req.params.id,
    utilizadorId: req.auth.utilizador.id,
    canal: req.body?.canal,
    direccao: req.body?.direccao ?? "saida",
    assunto: req.body?.assunto ?? null,
    mensagem: req.body?.mensagem,
    campanha: req.body?.campanha ?? false,
    enviar: req.body?.enviar === true,
  });
  auditar(req, {
    acao: "registar_comunicacao", entidade: "cliente", entidadeId: req.params.id,
    detalhes: { canal: comunicacao.canal, campanha: comunicacao.campanha },
  });
  res.status(201).json({ dados: comunicacao });
}));

router.post("/clientes/:id/consentimentos", qualquerPermissao("clientes:comunicar", "clientes:privacidade"), assegurar((req, res) => {
  const consentimento = registarConsentimento({
    empresaId: req.auth.empresaId,
    clienteId: req.params.id,
    utilizadorId: req.auth.utilizador.id,
    tipo: req.body?.tipo,
    accao: req.body?.accao,
    finalidade: req.body?.finalidade,
    canal: req.body?.canal ?? null,
  });
  auditar(req, {
    acao: `consentimento_${consentimento.accao}`, entidade: "cliente", entidadeId: req.params.id,
    detalhes: { tipo: consentimento.tipo, finalidade: consentimento.finalidade },
  });
  res.status(201).json({ dados: consentimento });
}));

/* ------------------------------- PRIVACIDADE ----------------------------- */

router.get("/clientes/:id/exportar", qualquerPermissao("clientes:exportar", "clientes:privacidade"), assegurar((req, res) => {
  const dados = exportarDadosCliente({
    empresaId: req.auth.empresaId,
    clienteId: req.params.id,
    utilizadorId: req.auth.utilizador.id,
    utilizadorNome: req.auth.utilizador.nome,
  });
  auditar(req, {
    acao: "exportar", entidade: "cliente", entidadeId: req.params.id,
    detalhes: { finalidade: "direito de acesso do titular" },
  });
  res.setHeader("Content-Disposition", `attachment; filename="cliente-${req.params.id}.json"`);
  res.json({ dados });
}));

router.post("/clientes/:id/anonimizar", exigirPermissao("clientes:anonimizar"), assegurar((req, res) => {
  const cliente = anonimizarCliente({
    empresaId: req.auth.empresaId,
    clienteId: req.params.id,
    utilizadorId: req.auth.utilizador.id,
    utilizadorNome: req.auth.utilizador.nome,
    motivo: req.body?.motivo,
  });
  auditar(req, {
    acao: "anonimizar", entidade: "cliente", entidadeId: req.params.id,
    detalhes: { motivo: req.body?.motivo },
  });
  res.json({ dados: cliente });
}));

router.get("/clientes/:id/documentos", exigirPermissao("clientes:privacidade"), assegurar((req, res) => {
  res.json({
    dados: all(
      `SELECT id, nome, tipo, finalidade, tamanho_bytes, activo, criado_em FROM clientes_documentos
        WHERE empresa_id = ? AND cliente_id = ? AND activo = 1 ORDER BY criado_em DESC`,
      [req.auth.empresaId, req.params.id],
    ),
  });
}));

router.post("/clientes/:id/documentos", exigirPermissao("clientes:privacidade"), assegurar((req, res) => {
  const documento = guardarDocumentoCliente({
    empresaId: req.auth.empresaId,
    clienteId: req.params.id,
    utilizadorId: req.auth.utilizador.id,
    nome: req.body?.nome,
    tipo: req.body?.tipo ?? "outro",
    finalidade: req.body?.finalidade,
    conteudoBase64: req.body?.conteudoBase64,
  });
  auditar(req, {
    acao: "anexar_documento", entidade: "cliente", entidadeId: req.params.id,
    detalhes: { documento: documento.nome, finalidade: documento.finalidade },
  });
  res.status(201).json({ dados: documento });
}));

router.get("/clientes/:id/documentos/:documentoId", exigirPermissao("clientes:privacidade"), assegurar((req, res) => {
  const documento = obterDocumentoCliente({
    empresaId: req.auth.empresaId,
    clienteId: req.params.id,
    documentoId: req.params.documentoId,
    utilizadorId: req.auth.utilizador.id,
    utilizadorNome: req.auth.utilizador.nome,
  });
  res.json({ dados: documento });
}));

router.delete("/clientes/:id/documentos/:documentoId", exigirPermissao("clientes:privacidade"), assegurar((req, res) => {
  const resultado = desactivarDocumentoCliente({
    empresaId: req.auth.empresaId,
    clienteId: req.params.id,
    documentoId: req.params.documentoId,
    utilizadorId: req.auth.utilizador.id,
    utilizadorNome: req.auth.utilizador.nome,
  });
  auditar(req, {
    acao: "remover_documento", entidade: "cliente", entidadeId: req.params.id,
    detalhes: { documentoId: req.params.documentoId },
  });
  res.json({ dados: resultado });
}));

export default router;
