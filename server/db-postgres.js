import pg from "pg";

/**
 * Pool unico do Postgres (Prisma Postgres) por processo do servidor.
 *
 * So deve ser importado por codigo de servidor (rotas/API). A ligacao vem de
 * DATABASE_URL (ficheiro .env local ou variavel de ambiente); nunca do codigo.
 */
let pool = null;

export function obterPool() {
  if (pool) return pool;
  const ligacao = process.env.DATABASE_URL;
  if (!ligacao) return null;
  pool = new pg.Pool({
    connectionString: ligacao,
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });
  // O Postgres remoto pode fechar ligacoes ociosas; nao deixar cair o processo.
  pool.on("error", (erro) => {
    console.error(`[postgres] ligacao inactiva falhou: ${erro.code ?? erro.message}`);
  });
  return pool;
}
