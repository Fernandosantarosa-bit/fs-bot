import { all, get, run } from "../db.js";
import { erro400, erro403, erro404, erro409 } from "../erros.js";
import { proximoNumero } from "./numeracao.js";
import { criarVenda, devolverVenda, obterVenda } from "./vendas.js";

const TIPOS = new Set(["correcao", "troca", "devolucao"]);
const ESTADOS = new Set(["pendente", "executada", "rejeitada"]);
const PAPEIS_COM_AUTO_APROVACAO = new Set(["proprietario", "superadministrador"]);
const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

function textoObrigatorio(valor, campo, max = 300) {
  const texto = String(valor ?? "").trim();
  if (texto.length < 5) throw erro400(`Indique ${campo} (mínimo 5 caracteres).`);
  return texto.slice(0, max);
}

function quantidadeValida(valor) {
  const numero = Number(valor);
  if (!Number.isInteger(numero) || numero <= 0) throw erro400("Quantidade inválida.");
  return numero;
}

function disponibilidadeDevolucao(linha) {
  return Number(linha.quantidade) - Number(linha.quantidade_devolvida ?? 0);
}

function stockDisponivel(empresaId, filialId, medicamentoId) {
  const linha = get(
    `SELECT COALESCE(SUM(ms.quantidade), 0) AS quantidade
       FROM movimentos_stock ms
       JOIN lotes l ON l.id = ms.lote_id
      WHERE ms.empresa_id = ? AND ms.filial_id = ? AND ms.medicamento_id = ?
        AND l.data_validade >= date('now') AND l.bloqueado = 0
        AND COALESCE(l.estado_lote, 'activo') = 'activo'`,
    [empresaId, filialId, medicamentoId],
  );
  return Number(linha?.quantidade ?? 0);
}

function carregarVenda(empresaId, vendaId) {
  const venda = get(`SELECT * FROM vendas WHERE id = ? AND empresa_id = ?`, [vendaId, empresaId]);
  if (!venda) throw erro404("Venda não encontrada.");
  if (venda.estado === "anulada") throw erro409("A venda está anulada; não aceita ocorrências.");
  return venda;
}

/**
 * Regista um pedido de ocorrência. Nada é alterado no stock, caixa ou venda
 * original antes da aprovação — só o pedido fica guardado para decisão.
 */
export function criarOcorrencia({
  empresaId, filialId, utilizadorId, utilizadorNome = null,
  vendaId, tipo, motivo, descricao = null, itens = [], novosItens = [],
  metodo = null, operacaoId = null, observacoes = null,
}) {
  if (!TIPOS.has(tipo)) throw erro400("Tipo de ocorrência inválido.");
  const motivoLimpo = textoObrigatorio(motivo, "o motivo da ocorrência");
  const venda = carregarVenda(empresaId, vendaId);

  if (operacaoId) {
    const existente = get(
      `SELECT * FROM ocorrencias_venda WHERE empresa_id = ? AND operacao_id = ?`,
      [empresaId, operacaoId],
    );
    if (existente) return obterOcorrencia(empresaId, existente.id);
  }

  if (!Array.isArray(itens) || itens.length === 0) {
    throw erro400("Selecione os artigos da venda a corrigir, trocar ou devolver.");
  }
  if (tipo === "troca" && (!Array.isArray(novosItens) || novosItens.length === 0)) {
    throw erro400("Uma troca tem de indicar os produtos novos.");
  }

  const linhas = all(`SELECT * FROM itens_venda WHERE venda_id = ?`, [venda.id]);
  const porId = new Map(linhas.map((linha) => [linha.id, linha]));
  const devolvidos = [];
  let totalDevolvido = 0;
  for (const pedido of itens) {
    const linha = porId.get(pedido.itemVendaId);
    if (!linha) throw erro400("Artigo da venda inválido.", { itemVendaId: pedido.itemVendaId });
    const quantidade = quantidadeValida(pedido.quantidade);
    const disponivel = disponibilidadeDevolucao(linha);
    if (quantidade > disponivel) {
      throw erro409(`Quantidade superior à disponível em "${linha.descricao}".`, {
        disponivel, pedida: quantidade,
      });
    }
    const valor = Math.round((Number(linha.total_centavos) / Number(linha.quantidade)) * quantidade);
    totalDevolvido += valor;
    devolvidos.push({ linha, quantidade, valor });
  }

  const novos = [];
  let totalNovo = 0;
  for (const pedido of novosItens) {
    const medicamento = get(
      `SELECT id, nome, preco_venda_centavos, requer_receita, controlado
         FROM medicamentos WHERE id = ? AND empresa_id = ? AND ativo = 1`,
      [pedido.medicamentoId, empresaId],
    );
    if (!medicamento) throw erro400("Produto novo inválido.", { medicamentoId: pedido.medicamentoId });
    if (medicamento.controlado || medicamento.requer_receita) {
      throw erro400(`"${medicamento.nome}" exige receita; registe a troca no POS.`);
    }
    const quantidade = quantidadeValida(pedido.quantidade);
    const preco = pedido.precoUnitarioCentavos === undefined || pedido.precoUnitarioCentavos === null
      ? Number(medicamento.preco_venda_centavos)
      : Number(pedido.precoUnitarioCentavos);
    if (!Number.isInteger(preco) || preco < 0) throw erro400("Preço do produto novo inválido.");
    const total = preco * quantidade;
    totalNovo += total;
    novos.push({ medicamento, quantidade, preco, total });
  }

  const diferenca = totalNovo - totalDevolvido;
  if (diferenca > 0 && !metodo) {
    throw erro400("Indique o meio de pagamento da diferença a pagar.");
  }
  if (tipo === "devolucao" && totalNovo > 0) {
    throw erro400("Uma devolução não pode incluir produtos novos.");
  }

  const numero = proximoNumero(empresaId, filialId || venda.filial_id, "ocorrencia");
  const id = crypto.randomUUID().replace(/-/g, "");
  run(
    `INSERT INTO ocorrencias_venda
       (id, empresa_id, filial_id, venda_id, numero, tipo, estado, motivo, descricao,
        total_devolvido_centavos, total_novo_centavos, diferenca_centavos, metodo,
        pagamento_centavos, reembolso_centavos, reembolso_estado,
        solicitado_por, solicitado_nome, observacoes, operacao_id, actualizado_em)
     VALUES (?,?,?,?,?,?,'pendente',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id, empresaId, venda.filial_id, venda.id, numero, tipo, motivoLimpo,
      descricao ? String(descricao).slice(0, 500) : null,
      totalDevolvido, totalNovo, diferenca, metodo ?? null,
      0, 0, diferenca < 0 ? "pendente" : "nao_aplicavel",
      utilizadorId, utilizadorNome, observacoes ? String(observacoes).slice(0, 500) : null,
      operacaoId ?? null, new Date().toISOString(),
    ],
  );
  for (const item of devolvidos) {
    run(
      `INSERT INTO ocorrencias_venda_itens
         (ocorrencia_id, papel, item_venda_id, medicamento_id, lote_id, quantidade,
          preco_unitario_centavos, total_centavos)
       VALUES (?, 'devolvido', ?, ?, ?, ?, ?, ?)`,
      [id, item.linha.id, item.linha.medicamento_id, item.linha.lote_id, item.quantidade,
       item.linha.preco_unitario_centavos, item.valor],
    );
  }
  for (const item of novos) {
    run(
      `INSERT INTO ocorrencias_venda_itens
         (ocorrencia_id, papel, medicamento_id, quantidade, preco_unitario_centavos, total_centavos)
       VALUES (?, 'novo', ?, ?, ?, ?)`,
      [id, item.medicamento.id, item.quantidade, item.preco, item.total],
    );
  }
  return obterOcorrencia(empresaId, id);
}

/**
 * Aprova e executa: devolução dos artigos (para avaliação farmacêutica) e,
 * quando aplicável, venda substituta com o valor devolvido como crédito.
 */
export function aprovarOcorrencia({
  empresaId, ocorrenciaId, utilizadorId, utilizadorNome = null, papel = null,
  metodo = null, observacoes = null,
}) {
  const ocorrencia = get(
    `SELECT * FROM ocorrencias_venda WHERE id = ? AND empresa_id = ?`,
    [ocorrenciaId, empresaId],
  );
  if (!ocorrencia) throw erro404("Ocorrência não encontrada.");
  if (ocorrencia.estado !== "pendente") throw erro409("Esta ocorrência já foi decidida.");
  if (ocorrencia.solicitado_por === utilizadorId && !PAPEIS_COM_AUTO_APROVACAO.has(papel)) {
    throw erro403("Separação de funções: peça a outro responsável para aprovar a sua ocorrência.");
  }

  const venda = carregarVenda(empresaId, ocorrencia.venda_id);
  const itens = all(`SELECT * FROM ocorrencias_venda_itens WHERE ocorrencia_id = ?`, [ocorrenciaId]);
  const devolvidos = itens.filter((item) => item.papel === "devolvido");
  const novos = itens.filter((item) => item.papel === "novo");

  for (const item of novos) {
    const disponivel = stockDisponivel(empresaId, venda.filial_id, item.medicamento_id);
    const pedido = Number(item.quantidade);
    if (disponivel < pedido) {
      throw erro409("Stock insuficiente para concluir a troca.", {
        medicamentoId: item.medicamento_id, disponivel, pedida: pedido,
      });
    }
  }

  let devolucao = null;
  if (devolvidos.length > 0) {
    devolucao = devolverVenda({
      empresaId, vendaId: venda.id, utilizadorId, utilizadorNome,
      motivo: `Ocorrência ${ocorrencia.numero}: ${ocorrencia.motivo}`,
      itens: devolvidos.map((item) => ({ itemVendaId: item.item_venda_id, quantidade: item.quantidade })),
      operacaoId: `ocorrencia-dev-${ocorrenciaId}`,
      avaliar: true,
    });
  }

  let vendaNova = null;
  if (novos.length > 0) {
    const totalNovo = novos.reduce((soma, item) => soma + Number(item.total_centavos), 0);
    const credito = Math.min(totalNovo, Number(ocorrencia.total_devolvido_centavos ?? 0));
    const aPagar = totalNovo - credito;
    const pagamentos = [];
    if (credito > 0) pagamentos.push({ metodo: "credito", valorCentavos: credito });
    if (aPagar > 0) {
      pagamentos.push({
        metodo: metodo || ocorrencia.metodo || "dinheiro",
        valorCentavos: aPagar,
      });
    }
    vendaNova = criarVenda({
      empresaId, filialId: venda.filial_id, utilizadorId, utilizadorNome,
      caixaId: venda.caixa_id, clienteId: venda.cliente_id,
      itens: novos.map((item) => ({
        medicamentoId: item.medicamento_id,
        quantidade: Number(item.quantidade),
        precoUnitarioCentavos: Number(item.preco_unitario_centavos),
      })),
      pagamentos,
      operacaoId: `ocorrencia-nova-${ocorrenciaId}`,
      origem: "online",
    });
  }

  const pagamento = Number(ocorrencia.diferenca_centavos ?? 0) > 0 ? Number(ocorrencia.diferenca_centavos) : 0;
  const reembolso = Number(ocorrencia.diferenca_centavos ?? 0) < 0
    ? Math.abs(Number(ocorrencia.diferenca_centavos))
    : 0;
  run(
    `UPDATE ocorrencias_venda
        SET estado = 'executada', devolucao_id = ?, venda_nova_id = ?,
            pagamento_centavos = ?, reembolso_centavos = ?, reembolso_estado = ?,
            decidido_por = ?, decidido_nome = ?, decidido_em = ?,
            observacoes = COALESCE(?, observacoes), actualizado_em = ?
      WHERE id = ? AND empresa_id = ?`,
    [
      devolucao?.id ?? null, vendaNova?.id ?? null, pagamento, reembolso,
      reembolso > 0 ? "pendente" : "nao_aplicavel",
      utilizadorId, utilizadorNome,
      new Date().toISOString(),
      observacoes ? String(observacoes).slice(0, 500) : null,
      new Date().toISOString(), ocorrenciaId, empresaId,
    ],
  );
  return obterOcorrencia(empresaId, ocorrenciaId);
}

export function rejeitarOcorrencia({ empresaId, ocorrenciaId, utilizadorId, utilizadorNome, motivo }) {
  const ocorrencia = get(
    `SELECT * FROM ocorrencias_venda WHERE id = ? AND empresa_id = ?`,
    [ocorrenciaId, empresaId],
  );
  if (!ocorrencia) throw erro404("Ocorrência não encontrada.");
  if (ocorrencia.estado !== "pendente") throw erro409("Esta ocorrência já foi decidida.");
  run(
    `UPDATE ocorrencias_venda
        SET estado = 'rejeitada', decidido_por = ?, decidido_nome = ?, decidido_em = ?,
            observacoes = ?, actualizado_em = ?
      WHERE id = ? AND empresa_id = ?`,
    [
      utilizadorId, utilizadorNome, new Date().toISOString(),
      textoObrigatorio(motivo, "o motivo da rejeição", 500),
      new Date().toISOString(), ocorrenciaId, empresaId,
    ],
  );
  return obterOcorrencia(empresaId, ocorrenciaId);
}

export function confirmarReembolso({ empresaId, ocorrenciaId, utilizadorId, utilizadorNome, referencia = null }) {
  const ocorrencia = get(
    `SELECT * FROM ocorrencias_venda WHERE id = ? AND empresa_id = ?`,
    [ocorrenciaId, empresaId],
  );
  if (!ocorrencia) throw erro404("Ocorrência não encontrada.");
  if (ocorrencia.estado !== "executada") throw erro409("A ocorrência ainda não foi executada.");
  if (ocorrencia.reembolso_centavos <= 0) throw erro409("Esta ocorrência não tem valor a reembolsar.");
  if (ocorrencia.reembolso_estado === "confirmado") throw erro409("O reembolso já foi confirmado.");
  run(
    `UPDATE ocorrencias_venda
        SET reembolso_estado = 'confirmado', actualizado_em = ?, observacoes = ?
      WHERE id = ? AND empresa_id = ?`,
    [
      new Date().toISOString(),
      referencia
        ? `Reembolso confirmado por ${utilizadorNome ?? utilizadorId} (${referencia})`
        : `Reembolso confirmado por ${utilizadorNome ?? utilizadorId}`,
      ocorrenciaId, empresaId,
    ],
  );
  return obterOcorrencia(empresaId, ocorrenciaId);
}

export function obterOcorrencia(empresaId, ocorrenciaId) {
  const ocorrencia = get(
    `SELECT o.*, v.numero AS venda_numero, v.total_centavos AS venda_total_centavos,
            v.criado_em AS venda_criado_em, v.estado AS venda_estado,
            c.nome AS cliente_nome, f.nome AS filial_nome,
            d.numero AS devolucao_numero, d.total_centavos AS devolucao_total_centavos,
            n.numero AS venda_nova_numero, n.total_centavos AS venda_nova_total_centavos
       FROM ocorrencias_venda o
       LEFT JOIN vendas v ON v.id = o.venda_id
       LEFT JOIN clientes c ON c.id = v.cliente_id
       LEFT JOIN filiais f ON f.id = o.filial_id
       LEFT JOIN devolucoes_venda d ON d.id = o.devolucao_id
       LEFT JOIN vendas n ON n.id = o.venda_nova_id
      WHERE o.id = ? AND o.empresa_id = ?`,
    [ocorrenciaId, empresaId],
  );
  if (!ocorrencia) throw erro404("Ocorrência não encontrada.");
  ocorrencia.itens = all(
    `SELECT oi.*, m.nome AS medicamento_nome, m.dosagem, l.numero_lote, l.data_validade,
            i.descricao AS descricao_venda, i.lote_id AS lote_venda
       FROM ocorrencias_venda_itens oi
       JOIN medicamentos m ON m.id = oi.medicamento_id
       LEFT JOIN lotes l ON l.id = oi.lote_id
       LEFT JOIN itens_venda i ON i.id = oi.item_venda_id
      WHERE oi.ocorrencia_id = ?
      ORDER BY oi.papel DESC, m.nome`,
    [ocorrenciaId],
  );
  return ocorrencia;
}

export function listarOcorrencias(empresaId, {
  desde = null, ate = null, estado = null, tipo = null, filialId = null, termo = null,
  limite = 100,
} = {}) {
  const filtros = ["o.empresa_id = ?"];
  const params = [empresaId];
  if (filialId) { filtros.push("o.filial_id = ?"); params.push(filialId); }
  if (estado && ESTADOS.has(estado)) { filtros.push("o.estado = ?"); params.push(estado); }
  if (tipo && TIPOS.has(tipo)) { filtros.push("o.tipo = ?"); params.push(tipo); }
  if (desde && DATA_ISO.test(desde)) { filtros.push("date(o.criado_em) >= date(?)"); params.push(desde); }
  if (ate && DATA_ISO.test(ate)) { filtros.push("date(o.criado_em) <= date(?)"); params.push(ate); }
  if (termo) {
    const q = `%${String(termo).trim()}%`;
    filtros.push(`(o.numero LIKE ? OR v.numero LIKE ? OR IFNULL(c.nome,'') LIKE ?
      OR IFNULL(o.solicitado_nome,'') LIKE ? OR EXISTS (
        SELECT 1 FROM ocorrencias_venda_itens oi JOIN medicamentos m ON m.id = oi.medicamento_id
         WHERE oi.ocorrencia_id = o.id AND m.nome LIKE ?))`);
    params.push(q, q, q, q, q);
  }
  params.push(Math.min(Number(limite) || 100, 300));
  const linhas = all(
    `SELECT o.*, v.numero AS venda_numero, v.total_centavos AS venda_total_centavos,
            c.nome AS cliente_nome, f.nome AS filial_nome,
            d.numero AS devolucao_numero, n.numero AS venda_nova_numero,
            (SELECT COUNT(*) FROM ocorrencias_venda_itens oi WHERE oi.ocorrencia_id = o.id) AS total_itens
       FROM ocorrencias_venda o
       LEFT JOIN vendas v ON v.id = o.venda_id
       LEFT JOIN clientes c ON c.id = v.cliente_id
       LEFT JOIN filiais f ON f.id = o.filial_id
       LEFT JOIN devolucoes_venda d ON d.id = o.devolucao_id
       LEFT JOIN vendas n ON n.id = o.venda_nova_id
      WHERE ${filtros.join(" AND ")}
      ORDER BY o.criado_em DESC
      LIMIT ?`,
    params,
  );
  return linhas;
}

export function resumoOcorrencias(empresaId, { desde = null, ate = null, filialId = null } = {}) {
  const filtros = ["empresa_id = ?"];
  const params = [empresaId];
  if (filialId) { filtros.push("filial_id = ?"); params.push(filialId); }
  if (desde && DATA_ISO.test(desde)) { filtros.push("date(criado_em) >= date(?)"); params.push(desde); }
  if (ate && DATA_ISO.test(ate)) { filtros.push("date(criado_em) <= date(?)"); params.push(ate); }
  const linha = get(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN estado = 'pendente' THEN 1 ELSE 0 END) AS pendentes,
            SUM(CASE WHEN estado = 'executada' THEN 1 ELSE 0 END) AS executadas,
            SUM(CASE WHEN estado = 'rejeitada' THEN 1 ELSE 0 END) AS rejeitadas,
            COALESCE(SUM(CASE WHEN estado = 'executada' THEN total_devolvido_centavos ELSE 0 END), 0) AS devolvido,
            COALESCE(SUM(CASE WHEN estado = 'executada' THEN reembolso_centavos ELSE 0 END), 0) AS reembolsos,
            COALESCE(SUM(CASE WHEN estado = 'executada' THEN pagamento_centavos ELSE 0 END), 0) AS pagamentos
       FROM ocorrencias_venda
      WHERE ${filtros.join(" AND ")}`,
    params,
  );
  return {
    total: Number(linha?.total ?? 0),
    pendentes: Number(linha?.pendentes ?? 0),
    executadas: Number(linha?.executadas ?? 0),
    rejeitadas: Number(linha?.rejeitadas ?? 0),
    devolvido_centavos: Number(linha?.devolvido ?? 0),
    reembolsos_centavos: Number(linha?.reembolsos ?? 0),
    pagamentos_centavos: Number(linha?.pagamentos ?? 0),
  };
}

/** Venda com itens e o que já foi devolvido — apoio ao formulário de ocorrência. */
export function vendaParaOcorrencia(empresaId, vendaId) {
  const venda = obterVenda(empresaId, vendaId);
  const ocorrencias = all(
    `SELECT id, numero, tipo, estado, criado_em FROM ocorrencias_venda
      WHERE empresa_id = ? AND venda_id = ? ORDER BY criado_em DESC`,
    [empresaId, vendaId],
  );
  return { ...venda, ocorrencias };
}
