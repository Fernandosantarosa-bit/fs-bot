import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { Alerta, Botao, Campo } from "../components/ui";
import Logotipo from "../components/Logotipo";

export default function PrimeiroAcessoFS() {
  const navegar = useNavigate();
  const [disponivel, setDisponivel] = useState<boolean | null>(null);
  const [motivo, setMotivo] = useState<string | null>(null);

  function mensagemMotivo(m: string | null): string {
    switch (m) {
      case "superadmin_existente":
        return "Já existe um Superadministrador activo. Utilize a recuperação de palavra-passe ou o login normal; não é possível criar outro.";
      case "bootstrap_concluido":
        return "O registo inicial já foi concluído.";
      case "token_nao_configurado":
        return "O código de activação não está configurado no servidor (FS_ADMIN_BOOTSTRAP_TOKEN).";
      case "erro":
        return "Não foi possível verificar o estado do registo inicial.";
      default:
        return "O registo inicial não está disponível.";
    }
  }
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("fstrading362@gmail.com");
  const [palavraPasse, setPalavraPasse] = useState("");
  const [confirmar, setConfirmar] = useState("");
  const [codigo, setCodigo] = useState("");
  const [mostrar, setMostrar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aSubmeter, setASubmeter] = useState(false);

  useEffect(() => {
    pedir<{ disponivel: boolean; motivo: string | null }>("/auth/fs-bootstrap/estado")
      .then((r) => { setDisponivel(r.disponivel); setMotivo(r.motivo); })
      .catch(() => { setDisponivel(false); setMotivo("erro"); });
  }, []);

  const submeter = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    setASubmeter(true);
    try {
      await pedir("/auth/fs-bootstrap", {
        metodo: "POST",
        corpo: {
          nome,
          email,
          palavraPasse,
          confirmarPalavraPasse: confirmar,
          codigoActivacao: codigo,
        },
      });
      navegar("/fs-admin/entrar", { replace: true });
    } catch (falha) {
      const api = falha instanceof ErroApi ? falha : null;
      setErro(api?.message ?? "Não foi possível concluir o registo inicial.");
    } finally {
      setASubmeter(false);
    }
  };

  return (
    <div className="min-h-screen bg-navy-950 text-white">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-5 sm:px-8">
        <Link to="/" className="inline-flex items-center gap-2 text-sm text-sky-100/75 transition hover:text-white">
          <ArrowLeft className="h-4 w-4" /> Voltar ao site
        </Link>
      </div>
      <main className="mx-auto max-w-md px-4 py-12">
        <div className="mb-6 flex justify-center"><Logotipo tamanho={48} tom="claro" /></div>
        <h1 className="text-center font-display text-2xl font-semibold">Criar a primeira conta de Superadministrador</h1>
        {disponivel === false && (
          <div className="mt-6">
            <Alerta>{mensagemMotivo(motivo)}</Alerta>
          </div>
        )}
        {disponivel && (
          <form onSubmit={submeter} className="mt-6 space-y-4">
            <Campo etiqueta="Nome completo" value={nome} onChange={(e) => setNome(e.target.value)} required />
            <Campo etiqueta="E-mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <div className="relative">
              <Campo etiqueta="Palavra-passe" type={mostrar ? "text" : "password"} value={palavraPasse} onChange={(e) => setPalavraPasse(e.target.value)} required />
              <button type="button" onClick={() => setMostrar(!mostrar)} className="absolute right-3 top-9 text-muted">
                {mostrar ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <Campo etiqueta="Confirmar palavra-passe" type={mostrar ? "text" : "password"} value={confirmar} onChange={(e) => setConfirmar(e.target.value)} required />
            <Campo etiqueta="Código de activação inicial" value={codigo} onChange={(e) => setCodigo(e.target.value)} required />
            {erro && <Alerta>{erro}</Alerta>}
            <Botao type="submit" className="w-full" disabled={aSubmeter}>
              {aSubmeter ? "A criar..." : "Criar conta"}
            </Botao>
          </form>
        )}
        <div className="mt-6 flex items-center gap-2 text-xs text-muted">
          <ShieldCheck className="h-3.5 w-3.5 text-mint-600" />
          Apenas para o titular autorizado da FS TRADING.
        </div>
      </main>
    </div>
  );
}
