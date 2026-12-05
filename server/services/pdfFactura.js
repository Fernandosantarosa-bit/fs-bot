const LARGURAS = {
  " ": 278, "!": 278, "\"": 355, "#": 556, "$": 556, "%": 889, "&": 667, "'": 191, "(": 333, ")": 333, "*": 389, "+": 584, ",": 278, "-": 333, ".": 278, "/": 278,
  "0": 556, "1": 556, "2": 556, "3": 556, "4": 556, "5": 556, "6": 556, "7": 556, "8": 556, "9": 556,
  ":": 278, ";": 278, "<": 584, "=": 584, ">": 584, "?": 556, "@": 1015,
  A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  "[": 278, "\\": 278, "]": 278, "^": 469, _: 556, "`": 333,
  a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833, n: 556, o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500,
  "{": 334, "|": 260, "}": 334, "~": 584,
};

function larguraCaracter(c) {
  if (LARGURAS[c] != null) return LARGURAS[c];
  // acentos portugueses: mesma largura da letra base
  const base = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return LARGURAS[base] ?? 556;
}

export function larguraTexto(texto, tamanho, negrito) {
  const f = negrito ? 1.03 : 1;
  let soma = 0;
  for (const c of String(texto ?? "")) soma += larguraCaracter(c);
  return (soma * tamanho * f) / 1000;
}

function escaparPdf(texto) {
  return String(texto ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

export function criarPdf({ titulo = "Documento", paginas }) {
  const objetos = [];
  const add = (num, conteudo) => objetos.push({ num, conteudo });

  add(1, "<< /Type /Catalog /Pages 2 0 R >>");
  const filhos = [];
  let next = 5;
  paginas.forEach(() => { filhos.push(next); next += 2; });
  add(2, `<< /Type /Pages /Kids [${filhos.map((n) => `${n} 0 R`).join(" ")}] /Count ${paginas.length} >>`);
  add(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  add(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");

  paginas.forEach((pagina, i) => {
    const numPagina = filhos[i];
    const numConteudo = numPagina + 1;
    const conteudo = Buffer.from(pagina.conteudo ?? "", "latin1");
    add(numPagina, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pagina.largura} ${pagina.altura}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${numConteudo} 0 R >>`);
    add(numConteudo, `<< /Length ${conteudo.length} >>\nstream\n${pagina.conteudo ?? ""}\nendstream`);
  });

  // Info
  const numInfo = next;
  add(numInfo, `<< /Title (${escaparPdf(titulo)}) /Producer (LUGAFARMA) >>`);

  // ordenar
  objetos.sort((a, b) => a.num - b.num);

  const cabecalho = Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "binary");
  const partes = [cabecalho];
  const offsets = [0]; // object 0
  let offset = cabecalho.length;

  const maxNum = Math.max(...objetos.map((o) => o.num));
  const porNum = new Map(objetos.map((o) => [o.num, o]));

  for (let n = 1; n <= maxNum; n++) {
    const obj = porNum.get(n);
    if (!obj) { offsets.push(0); continue; }
    offsets.push(offset);
    const corpo = typeof obj.conteudo === "string"
      ? Buffer.from(`${n} 0 obj\n${obj.conteudo}\nendobj\n`, "latin1")
      : obj.conteudo;
    partes.push(corpo);
    offset += corpo.length;
  }

  const xrefOffset = offset;
  let xref = `xref\n0 ${maxNum + 1}\n0000000000 65535 f \n`;
  for (let n = 1; n <= maxNum; n++) {
    const off = offsets[n] || 0;
    xref += `${String(off).padStart(10, "0")} 00000 n \n`;
  }
  const xrefBuf = Buffer.from(xref, "ascii");
  partes.push(xrefBuf);
  offset += xrefBuf.length;

  const trailer = `trailer\n<< /Size ${maxNum + 1} /Root 1 0 R /Info ${numInfo} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  partes.push(Buffer.from(trailer, "ascii"));

  return Buffer.concat(partes);
}

export class PaginaPdf {
  constructor(largura, altura) {
    this.largura = largura;
    this.altura = altura;
    this.linhas = [];
  }
  _y(y) { return this.altura - y; }
  texto(x, y, texto, opts = {}) {
    const size = opts.size ?? 10;
    const font = opts.negrito ? "F2" : "F1";
    const cor = opts.cor ?? "0 0 0";
    this.linhas.push(`BT /${font} ${size} Tf ${cor} rg 1 0 0 1 ${x} ${this._y(y)} Tm (${escaparPdf(texto)}) Tj ET`);
  }
  textoDireita(x, y, texto, opts = {}) {
    const w = larguraTexto(texto, opts.size ?? 10, opts.negrito);
    this.texto(x - w, y, texto, opts);
  }
  linha(x1, y1, x2, y2, opts = {}) {
    const lw = opts.largura ?? 0.5;
    this.linhas.push(`${lw} w ${x1} ${this._y(y1)} m ${x2} ${this._y(y2)} l S`);
  }
  rect(x, y, w, h, opts = {}) {
    const fill = opts.preenchimento ? `${opts.preenchimento} rg` : null;
    this.linhas.push(`q ${opts.largura ?? 0.5} w ${x} ${this._y(y + h)} ${w} ${h} re ${fill ? fill + " f" : "S"} Q`);
  }
  textoQuebrado(x, y, texto, larguraMax, opts = {}) {
    const size = opts.size ?? 10;
    const palavras = String(texto ?? "").split(/\s+/);
    const linhas = [];
    let actual = "";
    for (const p of palavras) {
      const teste = actual ? `${actual} ${p}` : p;
      if (larguraTexto(teste, size, opts.negrito) <= larguraMax || !actual) {
        actual = teste;
      } else {
        linhas.push(actual);
        actual = p;
      }
    }
    if (actual) linhas.push(actual);
    const lh = opts.alturaLinha ?? size * 1.3;
    linhas.forEach((l, i) => this.texto(x, y + i * lh, l, opts));
    return linhas.length * lh;
  }
  conteudo() { return this.linhas.join("\n"); }
}

export function novaPagina(largura, altura) { return new PaginaPdf(largura, altura); }
