import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * Limpeza controlada de tenants de teste.
 *
 * Regras:
 * - Só considera empresas do tipo "farmacia", inactivas, com nome/email de teste.
 * - Aborta se o candidato tiver qualquer operação real (vendas, compras, fiscais,
 *   stock, clientes, subscrições, pagamentos).
 * - Nunca apaga registos_auditoria (a tabela é imutável e preserva o histórico).
 * - Arquiva a empresa com tipo "arquivo_teste"; as consultas administrativas
 *   filtram tipo = 'farmacia', pelo que deixa de aparecer em dashboards/listas.
 * - Remove acessos, filiais operacionais, armazéns, tickets e configurações.
 * - Regista a operação na auditoria da plataforma.
 *
 * Uso:
 *   FARMGEST_DB=/data/lugafarma.sqlite node server/manutencao/limpar-dados-teste.mjs --confirmar
 */

const destino = process.env.FARMGEST_DB
  ? path.resolve(process.cwd(), process.env.FARMGEST_DB)
  : "/data/lugafarma.sqlite";

if (!process.argv.includes("--confirmar")) {
  console.error("Limpeza recusada: execute com --confirmar depois de validar o backup.");
  process.exit(1);
}

if (!fs.existsSync(destino)) {
  console.error(`Base de dados não encontrada: ${destino}`);
  process.exit(1);
}

const db = new DatabaseSync(destino);
db.exec("PRAGMA foreign_keys = ON;");
db.exec("PRAGMA busy_timeout = 5000;");

const marcadores = (valores) => valores.map(() => "?").join(",");

const candidatas = db
  .prepare(
    `SELECT id, nome, email, criado_em
       FROM empresas
      WHERE tipo = 'farmacia'
        AND ativo = 0
        AND (
          lower(nome) LIKE 'farmacia teste%'
          OR lower(nome) = 'f'
          OR lower(email) LIKE '%@teste.ao'
          OR lower(email) = 'g@a.ao'
        )
      ORDER BY criado_em`,
  )
  .all();

if (candidatas.length === 0) {
  console.log("Nenhuma farmácia de teste comprovada encontrada. Nada a fazer.");
  db.close();
  process.exit(0);
}

const ids = candidatas.map((c) => c.id);
const lista = marcadores(ids);
const contagensOperacionais = [
  "vendas",
  "compras",
  "documentos_fiscais",
  "agt_transmissoes",
  "subscricoes",
  "pagamentos_subscricao",
  "clientes",
  "fornecedores",
  "medicamentos",
  "lotes",
  "movimentos_stock",
  "funcionarios",
  "despesas",
  "receitas",
  "faturas_fornecedor",
];
const problemas = [];
for (const tabela of contagensOperacionais) {
  const n = db
    .prepare(`SELECT COUNT(*) AS n FROM ${tabela} WHERE empresa_id IN (${lista})`)
    .get(...ids).n;
  if (Number(n) > 0) problemas.push(`${tabela}=${n}`);
}
if (problemas.length > 0) {
  console.error(
    `Limpeza recusada: as candidatas têm operações que exigem preservação (${problemas.join(", ")}).`,
  );
  db.close();
  process.exit(1);
}

const admins = new Set(
  db.prepare("SELECT utilizador_id FROM administradores_plataforma").all().map((r) => r.utilizador_id),
);
const utilizadores = db
  .prepare(
    `SELECT DISTINCT utilizador_id FROM membros_empresa WHERE empresa_id IN (${lista})`,
  )
  .all(...ids)
  .map((r) => r.utilizador_id);
const adminCandidato = utilizadores.find((id) => admins.has(id));
if (adminCandidato) {
  console.error("Limpeza recusada: uma candidata inclui um administrador da plataforma.");
  db.close();
  process.exit(1);
}

const plataforma = db
  .prepare("SELECT id FROM empresas WHERE tipo = 'plataforma' ORDER BY criado_em LIMIT 1")
  .get();
const superadmin = db
  .prepare("SELECT utilizador_id FROM administradores_plataforma WHERE ativo = 1 ORDER BY criado_em LIMIT 1")
  .get();
if (!plataforma || !superadmin) {
  console.error("Limpeza recusada: empresa ou administrador da plataforma não encontrado.");
  db.close();
  process.exit(1);
}

const contar = (sql, ...params) => Number(db.prepare(sql).get(...params).n);
const antes = {
  empresas_teste: candidatas.length,
  membros: contar(`SELECT COUNT(*) AS n FROM membros_empresa WHERE empresa_id IN (${lista})`, ...ids),
  utilizadores: utilizadores.length,
  filiais: contar(`SELECT COUNT(*) AS n FROM filiais WHERE empresa_id IN (${lista})`, ...ids),
  armazens: contar(`SELECT COUNT(*) AS n FROM armazens WHERE empresa_id IN (${lista})`, ...ids),
  locais: contar(`SELECT COUNT(*) AS n FROM locais_stock WHERE empresa_id IN (${lista})`, ...ids),
  tickets: contar(`SELECT COUNT(*) AS n FROM tickets_suporte WHERE empresa_id IN (${lista})`, ...ids),
};

console.log("Candidatas comprovadas (nome | email | id):");
for (const c of candidatas) console.log(`- ${c.nome} | ${c.email} | ${c.id}`);
console.log("Contagens antes:", antes);

db.exec("BEGIN IMMEDIATE");
try {
  db.prepare(
    `DELETE FROM tickets_respostas
      WHERE ticket_id IN (SELECT id FROM tickets_suporte WHERE empresa_id IN (${lista}))`,
  ).run(...ids);
  db.prepare(`DELETE FROM avaliacoes_suporte WHERE empresa_id IN (${lista})`).run(...ids);
  db.prepare(`DELETE FROM tickets_suporte WHERE empresa_id IN (${lista})`).run(...ids);

  db.prepare(`DELETE FROM configuracoes_compras WHERE empresa_id IN (${lista})`).run(...ids);
  db.prepare(`DELETE FROM configuracoes_pos WHERE empresa_id IN (${lista})`).run(...ids);
  db.prepare(`DELETE FROM fidelizacao_config WHERE empresa_id IN (${lista})`).run(...ids);
  db.prepare(`DELETE FROM stock_control_config WHERE empresa_id IN (${lista})`).run(...ids);

  db.prepare(
    `DELETE FROM membros_filiais
      WHERE membro_id IN (SELECT id FROM membros_empresa WHERE empresa_id IN (${lista}))`,
  ).run(...ids);
  db.prepare(`DELETE FROM membros_empresa WHERE empresa_id IN (${lista})`).run(...ids);

  db.prepare(
    `DELETE FROM pedidos_recuperacao WHERE utilizador_id IN (${marcadores(utilizadores)})`,
  ).run(...utilizadores);

  db.prepare(`DELETE FROM locais_stock WHERE empresa_id IN (${lista})`).run(...ids);
  db.prepare(`DELETE FROM armazens WHERE empresa_id IN (${lista})`).run(...ids);
  db.prepare(`DELETE FROM caixas WHERE empresa_id IN (${lista})`).run(...ids);

  const agora = new Date().toISOString();
  db.prepare(
    `UPDATE utilizadores
        SET ativo = 0, sessoes_revogadas_em = ?
      WHERE id IN (${marcadores(utilizadores)})`,
  ).run(agora, ...utilizadores);

  db.prepare(
    `UPDATE empresas SET tipo = 'arquivo_teste', ativo = 0 WHERE id IN (${lista})`,
  ).run(...ids);
  db.prepare(`UPDATE filiais SET ativo = 0 WHERE empresa_id IN (${lista})`).run(...ids);

  db.prepare(`DELETE FROM avisos_sistema WHERE titulo = 'T' AND conteudo = 'C' AND ativo = 0`).run();

  const resumo = {
    ...antes,
    backup: process.argv.find((a) => a.startsWith("--backup="))?.slice("--backup=".length) ?? null,
    candidatas: candidatas.map((c) => ({ id: c.id, nome: c.nome, email: c.email })),
  };
  db.prepare(
    `INSERT INTO registos_auditoria
       (empresa_id, filial_id, utilizador_id, utilizador_nome, acao, entidade, entidade_id, detalhes, ip)
     VALUES (?,?,?,?,?,?,?,?,?)`,
  ).run(
    plataforma.id,
    null,
    superadmin.utilizador_id,
    "Super Administrador",
    "admin.limpeza.dados_teste",
    "plataforma",
    null,
    JSON.stringify(resumo),
    null,
  );

  db.exec("COMMIT");
  console.log("Limpeza concluída e auditada.");
} catch (erro) {
  try {
    db.exec("ROLLBACK");
  } catch {
    /* transacção já terminada */
  }
  console.error(`Limpeza falhou; nada foi alterado: ${erro?.message ?? erro}`);
  db.close();
  process.exit(1);
}

const depois = {
  farmacias_reais: contar("SELECT COUNT(*) AS n FROM empresas WHERE tipo = 'farmacia'"),
  arquivadas: contar("SELECT COUNT(*) AS n FROM empresas WHERE tipo = 'arquivo_teste'"),
  membros_teste: contar(`SELECT COUNT(*) AS n FROM membros_empresa WHERE empresa_id IN (${lista})`, ...ids),
  tickets_teste: contar(`SELECT COUNT(*) AS n FROM tickets_suporte WHERE empresa_id IN (${lista})`, ...ids),
  auditoria_total: contar("SELECT COUNT(*) AS n FROM registos_auditoria"),
};
console.log("Contagens depois:", depois);
console.log("Nota: empresas, filiais e utilizadores de teste permanecem como arquivo inactivo para preservar a auditoria imutável.");

const integridade = db.prepare("PRAGMA integrity_check").get();
console.log("Integridade:", integridade);
db.close();
