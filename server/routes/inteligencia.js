import { Router } from "express";
import { all, get, hojeISO } from "../db.js";
import { exigirPermissao } from "../auth.js";
import { assegurar } from "../erros.js";
import { dataLuanda, ultimosDias } from "../services/tempo.js";
import { stockPorLote } from "../services/stock.js";

const router = Router();

/* -------------------------------- FACTURACAO ------------------------------ */

router.get("/faturacao", exigirPermissao("faturacao:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const desde = req.query.desde || ultimosDias(30)[0];
  const ate = req.query.ate || dataLuanda();
  const filtros = ["v.empresa_id = ?", "substr(v.criado_em,1,10) BETWEEN ? AND ?"];
  const params = [empresaId, desde, ate];
  if (req.query.estado) { filtros.push("v.estado = ?"); params.push(req.query.estado); }
  if (req.query.q) {
    filtros.push("(v.numero LIKE ? OR IFNULL(c.nome,'') LIKE ?)");
    params.push(`%${req.query.q}%`, `%${req.query.q}%`);
  }

  const documentos = all(
    `SELECT v.id, v.numero, v.criado_em, v.estado, v.origem, v.total_centavos, v.desconto_centavos,
            f.nome AS filial_nome, u.nome AS utilizador_nome, c.nome AS cliente_nome,
            (SELECT COUNT(*) FROM itens_venda i WHERE i.venda_id = v.id) AS linhas
       FROM vendas v
       LEFT JOIN filiais f ON f.id = v.filial_id
       LEFT JOIN utilizadores u ON u.id = v.utilizador_id
       LEFT JOIN clientes c ON c.id = v.cliente_id
      WHERE ${filtros.join(" AND ")}
      ORDER BY v.criado_em DESC LIMIT 300`,
    params,
  );

  const totais = get(
    `SELECT COUNT(*) AS documentos, COALESCE(SUM(total_centavos),0) AS total_centavos,
            COALESCE(SUM(desconto_centavos),0) AS descontos_centavos
       FROM vendas v WHERE v.empresa_id = ?
        AND substr(v.criado_em,1,10) BETWEEN ? AND ? AND v.estado = 'concluida'`,
    [empresaId, desde, ate],
  );

  res.json({
    periodo: { desde, ate },
    totais: {
      documentos: Number(totais?.documentos ?? 0),
      total_centavos: Number(totais?.total_centavos ?? 0),
      descontos_centavos: Number(totais?.descontos_centavos ?? 0),
    },
    estado_fiscal: {
      integrado: false,
      mensagem: "Documentos internos. A integração com os serviços fiscais angolanos está preparada mas não activa.",
    },
    documentos,
  });
}));

/* --------------------------- MEDICAMENTOS CONTROLADOS --------------------- */

router.get("/controlados", exigirPermissao("controlados:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const filialId = req.query.filialId || req.auth.filialId;
  const hoje = hojeISO();

  const produtos = all(
    `SELECT m.id, m.nome, m.dci, m.dosagem, m.forma_farmaceutica, m.categoria_controlo,
            m.requer_receita, m.preco_venda_centavos,
            COALESCE(SUM(CASE WHEN l.data_validade >= ? AND l.bloqueado = 0 THEN ms.quantidade ELSE 0 END), 0) AS stock_valido
       FROM medicamentos m
       LEFT JOIN lotes l ON l.medicamento_id = m.id
       LEFT JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
      WHERE m.empresa_id = ? AND m.ativo = 1 AND m.controlado = 1
      GROUP BY m.id ORDER BY m.nome`,
    [hoje, filialId, empresaId],
  );

  const dispensas = all(
    `SELECT ms.id, ms.quantidade, ms.criado_em, m.nome AS medicamento, l.numero_lote,
            v.numero AS venda_numero, u.nome AS utilizador_nome
       FROM movimentos_stock ms
       JOIN medicamentos m ON m.id = ms.medicamento_id
       JOIN lotes l ON l.id = ms.lote_id
       LEFT JOIN vendas v ON v.id = ms.referencia_id AND ms.referencia_tipo = 'venda'
       LEFT JOIN utilizadores u ON u.id = ms.utilizador_id
      WHERE ms.empresa_id = ? AND ms.filial_id = ? AND ms.quantidade < 0 AND m.controlado = 1
      ORDER BY ms.criado_em DESC LIMIT 60`,
    [empresaId, filialId],
  );

  res.json({ produtos, dispensas });
}));

/* ------------------------------- CONTABILIDADE ---------------------------- */

router.get("/contabilidade/resumo", exigirPermissao("contabilidade:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const desde = req.query.desde || ultimosDias(90)[0];
  const ate = req.query.ate || dataLuanda();

  const vendas = get(
    `SELECT COUNT(*) AS documentos, COALESCE(SUM(total_centavos),0) AS total,
            COALESCE(SUM(desconto_centavos),0) AS descontos
       FROM vendas WHERE empresa_id = ? AND estado = 'concluida'
        AND substr(criado_em,1,10) BETWEEN ? AND ?`,
    [empresaId, desde, ate],
  );

  const custo = get(
    `SELECT COALESCE(SUM(i.quantidade * COALESCE(l.preco_compra_centavos, 0)), 0) AS total
       FROM itens_venda i
       JOIN vendas v ON v.id = i.venda_id
       LEFT JOIN lotes l ON l.id = i.lote_id
      WHERE v.empresa_id = ? AND v.estado = 'concluida'
        AND substr(v.criado_em,1,10) BETWEEN ? AND ?`,
    [empresaId, desde, ate],
  );

  const despesas = get(
    `SELECT COALESCE(SUM(valor_centavos),0) AS total, COUNT(*) AS registos
       FROM despesas WHERE empresa_id = ? AND data_despesa BETWEEN ? AND ?`,
    [empresaId, desde, ate],
  );

  const porMes = all(
    `SELECT mes, SUM(facturado) AS facturado, SUM(custo) AS custo FROM (
        SELECT substr(v.criado_em,1,7) AS mes, SUM(i.total_centavos) AS facturado,
               SUM(i.quantidade * COALESCE(l.preco_compra_centavos,0)) AS custo
          FROM itens_venda i JOIN vendas v ON v.id = i.venda_id
          LEFT JOIN lotes l ON l.id = i.lote_id
         WHERE v.empresa_id = ? AND v.estado = 'concluida'
           AND substr(v.criado_em,1,10) BETWEEN ? AND ?
         GROUP BY mes
        UNION ALL
        SELECT substr(data_despesa,1,7) AS mes, 0 AS facturado, SUM(valor_centavos) AS custo
          FROM despesas WHERE empresa_id = ? AND data_despesa BETWEEN ? AND ?
         GROUP BY mes
      ) GROUP BY mes ORDER BY mes`,
    [empresaId, desde, ate, empresaId, desde, ate],
  );

  const despesasPorCategoria = all(
    `SELECT categoria, SUM(valor_centavos) AS total FROM despesas
      WHERE empresa_id = ? AND data_despesa BETWEEN ? AND ?
      GROUP BY categoria ORDER BY total DESC`,
    [empresaId, desde, ate],
  );

  const facturado = Number(vendas?.total ?? 0);
  const custoMercadorias = Number(custo?.total ?? 0);
  const totalDespesas = Number(despesas?.total ?? 0);

  res.json({
    periodo: { desde, ate },
    vendas: { documentos: Number(vendas?.documentos ?? 0), total_centavos: facturado, descontos_centavos: Number(vendas?.descontos ?? 0) },
    custo_mercadorias_centavos: custoMercadorias,
    margem_bruta_centavos: facturado - custoMercadorias,
    despesas: { total_centavos: totalDespesas, registos: Number(despesas?.registos ?? 0) },
    resultado_liquido_centavos: facturado - custoMercadorias - totalDespesas,
    por_mes: porMes,
    despesas_por_categoria: despesasPorCategoria,
  });
}));

export default router;
