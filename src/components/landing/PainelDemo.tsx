import {
  Boxes, CalendarClock, ChevronRight, Cloud, LayoutDashboard, Pill, ReceiptText, Search,
  ShieldCheck, ShoppingCart, Sparkles, Truck, Users, Wallet,
} from "lucide-react";
import { Marca } from "../Logotipo";

/**
 * Representacao visual do ERP para a pagina de apresentacao.
 * Sem valores, series ou graficos de dados: e uma ilustracao de interface.
 */
export default function PainelDemo() {
  return (
    <div className="relative">
      <div className="pointer-events-none absolute -inset-10 -z-10 rounded-[42px] bg-[radial-gradient(60%_60%_at_70%_20%,rgba(47,127,196,.45),transparent_70%)] blur-2xl" />
      <div className="relative overflow-hidden rounded-[26px] border border-white/15 bg-navy-950/70 p-2 shadow-[0_40px_120px_-40px_rgba(3,10,20,.9)] backdrop-blur-xl">
        <div className="flex items-center justify-between rounded-t-[18px] bg-navy-900/70 px-3 py-2">
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-alert-500/70" />
            <span className="h-2 w-2 rounded-full bg-amberx-500/70" />
            <span className="h-2 w-2 rounded-full bg-mint-400/70" />
          </div>
          <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-[0.2em] text-sky-100/60">
            Ilustração de interface
          </span>
        </div>

        <div className="grid grid-cols-[auto_1fr] overflow-hidden rounded-b-[18px] bg-navy-950/80">
          <aside className="flex w-12 flex-col items-center gap-2 border-r border-white/5 bg-navy-900/40 py-3 sm:w-14">
            <span className="inline-flex rounded bg-white p-0.5"><Marca tamanho={22} /></span>
            <span className="mt-1 h-px w-6 bg-white/10" />
            {[LayoutDashboard, ShoppingCart, ReceiptText, Pill, Boxes, CalendarClock, Truck, Users, Wallet].map(
              (Icone, indice) => (
                <span
                  key={indice}
                  className={
                    "flex h-7 w-7 items-center justify-center rounded-lg " +
                    (indice === 0 ? "bg-sky-500/25 text-sky-200" : "text-sky-100/35")
                  }
                >
                  <Icone className="h-3.5 w-3.5" />
                </span>
              ),
            )}
          </aside>

          <div className="min-w-0 p-3 sm:p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-display text-[11px] font-semibold text-white sm:text-xs">
                  Painel de Controlo
                </p>
                <p className="text-[9px] text-sky-100/45">Farmácia · Luanda</p>
              </div>
              <span className="hidden items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2 py-1 text-[9px] text-sky-100/60 sm:flex">
                <Search className="h-2.5 w-2.5" /> Pesquisar
              </span>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              {[
                { rotulo: "Vendas do dia", icone: ReceiptText, cor: "text-mint-300" },
                { rotulo: "Stock baixo", icone: Boxes, cor: "text-amberx-500" },
                { rotulo: "A expirar", icone: CalendarClock, cor: "text-sky-300" },
              ].map((cartao) => (
                <div
                  key={cartao.rotulo}
                  className="rounded-lg border border-white/10 bg-gradient-to-br from-white/[0.07] to-white/[0.02] p-2"
                >
                  <cartao.icone className={"h-3 w-3 " + cartao.cor} />
                  <p className="mt-1.5 text-[8px] leading-tight text-sky-100/50">{cartao.rotulo}</p>
                  <div className="mt-1.5 h-1 w-10 rounded-full bg-white/15" />
                </div>
              ))}
            </div>

            <div className="mt-2 grid grid-cols-[1.6fr_1fr] gap-2">
              <div className="rounded-lg border border-white/10 bg-white/[0.03] p-2">
                <div className="flex items-center justify-between">
                  <span className="text-[8px] uppercase tracking-[0.16em] text-sky-100/40">Fluxo operacional</span>
                  <span className="h-1 w-6 rounded-full bg-sky-400/40" />
                </div>
                <div className="mt-2 space-y-1.5">
                  {["POS", "Stock", "Facturação"].map((etapa, indice) => (
                    <div key={etapa} className="flex items-center gap-1.5">
                      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-white/10 text-[7px] font-semibold text-sky-100/70">
                        {indice + 1}
                      </span>
                      <span className="text-[8px] text-sky-100/55">{etapa}</span>
                      <span className="ml-auto h-1 rounded-full bg-white/10" style={{ width: `${34 - indice * 6}px` }} />
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[7px] leading-relaxed text-sky-100/35">
                  Ilustração da interface, sem dados operacionais.
                </p>
              </div>
              <div className="rounded-lg border border-white/10 bg-white/[0.03] p-2">
                <span className="text-[8px] uppercase tracking-[0.16em] text-sky-100/40">Módulos</span>
                <div className="mt-1.5 space-y-1.5">
                  {["POS", "Lotes", "Compras", "IA"].map((modulo, indice) => (
                    <div key={modulo} className="flex items-center gap-1.5">
                      <span className="h-1.5 w-1.5 rounded-full bg-sky-400/60" />
                      <span className="text-[8px] text-sky-100/55">{modulo}</span>
                      <span
                        className="ml-auto h-1 rounded-full bg-white/10"
                        style={{ width: `${26 - indice * 4}px` }}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="absolute -left-3 top-24 hidden xl:animate-[flutuar_7s_ease-in-out_infinite] items-center gap-2 rounded-xl border border-white/15 bg-navy-900/85 px-3 py-2 shadow-xl backdrop-blur xl:flex">
        <ShieldCheck className="h-4 w-4 text-mint-300" />
        <div>
          <p className="text-[10px] font-semibold text-white">FEFO automático</p>
          <p className="text-[8px] text-sky-100/50">Lotes e validades</p>
        </div>
      </div>

      <div className="absolute -right-2 bottom-10 hidden xl:animate-[flutuar_9s_ease-in-out_infinite_1s] items-center gap-2 rounded-xl border border-white/15 bg-navy-900/85 px-3 py-2 shadow-xl backdrop-blur xl:flex">
        <Cloud className="h-4 w-4 text-sky-300" />
        <div>
          <p className="text-[10px] font-semibold text-white">Cloud + Offline</p>
          <p className="text-[8px] text-sky-100/50">Sincronização segura</p>
        </div>
      </div>

      <div className="absolute -right-1 -top-3 hidden items-center gap-1.5 rounded-full border border-mint-300/30 bg-mint-500/15 px-2.5 py-1 text-[9px] font-medium text-mint-100 backdrop-blur sm:flex">
        <Sparkles className="h-3 w-3" /> LUGAFARMA IA
        <ChevronRight className="h-3 w-3 opacity-60" />
      </div>
    </div>
  );
}
