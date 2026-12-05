import crypto from "node:crypto";
import { all, get, run, novoId, transacao, agoraISO } from "../db.js";
import { erro400, erro404 } from "../erros.js";

/**
 * Tipos de documento previstos no Regime Juridico das Facturas e Documentos
 * Equivalentes (Decreto Presidencial n.o 71/25). O codigo e o prefixo servem
 * apenas para numeracao interna; nenhum dado de certificacao e inferido.
 */
export const TIPOS_DOCUMENTO = {
  factura: { codigo: "FT", nome: "Factura" },
  factura_recibo: { codigo: "FR", nome: "Factura-recibo" },
  factura_adiantamento: { codigo: "FA", nome: "Factura de adiantamento" },
  recibo: { codigo: "RC", nome: "Recibo" },
  nota_credito: { codigo: "NC", nome: "Nota de credito" },
  nota_debito: { codigo: "ND", nome: "Nota de debito" },
  outro: { codigo: "OU", nome: "Outro documento equivalente" },
};

export const ESTADOS_DOCUMENTO = [
  "rascunho", "emitido", "pendente_comunicacao", "em_validacao", "validado", "rejeitado", "corrigido",
];

export const ESTADOS_CONTRIBUINTE = [
  "nao_submetido", "em_preparacao", "submetido", "validado", "rejeitado",
];

const TRANSICOES = {
  rascunho: ["emitido"],
  emitido: ["pendente_comunicacao", "corrigido"],
  pendente_comunicacao: ["em_validacao", "corrigido"],
  em_validacao: ["validado", "rejeitado", "corrigido"],
  rejeitado: ["em_validacao", "corrigido"],
  validado: ["corrigido"],
  corrigido: [],
};

export function tipoValido(tipo) {
  return Object.prototype.hasOwnProperty.call(TIPOS_DOCUMENTO, tipo);
}

export function contribuinteDaEmpresa(empresaId) {
  return get(`SELECT * FROM contribuintes_fiscais WHERE empresa_id = ?`, [empresaId]);
}

/** Cadastro tem de estar completo antes de emitir: nunca inventamos dados fiscais. */
export function exigirContribuinteCompleto(empresaId) {
  const contribuinte = contribuinteDaEmpresa(empresaId);
  if (!contribuinte) {
    throw erro400("Preencha primeiro o cadastro fiscal do contribuinte (denominacao social, NIF e sede).");
  }
  const faltas = [];
  if (!contribuinte.denominacao_social) faltas.push("denominacao social");
  if (!contribuinte.nif) faltas.push("NIF");
  if (!contribuinte.sede_fiscal) faltas.push("sede fiscal");
  if (!contribuinte.regime_iva) faltas.push("regime de IVA");
  if (faltas.length > 0) {
    throw erro400(
      `Cadastro fiscal incompleto: falta ${faltas.join(", ")}. O LUGAFARMA nao preenche dados fiscais automaticamente.`,
    );
  }
  return contribuinte;
}

export function transicaoPermitida(actual, destino) {
  return (TRANSICOES[actual] ?? []).includes(destino);
}

/** Serie activa para o tipo/ano, com incremento atomico (chamar dentro de transacao). */
export function reservarNumero(serieId, empresaId) {
  const serie = get(`SELECT * FROM series_fiscais WHERE id = ? AND empresa_id = ?`, [serieId, empresaId]);
  if (!serie) throw erro404("Serie fiscal nao encontrada.");
  if (!serie.activo) throw erro400("Esta serie fiscal esta inactiva.");
  const sequencial = serie.proximo_numero;
  run(`UPDATE series_fiscais SET proximo_numero = ? WHERE id = ?`, [sequencial + 1, serie.id]);
  const numero = `${serie.prefixo}/${serie.ano}/${String(sequencial).padStart(6, "0")}`;
  return { serie, sequencial, numero };
}

/** Bases e imposto por linha, a partir do regime configurado para cada operacao. */
export function calcularTotais(empresaId, linhas) {
  if (!Array.isArray(linhas) || linhas.length === 0) {
    throw erro400("Um documento fiscal precisa de pelo menos uma linha.");
  }
  const regimes = all(`SELECT * FROM regimes_fiscais WHERE empresa_id = ? AND activo = 1`, [empresaId]);
  const porCodigo = new Map(regimes.map((r) => [r.codigo, r]));

  const calculadas = linhas.map((linha, indice) => {
    const quantidade = Number(
      linha.quantidadeMilesimos ?? Math.round(Number(linha.quantidade ?? 0) * 1000),
    );
    if (!Number.isFinite(quantidade) || quantidade <= 0) {
      throw erro400(`Linha ${indice + 1}: quantidade invalida.`);
    }
    const preco = Math.round(Number(linha.precoUnitarioCentavos));
    if (!Number.isFinite(preco) || preco < 0) {
      throw erro400(`Linha ${indice + 1}: preco unitario invalido.`);
    }
    const desconto = Math.max(0, Math.round(Number(linha.descontoCentavos ?? 0)));
    const bruto = Math.round((preco * quantidade) / 1000);
    const base = bruto - desconto;
    if (base < 0) throw erro400(`Linha ${indice + 1}: o desconto excede o valor da linha.`);

    const regimeCodigo = linha.regimeCodigo ? String(linha.regimeCodigo) : null;
    let taxa = 0;
    let motivoIsencao = null;
    if (regimeCodigo) {
      const regime = porCodigo.get(regimeCodigo);
      if (!regime) throw erro400(`Linha ${indice + 1}: regime fiscal "${regimeCodigo}" nao configurado.`);
      taxa = Number(regime.taxa_percentagem);
      motivoIsencao = regime.motivo_nao_liquidacao ?? null;
    } else if (!linha.motivoIsencao) {
      throw erro400(
        `Linha ${indice + 1}: indique o regime fiscal do produto ou o motivo legal de nao liquidacao. ` +
          "O LUGAFARMA nao assume o tratamento fiscal dos medicamentos.",
      );
    } else {
      motivoIsencao = String(linha.motivoIsencao).trim();
    }
    const imposto = Math.round((base * taxa) / 100);
    return {
      descricao: String(linha.descricao ?? "").trim(),
      quantidadeMilesimos: quantidade,
      unidade: String(linha.unidade ?? "UN").toUpperCase().slice(0, 8),
      precoUnitarioCentavos: preco,
      descontoCentavos: desconto,
      regimeCodigo,
      taxa,
      motivoIsencao,
      baseCentavos: base,
      impostoCentavos: imposto,
      totalCentavos: base + imposto,
    };
  });

  calculadas.forEach((linha, indice) => {
    if (!linha.descricao) throw erro400(`Linha ${indice + 1}: descricao obrigatoria.`);
  });

  return {
    linhas: calculadas,
    subtotal: calculadas.reduce((s, l) => s + l.baseCentavos, 0),
    imposto: calculadas.reduce((s, l) => s + l.impostoCentavos, 0),
    total: calculadas.reduce((s, l) => s + l.totalCentavos, 0),
  };
}

/** Hash de integridade interno, encadeado. Nao e o codigo de validacao da AGT. */
export function hashDoDocumento(corpo, hashAnterior) {
  return crypto
    .createHash("sha256")
    .update(`${hashAnterior ?? ""}|${JSON.stringify(corpo)}`)
    .digest("hex");
}

export function ultimoHash(empresaId) {
  const anterior = get(
    `SELECT hash_integridade FROM documentos_fiscais
      WHERE empresa_id = ? AND hash_integridade IS NOT NULL
      ORDER BY emitido_em DESC, criado_em DESC LIMIT 1`,
    [empresaId],
  );
  return anterior?.hash_integridade ?? null;
}

export function registarEvento({ documentoId, empresaId, acao, estadoAnterior, estadoNovo, motivo, utilizador }) {
  run(
    `INSERT INTO documentos_fiscais_eventos
       (id, documento_id, empresa_id, acao, estado_anterior, estado_novo, motivo, utilizador_id, utilizador_nome)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [
      novoId(), documentoId, empresaId, acao, estadoAnterior ?? null, estadoNovo,
      motivo ?? null, utilizador?.id ?? null, utilizador?.nome ?? null,
    ],
  );
}

export { transacao, agoraISO };
