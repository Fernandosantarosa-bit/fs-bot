import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import Revelar from "../Revelar";
import EmailOficial from "../EmailOficial";

export default function ChamadaFinal() {
  return (
    <section className="relative overflow-hidden bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 py-20 text-white sm:py-24">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_0%,rgba(85,223,30,.18),transparent)]" />
      <div className="relative mx-auto w-full max-w-4xl px-4 text-center sm:px-6">
        <Revelar>
          <h2 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
            A SUA FARMÁCIA MERECE UMA GESTÃO MAIS INTELIGENTE.
          </h2>
        </Revelar>
        <Revelar atraso={80}>
          <p className="mt-4 text-base leading-relaxed text-sky-100/70">
            Descubra uma nova forma de gerir, acompanhar e organizar as operações da sua farmácia.
          </p>
        </Revelar>
        <Revelar atraso={120}>
          <div className="mt-6 flex justify-center">
            <EmailOficial invertido compacto />
          </div>
        </Revelar>
        <Revelar atraso={160}>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link to="/entrar?registo=1" className="group inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-sky-500 to-mint-500 px-6 py-3.5 text-sm font-semibold text-white shadow-[0_18px_44px_-18px_rgba(47,127,196,.9)] transition-all duration-300 hover:-translate-y-0.5">
              Registar a minha farmácia <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
            </Link>
            <Link to="/entrar" className="inline-flex items-center gap-2 rounded-full border border-white/20 px-6 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-white/10">
              Iniciar sessão
            </Link>
          </div>
        </Revelar>
      </div>
    </section>
  );
}
