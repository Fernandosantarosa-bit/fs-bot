import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import {
  actualizarFilialActiva, guardarSessao, lerSessao, limparSessao, pedir, pode, type Sessao,
} from "./api";

interface ContextoAuth {
  sessao: Sessao | null;
  entrar: (
    email: string,
    palavraPasse: string,
    ambito?: "farmacia" | "plataforma",
    codigoMfa?: string,
    manterSessao?: boolean,
  ) => Promise<Sessao>;
  registar: (dados: {
    empresaNome: string; nome: string; email: string; palavraPasse: string; nif?: string; telefone?: string;
  }) => Promise<Sessao>;
  sair: () => void;
  mudarFilial: (filialId: string) => void;
  temPermissao: (permissao: string) => boolean;
  actualizarSessao: (sessao: Sessao) => void;
}

const Contexto = createContext<ContextoAuth | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [sessao, setSessao] = useState<Sessao | null>(() => lerSessao());

  const entrar = useCallback(async (
    email: string,
    palavraPasse: string,
    ambito: "farmacia" | "plataforma" = "farmacia",
    codigoMfa?: string,
    manterSessao = true,
  ) => {
    const resposta = await pedir<Sessao>("/auth/login", {
      metodo: "POST",
      corpo: { email, palavraPasse, ambito, ...(codigoMfa ? { codigoMfa } : {}) },
    });
    guardarSessao(resposta, manterSessao);
    setSessao(resposta);
    return resposta;
  }, []);

  const registar = useCallback(async (dados: {
    empresaNome: string; nome: string; email: string; palavraPasse: string; nif?: string; telefone?: string;
  }) => {
    const resposta = await pedir<any>("/auth/registo", { metodo: "POST", corpo: dados });
    // Se a conta requer confirmacao de email, nao ha sessao.
    if (resposta?.pendente_confirmacao) {
      return { pendente_confirmacao: true, email: resposta.email, token_confirmacao: resposta.token_confirmacao, mensagem: resposta.mensagem } as any;
    }
    guardarSessao(resposta as Sessao);
    setSessao(resposta as Sessao);
    return resposta as Sessao;
  }, []);

  const sair = useCallback(() => {
    limparSessao();
    setSessao(null);
  }, []);

  const mudarFilial = useCallback((filialId: string) => {
    actualizarFilialActiva(filialId);
    setSessao((actual) => (actual ? { ...actual, filial_id: filialId } : actual));
  }, []);

  const actualizarSessao = useCallback((nova: Sessao) => {
    guardarSessao(nova);
    setSessao(nova);
  }, []);

  const valor = useMemo<ContextoAuth>(() => ({
    sessao,
    entrar,
    registar,
    sair,
    mudarFilial,
    temPermissao: (permissao: string) => pode(sessao, permissao),
    actualizarSessao,
  }), [sessao, entrar, registar, sair, mudarFilial, actualizarSessao]);

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useAuth() {
  const contexto = useContext(Contexto);
  if (!contexto) throw new Error("useAuth deve ser usado dentro do AuthProvider");
  return contexto;
}
