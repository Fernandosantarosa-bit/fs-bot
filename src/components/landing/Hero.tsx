import { Link } from "react-router-dom";
import { ArrowRight, CalendarClock, PlayCircle, ShieldCheck, Building2, Boxes, ReceiptText, BarChart3, Layers } from "lucide-react";
import Revelar from "../Revelar";
import PainelDemo from "./PainelDemo";

const DESTAQUES = [
  { icone: Building2, texto: "Gestão de farmácias" },
  { icone: Boxes, texto: "Controlo inteligente de stock" },
  { icone: ReceiptText, texto: "Gestão de vendas e facturação" },
  { icone: CalendarClock, texto: "Controlo de lotes e validades" },
  { icone: BarChart3, texto: "Relatórios e indicadores" },
  { icone: Layers, texto: "Gestão de múltiplas farmácias" },
];

export default function Hero() {
  return (
    <section className="relative isolate overflow-hidden bg-navy-950 text-white">
      <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(120%_80%_at_15%_0%,#123D05_0%,#071108_45%,#030603_100%)]" />
      <div className="pointer-events-none absolute -left-32 top-10 -z-10 h-[420px] w-[420px] rounded-full bg-sky-500/25 blur-[120px]" />
      <div className="pointer-events-none absolute -right-24 bottom-0 -z-10 h-[380px] w-[380px] rounded-full bg-mint-500/20 blur-[130px]" />
      <div
        className="pointer-events-none absolute inset-0 -z-10 opacity-[0.14]"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,.06) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.06) 1px, transparent 1px)",
          backgroundSize: "64px 64px",
          maskImage: "radial-gradient(70% 60% at 50% 30%, black, transparent 85%)",
        }}
      />

      <div className="mx-auto grid w-full max-w-7xl items-center gap-12 px-4 pb-20 pt-14 sm:px-6 sm:pb-24 sm:pt-16 lg:grid-cols-[1.05fr_1fr] lg:gap-14 lg:px-8 lg:pb-28 lg:pt-20">
        <div>
          <Revelar>
            <span className="inline-flex items-center gap-2 rounded-full border border-mint-300/25 bg-mint-500/10 px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-mint-100">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-mint-300 opacity-70 motion-reduce:hidden" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-mint-300" />
              </span>
              GESTÃO FARMACÊUTICA INTELIGENTE.
            </span>
          </Revelar>

          <Revelar atraso={80}>
            <h1 className="mt-6 font-display text-[2.1rem] font-semibold leading-[1.08] tracking-tight sm:text-5xl lg:text-[3.4rem]">
              A inteligência que
              <span className="relative mx-1 inline-block">
                <span className="bg-gradient-to-r from-sky-300 via-white to-mint-300 bg-clip-text text-transparent">
                  transforma
                </span>
                <svg
                  className="absolute -bottom-2 left-0 w-full text-mint-400/50"
                  viewBox="0 0 200 8"
                  fill="none"
                  aria-hidden="true"
                >
                  <path d="M2 6c40-4 80-4 120-2s60 0 76-2" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                </svg>
              </span>
              a gestão da sua farmácia.
            </h1>
          </Revelar>

          <Revelar atraso={160}>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-sky-100/70 sm:text-lg">
              Controle a sua farmácia com mais organização, segurança e eficiência. Uma plataforma integrada para simplificar a gestão do seu negócio.
            </p>
          </Revelar>

          <Revelar atraso={240}>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link
                to="/entrar?registo=1"
                className="group inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-sky-500 to-mint-500 px-6 py-3.5 text-sm font-semibold text-white shadow-[0_18px_44px_-18px_rgba(47,127,196,.9)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_24px_54px_-16px_rgba(34,169,111,.8)] motion-reduce:hover:translate-y-0"
              >
                Começar agora
                <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
              </Link>
              <a
                href="#funcionalidades"
                className="inline-flex items-center justify-center gap-2 rounded-full border border-white/15 bg-white/5 px-6 py-3.5 text-sm font-semibold text-white/90 backdrop-blur transition-colors hover:border-white/25 hover:bg-white/10"
              >
                <PlayCircle className="h-4 w-4 text-mint-300" />
                Explorar funcionalidades
              </a>
            </div>
          </Revelar>

          <Revelar atraso={320}>
            <ul className="mt-9 flex flex-wrap gap-x-6 gap-y-3">
              {DESTAQUES.map(({ icone: Icone, texto }) => (
                <li key={texto} className="flex items-center gap-2 text-xs font-medium text-sky-100/60">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full border border-white/10 bg-white/5">
                    <Icone className="h-3.5 w-3.5 text-mint-300" />
                  </span>
                  {texto}
                </li>
              ))}
            </ul>
          </Revelar>

          <Revelar atraso={380}>
            <p className="mt-8 flex items-center gap-2 text-[11px] text-sky-100/40">
              <ShieldCheck className="h-3.5 w-3.5 text-sky-300/70" />
              Uma solução tecnológica desenvolvida para a realidade das farmácias.
            </p>
          </Revelar>
        </div>

        <Revelar atraso={200} className="lg:pl-4">
          <PainelDemo />
        </Revelar>
      </div>
    </section>
  );
}
