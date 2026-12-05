-- LUGAFARMA — RBAC granular, permissões individuais e revogação de sessões.
--
-- A aplicação garante estas colunas em server/db.js para bases existentes.
-- Este ficheiro documenta a migração controlada e pode ser aplicado por um
-- operador antes de arrancar uma nova versão.

ALTER TABLE utilizadores ADD COLUMN sessoes_revogadas_em TEXT;

ALTER TABLE membros_empresa ADD COLUMN permissoes_extra TEXT NOT NULL DEFAULT '[]';
ALTER TABLE membros_empresa ADD COLUMN permissoes_justificacao TEXT;

ALTER TABLE registos_auditoria ADD COLUMN papel TEXT;
ALTER TABLE registos_auditoria ADD COLUMN permissao TEXT;
ALTER TABLE registos_auditoria ADD COLUMN resultado TEXT;

CREATE INDEX IF NOT EXISTS idx_auditoria_utilizador
  ON registos_auditoria (empresa_id, utilizador_id, criado_em);

CREATE INDEX IF NOT EXISTS idx_auditoria_resultado
  ON registos_auditoria (empresa_id, resultado, criado_em);

-- A tabela de auditoria é apenas de inserção. Nem a aplicação nem SQL directo
-- devem conseguir reescrever ou apagar um registo operacional.
CREATE TRIGGER IF NOT EXISTS proteger_auditoria_update
BEFORE UPDATE ON registos_auditoria
BEGIN
  SELECT RAISE(ABORT, 'registos_auditoria sao imutaveis');
END;

CREATE TRIGGER IF NOT EXISTS proteger_auditoria_delete
BEFORE DELETE ON registos_auditoria
BEGIN
  SELECT RAISE(ABORT, 'registos_auditoria sao imutaveis');
END;
