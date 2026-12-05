import { Router } from "express";
import { all, get, run } from "../db.js";
import { exigirPermissao, temPermissao } from "../auth.js";
import { assegurar, erro400 } from "../erros.js";
import { criarVenda } from "../services/vendas.js";
import { auditar } from "../services/auditoria.js";

const router = Router();

function registarDispositivo(req) {
  const dispositivo = req.body?.dispositivo;
  if (!dispositivo?.identificador) return null;
  const existente = get(
    `SELECT * FROM dispositivos WHERE empresa_id = ? AND identificador = ?`,
    [req.auth.empresaId, dispositivo.identificador],
  );
  const agora = new Date().toISOString();
  if (existente) {
    run(`UPDATE dispositivos SET ultima_sincronizacao = ?, nome = COALESCE(?, nome), plataforma = COALESCE(?, plataforma) WHERE id = ?`, [
      agora, dispositivo.nome ?? null, dispositivo.plataforma ?? null, existente.id,
    ]);
    return existente.id;
  }
  const id = crypto.randomUUID().replace(/-/g, "");
  run(
    `INSERT INTO dispositivos (id, empresa_id, utilizador_id, identificador, nome, plataforma, ultima_sincronizacao)
     VALUES (?,?,?,?,?,?,?)`,
    [id, req.auth.empresaId, req.auth.utilizador.id, dispositivo.identificador,
     dispositivo.nome ?? null, dispositivo.plataforma ?? null, agora],
  );
  return id;
}

/**
 * Recebe operacoes registadas offline. Cada operacao tem um operacaoId unico;
 * repetir o envio nao duplica vendas nem movimentos de stock.
 */
router.post("/sync/operacoes", exigirPermissao("pos:escrever"), assegurar((req, res) => {
  const operacoes = Array.isArray(req.body?.operacoes) ? req.body.operacoes : [];
  if (operacoes.length === 0) throw erro400("Nenhuma operacao para sincronizar.");
  const dispositivoId = registarDispositivo(req);
  const podeAutorizar = temPermissao(req.auth.papel, "pos:autorizar");
  const resultados = [];

  for (const operacao of operacoes) {
    const operacaoId = operacao?.operacaoId;
    if (!operacaoId) {
      resultados.push({ operacaoId: null, estado: "rejeitada", erro: "operacaoId em falta" });
      continue;
    }
    const registo = get(
      `SELECT * FROM operacoes_sincronizacao WHERE empresa_id = ? AND operacao_id = ?`,
      [req.auth.empresaId, operacaoId],
    );
    if (registo && registo.estado === "aplicada") {
      resultados.push({ operacaoId, estado: "duplicada", resultado: registo.resultado });
      continue;
    }
    try {
      if (operacao.tipo && operacao.tipo !== "venda") throw new Error("Tipo de operacao nao suportado nesta versao.");
      const venda = criarVenda({
        empresaId: req.auth.empresaId,
        filialId: operacao.filialId || req.auth.filialId,
        utilizadorId: req.auth.utilizador.id,
        caixaId: operacao.caixaId ?? null,
        clienteId: operacao.clienteId ?? null,
        itens: operacao.itens ?? [],
        pagamentos: operacao.pagamentos ?? [],
        descontoCentavos: operacao.descontoCentavos ?? 0,
        operacaoId,
        origem: "offline",
        podeAutorizar,
        podeDispensarControlados: temPermissao(req.auth.papel, "controlados:escrever"),
        utilizadorNome: req.auth.utilizador.nome,
        observacoes: operacao.observacoes ?? null,
        receitaId: operacao.receitaId ?? null,
        sincronizadaEm: new Date().toISOString(),
      });
      const resultado = JSON.stringify({
        vendaId: venda.id, numero: venda.numero, total_centavos: venda.total_centavos,
      });
      if (registo) {
        run(
          `UPDATE operacoes_sincronizacao SET estado = 'aplicada', resultado = ?, aplicado_em = ?, tentativas = tentativas + 1 WHERE id = ?`,
          [resultado, new Date().toISOString(), registo.id],
        );
      } else {
        run(
          `INSERT INTO operacoes_sincronizacao
             (empresa_id, dispositivo_id, operacao_id, tipo, estado, payload, resultado, aplicado_em, tentativas)
           VALUES (?,?,?,'venda','aplicada',?,?,?,1)`,
          [req.auth.empresaId, dispositivoId, operacaoId, JSON.stringify(operacao), resultado, new Date().toISOString()],
        );
      }
      resultados.push({ operacaoId, estado: venda.duplicada ? "duplicada" : "aplicada", resultado: JSON.parse(resultado) });
    } catch (erro) {
      const conflito = erro.status === 409 || erro.status === 400;
      const mensagem = erro.message ?? "Falha ao aplicar a operacao.";
      if (registo) {
        run(
          `UPDATE operacoes_sincronizacao SET estado = ?, erro = ?, tentativas = tentativas + 1 WHERE id = ?`,
          [conflito ? "conflito" : "pendente", mensagem, registo.id],
        );
      } else {
        run(
          `INSERT INTO operacoes_sincronizacao (empresa_id, dispositivo_id, operacao_id, tipo, estado, payload, erro, tentativas)
           VALUES (?,?,?,'venda',?,?,?,1)`,
          [req.auth.empresaId, dispositivoId, operacaoId, conflito ? "conflito" : "pendente", JSON.stringify(operacao), mensagem],
        );
      }
      resultados.push({ operacaoId, estado: conflito ? "conflito" : "erro", erro: mensagem, detalhes: erro.detalhes ?? null });
    }
  }

  const aplicadas = resultados.filter((r) => r.estado === "aplicada" || r.estado === "duplicada").length;
  auditar(req, {
    acao: "sincronizar", entidade: "sincronizacao",
    detalhes: { total: resultados.length, aplicadas, conflitos: resultados.filter((r) => r.estado === "conflito").length },
  });
  res.json({
    total: resultados.length,
    aplicadas,
    conflitos: resultados.filter((r) => r.estado === "conflito").length,
    resultados,
  });
}));

router.get("/sync/estado", exigirPermissao("sincronizacao:ler"), assegurar((req, res) => {
  const resumo = all(
    `SELECT estado, COUNT(*) AS total FROM operacoes_sincronizacao WHERE empresa_id = ? GROUP BY estado`,
    [req.auth.empresaId],
  );
  const recentes = all(
    `SELECT operacao_id, tipo, estado, erro, tentativas, criado_em, aplicado_em
       FROM operacoes_sincronizacao WHERE empresa_id = ? ORDER BY criado_em DESC LIMIT 50`,
    [req.auth.empresaId],
  );
  const dispositivos = all(
    `SELECT id, nome, identificador, plataforma, ultima_sincronizacao FROM dispositivos WHERE empresa_id = ?`,
    [req.auth.empresaId],
  );
  res.json({ resumo, recentes, dispositivos });
}));

export default router;
