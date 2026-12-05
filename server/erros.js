export class ErroApi extends Error {
  constructor(status, mensagem, detalhes = null) {
    super(mensagem);
    this.status = status;
    this.detalhes = detalhes;
  }
}

export const erro400 = (m, d) => new ErroApi(400, m, d);
export const erro401 = (m = "Sessao invalida ou expirada.", d = null) => new ErroApi(401, m, d);
export const erro403 = (m = "Nao tem permissao para esta operacao.", d = null) => new ErroApi(403, m, d);
export const erro404 = (m = "Registo nao encontrado.") => new ErroApi(404, m);
export const erro409 = (m, d) => new ErroApi(409, m, d);

/** Envolve handlers async para capturar erros. */
export const assegurar = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

export function texto(valor, campo, { obrigatorio = false, max = 250 } = {}) {
  if (valor === undefined || valor === null) {
    if (obrigatorio) throw erro400(`O campo "${campo}" e obrigatorio.`);
    return null;
  }
  const limpo = String(valor).trim();
  if (!limpo) {
    if (obrigatorio) throw erro400(`O campo "${campo}" e obrigatorio.`);
    return null;
  }
  if (limpo.length > max) throw erro400(`O campo "${campo}" excede ${max} caracteres.`);
  return limpo;
}

export function inteiro(valor, campo, { minimo = 0, obrigatorio = false } = {}) {
  if (valor === undefined || valor === null || valor === "") {
    if (obrigatorio) throw erro400(`O campo "${campo}" e obrigatorio.`);
    return null;
  }
  const n = Number(valor);
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    throw erro400(`O campo "${campo}" deve ser um numero inteiro.`);
  }
  if (n < minimo) throw erro400(`O campo "${campo}" deve ser maior ou igual a ${minimo}.`);
  return n;
}

export function decimal(valor, campo, { minimo = 0, maximo = 100, obrigatorio = false } = {}) {
  if (valor === undefined || valor === null || valor === "") {
    if (obrigatorio) throw erro400(`O campo "${campo}" e obrigatorio.`);
    return null;
  }
  const n = Number(valor);
  if (!Number.isFinite(n)) throw erro400(`O campo "${campo}" deve ser numerico.`);
  if (n < minimo || n > maximo) {
    throw erro400(`O campo "${campo}" deve estar entre ${minimo} e ${maximo}.`);
  }
  return n;
}

export function dataISO(valor, campo, { obrigatorio = false } = {}) {
  if (!valor) {
    if (obrigatorio) throw erro400(`O campo "${campo}" e obrigatorio.`);
    return null;
  }
  const texto2 = String(valor).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto2)) {
    throw erro400(`O campo "${campo}" deve estar no formato AAAA-MM-DD.`);
  }
  const d = new Date(`${texto2}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) throw erro400(`Data invalida em "${campo}".`);
  return texto2;
}

export function email(valor, campo = "email", { obrigatorio = false } = {}) {
  const t = texto(valor, campo, { obrigatorio, max: 180 });
  if (!t) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(t)) throw erro400(`O campo "${campo}" deve ser um email valido.`);
  return t.toLowerCase();
}
