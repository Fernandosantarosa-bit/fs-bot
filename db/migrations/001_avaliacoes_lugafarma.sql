-- Avaliacoes do LUGAFARMA (NPS e satisfacao) em Prisma Postgres.
-- Aplicada por scripts/db-migrate.mjs, por ordem de nome.
CREATE TABLE IF NOT EXISTS avaliacoes_lugafarma (
  id TEXT PRIMARY KEY,
  empresa_id TEXT NOT NULL,
  filial_id TEXT,
  utilizador_id TEXT NOT NULL,
  papel TEXT,
  versao_sistema TEXT,
  facilidade_uso SMALLINT,
  organizacao_menus SMALLINT,
  velocidade_carregamento SMALLINT,
  estabilidade SMALLINT,
  qualidade_pos SMALLINT,
  qualidade_stock SMALLINT,
  qualidade_faturacao SMALLINT,
  organizacao_relatorios SMALLINT,
  seguranca_permissoes SMALLINT,
  satisfacao_geral SMALLINT,
  funcionalidade_favorita TEXT,
  funcionalidade_melhorar TEXT,
  modulo_dificuldade TEXT,
  erros_encontrados TEXT,
  corresponde_necessidades BOOLEAN,
  recomendaria BOOLEAN,
  nps_score SMALLINT,
  sugestoes TEXT,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_avaliacoes_lugafarma_empresa
  ON avaliacoes_lugafarma (empresa_id, criado_em);
