import { all, get, run, transacao, agoraISO } from "../db.js";
import { erro400, erro404 } from "../erros.js";
import { numeroPorExtenso } from "./extenso.js";

const FORMATOS = new Set(["a4", "termica80", "termica58", "pdf"]);

function documentoCompleto(empresaId, id) {
  const d = get(`SELECT * FROM documentos_fiscais WHERE id = ? AND empresa_id = ?`, [id, empresaId]);
  if (!d) throw erro404("Documento fiscal nao encontrado.");
  return d;
}

function linhasDoDocumento(id) {
  return all(`SELECT * FROM documentos_fiscais_linhas WHERE documento_id = ? ORDER BY ordem`, [id]);
}

export function listarFacturas(empresaId, filtros = {}) {
  const where = ["d.empresa_id = ?"];
  const params = [empresaId];
  if (filtros.tipo) { where.push("d.tipo = ?"); params.push(String(filtros.tipo)); }
  if (filtros.estado) { where.push("d.estado = ?"); params.push(String(filtros.estado)); }
  if (filtros.desde) { where.push("COALESCE(d.data_emissao, substr(d.criado_em,1,10)) >= ?"); params.push(String(filtros.desde)); }
  if (filtros.ate) { where.push("COALESCE(d.data_emissao, substr(d.criado_em,1,10)) <= ?"); params.push(String(filtros.ate)); }
  if (filtros.q) {
    where.push("(d.numero LIKE ? OR d.adquirente_nome LIKE ? OR d.adquirente_nif LIKE ? OR d.serie LIKE ?)");
    const q = `%${String(filtros.q).trim()}%`;
    params.push(q, q, q, q);
  }
  const limite = Math.min(Number(filtros.limite ?? 200), 500);
  const docs = all(
    `SELECT d.*,
            (SELECT COUNT(*) FROM documentos_fiscais_impressoes i WHERE i.documento_id = d.id AND i.acao = 'impressao') AS total_impressoes,
            (SELECT MAX(i.via) FROM documentos_fiscais_impressoes i WHERE i.documento_id = d.id AND i.acao = 'impressao') AS ultima_via,
            (SELECT v.numero FROM vendas v WHERE v.id = d.venda_id) AS venda_numero
       FROM documentos_fiscais d
      WHERE ${where.join(" AND ")}
      ORDER BY COALESCE(d.emitido_em, d.criado_em) DESC LIMIT ?`,
    [...params, limite],
  );
  return docs;
}

export function dadosFactura(empresaId, id) {
  const d = documentoCompleto(empresaId, id);
  const linhas = linhasDoDocumento(d.id);
  const contribuinte = get(`SELECT * FROM contribuintes_fiscais WHERE empresa_id = ?`, [empresaId]) ?? null;
  const estabelecimento = d.estabelecimento_id
    ? get(`SELECT * FROM estabelecimentos_fiscais WHERE id = ? AND empresa_id = ?`, [d.estabelecimento_id, empresaId])
    : null;
  const venda = d.venda_id
    ? get(`SELECT id, numero, criado_em, total_centavos FROM vendas WHERE id = ? AND empresa_id = ?`, [d.venda_id, empresaId])
    : null;
  const pagamentos = venda
    ? all(`SELECT metodo, valor_centavos, referencia, estado, criado_em FROM pagamentos WHERE venda_id = ? ORDER BY criado_em`, [venda.id])
    : [];
  const impressoes = all(
    `SELECT * FROM documentos_fiscais_impressoes WHERE documento_id = ? ORDER BY criado_em`,
    [d.id],
  );
  const impressas = impressoes.filter((i) => i.acao === "impressao");
  const proximaVia = impressas.length + 1;
  const etiquetaVia = proximaVia === 1
    ? "ORIGINAL"
    : `${proximaVia}.ª VIA, EM CONFORMIDADE COM A ORIGINAL`;

  // totais por taxa
  const porTaxa = new Map();
  linhas.forEach((l) => {
    const chave = `${Number(l.taxa_imposto)}|${l.motivo_isencao ?? ""}`;
    if (!porTaxa.has(chave)) porTaxa.set(chave, { taxa: Number(l.taxa_imposto), motivo: l.motivo_isencao, base: 0, imposto: 0, total: 0 });
    const g = porTaxa.get(chave);
    g.base += Number(l.base_centavos ?? 0);
    g.imposto += Number(l.imposto_centavos ?? 0);
    g.total += Number(l.total_centavos ?? 0);
  });

  const nomeFicheiro = (() => {
    const serie = d.serie ?? "DOC";
    const ano = d.ano ?? new Date().getFullYear();
    const seq = String(d.numero_sequencial ?? 0).padStart(6, "0");
    const tipo = String(d.tipo ?? "documento").replace(/_/g, "");
    const prefixo = tipo === "factura" ? "Factura"
      : tipo === "facturarecibo" ? "FacturaRecibo"
      : tipo === "recibo" ? "Recibo"
      : tipo === "notacredito" ? "NotaCredito"
      : "Documento";
    return `${prefixo}_${serie}_${ano}_${seq}.pdf`;
  })();

  const validado = d.estado === "validado" && Boolean(d.numero_validacao);
  const avisoFiscal = validado
    ? "Documento marcado como validado após confirmação oficial da AGT."
    : "Documento emitido com numeração e hash internos. A validação pela AGT só pode ser registada após confirmação oficial; este sistema não simula essa confirmação.";

  return {
    documento: d,
    linhas,
    contribuinte,
    estabelecimento,
    venda,
    pagamentos,
    impressoes,
    total_impressoes: impressas.length,
    proxima_via: proximaVia,
    etiqueta_via: etiquetaVia,
    totais_por_taxa: Array.from(porTaxa.values()),
    valor_por_extenso: numeroPorExtenso(d.total_centavos),
    nome_ficheiro: nomeFicheiro,
    agt_validado: validado,
    aviso_fiscal: avisoFiscal,
  };
}

export function registarImpressao(empresaId, documentoId, { formato, utilizador, ip, acao = "impressao" }) {
  if (!FORMATOS.has(formato)) throw erro400("Formato de impressao invalido.");
  const d = documentoCompleto(empresaId, documentoId);
  if (d.estado === "rascunho") throw erro400("Documento ainda nao emitido; nao pode ser impresso como fiscal.");
  return transacao(() => {
    let via = 0;
    if (acao === "impressao") {
      const c = get(`SELECT COUNT(*) AS c, COALESCE(MAX(via),0) AS m FROM documentos_fiscais_impressoes WHERE documento_id = ? AND acao = 'impressao'`, [documentoId]);
      via = Number(c?.m ?? 0) + 1;
    }
    run(
      `INSERT INTO documentos_fiscais_impressoes (id, documento_id, empresa_id, via, formato, acao, utilizador_id, utilizador_nome, ip)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      [cryptoRandom(), documentoId, empresaId, via || 0, formato, acao, utilizador?.id ?? null, utilizador?.nome ?? null, ip ?? null],
    );
    return { via, etiqueta_via: via === 1 ? "ORIGINAL" : `${via}.ª VIA, EM CONFORMIDADE COM A ORIGINAL`, total_impressoes: via };
  });
}

function cryptoRandom() {
  return (globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)).replace(/-/g, "");
}

export { FORMATOS };
