import { useEffect, useRef, useId } from "react";
import { createPortal } from "react-dom";
import {
  forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode,
  type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from "react";
import clsx, { type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { AlertTriangle, CheckCircle2, Loader2, X } from "lucide-react";

export const cn = (...classes: ClassValue[]) => twMerge(clsx(classes));

/* -------------------------------- BOTAO -------------------------------- */

type Variante = "primario" | "secundario" | "fantasma" | "perigo" | "sucesso";

const VARIANTES: Record<Variante, string> = {
  primario:
    "bg-gradient-to-br from-navy-800 via-navy-700 to-sky-500 text-white shadow-[0_12px_28px_-16px_rgba(16,61,10,.9)] hover:from-navy-700 hover:to-sky-400 hover:shadow-[0_16px_34px_-16px_rgba(79,175,18,.65)]",
  secundario: "bg-surface text-content border border-line hover:bg-surface-2 hover:border-sky-300",
  fantasma: "text-muted hover:bg-surface-2 hover:text-content",
  perigo: "bg-alert-500 text-white hover:bg-alert-600",
  sucesso: "bg-mint-500 text-white hover:bg-mint-600",
};

interface PropsBotao extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: Variante;
  carregando?: boolean;
  icone?: ReactNode;
  bloco?: boolean;
}

export const Botao = forwardRef<HTMLButtonElement, PropsBotao>(function Botao(
  { variante = "primario", carregando, icone, bloco, className, children, ...resto }, ref,
) {
  return (
    <button
      ref={ref}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium",
        "transition-all duration-200 ease-suave active:scale-[.985]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
        "disabled:cursor-not-allowed disabled:bg-none disabled:bg-surface-3 disabled:text-muted disabled:opacity-100 disabled:shadow-none",
        VARIANTES[variante],
        bloco && "w-full",
        className,
      )}
      disabled={resto.disabled || carregando}
      {...resto}
    >
      {carregando ? <Loader2 className="h-4 w-4 animate-spin" /> : icone}
      {children}
    </button>
  );
});

/* -------------------------------- CAMPOS -------------------------------- */

interface PropsCampo extends InputHTMLAttributes<HTMLInputElement> {
  etiqueta?: string;
  ajuda?: string;
  erro?: string;
  valido?: boolean;
}

export const Campo = forwardRef<HTMLInputElement, PropsCampo>(function Campo(
  { etiqueta, ajuda, erro, valido, className, id, ...resto }, ref,
) {
  const gerado = useId();
  const identificador = id ?? (resto.name ? `campo-${resto.name}` : gerado);
  return (
    <div className="space-y-1.5">
      {etiqueta && (
        <label htmlFor={identificador} className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
          {etiqueta}
        </label>
      )}
      <div className="relative">
        <input
          ref={ref}
          id={identificador}
          aria-invalid={Boolean(erro)}
          className={cn(
            "w-full rounded-xl border bg-surface-2 px-3.5 py-2.5 text-sm text-content placeholder:text-faint",
            "transition-colors duration-200",
            "focus:border-sky-400 focus:bg-surface focus:outline-none focus:ring-4 focus:ring-sky-500/10",
            erro ? "border-alert-500 focus:border-alert-500 focus:ring-alert-500/10" : "border-line",
            valido && !erro && "border-mint-500/60",
            className,
          )}
          {...resto}
        />
        {valido && !erro && (
          <CheckCircle2 className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-mint-500" />
        )}
      </div>
      {ajuda && !erro && <p className="text-xs text-faint">{ajuda}</p>}
      {erro && <p className="text-xs font-medium text-alert-600 dark:text-alert-500">{erro}</p>}
    </div>
  );
});

interface PropsSeletor extends SelectHTMLAttributes<HTMLSelectElement> {
  etiqueta?: string;
  erro?: string;
  ajuda?: string;
  opcoes: { valor: string; etiqueta: string }[];
  vazio?: string;
}

export function Seletor({ etiqueta, erro, ajuda, opcoes, vazio, className, id, ...resto }: PropsSeletor) {
  const gerado = useId();
  const identificador = id ?? (resto.name ? `seletor-${resto.name}` : gerado);
  return (
    <div className="space-y-1.5">
      {etiqueta && (
        <label htmlFor={identificador} className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
          {etiqueta}
        </label>
      )}
      <select
        id={identificador}
        aria-invalid={Boolean(erro)}
        className={cn(
          "w-full rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-sm text-content",
          "transition-colors duration-200 focus:border-sky-400 focus:bg-surface focus:outline-none focus:ring-4 focus:ring-sky-500/10",
          erro && "border-alert-500",
          className,
        )}
        {...resto}
      >
        {vazio && <option value="">{vazio}</option>}
        {opcoes.map((opcao) => (
          <option key={opcao.valor} value={opcao.valor}>{opcao.etiqueta}</option>
        ))}
      </select>
      {ajuda && !erro && <p className="text-xs text-faint">{ajuda}</p>}
      {erro && <p className="text-xs font-medium text-alert-600 dark:text-alert-500">{erro}</p>}
    </div>
  );
}

interface PropsArea extends TextareaHTMLAttributes<HTMLTextAreaElement> { etiqueta?: string; erro?: string }

export function AreaTexto({ etiqueta, erro, className, ...resto }: PropsArea) {
  return (
    <div className="space-y-1.5">
      {etiqueta && (
        <span className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{etiqueta}</span>
      )}
      <textarea
        aria-invalid={Boolean(erro)}
        className={cn(
          "w-full rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-sm text-content",
          "transition-colors duration-200 focus:border-sky-400 focus:bg-surface focus:outline-none focus:ring-4 focus:ring-sky-500/10",
          erro && "border-alert-500",
          className,
        )}
        {...resto}
      />
      {erro && <p className="text-xs font-medium text-alert-600 dark:text-alert-500">{erro}</p>}
    </div>
  );
}

/* -------------------------------- CARTAO -------------------------------- */

export function Cartao({ titulo, descricao, acao, children, className }: {
  titulo?: string; descricao?: string; acao?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-2xl border border-line bg-surface shadow-card transition-shadow duration-300 hover:shadow-brilho",
        className,
      )}
    >
      {(titulo || acao) && (
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line/70 px-4 py-4 sm:px-5">
          <div className="min-w-0">
            {titulo && <h2 className="font-display text-sm font-semibold text-content">{titulo}</h2>}
            {descricao && <p className="mt-0.5 text-xs text-muted">{descricao}</p>}
          </div>
          {acao}
        </header>
      )}
      <div className="px-4 py-4 sm:px-5 sm:py-5">{children}</div>
    </section>
  );
}

/* --------------------------------- SELO --------------------------------- */

type Tom = "neutro" | "sucesso" | "aviso" | "erro" | "info";

const TONS: Record<Tom, string> = {
  neutro: "bg-surface-3 text-muted",
  sucesso: "bg-mint-50 text-mint-600 dark:bg-mint-500/15 dark:text-mint-300",
  aviso: "bg-amberx-50 text-amberx-600 dark:bg-amberx-500/15 dark:text-amberx-100",
  erro: "bg-alert-50 text-alert-600 dark:bg-alert-500/15 dark:text-alert-500",
  info: "bg-app text-sky-500 dark:bg-app0/15 dark:text-sky-300",
};

export function Selo({ tom = "neutro", children }: { tom?: Tom; children: ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", TONS[tom])}>
      {children}
    </span>
  );
}

/* -------------------------------- ALERTA -------------------------------- */

export function Alerta({ tom = "erro", children }: { tom?: "erro" | "sucesso" | "aviso" | "info"; children: ReactNode }) {
  const estilos = {
    erro: "border-alert-500/25 bg-alert-50 text-alert-600 dark:bg-alert-500/10",
    sucesso: "border-mint-500/25 bg-mint-50 text-mint-600 dark:bg-mint-500/10 dark:text-mint-300",
    aviso: "border-amberx-500/25 bg-amberx-50 text-amberx-600 dark:bg-amberx-500/10 dark:text-amberx-100",
    info: "border-sky-500/25 bg-app text-sky-500 dark:bg-app0/10 dark:text-sky-300",
  } as const;
  const Icone = tom === "sucesso" ? CheckCircle2 : AlertTriangle;
  return (
    <div className={cn("flex items-start gap-2 rounded-xl border px-3.5 py-3 text-sm", estilos[tom])} role="alert">
      <Icone className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="leading-relaxed">{children}</div>
    </div>
  );
}

/* ------------------------------- SKELETONS ------------------------------- */

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cn("skeleton block h-3 w-full", className)} />;
}

export function SkeletonTabela({ linhas = 6, colunas = 4 }: { linhas?: number; colunas?: number }) {
  return (
    <div className="space-y-2.5 py-1" aria-hidden>
      {Array.from({ length: linhas }).map((_, linha) => (
        <div key={linha} className="grid gap-3" style={{ gridTemplateColumns: `repeat(${colunas}, minmax(0,1fr))` }}>
          {Array.from({ length: colunas }).map((__, coluna) => (
            <Skeleton key={coluna} className={cn("h-3.5", coluna === 0 ? "w-4/5" : "w-3/5")} />
          ))}
        </div>
      ))}
    </div>
  );
}

/* --------------------------------- MODAL -------------------------------- */

/* Modais abertos em simultâneo: o bloqueio de scroll do body só termina no último. */
let modaisAbertos = 0;

const FOCAVEIS =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Modal({ aberto, titulo, descricao, onFechar, children, largura = "max-w-xl" }: {
  aberto: boolean; titulo: string; descricao?: string; onFechar: () => void; children: ReactNode; largura?: string;
}) {
  const painel = useRef<HTMLDivElement>(null);
  const focoAnterior = useRef<HTMLElement | null>(null);
  const onFecharRef = useRef(onFechar);
  onFecharRef.current = onFechar;

  useEffect(() => {
    if (!aberto) return;
    focoAnterior.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    modaisAbertos += 1;
    document.body.style.overflow = "hidden";

    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") {
        evento.stopPropagation();
        onFecharRef.current();
        return;
      }
      if (evento.key !== "Tab") return;
      const caixa = painel.current;
      if (!caixa) return;
      const focaveis = Array.from(caixa.querySelectorAll<HTMLElement>(FOCAVEIS)).filter(
        (elemento) => elemento.offsetParent !== null || elemento === document.activeElement,
      );
      if (focaveis.length === 0) return;
      const primeiro = focaveis[0];
      const ultimo = focaveis[focaveis.length - 1];
      if (evento.shiftKey && document.activeElement === primeiro) {
        evento.preventDefault();
        ultimo.focus();
      } else if (!evento.shiftKey && document.activeElement === ultimo) {
        evento.preventDefault();
        primeiro.focus();
      }
    };

    document.addEventListener("keydown", aoTeclar);
    const foco = window.setTimeout(() => painel.current?.focus({ preventScroll: true }), 0);

    return () => {
      document.removeEventListener("keydown", aoTeclar);
      window.clearTimeout(foco);
      modaisAbertos = Math.max(0, modaisAbertos - 1);
      if (modaisAbertos === 0) document.body.style.overflow = "";
      /* Repor o foco apenas no fecho (cleanup da execução com aberto=true). */
      focoAnterior.current?.focus?.({ preventScroll: true });
    };
  }, [aberto]);

  if (!aberto) return null;

  /* Portal para o body: evita que transform/overflow dos contentores de página
     (por exemplo a animação de entrada) alterem o posicionamento do modal. */
  return createPortal(
    <div className="fixed inset-0 z-[120] overflow-y-auto overscroll-contain bg-navy-950/60 backdrop-blur-sm animate-entrar">
      <div className="flex min-h-full items-end justify-center p-0 sm:items-center sm:p-4">
        <div
          ref={painel}
          role="dialog"
          aria-modal="true"
          aria-label={titulo}
          tabIndex={-1}
          className={cn(
            "flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl border border-line bg-surface shadow-pop outline-none animate-surgir sm:max-h-[calc(100vh-2rem)] sm:rounded-2xl",
            "supports-[height:100dvh]:max-h-[92dvh] supports-[height:100dvh]:sm:max-h-[calc(100dvh-2rem)]",
            largura,
          )}
        >
          <header className="flex shrink-0 items-start justify-between gap-4 border-b border-line bg-surface px-5 py-4">
            <div className="min-w-0">
              <h2 className="truncate font-display text-base font-semibold text-content">{titulo}</h2>
              {descricao && <p className="mt-0.5 text-xs text-muted">{descricao}</p>}
            </div>
            <button
              type="button"
              onClick={onFechar}
              className="shrink-0 rounded-md p-1.5 text-faint transition hover:bg-surface-2 hover:text-content"
              aria-label="Fechar"
            >
              <X className="h-4 w-4" />
            </button>
          </header>
          <div className="scroll-suave min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ------------------------------ ESTADOS ------------------------------ */

export function Carregando({ texto = "A carregar informação…" }: { texto?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted">
      <Loader2 className="h-4 w-4 animate-spin" /> {texto}
    </div>
  );
}

export function Vazio({ titulo, descricao, acao, icone }: {
  titulo: string; descricao?: string; acao?: ReactNode; icone?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-surface-2/50 px-6 py-12 text-center">
      {icone && (
        <span className="mb-1 flex h-11 w-11 items-center justify-center rounded-full bg-surface-3 text-faint">{icone}</span>
      )}
      <p className="font-display text-sm font-semibold text-content">{titulo}</p>
      {descricao && <p className="max-w-sm text-xs leading-relaxed text-muted">{descricao}</p>}
      {acao && <div className="mt-2">{acao}</div>}
    </div>
  );
}

/* --------------------------- CABECALHO E KPIS --------------------------- */

export function Pagina({ titulo, descricao, accoes, children }: {
  titulo: string; descricao?: string; accoes?: ReactNode; children: ReactNode;
}) {
  return (
    <div className="space-y-5 animate-surgir">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] text-content sm:text-[1.7rem]">{titulo}</h1>
          {descricao && <p className="mt-1 max-w-2xl text-sm text-muted">{descricao}</p>}
        </div>
        {accoes && <div className="flex flex-wrap items-center gap-2">{accoes}</div>}
      </div>
      {children}
    </div>
  );
}

export function Kpi({ etiqueta, valor, detalhe, icone, tom = "navy" }: {
  etiqueta: string; valor: string; detalhe?: string; icone?: ReactNode;
  tom?: "navy" | "mint" | "sky" | "amber";
}) {
  const tons = {
    navy: "from-navy-800 to-navy-600 text-white",
    mint: "from-mint-600 to-mint-400 text-white",
    sky: "from-sky-500 to-sky-400 text-white",
    amber: "from-amberx-600 to-amberx-500 text-white",
  } as const;
  return (
    <div className="group flex items-start gap-3 rounded-2xl border border-line bg-surface px-4 py-4 shadow-card transition-all duration-300 hover:-translate-y-0.5 hover:shadow-brilho">
      {icone && (
        <span className={cn("rounded-lg bg-gradient-to-br p-2 shadow-sm transition-transform duration-300 group-hover:scale-105", tons[tom])}>
          {icone}
        </span>
      )}
      <div className="min-w-0">
        <p className="text-[10px] font-semibold uppercase leading-tight tracking-[0.08em] text-muted sm:text-[11px] sm:truncate">{etiqueta}</p>
        <p className="mt-1 font-display text-lg font-semibold text-content">{valor}</p>
        {detalhe && <p className="mt-0.5 truncate text-xs text-faint">{detalhe}</p>}
      </div>
    </div>
  );
}

/* -------------------------------- TABELA -------------------------------- */

export function Tabela({ cabecalho, children, vazio }: { cabecalho: ReactNode; children: ReactNode; vazio?: boolean }) {
  return (
    <div className="scroll-suave -mx-4 overflow-x-auto sm:-mx-5">
      <table className="min-w-full text-left text-sm">
        <thead className="bg-surface-2/80 text-[11px] uppercase tracking-[0.06em] text-muted">{cabecalho}</thead>
        <tbody className="divide-y divide-line/70">{vazio ? null : children}</tbody>
      </table>
      {vazio && <p className="py-8 text-center text-sm text-faint">Sem registos para apresentar.</p>}
    </div>
  );
}

export const Th = ({ children, className }: { children?: ReactNode; className?: string }) => (
  <th className={cn("whitespace-nowrap px-4 py-2.5 font-semibold", className)}>{children}</th>
);

export const Td = ({ children, className }: { children?: ReactNode; className?: string }) => (
  <td className={cn("px-4 py-2.5 align-middle text-content/90", className)}>{children}</td>
);
