import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Eye, EyeOff, KeyRound, LockKeyhole, ShieldCheck } from "lucide-react";
import { ErroApi } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Alerta, Botao, Campo } from "../components/ui";
import Logotipo from "../components/Logotipo";
import RodapeInstitucional from "../components/RodapeInstitucional";

export default function AdminEntrar() {
  const { sessao, entrar } = useAuth();
  const navegar = useNavigate();
  const [email, setEmail] = useState("");
  const [palavraPasse, setPalavraPasse] = useState("");
  const [codigoMfa, setCodigoMfa] = useState("");
  const [mfaNecessario, setMfaNecessario] = useState(false);
  const [mostrarPasse, setMostrarPasse] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aSubmeter, setASubmeter] = useState(false);

  useEffect(() => {
    if (sessao?.ambito === "plataforma") navegar("/fs-admin", { replace: true });
  }, [sessao, navegar]);

  const submeter = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErro(null);
    setASubmeter(true);
    try {
      const nova = await entrar(email, palavraPasse, "plataforma", mfaNecessario ? codigoMfa : undefined);
      navegar(nova.ambito === "plataforma" ? "/fs-admin" : "/entrar", { replace: true });
    } catch (falha) {
      const api = falha instanceof ErroApi ? falha : null;
      const codigo = api?.detalhes?.codigo;
      if (codigo === "MFA_NECESSARIO") {
        setMfaNecessario(true);
        setErro("Introduza o código de 6 dígitos da sua aplicação autenticadora.");
      } else if (codigo === "MFA_INVALIDO") {
        setErro("Código de autenticação inválido. Tente novamente.");
      } else if (codigo === "ACESSO_RESTRITO") {
        setErro("Acesso restrito à administração da FS TRADING. A conta não tem perfil de plataforma activo.");
      } else if (codigo === "BOOTSTRAP_INDISPONIVEL") {
        setErro("O registo inicial não está disponível. Contacte a FS TRADING.");
      } else if (api?.message) {
        setErro(api.message);
      } else if (api?.status === 401) {
        setErro("Credenciais inválidas ou sessão expirada. Verifique o e-mail e a palavra-passe.");
      } else if (api?.status === 403) {
        setErro("Conta sem permissões de administração ou acesso desactivado.");
      } else if (api?.status === 404) {
        setErro("Conta não encontrada. Contacte a FS TRADING.");
      } else if (api?.status === 0) {
        setErro("Falha de comunicação com o servidor. Verifique a ligação.");
      } else {
        setErro("Não foi possível iniciar a sessão de administração.");
      }
    } finally {
      setASubmeter(false);
    }
  };

  return (
    <div className="admin-shell min-h-screen text-white">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-5 sm:px-8">
        <Link to="/" className="inline-flex items-center gap-2 text-sm text-sky-100/75 transition hover:text-white">
          <ArrowLeft className="h-4 w-4" /> Voltar ao site
        </Link>
        <span className="rounded-full border border-admin-green/25 bg-admin-green/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-admin-lime">
          FS TRADING · Control Center
        </span>
      </div>

      <main className="mx-auto grid min-h-[calc(100vh-92px)] max-w-7xl items-center gap-8 px-4 pb-12 sm:px-8 lg:grid-cols-[1.1fr_.9fr]">
        <section className="admin-sidebar relative overflow-hidden rounded-[28px] border border-white/10 p-7 shadow-[0_40px_120px_-50px_rgba(0,184,121,.35)] sm:p-10">
          <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-admin-green/15 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-28 -left-16 h-72 w-72 rounded-full bg-admin-lime/10 blur-3xl" />
          <div className="relative">
            <Logotipo tamanho={62} tom="claro" />
            <p className="mt-8 text-[11px] font-semibold uppercase tracking-[0.22em] text-admin-lime">
              Administração global
            </p>
            <h1 className="mt-3 max-w-xl font-display text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
              O controlo da plataforma LUGAFARMA, num espaço reservado à FS TRADING.
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-admin-text">
              Farmácias, subscrições, licenças, suporte e segurança da plataforma. Sem acesso automático
              aos dados clínicos, fiscais ou operacionais das farmácias.
            </p>

            <div className="mt-8 grid gap-3 sm:grid-cols-2">
              {[
                ["Isolamento por tenant", "Cada farmácia mantém os seus dados separados."],
                ["Acesso excepcional", "Autorizado, temporário e auditado."],
                ["Sessão curta", "A administração expira ao fim de 4 horas."],
                ["MFA opcional", "Compatível com aplicações autenticadoras TOTP."],
              ].map(([titulo, detalhe]) => (
                <div key={titulo} className="rounded-xl border border-white/10 bg-white/[.045] px-3.5 py-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <ShieldCheck className="h-3.5 w-3.5 text-admin-lime" /> {titulo}
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-admin-text">{detalhe}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="admin-shell admin-glass rounded-[28px] border border-line p-6 text-content shadow-pop sm:p-8">
          <div className="mb-6 flex items-start gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-admin-green/15 text-admin-green">
              <LockKeyhole className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-display text-2xl font-semibold text-content">Entrar na administração</h2>
              <p className="mt-1 text-sm text-muted">Conta FS TRADING provisionada. Não há registo público.</p>
            </div>
          </div>

          {erro && <Alerta tom={mfaNecessario ? "info" : "erro"}>{erro}</Alerta>}

          <form onSubmit={submeter} className="mt-5 space-y-4">
            <Campo
              etiqueta="E-mail institucional"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(evento) => setEmail(evento.target.value)}
              placeholder="nome@fstrading.ao"
            />
            <div className="relative">
              <Campo
                etiqueta="Palavra-passe"
                type={mostrarPasse ? "text" : "password"}
                autoComplete="current-password"
                required
                value={palavraPasse}
                onChange={(evento) => setPalavraPasse(evento.target.value)}
                placeholder="••••••••••"
              />
              <button
                type="button"
                onClick={() => setMostrarPasse((valor) => !valor)}
                className="absolute right-3 top-[34px] text-muted transition hover:text-content"
                aria-label={mostrarPasse ? "Ocultar palavra-passe" : "Mostrar palavra-passe"}
              >
                {mostrarPasse ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            {mfaNecessario && (
              <Campo
                etiqueta="Código de autenticação"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                value={codigoMfa}
                onChange={(evento) => setCodigoMfa(evento.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="000000"
                ajuda="Código de 6 dígitos da aplicação autenticadora."
              />
            )}

            <div className="flex items-center justify-between text-sm">
              <Link to="/recuperar" className="font-medium text-admin-green hover:underline">
                Recuperar palavra-passe
              </Link>
              <Link to="/entrar" className="text-muted hover:text-content">
                Portal da farmácia
              </Link>
            </div>

            <Botao type="submit" carregando={aSubmeter} className="w-full">
              {aSubmeter ? "A validar…" : mfaNecessario ? "Validar código e entrar" : "Entrar no portal FS"}
            </Botao>
          </form>

          <div className="mt-6 flex items-start gap-2 rounded-xl border border-line bg-surface-2 px-3 py-3 text-[11px] leading-relaxed text-muted">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-admin-green" />
            <p>
              O acesso é registado na auditoria. Se a sua conta tiver MFA activa, o código é pedido depois
              da palavra-passe. Nunca partilhe códigos ou palavras-passe.
            </p>
          </div>
        </section>
      </main>
      <RodapeInstitucional />
    </div>
  );
}
