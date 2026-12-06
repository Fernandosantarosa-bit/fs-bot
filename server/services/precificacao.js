import { get } from "../db.js";
import { erro400, erro403 } from "../erros.js";

/**
 * Precificação por acréscimo sobre o custo (markup).
 *
 * Preço de venda = Preço de aquisição x (1 + Percentagem de lucro / 100)
 *
 * É deliberadamente diferente de margem sobre o preço final: a percentagem
 * incide sempre sobre o custo de aquisição, nunca sobre o preço de venda.
 */
export const MODOS_ARREDONDAMENTO = ["nenhum", "cima", "baixo", "mais_proximo"];
export const PERCENTAGEM_LUCRO_MAXIMA = 1000;
export const PERMISSAO_AJUSTE_MANUAL = "medicamentos:precos:manual";

const numero = (valor) => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};

export function normalizarModoArredondamento(valor) {
  return MODOS_ARREDONDAMENTO.includes(valor) ? valor : "nenhum";
}

export function configuracaoPadrao() {
  return { lucroPadraoPercentagem: 0, arredondamentoCentavos: 0, arredondamentoModo: "nenhum" };
}

/** Lê a configuração de precificação da empresa (isolada por empresa_id). */
export function obterConfiguracao(empresaId) {
  const linha = get(
    `SELECT lucro_padrao_percentagem, arredondamento_preco_centavos, arredondamento_modo
       FROM empresas WHERE id = ?`,
    [empresaId],
  );
  if (!linha) return configuracaoPadrao();
  return {
    lucroPadraoPercentagem: numero(linha.lucro_padrao_percentagem),
    arredondamentoCentavos: Math.max(0, Math.round(numero(linha.arredondamento_preco_centavos))),
    arredondamentoModo: normalizarModoArredondamento(linha.arredondamento_modo),
  };
}

/** Valida a percentagem de lucro. Devolve null quando não foi indicada. */
export function validarPercentagemLucro(valor, campo = "percentagemLucro") {
  if (valor === undefined || valor === null || String(valor).trim() === "") return null;
  const n = Number(String(valor).replace(",", "."));
  if (!Number.isFinite(n)) throw erro400(`O campo "${campo}" deve ser numérico.`);
  if (n < 0) throw erro400(`O campo "${campo}" não pode ser negativo.`);
  if (n > PERCENTAGEM_LUCRO_MAXIMA) {
    throw erro400(`O campo "${campo}" não pode exceder ${PERCENTAGEM_LUCRO_MAXIMA}%.`);
  }
  return n;
}

/** Arredonda um valor em cêntimos para o múltiplo configurado (em cêntimos). */
export function arredondarCentavos(centavos, incrementoCentavos, modo) {
  const valor = Math.round(numero(centavos));
  const incremento = Math.round(numero(incrementoCentavos));
  const modoEfetivo = normalizarModoArredondamento(modo);
  if (incremento <= 0 || modoEfetivo === "nenhum") return valor;
  const quociente = valor / incremento;
  const fator =
    modoEfetivo === "cima"
      ? Math.ceil(quociente - 1e-9)
      : modoEfetivo === "baixo"
        ? Math.floor(quociente + 1e-9)
        : Math.round(quociente);
  return Math.round(fator * incremento);
}

/**
 * Calcula o preço de venda a partir do custo e da percentagem de acréscimo.
 * Tudo em cêntimos para nunca guardar preços com casas decimais soltas.
 */
export function calcularPrecoVenda(precoCompraCentavos, percentagemLucro, configuracao = configuracaoPadrao()) {
  const precoCompra = Math.max(0, Math.round(numero(precoCompraCentavos)));
  const percentagem = Math.max(0, numero(percentagemLucro));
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

/** Percentagem aplicável por omissão: categoria, depois empresa. */
export function percentagemPorOmissao(empresaId, categoriaId, configuracao = obterConfiguracao(empresaId)) {
  if (categoriaId) {
    const categoria = get(
      `SELECT margem_percentagem FROM categorias WHERE id = ? AND empresa_id = ?`,
      [categoriaId, empresaId],
    );
    if (categoria && numero(categoria.margem_percentagem) > 0) {
      return { percentagem: numero(categoria.margem_percentagem), origem: "categoria" };
    }
  }
  return { percentagem: configuracao.lucroPadraoPercentagem, origem: "empresa" };
}

function margemRealizada(precoCompra, precoVenda) {
  if (!precoCompra || precoCompra <= 0) return 0;
  return Math.round(((precoVenda - precoCompra) / precoCompra) * 10000) / 100;
}

/**
 * Diagnóstico do preço de venda face ao custo actual do produto.
 *
 * Usado quando uma compra altera o custo: nunca mexemos no preço de venda,
 * mas expomos a divergência para que o responsável decida.
 */
export function analisarPrecoVenda(medicamento, configuracao = configuracaoPadrao()) {
  const precoCompra = Math.max(0, Math.round(numero(medicamento?.preco_compra_centavos)));
  const precoVenda = Math.max(0, Math.round(numero(medicamento?.preco_venda_centavos)));
  const percentagemGuardada = medicamento?.percentagem_lucro;
  const percentagem =
    percentagemGuardada !== null && percentagemGuardada !== undefined
      ? Math.max(0, numero(percentagemGuardada))
      : precoCompra > 0
        ? Math.max(0, Math.round((precoVenda / precoCompra - 1) * 10000) / 100)
        : 0;
  const calculado = calcularPrecoVenda(precoCompra, percentagem, configuracao);
  const ajusteManual = Number(medicamento?.preco_ajustado_manualmente) === 1;
  return {
    precoCompraCentavos: precoCompra,
    precoVendaCentavos: precoVenda,
    percentagemLucro: percentagem,
    margemPercentagem: margemRealizada(precoCompra, precoVenda),
    lucroUnitarioCentavos: precoVenda - precoCompra,
    precoVendaSugeridoCentavos: calculado.precoVendaCentavos,
    ajusteManual,
    /* Preço explícito (não manual) que já não corresponde à percentagem guardada. */
    precoDesactualizado: !ajusteManual && precoCompra > 0 && calculado.precoVendaCentavos !== precoVenda,
    vendeAbaixoDoCusto: precoCompra > 0 && precoVenda < precoCompra,
  };
}

function temPermissaoAjusteManual(permissoes = []) {
  return permissoes.includes("*") || permissoes.includes(PERMISSAO_AJUSTE_MANUAL);
}

/**
 * Aplica a precificação a um conjunto de colunas de `medicamentos` antes de
 * gravar. Muta `valores` e volta a informação usada no histórico.
 *
 * Regras:
 * - custo e/ou percentagem alterados recalculam sempre o preço de venda;
 * - um preço de venda diferente do calculado é um ajuste manual e exige a
 *   permissão `medicamentos:precos:manual`;
 * - preço de venda negativo, ou zero com custo positivo, nunca é guardado.
 */
export function aplicarPrecificacao({
  empresaId,
  permissoes = [],
  valores,
  existente = null,
  ajusteManualPedido = false,
  vendaFornecida,
}) {
  const configuracao = obterConfiguracao(empresaId);
  const chaves = (chave) => Object.prototype.hasOwnProperty.call(valores, chave);
  const temCusto = chaves("preco_compra_centavos");
  const temPercentagem = chaves("percentagem_lucro");
  const temPrecoFornecido =
    vendaFornecida !== undefined && vendaFornecida !== null && String(vendaFornecida).trim() !== "";

  if (!temCusto && !temPercentagem && !temPrecoFornecido && !ajusteManualPedido && existente) {
    return { alterouPreco: false };
  }

  const precoCompra = Math.max(
    0,
    Math.round(numero(temCusto ? valores.preco_compra_centavos : existente?.preco_compra_centavos)),
  );

  const percentagemInformada = temPercentagem ? validarPercentagemLucro(valores.percentagem_lucro) : null;
  let base;
  if (percentagemInformada !== null) {
    base = { percentagem: percentagemInformada, origem: "medicamento" };
  } else if (!temPercentagem && existente && existente.percentagem_lucro !== null && existente.percentagem_lucro !== undefined) {
    base = { percentagem: numero(existente.percentagem_lucro), origem: "medicamento" };
  } else {
    const categoriaId = chaves("categoria_id") ? valores.categoria_id : existente?.categoria_id;
    base = percentagemPorOmissao(empresaId, categoriaId ?? null, configuracao);
  }

  const calculado = calcularPrecoVenda(precoCompra, base.percentagem, configuracao);
  const precoFornecido = temPrecoFornecido ? Math.round(numero(vendaFornecida)) : null;
  const divergente = temPrecoFornecido && precoFornecido !== calculado.precoVendaCentavos;
  const ajusteManual = Boolean(ajusteManualPedido || divergente);

  let precoVenda;
  if (ajusteManual) {
    if (!temPermissaoAjusteManual(permissoes)) {
      throw erro403(
        `O seu perfil não tem a permissão "${PERMISSAO_AJUSTE_MANUAL}" para ajustar manualmente o preço de venda.`,
        { codigo: "AJUSTE_MANUAL_SEM_PERMISSAO" },
      );
    }
    if (!temPrecoFornecido) {
      throw erro400("Indique o preço de venda para o ajuste manual.");
    }
    if (precoFornecido < 0) throw erro400("O preço de venda não pode ser negativo.");
    if (precoCompra > 0 && precoFornecido <= 0) {
      throw erro400("O preço de venda tem de ser superior a zero quando o custo é positivo.");
    }
    precoVenda = precoFornecido;
  } else {
    precoVenda = calculado.precoVendaCentavos;
    if (precoCompra > 0 && precoVenda <= 0) {
      throw erro400("O preço de venda calculado é inválido. Reveja o custo e a percentagem de lucro.");
    }
  }

  valores.preco_compra_centavos = precoCompra;
  valores.preco_venda_centavos = precoVenda;
  valores.percentagem_lucro = base.percentagem;
  valores.preco_ajustado_manualmente = ajusteManual ? 1 : 0;
  valores.margem_percentagem = margemRealizada(precoCompra, precoVenda);

  return {
    alterouPreco: true,
    ajusteManual,
    percentagemLucro: base.percentagem,
    origemPercentagem: base.percentagem === percentagemInformada ? "medicamento" : base.origem,
    precoCompraCentavos: precoCompra,
    precoVendaCentavos: precoVenda,
    lucroUnitarioCentavos: precoVenda - precoCompra,
    precoVendaCalculadoCentavos: calculado.precoVendaCentavos,
  };
}
