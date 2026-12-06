export interface Filial {
  id: string;
  nome: string;
  codigo: string;
}

export interface Empresa {
  id: string;
  nome: string;
  tipo?: "farmacia" | "plataforma";
  moeda: string;
  fuso_horario: string;
  nif?: string | null;
  trial_inicio?: string | null;
  trial_fim?: string | null;
  trial_atribuido?: number;
}

export interface Sessao {
  token: string;
  ambito: "farmacia" | "plataforma";
  utilizador: { id: string; nome: string; email: string; avatar_url?: string | null };
  empresa: Empresa;
  papel: string;
  permissoes: string[];
  filial_id: string | null;
  filiais: Filial[];
}

export class ErroApi extends Error {
  status: number;
  detalhes?: { codigo?: string; [chave: string]: unknown };

  constructor(status: number, mensagem: string, detalhes?: Record<string, unknown>) {
    super(mensagem);
    this.status = status;
    this.detalhes = detalhes;
  }
}

const CHAVE_SESSAO = "farmgest.sessao";

export function lerSessao(): Sessao | null {
  try {
    const bruto = localStorage.getItem(CHAVE_SESSAO) ?? sessionStorage.getItem(CHAVE_SESSAO);
    return bruto ? (JSON.parse(bruto) as Sessao) : null;
  } catch {
    return null;
  }
}

export function guardarSessao(sessao: Sessao, persistente = true) {
  if (persistente) {
    localStorage.setItem(CHAVE_SESSAO, JSON.stringify(sessao));
    sessionStorage.removeItem(CHAVE_SESSAO);
  } else {
    sessionStorage.setItem(CHAVE_SESSAO, JSON.stringify(sessao));
    localStorage.removeItem(CHAVE_SESSAO);
  }
}

export function limparSessao() {
  localStorage.removeItem(CHAVE_SESSAO);
  sessionStorage.removeItem(CHAVE_SESSAO);
}

export function actualizarFilialActiva(filialId: string) {
  const sessao = lerSessao();
  if (!sessao) return;
  const persistente = Boolean(localStorage.getItem(CHAVE_SESSAO));
  guardarSessao({ ...sessao, filial_id: filialId }, persistente);
}

interface OpcoesPedido {
  metodo?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  corpo?: unknown;
  filialId?: string | null;
  sinal?: AbortSignal;
}

export async function pedir<T>(caminho: string, opcoes: OpcoesPedido = {}): Promise<T> {
  const sessao = lerSessao();
  const filial = opcoes.filialId !== undefined ? opcoes.filialId : sessao?.filial_id;
  const baseApi = (import.meta.env.VITE_API_BASE_URL ?? "").toString().replace(/\/$/, "");
  let resposta: Response;
  try {
    resposta = await fetch(`${baseApi}/api${caminho}`, {
      method: opcoes.metodo ?? "GET",
      headers: {
        "Content-Type": "application/json",
        ...(sessao ? { Authorization: `Bearer ${sessao.token}` } : {}),
        ...(filial ? { "X-Filial-Id": filial } : {}),
      },
      body: opcoes.corpo === undefined ? undefined : JSON.stringify(opcoes.corpo),
      signal: opcoes.sinal,
    });
  } catch {
    throw new ErroApi(0, "Sem ligação ao servidor. Verifique a rede.");
  }

  if (resposta.status === 401 && sessao) {
    limparSessao();
    const areaAdministrativa = window.location.pathname.startsWith("/admin") || window.location.pathname.startsWith("/fs-admin");
    window.location.href = areaAdministrativa ? "/fs-admin/entrar" : "/entrar";
    throw new ErroApi(401, "Sessão expirada. Inicie sessão novamente.");
  }

  const texto = await resposta.text();
  let dados: any = null;
  if (texto) {
    try {
      dados = JSON.parse(texto);
    } catch {
      // Resposta não-JSON (ex.: falha de proxy/servidor). Evita mensagem genérica opaca.
      if (!resposta.ok) {
        throw new ErroApi(
          resposta.status,
          resposta.status >= 500
            ? "Erro interno do servidor. Tente novamente em instantes."
            : resposta.status === 405
              ? "Serviço de autenticação indisponível neste endereço. Contacte o suporte da FS TRADING."
              : "Falha de comunicação com o servidor. Verifique a ligação.",
        );
      }
      throw new ErroApi(resposta.status, "Resposta inesperada do servidor.");
    }
  }
  // Bloqueio por período experimental expirado ou assinatura vencida.
  if (resposta.status === 403 && dados?.erro === "ACESSO_BLOQUEADO") {
    if (!window.location.pathname.startsWith("/bloqueado")) {
      window.location.href = "/bloqueado";
    }
    throw new ErroApi(403, dados?.mensagem ?? "Acesso bloqueado.", dados?.detalhes);
  }

  if (!resposta.ok) {
    const mensagem = dados?.erro
      ?? (resposta.status === 405
        ? "Serviço de autenticação indisponível neste endereço. Contacte o suporte da FS TRADING."
        : resposta.status === 404
          ? "Serviço não encontrado. Verifique o endereço da aplicação."
          : resposta.status === 0
            ? "Sem ligação ao servidor. Verifique a rede."
            : "Não foi possível concluir a operação.");
    throw new ErroApi(resposta.status, mensagem, dados?.detalhes);
  }
  return dados as T;
}

export function pode(sessao: Sessao | null, permissao: string) {
  if (!sessao) return false;
  if (sessao.permissoes.includes("*") || sessao.permissoes.includes(permissao)) return true;
  // "plataforma:*" cobre todas as permissões da plataforma (incluindo fs_trading.*).
  if (sessao.permissoes.includes("plataforma:*")) return true;
  // Uma permissão de plataforma como "plataforma:seguranca" cobre todas as acções
  // desse módulo (ex.: "plataforma:seguranca"). Sem isto, o superadministrador
  // só via o dashboard e perdia acesso às restantes secções do portal.
  const modulo = permissao.includes(":") ? permissao.slice(0, permissao.indexOf(":")) : null;
  return Boolean(modulo && sessao.permissoes.includes(`${modulo}:*`));
}

export const novoOperacaoId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().replace(/-/g, "")
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
