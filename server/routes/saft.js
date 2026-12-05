import { Router } from "express";
import { get } from "../db.js";
import { exigirPermissao } from "../auth.js";
import { assegurar, erro400, erro404, texto, dataISO } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import {
  gerarSaftFacturacao, validarDadosSaft, registarExportacao, listarExportacoes, obterExportacao,
  validarInventarioSaft, gerarSaftInventario,
} from "../services/saft.js";

const router = Router();
const erros = (fn) => assegurar(fn);

function exigirEmpresa(req) {
  if (!req.auth?.empresaId) throw erro400("Sessao sem empresa associada.");
  return req.auth.empresaId;
}

router.post("/fiscal/saft/validar", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const periodoInicio = dataISO(req.body?.periodoInicio, "periodoInicio");
  const periodoFim = dataISO(req.body?.periodoFim, "periodoFim");
  if (!periodoInicio || !periodoFim) throw erro400("periodoInicio e periodoFim obrigatorios (AAAA-MM-DD).");
  const r = validarDadosSaft(empresaId, periodoInicio, periodoFim);
  res.json({ dados: r });
}));

router.post("/fiscal/saft/gerar", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const periodoInicio = dataISO(req.body?.periodoInicio, "periodoInicio");
  const periodoFim = dataISO(req.body?.periodoFim, "periodoFim");
  if (!periodoInicio || !periodoFim) throw erro400("periodoInicio e periodoFim obrigatorios (AAAA-MM-DD).");
  if (periodoInicio > periodoFim) throw erro400("periodoInicio nao pode ser posterior a periodoFim.");
  const estabelecimentoId = req.body?.estabelecimentoId ? texto(req.body.estabelecimentoId, "estabelecimentoId", { max: 64 }) : null;

  const r = gerarSaftFacturacao(empresaId, periodoInicio, periodoFim, estabelecimentoId);
  const id = registarExportacao({
    empresaId, tipo: "F", periodoInicio, periodoFim, estabelecimentoId,
    xml: r.xml, hash: r.hash, validacao: r.validacao, utilizador: req.auth,
  });
  auditar(req, {
    acao: "fiscal.saft.gerar",
    entidade: "saft_exportacao",
    entidadeId: id,
    detalhes: { exportacaoId: id, periodoInicio, periodoFim, validacaoOk: r.validacao.ok },
  });
  res.status(201).json({
    dados: {
      exportacaoId: id,
      tipo: "F",
      periodoInicio, periodoFim,
      totalDocumentos: r.totalDocumentos,
      totalValor: r.totalValor,
      validacao: r.validacao,
      hash: r.hash,
      xml: r.xml,
    },
  });
}));

router.post("/fiscal/saft/inventario/validar", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const dataReferencia = dataISO(req.body?.dataReferencia, "dataReferencia", { obrigatorio: true });
  if (dataReferencia > new Date().toISOString().slice(0, 10)) {
    throw erro400("A data de referencia do inventario nao pode estar no futuro.");
  }
  res.json({ dados: validarInventarioSaft(empresaId, dataReferencia) });
}));

router.post("/fiscal/saft/inventario/gerar", exigirPermissao("fiscal:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const dataReferencia = dataISO(req.body?.dataReferencia, "dataReferencia", { obrigatorio: true });
  if (dataReferencia > new Date().toISOString().slice(0, 10)) {
    throw erro400("A data de referencia do inventario nao pode estar no futuro.");
  }
  const r = gerarSaftInventario(empresaId, dataReferencia);
  const ficheiroNome = `SAFT-I-${dataReferencia}.xml`;
  const id = registarExportacao({
    empresaId, tipo: "I", periodoInicio: dataReferencia, periodoFim: dataReferencia,
    xml: r.xml, hash: r.hash, validacao: r.validacao, utilizador: req.auth,
    totalValor: r.totalValor, ficheiroNome,
  });
  auditar(req, {
    acao: "fiscal.saft.inventario.gerar",
    entidade: "saft_exportacao",
    entidadeId: id,
    detalhes: {
      exportacaoId: id, dataReferencia, totalProdutos: r.totalProdutos,
      totalValorCentavos: r.totalValor, validacaoOk: r.validacao.ok,
    },
  });
  res.status(201).json({
    dados: {
      exportacaoId: id,
      tipo: "I",
      dataReferencia,
      ficheiroNome,
      totalProdutos: r.totalProdutos,
      totalValorCentavos: r.totalValor,
      metodoCusto: r.metodoCusto,
      validacao: r.validacao,
      linhas: r.linhas,
      hash: r.hash,
      xml: r.xml,
    },
  });
}));

router.get("/fiscal/saft/exportacoes", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const tipo = req.query.tipo ? String(req.query.tipo) : undefined;
  const limite = req.query.limite ? Number(req.query.limite) : 50;
  const dados = listarExportacoes(empresaId, { tipo, limite });
  res.json({ dados });
}));

router.get("/fiscal/saft/exportacao/:id", exigirPermissao("fiscal:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const e = obterExportacao(req.params.id, empresaId);
  if (!e) throw erro404("Exportacao nao encontrada.");
  res.json({ dados: e });
}));

export default router;
