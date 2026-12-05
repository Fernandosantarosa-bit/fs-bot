import { Router } from "express";
import { agoraISO, all, get, novoId, run } from "../db.js";
import { autenticar, exigirAdminPlataforma } from "../auth.js";
import { assegurar, erro400, erro403, erro404, texto, inteiro } from "../erros.js";
import { criarAvaliacaoLugafarma, metricasAvaliacoesLugafarma } from "../services/avaliacoes-lugafarma.js";

const router = Router();
const erros = (fn) => assegurar(fn);

function media(vals) {
  const v = vals.filter((x) => typeof x === "number" && !Number.isNaN(x));
  if (v.length === 0) return null;
  return Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100;
}

// ---------- Avaliação de suporte (por ticket) ----------
router.post("/avaliacoes/suporte", autenticar, erros((req, res) => {
  if (req.auth.ambito !== "farmacia") throw erro403("Apenas farmácias.");
  const ticketId = texto(req.body?.ticketId, "ticketId", { obrigatorio: true });
  const ticket = get(`SELECT * FROM tickets_suporte WHERE id = ?`, [ticketId]);
  if (!ticket) throw erro404("Ticket não encontrado.");
  if (ticket.empresa_id !== req.auth.empresaId) throw erro403("Sem acesso.");
  if (ticket.estado !== "resolvido" && ticket.estado !== "encerrado") throw erro400("A avaliação só é permitida após resolução.");
  if (get(`SELECT id FROM avaliacoes_suporte WHERE ticket_id = ?`, [ticketId])) throw erro400("Já existe avaliação para este ticket.");
  const campos = ["qualidade_atendimento", "rapidez_resposta", "conhecimento_tecnico", "clareza_explicacoes", "resolucao_problema"];
  const valores = {};
  for (const c of campos) {
    const v = inteiro(req.body?.[c], c, { minimo: 1, maximo: 5, obrigatorio: true });
    // inteiro helper max 100 default; revalidar
    if (v < 1 || v > 5) throw erro400(`${c} deve estar entre 1 e 5.`);
    valores[c] = v;
  }
  const problemaResolvido = req.body?.problemaResolvido ? 1 : 0;
  const comentario = texto(req.body?.comentario, "comentario", { max: 2000 });
  const id = novoId();
  run(
    `INSERT INTO avaliacoes_suporte (id, ticket_id, empresa_id, utilizador_id, tecnico_id, qualidade_atendimento, rapidez_resposta, conhecimento_tecnico, clareza_explicacoes, resolucao_problema, problema_resolvido, comentario, criado_em)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, ticketId, req.auth.empresaId, req.auth.utilizador.id, ticket.responsavel_id, valores.qualidade_atendimento, valores.rapidez_resposta, valores.conhecimento_tecnico, valores.clareza_explicacoes, valores.resolucao_problema, problemaResolvido, comentario, agoraISO()],
  );
  res.status(201).json({ dados: { id } });
}));

// ---------- Avaliação do LUGAFARMA ----------
router.post("/avaliacoes/lugafarma", autenticar, erros(async (req, res) => {
  if (req.auth.ambito !== "farmacia") throw erro403("Apenas farmácias.");
  const b = req.body ?? {};
  const campos = ["facilidade_uso", "organizacao_menus", "velocidade_carregamento", "estabilidade", "qualidade_pos", "qualidade_stock", "qualidade_faturacao", "organizacao_relatorios", "seguranca_permissoes", "satisfacao_geral"];
  const valores = {};
  for (const c of campos) {
    if (b[c] === null || b[c] === undefined || b[c] === "") { valores[c] = null; continue; }
    const v = inteiro(b[c], c, { minimo: 1, maximo: 5 });
    if (v < 1 || v > 5) throw erro400(`${c} deve estar entre 1 e 5.`);
    valores[c] = v;
  }
  const nps = b.npsScore === null || b.npsScore === undefined || b.npsScore === "" ? null : inteiro(b.npsScore, "npsScore", { minimo: 0, maximo: 10 });
  if (nps !== null && (nps < 0 || nps > 10)) throw erro400("npsScore deve estar entre 0 e 10.");
  const id = novoId();
  await criarAvaliacaoLugafarma({
    id,
    empresa_id: req.auth.empresaId,
    filial_id: req.auth.filialId,
    utilizador_id: req.auth.utilizador.id,
    papel: req.auth.papel,
    versao_sistema: texto(b.versaoSistema, "versaoSistema", { max: 30 }),
    ...valores,
    funcionalidade_favorita: texto(b.funcionalidadeFavorita, "funcionalidadeFavorita", { max: 200 }),
    funcionalidade_melhorar: texto(b.funcionalidadeMelhorar, "funcionalidadeMelhorar", { max: 200 }),
    modulo_dificuldade: texto(b.moduloDificuldade, "moduloDificuldade", { max: 60 }),
    erros_encontrados: texto(b.errosEncontrados, "errosEncontrados", { max: 2000 }),
    corresponde_necessidades: Boolean(b.correspondeNecessidades),
    recomendaria: Boolean(b.recomendaria),
    nps_score: nps,
    sugestoes: texto(b.sugestoes, "sugestoes", { max: 4000 }),
  });
  res.status(201).json({ dados: { id } });
}));

// ---------- Admin: métricas ----------
router.get("/admin/avaliacoes/suporte", exigirAdminPlataforma, erros((_req, res) => {
  const total = get(`SELECT COUNT(*) AS n FROM avaliacoes_suporte`).n;
  const mediaGeral = get(`SELECT AVG((qualidade_atendimento+rapidez_resposta+conhecimento_tecnico+clareza_explicacoes+resolucao_problema)/5.0) AS m FROM avaliacoes_suporte`).m;
  const porTecnico = all(`SELECT tecnico_id, AVG((qualidade_atendimento+rapidez_resposta+conhecimento_tecnico+clareza_explicacoes+resolucao_problema)/5.0) AS media, COUNT(*) AS n FROM avaliacoes_suporte GROUP BY tecnico_id`);
  const recentes = all(`SELECT * FROM avaliacoes_suporte ORDER BY criado_em DESC LIMIT 50`);
  res.json({ dados: { total, media_geral: mediaGeral, por_tecnico: porTecnico, recentes } });
}));

router.get("/admin/avaliacoes/lugafarma", exigirAdminPlataforma, erros(async (_req, res) => {
  const dados = await metricasAvaliacoesLugafarma();
  res.json({ dados });
}));

export default router;
