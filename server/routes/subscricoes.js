import { Router } from "express";
import { all, get, run, transacao, novoId, agoraISO } from "../db.js";
import { exigirPermissao } from "../auth.js";
import { assegurar, erro400, erro403, erro404, erro409, texto, dataISO, inteiro } from "../erros.js";
import { auditar } from "../services/auditoria.js";

const router = Router();

function calcularAlertas(empresaId) {
  const sub = get(
    `SELECT s.*, p.nome AS plano_nome FROM subscricoes s
       LEFT JOIN planos_subscricao p ON p.id = s.plano_id
      WHERE s.empresa_id = ? ORDER BY s.criado_em DESC LIMIT 1`,
    [empresaId],
  );
  if (!sub) return [];
  const alertas = [];
  const hoje = new Date();
  if (sub.fim) {
    const fim = new Date(sub.fim);
    const dias = Math.ceil((fim.getTime() - hoje.getTime()) / (1000 * 60 * 60 * 24));
    if (sub.estado === "activa" && dias <= 7 && dias >= 0) {
      alertas.push({ tipo: "vencimento_proximo", titulo: "Assinatura próxima do vencimento", mensagem: `A sua assinatura do plano ${sub.plano_nome ?? ""} vence em ${dias} dia(s).` });
    }
    if (sub.estado === "activa" && dias < 0) {
      alertas.push({ tipo: "expirada", titulo: "Assinatura expirada", mensagem: "A sua assinatura expirou. Regularize para manter o acesso." });
    }
  }
  if (sub.estado === "suspensa_pagamento") {
    alertas.push({ tipo: "suspensa", titulo: "Assinatura suspensa", mensagem: "A assinatura está suspensa por falta de pagamento. Regularize para reactivar." });
  }
  return alertas;
}

function sincronizarAlertas(empresaId) {
  const novos = calcularAlertas(empresaId);
  for (const a of novos) {
    const existe = get(
      `SELECT id FROM alertas_subscricao WHERE empresa_id = ? AND tipo = ? AND lido = 0`,
      [empresaId, a.tipo],
    );
    if (!existe) {
      run(
        `INSERT INTO alertas_subscricao (id, empresa_id, tipo, titulo, mensagem) VALUES (?,?,?,?,?)`,
        [novoId(), empresaId, a.tipo, a.titulo, a.mensagem],
      );
    }
  }
}

router.get("/subscricoes/actual", exigirPermissao("configuracoes:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  sincronizarAlertas(empresaId);
  const sub = get(
    `SELECT s.*, p.codigo AS plano_codigo, p.nome AS plano_nome, p.descricao AS plano_descricao,
            p.preco_centavos, p.periodicidade, p.limites, p.funcionalidades,
            p.periodo_teste_dias, p.max_farmacias, p.max_utilizadores, p.armazenamento_mb
       FROM subscricoes s LEFT JOIN planos_subscricao p ON p.id = s.plano_id
      WHERE s.empresa_id = ? ORDER BY s.criado_em DESC LIMIT 1`,
    [empresaId],
  );
  const pagamentos = all(
    `SELECT id, valor_centavos, metodo, estado, referencia, comprovativo_nome, validado_em, criado_em
       FROM pagamentos_subscricao WHERE empresa_id = ? ORDER BY criado_em DESC LIMIT 50`,
    [empresaId],
  );
  const alertas = all(
    `SELECT id, tipo, titulo, mensagem, lido, criado_em FROM alertas_subscricao
      WHERE empresa_id = ? ORDER BY criado_em DESC LIMIT 50`,
    [empresaId],
  );
  const historico = all(
    `SELECT id, accao, estado_anterior, estado_novo, plano_anterior_id, plano_novo_id, detalhes, criado_em
       FROM historico_subscricao WHERE empresa_id = ? ORDER BY criado_em DESC LIMIT 50`,
    [empresaId],
  );
  const planos = all(`SELECT id, codigo, nome, descricao, preco_centavos, preco_normal_centavos, preco_promocional_centavos, preco_anual_centavos, periodicidade, limites, funcionalidades, periodo_teste_dias, max_farmacias, max_utilizadores, armazenamento_mb, campanha_inicio, campanha_fim, elegibilidade, campanha_activa FROM planos_subscricao WHERE activo = 1 ORDER BY preco_centavos ASC`);
  res.json({
    dados: {
      subscricao: sub ? { ...sub, limites: sub.limites ? safeJson(sub.limites) : null, funcionalidades: sub.funcionalidades ? safeJson(sub.funcionalidades) : null } : null,
      pagamentos,
      alertas,
      historico,
      planosDisponiveis: planos.map((p) => ({ ...p, limites: p.limites ? safeJson(p.limites) : null, funcionalidades: p.funcionalidades ? safeJson(p.funcionalidades) : null })),
    },
  });
}));

router.post("/subscricoes/pagamentos", exigirPermissao("configuracoes:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const valorCentavos = inteiro(req.body?.valorCentavos, "valorCentavos", { minimo: 0 });
  if (valorCentavos <= 0) throw erro400("O valor do pagamento deve ser superior a zero.");
  const metodo = String(req.body?.metodo ?? "referencia");
  if (![ "multicaixa_express", "referencia", "transferencia", "tpa", "outro" ].includes(metodo)) throw erro400("Método de pagamento inválido.");
  const idempotencia = req.body?.idempotenciaChave ? String(req.body.idempotenciaChave).slice(0, 120) : null;
  if (idempotencia && get(`SELECT id FROM pagamentos_subscricao WHERE idempotencia_chave = ?`, [idempotencia])) {
    return res.status(200).json({ dados: get(`SELECT * FROM pagamentos_subscricao WHERE idempotencia_chave = ?`, [idempotencia]), duplicado: true });
  }
  const sub = get(`SELECT id, plano_id FROM subscricoes WHERE empresa_id = ? ORDER BY criado_em DESC LIMIT 1`, [empresaId]);
  const id = novoId();
  run(
    `INSERT INTO pagamentos_subscricao
       (id, empresa_id, subscricao_id, plano_id, valor_centavos, metodo, estado, referencia,
        comprovativo_base64, comprovativo_nome, comprovativo_tipo, idempotencia_chave, origem, criado_por)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, empresaId, sub?.id ?? null, sub?.plano_id ?? req.body?.planoId ?? null, valorCentavos, metodo,
      "pendente", texto(req.body?.referencia, "referencia", { max: 200 }),
      req.body?.comprovativoBase64 ?? null, texto(req.body?.comprovativoNome, "comprovativoNome", { max: 200 }),
      texto(req.body?.comprovativoTipo, "comprovativoTipo", { max: 100 }), idempotencia, "manual", req.auth.utilizador.id],
  );
  // alerta de pagamento pendente
  run(`INSERT INTO alertas_subscricao (id, empresa_id, subscricao_id, tipo, titulo, mensagem) VALUES (?,?,?,?,?,?)`,
    [novoId(), empresaId, sub?.id ?? null, "pagamento_pendente", "Pagamento pendente", "Foi registado um pagamento pendente de validação."]);
  auditar(req, { acao: "subscricao.pagamento.criar", entidade: "pagamento_subscricao", entidadeId: id, detalhes: JSON.stringify({ metodo, valorCentavos }) });
  res.status(201).json({ dados: get(`SELECT * FROM pagamentos_subscricao WHERE id = ?`, [id]) });
}));

router.post("/subscricoes/pagamentos/:id/comprovativo", exigirPermissao("configuracoes:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const p = get(`SELECT * FROM pagamentos_subscricao WHERE id = ? AND empresa_id = ?`, [req.params.id, empresaId]);
  if (!p) throw erro404("Pagamento não encontrado.");
  const b64 = String(req.body?.comprovativoBase64 ?? "");
  if (!b64) throw erro400("Comprovativo em falta.");
  if (b64.length > 7_000_000) throw erro400("Comprovativo demasiado grande (máx. ~5 MB).");
  run(
    `UPDATE pagamentos_subscricao SET comprovativo_base64 = ?, comprovativo_nome = ?, comprovativo_tipo = ?, actualizado_em = ? WHERE id = ?`,
    [b64, texto(req.body?.nome, "nome", { max: 200 }), texto(req.body?.tipo, "tipo", { max: 100 }), agoraISO(), p.id],
  );
  res.json({ dados: { ok: true } });
}));

router.post("/subscricoes/cancelar", exigirPermissao("configuracoes:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const sub = get(`SELECT * FROM subscricoes WHERE empresa_id = ? ORDER BY criado_em DESC LIMIT 1`, [empresaId]);
  if (!sub) throw erro404("Sem subscrição activa.");
  const motivo = texto(req.body?.motivo, "motivo", { max: 500 });
  transacao(() => {
    run(`UPDATE subscricoes SET estado = 'cancelada', cancelado_em = ?, motivo_cancelamento = ?, actualizado_em = ? WHERE id = ?`,
      [agoraISO(), motivo, agoraISO(), sub.id]);
    run(`INSERT INTO historico_subscricao (id, subscricao_id, empresa_id, accao, estado_anterior, estado_novo, detalhes, utilizador_id) VALUES (?,?,?,?,?,?,?,?)`,
      [novoId(), sub.id, empresaId, "cancelada", sub.estado, "cancelada", motivo, req.auth.utilizador.id]);
    run(`INSERT INTO alertas_subscricao (id, empresa_id, subscricao_id, tipo, titulo, mensagem) VALUES (?,?,?,?,?,?)`,
      [novoId(), empresaId, sub.id, "plano_alterado", "Cancelamento solicitado", "Foi solicitado o cancelamento da assinatura."]);
  });
  auditar(req, { acao: "subscricao.cancelar", entidade: "subscricao", entidadeId: sub.id, detalhes: JSON.stringify({ motivo }) });
  res.json({ dados: { ok: true } });
}));

router.post("/subscricoes/solicitar-mudanca", exigirPermissao("configuracoes:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const planoId = texto(req.body?.planoId, "planoId", { obrigatorio: true });
  if (!get(`SELECT id FROM planos_subscricao WHERE id = ? AND activo = 1`, [planoId])) throw erro404("Plano não encontrado.");
  const sub = get(`SELECT * FROM subscricoes WHERE empresa_id = ? ORDER BY criado_em DESC LIMIT 1`, [empresaId]);
  const id = novoId();
  const hoje = new Date().toISOString().slice(0, 10);
  transacao(() => {
    if (sub && (sub.estado === "activa" || sub.estado === "ativo")) {
      run(`UPDATE subscricoes SET estado = 'substituida', actualizado_em = ? WHERE id = ?`, [agoraISO(), sub.id]);
    }
    run(
      `INSERT INTO subscricoes (id, empresa_id, plano_id, estado, inicio, renovacao_automatica, motivo, criado_em)
       VALUES (?,?,?,?,?,?,?,?)`,
      [id, empresaId, planoId, "pendente", hoje, 0, texto(req.body?.motivo, "motivo", { max: 500 }), agoraISO()],
    );
    run(`INSERT INTO historico_subscricao (id, subscricao_id, empresa_id, accao, estado_anterior, estado_novo, plano_anterior_id, plano_novo_id, detalhes, utilizador_id) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [novoId(), id, empresaId, "plano_alterado", sub?.estado ?? null, "pendente", sub?.plano_id ?? null, planoId, "Solicitação de mudança de plano", req.auth.utilizador.id]);
    run(`INSERT INTO alertas_subscricao (id, empresa_id, subscricao_id, tipo, titulo, mensagem) VALUES (?,?,?,?,?,?)`,
      [novoId(), empresaId, id, "plano_alterado", "Mudança de plano solicitada", "A sua solicitação de mudança de plano foi registada e aguarda validação."]);
  });
  auditar(req, { acao: "subscricao.mudanca.solicitar", entidade: "subscricao", entidadeId: id, detalhes: JSON.stringify({ planoId }) });
  res.status(201).json({ dados: get(`SELECT * FROM subscricoes WHERE id = ?`, [id]) });
}));

router.post("/subscricoes/renovar", exigirPermissao("configuracoes:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const sub = get(`SELECT * FROM subscricoes WHERE empresa_id = ? ORDER BY criado_em DESC LIMIT 1`, [empresaId]);
  const planoId = sub?.plano_id ?? texto(req.body?.planoId, "planoId");
  if (!planoId) throw erro400("Plano não indicado.");
  if (!get(`SELECT id FROM planos_subscricao WHERE id = ? AND activo = 1`, [planoId])) throw erro404("Plano não encontrado.");
  const plano = get(`SELECT preco_centavos FROM planos_subscricao WHERE id = ?`, [planoId]);
  const id = novoId();
  const hoje = new Date().toISOString().slice(0, 10);
  transacao(() => {
    const novaSub = novoId();
    run(
      `INSERT INTO subscricoes (id, empresa_id, plano_id, estado, inicio, renovacao_automatica, motivo, criado_em)
       VALUES (?,?,?,?,?,?,?,?)`,
      [novaSub, empresaId, planoId, "pendente", hoje, req.body?.renovacaoAutomatica ? 1 : (sub?.renovacao_automatica ?? 0), "Renovação solicitada", agoraISO()],
    );
    run(
      `INSERT INTO pagamentos_subscricao (id, empresa_id, subscricao_id, plano_id, valor_centavos, metodo, estado, origem, criado_por)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [id, empresaId, novaSub, planoId, plano.preco_centavos, "referencia", "pendente", "manual", req.auth.utilizador.id],
    );
    run(`INSERT INTO historico_subscricao (id, subscricao_id, empresa_id, accao, estado_anterior, estado_novo, plano_anterior_id, plano_novo_id, detalhes, utilizador_id) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [novoId(), novaSub, empresaId, "renovada", sub?.estado ?? null, "pendente", sub?.plano_id ?? null, planoId, "Renovação solicitada", req.auth.utilizador.id]);
    run(`INSERT INTO alertas_subscricao (id, empresa_id, subscricao_id, tipo, titulo, mensagem) VALUES (?,?,?,?,?,?)`,
      [novoId(), empresaId, novaSub, "renovacao_confirmada", "Renovação solicitada", "A renovação foi solicitada e aguarda confirmação de pagamento."]);
  });
  res.status(201).json({ dados: { pagamentoId: id } });
}));

router.post("/subscricoes/alertas/:id/ler", exigirPermissao("configuracoes:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  run(`UPDATE alertas_subscricao SET lido = 1 WHERE id = ? AND empresa_id = ?`, [req.params.id, empresaId]);
  res.json({ dados: { ok: true } });
}));

function safeJson(v) { try { return JSON.parse(v); } catch { return null; } }

export default router;
