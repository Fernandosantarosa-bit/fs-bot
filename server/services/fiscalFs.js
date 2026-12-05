import { all, get, run, transacao, agoraISO, novoId } from "../db.js";
import { erro400, erro404 } from "../erros.js";
import { tipoValido, exigirContribuinteCompleto, calcularTotais, hashDoDocumento, ultimoHash, registarEvento, reservarNumero } from "./fiscal.js";
import { auditar } from "./auditoria.js";

export function emitirDocumentoFs(empresaId, utilizador, dados) {
  if (!tipoValido(dados?.tipo)) throw erro400("Tipo de documento invalido.");
  const contribuinte = exigirContribuinteCompleto(empresaId);
  const estabelecimentos = all(`SELECT * FROM estabelecimentos_fiscais WHERE empresa_id = ? AND activo = 1`, [empresaId]);
  let estabelecimentoId = dados.estabelecimentoId ?? null;
  if (!estabelecimentoId && estabelecimentos.length === 1) estabelecimentoId = estabelecimentos[0].id;
  if (!estabelecimentoId) throw erro400("Seleccione o estabelecimento emissor.");
  const estabelecimento = get(`SELECT * FROM estabelecimentos_fiscais WHERE id = ? AND empresa_id = ?`, [estabelecimentoId, empresaId]);
  if (!estabelecimento) throw erro404("Estabelecimento nao encontrado.");

  const serieId = dados.serieId;
  if (!serieId) throw erro400("Seleccione a serie fiscal.");
  const regimeCodigo = dados.regimeCodigo ?? null;
  const linhasInput = (dados.linhas ?? []).map((l) => ({ ...l, regimeCodigo: l.regimeCodigo ?? regimeCodigo }));
  const totais = calcularTotais(empresaId, linhasInput);

  const adquirenteNome = String(dados.adquirenteNome ?? "Consumidor final").trim() || "Consumidor final";
  const adquirenteNif = dados.adquirenteNif ? String(dados.adquirenteNif).trim() : null;
  const adquirenteEndereco = dados.adquirenteEndereco ? String(dados.adquirenteEndereco).trim() : null;
  const adquirenteTelefone = dados.adquirenteTelefone ? String(dados.adquirenteTelefone).trim() : null;
  const adquirenteEmail = dados.adquirenteEmail ? String(dados.adquirenteEmail).trim() : null;

  const localOperacao = dados.localOperacao ?? contribuinte.sede_fiscal ?? null;
  const dataEmissao = (dados.dataEmissao ?? new Date().toISOString().slice(0, 10));
  const emitidoEm = agoraISO();

  const documentoId = novoId();
  transacao(() => {
    const { serie, sequencial, numero } = reservarNumero(serieId, empresaId);
    const hashAnterior = ultimoHash(empresaId);
    const corpo = {
      tipo: dados.tipo, serie: serie.prefixo, numero, sequencial, serieId: serie.id, ano: serie.ano,
      dataEmissao, emitidoEm, adquirenteNome, adquirenteNif, adquirenteEndereco, adquirenteTelefone, adquirenteEmail,
      linhas: totais.linhas, subtotal: totais.subtotal, imposto: totais.imposto, total: totais.total,
    };
    const hash = hashDoDocumento(corpo, hashAnterior);
    run(
      `INSERT INTO documentos_fiscais
         (id, empresa_id, filial_id, estabelecimento_id, serie_id, tipo, serie, numero, numero_sequencial,
          ano, data_emissao, emitido_em, local_operacao, adquirente_nome, adquirente_nif, adquirente_endereco,
          adquirente_telefone, adquirente_email, moeda, subtotal_centavos, imposto_centavos, total_centavos,
          estado, hash_integridade, hash_anterior, software_nome, software_versao, utilizador_id, utilizador_nome,
          forma_pagamento)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [documentoId, empresaId, null, estabelecimento.id, serie.id, dados.tipo, serie.prefixo, numero, sequencial,
       serie.ano, dataEmissao, emitidoEm, localOperacao ? String(localOperacao).slice(0, 180) : null,
       adquirenteNome, adquirenteNif, adquirenteEndereco, adquirenteTelefone, adquirenteEmail, "AOA",
       totais.subtotal, totais.imposto, totais.total, "emitido", hash, hashAnterior,
       contribuinte.software_nome, contribuinte.software_versao, utilizador.id, utilizador.nome,
       dados.formaPagamento ?? null],
    );
    totais.linhas.forEach((l, idx) => {
      run(
        `INSERT INTO documentos_fiscais_linhas
           (id, documento_id, ordem, descricao, quantidade_milesimos, unidade, preco_unitario_centavos,
            desconto_centavos, regime_codigo, taxa_imposto, motivo_isencao, base_centavos, imposto_centavos, total_centavos)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [novoId(), documentoId, idx + 1, l.descricao, l.quantidadeMilesimos, l.unidade, l.precoUnitarioCentavos,
         l.descontoCentavos, l.regimeCodigo, l.taxa, l.motivoIsencao, l.baseCentavos, l.impostoCentavos, l.totalCentavos],
      );
    });
    registarEvento({ documentoId, empresaId, acao: "emitir", estadoAnterior: null, estadoNovo: "emitido", motivo: "Emissao FS TRADING", utilizador });
  });
  return { id: documentoId };
}
