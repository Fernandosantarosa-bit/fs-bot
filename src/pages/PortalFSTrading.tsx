import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, Eye, EyeOff, LockKeyhole, Mail, UserPlus } from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Alerta, Botao, Campo } from "../components/ui";
import Logotipo from "../components/Logotipo";
import RodapeInstitucional from "../components/RodapeInstitucional";

export default function PortalFSTrading() {
  const { sessao, entrar } = useAuth();
  const navegar = useNavigate();
  const [params] = useSearchParams();
  const [aba, setAba] = useState<"entrar" | "registar">(params.get("aba") === "registar" ? "registar" : "entrar");

  // Login
  const [email, setEmail] = useState("");
  const [palavraPasse, setPalavraPasse] = useState("");
  const [codigoMfa, setCodigoMfa] = useState("");
  const [mfaNecessario, setMfaNecessario] = useState(false);
  const [mostrarPasse, setMostrarPasse] = useState(false);
  const [erroLogin, setErroLogin] = useState<string | null>(null);
  const [aSubmeterLogin, setASubmeterLogin] = useState(false);

  // Registo
  const [rNome, setRNome] = useState("");
  const [rEmail, setREmail] = useState("");
  const [rPasse, setRPasse] = useState("");
  const [rConf, setRConf] = useState("");
  const [rTelefone, setRTelefone] = useState("");
  const [rFuncao, setRFuncao] = useState("");
  const [rJust, setRJust] = useState("");
  const [erroRegisto, setErroRegisto] = useState<string | null>(null);
  const [aSubmeterRegisto, setASubmeterRegisto] = useState(false);
  const [sucessoRegisto, setSucessoRegisto] = useState<string | null>(null);
  const [tokenDev, setTokenDev] = useState<string | null>(null);

  useEffect(() => {
    if (sessao?.ambito === "plataforma") navegar("/fs-admin", { replace: true });
  }, [sessao, navegar]);

  const submeterLogin = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErroLogin(null);
    setASubmeterLogin(true);
    try {
      const nova = await entrar(email, palavraPasse, "plataforma", mfaNecessario ? codigoMfa : undefined);
      navegar(nova.ambito === "plataforma" ? "/fs-admin" : "/entrar", { replace: true });
    } catch (falha) {
      const api = falha instanceof ErroApi ? falha : null;
      const codigo = api?.detalhes?.codigo;
      if (codigo === "MFA_NECESSARIO") {
        setMfaNecessario(true);
        setErroLogin("Introduza o código de 6 dígitos da sua aplicação autenticadora.");
      } else if (codigo === "MFA_INVALIDO") {
        setErroLogin("Código de autenticação inválido. Tente novamente.");
      } else if (codigo === "ACESSO_RESTRITO") {
        setErroLogin("Acesso restrito à administração da FS TRADING. A conta não tem perfil de plataforma activo.");
      } else if (api?.message) setErroLogin(api.message);
      else if (api?.status === 401) setErroLogin("Credenciais inválidas ou sessão expirada.");
      else if (api?.status === 403) setErroLogin("Conta sem permissões de administração, pendente de aprovação ou desactivada.");
      else if (api?.status === 405) setErroLogin("Serviço de autenticação indisponível neste endereço. Contacte o suporte da FS TRADING.");
      else setErroLogin("Não foi possível iniciar a sessão.");
    } finally {
      setASubmeterLogin(false);
    }
  };

  const submeterRegisto = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErroRegisto(null);
    setSucessoRegisto(null);
    setTokenDev(null);
    if (rPasse !== rConf) {
      setErroRegisto("A confirmação da palavra-passe não coincide.");
      return;
    }
    setASubmeterRegisto(true);
    try {
      const resposta = await pedir<{ dados: { pedido: { id: string; email: string }; token_confirmacao?: string; email: { enviado: boolean; motivo?: string } } }>(
        "/auth/registo-fs",
        { metodo: "POST", corpo: { nome: rNome, email: rEmail, palavraPasse: rPasse, confirmacaoPalavraPasse: rConf, telefone: rTelefone || undefined, funcaoPretendida: rFuncao || undefined, justificacao: rJust || undefined } },
      );
      setSucessoRegisto("Pedido recebido. Confirme o seu endereço de email para prosseguir.");
      if (resposta.dados?.token_confirmacao) setTokenDev(resposta.dados.token_confirmacao);
    } catch (falha) {
      setErroRegisto(falha instanceof ErroApi ? falha.message : "Não foi possível efectuar o registo.");
    } finally {
      setASubmeterRegisto(false);
    }
  };

  return (
    <div className="min-h-screen bg-navy-950 text-white">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-5 sm:px-8">
        <Link to="/" className="inline-flex items-center gap-2 text-sm text-sky-100/75 transition hover:text-white">
          <ArrowLeft className="h-4 w-4" /> Voltar ao site
        </Link>
        <span className="rounded-full border border-white/15 bg-white/[.06] px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-mint-300">
          FS TRADING · Plataforma
        </span>
      </div>

      <main className="mx-auto max-w-2xl px-4 pb-12 sm:px-8">
        <div className="mb-6 flex justify-center">
          <Logotipo tamanho={52} tom="claro" />
        </div>
        <div className="mb-6 flex rounded-xl border border-white/10 bg-white/[.04] p-1">
          <button
            type="button"
            onClick={() => setAba("entrar")}
            className={`flex-1 rounded-lg px-4 py-2 text-sm font-medium transition ${aba === "entrar" ? "bg-white text-navy-900" : "text-sky-100/70 hover:text-white"}`}
          >
            Iniciar sessão
          </button>
          <button
            type="button"
            onClick={() => setAba("registar")}
            className={`flex-1 rounded-lg px-4 py-2 text-sm font-medium transition ${aba === "registar" ? "bg-white text-navy-900" : "text-sky-100/70 hover:text-white"}`}
          >
            Criar conta
          </button>
        </div>

        {aba === "entrar" && (
          <section className="rounded-[24px] border border-line bg-surface p-6 text-content shadow-pop sm:p-8">
            <div className="mb-5 flex items-start gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-mint-100 text-mint-600">
                <LockKeyhole className="h-5 w-5" />
              </span>
              <div>
                <h2 className="font-display text-2xl font-semibold text-content">Entrar na administração</h2>
                <p className="mt-1 text-sm text-muted">Conta FS TRADING. O acesso é registado na auditoria.</p>
              </div>
            </div>
            {erroLogin && <Alerta tom={mfaNecessario ? "info" : "erro"}>{erroLogin}</Alerta>}
            <form onSubmit={submeterLogin} className="mt-5 space-y-4">
              <Campo etiqueta="E-mail institucional" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nome@fstrading.ao" />
              <div className="relative">
                <Campo etiqueta="Palavra-passe" type={mostrarPasse ? "text" : "password"} required value={palavraPasse} onChange={(e) => setPalavraPasse(e.target.value)} placeholder="••••••••••" />
                <button type="button" onClick={() => setMostrarPasse((v) => !v)} className="absolute right-3 top-[34px] text-muted transition hover:text-content" aria-label={mostrarPasse ? "Ocultar" : "Mostrar"}>
                  {mostrarPasse ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {mfaNecessario && (
                <Campo etiqueta="Código de autenticação" inputMode="numeric" maxLength={6} required value={codigoMfa} onChange={(e) => setCodigoMfa(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="000000" ajuda="Código de 6 dígitos da aplicação autenticadora." />
              )}
              <Botao type="submit" carregando={aSubmeterLogin} className="w-full">
                {aSubmeterLogin ? "A validar…" : mfaNecessario ? "Validar código e entrar" : "Entrar no portal FS"}
              </Botao>
            </form>
            <div className="mt-4 text-center text-sm">
              <Link to="/recuperar" className="font-medium text-mint-600 hover:underline">Recuperar palavra-passe</Link>
            </div>
          </section>
        )}

        {aba === "registar" && (
          <section className="rounded-[24px] border border-line bg-surface p-6 text-content shadow-pop sm:p-8">
            <div className="mb-5 flex items-start gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-mint-100 text-mint-600">
                <UserPlus className="h-5 w-5" />
              </span>
              <div>
                <h2 className="font-display text-2xl font-semibold text-content">Criar conta FS TRADING</h2>
                <p className="mt-1 text-sm text-muted">O registo não concede acesso imediato. O email deve ser confirmado e a candidatura aprovada pelo Super Administrador.</p>
              </div>
            </div>
            {erroRegisto && <Alerta>{erroRegisto}</Alerta>}
            {sucessoRegisto && <Alerta tom="sucesso">{sucessoRegisto}</Alerta>}
            {tokenDev && (
              <Alerta tom="info">
                Ambiente de desenvolvimento: o código de confirmação é apresentado aqui porque o envio de email pode não estar activo. Em produção este código é enviado apenas por email.
                <div className="mt-2 font-mono text-xs break-all">{tokenDev}</div>
                <div className="mt-2">
                  <Link to={`/confirmar-email?token=${tokenDev}`} className="text-mint-600 hover:underline">Confirmar email agora</Link>
                </div>
              </Alerta>
            )}
            <form onSubmit={submeterRegisto} className="mt-5 space-y-4">
              <Campo etiqueta="Nome completo" required value={rNome} onChange={(e) => setRNome(e.target.value)} />
              <Campo etiqueta="Email profissional" type="email" required value={rEmail} onChange={(e) => setREmail(e.target.value)} />
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo etiqueta="Palavra-passe" type="password" required value={rPasse} onChange={(e) => setRPasse(e.target.value)} ajuda="Mínimo 8 caracteres, letras e números." />
                <Campo etiqueta="Confirmar palavra-passe" type="password" required value={rConf} onChange={(e) => setRConf(e.target.value)} />
              </div>
              <Campo etiqueta="Contacto telefónico (opcional)" value={rTelefone} onChange={(e) => setRTelefone(e.target.value)} />
              <Campo etiqueta="Função pretendida (solicitação)" value={rFuncao} onChange={(e) => setRFuncao(e.target.value)} ajuda="Apenas uma solicitação; não atribui privilégios." />
              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted">Justificação / motivo</label>
                <textarea
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-content"
                  rows={3}
                  value={rJust}
                  onChange={(e) => setRJust(e.target.value)}
                />
              </div>
              <Botao type="submit" carregando={aSubmeterRegisto} className="w-full" icone={<Mail className="h-4 w-4" />}>
                {aSubmeterRegisto ? "A submeter…" : "Submeter candidatura"}
              </Botao>
            </form>
            <p className="mt-4 text-xs text-muted">
              Após o registo, receberá um código de confirmação por email. A candidatura só será analisada após a confirmação do email.
            </p>
          </section>
        )}
      </main>
      <RodapeInstitucional />
    </div>
  );
}
