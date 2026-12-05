import { enviarEmail } from "./email.js";

/**
 * Notifica a abertura de um ticket. Nao bloqueia o fluxo principal.
 * @param {object} params
 * @param {string} params.para - e-mail do utilizador/farmacia
 * @param {string} params.numero - numero do ticket
 * @param {string} params.assunto
 * @returns {Promise<{enviado:boolean, motivo?:string}>}
 */
export async function notificarTicketCriado({ para, numero, assunto }) {
  return enviarEmail({
    para,
    assunto: `Pedido de assistência ${numero} recebido`,
    texto: `O seu pedido de assistência ${numero} ("${assunto}") foi registado. A equipa FS TRADING irá analisá-lo brevemente.\n\nEsta é uma notificação automática; o envio de e-mail pode não estar activo nesta instalação.`,
  });
}

/**
 * Notifica a resposta a um ticket.
 */
export async function notificarRespostaTicket({ para, numero, mensagem }) {
  return enviarEmail({
    para,
    assunto: `Resposta ao pedido ${numero}`,
    texto: `Foi adicionada uma resposta ao seu pedido ${numero}:\n\n${mensagem}\n\nEsta é uma notificação automática; o envio de e-mail pode não estar activo nesta instalação.`,
  });
}

export { enviarEmail };
