import { Router } from "express";
import { get } from "../db.js";
import { exigirPermissao } from "../auth.js";
import { assegurar, erro400, erro403, erro404, inteiro, texto } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import {
  actualizarArmazem, alertasInteligentes, armazemPrincipal, cancelarInventario, cancelarReserva,
  cancelarTransferencia, confirmarReserva, criarArmazem, criarInventario, criarLocal, criarReserva,
  criarTransferencia, expedirTransferencia, expirarReservas, finalizarInventario, listarArmazens,
  listarInventarios, listarLocais, listarReservas, listarTransferencias, obterInventario,
  obterTransferencia, painelStock, receberTransferencia, registarContagens, relatorioStock,
  listarAvaliacoesDevolucao, resolverAvaliacaoDevolucao, stockPorLocal,
} from "../services/stock-inteligente.js";
import { inventarioFilial } from "../services/stock.js";

const router = Router();

function filialDaSessao(req) {
  const filialId = req.query.filialId || req.body?.filialId || req.auth.filialId;
  if (!filialId) throw erro400("Sessão sem filial associada.");
  const filial = get(`SELECT id FROM filiais WHERE id = ? AND empresa_id = ?`, [filialId, req.auth.empresaId]);
  if (!filial) throw erro403("Filial inválida para esta empresa.");
  return filialId;
}

const escaparHtml = (valor) => {
  if (valor === null || valor === undefined) return "";
  return String(valor).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
};
const csvValor = (valor) => `"${String(valor ?? "").replace(/"/g, '""')}"`;
const nomeFicheiro = (base) => String(base).replace(/[^a-zA-Z0-9_-]+/g, "-").slice(0, 80);

/* ------------------------------- ARMARZÉNS -------------------------------- */

router.get("/stock/armazens", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({ dados: listarArmazens(req.auth.empresaId, filialDaSessao(req)) });
}));

router.get("/stock/armazens-principal", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({ dados: armazemPrincipal(req.auth.empresaId, filialDaSessao(req)) });
}));

router.post("/stock/armazens", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const armazem = criarArmazem({
    empresaId: req.auth.empresaId,
    filialId: filialDaSessao(req),
    nome: req.body?.nome,
    codigo: req.body?.codigo,
    tipo: req.body?.tipo ?? null,
    endereco: req.body?.endereco ?? null,
    responsavelId: req.body?.responsavelId ?? null,
    utilizadorId: req.auth.utilizador.id,
  });
  auditar(req, { acao: "criar", entidade: "armazem", entidadeId: armazem.id, detalhes: { nome: armazem.nome } });
  res.status(201).json({ dados: armazem });
}));

router.patch("/stock/armazens/:id", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const armazem = actualizarArmazem({ empresaId: req.auth.empresaId, armazemId: req.params.id, dados: req.body ?? {} });
  auditar(req, { acao: "actualizar", entidade: "armazem", entidadeId: armazem.id });
  res.json({ dados: armazem });
}));

router.get("/stock/locais", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({ dados: listarLocais(req.auth.empresaId, filialDaSessao(req), req.query.armazemId ?? null) });
}));

router.get("/stock/por-local", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({ dados: stockPorLocal(req.auth.empresaId, filialDaSessao(req), req.query.armazemId ?? null) });
}));

router.post("/stock/locais", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const filialId = filialDaSessao(req);
  const armazemId = req.body?.armazemId || armazemPrincipal(req.auth.empresaId, filialId).id;
  const local = criarLocal({
    empresaId: req.auth.empresaId, filialId, armazemId,
    nome: req.body?.nome, codigo: req.body?.codigo ?? null, tipo: req.body?.tipo ?? null,
    corredor: req.body?.corredor ?? null, prateleira: req.body?.prateleira ?? null,
    posicao: req.body?.posicao ?? null, responsavelId: req.body?.responsavelId ?? null,
    utilizadorId: req.auth.utilizador.id,
  });
  auditar(req, { acao: "criar", entidade: "local_stock", entidadeId: local.id });
  res.status(201).json({ dados: local });
}));

/* --------------------------------- PAINEL --------------------------------- */

router.get("/stock/painel", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({
    dados: painelStock({
      empresaId: req.auth.empresaId,
      filialId: filialDaSessao(req),
      pesquisa: req.query.q ?? null,
      categoriaId: req.query.categoriaId ?? null,
      medicamentoId: req.query.medicamentoId ?? null,
      loteId: req.query.loteId ?? null,
      loteNumero: req.query.loteNumero ?? null,
      validadeDe: req.query.validadeDe ?? null,
      validadeAte: req.query.validadeAte ?? null,
      armazemId: req.query.armazemId ?? null,
      desde: req.query.desde ?? null,
      ate: req.query.ate ?? null,
    }),
  });
}));

/* -------------------------------- RESERVAS -------------------------------- */

router.get("/stock/reservas", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({
    dados: listarReservas(req.auth.empresaId, filialDaSessao(req), {
      estado: req.query.estado ?? null,
      medicamentoId: req.query.medicamentoId ?? null,
      limite: req.query.limite ?? 200,
    }),
  });
}));

router.post("/stock/reservas", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const resultado = criarReserva({
    empresaId: req.auth.empresaId,
    filialId: filialDaSessao(req),
    medicamentoId: req.body?.medicamentoId,
    loteId: req.body?.loteId ?? null,
    quantidade: req.body?.quantidade,
    expiraEm: req.body?.expiraEm,
    origemTipo: req.body?.origemTipo ?? "encomenda",
    origemId: req.body?.origemId ?? null,
    motivo: req.body?.motivo ?? null,
    utilizadorId: req.auth.utilizador.id,
    operacaoId: req.body?.operacaoId ?? null,
  });
  if (!resultado.duplicada) {
    auditar(req, {
      acao: "criar_reserva", entidade: "reserva_stock", entidadeId: resultado.reservas[0]?.id,
      detalhes: { quantidade: resultado.quantidade, expira_em: resultado.expira_em },
    });
  }
  res.status(resultado.duplicada ? 200 : 201).json({ dados: resultado });
}));

router.post("/stock/reservas/expirar", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const resultado = expirarReservas({ empresaId: req.auth.empresaId, filialId: filialDaSessao(req) });
  auditar(req, { acao: "expirar_reservas", entidade: "reserva_stock", detalhes: resultado });
  res.json({ dados: resultado });
}));

router.post("/stock/reservas/:id/confirmar", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const reserva = confirmarReserva({ empresaId: req.auth.empresaId, id: req.params.id });
  auditar(req, { acao: "confirmar_reserva", entidade: "reserva_stock", entidadeId: reserva.id });
  res.json({ dados: reserva });
}));

router.post("/stock/reservas/:id/cancelar", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const reserva = cancelarReserva({ empresaId: req.auth.empresaId, id: req.params.id, motivo: req.body?.motivo ?? null });
  auditar(req, { acao: "cancelar_reserva", entidade: "reserva_stock", entidadeId: reserva.id });
  res.json({ dados: reserva });
}));

/* ----------------------------- TRANSFERÊNCIAS ----------------------------- */

router.get("/stock/transferencias", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({
    dados: listarTransferencias(req.auth.empresaId, filialDaSessao(req), {
      estado: req.query.estado ?? null, limite: req.query.limite ?? 100,
    }),
  });
}));

router.get("/stock/transferencias/:id", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({ dados: obterTransferencia(req.auth.empresaId, req.params.id) });
}));

router.post("/stock/transferencias-armazem", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const filialId = filialDaSessao(req);
  const transferencia = criarTransferencia({
    empresaId: req.auth.empresaId, filialId,
    armazemOrigemId: req.body?.armazemOrigemId || armazemPrincipal(req.auth.empresaId, filialId).id,
    armazemDestinoId: req.body?.armazemDestinoId,
    itens: req.body?.itens ?? [],
    observacoes: req.body?.observacoes ?? null,
    utilizadorId: req.auth.utilizador.id,
    operacaoId: req.body?.operacaoId ?? null,
    expedirAgora: req.body?.expedir === true,
  });
  auditar(req, { acao: "criar_transferencia", entidade: "transferencia_stock", entidadeId: transferencia.id, detalhes: { numero: transferencia.numero } });
  res.status(201).json({ dados: transferencia });
}));

router.post("/stock/transferencias/:id/expedir", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const transferencia = expedirTransferencia({ empresaId: req.auth.empresaId, id: req.params.id, utilizadorId: req.auth.utilizador.id });
  auditar(req, { acao: "expedir_transferencia", entidade: "transferencia_stock", entidadeId: transferencia.id });
  res.json({ dados: transferencia });
}));

router.post("/stock/transferencias/:id/receber", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const transferencia = receberTransferencia({
    empresaId: req.auth.empresaId, id: req.params.id,
    itens: req.body?.itens ?? null, utilizadorId: req.auth.utilizador.id,
  });
  auditar(req, {
    acao: "receber_transferencia", entidade: "transferencia_stock", entidadeId: transferencia.id,
    detalhes: { estado: transferencia.estado },
  });
  res.json({ dados: transferencia });
}));

router.post("/stock/transferencias/:id/cancelar", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const transferencia = cancelarTransferencia({
    empresaId: req.auth.empresaId, id: req.params.id,
    motivo: req.body?.motivo, utilizadorId: req.auth.utilizador.id,
  });
  auditar(req, { acao: "cancelar_transferencia", entidade: "transferencia_stock", entidadeId: transferencia.id });
  res.json({ dados: transferencia });
}));

/* ------------------------------- INVENTÁRIO ------------------------------- */

router.get("/stock/inventarios", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({ dados: listarInventarios(req.auth.empresaId, filialDaSessao(req)) });
}));

router.get("/stock/inventarios/:id", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({ dados: obterInventario(req.auth.empresaId, req.params.id) });
}));

router.post("/stock/inventarios", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const filialId = filialDaSessao(req);
  const inventario = criarInventario({
    empresaId: req.auth.empresaId, filialId,
    armazemId: req.body?.armazemId || armazemPrincipal(req.auth.empresaId, filialId).id,
    observacoes: req.body?.observacoes ?? null,
    utilizadorId: req.auth.utilizador.id,
  });
  auditar(req, { acao: "criar_inventario", entidade: "inventario_stock", entidadeId: inventario.id });
  res.status(201).json({ dados: inventario });
}));

router.post("/stock/inventarios/:id/contagens", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const inventario = registarContagens({
    empresaId: req.auth.empresaId, inventarioId: req.params.id,
    contagens: req.body?.contagens ?? [], utilizadorId: req.auth.utilizador.id,
  });
  auditar(req, { acao: "contar_inventario", entidade: "inventario_stock", entidadeId: inventario.id });
  res.json({ dados: inventario });
}));

router.post("/stock/inventarios/:id/finalizar", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const inventario = finalizarInventario({
    empresaId: req.auth.empresaId, inventarioId: req.params.id,
    utilizadorId: req.auth.utilizador.id, observacoes: req.body?.observacoes ?? null,
  });
  auditar(req, { acao: "finalizar_inventario", entidade: "inventario_stock", entidadeId: inventario.id });
  res.json({ dados: inventario });
}));

router.post("/stock/inventarios/:id/cancelar", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const inventario = cancelarInventario({
    empresaId: req.auth.empresaId, inventarioId: req.params.id, utilizadorId: req.auth.utilizador.id,
  });
  auditar(req, { acao: "cancelar_inventario", entidade: "inventario_stock", entidadeId: inventario.id });
  res.json({ dados: inventario });
}));

/* -------------------------- DEVOLUÇÕES EM AVALIAÇÃO ------------------------ */

router.get("/stock/devolucoes-avaliacao", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({ dados: listarAvaliacoesDevolucao(req.auth.empresaId, filialDaSessao(req), req.query.estado ?? "pendente") });
}));

router.post("/stock/devolucoes-avaliacao/:id/avaliar", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const avaliacao = resolverAvaliacaoDevolucao({
    empresaId: req.auth.empresaId, avaliacaoId: req.params.id, decisao: req.body?.decisao,
    motivo: req.body?.motivo ?? null, utilizadorId: req.auth.utilizador.id,
  });
  auditar(req, {
    acao: "avaliar_devolucao", entidade: "avaliacao_devolucao", entidadeId: avaliacao.id,
    detalhes: { estado: avaliacao.estado, destino: avaliacao.destino_estado },
  });
  res.json({ dados: avaliacao });
}));

/* -------------------------------- ALERTAS --------------------------------- */

router.get("/stock/alertas-inteligentes", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({ dados: alertasInteligentes(req.auth.empresaId, filialDaSessao(req)) });
}));

/* ------------------------------- RELATÓRIOS ------------------------------- */

router.get("/stock/relatorios/:tipo", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({
    dados: relatorioStock(req.auth.empresaId, filialDaSessao(req), req.params.tipo, {
      desde: req.query.desde ?? null, ate: req.query.ate ?? null, limite: req.query.limite ?? 2000,
    }),
  });
}));

router.get("/stock/relatorios/:tipo/exportar", exigirPermissao("stock:ler"), assegurar((req, res) => {
  const relatorio = relatorioStock(req.auth.empresaId, filialDaSessao(req), req.params.tipo, {
    desde: req.query.desde ?? null, ate: req.query.ate ?? null,
  });
  const formato = String(req.query.formato || "csv").toLowerCase();
  const base = nomeFicheiro(`stock-${req.params.tipo}-${relatorio.desde}_${relatorio.ate}`);
  if (formato === "xls") {
    const cabecalho = relatorio.colunas.map((c) => `<th>${escaparHtml(c)}</th>`).join("");
    const corpo = relatorio.linhas.map((linha) => `<tr>${linha.map((c) => `<td>${escaparHtml(c)}</td>`).join("")}</tr>`).join("");
    res.setHeader("Content-Type", "application/vnd.ms-excel; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${base}.xls"`);
    res.send(`<html><head><meta charset="utf-8"></head><body><table border="1"><thead><tr>${cabecalho}</tr></thead><tbody>${corpo}</tbody></table></body></html>`);
    return;
  }
  if (formato === "pdf") {
    const cabecalho = relatorio.colunas.map((c) => `<th>${escaparHtml(c)}</th>`).join("");
    const corpo = relatorio.linhas.map((linha) => `<tr>${linha.map((c) => `<td>${escaparHtml(c)}</td>`).join("")}</tr>`).join("");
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

/* Compatibilidade: listagem de stock por armazém para o painel. */
router.get("/stock/por-armazem", exigirPermissao("stock:ler"), assegurar((req, res) => {
  const filialId = filialDaSessao(req);
  res.json({ dados: inventarioFilial(req.auth.empresaId, filialId, { armazemId: req.query.armazemId ?? null }) });
}));

export default router;
