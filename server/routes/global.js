import { Router } from "express";
import { all, get, run, transacao } from "../db.js";
import { exigirPermissao, temPermissao } from "../auth.js";
import { assegurar, erro400, texto } from "../erros.js";
import { auditar } from "../services/auditoria.js";

const router = Router();

/* ---------------------------- PESQUISA GLOBAL ---------------------------- */

router.get("/pesquisa", exigirPermissao("pesquisa:ler"), assegurar((req, res) => {
  const termo = String(req.query.q ?? "").trim();
  if (termo.length < 2) return res.json({ q: termo, grupos: [] });
  const empresaId = req.auth.empresaId;
  const filialId = req.auth.filialId;
  const like = `%${termo}%`;
  const grupos = [];

  if (temPermissao(req.auth, "medicamentos:ler")) {
    const dados = all(
      `SELECT id, nome, dci, dosagem, codigo_barras FROM medicamentos
        WHERE empresa_id = ? AND ativo = 1 AND (nome LIKE ? OR dci LIKE ? OR codigo_barras LIKE ?)
        ORDER BY nome LIMIT 6`,
      [empresaId, like, like, like],
    );
    if (dados.length) {
      grupos.push({
        modulo: "Medicamentos e Produtos",
        rota: "/medicamentos",
        itens: dados.map((m) => ({ id: m.id, titulo: m.nome, detalhe: [m.dci, m.dosagem, m.codigo_barras].filter(Boolean).join(" · ") })),
      });
    }
  }

  if (temPermissao(req.auth, "clientes:ler")) {
    const dados = all(
      `SELECT id, nome, telefone FROM clientes
        WHERE empresa_id = ? AND ativo = 1 AND (nome LIKE ? OR IFNULL(telefone,'') LIKE ? OR IFNULL(nif,'') LIKE ?)
        ORDER BY nome LIMIT 6`,
      [empresaId, like, like, like],
    );
    if (dados.length) {
      grupos.push({
        modulo: "Clientes e Pacientes",
        rota: "/clientes",
        itens: dados.map((c) => ({ id: c.id, titulo: c.nome, detalhe: c.telefone ?? "" })),
      });
    }
  }

  if (temPermissao(req.auth, "fornecedores:ler")) {
    const dados = all(
      `SELECT id, nome, telefone FROM fornecedores
        WHERE empresa_id = ? AND ativo = 1 AND (nome LIKE ? OR IFNULL(nif,'') LIKE ?) ORDER BY nome LIMIT 6`,
      [empresaId, like, like],
    );
    if (dados.length) {
      grupos.push({
        modulo: "Fornecedores",
        rota: "/fornecedores",
        itens: dados.map((f) => ({ id: f.id, titulo: f.nome, detalhe: f.telefone ?? "" })),
      });
    }
  }

  if (temPermissao(req.auth, "vendas:ler")) {
    const dados = all(
      `SELECT id, numero, total_centavos, criado_em FROM vendas
        WHERE empresa_id = ? AND numero LIKE ? ORDER BY criado_em DESC LIMIT 6`,
      [empresaId, like],
    );
    if (dados.length) {
      grupos.push({
        modulo: "Facturação",
        rota: "/faturacao",
        itens: dados.map((v) => ({ id: v.id, titulo: v.numero, detalhe: `${(Number(v.total_centavos) / 100).toFixed(2)} Kz · ${v.criado_em.slice(0, 10)}` })),
      });
    }
  }

  if (temPermissao(req.auth, "receitas:ler")) {
    const dados = all(
      `SELECT id, numero, medico_nome FROM receitas
        WHERE empresa_id = ? AND (numero LIKE ? OR medico_nome LIKE ?) ORDER BY criado_em DESC LIMIT 6`,
      [empresaId, like, like],
    );
    if (dados.length) {
      grupos.push({
        modulo: "Receitas Médicas",
        rota: "/receitas",
        itens: dados.map((r) => ({ id: r.id, titulo: r.numero, detalhe: r.medico_nome })),
      });
    }
  }

  res.json({ q: termo, filial: filialId, grupos });
}));

/* --------------------------- IMPORTACAO DE DADOS -------------------------- */

const LIMITE_LINHAS = 2000;

function centavosDe(valor) {
  if (valor === undefined || valor === null || valor === "") return null;
  const n = Number(String(valor).replace(/\s/g, "").replace(",", "."));
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

router.post("/importacao/:tipo", exigirPermissao("importacao:escrever"), assegurar((req, res) => {
  const tipo = String(req.params.tipo);
  const linhas = Array.isArray(req.body?.linhas) ? req.body.linhas : null;
  if (!linhas) throw erro400("Envie a lista de linhas a importar.");
  if (linhas.length === 0) throw erro400("Nenhuma linha para importar.");
  if (linhas.length > LIMITE_LINHAS) throw erro400(`Máximo de ${LIMITE_LINHAS} linhas por importação.`);

  const empresaId = req.auth.empresaId;
  const filialId = req.auth.filialId;
  const inseridos = [];
  const ignorados = [];

  const executar = () => {
    linhas.forEach((linha, indice) => {
      const numeroLinha = indice + 1;
      try {
        if (tipo === "medicamentos") {
          const nome = texto(linha.nome, "nome", { obrigatorio: true, max: 160 });
          const codigo = linha.codigoBarras ? texto(linha.codigoBarras, "codigoBarras", { max: 60 }) : null;
          if (codigo && get(`SELECT id FROM medicamentos WHERE empresa_id = ? AND codigo_barras = ?`, [empresaId, codigo])) {
            ignorados.push({ linha: numeroLinha, motivo: "Código de barras já existente." });
            return;
          }
          const id = crypto.randomUUID().replace(/-/g, "");
          run(
            `INSERT INTO medicamentos (id, empresa_id, nome, dci, codigo_barras, forma_farmaceutica, dosagem,
               unidade, preco_compra_centavos, preco_venda_centavos, stock_minimo, requer_receita, controlado)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            [id, empresaId, nome, linha.dci ? String(linha.dci).slice(0, 120) : null, codigo,
             linha.formaFarmaceutica ? String(linha.formaFarmaceutica).slice(0, 60) : null,
             linha.dosagem ? String(linha.dosagem).slice(0, 60) : null,
             linha.unidade ? String(linha.unidade).slice(0, 30) : "unidade",
             centavosDe(linha.precoCompra) ?? 0, centavosDe(linha.precoVenda) ?? 0,
             Math.max(0, Math.round(Number(linha.stockMinimo) || 0)),
             linha.requerReceita ? 1 : 0, linha.controlado ? 1 : 0],
          );
          inseridos.push({ linha: numeroLinha, id });
          return;
        }
        if (tipo === "clientes") {
          const nome = texto(linha.nome, "nome", { obrigatorio: true, max: 160 });
          const id = crypto.randomUUID().replace(/-/g, "");
          run(
            `INSERT INTO clientes (id, empresa_id, nome, telefone, email, nif, tipo)
             VALUES (?,?,?,?,?,?,?)`,
            [id, empresaId, nome,
             linha.telefone ? String(linha.telefone).slice(0, 30) : null,
             linha.email ? String(linha.email).slice(0, 120) : null,
             linha.nif ? String(linha.nif).slice(0, 30) : null,
             linha.tipo === "instituicao" ? "instituicao" : "particular"],
          );
          inseridos.push({ linha: numeroLinha, id });
          return;
        }
        if (tipo === "fornecedores") {
          const nome = texto(linha.nome, "nome", { obrigatorio: true, max: 160 });
          const id = crypto.randomUUID().replace(/-/g, "");
          run(
            `INSERT INTO fornecedores (id, empresa_id, nome, nif, telefone, email, endereco)
             VALUES (?,?,?,?,?,?,?)`,
            [id, empresaId, nome,
             linha.nif ? String(linha.nif).slice(0, 30) : null,
             linha.telefone ? String(linha.telefone).slice(0, 30) : null,
             linha.email ? String(linha.email).slice(0, 120) : null,
             linha.endereco ? String(linha.endereco).slice(0, 200) : null],
          );
          inseridos.push({ linha: numeroLinha, id });
          return;
        }
        throw erro400("Tipo de importação inválido.");
      } catch (erro) {
        ignorados.push({ linha: numeroLinha, motivo: erro.message ?? "Linha inválida." });
      }
    });
  };

  transacao(executar);
  auditar(req, {
    acao: "importar",
    entidade: tipo,
    detalhes: { inseridos: inseridos.length, ignorados: ignorados.length, filial: filialId },
  });

  res.status(201).json({
    tipo,
    inseridos: inseridos.length,
    ignorados: ignorados.length,
    detalhes_ignorados: ignorados.slice(0, 50),
  });
}));

/* ------------------------------ AVISOS SISTEMA --------------------------- */
router.get("/avisos", (_req, res) => {
  const agora = new Date().toISOString();
  const linhas = all(
    `SELECT id, titulo, conteudo, tipo, criado_em, expira_em FROM avisos_sistema
      WHERE ativo = 1 AND (expira_em IS NULL OR expira_em > ?) ORDER BY criado_em DESC`,
    [agora],
  );
  res.json(linhas);
});

export default router;
