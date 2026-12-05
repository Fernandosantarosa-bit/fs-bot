import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import Logotipo from "../components/Logotipo";
import RodapeInstitucional from "../components/RodapeInstitucional";

export default function Privacidade() {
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
          Política de privacidade
        </h1>
        <p className="mt-3 text-sm text-faint">Última actualização: 1 de Dezembro de 2026</p>

        <div className="mt-8 space-y-6 text-sm leading-relaxed text-muted">
          <section>
            <h2 className="font-display text-base font-semibold text-content">1. Que dados são tratados</h2>
            <p className="mt-2">
              Dados de conta (nome, e-mail, empresa e NIF, quando indicado), registos operacionais
              introduzidos pela farmácia e registos de auditoria das operações realizadas no sistema.
            </p>
          </section>
          <section>
            <h2 className="font-display text-base font-semibold text-content">2. Finalidade</h2>
            <p className="mt-2">
              Os dados são utilizados exclusivamente para prestar o serviço: autenticação, gestão de
              stock, vendas, compras, relatórios e alertas operacionais.
            </p>
          </section>
          <section>
            <h2 className="font-display text-base font-semibold text-content">3. Isolamento</h2>
            <p className="mt-2">
              Os registos de cada farmácia são isolados por empresa. O acesso a cada operação é
              verificado no servidor com base no perfil do utilizador autenticado.
            </p>
          </section>
          <section>
            <h2 className="font-display text-base font-semibold text-content">4. Conservação e segurança</h2>
            <p className="mt-2">
              As palavras-passe são guardadas com hash. A sessão usa token assinado com expiração. As
              cópias de segurança são responsabilidade da entidade que opera a instalação.
            </p>
          </section>
          <section>
            <h2 className="font-display text-base font-semibold text-content">5. Direitos</h2>
            <p className="mt-2">
              O responsável de cada farmácia pode consultar, corrigir ou eliminar os registos a que tem
              acesso através dos módulos do sistema, e solicitar esclarecimentos à FS TRADING.
            </p>
          </section>
        </div>
      </div>
      <RodapeInstitucional />
    </div>
  );
}
