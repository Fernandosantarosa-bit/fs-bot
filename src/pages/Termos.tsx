import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import Logotipo from "../components/Logotipo";
import RodapeInstitucional from "../components/RodapeInstitucional";

export default function Termos() {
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
          Termos de utilização
        </h1>
        <p className="mt-3 text-sm text-faint">Última actualização: 1 de Dezembro de 2026</p>

        <div className="mt-8 space-y-6 text-sm leading-relaxed text-muted">
          <section>
            <h2 className="font-display text-base font-semibold text-content">1. Objecto</h2>
            <p className="mt-2">
              O LUGAFARMA é uma plataforma de gestão farmacêutica disponibilizada pela FS TRADING —
              Soluções Inteligentes, destinada a farmácias e redes de farmácias. Estes termos regulam
              o acesso e a utilização do serviço.
            </p>
          </section>
          <section>
            <h2 className="font-display text-base font-semibold text-content">2. Conta e acesso</h2>
            <p className="mt-2">
              A conta é criada pela própria farmácia, que é responsável pelas credenciais dos seus
              utilizadores e pela atribuição de perfis e permissões. O acesso é pessoal e não deve ser
              partilhado.
            </p>
          </section>
          <section>
            <h2 className="font-display text-base font-semibold text-content">3. Dados registados</h2>
            <p className="mt-2">
              A informação introduzida (medicamentos, lotes, vendas, compras, clientes e despesas) é da
              responsabilidade da farmácia. Cada farmácia apenas alcança os seus próprios registos.
            </p>
          </section>
          <section>
            <h2 className="font-display text-base font-semibold text-content">4. Disponibilidade</h2>
            <p className="mt-2">
              O serviço é fornecido tal como se encontra, em evolução contínua. Funcionalidades
              identificadas como planeadas não fazem parte do âmbito actual.
            </p>
          </section>
          <section>
            <h2 className="font-display text-base font-semibold text-content">5. Contacto</h2>
            <p className="mt-2">
              Questões sobre estes termos devem ser dirigidas à FS TRADING através dos contactos
              institucionais indicados na página inicial.
            </p>
          </section>
        </div>
      </div>
      <RodapeInstitucional />
    </div>
  );
}
