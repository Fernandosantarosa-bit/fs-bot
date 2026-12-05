import { novaPagina, criarPdf } from "./pdfFactura.js";

const MM = 2.834645669;

function fmtKz(centavos) {
  return new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .format((Number(centavos ?? 0)) / 100) + " Kz";
}

function dataHora(s) {
  if (!s) return "—";
  try { return new Date(s).toLocaleString("pt-PT"); } catch { return String(s); }
}

function TIPO_NOME(tipo) {
  const mapa = {
    factura: "FACTURA", factura_recibo: "FACTURA-RECIBO", factura_adiantamento: "FACTURA DE ADIANTAMENTO",
    recibo: "RECIBO", nota_credito: "NOTA DE CREDITO", nota_debito: "NOTA DE DEBITO", outro: "DOCUMENTO",
  };
  return mapa[tipo] ?? "DOCUMENTO";
}

function montarA4(dados) {
  const W = 595.28, H = 841.89;
  const m = 40;
  const util = W - 2 * m;
  const paginas = [];
  let pagina = novaPagina(W, H);
  let y = m;
  function nova() { paginas.push(pagina); pagina = novaPagina(W, H); y = m; }
  function ensure(h) { if (y + h > H - m) nova(); }

  const d = dados.documento;
  const c = dados.contribuinte || {};
  const est = dados.estabelecimento || {};

  pagina.texto(m, y, c.denominacao_social || "Emitente nao configurado", { size: 15, negrito: true });
  pagina.texto(m, y + 18, c.nome_comercial ? `Nome comercial: ${c.nome_comercial}` : "FS TRADING", { size: 9 });
  y += 34;

  const boxX = W - m - 170;
  const boxY = m;
  pagina.rect(boxX, boxY, 170, 74);
  pagina.texto(boxX + 8, boxY + 4, TIPO_NOME(d.tipo), { size: 11, negrito: true });
  pagina.texto(boxX + 8, boxY + 20, d.numero || "(rascunho)", { size: 13, negrito: true });
  pagina.texto(boxX + 8, boxY + 40, `Serie: ${d.serie ?? "—"}`, { size: 9 });
  pagina.texto(boxX + 8, boxY + 52, `Ano: ${d.ano ?? "—"}`, { size: 9 });
  pagina.texto(boxX + 8, boxY + 64, `Data: ${dataHora(d.emitido_em || d.criado_em)}`, { size: 9 });

  pagina.texto(m, y, "Emitente", { size: 10, negrito: true }); y += 14;
  const emitenteLinhas = [
    `NIF: ${c.nif ?? "—"}`,
    `Sede fiscal: ${c.sede_fiscal ?? "—"}`,
    `Endereco: ${c.endereco ?? c.sede_fiscal ?? "—"}`,
    `Regime de IVA: ${c.regime_iva ?? "—"}`,
    `Actividade: ${c.actividade_economica ?? "—"}`,
    `Estabelecimento: ${est.codigo ?? "—"} — ${est.designacao ?? "—"}`,
  ];
  emitenteLinhas.forEach((l) => { ensure(12); pagina.texto(m, y, l, { size: 9 }); y += 12; });
  y += 6;

  pagina.texto(m, y, "Adquirente", { size: 10, negrito: true }); y += 14;
  const adq = [
    `Nome: ${d.adquirente_nome ?? "Consumidor final"}`,
    `NIF: ${d.adquirente_nif ?? "—"}`,
    `Endereco: ${d.adquirente_endereco ?? "—"}`,
    `Telefone: ${d.adquirente_telefone ?? "—"}`,
    `E-mail: ${d.adquirente_email ?? "—"}`,
  ];
  adq.forEach((l) => { ensure(12); pagina.texto(m, y, l, { size: 9 }); y += 12; });
  y += 6;

  ensure(20);
  const col = { desc: m, qtd: m + util * 0.52, un: m + util * 0.62, pu: m + util * 0.74, tot: m + util * 0.88 };
  pagina.rect(m, y, util, 16, { preenchimento: "0.9 0.9 0.9" });
  pagina.texto(col.desc, y + 3, "Descricao", { size: 9, negrito: true });
  pagina.texto(col.qtd, y + 3, "Qtd", { size: 9, negrito: true });
  pagina.texto(col.un, y + 3, "Un.", { size: 9, negrito: true });
  pagina.texto(col.pu, y + 3, "P. Unit.", { size: 9, negrito: true });
  pagina.texto(col.tot, y + 3, "Total", { size: 9, negrito: true });
  y += 18;

  dados.linhas.forEach((l) => {
    const qtd = Number(l.quantidade_milesimos ?? 0) / 1000;
    ensure(26);
    pagina.textoQuebrado(col.desc, y, l.descricao, util * 0.5, { size: 9 });
    pagina.texto(col.qtd, y, String(qtd), { size: 9 });
    pagina.texto(col.un, y, l.unidade ?? "UN", { size: 9 });
    pagina.textoDireita(col.pu + 60, y, fmtKz(l.preco_unitario_centavos), { size: 9 });
    pagina.textoDireita(col.tot + 70, y, fmtKz(l.total_centavos), { size: 9 });
    y += 13;
    if (Number(l.taxa_imposto) > 0) { pagina.texto(m + 4, y, `IVA ${Number(l.taxa_imposto).toFixed(2)}%`, { size: 8 }); y += 11; }
    else if (l.motivo_isencao) { pagina.texto(m + 4, y, `Isento: ${l.motivo_isencao}`, { size: 8 }); y += 11; }
  });
  y += 4;
  pagina.linha(m, y, m + util, y); y += 8;

  const totX = m + util - 200;
  const linhaTotal = (label, valor, negrito) => {
    pagina.texto(totX, y, label, { size: 10, negrito });
    pagina.textoDireita(m + util, y, valor, { size: 10, negrito });
    y += 13;
  };
  linhaTotal("Subtotal", fmtKz(d.subtotal_centavos), false);
  if (Number(d.desconto_centavos ?? 0) > 0) linhaTotal("Desconto", `-${fmtKz(d.desconto_centavos)}`, false);
  linhaTotal("Imposto", fmtKz(d.imposto_centavos), false);
  linhaTotal("TOTAL", fmtKz(d.total_centavos), true);
  y += 4;

  if (dados.totais_por_taxa?.length) {
    pagina.texto(m, y, "Resumo de impostos", { size: 10, negrito: true }); y += 13;
    dados.totais_por_taxa.forEach((g) => {
      ensure(12);
      pagina.texto(m, y, `${g.taxa > 0 ? `IVA ${g.taxa.toFixed(2)}%` : (g.motivo || "Isento")}`, { size: 9 });
      pagina.texto(m + 150, y, `Base: ${fmtKz(g.base)}`, { size: 9 });
      pagina.texto(m + 280, y, `Imposto: ${fmtKz(g.imposto)}`, { size: 9 });
      pagina.texto(m + 420, y, `Total: ${fmtKz(g.total)}`, { size: 9 });
      y += 12;
    });
    y += 4;
  }

  if (dados.pagamentos?.length) {
    pagina.texto(m, y, "Pagamentos", { size: 10, negrito: true }); y += 13;
    dados.pagamentos.forEach((p) => {
      ensure(12);
      pagina.texto(m, y, `${p.metodo} — ${fmtKz(p.valor_centavos)}${p.referencia ? ` (ref. ${p.referencia})` : ""}`, { size: 9 });
      y += 12;
    });
    if (d.forma_pagamento) { ensure(12); pagina.texto(m, y, `Forma de pagamento: ${d.forma_pagamento}`, { size: 9 }); y += 12; }
    y += 4;
  }

  ensure(24);
  pagina.texto(m, y, `Valor por extenso: ${dados.valor_por_extenso}`, { size: 9, negrito: true }); y += 14;

  if (d.local_operacao) { ensure(12); pagina.texto(m, y, `Local de operacao: ${d.local_operacao}`, { size: 9 }); y += 12; }
  if (d.observacoes) { ensure(14); pagina.textoQuebrado(m, y, `Observacoes: ${d.observacoes}`, util, { size: 9 }); y += 12; }

  y += 6;
  ensure(40);
  pagina.linha(m, y, m + util, y); y += 8;
  pagina.texto(m, y, `Hash de integridade: ${d.hash_integridade ?? "—"}`, { size: 8 }); y += 11;
  pagina.texto(m, y, `Software: ${c.software_nome ?? "LUGAFARMA"} v${c.software_versao ?? "—"} · Estado AGT: ${c.estado_validacao ?? "nao_submetido"}`, { size: 8 }); y += 11;
  pagina.texto(m, y, dados.etiqueta_via, { size: 10, negrito: true }); y += 13;
  pagina.textoQuebrado(m, y, dados.aviso_fiscal, util, { size: 8 }); y += 12;

  paginas.push(pagina);
  return paginas;
}

function montarTermico(dados, largura) {
  const m = 8;
  const util = largura - 2 * m;
  const linhas = [];
  let y = m;
  const push = (texto, opts = {}) => {
    const size = opts.size ?? 9;
    const h = opts.altura ?? size * 1.3;
    linhas.push({ tipo: "texto", x: m, y, texto, opts, h });
    y += h;
  };
  const pushLinha = () => { linhas.push({ tipo: "linha", x1: m, y, x2: m + util, y2: y }); y += 6; };
  const d = dados.documento;
  const c = dados.contribuinte || {};
  const est = dados.estabelecimento || {};

  push(c.denominacao_social || "Emitente", { size: 12, negrito: true });
  push("FS TRADING", { size: 8 });
  push(`NIF: ${c.nif ?? "—"}`, { size: 8 });
  push(`Sede: ${c.sede_fiscal ?? "—"}`, { size: 8 });
  pushLinha();
  push(TIPO_NOME(d.tipo), { size: 11, negrito: true });
  push(d.numero || "(rascunho)", { size: 10, negrito: true });
  push(`Serie: ${d.serie ?? "—"}  Ano: ${d.ano ?? "—"}`, { size: 8 });
  push(`Data: ${dataHora(d.emitido_em || d.criado_em)}`, { size: 8 });
  pushLinha();
  push(`Cliente: ${d.adquirente_nome ?? "Consumidor final"}`, { size: 9, negrito: true });
  if (d.adquirente_nif) push(`NIF: ${d.adquirente_nif}`, { size: 8 });
  if (d.adquirente_endereco) push(`End.: ${d.adquirente_endereco}`, { size: 8 });
  pushLinha();
  dados.linhas.forEach((l) => {
    const qtd = Number(l.quantidade_milesimos ?? 0) / 1000;
    push(`${l.descricao}`, { size: 9, negrito: true });
    push(`  ${qtd} x ${fmtKz(l.preco_unitario_centavos)} = ${fmtKz(l.total_centavos)}`, { size: 9 });
    if (Number(l.taxa_imposto) > 0) push(`  IVA ${Number(l.taxa_imposto).toFixed(2)}%`, { size: 8 });
    else if (l.motivo_isencao) push(`  Isento: ${l.motivo_isencao}`, { size: 8 });
  });
  pushLinha();
  push(`Subtotal: ${fmtKz(d.subtotal_centavos)}`, { size: 9 });
  if (Number(d.desconto_centavos ?? 0) > 0) push(`Desconto: -${fmtKz(d.desconto_centavos)}`, { size: 9 });
  push(`Imposto: ${fmtKz(d.imposto_centavos)}`, { size: 9 });
  push(`TOTAL: ${fmtKz(d.total_centavos)}`, { size: 11, negrito: true });
  pushLinha();
  if (dados.pagamentos?.length) {
    dados.pagamentos.forEach((p) => push(`${p.metodo}: ${fmtKz(p.valor_centavos)}`, { size: 9 }));
  }
  push(`Por extenso: ${dados.valor_por_extenso}`, { size: 8 });
  pushLinha();
  push(`Hash: ${d.hash_integridade ?? "—"}`, { size: 7 });
  push(`Software: ${c.software_nome ?? "LUGAFARMA"} v${c.software_versao ?? "—"}`, { size: 7 });
  push(dados.etiqueta_via, { size: 9, negrito: true });
  push(dados.aviso_fiscal, { size: 7 });

  const altura = y + m;
  const pagina = novaPagina(largura, Math.max(altura, 120));
  linhas.forEach((b) => {
    if (b.tipo === "texto") pagina.texto(b.x, b.y, b.texto, b.opts);
    else if (b.tipo === "linha") pagina.linha(b.x1, b.y, b.x2, b.y);
  });
  return [pagina];
}

export function gerarPdfFactura(dados, formato) {
  const f = String(formato || "a4").toLowerCase();
  let paginas;
  if (f === "termica80") paginas = montarTermico(dados, 80 * MM);
  else if (f === "termica58") paginas = montarTermico(dados, 58 * MM);
  else paginas = montarA4(dados);
  const streams = paginas.map((p) => ({ largura: p.largura, altura: p.altura, conteudo: p.conteudo() }));
  return criarPdf({ titulo: dados.nome_ficheiro || "Factura", paginas: streams });
}
