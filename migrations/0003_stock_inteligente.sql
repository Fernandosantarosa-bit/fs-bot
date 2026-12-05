-- LUGAFARMA — Stock inteligente: armazéns, reservas, transferências e inventário.
--
-- A aplicação garante estas colunas e tabelas automaticamente em server/db.js
-- antes de aceitar pedidos. Este ficheiro documenta a migração e destina-se a
-- aplicação manual única por um operador; não é idempotente (ALTER TABLE ADD
-- COLUMN não suporta IF NOT EXISTS em SQLite).
--
-- Ordem recomendada para aplicação manual por um operador:
--   1. Fazer backup (backups/farmgest.pre-stock-inteligente-AAAA-MM-DD.db).
--   2. Parar a API.
--   3. Aplicar este ficheiro apenas se as colunas ainda não existirem.
--   4. Arrancar a API (garante backfill de armazém/localização e índices).
--
-- Reversão: migrations/0003_stock_inteligente.down.sql (apenas após backup).

ALTER TABLE lotes ADD COLUMN data_entrada TEXT;
ALTER TABLE lotes ADD COLUMN fabricante TEXT;
ALTER TABLE lotes ADD COLUMN quantidade_recebida INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lotes ADD COLUMN armazem_id TEXT;
ALTER TABLE lotes ADD COLUMN local_stock_id TEXT;

ALTER TABLE locais_stock ADD COLUMN armazem_id TEXT;
ALTER TABLE locais_stock ADD COLUMN codigo TEXT;
ALTER TABLE locais_stock ADD COLUMN corredor TEXT;
ALTER TABLE locais_stock ADD COLUMN prateleira TEXT;
ALTER TABLE locais_stock ADD COLUMN posicao TEXT;
ALTER TABLE locais_stock ADD COLUMN responsavel_id TEXT;
ALTER TABLE locais_stock ADD COLUMN actualizado_em TEXT;

ALTER TABLE movimentos_stock ADD COLUMN armazem_id TEXT;
ALTER TABLE movimentos_stock ADD COLUMN quantidade_antes INTEGER;
ALTER TABLE movimentos_stock ADD COLUMN quantidade_depois INTEGER;
ALTER TABLE movimentos_stock ADD COLUMN lote_estado TEXT;
ALTER TABLE movimentos_stock ADD COLUMN transferencia_id TEXT;
ALTER TABLE movimentos_stock ADD COLUMN inventario_id TEXT;
ALTER TABLE movimentos_stock ADD COLUMN idempotencia_chave TEXT;

ALTER TABLE fornecedores ADD COLUMN prazo_entrega_dias INTEGER NOT NULL DEFAULT 7;

CREATE TABLE IF NOT EXISTS armazens (
  id TEXT PRIMARY KEY,
  empresa_id TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id TEXT NOT NULL REFERENCES filiais(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  codigo TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'principal',
  endereco TEXT,
  responsavel_id TEXT REFERENCES utilizadores(id),
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em TEXT,
  UNIQUE (empresa_id, filial_id, codigo)
);

CREATE TABLE IF NOT EXISTS reservas_stock (
  id TEXT PRIMARY KEY,
  empresa_id TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id TEXT NOT NULL REFERENCES filiais(id) ON DELETE CASCADE,
  medicamento_id TEXT NOT NULL REFERENCES medicamentos(id),
  lote_id TEXT NOT NULL REFERENCES lotes(id),
  quantidade INTEGER NOT NULL CHECK (quantidade > 0),
  quantidade_consumida INTEGER NOT NULL DEFAULT 0,
  estado TEXT NOT NULL DEFAULT 'activa',
  expira_em TEXT NOT NULL,
  origem_tipo TEXT NOT NULL DEFAULT 'encomenda',
  origem_id TEXT,
  motivo TEXT,
  operacao_id TEXT,
  criado_por TEXT REFERENCES utilizadores(id),
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em TEXT,
  UNIQUE (empresa_id, operacao_id)
);

CREATE TABLE IF NOT EXISTS transferencias_stock (
  id TEXT PRIMARY KEY,
  empresa_id TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id TEXT NOT NULL REFERENCES filiais(id) ON DELETE CASCADE,
  numero TEXT NOT NULL,
  armazem_origem_id TEXT NOT NULL REFERENCES armazens(id),
  armazem_destino_id TEXT NOT NULL REFERENCES armazens(id),
  estado TEXT NOT NULL DEFAULT 'rascunho',
  responsavel_envio_id TEXT REFERENCES utilizadores(id),
  responsavel_recepcao_id TEXT REFERENCES utilizadores(id),
  expedida_em TEXT,
  recebida_em TEXT,
  cancelada_em TEXT,
  motivo_cancelamento TEXT,
  observacoes TEXT,
  operacao_id TEXT,
  criado_por TEXT REFERENCES utilizadores(id),
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em TEXT,
  UNIQUE (empresa_id, operacao_id)
);

CREATE TABLE IF NOT EXISTS transferencias_stock_itens (
  id TEXT PRIMARY KEY,
  transferencia_id TEXT NOT NULL REFERENCES transferencias_stock(id) ON DELETE CASCADE,
  medicamento_id TEXT NOT NULL REFERENCES medicamentos(id),
  lote_id TEXT NOT NULL REFERENCES lotes(id),
  quantidade INTEGER NOT NULL CHECK (quantidade > 0),
  quantidade_recebida INTEGER NOT NULL DEFAULT 0,
  custo_unitario_centavos INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS inventarios_stock (
  id TEXT PRIMARY KEY,
  empresa_id TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id TEXT NOT NULL REFERENCES filiais(id) ON DELETE CASCADE,
  armazem_id TEXT NOT NULL REFERENCES armazens(id),
  numero TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'aberto',
  responsavel_id TEXT REFERENCES utilizadores(id),
  observacoes TEXT,
  iniciado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  concluido_em TEXT,
  criado_por TEXT REFERENCES utilizadores(id),
  actualizado_em TEXT,
  UNIQUE (empresa_id, numero)
);

CREATE TABLE IF NOT EXISTS inventarios_stock_itens (
  id TEXT PRIMARY KEY,
  inventario_id TEXT NOT NULL REFERENCES inventarios_stock(id) ON DELETE CASCADE,
  medicamento_id TEXT NOT NULL REFERENCES medicamentos(id),
  lote_id TEXT NOT NULL REFERENCES lotes(id),
  local_stock_id TEXT REFERENCES locais_stock(id),
  quantidade_sistema INTEGER NOT NULL DEFAULT 0,
  quantidade_contada INTEGER,
  diferenca INTEGER,
  justificacao TEXT,
  ajustado INTEGER NOT NULL DEFAULT 0,
  contado_por TEXT REFERENCES utilizadores(id),
  contado_em TEXT
);

CREATE TABLE IF NOT EXISTS avaliacoes_devolucao (
  id TEXT PRIMARY KEY,
  empresa_id TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id TEXT NOT NULL REFERENCES filiais(id) ON DELETE CASCADE,
  venda_id TEXT REFERENCES vendas(id),
  devolucao_id TEXT REFERENCES devolucoes_venda(id),
  medicamento_id TEXT NOT NULL REFERENCES medicamentos(id),
  lote_id TEXT REFERENCES lotes(id),
  quantidade INTEGER NOT NULL CHECK (quantidade > 0),
  estado TEXT NOT NULL DEFAULT 'pendente',
  destino_estado TEXT,
  motivo TEXT,
  avaliado_por TEXT REFERENCES utilizadores(id),
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  avaliado_em TEXT
);
