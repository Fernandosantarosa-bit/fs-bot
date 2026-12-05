-- LUGAFARMA 1.0 — Esquema relacional (SQLite / compativel com PostgreSQL na maior parte)
-- Todas as entidades operacionais estao associadas a uma empresa e, quando aplicavel, a uma filial.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS empresas (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  nome              TEXT NOT NULL,
  nif               TEXT,
  endereco          TEXT,
  telefone          TEXT,
  email             TEXT,
  moeda             TEXT NOT NULL DEFAULT 'AOA',
  fuso_horario      TEXT NOT NULL DEFAULT 'Africa/Luanda',
  ativo             INTEGER NOT NULL DEFAULT 1,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS utilizadores (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  nome              TEXT NOT NULL,
  email             TEXT NOT NULL UNIQUE,
  telefone          TEXT,
  password_hash     TEXT NOT NULL,
  ativo             INTEGER NOT NULL DEFAULT 1,
  ultimo_acesso_em  TEXT,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Vinculo entre utilizador e empresa, com perfil de acesso.
-- papeis: superadministrador | proprietario | gerente | farmaceutico | operador_caixa | contabilista
CREATE TABLE IF NOT EXISTS membros_empresa (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  utilizador_id     TEXT NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
  papel             TEXT NOT NULL,
  ativo             INTEGER NOT NULL DEFAULT 1,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (empresa_id, utilizador_id)
);

-- Permissoes por filial (quando nao existe linha, o membro tem acesso a todas as filiais da empresa)
CREATE TABLE IF NOT EXISTS membros_filiais (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  membro_id         TEXT NOT NULL REFERENCES membros_empresa(id) ON DELETE CASCADE,
  filial_id         TEXT NOT NULL REFERENCES filiais(id) ON DELETE CASCADE,
  UNIQUE (membro_id, filial_id)
);

CREATE TABLE IF NOT EXISTS filiais (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nome              TEXT NOT NULL,
  codigo            TEXT NOT NULL,
  endereco          TEXT,
  telefone          TEXT,
  municipio         TEXT,
  provincia         TEXT,
  principal         INTEGER NOT NULL DEFAULT 0,
  ativo             INTEGER NOT NULL DEFAULT 1,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (empresa_id, codigo)
);

CREATE TABLE IF NOT EXISTS categorias (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nome              TEXT NOT NULL,
  descricao         TEXT,
  ativo             INTEGER NOT NULL DEFAULT 1,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (empresa_id, nome)
);

CREATE TABLE IF NOT EXISTS medicamentos (
  id                      TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id              TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  categoria_id            TEXT REFERENCES categorias(id) ON DELETE SET NULL,
  nome                    TEXT NOT NULL,
  dci                     TEXT,
  codigo_barras           TEXT,
  forma_farmaceutica      TEXT,
  dosagem                 TEXT,
  unidade                 TEXT NOT NULL DEFAULT 'unidade',
  preco_compra_centavos   INTEGER NOT NULL DEFAULT 0,
  preco_venda_centavos    INTEGER NOT NULL DEFAULT 0,
  iva_percentagem         REAL NOT NULL DEFAULT 14,
  stock_minimo            INTEGER NOT NULL DEFAULT 0,
  requer_receita          INTEGER NOT NULL DEFAULT 0,
  controlado              INTEGER NOT NULL DEFAULT 0,
  categoria_controlo      TEXT,
  ativo                   INTEGER NOT NULL DEFAULT 1,
  criado_em               TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (empresa_id, codigo_barras)
);
CREATE INDEX IF NOT EXISTS idx_medicamentos_empresa ON medicamentos (empresa_id, ativo);
CREATE INDEX IF NOT EXISTS idx_medicamentos_nome ON medicamentos (empresa_id, nome);

CREATE TABLE IF NOT EXISTS clientes (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  tipo              TEXT NOT NULL DEFAULT 'cliente', -- cliente | paciente
  nome              TEXT NOT NULL,
  nif               TEXT,
  telefone          TEXT,
  email             TEXT,
  endereco          TEXT,
  data_nascimento   TEXT,
  notas             TEXT,
  ativo             INTEGER NOT NULL DEFAULT 1,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_clientes_empresa ON clientes (empresa_id, ativo);

CREATE TABLE IF NOT EXISTS fornecedores (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nome              TEXT NOT NULL,
  nif               TEXT,
  telefone          TEXT,
  email             TEXT,
  endereco          TEXT,
  ativo             INTEGER NOT NULL DEFAULT 1,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS compras (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id         TEXT NOT NULL REFERENCES filiais(id),
  fornecedor_id     TEXT NOT NULL REFERENCES fornecedores(id),
  numero            TEXT NOT NULL,
  documento_fornecedor TEXT,
  estado            TEXT NOT NULL DEFAULT 'rascunho', -- rascunho | recebida | anulada
  total_centavos    INTEGER NOT NULL DEFAULT 0,
  observacoes       TEXT,
  utilizador_id     TEXT REFERENCES utilizadores(id),
  recebida_em       TEXT,
  anulada_em        TEXT,
  anulada_por       TEXT REFERENCES utilizadores(id),
  motivo_anulacao   TEXT,
  operacao_id       TEXT UNIQUE,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS lotes (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  medicamento_id    TEXT NOT NULL REFERENCES medicamentos(id) ON DELETE CASCADE,
  numero_lote       TEXT NOT NULL,
  data_validade     TEXT NOT NULL,           -- YYYY-MM-DD
  preco_compra_centavos INTEGER NOT NULL DEFAULT 0,
  bloqueado         INTEGER NOT NULL DEFAULT 0,
  motivo_bloqueio   TEXT,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (empresa_id, medicamento_id, numero_lote, data_validade)
);

CREATE TABLE IF NOT EXISTS locais_stock (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id         TEXT NOT NULL REFERENCES filiais(id) ON DELETE CASCADE,
  nome              TEXT NOT NULL,
  tipo              TEXT NOT NULL DEFAULT 'prateleira', -- prateleira | balcao | armazem | quarentena
  ativo             INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS itens_compra (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  compra_id         TEXT NOT NULL REFERENCES compras(id) ON DELETE CASCADE,
  medicamento_id    TEXT NOT NULL REFERENCES medicamentos(id),
  lote_id           TEXT REFERENCES lotes(id),
  numero_lote       TEXT,
  data_validade     TEXT,
  quantidade        INTEGER NOT NULL CHECK (quantidade > 0),
  preco_unitario_centavos INTEGER NOT NULL DEFAULT 0,
  total_centavos    INTEGER NOT NULL DEFAULT 0
);

-- Livro de movimentos: fonte unica de verdade do stock (por filial, medicamento e lote)
CREATE TABLE IF NOT EXISTS movimentos_stock (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id         TEXT NOT NULL REFERENCES filiais(id),
  medicamento_id    TEXT NOT NULL REFERENCES medicamentos(id),
  lote_id           TEXT NOT NULL REFERENCES lotes(id),
  local_stock_id    TEXT REFERENCES locais_stock(id),
  tipo              TEXT NOT NULL, -- entrada | saida | transferencia_saida | transferencia_entrada | ajuste | devolucao | perda
  quantidade        INTEGER NOT NULL, -- positivo = entrada, negativo = saida
  motivo            TEXT,
  referencia_tipo   TEXT,            -- compra | venda | transferencia | inventario | anulacao
  referencia_id     TEXT,
  utilizador_id     TEXT REFERENCES utilizadores(id),
  operacao_id       TEXT,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_mov_filial_med ON movimentos_stock (empresa_id, filial_id, medicamento_id);
CREATE INDEX IF NOT EXISTS idx_mov_lote ON movimentos_stock (lote_id);
CREATE INDEX IF NOT EXISTS idx_mov_criado ON movimentos_stock (empresa_id, criado_em);

CREATE TABLE IF NOT EXISTS caixas (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id         TEXT NOT NULL REFERENCES filiais(id),
  nome              TEXT NOT NULL,
  estado            TEXT NOT NULL DEFAULT 'fechada', -- aberta | fechada
  saldo_inicial_centavos INTEGER NOT NULL DEFAULT 0,
  saldo_final_centavos   INTEGER,
  aberta_por        TEXT REFERENCES utilizadores(id),
  aberta_em         TEXT,
  fechada_por       TEXT REFERENCES utilizadores(id),
  fechada_em        TEXT,
  observacoes       TEXT
);

CREATE TABLE IF NOT EXISTS vendas (
  id                      TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id              TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id               TEXT NOT NULL REFERENCES filiais(id),
  caixa_id                TEXT REFERENCES caixas(id),
  cliente_id              TEXT REFERENCES clientes(id),
  utilizador_id           TEXT REFERENCES utilizadores(id),
  numero                  TEXT NOT NULL,
  subtotal_centavos       INTEGER NOT NULL DEFAULT 0,
  desconto_centavos       INTEGER NOT NULL DEFAULT 0,
  total_centavos          INTEGER NOT NULL DEFAULT 0,
  iva_centavos            INTEGER NOT NULL DEFAULT 0,
  estado                  TEXT NOT NULL DEFAULT 'concluida', -- concluida | anulada
  origem                  TEXT NOT NULL DEFAULT 'online',    -- online | offline
  operacao_id             TEXT NOT NULL UNIQUE,              -- idempotencia (POS offline)
  criado_em               TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  sincronizada_em         TEXT,
  anulada_em              TEXT,
  anulada_por             TEXT REFERENCES utilizadores(id),
  motivo_anulacao         TEXT
);
CREATE INDEX IF NOT EXISTS idx_vendas_empresa_data ON vendas (empresa_id, criado_em);

CREATE TABLE IF NOT EXISTS itens_venda (
  id                      TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  venda_id                TEXT NOT NULL REFERENCES vendas(id) ON DELETE CASCADE,
  medicamento_id          TEXT NOT NULL REFERENCES medicamentos(id),
  lote_id                 TEXT REFERENCES lotes(id),
  descricao               TEXT NOT NULL,
  quantidade              INTEGER NOT NULL CHECK (quantidade > 0),
  preco_unitario_centavos INTEGER NOT NULL DEFAULT 0,
  desconto_centavos       INTEGER NOT NULL DEFAULT 0,
  total_centavos          INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS pagamentos (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  venda_id          TEXT NOT NULL REFERENCES vendas(id) ON DELETE CASCADE,
  metodo            TEXT NOT NULL, -- dinheiro | multicaixa | transferencia | cartao | credito
  valor_centavos    INTEGER NOT NULL,
  referencia        TEXT,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS dispositivos (
  id                    TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id            TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  utilizador_id         TEXT REFERENCES utilizadores(id),
  identificador         TEXT NOT NULL,
  nome                  TEXT,
  plataforma            TEXT,
  ultima_sincronizacao  TEXT,
  criado_em             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (empresa_id, identificador)
);

CREATE TABLE IF NOT EXISTS operacoes_sincronizacao (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  dispositivo_id    TEXT REFERENCES dispositivos(id),
  operacao_id       TEXT NOT NULL,
  tipo              TEXT NOT NULL, -- venda | compra | transferencia | ajuste
  estado            TEXT NOT NULL DEFAULT 'pendente', -- pendente | aplicada | conflito | rejeitada
  payload           TEXT,
  resultado         TEXT,
  erro              TEXT,
  tentativas        INTEGER NOT NULL DEFAULT 0,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  aplicado_em       TEXT,
  UNIQUE (empresa_id, operacao_id)
);

CREATE TABLE IF NOT EXISTS registos_auditoria (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id         TEXT REFERENCES filiais(id),
  utilizador_id     TEXT REFERENCES utilizadores(id),
  utilizador_nome   TEXT,
  acao              TEXT NOT NULL,     -- criar | actualizar | anular | vender | receber | login | ...
  entidade          TEXT NOT NULL,
  entidade_id       TEXT,
  detalhes          TEXT,
  ip                TEXT,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_auditoria_empresa ON registos_auditoria (empresa_id, criado_em);

-- Numeracao sequencial de documentos por empresa/filial/ano
CREATE TABLE IF NOT EXISTS sequencias (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id         TEXT,
  tipo              TEXT NOT NULL,
  ano               INTEGER NOT NULL,
  valor             INTEGER NOT NULL DEFAULT 0,
  UNIQUE (empresa_id, filial_id, tipo, ano)
);

-- Pedidos de recuperacao de palavra-passe (token de uso unico)
CREATE TABLE IF NOT EXISTS pedidos_recuperacao (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  utilizador_id     TEXT NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
  token_hash        TEXT NOT NULL,
  expira_em         TEXT NOT NULL,
  usado_em          TEXT,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- ---------------------------------------------------------------------------
-- Fase 1 (arquitectura SaaS): facturacao, receitas, controlados, seguradoras,
-- tesouraria, contabilidade e recursos humanos. Todas as tabelas sao
-- multi-empresa e, quando aplicavel, associadas a uma filial.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS seguradoras (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nome              TEXT NOT NULL,
  nif               TEXT,
  telefone          TEXT,
  email             TEXT,
  percentagem_padrao REAL NOT NULL DEFAULT 0,
  observacoes       TEXT,
  ativo             INTEGER NOT NULL DEFAULT 1,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS receitas (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id         TEXT REFERENCES filiais(id),
  cliente_id        TEXT REFERENCES clientes(id) ON DELETE SET NULL,
  seguradora_id     TEXT REFERENCES seguradoras(id) ON DELETE SET NULL,
  numero            TEXT NOT NULL,
  medico_nome       TEXT NOT NULL,
  medico_ordem      TEXT,
  data_emissao      TEXT NOT NULL,
  validade          TEXT,
  estado            TEXT NOT NULL DEFAULT 'activa', -- activa | dispensada | expirada | cancelada
  observacoes       TEXT,
  utilizador_id     TEXT REFERENCES utilizadores(id),
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_receitas_empresa ON receitas (empresa_id, criado_em);

CREATE TABLE IF NOT EXISTS despesas (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id         TEXT REFERENCES filiais(id),
  categoria         TEXT NOT NULL,
  descricao         TEXT NOT NULL,
  valor_centavos    INTEGER NOT NULL CHECK (valor_centavos >= 0),
  data_despesa      TEXT NOT NULL,
  metodo            TEXT NOT NULL DEFAULT 'dinheiro',
  referencia        TEXT,
  utilizador_id     TEXT REFERENCES utilizadores(id),
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_despesas_empresa ON despesas (empresa_id, data_despesa);

CREATE TABLE IF NOT EXISTS funcionarios (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id         TEXT REFERENCES filiais(id),
  nome              TEXT NOT NULL,
  funcao            TEXT NOT NULL,
  nif               TEXT,
  telefone          TEXT,
  email             TEXT,
  admissao          TEXT,
  salario_centavos  INTEGER NOT NULL DEFAULT 0,
  ativo             INTEGER NOT NULL DEFAULT 1,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

/* ===================== CONFORMIDADE FISCAL (AGT) ===================== */

/* Cadastro fiscal do contribuinte. Nunca preenchido automaticamente:
   os campos ficam vazios ate serem introduzidos dados verificaveis. */
CREATE TABLE IF NOT EXISTS contribuintes_fiscais (
  empresa_id            TEXT PRIMARY KEY REFERENCES empresas(id) ON DELETE CASCADE,
  denominacao_social    TEXT,
  nif                   TEXT,
  sede_fiscal           TEXT,
  endereco              TEXT,
  regime_iva            TEXT,
  actividade_economica  TEXT,
  software_nome         TEXT NOT NULL DEFAULT 'LUGAFARMA',
  software_versao       TEXT NOT NULL DEFAULT '1.0.0',
  estado_validacao      TEXT NOT NULL DEFAULT 'nao_submetido',
  numero_certificado    TEXT,
  data_certificacao     TEXT,
  observacoes           TEXT,
  criado_em             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em        TEXT
);

CREATE TABLE IF NOT EXISTS estabelecimentos_fiscais (
  id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id    TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id     TEXT REFERENCES filiais(id),
  codigo        TEXT NOT NULL,
  designacao    TEXT NOT NULL,
  endereco      TEXT,
  nif           TEXT,
  activo        INTEGER NOT NULL DEFAULT 1,
  criado_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS series_fiscais (
  id                 TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id         TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  estabelecimento_id TEXT NOT NULL REFERENCES estabelecimentos_fiscais(id),
  tipo_documento     TEXT NOT NULL,
  ano                INTEGER NOT NULL,
  prefixo            TEXT NOT NULL,
  proximo_numero     INTEGER NOT NULL DEFAULT 1,
  activo             INTEGER NOT NULL DEFAULT 1,
  criado_em          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (empresa_id, tipo_documento, ano, prefixo)
);

/* Regimes fiscais configuraveis por contribuinte (taxa, isencao, motivo legal). */
CREATE TABLE IF NOT EXISTS regimes_fiscais (
  id                     TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id             TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  codigo                 TEXT NOT NULL,
  designacao             TEXT NOT NULL,
  taxa_percentagem       REAL NOT NULL DEFAULT 0,
  motivo_nao_liquidacao  TEXT,
  activo                 INTEGER NOT NULL DEFAULT 1,
  criado_em              TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (empresa_id, codigo)
);

/* Documentos fiscais. Sem eliminacao: anulacao atraves de nota de credito. */
CREATE TABLE IF NOT EXISTS documentos_fiscais (
  id                    TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id            TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id             TEXT REFERENCES filiais(id),
  estabelecimento_id    TEXT REFERENCES estabelecimentos_fiscais(id),
  serie_id              TEXT REFERENCES series_fiscais(id),
  tipo                  TEXT NOT NULL,
  serie                 TEXT,
  numero                TEXT,
  numero_sequencial     INTEGER,
  ano                   INTEGER,
  data_emissao          TEXT,
  emitido_em            TEXT,
  local_operacao        TEXT,
  adquirente_nome       TEXT,
  adquirente_nif        TEXT,
  moeda                 TEXT NOT NULL DEFAULT 'AOA',
  subtotal_centavos     INTEGER NOT NULL DEFAULT 0,
  imposto_centavos      INTEGER NOT NULL DEFAULT 0,
  total_centavos        INTEGER NOT NULL DEFAULT 0,
  motivo_nao_liquidacao TEXT,
  estado                TEXT NOT NULL DEFAULT 'rascunho',
  documento_origem_id   TEXT REFERENCES documentos_fiscais(id),
  hash_integridade      TEXT,
  hash_anterior         TEXT,
  software_nome         TEXT,
  software_versao       TEXT,
  numero_validacao      TEXT,
  data_validacao        TEXT,
  referencia_validacao   TEXT,
  utilizador_id         TEXT REFERENCES utilizadores(id),
  utilizador_nome       TEXT,
  criado_em             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em        TEXT
);
CREATE INDEX IF NOT EXISTS idx_doc_fiscais_empresa ON documentos_fiscais (empresa_id, ano, tipo);

CREATE TABLE IF NOT EXISTS documentos_fiscais_linhas (
  id                      TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  documento_id            TEXT NOT NULL REFERENCES documentos_fiscais(id) ON DELETE CASCADE,
  ordem                   INTEGER NOT NULL,
  descricao               TEXT NOT NULL,
  quantidade_milesimos    INTEGER NOT NULL,
  unidade                 TEXT NOT NULL DEFAULT 'UN',
  preco_unitario_centavos INTEGER NOT NULL,
  desconto_centavos       INTEGER NOT NULL DEFAULT 0,
  regime_codigo           TEXT,
  taxa_imposto            REAL NOT NULL DEFAULT 0,
  motivo_isencao          TEXT,
  base_centavos           INTEGER NOT NULL DEFAULT 0,
  imposto_centavos        INTEGER NOT NULL DEFAULT 0,
  total_centavos          INTEGER NOT NULL DEFAULT 0
);

/* Historico imutavel de estados: apenas insercao. */
CREATE TABLE IF NOT EXISTS documentos_fiscais_eventos (
  id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  documento_id    TEXT NOT NULL REFERENCES documentos_fiscais(id) ON DELETE CASCADE,
  empresa_id      TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  acao            TEXT NOT NULL,
  estado_anterior TEXT,
  estado_novo     TEXT NOT NULL,
  motivo          TEXT,
  utilizador_id   TEXT,
  utilizador_nome TEXT,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
