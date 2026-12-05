import { Router } from "express";
import crypto from "node:crypto";
import { all, get, run } from "../db.js";
import {
  autenticar, EXPIRACAO, EXPIRACAO_ADMIN, gerarToken, hashPalavraPasse, normalizarPermissoesPlataforma,
  PAPEIS_PLATAFORMA, permissoesDaPlataforma, permissoesDoPapel, PERFIS, verificarPalavraPasse,
} from "../auth.js";
import { aceitarConvite } from "../services/membros.js";
import { criarPedidoRegistoFs, confirmarEmailFs, reenviarConfirmacaoFs } from "../services/registosFs.js";
import { decifrarSegredo, verificarCodigoTotp, gerarSegredoTotp, cifrarSegredo, urlOtpAuth } from "../mfa.js";
import { enviarEmail } from "../services/email.js";
import QRCode from "qrcode";
import { assegurar, email, erro400, erro401, erro403, erro409, texto } from "../erros.js";
import { auditar } from "../services/auditoria.js";

const router = Router();
const tentativas = new Map();

const TOKEN_EXPIRA_MS = 24 * 60 * 60 * 1000;
const REENVIO_MIN_INTERVALO_MS = 60 * 1000;
const REENVIO_MAX_TENTATIVAS = 5;

function hashTokenConfirmacao(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function gerarTokenConfirmacao() {
  return crypto.randomBytes(32).toString("hex");
}
const POLITICA = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;

function exigirPolitica(palavraPasse) {
  if (!POLITICA.test(palavraPasse ?? "")) {
    throw erro400("A palavra-passe deve ter pelo menos 8 caracteres, incluindo letras e numeros.");
  }
}

function registarTentativa(chave) {
  const agora = Date.now();
  const registo = tentativas.get(chave) ?? { contagem: 0, inicio: agora };
  if (agora - registo.inicio > 15 * 60 * 1000) {
    registo.contagem = 0;
    registo.inicio = agora;
  }
  registo.contagem += 1;
  tentativas.set(chave, registo);
  return registo.contagem;
}

function verificarBloqueio(chave) {
  const registo = tentativas.get(chave);
  if (!registo) return;
  if (Date.now() - registo.inicio > 15 * 60 * 1000) return;
  if (registo.contagem >= 8) {
    throw erro401("Demasiadas tentativas falhadas. Tente novamente mais tarde.");
  }
}

function contextoDeAcesso(utilizador, empresaId, ambito = "farmacia") {
  const membro = get(
    `SELECT m.id, m.empresa_id, m.papel, m.permissoes_extra, e.nome AS empresa_nome, e.moeda, e.fuso_horario,
            e.nif AS empresa_nif, e.tipo AS empresa_tipo, e.trial_inicio, e.trial_fim, e.trial_atribuido
       FROM membros_empresa m JOIN empresas e ON e.id = m.empresa_id
      WHERE m.utilizador_id = ? AND m.ativo = 1 AND e.ativo = 1 AND e.tipo = ?
      ORDER BY CASE WHEN m.empresa_id = ? THEN 0 ELSE 1 END, m.criado_em`,
    [utilizador.id, ambito, empresaId],
  );
  if (!membro) throw erro403("O utilizador nao tem acesso a nenhuma empresa activa.");
  const restritas = all(
    `SELECT f.id, f.nome, f.codigo FROM filiais f
       JOIN membros_filiais mf ON mf.filial_id = f.id AND mf.membro_id = ?
      WHERE f.ativo = 1 ORDER BY f.principal DESC, f.nome`,
    [membro.id],
  );
  const filiais = restritas.length > 0
    ? restritas
    : all(`SELECT id, nome, codigo FROM filiais WHERE empresa_id = ? AND ativo = 1 ORDER BY principal DESC, nome`, [membro.empresa_id]);
  return { membro, filiais };
}

function respostaSessao(utilizador, empresaId, ambito = "farmacia", expiracao = EXPIRACAO) {
  const { membro, filiais } = contextoDeAcesso(utilizador, empresaId, ambito);
  const filialId = ambito === "plataforma" ? null : (filiais[0]?.id ?? null);
  const token = gerarToken({ sub: utilizador.id, empresaId: membro.empresa_id, filialId, ambito }, expiracao);
  return {
    token,
    expira_em: expiracao,
    ambito,
    utilizador: { id: utilizador.id, nome: utilizador.nome, email: utilizador.email },
    empresa: {
      id: membro.empresa_id, nome: membro.empresa_nome, tipo: membro.empresa_tipo,
      moeda: membro.moeda, fuso_horario: membro.fuso_horario, nif: membro.empresa_nif,
      trial_inicio: membro.trial_inicio, trial_fim: membro.trial_fim, trial_atribuido: membro.trial_atribuido,
    },
    papel: membro.papel,
    permissoes: ambito === "plataforma"
      ? permissoesDaPlataforma(membro.papel, normalizarPermissoesPlataforma(membro.permissoes_extra))
      : permissoesDoPapel(membro.papel),
    filial_id: filialId,
    filiais,
  };
}

/** Registo de uma nova empresa com o seu proprietario e filial principal. */
router.post("/registo", assegurar((req, res) => {
  const empresaNome = texto(req.body?.empresaNome, "empresaNome", { obrigatorio: true, max: 160 });
  const nome = texto(req.body?.nome, "nome", { obrigatorio: true, max: 120 });
  const mail = email(req.body?.email, "email", { obrigatorio: true });
  const palavraPasse = req.body?.palavraPasse;
  exigirPolitica(palavraPasse);

  if (get(`SELECT id FROM utilizadores WHERE email = ?`, [mail])) {
    throw erro409("Ja existe uma conta com este email.");
  }
  const utilizadorId = crypto.randomUUID().replace(/-/g, "");
  const empresaId = crypto.randomUUID().replace(/-/g, "");
  const membroId = crypto.randomUUID().replace(/-/g, "");
  const filialId = crypto.randomUUID().replace(/-/g, "");
  const agora = new Date().toISOString();

  const devMode = process.env.NODE_ENV !== "production";

  // Gerar token de confirmacao de email (reutilizando o mecanismo existente).
  const token = gerarTokenConfirmacao();
  const tokenHash = hashTokenConfirmacao(token);
  const expiraEm = new Date(Date.now() + TOKEN_EXPIRA_MS).toISOString();

  const estadoEmpresa = devMode ? "aprovada" : "pendente_aprovacao";
  const trialInicio = new Date().toISOString();
  const trialFim = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString();
  run(
    `INSERT INTO empresas (id, nome, nif, telefone, email, estado, trial_inicio, trial_fim, trial_atribuido) VALUES (?,?,?,?,?,?,?,?,?)`,
    [empresaId, empresaNome, texto(req.body?.nif, "nif", { max: 30 }), texto(req.body?.telefone, "telefone", { max: 30 }), mail, estadoEmpresa, trialInicio, trialFim, 1],
  );
  // Em producao: inactivo ate confirmar email. Em desenvolvimento: activo.
  if (devMode) {
    run(`INSERT INTO utilizadores (id, nome, email, password_hash, ativo, email_confirmado) VALUES (?,?,?,?,1,1)`, [
      utilizadorId, nome, mail, hashPalavraPasse(palavraPasse),
    ]);
    run(`INSERT INTO membros_empresa (id, empresa_id, utilizador_id, papel, ativo) VALUES (?,?,?,'proprietario',1)`, [
      membroId, empresaId, utilizadorId,
    ]);
  } else {
    run(`INSERT INTO utilizadores (id, nome, email, password_hash, ativo, email_confirmado, token_confirmacao_hash, token_expira_em) VALUES (?,?,?,?,0,0,?,?)`, [
      utilizadorId, nome, mail, hashPalavraPasse(palavraPasse), tokenHash, expiraEm,
    ]);
    run(`INSERT INTO membros_empresa (id, empresa_id, utilizador_id, papel, ativo) VALUES (?,?,?,'proprietario',0)`, [
      membroId, empresaId, utilizadorId,
    ]);
  }
  run(
    `INSERT INTO filiais (id, empresa_id, nome, codigo, principal, provincia, municipio)
     VALUES (?,?,?,'SEDE',1,'Luanda','Luanda')`,
    [filialId, empresaId, "Filial principal"],
  );
  run(`INSERT INTO locais_stock (empresa_id, filial_id, nome, tipo) VALUES (?,?,'Balcao','balcao')`, [empresaId, filialId]);
  run(`INSERT INTO locais_stock (empresa_id, filial_id, nome, tipo) VALUES (?,?,'Armazem','armazem')`, [empresaId, filialId]);
  run(`INSERT INTO caixas (empresa_id, filial_id, nome, estado) VALUES (?,?,'Caixa principal','fechada')`, [empresaId, filialId]);
  run(
    `INSERT INTO registos_auditoria (empresa_id, filial_id, utilizador_id, utilizador_nome, acao, entidade, entidade_id, detalhes)
     VALUES (?,?,?,?, 'criar', 'empresa', ?, ?)`,
    [empresaId, filialId, utilizadorId, nome, empresaId, JSON.stringify({ evento: "registo_inicial", email_confirmado: false })],
  );

  // Envio de email de confirmacao (nao simulado).
  const resultadoEmail = enviarEmail({
    para: mail,
    assunto: "Confirme o seu email — LUGAFARMA",
    texto: `Olá ${nome},\n\nPara confirmar o seu email e activar a sua conta, utilize o seguinte código:\n\n${token}\n\nOu aceda a /confirmar-email?token=${token}\n\nEste código expira em 24 horas.\n\nLUGAFARMA — FS TRADING`,
    html: `<p>Olá ${nome},</p><p>Para confirmar o seu email, utilize o código:</p><p style="font-family:monospace;font-size:18px">${token}</p><p>Ou <a href="/confirmar-email?token=${token}">confirme aqui</a>.</p><p>Expira em 24 horas.</p>`,
  }).catch(() => ({ enviado: false, motivo: "erro_no_envio" }));

  const devolveToken = process.env.NODE_ENV !== "production";

  if (devMode) {
    // Em desenvolvimento: devolve sessao directamente (comportamento anterior).
    res.status(201).json(respostaSessao({ id: utilizadorId, nome, email: mail }, empresaId));
  } else {
    res.status(201).json({
      pendente_confirmacao: true,
      email: mail,
      mensagem: "Conta criada. Confirme o seu email e aguarde aprovacao pela administracao.",
      email_envio: resultadoEmail,
      ...(devolveToken ? { token_confirmacao: token } : {}),
    });
  }
}));

router.post("/login", assegurar((req, res) => {
  const mail = email(req.body?.email, "email", { obrigatorio: true });
  const palavraPasse = String(req.body?.palavraPasse ?? "");
  const ambito = req.body?.ambito === "plataforma" ? "plataforma" : "farmacia";
  const chave = `${mail}|${req.ip}`;
  verificarBloqueio(chave);
  if (!palavraPasse) throw erro400("Indique a palavra-passe.");

  const utilizador = get(`SELECT * FROM utilizadores WHERE email = ?`, [mail]);
  if (!utilizador) {
    registarTentativa(chave);
    throw erro401("Credenciais invalidas ou conta inexistente/desactivada.", { codigo: "CREDENCIAIS_INVALIDAS" });
  }
  if (Number(utilizador.email_confirmado ?? 1) === 0) {
    registarTentativa(chave);
    throw erro403("Confirme o seu email antes de iniciar sessão. Verifique a sua caixa de correio.", { codigo: "EMAIL_NAO_CONFIRMADO" });
  }
  if (Number(utilizador.ativo) !== 1) {
    registarTentativa(chave);
    throw erro401("Credenciais invalidas ou conta inexistente/desactivada.", { codigo: "CREDENCIAIS_INVALIDAS" });
  }
  // Verificar estado da empresa (aprovacao).
  const membroEmp = get(`SELECT empresa_id FROM membros_empresa WHERE utilizador_id = ? LIMIT 1`, [utilizador.id]);
  const empId = membroEmp?.empresa_id;
  if (empId) {
    const emp = get(`SELECT estado FROM empresas WHERE id = ?`, [empId]);
    if (emp && emp.estado === "pendente_aprovacao") {
      throw erro403("A sua farmacia aguarda aprovacao pela administracao.", { codigo: "AGUARDA_APROVACAO" });
    }
    if (emp && (emp.estado === "rejeitada" || emp.estado === "suspensa")) {
      throw erro403("A sua farmacia foi " + (emp.estado === "rejeitada" ? "rejeitada" : "suspensa") + ". Contacte o suporte.", { codigo: "CONTA_BLOQUEADA" });
    }
  }
  if (!verificarPalavraPasse(palavraPasse, utilizador.password_hash)) {
    registarTentativa(chave);
    run(
      `INSERT INTO registos_auditoria (empresa_id, utilizador_id, utilizador_nome, acao, entidade, detalhes, ip)
       SELECT empresa_id, ?, ?, 'login_falhado', 'sessao', ?, ? FROM membros_empresa WHERE utilizador_id = ? LIMIT 1`,
      [utilizador.id, utilizador.nome, JSON.stringify({ email: mail, ambito }), req.ip ?? null, utilizador.id],
    );
    throw erro401("Credenciais invalidas.", { codigo: "CREDENCIAIS_INVALIDAS" });
  }

  if (ambito === "plataforma") {
    const administrador = get(
      `SELECT utilizador_id, empresa_id, ativo, papel, mfa_habilitado, mfa_segredo
         FROM administradores_plataforma WHERE utilizador_id = ?`,
      [utilizador.id],
    );
    if (!administrador || Number(administrador.ativo) !== 1) {
      registarTentativa(chave);
      throw erro403("Acesso restrito à administração da FS TRADING.", { codigo: "ACESSO_RESTRITO" });
    }
    const papelPlataforma = administrador.papel || "superadministrador";
    if (!PAPEIS_PLATAFORMA.includes(papelPlataforma)) {
      registarTentativa(chave);
      throw erro403("Perfil de plataforma inválido.", { codigo: "ACESSO_RESTRITO" });
    }
    if (Number(administrador.mfa_habilitado) === 1) {
      const codigo = String(req.body?.codigoMfa ?? "").trim();
      if (!codigo) {
        throw erro401("Introduza o código de autenticação multifactor.", { codigo: "MFA_NECESSARIO" });
      }
      const segredo = decifrarSegredo(administrador.mfa_segredo);
      let valido = verificarCodigoTotp(segredo, codigo);
      if (!valido) {
        // tentar código de recuperação
        const hash = crypto.createHash("sha256").update(codigo + (process.env.FARMGEST_MFA_KEY || "")).digest("hex");
        const rec = get(`SELECT id, usado_em FROM codigos_recuperacao_mfa WHERE utilizador_id = ? AND codigo_hash = ?`, [utilizador.id, hash]);
        if (rec && !rec.usado_em) {
          run(`UPDATE codigos_recuperacao_mfa SET usado_em = ? WHERE id = ?`, [new Date().toISOString(), rec.id]);
          valido = true;
        }
      }
      if (!valido) {
        registarTentativa(chave);
        throw erro401("Código de autenticação inválido.", { codigo: "MFA_INVALIDO" });
      }
    }
    tentativas.delete(chave);
    run(`UPDATE utilizadores SET ultimo_acesso_em = ? WHERE id = ?`, [new Date().toISOString(), utilizador.id]);
    const sessao = respostaSessao(utilizador, administrador.empresa_id, "plataforma", EXPIRACAO_ADMIN);
    if (sessao.papel !== papelPlataforma) {
      throw erro403("Perfil de plataforma inconsistente. Contacte o superadministrador.");
    }
    run(
      `INSERT INTO registos_auditoria (empresa_id, filial_id, utilizador_id, utilizador_nome, acao, entidade, ip)
       VALUES (?,?,?,?, 'login_plataforma', 'sessao', ?)`,
      [sessao.empresa.id, null, utilizador.id, utilizador.nome, req.ip ?? null],
    );
    return res.json(sessao);
  }

  tentativas.delete(chave);
  run(`UPDATE utilizadores SET ultimo_acesso_em = ? WHERE id = ?`, [new Date().toISOString(), utilizador.id]);
  const sessao = respostaSessao(utilizador, req.body?.empresaId ?? null, "farmacia");
  run(
    `INSERT INTO registos_auditoria (empresa_id, filial_id, utilizador_id, utilizador_nome, acao, entidade, ip)
     VALUES (?,?,?,?, 'login', 'sessao', ?)`,
    [sessao.empresa.id, sessao.filial_id, utilizador.id, utilizador.nome, req.ip ?? null],
  );
  res.json(sessao);
}));

router.get("/eu", autenticar, (req, res) => {
  res.json({
    utilizador: req.auth.utilizador,
    empresa: {
      id: req.auth.empresaId, nome: req.auth.empresaNome, tipo: req.auth.membro.empresa_tipo,
      moeda: req.auth.membro.moeda, fuso_horario: req.auth.membro.fuso_horario,
    },
    ambito: req.auth.ambito,
    papel: req.auth.papel,
    permissoes: req.auth.permissoes,
    filial_id: req.auth.filialId,
    filiais: req.auth.filiais,
  });
});

router.post("/trocar-empresa", autenticar, assegurar((req, res) => {
  if (req.auth.ambito === "plataforma") {
    throw erro403("A sessão de plataforma não pode mudar para uma farmácia.");
  }
  const empresaId = texto(req.body?.empresaId, "empresaId", { obrigatorio: true });
  const utilizador = get(`SELECT * FROM utilizadores WHERE id = ?`, [req.auth.utilizador.id]);
  const sessao = respostaSessao(utilizador, empresaId, "farmacia");
  res.json(sessao);
}));

/**
 * Aceitação de convite de membro FS TRADING.
 *
 * Exige o token entregue ao convidado, o email do convite e a palavra-passe
 * da conta existente. Nenhum destes elementos sozinho concede acesso, e não
 * existe qualquer possibilidade de auto-adesão pela interface pública.
 */
router.post("/convites/aceitar", assegurar((req, res) => {
  const token = texto(req.body?.token, "token", { obrigatorio: true, max: 200 });
  const mail = email(req.body?.email, "email", { obrigatorio: true });
  const palavraPasse = String(req.body?.palavraPasse ?? "");
  if (!palavraPasse) throw erro400("Indique a palavra-passe da conta.");

  const resultado = aceitarConvite({ token, email: mail, palavraPasse });
  run(
    `INSERT INTO registos_auditoria
       (empresa_id, utilizador_id, utilizador_nome, acao, entidade, entidade_id, detalhes, ip)
     VALUES (?,?,?, 'convite_aceite', 'membro_plataforma', ?, ?, ?)`,
    [
      resultado.empresa.id, resultado.utilizador.id, resultado.utilizador.nome,
      resultado.utilizador.id, JSON.stringify({ papel: resultado.papel }), req.ip ?? null,
    ],
  );
  res.json({ dados: resultado });
}));

router.post("/alterar-palavra-passe", autenticar, assegurar((req, res) => {
  const atual = String(req.body?.palavraPasseAtual ?? "");
  const nova = String(req.body?.palavraPasseNova ?? "");
  const utilizador = get(`SELECT * FROM utilizadores WHERE id = ?`, [req.auth.utilizador.id]);
  if (!verificarPalavraPasse(atual, utilizador.password_hash)) throw erro400("Palavra-passe actual incorrecta.");
  exigirPolitica(nova);
  // Ao alterar a palavra-passe, revogar todas as sessões emitidas antes deste momento.
  // Isto invalida imediatamente qualquer sessão criada com a credencial antiga.
  const agora = new Date().toISOString();
  run(`UPDATE utilizadores SET password_hash = ?, sessoes_revogadas_em = ? WHERE id = ?`, [hashPalavraPasse(nova), agora, utilizador.id]);
  auditar(req, { acao: "alterar_palavra_passe", entidade: "utilizador", entidadeId: utilizador.id });
  res.json({ ok: true });
}));

/** Pede recuperacao de palavra-passe. Resposta identica para emails existentes e inexistentes. */
router.post("/recuperar", assegurar(async (req, res) => {
  const mail = email(req.body?.email, "email", { obrigatorio: true });
  const utilizador = get(`SELECT id FROM utilizadores WHERE email = ? AND ativo = 1`, [mail]);
  let tokenDesenvolvimento = null;
  if (utilizador) {
    const token = crypto.randomBytes(32).toString("hex");
    const expiraEm = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    run(
      `INSERT INTO pedidos_recuperacao (utilizador_id, token_hash, expira_em) VALUES (?,?,?)`,
      [utilizador.id, crypto.createHash("sha256").update(token).digest("hex"), expiraEm],
    );
    auditar({ auth: { empresaId: get(`SELECT empresa_id FROM membros_empresa WHERE utilizador_id = ? LIMIT 1`, [utilizador.id])?.empresa_id ?? utilizador.id, utilizador: { id: utilizador.id, nome: mail }, filialId: null, ip: req.ip } },
      { acao: "pedido_recuperacao", entidade: "utilizador", entidadeId: utilizador.id });
    const base = process.env.APP_BASE_URL || "";
    const ligacao = `${base}/redefinir-palavra-passe?token=${token}`;
    await enviarEmail({
      para: mail,
      assunto: "Recuperação de palavra-passe — LUGAFARMA",
      texto: `Para redefinir a sua palavra-passe, aceda a: ${ligacao}\n\nEste link expira em 1 hora.`,
      html: `<p>Para redefinir a sua palavra-passe, <a href="${ligacao}">clique aqui</a>.</p><p>Este link expira em 1 hora.</p>`,
    }).catch(() => null);
    if (process.env.NODE_ENV !== "production") tokenDesenvolvimento = token;
  }
  res.json({
    ok: true,
    mensagem: "Se o email existir, enviaremos as instrucoes de recuperacao.",
    token_desenvolvimento: tokenDesenvolvimento,
  });
}));

router.post("/redefinir", assegurar((req, res) => {
  const token = String(req.body?.token ?? "");
  const nova = String(req.body?.palavraPasse ?? "");
  exigirPolitica(nova);
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  const pedido = get(
    `SELECT * FROM pedidos_recuperacao WHERE token_hash = ? AND usado_em IS NULL AND expira_em > ?`,
    [hash, new Date().toISOString()],
  );
  if (!pedido) throw erro400("Pedido de recuperacao invalido ou expirado.");
  run(`UPDATE utilizadores SET password_hash = ? WHERE id = ?`, [hashPalavraPasse(nova), pedido.utilizador_id]);
  run(`UPDATE pedidos_recuperacao SET usado_em = ? WHERE id = ?`, [new Date().toISOString(), pedido.id]);
  res.json({ ok: true });
}));

export { PERFIS, contextoDeAcesso };
/**
 * Registo self-service de membro FS TRADING.
 * Cria utilizador inactivo + pedido pendente de confirmação de email.
 * Nunca atribui privilégios automaticamente; a função pretendida é apenas uma solicitação.
 */
router.post("/registo-fs", assegurar((req, res) => {
  const nome = texto(req.body?.nome, "nome", { obrigatorio: true, max: 120 });
  const mail = email(req.body?.email, "email", { obrigatorio: true });
  const palavraPasse = req.body?.palavraPasse;
  const confirmacao = req.body?.confirmacaoPalavraPasse;
  exigirPolitica(palavraPasse);
  if (palavraPasse !== confirmacao) throw erro400("A confirmação da palavra-passe não coincide.");
  const telefone = texto(req.body?.telefone, "telefone", { max: 40 });
  const funcao = texto(req.body?.funcaoPretendida, "funcaoPretendida", { max: 80 });
  const justificacao = texto(req.body?.justificacao, "justificacao", { max: 1000 });

  const resultado = criarPedidoRegistoFs({
    nome, email: mail, palavraPasse, telefone, funcaoPretendida: funcao, justificacao,
  });
  auditar(req, { acao: "registo_fs.criar", entidade: "pedido_registo_fs", entidadeId: resultado.pedido.id });
  res.status(201).json({ dados: resultado });
}));

router.post("/confirmar-email-fs", assegurar((req, res) => {
  const token = texto(req.body?.token, "token", { obrigatorio: true, max: 200 });
  const resultado = confirmarEmailFs({ token });
  res.json({ dados: resultado });
}));

/** Confirmacao de email para farmacias (registo self-service). */
router.post("/confirmar-email", assegurar((req, res) => {
  const token = texto(req.body?.token, "token", { obrigatorio: true, max: 200 });
  const tokenHash = hashTokenConfirmacao(token);
  const utilizador = get(
    `SELECT id, nome, email, token_expira_em FROM utilizadores WHERE token_confirmacao_hash = ? AND email_confirmado = 0`,
    [tokenHash],
  );
  if (!utilizador) throw erro400("Código de confirmação inválido ou já utilizado.");
  if (utilizador.token_expira_em && new Date(utilizador.token_expira_em) < new Date()) {
    throw erro400("O código de confirmação expirou. Peça um novo.");
  }
  const agora = new Date().toISOString();
  run(
    `UPDATE utilizadores SET email_confirmado = 1, ativo = 1, token_confirmacao_hash = NULL, token_expira_em = NULL WHERE id = ?`,
    [utilizador.id],
  );
  // Activar membro.
  run(`UPDATE membros_empresa SET ativo = 1 WHERE utilizador_id = ?`, [utilizador.id]);
  enviarEmail({
    para: utilizador.email,
    assunto: "Email confirmado — LUGAFARMA",
    texto: `Olá ${utilizador.nome},\n\nO seu email foi confirmado. A sua conta está agora activa. Pode iniciar sessão no LUGAFARMA.`,
  }).catch(() => {});
  res.json({ dados: { id: utilizador.id, email: utilizador.email, estado: "email_confirmado" } });
}));

/** Reenvio de confirmacao de email para farmacias. */
router.post("/reenviar-confirmacao", assegurar((req, res) => {
  const mail = email(req.body?.email, "email", { obrigatorio: true });
  const utilizador = get(
    `SELECT id, nome, email, token_expira_em, tentativas_reenvio, ultimo_reenvio_em FROM utilizadores WHERE email = ? AND email_confirmado = 0`,
    [mail],
  );
  if (!utilizador) throw erro404("Não existe conta pendente de confirmação para este email.");

  const agora = Date.now();
  if (utilizador.ultimo_reenvio_em) {
    const ultimo = new Date(utilizador.ultimo_reenvio_em).getTime();
    if (agora - ultimo < REENVIO_MIN_INTERVALO_MS) {
      throw erro400("Aguarde antes de reenviar o código.");
    }
  }
  if (Number(utilizador.tentativas_reenvio ?? 0) >= REENVIO_MAX_TENTATIVAS) {
    throw erro400("Número máximo de reenvios atingido. Contacte o suporte.");
  }

  const token = gerarTokenConfirmacao();
  const tokenHash = hashTokenConfirmacao(token);
  const expiraEm = new Date(Date.now() + TOKEN_EXPIRA_MS).toISOString();
  const agoraIso = new Date().toISOString();
  run(
    `UPDATE utilizadores SET token_confirmacao_hash = ?, token_expira_em = ?, tentativas_reenvio = tentativas_reenvio + 1, ultimo_reenvio_em = ? WHERE id = ?`,
    [tokenHash, expiraEm, agoraIso, utilizador.id],
  );

  enviarEmail({
    para: mail,
    assunto: "Confirme o seu email — LUGAFARMA",
    texto: `O seu novo código de confirmação: ${token}\n\nExpira em 24 horas.`,
  }).catch(() => {});

  const devolveToken = process.env.NODE_ENV !== "production";
  res.json({ id: utilizador.id, email: mail, ...(devolveToken ? { token_confirmacao: token } : {}) });
}));

router.post("/reenviar-confirmacao-fs", assegurar((req, res) => {
  const mail = email(req.body?.email, "email", { obrigatorio: true });
  const resultado = reenviarConfirmacaoFs({ email: mail });
  res.json({ dados: resultado });
}));

/** MFA — estado actual. */
router.get("/mfa/estado", autenticar, assegurar((req, res) => {
  const admin = get(`SELECT mfa_habilitado, mfa_pendente FROM administradores_plataforma WHERE utilizador_id = ?`, [req.auth.utilizador.id]);
  res.json({ dados: { habilitado: Number(admin?.mfa_habilitado ?? 0) === 1, pendente: !!admin?.mfa_pendente } });
}));

/** MFA — iniciar configuração (gera segredo cifrado pendente e QR). */
router.post("/mfa/iniciar", autenticar, assegurar(async (req, res) => {
  const utilizador = get(`SELECT id, email, nome FROM utilizadores WHERE id = ?`, [req.auth.utilizador.id]);
  const segredo = gerarSegredoTotp();
  const cifrado = cifrarSegredo(segredo);
  run(`UPDATE administradores_plataforma SET mfa_pendente = ?, actualizado_em = ? WHERE utilizador_id = ?`, [cifrado, new Date().toISOString(), utilizador.id]);
  const otpauth = urlOtpAuth({ segredo, email: utilizador.email });
  const qr = await QRCode.toDataURL(otpauth);
  res.json({ dados: { otpauth, qr, segredo } });
}));

/** MFA — confirmar primeiro código e activar. */
router.post("/mfa/confirmar", autenticar, assegurar((req, res) => {
  const codigo = String(req.body?.codigo ?? "").trim();
  const admin = get(`SELECT mfa_pendente FROM administradores_plataforma WHERE utilizador_id = ?`, [req.auth.utilizador.id]);
  if (!admin?.mfa_pendente) throw erro400("Não existe configuração MFA pendente.");
  const segredo = decifrarSegredo(admin.mfa_pendente);
  if (!segredo || !verificarCodigoTotp(segredo, codigo)) throw erro400("Código inválido.");
  const cifrado = cifrarSegredo(segredo);
  const agora = new Date().toISOString();
  run(`UPDATE administradores_plataforma SET mfa_segredo = ?, mfa_habilitado = 1, mfa_pendente = NULL, actualizado_em = ? WHERE utilizador_id = ?`, [cifrado, agora, req.auth.utilizador.id]);
  // gerar códigos de recuperação (apresentados uma única vez)
  const codigos = [];
  const stmt = (sql) => run(sql);
  // limpar antigos
  run(`DELETE FROM codigos_recuperacao_mfa WHERE utilizador_id = ?`, [req.auth.utilizador.id]);
  for (let i = 0; i < 10; i += 1) {
    const codigoRec = crypto.randomBytes(5).toString("hex").toUpperCase().match(/.{1,4}/g).join("-");
    codigos.push(codigoRec);
    const hash = crypto.createHash("sha256").update(codigoRec + (process.env.FARMGEST_MFA_KEY || "")).digest("hex");
    run(`INSERT INTO codigos_recuperacao_mfa (id, utilizador_id, codigo_hash, criado_em) VALUES (?,?,?,?)`, [crypto.randomUUID().replace(/-/g, ""), req.auth.utilizador.id, hash, agora]);
  }
  res.json({ dados: { habilitado: true, codigosRecuperacao: codigos } });
}));

/** MFA — desactivar (exige palavra-passe + código). */
router.post("/mfa/desactivar", autenticar, assegurar((req, res) => {
  const palavraPasse = String(req.body?.palavraPasse ?? "");
  const codigo = String(req.body?.codigo ?? "").trim();
  const utilizador = get(`SELECT * FROM utilizadores WHERE id = ?`, [req.auth.utilizador.id]);
  if (!verificarPalavraPasse(palavraPasse, utilizador.password_hash)) throw erro400("Palavra-passe incorrecta.");
  const admin = get(`SELECT mfa_segredo, mfa_habilitado FROM administradores_plataforma WHERE utilizador_id = ?`, [req.auth.utilizador.id]);
  if (Number(admin?.mfa_habilitado) !== 1) throw erro400("MFA não está activa.");
  const segredo = decifrarSegredo(admin.mfa_segredo);
  if (!verificarCodigoTotp(segredo, codigo)) {
    // tentar código de recuperação
    const hash = crypto.createHash("sha256").update(codigo + (process.env.FARMGEST_MFA_KEY || "")).digest("hex");
    const rec = get(`SELECT id, usado_em FROM codigos_recuperacao_mfa WHERE utilizador_id = ? AND codigo_hash = ?`, [req.auth.utilizador.id, hash]);
    if (!rec || rec.usado_em) throw erro400("Código inválido.");
    run(`UPDATE codigos_recuperacao_mfa SET usado_em = ? WHERE id = ?`, [new Date().toISOString(), rec.id]);
  }
  run(`UPDATE administradores_plataforma SET mfa_segredo = NULL, mfa_habilitado = 0, mfa_pendente = NULL, actualizado_em = ? WHERE utilizador_id = ?`, [new Date().toISOString(), req.auth.utilizador.id]);
  run(`DELETE FROM codigos_recuperacao_mfa WHERE utilizador_id = ?`, [req.auth.utilizador.id]);
  res.json({ dados: { habilitado: false } });
}));

/** MFA — regenerar códigos de recuperação (exige código TOTP válido). */
router.post("/mfa/codigos-recuperacao", autenticar, assegurar((req, res) => {
  const codigo = String(req.body?.codigo ?? "").trim();
  const admin = get(`SELECT mfa_segredo, mfa_habilitado FROM administradores_plataforma WHERE utilizador_id = ?`, [req.auth.utilizador.id]);
  if (Number(admin?.mfa_habilitado) !== 1) throw erro400("MFA não está activa.");
  const segredo = decifrarSegredo(admin.mfa_segredo);
  if (!verificarCodigoTotp(segredo, codigo)) throw erro400("Código inválido.");
  run(`DELETE FROM codigos_recuperacao_mfa WHERE utilizador_id = ?`, [req.auth.utilizador.id]);
  const agora = new Date().toISOString();
  const codigos = [];
  for (let i = 0; i < 10; i += 1) {
    const codigoRec = crypto.randomBytes(5).toString("hex").toUpperCase().match(/.{1,4}/g).join("-");
    codigos.push(codigoRec);
    const hash = crypto.createHash("sha256").update(codigoRec + (process.env.FARMGEST_MFA_KEY || "")).digest("hex");
    run(`INSERT INTO codigos_recuperacao_mfa (id, utilizador_id, codigo_hash, criado_em) VALUES (?,?,?,?)`, [crypto.randomUUID().replace(/-/g, ""), req.auth.utilizador.id, hash, agora]);
  }
  res.json({ dados: { codigosRecuperacao: codigos } });
}));


/** Estado do bootstrap do primeiro Superadministrador FS TRADING. */
function bootstrapConcluido() {
  const cfg = get(`SELECT valor FROM configuracoes_plataforma WHERE chave = 'fs_bootstrap_concluido'`);
  return cfg?.valor === "1";
}

function superadminActivoExiste() {
  return Boolean(get(`SELECT 1 AS x FROM administradores_plataforma WHERE papel = 'superadministrador' AND ativo = 1 LIMIT 1`));
}

function bootstrapDisponivel() {
  if (!process.env.FS_ADMIN_BOOTSTRAP_TOKEN) return { disponivel: false, motivo: "token_nao_configurado" };
  if (bootstrapConcluido()) return { disponivel: false, motivo: "bootstrap_concluido" };
  if (superadminActivoExiste()) return { disponivel: false, motivo: "superadmin_existente" };
  return { disponivel: true, motivo: null };
}

router.get("/fs-bootstrap/estado", assegurar((_req, res) => {
  res.json(bootstrapDisponivel());
}));

router.post("/fs-bootstrap", assegurar((req, res) => {
  const chave = `bootstrap|${req.ip}`;
  verificarBloqueio(chave);
  const estado = bootstrapDisponivel();
  if (!estado.disponivel) {
    registarTentativa(chave);
    throw erro403("O registo inicial não está disponível.", { codigo: "BOOTSTRAP_INDISPONIVEL", motivo: estado.motivo });
  }

  const tokenEnv = process.env.FS_ADMIN_BOOTSTRAP_TOKEN;
  const codigo = String(req.body?.codigoActivacao ?? "").trim();
  if (!codigo) throw erro400("Indique o código de activação.");
  const hashEnv = crypto.createHash("sha256").update(tokenEnv).digest();
  const hashCode = crypto.createHash("sha256").update(codigo).digest();
  if (!crypto.timingSafeEqual(hashEnv, hashCode)) {
    registarTentativa(chave);
    throw erro401("Código de activação inválido.", { codigo: "CODIGO_INVALIDO" });
  }

  const nome = texto(req.body?.nome, "nome", { obrigatorio: true, max: 120 });
  const mail = email(req.body?.email, "email", { obrigatorio: true });
  if (mail !== "fstrading362@gmail.com") {
    registarTentativa(chave);
    throw erro403("Email não autorizado para o primeiro Superadministrador.", { codigo: "EMAIL_NAO_AUTORIZADO" });
  }
  const palavraPasse = String(req.body?.palavraPasse ?? "");
  const confirmar = String(req.body?.confirmarPalavraPasse ?? "");
  exigirPolitica(palavraPasse);
  if (palavraPasse !== confirmar) throw erro400("As palavras-passe não coincidem.");

  const empresa = get(`SELECT id, nome FROM empresas WHERE tipo = 'plataforma' AND ativo = 1 LIMIT 1`);
  if (!empresa) throw erro404("Organização da plataforma não encontrada.");

  transacao(() => {
    // revalidar dentro da transacção
    if (bootstrapConcluido() || superadminActivoExiste()) {
      throw erro409("O bootstrap já foi concluído.", { codigo: "BOOTSTRAP_CONCLUIDO" });
    }

    let utilizador = get(`SELECT * FROM utilizadores WHERE email = ?`, [mail]);
    if (utilizador) {
      // nao substituir palavra-passe sem autorizacao: exigir correspondencia
      if (!verificarPalavraPasse(palavraPasse, utilizador.password_hash)) {
        throw erro403("A conta existente não corresponde à palavra-passe indicada.", { codigo: "IDENTIDADE_INVALIDA" });
      }
    } else {
      const utilizadorId = novoId();
      run(`INSERT INTO utilizadores (id, nome, email, password_hash, ativo, email_confirmado) VALUES (?,?,?,?,1,1)`, [
        utilizadorId, nome, mail, hashPalavraPasse(palavraPasse),
      ]);
      utilizador = get(`SELECT * FROM utilizadores WHERE id = ?`, [utilizadorId]);
    }

    const agora = agoraISO();
    // garantir activo
    run(`UPDATE utilizadores SET ativo = 1, nome = COALESCE(nome, ?) WHERE id = ?`, [nome, utilizador.id]);

    // membro da plataforma
    const membroExistente = get(`SELECT id FROM membros_empresa WHERE empresa_id = ? AND utilizador_id = ?`, [empresa.id, utilizador.id]);
    if (membroExistente) {
      run(`UPDATE membros_empresa SET papel = 'superadministrador', ativo = 1, origem = COALESCE(origem, 'bootstrap') WHERE id = ?`, [membroExistente.id]);
    } else {
      run(`INSERT INTO membros_empresa (id, empresa_id, utilizador_id, papel, ativo, data_entrada, origem) VALUES (?,?,?,?,1,?,'bootstrap')`, [novoId(), empresa.id, utilizador.id, agora]);
    }

    // administrador de plataforma
    const adminExistente = get(`SELECT utilizador_id FROM administradores_plataforma WHERE utilizador_id = ?`, [utilizador.id]);
    if (adminExistente) {
      run(`UPDATE administradores_plataforma SET empresa_id = ?, papel = 'superadministrador', ativo = 1, actualizado_em = ? WHERE utilizador_id = ?`, [empresa.id, agora, utilizador.id]);
    } else {
      run(`INSERT INTO administradores_plataforma (utilizador_id, empresa_id, papel, ativo, criado_em, actualizado_em, mfa_habilitado) VALUES (?,?,?,?,?,?,0)`, [utilizador.id, empresa.id, "superadministrador", 1, agora, agora]);
    }

    // marcar bootstrap concluido
    const cfgExistente = get(`SELECT chave FROM configuracoes_plataforma WHERE chave = 'fs_bootstrap_concluido'`);
    if (cfgExistente) {
      run(`UPDATE configuracoes_plataforma SET valor = '1', actualizado_em = ?, actualizado_por = ? WHERE chave = 'fs_bootstrap_concluido'`, [agora, utilizador.id]);
    } else {
      run(`INSERT INTO configuracoes_plataforma (chave, valor, actualizado_em, actualizado_por) VALUES ('fs_bootstrap_concluido', '1', ?, ?)`, [agora, utilizador.id]);
    }

    run(`INSERT INTO registos_auditoria (empresa_id, utilizador_id, utilizador_nome, acao, entidade, entidade_id, detalhes) VALUES (?,?,?,?, 'bootstrap', 'superadministrador', ?)`, [empresa.id, utilizador.id, nome, utilizador.id, JSON.stringify({ evento: "primeiro_acesso", email: mail })]);
  });

  tentativas.delete(chave);
  res.status(201).json({ ok: true, mensagem: "Conta de Superadministrador criada. Configure a MFA antes de aceder ao painel." });
}));


export default router;
