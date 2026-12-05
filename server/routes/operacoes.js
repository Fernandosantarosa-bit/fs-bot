import { Router } from "express";
import { agoraISO, all, get, run } from "../db.js";
import { exigirPermissao } from "../auth.js";
import { assegurar, erro400, erro404, inteiro, texto } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import {
  abrirCaixa, ajustarInventario, anularCompra, criarCompra, fecharCaixa, listarCaixas,
  listarCompras, obterCompra, receberCompra, resumoCaixa, transferirStock,
} from "../services/operacoes.js";
import { alertasFilial, inventarioFilial, stockPorLote, dashboardStock, alertasValidade, pesquisaStock, previsaoReposicao } from "../services/stock.js";

const router = Router();

/* --------------------------------- COMPRAS -------------------------------- */

router.get("/compras", exigirPermissao("compras:ler"), assegurar((req, res) => {
  res.json({ dados: listarCompras(req.auth.empresaId, null, { estado: req.query.estado ?? null }) });
}));

router.get("/compras/:id", exigirPermissao("compras:ler"), assegurar((req, res) => {
  res.json({ dados: obterCompra(req.auth.empresaId, req.params.id) });
}));

router.post("/compras", exigirPermissao("compras:escrever"), assegurar((req, res) => {
  const compra = criarCompra({
    empresaId: req.auth.empresaId,
    filialId: req.body?.filialId || req.auth.filialId,
    utilizadorId: req.auth.utilizador.id,
    fornecedorId: req.body?.fornecedorId,
    documentoFornecedor: req.body?.documentoFornecedor ?? null,
    observacoes: req.body?.observacoes ?? null,
    itens: req.body?.itens ?? [],
    operacaoId: req.body?.operacaoId ?? null,
  });
  auditar(req, { acao: "criar", entidade: "compra", entidadeId: compra.id, detalhes: { total: compra.total_centavos } });
  res.status(201).json({ dados: compra });
}));

router.post("/compras/:id/receber", exigirPermissao("compras:escrever"), assegurar((req, res) => {
  const compra = receberCompra({ empresaId: req.auth.empresaId, compraId: req.params.id, utilizadorId: req.auth.utilizador.id });
  auditar(req, { acao: "receber", entidade: "compra", entidadeId: compra.id, detalhes: { numero: compra.numero } });
  res.json({ dados: compra });
}));

router.post("/compras/:id/anular", exigirPermissao("compras:anular"), assegurar((req, res) => {
  const compra = anularCompra({
    empresaId: req.auth.empresaId, compraId: req.params.id,
    utilizadorId: req.auth.utilizador.id, motivo: req.body?.motivo,
  });
  auditar(req, { acao: "anular", entidade: "compra", entidadeId: compra.id, detalhes: { motivo: req.body?.motivo } });
  res.json({ dados: compra });
}));

/* ---------------------------------- STOCK --------------------------------- */

router.get("/stock", exigirPermissao("stock:ler"), assegurar((req, res) => {
  const filialId = req.query.filialId || req.auth.filialId;
  res.json({
    dados: inventarioFilial(req.auth.empresaId, filialId, { pesquisa: req.query.q ?? null }),
    filial_id: filialId,
  });
}));

router.get("/stock/alertas", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json(alertasFilial(req.auth.empresaId, req.query.filialId || req.auth.filialId));
}));

router.get("/stock/dashboard", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json(dashboardStock(req.auth.empresaId, req.query.filialId || req.auth.filialId));
}));

router.get("/stock/alertas/validade", exigirPermissao("stock:ler"), assegurar((req, res) => {
  const dias = Number(req.query.dias) || 60;
  res.json(alertasValidade(req.auth.empresaId, req.query.filialId || req.auth.filialId, dias));
}));

router.get("/stock/pesquisa", exigirPermissao("stock:ler"), assegurar((req, res) => {
  res.json({ dados: pesquisaStock(req.auth.empresaId, req.query.filialId || req.auth.filialId, req.query.q ?? "") });
}));

router.get("/stock/reposicao", exigirPermissao("stock:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const filialId = req.query.filialId || req.auth.filialId;
  const dias = Number(req.query.dias) || 30;
  res.json(previsaoReposicao(empresaId, filialId, dias));
}));

router.get("/alertas/centro", exigirPermissao("dashboard:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const filialId = req.query.filialId || req.auth.filialId;
  const alertas = alertasFilial(empresaId, filialId);
  const comprasPendentes = all(
    `SELECT COUNT(*) AS n FROM compras WHERE empresa_id = ? AND estado = 'rascunho'`,
    [empresaId],
  )[0]?.n ?? 0;
  const lista = [];
  for (const l of alertas.vencidos) {
    lista.push({ id: `vencido-${l.lote_id}`, tom: "erro", titulo: `Lote expirado: ${l.medicamento}`, detalhe: `${l.numero_lote} (${l.data_validade})`, para: "/app/lotes" });
  }
  for (const l of alertas.aExpirar) {
    lista.push({ id: `aexpirar-${l.lote_id}`, tom: "aviso", titulo: `A expirar: ${l.medicamento}`, detalhe: `${l.numero_lote} (${l.data_validade})`, para: "/app/lotes" });
  }
  for (const m of alertas.stockMinimo) {
    lista.push({ id: `stock-${m.id}`, tom: "aviso", titulo: `Stock mínimo: ${m.nome}`, detalhe: `Disponível: ${m.stock_valido}`, para: "/app/stock" });
  }
  if (comprasPendentes > 0) {
    lista.push({ id: "compras-pendentes", tom: "info", titulo: `${comprasPendentes} compra(s) pendente(s)`, detalhe: "Receba as compras pendentes.", para: "/app/compras" });
  }
  res.json({ total: lista.length, alertas: lista });
}));



router.get("/stock/movimentos", exigirPermissao("stock:ler"), assegurar((req, res) => {
  const filialId = req.query.filialId || req.auth.filialId;
  res.json({
    dados: all(
      `SELECT ms.id, ms.tipo, ms.quantidade, ms.motivo, ms.referencia_tipo, ms.referencia_id,
              ms.criado_em, m.nome AS medicamento, l.numero_lote, l.data_validade,
              f.nome AS filial_nome, u.nome AS utilizador_nome
         FROM movimentos_stock ms
         JOIN medicamentos m ON m.id = ms.medicamento_id
         JOIN lotes l ON l.id = ms.lote_id
         JOIN filiais f ON f.id = ms.filial_id
         LEFT JOIN utilizadores u ON u.id = ms.utilizador_id
        WHERE ms.empresa_id = ? AND ms.filial_id = ?
        ORDER BY ms.criado_em DESC LIMIT 200`,
      [req.auth.empresaId, filialId],
    ),
  });
}));

router.get("/stock/medicamento/:id", exigirPermissao("stock:ler"), assegurar((req, res) => {
  const medicamento = get(`SELECT * FROM medicamentos WHERE id = ? AND empresa_id = ?`, [req.params.id, req.auth.empresaId]);
  if (!medicamento) throw erro404("Medicamento nao encontrado.");
  const filialId = req.query.filialId || req.auth.filialId;
  res.json({
    dados: {
      medicamento,
      lotes: stockPorLote(req.auth.empresaId, filialId, medicamento.id),
      movimentos: all(
        `SELECT ms.*, f.nome AS filial_nome, l.numero_lote, u.nome AS utilizador_nome
           FROM movimentos_stock ms
           JOIN filiais f ON f.id = ms.filial_id
           JOIN lotes l ON l.id = ms.lote_id
           LEFT JOIN utilizadores u ON u.id = ms.utilizador_id
          WHERE ms.medicamento_id = ? AND ms.empresa_id = ?
          ORDER BY ms.criado_em DESC LIMIT 100`,
        [medicamento.id, req.auth.empresaId],
      ),
    },
  });
}));

router.post("/stock/transferencias", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const resultado = transferirStock({
    empresaId: req.auth.empresaId,
    filialOrigemId: req.body?.filialOrigemId || req.auth.filialId,
    filialDestinoId: req.body?.filialDestinoId,
    utilizadorId: req.auth.utilizador.id,
    itens: req.body?.itens ?? [],
    motivo: req.body?.motivo ?? null,
  });
  auditar(req, { acao: "transferir", entidade: "stock", entidadeId: resultado.numero, detalhes: resultado });
  res.status(201).json({ dados: resultado });
}));

router.post("/stock/ajustes", exigirPermissao("stock:escrever"), assegurar((req, res) => {
  const resultado = ajustarInventario({
    empresaId: req.auth.empresaId,
    filialId: req.body?.filialId || req.auth.filialId,
    utilizadorId: req.auth.utilizador.id,
    loteId: req.body?.loteId,
    quantidadeContada: req.body?.quantidadeContada,
    motivo: req.body?.motivo,
  });
  auditar(req, { acao: "ajuste_inventario", entidade: "stock", entidadeId: req.body?.loteId, detalhes: resultado });
  res.json({ dados: resultado });
}));

/* ---------------------------------- LOTES --------------------------------- */

router.get("/lotes", exigirPermissao("lotes:ler"), assegurar((req, res) => {
  const filialId = req.query.filialId || req.auth.filialId;
  res.json({
    dados: all(
      `SELECT l.id, l.numero_lote, l.data_validade, l.data_fabrico, l.data_entrada, l.fabricante,
              l.quantidade_recebida, l.armazem_id, l.local_stock_id,
              l.bloqueado, l.motivo_bloqueio, l.estado_lote, l.recolhido_em, l.quarentena_em,
              m.nome AS medicamento, m.id AS medicamento_id, m.dosagem,
              COALESCE(SUM(ms.quantidade),0) AS quantidade,
              COALESCE((SELECT SUM(r.quantidade - r.quantidade_consumida) FROM reservas_stock r
                         WHERE r.lote_id = l.id AND r.estado IN ('activa','confirmada') AND r.expira_em > ?),0) AS quantidade_reservada,
              a.nome AS armazem_nome, loc.nome AS local_nome
         FROM lotes l
         JOIN medicamentos m ON m.id = l.medicamento_id
         LEFT JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
         LEFT JOIN armazens a ON a.id = l.armazem_id
         LEFT JOIN locais_stock loc ON loc.id = l.local_stock_id
        WHERE l.empresa_id = ?
        GROUP BY l.id
        HAVING COALESCE(SUM(ms.quantidade),0) <> 0 OR l.data_validade >= date('now')
        ORDER BY l.data_validade ASC LIMIT 300`,
      [agoraISO(), filialId, req.auth.empresaId],
    ),
    hoje: new Date().toISOString().slice(0, 10),
  });
}));

router.post("/lotes/:id/bloqueio", exigirPermissao("lotes:escrever"), assegurar((req, res) => {
  const lote = get(`SELECT * FROM lotes WHERE id = ? AND empresa_id = ?`, [req.params.id, req.auth.empresaId]);
  if (!lote) throw erro404("Lote nao encontrado.");
  const estadoSolicitado = String(req.body?.estado || "").toLowerCase();
  const estadosValidos = ["activo", "bloqueado", "recolhido", "quarentena", "danificado", "devolvido"];
  if (estadoSolicitado && !estadosValidos.includes(estadoSolicitado)) {
    throw erro400("Estado de lote inválido.");
  }
  const bloquear = req.body?.bloqueado === true || (estadoSolicitado && estadoSolicitado !== "activo");
  const novoEstado = estadoSolicitado || (bloquear ? "bloqueado" : "activo");
  const naoComercial = novoEstado !== "activo";
  const motivo = texto(req.body?.motivo, "motivo", { obrigatorio: naoComercial, max: 200 });
  run(`UPDATE lotes SET bloqueado = ?, motivo_bloqueio = ?, estado_lote = ?, recolhido_em = CASE WHEN ? = 'recolhido' THEN ? ELSE recolhido_em END, quarentena_em = CASE WHEN ? = 'quarentena' THEN ? ELSE quarentena_em END WHERE id = ?`, [
    naoComercial ? 1 : 0,
    naoComercial ? motivo : null,
    novoEstado,
    novoEstado, agoraISO(),
    novoEstado, agoraISO(),
    lote.id,
  ]);
  auditar(req, { acao: `lote_${novoEstado}`, entidade: "lote", entidadeId: lote.id });
  res.json({ ok: true });
}));

/* ---------------------------------- CAIXA --------------------------------- */

router.get("/caixas", exigirPermissao("caixa:ler"), assegurar((req, res) => {
  res.json({ dados: listarCaixas(req.auth.empresaId, req.query.filialId || req.auth.filialId) });
}));

router.post("/caixas/abrir", exigirPermissao("caixa:escrever"), assegurar((req, res) => {
  const caixa = abrirCaixa({
    empresaId: req.auth.empresaId,
    filialId: req.body?.filialId || req.auth.filialId,
    utilizadorId: req.auth.utilizador.id,
    nome: req.body?.nome ?? "Caixa principal",
    saldoInicialCentavos: inteiro(req.body?.saldoInicialCentavos ?? 0, "saldoInicialCentavos"),
  });
  auditar(req, { acao: "abrir_caixa", entidade: "caixa", entidadeId: caixa.id });
  res.status(201).json({ dados: caixa });
}));

router.post("/caixas/:id/fechar", exigirPermissao("caixa:escrever"), assegurar((req, res) => {
  const caixa = fecharCaixa({
    empresaId: req.auth.empresaId,
    caixaId: req.params.id,
    utilizadorId: req.auth.utilizador.id,
    saldoContadoCentavos: req.body?.saldoContadoCentavos ?? null,
    observacoes: req.body?.observacoes ?? null,
  });
  auditar(req, { acao: "fechar_caixa", entidade: "caixa", entidadeId: caixa.id, detalhes: caixa.resumo });
  res.json({ dados: caixa });
}));

router.get("/caixas/:id/resumo", exigirPermissao("caixa:ler"), assegurar((req, res) => {
  res.json({ dados: resumoCaixa(req.auth.empresaId, req.params.id) });
}));

export default router;
