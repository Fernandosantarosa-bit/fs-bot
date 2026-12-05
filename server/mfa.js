import crypto from "node:crypto";

const ALFABETO = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const JANELA = 1;
const PERIODO = 30;

function base32Encode(buffer) {
  let bits = "";
  for (const byte of buffer) bits += byte.toString(2).padStart(8, "0");
  let saida = "";
  for (let i = 0; i < bits.length; i += 5) {
    const bloco = bits.slice(i, i + 5).padEnd(5, "0");
    saida += ALFABETO[Number.parseInt(bloco, 2)];
  }
  return saida;
}

function base32Decode(texto) {
  const limpo = String(texto || "").toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = "";
  for (const letra of limpo) {
    const valor = ALFABETO.indexOf(letra);
    if (valor < 0) continue;
    bits += valor.toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(Number.parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

export function gerarSegredoTotp(bytes = 20) {
  return base32Encode(crypto.randomBytes(bytes));
}

function codigoParaContador(segredo, contador) {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(contador));
  const hmac = crypto.createHmac("sha1", base32Decode(segredo)).update(buffer).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const numero = ((hmac[offset] & 0x7f) << 24)
    | ((hmac[offset + 1] & 0xff) << 16)
    | ((hmac[offset + 2] & 0xff) << 8)
    | (hmac[offset + 3] & 0xff);
  return String(numero % 1_000_000).padStart(6, "0");
}

export function codigoTotp(segredo, timestamp = Date.now()) {
  return codigoParaContador(segredo, Math.floor(timestamp / 1000 / PERIODO));
}

export function verificarCodigoTotp(segredo, codigo, timestamp = Date.now()) {
  if (!segredo || !/^\d{6}$/.test(String(codigo || ""))) return false;
  const contador = Math.floor(timestamp / 1000 / PERIODO);
  for (let desvio = -JANELA; desvio <= JANELA; desvio += 1) {
    const esperado = codigoParaContador(segredo, contador + desvio);
    const a = Buffer.from(String(codigo));
    const b = Buffer.from(esperado);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) return true;
  }
  return false;
}

export function urlOtpAuth({ segredo, email, emissor = "LUGAFARMA FS TRADING" }) {
  const etiqueta = encodeURIComponent(`${emissor}:${email}`);
  const parametros = new URLSearchParams({
    secret: segredo,
    issuer: emissor,
    algorithm: "SHA1",
    digits: "6",
    period: String(PERIODO),
  });
  return `otpauth://totp/${etiqueta}?${parametros.toString()}`;
}

function chaveCifra() {
  return crypto
    .createHash("sha256")
    .update(process.env.FARMGEST_MFA_KEY || process.env.FARMGEST_JWT_SECRET || "farmgest-mfa-local")
    .digest();
}

/** Guarda o segredo MFA cifrado em AES-256-GCM; nunca em texto simples na base. */
export function cifrarSegredo(segredo) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", chaveCifra(), iv);
  const dados = Buffer.concat([cipher.update(String(segredo), "utf8"), cipher.final()]);
  return `${iv.toString("hex")}.${cipher.getAuthTag().toString("hex")}.${dados.toString("hex")}`;
}

export function decifrarSegredo(valor) {
  try {
    const [ivHex, tagHex, dadosHex] = String(valor || "").split(".");
    if (!ivHex || !tagHex || !dadosHex) return null;
    const decipher = crypto.createDecipheriv("aes-256-gcm", chaveCifra(), Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    return Buffer.concat([decipher.update(Buffer.from(dadosHex, "hex")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
