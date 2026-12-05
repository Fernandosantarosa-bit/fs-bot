import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, Mail } from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { Alerta, Botao, Campo } from "../components/ui";
import Logotipo from "../components/Logotipo";
import RodapeInstitucional from "../components/RodapeInstitucional";

export default function ConfirmarEmail() {
  const [params] = useSearchParams();
  const [token, setToken] = useState(params.get("token") ?? "");
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);
  const [aSubmeter, setASubmeter] = useState(false);

  const confirmar = async (evento?: React.FormEvent) => {
    evento?.preventDefault();
    setErro(null);
    setSucesso(null);
    setASubmeter(true);
    try {
      try {
        await pedir("/auth/confirmar-email", { metodo: "POST", corpo: { token } });
        setSucesso("Email confirmado. A sua conta está agora activa. Pode iniciar sessão.");
        return;
      } catch {
        await pedir("/auth/confirmar-email-fs", { metodo: "POST", corpo: { token } });
        setSucesso("Email confirmado. O seu pedido aguarda agora aprovação pelo Super Administrador.");
      }
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível confirmar o email.");
    } finally {
      setASubmeter(false);
    }
  };

  useEffect(() => {
    if (params.get("token")) void confirmar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="min-h-screen bg-app padrao-fundo px-4 py-10">
      <div className="mx-auto w-full max-w-md rounded-xl border border-line bg-surface p-6 shadow-card">
        <div className="mb-5 flex justify-center">
          <Link to="/"><Logotipo tamanho={40} /></Link>
        </div>
        <h1 className="font-display text-xl font-semibold text-content">Confirmar email</h1>
        <p className="mt-1 text-sm text-muted">
          Introduza o código de confirmação enviado para o seu email.
        </p>
        {erro && <div className="mt-4"><Alerta>{erro}</Alerta></div>}
        {sucesso && (
          <div className="mt-4">
            <Alerta tom="sucesso">{sucesso}</Alerta>
            <div className="mt-3 flex items-center gap-2 text-sm text-muted">
              <CheckCircle2 className="h-4 w-4 text-mint-600" /> Receberá uma notificação quando for aprovado.
            </div>
          </div>
        )}
        {!sucesso && (
          <form onSubmit={confirmar} className="mt-5 space-y-4">
            <Campo etiqueta="Código de confirmação" required value={token} onChange={(e) => setToken(e.target.value)} />
            <Botao type="submit" bloco carregando={aSubmeter} icone={<Mail className="h-4 w-4" />}>
              {aSubmeter ? "A confirmar…" : "Confirmar email"}
            </Botao>
          </form>
        )}
      </div>
      <RodapeInstitucional />
    </div>
  );
}
