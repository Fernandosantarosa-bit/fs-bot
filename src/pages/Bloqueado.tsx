import { useAuth } from "../lib/auth";
import { Botao } from "../components/ui";
import { Link } from "react-router-dom";

export default function Bloqueado() {
  const { sair } = useAuth();

  return (
    <div className="min-h-screen flex items-center justify-center bg-navy-950 text-content p-6">
      <div className="max-w-lg text-center space-y-6">
        <div className="text-6xl">🔒</div>
        <h1 className="text-2xl font-bold text-white">O SEU PERÍODO GRATUITO TERMINOU</h1>
        <p className="text-muted leading-relaxed">
          Agradecemos por ter experimentado o LUGAFARMA.
        </p>
        <p className="text-muted leading-relaxed">
          Para continuar a utilizar todas as funcionalidades do sistema, escolha um dos nossos pacotes e conclua a contratação.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link to="/app/assinatura">
            <Botao>VER PACOTES E REATIVAR ACESSO</Botao>
          </Link>
          <Botao variante="secundario" onClick={() => { sair(); window.location.href = "/entrar"; }}>
            Terminar sessão
          </Botao>
        </div>
        <p className="text-xs text-faint mt-6">LUGAFARMA — Saúde Sempre ao Seu Alcance</p>
      </div>
    </div>
  );
}