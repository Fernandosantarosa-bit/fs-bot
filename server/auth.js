import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { all, get, run } from "./db.js";
import { erro401, erro403 } from "./erros.js";

const SEGREDO = process.env.FARMGEST_JWT_SECRET || "farmgest-desenvolvimento-segredo-local";
export const EXPIRACAO = process.env.FARMGEST_JWT_EXPIRA || "12h";
export const EXPIRACAO_ADMIN = process.env.FARMGEST_JWT_EXPIRA_ADMIN || "4h";

if (process.env.NODE_ENV === "production" && !process.env.FARMGEST_JWT_SECRET) {
  throw new Error("FARMGEST_JWT_SECRET e obrigatorio em producao.");
}

/**
 * Funções canónicas da farmácia.
 *
 * `gerente` mantém-se apenas como alias legado de `diretor_tecnico` para bases
 * de dados antigas. A interface usa exclusivamente PERFIS.
 */
export const PERFIS = [
  "superadministrador",
  "proprietario",
  "diretor_tecnico",
  "farmaceutico",
  "tecnico_farmacia",
  "responsavel_stock",
  "responsavel_armazem",
  "operador_stock",
  "operador_caixa",
  "contabilista",
  "responsavel_rh",
  "auditor",
];

export const PERFIS_LEGADO = ["gerente"];
export const TODOS_PERFIS = [...PERFIS, ...PERFIS_LEGADO];

/**
 * Perfis internos da organização FS TRADING.
 *
 * São distintos dos perfis de farmácia: nunca são atribuídos por registo
 * público, apenas por provisionamento ou convite aceite.
 */
export const PAPEIS_PLATAFORMA = ["superadministrador", "administrador_fs", "tecnico_fs"];

/**
 * Matriz de permissões da plataforma. A ausência de permissão é negação.
 * O técnico FS não recebe operações financeiras, de segurança nem dados
 * sensíveis por omissão.
 */
export const PERMISSOES_PLATAFORMA = {
  superadministrador: ["plataforma:*"],
  administrador_fs: [
    "plataforma:painel:ler",
    "plataforma:farmacias:ler",
    "plataforma:farmacias:gerir",
    "plataforma:utilizadores:ler",
    "plataforma:utilizadores:gerir",
    "plataforma:subscricoes:ler",
    "plataforma:suporte",
    "plataforma:relatorios",
    "plataforma:auditoria",
    "plataforma:membros:ler",
    "fs_trading.invoices.view",
    "fs_trading.invoices.create",
    "fs_trading.invoices.print",
    "fs_trading.invoices.export",
    "fs_trading.invoices.cancel",
    "fs_trading.invoices.manage_series",
    "fs_trading.invoices.manage_settings",
    "fs_trading.invoices.reports",
  ],
  tecnico_fs: [
    "plataforma:painel:ler",
    "plataforma:farmacias:ler",
    "plataforma:utilizadores:ler",
    "plataforma:suporte",
    "fs_trading.invoices.view",
  ],
};

const PERMISSOES_PLATAFORMA_CONHECIDAS = new Set(
  Object.values(PERMISSOES_PLATAFORMA)
    .flat()
    .filter((permissao) => permissao !== "plataforma:*" && permissao !== "*"),
);

export function normalizarPermissoesPlataforma(valor) {
  let lista = valor;
  if (typeof valor === "string") {
    try { lista = JSON.parse(valor); } catch { lista = []; }
  }
  if (!Array.isArray(lista)) return [];
  return [
    ...new Set(
      lista.filter(
        (permissao) =>
          typeof permissao === "string" && PERMISSOES_PLATAFORMA_CONHECIDAS.has(permissao),
      ),
    ),
  ];
}

export function permissoesDaPlataforma(papel, extras = []) {
  const base = PERMISSOES_PLATAFORMA[papel] ?? [];
  if (base.includes("plataforma:*")) return ["plataforma:*"];
  return [...new Set([...base, ...normalizarPermissoesPlataforma(extras)])];
}

const BASE = ["dashboard:ler", "pesquisa:ler", "medicamentos:ler"];

/**
 * Matriz de permissões. A ausência de uma permissão é uma negação: não existe
 * herança implícita nem atribuição automática fora desta tabela.
 *
 * As permissões `:financeiro`, `:stock` e `:permissoes` separam operações que
 * antes partilhavam um único guarda e permitiam exposição excessiva.
 */
export const PERMISSOES_POR_PAPEL = {
  superadministrador: ["*"],

  // Administrador da farmácia: responsável máximo do tenant.
  proprietario: ["*"],

  // Diretor técnico: operação clínica e aprovação, sem administração da plataforma.
  diretor_tecnico: [
    ...BASE,
    "empresas:ler", "filiais:ler", "filiais:escrever",
    "utilizadores:ler", "utilizadores:escrever", "utilizadores:revogar", "utilizadores:permissoes",
    "categorias:ler", "categorias:escrever",
    "medicamentos:escrever", "medicamentos:precos:manual", "clientes:escrever", "clientes:privacidade", "clientes:exportar", "clientes:fidelizacao",
    "clientes:comunicar", "clientes:anonimizar", "fornecedores:ler", "fornecedores:escrever",
    "compras:ler", "compras:requisitar", "compras:escrever", "compras:anular", "compras:aprovar",
    "compras:receber", "compras:pagar", "compras:devolver", "compras:financeiro",
    "stock:ler", "stock:escrever", "stock:aprovar", "stock:configurar",
    "lotes:ler", "lotes:escrever",
    "pos:escrever", "pos:autorizar", "pos:devolver", "pos:confirmar_pagamento",
    "vendas:ler", "vendas:anular", "faturacao:ler",
    "vendas:ocorrencias:ler", "vendas:ocorrencias:criar", "vendas:ocorrencias:aprovar",
    "caixa:ler", "caixa:escrever", "tesouraria:ler", "tesouraria:escrever",
    "contabilidade:ler", "recursos_humanos:ler", "recursos_humanos:escrever",
    "receitas:ler", "receitas:escrever", "controlados:ler", "controlados:escrever",
    "seguradoras:ler", "seguradoras:escrever",
    "relatorios:ler", "relatorios:stock", "relatorios:financeiro",
    "auditoria:ler", "sincronizacao:ler", "ia:ler", "importacao:escrever",
    "fiscal:ler", "fiscal:escrever", "fiscal:validar",
  ],

  // Profissional farmacêutico: dispensa, stock, receitas e controlados.
  farmaceutico: [
    ...BASE,
    "medicamentos:escrever", "categorias:ler", "clientes:escrever",
    "fornecedores:ler", "compras:ler", "stock:ler", "stock:aprovar", "lotes:ler",
    "pos:escrever", "pos:autorizar", "pos:devolver", "pos:confirmar_pagamento",
    "vendas:ler", "faturacao:ler", "caixa:ler", "receitas:ler", "receitas:escrever",
    "vendas:ocorrencias:ler", "vendas:ocorrencias:criar", "vendas:ocorrencias:aprovar",
    "controlados:ler", "controlados:escrever", "seguradoras:ler",
    "relatorios:ler", "relatorios:stock", "sincronizacao:ler", "ia:ler", "fiscal:ler",
  ],

  // Técnico de farmácia: atendimento e stock, sem autorizações financeiras.
  tecnico_farmacia: [
    "dashboard:ler", "pesquisa:ler", "medicamentos:ler", "clientes:ler",
    "stock:ler", "lotes:ler", "pos:escrever", "vendas:ler", "receitas:ler",
    "caixa:ler", "relatorios:stock",
    "vendas:ocorrencias:ler", "vendas:ocorrencias:criar",
  ],

  /**
   * Responsável de stock: acesso exclusivo ao domínio de stock.
   *
   * Não inclui dashboard, vendas, POS, facturação, tesouraria, contabilidade,
   * recursos humanos, clientes/pacientes, receitas, fiscal, utilizadores,
   * auditoria, preços de venda ou relatórios financeiros.
   */
  responsavel_stock: [
    "pesquisa:ler",
    "medicamentos:ler",
    "categorias:ler",
    "fornecedores:ler",
    "stock:ler",
    "stock:escrever",
    "stock:aprovar",
    "stock:configurar",
    "lotes:ler",
    "lotes:escrever",
    "compras:ler",
    "compras:requisitar",
    "compras:receber",
    "relatorios:stock",
  ],

  // Responsável de armazém: operação e aprovação independente de contagens.
  responsavel_armazem: [
    "pesquisa:ler", "medicamentos:ler", "categorias:ler",
    "stock:ler", "stock:escrever", "stock:aprovar", "stock:configurar",
    "lotes:ler", "lotes:escrever", "compras:ler", "compras:receber",
    "relatorios:stock",
  ],

  // Operador de stock: entradas, contagens e movimentos; sem aprovar ajustes.
  operador_stock: [
    "pesquisa:ler", "medicamentos:ler", "categorias:ler",
    "stock:ler", "stock:escrever", "lotes:ler", "lotes:escrever",
    "compras:ler", "compras:receber", "relatorios:stock",
  ],

  // Operador de caixa / vendedor: turno, POS e consulta limitada.
  operador_caixa: [
    ...BASE, "clientes:ler", "pos:escrever", "vendas:ler", "faturacao:ler",
    "stock:ler", "lotes:ler",
    "caixa:ler", "caixa:escrever", "receitas:ler",
    "vendas:ocorrencias:ler", "vendas:ocorrencias:criar",
  ],

  // Contabilista: leitura financeira e fiscal, sem operações clínicas/POS.
  contabilista: [
    "dashboard:ler", "pesquisa:ler", "medicamentos:ler",
    "fornecedores:ler", "compras:ler", "compras:financeiro", "compras:pagar",
    "stock:ler", "lotes:ler", "vendas:ler", "faturacao:ler",
    "vendas:ocorrencias:ler",
    "caixa:ler", "tesouraria:ler", "tesouraria:escrever", "contabilidade:ler",
    "relatorios:ler", "relatorios:financeiro", "auditoria:ler",
    "fiscal:ler", "fiscal:escrever", "fiscal:validar", "sincronizacao:ler",
  ],

  // Recursos humanos: pessoas e salários, sem dados clínicos ou financeiros operacionais.
  responsavel_rh: [
    "pesquisa:ler", "recursos_humanos:ler", "recursos_humanos:escrever",
    "utilizadores:ler", "utilizadores:revogar",
  ],

  // Auditor / consulta: leitura alargada e nenhuma operação de escrita.
  auditor: [
    "pesquisa:ler", "medicamentos:ler", "fornecedores:ler", "stock:ler", "lotes:ler",
    "vendas:ler", "faturacao:ler", "caixa:ler", "tesouraria:ler", "contabilidade:ler",
    "vendas:ocorrencias:ler",
    "recursos_humanos:ler", "receitas:ler", "seguradoras:ler",
    "relatorios:ler", "relatorios:stock", "relatorios:financeiro",
    "auditoria:ler", "fiscal:ler", "utilizadores:ler",
  ],

  // Alias de leitura para bases antigas; nunca aparece como opção nova na UI.
  gerente: [],
};

// O alias legado tem exactamente as competências do director técnico, mas não
// participa na lista canónica nem pode ser atribuído pela interface.
PERMISSOES_POR_PAPEL.gerente = [...PERMISSOES_POR_PAPEL.diretor_tecnico];

const PERMISSOES_CONHECIDAS = new Set(
  Object.values(PERMISSOES_POR_PAPEL)
    .flat()
    .filter((permissao) => permissao !== "*" && permissao !== "plataforma:*"),
);

export function permissoesDoPapel(papel) {
  return PERMISSOES_POR_PAPEL[papel] ?? [];
}

export function normalizarPermissoesExtras(valor) {
  let lista = valor;
  if (typeof valor === "string") {
    try { lista = JSON.parse(valor); } catch { lista = []; }
  }
  if (!Array.isArray(lista)) return [];
  return [...new Set(lista.filter((permissao) => typeof permissao === "string" && PERMISSOES_CONHECIDAS.has(permissao)))];
}

export function permissoesDoMembro(papel, extras = []) {
  const base = permissoesDoPapel(papel);
  if (base.includes("*")) return ["*"];
  return [...new Set([...base, ...normalizarPermissoesExtras(extras)])];
}

export function temPermissao(alvo, permissao) {
  const papel = typeof alvo === "string" ? alvo : alvo?.papel;
  const extras = typeof alvo === "string"
    ? []
    : (alvo?.permissoesExtras ?? alvo?.permissoes_extra ?? []);
  const lista = permissoesDoMembro(papel, extras);
  return lista.includes("*") || lista.includes(permissao);
}

/** Verifica se o actor pode conceder integralmente um perfil/extras. */
export function podeConceder(permissoesDoActor, papelAlvo, extras = []) {
  const actor = Array.isArray(permissoesDoActor) ? permissoesDoActor : [];
  if (actor.includes("*")) return true;
  const alvo = permissoesDoMembro(papelAlvo, extras);
  if (alvo.includes("*")) return false;
  return alvo.every((permissao) => actor.includes(permissao));
}

export function validarPermissoesExtras(valor) {
  if (valor === undefined) return [];
  if (!Array.isArray(valor)) throw erro403("A lista de permissões adicionais é inválida.");
  const normalizadas = normalizarPermissoesExtras(valor);
  if (normalizadas.length !== new Set(valor).size) {
    throw erro403("Uma ou mais permissões adicionais não existem ou não podem ser atribuídas.");
  }
  return normalizadas;
}

export const hashPalavraPasse = (valor) => bcrypt.hashSync(valor, 10);
export const verificarPalavraPasse = (valor, hash) => bcrypt.compareSync(valor, hash);

export function gerarToken(conteudo, expiracao = EXPIRACAO) {
  return jwt.sign(conteudo, SEGREDO, { expiresIn: expiracao });
}

function registarAcessoNegado(req, permissao) {
  const auth = req?.auth;
  if (!auth?.utilizador?.id || !auth?.empresaId) return;
  try {
    run(
      `INSERT INTO registos_auditoria
         (empresa_id, filial_id, utilizador_id, utilizador_nome, papel, permissao, resultado,
          acao, entidade, entidade_id, detalhes, ip)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        auth.empresaId, auth.filialId ?? null, auth.utilizador.id, auth.utilizador.nome,
        auth.papel ?? null, permissao, "negado", "acesso_negado", "api",
        `${req.method ?? "GET"} ${req.originalUrl ?? req.url ?? ""}`,
        JSON.stringify({ metodo: req.method, caminho: req.originalUrl ?? req.url, permissao }),
        auth.ip ?? null,
      ],
    );
  } catch {
    /* A auditoria nunca deve substituir a resposta 403. */
  }
}

/**
 * Autentica o pedido e resolve o contexto multi-empresa.
 *
 * Uma sessão de plataforma só é aceite se o utilizador continuar registado em
 * administradores_plataforma, a empresa for do tipo 'plataforma' e o vínculo
 * continuar activo. Uma sessão de farmácia nunca recebe uma empresa de
 * plataforma. Isto é verificado em cada pedido, não apenas no login.
 */
export function autenticar(req, _res, next) {
  try {
    const cabecalho = req.headers.authorization || "";
    const token = cabecalho.startsWith("Bearer ") ? cabecalho.slice(7) : null;
    if (!token) throw erro401("Autenticacao obrigatoria.");

    let conteudo;
    try {
      conteudo = jwt.verify(token, SEGREDO);
    } catch {
      throw erro401("Sessao invalida ou expirada.");
    }

    const ambito = conteudo.ambito === "plataforma" ? "plataforma" : "farmacia";

    const utilizador = get(
      `SELECT id, nome, email, telefone, ativo, sessoes_revogadas_em
         FROM utilizadores WHERE id = ? AND ativo = 1`,
      [conteudo.sub],
    );
    if (!utilizador) throw erro401("Utilizador inexistente ou inactivo.");

    // Revogação de sessões: qualquer token emitido antes do corte deixa de valer.
    if (utilizador.sessoes_revogadas_em) {
      const emitidoEm = Number(conteudo.iat ?? 0) * 1000;
      if (!emitidoEm || emitidoEm < new Date(utilizador.sessoes_revogadas_em).getTime()) {
        throw erro401("Sessao revogada. Inicie sessao novamente.");
      }
    }

    const membro = get(
      `SELECT m.id, m.empresa_id, m.papel, m.permissoes_extra, m.permissoes_justificacao,
              e.nome AS empresa_nome, e.moeda, e.fuso_horario, e.tipo AS empresa_tipo,
              e.trial_inicio, e.trial_fim, e.trial_atribuido
         FROM membros_empresa m
         JOIN empresas e ON e.id = m.empresa_id
        WHERE m.utilizador_id = ? AND m.empresa_id = ? AND m.ativo = 1 AND e.ativo = 1`,
      [utilizador.id, conteudo.empresaId],
    );
    if (!membro) throw erro403("Sem acesso a esta empresa.");

    if (ambito === "plataforma") {
      if (membro.empresa_tipo !== "plataforma" || !PAPEIS_PLATAFORMA.includes(membro.papel)) {
        throw erro403("Sessao de plataforma invalida.");
      }
      const administrador = get(
        `SELECT utilizador_id, ativo, papel FROM administradores_plataforma
          WHERE utilizador_id = ? AND empresa_id = ? AND ativo = 1`,
        [utilizador.id, membro.empresa_id],
      );
      if (!administrador) throw erro403("Administrador de plataforma inactivo ou sem provisionamento.");
      const papelPlataforma = administrador.papel || "superadministrador";
      if (papelPlataforma !== membro.papel) {
        throw erro403("Perfil de plataforma inconsistente. Contacte o superadministrador.");
      }
      const extras = normalizarPermissoesPlataforma(membro.permissoes_extra);

      req.auth = {
        utilizador,
        membro,
        empresaId: membro.empresa_id,
        empresaNome: membro.empresa_nome,
        papel: papelPlataforma,
        permissoes: permissoesDaPlataforma(papelPlataforma, extras),
        permissoesExtras: extras,
        filialId: null,
        filiais: [],
        ip: req.ip,
        ambito: "plataforma",
      };
      return next();
    }

    if (membro.empresa_tipo !== "farmacia") {
      throw erro403("Esta conta pertence à administração da plataforma. Use o portal FS TRADING.");
    }

    const filiais = all(
      `SELECT f.id, f.nome, f.codigo, f.principal
         FROM filiais f
         JOIN membros_filiais mf ON mf.filial_id = f.id AND mf.membro_id = ?
        WHERE f.empresa_id = ? AND f.ativo = 1
        ORDER BY f.principal DESC, f.nome`,
      [membro.id, membro.empresa_id],
    );
    const restrito = filiais.length > 0;
    const filiaisPermitidas = restrito
      ? filiais
      : all(
          `SELECT id, nome, codigo, principal FROM filiais
            WHERE empresa_id = ? AND ativo = 1 ORDER BY principal DESC, nome`,
          [membro.empresa_id],
        );

    let filialId = req.headers["x-filial-id"] || conteudo.filialId || null;
    if (filialId && !filiaisPermitidas.some((f) => f.id === filialId)) {
      throw erro403("Sem acesso a esta filial.");
    }
    if (!filialId) filialId = filiaisPermitidas[0]?.id ?? null;

    const extras = normalizarPermissoesExtras(membro.permissoes_extra);
    req.auth = {
      utilizador,
      membro,
      empresaId: membro.empresa_id,
      empresaNome: membro.empresa_nome,
      papel: membro.papel,
      permissoes: permissoesDoMembro(membro.papel, extras),
      permissoesExtras: extras,
      filialId,
      filiais: filiaisPermitidas,
      ip: req.ip,
      ambito: "farmacia",
    };
    next();
  } catch (erro) {
    next(erro);
  }
}

/**
 * Middleware de autorização. A decisão usa sempre as permissões efectivas
 * (perfil + extras) já resolvidas no servidor, nunca um valor do cliente.
 */
export function exigirPermissao(permissao) {
  return (req, _res, next) => {
    if (!req.auth) return next(erro401());
    const efectivas = req.auth.permissoes ?? [];
    if (!efectivas.includes("*") && !efectivas.includes(permissao)) {
      registarAcessoNegado(req, permissao);
      return next(erro403(`O perfil "${req.auth.papel}" nao tem a permissao "${permissao}".`));
    }
    next();
  };
}

export function exigirQualquerPermissao(...permissoes) {
  return (req, _res, next) => {
    if (!req.auth) return next(erro401());
    const efectivas = req.auth.permissoes ?? [];
    if (efectivas.includes("*") || permissoes.some((permissao) => efectivas.includes(permissao))) {
      return next();
    }
    registarAcessoNegado(req, permissoes.join("|"));
    return next(erro403("Sem permissão para esta operação."));
  };
}

/** Barreira comum do portal FS TRADING: qualquer perfil interno activo. */
export function exigirAcessoPlataforma(req, _res, next) {
  if (!req.auth) return next(erro401());
  if (req.auth.ambito !== "plataforma" || !PAPEIS_PLATAFORMA.includes(req.auth.papel)) {
    registarAcessoNegado(req, "plataforma:acesso");
    return next(erro403("Acesso exclusivo à administração da FS TRADING."));
  }
  next();
}

/** Exige uma permissão concreta da matriz de plataforma. */
export function exigirPermissaoPlataforma(permissao) {
  return (req, _res, next) => {
    if (!req.auth) return next(erro401());
    const efectivas = req.auth.permissoes ?? [];
    if (!efectivas.includes("plataforma:*") && !efectivas.includes(permissao)) {
      registarAcessoNegado(req, permissao);
      return next(erro403(`O perfil "${req.auth.papel}" nao tem a permissao "${permissao}".`));
    }
    next();
  };
}

/** Barreira exclusiva de superadministrador (usada por rotas administrativas legadas). */
export function exigirAdminPlataforma(req, _res, next) {
  if (!req.auth) return next(erro401());
  if (req.auth.ambito !== "plataforma" || req.auth.papel !== "superadministrador") {
    registarAcessoNegado(req, "plataforma:*");
    return next(erro403("Acesso exclusivo à administração da FS TRADING."));
  }
  next();
}

export function verificarAcessoOperacional(req, res, next) {
  if (!req.auth) return next();
  if (req.auth.ambito === "plataforma") return next();
  const empresaId = req.auth.empresaId;
  const empresa = get(`SELECT trial_inicio, trial_fim, trial_atribuido FROM empresas WHERE id = ?`, [empresaId]);
  if (!empresa) return next();
  const sub = get(`SELECT estado, fim FROM subscricoes WHERE empresa_id = ? ORDER BY criado_em DESC LIMIT 1`, [empresaId]);
  const agora = new Date();
  let bloqueado = false;
  if (sub && (sub.estado === "activa" || sub.estado === "ativo")) {
    if (sub.fim) {
      const fim = new Date(sub.fim);
      if (agora > new Date(fim.getTime() + 7 * 24 * 60 * 60 * 1000)) bloqueado = true;
    }
  } else {
    if (empresa.trial_atribuido === 1 && empresa.trial_fim) {
      if (agora > new Date(empresa.trial_fim)) bloqueado = true;
    }
  }
  if (!bloqueado) return next();
  const path = req.path || "";
  const permitidas = ["/auth/", "/subscricoes/", "/eu", "/suporte/", "/empresas", "/mensagens-fs"];
  if (permitidas.some((p) => path.startsWith(p))) return next();
  return res.status(403).json({ erro: "ACESSO_BLOQUEADO", mensagem: "O seu período gratuito terminou. Escolha um pacote para reativar o acesso." });
}
