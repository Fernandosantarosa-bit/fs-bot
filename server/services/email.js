/**
 * Abstraccao de envio de e-mail agnostica de provedor.
 *
 * Por defeito utiliza o provedor "noop" (sem operacao): nao envia nada e
 * nao simula entrega. Para activar um provedor real, configure-o através de
 * configurarProvedorEmail(...) (ex.: SMTP, SendGrid, Resend) ou por variavel
 * de ambiente no arranque da aplicacao.
 *
 * Este modulo NAO inventa sucesso: o resultado indica sempre se houve entrega
 * efectiva ou o motivo pelo qual nao ocorreu.
 */

import nodemailer from "nodemailer";

let provedorActual = null;

function parseFrom(valor) {
  const v = String(valor || "").trim();
  if (!v) return null;
  const m = v.match(/^(.*)<([^>]+)>$/);
  if (m) return { nome: m[1].trim(), email: m[2].trim() };
  return { nome: "", email: v };
}

function provedorResend(apiKey, from) {
  return {
    nome: "resend",
    async enviar({ para, assunto, texto, html }) {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: para, subject: assunto, text: texto, html }),
      });
      const dados = await r.json().catch(() => ({}));
      if (!r.ok) return { enviado: false, motivo: dados?.message || `http_${r.status}` };
      return { enviado: true, id: dados?.id };
    },
  };
}

function provedorBrevo(apiKey, from) {
  const parsed = parseFrom(from);
  return {
    nome: "brevo",
    async enviar({ para, assunto, texto, html }) {
      const r = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          sender: { email: parsed?.email || from, name: parsed?.nome || undefined },
          to: para.map((e) => ({ email: e })),
          subject: assunto,
          textContent: texto,
          htmlContent: html,
        }),
      });
      const dados = await r.json().catch(() => ({}));
      if (!r.ok) return { enviado: false, motivo: dados?.message || `http_${r.status}` };
      return { enviado: true, id: dados?.messageId };
    },
  };
}

function provedorSmtp(config) {
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.user ? { user: config.user, pass: config.pass } : undefined,
  });
  return {
    nome: "smtp",
    async enviar({ para, assunto, texto, html, de }) {
      const info = await transporter.sendMail({
        from: de || config.from,
        to: para.join(", "),
        subject: assunto,
        text: texto,
        html,
      });
      return { enviado: true, id: info?.messageId };
    },
  };
}

export function configurarProvedorEmailPorAmbiente() {
  const provider = String(process.env.MAIL_PROVIDER || "").toLowerCase().trim();
  const apiKey = process.env.MAIL_API_KEY;
  const from = process.env.EMAIL_FROM || process.env.MAIL_FROM;
  if (provider === "resend" && apiKey) {
    configurarProvedorEmail(provedorResend(apiKey, from));
    return obterProvedorEmail();
  }
  if (provider === "brevo" && apiKey) {
    configurarProvedorEmail(provedorBrevo(apiKey, from));
    return obterProvedorEmail();
  }
  if (provider === "smtp" && process.env.SMTP_HOST) {
    configurarProvedorEmail(provedorSmtp({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: String(process.env.SMTP_SECURE || "").toLowerCase() === "true" || Number(process.env.SMTP_PORT) === 465,
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
      from,
    }));
    return obterProvedorEmail();
  }
  return obterProvedorEmail(); // noop por defeito
}

const PROVEDOR_NOOP = {
  nome: "noop",
  async enviar({ para, assunto }) {
    // Nao envia nem simula entrega. Apenas regista a intencao de forma neutra.
    return { enviado: false, motivo: "provedor_de_email_nao_configurado" };
  },
};

export function obterProvedorEmail() {
  return provedorActual || PROVEDOR_NOOP;
}

export function configurarProvedorEmail(provedor) {
  if (!provedor || typeof provedor.enviar !== "function") {
    throw new Error("Provedor de e-mail invalido: deve expor enviar().");
  }
  provedorActual = provedor;
  return provedorActual;
}

export function reporProvedorEmail() {
  provedorActual = null;
}

/**
 * Envia (ou tenta enviar) um e-mail.
 * @param {object} params
 * @param {string|string[]} params.para - destinatario(s)
 * @param {string} params.assunto
 * @param {string} [params.texto] - corpo em texto simples
 * @param {string} [params.html] - corpo em HTML
 * @param {string} [params.de] - remetente (opcional; o provedor pode ter default)
 * @returns {Promise<{enviado:boolean, motivo?:string, id?:string}>}
 */
export async function enviarEmail({ para, assunto, texto, html, de } = {}) {
  const destinatarios = Array.isArray(para) ? para : [para];
  const limpos = destinatarios.filter(Boolean).map((x) => String(x).trim()).filter(Boolean);
  if (limpos.length === 0) {
    return { enviado: false, motivo: "sem_destinatario" };
  }
  if (!assunto) {
    return { enviado: false, motivo: "sem_assunto" };
  }
  const provedor = obterProvedorEmail();
  try {
    const resultado = await provedor.enviar({ para: limpos, assunto: String(assunto), texto, html, de });
    if (!resultado || typeof resultado.enviado !== "boolean") {
      return { enviado: false, motivo: "resposta_invalida_do_provedor" };
    }
    return resultado;
  } catch (erro) {
    return { enviado: false, motivo: "erro_no_provedor", erro: String(erro?.message || erro) };
  }
}

export const PROVEDOR_EMAIL_NOOP = PROVEDOR_NOOP;
