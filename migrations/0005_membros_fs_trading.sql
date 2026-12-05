-- ETAPA 1 — Organização interna FS TRADING
-- Migração incremental e reversível. Não elimina nem reescreve dados existentes.

ALTER TABLE membros_empresa ADD COLUMN data_entrada TEXT;
ALTER TABLE membros_empresa ADD COLUMN convidado_por TEXT REFERENCES utilizadores(id);
ALTER TABLE membros_empresa ADD COLUMN origem TEXT NOT NULL DEFAULT 'provisionamento';

ALTER TABLE administradores_plataforma ADD COLUMN papel TEXT NOT NULL DEFAULT 'superadministrador';

CREATE TABLE IF NOT EXISTS convites_membros_plataforma (
  id                TEXT PRIMARY KEY,
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  email             TEXT NOT NULL,
  nome              TEXT,
  papel             TEXT NOT NULL,
  token_hash        TEXT NOT NULL UNIQUE,
  estado            TEXT NOT NULL DEFAULT 'pendente', -- pendente | aceite | revogado | expirado
  criado_por        TEXT NOT NULL REFERENCES utilizadores(id),
  criado_em         TEXT NOT NULL,
  expira_em         TEXT NOT NULL,
  aceite_por        TEXT REFERENCES utilizadores(id),
  aceite_em         TEXT,
  revogado_em       TEXT
);

CREATE INDEX IF NOT EXISTS idx_convites_plataforma_estado
  ON convites_membros_plataforma (empresa_id, estado, expira_em);

-- Preenche a data de entrada dos membros já existentes sem alterar o vínculo.
UPDATE membros_empresa SET data_entrada = criado_em WHERE data_entrada IS NULL;
UPDATE membros_empresa SET origem = 'provisionamento' WHERE origem IS NULL;
