import { Link } from "react-router-dom";
import { ArrowLeft, ExternalLink } from "lucide-react";
import Logotipo from "../components/Logotipo";
import RodapeInstitucional from "../components/RodapeInstitucional";
import EmailOficial from "../components/EmailOficial";

export default function SobrePlataforma() {
  return (
    <div className="min-h-screen bg-surface">
      <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6 lg:py-16">
        <div className="flex items-center justify-between gap-4">
          <Link to="/" aria-label="LUGAFARMA — página inicial">
            <Logotipo />
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-sm font-medium text-content transition-colors hover:bg-app"
          >
            <ArrowLeft className="h-4 w-4" /> Voltar
          </Link>
        </div>

        <h1 className="mt-10 font-display text-3xl font-semibold tracking-tight text-content sm:text-4xl">
          Sobre o LUGAFARMA
        </h1>
        <p className="mt-3 text-sm text-faint">Saúde Sempre ao Seu Alcance.</p>

        <div className="mt-8 space-y-6 text-sm leading-relaxed text-muted">
          <section>
            <h2 className="font-display text-base font-semibold text-content">Plataforma</h2>
            <p className="mt-2">
              <strong className="text-content">LUGAFARMA</strong> é uma plataforma de gestão farmacêutica
              para farmácias e redes de farmácias, com stock por lote, POS, facturação, compras, clientes,
              receitas e relatórios.
            </p>
          </section>

          <section>
            <h2 className="font-display text-base font-semibold text-content">Empresa responsável</h2>
            <p className="mt-2">
              Desenvolvido e gerido por <strong className="text-content">FS TRADING — Soluções Inteligentes</strong>.
            </p>
          </section>

          <section id="contacto" className="scroll-mt-24">
            <h2 className="font-display text-base font-semibold text-content">Contacto oficial</h2>
            <p className="mt-2">
              Para informações institucionais, suporte, subscrições ou pedidos de demonstração, utilize o
              endereço oficial da LUGAFARMA. Este endereço é público e distinto da conta administrativa da
              plataforma.
            </p>
            <EmailOficial className="mt-3" />
          </section>

          <section>
            <h2 className="font-display text-base font-semibold text-content">Site oficial</h2>
            <p className="mt-2">
              Conheça a FS TRADING e os seus serviços no site oficial.
            </p>
            <a
              href="https://fstrading.freebuff.page/"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-navy-800 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-navy-700"
            >
              Conhecer a FS TRADING
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </a>
          </section>
        </div>
      </div>
      <RodapeInstitucional />
    </div>
  );
}