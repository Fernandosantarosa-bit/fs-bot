-- LUGAFARMA — Integracao com a facturacao electronica AGT.
-- Fila de transmissao, submissoes e respostas da AGT.
-- Comunicacao real apenas activa com credenciais validas (AGT_ATIVO=true).

CREATE TABLE IF NOT EXISTS agt_transmissoes (
  id                    TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id            TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  documento_id          TEXT NOT NULL REFERENCES documentos_fiscais(id) ON DELETE CASCADE,
  submission_uuid       TEXT NOT NULL UNIQUE,
  request_id            TEXT,
  ambiente              TEXT NOT NULL DEFAULT 'homologacao',   -- homologacao | producao
  estado                TEXT NOT NULL DEFAULT 'pendente',      -- pendente, submetido, em_processamento, validado, rejeitado, erro, cancelado
  tentativas            INTEGER NOT NULL DEFAULT 0,
  ultima_tentativa_em   TEXT,
  proxima_tentativa_em  TEXT,
  erro_codigo           TEXT,
  erro_mensagem         TEXT,
  resposta_json         TEXT,
  documento_status_agt  TEXT,                                 -- V (valido) | I (invalido)
  erros_validacao       TEXT,                                 -- JSON array de erros da AGT
  criado_em             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em        TEXT
);
CREATE INDEX IF NOT EXISTS idx_agt_trans_empresa ON agt_transmissoes (empresa_id, estado);
CREATE INDEX IF NOT EXISTS idx_agt_trans_doc ON agt_transmissoes (documento_id);
CREATE INDEX IF NOT EXISTS idx_agt_trans_sub ON agt_transmissoes (submission_uuid);

/* Historico imutavel de tentativas de transmissao. */
CREATE TABLE IF NOT EXISTS agt_transmissoes_eventos (
  id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  transmissao_id  TEXT NOT NULL REFERENCES agt_transmissoes(id) ON DELETE CASCADE,
  empresa_id      TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  acao            TEXT NOT NULL,        -- enfileirar, submeter, consultar, rejeitar, validar, erro, repetir
  estado_anterior TEXT,
  estado_novo     TEXT NOT NULL,
  detalhe         TEXT,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
