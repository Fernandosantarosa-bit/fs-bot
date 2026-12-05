import { Router } from "express";
import { all, get } from "../db.js";
import { exigirPermissao } from "../auth.js";
import { assegurar } from "../erros.js";

const router = Router();

router.get("/comercial/planos", exigirPermissao("configuracoes:ler"), assegurar((req, res) => {
  const planos = all(
    `SELECT id, codigo, nome, descricao, preco_centavos, periodicidade, limites, funcionalidades,
            periodo_teste_dias, max_farmacias, max_utilizadores, armazenamento_mb, activo
       FROM planos_subscricao WHERE activo = 1 ORDER BY preco_centavos ASC`,
  ).map((p) => ({ ...p, limites: safeJson(p.limites), funcionalidades: safeJson(p.funcionalidades) }));
  res.json({ planos });
}));

router.get("/comercial/subscricao", exigirPermissao("configuracoes:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const sub = get(
    `SELECT s.id, s.estado, s.inicio, s.fim, s.cancelado_em, s.motivo_cancelamento,
            p.codigo AS plano_codigo, p.nome AS plano_nome, p.descricao AS plano_descricao,
            p.max_filiais, p.max_utilizadores, p.funcionalidades, p.preco_centavos, p.periodicidade,
            p.periodo_teste_dias, p.max_farmacias, p.max_utilizadores, p.armazenamento_mb
       FROM subscricoes s JOIN planos_subscricao p ON p.id = s.plano_id
      WHERE s.empresa_id = ? ORDER BY s.criado_em DESC LIMIT 1`,
    [empresaId],
  );
  if (!sub) return res.json({ subscricao: null });
  res.json({ subscricao: { ...sub, funcionalidades: safeJson(sub.funcionalidades) } });
}));

router.get("/comercial/licencas", exigirPermissao("configuracoes:ler"), assegurar((req, res) => {
  const empresaId = req.auth.empresaId;
  const licencas = all(
    `SELECT id, chave, estado, emitida_em, expira_em FROM licencas WHERE empresa_id = ? ORDER BY emitida_em DESC`,
    [empresaId],
  );
  res.json({ licencas });
}));

function safeJson(v) {
  try { return JSON.parse(v); } catch { return []; }
}

export default router;
