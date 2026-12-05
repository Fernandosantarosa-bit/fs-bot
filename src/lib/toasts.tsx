import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "../components/ui";

type Tom = "sucesso" | "erro" | "aviso" | "info";

interface Aviso {
  id: number;
  mensagem: string;
  tom: Tom;
}

interface ContextoAvisos {
  mostrar: (mensagem: string, tom?: Tom) => void;
  sucesso: (mensagem: string) => void;
  erro: (mensagem: string) => void;
}

const AvisosCtx = createContext<ContextoAvisos | null>(null);

const ICONES = { sucesso: CheckCircle2, erro: AlertTriangle, aviso: AlertTriangle, info: Info };
const TONS: Record<Tom, string> = {
  sucesso: "border-mint-500/30 bg-mint-50 text-mint-600 dark:bg-mint-500/10",
  erro: "border-alert-500/30 bg-alert-50 text-alert-600 dark:bg-alert-500/10",
  aviso: "border-amberx-500/30 bg-amberx-50 text-amberx-600 dark:bg-amberx-500/10",
  info: "border-sky-500/30 bg-app text-sky-500 dark:bg-app0/10",
};

export function ProvedorAvisos({ children }: { children: ReactNode }) {
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const proximoId = useRef(1);

  const remover = useCallback((id: number) => {
    setAvisos((actuais) => actuais.filter((aviso) => aviso.id !== id));
  }, []);

  const mostrar = useCallback(
    (mensagem: string, tom: Tom = "info") => {
      const id = proximoId.current++;
      setAvisos((actuais) => [...actuais.slice(-3), { id, mensagem, tom }]);
      window.setTimeout(() => remover(id), 4800);
    },
    [remover],
  );

  const valor = useMemo<ContextoAvisos>(
    () => ({
      mostrar,
      sucesso: (mensagem: string) => mostrar(mensagem, "sucesso"),
      erro: (mensagem: string) => mostrar(mensagem, "erro"),
    }),
    [mostrar],
  );

  return (
    <AvisosCtx.Provider value={valor}>
      {children}
      <div
        className="pointer-events-none fixed inset-x-3 bottom-4 z-[80] flex flex-col items-end gap-2 sm:inset-x-auto sm:right-6"
        role="status"
        aria-live="polite"
      >
        {avisos.map((aviso) => {
          const Icone = ICONES[aviso.tom];
          return (
            <div
              key={aviso.id}
              className={cn(
                "pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm shadow-card animate-deslizar",
                TONS[aviso.tom],
              )}
            >
              <Icone className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="flex-1 leading-snug">{aviso.mensagem}</p>
              <button
                type="button"
                onClick={() => remover(aviso.id)}
                className="rounded p-0.5 opacity-60 transition hover:opacity-100"
                aria-label="Fechar aviso"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </AvisosCtx.Provider>
  );
}

export function useAvisos(): ContextoAvisos {
  const contexto = useContext(AvisosCtx);
  if (!contexto) throw new Error("useAvisos tem de ser usado dentro de ProvedorAvisos.");
  return contexto;
}
