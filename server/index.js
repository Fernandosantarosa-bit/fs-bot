import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { autenticar, verificarAcessoOperacional } from "./auth.js";
import { caminhoBaseDados, all as dbAll, run as dbRun } from "./db.js";
import { ErroApi, erro403 } from "./erros.js";
import rotasAuth from "./routes/auth.js";
import rotasPerfil from "./routes/perfil.js";
import rotasCadastros from "./routes/cadastros.js";
import rotasClientes from "./routes/clientes.js";
import rotasCompras from "./routes/compras.js";
import rotasStockInteligente from "./routes/stock-inteligente.js";
import rotasStockControl from "./routes/stock-control.js";
import rotasOperacoes from "./routes/operacoes.js";
import rotasVendas from "./routes/vendas.js";
import rotasOcorrencias from "./routes/ocorrencias.js";
import rotasRelatorios from "./routes/relatorios.js";
import rotasSync from "./routes/sync.js";
import rotasModulos from "./routes/modulos.js";
import rotasInteligencia from "./routes/inteligencia.js";
import rotasGlobal from "./routes/global.js";
import rotasIa from "./routes/ia.js";
import rotasPainel from "./routes/painel.js";
import rotasFiscal from "./routes/fiscal.js";
import rotasFacturas from "./routes/facturas.js";
import rotasAdminFsFacturacao from "./routes/adminFsFacturacao.js";
import rotasAdminFsMensagens from "./routes/adminFsMensagens.js";
import rotasMensagensFs from "./routes/mensagensFs.js";
import rotasAgt from "./routes/agt.js";
import rotasSaft from "./routes/saft.js";
import rotasIntegridade from "./routes/integridade.js";
import rotasMedicamentos from "./routes/medicamentos.js";
import rotasPrecificacao from "./routes/precificacao.js";
import rotasAdmin from "./routes/admin.js";
import rotasComercial from "./routes/comercial.js";
import rotasAjuda from "./routes/ajuda.js";
import rotasSuporte from "./routes/suporte.js";
import rotasAvaliacoes from "./routes/avaliacoes.js";
import rotasSubscricoes from "./routes/subscricoes.js";
import rotasWebhooks from "./routes/webhooks.js";
import { configurarProvedorEmailPorAmbiente } from "./services/email.js";

// .env local (git-ignored) quando existe; em producao valem as variaveis do ambiente.
try {
  process.loadEnvFile();
} catch {
  /* sem .env: usa apenas o ambiente */
}

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.join(aqui, "..");

export const app = express();
app.disable("x-powered-by");
app.set("trust proxy", true);

// CORS configuravel por ambiente. Em producao, apenas origens explicitamente
// autorizadas (por omissao o dominio publico da LUGAFARMA).
const origensCors = (process.env.CORS_ORIGINS ||
  (process.env.NODE_ENV === "production"
    ? "https://farmgest-2z8e1n.freebuff.site"
    : "http://localhost:3000,http://localhost:5173,http://127.0.0.1:3000,http://127.0.0.1:5173"))
  .split(",")
  .map((v) => v.trim())
  .filter(Boolean);

app.use((req, res, next) => {
  const origem = req.headers.origin;
  const autorizada = Boolean(origem && origensCors.includes(origem));
  if (autorizada) {
    res.setHeader("Access-Control-Allow-Origin", origem);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Filial-Id");
    res.setHeader("Access-Control-Max-Age", "86400");
  }
  if (req.method === "OPTIONS") {
    return res.sendStatus(autorizada ? 204 : 403);
  }
  next();
});

app.use(express.json({ limit: "1mb" }));

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Cache-Control", "no-store");
  next();
});

app.get("/api/saude", (_req, res) => {
  res.json({ ok: true, servico: "LUGAFARMA API", versao: "1.0.0", base_dados: path.basename(caminhoBaseDados) });
});

// Endpoint de saude para orquestradores (Railway, etc.). Nao expoe segredos.
app.get("/health", (_req, res) => {
  try {
    const r = dbAll("SELECT 1 AS ok");
    if (!r || r.length === 0) throw new Error("db");
    res.status(200).json({ status: "ok", servico: "LUGAFARMA API", base_dados: "ok" });
  } catch {
    res.status(503).json({ status: "erro", servico: "LUGAFARMA API", base_dados: "indisponivel" });
  }
});
app.get("/healthz", (_req, res) => res.redirect(307, "/health"));

/* Planos públicos (página inicial) — sem autenticação. */
app.get("/api/planos", (_req, res) => {
  try {
    const dados = dbAll(`SELECT id, codigo, nome, descricao, preco_centavos, preco_normal_centavos, preco_promocional_centavos, preco_anual_centavos, periodicidade, limites, funcionalidades, max_farmacias, max_utilizadores, armazenamento_mb, periodo_teste_dias, campanha_inicio, campanha_fim, elegibilidade, campanha_activa FROM planos_subscricao WHERE activo = 1 ORDER BY preco_promocional_centavos ASC`).map((p) => ({
      ...p,
      limites: p.limites ? JSON.parse(p.limites) : null,
      funcionalidades: p.funcionalidades ? JSON.parse(p.funcionalidades) : null,
    }));
    res.json({ dados });
  } catch (e) {
    res.status(500).json({ erro: "Erro ao carregar planos." });
  }
});

/* --------------------------- SEO: robots.txt e sitemap.xml --------------------------- */
app.get("/robots.txt", (req, res) => {
  const origem = `${req.protocol}://${req.get("host")}`;
  res.type("text/plain");
  res.send(
    "User-agent: *\n" +
    "Allow: /\n" +
    "Disallow: /app/\n" +
    "Disallow: /admin/\n" +
    "Disallow: /api/\n" +
    "Disallow: /entrar\n" +
    "Disallow: /recuperar\n" +
    "\n" +
    `Sitemap: ${origem}/sitemap.xml\n`,
  );
});

app.get("/sitemap.xml", (req, res) => {
  const origem = `${req.protocol}://${req.get("host")}`;
  const paginas = ["/", "/sobre", "/contactos", "/demonstracao", "/termos", "/privacidade"];
  const urls = paginas
    .map(
      (p) =>
        `  <url>\n    <loc>${origem}${p}</loc>\n    <changefreq>monthly</changefreq>\n    <priority>${p === "/" ? "1.0" : "0.6"}</priority>\n  </url>`,
    )
    .join("\n");
  res.type("application/xml");
  res.send(
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
  );
});

app.use("/api/auth", rotasAuth);
app.use("/api/auth", rotasPerfil);
app.use("/api/webhooks", rotasWebhooks);
app.use(
  "/api",
  (req, res, next) => {
    // Endpoint de limpeza de dados de teste: protegido por token proprio, sem JWT.
    if ((req.originalUrl || "").includes("limpeza/dados-teste")) return next();
    return autenticar(req, res, next);
  },
  // A sessão de plataforma só atravessa as rotas /api/admin. Sem esta barreira,
  // o wildcard de superadministrador poderia abrir rotas operacionais de farmácia.
  (req, _res, next) => {
    if (req.auth?.ambito === "plataforma" && !req.path.startsWith("/admin")) {
      return next(erro403("A sessão de plataforma só pode usar o portal FS TRADING."));
    }
    next();
  },
  verificarAcessoOperacional,
  rotasClientes,
  rotasCadastros,
  rotasPrecificacao,
  rotasCompras,
  rotasStockControl,
  rotasStockInteligente,
  rotasOperacoes,
  rotasOcorrencias,
  rotasVendas,
  rotasRelatorios,
  rotasSync,
  rotasPainel,
  rotasModulos,
  rotasFiscal,
  rotasFacturas,
  rotasAdminFsFacturacao,
  rotasAdminFsMensagens,
  rotasMensagensFs,
  rotasAgt,
  rotasSaft,
  rotasIntegridade,
  rotasMedicamentos,
  rotasAdmin,
  rotasComercial,
  rotasAjuda,
  rotasSuporte,
  rotasAvaliacoes,
  rotasSubscricoes,
  rotasInteligencia,
  rotasGlobal,
  rotasIa,
);

app.use("/api", (_req, res) => {
  res.status(404).json({ erro: "Rota de API nao encontrada." });
});

const pastaUploads = path.join(raiz, "data", "uploads");
if (fs.existsSync(pastaUploads)) {
  app.use("/uploads", express.static(pastaUploads, { maxAge: "7d" }));
}

const pastaDist = path.join(raiz, "dist");
if (fs.existsSync(pastaDist)) {
  app.use(express.static(pastaDist, { index: false, maxAge: "1h" }));
  app.get("*", (_req, res) => res.sendFile(path.join(pastaDist, "index.html")));
}

app.use((erro, req, res, _next) => {
  const status = erro instanceof ErroApi ? erro.status : 500;
  const codigo = erro instanceof ErroApi ? (erro.detalhes?.codigo ?? null) : null;
  // Registo técnico sem segredos, tokens ou palavras-passe.
  console.error("[LUGAFARMA API]", JSON.stringify({
    status,
    codigo,
    mensagem: erro?.message,
    metodo: req?.method,
    caminho: req?.originalUrl ?? req?.url,
  }));
  res.status(status).json({
    erro: status >= 500 ? "Erro interno do servidor." : erro.message,
    detalhes: erro instanceof ErroApi ? erro.detalhes : undefined,
  });
});

configurarProvedorEmailPorAmbiente();
const porta = Number(process.env.PORT ?? 3001);
if (process.argv[1] && process.argv[1].endsWith("index.js")) {
  app.listen(porta, "0.0.0.0", () => {
    console.log(`LUGAFARMA API a escutar em http://0.0.0.0:${porta}`);
    console.log(`Base de dados: ${caminhoBaseDados}`);
  });
}

/*
 * Libertação automática de reservas expiradas. A disponibilidade já ignora
 * reservas vencidas, mas o estado é regularizado para relatórios e auditoria.
 */
function libertarReservasExpiradas() {
  try {
    const agora = new Date().toISOString();
    dbRun(
      `UPDATE reservas_stock SET estado = 'expirada', actualizado_em = ?
        WHERE estado IN ('activa','confirmada') AND expira_em <= ?`,
      [agora, agora],
    );
  } catch (erro) {
    console.warn("[reservas] falha ao expirar:", erro?.message ?? erro);
  }
}
libertarReservasExpiradas();
setInterval(libertarReservasExpiradas, 5 * 60 * 1000).unref();

export default app;
