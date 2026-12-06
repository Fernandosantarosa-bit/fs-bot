import { Router } from "express";
import { get, all, run } from "../db.js";
import { exigirPermissao } from "../auth.js";
import { assegurar, erro400, erro404, texto } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import { agoraISO, novoId } from "../db.js";
import {
  verificarCodigoDuplicado, pesquisaInteligente, lotesFEFO, alertasValidade,
  bloquearLoteExpirado, registarHistoricoPreco, validarImportacaoCSV, importarMedicamentos,
  sugestoesReposicao, produtosSemRotacao, calcularMargem,
} from "../services/medicamentos.js";
import { aplicarPrecificacao } from "../services/precificacao.js";

const router = Router();
const erros = (fn) => assegurar(fn);

function exigirEmpresa(req) {
  if (!req.auth?.empresaId) throw erro400("Sessao sem empresa associada.");
  return req.auth.empresaId;
}

router.get("/medicamentos/pesquisa", exigirPermissao("medicamentos:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const termo = req.query.q ? String(req.query.q) : "";
  const filtros = {
    categoriaId: req.query.categoriaId ? String(req.query.categoriaId) : undefined,
    formaFarmaceutica: req.query.forma ? String(req.query.forma) : undefined,
    controlado: req.query.controlado === "1" ? true : req.query.controlado === "0" ? false : undefined,
    requerReceita: req.query.receita === "1" ? true : req.query.receita === "0" ? false : undefined,
    limite: req.query.limite ? Number(req.query.limite) : 100,
  };
  const dados = pesquisaInteligente(empresaId, termo, filtros);
  res.json({ dados });
}));

router.post("/medicamentos/verificar-codigo", exigirPermissao("medicamentos:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const codigo = texto(req.body?.codigo, "codigo", { max: 60 });
  if (!codigo) throw erro400("codigo obrigatorio.");
  const dup = verificarCodigoDuplicado(empresaId, codigo, req.body?.excluirId);
  res.json({ dados: { duplicado: !!dup, detalhe: dup } });
}));

router.get("/medicamentos/alertas/validade", exigirPermissao("medicamentos:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const dias = req.query.dias ? Number(req.query.dias) : 30;
  bloquearLoteExpirado(empresaId);
  const r = alertasValidade(empresaId, dias);
  res.json({ dados: r });
}));

router.get("/medicamentos/sugestoes/reposicao", exigirPermissao("medicamentos:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const dados = sugestoesReposicao(empresaId);
  res.json({ dados });
}));

router.get("/medicamentos/sem-rotacao", exigirPermissao("medicamentos:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const dias = req.query.dias ? Number(req.query.dias) : 90;
  const dados = produtosSemRotacao(empresaId, dias);
  res.json({ dados });
}));

router.get("/medicamentos/:id/codigos", exigirPermissao("medicamentos:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const med = get(`SELECT id FROM medicamentos WHERE id = ? AND empresa_id = ?`, [req.params.id, empresaId]);
  if (!med) throw erro404("Medicamento nao encontrado.");
  const dados = all(`SELECT * FROM medicamento_codigos WHERE empresa_id = ? AND medicamento_id = ?`, [empresaId, req.params.id]);
  res.json({ dados });
}));

router.post("/medicamentos/:id/codigos", exigirPermissao("medicamentos:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const med = get(`SELECT id FROM medicamentos WHERE id = ? AND empresa_id = ?`, [req.params.id, empresaId]);
  if (!med) throw erro404("Medicamento nao encontrado.");
  const codigo = texto(req.body?.codigo, "codigo", { max: 60 });
  if (!codigo) throw erro400("codigo obrigatorio.");
  const tipo = texto(req.body?.tipo, "tipo", { max: 20 }) || "barras";
  const dup = verificarCodigoDuplicado(empresaId, codigo, req.params.id);
  if (dup) throw erro409("Codigo ja associado a outro produto.");
  const id = novoId();
  run(`INSERT INTO medicamento_codigos (id, empresa_id, medicamento_id, codigo, tipo, criado_em) VALUES (?,?,?,?,?,?)`,
    [id, empresaId, req.params.id, codigo, tipo, agoraISO()]);
  auditar(req, {
    acao: "medicamentos.codigo.adicionar", entidade: "medicamento_codigo", entidadeId: id,
    detalhes: { medicamentoId: req.params.id, codigo, tipo },
  });
  res.status(201).json({ dados: { id } });
}));

router.delete("/medicamentos/:id/codigos/:codigoId", exigirPermissao("medicamentos:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  run(`DELETE FROM medicamento_codigos WHERE id = ? AND empresa_id = ? AND medicamento_id = ?`, [req.params.codigoId, empresaId, req.params.id]);
  res.json({ dados: { ok: true } });
}));

router.get("/medicamentos/:id/lotes", exigirPermissao("medicamentos:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const med = get(`SELECT id FROM medicamentos WHERE id = ? AND empresa_id = ?`, [req.params.id, empresaId]);
  if (!med) throw erro404("Medicamento nao encontrado.");
  const dados = lotesFEFO(empresaId, req.params.id);
  res.json({ dados });
}));

router.get("/medicamentos/:id/dispensa/historico", exigirPermissao("medicamentos:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const med = get(`SELECT id FROM medicamentos WHERE id = ? AND empresa_id = ?`, [req.params.id, empresaId]);
  if (!med) throw erro404("Medicamento nao encontrado.");
  const dados = all(
    `SELECT * FROM medicamento_dispensa_historico
      WHERE empresa_id = ? AND medicamento_id = ? ORDER BY criado_em DESC`,
    [empresaId, req.params.id],
  );
  res.json({ dados });
}));

router.get("/medicamentos/:id/precos/historico", exigirPermissao("medicamentos:ler"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const dados = all(`SELECT * FROM medicamento_precos_historico WHERE empresa_id = ? AND medicamento_id = ? ORDER BY criado_em DESC`, [empresaId, req.params.id]);
  res.json({ dados });
}));

router.post("/medicamentos/:id/precos", exigirPermissao("medicamentos:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const med = get(`SELECT * FROM medicamentos WHERE id = ? AND empresa_id = ?`, [req.params.id, empresaId]);
  if (!med) throw erro404("Medicamento nao encontrado.");

  const valores = {};
  if (req.body?.precoCompraCentavos !== undefined) valores.preco_compra_centavos = req.body.precoCompraCentavos;
  if (req.body?.percentagemLucro !== undefined) valores.percentagem_lucro = req.body.percentagemLucro;

  const resultado = aplicarPrecificacao({
    empresaId,
    permissoes: req.auth.permissoes ?? [],
    valores,
    existente: med,
    ajusteManualPedido: req.body?.ajusteManualPreco === true,
    vendaFornecida: req.body?.precoVendaCentavos,
  });
  if (!resultado.alterouPreco) {
    throw erro400("Indique o preço de aquisição, a percentagem de lucro ou o preço de venda.");
  }

  run(
    `UPDATE medicamentos
        SET preco_compra_centavos = ?, preco_venda_centavos = ?, percentagem_lucro = ?,
            preco_ajustado_manualmente = ?, margem_percentagem = ?
      WHERE id = ? AND empresa_id = ?`,
    [
      valores.preco_compra_centavos, valores.preco_venda_centavos, valores.percentagem_lucro,
      valores.preco_ajustado_manualmente, valores.margem_percentagem, req.params.id, empresaId,
    ],
  );
  registarHistoricoPreco(
    empresaId, req.params.id, valores.preco_compra_centavos, valores.preco_venda_centavos,
    req.auth.utilizador?.id ?? req.auth.id,
    req.body?.motivo ?? (resultado.ajusteManual ? "ajuste_manual" : "edicao"),
    { percentagemLucro: valores.percentagem_lucro, ajusteManual: resultado.ajusteManual },
  );
  auditar(req, {
    acao: "medicamentos.preco.alterar", entidade: "medicamento", entidadeId: req.params.id,
    detalhes: {
      medicamentoId: req.params.id,
      pc: valores.preco_compra_centavos,
      pv: valores.preco_venda_centavos,
      percentagemLucro: valores.percentagem_lucro,
      ajusteManual: resultado.ajusteManual,
    },
  });
  res.json({ dados: { ok: true, ...resultado } });
}));

router.post("/medicamentos/importar/validar", exigirPermissao("medicamentos:escrever"), erros((req, res) => {
  const linhas = Array.isArray(req.body?.linhas) ? req.body.linhas : [];
  const r = validarImportacaoCSV(linhas);
  res.json({ dados: r });
}));

router.post("/medicamentos/importar", exigirPermissao("medicamentos:escrever"), erros((req, res) => {
  const empresaId = exigirEmpresa(req);
  const linhas = Array.isArray(req.body?.linhas) ? req.body.linhas : [];
  const v = validarImportacaoCSV(linhas);
  if (v.erros.length > 0 && !req.body?.ignorarErros) {
    return res.status(400).json({ erro: "Existem erros de validacao.", detalhes: v.erros });
  }
  const r = importarMedicamentos(empresaId, v.validos, req.auth.id);
  auditar(req, {
    acao: "medicamentos.importar", entidade: "medicamento_importacao",
    detalhes: { inseridos: r.inseridos, erros: r.erros.length },
  });
  res.json({ dados: r });
}));

export default router;
