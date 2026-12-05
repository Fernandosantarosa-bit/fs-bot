import fs from "node:fs";

const dbPath = process.env.FARMGEST_TEST_DB;
if (!dbPath) {
  console.log("[test:verify-clean] FARMGEST_TEST_DB nao definido — considerado limpo.");
  process.exit(0);
}
const existe = fs.existsSync(dbPath);
if (existe) {
  console.error(`[test:verify-clean] FALHA: base de teste ainda existe em ${dbPath}`);
  process.exit(1);
}
console.log("[test:verify-clean] OK: ambiente de teste sem residuos.");
process.exit(0);
