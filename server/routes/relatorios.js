import { Router } from "express";
import { all, get } from "../db.js";
import { exigirPermissao } from "../auth.js";
import { assegurar } from "../erros.js";
import { alertasFilial, inventarioFilial } from "../services/stock.js";
import { dataLuanda, ultimosDias } from "../services/tempo.js";

const router = Router();

router.get("/relatorios/dashboard", exigirPermissao("dashboard:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const filialId = req.query.filialId || req.auth.filialId;
  const hoje = dataLuanda();

  const hojeResumo = get(
    `SELECT COUNT(*) AS vendas, COALESCE(SUM(total_centavos),0) AS total
       FROM vendas WHERE empresa_id = ? AND estado = 'concluida'
        AND substr(criado_em,1,10) = ? AND (? IS NULL OR filial_id = ?)`,
    [empresaId, hoje, filialId, filialId],
  );
  const mesResumo = get(
    `SELECT COUNT(*) AS vendas, COALESCE(SUM(total_centavos),0) AS total
       FROM vendas WHERE empresa_id = ? AND estado = 'concluida'
        AND substr(criado_em,1,7) = ? AND (? IS NULL OR filial_id = ?)`,
    [empresaId, hoje.slice(0, 7), filialId, filialId],
  );
  const pendentes = get(
    `SELECT COUNT(*) AS total FROM vendas WHERE empresa_id = ? AND origem = 'offline' AND sincronizada_em IS NOT NULL`,
    [empresaId],
  );

  const dias = ultimosDias(14);
  const porDia = all(
    `SELECT substr(criado_em,1,10) AS dia, COUNT(*) AS vendas, COALESCE(SUM(total_centavos),0) AS total
       FROM vendas WHERE empresa_id = ? AND estado = 'concluida'
        AND substr(criado_em,1,10) >= ? AND (? IS NULL OR filial_id = ?)
      GROUP BY dia`,
    [empresaId, dias[0], filialId, filialId],
  );
  const serie = dias.map((dia) => {
    const linha = porDia.find((d) => d.dia === dia);
    return { dia, vendas: Number(linha?.vendas ?? 0), total_centavos: Number(linha?.total ?? 0) };
  });

  const topProdutos = all(
    `SELECT i.medicamento_id, i.descricao, m.nome,
            SUM(i.quantidade) AS quantidade, SUM(i.total_centavos) AS total
       FROM itens_venda i
       JOIN vendas v ON v.id = i.venda_id
       JOIN medicamentos m ON m.id = i.medicamento_id
      WHERE v.empresa_id = ? AND v.estado = 'concluida' AND substr(v.criado_em,1,10) >= ?
      GROUP BY i.medicamento_id ORDER BY quantidade DESC LIMIT 5`,
    [empresaId, dias[0]],
  );

  const recentes = all(
    `SELECT v.id, v.numero, v.total_centavos, v.criado_em, v.estado, v.origem,
            u.nome AS utilizador_nome, f.nome AS filial_nome
       FROM vendas v LEFT JOIN utilizadores u ON u.id = v.utilizador_id
       LEFT JOIN filiais f ON f.id = v.filial_id
      WHERE v.empresa_id = ? AND (? IS NULL OR v.filial_id = ?)
      ORDER BY v.criado_em DESC LIMIT 6`,
    [empresaId, filialId, filialId],
  );

  const alertas = alertasFilial(empresaId, filialId);
  const inventario = inventarioFilial(empresaId, filialId);
  const valorStock = get(
    `SELECT COALESCE(SUM(ms.quantidade * l.preco_compra_centavos),0) AS custo
       FROM movimentos_stock ms JOIN lotes l ON l.id = ms.lote_id
      WHERE ms.empresa_id = ? AND ms.filial_id = ?`,
    [empresaId, filialId],
  );

  const totalVendasMes = Number(mesResumo?.total ?? 0);
  res.json({
    hoje: { vendas: Number(hojeResumo?.vendas ?? 0), total_centavos: Number(hojeResumo?.total ?? 0) },
    mes: { vendas: Number(mesResumo?.vendas ?? 0), total_centavos: totalVendasMes },
    ticket_medio_centavos: mesResumo?.vendas ? Math.round(totalVendasMes / mesResumo.vendas) : 0,
    produtos_em_alerta: inventario.filter((m) => m.estado !== "normal").length,
    lotes_vencidos: alertas.vencidos.length,
    lotes_a_expirar: alertas.aExpirar.length,
    valor_stock_centavos: Number(valorStock?.custo ?? 0),
    vendas_offline: Number(pendentes?.total ?? 0),
    serie,
    top_produtos: topProdutos,
    vendas_recentes: recentes,
    data_referencia: hoje,
  });
}));

router.get("/relatorios/vendas", exigirPermissao("relatorios:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const desde = req.query.desde || ultimosDias(30)[0];
  const ate = req.query.ate || dataLuanda();
  const filialId = req.query.filialId || null;
  const filtroFilial = filialId ? "AND filial_id = ?" : "";
  const params = filialId ? [empresaId, desde, ate, filialId] : [empresaId, desde, ate];

  const resumo = get(
    `SELECT COUNT(*) AS vendas, COALESCE(SUM(total_centavos),0) AS total,
            COALESCE(SUM(desconto_centavos),0) AS descontos
       FROM vendas WHERE empresa_id = ? AND estado = 'concluida'
        AND substr(criado_em,1,10) BETWEEN ? AND ? ${filtroFilial}`,
    params,
  );
  const porDia = all(
    `SELECT substr(criado_em,1,10) AS dia, COUNT(*) AS vendas, SUM(total_centavos) AS total
       FROM vendas WHERE empresa_id = ? AND estado = 'concluida'
        AND substr(criado_em,1,10) BETWEEN ? AND ? ${filtroFilial}
      GROUP BY dia ORDER BY dia`,
    params,
  );
  const porMetodo = all(
    `SELECT p.metodo, SUM(p.valor_centavos) AS total FROM pagamentos p
       JOIN vendas v ON v.id = p.venda_id
      WHERE v.empresa_id = ? AND v.estado = 'concluida'
        AND substr(v.criado_em,1,10) BETWEEN ? AND ? ${filialId ? "AND v.filial_id = ?" : ""}
      GROUP BY p.metodo`,
    params,
  );
  const porUtilizador = all(
    `SELECT u.nome AS utilizador, COUNT(*) AS vendas, SUM(v.total_centavos) AS total
       FROM vendas v LEFT JOIN utilizadores u ON u.id = v.utilizador_id
      WHERE v.empresa_id = ? AND v.estado = 'concluida'
        AND substr(v.criado_em,1,10) BETWEEN ? AND ? ${filialId ? "AND v.filial_id = ?" : ""}
      GROUP BY v.utilizador_id ORDER BY total DESC`,
    params,
  );
  const anuladas = get(
    `SELECT COUNT(*) AS total FROM vendas WHERE empresa_id = ?
        AND estado = 'anulada' AND substr(criado_em,1,10) BETWEEN ? AND ? ${filtroFilial}`,
    params,
  );

  res.json({
    periodo: { desde, ate },
    resumo: {
      vendas: Number(resumo?.vendas ?? 0),
      total_centavos: Number(resumo?.total ?? 0),
      descontos_centavos: Number(resumo?.descontos ?? 0),
      ticket_medio_centavos: resumo?.vendas ? Math.round(resumo.total / resumo.vendas) : 0,
      anuladas: Number(anuladas?.total ?? 0),
    },
    por_dia: porDia,
    por_metodo: porMetodo,
    por_utilizador: porUtilizador,
  });
}));

router.get("/relatorios/stock", exigirPermissao("relatorios:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const filialId = req.query.filialId || req.auth.filialId;
  const inventario = inventarioFilial(empresaId, filialId);
  const porCategoria = all(
    `SELECT COALESCE(c.nome,'Sem categoria') AS categoria,
            COUNT(DISTINCT m.id) AS produtos,
            COALESCE(SUM(ms.quantidade * l.preco_compra_centavos),0) AS valor
       FROM medicamentos m
       LEFT JOIN categorias c ON c.id = m.categoria_id
       LEFT JOIN lotes l ON l.medicamento_id = m.id
       LEFT JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
      WHERE m.empresa_id = ? AND m.ativo = 1
      GROUP BY categoria ORDER BY valor DESC`,
    [filialId, empresaId],
  );
  res.json({
    total_produtos: inventario.length,
    em_alerta: inventario.filter((m) => m.estado !== "normal").length,
    por_categoria: porCategoria,
    produtos: inventario,
  });
}));


router.get("/relatorios/rentabilidade", exigirPermissao("relatorios:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const desde = req.query.desde || ultimosDias(30)[0];
  const ate = req.query.ate || dataLuanda();
  const filialId = req.query.filialId || req.auth.filialId;

  const linhas = all(
    `SELECT m.id, m.nome, m.dosagem, m.preco_venda_centavos,
            COALESCE(SUM(i.quantidade), 0) AS qtd_vendida,
            COALESCE(SUM(i.quantidade * i.preco_unitario_centavos), 0) AS receita_centavos,
            COALESCE(SUM(i.quantidade * COALESCE(l.preco_compra_centavos, 0)), 0) AS custo_centavos
       FROM medicamentos m
       JOIN itens_venda i ON i.medicamento_id = m.id
       JOIN vendas v ON v.id = i.venda_id
       LEFT JOIN lotes l ON l.id = i.lote_id
      WHERE m.empresa_id = ? AND v.estado = 'concluida'
        AND substr(v.criado_em, 1, 10) BETWEEN ? AND ?
        AND (? IS NULL OR v.filial_id = ?)
      GROUP BY m.id
      ORDER BY receita_centavos DESC`,
    [empresaId, desde, ate, filialId, filialId],
  ).map((r) => {
    const receita = Number(r.receita_centavos);
    const custo = Number(r.custo_centavos);
    const lucro = receita - custo;
    const margem = receita > 0 ? Number(((lucro / receita) * 100).toFixed(2)) : 0;
    return {
      medicamento_id: r.id,
      nome: r.nome,
      dosagem: r.dosagem,
      qtd_vendida: Number(r.qtd_vendida),
      receita_centavos: receita,
      custo_centavos: custo,
      lucro_centavos: lucro,
      margem_percentagem: margem,
    };
  });

  const totais = linhas.reduce(
    (acc, r) => ({
      receita_centavos: acc.receita_centavos + r.receita_centavos,
      custo_centavos: acc.custo_centavos + r.custo_centavos,
      lucro_centavos: acc.lucro_centavos + r.lucro_centavos,
    }),
    { receita_centavos: 0, custo_centavos: 0, lucro_centavos: 0 },
  );

  res.json({
    periodo: { desde, ate },
    totais: {
      ...totais,
      margem_percentagem: totais.receita_centavos > 0
        ? Number(((totais.lucro_centavos / totais.receita_centavos) * 100).toFixed(2))
        : 0,
    },
    produtos: linhas,
  });
}));

export default router;
