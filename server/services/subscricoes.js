import { all, get, run, transacao, novoId, agoraISO } from "../db.js";
import { auditar } from "./auditoria.js";

export function activarSubscricao({ empresaId, planoId, pagamentoId, utilizadorId, motivo }) {
  transacao(() => {
    const anterior = get(`SELECT id, estado, plano_id FROM subscricoes WHERE empresa_id = ? ORDER BY criado_em DESC LIMIT 1`, [empresaId]);
    if (anterior && (anterior.estado === "activa" || anterior.estado === "ativo")) {
      run(`UPDATE subscricoes SET estado = 'substituida', actualizado_em = ? WHERE id = ?`, [agoraISO(), anterior.id]);
    }
    const plano = get(`SELECT * FROM planos_subscricao WHERE id = ?`, [planoId]);
    const hoje = new Date().toISOString().slice(0, 10);
    // calcular fim com base na periodicidade
    let fim = null;
    if (plano) {
      const d = new Date();
      const meses = plano.periodicidade === "anual" ? 12 : plano.periodicidade === "semestral" ? 6 : plano.periodicidade === "trimestral" ? 3 : 1;
      d.setMonth(d.getMonth() + meses);
      fim = d.toISOString().slice(0, 10);
    }
    const id = novoId();
    run(
      `INSERT INTO subscricoes (id, empresa_id, plano_id, estado, inicio, fim, renovacao_automatica, motivo, criado_em, actualizado_em)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [id, empresaId, planoId, "activa", hoje, fim, 0, motivo ?? "Activada após pagamento confirmado", agoraISO(), agoraISO()],
    );
    if (pagamentoId) {
      run(`UPDATE pagamentos_subscricao SET estado = 'confirmado', validado_em = ?, actualizado_em = ? WHERE id = ?`, [agoraISO(), agoraISO(), pagamentoId]);
    }
    run(`INSERT INTO historico_subscricao (id, subscricao_id, empresa_id, accao, estado_anterior, estado_novo, plano_anterior_id, plano_novo_id, detalhes, utilizador_id) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [novoId(), id, empresaId, "activada", anterior?.estado ?? null, "activa", anterior?.plano_id ?? null, planoId, motivo ?? "Pagamento confirmado", utilizadorId ?? null]);
    run(`INSERT INTO alertas_subscricao (id, empresa_id, subscricao_id, tipo, titulo, mensagem) VALUES (?,?,?,?,?,?)`,
      [novoId(), empresaId, id, "pagamento_recebido", "Pagamento recebido", "O pagamento foi confirmado e a assinatura activada."]);
    return id;
  });
}

export function suspenderExpiradas() {
  const agora = new Date().toISOString().slice(0, 10);
  const expiradas = all(
    `SELECT id, empresa_id, tolerancia_dias, fim FROM subscricoes
      WHERE estado IN ('activa','ativo') AND fim IS NOT NULL AND date(fim) < date(?)`,
    [agora],
  );
  let suspensas = 0;
  for (const s of expiradas) {
    const fim = new Date(s.fim);
    const tolerancia = Number(s.tolerancia_dias ?? 7);
    const limite = new Date(fim.getTime() + tolerancia * 24 * 60 * 60 * 1000);
    if (new Date() > limite) {
      run(`UPDATE subscricoes SET estado = 'suspensa_pagamento', actualizado_em = ? WHERE id = ?`, [agoraISO(), s.id]);
      run(`INSERT INTO historico_subscricao (id, subscricao_id, empresa_id, accao, estado_anterior, estado_novo, detalhes) VALUES (?,?,?,?,?,?,?)`,
        [novoId(), s.id, s.empresa_id, "suspensa", "activa", "suspensa_pagamento", "Suspensão automática por expiração e tolerância esgotada"]);
      run(`INSERT INTO alertas_subscricao (id, empresa_id, subscricao_id, tipo, titulo, mensagem) VALUES (?,?,?,?,?,?)`,
        [novoId(), s.empresa_id, s.id, "suspensa", "Assinatura suspensa", "A assinatura foi suspensa por falta de pagamento."]);
      suspensas++;
    } else {
      // marcar expirada se passou fim mas dentro da tolerância
      run(`UPDATE subscricoes SET estado = 'expirada', actualizado_em = ? WHERE id = ? AND estado IN ('activa','ativo')`, [agoraISO(), s.id]);
    }
  }
  return { verificadas: expiradas.length, suspensas };
}
