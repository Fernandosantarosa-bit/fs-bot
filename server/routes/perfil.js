import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Router } from "express";
import { all, get, run } from "../db.js";
import { autenticar } from "../auth.js";
import { assegurar, email, erro400, erro404, texto } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import { enviarEmail } from "../services/email.js";
import { S3Client, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";

const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.join(aqui, "..", "..");
const pastaUploads = path.join(raiz, "data", "uploads", "avatars");

function garantirPasta() {
  fs.mkdirSync(pastaUploads, { recursive: true });
}

// Armazenamento de fotografias: R2 (producao) com fallback local (desenvolvimento).
const r2Configurado = Boolean(
  process.env.R2_ACCOUNT_ID &&
  process.env.R2_ACCESS_KEY_ID &&
  process.env.R2_SECRET_ACCESS_KEY &&
  process.env.R2_BUCKET_NAME &&
  process.env.R2_PUBLIC_URL,
);

let r2Cliente = null;
if (r2Configurado) {
  r2Cliente = new S3Client({
    region: "auto",
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    },
  });
}

function r2ChaveDeUrl(url) {
  try {
    const u = new URL(url);
    // A chave e o caminho sem a barra inicial.
    return u.pathname.replace(/^\//, "");
  } catch {
    return null;
  }
}

async function guardarFotoR2(buffer, mime, ext, utilizadorId) {
  const nomeFicheiro = `${utilizadorId}-${Date.now()}.${ext}`;
  const chave = `avatars/${nomeFicheiro}`;
  await r2Cliente.send(
    new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: chave,
      Body: buffer,
      ContentType: mime,
      CacheControl: "public, max-age=31536000, immutable",
    }),
  );
  const base = process.env.R2_PUBLIC_URL.replace(/\/$/, "");
  return `${base}/${chave}`;
}

async function apagarFotoR2(url) {
  const chave = r2ChaveDeUrl(url);
  if (!chave) return;
  try {
    await r2Cliente.send(
      new DeleteObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: chave }),
    );
  } catch {
    /* ignorar */
  }
}

const router = Router();

function perfilDoUtilizador(req) {
  const u = get(
    `SELECT id, nome, email, telefone, avatar_url, nome_apresentacao, departamento, idioma,
            email_pendente, ultimo_acesso_em, criado_em, sessoes_revogadas_em
       FROM utilizadores WHERE id = ?`,
    [req.auth.utilizador.id],
  );
  if (!u) throw erro404("Utilizador não encontrado.");
  const membro = req.auth.membro;
  const empresa = get(`SELECT id, nome, tipo FROM empresas WHERE id = ?`, [req.auth.empresaId]);
  const filial = req.auth.filialId
    ? get(`SELECT id, nome, codigo FROM filiais WHERE id = ?`, [req.auth.filialId])
    : null;
  return {
    id: u.id,
    nome: u.nome,
    nome_apresentacao: u.nome_apresentacao,
    email: u.email,
    email_pendente: u.email_pendente,
    telefone: u.telefone,
    avatar_url: u.avatar_url,
    departamento: u.departamento,
    idioma: u.idioma,
    cargo: req.auth.papel,
    empresa: empresa ? { id: empresa.id, nome: empresa.nome, tipo: empresa.tipo } : null,
    filial: filial ? { id: filial.id, nome: filial.nome, codigo: filial.codigo } : null,
    ultimo_acesso_em: u.ultimo_acesso_em,
    criado_em: u.criado_em,
    ambito: req.auth.ambito,
  };
}

router.get("/perfil", autenticar, assegurar((req, res) => {
  res.json({ dados: perfilDoUtilizador(req) });
}));

router.put("/perfil", autenticar, assegurar((req, res) => {
  const nome = texto(req.body?.nome, "nome", { obrigatorio: true, max: 120 });
  const nomeApresentacao = req.body?.nome_apresentacao == null
    ? null
    : texto(req.body.nome_apresentacao, "nome_apresentacao", { obrigatorio: false, max: 80 });
  const telefone = req.body?.telefone == null || String(req.body.telefone).trim() === ""
    ? null
    : texto(req.body.telefone, "telefone", { obrigatorio: false, max: 40 });
  const departamento = req.body?.departamento == null || String(req.body.departamento).trim() === ""
    ? null
    : texto(req.body.departamento, "departamento", { obrigatorio: false, max: 80 });
  const idioma = req.body?.idioma == null || String(req.body.idioma).trim() === ""
    ? null
    : texto(req.body.idioma, "idioma", { obrigatorio: false, max: 10 });

  run(
    `UPDATE utilizadores SET nome = ?, nome_apresentacao = ?, telefone = ?, departamento = ?, idioma = ?
      WHERE id = ?`,
    [nome, nomeApresentacao, telefone, departamento, idioma, req.auth.utilizador.id],
  );
  auditar(req, {
    acao: "actualizar_perfil",
    entidade: "utilizador",
    entidadeId: req.auth.utilizador.id,
    detalhes: { campos: ["nome", "nome_apresentacao", "telefone", "departamento", "idioma"] },
  });
  res.json({ dados: perfilDoUtilizador(req) });
}));

const MIME_PERMITIDOS = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
]);

router.post("/perfil/foto", autenticar, assegurar(async (req, res) => {
  const dataUrl = String(req.body?.dataUrl ?? "");
  const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) throw erro400("Formato de imagem inválido. Use JPG, PNG ou WebP.");
  const mime = m[1];
  const ext = MIME_PERMITIDOS.get(mime);
  const base64 = m[2];
  let buffer;
  try {
    buffer = Buffer.from(base64, "base64");
  } catch {
    throw erro400("Dados de imagem inválidos.");
  }
  if (!buffer || buffer.length === 0) throw erro400("Imagem vazia.");
  if (buffer.length > 2 * 1024 * 1024) throw erro400("A imagem não pode exceder 2 MB.");

  // Validar tipo real (magic bytes).
  const ehJpeg = buffer[0] === 0xff && buffer[1] === 0xd8;
  const ehPng = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const ehWebp = buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46;
  if (mime === "image/jpeg" && !ehJpeg) throw erro400("O ficheiro não é um JPEG válido.");
  if (mime === "image/png" && !ehPng) throw erro400("O ficheiro não é um PNG válido.");
  if (mime === "image/webp" && !ehWebp) throw erro400("O ficheiro não é um WebP válido.");

  // Remover foto anterior.
  const anterior = get(`SELECT avatar_url FROM utilizadores WHERE id = ?`, [req.auth.utilizador.id]);
  if (anterior?.avatar_url) {
    if (anterior.avatar_url.startsWith("/uploads/avatars/")) {
      const antigo = path.join(raiz, "data", anterior.avatar_url.replace(/^\//, ""));
      try { fs.unlinkSync(antigo); } catch { /* ignorar */ }
    } else if (r2Configurado && /^https?:\/\//.test(anterior.avatar_url)) {
      await apagarFotoR2(anterior.avatar_url);
    }
  }

  let url;
  if (r2Configurado) {
    url = await guardarFotoR2(buffer, mime, ext, req.auth.utilizador.id);
  } else {
    garantirPasta();
    const nomeFicheiro = `${req.auth.utilizador.id}-${Date.now()}.${ext}`;
    const caminho = path.join(pastaUploads, nomeFicheiro);
    fs.writeFileSync(caminho, buffer);
    url = `/uploads/avatars/${nomeFicheiro}`;
  }

  run(`UPDATE utilizadores SET avatar_url = ? WHERE id = ?`, [url, req.auth.utilizador.id]);
  auditar(req, {
    acao: "actualizar_foto_perfil",
    entidade: "utilizador",
    entidadeId: req.auth.utilizador.id,
    detalhes: { mime, tamanho: buffer.length },
  });
  res.json({ dados: { avatar_url: url } });
}));

router.delete("/perfil/foto", autenticar, assegurar(async (req, res) => {
  const anterior = get(`SELECT avatar_url FROM utilizadores WHERE id = ?`, [req.auth.utilizador.id]);
  if (anterior?.avatar_url) {
    if (anterior.avatar_url.startsWith("/uploads/avatars/")) {
      const antigo = path.join(raiz, "data", anterior.avatar_url.replace(/^\//, ""));
      try { fs.unlinkSync(antigo); } catch { /* ignorar */ }
    } else if (r2Configurado && /^https?:\/\//.test(anterior.avatar_url)) {
      await apagarFotoR2(anterior.avatar_url);
    }
  }
  run(`UPDATE utilizadores SET avatar_url = NULL WHERE id = ?`, [req.auth.utilizador.id]);
  auditar(req, {
    acao: "remover_foto_perfil",
    entidade: "utilizador",
    entidadeId: req.auth.utilizador.id,
  });
  res.json({ dados: { avatar_url: null } });
}));

router.post("/perfil/email/solicitar", autenticar, assegurar(async (req, res) => {
  const novoEmail = email(req.body?.novoEmail, "novoEmail", { obrigatorio: true });
  const utilizadorId = req.auth.utilizador.id;
  const actual = get(`SELECT email FROM utilizadores WHERE id = ?`, [utilizadorId]);
  if (actual?.email === novoEmail) throw erro400("O novo e-mail é igual ao actual.");
  const existe = get(`SELECT id FROM utilizadores WHERE email = ? AND id <> ?`, [novoEmail, utilizadorId]);
  if (existe) throw erro400("Este e-mail já está associado a outra conta.");
  const token = crypto.randomBytes(32).toString("hex");
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  const expira = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  run(
    `UPDATE utilizadores SET email_pendente = ?, token_email_pendente_hash = ?, token_email_pendente_expira_em = ?
      WHERE id = ?`,
    [novoEmail, hash, expira, utilizadorId],
  );
  const origem = process.env.APP_ORIGIN || process.env.PUBLIC_APP_URL || "";
  const link = `${origem}/confirmar-email?token=${token}&tipo=perfil`;
  const resultado = await enviarEmail({
    para: novoEmail,
    assunto: "Confirmação de alteração de e-mail — LUGAFARMA",
    texto: `Para confirmar a alteração do seu e-mail, abra o seguinte link: ${link}\n\nO link expira em 24 horas.`,
    html: `<p>Para confirmar a alteração do seu e-mail, <a href="${link}">clique aqui</a>.</p><p>O link expira em 24 horas.</p>`,
  });
  auditar(req, {
    acao: "solicitar_alteracao_email",
    entidade: "utilizador",
    entidadeId: utilizadorId,
    detalhes: { novoEmail, enviado: resultado.enviado },
  });
  res.json({
    dados: {
      email_pendente: novoEmail,
      email_enviado: resultado.enviado,
      motivo: resultado.enviado ? null : resultado.motivo,
    },
  });
}));

router.post("/perfil/email/confirmar", autenticar, assegurar((req, res) => {
  const token = texto(req.body?.token, "token", { obrigatorio: true, max: 200 });
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  const u = get(
    `SELECT id, email_pendente, token_email_pendente_hash, token_email_pendente_expira_em
       FROM utilizadores WHERE id = ?`,
    [req.auth.utilizador.id],
  );
  if (!u?.email_pendente || !u.token_email_pendente_hash) throw erro400("Não existe pedido de alteração de e-mail pendente.");
  if (u.token_email_pendente_hash !== hash) throw erro400("Token inválido.");
  if (u.token_email_pendente_expira_em && new Date(u.token_email_pendente_expira_em) < new Date()) throw erro400("Token expirado.");
  const existe = get(`SELECT id FROM utilizadores WHERE email = ? AND id <> ?`, [u.email_pendente, req.auth.utilizador.id]);
  if (existe) throw erro400("Este e-mail já está associado a outra conta.");
  run(
    `UPDATE utilizadores SET email = ?, email_pendente = NULL, token_email_pendente_hash = NULL, token_email_pendente_expira_em = NULL
      WHERE id = ?`,
    [u.email_pendente, req.auth.utilizador.id],
  );
  auditar(req, {
    acao: "confirmar_alteracao_email",
    entidade: "utilizador",
    entidadeId: req.auth.utilizador.id,
  });
  res.json({ dados: perfilDoUtilizador(req) });
}));

export default router;