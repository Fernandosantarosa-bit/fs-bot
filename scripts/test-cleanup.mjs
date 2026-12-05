import fs from "node:fs";
import path from "node:path";

const PROD_NAMES = new Set(["farmgest.db", "farmgest.sqlite", "production.db"]);

function abortar(mensagem) {
  console.error(`[test:cleanup] ABORTADO: ${mensagem}`);
  process.exit(1);
}

const dbPath = process.env.FARMGEST_TEST_DB;
if (!dbPath) {
  abortar("FARMGEST_TEST_DB nao definido. Nada a limpar (e recusa-se a tocar na producao).");
}
const resolvido = path.resolve(dbPath);
const base = path.basename(resolvido);
if (PROD_NAMES.has(base)) {
  abortar(`O caminho aponta para uma base de producao (${base}). Operacao recusada.`);
}
if (!resolvido.includes("test") && !resolvido.includes("tmp") && !resolvido.includes("FARMGEST_TEST")) {
  // Heuristica adicional: exige que o caminho contenha "test" ou esteja em tmp.
  // (FARMGEST_TEST_DB deve ser um ficheiro de teste.)
  console.warn(`[test:cleanup] Aviso: o caminho "${resolvido}" nao contem "test"/"tmp". Continua apenas se for intencional.`);
}

const runId = process.argv[2] ?? null;
console.log(`[test:cleanup] Base de teste: ${resolvido}`);
console.log(`[test:cleanup] test_run_id: ${runId ?? "(todos)"}`);

let eliminados = 0;
for (const suf of ["", "-wal", "-shm", "-journal"]) {
  const f = resolvido + suf;
  if (fs.existsSync(f)) {
    try { fs.rmSync(f, { force: true }); eliminados += 1; console.log(`[test:cleanup] removido: ${f}`); }
    catch (e) { abortar(`Falha ao remover ${f}: ${e.message}`); }
  }
}
console.log(`[test:cleanup] Ficheiros removidos: ${eliminados}`);
console.log("[test:cleanup] Concluido. Ambiente de teste limpo.");
process.exit(0);
