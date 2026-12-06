export type ModoArredondamento = "nenhum" | "cima" | "baixo" | "mais_proximo";

export interface ConfiguracaoPrecificacao {
  lucroPadraoPercentagem: number;
  arredondamentoCentavos: number;
  arredondamentoModo: ModoArredondamento;
  percentagensCategoria?: Record<string, number>;
}

/**
 * Cálculo de preço de venda por acréscimo sobre o custo (markup).
 *
 * Preço de venda = Preço de aquisição × (1 + Percentagem de lucro ÷ 100)
 *
 * A percentagem incide sobre o custo, nunca sobre o preço final. Esta é a
 * mesma fórmula aplicada no backend, em cêntimos, para não haver divergências.
 */
export function arredondarCentavos(
  centavos: number,
  incrementoCentavos: number,
  modo: ModoArredondamento,
): number {
  const valor = Math.round(Number.isFinite(centavos) ? centavos : 0);
  const incremento = Math.round(Number.isFinite(incrementoCentavos) ? incrementoCentavos : 0);
  if (incremento <= 0 || modo === "nenhum") return valor;
  const quociente = valor / incremento;
  const fator =
    modo === "cima"
      ? Math.ceil(quociente - 1e-9)
      : modo === "baixo"
        ? Math.floor(quociente + 1e-9)
        : Math.round(quociente);
  return Math.round(fator * incremento);
}

export function calcularPrecoVenda(
  precoCompraCentavos: number,
  percentagemLucro: number,
  configuracao: ConfiguracaoPrecificacao,
) {
  const precoCompra = Math.max(0, Math.round(Number.isFinite(precoCompraCentavos) ? precoCompraCentavos : 0));
  const percentagem = Math.max(0, Number.isFinite(percentagemLucro) ? percentagemLucro : 0);
  const bruto = Math.round(precoCompra * (1 + percentagem / 100));
  const precoVenda = Math.max(
    0,
    arredondarCentavos(bruto, configuracao.arredondamentoCentavos, configuracao.arredondamentoModo),
  );
  return {
    precoCompraCentavos: precoCompra,
    percentagemLucro: percentagem,
    precoVendaBrutoCentavos: bruto,
    precoVendaCentavos: precoVenda,
    lucroUnitarioCentavos: precoVenda - precoCompra,
  };
}

export function descreverArredondamento(configuracao: ConfiguracaoPrecificacao): string {
  if (!configuracao.arredondamentoCentavos) return "Sem arredondamento";
  const valor = configuracao.arredondamentoCentavos / 100;
  const rotulo =
    configuracao.arredondamentoModo === "baixo"
      ? "para baixo"
      : configuracao.arredondamentoModo === "mais_proximo"
        ? "ao mais próximo"
        : "para cima";
  return `Arredondado ${rotulo} de ${valor.toLocaleString("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Kz`;
}

export function percentagemSugerida(
  configuracao: ConfiguracaoPrecificacao,
  categoriaId: string,
): number {
  const daCategoria = categoriaId ? configuracao.percentagensCategoria?.[categoriaId] : undefined;
  if (typeof daCategoria === "number" && daCategoria > 0) return daCategoria;
  return configuracao.lucroPadraoPercentagem;
}
