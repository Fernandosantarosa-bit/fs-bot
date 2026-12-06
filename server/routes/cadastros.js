import { Router } from "express";
import { all, get, run, transacao } from "../db.js";
import { exigirPermissao, hashPalavraPasse, PERFIS, permissoesDoPapel } from "../auth.js";
import { assegurar, email, erro400, erro404, erro409, texto } from "../erros.js";
import { auditar } from "../services/auditoria.js";
import { registarHistoricoPreco, verificarCodigoDuplicado } from "../services/medicamentos.js";
import { aplicarPrecificacao } from "../services/precificacao.js";
import { recursoCrud } from "./crud.js";

const router = Router();

/* --------------------------- RECURSOS PADRONIZADOS -------------------------- */

recursoCrud(router, {
  rota: "categorias",
  tabela: "categorias",
  entidade: "categoria",
  permissaoLer: "categorias:ler",
  permissaoEscrever: "categorias:escrever",
  pesquisa: ["nome", "descricao"],
  campos: () => [
    { nome: "nome", obrigatorio: true, max: 120 },
    { nome: "descricao", max: 250 },
    { nome: "margemPercentagem", coluna: "margem_percentagem", tipo: "decimal", maximo: 1000, omissao: 0 },
  ],
});

recursoCrud(router, {
  rota: "medicamentos",
  tabela: "medicamentos",
  entidade: "medicamento",
  permissaoLer: "medicamentos:ler",
  permissaoEscrever: "medicamentos:escrever",
  pesquisa: ["nome", "dci", "principio_activo", "classificacao_atc", "codigo_barras"],
  campos: () => [
    { nome: "nome", obrigatorio: true, max: 160 },
    { nome: "dci", max: 160 },
    { nome: "codigoBarras", coluna: "codigo_barras", max: 60 },
    { nome: "categoriaId", coluna: "categoria_id" },
    { nome: "formaFarmaceutica", coluna: "forma_farmaceutica", max: 60 },
    { nome: "dosagem", max: 60 },
    { nome: "unidade", max: 20, omissao: "unidade" },
    { nome: "precoCompraCentavos", coluna: "preco_compra_centavos", tipo: "inteiro", omissao: 0 },
    { nome: "percentagemLucro", coluna: "percentagem_lucro", tipo: "decimal", maximo: 1000 },
    { nome: "precoVendaCentavos", coluna: "preco_venda_centavos", tipo: "inteiro", omissao: 0 },
    { nome: "ivaPercentagem", coluna: "iva_percentagem", tipo: "decimal", maximo: 100, omissao: 14 },
    { nome: "stockMinimo", coluna: "stock_minimo", tipo: "inteiro", omissao: 0 },
    { nome: "stockMaximo", coluna: "stock_maximo", tipo: "inteiro", omissao: 0 },
    { nome: "requerReceita", coluna: "requer_receita", tipo: "booleano", omissao: 0 },
    { nome: "principioActivo", coluna: "principio_activo", max: 160 },
    { nome: "apresentacao", max: 160 },
    { nome: "concentracao", max: 60 },
    { nome: "fabricante", max: 160 },
    { nome: "laboratorio", max: 160 },
    { nome: "paisOrigem", coluna: "pais_origem", max: 80 },
    { nome: "codigoInterno", coluna: "codigo_interno", max: 60 },
    { nome: "codigoReferencia", coluna: "codigo_referencia", max: 60 },
    { nome: "registoSanitario", coluna: "registo_sanitario", max: 80 },
    { nome: "estado", max: 20, omissao: "activo" },
    { nome: "margemPercentagem", coluna: "margem_percentagem", tipo: "decimal", maximo: 1000, omissao: 0 },
    { nome: "descontoMaximoPercentagem", coluna: "desconto_maximo_percentagem", tipo: "decimal", maximo: 100, omissao: 0 },
    { nome: "subcategoria", max: 80 },
    { nome: "controlado", tipo: "booleano", omissao: 0 },
    { nome: "categoriaControlo", coluna: "categoria_controlo", max: 40 },
    { nome: "classificacaoAtc", coluna: "classificacao_atc", max: 40 },
    { nome: "categoriaTerapeutica", coluna: "categoria_terapeutica", max: 120 },
    { nome: "conservacao", max: 250 },
    { nome: "informacaoSeguranca", coluna: "informacao_seguranca", max: 2000 },
    { nome: "dataActualizacaoSeguranca", coluna: "data_actualizacao_seguranca", max: 40 },
  ],
  /* Código interno e código de barras não podem identificar dois produtos na mesma empresa. */
  validar: ({ req, valores, existente }) => {
    const empresaId = req.auth.empresaId;
    const idExistente = existente?.id ?? "";
    /* Tipo de dispensa: só conta como classificado quando o utilizador envia
       a classificação. Produtos antigos ficam com dispensa_classificada = 0
       (pendente) para nunca presumir dispensa sem receita. */
    const temClassificacao =
      Boolean(req.body) &&
      Object.prototype.hasOwnProperty.call(req.body, "requerReceita") &&
      req.body.requerReceita !== null &&
      req.body.requerReceita !== "";
    valores.dispensa_classificada = temClassificacao ? 1 : Number(existente?.dispensa_classificada ?? 0) === 1 ? 1 : 0;
    const interno = valores.codigo_interno ?? existente?.codigo_interno;
    if (interno) {
      const duplicado = get(
        `SELECT id, nome FROM medicamentos
          WHERE empresa_id = ? AND lower(trim(codigo_interno)) = lower(trim(?)) AND id <> ?`,
        [empresaId, interno, idExistente],
      );
      if (duplicado) {
        throw erro409(`O código interno já pertence ao produto "${duplicado.nome}".`, { codigo: "CODIGO_INTERNO_DUPLICADO" });
      }
    }
    const barras = valores.codigo_barras ?? existente?.codigo_barras;
    if (barras) {
      const duplicado = verificarCodigoDuplicado(empresaId, barras, idExistente || undefined);
      if (duplicado) {
        throw erro409(`O código de barras já pertence ao produto "${duplicado.nome}".`, { codigo: "CODIGO_BARRAS_DUPLICADO" });
      }
    }
    /* Preço de venda sempre derivado do custo e da percentagem de acréscimo. */
    aplicarPrecificacao({
      empresaId,
      permissoes: req.auth.permissoes ?? [],
      valores,
      existente,
      ajusteManualPedido: req.body?.ajusteManualPreco === true,
      vendaFornecida: req.body?.precoVendaCentavos,
    });
  },
  /* Histórico de preços: guarda custo, venda, percentagem, utilizador e data. */
  depoisDeGuardar: ({ req, id, valores, existente, criado }) => {
    /* Histórico da classificação de dispensa (receita médica). */
    const classificacaoNova = Number(valores.requer_receita ?? existente?.requer_receita ?? 0);
    const classificacaoAnterior = existente ? Number(existente.requer_receita) : null;
    const classificada = Number(valores.dispensa_classificada ?? existente?.dispensa_classificada ?? 0) === 1;
    if (classificada && (criado || classificacaoAnterior !== classificacaoNova)) {
      run(
        `INSERT INTO medicamento_dispensa_historico
           (empresa_id, medicamento_id, classificacao_anterior, classificacao_nova,
            alterado_por, alterado_por_nome, motivo, criado_em)
         VALUES (?,?,?,?,?,?,?,?)`,
        [
          req.auth.empresaId, id, classificacaoAnterior, classificacaoNova,
          req.auth.utilizador?.id ?? null, req.auth.utilizador?.nome ?? null,
          req.body?.motivoClassificacao ? String(req.body.motivoClassificacao).slice(0, 200) : null,
          new Date().toISOString(),
        ],
      );
    }

    const compra = valores.preco_compra_centavos ?? existente?.preco_compra_centavos ?? 0;
    const venda = valores.preco_venda_centavos ?? existente?.preco_venda_centavos ?? 0;
    const mudou =
      criado ||
      (existente &&
        (Number(existente.preco_compra_centavos) !== Number(compra) ||
          Number(existente.preco_venda_centavos) !== Number(venda)));
    if (!mudou) return;
    const ajusteManual = Number(valores.preco_ajustado_manualmente ?? existente?.preco_ajustado_manualmente ?? 0) === 1;
    registarHistoricoPreco(
      req.auth.empresaId,
      id,
      Number(compra),
      Number(venda),
      req.auth.utilizador?.id,
      criado ? "cadastro" : ajusteManual ? "ajuste_manual" : "edicao",
      {
        percentagemLucro: valores.percentagem_lucro ?? existente?.percentagem_lucro ?? null,
        ajusteManual,
      },
    );
  },
});

recursoCrud(router, {
  rota: "clientes",
  tabela: "clientes",
  entidade: "cliente",
  permissaoLer: "clientes:ler",
  permissaoEscrever: "clientes:escrever",
  pesquisa: ["nome", "telefone", "nif", "alergias", "alertas_clinicos"],
  campos: () => [
    { nome: "nome", obrigatorio: true, max: 160 },
    { nome: "tipo", max: 20, omissao: "cliente" },
    { nome: "nif", max: 30 },
    { nome: "telefone", max: 30 },
    { nome: "email", tipo: "email" },
    { nome: "endereco", max: 200 },
    { nome: "dataNascimento", coluna: "data_nascimento", tipo: "data" },
    { nome: "alergias", max: 500 },
    { nome: "alertasClinicos", coluna: "alertas_clinicos", max: 500 },
    { nome: "notas", max: 250 },
  ],
});

recursoCrud(router, {
  rota: "fornecedores",
  tabela: "fornecedores",
  entidade: "fornecedor",
  permissaoLer: "fornecedores:ler",
  permissaoEscrever: "fornecedores:escrever",
  pesquisa: ["nome", "razao_social", "nif", "telefone", "pessoa_contacto"],
  campos: () => [
    { nome: "nome", obrigatorio: true, max: 160 },
    { nome: "razaoSocial", coluna: "razao_social", max: 200 },
    { nome: "nif", max: 30 },
    { nome: "telefone", max: 30 },
    { nome: "telefoneContacto", coluna: "telefone_contacto", max: 30 },
    { nome: "email", tipo: "email" },
    { nome: "endereco", max: 250 },
    { nome: "pais", max: 80, omissao: "Angola" },
    { nome: "pessoaContacto", coluna: "pessoa_contacto", max: 160 },
    { nome: "condicoesPagamento", coluna: "condicoes_pagamento", max: 120 },
    { nome: "prazoEntregaDias", coluna: "prazo_entrega_dias", tipo: "inteiro", omissao: 0 },
    { nome: "observacoes", max: 400 },
  ],
  /* Impede fornecedores duplicados: NIF unico por empresa e nome unico quando nao ha NIF. */
  validar: ({ req, valores, existente }) => {
    const empresaId = req.auth.empresaId;
    const nif = valores.nif ?? existente?.nif ?? null;
    const nome = valores.nome ?? existente?.nome ?? null;
    if (nif) {
      const duplicado = get(
        `SELECT id FROM fornecedores WHERE empresa_id = ? AND nif = ? AND id <> ?`,
        [empresaId, nif, existente?.id ?? ""],
      );
      if (duplicado) throw erro409("Ja existe um fornecedor com este NIF nesta empresa.", { codigo: "FORNECEDOR_DUPLICADO" });
    } else if (nome) {
      const duplicado = get(
        `SELECT id FROM fornecedores WHERE empresa_id = ? AND lower(trim(nome)) = lower(trim(?)) AND id <> ?`,
        [empresaId, nome, existente?.id ?? ""],
      );
      if (duplicado) throw erro409("Ja existe um fornecedor com este nome nesta empresa.", { codigo: "FORNECEDOR_DUPLICADO" });
    }
  },
});

/* ---------------------------------- FILIAIS -------------------------------- */

router.get("/filiais", exigirPermissao("filiais:ler"), assegurar((req, res) => {
  res.json({
    dados: all(
      `SELECT f.*, (SELECT COUNT(*) FROM caixas c WHERE c.filial_id = f.id AND c.estado = 'aberta') AS caixas_abertas
         FROM filiais f WHERE f.empresa_id = ? AND f.ativo = 1 ORDER BY f.principal DESC, f.nome`,
      [req.auth.empresaId],
    ),
  });
}));

router.post("/filiais", exigirPermissao("filiais:escrever"), assegurar((req, res) => {
  const nome = texto(req.body?.nome, "nome", { obrigatorio: true, max: 120 });
  const codigo = texto(req.body?.codigo, "codigo", { obrigatorio: true, max: 20 })?.toUpperCase();
  if (get(`SELECT id FROM filiais WHERE empresa_id = ? AND codigo = ?`, [req.auth.empresaId, codigo])) {
    throw erro409("Ja existe uma filial com este codigo.");
  }
  const id = crypto.randomUUID().replace(/-/g, "");
  transacao(() => {
    run(
      `INSERT INTO filiais (id, empresa_id, nome, codigo, endereco, telefone, municipio, provincia)
       VALUES (?,?,?,?,?,?,?,?)`,
      [id, req.auth.empresaId, nome, codigo,
       texto(req.body?.endereco, "endereco", { max: 200 }),
       texto(req.body?.telefone, "telefone", { max: 30 }),
       texto(req.body?.municipio, "municipio", { max: 80 }),
       texto(req.body?.provincia, "provincia", { max: 80 })],
    );
    run(`INSERT INTO locais_stock (empresa_id, filial_id, nome, tipo) VALUES (?,?,'Balcao','balcao')`, [req.auth.empresaId, id]);
    run(`INSERT INTO locais_stock (empresa_id, filial_id, nome, tipo) VALUES (?,?,'Armazem','armazem')`, [req.auth.empresaId, id]);
    run(`INSERT INTO caixas (empresa_id, filial_id, nome, estado) VALUES (?,?,'Caixa principal','fechada')`, [req.auth.empresaId, id]);
  });
  auditar(req, { acao: "criar", entidade: "filial", entidadeId: id, detalhes: { nome, codigo } });
  res.status(201).json({ dados: get(`SELECT * FROM filiais WHERE id = ?`, [id]) });
}));

router.patch("/filiais/:id", exigirPermissao("filiais:escrever"), assegurar((req, res) => {
  const filial = get(`SELECT * FROM filiais WHERE id = ? AND empresa_id = ?`, [req.params.id, req.auth.empresaId]);
  if (!filial) throw erro404("Filial nao encontrada.");
  run(
    `UPDATE filiais SET nome = ?, endereco = ?, telefone = ?, municipio = ?, provincia = ? WHERE id = ?`,
    [
      texto(req.body?.nome, "nome", { max: 120 }) ?? filial.nome,
      texto(req.body?.endereco, "endereco", { max: 200 }) ?? filial.endereco,
      texto(req.body?.telefone, "telefone", { max: 30 }) ?? filial.telefone,
      texto(req.body?.municipio, "municipio", { max: 80 }) ?? filial.municipio,
      texto(req.body?.provincia, "provincia", { max: 80 }) ?? filial.provincia,
      filial.id,
    ],
  );
  auditar(req, { acao: "actualizar", entidade: "filial", entidadeId: filial.id });
  res.json({ dados: get(`SELECT * FROM filiais WHERE id = ?`, [filial.id]) });
}));

/* ------------------------------- UTILIZADORES ------------------------------ */

router.get("/utilizadores", exigirPermissao("utilizadores:ler"), assegurar((req, res) => {
  res.json({
    dados: all(
      `SELECT m.id AS membro_id, m.papel, m.ativo, m.criado_em, u.id AS utilizador_id, u.nome, u.email, u.telefone,
              u.ultimo_acesso_em,
              (SELECT GROUP_CONCAT(f.nome, ', ') FROM membros_filiais mf JOIN filiais f ON f.id = mf.filial_id WHERE mf.membro_id = m.id) AS filiais_restritas
         FROM membros_empresa m JOIN utilizadores u ON u.id = m.utilizador_id
        WHERE m.empresa_id = ? ORDER BY u.nome`,
      [req.auth.empresaId],
    ),
    perfis: PERFIS,
  });
}));

router.post("/utilizadores", exigirPermissao("utilizadores:escrever"), assegurar((req, res) => {
  const nome = texto(req.body?.nome, "nome", { obrigatorio: true, max: 120 });
  const mail = email(req.body?.email, "email", { obrigatorio: true });
  const papel = texto(req.body?.papel, "papel", { obrigatorio: true });
  const palavraPasse = String(req.body?.palavraPasse ?? "");
  if (!PERFIS.includes(papel)) throw erro400("Perfil de acesso invalido.");
  if (palavraPasse.length < 8 || !/(?=.*[A-Za-z])(?=.*\d)/.test(palavraPasse)) {
    throw erro400("A palavra-passe deve ter pelo menos 8 caracteres, incluindo letras e numeros.");
  }
  if (get(`SELECT id FROM utilizadores WHERE email = ?`, [mail])) throw erro409("Ja existe uma conta com este email.");

  const resultado = transacao(() => {
    const utilizadorId = crypto.randomUUID().replace(/-/g, "");
    run(`INSERT INTO utilizadores (id, nome, email, telefone, password_hash, email_confirmado) VALUES (?,?,?,?,?,1)`, [
      utilizadorId, nome, mail, texto(req.body?.telefone, "telefone", { max: 30 }), hashPalavraPasse(palavraPasse),
    ]);
    const membroId = crypto.randomUUID().replace(/-/g, "");
    run(`INSERT INTO membros_empresa (id, empresa_id, utilizador_id, papel) VALUES (?,?,?,?)`, [
      membroId, req.auth.empresaId, utilizadorId, papel,
    ]);
    const filiais = Array.isArray(req.body?.filialIds) ? req.body.filialIds : [];
    for (const filialId of filiais) {
      run(`INSERT OR IGNORE INTO membros_filiais (membro_id, filial_id) VALUES (?,?)`, [membroId, filialId]);
    }
    return { membroId, utilizadorId };
  });
  auditar(req, { acao: "criar", entidade: "utilizador", entidadeId: resultado.utilizadorId, detalhes: { nome, mail, papel } });
  res.status(201).json({ dados: { membro_id: resultado.membroId, utilizador_id: resultado.utilizadorId } });
}));

router.patch("/utilizadores/:id", exigirPermissao("utilizadores:escrever"), assegurar((req, res) => {
  const membro = get(`SELECT * FROM membros_empresa WHERE id = ? AND empresa_id = ?`, [req.params.id, req.auth.empresaId]);
  if (!membro) throw erro404("Membro nao encontrado.");
  if (req.body?.papel) {
    if (!PERFIS.includes(req.body.papel)) throw erro400("Perfil de acesso invalido.");
    if (membro.utilizador_id === req.auth.utilizador.id && req.body.papel !== membro.papel) {
      throw erro400("Nao pode alterar o seu proprio perfil de acesso.");
    }
    run(`UPDATE membros_empresa SET papel = ? WHERE id = ?`, [req.body.papel, membro.id]);
  }
  if (req.body?.ativo !== undefined) {
    if (membro.utilizador_id === req.auth.utilizador.id) throw erro400("Nao pode desactivar a sua propria conta.");
    run(`UPDATE membros_empresa SET ativo = ? WHERE id = ?`, [req.body.ativo ? 1 : 0, membro.id]);
  }
  if (Array.isArray(req.body?.filialIds)) {
    run(`DELETE FROM membros_filiais WHERE membro_id = ?`, [membro.id]);
    for (const filialId of req.body.filialIds) {
      run(`INSERT OR IGNORE INTO membros_filiais (membro_id, filial_id) VALUES (?,?)`, [membro.id, filialId]);
    }
  }
  auditar(req, { acao: "actualizar", entidade: "utilizador", entidadeId: membro.utilizador_id, detalhes: req.body });
  res.json({ ok: true });
}));

/* ---------------------------------- EMPRESA -------------------------------- */

router.get("/empresa", exigirPermissao("empresas:ler"), assegurar((req, res) => {
  res.json({ dados: get(`SELECT * FROM empresas WHERE id = ?`, [req.auth.empresaId]) });
}));

router.patch("/empresa", exigirPermissao("empresas:escrever"), assegurar((req, res) => {
  const empresa = get(`SELECT * FROM empresas WHERE id = ?`, [req.auth.empresaId]);
  if (!empresa) throw erro404();
  run(`UPDATE empresas SET nome = ?, nif = ?, endereco = ?, telefone = ?, email = ? WHERE id = ?`, [
    texto(req.body?.nome, "nome", { max: 160 }) ?? empresa.nome,
    texto(req.body?.nif, "nif", { max: 30 }) ?? empresa.nif,
    texto(req.body?.endereco, "endereco", { max: 200 }) ?? empresa.endereco,
    texto(req.body?.telefone, "telefone", { max: 30 }) ?? empresa.telefone,
    texto(req.body?.email, "email", { max: 160 }) ?? empresa.email,
    empresa.id,
  ]);
  auditar(req, { acao: "actualizar", entidade: "empresa", entidadeId: empresa.id });
  res.json({ dados: get(`SELECT * FROM empresas WHERE id = ?`, [empresa.id]) });
}));

/* -------------------------------- AUDITORIA -------------------------------- */

router.get("/auditoria", exigirPermissao("auditoria:ler"), assegurar((req, res) => {
  const filtros = ["empresa_id = ?"];
  const params = [req.auth.empresaId];
  if (req.query.q) {
    filtros.push("(acao LIKE ? OR entidade LIKE ? OR IFNULL(utilizador_nome,'') LIKE ?)");
    params.push(`%${req.query.q}%`, `%${req.query.q}%`, `%${req.query.q}%`);
  }
  params.push(Math.min(Number(req.query.limite) || 100, 500));
  res.json({
    dados: all(
      `SELECT * FROM registos_auditoria WHERE ${filtros.join(" AND ")} ORDER BY criado_em DESC LIMIT ?`,
      params,
    ),
  });
}));

router.get("/perfis", (_req, res) => {
  res.json({
    dados: PERFIS.map((perfil) => ({ perfil, permissoes: permissoesDoPapel(perfil) })),
  });
});

export default router;
