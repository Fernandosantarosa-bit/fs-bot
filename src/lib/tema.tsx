import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type Tema = "claro" | "escuro" | "sistema";
type TemaAplicado = "claro" | "escuro";

const CHAVE = "farmgest-tema";

interface ContextoTema {
  tema: Tema;
  aplicado: TemaAplicado;
  definir: (tema: Tema) => void;
  alternar: () => void;
}

const TemaCtx = createContext<ContextoTema | null>(null);

const prefereEscuro = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;

const resolver = (tema: Tema): TemaAplicado =>
  tema === "sistema" ? (prefereEscuro() ? "escuro" : "claro") : tema;

function lerGuardado(): Tema {
  try {
    const valor = localStorage.getItem(CHAVE);
    if (valor === "claro" || valor === "escuro" || valor === "sistema") return valor;
  } catch {
    /* armazenamento indisponivel */
  }
  return "sistema";
}

export function ProvedorTema({ children }: { children: ReactNode }) {
  const [tema, setTema] = useState<Tema>(lerGuardado);
  const [aplicado, setAplicado] = useState<TemaAplicado>(() => resolver(lerGuardado()));

  useEffect(() => {
    const aplicadoAgora = resolver(tema);
    setAplicado(aplicadoAgora);
    document.documentElement.classList.toggle("dark", aplicadoAgora === "escuro");
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", aplicadoAgora === "escuro" ? "#030603" : "#071108");
    try {
      localStorage.setItem(CHAVE, tema);
    } catch {
      /* armazenamento indisponivel */
    }
  }, [tema]);

  useEffect(() => {
    if (tema !== "sistema") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const aoMudar = () => {
      const novo = resolver("sistema");
      setAplicado(novo);
      document.documentElement.classList.toggle("dark", novo === "escuro");
    };
    media.addEventListener("change", aoMudar);
    return () => media.removeEventListener("change", aoMudar);
  }, [tema]);

  const alternar = useCallback(() => {
    setTema((actual) => (resolver(actual) === "escuro" ? "claro" : "escuro"));
  }, []);

  const valor = useMemo<ContextoTema>(() => ({ tema, aplicado, definir: setTema, alternar }), [tema, aplicado, alternar]);

  return <TemaCtx.Provider value={valor}>{children}</TemaCtx.Provider>;
}

export function useTema(): ContextoTema {
  const contexto = useContext(TemaCtx);
  if (!contexto) throw new Error("useTema tem de ser usado dentro de ProvedorTema.");
  return contexto;
}
