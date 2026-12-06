import { Router } from "express";
import { all, get } from "../db.js";
import { exigirPermissao, temPermissao } from "../auth.js";
import { assegurar } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import {
  anularVenda, cancelarEspera, categoriasPos, confirmarPagamentoVenda,
  configuracoesPos, criarEspera, criarVenda, devolverVenda, emitirDocumentoVenda, guardarConfiguracoesPos,
  historicoCliente, listarDevolucoes, listarEsperas, listarVendas, lotesVenda, obterVenda,
  painelVendas, pesquisarCatalogo, retomarEspera,
} from "../services/vendas.js";

const router = Router();


router.get("/vendas", exigirPermissao("vendas:ler"), assegurar((req, res) => {
  res.json({
    dados: listarVendas(req.auth.empresaId, req.query.filialId || null, {
      desde: req.query.desde ?? null,
      ate: req.query.ate ?? null,
      estado: req.query.estado ?? null,
      termo: req.query.q ?? null,
      limite: req.query.limite ?? 100,
    }),
  });
}));

router.get("/vendas/painel", exigirPermissao("vendas:ler"), assegurar((req, res) => {
  res.json({
    dados: painelVendas(req.auth.empresaId, {
      desde: req.query.desde ?? null,
      ate: req.query.ate ?? null,
      filialId: req.query.filialId || null,
    }),
  });
}));

router.get("/vendas/devolucoes", exigirPermissao("vendas:ler"), assegurar((req, res) => {
  res.json({
    dados: listarDevolucoes(req.auth.empresaId, {
      desde: req.query.desde ?? null, ate: req.query.ate ?? null, limite: req.query.limite ?? 100,
    }),
  });
}));

router.get("/vendas/espera", exigirPermissao("pos:escrever"), assegurar((req, res) => {
  res.json({
    dados: listarEsperas(req.auth.empresaId, {
      estado: req.query.estado === "todas" ? null : (req.query.estado ?? "em_espera"),
      utilizadorId: req.auth.utilizador.id,
      todas: temPermissao(req.auth.papel, "pos:autorizar"),
    }),
  });
}));

router.post("/vendas/espera", exigirPermissao("pos:escrever"), assegurar((req, res) => {
  const espera = criarEspera({
    empresaId: req.auth.empresaId,
    filialId: req.body?.filialId || req.auth.filialId,
    utilizadorId: req.auth.utilizador.id,
    clienteId: req.body?.clienteId ?? null,
    itens: req.body?.itens ?? [],
    descontoCentavos: req.body?.descontoCentavos ?? 0,
    observacoes: req.body?.observacoes ?? null,
    referencia: req.body?.referencia ?? null,
  });
  auditar(req, { acao: "guardar", entidade: "venda_espera", entidadeId: espera.id, detalhes: { referencia: espera.referencia } });
  res.status(201).json({ dados: espera });
}));

router.post("/vendas/espera/:id/retomar", exigirPermissao("pos:escrever"), assegurar((req, res) => {
  const espera = retomarEspera({
    empresaId: req.auth.empresaId, id: req.params.id, utilizadorId: req.auth.utilizador.id,
  });
  res.json({ dados: espera });
}));

router.post("/vendas/espera/:id/cancelar", exigirPermissao("pos:escrever"), assegurar((req, res) => {
  const espera = cancelarEspera({
    empresaId: req.auth.empresaId, id: req.params.id,
    utilizadorId: req.auth.utilizador.id, motivo: req.body?.motivo,
  });
  auditar(req, { acao: "cancelar", entidade: "venda_espera", entidadeId: espera.id, detalhes: { motivo: req.body?.motivo } });
  res.json({ dados: espera });
}));

router.get("/vendas/clientes/:id/historico", exigirPermissao("clientes:ler"), assegurar((req, res) => {
  res.json({ dados: historicoCliente(req.auth.empresaId, req.params.id) });
}));

router.get("/vendas/:id", exigirPermissao("vendas:ler"), assegurar((req, res) => {
  res.json({ dados: obterVenda(req.auth.empresaId, req.params.id) });
}));

router.post("/vendas", exigirPermissao("pos:escrever"), assegurar((req, res) => {
  const venda = criarVenda({
    empresaId: req.auth.empresaId,
    filialId: req.body?.filialId || req.auth.filialId,
    utilizadorId: req.auth.utilizador.id,
    utilizadorNome: req.auth.utilizador.nome,
    caixaId: req.body?.caixaId ?? null,
    clienteId: req.body?.clienteId ?? null,
    itens: req.body?.itens ?? [],
    pagamentos: req.body?.pagamentos ?? [],
    descontoCentavos: req.body?.descontoCentavos ?? 0,
    operacaoId: req.body?.operacaoId,
    origem: req.body?.origem === "offline" ? "offline" : "online",
    podeAutorizar: temPermissao(req.auth.papel, "pos:autorizar"),
    podeConfirmarPagamento: temPermissao(req.auth.papel, "pos:confirmar_pagamento"),
    podeDispensarControlados: temPermissao(req.auth.papel, "controlados:escrever"),
    observacoes: req.body?.observacoes ?? null,
    receitaId: req.body?.receitaId ?? null,
    reservaIds: req.body?.reservaIds ?? [],
  });
  if (!venda.duplicada) {
    auditar(req, {
      acao: "vender", entidade: "venda", entidadeId: venda.id,
      detalhes: {
        numero: venda.numero, total: venda.total_centavos, origem: venda.origem,
        estado_pagamento: venda.estado_pagamento, receita_id: venda.receita_id,
      },
    });
  }
  res.status(venda.duplicada ? 200 : 201).json({ dados: venda });
}));

router.post("/vendas/:id/anular", exigirPermissao("vendas:anular"), assegurar((req, res) => {
  const venda = anularVenda({
    empresaId: req.auth.empresaId, vendaId: req.params.id,
    utilizadorId: req.auth.utilizador.id, utilizadorNome: req.auth.utilizador.nome,
    motivo: req.body?.motivo, documento: req.body?.documento ?? null,
  });
  auditar(req, { acao: "anular", entidade: "venda", entidadeId: venda.id, detalhes: { motivo: req.body?.motivo, documento: req.body?.documento ?? null } });
  res.json({ dados: venda });
}));

router.post("/vendas/:id/devolucoes", exigirPermissao("pos:devolver"), assegurar((req, res) => {
  const devolucao = devolverVenda({
    empresaId: req.auth.empresaId, vendaId: req.params.id,
    utilizadorId: req.auth.utilizador.id, utilizadorNome: req.auth.utilizador.nome,
    motivo: req.body?.motivo, documento: req.body?.documento ?? null,
    itens: req.body?.itens ?? [], operacaoId: req.body?.operacaoId ?? null,
    avaliar: req.body?.avaliar !== false,
  });
  auditar(req, {
    acao: "devolver", entidade: "venda", entidadeId: req.params.id,
    detalhes: { devolucao: devolucao.numero, total: devolucao.total_centavos, motivo: req.body?.motivo },
  });
  res.status(201).json({ dados: devolucao });
}));

router.post("/vendas/:id/pagamentos/:pagamentoId/confirmar", exigirPermissao("pos:confirmar_pagamento"), assegurar((req, res) => {
  const venda = confirmarPagamentoVenda({
    empresaId: req.auth.empresaId, vendaId: req.params.id, pagamentoId: req.params.pagamentoId,
    utilizadorId: req.auth.utilizador.id,
    referencia: req.body?.referencia ?? null,
    referenciaEstado: req.body?.referenciaEstado ?? "confirmado",
  });
  auditar(req, {
    acao: "confirmar_pagamento", entidade: "venda", entidadeId: venda.id,
    detalhes: { pagamentoId: req.params.pagamentoId, referencia: req.body?.referencia ?? null },
  });
  res.json({ dados: venda });
}));

router.post("/vendas/:id/documento", exigirPermissao("fiscal:escrever"), assegurar((req, res) => {
  const resultado = emitirDocumentoVenda({
    empresaId: req.auth.empresaId, vendaId: req.params.id, utilizador: req.auth.utilizador,
    tipo: req.body?.tipo ?? "factura_recibo",
    serieId: req.body?.serieId ?? null,
    adquirenteNome: req.body?.adquirenteNome ?? null,
    adquirenteNif: req.body?.adquirenteNif ?? null,
    regimeCodigo: req.body?.regimeCodigo ?? null,
    motivoIsencao: req.body?.motivoIsencao ?? null,
    localOperacao: req.body?.localOperacao ?? null,
  });
  auditar(req, {
    acao: "emitir", entidade: "documento_fiscal", entidadeId: resultado.documento.id,
    detalhes: { venda: req.params.id, numero: resultado.documento.numero, tipo: resultado.documento.tipo },
  });
  res.status(201).json({ dados: resultado });
}));

/** Contexto do POS: caixa, filial, metodos, limites, series e regimes fiscais configurados. */
router.get("/pos/contexto", exigirPermissao("pos:escrever"), assegurar((req, res) => {
  const caixa = get(
    `SELECT * FROM caixas WHERE empresa_id = ? AND filial_id = ? AND estado = 'aberta' ORDER BY aberta_em DESC LIMIT 1`,
    [req.auth.empresaId, req.auth.filialId],
  );
  const filial = get(`SELECT id, nome, codigo FROM filiais WHERE id = ?`, [req.auth.filialId]);
  const config = configuracoesPos(req.auth.empresaId);
  const ano = Number(new Date().toISOString().slice(0, 4));
  res.json({
    caixa: caixa ?? null,
    filial,
    operador: { id: req.auth.utilizador.id, nome: req.auth.utilizador.nome },
    config,
    metodos_pagamento: config.metodos_pagamento,
    limite_desconto_pct: config.limite_desconto_pct,
    pode_autorizar_desconto: temPermissao(req.auth.papel, "pos:autorizar"),
    pode_autorizar_preco: temPermissao(req.auth.papel, "pos:autorizar"),
    pode_devolver: temPermissao(req.auth.papel, "pos:devolver"),
    pode_confirmar_pagamento: temPermissao(req.auth.papel, "pos:confirmar_pagamento"),
    pode_dispensar_controlados: temPermissao(req.auth.papel, "controlados:escrever"),
    pode_emitir_documento: temPermissao(req.auth.papel, "fiscal:escrever"),
    series_fiscais: all(
      `SELECT id, tipo_documento, ano, prefixo FROM series_fiscais
        WHERE empresa_id = ? AND activo = 1 AND ano = ? ORDER BY tipo_documento, prefixo`,
      [req.auth.empresaId, ano],
    ),
    regimes_fiscais: all(
      `SELECT codigo, designacao, taxa_percentagem, motivo_nao_liquidacao
         FROM regimes_fiscais WHERE empresa_id = ? AND activo = 1 ORDER BY designacao`,
      [req.auth.empresaId],
    ),
  });
}));

router.put("/pos/configuracoes", exigirPermissao("pos:autorizar"), assegurar((req, res) => {
  const config = guardarConfiguracoesPos({
    empresaId: req.auth.empresaId,
    limiteDescontoPct: req.body?.limiteDescontoPct,
    metodosPagamento: req.body?.metodosPagamento,
    validadeReceitaDias: req.body?.validadeReceitaDias,
  });
  auditar(req, { acao: "configurar", entidade: "pos", entidadeId: req.auth.empresaId, detalhes: config });
  res.json({ dados: config });
}));

router.get("/pos/categorias", exigirPermissao("pos:escrever"), assegurar((req, res) => {
  res.json({ dados: categoriasPos(req.auth.empresaId) });
}));

router.get("/pos/catalogo", exigirPermissao("pos:escrever"), assegurar((req, res) => {
  const termo = String(req.query.q ?? "").trim();
  const filialId = req.query.filialId || req.auth.filialId;
  const limite = req.query.limite ?? (termo ? 30 : 60);
  const dados = pesquisarCatalogo(req.auth.empresaId, filialId, termo, {
    categoriaId: req.query.categoriaId || null,
    limite,
  }).map((m) => ({ ...m, stock_valido: Number(m.stock_valido ?? 0) }));
  res.json({ dados });
}));

router.get("/pos/lotes/:medicamentoId", exigirPermissao("pos:escrever"), assegurar((req, res) => {
  res.json({ dados: lotesVenda(req.auth.empresaId, req.auth.filialId, req.params.medicamentoId) });
}));

router.get("/pos/receitas", exigirPermissao("receitas:ler"), assegurar((req, res) => {
  const filtros = ["r.empresa_id = ?", "r.estado = 'activa'"];
  const params = [req.auth.empresaId];
  if (req.query.clienteId) { filtros.push("(r.cliente_id = ? OR r.cliente_id IS NULL)"); params.push(req.query.clienteId); }
  if (req.query.q) {
    filtros.push("(r.numero LIKE ? OR r.medico_nome LIKE ? OR IFNULL(c.nome,'') LIKE ?)");
    const q = `%${String(req.query.q).trim()}%`;
    params.push(q, q, q);
  }
  res.json({
    dados: all(
      `SELECT r.*, c.nome AS cliente_nome FROM receitas r
         LEFT JOIN clientes c ON c.id = r.cliente_id
        WHERE ${filtros.join(" AND ")} ORDER BY r.criado_em DESC LIMIT 50`,
      params,
    ),
  });
}));

export default router;
