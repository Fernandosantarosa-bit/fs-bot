import { Router } from "express";
import { exigirPermissao, temPermissao } from "../auth.js";
import { assegurar, erro404 } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import {
  anularFatura, anularOrdem, anularPagamento, aprovarRequisicao, configuracoesCompras,
  converterRequisicaoEmOrdem, criarDevolucao, criarFatura, criarOrdem, criarRecepcao,
  criarRequisicao, dashboardCompras, fornecedoresComSaldo, guardarConfiguracoes,
  historicoFornecedor, listarDevolucoes, listarFaturas, listarOrdens, listarPagamentos,
  listarRecepcoes, listarRequisicoes, obterFatura, obterOrdem, obterRequisicao,
  registarPagamento, rejeitarRequisicao, relatorioCompras, tiposRelatorio,
} from "../services/compras.js";

const router = Router();

const utilizador = (req) => req.auth.utilizador.id;
const filial = (req) => req.body?.filialId || req.query.filialId || req.auth.filialId;
const periodo = (req) => ({
  desde: req.query.desde || null,
  ate: req.query.ate || null,
  filialId: req.query.filialId || null,
});

/* --------------------------------- PAINEL --------------------------------- */

router.get("/compras/painel", exigirPermissao("compras:ler"), assegurar((req, res) => {
  res.json(dashboardCompras(req.auth.empresaId, periodo(req)));
}));

router.get("/compras/configuracoes", exigirPermissao("compras:ler"), assegurar((req, res) => {
  res.json({ dados: configuracoesCompras(req.auth.empresaId) });
}));

router.put("/compras/configuracoes", exigirPermissao("compras:aprovar"), assegurar((req, res) => {
  res.json({ dados: guardarConfiguracoes({
    empresaId: req.auth.empresaId,
    limiteAprovacaoCentavos: req.body?.limiteAprovacaoCentavos,
    metodoCusto: req.body?.metodoCusto,
  }) });
}));

/* ------------------------------- FORNECEDORES ------------------------------ */

router.get("/compras/fornecedores", exigirPermissao("fornecedores:ler"), assegurar((req, res) => {
  res.json({ dados: fornecedoresComSaldo(req.auth.empresaId) });
}));

router.get("/compras/fornecedores/:id/historico", exigirPermissao("fornecedores:ler"), assegurar((req, res) => {
  res.json({ dados: historicoFornecedor(req.auth.empresaId, req.params.id) });
}));

/* ------------------------------- REQUISICOES ------------------------------- */

router.get("/compras/requisicoes", exigirPermissao("compras:ler"), assegurar((req, res) => {
  res.json({ dados: listarRequisicoes(req.auth.empresaId, {
    estado: req.query.estado || null, desde: req.query.desde || null,
    ate: req.query.ate || null, filialId: req.query.filialId || null,
  }) });
}));

router.get("/compras/requisicoes/:id", exigirPermissao("compras:ler"), assegurar((req, res) => {
  res.json({ dados: obterRequisicao(req.auth.empresaId, req.params.id) });
}));

router.post("/compras/requisicoes", exigirPermissao("compras:escrever"), assegurar((req, res) => {
  const requisicao = criarRequisicao({
    empresaId: req.auth.empresaId,
    filialId: filial(req),
    utilizadorId: utilizador(req),
    fornecedorId: req.body?.fornecedorId || null,
    itens: req.body?.itens ?? [],
    prazoEntrega: req.body?.prazoEntrega ?? null,
    observacoes: req.body?.observacoes ?? null,
    rascunho: req.body?.rascunho === true,
  });
  auditar(req, { acao: "criar", entidade: "requisicao_compra", entidadeId: requisicao.id, detalhes: { numero: requisicao.numero } });
  res.status(201).json({ dados: requisicao });
}));

router.post("/compras/requisicoes/:id/aprovar", exigirPermissao("compras:aprovar"), assegurar((req, res) => {
  const requisicao = aprovarRequisicao({
    empresaId: req.auth.empresaId, requisicaoId: req.params.id, utilizadorId: utilizador(req),
  });
  auditar(req, { acao: "aprovar", entidade: "requisicao_compra", entidadeId: requisicao.id });
  res.json({ dados: requisicao });
}));

router.post("/compras/requisicoes/:id/rejeitar", exigirPermissao("compras:aprovar"), assegurar((req, res) => {
  const requisicao = rejeitarRequisicao({
    empresaId: req.auth.empresaId, requisicaoId: req.params.id,
    utilizadorId: utilizador(req), motivo: req.body?.motivo,
  });
  auditar(req, { acao: "rejeitar", entidade: "requisicao_compra", entidadeId: requisicao.id });
  res.json({ dados: requisicao });
}));

router.post("/compras/requisicoes/:id/ordem", exigirPermissao("compras:escrever"), assegurar((req, res) => {
  const ordem = converterRequisicaoEmOrdem({
    empresaId: req.auth.empresaId, requisicaoId: req.params.id,
    utilizadorId: utilizador(req),
    aprovadorId: temPermissao(req.auth.papel, "compras:aprovar") ? utilizador(req) : null,
    operacaoId: req.body?.operacaoId ?? null,
  });
  auditar(req, { acao: "converter_requisicao", entidade: "compra", entidadeId: ordem.id, detalhes: { numero: ordem.numero } });
  res.status(ordem.duplicada ? 200 : 201).json({ dados: ordem });
}));

/* -------------------------------- ENCOMENDAS ------------------------------- */

router.get("/compras/ordens", exigirPermissao("compras:ler"), assegurar((req, res) => {
  res.json({ dados: listarOrdens(req.auth.empresaId, {
    estado: req.query.estado || null,
    desde: req.query.desde || null,
    ate: req.query.ate || null,
    fornecedorId: req.query.fornecedorId || null,
    filialId: req.query.filialId || null,
  }) });
}));

router.get("/compras/ordens/:id", exigirPermissao("compras:ler"), assegurar((req, res) => {
  res.json({ dados: obterOrdem(req.auth.empresaId, req.params.id) });
}));

router.post("/compras/ordens", exigirPermissao("compras:escrever"), assegurar((req, res) => {
  const ordem = criarOrdem({
    empresaId: req.auth.empresaId,
    filialId: filial(req),
    utilizadorId: utilizador(req),
    fornecedorId: req.body?.fornecedorId,
    itens: req.body?.itens ?? [],
    prazoEntrega: req.body?.prazoEntrega ?? null,
    condicoesPagamento: req.body?.condicoesPagamento ?? null,
    observacoes: req.body?.observacoes ?? null,
    requisicaoId: req.body?.requisicaoId ?? null,
    operacaoId: req.body?.operacaoId ?? null,
    aprovadorId: temPermissao(req.auth.papel, "compras:aprovar") ? utilizador(req) : null,
  });
  auditar(req, { acao: "criar", entidade: "compra", entidadeId: ordem.id, detalhes: { numero: ordem.numero, total: ordem.total_centavos } });
  res.status(201).json({ dados: ordem });
}));

router.post("/compras/ordens/:id/anular", exigirPermissao("compras:anular"), assegurar((req, res) => {
  const ordem = anularOrdem({
    empresaId: req.auth.empresaId, ordemId: req.params.id,
    utilizadorId: utilizador(req), motivo: req.body?.motivo,
  });
  auditar(req, { acao: "anular", entidade: "compra", entidadeId: ordem.id, detalhes: { motivo: req.body?.motivo } });
  res.json({ dados: ordem });
}));

/* -------------------------------- RECEPCOES -------------------------------- */

router.get("/compras/recepcoes", exigirPermissao("compras:ler"), assegurar((req, res) => {
  res.json({ dados: listarRecepcoes(req.auth.empresaId, {
    ordemId: req.query.ordemId || null, desde: req.query.desde || null,
    ate: req.query.ate || null, filialId: req.query.filialId || null,
  }) });
}));

router.post("/compras/recepcoes", exigirPermissao("compras:receber"), assegurar((req, res) => {
  const resultado = criarRecepcao({
    empresaId: req.auth.empresaId,
    filialId: filial(req),
    ordemId: req.body?.ordemId,
    utilizadorId: utilizador(req),
    operacaoId: req.body?.operacaoId ?? null,
    documento: req.body?.documento ?? null,
    observacoes: req.body?.observacoes ?? null,
    itens: req.body?.itens ?? [],
  });
  auditar(req, {
    acao: "receber", entidade: "compra", entidadeId: resultado.ordem.id,
    detalhes: { recepcao: resultado.recepcao.numero, duplicada: resultado.duplicada },
  });
  res.status(resultado.duplicada ? 200 : 201).json({ dados: resultado });
}));

/* --------------------------------- FACTURAS -------------------------------- */

router.get("/compras/faturas", exigirPermissao("compras:ler"), assegurar((req, res) => {
  res.json({ dados: listarFaturas(req.auth.empresaId, {
    fornecedorId: req.query.fornecedorId || null,
    estado: req.query.estado || null,
    desde: req.query.desde || null,
    ate: req.query.ate || null,
    filialId: req.query.filialId || null,
  }) });
}));

router.get("/compras/faturas/:id", exigirPermissao("compras:ler"), assegurar((req, res) => {
  res.json({ dados: obterFatura(req.auth.empresaId, req.params.id) });
}));

router.post("/compras/faturas", exigirPermissao("compras:escrever"), assegurar((req, res) => {
  const fatura = criarFatura({
    empresaId: req.auth.empresaId,
    filialId: filial(req),
    utilizadorId: utilizador(req),
    fornecedorId: req.body?.fornecedorId,
    numero: req.body?.numero,
    numeroFornecedor: req.body?.numeroFornecedor ?? null,
    dataEmissao: req.body?.dataEmissao,
    dataVencimento: req.body?.dataVencimento ?? null,
    compraId: req.body?.compraId ?? null,
    anexoNome: req.body?.anexoNome ?? null,
    anexoReferencia: req.body?.anexoReferencia ?? null,
    observacoes: req.body?.observacoes ?? null,
    itens: req.body?.itens ?? [],
    subtotalCentavos: req.body?.subtotalCentavos ?? null,
    descontoCentavos: req.body?.descontoCentavos ?? 0,
    impostoCentavos: req.body?.impostoCentavos ?? null,
  });
  auditar(req, { acao: "criar", entidade: "fatura_fornecedor", entidadeId: fatura.id, detalhes: { numero: fatura.numero, total: fatura.total_centavos } });
  res.status(201).json({ dados: fatura });
}));

router.post("/compras/faturas/:id/anular", exigirPermissao("compras:anular"), assegurar((req, res) => {
  const fatura = anularFatura({
    empresaId: req.auth.empresaId, faturaId: req.params.id,
    utilizadorId: utilizador(req), motivo: req.body?.motivo,
  });
  auditar(req, { acao: "anular", entidade: "fatura_fornecedor", entidadeId: fatura.id, detalhes: { motivo: req.body?.motivo } });
  res.json({ dados: fatura });
}));

/* -------------------------------- PAGAMENTOS ------------------------------- */

router.get("/compras/pagamentos", exigirPermissao("compras:ler"), assegurar((req, res) => {
  res.json({ dados: listarPagamentos(req.auth.empresaId, {
    fornecedorId: req.query.fornecedorId || null,
    faturaId: req.query.faturaId || null,
    desde: req.query.desde || null,
    ate: req.query.ate || null,
  }) });
}));

router.post("/compras/pagamentos", exigirPermissao("compras:pagar"), assegurar((req, res) => {
  const resultado = registarPagamento({
    empresaId: req.auth.empresaId,
    filialId: filial(req),
    utilizadorId: utilizador(req),
    faturaId: req.body?.faturaId,
    valorCentavos: req.body?.valorCentavos,
    dataPagamento: req.body?.dataPagamento,
    metodo: req.body?.metodo,
    referencia: req.body?.referencia ?? null,
    comprovativo: req.body?.comprovativo ?? null,
    operacaoId: req.body?.operacaoId ?? null,
  });
  auditar(req, {
    acao: "pagamento_fornecedor", entidade: "pagamento_fornecedor",
    entidadeId: resultado.pagamento.id, detalhes: { valor: resultado.pagamento.valor_centavos, duplicada: resultado.duplicada },
  });
  res.status(resultado.duplicada ? 200 : 201).json({ dados: resultado });
}));

router.post("/compras/pagamentos/:id/anular", exigirPermissao("compras:pagar"), assegurar((req, res) => {
  const fatura = anularPagamento({
    empresaId: req.auth.empresaId, pagamentoId: req.params.id,
    utilizadorId: utilizador(req), motivo: req.body?.motivo,
  });
  auditar(req, { acao: "anular_pagamento", entidade: "pagamento_fornecedor", entidadeId: req.params.id });
  res.json({ dados: fatura });
}));

/* -------------------------------- DEVOLUCOES ------------------------------- */

router.get("/compras/devolucoes", exigirPermissao("compras:ler"), assegurar((req, res) => {
  res.json({ dados: listarDevolucoes(req.auth.empresaId, {
    fornecedorId: req.query.fornecedorId || null,
    desde: req.query.desde || null,
    ate: req.query.ate || null,
  }) });
}));

router.post("/compras/devolucoes", exigirPermissao("compras:devolver"), assegurar((req, res) => {
  const resultado = criarDevolucao({
    empresaId: req.auth.empresaId,
    filialId: filial(req),
    utilizadorId: utilizador(req),
    fornecedorId: req.body?.fornecedorId,
    compraId: req.body?.compraId ?? null,
    faturaId: req.body?.faturaId ?? null,
    motivoTipo: req.body?.motivoTipo,
    motivo: req.body?.motivo,
    documento: req.body?.documento ?? null,
    itens: req.body?.itens ?? [],
    operacaoId: req.body?.operacaoId ?? null,
  });
  auditar(req, { acao: "devolucao_fornecedor", entidade: "devolucao_fornecedor", entidadeId: resultado.devolucao.id, detalhes: { valor: resultado.devolucao.total_centavos } });
  res.status(resultado.duplicada ? 200 : 201).json({ dados: resultado });
}));

/* --------------------------------- RELATORIOS ------------------------------ */

router.get("/compras/relatorios", exigirPermissao("compras:ler"), assegurar((_req, res) => {
  res.json({ dados: tiposRelatorio() });
}));

router.get("/compras/exportar/:tipo", exigirPermissao("compras:ler"), assegurar((req, res) => {
  const relatorio = relatorioCompras(req.auth.empresaId, req.params.tipo, periodo(req));
  const formato = String(req.query.formato || "csv").toLowerCase();
  const nomeFicheiro = `compras-${req.params.tipo}-${relatorio.periodo.desde}_${relatorio.periodo.ate}`;
  const colunas = relatorio.linhas.length > 0 ? Object.keys(relatorio.linhas[0]) : [];
  if (formato === "xls") {
    const cabecalho = colunas.map((c) => `<th>${escaparHtml(c)}</th>`).join("");
    const corpo = relatorio.linhas.map((linha) => `<tr>${colunas.map((c) => `<td>${escaparHtml(linha[c])}</td>`).join("")}</tr>`).join("");
    res.setHeader("Content-Type", "application/vnd.ms-excel; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${nomeFicheiro}.xls"`);
    res.send(`<html><head><meta charset="utf-8"></head><body><table border="1"><thead><tr>${cabecalho}</tr></thead><tbody>${corpo}</tbody></table></body></html>`);
    return;
  }
  const linhas = [
    colunas.join(";"),
    ...relatorio.linhas.map((linha) => colunas.map((c) => csvValor(linha[c])).join(";")),
  ];
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${nomeFicheiro}.csv"`);
  res.send(`\uFEFF${linhas.join("\n")}`);
}));

router.get("/compras/relatorios/:tipo", exigirPermissao("compras:ler"), assegurar((req, res) => {
  res.json(relatorioCompras(req.auth.empresaId, req.params.tipo, periodo(req)));
}));

function escaparHtml(valor) {
  if (valor === null || valor === undefined) return "";
  return String(valor).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function csvValor(valor) {
  if (valor === null || valor === undefined) return "";
  const texto = String(valor);
  return /[";\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

export default router;
