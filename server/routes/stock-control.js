import { Router } from "express";
import { get } from "../db.js";
import { exigirPermissao, temPermissao } from "../auth.js";
import { assegurar, erro400, erro403 } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import {
  actualizarAlerta, actualizarConfig, criarAjusteControl, criarInventarioControl,
  decidirAprovacao, estornarMovimento, finalizarInventarioControl, listarAlertas, listarAprovacoes,
  listarRastreabilidade, obterConfig, obterInventarioControl, painelFiscalizacao,
  procurarProdutoInventario, registarContagemControl, registarSegundaContagem,
  relatorioControl, sincronizarAlertas,
} from "../services/stock-control.js";
import { listarInventarios } from "../services/stock-inteligente.js";

const router = Router();

function filialDaSessao(req) {
  const filialId = req.query.filialId || req.body?.filialId || req.auth.filialId;
  if (!filialId) throw erro400("Sessão sem filial associada.");
  const filial = get(`SELECT id FROM filiais WHERE id = ? AND empresa_id = ?`, [filialId, req.auth.empresaId]);
  if (!filial) throw erro403("Filial inválida para esta empresa.");
  return filialId;
}

function podeReverContagemCega(req) {
  return temPermissao(req.auth, "stock:aprovar");
}

const escaparHtml = (valor) => {
  if (valor === null || valor === undefined) return "";
  return String(valor).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
};
const csvValor = (valor) => `"${String(valor ?? "").replace(/"/g, '""')}"`;
const nomeFicheiro = (base) => String(base).replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 80);

/* ------------------------------ FISCALIZAÇÃO ------------------------------ */

router.get("/stock-control/painel", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({ dados: painelFiscalizacao(req.auth.empresaId, filialDaSessao(req)) });
}));

router.get("/stock-control/rastreabilidade", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({
    dados: listarRastreabilidade(req.auth.empresaId, filialDaSessao(req), {
      utilizadorId: req.query.utilizadorId ?? null,
      tipo: req.query.tipo ?? null,
      loteId: req.query.loteId ?? null,
      medicamentoId: req.query.medicamentoId ?? null,
      desde: req.query.desde ?? null,
      ate: req.query.ate ?? null,
    }),
  });
}));

router.get("/stock-control/config", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({ dados: obterConfig(req.auth.empresaId) });
}));

router.patch("/stock-control/config", exigirPermissao("stock:configurar"), assegurar((req, res) => {
  const config = actualizarConfig({
    empresaId: req.auth.empresaId, utilizadorId: req.auth.utilizador.id, dados: req.body ?? {},
  });
  auditar(req, {
    acao: "configurar_stock_control", entidade: "stock_control_config",
    entidadeId: req.auth.empresaId, detalhes: config,
  });
  res.json({ dados: config });
}));

/* ----------------------------- IRREGULARIDADES ---------------------------- */

router.get("/stock-control/alertas", exigirPermissao("stock:ler"), assegurar((req, res) => {
  const filialId = filialDaSessao(req);
  const dados = sincronizarAlertas(req.auth.empresaId, filialId);
  const estado = req.query.estado ?? null;
  res.json({
    dados: estado ? dados.filter((a) => a.estado === estado) : dados,
    resumo: dados.reduce((acc, a) => {
      acc.total += 1;
      acc[a.estado] = (acc[a.estado] ?? 0) + 1;
      acc[a.severidade] = (acc[a.severidade] ?? 0) + 1;
      return acc;
    }, { total: 0 }),
  });
}));

router.post("/stock-control/movimentos/:id/estorno", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const movimento = estornarMovimento({
    empresaId: req.auth.empresaId, filialId: filialDaSessao(req), movimentoId: req.params.id,
    utilizadorId: req.auth.utilizador.id, justificacao: req.body?.justificacao,
  });
  auditar(req, {
    acao: "estornar_movimento_stock", entidade: "movimento_stock", entidadeId: movimento.id,
    detalhes: { movimento_original: req.params.id, quantidade: movimento.quantidade },
  });
  res.status(201).json({ dados: movimento });
}));

router.patch("/stock-control/alertas/:id", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const alerta = actualizarAlerta({
    empresaId: req.auth.empresaId, filialId: filialDaSessao(req), alertaId: req.params.id,
    estado: req.body?.estado, utilizadorId: req.auth.utilizador.id,
  });
  auditar(req, {
    acao: "analisar_alerta_stock", entidade: "stock_control_alerta",
    entidadeId: alerta.id, detalhes: { estado: alerta.estado, tipo: alerta.tipo },
  });
  res.json({ dados: alerta });
}));

/* -------------------------------- INVENTÁRIO ------------------------------ */

router.get("/stock-control/inventarios", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({ dados: listarInventarios(req.auth.empresaId, filialDaSessao(req)) });
}));

router.post("/stock-control/inventarios", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const filialId = filialDaSessao(req);
  const inventario = criarInventarioControl({
    empresaId: req.auth.empresaId, filialId,
    utilizadorId: req.auth.utilizador.id, dados: req.body ?? {},
  });
  auditar(req, {
    acao: "criar_inventario_control", entidade: "inventario_stock", entidadeId: inventario.id,
    detalhes: { tipo: inventario.tipo, contagem_cega: inventario.contagem_cega, total_itens: inventario.total_itens },
  });
  res.status(201).json({ dados: obterInventarioControl(req.auth.empresaId, inventario.id, { revelar: true }) });
}));

router.get("/stock-control/inventarios/:id", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({
    dados: obterInventarioControl(req.auth.empresaId, req.params.id, {
      revelar: podeReverContagemCega(req),
    }),
  });
}));

router.get("/stock-control/inventarios/:id/procurar", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({
    dados: procurarProdutoInventario(
      req.auth.empresaId, req.params.id, req.query.codigo,
      { revelar: podeReverContagemCega(req) },
    ),
  });
}));

router.post("/stock-control/inventarios/:id/contagens", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const inventario = registarContagemControl({
    empresaId: req.auth.empresaId, inventarioId: req.params.id,
    utilizadorId: req.auth.utilizador.id, dados: req.body ?? {},
    revelar: podeReverContagemCega(req),
  });
  auditar(req, {
    acao: "contar_inventario_control", entidade: "inventario_stock", entidadeId: inventario.id,
    detalhes: { itemId: req.body?.itemId, quantidade: req.body?.quantidade },
  });
  res.json({ dados: inventario });
}));

router.post("/stock-control/inventarios/:id/segunda-contagem", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const inventario = registarSegundaContagem({
    empresaId: req.auth.empresaId, inventarioId: req.params.id,
    utilizadorId: req.auth.utilizador.id, dados: req.body ?? {},
    revelar: podeReverContagemCega(req),
  });
  auditar(req, {
    acao: "segunda_contagem_inventario", entidade: "inventario_stock", entidadeId: inventario.id,
    detalhes: { itemId: req.body?.itemId, quantidade: req.body?.quantidade },
  });
  res.json({ dados: inventario });
}));

router.post("/stock-control/inventarios/:id/finalizar", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const inventario = finalizarInventarioControl({
    empresaId: req.auth.empresaId, inventarioId: req.params.id,
    utilizadorId: req.auth.utilizador.id, observacoes: req.body?.observacoes ?? null,
  });
  auditar(req, {
    acao: inventario.estado === "aguarda_aprovacao" ? "submeter_inventario_aprovacao" : "finalizar_inventario_control",
    entidade: "inventario_stock", entidadeId: inventario.id,
    detalhes: { estado: inventario.estado, total_diferenca: inventario.total_diferenca, aprovacao_id: inventario.aprovacao_id },
  });
  res.json({ dados: obterInventarioControl(req.auth.empresaId, inventario.id, { revelar: true }) });
}));

router.post("/stock-control/ajustes", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const resultado = criarAjusteControl({
    empresaId: req.auth.empresaId, filialId: filialDaSessao(req),
    utilizadorId: req.auth.utilizador.id, dados: req.body ?? {},
  });
  auditar(req, {
    acao: resultado.estado === "aguarda_aprovacao" ? "submeter_ajuste_aprovacao" : "ajustar_stock_control",
    entidade: "ajuste_stock", entidadeId: resultado.aprovacao_id ?? resultado.id ?? null,
    detalhes: { loteId: req.body?.loteId, delta: resultado.delta ?? req.body?.quantidadeContada },
  });
  res.status(resultado.estado === "aguarda_aprovacao" ? 202 : 201).json({ dados: resultado });
}));

/* ------------------------------- APROVAÇÕES ------------------------------- */

router.get("/stock-control/aprovacoes", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({
    dados: listarAprovacoes(req.auth.empresaId, filialDaSessao(req), {
      estado: req.query.estado ?? "pendente",
    }),
  });
}));

router.post("/stock-control/aprovacoes/:id/decidir", exigirPermissao("stock:aprovar"), assegurar((req, res) => {
  const aprovacao = decidirAprovacao({
    empresaId: req.auth.empresaId, filialId: filialDaSessao(req), aprovacaoId: req.params.id,
    utilizadorId: req.auth.utilizador.id, decisao: req.body?.decisao, motivo: req.body?.motivo ?? null,
  });
  auditar(req, {
    acao: "decidir_aprovacao_stock", entidade: "stock_control_aprovacao",
    entidadeId: aprovacao.aprovacao_id ?? aprovacao.id,
    detalhes: { estado: aprovacao.estado, tipo: aprovacao.tipo },
  });
  res.json({ dados: aprovacao });
}));

/* -------------------------------- RELATÓRIOS ------------------------------ */

router.get("/stock-control/relatorios/:tipo", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({
    dados: relatorioControl(req.auth.empresaId, filialDaSessao(req), {
      tipo: req.params.tipo, desde: req.query.desde ?? null, ate: req.query.ate ?? null,
    }),
  });
}));

router.get("/stock-control/relatorios/:tipo/exportar", exigirPermissao("stock:ler"), assegurar((req, res) => {
  const relatorio = relatorioControl(req.auth.empresaId, filialDaSessao(req), {
    tipo: req.params.tipo, desde: req.query.desde ?? null, ate: req.query.ate ?? null,
  });
  const formato = String(req.query.formato || "pdf").toLowerCase();
  const base = nomeFicheiro(`stock-control-${req.params.tipo}-${relatorio.desde}_${relatorio.ate}`);
  const cabecalho = relatorio.colunas.map((c) => `<th>${escaparHtml(c)}</th>`).join("");
  const corpo = relatorio.linhas.map((linha) => `<tr>${linha.map((c) => `<td>${escaparHtml(c)}</td>`).join("")}</tr>`).join("");
  if (formato === "xls") {
    res.setHeader("Content-Type", "application/vnd.ms-excel; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${base}.xls"`);
    res.send(`<html><head><meta charset="utf-8"></head><body><table border="1"><thead><tr>${cabecalho}</tr></thead><tbody>${corpo}</tbody></table></body></html>`);
    return;
  }
  if (formato === "pdf") {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.send(`<!doctype html><html lang="pt"><head><meta charset="utf-8"><title>${escaparHtml(relatorio.titulo)}</title>
      <style>body{font:12px Arial,sans-serif;padding:24px}h1{font-size:18px}table{border-collapse:collapse;width:100%}
      th,td{border:1px solid #999;padding:4px;text-align:left}th{background:#eee}@media print{body{padding:0}}</style>
      </head><body><h1>${escaparHtml(relatorio.titulo)}</h1><p>Período: ${escaparHtml(relatorio.desde)} a ${escaparHtml(relatorio.ate)}</p>
      <table><thead><tr>${cabecalho}</tr></thead><tbody>${corpo}</tbody></table>
      <script>window.onload=()=>window.print()</script></body></html>`);
    return;
  }
  const linhas = [relatorio.colunas.join(";"), ...relatorio.linhas.map((linha) => linha.map(csvValor).join(";"))];
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${base}.csv"`);
  res.send(`\uFEFF${linhas.join("\n")}`);
}));

export default router;
