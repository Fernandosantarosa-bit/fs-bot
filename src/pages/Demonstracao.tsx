import { Link } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Mail } from "lucide-react";
import Logotipo from "../components/Logotipo";
import RodapeInstitucional from "../components/RodapeInstitucional";
import EmailOficial from "../components/EmailOficial";

const PASSOS = [
  "Escolha um horário e envie o pedido para o email oficial.",
  "Indique o nome da farmácia, a cidade e o número de utilizadores previsto.",
  "A equipa confirma a disponibilidade e combina a apresentação.",
  "A demonstração é feita com dados reais da sua operação, sem valores inventados.",
];

export default function Demonstracao() {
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

        <header className="mt-10">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-faint">Demonstração</p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-content sm:text-4xl">
            Conheça o LUGAFARMA na sua farmácia
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted">
            Peça uma demonstração através do email oficial. Não existe formulário automático nesta versão:
            o pedido é preparado no seu programa de email para garantir que nenhuma mensagem é simulada.
          </p>
        </header>

        <section className="mt-8 rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 rounded-xl bg-mint-50 p-2 text-mint-600">
              <Mail className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-base font-semibold text-content">Pedir demonstração</h2>
              <p className="mt-1 text-sm text-muted">
                Escreva para o endereço oficial e indique “Pedido de demonstração” no assunto.
              </p>
              <EmailOficial className="mt-3" />
            </div>
          </div>
        </section>

        <section className="mt-6 rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
          <h2 className="font-display text-base font-semibold text-content">Como funciona</h2>
          <ul className="mt-3 space-y-2 text-sm text-muted">
            {PASSOS.map((passo) => (
              <li key={passo} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-mint-600" aria-hidden="true" />
                <span>{passo}</span>
              </li>
            ))}
          </ul>
        </section>

        <p className="mt-6 text-xs leading-relaxed text-faint">
          A demonstração não constitui certificação fiscal nem substitui a configuração real da farmácia.
          Consulte também a página de contactos para suporte e subscrições.
        </p>
      </div>
      <RodapeInstitucional />
    </div>
  );
}
