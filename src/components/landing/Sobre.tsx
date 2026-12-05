import { Link } from "react-router-dom";
import { ArrowRight, Building2, MapPin, Target } from "lucide-react";
import Revelar from "../Revelar";
import { Marca } from "../Logotipo";
import EmailOficial from "../EmailOficial";

export default function Sobre() {
  return (
    <section id="sobre" className="scroll-mt-24 bg-surface py-20 sm:py-24 lg:py-28">
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-2 lg:items-center lg:gap-16">
          <div>
            <Revelar>
              <span className="inline-flex items-center gap-2 rounded-full border border-line bg-app px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">
                <Building2 className="h-3.5 w-3.5 text-sky-500" /> Sobre nós
              </span>
            </Revelar>
            <Revelar atraso={80}>
              <h2 className="mt-5 font-display text-3xl font-semibold tracking-tight text-content sm:text-4xl">
                Uma solução da FS TRADING, feita para Angola
              </h2>
            </Revelar>
            <Revelar atraso={140}>
              <p className="mt-4 text-base leading-relaxed text-muted">
                A FS TRADING — Soluções Inteligentes desenvolve software de gestão para empresas
                angolanas. O LUGAFARMA nasceu da operação real de farmácias: stock por lote, validades
                curtas, várias filiais e uma rede que nem sempre está disponível.
              </p>
            </Revelar>
            <Revelar atraso={200}>
              <dl className="mt-6 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-line/80 bg-app p-4">
                  <dt className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-faint">
                    <MapPin className="h-3.5 w-3.5" /> Moeda e fuso
                  </dt>
                  <dd className="mt-1 text-sm font-medium text-content">Kwanza (AOA) · Africa/Luanda</dd>
                </div>
                <div className="rounded-xl border border-line/80 bg-app p-4">
                  <dt className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-faint">
                    <Target className="h-3.5 w-3.5" /> Foco
                  </dt>
                  <dd className="mt-1 text-sm font-medium text-content">Farmácias e redes multi-filial</dd>
                </div>
              </dl>
            </Revelar>
            <Revelar atraso={240}>
              <div className="mt-4 rounded-xl border border-line/80 bg-app p-4">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-faint">
                  Contacto institucional
                </p>
                <EmailOficial className="mt-2" />
              </div>
            </Revelar>
          </div>

          <Revelar atraso={160}>
            <div className="relative overflow-hidden rounded-[28px] border border-line/80 bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 p-7 text-white shadow-pop sm:p-9">
              <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-mint-500/20 blur-3xl" />
              <div className="pointer-events-none absolute -bottom-20 -left-10 h-48 w-48 rounded-full bg-sky-500/25 blur-3xl" />
              <div className="relative flex items-center gap-3">
                <span className="inline-flex rounded-lg bg-white p-1.5 ring-1 ring-white/15"><Marca tamanho={40} /></span>
                <div>
                  <p className="font-display text-lg font-semibold leading-none">LUGAFARMA 1.0</p>
                  <p className="mt-1.5 text-[10px] uppercase tracking-[0.2em] text-sky-200/60">
                    Gestão inteligente de farmácias
                  </p>
                </div>
              </div>
              <p className="relative mt-6 text-sm leading-relaxed text-sky-100/70">
                Comece com a sua farmácia real: crie a conta, cadastre produtos e fornecedores, faça a
                primeira compra e o sistema começa a produzir indicadores com os seus próprios dados.
              </p>
              <div className="relative mt-7 flex flex-col gap-2.5 sm:flex-row">
                <Link
                  to="/entrar?registo=1"
                  className="group inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-white px-5 py-3 text-sm font-semibold text-navy-900 transition-transform duration-300 hover:-translate-y-0.5 motion-reduce:hover:translate-y-0"
                >
                  Registar farmácia
                  <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
                </Link>
                <Link
                  to="/entrar"
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-full border border-white/20 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/10"
                >
                  Iniciar sessão
                </Link>
              </div>
            </div>
          </Revelar>
        </div>
      </div>
    </section>
  );
}
