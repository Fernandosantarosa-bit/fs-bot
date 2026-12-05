import { Link } from "react-router-dom";
import { ExternalLink, LayoutDashboard } from "lucide-react";
import Logotipo from "./Logotipo";
import EmailOficial from "./EmailOficial";
import { MARCA } from "../lib/marca";

export default function RodapeInstitucional() {
  return (
    <footer className="border-t border-line bg-surface/90 px-4 py-4 text-center text-xs text-muted">
      <Link to="/" className="inline-flex" aria-label="LUGAFARMA — página inicial">
        <Logotipo tamanho={28} />
      </Link>
      <p className="mt-1.5">
        {MARCA.produto.nome} · {MARCA.produto.slogan}
      </p>
      <p className="mt-1">Desenvolvido e gerido por {MARCA.empresa.nome} — {MARCA.empresa.assinatura}.</p>
      <EmailOficial compacto className="mt-2 justify-center" />
      <section className="mt-3 rounded-xl border border-mint-200/60 bg-mint-50/60 px-3 py-2.5 text-left sm:px-4" aria-labelledby="area-exclusiva-titulo">
        <p id="area-exclusiva-titulo" className="text-[10px] font-semibold uppercase tracking-[0.18em] text-mint-700">
          Área exclusiva
        </p>
        <Link
          to="/entrar"
          className="mt-1 inline-flex items-center gap-2 text-sm font-semibold text-content transition hover:text-mint-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-mint-500"
          aria-label="Painel de gestão — aceder à área de trabalho da farmácia"
        >
          <LayoutDashboard className="h-4 w-4 text-mint-600" aria-hidden="true" />
          Painel de gestão
        </Link>
        <p className="mt-0.5 text-xs text-muted">
          Aceda à sua farmácia e faça a gestão das suas operações de forma segura.
        </p>
      </section>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
        <a
          href={MARCA.empresa.site}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-mint-600 transition hover:text-mint-500 hover:underline"
        >
          Visitar site oficial da {MARCA.empresa.nome}
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
        <Link to="/sobre" className="font-medium text-content transition hover:text-mint-600 hover:underline">
          Sobre o {MARCA.produto.nome}
        </Link>
        <Link to="/contactos" className="font-medium text-content transition hover:text-mint-600 hover:underline">
          Contactos
        </Link>
      </div>
    </footer>
  );
}
