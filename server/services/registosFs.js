import crypto from "node:crypto";
import { all, get, run, transacao, agoraISO, novoId } from "../db.js";
import { hashPalavraPasse, verificarPalavraPasse } from "../auth.js";
import { enviarEmail } from "./email.js";
import { auditar } from "./auditoria.js";
import { erro400, erro401, erro403, erro404, erro409 } from "../erros.js";

const PAPEIS_ATRIBUIVEIS = ["administrador_fs", "tecnico_fs"];
const ESTADOS = ["pendente_confirmacao_email", "email_confirmado", "aprovado", "rejeitado", "suspenso", "revogado"];

const TOKEN_EXPIRA_MS = 24 * 60 * 60 * 1000;
const REENVIO_MIN_INTERVALO_MS = 60 * 1000;
const REENVIO_MAX_TENTATIVAS = 5;

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function gerarToken() {
  return crypto.randomBytes(32).toString("hex");
}

function empresaPlataforma() {
  const empresa = get(`SELECT id, nome FROM empresas WHERE tipo = 'plataforma' AND ativo = 1 LIMIT 1`);
  if (!empresa) throw erro404("Organização da plataforma não encontrada.");
  return empresa;
}

export function criarPedidoRegistoFs({ nome, email: mail, palavraPasse, telefone, funcaoPretendida, justificacao }) {
  if (get(`SELECT id FROM utilizadores WHERE email = ?`, [mail])) {
    throw erro409("Já existe uma conta com este email.");
  }
  const existente = get(`SELECT id, estado FROM pedidos_registo_fs WHERE email = ? ORDER BY criado_em DESC LIMIT 1`, [mail]);
  if (existente && ["pendente_confirmacao_email", "email_confirmado"].includes(existente.estado)) {
    throw erro409("Já existe um pedido de registo pendente para este email.");
  }

  const empresa = empresaPlataforma();
  const utilizadorId = novoId();
  const pedidoId = novoId();
  const agora = agoraISO();
  const token = gerarToken();
  const tokenHash = hashToken(token);
  const expiraEm = new Date(Date.now() + TOKEN_EXPIRA_MS).toISOString();

  transacao(() => {
    run(`INSERT INTO utilizadores (id, nome, email, telefone, password_hash, ativo) VALUES (?,?,?,?,?,0)`, [
      utilizadorId, nome, mail, telefone ?? null, hashPalavraPasse(palavraPasse),
    ]);
    run(
      `INSERT INTO pedidos_registo_fs
        (id, nome, email, password_hash, telefone, funcao_pretendida, justificacao, estado,
         token_confirmacao_hash, token_expira_em, utilizador_id, empresa_id, criado_em, actualizado_em)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [pedidoId, nome, mail, hashPalavraPasse(palavraPasse), telefone ?? null, funcaoPretendida ?? null, justificacao ?? null,
       "pendente_confirmacao_email", tokenHash, expiraEm, utilizadorId, empresa.id, agora, agora],
    );
  });

  // Envio de email (nao simulado). Em desenvolvimento, devolve o token para permitir testes.
  const resultadoEmail = enviarEmail({
    para: mail,
    assunto: "Confirme o seu email — LUGAFARMA FS TRADING",
    texto: `Olá ${nome},\n\nPara confirmar o seu email e concluir o pedido de registo, utilize o seguinte código:\n\n${token}\n\nOu aceda a /confirmar-email?token=${token}\n\nEste código expira em 24 horas.\n\nFS TRADING — Soluções Inteligentes`,
    html: `<p>Olá ${nome},</p><p>Para confirmar o seu email, utilize o código:</p><p style="font-family:monospace;font-size:18px">${token}</p><p>Ou <a href="/confirmar-email?token=${token}">confirme aqui</a>.</p><p>Expira em 24 horas.</p>`,
  }).catch(() => ({ enviado: false, motivo: "erro_no_envio" }));

  const devolveToken = process.env.NODE_ENV !== "production";

  return {
    pedido: { id: pedidoId, email: mail, estado: "pendente_confirmacao_email", criado_em: agora },
    email: resultadoEmail,
    ...(devolveToken ? { token_confirmacao: token } : {}),
  };
}

export function confirmarEmailFs({ token }) {
  const hash = hashToken(token);
  const pedido = get(
    `SELECT * FROM pedidos_registo_fs WHERE token_confirmacao_hash = ? AND estado = 'pendente_confirmacao_email'`,
    [hash],
  );
  if (!pedido) throw erro400("Código de confirmação inválido ou já utilizado.");
  if (pedido.token_expira_em && new Date(pedido.token_expira_em) < new Date()) {
    throw erro400("O código de confirmação expirou. Peça um novo.");
  }
  const agora = agoraISO();
  run(
    `UPDATE pedidos_registo_fs SET estado = 'email_confirmado', email_confirmado_em = ?, token_confirmacao_hash = NULL, token_expira_em = NULL, actualizado_em = ? WHERE id = ?`,
    [agora, agora, pedido.id],
  );
  enviarEmail({
    para: pedido.email,
    assunto: "Pedido recebido — LUGAFARMA FS TRADING",
    texto: `Olá ${pedido.nome},\n\nO seu email foi confirmado. O seu pedido de registo aguarda agora aprovação pelo Super Administrador.\n\nReceberá uma notificação quando for aprovado.`,
  }).catch(() => {});
  return { id: pedido.id, email: pedido.email, estado: "email_confirmado" };
}

export function reenviarConfirmacaoFs({ email: mail }) {
  const pedido = get(
    `SELECT * FROM pedidos_registo_fs WHERE email = ? AND estado = 'pendente_confirmacao_email' ORDER BY criado_em DESC LIMIT 1`,
    [mail],
  );
  if (!pedido) throw erro404("Não existe pedido pendente de confirmação para este email.");

  const agora = Date.now();
  if (pedido.ultimo_reenvio_em) {
    const ultimo = new Date(pedido.ultimo_reenvio_em).getTime();
    if (agora - ultimo < REENVIO_MIN_INTERVALO_MS) {
      throw erro400("Aguarde antes de reenviar o código.");
    }
  }
  if (Number(pedido.tentativas_reenvio ?? 0) >= REENVIO_MAX_TENTATIVAS) {
    throw erro400("Número máximo de reenvios atingido. Contacte o administrador.");
  }

  const token = gerarToken();
  const tokenHash = hashToken(token);
  const expiraEm = new Date(Date.now() + TOKEN_EXPIRA_MS).toISOString();
  const agoraIso = agoraISO();
  run(
    `UPDATE pedidos_registo_fs SET token_confirmacao_hash = ?, token_expira_em = ?, tentativas_reenvio = tentativas_reenvio + 1, ultimo_reenvio_em = ?, actualizado_em = ? WHERE id = ?`,
    [tokenHash, expiraEm, agoraIso, agoraIso, pedido.id],
  );

  enviarEmail({
    para: mail,
    assunto: "Confirme o seu email — LUGAFARMA FS TRADING",
    texto: `O seu novo código de confirmação: ${token}\n\nExpira em 24 horas.`,
  }).catch(() => {});

  const devolveToken = process.env.NODE_ENV !== "production";
  return { id: pedido.id, email: mail, ...(devolveToken ? { token_confirmacao: token } : {}) };
}

export function listarPedidosFs() {
  return all(
    `SELECT id, nome, email, telefone, funcao_pretendida, justificacao, estado, email_confirmado_em,
            papel_atribuido, aprovado_por, aprovado_em, rejeitado_por, rejeitado_em, motivo_decisao,
            suspensao_por, suspenso_em, revogado_por, revogado_em, utilizador_id, criado_em, actualizado_em
       FROM pedidos_registo_fs ORDER BY criado_em DESC`,
  );
}

export function obterPedidoFs(pedidoId) {
  const p = get(`SELECT * FROM pedidos_registo_fs WHERE id = ?`, [pedidoId]);
  if (!p) throw erro404("Pedido não encontrado.");
  return p;
}

export function aprovarPedidoFs({ pedidoId, actorId, papel, permissoesExtra }) {
  if (!PAPEIS_ATRIBUIVEIS.includes(papel)) throw erro400("Perfil inválido.");
  const pedido = obterPedidoFs(pedidoId);
  if (pedido.estado !== "email_confirmado") throw erro400("O pedido tem de ter o email confirmado antes da aprovação.");
  const empresa = get(`SELECT id, nome FROM empresas WHERE id = ?`, [pedido.empresa_id]);
  if (!empresa) throw erro404("Empresa não encontrada.");

  const agora = agoraISO();
  const permissoesJson = permissoesExtra ? JSON.stringify(permissoesExtra) : "[]";

  transacao(() => {
    // activar utilizador
    run(`UPDATE utilizadores SET ativo = 1, nome = ?, telefone = ? WHERE id = ?`, [pedido.nome, pedido.telefone ?? null, pedido.utilizador_id]);
    // membro da empresa
    const membroExistente = get(`SELECT id FROM membros_empresa WHERE empresa_id = ? AND utilizador_id = ?`, [empresa.id, pedido.utilizador_id]);
    if (membroExistente) {
      run(`UPDATE membros_empresa SET papel = ?, ativo = 1, data_entrada = COALESCE(data_entrada, ?), origem = 'aprovacao_registo' WHERE id = ?`, [papel, agora, membroExistente.id]);
    } else {
      run(`INSERT INTO membros_empresa (id, empresa_id, utilizador_id, papel, ativo, data_entrada, origem) VALUES (?,?,?,?,1,?,'aprovacao_registo')`, [novoId(), empresa.id, pedido.utilizador_id, papel, agora]);
    }
    // administrador de plataforma
    const adminExistente = get(`SELECT utilizador_id FROM administradores_plataforma WHERE utilizador_id = ?`, [pedido.utilizador_id]);
    if (adminExistente) {
      run(`UPDATE administradores_plataforma SET empresa_id = ?, papel = ?, ativo = 1, actualizado_em = ? WHERE utilizador_id = ?`, [empresa.id, papel, agora, pedido.utilizador_id]);
    } else {
      run(`INSERT INTO administradores_plataforma (utilizador_id, empresa_id, papel, ativo, criado_em, actualizado_em) VALUES (?,?,?,?,?,?)`, [pedido.utilizador_id, empresa.id, papel, 1, agora, agora]);
    }
    // permissoes extra
    if (permissoesExtra) {
      run(`UPDATE membros_empresa SET permissoes_extra = ?, permissoes_justificacao = ? WHERE empresa_id = ? AND utilizador_id = ?`, [permissoesJson, "Atribuídas na aprovação do registo.", empresa.id, pedido.utilizador_id]);
    }
    run(
      `UPDATE pedidos_registo_fs SET estado = 'aprovado', papel_atribuido = ?, permissoes_extra = ?, aprovado_por = ?, aprovado_em = ?, actualizado_em = ? WHERE id = ?`,
      [papel, permissoesJson, actorId, agora, agora, pedido.id],
    );
  });

  enviarEmail({
    para: pedido.email,
    assunto: "Candidatura aprovada — LUGAFARMA FS TRADING",
    texto: `Olá ${pedido.nome},\n\nA sua candidatura foi aprovada. Já pode iniciar sessão no portal FS TRADING com o email e a palavra-passe definidos no registo.`,
  }).catch(() => {});

  return { id: pedido.id, estado: "aprovado", papel, utilizador_id: pedido.utilizador_id };
}

export function rejeitarPedidoFs({ pedidoId, actorId, motivo }) {
  const pedido = obterPedidoFs(pedidoId);
  if (!["pendente_confirmacao_email", "email_confirmado"].includes(pedido.estado)) {
    throw erro400("Apenas pedidos pendentes ou com email confirmado podem ser rejeitados.");
  }
  const agora = agoraISO();
  run(
    `UPDATE pedidos_registo_fs SET estado = 'rejeitado', rejeitado_por = ?, rejeitado_em = ?, motivo_decisao = ?, actualizado_em = ? WHERE id = ?`,
    [actorId, agora, motivo ?? null, agora, pedido.id],
  );
  // desactivar utilizador se existir
  if (pedido.utilizador_id) run(`UPDATE utilizadores SET ativo = 0 WHERE id = ?`, [pedido.utilizador_id]);
  enviarEmail({
    para: pedido.email,
    assunto: "Candidatura não aprovada — LUGAFARMA FS TRADING",
    texto: `Olá ${pedido.nome},\n\nA sua candidatura não foi aprovada.${motivo ? ` Motivo: ${motivo}` : ""}`,
  }).catch(() => {});
  return { id: pedido.id, estado: "rejeitado" };
}

export function suspenderMembroFs({ pedidoId, actorId, motivo }) {
  const pedido = obterPedidoFs(pedidoId);
  if (pedido.estado !== "aprovado") throw erro400("Apenas membros aprovados podem ser suspensos.");
  const agora = agoraISO();
  run(`UPDATE utilizadores SET ativo = 0 WHERE id = ?`, [pedido.utilizador_id]);
  run(`UPDATE membros_empresa SET ativo = 0 WHERE empresa_id = ? AND utilizador_id = ?`, [pedido.empresa_id, pedido.utilizador_id]);
  run(`UPDATE administradores_plataforma SET ativo = 0, actualizado_em = ? WHERE utilizador_id = ?`, [agora, pedido.utilizador_id]);
  run(
    `UPDATE pedidos_registo_fs SET estado = 'suspenso', suspensao_por = ?, suspenso_em = ?, motivo_decisao = ?, actualizado_em = ? WHERE id = ?`,
    [actorId, agora, motivo ?? null, agora, pedido.id],
  );
  enviarEmail({
    para: pedido.email,
    assunto: "Acesso suspenso — LUGAFARMA FS TRADING",
    texto: `Olá ${pedido.nome},\n\nO seu acesso foi suspenso.${motivo ? ` Motivo: ${motivo}` : ""}`,
  }).catch(() => {});
  return { id: pedido.id, estado: "suspenso" };
}

export function revogarMembroFs({ pedidoId, actorId, motivo }) {
  const pedido = obterPedidoFs(pedidoId);
  if (!["aprovado", "suspenso"].includes(pedido.estado)) throw erro400("Apenas membros aprovados ou suspensos podem ser revogados.");
  const agora = agoraISO();
  run(`UPDATE utilizadores SET ativo = 0, sessoes_revogadas_em = ? WHERE id = ?`, [agora, pedido.utilizador_id]);
  run(`UPDATE membros_empresa SET ativo = 0 WHERE empresa_id = ? AND utilizador_id = ?`, [pedido.empresa_id, pedido.utilizador_id]);
  run(`UPDATE administradores_plataforma SET ativo = 0, actualizado_em = ? WHERE utilizador_id = ?`, [agora, pedido.utilizador_id]);
  run(
    `UPDATE pedidos_registo_fs SET estado = 'revogado', revogado_por = ?, revogado_em = ?, motivo_decisao = ?, actualizado_em = ? WHERE id = ?`,
    [actorId, agora, motivo ?? null, agora, pedido.id],
  );
  enviarEmail({
    para: pedido.email,
    assunto: "Acesso revogado — LUGAFARMA FS TRADING",
    texto: `Olá ${pedido.nome},\n\nO seu acesso foi revogado.${motivo ? ` Motivo: ${motivo}` : ""}`,
  }).catch(() => {});
  return { id: pedido.id, estado: "revogado" };
}

export function atribuirPapelFs({ pedidoId, actorId, papel, permissoesExtra, motivo }) {
  if (!PAPEIS_ATRIBUIVEIS.includes(papel)) throw erro400("Perfil inválido.");
  const pedido = obterPedidoFs(pedidoId);
  if (pedido.estado !== "aprovado") throw erro400("Apenas membros aprovados podem ter o perfil alterado.");
  const agora = agoraISO();
  run(`UPDATE membros_empresa SET papel = ? WHERE empresa_id = ? AND utilizador_id = ?`, [papel, pedido.empresa_id, pedido.utilizador_id]);
  run(`UPDATE administradores_plataforma SET papel = ?, actualizado_em = ? WHERE utilizador_id = ?`, [papel, agora, pedido.utilizador_id]);
  if (permissoesExtra !== undefined) {
    run(`UPDATE membros_empresa SET permissoes_extra = ?, permissoes_justificacao = ? WHERE empresa_id = ? AND utilizador_id = ?`, [JSON.stringify(permissoesExtra), motivo ?? "Alteração de permissões.", pedido.empresa_id, pedido.utilizador_id]);
  }
  run(`UPDATE pedidos_registo_fs SET papel_atribuido = ?, permissoes_extra = ?, actualizado_em = ? WHERE id = ?`, [papel, permissoesExtra ? JSON.stringify(permissoesExtra) : pedido.permissoes_extra, agora, pedido.id]);
  enviarEmail({
    para: pedido.email,
    assunto: "Permissões actualizadas — LUGAFARMA FS TRADING",
    texto: `Olá ${pedido.nome},\n\nO seu perfil/permissões foram actualizados. Novo perfil: ${papel}.`,
  }).catch(() => {});
  return { id: pedido.id, estado: pedido.estado, papel };
}

export { PAPEIS_ATRIBUIVEIS as PAPEIS_REGISTO_FS };
