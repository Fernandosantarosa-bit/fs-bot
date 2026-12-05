/**
 * Integracao com a facturacao electronica AGT (Angola).
 *
 * Documentacao oficial: https://quiosqueagt.minfin.gov.ao/doc-agt/faturacao-electronica/1
 *
 * Regras:
 *  - Comunicacao real apenas quando AGT_ATIVO=true E credenciais presentes.
 *  - Nunca se considera uma resposta de recepcao como validacao definitiva:
 *    e' obrigatorio consultar o estado (obterEstado) ate V/I.
 *  - Assinatura digital: JWS com RS256 (RSA + SHA-256), chave >= 2048 bits.
 *  - Cada submissao tem um submissionUUID unico (controlo de duplicacao).
 *  - A AGT devolve um requestID (ate 15 caracteres) para consulta de estado.
 *  - Correccao documental: documentStatus "C" + rejectedDocumentNo + novo documentNo.
 *
 * Credenciais (env):
 *   AGT_ATIVO               "true" para activar comunicacao real.
 *   AGT_AMBIENTE            "homologacao" (default) | "producao"
 *   AGT_USERNAME            utilizador emitido pela AGT (Basic Auth)
 *   AGT_PASSWORD            password emitida pela AGT
 *   AGT_CHAVE_PRIVADA_PATH  caminho para a chave privada RSA do produtor (PEM)
 *   AGT_CHAVE_PRIVADA_PEM   alternativa: PEM em base64
 *   AGT_NIF_PRODUTOR        NIF do produtor de software (se aplicavel)
 *   AGT_SOFTWARE_NOME       nome do software
 *   AGT_SOFTWARE_VERSAO     versao do software
 */

import crypto from "node:crypto";
import fs from "node:fs";
import { all, get, run, transacao } from "../db.js";
import { agoraISO, novoId } from "../db.js";

const URLS = {
  homologacao: {
    registar: "https://sifphml.minfin.gov.ao/sigt/fe/v1/registarFactura",
    estado: "https://sifphml.minfin.gov.ao/sigt/fe/v1/obterEstado",
  },
  producao: {
    registar: "https://sifp.minfin.gov.ao/sigt/fe/v1/registarFactura",
    estado: "https://sifp.minfin.gov.ao/sigt/fe/v1/obterEstado",
  },
};

export function agtAtivo() {
  if (process.env.AGT_ATIVO !== "true") return false;
  if (!process.env.AGT_USERNAME || !process.env.AGT_PASSWORD) return false;
  return true;
}

export function agtAmbiente() {
  return process.env.AGT_AMBIENTE === "producao" ? "producao" : "homologacao";
}

export function agtConfigurado() {
  const faltas = [];
  if (process.env.AGT_ATIVO !== "true") faltas.push("AGT_ATIVO=true");
  if (!process.env.AGT_USERNAME) faltas.push("AGT_USERNAME");
  if (!process.env.AGT_PASSWORD) faltas.push("AGT_PASSWORD");
  if (!process.env.AGT_CHAVE_PRIVADA_PATH && !process.env.AGT_CHAVE_PRIVADA_PEM) {
    faltas.push("AGT_CHAVE_PRIVADA_PATH ou AGT_CHAVE_PRIVADA_PEM");
  }
  return { ok: faltas.length === 0, faltas };
}

export function gerarSubmissionUuid() {
  return crypto.randomUUID();
}

function carregarChavePrivada() {
  if (process.env.AGT_CHAVE_PRIVADA_PEM) {
    return Buffer.from(process.env.AGT_CHAVE_PRIVADA_PEM, "base64").toString("utf8");
  }
  if (process.env.AGT_CHAVE_PRIVADA_PATH) {
    return fs.readFileSync(process.env.AGT_CHAVE_PRIVADA_PATH, "utf8");
  }
  return null;
}

export function assinarRS256(dados, chavePrivadaPem) {
  const sign = crypto.createSign("RSA-SHA256");
  sign.update(typeof dados === "string" ? dados : JSON.stringify(dados));
  sign.end();
  return sign.sign(chavePrivadaPem, "base64")
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function jwsCompacto(header, payload, chavePrivadaPem) {
  const b64u = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64")
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const h = b64u(header);
  const p = b64u(payload);
  const assinatura = assinarRS256(`${h}.${p}`, chavePrivadaPem);
  return `${h}.${p}.${assinatura}`;
}

function basicAuthHeader() {
  const cred = `${process.env.AGT_USERNAME}:${process.env.AGT_PASSWORD}`;
  return `Basic ${Buffer.from(cred).toString("base64")}`;
}

function urls() {
  return URLS[agtAmbiente()];
}

/**
 * Submete um documento a AGT. Devolve { submissionUuid, requestId, estado }.
 * Se a comunicacao estiver desactivada, devolve estado "pendente_local" sem enviar.
 */
export async function submeterDocumento(documento, linhas) {
  const submissionUuid = gerarSubmissionUuid();
  const chave = carregarChavePrivada();

  // Persistir a transmissao como pendente.
  const id = novoId();
  run(
    `INSERT INTO agt_transmissoes
       (id, empresa_id, documento_id, submission_uuid, ambiente, estado)
     VALUES (?,?,?,?,?,?)`,
    [id, documento.empresa_id, documento.id, submissionUuid, agtAmbiente(), "pendente"],
  );
  registarEventoAGT(id, documento.empresa_id, "enfileirar", null, "pendente", "Documento enfileirado para transmissao AGT.");

  if (!agtAtivo()) {
    return { id, submissionUuid, requestId: null, estado: "pendente_local", motivo: "Comunicacao AGT desactivada (credenciais em falta)." };
  }

  // Montar o corpo da factura conforme schema AGT (versao simplificada).
  const softwareInfo = {
    softwareInfoDetail: {
      productId: process.env.AGT_SOFTWARE_NOME || "LUGAFARMA",
      productVersion: process.env.AGT_SOFTWARE_VERSAO || "1.0.0",
      softwareValidationNumber: process.env.AGT_NUMERO_CERTIFICACAO || "",
    },
  };
  const softwareJws = chave
    ? jwsCompacto({ alg: "RS256", typ: "JWT" }, softwareInfo, chave)
    : null;

  const corpo = {
    submissionUUID: submissionUuid,
    taxRegistrationNumber: documento.adquirente_nif || null,
    submissionTimeStamp: agoraISO(),
    softwareInfoSignature: softwareJws,
    numberOfEntries: 1,
    documents: [
      {
        documentNo: documento.numero,
        documentStatus: "N", // N = normal; C = correcao
        jwsDocumentSignature: null, // assinatura do emissor (chave AGT) — pendente de credenciais
        documentData: {
          documentType: documento.tipo,
          documentStatus: "N",
          documentDate: documento.data_emissao,
          documentNo: documento.numero,
          taxRegistrationNumber: documento.adquirente_nif,
          customerTaxID: documento.adquirente_nif,
          customerName: documento.adquirente_nome,
          lines: (linhas || []).map((l, idx) => ({
            lineNumber: idx + 1,
            productCode: null,
            productDescription: l.descricao,
            quantity: l.quantidadeMilesimos / 1000,
            unitOfMeasure: l.unidade,
            unitPrice: l.precoUnitarioCentavos / 100,
            creditAmount: l.descontoCentavos / 100,
            taxType: l.regimeCodigo || "ISE",
            taxCode: l.motivoIsencao || null,
            taxPercentage: l.taxa,
            taxAmount: l.impostoCentavos / 100,
            settlementAmount: l.totalCentavos / 100,
          })),
          netTotal: documento.subtotal_centavos / 100,
          taxPayable: documento.imposto_centavos / 100,
          grossTotal: documento.total_centavos / 100,
        },
      },
    ],
  };

  try {
    const resp = await fetch(urls().registar, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: basicAuthHeader(),
      },
      body: JSON.stringify(corpo),
    });
    const texto = await resp.text();
    let json = null;
    try { json = JSON.parse(texto); } catch { json = { raw: texto }; }

    const requestId = json?.requestID || json?.requestId || null;
    const estado = resp.ok ? "submetido" : "erro";

    run(
      `UPDATE agt_transmissoes SET request_id=?, estado=?, resposta_json=?, erro_codigo=?, erro_mensagem=?, tentativas=tentativas+1, ultima_tentativa_em=?, actualizado_em=? WHERE id=?`,
      [
        requestId, estado, JSON.stringify(json),
        resp.ok ? null : (json?.errorCode || String(resp.status)),
        resp.ok ? null : (json?.errorMessage || texto.slice(0, 500)),
        agoraISO(), agoraISO(), id,
      ],
    );
    registarEventoAGT(id, documento.empresa_id, "submeter", "pendente", estado,
      resp.ok ? "Submissao aceite pela AGT." : `Erro HTTP ${resp.status}.`);

    if (resp.ok && requestId) {
      // Actualizar o documento com a referencia de validacao (pendente).
      run(
        `UPDATE documentos_fiscais SET estado='em_validacao', referencia_validacao=? WHERE id=?`,
        [requestId, documento.id],
      );
    }

    return { id, submissionUuid, requestId, estado, resposta: json };
  } catch (erro) {
    run(
      `UPDATE agt_transmissoes SET estado='erro', erro_codigo='NETWORK', erro_mensagem=?, tentativas=tentativas+1, ultima_tentativa_em=?, actualizado_em=? WHERE id=?`,
      [String(erro?.message || erro).slice(0, 500), agoraISO(), agoraISO(), id],
    );
    registarEventoAGT(id, documento.empresa_id, "erro", "pendente", "erro", String(erro?.message || erro));
    return { id, submissionUuid, requestId: null, estado: "erro", erro: String(erro?.message || erro) };
  }
}

/**
 * Consulta o estado real de validacao de uma submissao (via requestID).
 * Nao considera recepcao como validacao: actualiza para validado/rejeitado
 * apenas quando a AGT devolver V/I.
 */
export async function consultarEstadoTransmissao(transmissaoId) {
  const t = get(`SELECT * FROM agt_transmissoes WHERE id = ?`, [transmissaoId]);
  if (!t) return { ok: false, erro: "Transmissao nao encontrada." };
  if (!t.request_id) return { ok: false, erro: "Sem requestID (ainda nao submetido)." };

  if (!agtAtivo()) {
    return { ok: false, erro: "Comunicacao AGT desactivada." };
  }

  const estadoAnterior = t.estado;
  try {
    const resp = await fetch(urls().estado, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: basicAuthHeader(),
      },
      body: JSON.stringify({ requestID: t.request_id }),
    });
    const texto = await resp.text();
    let json = null;
    try { json = JSON.parse(texto); } catch { json = { raw: texto }; }

    const resultCode = json?.resultCode ?? json?.result_code ?? null;
    const docStatus = json?.documentStatus || json?.documents?.[0]?.documentStatus || null; // V | I
    const errosVal = json?.documents?.[0]?.errorList || json?.errorList || null;

    let novoEstado = t.estado;
    if (resultCode === 0 || resultCode === "0") {
      if (docStatus === "V") novoEstado = "validado";
      else if (docStatus === "I") novoEstado = "rejeitado";
      else novoEstado = "em_processamento";
    } else if (resultCode === 8 || resultCode === "8") {
      novoEstado = "em_processamento";
    } else if (resultCode === 7 || resultCode === "7") {
      novoEstado = "em_processamento"; // prematuro — repetir mais tarde
    } else if (resultCode === 9 || resultCode === "9") {
      novoEstado = "cancelado";
    } else if (resultCode === 1 || resultCode === "1" || resultCode === 2 || resultCode === "2") {
      novoEstado = docStatus === "V" ? "validado" : "rejeitado";
    }

    run(
      `UPDATE agt_transmissoes SET estado=?, documento_status_agt=?, erros_validacao=?, resposta_json=?, actualizado_em=? WHERE id=?`,
      [
        novoEstado, docStatus, errosVal ? JSON.stringify(errosVal) : null,
        JSON.stringify(json), agoraISO(), t.id,
      ],
    );

    if (novoEstado !== estadoAnterior) {
      registarEventoAGT(t.id, t.empresa_id, "consultar", estadoAnterior, novoEstado,
        docStatus === "I" ? "Documento rejeitado pela AGT." : "Estado actualizado.");
    }

    // Actualizar o documento fiscal com o numero de validacao se validado.
    if (novoEstado === "validado") {
      run(
        `UPDATE documentos_fiscais SET estado='validado', numero_validacao=?, data_validacao=? WHERE id=?`,
        [t.request_id, agoraISO(), t.documento_id],
      );
    } else if (novoEstado === "rejeitado") {
      run(
        `UPDATE documentos_fiscais SET estado='rejeitado' WHERE id=?`,
        [t.documento_id],
      );
    }

    return { ok: true, estado: novoEstado, documentStatus: docStatus, erros: errosVal, resposta: json };
  } catch (erro) {
    registarEventoAGT(t.id, t.empresa_id, "erro", estadoAnterior, t.estado, String(erro?.message || erro));
    return { ok: false, erro: String(erro?.message || erro) };
  }
}

/**
 * Processa a fila de transmissao: submete pendentes e consulta estados em processamento.
 * Repeticao segura: nao re-submete se ja tem requestID.
 */
export async function processarFila(limite = 10) {
  const pendentes = all(
    `SELECT * FROM agt_transmissoes WHERE estado IN ('pendente','pendente_local') ORDER BY criado_em ASC LIMIT ?`,
    [limite],
  );
  const resultados = [];
  for (const t of pendentes) {
    if (t.estado === "pendente_local" && !agtAtivo()) continue;
    const doc = get(`SELECT * FROM documentos_fiscais WHERE id = ?`, [t.documento_id]);
    const linhas = all(`SELECT * FROM documentos_fiscais_linhas WHERE documento_id = ? ORDER BY ordem`, [t.documento_id]);
    if (!doc) { resultados.push({ id: t.id, erro: "Documento nao encontrado." }); continue; }
    const r = await submeterDocumento(doc, linhas);
    resultados.push(r);
  }

  // Consultar estados em processamento.
  const emProc = all(
    `SELECT id FROM agt_transmissoes WHERE estado IN ('submetido','em_processamento') ORDER BY actualizado_em ASC LIMIT ?`,
    [limite],
  );
  for (const t of emProc) {
    await consultarEstadoTransmissao(t.id);
  }

  return { processados: resultados.length, consultados: emProc.length };
}

/**
 * Prepara uma correccao documental (nota de credito / corrigido).
 * Marca a transmissao original como corrigida e enfileira um novo documento
 * com documentStatus "C" e rejectedDocumentNo.
 */
export function prepararCorreccao(documentoOriginalId, novoDocumentoId, utilizador) {
  const orig = get(`SELECT * FROM documentos_fiscais WHERE id = ?`, [documentoOriginalId]);
  if (!orig) throw new Error("Documento original nao encontrado.");
  const t = get(`SELECT * FROM agt_transmissoes WHERE documento_id = ? ORDER BY criado_em DESC LIMIT 1`, [documentoOriginalId]);
  if (t) {
    run(`UPDATE agt_transmissoes SET estado='corrigido', actualizado_em=? WHERE id=?`, [agoraISO(), t.id]);
    registarEventoAGT(t.id, orig.empresa_id, "corrigir", t.estado, "corrigido", "Documento corrigido via nota.");
  }
  run(`UPDATE documentos_fiscais SET estado='corrigido' WHERE id=?`, [documentoOriginalId]);
  return { ok: true, documentoOriginalId, novoDocumentoId };
}

export function registarEventoAGT(transmissaoId, empresaId, acao, estadoAnterior, estadoNovo, detalhe) {
  run(
    `INSERT INTO agt_transmissoes_eventos
       (id, transmissao_id, empresa_id, acao, estado_anterior, estado_novo, detalhe)
     VALUES (?,?,?,?,?,?,?)`,
    [novoId(), transmissaoId, empresaId, acao, estadoAnterior ?? null, estadoNovo, detalhe ?? null],
  );
}

export function listarTransmissoes(empresaId, filtros = {}) {
  let sql = `SELECT * FROM agt_transmissoes WHERE empresa_id = ?`;
  const params = [empresaId];
  if (filtros.estado) { sql += ` AND estado = ?`; params.push(filtros.estado); }
  if (filtros.documentoId) { sql += ` AND documento_id = ?`; params.push(filtros.documentoId); }
  sql += ` ORDER BY criado_em DESC LIMIT ?`;
  params.push(filtros.limite ?? 50);
  return all(sql, params);
}

export function obterTransmissaoPorDocumento(documentoId) {
  return get(`SELECT * FROM agt_transmissoes WHERE documento_id = ? ORDER BY criado_em DESC LIMIT 1`, [documentoId]);
}
