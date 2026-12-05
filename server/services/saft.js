/**
 * SAF-T AO — geração, validação e exportação.
 *
 * Baseado no Decreto Executivo n.º 317/20 (estrutura SAF-T AO).
 * Versão do ficheiro: 1.01_01.
 *
 * Regras:
 *  - Reflecte exclusivamente registos reais da empresa.
 *  - Nao cria movimentos para preencher lacunas.
 *  - Nao inventa compras, vendas, impostos, clientes, fornecedores ou inventarios.
 *  - Valida campos obrigatorios, totais e duplicados antes da exportacao.
 */

import crypto from "node:crypto";
import { all, get, run } from "../db.js";
import { agoraISO, novoId } from "../db.js";

const VERSAO_FICHEIRO = "1.01_01";
const NAMESPACE = "urn:OECD:StandardAuditFile-Tax:AO_1.01_01";

function escXml(v) {
  if (v === null || v === undefined) return "";
  return String(v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function fmtValor(centavos) {
  return (Number(centavos || 0) / 100).toFixed(2);
}

function fmtData(iso) {
  if (!iso) return "";
  return String(iso).slice(0, 10);
}

function fmtDateTime(iso) {
  if (!iso) return "";
  return String(iso).replace(" ", "T").slice(0, 19);
}

/**
 * Valida os dados de um periodo e devolve lista de erros/avisos.
 */
export function validarDadosSaft(empresaId, periodoInicio, periodoFim) {
  const erros = [];
  const avisos = [];

  const contribuinte = get(`SELECT * FROM contribuintes_fiscais WHERE empresa_id = ?`, [empresaId]);
  if (!contribuinte) erros.push("Cadastro fiscal do contribuinte inexistente.");
  else {
    if (!contribuinte.denominacao_social) erros.push("Denominacao social em falta.");
    if (!contribuinte.nif) erros.push("NIF em falta.");
    if (!contribuinte.sede_fiscal) erros.push("Sede fiscal em falta.");
  }

  const empresa = get(`SELECT * FROM empresas WHERE id = ?`, [empresaId]);
  if (!empresa) erros.push("Empresa inexistente.");

  const docs = all(
    `SELECT * FROM documentos_fiscais WHERE empresa_id = ? AND data_emissao >= ? AND data_emissao <= ? ORDER BY data_emissao, numero`,
    [empresaId, periodoInicio, periodoFim],
  );

  // Duplicados por numero
  const numeros = new Map();
  for (const d of docs) {
    const chave = `${d.tipo}|${d.numero}`;
    if (numeros.has(chave)) erros.push(`Documento duplicado: ${d.numero} (${d.tipo}).`);
    numeros.set(chave, true);
  }

  // Consistencia de totais por documento
  for (const d of docs) {
    const linhas = all(`SELECT * FROM documentos_fiscais_linhas WHERE documento_id = ?`, [d.id]);
    const subtotal = linhas.reduce((s, l) => s + (l.base_centavos || 0), 0);
    const imposto = linhas.reduce((s, l) => s + (l.imposto_centavos || 0), 0);
    const total = linhas.reduce((s, l) => s + (l.total_centavos || 0), 0);
    if (subtotal !== (d.subtotal_centavos || 0)) erros.push(`Documento ${d.numero}: subtotal inconsistente (calculado ${subtotal}, registado ${d.subtotal_centavos}).`);
    if (imposto !== (d.imposto_centavos || 0)) erros.push(`Documento ${d.numero}: imposto inconsistente (calculado ${imposto}, registado ${d.imposto_centavos}).`);
    if (total !== (d.total_centavos || 0)) erros.push(`Documento ${d.numero}: total inconsistente (calculado ${total}, registado ${d.total_centavos}).`);
    if (linhas.length === 0) avisos.push(`Documento ${d.numero}: sem linhas.`);
    if (!d.adquirente_nif && d.tipo !== "recibo") avisos.push(`Documento ${d.numero}: adquirente sem NIF.`);
  }

  // Sequencia de numeros (faltas)
  const porTipo = new Map();
  for (const d of docs) {
    if (!porTipo.has(d.tipo)) porTipo.set(d.tipo, []);
    porTipo.get(d.tipo).push(d);
  }
  for (const [tipo, lista] of porTipo) {
    const seqs = lista.map((d) => d.numero_sequencial).filter((n) => n != null).sort((a, b) => a - b);
    if (seqs.length > 1) {
      for (let i = 1; i < seqs.length; i++) {
        if (seqs[i] !== seqs[i - 1] + 1) {
          avisos.push(`Tipo ${tipo}: possivel falta de documento entre ${seqs[i - 1]} e ${seqs[i]}.`);
        }
      }
    }
  }

  if (docs.length === 0) avisos.push("Nenhum documento no periodo seleccionado.");

  return { ok: erros.length === 0, erros, avisos, totalDocumentos: docs.length };
}

/**
 * Gera o XML SAF-T AO de facturacao (tipo F) para um periodo.
 */
export function gerarSaftFacturacao(empresaId, periodoInicio, periodoFim, estabelecimentoId) {
  const validacao = validarDadosSaft(empresaId, periodoInicio, periodoFim);
  const empresa = get(`SELECT * FROM empresas WHERE id = ?`, [empresaId]);
  const contribuinte = get(`SELECT * FROM contribuintes_fiscais WHERE empresa_id = ?`, [empresaId]);
  const estabelecimento = estabelecimentoId
    ? get(`SELECT * FROM estabelecimentos_fiscais WHERE id = ? AND empresa_id = ?`, [estabelecimentoId, empresaId])
    : null;

  const docs = all(
    `SELECT * FROM documentos_fiscais WHERE empresa_id = ? AND data_emissao >= ? AND data_emissao <= ? ORDER BY data_emissao, numero`,
    [empresaId, periodoInicio, periodoFim],
  );

  // Master files: clientes unicos
  const clientesMap = new Map();
  for (const d of docs) {
    if (d.adquirente_nif) {
      if (!clientesMap.has(d.adquirente_nif)) {
        clientesMap.set(d.adquirente_nif, {
          nif: d.adquirente_nif,
          nome: d.adquirente_nome || "",
        });
      }
    }
  }

  // Master files: produtos (a partir das linhas)
  const produtosMap = new Map();
  for (const d of docs) {
    const linhas = all(`SELECT * FROM documentos_fiscais_linhas WHERE documento_id = ?`, [d.id]);
    for (const l of linhas) {
      const chave = l.descricao;
      if (!produtosMap.has(chave)) {
        produtosMap.set(chave, { descricao: l.descricao, unidade: l.unidade, taxa: l.taxa_imposto });
      }
    }
  }

  // Master files: regimes fiscais (tax table)
  const regimes = all(`SELECT * FROM regimes_fiscais WHERE empresa_id = ? AND activo = 1`, [empresaId]);

  const fiscalYear = String(periodoInicio).slice(0, 4);
  const dataCriacao = fmtData(agoraISO());

  // Totais globais
  let totalDebito = 0;
  let totalCredito = 0;
  for (const d of docs) {
    totalCredito += d.total_centavos || 0;
  }

  // Construir XML
  const partes = [];
  partes.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  partes.push(`<AuditFile xmlns="${NAMESPACE}">`);

  // Header
  partes.push(`  <Header>`);
  partes.push(`    <AuditFileVersion>${VERSAO_FICHEIRO}</AuditFileVersion>`);
  partes.push(`    <CompanyID>${escXml(contribuinte?.nif || empresa?.nif || "")}</CompanyID>`);
  partes.push(`    <TaxRegistrationNumber>${escXml(contribuinte?.nif || "")}</TaxRegistrationNumber>`);
  partes.push(`    <CompanyName>${escXml(contribuinte?.denominacao_social || empresa?.nome || "")}</CompanyName>`);
  partes.push(`    <BusinessName>${escXml(contribuinte?.denominacao_social || empresa?.nome || "")}</BusinessName>`);
  partes.push(`    <CompanyAddress>`);
  partes.push(`      <StreetName>${escXml(contribuinte?.sede_fiscal || "")}</StreetName>`);
  partes.push(`      <City>${escXml(contribuinte?.sede_fiscal || "")}</City>`);
  partes.push(`      <PostalCode></PostalCode>`);
  partes.push(`      <Country>AO</Country>`);
  partes.push(`    </CompanyAddress>`);
  partes.push(`    <FiscalYear>${fiscalYear}</FiscalYear>`);
  partes.push(`    <StartDate>${periodoInicio}</StartDate>`);
  partes.push(`    <EndDate>${periodoFim}</EndDate>`);
  partes.push(`    <CurrencyCode>AOA</CurrencyCode>`);
  partes.push(`    <DateCreated>${dataCriacao}</DateCreated>`);
  partes.push(`    <SoftwareCompanyName>LUGAFARMA</SoftwareCompanyName>`);
  partes.push(`    <SoftwareID>LUGAFARMA</SoftwareID>`);
  partes.push(`    <SoftwareVersion>1.0.0</SoftwareVersion>`);
  partes.push(`    <ProductID>LUGAFARMA</ProductID>`);
  partes.push(`    <ProductVersion>1.0.0</ProductVersion>`);
  partes.push(`  </Header>`);

  // MasterFiles
  partes.push(`  <MasterFiles>`);

  // Customers
  for (const [nif, c] of clientesMap) {
    partes.push(`    <Customer>`);
    partes.push(`      <CustomerID>${escXml(nif)}</CustomerID>`);
    partes.push(`      <AccountID>${escXml(nif)}</AccountID>`);
    partes.push(`      <CustomerTaxID>${escXml(nif)}</CustomerTaxID>`);
    partes.push(`      <CompanyName>${escXml(c.nome)}</CompanyName>`);
    partes.push(`      <SelfBillingIndicator>0</SelfBillingIndicator>`);
    partes.push(`    </Customer>`);
  }

  // Products
  for (const [desc, p] of produtosMap) {
    partes.push(`    <Product>`);
    partes.push(`      <ProductCode>${escXml(desc.slice(0, 20))}</ProductCode>`);
    partes.push(`      <ProductDescription>${escXml(desc)}</ProductDescription>`);
    partes.push(`      <ProductNumberCode>${escXml(desc.slice(0, 20))}</ProductNumberCode>`);
    partes.push(`      <UnitOfMeasure>${escXml(p.unidade || "UN")}</UnitOfMeasure>`);
    partes.push(`    </Product>`);
  }

  // TaxTable
  partes.push(`    <TaxTable>`);
  for (const r of regimes) {
    partes.push(`      <TaxTableEntry>`);
    partes.push(`        <TaxType>IVA</TaxType>`);
    partes.push(`        <TaxCountryRegion>AO</TaxCountryRegion>`);
    partes.push(`        <TaxCode>${escXml(r.codigo)}</TaxCode>`);
    partes.push(`        <Description>${escXml(r.designacao)}</Description>`);
    partes.push(`        <TaxPercentage>${Number(r.taxa_percentagem).toFixed(2)}</TaxPercentage>`);
    partes.push(`      </TaxTableEntry>`);
  }
  // Se nao houver regimes, emitir uma entrada padrao isenta
  if (regimes.length === 0) {
    partes.push(`      <TaxTableEntry>`);
    partes.push(`        <TaxType>IVA</TaxType>`);
    partes.push(`        <TaxCountryRegion>AO</TaxCountryRegion>`);
    partes.push(`        <TaxCode>ISE</TaxCode>`);
    partes.push(`        <Description>Isento</Description>`);
    partes.push(`        <TaxPercentage>0.00</TaxPercentage>`);
    partes.push(`      </TaxTableEntry>`);
  }
  partes.push(`    </TaxTable>`);

  partes.push(`  </MasterFiles>`);

  // SourceDocuments
  partes.push(`  <SourceDocuments>`);
  partes.push(`    <SalesInvoices>`);
  partes.push(`      <NumberOfEntries>${docs.length}</NumberOfEntries>`);
  partes.push(`      <TotalDebit>${fmtValor(0)}</TotalDebit>`);
  partes.push(`      <TotalCredit>${fmtValor(totalCredito)}</TotalCredit>`);

  for (const d of docs) {
    const linhas = all(`SELECT * FROM documentos_fiscais_linhas WHERE documento_id = ? ORDER BY ordem`, [d.id]);
    const tipoDoc = d.tipo === "nota_credito" ? "NC" : d.tipo === "nota_debito" ? "ND" : "FT";
    partes.push(`      <Invoice>`);
    partes.push(`        <InvoiceNo>${escXml(d.numero)}</InvoiceNo>`);
    partes.push(`        <DocumentStatus>${d.estado === "anulado" ? "A" : "N"}</DocumentStatus>`);
    partes.push(`        <Hash>${escXml(d.hash_integridade || "")}</Hash>`);
    partes.push(`        <HashControl>1</HashControl>`);
    partes.push(`        <Period>${String(d.data_emissao || "").slice(5, 7)}</Period>`);
    partes.push(`        <InvoiceDate>${fmtData(d.data_emissao)}</InvoiceDate>`);
    partes.push(`        <InvoiceType>${tipoDoc}</InvoiceType>`);
    partes.push(`        <SpecialRegime></SpecialRegime>`);
    if (d.adquirente_nif) {
      partes.push(`        <CustomerID>${escXml(d.adquirente_nif)}</CustomerID>`);
    }
    partes.push(`        <LineSummary>`);
    let lineNo = 1;
    for (const l of linhas) {
      partes.push(`          <InvoiceLine>`);
      partes.push(`            <LineNumber>${lineNo}</LineNumber>`);
      partes.push(`            <ProductCode>${escXml(String(l.descricao).slice(0, 20))}</ProductCode>`);
      partes.push(`            <ProductDescription>${escXml(l.descricao)}</ProductDescription>`);
      partes.push(`            <Quantity>${(l.quantidade_milesimos / 1000).toFixed(3)}</Quantity>`);
      partes.push(`            <UnitOfMeasure>${escXml(l.unidade)}</UnitOfMeasure>`);
      partes.push(`            <UnitPrice>${fmtValor(l.preco_unitario_centavos)}</UnitPrice>`);
      partes.push(`            <TaxPointDate>${fmtData(d.data_emissao)}</TaxPointDate>`);
      partes.push(`            <Description>${escXml(l.descricao)}</Description>`);
      partes.push(`            <CreditAmount>${fmtValor(l.total_centavos)}</CreditAmount>`);
      partes.push(`            <Tax>`);
      partes.push(`              <TaxType>IVA</TaxType>`);
      partes.push(`              <TaxCountryRegion>AO</TaxCountryRegion>`);
      partes.push(`              <TaxCode>${escXml(l.regime_codigo || "ISE")}</TaxCode>`);
      partes.push(`              <TaxPercentage>${Number(l.taxa_imposto).toFixed(2)}</TaxPercentage>`);
      partes.push(`            </Tax>`);
      partes.push(`            <SettlementAmount>${fmtValor(l.total_centavos)}</SettlementAmount>`);
      partes.push(`          </InvoiceLine>`);
      lineNo++;
    }
    partes.push(`        </LineSummary>`);
    partes.push(`        <DocumentTotals>`);
    partes.push(`          <TaxPayable>${fmtValor(d.imposto_centavos)}</TaxPayable>`);
    partes.push(`          <NetTotal>${fmtValor(d.subtotal_centavos)}</NetTotal>`);
    partes.push(`          <GrossTotal>${fmtValor(d.total_centavos)}</GrossTotal>`);
    partes.push(`        </DocumentTotals>`);
    partes.push(`      </Invoice>`);
  }

  partes.push(`    </SalesInvoices>`);
  partes.push(`  </SourceDocuments>`);

  partes.push(`</AuditFile>`);

  const xml = partes.join("\n");
  const hash = crypto.createHash("sha256").update(xml).digest("hex");

  return {
    xml,
    hash,
    validacao,
    totalDocumentos: docs.length,
    totalValor: totalCredito,
  };
}

/**
 * Inventário SAF-T (tipo I) — pré-visualização técnica.
 *
 * As quantidades são calculadas exclusivamente a partir dos movimentos de
 * stock registados até à data de referência. Não são criados movimentos nem
 * valores para preencher lacunas. O método de custeio segue a configuração
 * existente da empresa (`configuracoes_compras.metodo_custo`).
 */
function codigoProdutoSaft(m) {
  return String(m.codigo_interno || m.codigo_barras || m.id || "").trim();
}

function recolherInventario(empresaId, dataReferencia) {
  const configuracao = get(
    `SELECT metodo_custo FROM configuracoes_compras WHERE empresa_id = ?`,
    [empresaId],
  );
  const metodoCusto = configuracao?.metodo_custo === "ultimo" ? "ultimo" : "medio";

  const lotes = all(
    `SELECT l.id AS lote_id, l.medicamento_id, l.numero_lote, l.data_validade,
            l.data_entrada, l.criado_em, l.preco_compra_centavos,
            m.codigo_interno, m.codigo_barras, m.nome, m.apresentacao, m.dosagem,
            m.forma_farmaceutica, m.unidade, m.preco_compra_centavos AS preco_compra_produto,
            SUM(ms.quantidade) AS quantidade
       FROM movimentos_stock ms
       JOIN lotes l ON l.id = ms.lote_id
       JOIN medicamentos m ON m.id = ms.medicamento_id
      WHERE ms.empresa_id = ? AND date(ms.criado_em) <= date(?)
      GROUP BY l.id
     HAVING SUM(ms.quantidade) > 0
      ORDER BY m.nome, l.data_validade, l.numero_lote`,
    [empresaId, dataReferencia],
  );

  const porProduto = new Map();
  for (const lote of lotes) {
    const quantidade = Number(lote.quantidade) || 0;
    if (quantidade <= 0) continue;
    const chave = lote.medicamento_id;
    if (!porProduto.has(chave)) {
      porProduto.set(chave, {
        medicamento_id: chave,
        codigo: codigoProdutoSaft(lote),
        codigo_interno: lote.codigo_interno,
        codigo_barras: lote.codigo_barras,
        descricao: lote.nome,
        apresentacao: lote.apresentacao,
        dosagem: lote.dosagem,
        forma_farmaceutica: lote.forma_farmaceutica,
        unidade: lote.unidade || "UN",
        quantidade: 0,
        lotes: [],
      });
    }
    const produto = porProduto.get(chave);
    produto.quantidade += quantidade;
    produto.lotes.push(lote);
  }

  const linhas = [...porProduto.values()].map((produto) => {
    let valorCentavos = 0;
    let custoUnitarioCentavos = 0;
    if (metodoCusto === "ultimo") {
      const ultimo = [...produto.lotes].sort((a, b) => {
        const dataA = String(a.data_entrada || a.criado_em || "");
        const dataB = String(b.data_entrada || b.criado_em || "");
        return dataB.localeCompare(dataA);
      })[0];
      custoUnitarioCentavos = Number(ultimo?.preco_compra_centavos || ultimo?.preco_compra_produto || 0);
      valorCentavos = Math.round(produto.quantidade * custoUnitarioCentavos);
    } else {
      const total = produto.lotes.reduce((soma, lote) => {
        const custo = Number(lote.preco_compra_centavos || lote.preco_compra_produto || 0);
        return soma + Number(lote.quantidade) * custo;
      }, 0);
      valorCentavos = Math.round(total);
      custoUnitarioCentavos = produto.quantidade > 0 ? Math.round(total / produto.quantidade) : 0;
    }
    return {
      ...produto,
      custo_unitario_centavos: custoUnitarioCentavos,
      valor_centavos: valorCentavos,
    };
  }).sort((a, b) => String(a.descricao).localeCompare(String(b.descricao)));

  return {
    metodoCusto,
    metodoCodigo: metodoCusto === "ultimo" ? "UL" : "CMP",
    linhas,
    totalProdutos: linhas.length,
    totalUnidades: linhas.reduce((soma, l) => soma + l.quantidade, 0),
    totalValorCentavos: linhas.reduce((soma, l) => soma + l.valor_centavos, 0),
  };
}

export function validarInventarioSaft(empresaId, dataReferencia) {
  const erros = [];
  const avisos = [];
  const contribuinte = get(`SELECT * FROM contribuintes_fiscais WHERE empresa_id = ?`, [empresaId]);
  const empresa = get(`SELECT * FROM empresas WHERE id = ?`, [empresaId]);

  if (!contribuinte) erros.push("Cadastro fiscal do contribuinte inexistente.");
  else {
    if (!contribuinte.denominacao_social) erros.push("Denominação social em falta.");
    if (!contribuinte.nif) erros.push("NIF em falta.");
    if (!contribuinte.sede_fiscal) erros.push("Sede fiscal em falta.");
  }
  if (!empresa) erros.push("Empresa inexistente.");
  if (!dataReferencia) erros.push("Data de referência do inventário em falta.");

  const inventario = recolherInventario(empresaId, dataReferencia);
  for (const linha of inventario.linhas) {
    if (!linha.codigo_interno && !linha.codigo_barras) {
      avisos.push(`${linha.descricao}: código interno e código de barras em falta; usado o identificador interno do sistema.`);
    }
    if (!linha.unidade) erros.push(`${linha.descricao}: unidade de medida em falta.`);
    if (!Number.isFinite(Number(linha.quantidade)) || Number(linha.quantidade) < 0) {
      erros.push(`${linha.descricao}: quantidade de existência inválida.`);
    }
    if (!Number.isFinite(Number(linha.valor_centavos)) || Number(linha.valor_centavos) < 0) {
      erros.push(`${linha.descricao}: valor de existência inválido.`);
    }
  }
  if (inventario.linhas.length === 0) {
    avisos.push("Sem existências positivas na data de referência; o ficheiro será gerado vazio.");
  }

  return {
    ok: erros.length === 0,
    erros,
    avisos,
    dataReferencia,
    metodoCusto: inventario.metodoCusto,
    metodoCodigo: inventario.metodoCodigo,
    linhas: inventario.linhas,
    totalProdutos: inventario.totalProdutos,
    totalUnidades: inventario.totalUnidades,
    totalValorCentavos: inventario.totalValorCentavos,
    aviso:
      "Pré-visualização técnica do inventário SAF-T. Não constitui certificação, assinatura, validação ou submissão à AGT.",
  };
}

/** Gera XML de inventário SAF-T (tipo I) a partir de existências reais. */
export function gerarSaftInventario(empresaId, dataReferencia) {
  const validacao = validarInventarioSaft(empresaId, dataReferencia);
  const empresa = get(`SELECT * FROM empresas WHERE id = ?`, [empresaId]);
  const contribuinte = get(`SELECT * FROM contribuintes_fiscais WHERE empresa_id = ?`, [empresaId]);
  const softwareNome = contribuinte?.software_nome || "LUGAFARMA";
  const softwareVersao = contribuinte?.software_versao || "1.0.0";
  const fiscalYear = String(dataReferencia || "").slice(0, 4);

  const partes = [];
  partes.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  partes.push(`<AuditFile xmlns="${NAMESPACE}">`);
  partes.push(`  <Header>`);
  partes.push(`    <AuditFileVersion>${VERSAO_FICHEIRO}</AuditFileVersion>`);
  partes.push(`    <CompanyID>${escXml(contribuinte?.nif || empresa?.nif || "")}</CompanyID>`);
  partes.push(`    <TaxRegistrationNumber>${escXml(contribuinte?.nif || "")}</TaxRegistrationNumber>`);
  partes.push(`    <CompanyName>${escXml(contribuinte?.denominacao_social || empresa?.nome || "")}</CompanyName>`);
  partes.push(`    <BusinessName>${escXml(contribuinte?.denominacao_social || empresa?.nome || "")}</BusinessName>`);
  partes.push(`    <CompanyAddress>`);
  partes.push(`      <StreetName>${escXml(contribuinte?.sede_fiscal || "")}</StreetName>`);
  partes.push(`      <City>${escXml(contribuinte?.sede_fiscal || "")}</City>`);
  partes.push(`      <PostalCode></PostalCode>`);
  partes.push(`      <Country>AO</Country>`);
  partes.push(`    </CompanyAddress>`);
  partes.push(`    <FiscalYear>${fiscalYear}</FiscalYear>`);
  partes.push(`    <StartDate>${dataReferencia}</StartDate>`);
  partes.push(`    <EndDate>${dataReferencia}</EndDate>`);
  partes.push(`    <CurrencyCode>AOA</CurrencyCode>`);
  partes.push(`    <DateCreated>${fmtData(agoraISO())}</DateCreated>`);
  partes.push(`    <SoftwareCompanyName>LUGAFARMA</SoftwareCompanyName>`);
  partes.push(`    <SoftwareID>${escXml(softwareNome)}</SoftwareID>`);
  partes.push(`    <SoftwareVersion>${escXml(softwareVersao)}</SoftwareVersion>`);
  partes.push(`    <ProductID>LUGAFARMA</ProductID>`);
  partes.push(`    <ProductVersion>${escXml(softwareVersao)}</ProductVersion>`);
  partes.push(`    <InventoryValuationMethod>${validacao.metodoCodigo}</InventoryValuationMethod>`);
  partes.push(`  </Header>`);

  partes.push(`  <MasterFiles>`);
  partes.push(`    <Products>`);
  for (const linha of validacao.linhas) {
    partes.push(`      <Product>`);
    partes.push(`        <ProductCode>${escXml(linha.codigo)}</ProductCode>`);
    partes.push(`        <ProductDescription>${escXml(linha.descricao)}</ProductDescription>`);
    partes.push(`        <ProductNumberCode>${escXml(linha.codigo_barras || linha.codigo)}</ProductNumberCode>`);
    partes.push(`        <ProductType>M</ProductType>`);
    partes.push(`        <UnitOfMeasure>${escXml(linha.unidade || "UN")}</UnitOfMeasure>`);
    partes.push(`      </Product>`);
  }
  partes.push(`    </Products>`);
  partes.push(`  </MasterFiles>`);

  partes.push(`  <SourceDocuments>`);
  partes.push(`    <Inventories>`);
  partes.push(`      <NumberOfEntries>${validacao.totalProdutos}</NumberOfEntries>`);
  for (const linha of validacao.linhas) {
    partes.push(`      <Inventory>`);
    partes.push(`        <ProductCode>${escXml(linha.codigo)}</ProductCode>`);
    partes.push(`        <ProductDescription>${escXml(linha.descricao)}</ProductDescription>`);
    partes.push(`        <ProductNumberCode>${escXml(linha.codigo_barras || linha.codigo)}</ProductNumberCode>`);
    partes.push(`        <ProductType>M</ProductType>`);
    partes.push(`        <InventoryQuantity>${Number(linha.quantidade).toFixed(3)}</InventoryQuantity>`);
    partes.push(`        <UnitOfMeasure>${escXml(linha.unidade || "UN")}</UnitOfMeasure>`);
    partes.push(`        <InventoryValue>${fmtValor(linha.valor_centavos)}</InventoryValue>`);
    partes.push(`      </Inventory>`);
  }
  partes.push(`    </Inventories>`);
  partes.push(`  </SourceDocuments>`);
  partes.push(`</AuditFile>`);

  const xml = partes.join("\n");
  const hash = crypto.createHash("sha256").update(xml).digest("hex");
  return {
    xml,
    hash,
    validacao,
    totalProdutos: validacao.totalProdutos,
    totalValor: validacao.totalValorCentavos,
    linhas: validacao.linhas,
    metodoCusto: validacao.metodoCusto,
  };
}

export function registarExportacao({
  empresaId, tipo, periodoInicio, periodoFim, estabelecimentoId, xml, hash, validacao,
  utilizador, totalValor = 0, ficheiroNome = null,
}) {
  const id = novoId();
  run(
    `INSERT INTO saft_exportacoes
       (id, empresa_id, tipo, periodo_inicio, periodo_fim, estabelecimento_id, ficheiro_nome, ficheiro_hash, estado, validacao_ok, erros_json, avisos_json, total_documentos, total_valor, utilizador_id, utilizador_nome)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id, empresaId, tipo, periodoInicio, periodoFim, estabelecimentoId ?? null, ficheiroNome, hash,
      validacao.ok ? "validado" : "erro",
      validacao.ok ? 1 : 0,
      JSON.stringify(validacao.erros),
      JSON.stringify(validacao.avisos),
      validacao.totalDocumentos ?? validacao.totalProdutos ?? 0,
      totalValor, utilizador?.id ?? null, utilizador?.nome ?? null,
    ],
  );
  run(
    `INSERT INTO saft_exportacoes_eventos (id, exportacao_id, empresa_id, acao, detalhe) VALUES (?,?,?,?,?)`,
    [novoId(), id, empresaId, "gerar", `Gerado SAF-T ${tipo} ${periodoInicio}..${periodoFim}`],
  );
  return id;
}

export function listarExportacoes(empresaId, filtros = {}) {
  let sql = `SELECT * FROM saft_exportacoes WHERE empresa_id = ?`;
  const params = [empresaId];
  if (filtros.tipo) { sql += ` AND tipo = ?`; params.push(filtros.tipo); }
  sql += ` ORDER BY criado_em DESC LIMIT ?`;
  params.push(filtros.limite ?? 50);
  return all(sql, params);
}

export function obterExportacao(id, empresaId) {
  return get(`SELECT * FROM saft_exportacoes WHERE id = ? AND empresa_id = ?`, [id, empresaId]);
}
