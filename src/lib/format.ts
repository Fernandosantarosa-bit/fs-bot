const moeda = new Intl.NumberFormat("pt-AO", {
  style: "currency",
  currency: "AOA",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const dataHora = new Intl.DateTimeFormat("pt-AO", {
  timeZone: "Africa/Luanda", day: "2-digit", month: "2-digit", year: "numeric",
  hour: "2-digit", minute: "2-digit",
});

const dataCurta = new Intl.DateTimeFormat("pt-AO", {
  timeZone: "Africa/Luanda", day: "2-digit", month: "2-digit", year: "numeric",
});

export const kz = (centavos: number | null | undefined) => moeda.format((centavos ?? 0) / 100);
export const kzInput = (centavos: number | null | undefined) => ((centavos ?? 0) / 100).toFixed(2);
export const paraCentavos = (valor: string | number) => Math.round(Number(String(valor).replace(",", ".")) * 100) || 0;

export function dataHoraAO(iso: string | null | undefined) {
  if (!iso) return "—";
  const data = new Date(iso);
  return Number.isNaN(data.getTime()) ? "—" : dataHora.format(data);
}

export function dataAO(iso: string | null | undefined) {
  if (!iso) return "—";
  const data = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return Number.isNaN(data.getTime()) ? "—" : dataCurta.format(data);
}

export function hojeAo() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Luanda", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}

export function diasAte(validade: string) {
  const alvo = new Date(`${validade.slice(0, 10)}T00:00:00Z`).getTime();
  const hoje = new Date(`${hojeAo()}T00:00:00Z`).getTime();
  return Math.round((alvo - hoje) / 86400000);
}

export const capitalizar = (texto: string) => texto.charAt(0).toUpperCase() + texto.slice(1);

export const ETIQUETAS_PAPEL: Record<string, string> = {
  superadministrador: "Superadministrador",
  proprietario: "Proprietário",
  gerente: "Gerente",
  farmaceutico: "Farmacêutico",
  responsavel_stock: "Responsável de stock",
  responsavel_armazem: "Responsável de armazém",
  operador_stock: "Operador de stock",
  operador_caixa: "Operador de caixa",
  contabilista: "Contabilista",
};

export const ETIQUETAS_METODO: Record<string, string> = {
  dinheiro: "Dinheiro",
  multicaixa: "Multicaixa",
  multicaixa_express: "Multicaixa Express",
  transferencia: "Transferência",
  tpa: "TPA",
  cartao: "Cartão",
  credito: "Crédito / conta corrente",
  outro: "Outro",
};
