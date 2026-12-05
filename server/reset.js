import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const ficheiro = process.env.FARMGEST_DB
  ? path.resolve(process.cwd(), process.env.FARMGEST_DB)
  : path.join(aqui, "..", "data", "farmgest.db");

if (!process.argv.includes("--sim")) {
  console.error("Este comando apaga todos os dados. Execute com: npm run reset -- --sim");
  process.exit(1);
}

for (const sufixo of ["", "-wal", "-shm"]) {
  const alvo = `${ficheiro}${sufixo}`;
  if (fs.existsSync(alvo)) fs.rmSync(alvo);
}
console.log(`Base de dados removida: ${ficheiro}`);
