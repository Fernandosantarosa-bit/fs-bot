import { Link } from "react-router-dom";
import { ArrowLeft, CalendarCheck, CreditCard, Headphones, Mail } from "lucide-react";
import Logotipo from "../components/Logotipo";
import RodapeInstitucional from "../components/RodapeInstitucional";
import EmailOficial from "../components/EmailOficial";
import { MARCA } from "../lib/marca";

const CARTOES = [
  {
    id: "suporte",
    titulo: "Suporte técnico",
    descricao: "Ajuda com acesso, stock, vendas, facturação ou utilização da plataforma.",
    icone: Headphones,
  },
  {
    id: "subscricoes",
    titulo: "Subscrições e pagamentos",
    descricao: "Informações sobre planos, renovação, validação de pagamentos e licenças.",
    icone: CreditCard,
  },
  {
    id: "demonstracao",
    titulo: "Demonstração",
    descricao: "Peça uma apresentação guiada do LUGAFARMA para a sua farmácia.",
    icone: CalendarCheck,
    ligacao: "/demonstracao",
  },
];

export default function Contactos() {
  return (
    <div className="min-h-screen bg-surface">
      <div className="mx-auto w-full max-w-5xl px-4 py-12 sm:px-6 lg:py-16">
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

        <header className="mt-10 max-w-3xl">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-faint">Contactos oficiais</p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-content sm:text-4xl">
            Fale com a equipa LUGAFARMA
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            O endereço oficial de contacto da plataforma é{" "}
            <strong className="text-content">{MARCA.contacto.email}</strong>. A conta administrativa da FS
            TRADING não é divulgada como contacto público.
          </p>
        </header>

        <section className="mt-8 rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 rounded-xl bg-mint-50 p-2 text-mint-600">
              <Mail className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-content">Email oficial</h2>
              <p className="mt-1 text-sm text-muted">
                Abra o seu programa de email ou copie o endereço. Esta página não envia mensagens
                automaticamente.
              </p>
              <EmailOficial className="mt-3" />
            </div>
          </div>
        </section>

        <div className="mt-5 grid gap-4 md:grid-cols-3">
          {CARTOES.map((cartao) => {
            const Icone = cartao.icone;
            return (
              <section
                key={cartao.id}
                id={cartao.id}
                className="scroll-mt-24 rounded-2xl border border-line bg-surface p-4 shadow-card"
              >
                <Icone className="h-5 w-5 text-mint-600" aria-hidden="true" />
                <h2 className="mt-3 font-display text-sm font-semibold text-content">{cartao.titulo}</h2>
                <p className="mt-1 text-sm leading-relaxed text-muted">{cartao.descricao}</p>
                {cartao.ligacao ? (
                  <Link
                    to={cartao.ligacao}
                    className="mt-3 inline-flex text-sm font-semibold text-mint-600 hover:underline"
                  >
                    Ver página de demonstração
                  </Link>
                ) : (
                  <EmailOficial className="mt-3" compacto mostrarBotao={false} />
                )}
              </section>
            );
          })}
        </div>

        <p className="mt-8 text-xs leading-relaxed text-faint">
          Para pedidos de suporte dentro da plataforma, continue a utilizar o Centro de Apoio. Os tickets
          existentes mantêm o funcionamento actual; não foi activada qualquer integração automática de email.
        </p>
      </div>
      <RodapeInstitucional />
    </div>
  );
}
