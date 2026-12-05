-- ============================================================
-- Etapa 2: Registo self-service de membros FS TRADING
-- Confirmação de email + aprovação manual pelo Super Administrador.
-- ============================================================

CREATE TABLE IF NOT EXISTS pedidos_registo_fs (
  id                   TEXT PRIMARY KEY,
  nome                 TEXT NOT NULL,
  email                TEXT NOT NULL,
  password_hash        TEXT NOT NULL,
  telefone             TEXT,
  funcao_pretendida    TEXT,
  justificacao         TEXT,
  estado               TEXT NOT NULL DEFAULT 'pendente_confirmacao_email',
  email_confirmado_em  TEXT,
  token_confirmacao_hash TEXT,
  token_expira_em      TEXT,
  tentativas_reenvio   INTEGER NOT NULL DEFAULT 0,
  ultimo_reenvio_em    TEXT,
  papel_atribuido      TEXT,
  permissoes_extra     TEXT,
  aprovado_por         TEXT,
  aprovado_em          TEXT,
  rejeitado_por        TEXT,
  rejeitado_em         TEXT,
  motivo_decisao       TEXT,
  suspensao_por        TEXT,
  suspenso_em          TEXT,
  revogado_por         TEXT,
  revogado_em          TEXT,
  utilizador_id        TEXT,
  empresa_id           TEXT,
  criado_em            TEXT NOT NULL,
  actualizado_em       TEXT NOT NULL,
  CHECK (estado IN ('pendente_confirmacao_email','email_confirmado','aprovado','rejeitado','suspenso','revogado'))
);

CREATE INDEX IF NOT EXISTS idx_pedidos_registo_fs_email ON pedidos_registo_fs(email);
CREATE INDEX IF NOT EXISTS idx_pedidos_registo_fs_estado ON pedidos_registo_fs(estado);
CREATE INDEX IF NOT EXISTS idx_pedidos_registo_fs_token ON pedidos_registo_fs(token_confirmacao_hash);
