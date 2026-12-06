import { type ReactNode, useState } from "react";
import { Link } from "react-router-dom";
import {
  ChevronDown, type LucideIcon, RefreshCw, TrendingDown, TrendingUp,
} from "lucide-react";
import { hojeAo } from "../lib/format";
import { cn } from "./ui";

/* ------------------------------------------------------------------ */
/* Primitivos exclusivos dos dois painéis executivos (tema escuro).    */
/* Não são usados por qualquer outro módulo da aplicação.              */
/* ------------------------------------------------------------------ */

export type TomIndicador = "verde" | "azul" | "ambar" | "vermelho" | "neutro";

const TONS: Record<TomIndicador, { icone: string; brilho: string; barra: string }> = {
  verde: { icone: "text-emerald-300", brilho: "bg-emerald-400/12", barra: "from-emerald-400 to-emerald-300" },
  azul: { icone: "text-sky-300", brilho: "bg-sky-400/12", barra: "from-sky-400 to-sky-300" },
  ambar: { icone: "text-amber-300", brilho: "bg-amber-400/12", barra: "from-amber-400 to-amber-300" },
  vermelho: { icone: "text-rose-300", brilho: "bg-rose-400/12", barra: "from-rose-400 to-rose-300" },
  neutro: { icone: "text-slate-200", brilho: "bg-white/[.06]", barra: "from-slate-300 to-slate-200" },
};

export function SuperficiePainel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("painel-escuro relative isolate w-full overflow-hidden animate-surgir", className)}>
      <div className="relative space-y-4">{children}</div>
    </div>
  );
}

/* ------------------------------- CABEÇALHO ------------------------------- */

export function CabecalhoPainel({
  sobretitulo, titulo, descricao, selos, accoes, filtro, aoActualizar, actualizadoEm, carregando,
}: {
  sobretitulo: string;
  titulo: string;
  descricao?: ReactNode;
  selos?: ReactNode;
  accoes?: ReactNode;
  filtro?: ReactNode;
  aoActualizar?: () => void;
  actualizadoEm?: string | null;
  carregando?: boolean;
}) {
  return (
    <header className="cartao-premium overflow-hidden px-4 py-4 sm:px-5 sm:py-5">
      <div className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-emerald-400/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 left-1/3 h-44 w-44 rounded-full bg-sky-500/12 blur-3xl" />
      <div className="relative flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-emerald-300/90">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_12px_2px_rgba(16,185,129,.55)]" />
            {sobretitulo}
          </p>
          <h1 className="mt-1.5 font-display text-[1.35rem] font-semibold leading-tight tracking-[-0.02em] text-white sm:text-2xl">
            {titulo}
          </h1>
          {descricao && <div className="mt-1.5 max-w-3xl text-[12px] leading-relaxed text-slate-300/85 sm:text-[13px]">{descricao}</div>}
          {selos && <div className="mt-3 flex flex-wrap items-center gap-1.5">{selos}</div>}
        </div>
        <div className="flex w-full shrink-0 flex-col items-stretch gap-2 lg:w-auto lg:items-end">
          {(accoes || aoActualizar) && (
            <div className="flex flex-wrap items-center gap-2 lg:justify-end">
              {accoes}
              {aoActualizar && (
                <button
                  type="button"
                  onClick={aoActualizar}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[.05] px-3 py-2 text-[11px] font-semibold text-slate-200 transition hover:border-emerald-400/40 hover:bg-white/[.09] hover:text-white"
                >
                  <RefreshCw className={cn("h-3.5 w-3.5", carregando && "animate-spin")} />
                  Actualizar
                </button>
              )}
            </div>
          )}
          {actualizadoEm && (
            <p className="text-[10.5px] text-slate-400 lg:text-right">
              Dados actualizados às <span className="font-semibold text-slate-200">{actualizadoEm}</span>
            </p>
          )}
          {filtro}
        </div>
      </div>
    </header>
  );
}

export function SeloPainel({ children, tom = "neutro" }: { children: ReactNode; tom?: TomIndicador }) {
  const tons: Record<TomIndicador, string> = {
    verde: "border-emerald-400/25 bg-emerald-400/10 text-emerald-300",
    azul: "border-sky-400/25 bg-sky-400/10 text-sky-300",
    ambar: "border-amber-400/25 bg-amber-400/10 text-amber-300",
    vermelho: "border-rose-400/25 bg-rose-400/10 text-rose-300",
    neutro: "border-white/10 bg-white/[.05] text-slate-300",
  };
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold", tons[tom])}>
      {children}
    </span>
  );
}

export function BotaoPainel({
  children, para, aoClicar, variante = "sutil", icone, className,
}: {
  children: ReactNode;
  para?: string;
  aoClicar?: () => void;
  variante?: "principal" | "sutil";
  icone?: ReactNode;
  className?: string;
}) {
  const classes = cn(
    "inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-[11.5px] font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60",
    variante === "principal"
      ? "bg-gradient-to-br from-emerald-400 to-emerald-500 text-emerald-950 shadow-[0_14px_30px_-14px_rgba(16,185,129,.8)] hover:from-emerald-300 hover:to-emerald-400"
      : "border border-white/10 bg-white/[.05] text-slate-200 hover:border-emerald-400/40 hover:bg-white/[.09] hover:text-white",
    className,
  );
  if (para) {
    return (
      <Link to={para} className={classes}>
        {icone}
        {children}
      </Link>
    );
  }
  return (
    <button type="button" onClick={aoClicar} className={classes}>
      {icone}
      {children}
    </button>
  );
}

/* ------------------------------- INDICADOR -------------------------------- */

export function CartaoIndicador({
  etiqueta, valor, detalhe, icone: Icone, tom = "verde", variacao, notaVariacao, para, titulo,
}: {
  etiqueta: string;
  valor: string;
  detalhe?: string;
  icone: LucideIcon;
  tom?: TomIndicador;
  variacao?: number | null;
  notaVariacao?: string;
  para?: string;
  titulo?: string;
}) {
  const t = TONS[tom];
  const conteudo = (
    <>
      <div className={cn("pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r opacity-70", t.barra)} />
      <div className="flex items-start justify-between gap-2">
        <p className="line-clamp-2 text-[10px] font-semibold uppercase leading-[1.35] tracking-[0.1em] text-slate-400">
          {etiqueta}
        </p>
        <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-white/10", t.brilho)}>
          <Icone className={cn("h-4 w-4", t.icone)} />
        </span>
      </div>
      <p className="mt-2 font-display text-[1.28rem] font-semibold leading-none tracking-[-0.01em] text-white" title={titulo ?? valor}>
        {valor}
      </p>
      <div className="mt-auto flex items-end justify-between gap-2 pt-2">
        <p className="min-w-0 flex-1 truncate text-[10.5px] text-slate-400" title={detalhe}>
          {detalhe ?? "\u00A0"}
        </p>
        {variacao != null && Number.isFinite(variacao) && (
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
              variacao >= 0 ? "bg-emerald-400/12 text-emerald-300" : "bg-rose-400/12 text-rose-300",
            )}
            title={notaVariacao}
          >
            {variacao >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
            {variacao >= 0 ? "+" : ""}{variacao.toFixed(1)}%
          </span>
        )}
      </div>
    </>
  );

  const classes = "cartao-premium group flex min-h-[118px] flex-col p-3.5 text-left";
  if (para) {
    return (
      <Link to={para} className={cn(classes, "focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/60")}>
        {conteudo}
      </Link>
    );
  }
  return <div className={classes}>{conteudo}</div>;
}

/* --------------------------------- GRUPO --------------------------------- */

export function GrupoPainel({
  titulo, descricao, icone: Icone, contagem, children, abertoInicial = true, tom = "verde",
}: {
  titulo: string;
  descricao?: string;
  icone: LucideIcon;
  contagem?: string | number;
  children: ReactNode;
  abertoInicial?: boolean;
  tom?: TomIndicador;
}) {
  const [aberto, setAberto] = useState(abertoInicial);
  const t = TONS[tom];
  return (
    <section className="entrada-painel">
      <button
        type="button"
        onClick={() => setAberto((valor) => !valor)}
        aria-expanded={aberto}
        className="group flex w-full items-center gap-3 rounded-2xl px-1 py-1.5 text-left transition hover:bg-white/[.03]"
      >
        <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/10", t.brilho)}>
          <Icone className={cn("h-4 w-4", t.icone)} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-display text-[13.5px] font-semibold text-white">{titulo}</span>
            {contagem != null && (
              <span className="rounded-full border border-white/10 bg-white/[.06] px-1.5 py-0.5 text-[10px] font-semibold text-slate-300">
                {contagem}
              </span>
            )}
          </span>
          {descricao && <span className="mt-0.5 block text-[11px] leading-snug text-slate-400">{descricao}</span>}
        </span>
        <ChevronDown
          className={cn("h-4 w-4 shrink-0 text-slate-400 transition-transform duration-300", aberto && "rotate-180")}
        />
      </button>
      <div className="grupo-painel-corpo" data-aberto={aberto}>
        <div>
          <div className="space-y-3 pb-1 pt-3">{children}</div>
        </div>
      </div>
    </section>
  );
}

/* --------------------------------- FILTRO -------------------------------- */

export type ChavePeriodo = "hoje" | "7" | "30" | "90" | "mes" | "ano" | "personalizado";

export const PERIODOS: { chave: ChavePeriodo; rotulo: string }[] = [
  { chave: "hoje", rotulo: "Hoje" },
  { chave: "7", rotulo: "7 dias" },
  { chave: "30", rotulo: "30 dias" },
  { chave: "90", rotulo: "90 dias" },
  { chave: "mes", rotulo: "Este mês" },
  { chave: "ano", rotulo: "Este ano" },
  { chave: "personalizado", rotulo: "Personalizado" },
];

function diaMenos(dias: number) {
  const data = new Date(`${hojeAo()}T12:00:00Z`);
  data.setUTCDate(data.getUTCDate() - dias);
  return data.toISOString().slice(0, 10);
}

export function resolverPeriodo(chave: ChavePeriodo, desde?: string, ate?: string) {
  const hoje = hojeAo();
  const intervalo = (quantidade: number) => ({ desde: diaMenos(quantidade - 1), ate: hoje });
  switch (chave) {
    case "hoje":
      return { ...intervalo(1), rotulo: "Hoje" };
    case "7":
      return { ...intervalo(7), rotulo: "Últimos 7 dias" };
    case "90":
      return { ...intervalo(90), rotulo: "Últimos 90 dias" };
    case "mes":
      return { desde: `${hoje.slice(0, 7)}-01`, ate: hoje, rotulo: "Este mês" };
    case "ano":
      return { desde: `${hoje.slice(0, 4)}-01-01`, ate: hoje, rotulo: "Este ano" };
    case "personalizado": {
      const inicio = desde || diaMenos(29);
      const fim = ate || hoje;
      return { desde: inicio <= fim ? inicio : fim, ate: inicio <= fim ? fim : inicio, rotulo: "Período personalizado" };
    }
    default:
      return { ...intervalo(30), rotulo: "Últimos 30 dias" };
  }
}

export function FiltroPeriodo({
  valor, desde, ate, aoMudar, aoMudarDatas, nota,
}: {
  valor: ChavePeriodo;
  desde?: string;
  ate?: string;
  aoMudar: (chave: ChavePeriodo) => void;
  aoMudarDatas: (desde: string, ate: string) => void;
  nota?: string;
}) {
  return (
    <div className="w-full lg:w-auto">
      <div className="flex flex-wrap items-center gap-1.5 lg:justify-end">
        {PERIODOS.map((periodo) => (
          <button
            key={periodo.chave}
            type="button"
            aria-pressed={valor === periodo.chave}
            onClick={() => aoMudar(periodo.chave)}
            className={cn(
              "rounded-lg border px-2.5 py-1.5 text-[10.5px] font-semibold transition",
              valor === periodo.chave
                ? "border-emerald-400/45 bg-emerald-400/15 text-emerald-200 shadow-[0_0_0_1px_rgba(16,185,129,.18)]"
                : "border-white/10 bg-white/[.04] text-slate-400 hover:border-emerald-400/30 hover:text-white",
            )}
          >
            {periodo.rotulo}
          </button>
        ))}
      </div>
      {valor === "personalizado" && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/[.04] px-2.5 py-2">
          <label className="flex items-center gap-1.5 text-[10.5px] text-slate-400">
            De
            <input
              type="date"
              value={desde ?? ""}
              max={ate}
              onChange={(evento) => aoMudarDatas(evento.target.value, ate ?? hojeAo())}
              className="rounded-md border border-white/10 bg-slate-900/70 px-2 py-1 text-[11px] text-slate-100 outline-none focus:border-emerald-400/60"
            />
          </label>
          <label className="flex items-center gap-1.5 text-[10.5px] text-slate-400">
            até
            <input
              type="date"
              value={ate ?? ""}
              min={desde}
              onChange={(evento) => aoMudarDatas(desde ?? diaMenos(29), evento.target.value)}
              className="rounded-md border border-white/10 bg-slate-900/70 px-2 py-1 text-[11px] text-slate-100 outline-none focus:border-emerald-400/60"
            />
          </label>
        </div>
      )}
      {nota && <p className="mt-1.5 text-[10.5px] text-slate-500 lg:text-right">{nota}</p>}
    </div>
  );
}

/* --------------------------------- LISTAS -------------------------------- */

export function ListaBarras({
  itens, vazio, tom = "verde",
}: {
  itens: { chave: string; etiqueta: string; detalhe?: string; valor: number; valorFormatado: string; para?: string }[];
  vazio?: ReactNode;
  tom?: TomIndicador;
}) {
  const maximo = Math.max(...itens.map((item) => item.valor), 1);
  const t = TONS[tom];
  if (itens.length === 0) return <>{vazio}</>;
  return (
    <ul className="space-y-2.5">
      {itens.map((item, indice) => {
        const conteudo = (
          <>
            <div className="flex min-w-0 items-baseline justify-between gap-2">
              <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-slate-100" title={item.etiqueta}>
                <span className="mr-1.5 text-[10px] font-semibold text-slate-500">{String(indice + 1).padStart(2, "0")}</span>
                {item.etiqueta}
              </span>
              <span className="shrink-0 text-[11.5px] font-semibold text-white">{item.valorFormatado}</span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[.07]">
              <span
                className={cn("barra-painel block h-full rounded-full bg-gradient-to-r", t.barra)}
                style={{ width: `${Math.max(4, (item.valor / maximo) * 100)}%`, animationDelay: `${indice * 60}ms` }}
              />
            </div>
            {item.detalhe && <p className="mt-1 truncate text-[10px] text-slate-500">{item.detalhe}</p>}
          </>
        );
        return (
          <li key={item.chave}>
            {item.para ? (
              <Link to={item.para} className="block rounded-lg px-1 py-1 transition hover:bg-white/[.04]">{conteudo}</Link>
            ) : (
              <div className="px-1 py-1">{conteudo}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function PainelVazio({ titulo, descricao, icone: Icone }: { titulo: string; descricao?: string; icone?: LucideIcon }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/10 bg-white/[.02] px-4 py-7 text-center">
      {Icone && <Icone className="h-5 w-5 text-slate-500" />}
      <p className="text-[12px] font-semibold text-slate-200">{titulo}</p>
      {descricao && <p className="max-w-sm text-[11px] leading-relaxed text-slate-500">{descricao}</p>}
    </div>
  );
}

export function MolduraCartao({
  titulo, descricao, acao, children, className,
}: {
  titulo?: string;
  descricao?: string;
  acao?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("cartao-premium flex min-w-0 flex-col p-4", className)}>
      {(titulo || acao) && (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            {titulo && <h2 className="font-display text-[13px] font-semibold leading-tight text-white">{titulo}</h2>}
            {descricao && <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{descricao}</p>}
          </div>
          {acao}
        </div>
      )}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
