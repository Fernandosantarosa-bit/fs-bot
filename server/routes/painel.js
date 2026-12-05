import { Router } from "express";
import { all, get, hojeISO } from "../db.js";
import { exigirPermissao } from "../auth.js";
import { assegurar } from "../erros.js";
import { inventarioFilial } from "../services/stock.js";
import { dataLuanda } from "../services/tempo.js";

const router = Router();
const num = (v) => Number(v ?? 0);
const diaMenos = (d) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);

router.get("/painel", exigirPermissao("dashboard:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const filialId = req.query.filialId || req.auth.filialId;
  const hoje = hojeISO();
  const mes = hoje.slice(0, 7);
  const daqui60 = diaMenos(-60);
  const desde30 = diaMenos(30);

  const vendasDia = get(
    `SELECT COUNT(*) AS documentos, COALESCE(SUM(total_centavos),0) AS total FROM vendas
      WHERE empresa_id = ? AND filial_id = ? AND estado = 'concluida' AND substr(criado_em,1,10) = ?`,
    [empresaId, filialId, hoje],
  );
  const vendasMes = get(
    `SELECT COUNT(*) AS documentos, COALESCE(SUM(total_centavos),0) AS total FROM vendas
      WHERE empresa_id = ? AND filial_id = ? AND estado = 'concluida' AND substr(criado_em,1,7) = ?`,
    [empresaId, filialId, mes],
  );

  const inventario = inventarioFilial(empresaId, filialId);
  const disponiveis = inventario.filter((m) => num(m.stock_valido) > 0).length;
  const stockBaixo = inventario.filter((m) => m.estado === "stock_minimo" || m.estado === "sem_stock" || m.estado === "ruptura").length;

  const lotes = get(
    `SELECT
       SUM(CASE WHEN l.data_validade < ? THEN 1 ELSE 0 END) AS expirados,
       SUM(CASE WHEN l.data_validade >= ? AND l.data_validade <= ? THEN 1 ELSE 0 END) AS a_expirar
     FROM lotes l WHERE l.empresa_id = ?`,
    [hoje, hoje, daqui60, empresaId],
  );

  const comprasMes = get(
    `SELECT COUNT(*) AS documentos, COALESCE(SUM(total_centavos),0) AS total FROM compras
      WHERE empresa_id = ? AND estado <> 'anulada' AND substr(criado_em,1,7) = ?`,
    [empresaId, mes],
  );
  const despesasMes = get(
    `SELECT COUNT(*) AS registos, COALESCE(SUM(valor_centavos),0) AS total FROM despesas
      WHERE empresa_id = ? AND substr(data_despesa,1,7) = ?`,
    [empresaId, mes],
  );

  const custo = get(
    `SELECT COALESCE(SUM(i.quantidade * COALESCE(l.preco_compra_centavos,0)),0) AS total
       FROM itens_venda i JOIN vendas v ON v.id = i.venda_id
       LEFT JOIN lotes l ON l.id = i.lote_id
      WHERE v.empresa_id = ? AND v.filial_id = ? AND v.estado = 'concluida'
        AND substr(v.criado_em,1,7) = ?`,
    [empresaId, filialId, mes],
  );

  const valorStock = get(
    `SELECT COALESCE(SUM(ms.quantidade * l.preco_compra_centavos),0) AS total
       FROM movimentos_stock ms JOIN lotes l ON l.id = ms.lote_id
      WHERE ms.empresa_id = ? AND ms.filial_id = ? AND l.data_validade >= ?`,
    [empresaId, filialId, hoje],
  );

  const serie = all(
    `SELECT substr(criado_em,1,10) AS dia, SUM(total_centavos) AS total, COUNT(*) AS documentos
       FROM vendas WHERE empresa_id = ? AND filial_id = ? AND estado = 'concluida'
        AND substr(criado_em,1,10) >= ? GROUP BY dia ORDER BY dia`,
    [empresaId, filialId, diaMenos(13)],
  );
  const mapaSerie = new Map(serie.map((r) => [r.dia, r]));
  const serie14 = Array.from({ length: 14 }, (_, i) => {
    const d = diaMenos(13 - i);
    const r = mapaSerie.get(d);
    return { dia: d, total_centavos: num(r?.total), documentos: num(r?.documentos) };
  });

  const topProdutos = all(
    `SELECT m.nome, SUM(i.quantidade) AS quantidade, SUM(i.total_centavos) AS total
       FROM itens_venda i JOIN vendas v ON v.id = i.venda_id
       JOIN medicamentos m ON m.id = i.medicamento_id
      WHERE v.empresa_id = ? AND v.filial_id = ? AND v.estado = 'concluida'
        AND substr(v.criado_em,1,10) >= ?
      GROUP BY m.id ORDER BY total DESC LIMIT 5`,
    [empresaId, filialId, desde30],
  );

  const actividade = all(
    `SELECT a.criado_em, a.acao, a.entidade, a.entidade_id, u.nome AS utilizador FROM registos_auditoria a
       LEFT JOIN utilizadores u ON u.id = a.utilizador_id
      WHERE a.empresa_id = ? ORDER BY a.criado_em DESC LIMIT 8`,
    [empresaId],
  );

  const facturado = num(vendasMes?.total);
  const custoMercadorias = num(custo?.total);
  const despesas = num(despesasMes?.total);
  const margemBruta = facturado - custoMercadorias;

  res.json({
    data: dataLuanda(),
    filial_id: filialId,
    tem_dados: facturado > 0 || num(vendasDia?.documentos) > 0 || inventario.length > 0,
    vendas_dia: { total_centavos: num(vendasDia?.total), documentos: num(vendasDia?.documentos) },
    facturacao_mes: { total_centavos: facturado, documentos: num(vendasMes?.documentos) },
    produtos: { disponiveis, stock_baixo: stockBaixo, total: inventario.length },
    validades: { expirados: num(lotes?.expirados), a_expirar: num(lotes?.a_expirar) },
    compras_mes: { total_centavos: num(comprasMes?.total), documentos: num(comprasMes?.documentos) },
    despesas_mes: { total_centavos: despesas, registos: num(despesasMes?.registos) },
    lucro_mes: {
      facturado_centavos: facturado,
      custo_centavos: custoMercadorias,
      despesas_centavos: despesas,
      margem_bruta_centavos: margemBruta,
      liquido_centavos: margemBruta - despesas,
    },
    valor_stock_centavos: num(valorStock?.total),
    serie_14d: serie14,
    top_produtos: topProdutos,
    actividade,
  });
}));

export default router;
