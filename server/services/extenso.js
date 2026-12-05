const UNIDADES = ["", "um", "dois", "tres", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "catorze", "quinze", "dezasseis", "dezassete", "dezoito", "dezanove"];
const DEZENAS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const CENTENAS = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];

function tresDigitos(n) {
  if (n === 0) return "";
  if (n === 100) return "cem";
  const c = Math.floor(n / 100);
  const r = n % 100;
  const partes = [];
  if (c > 0) partes.push(CENTENAS[c]);
  if (r > 0) {
    if (r < 20) partes.push(UNIDADES[r]);
    else {
      const d = Math.floor(r / 10);
      const u = r % 10;
      partes.push(u === 0 ? DEZENAS[d] : `${DEZENAS[d]} e ${UNIDADES[u]}`);
    }
  }
  return partes.join(" e ");
}

export function numeroPorExtenso(centavos) {
  const total = Math.round(Number(centavos ?? 0));
  const inteiros = Math.floor(total / 100);
  const frac = total % 100;
  if (inteiros === 0 && frac === 0) return "zero kwanzas";

  const grupos = [];
  let restante = inteiros;
  const milhoes = Math.floor(restante / 1000000);
  restante %= 1000000;
  const milhares = Math.floor(restante / 1000);
  restante %= 1000;
  const unidades = restante;

  const partes = [];
  if (milhoes > 0) {
    const t = tresDigitos(milhoes);
    partes.push(milhoes === 1 ? "um milhao" : `${t} milhoes`);
  }
  if (milhares > 0) {
    const t = tresDigitos(milhares);
    partes.push(milhares === 1 ? "mil" : `${t} mil`);
  }
  if (unidades > 0) partes.push(tresDigitos(unidades));

  let texto = partes.join(" ");
  if (partes.length > 1) {
    // junta o ultimo com "e" quando for pequeno
  }
  const moeda = inteiros === 1 ? "kwanza" : "kwanzas";
  const fracTexto = frac > 0
    ? `${UNIDADES[frac] || tresDigitos(frac)} ${frac === 1 ? "centimo" : "centimos"}`
    : "";
  const resultado = [`${texto} ${moeda}`, fracTexto].filter(Boolean).join(" e ");
  return resultado;
}