import { Router } from "express";
import { all, get } from "../db.js";
import { exigirPermissao } from "../auth.js";
import { assegurar, erro400 } from "../erros.js";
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

/* --------------------------------------------------------------------------
   LUCROS E RENTABILIDADE
   Receita pelos totais reais das vendas concluídas (descontos incluídos),
   custo pelos lotes efectivamente dispensados (FEFO), devoluções de venda e
   despesas operacionais pagas/pendentes. Nenhum valor é estimado.
   -------------------------------------------------------------------------- */
const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

function percentagem(valor, base) {
  return base > 0 ? Number(((valor / base) * 100).toFixed(2)) : 0;
}

router.get("/relatorios/lucros", exigirPermissao("relatorios:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const hoje = dataLuanda();
  const desde = String(req.query.desde ?? `${hoje.slice(0, 7)}-01`);
  const ate = String(req.query.ate ?? hoje);
  if (!DATA_ISO.test(desde) || !DATA_ISO.test(ate)) {
    throw erro400("Datas inválidas. Use o formato AAAA-MM-DD.", { codigo: "DATA_INVALIDA" });
  }
  if (desde > ate) {
    throw erro400("A data inicial não pode ser posterior à data final.", { codigo: "INTERVALO_INVALIDO" });
  }
  const filialId = req.query.filialId || req.auth.filialId;
  const filtroFilial = "(? IS NULL OR filial_id = ?)";
  const paramsFilial = [filialId, filialId];
  const filtroFilialV = "(? IS NULL OR v.filial_id = ?)";

  const vendas = get(
    `SELECT COUNT(*) AS documentos,
            COALESCE(SUM(subtotal_centavos), 0) AS subtotal,
            COALESCE(SUM(desconto_centavos), 0) AS desconto,
            COALESCE(SUM(total_centavos), 0) AS total
       FROM vendas
      WHERE empresa_id = ? AND estado = 'concluida'
        AND substr(criado_em, 1, 10) BETWEEN ? AND ?
        AND ${filtroFilial}`,
    [empresaId, desde, ate, ...paramsFilial],
  );

  const itens = get(
    `SELECT COALESCE(SUM(i.total_centavos), 0) AS total,
            COALESCE(SUM(i.desconto_centavos), 0) AS desconto,
            COALESCE(SUM(i.quantidade), 0) AS unidades,
            COALESCE(SUM(i.quantidade * COALESCE(l.preco_compra_centavos, 0)), 0) AS custo,
            COALESCE(SUM(CASE WHEN l.id IS NULL THEN i.total_centavos ELSE 0 END), 0) AS sem_lote
       FROM itens_venda i
       JOIN vendas v ON v.id = i.venda_id
       LEFT JOIN lotes l ON l.id = i.lote_id
      WHERE v.empresa_id = ? AND v.estado = 'concluida'
        AND substr(v.criado_em, 1, 10) BETWEEN ? AND ?
        AND ${filtroFilialV}`,
    [empresaId, desde, ate, ...paramsFilial],
  );

  const devolucoes = get(
    `SELECT COUNT(*) AS documentos, COALESCE(SUM(total_centavos), 0) AS total
       FROM devolucoes_venda
      WHERE empresa_id = ? AND estado = 'registada'
        AND substr(criado_em, 1, 10) BETWEEN ? AND ?
        AND ${filtroFilial}`,
    [empresaId, desde, ate, ...paramsFilial],
  );

  const devolucoesCusto = get(
    `SELECT COALESCE(SUM(di.quantidade * COALESCE(l.preco_compra_centavos, 0)), 0) AS custo
       FROM devolucoes_venda_itens di
       JOIN devolucoes_venda d ON d.id = di.devolucao_id
       LEFT JOIN lotes l ON l.id = di.lote_id
      WHERE d.empresa_id = ? AND d.estado = 'registada'
        AND substr(d.criado_em, 1, 10) BETWEEN ? AND ?
        AND (? IS NULL OR d.filial_id = ?)`,
    [empresaId, desde, ate, ...paramsFilial],
  );

  const despesas = get(
    `SELECT COUNT(*) AS registos,
            COALESCE(SUM(valor_centavos), 0) AS total,
            COALESCE(SUM(CASE WHEN pago = 1 THEN valor_centavos ELSE 0 END), 0) AS pagas,
            COALESCE(SUM(CASE WHEN pago = 0 THEN valor_centavos ELSE 0 END), 0) AS pendentes
       FROM despesas
      WHERE empresa_id = ? AND data_despesa BETWEEN ? AND ?
        AND (? IS NULL OR filial_id IS NULL OR filial_id = ?)`,
    [empresaId, desde, ate, ...paramsFilial],
  );

  const produtos = all(
    `SELECT m.id AS medicamento_id, m.nome, m.dosagem,
            SUM(i.quantidade) AS qtd_vendida,
            SUM(i.total_centavos) AS receita_centavos,
            SUM(i.desconto_centavos) AS desconto_centavos,
            SUM(i.quantidade * COALESCE(l.preco_compra_centavos, 0)) AS custo_centavos
       FROM itens_venda i
       JOIN vendas v ON v.id = i.venda_id
       JOIN medicamentos m ON m.id = i.medicamento_id
       LEFT JOIN lotes l ON l.id = i.lote_id
      WHERE v.empresa_id = ? AND v.estado = 'concluida'
        AND substr(v.criado_em, 1, 10) BETWEEN ? AND ?
        AND ${filtroFilialV}
      GROUP BY m.id
      ORDER BY receita_centavos DESC`,
    [empresaId, desde, ate, ...paramsFilial],
  ).map((linha) => {
    const receita = Number(linha.receita_centavos);
    const custo = Number(linha.custo_centavos);
    const lucro = receita - custo;
    return {
      medicamento_id: linha.medicamento_id,
      nome: linha.nome,
      dosagem: linha.dosagem,
      qtd_vendida: Number(linha.qtd_vendida),
      desconto_centavos: Number(linha.desconto_centavos),
      receita_centavos: receita,
      custo_centavos: custo,
      lucro_centavos: lucro,
      margem_percentagem: percentagem(lucro, receita),
    };
  });

  const categorias = all(
    `SELECT COALESCE(NULLIF(TRIM(cat.nome), ''), 'Sem categoria') AS categoria,
            SUM(i.quantidade) AS qtd_vendida,
            SUM(i.total_centavos) AS receita_centavos,
            SUM(i.quantidade * COALESCE(l.preco_compra_centavos, 0)) AS custo_centavos
       FROM itens_venda i
       JOIN vendas v ON v.id = i.venda_id
       JOIN medicamentos m ON m.id = i.medicamento_id
       LEFT JOIN categorias cat ON cat.id = m.categoria_id
       LEFT JOIN lotes l ON l.id = i.lote_id
      WHERE v.empresa_id = ? AND v.estado = 'concluida'
        AND substr(v.criado_em, 1, 10) BETWEEN ? AND ?
        AND ${filtroFilialV}
      GROUP BY categoria
      ORDER BY receita_centavos DESC`,
    [empresaId, desde, ate, ...paramsFilial],
  ).map((linha) => {
    const receita = Number(linha.receita_centavos);
    const custo = Number(linha.custo_centavos);
    return {
      categoria: linha.categoria,
      qtd_vendida: Number(linha.qtd_vendida),
      receita_centavos: receita,
      custo_centavos: custo,
      lucro_centavos: receita - custo,
      margem_percentagem: percentagem(receita - custo, receita),
    };
  });

  const despesasPorCategoria = all(
    `SELECT categoria, COUNT(*) AS registos,
            SUM(valor_centavos) AS total_centavos,
            SUM(CASE WHEN pago = 1 THEN valor_centavos ELSE 0 END) AS pagas_centavos,
            SUM(CASE WHEN pago = 0 THEN valor_centavos ELSE 0 END) AS pendentes_centavos
       FROM despesas
      WHERE empresa_id = ? AND data_despesa BETWEEN ? AND ?
        AND (? IS NULL OR filial_id IS NULL OR filial_id = ?)
      GROUP BY categoria
      ORDER BY total_centavos DESC`,
    [empresaId, desde, ate, ...paramsFilial],
  ).map((linha) => ({
    categoria: linha.categoria,
    registos: Number(linha.registos),
    total_centavos: Number(linha.total_centavos),
    pagas_centavos: Number(linha.pagas_centavos),
    pendentes_centavos: Number(linha.pendentes_centavos),
  }));

  /* Série: diária até 92 dias, mensal para intervalos maiores. */
  const diasIntervalo =
    Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400000) + 1;
  const granularidade = diasIntervalo > 92 ? "mes" : "dia";
  const chaveVenda = granularidade === "mes" ? "substr(v.criado_em, 1, 7)" : "substr(v.criado_em, 1, 10)";
  const chaveDevolucao = granularidade === "mes" ? "substr(d.criado_em, 1, 7)" : "substr(d.criado_em, 1, 10)";
  const chaveDespesa = granularidade === "mes" ? "substr(data_despesa, 1, 7)" : "data_despesa";

  const serieVendas = all(
    `SELECT ${chaveVenda} AS chave, COUNT(*) AS documentos, SUM(v.total_centavos) AS receita
       FROM vendas v
      WHERE v.empresa_id = ? AND v.estado = 'concluida'
        AND substr(v.criado_em, 1, 10) BETWEEN ? AND ?
        AND ${filtroFilialV}
      GROUP BY chave`,
    [empresaId, desde, ate, ...paramsFilial],
  );
  const serieCusto = all(
    `SELECT ${chaveVenda} AS chave, SUM(i.quantidade * COALESCE(l.preco_compra_centavos, 0)) AS custo
       FROM itens_venda i
       JOIN vendas v ON v.id = i.venda_id
       LEFT JOIN lotes l ON l.id = i.lote_id
      WHERE v.empresa_id = ? AND v.estado = 'concluida'
        AND substr(v.criado_em, 1, 10) BETWEEN ? AND ?
        AND ${filtroFilialV}
      GROUP BY chave`,
    [empresaId, desde, ate, ...paramsFilial],
  );
  const serieDevolucoes = all(
    `SELECT ${chaveDevolucao} AS chave, SUM(d.total_centavos) AS valor
       FROM devolucoes_venda d
      WHERE d.empresa_id = ? AND d.estado = 'registada'
        AND substr(d.criado_em, 1, 10) BETWEEN ? AND ?
        AND (? IS NULL OR d.filial_id = ?)
      GROUP BY chave`,
    [empresaId, desde, ate, ...paramsFilial],
  );
  const serieDevolucoesCusto = all(
    `SELECT ${chaveDevolucao} AS chave,
            SUM(di.quantidade * COALESCE(l.preco_compra_centavos, 0)) AS custo
       FROM devolucoes_venda_itens di
       JOIN devolucoes_venda d ON d.id = di.devolucao_id
       LEFT JOIN lotes l ON l.id = di.lote_id
      WHERE d.empresa_id = ? AND d.estado = 'registada'
        AND substr(d.criado_em, 1, 10) BETWEEN ? AND ?
        AND (? IS NULL OR d.filial_id = ?)
      GROUP BY chave`,
    [empresaId, desde, ate, ...paramsFilial],
  );
  const serieDespesas = all(
    `SELECT ${chaveDespesa} AS chave, SUM(valor_centavos) AS valor
       FROM despesas
      WHERE empresa_id = ? AND data_despesa BETWEEN ? AND ?
        AND (? IS NULL OR filial_id IS NULL OR filial_id = ?)
      GROUP BY chave`,
    [empresaId, desde, ate, ...paramsFilial],
  );

  const chaves = Array.from(new Set([
    ...serieVendas.map((l) => l.chave),
    ...serieCusto.map((l) => l.chave),
    ...serieDevolucoes.map((l) => l.chave),
    ...serieDespesas.map((l) => l.chave),
  ])).sort();
  const serie = chaves.map((chave) => {
    const venda = serieVendas.find((l) => l.chave === chave);
    const custo = serieCusto.find((l) => l.chave === chave);
    const devolucao = serieDevolucoes.find((l) => l.chave === chave);
    const devolucaoCusto = serieDevolucoesCusto.find((l) => l.chave === chave);
    const despesa = serieDespesas.find((l) => l.chave === chave);
    const receita = Number(venda?.receita ?? 0) - Number(devolucao?.valor ?? 0);
    const custoValor = Number(custo?.custo ?? 0) - Number(devolucaoCusto?.custo ?? 0);
    return {
      chave,
      etiqueta: granularidade === "mes" ? chave.split("-").reverse().join("/") : chave.slice(8) + "/" + chave.slice(5, 7),
      documentos: Number(venda?.documentos ?? 0),
      receita_centavos: receita,
      custo_centavos: custoValor,
      lucro_bruto_centavos: receita - custoValor,
      despesas_centavos: Number(despesa?.valor ?? 0),
    };
  });

  /* Comparação dos últimos seis meses que terminam no período. */
  const mesFinal = ate.slice(0, 7);
  const [anoFinal, mesNumero] = mesFinal.split("-").map(Number);
  const inicioSeis = new Date(Date.UTC(anoFinal, mesNumero - 6, 1)).toISOString().slice(0, 10);
  const receitaMensal = all(
    `SELECT substr(v.criado_em, 1, 7) AS mes, SUM(v.total_centavos) AS receita
       FROM vendas v
      WHERE v.empresa_id = ? AND v.estado = 'concluida'
        AND substr(v.criado_em, 1, 10) BETWEEN ? AND ?
        AND ${filtroFilialV}
      GROUP BY mes`,
    [empresaId, inicioSeis, ate, ...paramsFilial],
  );
  const custoMensal = all(
    `SELECT substr(v.criado_em, 1, 7) AS mes, SUM(i.quantidade * COALESCE(l.preco_compra_centavos, 0)) AS custo
       FROM itens_venda i
       JOIN vendas v ON v.id = i.venda_id
       LEFT JOIN lotes l ON l.id = i.lote_id
      WHERE v.empresa_id = ? AND v.estado = 'concluida'
        AND substr(v.criado_em, 1, 10) BETWEEN ? AND ?
        AND ${filtroFilialV}
      GROUP BY mes`,
    [empresaId, inicioSeis, ate, ...paramsFilial],
  );
  const mensal = Array.from(new Set([
    ...receitaMensal.map((l) => l.mes), ...custoMensal.map((l) => l.mes),
  ])).sort().map((mes) => {
    const receita = Number(receitaMensal.find((l) => l.mes === mes)?.receita ?? 0);
    const custo = Number(custoMensal.find((l) => l.mes === mes)?.custo ?? 0);
    return {
      mes,
      etiqueta: mes.split("-").reverse().join("/"),
      receita_centavos: receita,
      custo_centavos: custo,
      lucro_bruto_centavos: receita - custo,
    };
  });

  const receita = Number(vendas.total);
  const receitaProdutos = Number(itens.total);
  const descontoGlobal = Number(vendas.desconto);
  const receitaLiquida = receita - Number(devolucoes.total);
  const custoBruto = Number(itens.custo);
  const custoLiquido = custoBruto - Number(devolucoesCusto.custo);
  const lucroBruto = receitaLiquida - custoLiquido;
  const despesasTotal = Number(despesas.total);
  const liquido = lucroBruto - despesasTotal;

  res.json({
    periodo: { desde, ate, dias: diasIntervalo, granularidade },
    indicadores: {
      quantidade_vendas: Number(vendas.documentos),
      unidades_vendidas: Number(itens.unidades),
      receita_produtos_centavos: receitaProdutos,
      desconto_global_centavos: descontoGlobal,
      desconto_linhas_centavos: Number(itens.desconto),
      receita_centavos: receita,
      devolucoes_centavos: Number(devolucoes.total),
      devolucoes_documentos: Number(devolucoes.documentos),
      devolucoes_custo_centavos: Number(devolucoesCusto.custo),
      receita_liquida_centavos: receitaLiquida,
      custo_centavos: custoLiquido,
      lucro_bruto_centavos: lucroBruto,
      margem_bruta_percentagem: percentagem(lucroBruto, receitaLiquida),
      despesas_centavos: despesasTotal,
      despesas_registos: Number(despesas.registos),
      despesas_pagas_centavos: Number(despesas.pagas),
      despesas_pendentes_centavos: Number(despesas.pendentes),
      lucro_liquido_centavos: liquido,
      margem_liquida_percentagem: percentagem(liquido, receitaLiquida),
      ticket_medio_centavos: vendas.documentos ? Math.round(receita / Number(vendas.documentos)) : 0,
    },
    reconciliacao: {
      receita_cabecalhos_centavos: receita,
      soma_linhas_centavos: receitaProdutos,
      desconto_global_centavos: descontoGlobal,
      diferenca_centavos: receita - (receitaProdutos - descontoGlobal),
      vendas_sem_custo_centavos: Number(itens.sem_lote),
    },
    tem_dados: Number(vendas.documentos) > 0 || Number(devolucoes.documentos) > 0 || Number(despesas.registos) > 0,
    serie,
    mensal,
    produtos,
    categorias,
    despesas_por_categoria: despesasPorCategoria,
  });
}));

export default router;
