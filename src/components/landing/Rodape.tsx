import { Link } from "react-router-dom";
import { ArrowUpRight, LayoutDashboard } from "lucide-react";
import Logotipo from "../Logotipo";
import EmailOficial from "../EmailOficial";

const CONTACTO = import.meta.env.VITE_CONTACTO_FS as string | undefined;

const COLUNAS = [
  {
    titulo: "Plataforma",
    ligacoes: [
      { etiqueta: "Funcionalidades", destino: "#funcionalidades" },
      { etiqueta: "LUGAFARMA IA", destino: "#solucoes" },
      { etiqueta: "Cloud + Offline", destino: "#solucoes" },
      { etiqueta: "Segurança", destino: "#seguranca" },
    ],
  },
  {
    titulo: "Acesso",
    ligacoes: [
      { etiqueta: "Iniciar sessão", destino: "/entrar", interno: true },
      { etiqueta: "Registar farmácia", destino: "/entrar?registo=1", interno: true },
    ],
  },
  {
    titulo: "Institucional",
    ligacoes: [
      { etiqueta: "Sobre nós", destino: "#sobre" },
      { etiqueta: "Contactos", destino: "/contactos", interno: true },
      { etiqueta: "Pedir demonstração", destino: "/demonstracao", interno: true },
      { etiqueta: "Termos de utilização", destino: "/termos", interno: true },
      { etiqueta: "Política de privacidade", destino: "/privacidade", interno: true },
    ],
  },
];

export default function Rodape() {
  return (
    <footer className="relative overflow-hidden bg-navy-950 text-white">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-sky-400/40 to-transparent" />
      <div className="pointer-events-none absolute -left-24 top-0 h-64 w-64 rounded-full bg-sky-500/10 blur-[100px]" />

      <div className="relative mx-auto w-full max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-[1.3fr_2fr]">
          <div>
            <Logotipo tom="claro" tamanho={44} />
            <p className="mt-2 font-display text-sm font-semibold text-white">Saúde Sempre ao Seu Alcance.</p>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-sky-100/55">
              LUGAFARMA — Gestão Inteligente de Farmácias. Plataforma de gestão farmacêutica para
              stock, vendas, lotes, compras e inteligência operacional.
            </p>
            <a href="https://fstrading.freebuff.page/" target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-1 text-xs text-sky-100/45 hover:text-white">
              Uma solução da FS TRADING — Soluções Inteligentes <ArrowUpRight className="h-3 w-3" />
            </a>
            <p className="mt-5 text-[11px] uppercase tracking-[0.2em] text-sky-200/35">
              Uma solução da FS TRADING — Soluções Inteligentes
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <EmailOficial invertido compacto />
              {CONTACTO && <span className="text-xs text-sky-100/50">{CONTACTO}</span>}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-8 sm:grid-cols-3">
            {COLUNAS.map((coluna) => (
              <div key={coluna.titulo}>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-sky-200/40">
                  {coluna.titulo}
                </p>
                <ul className="mt-4 space-y-2.5">
                  {coluna.ligacoes.map((ligacao) =>
                    ligacao.interno ? (
                      <li key={ligacao.etiqueta}>
                        <Link
                          to={ligacao.destino}
                          className="inline-flex items-center gap-1 text-sm text-sky-100/65 transition-colors hover:text-white"
                        >
                          {ligacao.etiqueta}
                        </Link>
                      </li>
                    ) : (
                      <li key={ligacao.etiqueta}>
                        <a
                          href={ligacao.destino}
                          className="group inline-flex items-center gap-1 text-sm text-sky-100/65 transition-colors hover:text-white"
                        >
                          {ligacao.etiqueta}
                          <ArrowUpRight className="h-3 w-3 opacity-0 transition-opacity group-hover:opacity-60" />
                        </a>
                      </li>
                    ),
                  )}
                </ul>
              </div>
            ))}
          </div>
        </div>

        <section className="mt-10 rounded-2xl border border-white/10 bg-white/5 px-5 py-5 sm:px-6" aria-labelledby="area-exclusiva-landing-titulo">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p id="area-exclusiva-landing-titulo" className="text-[10px] font-semibold uppercase tracking-[0.2em] text-sky-200/60">
                Área exclusiva
              </p>
              <p className="mt-1 font-display text-base font-semibold text-white">Painel de gestão</p>
              <p className="mt-1 text-sm text-sky-100/60">
                Aceda à sua farmácia e faça a gestão das suas operações de forma segura.
              </p>
            </div>
            <Link
              to="/entrar"
              className="inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-sky-500 to-mint-500 px-5 py-2.5 text-sm font-semibold text-white shadow-[0_12px_30px_-12px_rgba(47,127,196,.8)] transition-all duration-300 hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
              aria-label="Painel de gestão — aceder à área de trabalho da farmácia"
            >
              <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
              Painel de gestão
            </Link>
          </div>
        </section>

        <div className="mt-12 flex flex-col gap-3 border-t border-white/10 pt-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-sky-100/40">
            © {new Date().getFullYear()} FS TRADING — Soluções Inteligentes. Todos os direitos reservados.
          </p>
          <p className="text-[11px] text-sky-100/30">LUGAFARMA 1.0 · Angola · AOA</p>
        </div>
      </div>
    </footer>
  );
}
