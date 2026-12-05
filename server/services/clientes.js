import { all, get, run, transacao } from "../db.js";
import { erro400, erro404, erro409, texto } from "../erros.js";
import { proximoNumero } from "./numeracao.js";

export const SEGMENTOS = {
  recente: "Cliente recente",
  frequente: "Cliente frequente",
  ocasional: "Cliente ocasional",
  inactivo: "Cliente inactivo",
  activo: "Cliente activo",
  sem_compras: "Sem compras",
  fidelizado: "Inscrito na fidelização",
  alto_valor: "Maior volume de compras",
};

export const CANAIS_COMUNICACAO = ["telefone", "email", "whatsapp", "sms", "presencial"];
const TIPOS_CONSENTIMENTO = ["comercial", "dados", "documentos"];
const ESTADOS_RELACIONAMENTO = ["activo", "inactivo", "bloqueado"];
const SEXOS = ["M", "F", "outro", "nao_informado"];
const CAMPOS_EDITAVEIS = [
  "nome", "tipo", "nif", "telefone", "email", "endereco", "municipio", "provincia", "pais",
  "data_nascimento", "sexo", "notas", "observacoes_administrativas", "preferencias_atendimento",
  "finalidade_dados", "estado_relacionamento", "canais_comunicacao", "documento_tipo", "documento_numero",
  "fidelizacao_inscrito",
];

const hoje = () => new Date().toISOString().slice(0, 10);
const agora = () => new Date().toISOString();
const digitos = (valor) => String(valor ?? "").replace(/\D/g, "");
const bool = (valor) => (valor === true || valor === 1 || valor === "1" ? 1 : 0);

function opcional(valor, max = 200) {
  if (valor === undefined) return undefined;
  if (valor === null) return null;
  const limpo = String(valor).trim();
  return limpo ? limpo.slice(0, max) : null;
}

function dataValida(valor, campo) {
  if (valor === undefined) return undefined;
  if (valor === null || valor === "") return null;
  const data = String(valor).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw erro400(`${campo} inválida (use AAAA-MM-DD).`);
  return data;
}

function validarEmailCliente(valor) {
  if (valor === undefined) return undefined;
  if (valor === null || valor === "") return null;
  const mail = String(valor).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) throw erro400("Email inválido.");
  return mail.slice(0, 160);
}

function validarNif(valor) {
  if (valor === undefined) return undefined;
  if (valor === null || valor === "") return null;
  const nif = String(valor).replace(/\s/g, "");
  if (!/^\d{9,14}$/.test(nif)) throw erro400("NIF inválido: use 9 a 14 dígitos.");
  return nif;
}

function validarTelefone(valor) {
  if (valor === undefined) return undefined;
  if (valor === null || valor === "") return null;
  const limpo = String(valor).trim();
  const nums = digitos(limpo);
  if (nums.length < 7 || nums.length > 15) throw erro400("Telefone inválido.");
  return limpo.slice(0, 30);
}

/** Procura duplicados por NIF, telefone ou email dentro da mesma organizacao. */
export function procurarDuplicado({ empresaId, nif, telefone, email, excluirId = "" }) {
  if (nif) {
    const linha = get(
      `SELECT id, nome FROM clientes WHERE empresa_id = ? AND id <> ? AND LOWER(IFNULL(nif,'')) = LOWER(?)`,
      [empresaId, excluirId, String(nif).trim()],
    );
    if (linha) return { campo: "NIF", cliente: linha };
  }
  if (email) {
    const linha = get(
      `SELECT id, nome FROM clientes WHERE empresa_id = ? AND id <> ? AND LOWER(IFNULL(email,'')) = LOWER(?)`,
      [empresaId, excluirId, String(email).trim()],
    );
    if (linha) return { campo: "email", cliente: linha };
  }
  const nums = digitos(telefone);
  if (nums) {
    const linha = get(
      `SELECT id, nome FROM clientes WHERE empresa_id = ? AND id <> ?
        AND SUBSTR(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(IFNULL(telefone,''),' ',''),'-',''),'(',''),')',''),'+',''), -9)
            = SUBSTR(?, -9)`,
      [empresaId, excluirId, nums],
    );
    if (linha) return { campo: "telefone", cliente: linha };
  }
  return null;
}

function validarFinalidade(dados, existente = null) {
  const nascimento = dados.data_nascimento !== undefined ? dados.data_nascimento : existente?.data_nascimento;
  const sexo = dados.sexo !== undefined ? dados.sexo : existente?.sexo;
  const finalidade = dados.finalidade_dados !== undefined ? dados.finalidade_dados : existente?.finalidade_dados;
  if ((nascimento || sexo) && !finalidade) {
    throw erro400(
      "Data de nascimento e sexo só devem ser recolhidos com finalidade definida. Indique a finalidade da recolha.",
    );
  }
}

export function criarCliente({
  empresaId, utilizadorId, nome, tipo = "cliente", nif = null, telefone = null, email = null,
  endereco = null, municipio = null, provincia = null, pais = "Angola", dataNascimento = null,
  sexo = null, notas = null, observacoesAdministrativas = null, preferenciasAtendimento = null,
  finalidadeDados = null, consentimentoComercial = false, consentimentoDados = false,
  canaisComunicacao = [], fidelizacaoInscrito = false, documentoNumero = null,
}) {
  const nomeLimpo = texto(nome, "nome", { obrigatorio: true, max: 160 });
  const nifValidado = validarNif(nif);
  const telefoneValidado = validarTelefone(telefone);
  const emailValidado = validarEmailCliente(email);
  const nascimento = dataValida(dataNascimento, "Data de nascimento");
  const sexoValidado = sexo ? String(sexo).slice(0, 20) : null;
  if (sexoValidado && !SEXOS.includes(sexoValidado)) throw erro400("Sexo inválido.");

  return transacao(() => {
    const duplicado = procurarDuplicado({
      empresaId, nif: nifValidado, telefone: telefoneValidado, email: emailValidado,
    });
    if (duplicado) {
      throw erro409(`Já existe um cliente com este ${duplicado.campo} nesta organização.`, {
        codigo: "CLIENTE_DUPLICADO", campo: duplicado.campo, clienteId: duplicado.cliente.id,
      });
    }
    const finalidade = finalidadeDados ? String(finalidadeDados).slice(0, 240) : null;
    if ((nascimento || sexoValidado) && !finalidade) {
      throw erro400("Indique a finalidade da recolha antes de guardar data de nascimento ou sexo.");
    }
    const id = crypto.randomUUID().replace(/-/g, "");
    const codigo = proximoNumero(empresaId, null, "cliente");
    const canais = Array.isArray(canaisComunicacao)
      ? JSON.stringify(canaisComunicacao.filter((c) => CANAIS_COMUNICACAO.includes(c)))
      : "[]";
    run(
      `INSERT INTO clientes
         (id, empresa_id, tipo, nome, nif, telefone, email, endereco, municipio, provincia, pais,
          data_nascimento, sexo, notas, observacoes_administrativas, preferencias_atendimento,
          codigo_cliente, finalidade_dados, consentimento_comercial, consentimento_comercial_em,
          consentimento_dados, consentimento_dados_em, canais_comunicacao, fidelizacao_inscrito,
          documento_tipo, documento_numero, criado_por, actualizado_em)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, empresaId, tipo === "paciente" ? "paciente" : "cliente", nomeLimpo, nifValidado,
       telefoneValidado, emailValidado, opcional(endereco, 200), opcional(municipio, 100),
       opcional(provincia, 100), opcional(pais, 80) ?? "Angola", nascimento, sexoValidado,
       opcional(notas, 250), opcional(observacoesAdministrativas, 500),
       opcional(preferenciasAtendimento, 300), codigo, finalidade,
       bool(consentimentoComercial), bool(consentimentoComercial) ? agora() : null,
       bool(consentimentoDados), bool(consentimentoDados) ? agora() : null,
       canais, bool(fidelizacaoInscrito), null,
       opcional(documentoNumero, 60), utilizadorId, agora()],
    );
    if (bool(consentimentoComercial)) {
      run(
        `INSERT INTO consentimentos_cliente (empresa_id, cliente_id, tipo, accao, finalidade, utilizador_id)
         VALUES (?,?, 'comercial', 'concedido', ?, ?)`,
        [empresaId, id, finalidade ?? "Comunicações de marketing com consentimento", utilizadorId],
      );
    }
    if (bool(consentimentoDados) || finalidade) {
      run(
        `INSERT INTO consentimentos_cliente (empresa_id, cliente_id, tipo, accao, finalidade, utilizador_id)
         VALUES (?,?, 'dados', 'concedido', ?, ?)`,
        [empresaId, id, finalidade ?? "Prestação de cuidados e gestão da relação", utilizadorId],
      );
    }
    registarAcesso({
      empresaId, clienteId: id, utilizadorId,
      utilizadorNome: null, acao: "criar", detalhe: "Registo de cliente",
    });
    return obterClienteSimples(empresaId, id);
  });
}

export function obterClienteSimples(empresaId, clienteId) {
  const cliente = get(`SELECT * FROM clientes WHERE id = ? AND empresa_id = ?`, [clienteId, empresaId]);
  if (!cliente) throw erro404("Cliente não encontrado.");
  return cliente;
}

export function actualizarCliente({
  empresaId, clienteId, utilizadorId, utilizadorNome = null, corpo = {},
}) {
  return transacao(() => {
    const existente = obterClienteSimples(empresaId, clienteId);
    if (existente.anonimizado) throw erro409("Cliente anonimizado: os dados pessoais não podem ser reutilizados.");
    const valores = {};
    if ("nome" in corpo) valores.nome = texto(corpo.nome, "nome", { obrigatorio: true, max: 160 });
    if ("tipo" in corpo) valores.tipo = corpo.tipo === "paciente" ? "paciente" : "cliente";
    if ("nif" in corpo) valores.nif = validarNif(corpo.nif);
    if ("telefone" in corpo) valores.telefone = validarTelefone(corpo.telefone);
    if ("email" in corpo) valores.email = validarEmailCliente(corpo.email);
    if ("endereco" in corpo) valores.endereco = opcional(corpo.endereco, 200);
    if ("municipio" in corpo) valores.municipio = opcional(corpo.municipio, 100);
    if ("provincia" in corpo) valores.provincia = opcional(corpo.provincia, 100);
    if ("pais" in corpo) valores.pais = opcional(corpo.pais, 80) ?? "Angola";
    if ("dataNascimento" in corpo) valores.data_nascimento = dataValida(corpo.dataNascimento, "Data de nascimento");
    if ("sexo" in corpo) {
      valores.sexo = corpo.sexo ? String(corpo.sexo).slice(0, 20) : null;
      if (valores.sexo && !SEXOS.includes(valores.sexo)) throw erro400("Sexo inválido.");
    }
    if ("notas" in corpo) valores.notas = opcional(corpo.notas, 250);
    if ("observacoesAdministrativas" in corpo) valores.observacoes_administrativas = opcional(corpo.observacoesAdministrativas, 500);
    if ("preferenciasAtendimento" in corpo) valores.preferencias_atendimento = opcional(corpo.preferenciasAtendimento, 300);
    if ("finalidadeDados" in corpo) valores.finalidade_dados = opcional(corpo.finalidadeDados, 240);
    if ("estadoRelacionamento" in corpo) {
      const estado = String(corpo.estadoRelacionamento);
      if (!ESTADOS_RELACIONAMENTO.includes(estado)) throw erro400("Estado de relacionamento inválido.");
      valores.estado_relacionamento = estado;
    }
    if ("fidelizacaoInscrito" in corpo) valores.fidelizacao_inscrito = bool(corpo.fidelizacaoInscrito);
    if ("documentoNumero" in corpo) valores.documento_numero = opcional(corpo.documentoNumero, 60);
    if ("canaisComunicacao" in corpo) {
      const canais = Array.isArray(corpo.canaisComunicacao) ? corpo.canaisComunicacao : [];
      valores.canais_comunicacao = JSON.stringify(canais.filter((c) => CANAIS_COMUNICACAO.includes(c)));
    }

    validarFinalidade(valores, existente);
    const duplicado = procurarDuplicado({
      empresaId,
      nif: valores.nif !== undefined ? valores.nif : existente.nif,
      telefone: valores.telefone !== undefined ? valores.telefone : existente.telefone,
      email: valores.email !== undefined ? valores.email : existente.email,
      excluirId: clienteId,
    });
    if (duplicado) {
      throw erro409(`Já existe outro cliente com este ${duplicado.campo}.`, {
        codigo: "CLIENTE_DUPLICADO", campo: duplicado.campo, clienteId: duplicado.cliente.id,
      });
    }
    if ("consentimentoComercial" in corpo) {
      valores.consentimento_comercial = bool(corpo.consentimentoComercial);
      valores.consentimento_comercial_em = valores.consentimento_comercial ? agora() : null;
      run(
        `INSERT INTO consentimentos_cliente (empresa_id, cliente_id, tipo, accao, finalidade, utilizador_id)
         VALUES (?,?, 'comercial', ?, ?, ?)`,
        [empresaId, clienteId, valores.consentimento_comercial ? "concedido" : "revogado",
         opcional(corpo.finalidadeConsentimento, 240) ?? "Preferência de comunicações comerciais", utilizadorId],
      );
    }
    if ("consentimentoDados" in corpo) {
      valores.consentimento_dados = bool(corpo.consentimentoDados);
      valores.consentimento_dados_em = valores.consentimento_dados ? agora() : null;
      run(
        `INSERT INTO consentimentos_cliente (empresa_id, cliente_id, tipo, accao, finalidade, utilizador_id)
         VALUES (?,?, 'dados', ?, ?, ?)`,
        [empresaId, clienteId, valores.consentimento_dados ? "concedido" : "revogado",
         opcional(corpo.finalidadeConsentimento, 240) ?? "Tratamento de dados pessoais", utilizadorId],
      );
    }
    const colunas = Object.keys(valores).filter((c) => CAMPOS_EDITAVEIS.includes(c) || c.startsWith("consentimento_"));
    if (colunas.length > 0) {
      valores.actualizado_em = agora();
      valores.actualizado_por = utilizadorId;
      const lista = [...colunas, "actualizado_em", "actualizado_por"];
      run(
        `UPDATE clientes SET ${lista.map((c) => `${c} = ?`).join(", ")} WHERE id = ? AND empresa_id = ?`,
        [...lista.map((c) => valores[c]), clienteId, empresaId],
      );
    }
    registarAcesso({
      empresaId, clienteId, utilizadorId, utilizadorNome, acao: "editar",
      detalhe: Object.keys(valores).filter((c) => c !== "actualizado_em" && c !== "actualizado_por").join(", "),
    });
    return obterClienteSimples(empresaId, clienteId);
  });
}

/* ------------------------------- PESQUISA -------------------------------- */

function baseClientes() {
  return `
    SELECT c.*,
           COUNT(v.id) AS total_compras,
           COALESCE(SUM(v.total_centavos), 0) AS total_compras_centavos,
           MAX(v.criado_em) AS ultima_compra,
           COALESCE((SELECT SUM(fm.pontos) FROM fidelizacao_movimentos fm
                      WHERE fm.cliente_id = c.id AND fm.empresa_id = c.empresa_id), 0) AS pontos_saldo
      FROM clientes c
      LEFT JOIN vendas v ON v.cliente_id = c.id AND v.empresa_id = c.empresa_id AND v.estado = 'concluida'
  `;
}

const EXPRESSAO_SEGMENTO = `
  CASE
    WHEN total_compras = 0 AND julianday('now') - julianday(criado_em) > 180 THEN 'inactivo'
    WHEN total_compras = 0 THEN 'sem_compras'
    WHEN julianday('now') - julianday(ultima_compra) > 180 THEN 'inactivo'
    WHEN julianday('now') - julianday(ultima_compra) <= 30 THEN 'recente'
    WHEN total_compras >= 5 AND julianday('now') - julianday(ultima_compra) <= 90 THEN 'frequente'
    WHEN julianday('now') - julianday(ultima_compra) <= 90 THEN 'activo'
    ELSE 'ocasional'
  END`;

const FILTROS_SEGMENTO = {
  recente: "segmento IN ('recente')",
  frequente: "segmento IN ('recente','frequente') AND total_compras >= 5",
  activo: "julianday('now') - julianday(ultima_compra) <= 90",
  ocasional: "segmento = 'ocasional'",
  inactivo: "segmento = 'inactivo'",
  sem_compras: "segmento = 'sem_compras'",
  fidelizado: "fidelizacao_inscrito = 1",
  alto_valor: "total_compras_centavos > 0",
};

export function listarClientes(empresaId, {
  q = "", segmento = "", inscrito = null, ativo = null, desde = null, ate = null,
  pagina = 1, limite = 25, ordenar = "nome",
} = {}) {
  const filtros = ["1 = 1"];
  const params = [];
  const termo = String(q ?? "").trim();
  if (termo) {
    filtros.push(`(nome LIKE ? OR IFNULL(codigo_cliente,'') LIKE ? OR IFNULL(telefone,'') LIKE ?
      OR REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(IFNULL(telefone,''),' ',''),'-',''),'(',''),')',''),'+','') LIKE ?
      OR IFNULL(email,'') LIKE ? OR IFNULL(nif,'') LIKE ? OR IFNULL(documento_numero,'') LIKE ?)`);
    const like = `%${termo}%`;
    const numeros = digitos(termo);
    params.push(like, like, like, numeros.length >= 3 ? `%${numeros}%` : like, like, like, like);
  }
  if (segmento && FILTROS_SEGMENTO[segmento]) filtros.push(FILTROS_SEGMENTO[segmento]);
  if (inscrito === true || inscrito === 1 || inscrito === "1") filtros.push("fidelizacao_inscrito = 1");
  if (ativo === false || ativo === 0 || ativo === "0") filtros.push("ativo = 0");
  else if (ativo === true || ativo === 1 || ativo === "1") filtros.push("ativo = 1");
  if (desde) { filtros.push("date(criado_em) >= date(?)"); params.push(desde); }
  if (ate) { filtros.push("date(criado_em) <= date(?)"); params.push(ate); }

  const ordenacoes = {
    nome: "nome COLLATE NOCASE ASC",
    registo: "criado_em DESC",
    recente: "ultima_compra IS NULL, ultima_compra DESC",
    valor: "total_compras_centavos DESC",
    compras: "total_compras DESC",
    pontos: "pontos_saldo DESC",
  };
  const ordem = segmento === "alto_valor" && ordenar === "nome"
    ? "total_compras_centavos DESC"
    : (ordenacoes[ordenar] ?? ordenacoes.nome);
  const porPagina = Math.min(Math.max(Number(limite) || 25, 1), 5000);
  const paginaActual = Math.max(Number(pagina) || 1, 1);

  const sqlBase = `
    WITH base AS (${baseClientes()} WHERE c.empresa_id = ? GROUP BY c.id),
    segmentada AS (SELECT base.*, ${EXPRESSAO_SEGMENTO} AS segmento FROM base)
    SELECT * FROM segmentada WHERE ${filtros.join(" AND ")}`;

  const total = Number(get(`SELECT COUNT(*) AS c FROM (${sqlBase})`, [empresaId, ...params])?.c ?? 0);
  const dados = all(
    `${sqlBase} ORDER BY ${ordem} LIMIT ? OFFSET ?`,
    [empresaId, ...params, porPagina, (paginaActual - 1) * porPagina],
  );
  return {
    dados,
    total,
    pagina: paginaActual,
    limite: porPagina,
    paginas: Math.max(1, Math.ceil(total / porPagina)),
    segmentos: SEGMENTOS,
  };
}

/* -------------------------------- PAINEL --------------------------------- */

export function painelClientes(empresaId, { desde = null, ate = null } = {}) {
  const inicioMes = `${hoje().slice(0, 7)}-01`;
  const de = desde ? String(desde).slice(0, 10) : inicioMes;
  const ateFinal = ate ? String(ate).slice(0, 10) : hoje();

  const totais = get(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN date(criado_em) >= date(?) AND date(criado_em) <= date(?) THEN 1 ELSE 0 END) AS novos,
            SUM(CASE WHEN fidelizacao_inscrito = 1 THEN 1 ELSE 0 END) AS inscritos,
            SUM(CASE WHEN anonimizado = 1 THEN 1 ELSE 0 END) AS anonimizados
       FROM clientes WHERE empresa_id = ? AND ativo = 1`,
    [de, ateFinal, empresaId],
  );

  const agregados = get(
    `WITH base AS (${baseClientes()} WHERE c.empresa_id = ? AND c.ativo = 1 GROUP BY c.id)
     SELECT
       SUM(CASE WHEN total_compras > 0 AND julianday('now') - julianday(ultima_compra) <= 90 THEN 1 ELSE 0 END) AS activos,
       SUM(CASE WHEN total_compras = 0 OR julianday('now') - julianday(ultima_compra) > 90 THEN 1 ELSE 0 END) AS sem_compras_recentes,
       SUM(CASE WHEN total_compras = 0 OR julianday('now') - julianday(ultima_compra) > 180 THEN 1 ELSE 0 END) AS inactivos,
       SUM(total_compras) AS compras_total,
       SUM(total_compras_centavos) AS facturado_total
     FROM base`,
    [empresaId],
  );

  const periodo = get(
    `SELECT COUNT(*) AS transaccoes, COALESCE(SUM(total_centavos),0) AS total,
            COUNT(DISTINCT cliente_id) AS clientes
       FROM vendas WHERE empresa_id = ? AND estado = 'concluida'
        AND date(criado_em) >= date(?) AND date(criado_em) <= date(?)`,
    [empresaId, de, ateFinal],
  );

  const top = all(
    `SELECT c.id, c.nome, c.codigo_cliente, c.telefone, COUNT(v.id) AS compras,
            COALESCE(SUM(v.total_centavos),0) AS total_centavos
       FROM clientes c JOIN vendas v ON v.cliente_id = c.id AND v.empresa_id = c.empresa_id AND v.estado = 'concluida'
      WHERE c.empresa_id = ? AND date(v.criado_em) >= date(?) AND date(v.criado_em) <= date(?)
      GROUP BY c.id ORDER BY total_centavos DESC LIMIT 10`,
    [empresaId, de, ateFinal],
  );

  const segmentos = all(
    `WITH base AS (${baseClientes()} WHERE c.empresa_id = ? AND c.ativo = 1 GROUP BY c.id),
     segmentada AS (SELECT base.*, ${EXPRESSAO_SEGMENTO} AS segmento FROM base)
     SELECT segmento, COUNT(*) AS total FROM segmentada GROUP BY segmento`,
    [empresaId],
  );

  const evolucao = all(
    `SELECT strftime('%Y-%m', criado_em) AS mes, COUNT(*) AS total
       FROM clientes WHERE empresa_id = ? AND date(criado_em) >= date(?) AND date(criado_em) <= date(?)
      GROUP BY mes ORDER BY mes`,
    [empresaId, de, ateFinal],
  );

  const fidelizacao = get(
    `SELECT
       COALESCE(SUM(CASE WHEN pontos > 0 THEN pontos ELSE 0 END),0) AS pontos_emitidos,
       ABS(COALESCE(SUM(CASE WHEN tipo = 'resgate' THEN pontos ELSE 0 END),0)) AS pontos_resgatados,
       COALESCE(SUM(pontos),0) AS saldo
     FROM fidelizacao_movimentos WHERE empresa_id = ?`,
    [empresaId],
  );

  return {
    periodo: { desde: de, ate: ateFinal },
    indicadores: {
      total_clientes: Number(totais?.total ?? 0),
      novos: Number(totais?.novos ?? 0),
      activos: Number(agregados?.activos ?? 0),
      sem_compras_recentes: Number(agregados?.sem_compras_recentes ?? 0),
      inactivos: Number(agregados?.inactivos ?? 0),
      inscritos_fidelizacao: Number(totais?.inscritos ?? 0),
      anonimizados: Number(totais?.anonimizados ?? 0),
      compras_total: Number(agregados?.compras_total ?? 0),
      facturado_total_centavos: Number(agregados?.facturado_total ?? 0),
      transaccoes_periodo: Number(periodo?.transaccoes ?? 0),
      facturado_periodo_centavos: Number(periodo?.total ?? 0),
      clientes_compradores_periodo: Number(periodo?.clientes ?? 0),
      valor_medio_cliente_centavos: Number(periodo?.clientes ?? 0) > 0
        ? Math.round(Number(periodo.total) / Number(periodo.clientes))
        : 0,
      frequencia_compras: Number(periodo?.clientes ?? 0) > 0
        ? Number((Number(periodo.transaccoes) / Number(periodo.clientes)).toFixed(2))
        : 0,
    },
    top_clientes: top,
    segmentos,
    evolucao,
    fidelizacao,
  };
}

function segmentoDe(cliente) {
  if (!cliente.ultima_compra) return Number(cliente.total_compras) > 0 ? "activo" : "sem_compras";
  const dias = Math.floor((Date.now() - new Date(cliente.ultima_compra).getTime()) / 86400000);
  if (dias > 180) return "inactivo";
  if (dias <= 30) return "recente";
  if (dias <= 90) return "activo";
  return "ocasional";
}

function registarAcesso({ empresaId, clienteId, utilizadorId, utilizadorNome, acao, detalhe = null }) {
  try {
    run(
      `INSERT INTO clientes_acessos (empresa_id, cliente_id, utilizador_id, utilizador_nome, acao, detalhe)
       VALUES (?,?,?,?,?,?)`,
      [empresaId, clienteId, utilizadorId ?? null, utilizadorNome ?? null, acao, detalhe],
    );
  } catch {
    /* registo de acesso nunca bloqueia o atendimento */
  }
}

export function obterPerfilCliente(empresaId, clienteId, {
  utilizadorId = null, utilizadorNome = null, podeClinico = false, incluirPrivacidade = false,
} = {}) {
  const cliente = get(
    `SELECT * FROM clientes WHERE id = ? AND empresa_id = ?`,
    [clienteId, empresaId],
  );
  if (!cliente) throw erro404("Cliente não encontrado.");

  const agregados = get(
    `SELECT COUNT(*) AS total_compras, COALESCE(SUM(total_centavos),0) AS total_centavos,
            MAX(criado_em) AS ultima_compra, MIN(criado_em) AS primeira_compra,
            COALESCE(SUM(devolvida_centavos),0) AS devolvido_centavos
       FROM vendas WHERE empresa_id = ? AND cliente_id = ? AND estado = 'concluida'`,
    [empresaId, clienteId],
  );

  const vendas = all(
    `SELECT v.id, v.numero, v.criado_em, v.total_centavos, v.desconto_centavos, v.estado,
            v.estado_pagamento, v.origem, v.documento_fiscal_id, v.receita_id,
            f.nome AS filial_nome,
            (SELECT COUNT(*) FROM itens_venda i WHERE i.venda_id = v.id) AS total_itens,
            (SELECT GROUP_CONCAT(DISTINCT p.metodo) FROM pagamentos p WHERE p.venda_id = v.id) AS metodos,
            (SELECT numero FROM documentos_fiscais d WHERE d.id = v.documento_fiscal_id) AS documento_numero,
            (SELECT numero FROM receitas r WHERE r.id = v.receita_id) AS receita_numero
       FROM vendas v LEFT JOIN filiais f ON f.id = v.filial_id
      WHERE v.empresa_id = ? AND v.cliente_id = ? ORDER BY v.criado_em DESC LIMIT 200`,
    [empresaId, clienteId],
  );

  const documentos = all(
    `SELECT d.id, d.tipo, d.serie, d.numero, d.total_centavos, d.estado, d.emitido_em
       FROM documentos_fiscais d JOIN vendas v ON v.documento_fiscal_id = d.id
      WHERE v.empresa_id = ? AND v.cliente_id = ? ORDER BY d.emitido_em DESC LIMIT 100`,
    [empresaId, clienteId],
  );

  const devolucoes = all(
    `SELECT dv.id, dv.numero, dv.tipo, dv.motivo, dv.total_centavos, dv.criado_em,
            v.numero AS venda_numero
       FROM devolucoes_venda dv JOIN vendas v ON v.id = dv.venda_id
      WHERE dv.empresa_id = ? AND v.cliente_id = ? ORDER BY dv.criado_em DESC`,
    [empresaId, clienteId],
  );

  const comunicacoes = all(
    `SELECT * FROM comunicacoes_cliente WHERE empresa_id = ? AND cliente_id = ?
      ORDER BY criado_em DESC LIMIT 100`,
    [empresaId, clienteId],
  );
  const consentimentos = all(
    `SELECT * FROM consentimentos_cliente WHERE empresa_id = ? AND cliente_id = ?
      ORDER BY criado_em DESC LIMIT 100`,
    [empresaId, clienteId],
  );
  const documentosPessoais = incluirPrivacidade ? all(
    `SELECT id, nome, tipo, finalidade, tamanho_bytes, activo, criado_em
       FROM clientes_documentos WHERE empresa_id = ? AND cliente_id = ? AND activo = 1
      ORDER BY criado_em DESC`,
    [empresaId, clienteId],
  ) : [];
  const acessos = incluirPrivacidade ? all(
    `SELECT * FROM clientes_acessos WHERE empresa_id = ? AND cliente_id = ?
      ORDER BY criado_em DESC LIMIT 100`,
    [empresaId, clienteId],
  ) : [];

  const datas = vendas.map((v) => new Date(v.criado_em).getTime()).sort((a, b) => a - b);
  let frequenciaMediaDias = null;
  if (datas.length > 1) {
    let soma = 0;
    for (let i = 1; i < datas.length; i += 1) soma += datas[i] - datas[i - 1];
    frequenciaMediaDias = Math.round(soma / (datas.length - 1) / 86400000);
  }
  const fidelizacao = obterFidelizacao(empresaId, clienteId, { expirar: true });
  const segmento = segmentoDe({ ...agregados, total_compras: agregados?.total_compras });
  registarAcesso({
    empresaId, clienteId, utilizadorId, utilizadorNome,
    acao: "visualizar_perfil", detalhe: incluirPrivacidade ? "Perfil completo" : "Perfil operacional",
  });

  return {
    cliente,
    agregados: {
      ...agregados,
      ticket_medio_centavos: Number(agregados?.total_compras) > 0
        ? Math.round(Number(agregados.total_centavos) / Number(agregados.total_compras)) : 0,
      frequencia_media_dias: frequenciaMediaDias,
      segmento,
      saldo_pendente_centavos: Number(get(
        `SELECT COALESCE(SUM(total_centavos),0) AS v FROM vendas
          WHERE empresa_id = ? AND cliente_id = ? AND estado = 'concluida' AND estado_pagamento <> 'confirmado'`,
        [empresaId, clienteId],
      )?.v ?? 0),
    },
    vendas: vendas.map((venda) => ({
      ...venda,
      receita_numero: podeClinico ? venda.receita_numero : null,
    })),
    documentos,
    devolucoes,
    comunicacoes,
    consentimentos,
    documentos_pessoais: documentosPessoais,
    acessos,
    fidelizacao,
    pode_clinico: podeClinico,
  };
}

/* ------------------------------ FIDELIZACAO ------------------------------ */

export function configFidelizacao(empresaId) {
  const config = get(`SELECT * FROM fidelizacao_config WHERE empresa_id = ?`, [empresaId]);
  return {
    activo: Number(config?.activo ?? 0),
    pontos_por_1000_kz: Number(config?.pontos_por_1000_kz ?? 1),
    valor_ponto_centavos: Number(config?.valor_ponto_centavos ?? 0),
    validade_dias: Number(config?.validade_dias ?? 365),
    minimo_resgate: Number(config?.minimo_resgate ?? 100),
    actualizado_em: config?.actualizado_em ?? null,
  };
}

export function guardarConfigFidelizacao({
  empresaId, activo, pontosPor1000Kz, valorPontoCentavos, validadeDias, minimoResgate,
}) {
  const actual = configFidelizacao(empresaId);
  const pontosPorMil = pontosPor1000Kz === undefined ? actual.pontos_por_1000_kz : Number(pontosPor1000Kz);
  const valorPonto = valorPontoCentavos === undefined ? actual.valor_ponto_centavos : Number(valorPontoCentavos);
  const validade = validadeDias === undefined ? actual.validade_dias : Number(validadeDias);
  const minimo = minimoResgate === undefined ? actual.minimo_resgate : Number(minimoResgate);
  if (!Number.isFinite(pontosPorMil) || pontosPorMil < 0 || pontosPorMil > 10000) throw erro400("Pontos por 1.000 Kz inválidos.");
  if (!Number.isInteger(valorPonto) || valorPonto < 0) throw erro400("Valor do ponto inválido.");
  if (!Number.isInteger(validade) || validade < 1 || validade > 3650) throw erro400("Validade dos pontos inválida.");
  if (!Number.isInteger(minimo) || minimo < 0) throw erro400("Mínimo de resgate inválido.");
  run(
    `INSERT INTO fidelizacao_config
       (empresa_id, activo, pontos_por_1000_kz, valor_ponto_centavos, validade_dias, minimo_resgate, actualizado_em)
     VALUES (?,?,?,?,?,?,?)
     ON CONFLICT(empresa_id) DO UPDATE SET activo = excluded.activo,
       pontos_por_1000_kz = excluded.pontos_por_1000_kz, valor_ponto_centavos = excluded.valor_ponto_centavos,
       validade_dias = excluded.validade_dias, minimo_resgate = excluded.minimo_resgate,
       actualizado_em = excluded.actualizado_em`,
    [empresaId, activo === undefined ? actual.activo : bool(activo), pontosPorMil, valorPonto, validade, minimo, agora()],
  );
  return configFidelizacao(empresaId);
}

export function saldoPontos(empresaId, clienteId) {
  return Number(get(
    `SELECT COALESCE(SUM(pontos),0) AS saldo FROM fidelizacao_movimentos
      WHERE empresa_id = ? AND cliente_id = ?`,
    [empresaId, clienteId],
  )?.saldo ?? 0);
}

export function expirarPontosCliente(empresaId, clienteId) {
  const config = configFidelizacao(empresaId);
  if (!config.activo || config.validade_dias <= 0) return 0;
  const limite = new Date(Date.now() - config.validade_dias * 86400000).toISOString();
  const antigos = Number(get(
    `SELECT COALESCE(SUM(pontos),0) AS pontos FROM fidelizacao_movimentos
      WHERE empresa_id = ? AND cliente_id = ? AND tipo = 'acumulacao' AND criado_em < ?`,
    [empresaId, clienteId, limite],
  )?.pontos ?? 0);
  if (antigos <= 0) return 0;
  const jaExpirado = Math.abs(Number(get(
    `SELECT COALESCE(SUM(pontos),0) AS pontos FROM fidelizacao_movimentos
      WHERE empresa_id = ? AND cliente_id = ? AND tipo = 'expiracao'`,
    [empresaId, clienteId],
  )?.pontos ?? 0));
  const pendente = Math.max(0, antigos - jaExpirado);
  const saldo = saldoPontos(empresaId, clienteId);
  const expirar = Math.min(pendente, Math.max(0, saldo));
  if (expirar <= 0) return 0;
  run(
    `INSERT INTO fidelizacao_movimentos
       (empresa_id, cliente_id, tipo, pontos, motivo, referencia_tipo, referencia_id)
     VALUES (?,?, 'expiracao', ?, 'Pontos expirados pela validade configurada', 'expiracao', ?)`,
    [empresaId, clienteId, -expirar, `exp-${clienteId}-${hoje()}`],
  );
  return expirar;
}

export function historicoPontos(empresaId, clienteId, { limite = 100 } = {}) {
  return all(
    `SELECT fm.*, v.numero AS venda_numero, u.nome AS utilizador_nome
       FROM fidelizacao_movimentos fm
       LEFT JOIN vendas v ON v.id = fm.venda_id
       LEFT JOIN utilizadores u ON u.id = fm.utilizador_id
      WHERE fm.empresa_id = ? AND fm.cliente_id = ?
      ORDER BY fm.criado_em DESC LIMIT ?`,
    [empresaId, clienteId, Math.min(Number(limite) || 100, 300)],
  );
}

export function obterFidelizacao(empresaId, clienteId, { expirar = false } = {}) {
  const cliente = obterClienteSimples(empresaId, clienteId);
  if (expirar) expirarPontosCliente(empresaId, clienteId);
  const config = configFidelizacao(empresaId);
  return {
    activo: config.activo === 1,
    inscrito: Number(cliente.fidelizacao_inscrito) === 1,
    saldo: saldoPontos(empresaId, clienteId),
    config,
    historico: historicoPontos(empresaId, clienteId),
    recompensas: all(
      `SELECT * FROM fidelizacao_recompensas WHERE empresa_id = ? AND activo = 1 ORDER BY pontos`,
      [empresaId],
    ),
    resgates: all(
      `SELECT r.*, f.nome AS recompensa_nome FROM fidelizacao_resgates r
        LEFT JOIN fidelizacao_recompensas f ON f.id = r.recompensa_id
       WHERE r.empresa_id = ? AND r.cliente_id = ? ORDER BY r.criado_em DESC LIMIT 100`,
      [empresaId, clienteId],
    ),
  };
}

function inserirMovimento({ empresaId, clienteId, vendaId = null, tipo, pontos, motivo, referenciaTipo = null, referenciaId = null, utilizadorId = null }) {
  run(
    `INSERT OR IGNORE INTO fidelizacao_movimentos
       (empresa_id, cliente_id, venda_id, tipo, pontos, motivo, referencia_tipo, referencia_id, utilizador_id)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [empresaId, clienteId, vendaId, tipo, Math.trunc(pontos), motivo, referenciaTipo, referenciaId, utilizadorId],
  );
}

/** Acumula pontos de uma venda concluida. Nunca corre para vendas anuladas. */
export function acumularPontosVenda({ empresaId, clienteId, vendaId, totalCentavos, utilizadorId = null }) {
  if (!clienteId || !vendaId) return 0;
  const config = configFidelizacao(empresaId);
  if (!config.activo || config.pontos_por_1000_kz <= 0) return 0;
  const cliente = get(`SELECT fidelizacao_inscrito, anonimizado FROM clientes WHERE id = ? AND empresa_id = ?`, [clienteId, empresaId]);
  if (!cliente || !cliente.fidelizacao_inscrito || cliente.anonimizado) return 0;
  const venda = get(`SELECT estado, total_centavos FROM vendas WHERE id = ? AND empresa_id = ?`, [vendaId, empresaId]);
  if (!venda || venda.estado !== "concluida") return 0;
  const pontos = Math.floor((Number(venda.total_centavos) / 100000) * config.pontos_por_1000_kz);
  if (pontos <= 0) return 0;
  inserirMovimento({
    empresaId, clienteId, vendaId, tipo: "acumulacao", pontos,
    motivo: `Compra ${vendaId}`, referenciaTipo: "venda", referenciaId: vendaId, utilizadorId,
  });
  return pontos;
}

/** Reverte pontos ao anular: apenas o saldo de pontos ainda nao revertido dessa venda. */
export function reverterPontosVenda({ empresaId, vendaId, motivo = "Anulação de venda", utilizadorId = null }) {
  const venda = get(`SELECT cliente_id FROM vendas WHERE id = ? AND empresa_id = ?`, [vendaId, empresaId]);
  if (!venda?.cliente_id) return 0;
  const ganhos = Number(get(
    `SELECT COALESCE(SUM(pontos),0) AS p FROM fidelizacao_movimentos
      WHERE empresa_id = ? AND venda_id = ? AND tipo = 'acumulacao'`,
    [empresaId, vendaId],
  )?.p ?? 0);
  if (ganhos <= 0) return 0;
  const revertidos = Number(get(
    `SELECT COALESCE(SUM(pontos),0) AS p FROM fidelizacao_movimentos
      WHERE empresa_id = ? AND venda_id = ? AND tipo LIKE 'reversao%'`,
    [empresaId, vendaId],
  )?.p ?? 0);
  const reverter = Math.min(ganhos, Math.max(0, ganhos + revertidos));
  if (reverter <= 0) return 0;
  inserirMovimento({
    empresaId, clienteId: venda.cliente_id, vendaId, tipo: "reversao_anulacao", pontos: -reverter,
    motivo, referenciaTipo: "anulacao", referenciaId: vendaId, utilizadorId,
  });
  return reverter;
}

/** Reverte proporcionalmente os pontos da parte devolvida. */
export function reverterPontosDevolucao({
  empresaId, vendaId, devolucaoId, valorDevolvido, utilizadorId = null,
}) {
  const venda = get(
    `SELECT cliente_id, total_centavos FROM vendas WHERE id = ? AND empresa_id = ?`,
    [vendaId, empresaId],
  );
  if (!venda?.cliente_id || Number(venda.total_centavos) <= 0) return 0;
  const ganhos = Number(get(
    `SELECT COALESCE(SUM(pontos),0) AS p FROM fidelizacao_movimentos
      WHERE empresa_id = ? AND venda_id = ? AND tipo = 'acumulacao'`,
    [empresaId, vendaId],
  )?.p ?? 0);
  if (ganhos <= 0) return 0;
  const revertidos = Number(get(
    `SELECT COALESCE(SUM(pontos),0) AS p FROM fidelizacao_movimentos
      WHERE empresa_id = ? AND venda_id = ? AND tipo LIKE 'reversao%'`,
    [empresaId, vendaId],
  )?.p ?? 0);
  const disponivel = Math.max(0, ganhos + revertidos);
  const proporcional = Math.round(ganhos * (Number(valorDevolvido) / Number(venda.total_centavos)));
  const reverter = Math.min(disponivel, Math.max(0, proporcional));
  if (reverter <= 0) return 0;
  inserirMovimento({
    empresaId, clienteId: venda.cliente_id, vendaId, tipo: "reversao_devolucao", pontos: -reverter,
    motivo: `Devolução ${devolucaoId}`, referenciaTipo: "devolucao_venda", referenciaId: devolucaoId, utilizadorId,
  });
  return reverter;
}

export function criarRecompensa({ empresaId, nome, descricao = null, pontos, descontoCentavos = 0 }) {
  const nomeLimpo = texto(nome, "nome", { obrigatorio: true, max: 120 });
  const custo = Number(pontos);
  if (!Number.isInteger(custo) || custo <= 0) throw erro400("Pontos da recompensa inválidos.");
  const desconto = Number(descontoCentavos) || 0;
  if (!Number.isInteger(desconto) || desconto < 0) throw erro400("Valor de desconto inválido.");
  const id = crypto.randomUUID().replace(/-/g, "");
  run(
    `INSERT INTO fidelizacao_recompensas (id, empresa_id, nome, descricao, pontos, desconto_centavos)
     VALUES (?,?,?,?,?,?)`,
    [id, empresaId, nomeLimpo, opcional(descricao, 300), custo, desconto],
  );
  return get(`SELECT * FROM fidelizacao_recompensas WHERE id = ?`, [id]);
}

export function actualizarRecompensa({ empresaId, recompensaId, corpo = {} }) {
  const actual = get(
    `SELECT * FROM fidelizacao_recompensas WHERE id = ? AND empresa_id = ?`,
    [recompensaId, empresaId],
  );
  if (!actual) throw erro404("Recompensa não encontrada.");
  const pontos = corpo.pontos === undefined ? actual.pontos : Number(corpo.pontos);
  if (!Number.isInteger(pontos) || pontos <= 0) throw erro400("Pontos inválidos.");
  run(
    `UPDATE fidelizacao_recompensas SET nome = ?, descricao = ?, pontos = ?, desconto_centavos = ?, activo = ?
      WHERE id = ? AND empresa_id = ?`,
    [
      corpo.nome !== undefined ? texto(corpo.nome, "nome", { obrigatorio: true, max: 120 }) : actual.nome,
      corpo.descricao !== undefined ? opcional(corpo.descricao, 300) : actual.descricao,
      pontos,
      corpo.descontoCentavos !== undefined ? Number(corpo.descontoCentavos) : actual.desconto_centavos,
      corpo.activo !== undefined ? bool(corpo.activo) : actual.activo,
      recompensaId, empresaId,
    ],
  );
  return get(`SELECT * FROM fidelizacao_recompensas WHERE id = ?`, [recompensaId]);
}

export function resgatarPontos({ empresaId, clienteId, recompensaId, utilizadorId = null }) {
  return transacao(() => {
    const cliente = obterClienteSimples(empresaId, clienteId);
    if (cliente.anonimizado) throw erro409("Cliente anonimizado não participa no programa.");
    const config = configFidelizacao(empresaId);
    if (!config.activo) throw erro409("O programa de fidelização não está activo.");
    const recompensa = get(
      `SELECT * FROM fidelizacao_recompensas WHERE id = ? AND empresa_id = ? AND activo = 1`,
      [recompensaId, empresaId],
    );
    if (!recompensa) throw erro400("Recompensa inválida ou inactiva.");
    expirarPontosCliente(empresaId, clienteId);
    const saldo = saldoPontos(empresaId, clienteId);
    if (recompensa.pontos < config.minimo_resgate) {
      throw erro409(`O resgate mínimo é de ${config.minimo_resgate} pontos.`);
    }
    if (saldo < recompensa.pontos) {
      throw erro409(`Saldo insuficiente: ${saldo} ponto(s) disponível(is).`, { saldo, necessarios: recompensa.pontos });
    }
    const id = crypto.randomUUID().replace(/-/g, "");
    const codigo = `RES-${new Date().getFullYear()}-${String(Math.floor(Math.random() * 900000) + 100000)}`;
    run(
      `INSERT INTO fidelizacao_resgates
         (id, empresa_id, cliente_id, recompensa_id, pontos, desconto_centavos, codigo, utilizador_id)
       VALUES (?,?,?,?,?,?,?,?)`,
      [id, empresaId, clienteId, recompensa.id, recompensa.pontos, recompensa.desconto_centavos, codigo, utilizadorId],
    );
    run(
      `INSERT INTO fidelizacao_movimentos
         (empresa_id, cliente_id, tipo, pontos, motivo, referencia_tipo, referencia_id, utilizador_id)
       VALUES (?,?, 'resgate', ?, ?, 'resgate', ?, ?)`,
      [empresaId, clienteId, -recompensa.pontos, `Resgate ${codigo}: ${recompensa.nome}`, id, utilizadorId],
    );
    return {
      resgate: get(`SELECT * FROM fidelizacao_resgates WHERE id = ?`, [id]),
      saldo: saldoPontos(empresaId, clienteId),
    };
  });
}

export function utilizarResgate({ empresaId, clienteId, resgateId, vendaId = null }) {
  const resgate = get(
    `SELECT * FROM fidelizacao_resgates WHERE id = ? AND empresa_id = ? AND cliente_id = ?`,
    [resgateId, empresaId, clienteId],
  );
  if (!resgate) throw erro404("Resgate não encontrado para este cliente.");
  if (resgate.estado !== "disponivel") throw erro409("Este resgate já não está disponível.");
  if (vendaId) {
    const venda = get(`SELECT id FROM vendas WHERE id = ? AND empresa_id = ?`, [vendaId, empresaId]);
    if (!venda) throw erro400("Venda inválida para associar ao resgate.");
  }
  run(
    `UPDATE fidelizacao_resgates SET estado = 'utilizado', venda_id = ?, utilizado_em = ? WHERE id = ?`,
    [vendaId, agora(), resgateId],
  );
  return get(`SELECT * FROM fidelizacao_resgates WHERE id = ?`, [resgateId]);
}

/* ----------------------------- COMUNICACOES ------------------------------ */

export function registarComunicacao({
  empresaId, clienteId, utilizadorId = null, canal, direccao = "saida", assunto = null,
  mensagem, campanha = false, enviar = false,
}) {
  const cliente = obterClienteSimples(empresaId, clienteId);
  if (!CANAIS_COMUNICACAO.includes(canal)) throw erro400("Canal de comunicação inválido.");
  const textoMensagem = texto(mensagem, "mensagem", { obrigatorio: true, max: 2000 });
  const comercial = bool(campanha);
  if (comercial && !cliente.consentimento_comercial) {
    throw erro409("Cliente sem consentimento para comunicações comerciais. Registe o consentimento antes de continuar.");
  }
  if (enviar) {
    throw erro409(
      "Envio automático não está configurado. O LUGAFARMA registou comunicações apenas como histórico; " +
      "ligue uma integração oficial de WhatsApp/email/SMS antes de enviar mensagens.",
    );
  }
  const id = crypto.randomUUID().replace(/-/g, "");
  run(
    `INSERT INTO comunicacoes_cliente
       (id, empresa_id, cliente_id, canal, direccao, assunto, mensagem, campanha, estado, consentimento, utilizador_id)
     VALUES (?,?,?,?,?,?,?,?, 'registado', ?, ?)`,
    [id, empresaId, clienteId, canal, direccao === "entrada" ? "entrada" : "saida",
     opcional(assunto, 160), textoMensagem, comercial, cliente.consentimento_comercial, utilizadorId],
  );
  registarAcesso({
    empresaId, clienteId, utilizadorId, utilizadorNome: null, acao: "comunicacao",
    detalhe: `${canal}${comercial ? " (campanha)" : ""}`,
  });
  return get(`SELECT * FROM comunicacoes_cliente WHERE id = ?`, [id]);
}

export function registarConsentimento({
  empresaId, clienteId, utilizadorId = null, tipo, accao, finalidade, canal = null,
}) {
  if (!TIPOS_CONSENTIMENTO.includes(tipo)) throw erro400("Tipo de consentimento inválido.");
  if (!["concedido", "revogado"].includes(accao)) throw erro400("Acção de consentimento inválida.");
  const finalidadeLimpa = texto(finalidade, "finalidade", { obrigatorio: true, max: 240 });
  return transacao(() => {
    const cliente = obterClienteSimples(empresaId, clienteId);
    if (cliente.anonimizado) throw erro409("Cliente anonimizado.");
    run(
      `INSERT INTO consentimentos_cliente (empresa_id, cliente_id, tipo, accao, finalidade, canal, utilizador_id)
       VALUES (?,?,?,?,?,?,?)`,
      [empresaId, clienteId, tipo, accao, finalidadeLimpa, canal, utilizadorId],
    );
    if (tipo === "comercial") {
      run(
        `UPDATE clientes SET consentimento_comercial = ?, consentimento_comercial_em = ?,
           canais_comunicacao = CASE WHEN ? = 0 THEN '[]' ELSE canais_comunicacao END,
           actualizado_em = ? WHERE id = ? AND empresa_id = ?`,
        [accao === "concedido" ? 1 : 0, accao === "concedido" ? agora() : null,
         accao === "concedido" ? 1 : 0, agora(), clienteId, empresaId],
      );
    }
    if (tipo === "dados") {
      run(
        `UPDATE clientes SET consentimento_dados = ?, consentimento_dados_em = ?, actualizado_em = ?
          WHERE id = ? AND empresa_id = ?`,
        [accao === "concedido" ? 1 : 0, accao === "concedido" ? agora() : null, agora(), clienteId, empresaId],
      );
    }
    registarAcesso({
      empresaId, clienteId, utilizadorId, utilizadorNome: null, acao: `consentimento_${accao}`,
      detalhe: `${tipo}: ${finalidadeLimpa}`,
    });
    return get(
      `SELECT * FROM consentimentos_cliente WHERE empresa_id = ? AND cliente_id = ?
        ORDER BY criado_em DESC LIMIT 1`,
      [empresaId, clienteId],
    );
  });
}

/* ------------------------------- PRIVACIDADE ----------------------------- */

export function configPrivacidade(empresaId) {
  const config = get(`SELECT * FROM configuracoes_privacidade WHERE empresa_id = ?`, [empresaId]);
  return {
    retencao_meses: Number(config?.retencao_meses ?? 60),
    finalidade_padrao: config?.finalidade_padrao ?? null,
    actualizado_em: config?.actualizado_em ?? null,
  };
}

export function guardarConfigPrivacidade({ empresaId, retencaoMeses, finalidadePadrao }) {
  const actual = configPrivacidade(empresaId);
  const retencao = retencaoMeses === undefined ? actual.retencao_meses : Number(retencaoMeses);
  if (!Number.isInteger(retencao) || retencao < 1 || retencao > 600) throw erro400("Retenção inválida (1 a 600 meses).");
  run(
    `INSERT INTO configuracoes_privacidade (empresa_id, retencao_meses, finalidade_padrao, actualizado_em)
     VALUES (?,?,?,?)
     ON CONFLICT(empresa_id) DO UPDATE SET retencao_meses = excluded.retencao_meses,
       finalidade_padrao = excluded.finalidade_padrao, actualizado_em = excluded.actualizado_em`,
    [empresaId, retencao, opcional(finalidadePadrao, 240), agora()],
  );
  return configPrivacidade(empresaId);
}

export function guardarDocumentoCliente({
  empresaId, clienteId, utilizadorId = null, nome, tipo = "outro", finalidade, conteudoBase64,
}) {
  const cliente = obterClienteSimples(empresaId, clienteId);
  if (cliente.anonimizado) throw erro409("Cliente anonimizado não aceita novos documentos.");
  const nomeLimpo = texto(nome, "nome", { obrigatorio: true, max: 160 });
  const finalidadeLimpa = texto(finalidade, "finalidade", { obrigatorio: true, max: 240 });
  if (!conteudoBase64) throw erro400("Conteúdo do documento em falta.");
  const tamanho = Buffer.byteLength(String(conteudoBase64), "base64");
  if (tamanho <= 0 || tamanho > 1024 * 1024) throw erro400("O documento deve ter no máximo 1 MB.");
  const id = crypto.randomUUID().replace(/-/g, "");
  run(
    `INSERT INTO clientes_documentos
       (id, empresa_id, cliente_id, nome, tipo, finalidade, conteudo, tamanho_bytes, autorizado_por)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [id, empresaId, clienteId, nomeLimpo, String(tipo).slice(0, 40), finalidadeLimpa,
     String(conteudoBase64), tamanho, utilizadorId],
  );
  registarAcesso({
    empresaId, clienteId, utilizadorId, utilizadorNome: null, acao: "anexar_documento",
    detalhe: `${nomeLimpo} (${finalidadeLimpa})`,
  });
  return get(
    `SELECT id, nome, tipo, finalidade, tamanho_bytes, activo, criado_em
       FROM clientes_documentos WHERE id = ?`,
    [id],
  );
}

export function obterDocumentoCliente({ empresaId, clienteId, documentoId, utilizadorId, utilizadorNome }) {
  const documento = get(
    `SELECT * FROM clientes_documentos WHERE id = ? AND cliente_id = ? AND empresa_id = ? AND activo = 1`,
    [documentoId, clienteId, empresaId],
  );
  if (!documento) throw erro404("Documento não encontrado.");
  registarAcesso({
    empresaId, clienteId, utilizadorId, utilizadorNome, acao: "descarregar_documento",
    detalhe: documento.nome,
  });
  return documento;
}

export function desactivarDocumentoCliente({ empresaId, clienteId, documentoId, utilizadorId, utilizadorNome }) {
  const documento = get(
    `SELECT * FROM clientes_documentos WHERE id = ? AND cliente_id = ? AND empresa_id = ?`,
    [documentoId, clienteId, empresaId],
  );
  if (!documento) throw erro404("Documento não encontrado.");
  run(`UPDATE clientes_documentos SET activo = 0 WHERE id = ?`, [documentoId]);
  registarAcesso({
    empresaId, clienteId, utilizadorId, utilizadorNome, acao: "remover_documento",
    detalhe: documento.nome,
  });
  return { ok: true };
}

export function exportarDadosCliente({ empresaId, clienteId, utilizadorId, utilizadorNome }) {
  const perfil = obterPerfilCliente(empresaId, clienteId, {
    utilizadorId, utilizadorNome, podeClinico: true, incluirPrivacidade: true,
  });
  registarAcesso({
    empresaId, clienteId, utilizadorId, utilizadorNome, acao: "exportar",
    detalhe: "Exportação de dados pessoais",
  });
  return {
    exportado_em: agora(),
    aviso: "Exportação de dados pessoais autorizada. Trate o ficheiro como confidencial.",
    cliente: perfil.cliente,
    agregados: perfil.agregados,
    vendas: perfil.vendas,
    documentos_fiscais: perfil.documentos,
    devolucoes: perfil.devolucoes,
    comunicacoes: perfil.comunicacoes,
    consentimentos: perfil.consentimentos,
    documentos_pessoais: perfil.documentos_pessoais,
    fidelizacao: {
      saldo: perfil.fidelizacao.saldo,
      historico: perfil.fidelizacao.historico,
      resgates: perfil.fidelizacao.resgates,
    },
  };
}

/**
 * Anonimiza dados pessoais apenas quando nao existem documentos fiscais
 * associados (obrigacao legal de conservacao). Mantem a ligacao financeira
 * pelo id/codigo, sem expor a identidade.
 */
export function anonimizarCliente({ empresaId, clienteId, utilizadorId, utilizadorNome, motivo }) {
  const justificacao = texto(motivo, "motivo", { obrigatorio: true, max: 300 });
  return transacao(() => {
    const cliente = obterClienteSimples(empresaId, clienteId);
    if (cliente.anonimizado) throw erro409("Cliente já anonimizado.");
    const fiscais = get(
      `SELECT COUNT(*) AS c FROM documentos_fiscais d JOIN vendas v ON v.documento_fiscal_id = d.id
        WHERE v.empresa_id = ? AND v.cliente_id = ?`,
      [empresaId, clienteId],
    );
    if (Number(fiscais?.c ?? 0) > 0) {
      throw erro409(
        "Existem documentos fiscais associados que devem ser conservados. " +
        "A anonimização não é permitida enquanto a obrigação legal de conservação se mantiver.",
        { documentos_fiscais: Number(fiscais.c), codigo: "RETENCAO_FISCAL" },
      );
    }
    run(
      `UPDATE clientes SET nome = 'Cliente anonimizado', nif = NULL, telefone = NULL, email = NULL,
         endereco = NULL, municipio = NULL, provincia = NULL, data_nascimento = NULL, sexo = NULL,
         notas = NULL, observacoes_administrativas = NULL, preferencias_atendimento = NULL,
         documento_tipo = NULL, documento_numero = NULL, canais_comunicacao = '[]',
         consentimento_comercial = 0, consentimento_comercial_em = NULL, consentimento_dados = 0,
         consentimento_dados_em = NULL, fidelizacao_inscrito = 0, anonimizado = 1,
         actualizado_em = ?, actualizado_por = ? WHERE id = ? AND empresa_id = ?`,
      [agora(), utilizadorId, clienteId, empresaId],
    );
    run(`UPDATE clientes_documentos SET conteudo = NULL, activo = 0 WHERE empresa_id = ? AND cliente_id = ?`, [empresaId, clienteId]);
    run(`UPDATE comunicacoes_cliente SET mensagem = '[conteúdo eliminado por anonimização]' WHERE empresa_id = ? AND cliente_id = ?`, [empresaId, clienteId]);
    run(
      `INSERT INTO consentimentos_cliente (empresa_id, cliente_id, tipo, accao, finalidade, utilizador_id)
       VALUES (?,?, 'dados', 'revogado', ?, ?)`,
      [empresaId, clienteId, `Anonimização: ${justificacao}`, utilizadorId],
    );
    registarAcesso({
      empresaId, clienteId, utilizadorId, utilizadorNome, acao: "anonimizar", detalhe: justificacao,
    });
    return get(`SELECT * FROM clientes WHERE id = ?`, [clienteId]);
  });
}

/* -------------------------------- RELATORIOS ----------------------------- */

export function relatorioClientes(empresaId, tipo, { desde = null, ate = null } = {}) {
  const de = desde ? String(desde).slice(0, 10) : null;
  const ateFinal = ate ? String(ate).slice(0, 10) : null;
  const base = listarClientes(empresaId, { desde: de, ate: ateFinal, limite: 5000, ordenar: "valor" });
  const filtro = (segmento) => base.dados.filter((c) => c.segmento === segmento
    || (segmento === "activos" && ["recente", "frequente", "activo"].includes(c.segmento)));
  switch (tipo) {
    case "novos":
      return {
        colunas: ["Código", "Nome", "Telefone", "Email", "Registado em"],
        linhas: base.dados.map((c) => [c.codigo_cliente, c.nome, c.telefone ?? "", c.email ?? "", c.criado_em]),
      };
    case "activos":
      return {
        colunas: ["Código", "Nome", "Compras", "Última compra", "Total (Kz)"],
        linhas: filtro("activos").map((c) => [c.codigo_cliente, c.nome, c.total_compras, c.ultima_compra ?? "", (c.total_compras_centavos / 100).toFixed(2)]),
      };
    case "inactivos":
      return {
        colunas: ["Código", "Nome", "Última compra", "Telefone"],
        linhas: filtro("inactivo").map((c) => [c.codigo_cliente, c.nome, c.ultima_compra ?? "Sem compras", c.telefone ?? ""]),
      };
    case "frequencia":
      return {
        colunas: ["Código", "Nome", "Compras", "Frequência (compras/registo)", "Última compra"],
        linhas: base.dados.map((c) => [c.codigo_cliente, c.nome, c.total_compras, c.total_compras, c.ultima_compra ?? ""]),
      };
    case "valor_medio":
    case "valor-medio":
      return {
        colunas: ["Código", "Nome", "Compras", "Total (Kz)", "Média por compra (Kz)"],
        linhas: base.dados.map((c) => [
          c.codigo_cliente, c.nome, c.total_compras, (c.total_compras_centavos / 100).toFixed(2),
          c.total_compras > 0 ? (c.total_compras_centavos / c.total_compras / 100).toFixed(2) : "0.00",
        ]),
      };
    case "fidelizacao":
      return {
        colunas: ["Código", "Nome", "Inscrito", "Saldo de pontos"],
        linhas: base.dados.filter((c) => Number(c.fidelizacao_inscrito) === 1)
          .map((c) => [c.codigo_cliente, c.nome, "Sim", Number(c.pontos_saldo ?? 0)]),
      };
    case "pontos": {
      const movimentos = all(
        `SELECT fm.criado_em, c.codigo_cliente, c.nome, fm.tipo, fm.pontos, fm.motivo
           FROM fidelizacao_movimentos fm JOIN clientes c ON c.id = fm.cliente_id
          WHERE fm.empresa_id = ? ${de ? "AND date(fm.criado_em) >= date(?)" : ""} ${ateFinal ? "AND date(fm.criado_em) <= date(?)" : ""}
          ORDER BY fm.criado_em DESC`,
        [empresaId, ...(de ? [de] : []), ...(ateFinal ? [ateFinal] : [])],
      );
      return {
        colunas: ["Data", "Código", "Cliente", "Tipo", "Pontos", "Motivo"],
        linhas: movimentos.map((m) => [m.criado_em, m.codigo_cliente, m.nome, m.tipo, m.pontos, m.motivo ?? ""]),
      };
    }
    case "evolucao": {
      const evolucao = all(
        `SELECT strftime('%Y-%m', criado_em) AS mes, COUNT(*) AS total
           FROM clientes WHERE empresa_id = ?
            ${de ? "AND date(criado_em) >= date(?)" : ""} ${ateFinal ? "AND date(criado_em) <= date(?)" : ""}
          GROUP BY mes ORDER BY mes`,
        [empresaId, ...(de ? [de] : []), ...(ateFinal ? [ateFinal] : [])],
      );
      return {
        colunas: ["Mês", "Novos clientes"],
        linhas: evolucao.map((e) => [e.mes, e.total]),
      };
    }
    default:
      throw erro404("Relatório de clientes não encontrado.");
  }
}
