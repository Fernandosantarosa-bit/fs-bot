import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Menu, X, Sun, Moon } from "lucide-react";
import Logotipo from "../Logotipo";
import { cn } from "../ui";
import { useTema } from "../../lib/tema";

const LIGACOES = [
  { etiqueta: "Preços", destino: "#precos" },
  { etiqueta: "Funcionalidades", destino: "#funcionalidades" },
  { etiqueta: "Soluções", destino: "#solucoes" },
  { etiqueta: "Segurança", destino: "#seguranca" },
  { etiqueta: "Sobre nós", destino: "#sobre" },
];

export default function Cabecalho() {
  const { aplicado, alternar } = useTema();
  const [noTopo, setNoTopo] = useState(true);
  const [aberto, setAberto] = useState(false);
  const [activo, setActivo] = useState<string>("");
  const painelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const aoRolar = () => setNoTopo(window.scrollY < 24);
    aoRolar();
    window.addEventListener("scroll", aoRolar, { passive: true });
    return () => window.removeEventListener("scroll", aoRolar);
  }, []);

  // Secção activa por observador
  useEffect(() => {
    const seccoes = LIGACOES.map((l) => l.destino.replace("#", "")).map((id) => document.getElementById(id)).filter(Boolean) as HTMLElement[];
    if (!seccoes.length) return;
    const obs = new IntersectionObserver(
      (entradas) => {
        const visivel = entradas.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (visivel) setActivo("#" + visivel.target.id);
      },
      { rootMargin: "-40% 0px -55% 0px", threshold: [0, 0.25, 0.5] },
    );
    seccoes.forEach((s) => obs.observe(s));
    return () => obs.disconnect();
  }, []);

  // Fechar menu com Escape e clique fora
  useEffect(() => {
    if (!aberto) return;
    const fechar = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(false); };
    const clicarFora = (e: MouseEvent) => {
      if (painelRef.current && !painelRef.current.contains(e.target as Node)) setAberto(false);
    };
    window.addEventListener("keydown", fechar);
    document.addEventListener("mousedown", clicarFora);
    return () => {
      window.removeEventListener("keydown", fechar);
      document.removeEventListener("mousedown", clicarFora);
    };
  }, [aberto]);

  // Bloquear scroll do corpo quando menu aberto
  useEffect(() => {
    document.body.style.overflow = aberto ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [aberto]);

  const irPara = (destino: string) => {
    setAberto(false);
    const id = destino.replace("#", "");
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <>
      <header
        className={cn(
          "fixed inset-x-0 top-0 z-50 transition-all duration-500 ease-suave",
          "px-3 sm:px-5 lg:px-8",
          noTopo ? "pt-4" : "pt-2",
        )}
      >
        <div
          className={cn(
            "mx-auto flex items-center justify-between gap-3 rounded-2xl border transition-all duration-500 ease-suave",
            "backdrop-blur-xl saturate-150",
            noTopo
              ? "max-w-7xl px-4 py-2.5 shadow-[0_8px_32px_-20px_rgba(6,21,40,.25)] border-white/15 bg-white/70 dark:bg-navy-900/70"
              : "max-w-6xl px-4 py-2 shadow-[0_12px_40px_-16px_rgba(6,21,40,.35)] border-white/20 bg-white/85 dark:bg-navy-900/85",
          )}
        >
          <Link to="/" className="shrink-0" aria-label="LUGAFARMA — página inicial" onClick={() => setAberto(false)}>
            <Logotipo tamanho={38} tom="claro" />
          </Link>

          <nav className="hidden items-center gap-1 lg:flex" aria-label="Navegação principal">
            {LIGACOES.map((ligacao) => {
              const ativoAgora = activo === ligacao.destino;
              return (
                <button
                  key={ligacao.destino}
                  type="button"
                  onClick={() => irPara(ligacao.destino)}
                  className={cn(
                    "relative rounded-full px-4 py-2 text-sm font-medium transition-all duration-300",
                    "hover:-translate-y-0.5",
                    ativoAgora
                      ? "text-mint-600 dark:text-mint-400"
                      : "text-content/80 hover:text-content hover:bg-surface-2/70",
                  )}
                >
                  {ligacao.etiqueta}
                  <span
                    className={cn(
                      "absolute inset-x-3 -bottom-0.5 h-0.5 rounded-full bg-gradient-to-r from-sky-500 to-mint-500 transition-all duration-300",
                      ativoAgora ? "scale-x-100 opacity-100" : "scale-x-0 opacity-0 group-hover:scale-x-100",
                    )}
                  />
                </button>
              );
            })}
          </nav>

          <div className="hidden items-center gap-2 lg:flex">
            <button
              type="button"
              onClick={alternar}
              aria-label={aplicado === "escuro" ? "Activar modo claro" : "Activar modo escuro"}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line/60 bg-surface/60 text-content transition-all duration-300 hover:-translate-y-0.5 hover:shadow-brilho"
            >
              {aplicado === "escuro" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <Link
              to="/entrar"
              className="rounded-full px-4 py-2 text-sm font-medium text-content/90 transition-colors hover:bg-surface-2/70 hover:text-content"
            >
              Iniciar sessão
            </Link>
            <Link
              to="/entrar?registo=1"
              className="group relative inline-flex items-center gap-2 overflow-hidden rounded-full bg-gradient-to-r from-sky-600 to-mint-500 px-5 py-2.5 text-sm font-semibold text-white shadow-[0_10px_30px_-12px_rgba(47,127,196,.55)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_14px_36px_-10px_rgba(34,169,111,.6)]"
            >
              <span className="absolute inset-0 -translate-x-full bg-white/25 transition-transform duration-700 group-hover:translate-x-full" />
              Registar farmácia
            </Link>
          </div>

          <div className="flex items-center gap-2 lg:hidden">
            <button
              type="button"
              onClick={alternar}
              aria-label={aplicado === "escuro" ? "Activar modo claro" : "Activar modo escuro"}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line/60 bg-surface/60 text-content transition"
            >
              {aplicado === "escuro" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setAberto((v) => !v)}
              aria-expanded={aberto}
              aria-controls="menu-movel"
              aria-label={aberto ? "Fechar menu" : "Abrir menu"}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line/60 bg-surface/60 text-content transition"
            >
              {aberto ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
      </header>

      {/* Menu móvel flutuante */}
      {aberto && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-navy-950/40 backdrop-blur-sm" onClick={() => setAberto(false)} />
          <div
            ref={painelRef}
            id="menu-movel"
            className="absolute right-3 top-20 w-[min(92vw,360px)] rounded-2xl border border-white/15 bg-white/90 p-4 shadow-pop backdrop-blur-2xl dark:bg-navy-900/90"
          >
            <nav className="flex flex-col gap-1" aria-label="Navegação móvel">
              {LIGACOES.map((ligacao) => (
                <button
                  key={ligacao.destino}
                  type="button"
                  onClick={() => irPara(ligacao.destino)}
                  className={cn(
                    "rounded-xl px-3 py-2.5 text-left text-sm font-medium transition",
                    activo === ligacao.destino ? "bg-surface-2 text-mint-600 dark:text-mint-400" : "text-content/90 hover:bg-surface-2/70",
                  )}
                >
                  {ligacao.etiqueta}
                </button>
              ))}
              <div className="mt-2 grid grid-cols-1 gap-2 border-t border-line/60 pt-3">
                <Link
                  to="/entrar"
                  onClick={() => setAberto(false)}
                  className="rounded-xl border border-line/60 px-3 py-2.5 text-center text-sm font-medium text-content hover:bg-surface-2/70"
                >
                  Iniciar sessão
                </Link>
                <Link
                  to="/entrar?registo=1"
                  onClick={() => setAberto(false)}
                  className="rounded-xl bg-gradient-to-r from-sky-600 to-mint-500 px-3 py-2.5 text-center text-sm font-semibold text-white"
                >
                  Registar farmácia
                </Link>
              </div>
            </nav>
          </div>
        </div>
      )}
    </>
  );
}
