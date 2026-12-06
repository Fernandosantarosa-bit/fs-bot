import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import QRCode from "qrcode";
import { Router } from "express";
import { agoraISO, all, caminhoBaseDados, db, get, novoId, run, transacao } from "../db.js";
import { exigirAcessoPlataforma, exigirPermissaoPlataforma, verificarPalavraPasse } from "../auth.js";
import {
  PAPEIS_CONVIDAVEIS, aceitarConvite, actualizarMembroFs, criarConviteMembro,
  empresaPlataforma, listarConvitesFs, listarMembrosFs, revogarConvite,
} from "../services/membros.js";
import {
  listarPedidosFs, obterPedidoFs, aprovarPedidoFs, rejeitarPedidoFs,
  suspenderMembroFs, revogarMembroFs, atribuirPapelFs, PAPEIS_REGISTO_FS,
} from "../services/registosFs.js";
import { cifrarSegredo, decifrarSegredo, gerarSegredoTotp, urlOtpAuth, verificarCodigoTotp } from "../mfa.js";
import { assegurar, dataISO, email, erro400, erro403, erro404, erro409, inteiro, texto } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import { listarAvaliacoesLugafarma } from "../services/avaliacoes-lugafarma.js";
import { activarSubscricao, suspenderExpiradas } from "../services/subscricoes.js";
import { notificarRespostaTicket } from "../services/notificacoes-suporte.js";

const router = Router();
const erros = (fn) => assegurar(fn);

router.use("/admin", exigirAcessoPlataforma);

// Guardas por domínio. Rotas não cobertas por nenhum prefixo abaixo não existem,
// por isso o acesso por omissão é negado.
router.use("/admin/dashboard", exigirPermissaoPlataforma("plataforma:painel:ler"));
router.use("/admin/farmacias", exigirPermissaoPlataforma("plataforma:farmacias:ler"));
router.use("/admin/utilizadores", exigirPermissaoPlataforma("plataforma:utilizadores:ler"));
router.use("/admin/planos", exigirPermissaoPlataforma("plataforma:subscricoes:gerir"));
router.use("/admin/subscricoes", (req, res, next) => {
  const permissao = req.method === "GET"
    ? "plataforma:subscricoes:ler"
    : "plataforma:subscricoes:gerir";
  return exigirPermissaoPlataforma(permissao)(req, res, next);
});
router.use("/admin/licencas", exigirPermissaoPlataforma("plataforma:licencas:gerir"));
router.use("/admin/tickets", exigirPermissaoPlataforma("plataforma:suporte"));
router.use("/admin/integracoes", exigirPermissaoPlataforma("plataforma:integracoes"));
router.use("/admin/configuracoes", exigirPermissaoPlataforma("plataforma:configuracao"));
router.use("/admin/auditoria", exigirPermissaoPlataforma("plataforma:auditoria"));
router.use("/admin/seguranca", exigirPermissaoPlataforma("plataforma:seguranca"));
router.use("/admin/acessos-excepcionais", exigirPermissaoPlataforma("plataforma:seguranca"));
router.use("/admin/relatorios", exigirPermissaoPlataforma("plataforma:relatorios"));
router.use("/admin/export", exigirPermissaoPlataforma("plataforma:relatorios"));
router.use("/admin/avisos", exigirPermissaoPlataforma("plataforma:configuracao"));
router.use("/admin/pagamentos-subscricao", (req, res, next) => {
  const permissao = req.method === "GET"
    ? "plataforma:pagamentos:ler"
    : "plataforma:pagamentos:gerir";
  return exigirPermissaoPlataforma(permissao)(req, res, next);
});
router.use("/admin/descontos", exigirPermissaoPlataforma("plataforma:subscricoes:gerir"));
router.use("/admin/membros", exigirPermissaoPlataforma("plataforma:membros:ler"));
router.use("/admin/convites", exigirPermissaoPlataforma("plataforma:membros:ler"));
router.use("/admin/trials", (req, res, next) => {
  const permissao = req.method === "GET"
    ? "plataforma:subscricoes:ler"
    : "plataforma:subscricoes:gerir";
  return exigirPermissaoPlataforma(permissao)(req, res, next);
});
router.use("/admin/organizacoes", exigirPermissaoPlataforma("plataforma:farmacias:ler"));
router.use("/admin/notificacoes", exigirPermissaoPlataforma("plataforma:painel:ler"));
router.use("/admin/monitorizacao", exigirPermissaoPlataforma("plataforma:seguranca"));
router.use("/admin/backups", exigirPermissaoPlataforma("plataforma:seguranca"));
router.use("/admin/presenca", exigirPermissaoPlataforma("plataforma:painel:ler"));

const exigirGestaoMembros = exigirPermissaoPlataforma("plataforma:membros:gerir");

const ESTADOS_SUBSCRICAO = ["pendente", "activa", "expirada", "cancelada", "substituida"];
const ESTADOS_TICKET = ["aberto", "em_progresso", "resolvido", "fechado"];
const ESTADOS_INTEGRACAO = ["activa", "inactiva", "erro"];
const CHAVES_CONFIG = ["nome_plataforma", "email_suporte", "url_publica", "aviso_manutencao"];

function paginacao(req) {
  const pagina = Math.max(1, Number(req.query.page) || 1);
  const limite = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
  return { pagina, limite, offset: (pagina - 1) * limite };
}

function respostaPaginada(dados, total, pag) {
  return {
    dados,
    paginacao: {
      pagina: pag.pagina,
      limite: pag.limite,
      total,
      paginas: Math.max(1, Math.ceil(total / pag.limite)),
    },
  };
}

function exigirFarmacia(id) {
  const empresa = get(`SELECT id, nome, ativo FROM empresas WHERE id = ? AND tipo = 'farmacia'`, [id]);
  if (!empresa) throw erro404("Farmácia não encontrada.");
  return empresa;
}

function auditarAdmin(req, acao, entidade, entidadeId, detalhes = null) {
  auditar(req, { acao, entidade, entidadeId, detalhes });
}

function csv(valor) {
  const textoValor = String(valor ?? "");
  const seguro = /^[=+\-@]/.test(textoValor) ? `'${textoValor}` : textoValor;
  return `"${seguro.replace(/"/g, '""')}"`;
}

/* ------------------------------- PRESENÇA / HEARTBEAT ------------------------------- */

router.post("/admin/presenca/heartbeat", erros((req, res) => {
  run(`UPDATE utilizadores SET ultimo_acesso_em = ? WHERE id = ?`, [agoraISO(), req.auth.utilizador.id]);
  res.json({ dados: { ok: true, actualizado_em: agoraISO() } });
}));

router.get("/admin/presenca/online", erros((req, res) => {
  const minutos = Math.min(60, Math.max(1, Number(req.query.minutos) || 15));
  const dados = all(
    `SELECT u.id, u.nome, u.email, u.ultimo_acesso_em, u.ativo
       FROM utilizadores u
      WHERE u.ultimo_acesso_em IS NOT NULL
        AND u.ultimo_acesso_em >= datetime('now', '-' || ? || ' minutes')
      ORDER BY u.ultimo_acesso_em DESC`,
    [minutos],
  );
  res.json({ dados, actualizado_em: agoraISO(), janela_minutos: minutos });
}));

/* ------------------------------- DASHBOARD ------------------------------- */

router.get("/admin/dashboard", erros((req, res) => {
  const farmacias = get(`SELECT COUNT(*) AS n FROM empresas WHERE tipo = 'farmacia'`).n;
  const activas = get(`SELECT COUNT(*) AS n FROM empresas WHERE tipo = 'farmacia' AND ativo = 1`).n;
  const suspensas = get(`SELECT COUNT(*) AS n FROM empresas WHERE tipo = 'farmacia' AND ativo = 0`).n;
  const pendentes = get(
    `SELECT COUNT(*) AS n FROM empresas e
      WHERE e.tipo = 'farmacia'
        AND NOT EXISTS (SELECT 1 FROM subscricoes s WHERE s.empresa_id = e.id AND s.estado IN ('activa', 'ativo'))`,
  ).n;
  const organizacoes = get(`SELECT COUNT(*) AS n FROM empresas WHERE tipo = 'farmacia'`).n;
  const organizacoesActivas = get(`SELECT COUNT(*) AS n FROM empresas WHERE tipo = 'farmacia' AND ativo = 1`).n;
  const filiais = get(`SELECT COUNT(*) AS n FROM filiais`).n;
  const filiaisActivas = get(`SELECT COUNT(*) AS n FROM filiais WHERE ativo = 1`).n;
  const utilizadoresOnline = get(
    `SELECT COUNT(DISTINCT u.id) AS n FROM utilizadores u
      WHERE u.ultimo_acesso_em IS NOT NULL
        AND u.ultimo_acesso_em >= datetime('now', '-15 minutes')`,
  ).n;
  const subscricoesAVencer = get(
    `SELECT COUNT(*) AS n FROM subscricoes s JOIN empresas e ON e.id = s.empresa_id
      WHERE e.tipo = 'farmacia' AND s.estado IN ('activa', 'ativo')
        AND s.fim IS NOT NULL AND date(s.fim) BETWEEN date('now') AND date('now', '+30 days')`,
  ).n;
  const pagamentosPendentes = get(
    `SELECT COUNT(*) AS n, COALESCE(SUM(valor_centavos), 0) AS v
       FROM pagamentos_subscricao WHERE estado = 'pendente'`,
  );
  const receitaBruta = get(`SELECT COALESCE(SUM(valor_centavos), 0) AS v FROM pagamentos_subscricao`).v;
  const receitaRecebida = get(`SELECT COALESCE(SUM(valor_centavos), 0) AS v FROM pagamentos_subscricao WHERE estado = 'confirmado'`).v;
  const receitaReembolsos = get(`SELECT COALESCE(SUM(valor_centavos), 0) AS v FROM pagamentos_subscricao WHERE estado = 'reembolsado'`).v;
  const receitaPendente = get(`SELECT COALESCE(SUM(valor_centavos), 0) AS v FROM pagamentos_subscricao WHERE estado = 'pendente'`).v;
  const receitaMesAtual = get(
    `SELECT COALESCE(SUM(valor_centavos), 0) AS v FROM pagamentos_subscricao
      WHERE estado = 'confirmado' AND strftime('%Y-%m', criado_em) = strftime('%Y-%m', 'now')`,
  ).v;
  const receitaMesAnterior = get(
    `SELECT COALESCE(SUM(valor_centavos), 0) AS v FROM pagamentos_subscricao
      WHERE estado = 'confirmado' AND strftime('%Y-%m', criado_em) = strftime('%Y-%m', 'now', '-1 month')`,
  ).v;
  const evolucaoPercentual = Number(receitaMesAnterior) > 0
    ? Math.round(((Number(receitaMesAtual) - Number(receitaMesAnterior)) / Number(receitaMesAnterior)) * 10000) / 100
    : null;
  const alertasSeguranca = get(
    `SELECT COUNT(*) AS n FROM registos_auditoria
      WHERE acao = 'login_falhado' AND criado_em >= datetime('now', '-24 hours')`,
  ).n;
  const administradoresPlataforma = get(`SELECT COUNT(*) AS n FROM administradores_plataforma WHERE ativo = 1`).n;
  const sessaoAtual = get(`SELECT ultimo_acesso_em FROM utilizadores WHERE id = ?`, [req.auth.utilizador.id]);
  const utilizadores = get(
    `SELECT COUNT(DISTINCT u.id) AS n
       FROM utilizadores u
       JOIN membros_empresa m ON m.utilizador_id = u.id
       JOIN empresas e ON e.id = m.empresa_id
      WHERE e.tipo = 'farmacia' AND m.ativo = 1`,
  ).n;
  const subscricoesActivas = get(
    `SELECT COUNT(*) AS n FROM subscricoes s JOIN empresas e ON e.id = s.empresa_id
      WHERE e.tipo = 'farmacia' AND s.estado IN ('activa', 'ativo')`,
  ).n;
  const subscricoesExpiradas = get(
    `SELECT COUNT(*) AS n FROM subscricoes s JOIN empresas e ON e.id = s.empresa_id
      WHERE e.tipo = 'farmacia'
        AND (s.estado IN ('expirada', 'cancelada') OR (s.fim IS NOT NULL AND date(s.fim) < date('now') AND s.estado NOT IN ('activa', 'ativo')))`,
  ).n;
  const licencasActivas = get(
    `SELECT COUNT(*) AS n FROM licencas l JOIN empresas e ON e.id = l.empresa_id
      WHERE e.tipo = 'farmacia' AND l.estado = 'activa'`,
  ).n;
  const ticketsAbertos = get(
    `SELECT COUNT(*) AS n FROM tickets_suporte WHERE estado IN ('aberto', 'em_progresso')`,
  ).n;
  const ticketsTotal = get(`SELECT COUNT(*) AS n FROM tickets_suporte`).n;
  const eventos = all(
    `SELECT id, acao, entidade, entidade_id, detalhes, utilizador_nome, criado_em
       FROM registos_auditoria WHERE empresa_id = ? ORDER BY criado_em DESC LIMIT 8`,
    [req.auth.empresaId],
  );
  // Contagem de notificações não lidas (aproximada; a lista real é calculada em /admin/notificacoes).
  const lidas = new Set(
    all(`SELECT notificacao_id FROM admin_notificacoes_lidas WHERE utilizador_id = ?`, [req.auth.utilizador.id])
      .map((linha) => linha.notificacao_id),
  );
  let notificacoesNaoLidas = 0;
  const contar = (id) => { if (!lidas.has(id)) notificacoesNaoLidas += 1; };
  for (const pedido of all(`SELECT id FROM pedidos_registo_fs WHERE estado = 'email_confirmado' ORDER BY criado_em DESC LIMIT 20`)) contar(`pedido:${pedido.id}`);
  // tickets abertos contam como notificação se não lidos
  for (const t of all(`SELECT id FROM tickets_suporte WHERE estado IN ('aberto','em_progresso') ORDER BY criado_em DESC LIMIT 20`)) contar(`ticket:${t.id}`);
  let estadoBaseDados = "indisponivel";
  try {
    get("SELECT 1 AS ok");
    estadoBaseDados = "operacional";
  } catch {
    /* a falha é reflectida no estado, sem simular disponibilidade */
  }

  res.json({
    dados: {
      plataforma: { nome: req.auth.empresaNome, empresa_id: req.auth.empresaId },
      farmacias: { total: farmacias, activas, suspensas, pendentes },
      utilizadores: { total: utilizadores, online: Number(utilizadoresOnline) },
      organizacoes: { total: organizacoes, activas: organizacoesActivas },
      filiais: { total: filiais, activas: filiaisActivas },
      subscricoes: { activas: subscricoesActivas, expiradas: subscricoesExpiradas, a_vencer: Number(subscricoesAVencer) },
      seguranca: { alertas: alertasSeguranca, administradores: Number(administradoresPlataforma) },
      sessao: { ultimo_acesso_em: sessaoAtual?.ultimo_acesso_em ?? null },
      licencas: { activas: licencasActivas },
      suporte: { abertos: ticketsAbertos, total: ticketsTotal },
      notificacoes: { nao_lidas: notificacoesNaoLidas },
      receita_efectiva: (() => {
        const total = get(`SELECT COALESCE(SUM(valor_centavos),0) AS v FROM pagamentos_subscricao WHERE estado = 'confirmado'`).v;
        const n = get(`SELECT COUNT(*) AS n FROM pagamentos_subscricao WHERE estado = 'confirmado'`).n;
        if (Number(n) === 0) {
          return { valor_centavos: null, moeda: "AOA", estado: "indisponivel", motivo: "Sem pagamentos confirmados." };
        }
        return { valor_centavos: Number(total), moeda: "AOA", estado: "disponivel", motivo: `${n} pagamento(s) confirmado(s).` };
      })(),
      receita: {
        bruta_centavos: Number(receitaBruta),
        recebida_centavos: Number(receitaRecebida),
        reembolsos_centavos: Number(receitaReembolsos),
        pendente_centavos: Number(receitaPendente),
        mes_atual_centavos: Number(receitaMesAtual),
        mes_anterior_centavos: Number(receitaMesAnterior),
        evolucao_percentual: evolucaoPercentual,
        moeda: "AOA",
      },
      pagamentos: { pendentes: Number(pagamentosPendentes.n), pendentes_centavos: Number(pagamentosPendentes.v) },
      servicos: [
        { nome: "API LUGAFARMA", estado: "operacional" },
        { nome: "Base de dados", estado: estadoBaseDados },
        { nome: "Armazenamento de documentos", estado: "local" },
        { nome: "Integração de pagamentos", estado: "não configurada" },
      ],
      eventos,
      actualizado_em: agoraISO(),
    },
  });
}));

router.get("/admin/dashboard/series", erros((req, res) => {
  const dias = Math.min(365, Math.max(1, Number(req.query.dias) || 30));
  const desde = new Date(Date.now() - (dias - 1) * 86_400_000).toISOString().slice(0, 10);
  const listaDias = Array.from({ length: dias }, (_, indice) =>
    new Date(Date.now() - (dias - 1 - indice) * 86_400_000).toISOString().slice(0, 10),
  );
  const farmacias = all(
    `SELECT date(criado_em) AS dia, COUNT(*) AS n FROM empresas
      WHERE tipo = 'farmacia' AND date(criado_em) >= date(?) GROUP BY dia ORDER BY dia`,
    [desde],
  );
  const subscricoes = all(
    `SELECT date(s.criado_em) AS dia, COUNT(*) AS n FROM subscricoes s
       JOIN empresas e ON e.id = s.empresa_id
      WHERE e.tipo = 'farmacia' AND date(s.criado_em) >= date(?) GROUP BY dia ORDER BY dia`,
    [desde],
  );
  const receita = all(
    `SELECT date(criado_em) AS dia, COALESCE(SUM(valor_centavos), 0) AS v
       FROM pagamentos_subscricao
      WHERE estado = 'confirmado' AND date(criado_em) >= date(?)
      GROUP BY dia ORDER BY dia`,
    [desde],
  );
  const actividade = all(
    `SELECT date(criado_em) AS dia, COUNT(*) AS n FROM registos_auditoria
      WHERE empresa_id = ? AND date(criado_em) >= date(?) GROUP BY dia ORDER BY dia`,
    [req.auth.empresaId, desde],
  );
  const planos = all(
    `SELECT COALESCE(p.nome, 'Sem plano') AS nome, COUNT(*) AS n
       FROM subscricoes s JOIN empresas e ON e.id = s.empresa_id
       LEFT JOIN planos_subscricao p ON p.id = s.plano_id
      WHERE e.tipo = 'farmacia' GROUP BY COALESCE(p.nome, 'Sem plano') ORDER BY n DESC`,
  );
  const preencher = (linhas, campo) => {
    const mapa = new Map(linhas.map((linha) => [linha.dia, Number(linha[campo] ?? 0)]));
    return listaDias.map((dia) => ({ dia, valor: mapa.get(dia) ?? 0 }));
  };
  res.json({
    dados: {
      dias,
      desde,
      farmacias: preencher(farmacias, "n"),
      subscricoes: preencher(subscricoes, "n"),
      receita: preencher(receita, "v"),
      actividade: preencher(actividade, "n"),
      planos: planos.map((plano) => ({ nome: plano.nome, total: Number(plano.n) })),
      actualizado_em: agoraISO(),
    },
  });
}));

router.get("/admin/dashboard/top-farmacias", erros((req, res) => {
  const limite = Math.min(20, Math.max(1, Number(req.query.limit) || 10));
  const dados = all(
    `SELECT e.id, e.nome,
            (SELECT COUNT(*) FROM subscricoes s WHERE s.empresa_id = e.id AND s.estado IN ('activa','ativo')) AS subscricoes_activas,
            (SELECT COALESCE(SUM(p.valor_centavos),0) FROM pagamentos_subscricao p WHERE p.empresa_id = e.id AND p.estado = 'confirmado') AS receita_confirmada_centavos,
            (SELECT COUNT(*) FROM filiais f WHERE f.empresa_id = e.id AND f.ativo = 1) AS filiais_activas,
            (SELECT COUNT(*) FROM membros_empresa m WHERE m.empresa_id = e.id AND m.ativo = 1) AS utilizadores
       FROM empresas e WHERE e.tipo = 'farmacia' ORDER BY receita_confirmada_centavos DESC, subscricoes_activas DESC LIMIT ?`,
    [limite],
  );
  res.json({ dados: dados.map((d) => ({ ...d, receita_confirmada_centavos: Number(d.receita_confirmada_centavos) })), actualizado_em: agoraISO() });
}));

router.get("/admin/dashboard/tendencias-mensais", erros((req, res) => {
  const meses = Math.min(24, Math.max(1, Number(req.query.meses) || 12));
  const desde = new Date();
  desde.setMonth(desde.getMonth() - (meses - 1));
  const desdeStr = `${desde.getFullYear()}-${String(desde.getMonth() + 1).padStart(2, "0")}`;
  const listaMeses = Array.from({ length: meses }, (_, i) => {
    const d = new Date();
    d.setMonth(d.getMonth() - (meses - 1 - i));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  const farmacias = all(
    `SELECT strftime('%Y-%m', criado_em) AS mes, COUNT(*) AS n FROM empresas
      WHERE tipo = 'farmacia' AND strftime('%Y-%m', criado_em) >= ? GROUP BY mes`,
    [desdeStr],
  );
  const subscricoes = all(
    `SELECT strftime('%Y-%m', s.criado_em) AS mes, COUNT(*) AS n FROM subscricoes s
       JOIN empresas e ON e.id = s.empresa_id
      WHERE e.tipo = 'farmacia' AND strftime('%Y-%m', s.criado_em) >= ? GROUP BY mes`,
    [desdeStr],
  );
  const receita = all(
    `SELECT strftime('%Y-%m', criado_em) AS mes, COALESCE(SUM(valor_centavos), 0) AS v
       FROM pagamentos_subscricao WHERE estado = 'confirmado' AND strftime('%Y-%m', criado_em) >= ? GROUP BY mes`,
    [desdeStr],
  );
  const preencher = (linhas, campo) => {
    const mapa = new Map(linhas.map((l) => [l.mes, Number(l[campo] ?? 0)]));
    return listaMeses.map((mes) => ({ mes, valor: mapa.get(mes) ?? 0 }));
  };
  res.json({
    dados: {
      meses,
      desde: desdeStr,
      farmacias: preencher(farmacias, "n"),
      subscricoes: preencher(subscricoes, "n"),
      receita: preencher(receita, "v"),
      actualizado_em: agoraISO(),
    },
  });
}));

/* ------------------------------- FARMÁCIAS ------------------------------- */

function filtrosFarmacias(req) {
  const condicoes = ["e.tipo = 'farmacia'"];
  const parametros = [];
  const q = String(req.query.q ?? "").trim();
  if (q) {
    condicoes.push("(e.nome LIKE ? OR e.nif LIKE ? OR e.email LIKE ?)");
    const termo = `%${q}%`;
    parametros.push(termo, termo, termo);
  }
  if (req.query.estado === "activa") condicoes.push("e.ativo = 1");
  if (req.query.estado === "suspensa") condicoes.push("e.ativo = 0");
  return { where: condicoes.join(" AND "), parametros };
}

router.get("/admin/farmacias", erros((req, res) => {
  const pag = paginacao(req);
  const { where, parametros } = filtrosFarmacias(req);
  const total = get(`SELECT COUNT(*) AS n FROM empresas e WHERE ${where}`, parametros).n;
  const dados = all(
    `SELECT e.id, e.nome, e.nif, e.email, e.telefone, e.ativo, e.estado, e.criado_em,
            (SELECT COUNT(*) FROM membros_empresa m WHERE m.empresa_id = e.id AND m.ativo = 1) AS utilizadores,
            (SELECT COUNT(*) FROM filiais f WHERE f.empresa_id = e.id AND f.ativo = 1) AS filiais,
            (SELECT u.nome FROM membros_empresa m JOIN utilizadores u ON u.id = m.utilizador_id
              WHERE m.empresa_id = e.id AND m.ativo = 1 AND m.papel = 'proprietario'
              ORDER BY m.criado_em LIMIT 1) AS responsavel,
            f.nome AS filial_principal, f.provincia, f.municipio,
            s.estado AS subscricao_estado, p.nome AS plano_nome,
            l.estado AS licenca_estado
       FROM empresas e
       LEFT JOIN filiais f ON f.id = (SELECT id FROM filiais WHERE empresa_id = e.id AND ativo = 1 ORDER BY principal DESC, criado_em LIMIT 1)
       LEFT JOIN subscricoes s ON s.id = (SELECT id FROM subscricoes WHERE empresa_id = e.id ORDER BY criado_em DESC LIMIT 1)
       LEFT JOIN planos_subscricao p ON p.id = s.plano_id
       LEFT JOIN licencas l ON l.id = (SELECT id FROM licencas WHERE empresa_id = e.id ORDER BY id DESC LIMIT 1)
      WHERE ${where}
      ORDER BY e.criado_em DESC
      LIMIT ? OFFSET ?`,
    [...parametros, pag.limite, pag.offset],
  ).map((e) => ({ ...e, activa: Number(e.ativo) === 1 }));
  res.json(respostaPaginada(dados, total, pag));
}));

router.get("/admin/farmacias/:id", erros((req, res) => {
  const empresa = exigirFarmacia(req.params.id);
  const subscricao = get(
    `SELECT s.*, p.nome AS plano_nome FROM subscricoes s
       LEFT JOIN planos_subscricao p ON p.id = s.plano_id
      WHERE s.empresa_id = ? ORDER BY s.criado_em DESC LIMIT 1`,
    [empresa.id],
  );
  const licenca = get(
    `SELECT id, chave, estado, emitida_em, expira_em FROM licencas
      WHERE empresa_id = ? ORDER BY id DESC LIMIT 1`,
    [empresa.id],
  );
  const agregados = {
    utilizadores: get(`SELECT COUNT(*) AS n FROM membros_empresa WHERE empresa_id = ? AND ativo = 1`, [empresa.id]).n,
    filiais: get(`SELECT COUNT(*) AS n FROM filiais WHERE empresa_id = ? AND ativo = 1`, [empresa.id]).n,
    tickets: get(`SELECT COUNT(*) AS n FROM tickets_suporte WHERE empresa_id = ?`, [empresa.id]).n,
  };
  // Deliberadamente não devolvemos vendas, stock, receitas, documentos fiscais
  // nem qualquer outro dado clínico/operacional da farmácia.
  res.json({
    dados: {
      empresa: { ...empresa, activa: Number(empresa.ativo) === 1 },
      subscricao,
      licenca,
      agregados,
    },
  });
}));

router.patch("/admin/farmacias/:id/suspender", exigirPermissaoPlataforma("plataforma:farmacias:gerir"), erros((req, res) => {
  const empresa = exigirFarmacia(req.params.id);
  const motivo = texto(req.body?.motivo, "motivo", { obrigatorio: true, max: 400 });
  if (Number(empresa.ativo) === 0) throw erro409("A farmácia já está suspensa.");
  run(`UPDATE empresas SET ativo = 0, estado = 'suspensa' WHERE id = ?`, [empresa.id]);
  auditarAdmin(req, "admin.farmacia.suspender", "empresa", empresa.id, { motivo });
  res.json({ dados: { ok: true, id: empresa.id, activa: false } });
}));

router.patch("/admin/farmacias/:id/reativar", exigirPermissaoPlataforma("plataforma:farmacias:gerir"), erros((req, res) => {
  const empresa = exigirFarmacia(req.params.id);
  if (Number(empresa.ativo) === 1) throw erro409("A farmácia já está activa.");
  run(`UPDATE empresas SET ativo = 1, estado = 'aprovada' WHERE id = ?`, [empresa.id]);
  auditarAdmin(req, "admin.farmacia.reativar", "empresa", empresa.id);
  res.json({ dados: { ok: true, id: empresa.id, activa: true } });
}));

router.patch("/admin/farmacias/:id/aprovar", exigirPermissaoPlataforma("plataforma:farmacias:gerir"), erros((req, res) => {
  const empresa = exigirFarmacia(req.params.id);
  if (empresa.estado === "aprovada") throw erro409("A farmácia já está aprovada.");
  run(`UPDATE empresas SET ativo = 1, estado = 'aprovada' WHERE id = ?`, [empresa.id]);
  // Activar utilizadores e membros.
  run(`UPDATE utilizadores SET ativo = 1, email_confirmado = 1 WHERE id IN (SELECT utilizador_id FROM membros_empresa WHERE empresa_id = ?)`, [empresa.id]);
  run(`UPDATE membros_empresa SET ativo = 1 WHERE empresa_id = ?`, [empresa.id]);
  auditarAdmin(req, "admin.farmacia.aprovar", "empresa", empresa.id);
  res.json({ dados: { ok: true, id: empresa.id, estado: "aprovada" } });
}));

router.patch("/admin/farmacias/:id/rejeitar", exigirPermissaoPlataforma("plataforma:farmacias:gerir"), erros((req, res) => {
  const empresa = exigirFarmacia(req.params.id);
  const motivo = texto(req.body?.motivo, "motivo", { max: 400 });
  run(`UPDATE empresas SET ativo = 0, estado = 'rejeitada' WHERE id = ?`, [empresa.id]);
  run(`UPDATE utilizadores SET ativo = 0, sessoes_revogadas_em = ? WHERE id IN (SELECT utilizador_id FROM membros_empresa WHERE empresa_id = ?)`, [agoraISO(), empresa.id]);
  run(`UPDATE membros_empresa SET ativo = 0 WHERE empresa_id = ?`, [empresa.id]);
  auditarAdmin(req, "admin.farmacia.rejeitar", "empresa", empresa.id, { motivo });
  res.json({ dados: { ok: true, id: empresa.id, estado: "rejeitada" } });
}));

/* ------------------------------ ORGANIZAÇÕES ------------------------------ */

router.get("/admin/organizacoes", erros((req, res) => {
  const empresas = all(
    `SELECT e.id, e.nome, e.nif, e.email, e.telefone, e.ativo, e.estado, e.criado_em,
            (SELECT COUNT(*) FROM membros_empresa m WHERE m.empresa_id = e.id AND m.ativo = 1) AS utilizadores,
            (SELECT COUNT(*) FROM filiais f WHERE f.empresa_id = e.id AND f.ativo = 1) AS filiais_activas,
            (SELECT COUNT(*) FROM subscricoes s WHERE s.empresa_id = e.id AND s.estado IN ('activa', 'ativo')) AS subscricoes_activas,
            (SELECT COALESCE(SUM(p.valor_centavos), 0) FROM pagamentos_subscricao p WHERE p.empresa_id = e.id AND p.estado = 'confirmado') AS receita_confirmada_centavos
       FROM empresas e WHERE e.tipo = 'farmacia' ORDER BY e.nome COLLATE NOCASE`,
  );
  const filiais = all(
    `SELECT id, empresa_id, nome, codigo, municipio, provincia, principal, ativo
       FROM filiais ORDER BY principal DESC, nome COLLATE NOCASE`,
  );
  const porEmpresa = new Map();
  for (const filial of filiais) {
    const lista = porEmpresa.get(filial.empresa_id) ?? [];
    lista.push({ ...filial, activa: Number(filial.ativo) === 1, principal: Number(filial.principal) === 1 });
    porEmpresa.set(filial.empresa_id, lista);
  }
  res.json({
    dados: empresas.map((empresa) => ({
      ...empresa,
      activa: Number(empresa.ativo) === 1,
      filiais: porEmpresa.get(empresa.id) ?? [],
    })),
    actualizado_em: agoraISO(),
  });
}));

/* -------------------------------- UTILIZADORES ---------------------------- */

router.get("/admin/utilizadores", erros((req, res) => {
  const pag = paginacao(req);
  const condicoes = ["e.tipo = 'farmacia'"];
  const parametros = [];
  const q = String(req.query.q ?? "").trim();
  if (q) {
    condicoes.push("(u.nome LIKE ? OR u.email LIKE ? OR e.nome LIKE ?)");
    const termo = `%${q}%`;
    parametros.push(termo, termo, termo);
  }
  if (req.query.empresaId) {
    condicoes.push("e.id = ?");
    parametros.push(req.query.empresaId);
  }
  const where = condicoes.join(" AND ");
  const total = get(
    `SELECT COUNT(*) AS n FROM utilizadores u
       JOIN membros_empresa m ON m.utilizador_id = u.id
       JOIN empresas e ON e.id = m.empresa_id
      WHERE ${where}`,
    parametros,
  ).n;
  const dados = all(
    `SELECT u.id, u.nome, u.email, u.telefone, u.ativo, u.criado_em, u.ultimo_acesso_em,
            m.id AS membro_id, m.papel, m.ativo AS membro_ativo,
            e.id AS empresa_id, e.nome AS empresa_nome
       FROM utilizadores u
       JOIN membros_empresa m ON m.utilizador_id = u.id
       JOIN empresas e ON e.id = m.empresa_id
      WHERE ${where}
      ORDER BY u.criado_em DESC
      LIMIT ? OFFSET ?`,
    [...parametros, pag.limite, pag.offset],
  );
  res.json(respostaPaginada(dados, total, pag));
}));

router.patch("/admin/utilizadores/:id/estado", exigirPermissaoPlataforma("plataforma:utilizadores:gerir"), erros((req, res) => {
  const utilizador = get(`SELECT id, nome, email, ativo FROM utilizadores WHERE id = ?`, [req.params.id]);
  if (!utilizador) throw erro404("Utilizador não encontrado.");
  if (utilizador.id === req.auth.utilizador.id) throw erro400("Não pode alterar o seu próprio estado.");
  if (get(`SELECT 1 AS x FROM administradores_plataforma WHERE utilizador_id = ?`, [utilizador.id])) {
    throw erro403("Contas de administração da plataforma não são geridas por esta via.");
  }
  if (!get(
    `SELECT 1 AS x FROM membros_empresa m JOIN empresas e ON e.id = m.empresa_id
      WHERE m.utilizador_id = ? AND e.tipo = 'farmacia' LIMIT 1`,
    [utilizador.id],
  )) {
    throw erro404("Utilizador sem vínculo a uma farmácia.");
  }
  const ativo = req.body?.ativo;
  if (typeof ativo !== "boolean") throw erro400("O campo ativo deve ser booleano.");
  const motivo = texto(req.body?.motivo, "motivo", { max: 400 });
  run(`UPDATE utilizadores SET ativo = ? WHERE id = ?`, [ativo ? 1 : 0, utilizador.id]);
  auditarAdmin(req, ativo ? "admin.utilizador.activar" : "admin.utilizador.desactivar", "utilizador", utilizador.id, {
    motivo, email: utilizador.email,
  });
  res.json({ dados: { ok: true, id: utilizador.id, ativo } });
}));

/* ---------------------------------- PLANOS -------------------------------- */

function lerPlano(corpo, parcial = false) {
  const dados = {};
  if (!parcial || corpo.codigo !== undefined) {
    const codigo = texto(corpo.codigo, "codigo", { obrigatorio: !parcial, max: 30 });
    if (codigo && !/^[A-Z0-9_-]{2,30}$/i.test(codigo)) throw erro400("Código de plano inválido.");
    dados.codigo = codigo?.toUpperCase();
  }
  if (!parcial || corpo.nome !== undefined) dados.nome = texto(corpo.nome, "nome", { obrigatorio: !parcial, max: 120 });
  if (!parcial || corpo.descricao !== undefined) dados.descricao = texto(corpo.descricao, "descricao", { max: 1000 });
  if (!parcial || corpo.precoCentavos !== undefined) {
    dados.preco_centavos = inteiro(corpo.precoCentavos ?? 0, "precoCentavos", { minimo: 0 });
  }
  if (!parcial || corpo.precoNormalCentavos !== undefined) {
    dados.preco_normal_centavos = inteiro(corpo.precoNormalCentavos ?? 0, "precoNormalCentavos", { minimo: 0 });
  }
  if (!parcial || corpo.precoPromocionalCentavos !== undefined) {
    dados.preco_promocional_centavos = inteiro(corpo.precoPromocionalCentavos ?? 0, "precoPromocionalCentavos", { minimo: 0 });
  }
  if (!parcial || corpo.precoAnualCentavos !== undefined) {
    dados.preco_anual_centavos = inteiro(corpo.precoAnualCentavos ?? 0, "precoAnualCentavos", { minimo: 0 });
  }
  if (!parcial || corpo.campanhaInicio !== undefined) {
    dados.campanha_inicio = dataISO(corpo.campanhaInicio, "campanhaInicio");
  }
  if (!parcial || corpo.campanhaFim !== undefined) {
    dados.campanha_fim = dataISO(corpo.campanhaFim, "campanhaFim");
  }
  if (!parcial || corpo.elegibilidade !== undefined) {
    dados.elegibilidade = texto(corpo.elegibilidade, "elegibilidade", { max: 500 });
  }
  if (!parcial || corpo.campanhaActiva !== undefined) {
    dados.campanha_activa = corpo.campanhaActiva === false ? 0 : 1;
  }
  if (!parcial || corpo.periodicidade !== undefined) {
    const periodicidade = texto(corpo.periodicidade ?? "mensal", "periodicidade", { max: 30 });
    if (!["mensal", "trimestral", "semestral", "anual"].includes(periodicidade)) {
      throw erro400("Periodicidade inválida.");
    }
    dados.periodicidade = periodicidade;
  }
  if (!parcial || corpo.limites !== undefined) {
    dados.limites = corpo.limites === undefined || corpo.limites === null
      ? null
      : JSON.stringify(corpo.limites);
  }
  if (!parcial || corpo.funcionalidades !== undefined) {
    dados.funcionalidades = corpo.funcionalidades === undefined || corpo.funcionalidades === null
      ? null
      : JSON.stringify(corpo.funcionalidades);
  }
  if (!parcial || corpo.activo !== undefined) dados.activo = corpo.activo === false ? 0 : 1;
  return dados;
}

router.get("/admin/planos", erros((_req, res) => {
  const dados = all(`SELECT * FROM planos_subscricao ORDER BY nome`).map((p) => ({
    ...p,
    limites: p.limites ? JSON.parse(p.limites) : null,
    funcionalidades: p.funcionalidades ? JSON.parse(p.funcionalidades) : null,
  }));
  res.json({ dados });
}));

router.post("/admin/planos", erros((req, res) => {
  const plano = lerPlano(req.body ?? {}, false);
  if (get(`SELECT id FROM planos_subscricao WHERE codigo = ?`, [plano.codigo])) {
    throw erro409("Já existe um plano com este código.");
  }
  const id = novoId();
  const agora = agoraISO();
  run(
    `INSERT INTO planos_subscricao
       (id, codigo, nome, descricao, preco_centavos, periodicidade, limites, funcionalidades, activo, criado_em)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [id, plano.codigo, plano.nome, plano.descricao, plano.preco_centavos, plano.periodicidade,
      plano.limites, plano.funcionalidades, plano.activo, agora],
  );
  auditarAdmin(req, "admin.plano.criar", "plano", id, { codigo: plano.codigo });
  res.status(201).json({ dados: get(`SELECT * FROM planos_subscricao WHERE id = ?`, [id]) });
}));

router.patch("/admin/planos/:id", erros((req, res) => {
  const plano = get(`SELECT id FROM planos_subscricao WHERE id = ?`, [req.params.id]);
  if (!plano) throw erro404("Plano não encontrado.");
  const dados = lerPlano(req.body ?? {}, true);
  const colunas = Object.keys(dados);
  if (colunas.length === 0) throw erro400("Nenhum campo para actualizar.");
  if (dados.codigo && get(`SELECT id FROM planos_subscricao WHERE codigo = ? AND id <> ?`, [dados.codigo, plano.id])) {
    throw erro409("Já existe um plano com este código.");
  }
  run(
    `UPDATE planos_subscricao SET ${colunas.map((c) => `${c} = ?`).join(", ")}, actualizado_em = ? WHERE id = ?`,
    [...colunas.map((c) => dados[c]), agoraISO(), plano.id],
  );
  auditarAdmin(req, "admin.plano.actualizar", "plano", plano.id, { campos: colunas });
  res.json({ dados: get(`SELECT * FROM planos_subscricao WHERE id = ?`, [plano.id]) });
}));

/* ------------------------------- SUBSCRIÇÕES ------------------------------ */

router.get("/admin/subscricoes", erros((req, res) => {
  const pag = paginacao(req);
  const condicoes = ["e.tipo = 'farmacia'"];
  const parametros = [];
  if (req.query.estado) {
    if (!ESTADOS_SUBSCRICAO.includes(req.query.estado)) throw erro400("Estado inválido.");
    condicoes.push("s.estado = ?");
    parametros.push(req.query.estado);
  }
  if (req.query.empresaId) {
    condicoes.push("s.empresa_id = ?");
    parametros.push(req.query.empresaId);
  }
  const where = condicoes.join(" AND ");
  const total = get(
    `SELECT COUNT(*) AS n FROM subscricoes s JOIN empresas e ON e.id = s.empresa_id WHERE ${where}`,
    parametros,
  ).n;
  const dados = all(
    `SELECT s.*, e.nome AS empresa_nome, p.nome AS plano_nome, p.codigo AS plano_codigo
       FROM subscricoes s
       JOIN empresas e ON e.id = s.empresa_id
       LEFT JOIN planos_subscricao p ON p.id = s.plano_id
      WHERE ${where}
      ORDER BY s.criado_em DESC LIMIT ? OFFSET ?`,
    [...parametros, pag.limite, pag.offset],
  );
  res.json(respostaPaginada(dados, total, pag));
}));

router.post("/admin/subscricoes", erros((req, res) => {
  const empresaId = texto(req.body?.empresaId, "empresaId", { obrigatorio: true });
  const planoId = texto(req.body?.planoId, "planoId", { obrigatorio: true });
  exigirFarmacia(empresaId);
  if (!get(`SELECT id FROM planos_subscricao WHERE id = ?`, [planoId])) throw erro404("Plano não encontrado.");
  const inicio = dataISO(req.body?.inicio ?? new Date().toISOString().slice(0, 10), "inicio", { obrigatorio: true });
  const fim = dataISO(req.body?.fim, "fim");
  if (fim && fim < inicio) throw erro400("A data de fim não pode ser anterior ao início.");
  const estado = String(req.body?.estado ?? "pendente");
  if (!ESTADOS_SUBSCRICAO.includes(estado)) throw erro400("Estado de subscrição inválido.");
  const renovacao = req.body?.renovacaoAutomatica ? 1 : 0;
  const id = novoId();
  transacao(() => {
    if (estado === "activa") {
      run(
        `UPDATE subscricoes SET estado = 'substituida', actualizado_em = ?
          WHERE empresa_id = ? AND estado IN ('activa', 'ativo')`,
        [agoraISO(), empresaId],
      );
    }
    run(
      `INSERT INTO subscricoes
         (id, empresa_id, plano_id, estado, inicio, fim, renovacao_automatica, motivo, criado_em)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [id, empresaId, planoId, estado, inicio, fim, renovacao, texto(req.body?.motivo, "motivo", { max: 500 }), agoraISO()],
    );
  });
  auditarAdmin(req, "admin.subscricao.criar", "subscricao", id, { empresaId, planoId, estado });
  res.status(201).json({ dados: get(`SELECT * FROM subscricoes WHERE id = ?`, [id]) });
}));

router.patch("/admin/subscricoes/:id", erros((req, res) => {
  const subscricao = get(`SELECT * FROM subscricoes WHERE id = ?`, [req.params.id]);
  if (!subscricao) throw erro404("Subscrição não encontrada.");
  const estado = req.body?.estado === undefined ? subscricao.estado : String(req.body.estado);
  if (!ESTADOS_SUBSCRICAO.includes(estado)) throw erro400("Estado de subscrição inválido.");
  const fim = req.body?.fim === undefined ? subscricao.fim : dataISO(req.body.fim, "fim");
  run(
    `UPDATE subscricoes SET estado = ?, fim = ?, motivo = ?, actualizado_em = ? WHERE id = ?`,
    [estado, fim, texto(req.body?.motivo, "motivo", { max: 500 }), agoraISO(), subscricao.id],
  );
  auditarAdmin(req, "admin.subscricao.actualizar", "subscricao", subscricao.id, { estado, fim });
  res.json({ dados: get(`SELECT * FROM subscricoes WHERE id = ?`, [subscricao.id]) });
}));

/* ------------------------ TRIALS E ASSINATURAS (FS TRADING) ---------------- */

router.get("/admin/trials", erros((req, res) => {
  const pag = paginacao(req);
  const q = String(req.query.q ?? "").trim().toLowerCase();
  const estadoFiltro = String(req.query.estado ?? "").trim();
  const condicoes = ["e.tipo = 'farmacia'"];
  const parametros = [];
  if (q) {
    condicoes.push("(LOWER(e.nome) LIKE ? OR LOWER(u.nome) LIKE ?)");
    parametros.push(`%${q}%`, `%${q}%`);
  }
  if (estadoFiltro) {
    condicoes.push("e.estado = ?");
    parametros.push(estadoFiltro);
  }
  const where = condicoes.join(" AND ");
  const agora = Date.now();
  const total = get(`SELECT COUNT(*) AS n FROM empresas e LEFT JOIN membros_empresa m ON m.empresa_id = e.id AND m.ativo = 1 AND m.papel = 'proprietario' LEFT JOIN utilizadores u ON u.id = m.utilizador_id WHERE ${where}`, parametros).n;
  const dados = all(
    `SELECT e.id, e.nome AS empresa_nome, e.criado_em, e.trial_inicio, e.trial_fim, e.trial_atribuido, e.estado AS estado_empresa,
            u.nome AS responsavel, u.email AS responsavel_email,
            (SELECT s.estado FROM subscricoes s WHERE s.empresa_id = e.id ORDER BY s.criado_em DESC LIMIT 1) AS subscricao_estado,
            (SELECT p.nome FROM subscricoes s LEFT JOIN planos_subscricao p ON p.id = s.plano_id WHERE s.empresa_id = e.id ORDER BY s.criado_em DESC LIMIT 1) AS plano_nome,
            (SELECT s.fim FROM subscricoes s WHERE s.empresa_id = e.id ORDER BY s.criado_em DESC LIMIT 1) AS subscricao_fim,
            (SELECT s.inicio FROM subscricoes s WHERE s.empresa_id = e.id ORDER BY s.criado_em DESC LIMIT 1) AS subscricao_inicio
       FROM empresas e
       LEFT JOIN membros_empresa m ON m.empresa_id = e.id AND m.ativo = 1 AND m.papel = 'proprietario'
       LEFT JOIN utilizadores u ON u.id = m.utilizador_id
      WHERE ${where}
      ORDER BY e.criado_em DESC
      LIMIT ? OFFSET ?`,
    [...parametros, pag.limite, pag.offset],
  ).map((r) => {
    let tempoRestanteMs = 0;
    let estadoTrial = "sem_trial";
    if (r.trial_fim) {
      const fim = new Date(r.trial_fim).getTime();
      tempoRestanteMs = fim - agora;
      if (tempoRestanteMs > 0) {
        estadoTrial = tempoRestanteMs <= 48 * 60 * 60 * 1000 ? "TESTE_A_TERMINAR" : "TESTE_GRATUITO";
      } else {
        // trial expirado - verificar se tem subscricao activa
        if (r.subscricao_estado === "activa") {
          estadoTrial = "ASSINATURA_ATIVA";
        } else {
          estadoTrial = "TESTE_EXPIRADO";
        }
      }
    }
    // se tem subscricao activa, actualizar estado
    if (r.subscricao_estado === "activa") {
      const fimSub = r.subscricao_fim ? new Date(r.subscricao_fim).getTime() : 0;
      if (fimSub > 0 && fimSub - agora <= 7 * 24 * 60 * 60 * 1000) {
        estadoTrial = "ASSINATURA_A_TERMINAR";
      } else if (fimSub > 0 && fimSub <= agora) {
        estadoTrial = "ASSINATURA_EXPIRADA";
      } else {
        estadoTrial = "ASSINATURA_ATIVA";
      }
    }
    // blocked: trial expired and no active subscription
    if (estadoTrial === "TESTE_EXPIRADO") {
      estadoTrial = "ACESSO_BLOQUEADO";
    }
    const dias = Math.floor(tempoRestanteMs / (1000 * 60 * 60 * 24));
    const horas = Math.floor((tempoRestanteMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
    const mins = Math.floor((tempoRestanteMs % (1000 * 60 * 60)) / (1000 * 60));
    return {
      ...r,
      estado_trial: estadoTrial,
      tempo_restante_ms: tempoRestanteMs,
      tempo_restante_fmt: tempoRestanteMs > 0 ? `${dias}d ${horas}h ${mins}m` : "—",
    };
  });
  res.json(respostaPaginada(dados, total, pag));
}));

router.get("/admin/trials/kpis", erros((_req, res) => {
  const agora = new Date().toISOString();
  const hoje = new Date().toISOString().slice(0, 10);
  const em48h = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
  const em7d = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const totalFarmacias = get(`SELECT COUNT(*) AS n FROM empresas WHERE tipo = 'farmacia' AND ativo = 1`).n;
  const emTrial = get(`SELECT COUNT(*) AS n FROM empresas WHERE tipo = 'farmacia' AND ativo = 1 AND trial_fim IS NOT NULL AND trial_fim > ? AND (SELECT COUNT(*) FROM subscricoes s WHERE s.empresa_id = empresas.id AND s.estado = 'activa') = 0`, [agora]).n;
  const iniciadosHoje = get(`SELECT COUNT(*) AS n FROM empresas WHERE tipo = 'farmacia' AND ativo = 1 AND trial_inicio LIKE ?`, [`${hoje}%`]).n;
  const aTerminar = get(`SELECT COUNT(*) AS n FROM empresas WHERE tipo = 'farmacia' AND ativo = 1 AND trial_fim IS NOT NULL AND trial_fim > ? AND trial_fim <= ? AND (SELECT COUNT(*) FROM subscricoes s WHERE s.empresa_id = empresas.id AND s.estado = 'activa') = 0`, [agora, em48h]).n;
  const expirados = get(`SELECT COUNT(*) AS n FROM empresas WHERE tipo = 'farmacia' AND ativo = 1 AND trial_fim IS NOT NULL AND trial_fim <= ? AND (SELECT COUNT(*) FROM subscricoes s WHERE s.empresa_id = empresas.id AND s.estado = 'activa') = 0`, [agora]).n;
  const bloqueados = expirados; // trial expired + no active subscription = blocked
  const assinaturasActivas = get(`SELECT COUNT(DISTINCT empresa_id) AS n FROM subscricoes WHERE estado = 'activa'`).n;
  const aVencer = get(`SELECT COUNT(DISTINCT empresa_id) AS n FROM subscricoes WHERE estado = 'activa' AND fim IS NOT NULL AND fim <= ?`, [em7d]).n;
  const assinaturasExpiradas = get(`SELECT COUNT(DISTINCT empresa_id) AS n FROM subscricoes WHERE estado = 'expirada'`).n;
  const conversao = totalFarmacias > 0 ? Math.round((assinaturasActivas / totalFarmacias) * 100) : 0;
  res.json({ dados: {
    total_farmacias: totalFarmacias,
    em_trial: emTrial,
    iniciados_hoje: iniciadosHoje,
    a_terminar: aTerminar,
    expirados,
    bloqueados,
    assinaturas_activas: assinaturasActivas,
    a_vencer: aVencer,
    assinaturas_expiradas: assinaturasExpiradas,
    taxa_conversao: conversao,
  } });
}));

router.patch("/admin/trials/:empresaId/estender", erros((req, res) => {
  const empresa = exigirFarmacia(req.params.empresaId);
  const dias = inteiro(req.body?.dias, "dias", { obrigatorio: true, min: 1, max: 365 });
  const motivo = texto(req.body?.motivo, "motivo", { obrigatorio: true, max: 500 });
  const trialActual = get(`SELECT trial_fim, trial_inicio FROM empresas WHERE id = ?`, [empresa.id]);
  const base = trialActual?.trial_fim && new Date(trialActual.trial_fim) > new Date()
    ? new Date(trialActual.trial_fim)
    : new Date();
  const novoFim = new Date(base.getTime() + dias * 24 * 60 * 60 * 1000).toISOString();
  const novoInicio = trialActual?.trial_inicio ?? new Date().toISOString();
  transacao(() => {
    run(`UPDATE empresas SET trial_fim = ?, trial_atribuido = 1 WHERE id = ?`, [novoFim, empresa.id]);
  });
  auditarAdmin(req, "admin.trial.estender", "empresa", empresa.id, { dias, motivo, novoFim, anterior: trialActual?.trial_fim });
  res.json({ dados: { empresa_id: empresa.id, trial_fim: novoFim, dias_adicionados: dias } });
}));

/* --------------------------------- LICENÇAS ------------------------------- */

router.get("/admin/licencas", erros((req, res) => {
  const pag = paginacao(req);
  const total = get(
    `SELECT COUNT(*) AS n FROM licencas l JOIN empresas e ON e.id = l.empresa_id WHERE e.tipo = 'farmacia'`,
  ).n;
  const dados = all(
    `SELECT l.*, e.nome AS empresa_nome
       FROM licencas l JOIN empresas e ON e.id = l.empresa_id
      WHERE e.tipo = 'farmacia'
      ORDER BY l.id DESC LIMIT ? OFFSET ?`,
    [pag.limite, pag.offset],
  );
  res.json(respostaPaginada(dados, total, pag));
}));

router.post("/admin/licencas", erros((req, res) => {
  const empresaId = texto(req.body?.empresaId, "empresaId", { obrigatorio: true });
  exigirFarmacia(empresaId);
  const expiraEm = dataISO(req.body?.expiraEm, "expiraEm");
  const chave = `TF-${crypto.randomBytes(5).toString("hex").toUpperCase()}-${crypto.randomBytes(5).toString("hex").toUpperCase()}`;
  const resultado = run(
    `INSERT INTO licencas (empresa_id, chave, estado, emitida_em, expira_em)
     VALUES (?,?, 'activa', ?, ?)`,
    [empresaId, chave, agoraISO(), expiraEm],
  );
  const id = Number(resultado.lastInsertRowid);
  auditarAdmin(req, "admin.licenca.emitir", "licenca", String(id), { empresaId, expiraEm });
  res.status(201).json({
    dados: { id, empresa_id: empresaId, chave, estado: "activa", emitida_em: agoraISO(), expira_em: expiraEm },
    aviso: "A chave é apresentada uma única vez. Guarde-a num local seguro.",
  });
}));

router.patch("/admin/licencas/:id", erros((req, res) => {
  const licenca = get(`SELECT * FROM licencas WHERE id = ?`, [req.params.id]);
  if (!licenca) throw erro404("Licença não encontrada.");
  const estado = String(req.body?.estado ?? "");
  if (!["activa", "revogada", "expirada"].includes(estado)) throw erro400("Estado de licença inválido.");
  const expiraEm = req.body?.expiraEm === undefined ? licenca.expira_em : dataISO(req.body.expiraEm, "expiraEm");
  run(`UPDATE licencas SET estado = ?, expira_em = ? WHERE id = ?`, [estado, expiraEm, licenca.id]);
  auditarAdmin(req, "admin.licenca.actualizar", "licenca", String(licenca.id), { estado, expiraEm });
  res.json({ dados: get(`SELECT * FROM licencas WHERE id = ?`, [licenca.id]) });
}));

/* --------------------------------- SUPORTE -------------------------------- */

router.get("/admin/tickets", erros((req, res) => {
  const pag = paginacao(req);
  const condicoes = ["1=1"];
  const parametros = [];
  if (req.query.estado) {
    if (!ESTADOS_TICKET.includes(req.query.estado)) throw erro400("Estado de ticket inválido.");
    condicoes.push("t.estado = ?");
    parametros.push(req.query.estado);
  }
  const where = condicoes.join(" AND ");
  const total = get(`SELECT COUNT(*) AS n FROM tickets_suporte t WHERE ${where}`, parametros).n;
  const dados = all(
    `SELECT t.*, e.nome AS empresa_nome
       FROM tickets_suporte t LEFT JOIN empresas e ON e.id = t.empresa_id
      WHERE ${where} ORDER BY t.criado_em DESC LIMIT ? OFFSET ?`,
    [...parametros, pag.limite, pag.offset],
  );
  res.json(respostaPaginada(dados, total, pag));
}));

router.get("/admin/tickets/:id", erros((req, res) => {
  const ticket = get(
    `SELECT t.*, e.nome AS empresa_nome FROM tickets_suporte t
       LEFT JOIN empresas e ON e.id = t.empresa_id WHERE t.id = ?`,
    [req.params.id],
  );
  if (!ticket) throw erro404("Ticket não encontrado.");
  const respostas = all(
    `SELECT id, utilizador_nome, mensagem, interno, criado_em
       FROM tickets_respostas WHERE ticket_id = ? ORDER BY criado_em`,
    [ticket.id],
  );
  const anexos = all(
    `SELECT id, nome, tipo, tamanho, criado_em FROM ticket_anexos WHERE ticket_id = ? ORDER BY criado_em`,
    [ticket.id],
  );
  res.json({ dados: { ticket, respostas, anexos } });
}));

router.get("/admin/tickets/:id/anexos/:anexoId", erros((req, res) => {
  const anexo = get(`SELECT * FROM ticket_anexos WHERE id = ? AND ticket_id = ?`, [req.params.anexoId, req.params.id]);
  if (!anexo) throw erro404("Anexo não encontrado.");
  res.json({ dados: { id: anexo.id, nome: anexo.nome, tipo: anexo.tipo, dadosBase64: anexo.dados_base64 } });
}));

router.post("/admin/tickets/:id/respostas", erros((req, res) => {
  const ticket = get(`SELECT id, estado, numero, criado_por FROM tickets_suporte WHERE id = ?`, [req.params.id]);
  if (!ticket) throw erro404("Ticket não encontrado.");
  const mensagem = texto(req.body?.mensagem, "mensagem", { obrigatorio: true, max: 4000 });
  const id = novoId();
  transacao(() => {
    run(
      `INSERT INTO tickets_respostas (id, ticket_id, utilizador_id, utilizador_nome, mensagem, interno, criado_em)
       VALUES (?,?,?,?,?,?,?)`,
      [id, ticket.id, req.auth.utilizador.id, req.auth.utilizador.nome, mensagem, req.body?.interno ? 1 : 0, agoraISO()],
    );
    run(`UPDATE tickets_suporte SET actualizado_em = ? WHERE id = ?`, [agoraISO(), ticket.id]);
  });
  auditarAdmin(req, "admin.ticket.responder", "ticket", ticket.id, { interno: Boolean(req.body?.interno) });
  // Notificacao por e-mail apenas para respostas nao internas (provedor no-op por defeito).
  if (!req.body?.interno) {
    const criador = ticket.criado_por ? get(`SELECT email FROM utilizadores WHERE id = ?`, [ticket.criado_por]) : null;
    if (criador?.email) {
      void notificarRespostaTicket({ para: criador.email, numero: ticket.numero, mensagem }).catch(() => {});
    }
  }
  res.status(201).json({ dados: { id } });
}));

router.patch("/admin/tickets/:id", erros((req, res) => {
  const ticket = get(`SELECT * FROM tickets_suporte WHERE id = ?`, [req.params.id]);
  if (!ticket) throw erro404("Ticket não encontrado.");
  const estado = req.body?.estado === undefined ? ticket.estado : String(req.body.estado);
  if (!ESTADOS_TICKET.includes(estado)) throw erro400("Estado de ticket inválido.");
  const prioridade = req.body?.prioridade === undefined ? ticket.prioridade : String(req.body.prioridade);
  if (!["baixa", "media", "alta", "critica"].includes(prioridade)) throw erro400("Prioridade inválida.");
  const responsavelId = req.body?.responsavelId === undefined ? ticket.responsavel_id : (req.body.responsavelId ? String(req.body.responsavelId) : null);
  const resolvidoEm = ["resolvido", "fechado"].includes(estado) ? (ticket.resolvido_em ?? agoraISO()) : null;
  run(
    `UPDATE tickets_suporte SET estado = ?, prioridade = ?, responsavel_id = ?, resolvido_em = ?, actualizado_em = ? WHERE id = ?`,
    [estado, prioridade, responsavelId, resolvidoEm, agoraISO(), ticket.id],
  );
  auditarAdmin(req, "admin.ticket.actualizar", "ticket", ticket.id, { estado, prioridade });
  res.json({ dados: get(`SELECT * FROM tickets_suporte WHERE id = ?`, [ticket.id]) });
}));

/* ------------------------------ INTEGRAÇÕES ------------------------------- */

router.get("/admin/integracoes", erros((_req, res) => {
  res.json({ dados: all(`SELECT * FROM integracoes_plataforma ORDER BY nome`) });
}));

function lerIntegracao(corpo, parcial = false) {
  const dados = {};
  if (!parcial || corpo.nome !== undefined) dados.nome = texto(corpo.nome, "nome", { obrigatorio: !parcial, max: 120 });
  if (!parcial || corpo.tipo !== undefined) {
    const tipo = texto(corpo.tipo, "tipo", { obrigatorio: !parcial, max: 40 });
    if (!["pagamentos", "email", "sms", "armazenamento", "outro"].includes(tipo)) throw erro400("Tipo de integração inválido.");
    dados.tipo = tipo;
  }
  if (!parcial || corpo.estado !== undefined) {
    const estado = String(corpo.estado ?? "inactiva");
    if (!ESTADOS_INTEGRACAO.includes(estado)) throw erro400("Estado de integração inválido.");
    dados.estado = estado;
  }
  if (!parcial || corpo.url !== undefined) dados.url = texto(corpo.url, "url", { max: 500 });
  if (!parcial || corpo.configuracao !== undefined) {
    dados.configuracao = corpo.configuracao === undefined || corpo.configuracao === null
      ? null
      : JSON.stringify(corpo.configuracao);
  }
  return dados;
}

router.post("/admin/integracoes", erros((req, res) => {
  const dados = lerIntegracao(req.body ?? {}, false);
  const id = novoId();
  run(
    `INSERT INTO integracoes_plataforma (id, nome, tipo, estado, url, configuracao, criado_em)
     VALUES (?,?,?,?,?,?,?)`,
    [id, dados.nome, dados.tipo, dados.estado, dados.url, dados.configuracao, agoraISO()],
  );
  auditarAdmin(req, "admin.integracao.criar", "integracao", id, { tipo: dados.tipo });
  res.status(201).json({ dados: get(`SELECT * FROM integracoes_plataforma WHERE id = ?`, [id]) });
}));

router.patch("/admin/integracoes/:id", erros((req, res) => {
  const integracao = get(`SELECT * FROM integracoes_plataforma WHERE id = ?`, [req.params.id]);
  if (!integracao) throw erro404("Integração não encontrada.");
  const dados = lerIntegracao(req.body ?? {}, true);
  const colunas = Object.keys(dados);
  if (colunas.length === 0) throw erro400("Nenhum campo para actualizar.");
  run(
    `UPDATE integracoes_plataforma SET ${colunas.map((c) => `${c} = ?`).join(", ")}, actualizado_em = ? WHERE id = ?`,
    [...colunas.map((c) => dados[c]), agoraISO(), integracao.id],
  );
  auditarAdmin(req, "admin.integracao.actualizar", "integracao", integracao.id, { campos: colunas });
  res.json({ dados: get(`SELECT * FROM integracoes_plataforma WHERE id = ?`, [integracao.id]) });
}));

/* ------------------------------ CONFIGURAÇÕES ----------------------------- */

router.get("/admin/configuracoes", erros((_req, res) => {
  const registos = all(`SELECT chave, valor, actualizado_em FROM configuracoes_plataforma`);
  const dados = Object.fromEntries(registos.map((r) => [r.chave, r.valor]));
  res.json({ dados: { valores: dados, chaves_permitidas: CHAVES_CONFIG } });
}));

router.put("/admin/configuracoes", erros((req, res) => {
  const valores = req.body?.valores;
  if (!valores || typeof valores !== "object" || Array.isArray(valores)) throw erro400("Envie um objecto valores.");
  const desconhecidas = Object.keys(valores).filter((c) => !CHAVES_CONFIG.includes(c));
  if (desconhecidas.length > 0) throw erro400(`Configuração não permitida: ${desconhecidas.join(", ")}.`);
  transacao(() => {
    for (const [chave, valor] of Object.entries(valores)) {
      const limpo = valor === null || valor === undefined ? null : String(valor).slice(0, 1000);
      run(
        `INSERT INTO configuracoes_plataforma (chave, valor, actualizado_em, actualizado_por)
         VALUES (?,?,?,?)
         ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor,
           actualizado_em = excluded.actualizado_em, actualizado_por = excluded.actualizado_por`,
        [chave, limpo, agoraISO(), req.auth.utilizador.id],
      );
    }
  });
  auditarAdmin(req, "admin.configuracao.actualizar", "configuracao", null, { chaves: Object.keys(valores) });
  res.json({ dados: { ok: true } });
}));

/* --------------------------------- AUDITORIA ------------------------------ */

router.get("/admin/auditoria", erros((req, res) => {
  const pag = paginacao(req);
  const condicoes = ["empresa_id = ?"];
  const parametros = [req.auth.empresaId];
  if (req.query.acao) {
    condicoes.push("acao LIKE ?");
    parametros.push(`%${req.query.acao}%`);
  }
  if (req.query.q) {
    condicoes.push("(utilizador_nome LIKE ? OR entidade LIKE ? OR detalhes LIKE ?)");
    const termo = `%${req.query.q}%`;
    parametros.push(termo, termo, termo);
  }
  const where = condicoes.join(" AND ");
  const total = get(`SELECT COUNT(*) AS n FROM registos_auditoria WHERE ${where}`, parametros).n;
  const dados = all(
    `SELECT id, acao, entidade, entidade_id, detalhes, utilizador_nome, ip, criado_em
       FROM registos_auditoria WHERE ${where} ORDER BY criado_em DESC LIMIT ? OFFSET ?`,
    [...parametros, pag.limite, pag.offset],
  );
  res.json(respostaPaginada(dados, total, pag));
}));

/* ------------------------------- SEGURANÇA -------------------------------- */

router.post("/admin/seguranca/mfa/iniciar", erros(async (req, res) => {
  const administrador = get(
    `SELECT utilizador_id, mfa_habilitado FROM administradores_plataforma
      WHERE utilizador_id = ? AND empresa_id = ? AND ativo = 1`,
    [req.auth.utilizador.id, req.auth.empresaId],
  );
  if (!administrador) throw erro404("Administrador não encontrado.");
  if (Number(administrador.mfa_habilitado) === 1) {
    throw erro409("A MFA já está activa. Desactive-a antes de configurar um novo dispositivo.");
  }
  const segredo = gerarSegredoTotp();
  run(
    `UPDATE administradores_plataforma SET mfa_pendente = ?, actualizado_em = ? WHERE utilizador_id = ?`,
    [cifrarSegredo(segredo), agoraISO(), administrador.utilizador_id],
  );
  const otpauth = urlOtpAuth({ segredo, email: req.auth.utilizador.email });
  const qr = await QRCode.toDataURL(otpauth);
  auditarAdmin(req, "admin.mfa.iniciar", "administrador_plataforma", administrador.utilizador_id);
  res.json({
    dados: {
      segredo,
      otpauth_url: otpauth,
      qr,
      aviso: "Guarde o segredo num autenticador. Ele não voltará a ser apresentado.",
    },
  });
}));

router.post("/admin/seguranca/mfa/confirmar", erros((req, res) => {
  const administrador = get(
    `SELECT utilizador_id, mfa_pendente FROM administradores_plataforma
      WHERE utilizador_id = ? AND empresa_id = ? AND ativo = 1`,
    [req.auth.utilizador.id, req.auth.empresaId],
  );
  if (!administrador?.mfa_pendente) throw erro400("Inicie primeiro a configuração da MFA.");
  const segredo = decifrarSegredo(administrador.mfa_pendente);
  if (!verificarCodigoTotp(segredo, String(req.body?.codigo ?? "").trim())) {
    throw erro400("Código de autenticação inválido.");
  }
  const agora = agoraISO();
  run(
    `UPDATE administradores_plataforma
        SET mfa_habilitado = 1, mfa_segredo = mfa_pendente, mfa_pendente = NULL, actualizado_em = ?
      WHERE utilizador_id = ?`,
    [agora, administrador.utilizador_id],
  );
  // gerar códigos de recuperação (apresentados uma única vez)
  run(`DELETE FROM codigos_recuperacao_mfa WHERE utilizador_id = ?`, [administrador.utilizador_id]);
  const codigos = [];
  const pepper = process.env.FARMGEST_MFA_KEY || "";
  for (let i = 0; i < 10; i += 1) {
    const codigoRec = crypto.randomBytes(5).toString("hex").toUpperCase().match(/.{1,4}/g).join("-");
    codigos.push(codigoRec);
    const hash = crypto.createHash("sha256").update(codigoRec + pepper).digest("hex");
    run(`INSERT INTO codigos_recuperacao_mfa (id, utilizador_id, codigo_hash, criado_em) VALUES (?,?,?,?)`,
      [crypto.randomUUID().replace(/-/g, ""), administrador.utilizador_id, hash, agora]);
  }
  auditarAdmin(req, "admin.mfa.activar", "administrador_plataforma", administrador.utilizador_id);
  res.json({ dados: { ok: true, mfa_habilitado: true, codigosRecuperacao: codigos } });
}));

router.post("/admin/seguranca/mfa/desactivar", erros((req, res) => {
  const administrador = get(
    `SELECT a.utilizador_id, a.mfa_habilitado, a.mfa_segredo, u.password_hash
       FROM administradores_plataforma a JOIN utilizadores u ON u.id = a.utilizador_id
      WHERE a.utilizador_id = ? AND a.empresa_id = ? AND a.ativo = 1`,
    [req.auth.utilizador.id, req.auth.empresaId],
  );
  if (!administrador) throw erro404("Administrador não encontrado.");
  if (Number(administrador.mfa_habilitado) !== 1) throw erro400("A MFA não está activa.");
  if (!verificarPalavraPasse(String(req.body?.palavraPasse ?? ""), administrador.password_hash)) {
    throw erro400("Palavra-passe incorrecta.");
  }
  if (!verificarCodigoTotp(decifrarSegredo(administrador.mfa_segredo), String(req.body?.codigo ?? "").trim())) {
    throw erro400("Código de autenticação inválido.");
  }
  run(
    `UPDATE administradores_plataforma
        SET mfa_habilitado = 0, mfa_segredo = NULL, mfa_pendente = NULL, actualizado_em = ?
      WHERE utilizador_id = ?`,
    [agoraISO(), administrador.utilizador_id],
  );
  auditarAdmin(req, "admin.mfa.desactivar", "administrador_plataforma", administrador.utilizador_id);
  res.json({ dados: { ok: true, mfa_habilitado: false } });
}));

router.get("/admin/seguranca", erros((req, res) => {
  const administradores = all(
    `SELECT u.id, u.nome, u.email, u.ativo, u.ultimo_acesso_em,
            a.ativo AS admin_ativo, a.mfa_habilitado, a.criado_em
       FROM administradores_plataforma a JOIN utilizadores u ON u.id = a.utilizador_id
      WHERE a.empresa_id = ? ORDER BY u.nome`,
    [req.auth.empresaId],
  );
  const acessos = all(
    `SELECT a.*, e.nome AS empresa_nome, u.nome AS utilizador_nome
       FROM acessos_excepcionais a
       JOIN empresas e ON e.id = a.empresa_id
       LEFT JOIN utilizadores u ON u.id = a.utilizador_id
      WHERE e.tipo = 'farmacia' ORDER BY a.criado_em DESC LIMIT 50`,
  );
  res.json({ dados: { administradores, acessos } });
}));

router.get("/admin/acessos-excepcionais", erros((_req, res) => {
  const dados = all(
    `SELECT a.*, e.nome AS empresa_nome, u.nome AS utilizador_nome
       FROM acessos_excepcionais a
       JOIN empresas e ON e.id = a.empresa_id
       LEFT JOIN utilizadores u ON u.id = a.utilizador_id
      WHERE e.tipo = 'farmacia' ORDER BY a.criado_em DESC LIMIT 200`,
  );
  res.json({ dados });
}));

router.post("/admin/acessos-excepcionais", erros((req, res) => {
  const empresaId = texto(req.body?.empresaId, "empresaId", { obrigatorio: true });
  exigirFarmacia(empresaId);
  const motivo = texto(req.body?.motivo, "motivo", { obrigatorio: true, max: 500 });
  const fim = dataISO(req.body?.fim, "fim", { obrigatorio: true });
  const agora = new Date();
  const limite = new Date(agora.getTime() + 24 * 60 * 60 * 1000);
  if (new Date(`${fim}T23:59:59Z`) > limite) throw erro400("O acesso excepcional não pode exceder 24 horas.");
  if (new Date(`${fim}T23:59:59Z`) < agora) throw erro400("O fim do acesso já passou.");
  const id = novoId();
  run(
    `INSERT INTO acessos_excepcionais
       (id, empresa_id, utilizador_id, motivo, autorizado_por, inicio, fim, revogado, criado_em)
     VALUES (?,?,?,?,?,?,?,0,?)`,
    [id, empresaId, req.auth.utilizador.id, motivo, req.auth.utilizador.id, agoraISO(), `${fim}T23:59:59Z`, agoraISO()],
  );
  auditarAdmin(req, "admin.acesso_excepcional.conceder", "acesso_excepcional", id, { empresaId, fim });
  res.status(201).json({ dados: get(`SELECT * FROM acessos_excepcionais WHERE id = ?`, [id]) });
}));

router.patch("/admin/acessos-excepcionais/:id/revogar", erros((req, res) => {
  const acesso = get(`SELECT * FROM acessos_excepcionais WHERE id = ?`, [req.params.id]);
  if (!acesso) throw erro404("Acesso excepcional não encontrado.");
  run(`UPDATE acessos_excepcionais SET revogado = 1 WHERE id = ?`, [acesso.id]);
  auditarAdmin(req, "admin.acesso_excepcional.revogar", "acesso_excepcional", acesso.id);
  res.json({ dados: { ok: true } });
}));

/* -------------------------------- RELATÓRIOS ------------------------------ */

function resumoRelatorios() {
  const porEstado = all(
    `SELECT e.ativo, COUNT(*) AS total FROM empresas e WHERE e.tipo = 'farmacia' GROUP BY e.ativo`,
  );
  const subscricoes = all(`SELECT estado, COUNT(*) AS total FROM subscricoes GROUP BY estado`);
  const tickets = all(`SELECT estado, COUNT(*) AS total FROM tickets_suporte GROUP BY estado`);
  const utilizadores = get(`SELECT COUNT(DISTINCT u.id) AS n FROM utilizadores u JOIN membros_empresa m ON m.utilizador_id = u.id JOIN empresas e ON e.id = m.empresa_id WHERE e.tipo = 'farmacia' AND m.ativo = 1`).n;
  const filiais = get(`SELECT COUNT(*) AS n FROM filiais`).n;
  const filiaisActivas = get(`SELECT COUNT(*) AS n FROM filiais WHERE ativo = 1`).n;
  const pagamentosPendentes = get(`SELECT COUNT(*) AS n, COALESCE(SUM(valor_centavos), 0) AS v FROM pagamentos_subscricao WHERE estado = 'pendente'`);
  const receitaConfirmada = get(`SELECT COALESCE(SUM(valor_centavos), 0) AS v FROM pagamentos_subscricao WHERE estado = 'confirmado'`).v;
  const receitaPendente = get(`SELECT COALESCE(SUM(valor_centavos), 0) AS v FROM pagamentos_subscricao WHERE estado = 'pendente'`).v;
  const licencasActivas = get(`SELECT COUNT(*) AS n FROM licencas l JOIN empresas e ON e.id = l.empresa_id WHERE e.tipo = 'farmacia' AND l.estado = 'activa'`).n;
  const alertasSeguranca = get(`SELECT COUNT(*) AS n FROM registos_auditoria WHERE acao = 'login_falhado' AND criado_em >= datetime('now', '-24 hours')`).n;
  return {
    farmacias: {
      total: porEstado.reduce((s, r) => s + r.total, 0),
      activas: porEstado.find((r) => Number(r.ativo) === 1)?.total ?? 0,
      suspensas: porEstado.find((r) => Number(r.ativo) === 0)?.total ?? 0,
    },
    utilizadores: { total: Number(utilizadores) },
    filiais: { total: Number(filiais), activas: Number(filiaisActivas) },
    licencas: { activas: Number(licencasActivas) },
    seguranca: { alertas_24h: Number(alertasSeguranca) },
    receita: {
      confirmada_centavos: Number(receitaConfirmada),
      pendente_centavos: Number(receitaPendente),
      moeda: "AOA",
    },
    pagamentos: { pendentes: Number(pagamentosPendentes.n), pendentes_centavos: Number(pagamentosPendentes.v) },
    subscricoes,
    tickets,
    gerado_em: agoraISO(),
  };
}

router.get("/admin/relatorios", erros((_req, res) => {
  res.json({ dados: resumoRelatorios() });
}));

router.get("/admin/relatorios/export", erros((_req, res) => {
  const resumo = resumoRelatorios();
  const linhas = [
    ["Indicador", "Valor"],
    ["Farmácias registadas", resumo.farmacias.total],
    ["Farmácias activas", resumo.farmacias.activas],
    ["Farmácias suspensas", resumo.farmacias.suspensas],
    ["Utilizadores de farmácias", resumo.utilizadores.total],
    ["Filiais", resumo.filiais.total],
    ["Filiais activas", resumo.filiais.activas],
    ["Licenças activas", resumo.licencas.activas],
    ["Alertas de segurança (24 h)", resumo.seguranca.alertas_24h],
    ["Receita confirmada (AOA)", (resumo.receita.confirmada_centavos / 100).toFixed(2)],
    ["Receita pendente (AOA)", (resumo.receita.pendente_centavos / 100).toFixed(2)],
    ["Pagamentos pendentes", resumo.pagamentos.pendentes],
    ...resumo.subscricoes.map((s) => [`Subscrições ${s.estado}`, s.total]),
    ...resumo.tickets.map((t) => [`Tickets ${t.estado}`, t.total]),
    ["Gerado em", resumo.gerado_em],
  ];
  const csvTexto = `\uFEFF${linhas.map((linha) => linha.map(csv).join(";")).join("\r\n")}\r\n`;
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=\"lugafarma-relatorio-plataforma.csv\"");
  res.send(csvTexto);
}));

router.get("/admin/relatorios/export/excel", erros((_req, res) => {
  const resumo = resumoRelatorios();
  const linhas = [
    ["Indicador", "Valor"],
    ["Farmácias registadas", resumo.farmacias.total],
    ["Farmácias activas", resumo.farmacias.activas],
    ["Farmácias suspensas", resumo.farmacias.suspensas],
    ["Utilizadores de farmácias", resumo.utilizadores.total],
    ["Filiais", resumo.filiais.total],
    ["Filiais activas", resumo.filiais.activas],
    ["Licenças activas", resumo.licencas.activas],
    ["Alertas de segurança (24 h)", resumo.seguranca.alertas_24h],
    ["Receita confirmada (AOA)", (resumo.receita.confirmada_centavos / 100).toFixed(2)],
    ["Receita pendente (AOA)", (resumo.receita.pendente_centavos / 100).toFixed(2)],
    ["Pagamentos pendentes", resumo.pagamentos.pendentes],
    ...resumo.subscricoes.map((s) => [`Subscrições ${s.estado}`, s.total]),
    ...resumo.tickets.map((t) => [`Tickets ${t.estado}`, t.total]),
    ["Gerado em", resumo.gerado_em],
  ];
  const csvTexto = `\uFEFF${linhas.map((linha) => linha.map(csv).join("\t")).join("\r\n")}\r\n`;
  res.setHeader("Content-Type", "application/vnd.ms-excel; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=\"lugafarma-relatorio-plataforma.xls\"");
  res.send(csvTexto);
}));

router.get("/admin/relatorios/export/pdf", erros((_req, res) => {
  const resumo = resumoRelatorios();
  // PDF mínimo gerado manualmente (sem dependências externas), tal como pdfFactura.
  const linhas = [
    "LUGAFARMA - FS TRADING Solucoes Inteligentes",
    "Relatorio Executivo da Plataforma",
    `Gerado em: ${resumo.gerado_em}`,
    "",
    `Farmacias registadas: ${resumo.farmacias.total}`,
    `Farmacias activas: ${resumo.farmacias.activas}`,
    `Farmacias suspensas: ${resumo.farmacias.suspensas}`,
    `Utilizadores de farmacias: ${resumo.utilizadores.total}`,
    `Filiais: ${resumo.filiais.total} (${resumo.filiais.activas} activas)`,
    `Licencas activas: ${resumo.licencas.activas}`,
    `Alertas de seguranca (24h): ${resumo.seguranca.alertas_24h}`,
    `Receita confirmada (AOA): ${(resumo.receita.confirmada_centavos / 100).toFixed(2)}`,
    `Receita pendente (AOA): ${(resumo.receita.pendente_centavos / 100).toFixed(2)}`,
    `Pagamentos pendentes: ${resumo.pagamentos.pendentes}`,
    "",
    "Subscricoes por estado:",
    ...resumo.subscricoes.map((s) => `  ${s.estado}: ${s.total}`),
    "",
    "Tickets por estado:",
    ...resumo.tickets.map((t) => `  ${t.estado}: ${t.total}`),
  ];
  // Construir um PDF simples com texto (objeto de texto por linha).
  const escapePdf = (t) => t.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const conteudo = linhas.map((l, i) => `BT /F1 10 Tf 50 ${780 - i * 14} Td (${escapePdf(l)}) Tj ET`).join("\n");
  const pdf = `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj\n4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n5 0 obj << /Length ${conteudo.length} >> stream\n${conteudo}\nendstream\nendobj\nxref\n0 6\n0000000000 65535 f \ntrailer << /Size 6 /Root 1 0 R >>\nstartxref\n0\n%%EOF`;
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", "attachment; filename=\"lugafarma-relatorio-plataforma.pdf\"");
  res.send(Buffer.from(pdf, "latin1"));
}));

/* ------------------------------ EXPORTAÇÕES ------------------------------ */
router.get("/admin/export/tickets", erros((_req, res) => {
  const linhas = all(`SELECT t.numero, e.nome AS empresa, t.categoria, t.assunto, t.prioridade, t.estado, t.criado_em, t.actualizado_em, t.resolvido_em FROM tickets_suporte t LEFT JOIN empresas e ON e.id = t.empresa_id ORDER BY t.criado_em DESC`);
  const cabecalho = ["Numero", "Empresa", "Categoria", "Assunto", "Prioridade", "Estado", "Criado em", "Actualizado em", "Resolvido em"];
  const csvTexto = `\uFEFF${[cabecalho, ...linhas.map((r) => [r.numero, r.empresa, r.categoria, r.assunto, r.prioridade, r.estado, r.criado_em, r.actualizado_em, r.resolvido_em])].map((l) => l.map(csv).join(";")).join("\r\n")}\r\n`;
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=\"lugafarma-tickets.csv\"");
  res.send(csvTexto);
}));

router.get("/admin/export/avaliacoes/suporte", erros((_req, res) => {
  const linhas = all(`SELECT a.id, t.numero AS ticket, e.nome AS empresa, a.qualidade_atendimento, a.rapidez_resposta, a.conhecimento_tecnico, a.clareza_explicacoes, a.resolucao_problema, a.problema_resolvido, a.comentario, a.criado_em FROM avaliacoes_suporte a LEFT JOIN tickets_suporte t ON t.id = a.ticket_id LEFT JOIN empresas e ON e.id = a.empresa_id ORDER BY a.criado_em DESC`);
  const cabecalho = ["ID", "Ticket", "Empresa", "Qualidade", "Rapidez", "Conhecimento", "Clareza", "Resolucao", "Problema resolvido", "Comentario", "Criado em"];
  const csvTexto = `\uFEFF${[cabecalho, ...linhas.map((r) => [r.id, r.ticket, r.empresa, r.qualidade_atendimento, r.rapidez_resposta, r.conhecimento_tecnico, r.clareza_explicacoes, r.resolucao_problema, r.problema_resolvido, r.comentario, r.criado_em])].map((l) => l.map(csv).join(";")).join("\r\n")}\r\n`;
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=\"lugafarma-avaliacoes-suporte.csv\"");
  res.send(csvTexto);
}));

router.get("/admin/export/avaliacoes/lugafarma", erros(async (_req, res) => {
  const linhas = await listarAvaliacoesLugafarma();
  const nomeEmpresa = new Map();
  for (const linha of linhas) {
    if (!linha.empresa_id || nomeEmpresa.has(linha.empresa_id)) continue;
    const empresa = get(`SELECT nome FROM empresas WHERE id = ?`, [linha.empresa_id]);
    nomeEmpresa.set(linha.empresa_id, empresa?.nome ?? linha.empresa_id);
  }
  const cabecalho = ["ID", "Empresa", "NPS", "Satisfacao geral", "Facilidade de uso", "Estabilidade", "Recomendaria", "Sugestoes", "Criado em"];
  const csvTexto = `\uFEFF${[cabecalho, ...linhas.map((r) => [r.id, nomeEmpresa.get(r.empresa_id), r.nps_score, r.satisfacao_geral, r.facilidade_uso, r.estabilidade, r.recomendaria, r.sugestoes, r.criado_em instanceof Date ? r.criado_em.toISOString() : r.criado_em])].map((l) => l.map(csv).join(";")).join("\r\n")}\r\n`;
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=\"lugafarma-avaliacoes-lugafarma.csv\"");
  res.send(csvTexto);
}));

/* ------------------------------ AVISOS SISTEMA --------------------------- */
router.get("/admin/avisos", erros((_req, res) => {
  const linhas = all(`SELECT id, titulo, conteudo, tipo, ativo, criado_em, expira_em FROM avisos_sistema ORDER BY criado_em DESC`);
  res.json(linhas);
}));

router.post("/admin/avisos", erros((req, res) => {
  const titulo = String(req.body?.titulo ?? "").trim();
  const conteudo = String(req.body?.conteudo ?? "").trim();
  if (!titulo || !conteudo) throw erro400("Indique título e conteúdo.");
  const tipo = ["info", "manutencao", "incidente"].includes(req.body?.tipo) ? req.body.tipo : "info";
  const expira = req.body?.expiraEm ? String(req.body.expiraEm) : null;
  const id = crypto.randomUUID().replace(/-/g, "");
  run(`INSERT INTO avisos_sistema (id, titulo, conteudo, tipo, ativo, expira_em) VALUES (?,?,?,?,1,?)`, [id, titulo, conteudo, tipo, expira]);
  res.status(201).json({ id });
}));

router.patch("/admin/avisos/:id", erros((req, res) => {
  const id = req.params.id;
  const existente = get(`SELECT id FROM avisos_sistema WHERE id = ?`, [id]);
  if (!existente) throw erro400("Aviso não encontrado.");
  if (req.body?.ativo !== undefined) run(`UPDATE avisos_sistema SET ativo = ? WHERE id = ?`, [req.body.ativo ? 1 : 0, id]);
  if (req.body?.titulo !== undefined) run(`UPDATE avisos_sistema SET titulo = ? WHERE id = ?`, [String(req.body.titulo), id]);
  if (req.body?.conteudo !== undefined) run(`UPDATE avisos_sistema SET conteudo = ? WHERE id = ?`, [String(req.body.conteudo), id]);
  res.json({ ok: true });
}));

/* --------------------------- PAGAMENTOS DE SUBSCRICAO --------------------------- */

router.get("/admin/pagamentos-subscricao", erros((req, res) => {
  const pag = paginacao(req);
  const condicoes = ["e.tipo = 'farmacia'"];
  const parametros = [];
  if (req.query.estado) { condicoes.push("ps.estado = ?"); parametros.push(req.query.estado); }
  if (req.query.empresaId) { condicoes.push("ps.empresa_id = ?"); parametros.push(req.query.empresaId); }
  const where = condicoes.join(" AND ");
  const total = get(`SELECT COUNT(*) AS n FROM pagamentos_subscricao ps JOIN empresas e ON e.id = ps.empresa_id WHERE ${where}`, parametros).n;
  const dados = all(
    `SELECT ps.*, e.nome AS empresa_nome, p.nome AS plano_nome
       FROM pagamentos_subscricao ps
       JOIN empresas e ON e.id = ps.empresa_id
       LEFT JOIN planos_subscricao p ON p.id = ps.plano_id
      WHERE ${where}
      ORDER BY ps.criado_em DESC LIMIT ? OFFSET ?`,
    [...parametros, pag.limite, pag.offset],
  );
  res.json(respostaPaginada(dados, total, pag));
}));

router.post("/admin/pagamentos-subscricao/:id/validar", erros((req, res) => {
  const p = get(`SELECT * FROM pagamentos_subscricao WHERE id = ?`, [req.params.id]);
  if (!p) throw erro404("Pagamento não encontrado.");
  if (p.estado === "confirmado") throw erro409("Pagamento já confirmado.");
  const planoId = p.plano_id;
  if (!planoId) throw erro400("Pagamento sem plano associado.");
  transacao(() => {
    activarSubscricao({ empresaId: p.empresa_id, planoId, pagamentoId: p.id, utilizadorId: req.auth.utilizador.id, motivo: "Pagamento validado pelo Super Admin" });
    run(`INSERT INTO alertas_subscricao (id, empresa_id, tipo, titulo, mensagem) VALUES (?,?,?,?,?)`,
      [novoId(), p.empresa_id, "pagamento_recebido", "Pagamento recebido", "O seu pagamento foi confirmado pela administração."]);
  });
  auditarAdmin(req, "admin.pagamento.validar", "pagamento_subscricao", p.id, { empresaId: p.empresa_id, planoId });
  res.json({ dados: { ok: true } });
}));

router.post("/admin/pagamentos-subscricao/:id/recusar", erros((req, res) => {
  const p = get(`SELECT * FROM pagamentos_subscricao WHERE id = ?`, [req.params.id]);
  if (!p) throw erro404("Pagamento não encontrado.");
  const motivo = texto(req.body?.motivo, "motivo", { obrigatorio: true, max: 500 });
  run(`UPDATE pagamentos_subscricao SET estado = 'recusado', motivo_recusa = ?, validado_por = ?, validado_em = ?, actualizado_em = ? WHERE id = ?`,
    [motivo, req.auth.utilizador.id, agoraISO(), agoraISO(), p.id]);
  run(`INSERT INTO alertas_subscricao (id, empresa_id, tipo, titulo, mensagem) VALUES (?,?,?,?,?)`,
    [novoId(), p.empresa_id, "pagamento_pendente", "Pagamento recusado", `O pagamento foi recusado: ${motivo}`]);
  auditarAdmin(req, "admin.pagamento.recusar", "pagamento_subscricao", p.id, { motivo });
  res.json({ dados: { ok: true } });
}));

router.post("/admin/subscricoes/verificar-expiracoes", erros((_req, res) => {
  const r = suspenderExpiradas();
  res.json({ dados: r });
}));

router.patch("/admin/subscricoes/:id/suspender", erros((req, res) => {
  const s = get(`SELECT * FROM subscricoes WHERE id = ?`, [req.params.id]);
  if (!s) throw erro404("Subscrição não encontrada.");
  run(`UPDATE subscricoes SET estado = 'suspensa_pagamento', actualizado_em = ? WHERE id = ?`, [agoraISO(), s.id]);
  run(`INSERT INTO historico_subscricao (id, subscricao_id, empresa_id, accao, estado_anterior, estado_novo, detalhes) VALUES (?,?,?,?,?,?,?)`,
    [novoId(), s.id, s.empresa_id, "suspensa", s.estado, "suspensa_pagamento", texto(req.body?.motivo, "motivo", { max: 500 })]);
  auditarAdmin(req, "admin.subscricao.suspender", "subscricao", s.id);
  res.json({ dados: { ok: true } });
}));

router.patch("/admin/subscricoes/:id/reactivar", erros((req, res) => {
  const s = get(`SELECT * FROM subscricoes WHERE id = ?`, [req.params.id]);
  if (!s) throw erro404("Subscrição não encontrada.");
  run(`UPDATE subscricoes SET estado = 'activa', actualizado_em = ? WHERE id = ?`, [agoraISO(), s.id]);
  run(`INSERT INTO historico_subscricao (id, subscricao_id, empresa_id, accao, estado_anterior, estado_novo, detalhes) VALUES (?,?,?,?,?,?,?)`,
    [novoId(), s.id, s.empresa_id, "reactivada", s.estado, "activa", "Reactivação administrativa"]);
  auditarAdmin(req, "admin.subscricao.reactiver", "subscricao", s.id);
  res.json({ dados: { ok: true } });
}));

/* --------------------------- DESCONTOS DE SUBSCRICAO --------------------------- */

router.get("/admin/descontos", erros((_req, res) => {
  const dados = all(`SELECT * FROM descontos_subscricao ORDER BY criado_em DESC`);
  res.json({ dados });
}));

router.post("/admin/descontos", erros((req, res) => {
  const codigo = texto(req.body?.codigo, "codigo", { obrigatorio: true, max: 40 })?.toUpperCase();
  if (!/^[A-Z0-9_-]{2,40}$/.test(codigo)) throw erro400("Código de desconto inválido.");
  if (get(`SELECT id FROM descontos_subscricao WHERE codigo = ?`, [codigo])) throw erro409("Já existe um desconto com este código.");
  const tipo = String(req.body?.tipo ?? "percentagem");
  if (!["percentagem", "valor_fixo"].includes(tipo)) throw erro400("Tipo de desconto inválido.");
  const id = novoId();
  run(
    `INSERT INTO descontos_subscricao (id, codigo, nome, descricao, tipo, valor, valido_de, valido_ate, usos_max, activo, criado_por)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    [id, codigo, texto(req.body?.nome, "nome", { obrigatorio: true, max: 120 }),
      texto(req.body?.descricao, "descricao", { max: 500 }), tipo, inteiro(req.body?.valor ?? 0, "valor", { minimo: 0 }),
      dataISO(req.body?.validoDe, "validoDe"), dataISO(req.body?.validoAte, "validoAte"),
      req.body?.usosMax === undefined || req.body?.usosMax === null ? null : inteiro(req.body.usosMax, "usosMax", { minimo: 0 }),
      req.body?.activo === false ? 0 : 1, req.auth.utilizador.id],
  );
  auditarAdmin(req, "admin.desconto.criar", "desconto", id, { codigo });
  res.status(201).json({ dados: get(`SELECT * FROM descontos_subscricao WHERE id = ?`, [id]) });
}));

router.patch("/admin/descontos/:id", erros((req, res) => {
  const d = get(`SELECT * FROM descontos_subscricao WHERE id = ?`, [req.params.id]);
  if (!d) throw erro404("Desconto não encontrado.");
  const campos = [];
  const valores = [];
  if (req.body?.nome !== undefined) { campos.push("nome = ?"); valores.push(texto(req.body.nome, "nome", { max: 120 })); }
  if (req.body?.descricao !== undefined) { campos.push("descricao = ?"); valores.push(texto(req.body.descricao, "descricao", { max: 500 })); }
  if (req.body?.valor !== undefined) { campos.push("valor = ?"); valores.push(inteiro(req.body.valor, "valor", { minimo: 0 })); }
  if (req.body?.activo !== undefined) { campos.push("activo = ?"); valores.push(req.body.activo ? 1 : 0); }
  if (req.body?.validoAte !== undefined) { campos.push("valido_ate = ?"); valores.push(dataISO(req.body.validoAte, "validoAte")); }
  if (campos.length === 0) throw erro400("Nenhum campo para actualizar.");
  run(`UPDATE descontos_subscricao SET ${campos.join(", ")}, actualizado_em = ? WHERE id = ?`, [...valores, agoraISO(), d.id]);
  auditarAdmin(req, "admin.desconto.actualizar", "desconto", d.id);
  res.json({ dados: get(`SELECT * FROM descontos_subscricao WHERE id = ?`, [d.id]) });
}));

router.get("/admin/export/pagamentos-subscricao", erros((_req, res) => {
  const linhas = all(`SELECT ps.id, e.nome AS empresa, ps.valor_centavos, ps.metodo, ps.estado, ps.referencia, ps.criado_em, ps.validado_em FROM pagamentos_subscricao ps JOIN empresas e ON e.id = ps.empresa_id ORDER BY ps.criado_em DESC`);
  const cabecalho = ["ID", "Empresa", "Valor (centavos)", "Método", "Estado", "Referência", "Criado em", "Validado em"];
  const csvTexto = `\uFEFF${[cabecalho, ...linhas.map((r) => [r.id, r.empresa, r.valor_centavos, r.metodo, r.estado, r.referencia, r.criado_em, r.validado_em])].map((l) => l.map(csv).join(";")).join("\r\n")}\r\n`;
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=\"lugafarma-pagamentos-subscricao.csv\"");
  res.send(csvTexto);
}));

/* ---------------------------- MEMBROS FS TRADING --------------------------- */

router.get("/admin/membros", erros((_req, res) => {
  const empresa = empresaPlataforma();
  res.json({
    dados: {
      empresa,
      membros: listarMembrosFs(empresa.id),
      convites: listarConvitesFs(empresa.id),
      papeis: PAPEIS_CONVIDAVEIS,
    },
  });
}));

router.post("/admin/membros/convites", exigirGestaoMembros, erros((req, res) => {
  const empresa = empresaPlataforma();
  const mail = email(req.body?.email, "email", { obrigatorio: true });
  const papel = texto(req.body?.papel, "papel", { obrigatorio: true, max: 40 });
  const nome = texto(req.body?.nome, "nome", { max: 120 });
  const resultado = criarConviteMembro({
    empresaId: empresa.id,
    email: mail,
    nome,
    papel,
    criadoPor: req.auth.utilizador.id,
  });
  auditarAdmin(req, "admin.membro.convidar", "membro_plataforma", resultado.convite.id, {
    email: mail,
    papel,
  });
  res.status(201).json({ dados: resultado });
}));

router.patch("/admin/membros/:id", exigirGestaoMembros, erros((req, res) => {
  const empresa = empresaPlataforma();
  const resultado = actualizarMembroFs({
    empresaId: empresa.id,
    membroId: req.params.id,
    actorId: req.auth.utilizador.id,
    papel: req.body?.papel,
    ativo: req.body?.ativo,
  });
  auditarAdmin(req, "admin.membro.actualizar", "membro_plataforma", resultado.id, {
    papel: resultado.papel,
    ativo: Number(resultado.ativo) === 1,
  });
  res.json({ dados: resultado });
}));

router.delete("/admin/convites/:id", exigirGestaoMembros, erros((req, res) => {
  const empresa = empresaPlataforma();
  revogarConvite({ empresaId: empresa.id, conviteId: req.params.id });
  auditarAdmin(req, "admin.convite.revogar", "convite_membro", req.params.id);
  res.json({ dados: { ok: true } });
}));

/* --------------------------- REGISTOS FS TRADING -------------------------- */

router.use("/admin/registos-fs", exigirPermissaoPlataforma("plataforma:membros:ler"));
const exigirGestaoRegistosFs = exigirPermissaoPlataforma("plataforma:membros:gerir");

router.get("/admin/registos-fs", erros((_req, res) => {
  const dados = listarPedidosFs().map((p) => ({
    ...p,
    permissoes_extra: p.permissoes_extra ? JSON.parse(p.permissoes_extra) : null,
  }));
  res.json({ dados });
}));

router.get("/admin/registos-fs/:id", erros((req, res) => {
  const p = obterPedidoFs(req.params.id);
  res.json({ dados: { ...p, permissoes_extra: p.permissoes_extra ? JSON.parse(p.permissoes_extra) : null } });
}));

router.post("/admin/registos-fs/:id/aprovar", exigirGestaoRegistosFs, erros((req, res) => {
  const papel = String(req.body?.papel ?? "");
  const permissoesExtra = req.body?.permissoesExtra;
  const resultado = aprovarPedidoFs({
    pedidoId: req.params.id,
    actorId: req.auth.utilizador.id,
    papel,
    permissoesExtra,
  });
  auditarAdmin(req, "admin.registo_fs.aprovar", "pedido_registo_fs", req.params.id, { papel });
  res.json({ dados: resultado });
}));

router.post("/admin/registos-fs/:id/rejeitar", exigirGestaoRegistosFs, erros((req, res) => {
  const motivo = texto(req.body?.motivo, "motivo", { max: 500 });
  const resultado = rejeitarPedidoFs({ pedidoId: req.params.id, actorId: req.auth.utilizador.id, motivo });
  auditarAdmin(req, "admin.registo_fs.rejeitar", "pedido_registo_fs", req.params.id, { motivo });
  res.json({ dados: resultado });
}));

router.post("/admin/registos-fs/:id/suspender", exigirGestaoRegistosFs, erros((req, res) => {
  const motivo = texto(req.body?.motivo, "motivo", { max: 500 });
  const resultado = suspenderMembroFs({ pedidoId: req.params.id, actorId: req.auth.utilizador.id, motivo });
  auditarAdmin(req, "admin.registo_fs.suspender", "pedido_registo_fs", req.params.id, { motivo });
  res.json({ dados: resultado });
}));

router.post("/admin/registos-fs/:id/revogar", exigirGestaoRegistosFs, erros((req, res) => {
  const motivo = texto(req.body?.motivo, "motivo", { max: 500 });
  const resultado = revogarMembroFs({ pedidoId: req.params.id, actorId: req.auth.utilizador.id, motivo });
  auditarAdmin(req, "admin.registo_fs.revogar", "pedido_registo_fs", req.params.id, { motivo });
  res.json({ dados: resultado });
}));

router.patch("/admin/registos-fs/:id/papel", exigirGestaoRegistosFs, erros((req, res) => {
  const papel = String(req.body?.papel ?? "");
  const resultado = atribuirPapelFs({
    pedidoId: req.params.id,
    actorId: req.auth.utilizador.id,
    papel,
    permissoesExtra: req.body?.permissoesExtra,
    motivo: texto(req.body?.motivo, "motivo", { max: 500 }),
  });
  auditarAdmin(req, "admin.registo_fs.papel", "pedido_registo_fs", req.params.id, { papel });
  res.json({ dados: resultado });
}));

/* ------------------------------ NOTIFICAÇÕES ------------------------------ */

function pastaBackups() {
  const pasta = process.env.FARMGEST_BACKUP_DIR
    ? path.resolve(process.cwd(), process.env.FARMGEST_BACKUP_DIR)
    : path.join(path.dirname(caminhoBaseDados), "backups");
  fs.mkdirSync(pasta, { recursive: true });
  return pasta;
}

function listarBackups() {
  const pasta = pastaBackups();
  return fs.readdirSync(pasta)
    .filter((nome) => /^[A-Za-z0-9._-]+\.sqlite$/.test(nome))
    .map((nome) => {
      const informacao = fs.statSync(path.join(pasta, nome));
      return {
        nome,
        tamanho_bytes: informacao.size,
        criado_em: informacao.mtime.toISOString(),
      };
    })
    .sort((a, b) => new Date(b.criado_em).getTime() - new Date(a.criado_em).getTime());
}

router.get("/admin/notificacoes", erros((req, res) => {
  const lidas = new Set(
    all(`SELECT notificacao_id FROM admin_notificacoes_lidas WHERE utilizador_id = ?`, [req.auth.utilizador.id])
      .map((linha) => linha.notificacao_id),
  );
  const itens = [];
  const adicionar = (item) => itens.push({ ...item, lida: lidas.has(item.id) });

  for (const pedido of all(
    `SELECT id, nome, email, criado_em FROM pedidos_registo_fs
      WHERE estado = 'email_confirmado' ORDER BY criado_em DESC LIMIT 20`,
  )) {
    adicionar({
      id: `registo:${pedido.id}`, tipo: "aprovacao", titulo: "Candidatura FS TRADING por aprovar",
      descricao: `${pedido.nome} (${pedido.email}) confirmou o email e aguarda decisão.`,
      modulo: "convites", criado_em: pedido.criado_em,
    });
  }
  for (const ticket of all(
    `SELECT t.id, t.numero, t.assunto, t.estado, t.criado_em, e.nome AS empresa
       FROM tickets_suporte t JOIN empresas e ON e.id = t.empresa_id
      WHERE t.estado IN ('aberto', 'em_progresso') ORDER BY t.criado_em DESC LIMIT 20`,
  )) {
    adicionar({
      id: `ticket:${ticket.id}`, tipo: "suporte", titulo: `Pedido ${ticket.numero} ${ticket.estado === "aberto" ? "aberto" : "em progresso"}`,
      descricao: `${ticket.assunto} · ${ticket.empresa}`, modulo: "suporte", criado_em: ticket.criado_em,
    });
  }
  for (const pagamento of all(
    `SELECT p.id, p.valor_centavos, p.criado_em, e.nome AS empresa
       FROM pagamentos_subscricao p JOIN empresas e ON e.id = p.empresa_id
      WHERE p.estado = 'pendente' ORDER BY p.criado_em DESC LIMIT 20`,
  )) {
    adicionar({
      id: `pagamento:${pagamento.id}`, tipo: "pagamento", titulo: "Pagamento por confirmar",
      descricao: `${pagamento.empresa} · ${(Number(pagamento.valor_centavos) / 100).toLocaleString("pt-PT")} AOA.`,
      modulo: "pagamentos", criado_em: pagamento.criado_em,
    });
  }
  for (const subscricao of all(
    `SELECT s.id, s.fim, e.nome AS empresa, COALESCE(p.nome, 'Sem plano') AS plano
       FROM subscricoes s JOIN empresas e ON e.id = s.empresa_id
       LEFT JOIN planos_subscricao p ON p.id = s.plano_id
      WHERE s.estado IN ('activa', 'ativo') AND s.fim IS NOT NULL
        AND date(s.fim) BETWEEN date('now') AND date('now', '+30 days')
      ORDER BY s.fim LIMIT 20`,
  )) {
    adicionar({
      id: `subscricao:${subscricao.id}`, tipo: "renovacao", titulo: "Subscrição próxima do fim",
      descricao: `${subscricao.empresa} · ${subscricao.plano} termina em ${subscricao.fim}.`,
      modulo: "subscricoes", criado_em: `${subscricao.fim}T09:00:00.000Z`,
    });
  }
  for (const farmacia of all(
    `SELECT id, nome, criado_em FROM empresas
      WHERE tipo = 'farmacia' AND date(criado_em) >= date('now', '-7 days')
      ORDER BY criado_em DESC LIMIT 20`,
  )) {
    adicionar({
      id: `farmacia:${farmacia.id}`, tipo: "farmacia", titulo: "Nova farmácia registada",
      descricao: farmacia.nome, modulo: "farmacias", criado_em: farmacia.criado_em,
    });
  }
  const falhas = get(
    `SELECT COUNT(*) AS n, MAX(criado_em) AS ultimo FROM registos_auditoria
      WHERE acao = 'login_falhado' AND criado_em >= datetime('now', '-24 hours')`,
  );
  if (Number(falhas.n) > 0) {
    adicionar({
      id: `seguranca:falhas:${String(falhas.ultimo).slice(0, 10)}`, tipo: "seguranca",
      titulo: "Tentativas de login falhadas",
      descricao: `${falhas.n} tentativa(s) nas últimas 24 horas.`, modulo: "seguranca",
      criado_em: falhas.ultimo ?? agoraISO(),
    });
  }
  const backups = listarBackups();
  const ultimoBackup = backups[0];
  if (!ultimoBackup || Date.now() - new Date(ultimoBackup.criado_em).getTime() > 7 * 86_400_000) {
    adicionar({
      id: `backup:${ultimoBackup?.nome ?? "sem-backup"}`, tipo: "backup", titulo: "Backup pendente",
      descricao: ultimoBackup ? `O último backup tem mais de 7 dias (${ultimoBackup.nome}).` : "Ainda não existe nenhum backup da base de dados.",
      modulo: "backups", criado_em: ultimoBackup?.criado_em ?? agoraISO(),
    });
  }

  itens.sort((a, b) => new Date(b.criado_em).getTime() - new Date(a.criado_em).getTime());
  res.json({
    dados: {
      itens,
      nao_lidas: itens.filter((item) => !item.lida).length,
      actualizado_em: agoraISO(),
    },
  });
}));

router.post("/admin/notificacoes/:id/lida", erros((req, res) => {
  const id = String(req.params.id ?? "").slice(0, 160);
  if (!id) throw erro400("Notificação inválida.");
  run(
    `INSERT INTO admin_notificacoes_lidas (utilizador_id, notificacao_id, lido_em)
     VALUES (?, ?, ?) ON CONFLICT(utilizador_id, notificacao_id) DO UPDATE SET lido_em = excluded.lido_em`,
    [req.auth.utilizador.id, id, agoraISO()],
  );
  res.json({ dados: { ok: true, id } });
}));

/* ------------------------------ MONITORIZAÇÃO ----------------------------- */

router.get("/admin/monitorizacao", erros((req, res) => {
  const tamanho = (sufixo) => {
    try { return fs.statSync(`${caminhoBaseDados}${sufixo}`).size; } catch { return 0; }
  };
  const tabelas = ["empresas", "utilizadores", "subscricoes", "pagamentos_subscricao", "tickets_suporte", "registos_auditoria"];
  const contagens = Object.fromEntries(tabelas.map((tabela) => [tabela, get(`SELECT COUNT(*) AS n FROM ${tabela}`).n]));
  const backups = listarBackups();
  let baseDados = "indisponivel";
  try { get("SELECT 1 AS ok"); baseDados = "operacional"; } catch { /* estado real */ }
  const memoria = process.memoryUsage();
  res.json({
    dados: {
      actualizado_em: agoraISO(),
      sistema: {
        estado: "operacional",
        uptime_segundos: Math.round(process.uptime()),
        memoria_rss_bytes: memoria.rss,
        memoria_heap_bytes: memoria.heapUsed,
        carga_1m: os.loadavg()[0],
        plataforma: os.platform(),
        arquitectura: os.arch(),
        node: process.version,
        host: os.hostname(),
      },
      base_dados: {
        estado: baseDados,
        ficheiro: path.basename(caminhoBaseDados),
        tamanho_bytes: tamanho(""),
        wal_bytes: tamanho("-wal"),
        tabelas: contagens,
      },
      backups: { total: backups.length, ultimo: backups[0] ?? null, pasta_configurada: Boolean(process.env.FARMGEST_BACKUP_DIR) },
      servicos: [
        { nome: "API LUGAFARMA", estado: "operacional" },
        { nome: "Base de dados SQLite", estado: baseDados },
        { nome: "Armazenamento persistente", estado: fs.existsSync(path.dirname(caminhoBaseDados)) ? "operacional" : "indisponivel" },
        { nome: "Backups automáticos", estado: backups.length > 0 ? "operacional" : "pendente" },
      ],
    },
  });
}));

/* -------------------------------- BACKUPS -------------------------------- */

router.get("/admin/backups", erros((req, res) => {
  res.json({ dados: { ficheiros: listarBackups(), actualizado_em: agoraISO() } });
}));

router.post("/admin/backups", erros((req, res) => {
  const pasta = pastaBackups();
  const marca = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, "");
  const nome = `lugafarma-${marca}.sqlite`;
  const destino = path.join(pasta, nome);
  db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
  db.exec(`VACUUM INTO '${destino.replace(/'/g, "''")}'`);
  if (!fs.existsSync(destino)) throw new Error("O backup não foi criado.");
  const informacao = fs.statSync(destino);
  auditarAdmin(req, "admin.backup.criar", "backup", nome, { tamanho_bytes: informacao.size });
  res.json({ dados: { nome, tamanho_bytes: informacao.size, criado_em: informacao.mtime.toISOString() } });
}));

router.get("/admin/backups/:nome/download", erros((req, res) => {
  const nome = String(req.params.nome ?? "");
  if (!/^[A-Za-z0-9._-]+\.sqlite$/.test(nome)) throw erro400("Backup inválido.");
  const caminho = path.join(pastaBackups(), nome);
  if (!fs.existsSync(caminho)) throw erro404("Backup não encontrado.");
  auditarAdmin(req, "admin.backup.descarregar", "backup", nome);
  res.download(caminho, nome);
}));

router.post("/admin/limpeza/dados-teste", exigirPermissaoPlataforma("plataforma:seguranca"), erros(async (req, res) => {
  const preview = req.body?.preview === true || req.query?.preview === "1" || req.query?.preview === "true";

  // Identificar empresas de teste (apenas farmacias; nunca a plataforma).
  const empresasTeste = all(
    `SELECT id, nome, tipo, ativo, estado, criado_em FROM empresas
      WHERE tipo <> 'plataforma'
        AND (LOWER(nome) LIKE '%teste%' OR LOWER(nome) LIKE '% ia%' OR LENGTH(TRIM(nome)) <= 2
             OR LOWER(nome) IN ('f','g','farmacia teste'))`,
  );
  const idsEmpresasTeste = empresasTeste.map((e) => e.id);

  // Identificar utilizadores de teste (nunca o admin da plataforma).
  const utilizadoresTeste = all(
    `SELECT id, nome, email, ativo, criado_em FROM utilizadores
      WHERE (LOWER(nome) LIKE '%teste%' OR LOWER(email) LIKE '%teste%'
             OR LOWER(email) LIKE '%@teste.ao%' OR LENGTH(TRIM(nome)) <= 2)
        AND id NOT IN (SELECT utilizador_id FROM membros_empresa WHERE empresa_id IN (SELECT id FROM empresas WHERE tipo='plataforma'))`,
  );
  const idsUtilizadoresTeste = utilizadoresTeste.map((u) => u.id);

  // Membros afectados.
  const membrosTeste = idsEmpresasTeste.length
    ? all(`SELECT * FROM membros_empresa WHERE empresa_id IN (${idsEmpresasTeste.map(() => "?").join(",")})`, idsEmpresasTeste)
    : [];

  // Backup: copia da BD + JSON dos registos afectados.
  const pastaBackups = path.join(path.dirname(caminhoBaseDados), "backups");
  fs.mkdirSync(pastaBackups, { recursive: true });
  const carimbo = new Date().toISOString().replace(/[:.]/g, "-");
  const nomeBackupBd = `limpeza-dados-teste-${carimbo}.sqlite`;
  const caminhoBackupBd = path.join(pastaBackups, nomeBackupBd);
  // Copia atomica do ficheiro SQLite.
  const caminhoBd = caminhoBaseDados;
  fs.copyFileSync(caminhoBd, caminhoBackupBd);
  // Copiar tambem WAL/SHM se existirem.
  for (const suf of ["-wal", "-shm"]) {
    const origem = caminhoBd + suf;
    if (fs.existsSync(origem)) fs.copyFileSync(origem, caminhoBackupBd + suf);
  }

  // Verificar backup integral: tamanho e hash SHA-256.
  const hashFicheiro = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
  let backupVerificado = false;
  let hashOrigem = null;
  let hashBackup = null;
  try {
    hashOrigem = hashFicheiro(caminhoBd);
    hashBackup = hashFicheiro(caminhoBackupBd);
    backupVerificado = hashOrigem === hashBackup && fs.statSync(caminhoBd).size === fs.statSync(caminhoBackupBd).size;
  } catch {
    backupVerificado = false;
  }

  // Recolher registos dependentes para backup JSON.
  const tabelasIgnoradas = new Set(["registos_auditoria", "sqlite_sequence"]);
  function tabelasComColuna(coluna) {
    const tabelas = all(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`).map((r) => r.name);
    const resultado = [];
    for (const t of tabelas) {
      if (tabelasIgnoradas.has(t)) continue;
      const cols = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
      if (cols.includes(coluna)) resultado.push({ tabela: t, coluna });
    }
    return resultado;
  }

  const backup = {
    criado_em: new Date().toISOString(),
    empresas: empresasTeste,
    utilizadores: utilizadoresTeste,
    membros_empresa: membrosTeste,
    dependentes: {},
  };

  const contagens = { empresas: 0, utilizadores: 0, membros_empresa: 0 };
  const contagensDependentes = {};

  // Desactivar FKs durante a limpeza para evitar falhas em colunas sem CASCADE.
  if (!preview) db.exec("PRAGMA foreign_keys = OFF");
  try {
  transacao(() => {
    // Back up + delete dependentes por empresa_id.
    if (idsEmpresasTeste.length) {
      for (const { tabela, coluna } of tabelasComColuna("empresa_id")) {
        if (tabela === "empresas") continue;
        const placeholders = idsEmpresasTeste.map(() => "?").join(",");
        const linhas = all(`SELECT * FROM ${tabela} WHERE ${coluna} IN (${placeholders})`, idsEmpresasTeste);
        if (linhas.length) {
          backup.dependentes[tabela] = backup.dependentes[tabela] || [];
          backup.dependentes[tabela].push(...linhas);
          contagensDependentes[tabela] = (contagensDependentes[tabela] || 0) + linhas.length;
          if (!preview) run(`DELETE FROM ${tabela} WHERE ${coluna} IN (${placeholders})`, idsEmpresasTeste);
        }
      }
    }
    // Back up + delete dependentes por utilizador_id.
    if (idsUtilizadoresTeste.length) {
      for (const { tabela, coluna } of tabelasComColuna("utilizador_id")) {
        if (tabela === "utilizadores") continue;
        const placeholders = idsUtilizadoresTeste.map(() => "?").join(",");
        const linhas = all(`SELECT * FROM ${tabela} WHERE ${coluna} IN (${placeholders})`, idsUtilizadoresTeste);
        if (linhas.length) {
          backup.dependentes[tabela] = backup.dependentes[tabela] || [];
          backup.dependentes[tabela].push(...linhas);
          contagensDependentes[tabela] = (contagensDependentes[tabela] || 0) + linhas.length;
          if (!preview) run(`DELETE FROM ${tabela} WHERE ${coluna} IN (${placeholders})`, idsUtilizadoresTeste);
        }
      }
    }
    // Back up + delete dependentes por membro_id.
    const idsMembrosTeste = membrosTeste.map((m) => m.id);
    if (idsMembrosTeste.length) {
      for (const { tabela, coluna } of tabelasComColuna("membro_id")) {
        const placeholders = idsMembrosTeste.map(() => "?").join(",");
        const linhas = all(`SELECT * FROM ${tabela} WHERE ${coluna} IN (${placeholders})`, idsMembrosTeste);
        if (linhas.length) {
          backup.dependentes[tabela] = backup.dependentes[tabela] || [];
          backup.dependentes[tabela].push(...linhas);
          contagensDependentes[tabela] = (contagensDependentes[tabela] || 0) + linhas.length;
          if (!preview) run(`DELETE FROM ${tabela} WHERE ${coluna} IN (${placeholders})`, idsMembrosTeste);
        }
      }
    }

    // Eliminar membros_empresa afectados.
    if (idsEmpresasTeste.length) {
      const ph = idsEmpresasTeste.map(() => "?").join(",");
      if (!preview) {
        const n = run(`DELETE FROM membros_empresa WHERE empresa_id IN (${ph})`, idsEmpresasTeste).changes;
        contagens.membros_empresa += n;
      }
    }
    if (idsUtilizadoresTeste.length) {
      const ph = idsUtilizadoresTeste.map(() => "?").join(",");
      if (!preview) {
        const n = run(`DELETE FROM membros_empresa WHERE utilizador_id IN (${ph})`, idsUtilizadoresTeste).changes;
        contagens.membros_empresa += n;
      }
    }

    // Eliminar filiais das empresas teste.
    if (idsEmpresasTeste.length && !preview) {
      const ph = idsEmpresasTeste.map(() => "?").join(",");
      try { run(`DELETE FROM filiais WHERE empresa_id IN (${ph})`, idsEmpresasTeste); } catch { /* ignorar */ }
    }

    // Eliminar empresas teste.
    if (idsEmpresasTeste.length) {
      const ph = idsEmpresasTeste.map(() => "?").join(",");
      if (preview) {
        contagens.empresas = idsEmpresasTeste.length;
      } else {
        const r = run(`DELETE FROM empresas WHERE id IN (${ph})`, idsEmpresasTeste);
        contagens.empresas = r.changes;
      }
    }
    // Eliminar utilizadores teste.
    if (idsUtilizadoresTeste.length) {
      const ph = idsUtilizadoresTeste.map(() => "?").join(",");
      if (preview) {
        contagens.utilizadores = idsUtilizadoresTeste.length;
      } else {
        const r = run(`DELETE FROM utilizadores WHERE id IN (${ph})`, idsUtilizadoresTeste);
        contagens.utilizadores = r.changes;
      }
    }
  });
  } finally {
    if (!preview) db.exec("PRAGMA foreign_keys = ON");
  }
  if (preview) contagens.membros_empresa = membrosTeste.length;

  // Gravar backup JSON.
  const nomeBackupJson = `limpeza-dados-teste-${carimbo}.json`;
  const caminhoBackupJson = path.join(pastaBackups, nomeBackupJson);
  fs.writeFileSync(caminhoBackupJson, JSON.stringify(backup, null, 2));

  auditar(req, {
    acao: preview ? "limpeza_dados_teste_preview" : "limpeza_dados_teste",
    entidade: "sistema",
    entidadeId: null,
    detalhes: { preview, contagens, contagensDependentes, backup: nomeBackupJson, backupBd: nomeBackupBd, backupVerificado },
  });

  res.json({
    dados: {
      preview,
      executado: !preview,
      contagens: { ...contagens, dependentes: contagensDependentes },
      backup: { json: nomeBackupJson, baseDados: nomeBackupBd, pasta: pastaBackups, verificado: backupVerificado, hashOrigem, hashBackup },
      identificados: {
        empresas: empresasTeste.map((e) => ({ id: e.id, nome: e.nome })),
        utilizadores: utilizadoresTeste.map((u) => ({ id: u.id, nome: u.nome, email: u.email })),
      },
    },
  });
}));

export { PAPEIS_REGISTO_FS };

export default router;
