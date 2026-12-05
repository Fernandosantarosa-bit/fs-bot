import crypto from "node:crypto";
import { Router } from "express";
import { all, get, run, transacao, novoId, agoraISO } from "../db.js";
import { activarSubscricao } from "../services/subscricoes.js";

const router = Router();

router.post("/pagamentos/:provedor", (req, res) => {
  const provedor = String(req.params.provedor || "").toLowerCase();
  const segredo = process.env[`FARMGEST_WEBHOOK_SECRET_${provedor.toUpperCase()}`] || process.env.FARMGEST_WEBHOOK_SECRET;
  const assinatura = String(req.headers["x-signature"] || req.headers["x-webhook-signature"] || "").trim();
  const corpoRaw = JSON.stringify(req.body ?? {});
  const emProducao = process.env.NODE_ENV === "production";
  if (!segredo) {
    if (emProducao) {
      return res.status(503).json({ erro: "Webhook não configurado: segredo em falta." });
    }
    // Em desenvolvimento/teste sem segredo configurado, o webhook aceita pedidos sem assinatura.
  } else {
    const esperado = crypto.createHmac("sha256", segredo).update(corpoRaw).digest("hex");
    let valido = false;
    try {
      const bufAssinatura = Buffer.from(assinatura, "hex");
      const bufEsperado = Buffer.from(esperado, "hex");
      valido = assinatura.length === esperado.length && bufAssinatura.length === bufEsperado.length &&
        crypto.timingSafeEqual(bufAssinatura, bufEsperado);
    } catch {
      valido = false;
    }
    if (!assinatura || !valido) {
      return res.status(401).json({ erro: "Assinatura inválida." });
    }
  }
  const eventoId = String(req.body?.eventoId || req.body?.id || req.body?.event_id || "").trim();
  if (!eventoId) return res.status(400).json({ erro: "eventoId em falta." });
  // idempotência
  const existente = get(`SELECT * FROM eventos_webhook_pagamento WHERE provedor = ? AND evento_id = ?`, [provedor, eventoId]);
  if (existente) {
    run(`UPDATE eventos_webhook_pagamento SET estado = 'duplicado', processado_em = ? WHERE id = ?`, [agoraISO(), existente.id]);
    return res.status(200).json({ estado: "duplicado" });
  }
  const eventoDbId = novoId();
  run(
    `INSERT INTO eventos_webhook_pagamento (id, provedor, evento_id, assinatura, payload, estado) VALUES (?,?,?,?,?,?)`,
    [eventoDbId, provedor, eventoId, assinatura || null, corpoRaw, "recebido"],
  );
  try {
    const tipo = String(req.body?.tipo || req.body?.event || "");
    const pagamentoId = req.body?.pagamentoId || req.body?.payment_id;
    const empresaId = req.body?.empresaId || req.body?.empresa_id;
    const planoId = req.body?.planoId || req.body?.plano_id;
    const valorCentavos = Number(req.body?.valorCentavos || req.body?.amount || 0);
    if (tipo.toLowerCase().includes("pagamento") || tipo.toLowerCase().includes("payment")) {
      let pgId = pagamentoId;
      if (!pgId && empresaId) {
        // criar pagamento confirmado
        pgId = novoId();
        run(
          `INSERT INTO pagamentos_subscricao (id, empresa_id, plano_id, valor_centavos, metodo, estado, referencia, origem, idempotencia_chave)
           VALUES (?,?,?,?,?,?,?,?,?)`,
          [pgId, empresaId, planoId ?? null, valorCentavos, "outro", "pendente", eventoId, "webhook", `wh:${provedor}:${eventoId}`],
        );
      }
      if (pgId && empresaId && planoId) {
        activarSubscricao({ empresaId, planoId, pagamentoId: pgId, motivo: `Webhook ${provedor}: ${eventoId}` });
      }
      run(`UPDATE eventos_webhook_pagamento SET estado = 'processado', resultado = ?, pagamento_id = ?, processado_em = ? WHERE id = ?`,
        [JSON.stringify({ tipo, pgId }), pgId ?? null, agoraISO(), eventoDbId]);
    } else {
      run(`UPDATE eventos_webhook_pagamento SET estado = 'processado', resultado = ?, processado_em = ? WHERE id = ?`,
        [JSON.stringify({ tipo: "ignorado" }), agoraISO(), eventoDbId]);
    }
    res.status(200).json({ estado: "processado" });
  } catch (e) {
    run(`UPDATE eventos_webhook_pagamento SET estado = 'rejeitado', resultado = ?, processado_em = ? WHERE id = ?`,
      [String(e?.message ?? e), agoraISO(), eventoDbId]);
    res.status(500).json({ erro: "Falha ao processar webhook." });
  }
});

export default router;
