import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.join(aqui, "..");

const caminhoDb = process.env.FARMGEST_DB
  ? path.resolve(process.cwd(), process.env.FARMGEST_DB)
  : path.join(raiz, "data", "farmgest.db");

fs.mkdirSync(path.dirname(caminhoDb), { recursive: true });

export const db = new DatabaseSync(caminhoDb);
export const caminhoBaseDados = caminhoDb;

db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");
db.exec(fs.readFileSync(path.join(aqui, "schema.sql"), "utf8"));

/** Garante colunas novas em bases de dados criadas por versoes anteriores. */
function garantirColuna(tabela, coluna, definicao) {
  const colunas = db.prepare(`PRAGMA table_info(${tabela})`).all();
  if (!colunas.some((c) => c.name === coluna)) {
    db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${definicao}`);
  }
}

garantirColuna("empresas", "tipo", "TEXT NOT NULL DEFAULT 'farmacia'");
garantirColuna("empresas", "estado", "TEXT NOT NULL DEFAULT 'aprovada'");
/* Precificação por acréscimo sobre o custo, configurável por empresa. */
garantirColuna("empresas", "lucro_padrao_percentagem", "REAL NOT NULL DEFAULT 0");
garantirColuna("empresas", "arredondamento_preco_centavos", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("empresas", "arredondamento_modo", "TEXT NOT NULL DEFAULT 'nenhum'");
garantirColuna("categorias", "margem_percentagem", "REAL NOT NULL DEFAULT 0");
db.exec("UPDATE empresas SET estado = 'aprovada' WHERE estado IS NULL OR estado = '';");

garantirColuna("utilizadores", "email_confirmado", "INTEGER NOT NULL DEFAULT 0");
/* Meu Perfil */
garantirColuna("utilizadores", "avatar_url", "TEXT");
garantirColuna("utilizadores", "nome_apresentacao", "TEXT");
garantirColuna("utilizadores", "departamento", "TEXT");
garantirColuna("utilizadores", "idioma", "TEXT");
garantirColuna("utilizadores", "email_pendente", "TEXT");
garantirColuna("utilizadores", "token_email_pendente_hash", "TEXT");
garantirColuna("utilizadores", "token_email_pendente_expira_em", "TEXT");
garantirColuna("utilizadores", "token_confirmacao_hash", "TEXT");
garantirColuna("utilizadores", "token_expira_em", "TEXT");
garantirColuna("utilizadores", "tentativas_reenvio", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("utilizadores", "ultimo_reenvio_em", "TEXT");
// Utilizadores existentes (criados antes da confirmacao de email) sao considerados confirmados.
db.exec("UPDATE utilizadores SET email_confirmado = 1 WHERE token_confirmacao_hash IS NULL AND email_confirmado = 0;");

/* Facturacao: colunas adicionais no documento (adquirente completo, venda, pagamento). */
garantirColuna("documentos_fiscais", "adquirente_endereco", "TEXT");

/* FS TRADING facturacao: colunas adicionais no contribuinte fiscal. */
garantirColuna("contribuintes_fiscais", "nome_comercial", "TEXT");
garantirColuna("contribuintes_fiscais", "natureza_juridica", "TEXT");
garantirColuna("contribuintes_fiscais", "telefone", "TEXT");
garantirColuna("contribuintes_fiscais", "email", "TEXT");
garantirColuna("documentos_fiscais", "adquirente_telefone", "TEXT");
garantirColuna("documentos_fiscais", "adquirente_email", "TEXT");
garantirColuna("documentos_fiscais", "venda_id", "TEXT");
garantirColuna("documentos_fiscais", "forma_pagamento", "TEXT");

/* ETAPA 1 — membros internos da FS TRADING (migração incremental). */
garantirColuna("membros_empresa", "data_entrada", "TEXT");
garantirColuna("membros_empresa", "convidado_por", "TEXT");
garantirColuna("membros_empresa", "origem", "TEXT NOT NULL DEFAULT 'provisionamento'");
garantirColuna("administradores_plataforma", "papel", "TEXT NOT NULL DEFAULT 'superadministrador'");
db.exec("UPDATE membros_empresa SET data_entrada = criado_em WHERE data_entrada IS NULL;");

/* ETAPA 2 — registo self-service de membros FS TRADING. */
db.exec(`CREATE TABLE IF NOT EXISTS pedidos_registo_fs (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  email TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  telefone TEXT,
  funcao_pretendida TEXT,
  justificacao TEXT,
  estado TEXT NOT NULL DEFAULT 'pendente_confirmacao_email',
  email_confirmado_em TEXT,
  token_confirmacao_hash TEXT,
  token_expira_em TEXT,
  tentativas_reenvio INTEGER NOT NULL DEFAULT 0,
  ultimo_reenvio_em TEXT,
  papel_atribuido TEXT,
  permissoes_extra TEXT,
  aprovado_por TEXT,
  aprovado_em TEXT,
  rejeitado_por TEXT,
  rejeitado_em TEXT,
  motivo_decisao TEXT,
  suspensao_por TEXT,
  suspenso_em TEXT,
  revogado_por TEXT,
  revogado_em TEXT,
  utilizador_id TEXT,
  empresa_id TEXT,
  criado_em TEXT NOT NULL,
  actualizado_em TEXT NOT NULL,
  CHECK (estado IN ('pendente_confirmacao_email','email_confirmado','aprovado','rejeitado','suspenso','revogado'))
)`);
db.exec("CREATE INDEX IF NOT EXISTS idx_pedidos_registo_fs_email ON pedidos_registo_fs(email);");
db.exec("CREATE INDEX IF NOT EXISTS idx_pedidos_registo_fs_estado ON pedidos_registo_fs(estado);");
db.exec("CREATE INDEX IF NOT EXISTS idx_pedidos_registo_fs_token ON pedidos_registo_fs(token_confirmacao_hash);");

/* MFA — codigos de recuperacao (apenas hash). */
db.exec(`CREATE TABLE IF NOT EXISTS codigos_recuperacao_mfa (
  id TEXT PRIMARY KEY,
  utilizador_id TEXT NOT NULL,
  codigo_hash TEXT NOT NULL,
  usado_em TEXT,
  criado_em TEXT NOT NULL
)`);
db.exec("CREATE INDEX IF NOT EXISTS idx_mfa_recuperacao_utilizador ON codigos_recuperacao_mfa(utilizador_id);");

db.exec(`CREATE TABLE IF NOT EXISTS admin_notificacoes_lidas (
  utilizador_id TEXT NOT NULL,
  notificacao_id TEXT NOT NULL,
  lido_em TEXT NOT NULL,
  PRIMARY KEY (utilizador_id, notificacao_id)
)`);
db.exec("CREATE INDEX IF NOT EXISTS idx_admin_notificacoes_lidas_utilizador ON admin_notificacoes_lidas(utilizador_id, lido_em);");
db.exec("UPDATE membros_empresa SET origem = 'provisionamento' WHERE origem IS NULL;");

garantirColuna("medicamentos", "controlado", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("medicamentos", "stock_maximo", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("medicamentos", "categoria_controlo", "TEXT");
garantirColuna("medicamentos", "principio_activo", "TEXT");
garantirColuna("medicamentos", "apresentacao", "TEXT");
garantirColuna("medicamentos", "concentracao", "TEXT");
garantirColuna("medicamentos", "fabricante", "TEXT");
garantirColuna("medicamentos", "laboratorio", "TEXT");
garantirColuna("medicamentos", "pais_origem", "TEXT");
garantirColuna("medicamentos", "codigo_interno", "TEXT");
garantirColuna("medicamentos", "codigo_referencia", "TEXT");
garantirColuna("medicamentos", "registo_sanitario", "TEXT");
garantirColuna("medicamentos", "estado", "TEXT NOT NULL DEFAULT 'activo'");
garantirColuna("medicamentos", "margem_percentagem", "REAL NOT NULL DEFAULT 0");
garantirColuna("medicamentos", "percentagem_lucro", "REAL");
garantirColuna("medicamentos", "preco_ajustado_manualmente", "INTEGER NOT NULL DEFAULT 0");
/* 1 = classificação de dispensa validada explicitamente por um utilizador. */
garantirColuna("medicamentos", "dispensa_classificada", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("despesas", "pago", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("despesas", "data_pagamento", "TEXT");
garantirColuna("medicamento_precos_historico", "percentagem_lucro", "REAL");
garantirColuna("medicamento_precos_historico", "ajuste_manual", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("medicamentos", "desconto_maximo_percentagem", "REAL NOT NULL DEFAULT 0");
garantirColuna("medicamentos", "subcategoria", "TEXT");
garantirColuna("medicamentos", "classificacao_atc", "TEXT");
garantirColuna("medicamentos", "categoria_terapeutica", "TEXT");
garantirColuna("medicamentos", "conservacao", "TEXT");
garantirColuna("medicamentos", "informacao_seguranca", "TEXT");
garantirColuna("medicamentos", "data_actualizacao_seguranca", "TEXT");

/* Fase 6 — cadastro completo de fornecedores e encomendas com recepcao parcial. */
garantirColuna("fornecedores", "razao_social", "TEXT");
garantirColuna("fornecedores", "pais", "TEXT");
garantirColuna("fornecedores", "pessoa_contacto", "TEXT");
garantirColuna("fornecedores", "telefone_contacto", "TEXT");
garantirColuna("fornecedores", "condicoes_pagamento", "TEXT");
garantirColuna("fornecedores", "prazo_entrega_dias", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("fornecedores", "observacoes", "TEXT");

garantirColuna("compras", "requisicao_id", "TEXT");
garantirColuna("compras", "prazo_entrega", "TEXT");
garantirColuna("compras", "condicoes_pagamento", "TEXT");
garantirColuna("compras", "subtotal_centavos", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("compras", "desconto_centavos", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("compras", "imposto_centavos", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("compras", "aprovado_por", "TEXT");
garantirColuna("compras", "aprovado_em", "TEXT");
garantirColuna("compras", "actualizado_em", "TEXT");

garantirColuna("itens_compra", "quantidade_recebida", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("itens_compra", "quantidade_danificada", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("itens_compra", "desconto_centavos", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("itens_compra", "iva_percentagem", "REAL NOT NULL DEFAULT 0");

garantirColuna("lotes", "data_fabrico", "TEXT");
garantirColuna("lotes", "fornecedor_id", "TEXT");
garantirColuna("lotes", "origem_tipo", "TEXT");
garantirColuna("lotes", "origem_id", "TEXT");
garantirColuna("lotes", "estado_lote", "TEXT NOT NULL DEFAULT 'activo'");
garantirColuna("lotes", "recolhido_em", "TEXT");
garantirColuna("lotes", "quarentena_em", "TEXT");

/* Fase stock inteligente — armazéns, localizações, reservas e inventário. */
garantirColuna("fornecedores", "prazo_entrega_dias", "INTEGER NOT NULL DEFAULT 7");
garantirColuna("lotes", "data_entrada", "TEXT");
garantirColuna("lotes", "fabricante", "TEXT");
garantirColuna("lotes", "quantidade_recebida", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("lotes", "armazem_id", "TEXT");
garantirColuna("lotes", "local_stock_id", "TEXT");

garantirColuna("locais_stock", "armazem_id", "TEXT");
garantirColuna("locais_stock", "codigo", "TEXT");
garantirColuna("locais_stock", "corredor", "TEXT");
garantirColuna("locais_stock", "prateleira", "TEXT");
garantirColuna("locais_stock", "posicao", "TEXT");
garantirColuna("locais_stock", "responsavel_id", "TEXT");
garantirColuna("locais_stock", "actualizado_em", "TEXT");

garantirColuna("movimentos_stock", "armazem_id", "TEXT");
garantirColuna("movimentos_stock", "quantidade_antes", "INTEGER");
garantirColuna("movimentos_stock", "quantidade_depois", "INTEGER");
garantirColuna("movimentos_stock", "lote_estado", "TEXT");
garantirColuna("movimentos_stock", "transferencia_id", "TEXT");
garantirColuna("movimentos_stock", "inventario_id", "TEXT");
garantirColuna("movimentos_stock", "idempotencia_chave", "TEXT");

garantirColuna("inventarios_stock", "tipo", "TEXT NOT NULL DEFAULT 'geral'");
garantirColuna("inventarios_stock", "filtros", "TEXT");
garantirColuna("inventarios_stock", "contagem_cega", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("inventarios_stock", "aprovacao_id", "TEXT");
garantirColuna("inventarios_stock", "aprovado_por", "TEXT");
garantirColuna("inventarios_stock", "aprovado_em", "TEXT");

garantirColuna("inventarios_stock_itens", "armazem_id", "TEXT");
garantirColuna("inventarios_stock_itens", "codigo_barras", "TEXT");
garantirColuna("inventarios_stock_itens", "quantidade_primeira_contagem", "INTEGER");
garantirColuna("inventarios_stock_itens", "quantidade_segunda_contagem", "INTEGER");
garantirColuna("inventarios_stock_itens", "segunda_contagem_por", "TEXT");
garantirColuna("inventarios_stock_itens", "segunda_contagem_em", "TEXT");
garantirColuna("stock_control_aprovacoes", "dados", "TEXT");

db.exec("CREATE INDEX IF NOT EXISTS idx_mov_armazem ON movimentos_stock (empresa_id, filial_id, armazem_id);");
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_mov_idem ON movimentos_stock (empresa_id, idempotencia_chave) WHERE idempotencia_chave IS NOT NULL;");
db.exec("CREATE INDEX IF NOT EXISTS idx_reservas_disponibilidade ON reservas_stock (empresa_id, filial_id, medicamento_id, estado, expira_em);");
db.exec("CREATE INDEX IF NOT EXISTS idx_reservas_lote ON reservas_stock (lote_id, estado);");
db.exec("CREATE INDEX IF NOT EXISTS idx_transf_filial ON transferencias_stock (empresa_id, filial_id, estado, criado_em);");
db.exec("CREATE INDEX IF NOT EXISTS idx_inventarios_filial ON inventarios_stock (empresa_id, filial_id, estado);");

/*
 * Armazém principal por filial + localização por omissão.
 * A atribuição dos movimentos antigos ao armazém principal preserva as
 * quantidades e permite filtrar por localização sem reescrever o histórico.
 */
try {
  const filiais = db.prepare(
    `SELECT f.id, f.empresa_id, f.nome FROM filiais f
       JOIN empresas e ON e.id = f.empresa_id
      WHERE e.tipo = 'farmacia' AND e.ativo = 1`,
  ).all();
  const inserirArmazem = db.prepare(
    `INSERT OR IGNORE INTO armazens (id, empresa_id, filial_id, nome, codigo, tipo, criado_em, actualizado_em)
     VALUES (?,?,?,?,?,'principal',?,?)`,
  );
  const inserirLocal = db.prepare(
    `INSERT OR IGNORE INTO locais_stock (id, empresa_id, filial_id, nome, tipo, armazem_id, codigo, ativo, actualizado_em)
     VALUES (?,?,?,?, 'armazem', ?, 'PRINCIPAL', 1, ?)`,
  );
  const agora = new Date().toISOString();
  for (const filial of filiais) {
    const armazemId = `arm-${filial.id}`;
    const localId = `loc-${filial.id}`;
    inserirArmazem.run(armazemId, filial.empresa_id, filial.id, "Armazém principal", "PRINCIPAL", agora, agora);
    inserirLocal.run(localId, filial.empresa_id, filial.id, "Armazém principal", armazemId, agora);
    db.prepare(`UPDATE locais_stock SET armazem_id = ? WHERE empresa_id = ? AND filial_id = ? AND (armazem_id IS NULL OR armazem_id = '')`)
      .run(armazemId, filial.empresa_id, filial.id);
    db.prepare(`UPDATE movimentos_stock SET armazem_id = ? WHERE empresa_id = ? AND filial_id = ? AND (armazem_id IS NULL OR armazem_id = '')`)
      .run(armazemId, filial.empresa_id, filial.id);
  }
  db.exec(`UPDATE movimentos_stock SET local_stock_id = (
      SELECT id FROM locais_stock l
       WHERE l.empresa_id = movimentos_stock.empresa_id
         AND l.filial_id = movimentos_stock.filial_id
         AND l.armazem_id = movimentos_stock.armazem_id
       ORDER BY CASE WHEN l.codigo = 'PRINCIPAL' THEN 0 ELSE 1 END, l.nome LIMIT 1
    ) WHERE local_stock_id IS NULL AND armazem_id IS NOT NULL`);
  db.exec(`UPDATE lotes SET data_entrada = COALESCE(NULLIF(data_entrada,''), substr(criado_em,1,10)) WHERE data_entrada IS NULL OR data_entrada = ''`);
  db.exec(`UPDATE lotes SET quantidade_recebida = (
      SELECT COALESCE(SUM(ms.quantidade),0) FROM movimentos_stock ms
       WHERE ms.lote_id = lotes.id AND ms.tipo = 'entrada' AND ms.quantidade > 0
    ) WHERE COALESCE(quantidade_recebida,0) = 0`);
  db.exec(`UPDATE lotes SET fabricante = (
      SELECT NULLIF(m.fabricante,'') FROM medicamentos m WHERE m.id = lotes.medicamento_id
    ) WHERE (fabricante IS NULL OR fabricante = '')`);
} catch (e) {
  console.warn("[migracao] stock inteligente:", e?.message ?? e);
}

/* RBAC granular — revogacao de sessoes, permissoes individuais, auditoria. */
garantirColuna("utilizadores", "sessoes_revogadas_em", "TEXT");
garantirColuna("membros_empresa", "permissoes_extra", "TEXT NOT NULL DEFAULT '[]'");
garantirColuna("membros_empresa", "permissoes_justificacao", "TEXT");
garantirColuna("registos_auditoria", "papel", "TEXT");
garantirColuna("registos_auditoria", "permissao", "TEXT");
garantirColuna("registos_auditoria", "resultado", "TEXT");

db.exec("CREATE INDEX IF NOT EXISTS idx_auditoria_utilizador ON registos_auditoria (empresa_id, utilizador_id, criado_em);");
db.exec("CREATE INDEX IF NOT EXISTS idx_auditoria_resultado ON registos_auditoria (empresa_id, resultado, criado_em);");

db.exec(`CREATE TRIGGER IF NOT EXISTS proteger_auditoria_update
BEFORE UPDATE ON registos_auditoria
BEGIN
  SELECT RAISE(ABORT, 'registos_auditoria sao imutaveis');
END;`);
db.exec(`CREATE TRIGGER IF NOT EXISTS proteger_auditoria_delete
BEFORE DELETE ON registos_auditoria
BEGIN
  SELECT RAISE(ABORT, 'registos_auditoria sao imutaveis');
END;`);

/* Fase 7 — POS, vendas em espera, devolucoes e emissao documental. */
garantirColuna("medicamentos", "imagem_url", "TEXT");

garantirColuna("vendas", "observacoes", "TEXT");
garantirColuna("vendas", "receita_id", "TEXT");
garantirColuna("vendas", "documento_fiscal_id", "TEXT");
garantirColuna("vendas", "estado_pagamento", "TEXT NOT NULL DEFAULT 'confirmado'");
garantirColuna("vendas", "devolvida_centavos", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("vendas", "anulacao_documento", "TEXT");

garantirColuna("itens_venda", "regime_codigo", "TEXT");
garantirColuna("itens_venda", "quantidade_devolvida", "INTEGER NOT NULL DEFAULT 0");

garantirColuna("pagamentos", "estado", "TEXT NOT NULL DEFAULT 'confirmado'");
garantirColuna("pagamentos", "referencia_estado", "TEXT");
garantirColuna("pagamentos", "confirmado_em", "TEXT");
garantirColuna("pagamentos", "confirmado_por", "TEXT");
garantirColuna("pagamentos", "comprovativo", "TEXT");

/* Fase 8 — CRM, fidelizacao, comunicacoes e privacidade. */
garantirColuna("clientes", "codigo_cliente", "TEXT");
garantirColuna("clientes", "sexo", "TEXT");
garantirColuna("clientes", "municipio", "TEXT");
garantirColuna("clientes", "provincia", "TEXT");
garantirColuna("clientes", "pais", "TEXT NOT NULL DEFAULT 'Angola'");
garantirColuna("clientes", "observacoes_administrativas", "TEXT");
garantirColuna("clientes", "preferencias_atendimento", "TEXT");
garantirColuna("clientes", "estado_relacionamento", "TEXT NOT NULL DEFAULT 'activo'");
garantirColuna("clientes", "consentimento_comercial", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("clientes", "consentimento_comercial_em", "TEXT");
garantirColuna("clientes", "consentimento_dados", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("clientes", "consentimento_dados_em", "TEXT");
garantirColuna("clientes", "finalidade_dados", "TEXT");
garantirColuna("clientes", "canais_comunicacao", "TEXT NOT NULL DEFAULT '[]'");
garantirColuna("clientes", "fidelizacao_inscrito", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("clientes", "anonimizado", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("clientes", "actualizado_em", "TEXT");
garantirColuna("clientes", "alergias", "TEXT");
garantirColuna("clientes", "alertas_clinicos", "TEXT");
garantirColuna("clientes", "criado_por", "TEXT");
garantirColuna("clientes", "actualizado_por", "TEXT");
garantirColuna("clientes", "documento_tipo", "TEXT");
garantirColuna("clientes", "documento_numero", "TEXT");

try {
  db.prepare(
    `UPDATE clientes SET codigo_cliente = 'CLI-' || UPPER(SUBSTR(REPLACE(id, '-', ''), 1, 8))
      WHERE codigo_cliente IS NULL OR codigo_cliente = ''`,
  ).run();
} catch {
  /* base antiga sem a coluna: a migracao acima cria-a antes deste UPDATE */
}

// Seed de categorias de ajuda, se vazio.
try {
  const n = db.prepare(`SELECT COUNT(*) AS n FROM ajuda_categorias`).get().n;
  if (Number(n) === 0) {
    const cats = [
      ["Primeiros passos", "Introdução e configuração inicial."],
      ["Acesso e autenticação", "Login, recuperação, permissões."],
      ["Dashboard", "Painel e navegação."],
      ["Utilizadores e permissões", "Gestão de contas."],
      ["Produtos e medicamentos", "Catálogo."],
      ["Stock e inventários", "Movimentos de stock."],
      ["Lotes e validade", "Controlo de lotes."],
      ["Compras e fornecedores", "Aprovisionamento."],
      ["Clientes e pacientes", "CRM."],
      ["Receitas médicas", "Dispensa."],
      ["Vendas e POS", "Atendimento."],
      ["Facturação", "Documentos fiscais."],
      ["Tesouraria", "Caixas e pagamentos."],
      ["Contabilidade", "Lançamentos."],
      ["Recursos Humanos", "Funcionários."],
      ["Relatórios", "Análises."],
      ["Gestão de filiais", "Multi-farmácia."],
      ["Segurança", "Protecção de dados."],
      ["Resolução de problemas", "Erros comuns."],
      ["Administração FS TRADING", "Portal FS."],
    ];
    const stmt = db.prepare(`INSERT INTO ajuda_categorias (id, nome, descricao, ordem, ativo, criado_em) VALUES (?,?,?,?,1,?)`);
    cats.forEach((c, i) => stmt.run(crypto.randomUUID().replace(/-/g, ""), c[0], c[1], i + 1, new Date().toISOString()));
  }
} catch { /* tabela pode não existir ainda em migrações antigas */ }

// Seed de artigos de ajuda reais (revistos) a partir do manual oficial.
try {
  const n = db.prepare(`SELECT COUNT(*) AS n FROM ajuda_artigos`).get().n;
  if (Number(n) === 0) {
    const cat = (nome) => db.prepare(`SELECT id FROM ajuda_categorias WHERE nome = ?`).get(nome)?.id ?? null;
    const artigos = [
      {
        titulo: "Como iniciar sessão no LUGAFARMA",
        descricao: "Acesso à plataforma por farmácia e por administração FS TRADING.",
        conteudo: "1. Abrir o navegador e aceder ao endereço da farmácia.\n2. Clicar em Entrar.\n3. Introduzir e-mail e palavra-passe.\n4. Clicar em Entrar.\n\nPara o portal FS TRADING, aceder a /admin/entrar com a conta provisionada.\n\nProblemas frequentes:\n- Credenciais inválidas: verificar e-mail e palavra-passe e confirmar que a conta está activa.\n- Sessão expirada: voltar a entrar.\n- Conta sem permissões: contactar o administrador da farmácia.",
        palavras: "login entrar sessao recuperar palavra-passe",
        modulo: "/entrar",
        categoria: "Acesso e autenticação",
      },
      {
        titulo: "Realizar uma venda no POS",
        descricao: "Passo a passo para atendimento no ponto de venda.",
        conteudo: "1. Abrir caixa (se necessário).\n2. Pesquisar medicamento por nome ou código de barras.\n3. Adicionar à venda (quantidade, lote).\n4. Associar cliente/paciente e receita (se aplicável).\n5. Aplicar desconto dentro do limite configurado.\n6. Seleccionar método de pagamento.\n7. Confirmar venda (documento fiscal emitido).\n\nVendas em espera: guardar para retomar mais tarde.\nDevoluções: registar devolução parcial/total com motivo.",
        palavras: "pos venda caixa pagamento documento fiscal",
        modulo: "/app/pos",
        categoria: "Vendas e POS",
      },
      {
        titulo: "Controlo de stock e movimentos",
        descricao: "O stock é calculado a partir do livro de movimentos.",
        conteudo: "O stock é calculado a partir do livro de movimentos (entradas, saídas, transferências, ajustes, devoluções, perdas).\n\nOperações disponíveis:\n- Entrada (compra/recepção).\n- Saída (venda).\n- Transferência entre filiais/locais.\n- Ajuste (inventário).\n- Perda/baixa.\n\nCuidados: não editar movimentos directamente; usar as operações oficiais.",
        palavras: "stock movimentos inventario ajuste perda",
        modulo: "/app/stock",
        categoria: "Stock e inventários",
      },
      {
        titulo: "Lotes e validade",
        descricao: "Registo de lotes e alertas de validade.",
        conteudo: "Funcionalidades:\n- Registo de número de lote e data de validade.\n- Alertas de validade próxima/expirada.\n- Bloqueio de lote (quarentena).\n\nCuidados: vender sempre o lote com validade mais próxima (FEFO).",
        palavras: "lote validade alerta fefo quarentena",
        modulo: "/app/lotes",
        categoria: "Lotes e validade",
      },
      {
        titulo: "Compras e fornecedores",
        descricao: "Fluxo de aprovisionamento.",
        conteudo: "Fornecedores: criar/editar fornecedor (nome, NIF, contactos, condições de pagamento).\n\nFluxo de compras: Requisição → Encomenda (compra) → Recepção (parcial possível) → Factura de fornecedor → Pagamento → Devolução.\n\nRecepção: abrir a encomenda, registar quantidades recebidas/danificadas/em falta, indicar número de lote e validade, confirmar (movimento de stock gerado).",
        palavras: "compras fornecedores requisicao recepcao",
        modulo: "/app/compras",
        categoria: "Compras e fornecedores",
      },
      {
        titulo: "Gestão de utilizadores e permissões",
        descricao: "Criação de contas e atribuição de papéis.",
        conteudo: "Passo a passo:\n1. Clicar em Novo utilizador.\n2. Preencher nome, e-mail, telefone, papel.\n3. (Opcional) atribuir filiais específicas.\n4. Guardar.\n\nCampos:\n- Nome: nome completo.\n- E-mail: identificador de login (único).\n- Papel: farmacêutico, técnico, operador de caixa, contabilista, gerente.\n- Filiais: se vazio, acesso a todas as filiais da empresa.\n\nPapéis e permissões extra são auditados; não conceder sem necessidade.",
        palavras: "utilizadores permissoes papel filial",
        modulo: "/app/utilizadores",
        categoria: "Utilizadores e permissões",
      },
      {
        titulo: "Facturação e documentos fiscais",
        descricao: "Emissão e anulação de documentos.",
        conteudo: "Documentos fiscais com séries e numeração sequencial. Eventos imutáveis.\n\nAnulação: emitir nota de crédito.\n\nCuidados: documentos fiscais não são eliminados, apenas anulados.\n\nNota: o LUGAFARMA não afirma possuir certificação AGT; o estado de validação é configurável e os campos de certificado ficam vazios até comprovativo oficial.",
        palavras: "faturacao documento fiscal serie anulacao agt",
        modulo: "/app/faturacao",
        categoria: "Facturação",
      },
      {
        titulo: "Resolução de problemas frequentes",
        descricao: "Soluções para situações comuns.",
        conteudo: "| Problema | Solução |\n|---|---|\n| Não consigo entrar | Verificar credenciais; recuperar palavra-passe; contactar suporte. |\n| Sessão expirada | Voltar a entrar. |\n| Stock incorrecto | Verificar movimentos; registar ajuste de inventário. |\n| Lote bloqueado | Contactar farmacêutico responsável. |\n| Documento fiscal com erro | Emitir nota de crédito. |\n| Página lenta | Verificar ligação à internet; actualizar navegador. |",
        palavras: "problemas solucoes erros",
        modulo: "/ajuda",
        categoria: "Resolução de problemas",
      },
    ];
    const stmt = db.prepare(`INSERT INTO ajuda_artigos (id, categoria_id, titulo, descricao, conteudo, palavras_chave, modulo, estado, versao_sistema, autor, criado_em, actualizado_em) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
    const agora = new Date().toISOString();
    for (const a of artigos) {
      stmt.run(
        crypto.randomUUID().replace(/-/g, ""),
        cat(a.categoria),
        a.titulo,
        a.descricao,
        a.conteudo,
        a.palavras,
        a.modulo,
        "publicado",
        "1.0.0",
        "FS TRADING — Soluções Inteligentes",
        agora,
        agora,
      );
    }
  }
} catch { /* tabela pode não existir */ }

// Seed adicional de artigos revistos (restantes capítulos do manual oficial).
try {
  const cat = (nome) => db.prepare(`SELECT id FROM ajuda_categorias WHERE nome = ?`).get(nome)?.id ?? null;
  const existe = (titulo) => db.prepare(`SELECT 1 FROM ajuda_artigos WHERE titulo = ?`).get(titulo);
  const stmt = db.prepare(`INSERT INTO ajuda_artigos (id, categoria_id, titulo, descricao, conteudo, palavras_chave, modulo, estado, versao_sistema, autor, criado_em, actualizado_em) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  const agora = new Date().toISOString();
  const extras = [
    { titulo: "Introdução ao LUGAFARMA", descricao: "Apresentação da plataforma e organização.", conteudo: "O LUGAFARMA é a plataforma de gestão farmacêutica da FS TRADING — Soluções Inteligentes. Cada farmácia (tenant) tem os seus dados isolados. O acesso é feito através do navegador, com autenticação por e-mail e palavra-passe.\n\nEstrutura de navegação:\n- / — página inicial (landing).\n- /entrar — login da farmácia.\n- /app/* — área operacional da farmácia.\n- /admin — portal FS TRADING (super admin).\n- /ajuda — Centro de Apoio.\n\nCuidados: não partilhar credenciais; terminar sessão em computadores partilhados; sessão de administração expira em 4 horas.", palavras: "introducao plataforma navegacao", modulo: "/", categoria: "Primeiros passos" },
    { titulo: "Dashboard e navegação", descricao: "Visão geral da farmácia.", conteudo: "O dashboard apresenta indicadores operacionais (vendas do dia, stock crítico, alertas de validade, etc.) e acessos rápidos aos módulos. A navegação é feita pelo menu lateral.\n\nCuidados: os indicadores reflectem dados reais da farmácia activa (filial seleccionada).", palavras: "dashboard indicadores navegacao", modulo: "/app", categoria: "Dashboard" },
    { titulo: "Produtos e medicamentos", descricao: "Gestão do catálogo.", conteudo: "Menu → Medicamentos.\n\nPasso a passo (novo medicamento):\n1. Clicar em \"Novo medicamento\".\n2. Preencher nome, DCI, forma farmacêutica, dosagem, unidade.\n3. Definir preços de compra/venda, IVA, stock mínimo.\n4. Indicar se requer receita / controlado.\n5. Associar categoria.\n6. Guardar.\n\nCampos principais: código de barras (único por empresa), stock mínimo (alerta quando atingido), controlado (medicamento sujeito a controlo especial).", palavras: "medicamentos catalogo dci", modulo: "/app/medicamentos", categoria: "Produtos e medicamentos" },
    { titulo: "Clientes e pacientes", descricao: "Gestão de clientes.", conteudo: "Menu → Clientes. Registar nome, contactos, NIF, data de nascimento, consentimentos. Perfil do cliente com histórico de compras e documentos.\n\nCuidados: respeitar consentimento de dados (RGPD/local).", palavras: "clientes pacientes consentimento", modulo: "/app/clientes", categoria: "Clientes e pacientes" },
    { titulo: "Receitas médicas", descricao: "Registo e dispensa de receitas.", conteudo: "Menu → Receitas. Registar número, médico, data de emissão, validade, seguradora. Associar à venda no POS.\n\nAutorização: farmacêuticos.", palavras: "receitas medicas dispensa", modulo: "/app/receitas", categoria: "Receitas médicas" },
    { titulo: "Tesouraria", descricao: "Controlo de caixas e movimentos.", conteudo: "Menu → Tesouraria / Caixa. Abrir/fechar caixa, registar entradas/saídas, despesas.\n\nAutorização: tesouraria.", palavras: "tesouraria caixa", modulo: "/app/tesouraria", categoria: "Tesouraria" },
    { titulo: "Contabilidade", descricao: "Lançamentos e relatórios contabilísticos.", conteudo: "Menu → Contabilidade. Consultar lançamentos, exportar SAF-T AO.\n\nAutorização: contabilistas.", palavras: "contabilidade saft lancamentos", modulo: "/app/contabilidade", categoria: "Contabilidade" },
    { titulo: "Recursos Humanos", descricao: "Gestão de funcionários.", conteudo: "Menu → RH. Registar funcionários, funções, salários, admissão.\n\nAutorização: RH.", palavras: "rh recursos humanos funcionarios", modulo: "/app/rh", categoria: "Recursos Humanos" },
    { titulo: "Relatórios", descricao: "Relatórios de gestão.", conteudo: "Menu → Relatórios. Vendas, stock, compras, validade, clientes, etc.\n\nAutorização: conforme permissões.", palavras: "relatorios gestao", modulo: "/app/relatorios", categoria: "Relatórios" },
    { titulo: "Gestão de várias farmácias e filiais", descricao: "Operação multi-filial.", conteudo: "Menu → Filiais. Criar filial, atribuir utilizadores. Seleccionar filial activa no topo. Dados isolados por filial onde aplicável.\n\nAutorização: proprietário / gerente.", palavras: "filiais multi farmacia", modulo: "/app/filiais", categoria: "Gestão de filiais" },
    { titulo: "Administração FS TRADING", descricao: "Portal da plataforma.", conteudo: "Aceder a /admin/entrar com conta FS TRADING. Funcionalidades: dashboard global, farmácias, utilizadores, planos, subscrições, licenças, suporte, configurações, auditoria, segurança.\n\nCuidados: sessão expira em 4 horas; acesso excepcional a dados de farmácia é auditado e temporário.", palavras: "admin plataforma fs trading", modulo: "/admin", categoria: "Administração FS TRADING" },
    { titulo: "Segurança e suporte", descricao: "Segurança e apoio.", conteudo: "Segurança:\n- Não partilhar credenciais.\n- Terminar sessão.\n- MFA disponível para admin.\n\nSuporte:\n- Centro de Apoio (/ajuda): base de conhecimento, tickets, avaliação.\n- WhatsApp: +244 959 631 803.\n- Website: https://fstrading.freebuff.page/.\n\nProblemas frequentes: ver artigo \"Resolução de problemas frequentes\".", palavras: "seguranca suporte mfa", modulo: "/ajuda", categoria: "Segurança" },
    { titulo: "Funções e permissões", descricao: "Papéis e permissões.", conteudo: "Papéis: superadministrador (FS TRADING), proprietário, gerente, farmacêutico, operador de caixa, contabilista, técnico de farmácia. Permissões extra podem ser atribuídas individualmente com justificação, registada em auditoria.\n\nCuidados: permissões extra são auditadas; não conceder sem necessidade.", palavras: "funcoes permissoes papeis", modulo: "/app/utilizadores", categoria: "Utilizadores e permissões" },
  ];
  for (const a of extras) {
    if (existe(a.titulo)) continue;
    stmt.run(
      crypto.randomUUID().replace(/-/g, ""),
      cat(a.categoria),
      a.titulo,
      a.descricao,
      a.conteudo,
      a.palavras,
      a.modulo,
      "publicado",
      "1.0.0",
      "FS TRADING — Soluções Inteligentes",
      agora,
      agora,
    );
  }
} catch { /* tabela pode não existir */ }

/* Gestao de assinaturas SaaS — migracoes em bases existentes. */
garantirColuna("planos_subscricao", "periodo_teste_dias", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("planos_subscricao", "max_farmacias", "INTEGER NOT NULL DEFAULT 1");
garantirColuna("planos_subscricao", "max_utilizadores", "INTEGER NOT NULL DEFAULT 5");
garantirColuna("planos_subscricao", "armazenamento_mb", "INTEGER NOT NULL DEFAULT 100");
garantirColuna("planos_subscricao", "actualizado_em", "TEXT");
garantirColuna("planos_subscricao", "preco_normal_centavos", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("planos_subscricao", "preco_promocional_centavos", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("planos_subscricao", "preco_anual_centavos", "INTEGER NOT NULL DEFAULT 0");
garantirColuna("planos_subscricao", "campanha_inicio", "TEXT");
garantirColuna("planos_subscricao", "campanha_fim", "TEXT");
garantirColuna("planos_subscricao", "elegibilidade", "TEXT");
garantirColuna("planos_subscricao", "campanha_activa", "INTEGER NOT NULL DEFAULT 1");

garantirColuna("subscricoes", "cancelado_em", "TEXT");
garantirColuna("subscricoes", "motivo_cancelamento", "TEXT");
garantirColuna("subscricoes", "tolerancia_dias", "INTEGER NOT NULL DEFAULT 7");
garantirColuna("subscricoes", "desconto_id", "TEXT");
garantirColuna("subscricoes", "proxima_cobranca_em", "TEXT");
garantirColuna("subscricoes", "metodo_preferido", "TEXT");
garantirColuna("subscricoes", "periodo_teste_fim", "TEXT");
garantirColuna("subscricoes", "actualizado_em", "TEXT");

db.exec("CREATE INDEX IF NOT EXISTS idx_subscricoes_empresa_estado ON subscricoes (empresa_id, estado);");

/* Migração: tabela legada "planos" (INTEGER) -> planos_subscricao (TEXT). */
try {
  const existePlanosLegados = db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name='planos'`).get();
  if (existePlanosLegados) {
    const legados = db.prepare(`SELECT * FROM planos`).all();
    for (const p of legados) {
      const jaExiste = db.prepare(`SELECT id FROM planos_subscricao WHERE codigo = ?`).get(p.codigo);
      if (jaExiste) continue;
      db.prepare(`INSERT INTO planos_subscricao (id, codigo, nome, descricao, preco_centavos, periodicidade, limites, funcionalidades, activo, criado_em, actualizado_em)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
        String(p.id), String(p.codigo), String(p.nome), p.descricao ?? null,
        Number(p.preco_mensal_centavos ?? 0), 'mensal', JSON.stringify({ max_filiais: p.max_filiais ?? 1, max_utilizadores: p.max_utilizadores ?? 5 }),
        p.funcionalidades ?? '[]', Number(p.activo ?? 1), p.criado_em ?? new Date().toISOString(), p.criado_em ?? new Date().toISOString(),
      );
    }
    db.exec(`DROP TABLE planos`);
  }
} catch (e) {
  console.warn("[migracao] planos legados:", e?.message ?? e);
}

garantirColuna("empresas", "subscricao_id", "TEXT");
garantirColuna("empresas", "trial_inicio", "TEXT");
garantirColuna("empresas", "trial_fim", "TEXT");
garantirColuna("empresas", "trial_atribuido", "INTEGER NOT NULL DEFAULT 0");

/* Preencher preços normal/promocional/anual nos planos existentes (idempotente). */
try {
  const mapas = {
    ESSENCIAL: { normal: 1250000, promo: 990000, anual: 9900000, maxUt: 2, maxFarm: 1 },
    PROFISSIONAL: { normal: 2500000, promo: 1990000, anual: 19900000, maxUt: 5, maxFarm: 1 },
    EMPRESARIAL: { normal: 4500000, promo: 3490000, anual: 34900000, maxUt: 15, maxFarm: 5 },
  };
  for (const [codigo, m] of Object.entries(mapas)) {
    db.prepare(`UPDATE planos_subscricao SET
      preco_normal_centavos = CASE WHEN COALESCE(preco_normal_centavos,0)=0 THEN ? ELSE preco_normal_centavos END,
      preco_promocional_centavos = CASE WHEN COALESCE(preco_promocional_centavos,0)=0 THEN ? ELSE preco_promocional_centavos END,
      preco_anual_centavos = CASE WHEN COALESCE(preco_anual_centavos,0)=0 THEN ? ELSE preco_anual_centavos END,
      preco_centavos = CASE WHEN COALESCE(preco_centavos,0)=0 THEN ? ELSE preco_centavos END,
      campanha_activa = COALESCE(campanha_activa,1)
      WHERE codigo = ?`).run(m.normal, m.promo, m.anual, m.promo, codigo);
  }
} catch (e) { console.warn("[migracao] precos planos:", e?.message ?? e); }

/* Seed idempotente dos planos oficiais LUGAFARMA (preços promocionais de lançamento). */
try {
  const planosOficiais = [
    { codigo: "ESSENCIAL", nome: "Plano Essencial", preco: 990000, maxFarm: 1, maxUt: 2, func: ["Gestão de stock por lote e validade", "Registo de vendas e POS", "Controlo de clientes", "Relatórios básicos", "Suporte por e-mail"] },
    { codigo: "PROFISSIONAL", nome: "Plano Profissional", preco: 1990000, maxFarm: 1, maxUt: 5, func: ["Gestão multi-filial", "Relatórios avançados", "Gestão de compras", "Permissões por utilizador", "Suporte prioritário"] },
    { codigo: "EMPRESARIAL", nome: "Plano Empresarial", preco: 3490000, maxFarm: 5, maxUt: 15, func: ["Gestão multi-farmácia", "Controlo de acesso avançado", "Relatórios consolidados", "Acompanhamento dedicado"] },
  ];
  for (const p of planosOficiais) {
    const existe = db.prepare(`SELECT id FROM planos_subscricao WHERE codigo = ?`).get(p.codigo);
    if (existe) continue;
    const normais = { ESSENCIAL: 1250000, PROFISSIONAL: 2500000, EMPRESARIAL: 4500000 };
    const anuais = { ESSENCIAL: 9900000, PROFISSIONAL: 19900000, EMPRESARIAL: 34900000 };
    db.prepare(`INSERT INTO planos_subscricao (id, codigo, nome, descricao, preco_centavos, preco_normal_centavos, preco_promocional_centavos, preco_anual_centavos, periodicidade, limites, funcionalidades, activo, max_farmacias, max_utilizadores, armazenamento_mb, periodo_teste_dias, campanha_activa, elegibilidade, criado_em, actualizado_em)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      p.codigo.toLowerCase(), p.codigo, p.nome, "Plano oficial LUGAFARMA", p.preco, normais[p.codigo], p.preco, anuais[p.codigo], "mensal", JSON.stringify({ max_farmacias: p.maxFarm, max_utilizadores: p.maxUt }),
      JSON.stringify(p.func), 1, p.maxFarm, p.maxUt, 100, 14, 1, "Novas adesões durante a campanha", new Date().toISOString(), new Date().toISOString(),
    );
  }
} catch (e) {
  console.warn("[seed] planos oficiais:", e?.message ?? e);
}

export function all(sql, params = []) {
  return db.prepare(sql).all(...params);
}

export function get(sql, params = []) {
  return db.prepare(sql).get(...params) ?? null;
}

export function run(sql, params = []) {
  return db.prepare(sql).run(...params);
}

/**
 * Executa uma funcao dentro de uma transacao. SQLite serializa escritas.
 * Chamadas aninhadas (ex.: converter requisicao em encomenda) reaproveitam a
 * transacao exterior, garantindo atomicidade sem "transaction within transaction".
 */
let profundidadeTransacao = 0;

export function transacao(fn) {
  if (profundidadeTransacao > 0) return fn();
  db.exec("BEGIN IMMEDIATE");
  profundidadeTransacao += 1;
  try {
    const resultado = fn();
    db.exec("COMMIT");
    return resultado;
  } catch (erro) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* transaccao ja terminada */
    }
    throw erro;
  } finally {
    profundidadeTransacao -= 1;
  }
}

export const agoraISO = () => new Date().toISOString();
export const hojeISO = () => new Date().toISOString().slice(0, 10);

export function novoId() {
  return crypto.randomUUID().replace(/-/g, "");
}
