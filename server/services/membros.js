import crypto from "node:crypto";
import { agoraISO, all, get, novoId, run, transacao } from "../db.js";
import { PAPEIS_PLATAFORMA, verificarPalavraPasse } from "../auth.js";
import { erro400, erro401, erro403, erro404, erro409 } from "../erros.js";

/** Perfis que podem ser atribuídos através de convite. */
export const PAPEIS_CONVIDAVEIS = ["administrador_fs", "tecnico_fs"];

const DIAS_VALIDADE_CONVITE = 7;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const hashToken = (token) => crypto.createHash("sha256").update(String(token)).digest("hex");

/** Organização interna gestora da plataforma (FS TRADING). */
export function empresaPlataforma() {
  const empresa = get(
    `SELECT id, nome, email, ativo FROM empresas WHERE tipo = 'plataforma' ORDER BY criado_em LIMIT 1`,
  );
  if (!empresa) throw erro404("Organização FS TRADING não encontrada.");
  return empresa;
}

export function listarMembrosFs(empresaId) {
  return all(
    `SELECT m.id, m.utilizador_id, m.papel, m.ativo, m.data_entrada, m.origem,
            m.convidado_por, u.nome, u.email, u.ultimo_acesso_em,
            c.nome AS convidado_por_nome,
            a.ativo AS admin_ativo, a.mfa_habilitado
       FROM membros_empresa m
       JOIN utilizadores u ON u.id = m.utilizador_id
       LEFT JOIN utilizadores c ON c.id = m.convidado_por
       LEFT JOIN administradores_plataforma a
              ON a.utilizador_id = m.utilizador_id AND a.empresa_id = m.empresa_id
      WHERE m.empresa_id = ?
      ORDER BY CASE WHEN m.papel = 'superadministrador' THEN 0 ELSE 1 END, u.nome`,
    [empresaId],
  ).map((membro) => ({ ...membro, ativo: Number(membro.ativo) === 1 }));
}

export function listarConvitesFs(empresaId) {
  return all(
    `SELECT c.id, c.email, c.nome, c.papel, c.estado, c.criado_em, c.expira_em,
            c.aceite_em, c.revogado_em, u.nome AS criado_por_nome
       FROM convites_membros_plataforma c
       LEFT JOIN utilizadores u ON u.id = c.criado_por
      WHERE c.empresa_id = ?
      ORDER BY c.criado_em DESC`,
    [empresaId],
  );
}

/**
 * Cria um convite. O token é devolvido uma única vez ao superadministrador;
 * a base de dados guarda apenas o respectivo hash.
 */
export function criarConviteMembro({ empresaId, email, nome = null, papel, criadoPor }) {
  const mail = String(email ?? "").trim().toLowerCase();
  if (!EMAIL.test(mail)) throw erro400("Indique um email válido para o convite.");
  if (!PAPEIS_CONVIDAVEIS.includes(papel)) {
    throw erro400("Perfil de convite inválido. Use administrador_fs ou tecnico_fs.");
  }

  const existente = get(`SELECT id, ativo FROM utilizadores WHERE email = ?`, [mail]);
  if (existente) {
    const membro = get(`SELECT id FROM membros_empresa WHERE empresa_id = ? AND utilizador_id = ?`, [
      empresaId,
      existente.id,
    ]);
    if (membro) throw erro409("Este utilizador já pertence à FS TRADING.");
    if (get(`SELECT 1 AS x FROM administradores_plataforma WHERE utilizador_id = ?`, [existente.id])) {
      throw erro409("Esta conta já tem acesso de plataforma.");
    }
  }

  const agora = agoraISO();
  run(
    `UPDATE convites_membros_plataforma SET estado = 'expirado'
      WHERE empresa_id = ? AND email = ? AND estado = 'pendente' AND expira_em <= ?`,
    [empresaId, mail, agora],
  );
  const pendente = get(
    `SELECT id FROM convites_membros_plataforma
      WHERE empresa_id = ? AND email = ? AND estado = 'pendente'`,
    [empresaId, mail],
  );
  if (pendente) throw erro409("Já existe um convite pendente para este email.");

  const token = crypto.randomBytes(32).toString("hex");
  const id = novoId();
  const expiraEm = new Date(Date.now() + DIAS_VALIDADE_CONVITE * 24 * 60 * 60 * 1000).toISOString();
  run(
    `INSERT INTO convites_membros_plataforma
       (id, empresa_id, email, nome, papel, token_hash, estado, criado_por, criado_em, expira_em)
     VALUES (?,?,?,?,?,?, 'pendente', ?,?,?)`,
    [id, empresaId, mail, String(nome ?? "").trim() || null, papel, hashToken(token), criadoPor, agora, expiraEm],
  );

  return {
    token,
    caminho_aceitacao: `/convite?token=${token}`,
    convite: get(
      `SELECT id, email, nome, papel, estado, criado_em, expira_em
         FROM convites_membros_plataforma WHERE id = ?`,
      [id],
    ),
  };
}

/**
 * Aceita um convite. Exige posse do token, correspondência do email e a
 * palavra-passe da conta existente — o email sozinho nunca autoriza nada.
 */
export function aceitarConvite({ token, email, palavraPasse }) {
  const codigo = String(token ?? "").trim();
  if (!codigo) throw erro400("Indique o código do convite.");
  const mail = String(email ?? "").trim().toLowerCase();
  if (!EMAIL.test(mail)) throw erro400("Indique o email do convite.");

  const agora = agoraISO();
  const convite = get(
    `SELECT * FROM convites_membros_plataforma WHERE token_hash = ? AND estado = 'pendente'`,
    [hashToken(codigo)],
  );
  if (!convite || convite.email !== mail || convite.expira_em <= agora) {
    throw erro400("Convite inválido ou expirado.");
  }

  const empresa = get(`SELECT id, nome, ativo FROM empresas WHERE id = ? AND tipo = 'plataforma'`, [
    convite.empresa_id,
  ]);
  if (!empresa || Number(empresa.ativo) !== 1) throw erro400("A organização do convite não está activa.");

  const utilizador = get(
    `SELECT id, nome, email, password_hash, ativo FROM utilizadores WHERE email = ?`,
    [mail],
  );
  if (!utilizador || Number(utilizador.ativo) !== 1) throw erro401("Credenciais inválidas.");
  if (!verificarPalavraPasse(String(palavraPasse ?? ""), utilizador.password_hash)) {
    throw erro401("Credenciais inválidas.");
  }
  if (get(`SELECT 1 AS x FROM membros_empresa WHERE empresa_id = ? AND utilizador_id = ?`, [
    empresa.id,
    utilizador.id,
  ])) {
    throw erro409("Esta conta já pertence à FS TRADING.");
  }
  if (get(`SELECT 1 AS x FROM administradores_plataforma WHERE utilizador_id = ?`, [utilizador.id])) {
    throw erro409("Esta conta já tem acesso de plataforma.");
  }

  return transacao(() => {
    const momento = agoraISO();
    run(
      `INSERT INTO membros_empresa
         (id, empresa_id, utilizador_id, papel, ativo, data_entrada, convidado_por, origem, criado_em)
       VALUES (?,?,?,?,1,?,?, 'convite', ?)`,
      [novoId(), empresa.id, utilizador.id, convite.papel, momento, convite.criado_por, momento],
    );
    run(
      `INSERT INTO administradores_plataforma
         (utilizador_id, empresa_id, ativo, papel, mfa_habilitado, criado_em, criado_por)
       VALUES (?,?,1,?,0,?,?)`,
      [utilizador.id, empresa.id, convite.papel, momento, convite.criado_por],
    );
    run(
      `UPDATE convites_membros_plataforma
          SET estado = 'aceite', aceite_por = ?, aceite_em = ? WHERE id = ?`,
      [utilizador.id, momento, convite.id],
    );
    return {
      empresa: { id: empresa.id, nome: empresa.nome },
      papel: convite.papel,
      utilizador: { id: utilizador.id, nome: utilizador.nome, email: utilizador.email },
    };
  });
}

/** Altera papel ou estado de um membro. Nunca permite remover o último superadministrador. */
export function actualizarMembroFs({ empresaId, membroId, actorId, papel, ativo }) {
  const membro = get(
    `SELECT m.id, m.utilizador_id, m.papel, m.ativo, u.nome
       FROM membros_empresa m JOIN utilizadores u ON u.id = m.utilizador_id
      WHERE m.id = ? AND m.empresa_id = ?`,
    [membroId, empresaId],
  );
  if (!membro) throw erro404("Membro não encontrado.");
  if (membro.utilizador_id === actorId) throw erro400("Não pode alterar o seu próprio acesso.");
  if (papel !== undefined && !PAPEIS_PLATAFORMA.includes(papel)) throw erro400("Perfil inválido.");
  if (ativo !== undefined && typeof ativo !== "boolean") throw erro400("O campo ativo deve ser booleano.");

  const novoPapel = papel ?? membro.papel;
  const novoAtivo = ativo === undefined ? Number(membro.ativo) === 1 : ativo;

  if (membro.papel === "superadministrador" && (!novoAtivo || novoPapel !== "superadministrador")) {
    const restantes = get(
      `SELECT COUNT(*) AS n FROM membros_empresa
        WHERE empresa_id = ? AND papel = 'superadministrador' AND ativo = 1 AND id <> ?`,
      [empresaId, membro.id],
    ).n;
    if (Number(restantes) === 0) {
      throw erro409("A FS TRADING deve manter pelo menos um superadministrador activo.");
    }
  }
  if (novoAtivo && !get(`SELECT 1 AS x FROM administradores_plataforma WHERE utilizador_id = ?`, [membro.utilizador_id])) {
    throw erro403("Membro sem provisionamento de plataforma. Utilize um convite.");
  }

  return transacao(() => {
    const momento = agoraISO();
    run(`UPDATE membros_empresa SET papel = ?, ativo = ? WHERE id = ?`, [
      novoPapel,
      novoAtivo ? 1 : 0,
      membro.id,
    ]);
    run(
      `UPDATE administradores_plataforma
          SET papel = ?, ativo = ?, actualizado_em = ?
        WHERE utilizador_id = ? AND empresa_id = ?`,
      [novoPapel, novoAtivo ? 1 : 0, momento, membro.utilizador_id, empresaId],
    );
    if (!novoAtivo || papel !== undefined) {
      run(`UPDATE utilizadores SET sessoes_revogadas_em = ? WHERE id = ?`, [momento, membro.utilizador_id]);
    }
    return get(
      `SELECT m.id, m.utilizador_id, m.papel, m.ativo, m.data_entrada, m.origem,
              u.nome, u.email
         FROM membros_empresa m JOIN utilizadores u ON u.id = m.utilizador_id
        WHERE m.id = ?`,
      [membro.id],
    );
  });
}

export function revogarConvite({ empresaId, conviteId }) {
  const convite = get(
    `SELECT id, estado FROM convites_membros_plataforma WHERE id = ? AND empresa_id = ?`,
    [conviteId, empresaId],
  );
  if (!convite) throw erro404("Convite não encontrado.");
  if (convite.estado !== "pendente") throw erro409("Apenas convites pendentes podem ser revogados.");
  run(
    `UPDATE convites_membros_plataforma SET estado = 'revogado', revogado_em = ? WHERE id = ?`,
    [agoraISO(), convite.id],
  );
  return { ok: true };
}
