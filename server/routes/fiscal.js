import crypto from "node:crypto";
import { Router } from "express";
import { all, get, agoraISO, run, transacao } from "../db.js";
import { exigirPermissao } from "../auth.js";
import { assegurar, erro400, erro404, erro409, texto, dataISO } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import {
  TIPOS_DOCUMENTO, ESTADOS_DOCUMENTO, ESTADOS_CONTRIBUINTE,
  calcularTotais, contribuinteDaEmpresa, exigirContribuinteCompleto, hashDoDocumento,
  registarEvento, reservarNumero, tipoValido, transacao as _t, transicaoPermitida, ultimoHash,
} from "../services/fiscal.js";

const router = Router();

const erros = (fn) => assegurar(fn);

function exigirEmpresa(req) {
  if (!req.auth?.empresaId) throw erro400("Sessao sem empresa associada.");
  return req.auth.empresaId;
}

/* ------------------------------- CONTRIBUINTE ----------------------------- */

router.get("/fiscal/contribuinte", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const contribuinte = contribuinteDaEmpresa(empresaId);
  const estabelecimentos = all(
    `SELECT * FROM estabelecimentos_fiscais WHERE empresa_id = ? ORDER BY codigo`,
    [empresaId],
  );
  res.json({ dados: contribuinte, estabelecimentos, estados: ESTADOS_CONTRIBUINTE });
}));

router.put("/fiscal/contribuinte", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const corpo = req.body ?? {};
  const campos = {
    denominacao_social: texto(corpo.denominacaoSocial, "denominacaoSocial", { max: 180 }),
    nif: texto(corpo.nif, "nif", { max: 20 }),
    sede_fiscal: texto(corpo.sedeFiscal, "sedeFiscal", { max: 180 }),
    endereco: texto(corpo.endereco, "endereco", { max: 250 }),
    regime_iva: texto(corpo.regimeIva, "regimeIva", { max: 60 }),
    actividade_economica: texto(corpo.actividadeEconomica, "actividadeEconomica", { max: 180 }),
    observacoes: texto(corpo.observacoes, "observacoes", { max: 400 }),
  };
  if (campos.nif && !/^\d{10}$/.test(campos.nif)) {
    throw erro400("O NIF deve ter 10 digitos.");
  }
  const existente = contribuinteDaEmpresa(empresaId);
  const estado = corpo.estadoValidacao
    ? texto(corpo.estadoValidacao, "estadoValidacao", { max: 30 })
    : existente?.estado_validacao ?? "nao_submetido";
  if (!ESTADOS_CONTRIBUINTE.includes(estado)) throw erro400("Estado de validacao invalido.");
  const numeroCertificado = texto(corpo.numeroCertificado, "numeroCertificado", { max: 60 });
  const dataCertificacao = dataISO(corpo.dataCertificacao, "dataCertificacao");
  if (estado === "validado" && (!numeroCertificado || !dataCertificacao)) {
    throw erro409(
      "Nao e possivel marcar o software como validado sem referencia oficial: indique o numero de certificacao e a data comunicados pela AGT.",
    );
  }
  if (existente) {
    run(
      `UPDATE contribuintes_fiscais SET denominacao_social = ?, nif = ?, sede_fiscal = ?, endereco = ?,
         regime_iva = ?, actividade_economica = ?, estado_validacao = ?, numero_certificado = ?,
         data_certificacao = ?, observacoes = ?, actualizado_em = ?
       WHERE empresa_id = ?`,
      [
        campos.denominacao_social ?? existente.denominacao_social,
        campos.nif ?? existente.nif,
        campos.sede_fiscal ?? existente.sede_fiscal,
        campos.endereco ?? existente.endereco,
        campos.regime_iva ?? existente.regime_iva,
        campos.actividade_economica ?? existente.actividade_economica,
        estado, numeroCertificado ?? existente.numero_certificado,
        dataCertificacao ?? existente.data_certificacao,
        campos.observacoes ?? existente.observacoes, agoraISO(), empresaId,
      ],
    );
  } else {
    run(
      `INSERT INTO contribuintes_fiscais (empresa_id, denominacao_social, nif, sede_fiscal, endereco,
         regime_iva, actividade_economica, estado_validacao, numero_certificado, data_certificacao, observacoes)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [
        empresaId, campos.denominacao_social, campos.nif, campos.sede_fiscal, campos.endereco,
        campos.regime_iva, campos.actividade_economica, estado, numeroCertificado, dataCertificacao,
        campos.observacoes,
      ],
    );
  }
  auditar(req, { acao: "actualizar", entidade: "contribuinte_fiscal", entidadeId: empresaId });
  res.json({ dados: contribuinteDaEmpresa(empresaId) });
}));

/* ----------------------------- ESTABELECIMENTOS ---------------------------- */

router.get("/fiscal/estabelecimentos", exigirPermissao("fiscal:ler"), erros((req, res) => {
  res.json({
    dados: all(
      `SELECT e.*, f.nome AS filial_nome FROM estabelecimentos_fiscais e
         LEFT JOIN filiais f ON f.id = e.filial_id
        WHERE e.empresa_id = ? ORDER BY e.codigo`,
      [exigirEmpresa(req)],
    ),
  });
}));

router.post("/fiscal/estabelecimentos", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const codigo = texto(req.body?.codigo, "codigo", { obrigatorio: true, max: 20 });
  const designacao = texto(req.body?.designacao, "designacao", { obrigatorio: true, max: 160 });
  const id = crypto.randomUUID().replace(/-/g, "");
  run(
    `INSERT INTO estabelecimentos_fiscais (id, empresa_id, filial_id, codigo, designacao, endereco, nif)
     VALUES (?,?,?,?,?,?,?)`,
    [id, empresaId, req.body?.filialId ?? null, codigo, designacao,
      texto(req.body?.endereco, "endereco", { max: 250 }), texto(req.body?.nif, "nif", { max: 20 })],
  );
  auditar(req, { acao: "criar", entidade: "estabelecimento_fiscal", entidadeId: id });
  res.status(201).json({ dados: get(`SELECT * FROM estabelecimentos_fiscais WHERE id = ?`, [id]) });
}));

router.patch("/fiscal/estabelecimentos/:id", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const existente = get(
    `SELECT * FROM estabelecimentos_fiscais WHERE id = ? AND empresa_id = ?`,
    [req.params.id, empresaId],
  );
  if (!existente) throw erro404("Estabelecimento nao encontrado.");
  run(
    `UPDATE estabelecimentos_fiscais SET designacao = ?, endereco = ?, nif = ?, activo = ? WHERE id = ?`,
    [
      texto(req.body?.designacao, "designacao", { max: 160 }) ?? existente.designacao,
      texto(req.body?.endereco, "endereco", { max: 250 }) ?? existente.endereco,
      texto(req.body?.nif, "nif", { max: 20 }) ?? existente.nif,
      req.body?.activo === undefined ? existente.activo : req.body.activo ? 1 : 0,
      existente.id,
    ],
  );
  auditar(req, { acao: "actualizar", entidade: "estabelecimento_fiscal", entidadeId: existente.id });
  res.json({ dados: get(`SELECT * FROM estabelecimentos_fiscais WHERE id = ?`, [existente.id]) });
}));

/* -------------------------------- REGIMES -------------------------------- */

router.get("/fiscal/regimes", exigirPermissao("fiscal:ler"), erros((req, res) => {
  res.json({
    dados: all(`SELECT * FROM regimes_fiscais WHERE empresa_id = ? ORDER BY codigo`, [exigirEmpresa(req)]),
  });
}));

router.post("/fiscal/regimes", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const codigo = texto(req.body?.codigo, "codigo", { obrigatorio: true, max: 20 })?.toUpperCase();
  const designacao = texto(req.body?.designacao, "designacao", { obrigatorio: true, max: 120 });
  const taxa = Number(req.body?.taxaPercentagem ?? 0);
  if (!Number.isFinite(taxa) || taxa < 0 || taxa > 100) throw erro400("Taxa invalida.");
  const motivo = texto(req.body?.motivoNaoLiquidacao, "motivoNaoLiquidacao", { max: 180 });
  if (taxa === 0 && !motivo) {
    throw erro400("Uma taxa de 0% exige o motivo legal de nao liquidacao.");
  }
  const id = crypto.randomUUID().replace(/-/g, "");
  run(
    `INSERT INTO regimes_fiscais (id, empresa_id, codigo, designacao, taxa_percentagem, motivo_nao_liquidacao)
     VALUES (?,?,?,?,?,?)`,
    [id, empresaId, codigo, designacao, taxa, motivo],
  );
  auditar(req, { acao: "criar", entidade: "regime_fiscal", entidadeId: id });
  res.status(201).json({ dados: get(`SELECT * FROM regimes_fiscais WHERE id = ?`, [id]) });
}));

router.patch("/fiscal/regimes/:id", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const existente = get(`SELECT * FROM regimes_fiscais WHERE id = ? AND empresa_id = ?`, [req.params.id, empresaId]);
  if (!existente) throw erro404("Regime fiscal nao encontrado.");
  run(`UPDATE regimes_fiscais SET activo = ? WHERE id = ?`, [req.body?.activo ? 1 : 0, existente.id]);
  auditar(req, { acao: "actualizar", entidade: "regime_fiscal", entidadeId: existente.id });
  res.json({ dados: get(`SELECT * FROM regimes_fiscais WHERE id = ?`, [existente.id]) });
}));

/* -------------------------------- SERIES --------------------------------- */

router.get("/fiscal/series", exigirPermissao("fiscal:ler"), erros((req, res) => {
  res.json({
    dados: all(
      `SELECT s.*, e.codigo AS estabelecimento_codigo, e.designacao AS estabelecimento_designacao
         FROM series_fiscais s
         JOIN estabelecimentos_fiscais e ON e.id = s.estabelecimento_id
        WHERE s.empresa_id = ? ORDER BY s.ano DESC, s.tipo_documento, s.prefixo`,
      [exigirEmpresa(req)],
    ),
    tipos: Object.entries(TIPOS_DOCUMENTO).map(([chave, valor]) => ({ chave, ...valor })),
  });
}));

router.post("/fiscal/series", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const tipo = texto(req.body?.tipoDocumento, "tipoDocumento", { obrigatorio: true, max: 40 });
  if (!tipoValido(tipo)) throw erro400("Tipo de documento fiscal invalido.");
  const ano = Number(req.body?.ano ?? new Date().getFullYear());
  const anoActual = new Date().getFullYear();
  if (!Number.isInteger(ano) || ano < anoActual || ano > anoActual + 1) {
    throw erro400(`O ano da serie deve ser ${anoActual} ou ${anoActual + 1}.`);
  }
  const estabelecimento = get(
    `SELECT id FROM estabelecimentos_fiscais WHERE id = ? AND empresa_id = ?`,
    [req.body?.estabelecimentoId, empresaId],
  );
  if (!estabelecimento) throw erro400("Indique um estabelecimento fiscal da empresa.");
  const prefixo = texto(req.body?.prefixo, "prefixo", { obrigatorio: true, max: 12 })?.toUpperCase();
  if (!/^[A-Z0-9]{1,12}$/.test(prefixo)) throw erro400("O prefixo so pode conter letras e digitos.");
  const duplicada = get(
    `SELECT id FROM series_fiscais WHERE empresa_id = ? AND tipo_documento = ? AND ano = ? AND prefixo = ?`,
    [empresaId, tipo, ano, prefixo],
  );
  if (duplicada) throw erro409("Ja existe uma serie com este tipo, ano e prefixo.");
  const id = crypto.randomUUID().replace(/-/g, "");
  run(
    `INSERT INTO series_fiscais (id, empresa_id, estabelecimento_id, tipo_documento, ano, prefixo)
     VALUES (?,?,?,?,?,?)`,
    [id, empresaId, estabelecimento.id, tipo, ano, prefixo],
  );
  auditar(req, { acao: "criar", entidade: "serie_fiscal", entidadeId: id });
  res.status(201).json({ dados: get(`SELECT * FROM series_fiscais WHERE id = ?`, [id]) });
}));

router.patch("/fiscal/series/:id", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const existente = get(`SELECT * FROM series_fiscais WHERE id = ? AND empresa_id = ?`, [req.params.id, empresaId]);
  if (!existente) throw erro404("Serie fiscal nao encontrada.");
  if (req.body?.activo === undefined) throw erro400("Indique se a serie fica activa ou inactiva.");
  run(`UPDATE series_fiscais SET activo = ? WHERE id = ?`, [req.body.activo ? 1 : 0, existente.id]);
  auditar(req, { acao: "actualizar", entidade: "serie_fiscal", entidadeId: existente.id });
  res.json({ dados: get(`SELECT * FROM series_fiscais WHERE id = ?`, [existente.id]) });
}));

/* ------------------------------- DOCUMENTOS ------------------------------- */

function documentoCompleto(empresaId, id) {
  const documento = get(`SELECT * FROM documentos_fiscais WHERE id = ? AND empresa_id = ?`, [id, empresaId]);
  if (!documento) throw erro404("Documento fiscal nao encontrado.");
  return documento;
}

function linhasDoDocumento(id) {
  return all(`SELECT * FROM documentos_fiscais_linhas WHERE documento_id = ? ORDER BY ordem`, [id]);
}

function validarAdquirente(corpo) {
  const nome = texto(corpo?.adquirenteNome, "adquirenteNome", { max: 180 });
  const nif = texto(corpo?.adquirenteNif, "adquirenteNif", { max: 20 });
  if ((nome && !nif) || (!nome && nif)) {
    throw erro400("Indique o nome e o NIF do adquirente em conjunto, ou deixe ambos vazios (consumidor final).");
  }
  if (nif && !/^\d{10}$/.test(nif)) throw erro400("O NIF do adquirente deve ter 10 digitos.");
  return { nome, nif };
}

router.get("/fiscal/documentos", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const filtros = ["empresa_id = ?"];
  const params = [empresaId];
  if (req.query.tipo) { filtros.push("tipo = ?"); params.push(String(req.query.tipo)); }
  if (req.query.estado) { filtros.push("estado = ?"); params.push(String(req.query.estado)); }
  if (req.query.ano) { filtros.push("ano = ?"); params.push(Number(req.query.ano)); }
  res.json({
    dados: all(
      `SELECT * FROM documentos_fiscais WHERE ${filtros.join(" AND ")}
        ORDER BY COALESCE(emitido_em, criado_em) DESC LIMIT 200`,
      params,
    ),
    tipos: Object.entries(TIPOS_DOCUMENTO).map(([chave, valor]) => ({ chave, ...valor })),
    estados: ESTADOS_DOCUMENTO,
  });
}));

router.get("/fiscal/documentos/:id", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const documento = documentoCompleto(empresaId, req.params.id);
  res.json({
    dados: documento,
    linhas: linhasDoDocumento(documento.id),
    eventos: all(
      `SELECT * FROM documentos_fiscais_eventos WHERE documento_id = ? ORDER BY criado_em`,
      [documento.id],
    ),
    contribuinte: contribuinteDaEmpresa(empresaId),
  });
}));

router.post("/fiscal/documentos", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const corpo = req.body ?? {};
  const tipo = texto(corpo.tipo, "tipo", { obrigatorio: true, max: 40 });
  if (!tipoValido(tipo)) throw erro400("Tipo de documento fiscal invalido.");
  const { nome, nif } = validarAdquirente(corpo);
  const totais = calcularTotais(empresaId, corpo.linhas);
  const id = crypto.randomUUID().replace(/-/g, "");
  transacao(() => {
    run(
      `INSERT INTO documentos_fiscais
         (id, empresa_id, filial_id, estabelecimento_id, serie_id, tipo, data_emissao, local_operacao,
          adquirente_nome, adquirente_nif, subtotal_centavos, imposto_centavos, total_centavos,
          motivo_nao_liquidacao, estado, documento_origem_id, utilizador_id, utilizador_nome)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'rascunho', ?,?,?)`,
      [
        id, empresaId, req.auth.filialId, corpo.estabelecimentoId ?? null, corpo.serieId ?? null, tipo,
        dataISO(corpo.dataEmissao, "dataEmissao") ?? new Date().toISOString().slice(0, 10),
        texto(corpo.localOperacao, "localOperacao", { max: 180 }),
        nome, nif, totais.subtotal, totais.imposto, totais.total,
        texto(corpo.motivoNaoLiquidacao, "motivoNaoLiquidacao", { max: 180 }),
        corpo.documentoOrigemId ?? null, req.auth.utilizador.id, req.auth.utilizador.nome,
      ],
    );
    totais.linhas.forEach((linha, indice) => {
      run(
        `INSERT INTO documentos_fiscais_linhas
           (documento_id, ordem, descricao, quantidade_milesimos, unidade, preco_unitario_centavos,
            desconto_centavos, regime_codigo, taxa_imposto, motivo_isencao, base_centavos, imposto_centavos, total_centavos)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          id, indice + 1, linha.descricao, linha.quantidadeMilesimos, linha.unidade,
          linha.precoUnitarioCentavos, linha.descontoCentavos, linha.regimeCodigo, linha.taxa,
          linha.motivoIsencao, linha.baseCentavos, linha.impostoCentavos, linha.totalCentavos,
        ],
      );
    });
    registarEvento({
      documentoId: id, empresaId, acao: "criar_rascunho", estadoNovo: "rascunho", utilizador: req.auth.utilizador,
    });
  });
  auditar(req, { acao: "criar", entidade: "documento_fiscal", entidadeId: id, detalhes: { tipo } });
  res.status(201).json({ dados: documentoCompleto(empresaId, id), linhas: linhasDoDocumento(id) });
}));

router.patch("/fiscal/documentos/:id", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const documento = documentoCompleto(empresaId, req.params.id);
  if (documento.estado !== "rascunho") {
    throw erro409("Documentos emitidos sao imutaveis. Use nota de credito para corrigir.");
  }
  const corpo = req.body ?? {};
  const totais = corpo.linhas ? calcularTotais(empresaId, corpo.linhas) : null;
  const { nome, nif } = validarAdquirente({
    adquirenteNome: corpo.adquirenteNome ?? documento.adquirente_nome,
    adquirenteNif: corpo.adquirenteNif ?? documento.adquirente_nif,
  });
  transacao(() => {
    run(
      `UPDATE documentos_fiscais SET adquirente_nome = ?, adquirente_nif = ?, serie_id = ?,
         estabelecimento_id = ?, local_operacao = ?, subtotal_centavos = ?, imposto_centavos = ?,
         total_centavos = ?, actualizado_em = ? WHERE id = ?`,
      [
        nome, nif, corpo.serieId ?? documento.serie_id, corpo.estabelecimentoId ?? documento.estabelecimento_id,
        texto(corpo.localOperacao, "localOperacao", { max: 180 }) ?? documento.local_operacao,
        totais ? totais.subtotal : documento.subtotal_centavos,
        totais ? totais.imposto : documento.imposto_centavos,
        totais ? totais.total : documento.total_centavos,
        agoraISO(), documento.id,
      ],
    );
    if (totais) {
      run(`DELETE FROM documentos_fiscais_linhas WHERE documento_id = ?`, [documento.id]);
      totais.linhas.forEach((linha, indice) => {
        run(
          `INSERT INTO documentos_fiscais_linhas
             (documento_id, ordem, descricao, quantidade_milesimos, unidade, preco_unitario_centavos,
              desconto_centavos, regime_codigo, taxa_imposto, motivo_isencao, base_centavos, imposto_centavos, total_centavos)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [
            documento.id, indice + 1, linha.descricao, linha.quantidadeMilesimos, linha.unidade,
            linha.precoUnitarioCentavos, linha.descontoCentavos, linha.regimeCodigo, linha.taxa,
            linha.motivoIsencao, linha.baseCentavos, linha.impostoCentavos, linha.totalCentavos,
          ],
        );
      });
    }
  });
  auditar(req, { acao: "actualizar", entidade: "documento_fiscal", entidadeId: documento.id });
  res.json({ dados: documentoCompleto(empresaId, documento.id), linhas: linhasDoDocumento(documento.id) });
}));

/** Emissao: numero sequencial da serie, hash encadeado e historico imutavel. */
function emitirInterno(req, empresaId, documentoId) {
  const contribuinte = exigirContribuinteCompleto(empresaId);
  return transacao(() => {
    const documento = documentoCompleto(empresaId, documentoId);
    if (documento.estado !== "rascunho") {
      throw erro409("Este documento ja foi emitido e nao pode ser reemitido.");
    }
    const linhas = linhasDoDocumento(documento.id);
    if (linhas.length === 0) throw erro400("O documento nao tem linhas.");
    if (!documento.serie_id) throw erro400("Associe uma serie fiscal antes de emitir.");
    const serie = get(`SELECT * FROM series_fiscais WHERE id = ? AND empresa_id = ?`, [documento.serie_id, empresaId]);
    if (!serie) throw erro400("Serie fiscal invalida.");
    if (serie.tipo_documento !== documento.tipo) {
      throw erro400("A serie pertence a outro tipo de documento.");
    }
    if (documento.data_emissao && Number(documento.data_emissao.slice(0, 4)) !== serie.ano) {
      throw erro400(`A data do documento tem de pertencer ao ano da serie (${serie.ano}).`);
    }
    const { sequencial, numero } = reservarNumero(serie.id, empresaId);
    const hashAnterior = ultimoHash(empresaId);
    const emitidoEm = agoraISO();
    const hash = hashDoDocumento(
      {
        empresa: contribuinte.nif,
        tipo: documento.tipo,
        serie: serie.prefixo,
        ano: serie.ano,
        numero: sequencial,
        data: documento.data_emissao,
        adquirente: documento.adquirente_nif,
        total: documento.total_centavos,
        imposto: documento.imposto_centavos,
        moeda: documento.moeda,
      },
      hashAnterior,
    );
    run(
      `UPDATE documentos_fiscais SET serie = ?, numero = ?, numero_sequencial = ?, ano = ?,
         emitido_em = ?, estado = 'emitido', hash_integridade = ?, hash_anterior = ?,
         software_nome = ?, software_versao = ?, local_operacao = COALESCE(local_operacao, ?),
         utilizador_id = ?, utilizador_nome = ?, actualizado_em = ?
       WHERE id = ?`,
      [
        serie.prefixo, numero, sequencial, serie.ano, emitidoEm, hash, hashAnterior,
        contribuinte.software_nome, contribuinte.software_versao,
        documento.local_operacao ?? contribuinte.sede_fiscal,
        req.auth.utilizador.id, req.auth.utilizador.nome, emitidoEm, documento.id,
      ],
    );
    registarEvento({
      documentoId: documento.id, empresaId, acao: "emitir", estadoAnterior: "rascunho",
      estadoNovo: "emitido", utilizador: req.auth.utilizador,
    });
    return { documento, numero };
  });
}

router.post("/fiscal/documentos/:id/emitir", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const resultado = emitirInterno(req, empresaId, req.params.id);
  auditar(req, {
    acao: "emitir", entidade: "documento_fiscal", entidadeId: resultado.documento.id,
    detalhes: { numero: resultado.numero },
  });
  res.json({ dados: documentoCompleto(empresaId, resultado.documento.id), linhas: linhasDoDocumento(resultado.documento.id) });
}));

router.post("/fiscal/documentos/:id/estado", exigirPermissao("fiscal:validar"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const documento = documentoCompleto(empresaId, req.params.id);
  const destino = texto(req.body?.estado, "estado", { obrigatorio: true, max: 30 });
  if (!ESTADOS_DOCUMENTO.includes(destino)) throw erro400("Estado invalido.");
  if (!transicaoPermitida(documento.estado, destino)) {
    throw erro409(`Transicao nao permitida: ${documento.estado} -> ${destino}.`);
  }
  const motivo = texto(req.body?.motivo, "motivo", { max: 300 });
  if (destino === "corrigido" && !motivo) throw erro400("Indique o motivo da correccao.");
  let numeroValidacao = null;
  let dataValidacao = null;
  let referenciaValidacao = null;
  if (destino === "validado") {
    numeroValidacao = texto(req.body?.numeroValidacao, "numeroValidacao", { max: 80 });
    dataValidacao = dataISO(req.body?.dataValidacao, "dataValidacao");
    referenciaValidacao = texto(req.body?.referenciaValidacao, "referenciaValidacao", { max: 180 });
    if (!numeroValidacao || !dataValidacao || !referenciaValidacao) {
      throw erro409(
        "Nao marcamos documentos como validados sem confirmacao da AGT: indique numero de validacao, data e referencia oficial.",
      );
    }
  }
  transacao(() => {
    run(
      `UPDATE documentos_fiscais SET estado = ?, numero_validacao = COALESCE(?, numero_validacao),
         data_validacao = COALESCE(?, data_validacao), referencia_validacao = COALESCE(?, referencia_validacao),
         actualizado_em = ? WHERE id = ?`,
      [destino, numeroValidacao, dataValidacao, referenciaValidacao, agoraISO(), documento.id],
    );
    registarEvento({
      documentoId: documento.id, empresaId, acao: "mudar_estado", estadoAnterior: documento.estado,
      estadoNovo: destino, motivo, utilizador: req.auth.utilizador,
    });
  });
  auditar(req, {
    acao: "estado_fiscal", entidade: "documento_fiscal", entidadeId: documento.id,
    detalhes: { de: documento.estado, para: destino },
  });
  res.json({ dados: documentoCompleto(empresaId, documento.id) });
}));

router.post("/fiscal/documentos/:id/nota-credito", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const origem = documentoCompleto(empresaId, req.params.id);
  if (!["emitido", "pendente_comunicacao", "em_validacao", "validado"].includes(origem.estado)) {
    throw erro409("So documentos emitidos podem ser corrigidos por nota de credito.");
  }
  const motivo = texto(req.body?.motivo, "motivo", { obrigatorio: true, max: 300 });
  const serieId = texto(req.body?.serieId, "serieId", { obrigatorio: true, max: 60 });
  const linhasOrigem = linhasDoDocumento(origem.id);
  const linhas = Array.isArray(req.body?.linhas) && req.body.linhas.length > 0
    ? req.body.linhas
    : linhasOrigem.map((l) => ({
        descricao: l.descricao,
        quantidadeMilesimos: l.quantidade_milesimos,
        unidade: l.unidade,
        precoUnitarioCentavos: l.preco_unitario_centavos,
        descontoCentavos: l.desconto_centavos,
        regimeCodigo: l.regime_codigo,
        motivoIsencao: l.motivo_isencao,
      }));
  const totais = calcularTotais(empresaId, linhas);
  const id = crypto.randomUUID().replace(/-/g, "");
  transacao(() => {
    run(
      `INSERT INTO documentos_fiscais
         (id, empresa_id, filial_id, estabelecimento_id, serie_id, tipo, data_emissao, local_operacao,
          adquirente_nome, adquirente_nif, subtotal_centavos, imposto_centavos, total_centavos,
          estado, documento_origem_id, utilizador_id, utilizador_nome)
       VALUES (?,?,?,?,?, 'nota_credito', ?, ?, ?, ?, ?, ?, ?, 'rascunho', ?, ?, ?)`,
      [
        id, empresaId, origem.filial_id, origem.estabelecimento_id, serieId,
        new Date().toISOString().slice(0, 10), origem.local_operacao,
        origem.adquirente_nome, origem.adquirente_nif, totais.subtotal, totais.imposto, totais.total,
        origem.id, req.auth.utilizador.id, req.auth.utilizador.nome,
      ],
    );
    totais.linhas.forEach((linha, indice) => {
      run(
        `INSERT INTO documentos_fiscais_linhas
           (documento_id, ordem, descricao, quantidade_milesimos, unidade, preco_unitario_centavos,
            desconto_centavos, regime_codigo, taxa_imposto, motivo_isencao, base_centavos, imposto_centavos, total_centavos)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          id, indice + 1, linha.descricao, linha.quantidadeMilesimos, linha.unidade,
          linha.precoUnitarioCentavos, linha.descontoCentavos, linha.regimeCodigo, linha.taxa,
          linha.motivoIsencao, linha.baseCentavos, linha.impostoCentavos, linha.totalCentavos,
        ],
      );
    });
    registarEvento({
      documentoId: id, empresaId, acao: "criar_nota_credito", estadoNovo: "rascunho",
      motivo, utilizador: req.auth.utilizador,
    });
  });
  const emitida = emitirInterno(req, empresaId, id);
  transacao(() => {
    run(`UPDATE documentos_fiscais SET estado = 'corrigido', actualizado_em = ? WHERE id = ?`, [agoraISO(), origem.id]);
    registarEvento({
      documentoId: origem.id, empresaId, acao: "corrigido_por_nota_credito", estadoAnterior: origem.estado,
      estadoNovo: "corrigido", motivo, utilizador: req.auth.utilizador,
    });
  });
  auditar(req, {
    acao: "nota_credito", entidade: "documento_fiscal", entidadeId: id,
    detalhes: { origem: origem.id, numero: emitida.numero },
  });
  res.status(201).json({
    dados: documentoCompleto(empresaId, id),
    origem: documentoCompleto(empresaId, origem.id),
    linhas: linhasDoDocumento(id),
  });
}));

/* --------------------------------- RESUMO -------------------------------- */

router.get("/fiscal/resumo", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const ano = Number(req.query.ano ?? new Date().getFullYear());
  const porEstado = all(
    `SELECT estado, COUNT(*) AS total, SUM(total_centavos) AS valor
       FROM documentos_fiscais WHERE empresa_id = ? AND (ano = ? OR ano IS NULL)
      GROUP BY estado`,
    [empresaId, ano],
  );
  const contribuinte = contribuinteDaEmpresa(empresaId);
  const estabelecimentos = all(
    `SELECT COUNT(*) AS total FROM estabelecimentos_fiscais WHERE empresa_id = ? AND activo = 1`,
    [empresaId],
  )[0].total;
  const series = all(`SELECT COUNT(*) AS total FROM series_fiscais WHERE empresa_id = ? AND activo = 1`, [
    empresaId,
  ])[0].total;
  const regimes = all(`SELECT COUNT(*) AS total FROM regimes_fiscais WHERE empresa_id = ? AND activo = 1`, [
    empresaId,
  ])[0].total;
  const ultimo = get(
    `SELECT numero, hash_integridade FROM documentos_fiscais WHERE empresa_id = ? AND hash_integridade IS NOT NULL
      ORDER BY emitido_em DESC LIMIT 1`,
    [empresaId],
  );
  res.json({
    ano,
    por_estado: porEstado,
    contribuinte_completo: Boolean(
      contribuinte?.denominacao_social && contribuinte?.nif && contribuinte?.sede_fiscal && contribuinte?.regime_iva,
    ),
    estabelecimentos_activos: estabelecimentos,
    series_activas: series,
    regimes_activos: regimes,
    estado_software: contribuinte?.estado_validacao ?? "nao_submetido",
    numero_certificado: contribuinte?.numero_certificado ?? null,
    ultimo_documento: ultimo,
    emissao_activa: Boolean(contribuinte) && estabelecimentos > 0 && series > 0,
  });
}));

/* ---------------------------- DOCUMENTACAO AGT --------------------------- */

router.get("/fiscal/documentacao", exigirPermissao("fiscal:ler"), erros((_req, res) => {
  res.json({
    norma: "Regime Juridico das Facturas e Documentos Equivalentes — Decreto Presidencial n.o 71/25, de 20 de Marco",
    aviso:
      "O LUGAFARMA nao esta certificado pela AGT. Nenhum numero de certificado, assinatura ou codigo de validacao e gerado ou apresentado como oficial.",
    implementado: [
      "Cadastro fiscal por contribuinte (denominacao, NIF, sede, regime de IVA, actividade).",
      "Estabelecimentos fiscais e series por tipo de documento e ano.",
      "Tipos de documento: factura, factura-recibo, factura de adiantamento, recibo, nota de credito, nota de debito e outros equivalentes.",
      "Numeracao sequencial e cronologica por serie/tipo/ano, com incremento atomico.",
      "Documentos emitidos imutaveis; correccoes apenas por nota de credito com motivo.",
      "Elementos obrigatorios nos documentos: emitente, adquirente, numero/serie, descricao, quantidades, precos em AOA, impostos e motivo de nao liquidacao.",
      "Regimes fiscais configuraveis por contribuinte e por linha de documento (sem presumir tratamento fiscal de medicamentos).",
      "Historico de estados imutavel com utilizador, data e hora; auditoria e isolamento por empresa.",
      "Hash de integridade interno encadeado por empresa (nao substitui o codigo da AGT).",
      "Estados fiscais distintos, sem marcar como validado sem confirmacao oficial.",
    ],
    pendente: [
      "Comunicacao automatica de documentos por webservice da AGT (endpoint, certificados e credenciais nao fornecidos).",
      "Assinatura digital e codigo de validacao nos termos tecnicos definidos pela AGT.",
      "QrCode/codigo de barras com o formato oficial, enquanto a especificacao tecnica nao for publicada.",
      "Submissao do software ao processo de validacao/certificacao da AGT.",
      "Retencoes na fonte e demais regimes especiais, a configurar quando documentados.",
    ],
  });
}));

export default router;
