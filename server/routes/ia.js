import { Router } from "express";
import { all, get, hojeISO, run, transacao } from "../db.js";
import { exigirPermissao, temPermissao } from "../auth.js";
import { assegurar, erro400 } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import { dataLuanda, ultimosDias } from "../services/tempo.js";

const router = Router();

const num = (v) => Number(v ?? 0);
const kz = (centavos) => (num(centavos) / 100).toFixed(2).replace(".", ",") + " Kz";

/* -------------------------------- LUGAFARMA IA ----------------------------- */
/* Motor determinístico: analisa exclusivamente dados reais da empresa.       */
/* Não é um modelo generativo nem produz valores estimados ou inventados.     */

router.get("/ia/insights", exigirPermissao("ia:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const filialId = req.auth.filialId;
  const hoje = hojeISO();
  const [desde30] = ultimosDias(30);
  const [desde60] = ultimosDias(60);
  const daqui60 = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);

  const inventario = all(
    `SELECT m.id, m.nome, m.stock_minimo, m.preco_venda_centavos, m.preco_compra_centavos,
            COALESCE(SUM(CASE WHEN l.data_validade >= ? AND l.bloqueado = 0 THEN ms.quantidade ELSE 0 END), 0) AS stock_valido
       FROM medicamentos m
       LEFT JOIN lotes l ON l.medicamento_id = m.id
       LEFT JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
      WHERE m.empresa_id = ? AND m.ativo = 1
      GROUP BY m.id`,
    [hoje, filialId, empresaId],
  );

  const vendidos30 = all(
    `SELECT i.medicamento_id, SUM(i.quantidade) AS quantidade, SUM(i.total_centavos) AS receita
       FROM itens_venda i JOIN vendas v ON v.id = i.venda_id
      WHERE v.empresa_id = ? AND v.filial_id = ? AND v.estado = 'concluida'
        AND substr(v.criado_em,1,10) >= ?
      GROUP BY i.medicamento_id ORDER BY receita DESC`,
    [empresaId, filialId, desde30],
  );
  const vendasPorProduto = new Map(vendidos30.map((v) => [v.medicamento_id, v]));

  const vencidos = all(
    `SELECT l.id, l.numero_lote, l.data_validade, m.nome AS medicamento,
            COALESCE(SUM(ms.quantidade),0) AS stock
       FROM lotes l JOIN medicamentos m ON m.id = l.medicamento_id
       LEFT JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
      WHERE l.empresa_id = ? AND l.data_validade < ?
      GROUP BY l.id HAVING stock > 0 ORDER BY l.data_validade`,
    [filialId, empresaId, hoje],
  );

  const aExpirar = all(
    `SELECT l.id, l.numero_lote, l.data_validade, m.id AS medicamento_id, m.nome AS medicamento,
            COALESCE(SUM(ms.quantidade),0) AS stock
       FROM lotes l JOIN medicamentos m ON m.id = l.medicamento_id
       LEFT JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
      WHERE l.empresa_id = ? AND l.data_validade >= ? AND l.data_validade <= ?
      GROUP BY l.id HAVING stock > 0 ORDER BY l.data_validade LIMIT 20`,
    [filialId, empresaId, hoje, daqui60],
  );

  const facturacao = get(
    `SELECT COUNT(*) AS documentos, COALESCE(SUM(total_centavos),0) AS total
       FROM vendas WHERE empresa_id = ? AND filial_id = ? AND estado = 'concluida'
        AND substr(criado_em,1,10) >= ?`,
    [empresaId, filialId, desde30],
  );
  const despesas = get(
    `SELECT COALESCE(SUM(valor_centavos),0) AS total FROM despesas
      WHERE empresa_id = ? AND data_despesa >= ?`,
    [empresaId, desde30],
  );

  const insights = [];

  if (vencidos.length > 0) {
    insights.push({
      tipo: "critico",
      titulo: `${vencidos.length} lote(s) vencido(s) com stock`,
      detalhe: `Existem unidades fora da validade em stock, que não podem ser vendidas. Registe a quebra para regularizar o inventário.`,
      modulo: "/lotes",
      accao: "Ver lotes",
    });
  }

  const rupturas = inventario.filter((m) => num(m.stock_valido) <= 0 && vendasPorProduto.has(m.id));
  if (rupturas.length > 0) {
    const nomes = rupturas.slice(0, 3).map((m) => m.nome).join(", ");
    insights.push({
      tipo: "atencao",
      titulo: `${rupturas.length} produto(s) vendidos nos últimos 30 dias estão sem stock`,
      detalhe: `Ruptura detectada em ${nomes}${rupturas.length > 3 ? " e outros" : ""}. Considere repor junto do fornecedor habitual.`,
      modulo: "/compras",
      accao: "Criar compra",
    });
  }

  const abaixoMinimo = inventario.filter((m) => num(m.stock_valido) > 0 && num(m.stock_valido) <= num(m.stock_minimo));
  if (abaixoMinimo.length > 0) {
    insights.push({
      tipo: "atencao",
      titulo: `${abaixoMinimo.length} produto(s) no limite do stock mínimo`,
      detalhe: "O stock disponível atingiu o nível definido como mínimo para estes produtos.",
      modulo: "/stock",
      accao: "Ver stock",
    });
  }

  if (aExpirar.length > 0) {
    insights.push({
      tipo: "atencao",
      titulo: `${aExpirar.length} lote(s) expiram nos próximos 60 dias`,
      detalhe: "Priorize a dispensa destes lotes (FEFO) para reduzir perdas por validade.",
      modulo: "/lotes",
      accao: "Ver validades",
    });
  }

  const margemBaixa = inventario.filter((m) => {
    const venda = num(m.preco_venda_centavos);
    return venda > 0 && m.preco_compra_centavos && num(m.preco_compra_centavos) / venda > 0.9;
  });
  if (margemBaixa.length > 0) {
    insights.push({
      tipo: "oportunidade",
      titulo: `${margemBaixa.length} produto(s) com margem inferior a 10%`,
      detalhe: "Rever preço de venda ou custo de aquisição destes produtos.",
      modulo: "/medicamentos",
      accao: "Ver produtos",
    });
  }

  if (num(facturacao?.documentos) === 0) {
    insights.push({
      tipo: "info",
      titulo: "Sem vendas registadas nos últimos 30 dias",
      detalhe: "A análise será preenchida assim que começarem a existir vendas reais.",
      modulo: "/pos",
      accao: "Abrir POS",
    });
  } else {
    const ticket = num(facturacao.total) / num(facturacao.documentos);
    const top = vendidos30[0];
    insights.push({
      tipo: "info",
      titulo: `Ticket médio de ${kz(ticket)} nos últimos 30 dias`,
      detalhe: `${num(facturacao.documentos)} venda(s) concluída(s), num total de ${kz(facturacao.total)}.${
        top ? ` Produto com maior receita: ${inventario.find((m) => m.id === top.medicamento_id)?.nome ?? "—"}.` : ""
      }`,
      modulo: "/relatorios",
      accao: "Ver relatórios",
    });
  }

  const totalDespesas = num(despesas?.total);
  if (totalDespesas > 0 && num(facturacao?.total) > 0) {
    const peso = (totalDespesas / num(facturacao.total)) * 100;
    if (peso > 40) {
      insights.push({
        tipo: "atencao",
        titulo: `Despesas representam ${peso.toFixed(0)}% da facturação de 30 dias`,
        detalhe: "Analise as categorias de despesa com maior peso na tesouraria.",
        modulo: "/tesouraria",
        accao: "Abrir tesouraria",
      });
    }
  }

  /* ------------------------- LUGA INTELIGÊNCIA --------------------------- */
  /* Baixa rotação: produtos com stock e sem venda nos últimos 60 dias. */
  const vendidos60 = all(
    `SELECT i.medicamento_id, SUM(i.quantidade) AS quantidade
       FROM itens_venda i JOIN vendas v ON v.id = i.venda_id
      WHERE v.empresa_id = ? AND v.filial_id = ? AND v.estado = 'concluida'
        AND substr(v.criado_em,1,10) >= ?
      GROUP BY i.medicamento_id`,
    [empresaId, filialId, desde60],
  );
  const vendidos60Ids = new Set(vendidos60.map((v) => v.medicamento_id));
  const baixaRotacao = inventario
    .filter((m) => num(m.stock_valido) > 0 && !vendidos60Ids.has(m.id))
    .map((m) => ({ id: m.id, nome: m.nome, stock: num(m.stock_valido) }));
  if (baixaRotacao.length > 0) {
    insights.push({
      tipo: "oportunidade",
      titulo: `${baixaRotacao.length} produto(s) com stock e sem venda nos últimos 60 dias`,
      detalhe: `Produtos com stock disponível mas sem movimento de venda recente. Considere promoção ou devolução. Ex.: ${baixaRotacao.slice(0, 3).map((p) => p.nome).join(", ")}.`,
      modulo: "/stock",
      accao: "Ver stock",
    });
  }

  /* Reposição sugerida: média diária de venda (30d) × cobertura 30 dias − stock. */
  const reposicao = [];
  const diasCobertura = 30;
  for (const v of vendidos30) {
    const produto = inventario.find((m) => m.id === v.medicamento_id);
    if (!produto) continue;
    const mediaDia = num(v.quantidade) / 30;
    if (mediaDia <= 0) continue;
    const necessidade = Math.ceil(mediaDia * diasCobertura);
    const stockActual = num(produto.stock_valido);
    const sugerido = Math.max(0, necessidade - stockActual);
    if (sugerido > 0) {
      reposicao.push({
        medicamento_id: produto.id,
        nome: produto.nome,
        stock_actual: stockActual,
        media_venda_dia: Number(mediaDia.toFixed(2)),
        cobertura_dias: diasCobertura,
        quantidade_sugerida: sugerido,
        justificacao: `Média de ${mediaDia.toFixed(2)} un./dia nos últimos 30 dias; para ${diasCobertura} dias de cobertura são necessárias ${necessidade} unidades, existem ${stockActual}.`,
      });
    }
  }
  reposicao.sort((a, b) => b.quantidade_sugerida - a.quantidade_sugerida);
  if (reposicao.length > 0) {
    insights.push({
      tipo: "info",
      titulo: `${reposicao.length} produto(s) com sugestão de reposição`,
      detalhe: `Quantidades calculadas a partir da média real de vendas dos últimos 30 dias e do stock disponível.`,
      modulo: "/compras",
      accao: "Criar compra",
    });
  }

  /* Perdas por validade: valor em risco nos lotes a expirar em 60 dias. */
  const valorRiscoCentavos = aExpirar.reduce((acc, l) => {
    const p = inventario.find((m) => m.id === l.medicamento_id);
    const preco = p ? num(p.preco_venda_centavos) : 0;
    return acc + num(l.stock) * preco;
  }, 0);
  if (aExpirar.length > 0 && valorRiscoCentavos > 0) {
    insights.push({
      tipo: "atencao",
      titulo: `Valor em risco por validade: ${kz(valorRiscoCentavos)}`,
      detalhe: `${aExpirar.length} lote(s) expiram nos próximos 60 dias. Priorize a dispensa FEFO para reduzir perdas.`,
      modulo: "/lotes",
      accao: "Ver validades",
    });
  }

  /* Comparação por filial (apenas agregados, sem dados clínicos). */
  const porFilial = all(
    `SELECT f.id, f.nome,
            COUNT(v.id) AS documentos,
            COALESCE(SUM(v.total_centavos),0) AS total_centavos
       FROM filiais f
       LEFT JOIN vendas v ON v.filial_id = f.id AND v.empresa_id = ?
        AND v.estado = 'concluida' AND substr(v.criado_em,1,10) >= ?
      WHERE f.empresa_id = ? AND f.ativo = 1
      GROUP BY f.id ORDER BY total_centavos DESC`,
    [empresaId, desde30, empresaId],
  );
  const comparacaoFiliais = porFilial.map((f) => ({
    filial_id: f.id,
    nome: f.nome,
    documentos: Number(f.documentos ?? 0),
    total_centavos: Number(f.total_centavos ?? 0),
  }));

  /* Detecção de anomalias operacionais (regras explicáveis). */
  const anomalias = [];
  const vendasDescontoAlto = get(
    `SELECT COUNT(*) AS c FROM vendas
      WHERE empresa_id = ? AND filial_id = ? AND estado = 'concluida'
        AND substr(criado_em,1,10) >= ?
        AND total_centavos > 0 AND desconto_centavos * 1.0 / total_centavos > 0.3`,
    [empresaId, filialId, desde30],
  );
  if (num(vendasDescontoAlto?.c) > 0) {
    anomalias.push({
      tipo: "atencao",
      titulo: `${num(vendasDescontoAlto.c)} venda(s) com desconto superior a 30%`,
      detalhe: "Verifique a autorização e o motivo dos descontos elevados.",
      modulo: "/vendas",
    });
  }
  const vendasAnuladas = get(
    `SELECT COUNT(*) AS c FROM vendas
      WHERE empresa_id = ? AND filial_id = ? AND estado = 'anulada'
        AND substr(criado_em,1,10) >= ?`,
    [empresaId, filialId, desde30],
  );
  if (num(vendasAnuladas?.c) >= 5) {
    anomalias.push({
      tipo: "atencao",
      titulo: `${num(vendasAnuladas.c)} venda(s) anulada(s) nos últimos 30 dias`,
      detalhe: "Volume elevado de anulações; confirme procedimentos e autorizações.",
      modulo: "/vendas",
    });
  }
  for (const a of anomalias) insights.push(a);

  res.json({
    gerado_em: new Date().toISOString(),
    tipo_analise: "deterministica",
    nota: "Análise calculada sobre os registos reais da empresa. Não utiliza dados estimados nem inventados.",
    base: {
      produtos: inventario.length,
      vendas_30d: num(facturacao?.documentos),
      facturacao_30d_centavos: num(facturacao?.total),
      despesas_30d_centavos: totalDespesas,
      desde: desde30,
      ate: dataLuanda(),
    },
    insights,
    baixa_rotacao: baixaRotacao,
    reposicao,
    comparacao_filiais: comparacaoFiliais,
    anomalias,
  });
}));

router.get("/ia/reposicao", exigirPermissao("ia:ler"), assegurar((req, res) => {
  res.redirect(307, "/api/ia/insights");
}));


/* --------------------------- LUGAFARMA AI — ASSISTENTE UNIVERSAL --------------------------- */

function tokensDaPergunta(texto) {
  return String(texto || "")
    .toLowerCase()
    .split(/[^a-záàâãéèêíïóôõúçñ0-9]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);
}

function contextoRag(pergunta, modulo) {
  const tokens = tokensDaPergunta(pergunta);
  const artigos = all(
    `SELECT id, titulo, descricao, conteudo, palavras_chave, modulo FROM ajuda_artigos WHERE estado = 'publicado'`,
  );
  const pontuados = artigos
    .map((a) => {
      const haystack = `${a.titulo} ${a.descricao ?? ""} ${a.conteudo ?? ""} ${a.palavras_chave ?? ""} ${a.modulo ?? ""}`.toLowerCase();
      let pontuacao = 0;
      for (const tok of tokens) {
        if (a.titulo.toLowerCase().includes(tok)) pontuacao += 3;
        if (String(a.palavras_chave ?? "").toLowerCase().includes(tok)) pontuacao += 2;
        if (haystack.includes(tok)) pontuacao += 1;
      }
      if (modulo && a.modulo === modulo) pontuacao += 2;
      return { artigo: a, pontuacao };
    })
    .filter((x) => x.pontuacao > 0)
    .sort((a, b) => b.pontuacao - a.pontuacao)
    .slice(0, 4);

  const fontes = pontuados.map((x) => ({ id: x.artigo.id, titulo: x.artigo.titulo }));
  const trechos = pontuados
    .map((x) => `### ${x.artigo.titulo}\n${String(x.artigo.conteudo ?? "").slice(0, 900)}`)
    .join("\n\n");
  return { fontes, trechos };
}

const FERRAMENTAS_IA = [
  {
    type: "function",
    function: {
      name: "consultar_stock",
      description: "Consulta stock disponível por produto na farmácia/filial actual. Opcionalmente filtrar por nome/termo.",
      parameters: {
        type: "object",
        properties: {
          termo: { type: "string", description: "Termo de pesquisa no nome do medicamento (opcional)." },
          limite: { type: "integer", description: "Máximo de resultados (predefinição 20)." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "consultar_alertas_validade",
      description: "Lista lotes vencidos ou a vencer nos próximos dias na filial actual.",
      parameters: {
        type: "object",
        properties: {
          dias: { type: "integer", description: "Horizonte em dias (predefinição 60)." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "consultar_vendas_resumo",
      description: "Resumo de vendas concluídas no período indicado (dias) na filial actual: total, número de documentos e top produtos.",
      parameters: {
        type: "object",
        properties: {
          dias: { type: "integer", description: "Número de dias a considerar (predefinição 30)." },
        },
      },
    },
  },
];

function podeFerramenta(ctx, permissao) {
  const efectivas = ctx?.permissoes ?? [];
  return efectivas.includes("*") || efectivas.includes(permissao);
}

export function executarFerramenta(nome, args, ctx) {
  const empresaId = ctx.empresaId;
  const filialId = ctx.filialId;
  const hoje = new Date().toISOString().slice(0, 10);
  try {
    if (nome === "consultar_stock") {
      if (!podeFerramenta(ctx, "stock:ler")) return { erro: "Sem permissão para consultar stock." };
      const termo = String(args?.termo ?? "").trim();
      const limite = Math.min(50, Math.max(1, Number(args?.limite ?? 20)));
      const condicoes = ["m.empresa_id = ?", "m.ativo = 1"];
      const parametros = [empresaId];
      if (termo) { condicoes.push("m.nome LIKE ?"); parametros.push(`%${termo}%`); }
      const rows = all(
        `SELECT m.id, m.nome, m.stock_minimo,
                COALESCE(SUM(CASE WHEN l.data_validade >= ? AND l.bloqueado = 0 THEN ms.quantidade ELSE 0 END), 0) AS stock_valido
           FROM medicamentos m
           LEFT JOIN lotes l ON l.medicamento_id = m.id
           LEFT JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
          WHERE ${condicoes.join(" AND ")}
          GROUP BY m.id ORDER BY m.nome LIMIT ?`,
        [hoje, filialId, ...parametros, limite],
      );
      // fix param order: hoje, filialId, empresaId/termo, limite
      return { resultados: rows.map((r) => ({ nome: r.nome, stock: Number(r.stock_valido ?? 0), stock_minimo: Number(r.stock_minimo ?? 0) })) };
    }
    if (nome === "consultar_alertas_validade") {
      if (!podeFerramenta(ctx, "lotes:ler")) return { erro: "Sem permissão para consultar lotes/validades." };
      const dias = Math.min(365, Math.max(1, Number(args?.dias ?? 60)));
      const limiteData = new Date(Date.now() + dias * 86400000).toISOString().slice(0, 10);
      const vencidos = all(
        `SELECT m.nome AS medicamento, l.numero_lote, l.data_validade,
                COALESCE(SUM(ms.quantidade),0) AS stock
           FROM lotes l JOIN medicamentos m ON m.id = l.medicamento_id
           LEFT JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
          WHERE l.empresa_id = ? AND l.data_validade < ?
          GROUP BY l.id HAVING stock > 0 ORDER BY l.data_validade LIMIT 30`,
        [filialId, empresaId, hoje],
      );
      const aVencer = all(
        `SELECT m.nome AS medicamento, l.numero_lote, l.data_validade,
                COALESCE(SUM(ms.quantidade),0) AS stock
           FROM lotes l JOIN medicamentos m ON m.id = l.medicamento_id
           LEFT JOIN movimentos_stock ms ON ms.lote_id = l.id AND ms.filial_id = ?
          WHERE l.empresa_id = ? AND l.data_validade >= ? AND l.data_validade <= ?
          GROUP BY l.id HAVING stock > 0 ORDER BY l.data_validade LIMIT 30`,
        [filialId, empresaId, hoje, limiteData],
      );
      return { vencidos, a_vencer: aVencer, horizonte_dias: dias };
    }
    if (nome === "consultar_vendas_resumo") {
      if (!podeFerramenta(ctx, "vendas:ler") && !podeFerramenta(ctx, "relatorios:ler")) {
        return { erro: "Sem permissão para consultar vendas." };
      }
      const dias = Math.min(365, Math.max(1, Number(args?.dias ?? 30)));
      const desde = new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);
      const resumo = get(
        `SELECT COUNT(*) AS documentos, COALESCE(SUM(total_centavos),0) AS total_centavos
           FROM vendas WHERE empresa_id = ? AND filial_id = ? AND estado = 'concluida'
             AND substr(criado_em,1,10) >= ?`,
        [empresaId, filialId, desde],
      );
      const top = all(
        `SELECT m.nome AS medicamento, SUM(i.quantidade) AS quantidade, SUM(i.total_centavos) AS receita_centavos
           FROM itens_venda i JOIN vendas v ON v.id = i.venda_id
           JOIN medicamentos m ON m.id = i.medicamento_id
          WHERE v.empresa_id = ? AND v.filial_id = ? AND v.estado = 'concluida'
            AND substr(v.criado_em,1,10) >= ?
          GROUP BY i.medicamento_id ORDER BY receita_centavos DESC LIMIT 5`,
        [empresaId, filialId, desde],
      );
      return {
        periodo_dias: dias,
        documentos: Number(resumo?.documentos ?? 0),
        total_centavos: Number(resumo?.total_centavos ?? 0),
        top_produtos: top.map((t) => ({ medicamento: t.medicamento, quantidade: Number(t.quantidade ?? 0), receita_centavos: Number(t.receita_centavos ?? 0) })),
      };
    }
    return { erro: `Ferramenta desconhecida: ${nome}` };
  } catch (e) {
    return { erro: String(e?.message || e) };
  }
}

router.post("/ia/chat", exigirPermissao("ia:ler"), assegurar(async (req, res) => {
  const mensagens = Array.isArray(req.body?.mensagens) ? req.body.mensagens : [];
  const modulo = req.body?.modulo ? String(req.body.modulo) : null;
  const ultima = [...mensagens].reverse().find((m) => m && m.role === "user")?.content;
  const pergunta = String(ultima ?? req.body?.pergunta ?? "").trim();
  if (!pergunta) throw erro400("Indique uma pergunta.");

  const { fontes, trechos } = contextoRag(pergunta, modulo);

  const chave = process.env.OPENAI_API_KEY;
  const base = (process.env.OPENAI_BASE_URL || "https://freebuff.com/api/v1/paid").replace(/\/$/, "");
  const modelo = process.env.OPENAI_MODEL || "gpt-4o-mini";

  if (!chave) {
    // Fallback determinístico: reutiliza o scoring do assistente de suporte.
    const tokens = tokensDaPergunta(pergunta);
    const artigos = all(
      `SELECT id, titulo, descricao, conteudo, palavras_chave, modulo FROM ajuda_artigos WHERE estado = 'publicado'`,
    );
    const pontuados = artigos
      .map((a) => {
        const haystack = `${a.titulo} ${a.descricao ?? ""} ${a.conteudo ?? ""} ${a.palavras_chave ?? ""} ${a.modulo ?? ""}`.toLowerCase();
        let pontuacao = 0;
        for (const tok of tokens) {
          if (a.titulo.toLowerCase().includes(tok)) pontuacao += 3;
          if (String(a.palavras_chave ?? "").toLowerCase().includes(tok)) pontuacao += 2;
          if (haystack.includes(tok)) pontuacao += 1;
        }
        if (modulo && a.modulo === modulo) pontuacao += 2;
        return { artigo: a, pontuacao };
      })
      .filter((x) => x.pontuacao > 0)
      .sort((a, b) => b.pontuacao - a.pontuacao)
      .slice(0, 5);
    const encontrados = pontuados.map((x) => ({
      id: x.artigo.id,
      titulo: x.artigo.titulo,
      trecho: String(x.artigo.conteudo ?? "").slice(0, 220),
    }));
    let resposta;
    if (encontrados.length === 0) {
      resposta =
        "Não encontrei informação suficiente na base de conhecimento para responder com segurança. " +
        "Posso ajudar a verificar através de uma fonte fiável ou abrir um ticket no Centro de Apoio.";
    } else {
      const titulos = encontrados.map((a) => `• ${a.titulo}`).join("\n");
      resposta =
        `Encontrei ${encontrados.length} artigo(s) relevante(s) na base de conhecimento:\n${titulos}\n\n` +
        `Abra o artigo mais adequado para instruções detalhadas. Se o problema persistir, abra um ticket.`;
    }
    return res.json({
      dados: {
        resposta,
        fontes,
        modelo: "deterministico",
        gerado: false,
        aviso:
          "IA generativa não configurada (OPENAI_API_KEY ausente). Resposta baseada na base de conhecimento interna.",
      },
    });
  }

  const sistema =
    "És o LUGAFARMA AI, assistente inteligente da plataforma LUGAFARMA (FS TRADING). " +
    "Responde em português de Angola/Portugal, de forma clara, rigorosa e útil. " +
    "Nunca inventes informação, legislação, preços, taxas ou dados. " +
    "Se não tiveres informação suficiente, diz claramente que não tens. " +
    "Distingue factos de estimativas. Respeita permissões e privacidade. " +
    "Não substituis profissionais de saúde, contabilistas ou autoridades fiscais. " +
    "Tens acesso a ferramentas para consultar dados reais da farmácia (stock, validades, vendas) quando o utilizador pedir. " +
    "Usa-as apenas quando necessário e respeita as permissões; se uma ferramenta devolver erro de permissão, informa o utilizador. " +
    "Usa apenas o contexto fornecido como base de conhecimento interna.\n\n" +
    (trechos ? `BASE DE CONHECIMENTO INTERNA (fontes):\n${trechos}` : "Sem artigos relevantes na base de conhecimento interna.");

  const historico = mensagens
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .slice(-10)
    .map((m) => ({ role: m.role, content: m.content }));

  try {
    const mensagensModelo = [{ role: "system", content: sistema }, ...historico];
    let respostaFinal = null;
    let iteracoes = 0;
    while (iteracoes < 5) {
      iteracoes += 1;
      const respostaHttp = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${chave}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: modelo,
          messages: mensagensModelo,
          tools: FERRAMENTAS_IA,
          tool_choice: "auto",
          temperature: 0.3,
        }),
      });
      if (!respostaHttp.ok) {
        const textoErro = await respostaHttp.text().catch(() => "");
        throw new Error(`Falha do modelo (${respostaHttp.status}): ${textoErro.slice(0, 200)}`);
      }
      const json = await respostaHttp.json();
      const mensagem = json?.choices?.[0]?.message;
      if (!mensagem) throw new Error("Resposta vazia do modelo.");

      if (Array.isArray(mensagem.tool_calls) && mensagem.tool_calls.length > 0) {
        mensagensModelo.push({ role: "assistant", content: mensagem.content || null, tool_calls: mensagem.tool_calls });
        for (const chamada of mensagem.tool_calls) {
          const nome = chamada?.function?.name;
          let args = {};
          try { args = JSON.parse(chamada?.function?.arguments || "{}"); } catch { args = {}; }
          const resultado = executarFerramenta(nome, args, req.auth);
          mensagensModelo.push({
            role: "tool",
            tool_call_id: chamada.id,
            content: JSON.stringify(resultado),
          });
        }
        continue;
      }
      respostaFinal = mensagem.content;
      break;
    }
    if (!respostaFinal) throw new Error("O modelo não produziu resposta final.");
    res.json({
      dados: {
        resposta: String(respostaFinal),
        fontes,
        modelo,
        gerado: true,
      },
    });
  } catch (erro) {
    // Fallback honesto em caso de falha do modelo.
    res.json({
      dados: {
        resposta:
          "Não foi possível obter resposta do modelo de IA neste momento. " +
          "Posso ajudar com a base de conhecimento interna ou abrir um ticket no Centro de Apoio.",
        fontes,
        modelo: "indisponivel",
        gerado: false,
        aviso: String(erro?.message || erro),
      },
    });
  }
}));

export default router;
