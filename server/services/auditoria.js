import { run } from "../db.js";

/** Registo de auditoria imutavel (sem actualizacao nem remocao). */
export function auditar(req, { acao, entidade, entidadeId = null, detalhes = null, filialId = undefined }) {
  const auth = req?.auth;
  if (!auth) return;
  run(
    `INSERT INTO registos_auditoria
       (empresa_id, filial_id, utilizador_id, utilizador_nome, acao, entidade, entidade_id, detalhes, ip)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [
      auth.empresaId,
      filialId === undefined ? auth.filialId : filialId,
      auth.utilizador.id,
      auth.utilizador.nome,
      acao,
      entidade,
      entidadeId,
      detalhes ? JSON.stringify(detalhes) : null,
      auth.ip ?? null,
    ],
  );
}
