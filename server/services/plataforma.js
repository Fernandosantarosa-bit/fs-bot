import { agoraISO, get, novoId, run, transacao } from "../db.js";
import { hashPalavraPasse } from "../auth.js";
import { erro400, erro409 } from "../erros.js";

const POLITICA = /^(?=.*[A-Za-z])(?=.*\d).{10,}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Provisiona o administrador principal da FS TRADING.
 *
 * Não existem valores por omissão para email, nome ou palavra-passe. O
 * chamador (CLI seguro) tem de os fornecer. Se o utilizador já existir mas não
 * for administrador de plataforma, a operação é recusada para não transformar
 * silenciosamente uma conta de farmácia numa conta global.
 */
export function provisionarAdministradorPlataforma({
  nome,
  email,
  palavraPasse,
  empresaNome = "FS TRADING — Soluções Inteligentes",
  substituirPalavraPasse = false,
} = {}) {
  const nomeLimpo = String(nome ?? "").trim();
  const emailLimpo = String(email ?? "").trim().toLowerCase();
  const palavra = String(palavraPasse ?? "");

  if (!nomeLimpo || nomeLimpo.length > 120) throw erro400("Indique um nome válido para o administrador.");
  if (!EMAIL.test(emailLimpo)) throw erro400("Indique um email válido para o administrador.");
  if (!POLITICA.test(palavra)) {
    throw erro400("A palavra-passe deve ter pelo menos 10 caracteres, incluindo letras e números.");
  }

  return transacao(() => {
    let empresa = get(`SELECT id, nome FROM empresas WHERE tipo = 'plataforma' ORDER BY criado_em LIMIT 1`);
    let empresaCriada = false;
    if (!empresa) {
      const empresaId = novoId();
      run(
        `INSERT INTO empresas (id, nome, tipo, email, moeda, fuso_horario)
         VALUES (?,?, 'plataforma', ?, 'AOA', 'Africa/Luanda')`,
        [empresaId, String(empresaNome).trim() || "FS TRADING — Soluções Inteligentes", emailLimpo],
      );
      empresa = { id: empresaId, nome: empresaNome };
      empresaCriada = true;
    }

    let utilizador = get(`SELECT id, nome, email FROM utilizadores WHERE email = ?`, [emailLimpo]);
    let utilizadorCriado = false;
    if (!utilizador) {
      const utilizadorId = novoId();
      run(
        `INSERT INTO utilizadores (id, nome, email, password_hash, ativo, email_confirmado)
         VALUES (?,?,?,?,1,1)`,
        [utilizadorId, nomeLimpo, emailLimpo, hashPalavraPasse(palavra)],
      );
      utilizador = { id: utilizadorId, nome: nomeLimpo, email: emailLimpo };
      utilizadorCriado = true;
    }

    const administrador = get(
      `SELECT utilizador_id, empresa_id, ativo FROM administradores_plataforma WHERE utilizador_id = ?`,
      [utilizador.id],
    );
    if (!administrador && !utilizadorCriado) {
      throw erro409("Este email já pertence a uma conta de farmácia. Use outro email para o administrador FS.");
    }

    if (administrador && substituirPalavraPasse) {
      run(`UPDATE utilizadores SET password_hash = ?, ativo = 1 WHERE id = ?`, [
        hashPalavraPasse(palavra), utilizador.id,
      ]);
    }

    const membro = get(
      `SELECT id FROM membros_empresa WHERE empresa_id = ? AND utilizador_id = ?`,
      [empresa.id, utilizador.id],
    );
    if (membro) {
      run(`UPDATE membros_empresa SET papel = 'superadministrador', ativo = 1 WHERE id = ?`, [membro.id]);
    } else {
      run(
        `INSERT INTO membros_empresa (id, empresa_id, utilizador_id, papel, ativo)
         VALUES (?,?,?, 'superadministrador', 1)`,
        [novoId(), empresa.id, utilizador.id],
      );
    }

    if (administrador) {
      run(
        `UPDATE administradores_plataforma
            SET empresa_id = ?, ativo = 1, actualizado_em = ?
          WHERE utilizador_id = ?`,
        [empresa.id, agoraISO(), utilizador.id],
      );
    } else {
      run(
        `INSERT INTO administradores_plataforma
           (utilizador_id, empresa_id, ativo, mfa_habilitado, criado_em)
         VALUES (?,?,1,0,?)`,
        [utilizador.id, empresa.id, agoraISO()],
      );
    }

    run(
      `INSERT INTO registos_auditoria
         (empresa_id, utilizador_id, utilizador_nome, acao, entidade, entidade_id, detalhes)
       VALUES (?,?,?, 'provisionar_administrador', 'administrador_plataforma', ?, ?)`,
      [
        empresa.id, utilizador.id, utilizador.nome,
        utilizador.id,
        JSON.stringify({ empresa_criada: empresaCriada, utilizador_criado: utilizadorCriado }),
      ],
    );

    return {
      utilizadorId: utilizador.id,
      empresaId: empresa.id,
      email: utilizador.email,
      empresaCriada,
      utilizadorCriado,
      existente: Boolean(administrador),
    };
  });
}
