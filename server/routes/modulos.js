import { Router } from "express";
import { all, get, run } from "../db.js";
import { exigirPermissao } from "../auth.js";
import { assegurar, erro400, erro404, texto } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import { proximoNumero } from "../services/numeracao.js";
import { recursoCrud } from "./crud.js";

const router = Router();

/* ------------------------------- SEGURADORAS ------------------------------ */

recursoCrud(router, {
  rota: "seguradoras",
  tabela: "seguradoras",
  entidade: "seguradora",
  permissaoLer: "seguradoras:ler",
  permissaoEscrever: "seguradoras:escrever",
  pesquisa: ["nome", "nif"],
  campos: () => [
    { nome: "nome", obrigatorio: true, max: 160 },
    { nome: "nif", max: 30 },
    { nome: "telefone", max: 30 },
    { nome: "email", tipo: "email" },
    { nome: "percentagemPadrao", coluna: "percentagem_padrao", tipo: "decimal", maximo: 100, omissao: 0 },
    { nome: "observacoes", tipo: "texto", max: 250 },
  ],
});

/* ------------------------------- FUNCIONARIOS ----------------------------- */

recursoCrud(router, {
  rota: "funcionarios",
  tabela: "funcionarios",
  entidade: "funcionario",
  permissaoLer: "recursos_humanos:ler",
  permissaoEscrever: "recursos_humanos:escrever",
  pesquisa: ["nome", "funcao"],
  escopo: "filial",
  campos: () => [
    { nome: "nome", obrigatorio: true, max: 160 },
    { nome: "funcao", obrigatorio: true, max: 80 },
    { nome: "nif", max: 30 },
    { nome: "telefone", max: 30 },
    { nome: "email", tipo: "email" },
    { nome: "admissao", tipo: "data" },
    { nome: "salarioCentavos", coluna: "salario_centavos", tipo: "inteiro", omissao: 0 },
  ],
});

/* --------------------------------- DESPESAS ------------------------------- */

recursoCrud(router, {
  rota: "despesas",
  tabela: "despesas",
  entidade: "despesa",
  permissaoLer: "tesouraria:ler",
  permissaoEscrever: "tesouraria:escrever",
  pesquisa: ["descricao", "categoria", "referencia"],
  escopo: "filial",
  ordem: "data_despesa DESC, criado_em DESC",
  ativoPorOmissao: false,
  campos: () => [
    { nome: "categoria", obrigatorio: true, max: 60 },
    { nome: "descricao", obrigatorio: true, max: 200 },
    { nome: "valorCentavos", coluna: "valor_centavos", tipo: "inteiro", obrigatorio: true },
    { nome: "dataDespesa", coluna: "data_despesa", tipo: "data", obrigatorio: true },
    { nome: "metodo", max: 30, omissao: "dinheiro" },
    { nome: "referencia", max: 80 },
    { nome: "pago", tipo: "booleano", omissao: 0 },
    { nome: "dataPagamento", coluna: "data_pagamento", tipo: "data" },
  ],
});

/* --------------------------------- RECEITAS ------------------------------- */

router.get("/receitas", exigirPermissao("receitas:ler"), assegurar((req, res) => {
  const filtros = ["r.empresa_id = ?"];
  const params = [req.auth.empresaId];
  if (req.query.estado) { filtros.push("r.estado = ?"); params.push(req.query.estado); }
  if (req.query.q) {
    filtros.push("(r.numero LIKE ? OR r.medico_nome LIKE ? OR IFNULL(c.nome,'') LIKE ?)");
    const termo = `%${req.query.q}%`;
    params.push(termo, termo, termo);
  }
  res.json({
    dados: all(
      `SELECT r.*, c.nome AS cliente_nome, s.nome AS seguradora_nome, f.nome AS filial_nome,
              u.nome AS utilizador_nome
         FROM receitas r
         LEFT JOIN clientes c ON c.id = r.cliente_id
         LEFT JOIN seguradoras s ON s.id = r.seguradora_id
         LEFT JOIN filiais f ON f.id = r.filial_id
         LEFT JOIN utilizadores u ON u.id = r.utilizador_id
        WHERE ${filtros.join(" AND ")}
        ORDER BY r.criado_em DESC LIMIT 200`,
      params,
    ),
  });
}));

router.post("/receitas", exigirPermissao("receitas:escrever"), assegurar((req, res) => {
  const medicoNome = texto(req.body?.medicoNome, "medicoNome", { obrigatorio: true, max: 160 });
  const dataEmissao = texto(req.body?.dataEmissao, "dataEmissao", { obrigatorio: true, max: 10 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dataEmissao)) throw erro400("Data de emissão inválida.");
  const clienteId = req.body?.clienteId || null;
  if (clienteId && !get(`SELECT id FROM clientes WHERE id = ? AND empresa_id = ?`, [clienteId, req.auth.empresaId])) {
    throw erro400("Cliente inválido.");
  }
  const seguradoraId = req.body?.seguradoraId || null;
  if (seguradoraId && !get(`SELECT id FROM seguradoras WHERE id = ? AND empresa_id = ?`, [seguradoraId, req.auth.empresaId])) {
    throw erro400("Seguradora inválida.");
  }
  const filialId = req.body?.filialId || req.auth.filialId;
  const numero = `RCT-${String(filialId ?? "GERAL").slice(0, 4).toUpperCase()}-${new Date().getFullYear()}-${String(
    (get(`SELECT COUNT(*) AS c FROM receitas WHERE empresa_id = ?`, [req.auth.empresaId])?.c ?? 0) + 1,
  ).padStart(5, "0")}`;
  const id = crypto.randomUUID().replace(/-/g, "");
  run(
    `INSERT INTO receitas (id, empresa_id, filial_id, cliente_id, seguradora_id, numero, medico_nome,
       medico_ordem, data_emissao, validade, observacoes, utilizador_id)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, req.auth.empresaId, filialId, clienteId, seguradoraId, numero, medicoNome,
     texto(req.body?.medicoOrdem, "medicoOrdem", { max: 60 }), dataEmissao,
     req.body?.validade ? String(req.body.validade).slice(0, 10) : null,
     texto(req.body?.observacoes, "observacoes", { max: 400 }), req.auth.utilizador.id],
  );
  auditar(req, { acao: "criar", entidade: "receita", entidadeId: id, detalhes: { numero } });
  res.status(201).json({ dados: get(`SELECT * FROM receitas WHERE id = ?`, [id]) });
}));

router.patch("/receitas/:id", exigirPermissao("receitas:escrever"), assegurar((req, res) => {
  const receita = get(`SELECT * FROM receitas WHERE id = ? AND empresa_id = ?`, [req.params.id, req.auth.empresaId]);
  if (!receita) throw erro404("Receita não encontrada.");
  const estados = ["activa", "dispensada", "expirada", "cancelada"];
  const estado = req.body?.estado ? String(req.body.estado) : null;
  if (estado && !estados.includes(estado)) throw erro400("Estado de receita inválido.");
  run(`UPDATE receitas SET estado = COALESCE(?, estado), observacoes = COALESCE(?, observacoes) WHERE id = ?`, [
    estado, req.body?.observacoes !== undefined ? texto(req.body.observacoes, "observacoes", { max: 400 }) : null, receita.id,
  ]);
  auditar(req, { acao: "actualizar", entidade: "receita", entidadeId: receita.id, detalhes: { estado } });
  res.json({ dados: get(`SELECT * FROM receitas WHERE id = ?`, [receita.id]) });
}));

/* ------------------------------ TESOURARIA -------------------------------- */

router.get("/tesouraria/resumo", exigirPermissao("tesouraria:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const filialId = req.query.filialId || req.auth.filialId;
  const dias = Math.min(Math.max(Number(req.query.dias) || 30, 1), 365);
  const desde = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);

  const despesas = get(
    `SELECT COALESCE(SUM(valor_centavos),0) AS total, COUNT(*) AS registos
       FROM despesas WHERE empresa_id = ? AND data_despesa >= ? AND (? IS NULL OR filial_id IS NULL OR filial_id = ?)`,
    [empresaId, desde, filialId, filialId],
  );
  const porCategoria = all(
    `SELECT categoria, SUM(valor_centavos) AS total, COUNT(*) AS registos
       FROM despesas WHERE empresa_id = ? AND data_despesa >= ?
       GROUP BY categoria ORDER BY total DESC`,
    [empresaId, desde],
  );
  const entradas = get(
    `SELECT COALESCE(SUM(total_centavos),0) AS total, COUNT(*) AS registos
       FROM vendas WHERE empresa_id = ? AND estado = 'concluida' AND substr(criado_em,1,10) >= ?
        AND (? IS NULL OR filial_id = ?)`,
    [empresaId, desde, filialId, filialId],
  );
  const porMetodoPagamento = all(
    `SELECT p.metodo, SUM(p.valor_centavos) AS total FROM pagamentos p
       JOIN vendas v ON v.id = p.venda_id
      WHERE v.empresa_id = ? AND v.estado = 'concluida' AND substr(v.criado_em,1,10) >= ?
      GROUP BY p.metodo ORDER BY total DESC`,
    [empresaId, desde],
  );

  res.json({
    periodo: { desde, dias },
    despesas: { total_centavos: Number(despesas?.total ?? 0), registos: Number(despesas?.registos ?? 0) },
    entradas: { total_centavos: Number(entradas?.total ?? 0), registos: Number(entradas?.registos ?? 0) },
    saldo_centavos: Number(entradas?.total ?? 0) - Number(despesas?.total ?? 0),
    despesas_por_categoria: porCategoria,
    entradas_por_metodo: porMetodoPagamento,
  });
}));

export default router;
