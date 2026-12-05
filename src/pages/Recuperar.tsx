import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, KeyRound } from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { Alerta, Botao, Campo } from "../components/ui";
import Logotipo from "../components/Logotipo";
import RodapeInstitucional from "../components/RodapeInstitucional";

export default function Recuperar() {
  const [parametros] = useSearchParams();
  const [email, setEmail] = useState("");
  const [token, setToken] = useState(parametros.get("token") ?? "");
  const [nova, setNova] = useState("");
  const [fase, setFase] = useState<"pedido" | "redefinir" | "concluido">(parametros.get("token") ? "redefinir" : "pedido");
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aSubmeter, setASubmeter] = useState(false);

  const pedirRecuperacao = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErro(null);
    setASubmeter(true);
    try {
      const resposta = await pedir<{ mensagem: string; token_desenvolvimento: string | null }>("/auth/recuperar", {
        metodo: "POST",
        corpo: { email },
      });
      setMensagem(resposta.mensagem);
      if (resposta.token_desenvolvimento) {
        setToken(resposta.token_desenvolvimento);
        setFase("redefinir");
      }
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível processar o pedido.");
    } finally {
      setASubmeter(false);
    }
  };

  const redefinir = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErro(null);
    setASubmeter(true);
    try {
      await pedir("/auth/redefinir", { metodo: "POST", corpo: { token, palavraPasse: nova } });
      setFase("concluido");
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível redefinir a palavra-passe.");
    } finally {
      setASubmeter(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-app padrao-fundo px-4 py-10">
      <div className="w-full max-w-md rounded-xl border border-line bg-surface p-6 shadow-card">
        <div className="mb-5 flex justify-center">
          <Link to="/" aria-label="LUGAFARMA — página inicial">
            <Logotipo tamanho={40} />
          </Link>
        </div>
        <Link to="/entrar" className="mb-5 inline-flex items-center gap-2 text-xs font-medium text-content hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" /> Voltar ao início de sessão
        </Link>

        <h1 className="font-display text-xl font-semibold text-content">Recuperar palavra-passe</h1>
        <p className="mt-1 text-sm text-muted">
          Indique o email da conta. Enviaremos as instruções de recuperação.
        </p>

        {erro && <div className="mt-4"><Alerta>{erro}</Alerta></div>}
        {mensagem && fase === "pedido" && <div className="mt-4"><Alerta tom="sucesso">{mensagem}</Alerta></div>}

        {fase === "pedido" && (
          <form onSubmit={pedirRecuperacao} className="mt-5 space-y-4">
            <Campo
              etiqueta="Email da conta"
              type="email"
              required
              value={email}
              onChange={(evento) => setEmail(evento.target.value)}
              placeholder="nome@farmacia.ao"
            />
            <Botao type="submit" bloco carregando={aSubmeter}>Pedir recuperação</Botao>
          </form>
        )}

        {fase === "redefinir" && (
          <form onSubmit={redefinir} className="mt-5 space-y-4">
            <Alerta tom="info">
              Ambiente de desenvolvimento: o token de recuperação é apresentado aqui porque não existe
              serviço de email configurado. Em produção este código é enviado apenas por email.
            </Alerta>
            <Campo
              etiqueta="Token de recuperação"
              required
              value={token}
              onChange={(evento) => setToken(evento.target.value)}
            />
            <Campo
              etiqueta="Nova palavra-passe"
              type="password"
              required
              value={nova}
              onChange={(evento) => setNova(evento.target.value)}
              ajuda="Mínimo 8 caracteres, incluindo letras e números."
            />
            <Botao type="submit" bloco carregando={aSubmeter} icone={<KeyRound className="h-4 w-4" />}>
              Definir nova palavra-passe
            </Botao>
          </form>
        )}

        {fase === "concluido" && (
          <div className="mt-5 space-y-4">
            <Alerta tom="sucesso">Palavra-passe redefinida com sucesso. Já pode iniciar sessão.</Alerta>
            <Link
              to="/entrar"
              className="inline-flex w-full items-center justify-center rounded-md bg-navy-800 px-3.5 py-2 text-sm font-medium text-white hover:bg-navy-700"
            >
              Ir para o início de sessão
            </Link>
          </div>
        )}
      </div>
      <RodapeInstitucional />
    </div>
  );
}
