import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ErroApi, pedir } from "../lib/api";
import { Botao, Campo, Cartao, Alerta } from "../components/ui";

interface ResultadoAceitacao {
  empresa: { id: string; nome: string };
  papel: string;
  utilizador: { id: string; nome: string; email: string };
}

export default function Convite() {
  const [parametros] = useSearchParams();
  const [token, setToken] = useState(parametros.get("token") ?? "");
  const [email, setEmail] = useState("");
  const [palavraPasse, setPalavraPasse] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoAceitacao | null>(null);
  const [aEnviar, setAEnviar] = useState(false);

  useEffect(() => {
    setToken(parametros.get("token") ?? token);
  }, [parametros]);

  const aceitar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErro(null);
    setAviso(null);
    setAEnviar(true);
    try {
      const resposta = await pedir<{ dados: ResultadoAceitacao }>("/auth/convites/aceitar", {
        metodo: "POST",
        corpo: { token, email, palavraPasse },
      });
      setResultado(resposta.dados);
      setAviso("Convite aceite com sucesso. Já pode iniciar sessão no portal FS TRADING.");
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível aceitar o convite.");
    } finally {
      setAEnviar(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-navy-950 px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-mint-300">FS TRADING</p>
          <h1 className="mt-2 font-display text-2xl font-semibold text-white">Aceitar convite</h1>
          <p className="mt-2 text-sm text-sky-100/70">
            A adesão exige o código do convite, o email associado e a palavra-passe da sua conta.
          </p>
        </div>

        <Cartao>
          {erro && <Alerta>{erro}</Alerta>}
          {aviso && <Alerta tom="sucesso">{aviso}</Alerta>}

          {resultado ? (
            <div className="space-y-3 text-sm">
              <p className="text-content">
                Bem-vindo(a), <strong>{resultado.utilizador.nome}</strong>. O seu perfil
                <strong> {resultado.papel}</strong> na {resultado.empresa.nome} está activo.
              </p>
              <a
                href="/fs-admin/entrar"
                className="inline-flex w-full items-center justify-center rounded-lg bg-mint-400 px-4 py-2 text-sm font-semibold text-navy-950 transition hover:bg-mint-300"
              >
                Iniciar sessão no portal FS TRADING
              </a>
            </div>
          ) : (
            <form onSubmit={aceitar} className="space-y-3">
              <Campo
                etiqueta="Código do convite"
                required
                value={token}
                onChange={(evento) => setToken(evento.target.value)}
              />
              <Campo
                etiqueta="Email"
                type="email"
                required
                value={email}
                onChange={(evento) => setEmail(evento.target.value)}
              />
              <Campo
                etiqueta="Palavra-passe da conta"
                type="password"
                required
                value={palavraPasse}
                onChange={(evento) => setPalavraPasse(evento.target.value)}
              />
              <Botao type="submit" className="w-full" disabled={aEnviar}>
                {aEnviar ? "A validar…" : "Aceitar convite"}
              </Botao>
            </form>
          )}
        </Cartao>

        <p className="mt-4 text-center text-xs text-sky-100/50">
          Sem convite pendente, o acesso à administração da FS TRADING não é possível.
        </p>
      </div>
    </div>
  );
}
