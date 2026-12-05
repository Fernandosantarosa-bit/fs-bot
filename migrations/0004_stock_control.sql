-- LUGAFARMA — STOCK CONTROL: fiscalização, contagem cega e aprovações.
--
-- A aplicação garante automaticamente colunas e tabelas em server/db.js.
-- Este ficheiro documenta a migração para aplicação manual controlada.
-- Não é idempotente (ALTER TABLE ADD COLUMN não suporta IF NOT EXISTS em SQLite).
--
-- Ordem: backup -> parar API -> aplicar uma única vez -> arrancar API.
-- Reversão: migrations/0004_stock_control.down.sql (apenas após backup).

ALTER TABLE inventarios_stock ADD COLUMN tipo TEXT NOT NULL DEFAULT 'geral';
ALTER TABLE inventarios_stock ADD COLUMN filtros TEXT;
ALTER TABLE inventarios_stock ADD COLUMN contagem_cega INTEGER NOT NULL DEFAULT 0;
ALTER TABLE inventarios_stock ADD COLUMN aprovacao_id TEXT;
ALTER TABLE inventarios_stock ADD COLUMN aprovado_por TEXT;
ALTER TABLE inventarios_stock ADD COLUMN aprovado_em TEXT;

ALTER TABLE inventarios_stock_itens ADD COLUMN armazem_id TEXT;
ALTER TABLE inventarios_stock_itens ADD COLUMN codigo_barras TEXT;
ALTER TABLE inventarios_stock_itens ADD COLUMN quantidade_primeira_contagem INTEGER;
ALTER TABLE inventarios_stock_itens ADD COLUMN quantidade_segunda_contagem INTEGER;
ALTER TABLE inventarios_stock_itens ADD COLUMN segunda_contagem_por TEXT;
ALTER TABLE inventarios_stock_itens ADD COLUMN segunda_contagem_em TEXT;

CREATE TABLE IF NOT EXISTS stock_control_aprovacoes (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id         TEXT NOT NULL REFERENCES filiais(id) ON DELETE CASCADE,
  tipo              TEXT NOT NULL,
  referencia_tipo   TEXT NOT NULL,
  referencia_id     TEXT NOT NULL,
  resumo            TEXT NOT NULL,
  dados             TEXT,
  valor_centavos    INTEGER NOT NULL DEFAULT 0,
  estado            TEXT NOT NULL DEFAULT 'pendente',
  solicitado_por    TEXT REFERENCES utilizadores(id),
  solicitado_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  decidido_por      TEXT REFERENCES utilizadores(id),
  decidido_em       TEXT,
  decisao_motivo    TEXT
);
CREATE INDEX IF NOT EXISTS idx_stock_control_aprovacoes
  ON stock_control_aprovacoes (empresa_id, filial_id, estado, solicitado_em);

CREATE TABLE IF NOT EXISTS stock_control_alertas (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id         TEXT NOT NULL REFERENCES filiais(id) ON DELETE CASCADE,
  chave             TEXT NOT NULL,
  tipo              TEXT NOT NULL,
  severidade        TEXT NOT NULL DEFAULT 'media',
  titulo            TEXT NOT NULL,
  detalhe           TEXT,
  referencia_tipo   TEXT,
  referencia_id     TEXT,
  estado            TEXT NOT NULL DEFAULT 'novo',
  reconhecido_por   TEXT REFERENCES utilizadores(id),
  reconhecido_em    TEXT,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em    TEXT,
  UNIQUE (empresa_id, chave)
);
CREATE INDEX IF NOT EXISTS idx_stock_control_alertas
  ON stock_control_alertas (empresa_id, filial_id, estado, severidade);

CREATE TABLE IF NOT EXISTS stock_control_config (
  empresa_id        TEXT PRIMARY KEY REFERENCES empresas(id) ON DELETE CASCADE,
  limite_ajuste_unidades INTEGER NOT NULL DEFAULT 10,
  limite_ajuste_valor_centavos INTEGER NOT NULL DEFAULT 500000,
  limite_ajustes_dia INTEGER NOT NULL DEFAULT 5,
  validade_alerta_dias INTEGER NOT NULL DEFAULT 90,
  movimentos_anormais_dia INTEGER NOT NULL DEFAULT 80,
  actualizado_por   TEXT REFERENCES utilizadores(id),
  actualizado_em    TEXT
);
