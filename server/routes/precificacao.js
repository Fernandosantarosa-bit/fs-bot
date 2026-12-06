import { Router } from "express";
import { all, get, run } from "../db.js";
import { exigirPermissao } from "../auth.js";
import { assegurar, erro400, inteiro } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import {
  MODOS_ARREDONDAMENTO,
  PERMISSAO_AJUSTE_MANUAL,
  calcularPrecoVenda,
  normalizarModoArredondamento,
  obterConfiguracao,
  validarPercentagemLucro,
} from "../services/precificacao.js";

const router = Router();

function contextoPrecificacao(req) {
  const empresaId = req.auth.empresaId;
  const configuracao = obterConfiguracao(empresaId);
  const categorias = all(
    `SELECT id, nome, margem_percentagem FROM categorias
      WHERE empresa_id = ? AND ativo = 1 ORDER BY nome`,
    [empresaId],
  );
  const percentagensCategoria = {};
  for (const categoria of categorias) {
    if (Number(categoria.margem_percentagem) > 0) {
      percentagensCategoria[categoria.id] = Number(categoria.margem_percentagem);
    }
  }
  const permissoes = req.auth.permissoes ?? [];
  return {
    ...configuracao,
    percentagensCategoria,
    categorias: categorias.map((c) => ({
      id: c.id,
      nome: c.nome,
      margemPercentagem: Number(c.margem_percentagem),
    })),
    podeAjusteManual: permissoes.includes("*") || permissoes.includes(PERMISSAO_AJUSTE_MANUAL),
    metodo: "acrescimo_sobre_custo",
  };
}

router.get("/precificacao/configuracao", exigirPermissao("medicamentos:ler"), assegurar((req, res) => {
  res.json({ dados: contextoPrecificacao(req) });
}));

router.patch("/precificacao/configuracao", exigirPermissao("empresas:escrever"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const empresa = get(`SELECT id FROM empresas WHERE id = ?`, [empresaId]);
  if (!empresa) throw erro400("Sessão sem empresa associada.");

  const actual = obterConfiguracao(empresaId);
  const lucro =
    req.body?.lucroPadraoPercentagem === undefined
      ? actual.lucroPadraoPercentagem
      : validarPercentagemLucro(req.body.lucroPadraoPercentagem, "lucroPadraoPercentagem") ?? 0;

  const incremento =
    req.body?.arredondamentoCentavos === undefined
      ? actual.arredondamentoCentavos
      : inteiro(req.body.arredondamentoCentavos, "arredondamentoCentavos", { minimo: 0 });

  if (incremento > 100000) {
    throw erro400("O arredondamento não pode exceder 1.000 Kz.");
  }

  let modo = actual.arredondamentoModo;
  if (req.body?.arredondamentoModo !== undefined) {
    if (!MODOS_ARREDONDAMENTO.includes(req.body.arredondamentoModo)) {
      throw erro400("Modo de arredondamento inválido.");
    }
    modo = normalizarModoArredondamento(req.body.arredondamentoModo);
  }
  if (incremento === 0) modo = "nenhum";

  run(
    `UPDATE empresas
        SET lucro_padrao_percentagem = ?, arredondamento_preco_centavos = ?, arredondamento_modo = ?
      WHERE id = ?`,
    [lucro, incremento, modo, empresaId],
  );
  auditar(req, {
    acao: "precificacao.configuracao.alterar",
    entidade: "empresa",
    entidadeId: empresaId,
    detalhes: { lucroPadraoPercentagem: lucro, arredondamentoCentavos: incremento, arredondamentoModo: modo },
  });
  res.json({ dados: contextoPrecificacao(req) });
}));

/** Pré-visualização no servidor: mesma fórmula e arredondamento da gravação. */
router.post("/precificacao/simular", exigirPermissao("medicamentos:ler"), assegurar((req, res) => {
  const configuracao = obterConfiguracao(req.auth.empresaId);
  const precoCompra =
    inteiro(req.body?.precoCompraCentavos, "precoCompraCentavos", { minimo: 0 }) ?? 0;
  const percentagem =
    validarPercentagemLucro(req.body?.percentagemLucro) ?? configuracao.lucroPadraoPercentagem;
  const calculo = calcularPrecoVenda(precoCompra, percentagem, configuracao);
  res.json({ dados: { ...calculo, configuracao, metodo: "acrescimo_sobre_custo" } });
}));

export default router;
