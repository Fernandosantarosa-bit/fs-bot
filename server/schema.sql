-- LUGAFARMA 1.0 — Esquema relacional (SQLite / compativel com PostgreSQL na maior parte)
-- Todas as entidades operacionais estao associadas a uma empresa e, quando aplicavel, a uma filial.

/* ======================================================================
   CENTRO DE APOIO, TICKETS, AVALIACAO E QUALIDADE (FS TRADING)
   ====================================================================== */

CREATE TABLE IF NOT EXISTS ajuda_categorias (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  nome TEXT NOT NULL,
  descricao TEXT,
  ordem INTEGER NOT NULL DEFAULT 0,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS ajuda_artigos (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  categoria_id TEXT REFERENCES ajuda_categorias(id),
  titulo TEXT NOT NULL,
  descricao TEXT,
  conteudo TEXT NOT NULL,
  palavras_chave TEXT,
  modulo TEXT,
  estado TEXT NOT NULL DEFAULT 'rascunho', -- rascunho | em_revisao | publicado | arquivado
  versao_sistema TEXT,
  autor TEXT,
  revisor TEXT,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em TEXT
);
CREATE INDEX IF NOT EXISTS idx_ajuda_artigos_estado ON ajuda_artigos (estado, categoria_id);
CREATE INDEX IF NOT EXISTS idx_ajuda_artigos_titulo ON ajuda_artigos (titulo);

CREATE TABLE IF NOT EXISTS ajuda_artigos_relacionados (
  artigo_id TEXT NOT NULL REFERENCES ajuda_artigos(id) ON DELETE CASCADE,
  relacionado_id TEXT NOT NULL REFERENCES ajuda_artigos(id) ON DELETE CASCADE,
  PRIMARY KEY (artigo_id, relacionado_id)
);

CREATE TABLE IF NOT EXISTS ajuda_progresso (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  utilizador_id TEXT NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
  artigo_id TEXT NOT NULL REFERENCES ajuda_artigos(id) ON DELETE CASCADE,
  concluido INTEGER NOT NULL DEFAULT 0,
  concluido_em TEXT,
  UNIQUE (utilizador_id, artigo_id)
);

CREATE TABLE IF NOT EXISTS avaliacoes_suporte (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  ticket_id TEXT NOT NULL REFERENCES tickets_suporte(id) ON DELETE CASCADE,
  empresa_id TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  utilizador_id TEXT NOT NULL REFERENCES utilizadores(id),
  tecnico_id TEXT,
  qualidade_atendimento INTEGER NOT NULL,
  rapidez_resposta INTEGER NOT NULL,
  conhecimento_tecnico INTEGER NOT NULL,
  clareza_explicacoes INTEGER NOT NULL,
  resolucao_problema INTEGER NOT NULL,
  problema_resolvido INTEGER NOT NULL DEFAULT 0,
  comentario TEXT,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (ticket_id)
);

CREATE TABLE IF NOT EXISTS avaliacoes_lugafarma (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id TEXT REFERENCES filiais(id),
  utilizador_id TEXT NOT NULL REFERENCES utilizadores(id),
  papel TEXT,
  versao_sistema TEXT,
  facilidade_uso INTEGER,
  organizacao_menus INTEGER,
  velocidade_carregamento INTEGER,
  estabilidade INTEGER,
  qualidade_pos INTEGER,
  qualidade_stock INTEGER,
  qualidade_faturacao INTEGER,
  organizacao_relatorios INTEGER,
  seguranca_permissoes INTEGER,
  satisfacao_geral INTEGER,
  funcionalidade_favorita TEXT,
  funcionalidade_melhorar TEXT,
  modulo_dificuldade TEXT,
  erros_encontrados TEXT,
  corresponde_necessidades INTEGER,
  recomendaria INTEGER,
  nps_score INTEGER,
  sugestoes TEXT,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_avaliacoes_luga_empresa ON avaliacoes_lugafarma (empresa_id, criado_em);

CREATE TABLE IF NOT EXISTS melhorias_plano (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  titulo TEXT NOT NULL,
  descricao TEXT,
  modulo TEXT,
  origem TEXT, -- avaliacao | ticket | interno
  prioridade TEXT NOT NULL DEFAULT 'media',
  estado TEXT NOT NULL DEFAULT 'nova_sugestao', -- nova_sugestao | em_analise | aprovada | em_desenvolvimento | em_testes | implementada | nao_aprovada
  justificacao_nao_aprovada TEXT,
  responsavel TEXT,
  versao_implementacao TEXT,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em TEXT
);

CREATE TABLE IF NOT EXISTS avisos_sistema (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  titulo TEXT NOT NULL,
  conteudo TEXT NOT NULL,
  tipo TEXT NOT NULL DEFAULT 'info', -- info | manutencao | incidente
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expira_em TEXT
);

CREATE TABLE IF NOT EXISTS problemas_conhecidos (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  titulo TEXT NOT NULL,
  descricao TEXT NOT NULL,
  modulo TEXT,
  estado TEXT NOT NULL DEFAULT 'aberto', -- aberto | em_correcao | resolvido
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  resolvido_em TEXT
);

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS empresas (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  nome              TEXT NOT NULL,
  tipo              TEXT NOT NULL DEFAULT 'farmacia', -- farmacia | plataforma
  nif               TEXT,
  endereco          TEXT,
  telefone          TEXT,
  email             TEXT,
  moeda             TEXT NOT NULL DEFAULT 'AOA',
  fuso_horario      TEXT NOT NULL DEFAULT 'Africa/Luanda',
  ativo             INTEGER NOT NULL DEFAULT 1,
  lucro_padrao_percentagem REAL NOT NULL DEFAULT 0,
  arredondamento_preco_centavos INTEGER NOT NULL DEFAULT 0,
  arredondamento_modo TEXT NOT NULL DEFAULT 'nenhum',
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
  sessoes_revogadas_em TEXT,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Vinculo entre utilizador e empresa, com perfil de acesso.
-- papeis: superadministrador | proprietario | gerente | farmaceutico | operador_caixa | contabilista
CREATE TABLE IF NOT EXISTS membros_empresa (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  utilizador_id     TEXT NOT NULL REFERENCES utilizadores(id) ON DELETE CASCADE,
  papel             TEXT NOT NULL,
  permissoes_extra  TEXT NOT NULL DEFAULT '[]',
  permissoes_justificacao TEXT,
  ativo             INTEGER NOT NULL DEFAULT 1,
  data_entrada      TEXT,
  convidado_por     TEXT REFERENCES utilizadores(id),
  origem            TEXT NOT NULL DEFAULT 'provisionamento',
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
  margem_percentagem REAL NOT NULL DEFAULT 0,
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
  principio_activo        TEXT,
  classificacao_atc       TEXT,
  categoria_terapeutica   TEXT,
  apresentacao            TEXT,
  concentracao            TEXT,
  fabricante              TEXT,
  laboratorio             TEXT,
  pais_origem             TEXT,
  codigo_interno          TEXT,
  codigo_referencia       TEXT,
  registo_sanitario       TEXT,
  estado                  TEXT NOT NULL DEFAULT 'activo',
  margem_percentagem      REAL NOT NULL DEFAULT 0,
  percentagem_lucro       REAL,
  preco_ajustado_manualmente INTEGER NOT NULL DEFAULT 0,
  dispensa_classificada   INTEGER NOT NULL DEFAULT 0,
  desconto_maximo_percentagem REAL NOT NULL DEFAULT 0,
  subcategoria            TEXT,
  conservacao             TEXT,
  informacao_seguranca    TEXT,
  data_actualizacao_seguranca TEXT,
  unidade                 TEXT NOT NULL DEFAULT 'unidade',
  preco_compra_centavos   INTEGER NOT NULL DEFAULT 0,
  preco_venda_centavos    INTEGER NOT NULL DEFAULT 0,
  iva_percentagem         REAL NOT NULL DEFAULT 14,
  stock_minimo            INTEGER NOT NULL DEFAULT 0,
  stock_maximo            INTEGER NOT NULL DEFAULT 0,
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
  alergias          TEXT,
  alertas_clinicos  TEXT,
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
  prazo_entrega_dias INTEGER NOT NULL DEFAULT 7,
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
  data_fabrico      TEXT,
  data_entrada      TEXT,
  fabricante        TEXT,
  quantidade_recebida INTEGER NOT NULL DEFAULT 0,
  preco_compra_centavos INTEGER NOT NULL DEFAULT 0,
  armazem_id        TEXT,
  local_stock_id    TEXT,
  bloqueado         INTEGER NOT NULL DEFAULT 0,
  motivo_bloqueio   TEXT,
  estado_lote       TEXT NOT NULL DEFAULT 'activo', -- activo | bloqueado | recolhido | quarentena | danificado | devolvido
  recolhido_em      TEXT,
  quarentena_em     TEXT,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (empresa_id, medicamento_id, numero_lote, data_validade)
);

CREATE TABLE IF NOT EXISTS locais_stock (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id         TEXT NOT NULL REFERENCES filiais(id) ON DELETE CASCADE,
  nome              TEXT NOT NULL,
  tipo              TEXT NOT NULL DEFAULT 'prateleira', -- prateleira | balcao | armazem | quarentena
  armazem_id        TEXT,
  codigo            TEXT,
  corredor          TEXT,
  prateleira        TEXT,
  posicao           TEXT,
  responsavel_id    TEXT REFERENCES utilizadores(id),
  ativo             INTEGER NOT NULL DEFAULT 1,
  actualizado_em    TEXT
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
  armazem_id        TEXT,
  tipo              TEXT NOT NULL, -- entrada | saida | transferencia_saida | transferencia_entrada | ajuste | devolucao | perda
  quantidade        INTEGER NOT NULL, -- positivo = entrada, negativo = saida
  quantidade_antes  INTEGER,
  quantidade_depois INTEGER,
  lote_estado       TEXT,
  motivo            TEXT,
  referencia_tipo   TEXT,            -- compra | venda | transferencia | inventario | anulacao
  referencia_id     TEXT,
  transferencia_id  TEXT,
  inventario_id     TEXT,
  idempotencia_chave TEXT,
  utilizador_id     TEXT REFERENCES utilizadores(id),
  operacao_id       TEXT,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_mov_filial_med ON movimentos_stock (empresa_id, filial_id, medicamento_id);
CREATE INDEX IF NOT EXISTS idx_mov_lote ON movimentos_stock (lote_id);
CREATE INDEX IF NOT EXISTS idx_mov_criado ON movimentos_stock (empresa_id, criado_em);

/* ==========================================================================
   STOCK INTELIGENTE — ARMAZÉNS, RESERVAS, TRANSFERÊNCIAS E INVENTÁRIO
   ========================================================================== */

CREATE TABLE IF NOT EXISTS armazens (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id         TEXT NOT NULL REFERENCES filiais(id) ON DELETE CASCADE,
  nome              TEXT NOT NULL,
  codigo            TEXT NOT NULL,
  tipo              TEXT NOT NULL DEFAULT 'principal', -- principal | secundario | quarentena | devolucoes
  endereco          TEXT,
  responsavel_id    TEXT REFERENCES utilizadores(id),
  ativo             INTEGER NOT NULL DEFAULT 1,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em    TEXT,
  UNIQUE (empresa_id, filial_id, codigo)
);
CREATE INDEX IF NOT EXISTS idx_armazens_filial ON armazens (empresa_id, filial_id, ativo);

CREATE TABLE IF NOT EXISTS reservas_stock (
  id                    TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id            TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id             TEXT NOT NULL REFERENCES filiais(id) ON DELETE CASCADE,
  medicamento_id        TEXT NOT NULL REFERENCES medicamentos(id),
  lote_id               TEXT NOT NULL REFERENCES lotes(id),
  quantidade            INTEGER NOT NULL CHECK (quantidade > 0),
  quantidade_consumida  INTEGER NOT NULL DEFAULT 0,
  estado                TEXT NOT NULL DEFAULT 'activa', -- activa | confirmada | consumida | cancelada | expirada
  expira_em             TEXT NOT NULL,
  origem_tipo           TEXT NOT NULL DEFAULT 'encomenda', -- encomenda | venda | manual
  origem_id             TEXT,
  motivo                TEXT,
  operacao_id           TEXT,
  criado_por            TEXT REFERENCES utilizadores(id),
  criado_em             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em        TEXT,
  UNIQUE (empresa_id, operacao_id)
);
CREATE INDEX IF NOT EXISTS idx_reservas_disponibilidade ON reservas_stock (empresa_id, filial_id, medicamento_id, estado, expira_em);
CREATE INDEX IF NOT EXISTS idx_reservas_lote ON reservas_stock (lote_id, estado);

CREATE TABLE IF NOT EXISTS transferencias_stock (
  id                    TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id            TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id             TEXT NOT NULL REFERENCES filiais(id) ON DELETE CASCADE,
  numero                TEXT NOT NULL,
  armazem_origem_id     TEXT NOT NULL REFERENCES armazens(id),
  armazem_destino_id    TEXT NOT NULL REFERENCES armazens(id),
  estado                TEXT NOT NULL DEFAULT 'rascunho', -- rascunho | expedida | recebida | cancelada
  responsavel_envio_id  TEXT REFERENCES utilizadores(id),
  responsavel_recepcao_id TEXT REFERENCES utilizadores(id),
  expedida_em           TEXT,
  recebida_em           TEXT,
  cancelada_em          TEXT,
  motivo_cancelamento   TEXT,
  observacoes           TEXT,
  operacao_id           TEXT,
  criado_por            TEXT REFERENCES utilizadores(id),
  criado_em             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em        TEXT,
  UNIQUE (empresa_id, operacao_id)
);
CREATE INDEX IF NOT EXISTS idx_transf_filial ON transferencias_stock (empresa_id, filial_id, estado, criado_em);

CREATE TABLE IF NOT EXISTS transferencias_stock_itens (
  id                    TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  transferencia_id      TEXT NOT NULL REFERENCES transferencias_stock(id) ON DELETE CASCADE,
  medicamento_id        TEXT NOT NULL REFERENCES medicamentos(id),
  lote_id               TEXT NOT NULL REFERENCES lotes(id),
  quantidade            INTEGER NOT NULL CHECK (quantidade > 0),
  quantidade_recebida   INTEGER NOT NULL DEFAULT 0,
  custo_unitario_centavos INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS inventarios_stock (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id         TEXT NOT NULL REFERENCES filiais(id) ON DELETE CASCADE,
  armazem_id        TEXT NOT NULL REFERENCES armazens(id),
  numero            TEXT NOT NULL,
  estado            TEXT NOT NULL DEFAULT 'aberto', -- aberto | aguarda_aprovacao | concluido | rejeitado | cancelado
  tipo              TEXT NOT NULL DEFAULT 'geral', -- geral | categoria | armazem | prateleira | lote
  filtros           TEXT,
  contagem_cega     INTEGER NOT NULL DEFAULT 0,
  aprovacao_id      TEXT,
  aprovado_por      TEXT REFERENCES utilizadores(id),
  aprovado_em       TEXT,
  responsavel_id    TEXT REFERENCES utilizadores(id),
  observacoes       TEXT,
  iniciado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  concluido_em      TEXT,
  criado_por        TEXT REFERENCES utilizadores(id),
  actualizado_em    TEXT,
  UNIQUE (empresa_id, numero)
);
CREATE INDEX IF NOT EXISTS idx_inventarios_filial ON inventarios_stock (empresa_id, filial_id, estado);

CREATE TABLE IF NOT EXISTS inventarios_stock_itens (
  id                    TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  inventario_id         TEXT NOT NULL REFERENCES inventarios_stock(id) ON DELETE CASCADE,
  medicamento_id        TEXT NOT NULL REFERENCES medicamentos(id),
  lote_id               TEXT NOT NULL REFERENCES lotes(id),
  armazem_id            TEXT,
  local_stock_id        TEXT REFERENCES locais_stock(id),
  codigo_barras         TEXT,
  quantidade_sistema    INTEGER NOT NULL DEFAULT 0,
  quantidade_contada    INTEGER,
  quantidade_primeira_contagem INTEGER,
  quantidade_segunda_contagem  INTEGER,
  diferenca             INTEGER,
  justificacao          TEXT,
  ajustado              INTEGER NOT NULL DEFAULT 0,
  contado_por           TEXT REFERENCES utilizadores(id),
  contado_em            TEXT,
  segunda_contagem_por  TEXT REFERENCES utilizadores(id),
  segunda_contagem_em   TEXT
);
CREATE INDEX IF NOT EXISTS idx_inventario_itens ON inventarios_stock_itens (inventario_id);

CREATE TABLE IF NOT EXISTS avaliacoes_devolucao (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id         TEXT NOT NULL REFERENCES filiais(id) ON DELETE CASCADE,
  venda_id          TEXT REFERENCES vendas(id),
  devolucao_id      TEXT REFERENCES devolucoes_venda(id),
  medicamento_id    TEXT NOT NULL REFERENCES medicamentos(id),
  lote_id           TEXT REFERENCES lotes(id),
  quantidade        INTEGER NOT NULL CHECK (quantidade > 0),
  estado            TEXT NOT NULL DEFAULT 'pendente', -- pendente | reintegrado | rejeitado
  destino_estado    TEXT, -- activo | quarentena | danificado
  motivo            TEXT,
  avaliado_por      TEXT REFERENCES utilizadores(id),
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  avaliado_em       TEXT
);
CREATE INDEX IF NOT EXISTS idx_avaliacoes_devolucao ON avaliacoes_devolucao (empresa_id, filial_id, estado);

-- STOCK CONTROL: aprovações independentes, alertas de irregularidades e configuração.
CREATE TABLE IF NOT EXISTS stock_control_aprovacoes (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id         TEXT NOT NULL REFERENCES filiais(id) ON DELETE CASCADE,
  tipo              TEXT NOT NULL, -- ajuste_inventario | ajuste_manual
  referencia_tipo   TEXT NOT NULL,
  referencia_id     TEXT NOT NULL,
  resumo            TEXT NOT NULL,
  dados             TEXT,
  valor_centavos    INTEGER NOT NULL DEFAULT 0,
  estado            TEXT NOT NULL DEFAULT 'pendente', -- pendente | aprovada | rejeitada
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
  severidade        TEXT NOT NULL DEFAULT 'media', -- baixa | media | alta | critica
  titulo            TEXT NOT NULL,
  detalhe           TEXT,
  referencia_tipo   TEXT,
  referencia_id     TEXT,
  estado            TEXT NOT NULL DEFAULT 'novo', -- novo | em_analise | resolvido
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
  papel             TEXT,
  permissao         TEXT,
  resultado         TEXT,             -- permitido | negado | erro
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

CREATE TABLE IF NOT EXISTS medicamento_dispensa_historico (
  id                    TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id            TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  medicamento_id        TEXT NOT NULL REFERENCES medicamentos(id) ON DELETE CASCADE,
  classificacao_anterior INTEGER,
  classificacao_nova    INTEGER NOT NULL,
  alterado_por          TEXT REFERENCES utilizadores(id),
  alterado_por_nome     TEXT,
  motivo                TEXT,
  criado_em             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_dispensa_hist_med ON medicamento_dispensa_historico (empresa_id, medicamento_id, criado_em);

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
  pago              INTEGER NOT NULL DEFAULT 0,
  data_pagamento    TEXT,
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
  nome_comercial        TEXT,
  nif                   TEXT,
  natureza_juridica     TEXT,
  sede_fiscal           TEXT,
  endereco              TEXT,
  telefone              TEXT,
  email                 TEXT,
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

/* -------------------------------------------------------------------------- */
/* Integracao com a facturacao electronica AGT.                              */
/* -------------------------------------------------------------------------- */
CREATE TABLE IF NOT EXISTS agt_transmissoes (
  id                    TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id            TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  documento_id          TEXT NOT NULL REFERENCES documentos_fiscais(id) ON DELETE CASCADE,
  submission_uuid       TEXT NOT NULL UNIQUE,
  request_id            TEXT,
  ambiente              TEXT NOT NULL DEFAULT 'homologacao',
  estado                TEXT NOT NULL DEFAULT 'pendente',
  tentativas            INTEGER NOT NULL DEFAULT 0,
  ultima_tentativa_em   TEXT,
  proxima_tentativa_em  TEXT,
  erro_codigo           TEXT,
  erro_mensagem         TEXT,
  resposta_json         TEXT,
  documento_status_agt  TEXT,
  erros_validacao       TEXT,
  criado_em             TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em        TEXT
);
CREATE INDEX IF NOT EXISTS idx_agt_trans_empresa ON agt_transmissoes (empresa_id, estado);
CREATE INDEX IF NOT EXISTS idx_agt_trans_doc ON agt_transmissoes (documento_id);
CREATE INDEX IF NOT EXISTS idx_agt_trans_sub ON agt_transmissoes (submission_uuid);

CREATE TABLE IF NOT EXISTS agt_transmissoes_eventos (
  id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  transmissao_id  TEXT NOT NULL REFERENCES agt_transmissoes(id) ON DELETE CASCADE,
  empresa_id      TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  acao            TEXT NOT NULL,
  estado_anterior TEXT,
  estado_novo     TEXT NOT NULL,
  detalhe         TEXT,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

/* -------------------------------------------------------------------------- */
/* SAF-T AO — exportacoes e historico.                                        */
/* -------------------------------------------------------------------------- */
CREATE TABLE IF NOT EXISTS saft_exportacoes (
  id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id      TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  tipo            TEXT NOT NULL,            -- F (facturacao), A (aquisicao), C (contabilidade), I (inventario)
  periodo_inicio  TEXT NOT NULL,            -- AAAA-MM-DD
  periodo_fim     TEXT NOT NULL,            -- AAAA-MM-DD
  estabelecimento_id TEXT REFERENCES estabelecimentos_fiscais(id),
  ficheiro_nome   TEXT,
  ficheiro_hash   TEXT,                     -- SHA-256 do XML
  estado          TEXT NOT NULL DEFAULT 'gerado',  -- gerado, validado, exportado, submetido, erro
  validacao_ok    INTEGER NOT NULL DEFAULT 0,
  erros_json      TEXT,                     -- JSON array de erros de validacao
  avisos_json     TEXT,
  total_documentos INTEGER NOT NULL DEFAULT 0,
  total_valor     INTEGER NOT NULL DEFAULT 0,     -- centavos
  utilizador_id   TEXT REFERENCES utilizadores(id),
  utilizador_nome TEXT,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em  TEXT
);
CREATE INDEX IF NOT EXISTS idx_saft_exp_empresa ON saft_exportacoes (empresa_id, tipo, periodo_inicio);

CREATE TABLE IF NOT EXISTS saft_exportacoes_eventos (
  id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  exportacao_id   TEXT NOT NULL REFERENCES saft_exportacoes(id) ON DELETE CASCADE,
  empresa_id      TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  acao            TEXT NOT NULL,
  detalhe         TEXT,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

/* -------------------------------------------------------------------------- */
/* Auditoria fiscal, integridade e arquivo.                                   */
/* -------------------------------------------------------------------------- */
CREATE TABLE IF NOT EXISTS auditoria_incidentes (
  id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id      TEXT REFERENCES empresas(id) ON DELETE CASCADE,
  tipo            TEXT NOT NULL,            -- integridade, acesso, anomalia, backup, outro
  severidade      TEXT NOT NULL DEFAULT 'media',  -- baixa, media, alta, critica
  descricao       TEXT NOT NULL,
  detalhe         TEXT,
  bloqueante      INTEGER NOT NULL DEFAULT 0,     -- 1 = bloqueia operacoes fiscais
  estado          TEXT NOT NULL DEFAULT 'aberto', -- aberto, em_investigacao, resolvido
  resolucao       TEXT,
  utilizador_id   TEXT REFERENCES utilizadores(id),
  utilizador_nome TEXT,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  resolvido_em    TEXT
);
CREATE INDEX IF NOT EXISTS idx_incidentes_empresa ON auditoria_incidentes (empresa_id, estado);

CREATE TABLE IF NOT EXISTS auditoria_backups (
  id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id      TEXT REFERENCES empresas(id) ON DELETE CASCADE,
  tipo            TEXT NOT NULL DEFAULT 'fiscal',  -- fiscal, completo
  periodo_inicio  TEXT,
  periodo_fim     TEXT,
  ficheiro_nome   TEXT,
  hash_sha256     TEXT NOT NULL,
  tamanho_bytes   INTEGER,
  verificado      INTEGER NOT NULL DEFAULT 0,
  utilizador_id   TEXT REFERENCES utilizadores(id),
  utilizador_nome TEXT,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_backups_empresa ON auditoria_backups (empresa_id);

CREATE TABLE IF NOT EXISTS auditoria_bloqueios (
  id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id      TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  motivo          TEXT NOT NULL,
  incidente_id    TEXT REFERENCES auditoria_incidentes(id),
  activo          INTEGER NOT NULL DEFAULT 1,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  resolvido_em    TEXT
);
CREATE INDEX IF NOT EXISTS idx_bloqueios_empresa ON auditoria_bloqueios (empresa_id, activo);

-- ============================================================
-- CENTRO ADMINISTRATIVO — SUPER ADMIN + ADMIN FARMÁCIA
-- ============================================================

CREATE TABLE IF NOT EXISTS planos_subscricao (
  id TEXT PRIMARY KEY,
  codigo TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL,
  descricao TEXT,
  preco_centavos INTEGER NOT NULL DEFAULT 0,
  preco_normal_centavos INTEGER NOT NULL DEFAULT 0,
  preco_promocional_centavos INTEGER NOT NULL DEFAULT 0,
  preco_anual_centavos INTEGER NOT NULL DEFAULT 0,
  periodicidade TEXT NOT NULL DEFAULT 'mensal',
  campanha_inicio TEXT,
  campanha_fim TEXT,
  elegibilidade TEXT,
  campanha_activa INTEGER NOT NULL DEFAULT 1,
  limites TEXT,
  funcionalidades TEXT,
  activo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT NOT NULL,
  actualizado_em TEXT
);

CREATE TABLE IF NOT EXISTS subscricoes (
  id TEXT PRIMARY KEY,
  empresa_id TEXT NOT NULL,
  plano_id TEXT NOT NULL,
  estado TEXT NOT NULL DEFAULT 'pendente',
  inicio TEXT NOT NULL,
  fim TEXT,
  renovacao_automatica INTEGER NOT NULL DEFAULT 0,
  motivo TEXT,
  criado_em TEXT NOT NULL,
  actualizado_em TEXT,
  FOREIGN KEY (empresa_id) REFERENCES empresas(id),
  FOREIGN KEY (plano_id) REFERENCES planos_subscricao(id)
);

-- ---------------------------------------------------------------------------
-- GESTAO DE ASSINATURAS SaaS — planos, pagamentos, descontos, webhooks
-- ---------------------------------------------------------------------------

-- Campos adicionais de subscricoes sao adicionados por garantirColuna em db.js
-- (cancelado_em, motivo_cancelamento, tolerancia_dias, desconto_id,
--  proxima_cobranca_em, periodo_teste_dias, metodo_preferido).

CREATE TABLE IF NOT EXISTS pagamentos_subscricao (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  subscricao_id TEXT REFERENCES subscricoes(id) ON DELETE SET NULL,
  plano_id TEXT REFERENCES planos_subscricao(id) ON DELETE SET NULL,
  valor_centavos INTEGER NOT NULL DEFAULT 0,
  metodo TEXT NOT NULL DEFAULT 'referencia', -- multicaixa_express | referencia | transferencia | tpa | outro
  estado TEXT NOT NULL DEFAULT 'pendente', -- pendente | confirmado | recusado | cancelado | reembolsado
  referencia TEXT,
  comprovativo_base64 TEXT,
  comprovativo_nome TEXT,
  comprovativo_tipo TEXT,
  idempotencia_chave TEXT UNIQUE,
  origem TEXT NOT NULL DEFAULT 'manual', -- manual | webhook | admin
  validado_por TEXT REFERENCES utilizadores(id),
  validado_em TEXT,
  motivo_recusa TEXT,
  criado_por TEXT REFERENCES utilizadores(id),
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em TEXT
);
CREATE INDEX IF NOT EXISTS idx_pag_sub_empresa ON pagamentos_subscricao (empresa_id, estado, criado_em);
CREATE INDEX IF NOT EXISTS idx_pag_sub_subscricao ON pagamentos_subscricao (subscricao_id, criado_em);

CREATE TABLE IF NOT EXISTS descontos_subscricao (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  codigo TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL,
  descricao TEXT,
  tipo TEXT NOT NULL DEFAULT 'percentagem', -- percentagem | valor_fixo
  valor INTEGER NOT NULL DEFAULT 0,
  valido_de TEXT,
  valido_ate TEXT,
  usos_max INTEGER,
  usos INTEGER NOT NULL DEFAULT 0,
  activo INTEGER NOT NULL DEFAULT 1,
  criado_por TEXT REFERENCES utilizadores(id),
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em TEXT
);

CREATE TABLE IF NOT EXISTS eventos_webhook_pagamento (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  provedor TEXT NOT NULL,
  evento_id TEXT NOT NULL,
  assinatura TEXT,
  payload TEXT,
  estado TEXT NOT NULL DEFAULT 'recebido', -- recebido | processado | duplicado | rejeitado
  resultado TEXT,
  pagamento_id TEXT REFERENCES pagamentos_subscricao(id),
  recebido_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  processado_em TEXT,
  UNIQUE (provedor, evento_id)
);
CREATE INDEX IF NOT EXISTS idx_webhook_provedor ON eventos_webhook_pagamento (provedor, recebido_em);

CREATE TABLE IF NOT EXISTS alertas_subscricao (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  subscricao_id TEXT REFERENCES subscricoes(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL, -- vencimento_proximo | expirada | suspensa | pagamento_recebido | pagamento_pendente | plano_alterado | renovacao_confirmada
  titulo TEXT NOT NULL,
  mensagem TEXT NOT NULL,
  lido INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_alertas_sub_empresa ON alertas_subscricao (empresa_id, lido, criado_em);

CREATE TABLE IF NOT EXISTS historico_subscricao (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  subscricao_id TEXT NOT NULL REFERENCES subscricoes(id) ON DELETE CASCADE,
  empresa_id TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  accao TEXT NOT NULL, -- criada | activada | suspensa | reactivada | cancelada | renovada | plano_alterado | pagamento_confirmado
  estado_anterior TEXT,
  estado_novo TEXT,
  plano_anterior_id TEXT,
  plano_novo_id TEXT,
  detalhes TEXT,
  utilizador_id TEXT REFERENCES utilizadores(id),
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_hist_sub_empresa ON historico_subscricao (empresa_id, criado_em);

CREATE TABLE IF NOT EXISTS tickets_suporte (
  id TEXT PRIMARY KEY,
  empresa_id TEXT NOT NULL,
  numero TEXT NOT NULL UNIQUE,
  categoria TEXT NOT NULL,
  assunto TEXT NOT NULL,
  descricao TEXT NOT NULL,
  prioridade TEXT NOT NULL DEFAULT 'media',
  estado TEXT NOT NULL DEFAULT 'aberto',
  responsavel_id TEXT,
  criado_por TEXT,
  criado_em TEXT NOT NULL,
  actualizado_em TEXT,
  resolvido_em TEXT,
  FOREIGN KEY (empresa_id) REFERENCES empresas(id)
);

CREATE TABLE IF NOT EXISTS tickets_respostas (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL,
  utilizador_id TEXT,
  utilizador_nome TEXT,
  mensagem TEXT NOT NULL,
  interno INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL,
  FOREIGN KEY (ticket_id) REFERENCES tickets_suporte(id)
);

CREATE TABLE IF NOT EXISTS ticket_anexos (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL,
  empresa_id TEXT NOT NULL,
  nome TEXT NOT NULL,
  tipo TEXT,
  tamanho INTEGER NOT NULL DEFAULT 0,
  dados_base64 TEXT NOT NULL,
  criado_por TEXT,
  criado_em TEXT NOT NULL,
  FOREIGN KEY (ticket_id) REFERENCES tickets_suporte(id)
);

CREATE TABLE IF NOT EXISTS acessos_excepcionais (
  id TEXT PRIMARY KEY,
  empresa_id TEXT NOT NULL,
  utilizador_id TEXT NOT NULL,
  motivo TEXT NOT NULL,
  autorizado_por TEXT,
  inicio TEXT NOT NULL,
  fim TEXT,
  revogado INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL,
  FOREIGN KEY (empresa_id) REFERENCES empresas(id)
);

-- ============================================================
-- MÓDULO DE MEDICAMENTOS — EXTENSÃO
-- ============================================================

CREATE TABLE IF NOT EXISTS medicamento_codigos (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  medicamento_id    TEXT NOT NULL REFERENCES medicamentos(id) ON DELETE CASCADE,
  codigo            TEXT NOT NULL,
  tipo              TEXT NOT NULL DEFAULT 'barras', -- barras | interno | referencia
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (empresa_id, codigo)
);

CREATE TABLE IF NOT EXISTS medicamento_precos_historico (
  id                      TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id              TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  medicamento_id          TEXT NOT NULL REFERENCES medicamentos(id) ON DELETE CASCADE,
  preco_compra_centavos   INTEGER NOT NULL,
  preco_venda_centavos    INTEGER NOT NULL,
  margem_percentagem      REAL NOT NULL DEFAULT 0,
  percentagem_lucro       REAL,
  ajuste_manual           INTEGER NOT NULL DEFAULT 0,
  alterado_por            TEXT REFERENCES utilizadores(id),
  motivo                  TEXT,
  criado_em               TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS alertas_validade (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  lote_id           TEXT REFERENCES lotes(id) ON DELETE CASCADE,
  medicamento_id    TEXT REFERENCES medicamentos(id) ON DELETE CASCADE,
  tipo              TEXT NOT NULL, -- proximo_validade | expirado | sem_validade | stock_reduzido
  mensagem          TEXT NOT NULL,
  resolvido         INTEGER NOT NULL DEFAULT 0,
  resolvido_em      TEXT,
  resolvido_por     TEXT REFERENCES utilizadores(id),
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_medicamento_codigos_codigo ON medicamento_codigos (empresa_id, codigo);
CREATE INDEX IF NOT EXISTS idx_medicamento_precos_med ON medicamento_precos_historico (empresa_id, medicamento_id, criado_em);
CREATE INDEX IF NOT EXISTS idx_alertas_validade_empresa ON alertas_validade (empresa_id, resolvido, criado_em);

/* -------------------------------------------------------------------------- */
/* COMERCIAL: planos e subscricoes SaaS (fonte de verdade: planos_subscricao / subscricoes TEXT) */
/* -------------------------------------------------------------------------- */

-- Tabelas legadas INTEGER (planos/subscricoes) removidas: unica fonte de verdade e planos_subscricao/subscricoes (TEXT).

CREATE TABLE IF NOT EXISTS licencas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  empresa_id INTEGER NOT NULL REFERENCES empresas (id) ON DELETE CASCADE,
  chave TEXT NOT NULL UNIQUE,
  estado TEXT NOT NULL DEFAULT 'activa',
  emitida_em TEXT NOT NULL DEFAULT (datetime('now')),
  expira_em TEXT
);

CREATE INDEX IF NOT EXISTS idx_subscricoes_empresa ON subscricoes (empresa_id, estado);
CREATE INDEX IF NOT EXISTS idx_licencas_empresa ON licencas (empresa_id, estado);

/* ==========================================================================
   FASE 6 — GESTAO AVANCADA DE COMPRAS E FORNECEDORES
   Fluxo: requisicao -> encomenda -> recepcao (parcial) -> factura ->
   pagamento -> devolucao. A tabela `compras` continua a ser a encomenda
   (ordem de compra); as recepcoes e documentos ficam em tabelas proprias.
   ========================================================================== */

CREATE TABLE IF NOT EXISTS configuracoes_compras (
  empresa_id                TEXT PRIMARY KEY REFERENCES empresas(id) ON DELETE CASCADE,
  limite_aprovacao_centavos INTEGER NOT NULL DEFAULT 0,
  metodo_custo              TEXT NOT NULL DEFAULT 'medio', -- medio | ultimo
  actualizado_em            TEXT
);

CREATE TABLE IF NOT EXISTS requisicoes_compra (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id         TEXT NOT NULL REFERENCES filiais(id),
  fornecedor_id     TEXT REFERENCES fornecedores(id),
  numero            TEXT NOT NULL,
  estado            TEXT NOT NULL DEFAULT 'rascunho', -- rascunho | pendente | aprovada | rejeitada | convertida | anulada
  subtotal_centavos INTEGER NOT NULL DEFAULT 0,
  desconto_centavos INTEGER NOT NULL DEFAULT 0,
  imposto_centavos  INTEGER NOT NULL DEFAULT 0,
  total_centavos    INTEGER NOT NULL DEFAULT 0,
  prazo_entrega     TEXT,
  observacoes       TEXT,
  motivo_rejeicao   TEXT,
  aprovado_por      TEXT REFERENCES utilizadores(id),
  aprovado_em       TEXT,
  ordem_id          TEXT REFERENCES compras(id),
  utilizador_id     TEXT REFERENCES utilizadores(id),
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em    TEXT
);
CREATE INDEX IF NOT EXISTS idx_requisicoes_empresa ON requisicoes_compra (empresa_id, estado, criado_em);

CREATE TABLE IF NOT EXISTS requisicoes_compra_itens (
  id                      TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  requisicao_id           TEXT NOT NULL REFERENCES requisicoes_compra(id) ON DELETE CASCADE,
  medicamento_id          TEXT NOT NULL REFERENCES medicamentos(id),
  quantidade              INTEGER NOT NULL CHECK (quantidade > 0),
  preco_unitario_centavos INTEGER NOT NULL DEFAULT 0,
  desconto_centavos       INTEGER NOT NULL DEFAULT 0,
  iva_percentagem         REAL NOT NULL DEFAULT 0,
  total_centavos          INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rececoes_compra (
  id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id    TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id     TEXT NOT NULL REFERENCES filiais(id),
  compra_id     TEXT NOT NULL REFERENCES compras(id),
  numero        TEXT NOT NULL,
  documento     TEXT,
  observacoes   TEXT,
  estado        TEXT NOT NULL DEFAULT 'confirmada', -- confirmada | anulada
  utilizador_id TEXT REFERENCES utilizadores(id),
  operacao_id   TEXT UNIQUE,
  criado_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_rececoes_compra ON rececoes_compra (empresa_id, compra_id, criado_em);

CREATE TABLE IF NOT EXISTS rececoes_compra_itens (
  id                      TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  recepcao_id             TEXT NOT NULL REFERENCES rececoes_compra(id) ON DELETE CASCADE,
  item_compra_id          TEXT REFERENCES itens_compra(id),
  medicamento_id          TEXT NOT NULL REFERENCES medicamentos(id),
  quantidade_recebida     INTEGER NOT NULL DEFAULT 0,
  quantidade_em_falta     INTEGER NOT NULL DEFAULT 0,
  quantidade_danificada   INTEGER NOT NULL DEFAULT 0,
  preco_ordem_centavos    INTEGER NOT NULL DEFAULT 0,
  custo_unitario_centavos INTEGER NOT NULL DEFAULT 0,
  lote_id                 TEXT REFERENCES lotes(id),
  numero_lote             TEXT,
  data_fabrico            TEXT,
  data_validade           TEXT,
  local_stock_id          TEXT REFERENCES locais_stock(id)
);

CREATE TABLE IF NOT EXISTS faturas_fornecedor (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id         TEXT NOT NULL REFERENCES filiais(id),
  fornecedor_id     TEXT NOT NULL REFERENCES fornecedores(id),
  compra_id         TEXT REFERENCES compras(id),
  numero            TEXT NOT NULL,
  numero_fornecedor TEXT,
  data_emissao      TEXT NOT NULL,
  data_vencimento   TEXT,
  subtotal_centavos INTEGER NOT NULL DEFAULT 0,
  desconto_centavos INTEGER NOT NULL DEFAULT 0,
  imposto_centavos  INTEGER NOT NULL DEFAULT 0,
  total_centavos    INTEGER NOT NULL DEFAULT 0,
  estado_pagamento  TEXT NOT NULL DEFAULT 'pendente', -- pendente | parcial | paga | anulada
  anexo_nome        TEXT,
  anexo_referencia  TEXT,
  observacoes       TEXT,
  utilizador_id     TEXT REFERENCES utilizadores(id),
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em    TEXT
);
CREATE INDEX IF NOT EXISTS idx_faturas_forn_empresa ON faturas_fornecedor (empresa_id, fornecedor_id, data_emissao);

CREATE TABLE IF NOT EXISTS faturas_fornecedor_itens (
  id                      TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  fatura_id               TEXT NOT NULL REFERENCES faturas_fornecedor(id) ON DELETE CASCADE,
  medicamento_id          TEXT REFERENCES medicamentos(id),
  descricao               TEXT,
  quantidade              INTEGER NOT NULL DEFAULT 1,
  preco_unitario_centavos INTEGER NOT NULL DEFAULT 0,
  desconto_centavos       INTEGER NOT NULL DEFAULT 0,
  iva_percentagem         REAL NOT NULL DEFAULT 0,
  total_centavos          INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS pagamentos_fornecedor (
  id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id    TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id     TEXT NOT NULL REFERENCES filiais(id),
  fatura_id     TEXT NOT NULL REFERENCES faturas_fornecedor(id),
  fornecedor_id TEXT NOT NULL REFERENCES fornecedores(id),
  valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
  data_pagamento TEXT NOT NULL,
  metodo        TEXT NOT NULL DEFAULT 'dinheiro',
  referencia    TEXT,
  comprovativo  TEXT,
  estado        TEXT NOT NULL DEFAULT 'registado', -- registado | anulado
  motivo_anulacao TEXT,
  operacao_id   TEXT UNIQUE,
  utilizador_id TEXT REFERENCES utilizadores(id),
  criado_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  anulado_em    TEXT
);
CREATE INDEX IF NOT EXISTS idx_pagforn_empresa ON pagamentos_fornecedor (empresa_id, fornecedor_id, data_pagamento);

CREATE TABLE IF NOT EXISTS devolucoes_fornecedor (
  id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id    TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id     TEXT NOT NULL REFERENCES filiais(id),
  fornecedor_id TEXT NOT NULL REFERENCES fornecedores(id),
  compra_id     TEXT REFERENCES compras(id),
  fatura_id     TEXT REFERENCES faturas_fornecedor(id),
  numero        TEXT NOT NULL,
  motivo_tipo   TEXT NOT NULL, -- danificado | incorrecto | fora_validade | recolhido | outro
  motivo        TEXT NOT NULL,
  documento     TEXT,
  estado        TEXT NOT NULL DEFAULT 'registada', -- registada | anulada
  total_centavos INTEGER NOT NULL DEFAULT 0,
  operacao_id   TEXT UNIQUE,
  utilizador_id TEXT REFERENCES utilizadores(id),
  criado_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_devol_forn_empresa ON devolucoes_fornecedor (empresa_id, fornecedor_id, criado_em);

CREATE TABLE IF NOT EXISTS devolucoes_fornecedor_itens (
  id                      TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  devolucao_id            TEXT NOT NULL REFERENCES devolucoes_fornecedor(id) ON DELETE CASCADE,
  medicamento_id          TEXT NOT NULL REFERENCES medicamentos(id),
  lote_id                 TEXT REFERENCES lotes(id),
  quantidade              INTEGER NOT NULL CHECK (quantidade > 0),
  custo_unitario_centavos INTEGER NOT NULL DEFAULT 0,
  total_centavos          INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS compras_eventos (
  id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id      TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  entidade        TEXT NOT NULL, -- requisicao | ordem | recepcao | fatura | pagamento | devolucao
  entidade_id     TEXT NOT NULL,
  acao            TEXT NOT NULL,
  estado_anterior TEXT,
  estado_novo     TEXT,
  detalhe         TEXT,
  utilizador_id   TEXT REFERENCES utilizadores(id),
  utilizador_nome TEXT,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_compras_eventos ON compras_eventos (empresa_id, entidade, entidade_id, criado_em);

/* ==========================================================================
   FASE 7 — VENDAS, POS E ATENDIMENTO FARMACEUTICO
   Vendas continuam em `vendas`/`itens_venda`/`pagamentos`; aqui ficam as
   vendas em espera, devolucoes parciais, eventos e configuracao do POS.
   ========================================================================== */

CREATE TABLE IF NOT EXISTS configuracoes_pos (
  empresa_id            TEXT PRIMARY KEY REFERENCES empresas(id) ON DELETE CASCADE,
  limite_desconto_pct   REAL NOT NULL DEFAULT 10,
  metodos_pagamento     TEXT NOT NULL DEFAULT '["dinheiro","transferencia","multicaixa","multicaixa_express","tpa","cartao","credito"]',
  validade_receita_dias INTEGER NOT NULL DEFAULT 30,
  actualizado_em        TEXT
);

CREATE TABLE IF NOT EXISTS vendas_espera (
  id             TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id     TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id      TEXT NOT NULL REFERENCES filiais(id),
  utilizador_id  TEXT REFERENCES utilizadores(id),
  cliente_id     TEXT REFERENCES clientes(id),
  referencia     TEXT NOT NULL,
  estado         TEXT NOT NULL DEFAULT 'em_espera', -- em_espera | retomada | cancelada
  itens          TEXT NOT NULL,       -- JSON com medicamento, quantidade e preco
  desconto_centavos INTEGER NOT NULL DEFAULT 0,
  total_estimado_centavos INTEGER NOT NULL DEFAULT 0,
  observacoes    TEXT,
  retomada_por   TEXT REFERENCES utilizadores(id),
  retomada_em    TEXT,
  motivo_cancelamento TEXT,
  criado_em      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_vendas_espera ON vendas_espera (empresa_id, estado, criado_em);

CREATE TABLE IF NOT EXISTS devolucoes_venda (
  id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id    TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id     TEXT NOT NULL REFERENCES filiais(id),
  venda_id      TEXT NOT NULL REFERENCES vendas(id),
  numero        TEXT NOT NULL,
  tipo          TEXT NOT NULL DEFAULT 'parcial', -- total | parcial
  motivo        TEXT NOT NULL,
  documento     TEXT,
  estado        TEXT NOT NULL DEFAULT 'registada', -- registada | anulada
  total_centavos INTEGER NOT NULL DEFAULT 0,
  operacao_id   TEXT UNIQUE,
  utilizador_id TEXT REFERENCES utilizadores(id),
  criado_em     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_devol_venda ON devolucoes_venda (empresa_id, venda_id, criado_em);

CREATE TABLE IF NOT EXISTS devolucoes_venda_itens (
  id               TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  devolucao_id     TEXT NOT NULL REFERENCES devolucoes_venda(id) ON DELETE CASCADE,
  item_venda_id    TEXT REFERENCES itens_venda(id),
  medicamento_id   TEXT NOT NULL REFERENCES medicamentos(id),
  lote_id          TEXT REFERENCES lotes(id),
  quantidade       INTEGER NOT NULL CHECK (quantidade > 0),
  valor_centavos   INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS vendas_eventos (
  id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id      TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  venda_id        TEXT NOT NULL REFERENCES vendas(id) ON DELETE CASCADE,
  acao            TEXT NOT NULL,
  detalhe         TEXT,
  utilizador_id   TEXT REFERENCES utilizadores(id),
  utilizador_nome TEXT,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_vendas_eventos ON vendas_eventos (empresa_id, venda_id, criado_em);


/* ==========================================================================
   FASE 8 — CRM DE CLIENTES, FIDELIZACAO, COMUNICACOES E PRIVACIDADE
   ========================================================================== */

CREATE TABLE IF NOT EXISTS clientes_documentos (
  id             TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id     TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  cliente_id     TEXT NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  nome           TEXT NOT NULL,
  tipo           TEXT NOT NULL DEFAULT 'outro',
  finalidade     TEXT NOT NULL,
  conteudo       TEXT,
  tamanho_bytes  INTEGER NOT NULL DEFAULT 0,
  autorizado_por TEXT REFERENCES utilizadores(id),
  activo         INTEGER NOT NULL DEFAULT 1,
  criado_em      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_clientes_documentos ON clientes_documentos (empresa_id, cliente_id, activo);

CREATE TABLE IF NOT EXISTS fidelizacao_config (
  empresa_id            TEXT PRIMARY KEY REFERENCES empresas(id) ON DELETE CASCADE,
  activo                INTEGER NOT NULL DEFAULT 0,
  pontos_por_1000_kz    REAL NOT NULL DEFAULT 1,
  valor_ponto_centavos  INTEGER NOT NULL DEFAULT 0,
  validade_dias         INTEGER NOT NULL DEFAULT 365,
  minimo_resgate        INTEGER NOT NULL DEFAULT 100,
  actualizado_em        TEXT
);

CREATE TABLE IF NOT EXISTS fidelizacao_movimentos (
  id             TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id     TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  cliente_id     TEXT NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  venda_id       TEXT REFERENCES vendas(id),
  tipo           TEXT NOT NULL, -- acumulacao | resgate | reversao_anulacao | reversao_devolucao | expiracao | ajuste
  pontos         INTEGER NOT NULL,
  motivo         TEXT,
  referencia_tipo TEXT,
  referencia_id  TEXT,
  utilizador_id  TEXT REFERENCES utilizadores(id),
  criado_em      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_fidel_mov_cliente ON fidelizacao_movimentos (empresa_id, cliente_id, criado_em);
CREATE UNIQUE INDEX IF NOT EXISTS idx_fidel_mov_unico
  ON fidelizacao_movimentos (empresa_id, venda_id, tipo, referencia_id);

CREATE TABLE IF NOT EXISTS fidelizacao_recompensas (
  id               TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id       TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  nome             TEXT NOT NULL,
  descricao        TEXT,
  pontos           INTEGER NOT NULL CHECK (pontos > 0),
  desconto_centavos INTEGER NOT NULL DEFAULT 0,
  activo           INTEGER NOT NULL DEFAULT 1,
  criado_em        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS fidelizacao_resgates (
  id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  cliente_id        TEXT NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  recompensa_id     TEXT REFERENCES fidelizacao_recompensas(id),
  pontos            INTEGER NOT NULL,
  desconto_centavos INTEGER NOT NULL DEFAULT 0,
  codigo            TEXT NOT NULL,
  estado            TEXT NOT NULL DEFAULT 'disponivel', -- disponivel | utilizado | anulado
  venda_id          TEXT REFERENCES vendas(id),
  utilizador_id     TEXT REFERENCES utilizadores(id),
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  utilizado_em      TEXT
);
CREATE INDEX IF NOT EXISTS idx_fidel_resgates ON fidelizacao_resgates (empresa_id, cliente_id, estado);

CREATE TABLE IF NOT EXISTS comunicacoes_cliente (
  id             TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id     TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  cliente_id     TEXT NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  canal          TEXT NOT NULL, -- telefone | email | whatsapp | sms | presencial
  direccao       TEXT NOT NULL DEFAULT 'saida', -- entrada | saida
  assunto        TEXT,
  mensagem       TEXT NOT NULL,
  campanha       INTEGER NOT NULL DEFAULT 0,
  estado         TEXT NOT NULL DEFAULT 'registado', -- registado | enviado | falhou | cancelado
  consentimento  INTEGER NOT NULL DEFAULT 0,
  integracao     TEXT,
  erro           TEXT,
  utilizador_id  TEXT REFERENCES utilizadores(id),
  criado_em      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  enviado_em     TEXT
);
CREATE INDEX IF NOT EXISTS idx_comunicacoes_cliente ON comunicacoes_cliente (empresa_id, cliente_id, criado_em);

CREATE TABLE IF NOT EXISTS consentimentos_cliente (
  id             TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id     TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  cliente_id     TEXT NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  tipo           TEXT NOT NULL, -- comercial | dados | documentos
  accao          TEXT NOT NULL, -- concedido | revogado
  finalidade     TEXT NOT NULL,
  canal          TEXT,
  utilizador_id  TEXT REFERENCES utilizadores(id),
  criado_em      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_consentimentos_cliente ON consentimentos_cliente (empresa_id, cliente_id, criado_em);

CREATE TABLE IF NOT EXISTS clientes_acessos (
  id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id      TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  cliente_id      TEXT NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
  utilizador_id   TEXT REFERENCES utilizadores(id),
  utilizador_nome TEXT,
  acao            TEXT NOT NULL,
  detalhe         TEXT,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_clientes_acessos ON clientes_acessos (empresa_id, cliente_id, criado_em);

CREATE TABLE IF NOT EXISTS configuracoes_privacidade (
  empresa_id        TEXT PRIMARY KEY REFERENCES empresas(id) ON DELETE CASCADE,
  retencao_meses    INTEGER NOT NULL DEFAULT 60,
  finalidade_padrao TEXT,
  actualizado_em    TEXT
);


/* Codigo de cliente automatico tambem para importacoes que nao passam pelo servico. */
CREATE TRIGGER IF NOT EXISTS trg_clientes_codigo_automatico
AFTER INSERT ON clientes
WHEN NEW.codigo_cliente IS NULL OR NEW.codigo_cliente = ''
BEGIN
  UPDATE clientes
     SET codigo_cliente = 'CLI-' || UPPER(SUBSTR(REPLACE(NEW.id, '-', ''), 1, 8))
   WHERE id = NEW.id;
END;

/* ==========================================================================
   PORTAL FS TRADING — administracao global separada das farmacias
   ========================================================================== */

CREATE TABLE IF NOT EXISTS administradores_plataforma (
  utilizador_id     TEXT PRIMARY KEY REFERENCES utilizadores(id) ON DELETE CASCADE,
  empresa_id        TEXT NOT NULL REFERENCES empresas(id) ON DELETE RESTRICT,
  papel             TEXT NOT NULL DEFAULT 'superadministrador',
  ativo             INTEGER NOT NULL DEFAULT 1,
  mfa_habilitado    INTEGER NOT NULL DEFAULT 0,
  mfa_segredo       TEXT,
  mfa_pendente      TEXT,
  criado_em         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  criado_por        TEXT REFERENCES utilizadores(id),
  actualizado_em    TEXT
);
CREATE INDEX IF NOT EXISTS idx_admin_plataforma_empresa ON administradores_plataforma (empresa_id, ativo);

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

CREATE TABLE IF NOT EXISTS integracoes_plataforma (
  id                TEXT PRIMARY KEY,
  nome              TEXT NOT NULL,
  tipo              TEXT NOT NULL, -- pagamentos | email | sms | armazenamento | outro
  estado            TEXT NOT NULL DEFAULT 'inactiva', -- activa | inactiva | erro
  url               TEXT,
  configuracao      TEXT, -- JSON sem credenciais
  criado_em         TEXT NOT NULL,
  actualizado_em    TEXT
);

CREATE TABLE IF NOT EXISTS configuracoes_plataforma (
  chave             TEXT PRIMARY KEY,
  valor             TEXT,
  actualizado_em    TEXT,
  actualizado_por   TEXT REFERENCES utilizadores(id)
);

/* O indice idx_empresas_tipo e criado em db.js depois de garantir a coluna
   tipo em bases antigas; criar aqui falharia antes da migracao. */



/* -------------------------------------------------------------------------- */
/* Impressoes e exportacoes PDF de documentos fiscais (primeira via / reimpressao). */
/* -------------------------------------------------------------------------- */
CREATE TABLE IF NOT EXISTS documentos_fiscais_impressoes (
  id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  documento_id    TEXT NOT NULL REFERENCES documentos_fiscais(id) ON DELETE CASCADE,
  empresa_id      TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  via             INTEGER NOT NULL DEFAULT 1,
  formato         TEXT NOT NULL,        -- a4 | termica80 | termica58 | pdf
  acao            TEXT NOT NULL DEFAULT 'impressao',  -- impressao | exportacao_pdf
  utilizador_id   TEXT REFERENCES utilizadores(id),
  utilizador_nome TEXT,
  ip              TEXT,
  criado_em       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_doc_impressoes_doc ON documentos_fiscais_impressoes (documento_id, criado_em);
CREATE INDEX IF NOT EXISTS idx_doc_impressoes_empresa ON documentos_fiscais_impressoes (empresa_id, criado_em);

/* --------------------------- MENSAGENS FS TRADING --------------------------- */
CREATE TABLE IF NOT EXISTS mensagens_fs (
  id TEXT PRIMARY KEY,
  empresa_id TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  titulo TEXT NOT NULL,
  conteudo TEXT NOT NULL,
  prioridade TEXT NOT NULL DEFAULT 'normal',
  destinatario_tipo TEXT NOT NULL DEFAULT 'todas',
  destinatario_ids TEXT,
  estado TEXT NOT NULL DEFAULT 'rascunho',
  corrigida_por_id TEXT,
  criado_por_id TEXT NOT NULL,
  criado_por_nome TEXT,
  criado_em TEXT NOT NULL,
  enviado_em TEXT,
  actualizado_em TEXT
);
CREATE INDEX IF NOT EXISTS idx_mensagens_fs_empresa ON mensagens_fs (empresa_id, criado_em);
CREATE INDEX IF NOT EXISTS idx_mensagens_fs_estado ON mensagens_fs (empresa_id, estado);

CREATE TABLE IF NOT EXISTS mensagens_fs_leituras (
  id TEXT PRIMARY KEY,
  mensagem_id TEXT NOT NULL REFERENCES mensagens_fs(id) ON DELETE CASCADE,
  empresa_id TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  lido INTEGER NOT NULL DEFAULT 0,
  lido_em TEXT,
  UNIQUE(mensagem_id, empresa_id)
);
CREATE INDEX IF NOT EXISTS idx_mensagens_fs_leituras_msg ON mensagens_fs_leituras (mensagem_id);
CREATE INDEX IF NOT EXISTS idx_mensagens_fs_leituras_empresa ON mensagens_fs_leituras (empresa_id, lido);

CREATE TABLE IF NOT EXISTS mensagens_fs_respostas (
  id TEXT PRIMARY KEY,
  mensagem_id TEXT NOT NULL REFERENCES mensagens_fs(id) ON DELETE CASCADE,
  empresa_id TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  utilizador_id TEXT NOT NULL,
  utilizador_nome TEXT,
  conteudo TEXT NOT NULL,
  criado_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mensagens_fs_respostas_msg ON mensagens_fs_respostas (mensagem_id, criado_em);

-- ---------------------------------------------------------------------------
-- GESTÃO DE OCORRÊNCIAS DE VENDAS
-- Correcções, trocas e devoluções com pedido, aprovação e rasto completo.
-- A venda original nunca é alterada: as operações geram documentos ligados.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ocorrencias_venda (
  id                         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  empresa_id                 TEXT NOT NULL REFERENCES empresas(id) ON DELETE CASCADE,
  filial_id                  TEXT NOT NULL REFERENCES filiais(id),
  venda_id                   TEXT NOT NULL REFERENCES vendas(id),
  numero                     TEXT NOT NULL,
  tipo                       TEXT NOT NULL, -- correcao | troca | devolucao
  estado                     TEXT NOT NULL DEFAULT 'pendente', -- pendente | executada | rejeitada
  motivo                     TEXT NOT NULL,
  descricao                  TEXT,
  total_devolvido_centavos   INTEGER NOT NULL DEFAULT 0,
  total_novo_centavos        INTEGER NOT NULL DEFAULT 0,
  diferenca_centavos         INTEGER NOT NULL DEFAULT 0, -- >0 a pagar, <0 a reembolsar
  metodo                     TEXT,
  pagamento_centavos         INTEGER NOT NULL DEFAULT 0,
  reembolso_centavos         INTEGER NOT NULL DEFAULT 0,
  reembolso_estado           TEXT NOT NULL DEFAULT 'nao_aplicavel', -- nao_aplicavel | pendente | confirmado
  devolucao_id               TEXT REFERENCES devolucoes_venda(id),
  venda_nova_id              TEXT REFERENCES vendas(id),
  solicitado_por             TEXT REFERENCES utilizadores(id),
  solicitado_nome            TEXT,
  decidido_por               TEXT REFERENCES utilizadores(id),
  decidido_nome              TEXT,
  decidido_em                TEXT,
  observacoes                TEXT,
  operacao_id                TEXT,
  criado_em                  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_em             TEXT
);
CREATE INDEX IF NOT EXISTS idx_ocorrencias_empresa ON ocorrencias_venda (empresa_id, filial_id, criado_em);
CREATE INDEX IF NOT EXISTS idx_ocorrencias_venda ON ocorrencias_venda (venda_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ocorrencias_operacao ON ocorrencias_venda (empresa_id, operacao_id);

CREATE TABLE IF NOT EXISTS ocorrencias_venda_itens (
  id                      TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  ocorrencia_id           TEXT NOT NULL REFERENCES ocorrencias_venda(id) ON DELETE CASCADE,
  papel                   TEXT NOT NULL DEFAULT 'devolvido', -- devolvido | novo
  item_venda_id           TEXT REFERENCES itens_venda(id),
  medicamento_id          TEXT NOT NULL REFERENCES medicamentos(id),
  lote_id                 TEXT REFERENCES lotes(id),
  quantidade              INTEGER NOT NULL CHECK (quantidade > 0),
  preco_unitario_centavos INTEGER NOT NULL DEFAULT 0,
  total_centavos          INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_ocorrencias_itens ON ocorrencias_venda_itens (ocorrencia_id);
