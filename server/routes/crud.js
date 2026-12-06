import { all, get, run } from "../db.js";
import { exigirPermissao } from "../auth.js";
import { assegurar, decimal, dataISO, email, erro400, erro404, inteiro, texto } from "../erros.js";
import { auditar } from "../services/auditoria.js";

const VALIDADORES = {
  texto: (valor, campo) => texto(valor, campo.nome, { obrigatorio: campo.obrigatorio, max: campo.max ?? 250 }),
  inteiro: (valor, campo) => inteiro(valor, campo.nome, { minimo: campo.minimo ?? 0, obrigatorio: campo.obrigatorio }),
  decimal: (valor, campo) => decimal(valor, campo.nome, { minimo: campo.minimo ?? 0, maximo: campo.maximo ?? 100, obrigatorio: campo.obrigatorio }),
  data: (valor, campo) => dataISO(valor, campo.nome, { obrigatorio: campo.obrigatorio }),
  email: (valor, campo) => email(valor, campo.nome, { obrigatorio: campo.obrigatorio }),
  booleano: (valor) => (valor === true || valor === 1 || valor === "1" ? 1 : 0),
};

function preparar(campos, dados, { parcial = false } = {}) {
  const valores = {};
  for (const campo of campos) {
    if (!(campo.nome in dados)) {
      if (!parcial && campo.obrigatorio && campo.omissao === undefined) {
        throw erro400(`O campo "${campo.nome}" e obrigatorio.`);
      }
      if (!parcial && campo.omissao !== undefined) valores[campo.coluna ?? campo.nome] = campo.omissao;
      continue;
    }
    const valor = VALIDADORES[campo.tipo ?? "texto"](dados[campo.nome], campo);
    valores[campo.coluna ?? campo.nome] = valor;
  }
  return valores;
}

/**
 * Gera rotas REST padronizadas, sempre limitadas a empresa do utilizador.
 * escopo: "empresa" (filtra por empresa_id) | "filial" (filtra por filial_id)
 */
export function recursoCrud(router, {
  rota, tabela, campos, permissaoLer, permissaoEscrever,
  pesquisa = [], ordem = "nome", escopo = "empresa", ativoPorOmissao = true, entidade,
  validar = null, depoisDeGuardar = null,
}) {
  const nomeEntidade = entidade ?? tabela;

  router.get(`/${rota}`, exigirPermissao(permissaoLer), assegurar((req, res) => {
    const filtros = [`empresa_id = ?`];
    const params = [req.auth.empresaId];
    if (escopo === "filial" && req.auth.filialId) {
      filtros.push("filial_id = ?");
      params.push(req.auth.filialId);
    }
    const termo = req.query.q;
    if (termo && pesquisa.length > 0) {
      filtros.push(`(${pesquisa.map((c) => `IFNULL(${c},'') LIKE ?`).join(" OR ")})`);
      for (const _ of pesquisa) params.push(`%${termo}%`);
    }
    if (req.query.ativo === "0" && ativoPorOmissao) filtros.push("ativo = 0");
    else if (ativoPorOmissao) filtros.push("ativo = 1");
    res.json({
      dados: all(`SELECT * FROM ${tabela} WHERE ${filtros.join(" AND ")} ORDER BY ${ordem}`, params),
    });
  }));

  router.get(`/${rota}/:id`, exigirPermissao(permissaoLer), assegurar((req, res) => {
    const linha = get(`SELECT * FROM ${tabela} WHERE id = ? AND empresa_id = ?`, [req.params.id, req.auth.empresaId]);
    if (!linha) throw erro404();
    res.json({ dados: linha });
  }));

  router.post(`/${rota}`, exigirPermissao(permissaoEscrever), assegurar((req, res) => {
    const valores = preparar(campos(req), req.body ?? {});
    valores.empresa_id = req.auth.empresaId;
    if (escopo === "filial") valores.filial_id = req.body?.filialId || req.auth.filialId;
    if (validar) validar({ req, valores, existente: null });
    const colunas = Object.keys(valores);
    const id = crypto.randomUUID().replace(/-/g, "");
    run(
      `INSERT INTO ${tabela} (id, ${colunas.join(", ")}) VALUES (?, ${colunas.map(() => "?").join(", ")})`,
      [id, ...colunas.map((c) => valores[c])],
    );
    auditar(req, { acao: "criar", entidade: nomeEntidade, entidadeId: id, detalhes: { ...req.body, empresa_id: undefined } });
    if (depoisDeGuardar) depoisDeGuardar({ req, id, valores, existente: null, criado: true });
    res.status(201).json({ dados: get(`SELECT * FROM ${tabela} WHERE id = ?`, [id]) });
  }));

  router.patch(`/${rota}/:id`, exigirPermissao(permissaoEscrever), assegurar((req, res) => {
    const existente = get(`SELECT * FROM ${tabela} WHERE id = ? AND empresa_id = ?`, [req.params.id, req.auth.empresaId]);
    if (!existente) throw erro404();
    const valores = preparar(campos(req), req.body ?? {}, { parcial: true });
    /* validar() pode acrescentar colunas derivadas (ex.: preço de venda calculado),
       por isso as colunas são recolhidas depois do hook. */
    if (validar) validar({ req, valores, existente });
    const colunas = Object.keys(valores);
    if (colunas.length === 0) throw erro400("Nada para actualizar.");
    run(
      `UPDATE ${tabela} SET ${colunas.map((c) => `${c} = ?`).join(", ")} WHERE id = ? AND empresa_id = ?`,
      [...colunas.map((c) => valores[c]), req.params.id, req.auth.empresaId],
    );
    auditar(req, { acao: "actualizar", entidade: nomeEntidade, entidadeId: req.params.id, detalhes: valores });
    if (depoisDeGuardar) depoisDeGuardar({ req, id: req.params.id, valores, existente, criado: false });
    res.json({ dados: get(`SELECT * FROM ${tabela} WHERE id = ?`, [req.params.id]) });
  }));

  if (ativoPorOmissao) {
    router.delete(`/${rota}/:id`, exigirPermissao(permissaoEscrever), assegurar((req, res) => {
      const existente = get(`SELECT * FROM ${tabela} WHERE id = ? AND empresa_id = ?`, [req.params.id, req.auth.empresaId]);
      if (!existente) throw erro404();
      run(`UPDATE ${tabela} SET ativo = 0 WHERE id = ? AND empresa_id = ?`, [req.params.id, req.auth.empresaId]);
      auditar(req, { acao: "desactivar", entidade: nomeEntidade, entidadeId: req.params.id });
      res.json({ ok: true });
    }));
  }
}

export const camposCampo = preparar;
