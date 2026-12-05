import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

/**
 * Aplica as migracoes SQL de db/migrations (por ordem de nome) na base
 * Postgres indicada por DATABASE_URL.
 *
 * Uso: node --env-file=.env scripts/db-migrate.mjs
 */
const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const pasta = path.join(raiz, "db", "migrations");

const ligacao = process.env.DATABASE_URL;
if (!ligacao) {
  console.error("DATABASE_URL ausente. Corra com --env-file=.env ou defina a variavel.");
  process.exit(1);
}

const ficheiros = fs
  .readdirSync(pasta)
  .filter((nome) => nome.endsWith(".sql"))
  .sort();

if (ficheiros.length === 0) {
  console.log("nenhuma migracao encontrada");
  process.exit(0);
}

const cliente = new pg.Client({ connectionString: ligacao });
await cliente.connect();
try {
  for (const ficheiro of ficheiros) {
    const sql = fs.readFileSync(path.join(pasta, ficheiro), "utf8");
    await cliente.query("BEGIN");
    try {
      await cliente.query(sql);
      await cliente.query("COMMIT");
      console.log(`aplicada: ${ficheiro}`);
    } catch (erro) {
      await cliente.query("ROLLBACK");
      throw erro;
    }
  }
} finally {
  await cliente.end();
}
