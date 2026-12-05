import { ErroApi } from "../erros.js";
import { obterPool } from "../db-postgres.js";

/**
 * Avaliacoes do LUGAFARMA (NPS e satisfacao): registos guardados em Prisma
 * Postgres. As restantes tabelas do ERP continuam na base SQLite local.
 */

function pool() {
  const p = obterPool();
  if (!p) {
    throw new ErroApi(503, "Base de dados das avaliacoes indisponivel: configure DATABASE_URL.");
  }
  return p;
}

// Ordem igual a definicao da tabela em db/migrations/001_avaliacoes_lugafarma.sql
// (criado_em fica com o valor por omissao).
const COLUNAS = [
  "id", "empresa_id", "filial_id", "utilizador_id", "papel", "versao_sistema",
  "facilidade_uso", "organizacao_menus", "velocidade_carregamento", "estabilidade",
  "qualidade_pos", "qualidade_stock", "qualidade_faturacao", "organizacao_relatorios",
  "seguranca_permissoes", "satisfacao_geral", "funcionalidade_favorita",
  "funcionalidade_melhorar", "modulo_dificuldade", "erros_encontrados",
  "corresponde_necessidades", "recomendaria", "nps_score", "sugestoes",
];

export async function criarAvaliacaoLugafarma(dados) {
  const valores = COLUNAS.map((coluna) => dados[coluna] ?? null);
  const resultado = await pool().query(
    `INSERT INTO avaliacoes_lugafarma
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
             $11, $12, $13, $14, $15, $16, $17, $18, $19, $20,
             $21, $22, $23, $24, DEFAULT)
     RETURNING id`,
    valores,
  );
  return { id: resultado.rows[0].id };
}

export async function metricasAvaliacoesLugafarma() {
  const agregado = await pool().query(`
    SELECT COUNT(*)::int AS total,
           AVG(facilidade_uso)::float8 AS fu,
           AVG(organizacao_menus)::float8 AS om,
           AVG(velocidade_carregamento)::float8 AS vc,
           AVG(estabilidade)::float8 AS est,
           AVG(qualidade_pos)::float8 AS qp,
           AVG(qualidade_stock)::float8 AS qs,
           AVG(qualidade_faturacao)::float8 AS qf,
           AVG(organizacao_relatorios)::float8 AS orr,
           AVG(seguranca_permissoes)::float8 AS sp,
           AVG(satisfacao_geral)::float8 AS sg,
           AVG(nps_score)::float8 AS nps,
           COUNT(*) FILTER (WHERE nps_score >= 9)::int AS promotores,
           COUNT(*) FILTER (WHERE nps_score <= 6)::int AS detratores,
           COUNT(*) FILTER (WHERE nps_score IS NOT NULL)::int AS validos
      FROM avaliacoes_lugafarma
  `);
  const linha = agregado.rows[0];
  const recentes = await pool().query(
    `SELECT id, empresa_id, filial_id, utilizador_id, papel, versao_sistema,
            nps_score, satisfacao_geral, facilidade_uso, estabilidade,
            corresponde_necessidades, recomendaria, sugestoes, criado_em
       FROM avaliacoes_lugafarma
      ORDER BY criado_em DESC
      LIMIT 50`,
  );
  const nps = linha.validos > 0
    ? Math.round(((linha.promotores - linha.detratores) / linha.validos) * 100)
    : null;
  return {
    total: linha.total,
    medias: {
      fu: linha.fu, om: linha.om, vc: linha.vc, est: linha.est, qp: linha.qp,
      qs: linha.qs, qf: linha.qf, orr: linha.orr, sp: linha.sp, sg: linha.sg,
      nps: linha.nps,
    },
    nps,
    recentes: recentes.rows,
  };
}

export async function listarAvaliacoesLugafarma() {
  const resultado = await pool().query(
    `SELECT id, empresa_id, nps_score, satisfacao_geral, facilidade_uso,
            estabilidade, corresponde_necessidades, recomendaria, sugestoes, criado_em
       FROM avaliacoes_lugafarma
      ORDER BY criado_em DESC`,
  );
  return resultado.rows;
}
