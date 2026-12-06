import { Router } from "express";
import { exigirPermissao } from "../auth.js";
import { assegurar } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import {
  aprovarOcorrencia, confirmarReembolso, criarOcorrencia, listarOcorrencias,
  obterOcorrencia, rejeitarOcorrencia, resumoOcorrencias, vendaParaOcorrencia,
} from "../services/ocorrencias.js";

const router = Router();

const filialDaSessao = (req) =>
  req.query.filialId || req.body?.filialId || req.auth.filialId || null;

router.get("/vendas/ocorrencias", exigirPermissao("vendas:ocorrencias:ler"), assegurar((req, res) => {
  res.json({
    dados: listarOcorrencias(req.auth.empresaId, {
      desde: req.query.desde ?? null,
      ate: req.query.ate ?? null,
      estado: req.query.estado ?? null,
      tipo: req.query.tipo ?? null,
      termo: req.query.q ?? null,
      filialId: filialDaSessao(req),
      limite: req.query.limite ?? 100,
    }),
  });
}));

router.get("/vendas/ocorrencias/resumo", exigirPermissao("vendas:ocorrencias:ler"), assegurar((req, res) => {
  res.json({
    dados: resumoOcorrencias(req.auth.empresaId, {
      desde: req.query.desde ?? null,
      ate: req.query.ate ?? null,
      filialId: filialDaSessao(req),
    }),
  });
}));

router.get("/vendas/ocorrencias/:id", exigirPermissao("vendas:ocorrencias:ler"), assegurar((req, res) => {
  res.json({ dados: obterOcorrencia(req.auth.empresaId, req.params.id) });
}));

router.get("/vendas/:id/ocorrencias", exigirPermissao("vendas:ocorrencias:ler"), assegurar((req, res) => {
  res.json({ dados: vendaParaOcorrencia(req.auth.empresaId, req.params.id) });
}));

router.post("/vendas/ocorrencias", exigirPermissao("vendas:ocorrencias:criar"), assegurar((req, res) => {
  const ocorrencia = criarOcorrencia({
    empresaId: req.auth.empresaId,
    filialId: filialDaSessao(req),
    utilizadorId: req.auth.utilizador.id,
    utilizadorNome: req.auth.utilizador.nome,
    vendaId: req.body?.vendaId,
    tipo: req.body?.tipo,
    motivo: req.body?.motivo,
    descricao: req.body?.descricao ?? null,
    itens: req.body?.itens ?? [],
    novosItens: req.body?.novosItens ?? [],
    metodo: req.body?.metodo ?? null,
    operacaoId: req.body?.operacaoId ?? null,
    observacoes: req.body?.observacoes ?? null,
  });
  auditar(req, {
    acao: "ocorrencia_criada", entidade: "ocorrencia_venda", entidadeId: ocorrencia.id,
    detalhes: {
      tipo: ocorrencia.tipo, numero: ocorrencia.numero, venda: ocorrencia.venda_numero,
      total_devolvido: ocorrencia.total_devolvido_centavos, total_novo: ocorrencia.total_novo_centavos,
    },
  });
  res.status(201).json({ dados: ocorrencia });
}));

router.post("/vendas/ocorrencias/:id/aprovar", exigirPermissao("vendas:ocorrencias:aprovar"), assegurar((req, res) => {
  const ocorrencia = aprovarOcorrencia({
    empresaId: req.auth.empresaId,
    ocorrenciaId: req.params.id,
    utilizadorId: req.auth.utilizador.id,
    utilizadorNome: req.auth.utilizador.nome,
    papel: req.auth.papel,
    metodo: req.body?.metodo ?? null,
    observacoes: req.body?.observacoes ?? null,
  });
  auditar(req, {
    acao: "ocorrencia_aprovada", entidade: "ocorrencia_venda", entidadeId: ocorrencia.id,
    detalhes: {
      tipo: ocorrencia.tipo, devolucao: ocorrencia.devolucao_numero,
      venda_nova: ocorrencia.venda_nova_numero, reembolso: ocorrencia.reembolso_centavos,
    },
  });
  res.json({ dados: ocorrencia });
}));

router.post("/vendas/ocorrencias/:id/rejeitar", exigirPermissao("vendas:ocorrencias:aprovar"), assegurar((req, res) => {
  const ocorrencia = rejeitarOcorrencia({
    empresaId: req.auth.empresaId,
    ocorrenciaId: req.params.id,
    utilizadorId: req.auth.utilizador.id,
    utilizadorNome: req.auth.utilizador.nome,
    motivo: req.body?.motivo,
  });
  auditar(req, {
    acao: "ocorrencia_rejeitada", entidade: "ocorrencia_venda", entidadeId: ocorrencia.id,
    detalhes: { motivo: req.body?.motivo },
  });
  res.json({ dados: ocorrencia });
}));

router.post("/vendas/ocorrencias/:id/reembolso", exigirPermissao("vendas:ocorrencias:aprovar"), assegurar((req, res) => {
  const ocorrencia = confirmarReembolso({
    empresaId: req.auth.empresaId,
    ocorrenciaId: req.params.id,
    utilizadorId: req.auth.utilizador.id,
    utilizadorNome: req.auth.utilizador.nome,
    referencia: req.body?.referencia ?? null,
  });
  auditar(req, {
    acao: "ocorrencia_reembolso_confirmado", entidade: "ocorrencia_venda", entidadeId: ocorrencia.id,
    detalhes: { valor: ocorrencia.reembolso_centavos, referencia: req.body?.referencia ?? null },
  });
  res.json({ dados: ocorrencia });
}));

export default router;
