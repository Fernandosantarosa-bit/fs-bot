import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft, ArrowRight, Eye, EyeOff, LockKeyhole, ShieldCheck,
  Sparkles, UserRound, WifiOff,
} from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Alerta, Botao, Campo, cn } from "../components/ui";
import Logotipo from "../components/Logotipo";
import RodapeInstitucional from "../components/RodapeInstitucional";

type Modo = "entrar" | "registar";

function SelectorModo({ modo, aoMudar }: { modo: Modo; aoMudar: (modo: Modo) => void }) {
  return (
    <div
      role="tablist"
      aria-label="Escolher entre iniciar sessão e criar conta"
      className="relative grid grid-cols-2 rounded-xl border border-line bg-surface-2 p-1"
      onKeyDown={(evento) => {
        if (evento.key === "ArrowRight") {
          evento.preventDefault();
          aoMudar("registar");
          document.getElementById("separador-registar")?.focus();
        }
        if (evento.key === "ArrowLeft") {
          evento.preventDefault();
          aoMudar("entrar");
          document.getElementById("separador-entrar")?.focus();
        }
      }}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-lg bg-surface shadow-card ring-1 ring-line/70",
          "transition-transform duration-300 ease-suave motion-reduce:transition-none",
          modo === "registar" && "translate-x-full",
        )}
      />
      <button
        type="button"
        id="separador-entrar"
        role="tab"
        aria-selected={modo === "entrar"}
        aria-controls="painel-entrar"
        onClick={() => aoMudar("entrar")}
        className={cn(
          "relative z-10 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors duration-200",
          modo === "entrar" ? "text-content" : "text-muted hover:text-content",
        )}
      >
        Iniciar sessão
      </button>
      <button
        type="button"
        id="separador-registar"
        role="tab"
        aria-selected={modo === "registar"}
        aria-controls="painel-registar"
        onClick={() => aoMudar("registar")}
        className={cn(
          "relative z-10 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors duration-200",
          modo === "registar" ? "text-content" : "text-muted hover:text-content",
        )}
      >
        Criar conta
      </button>
    </div>
  );
}

export default function Entrar() {
  const { sessao, entrar, registar } = useAuth();
  const navegar = useNavigate();
  const [parametros] = useSearchParams();
  const [modo, setModo] = useState<Modo>(parametros.get("registo") === "1" ? "registar" : "entrar");
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);
  const [aSubmeterLogin, setASubmeterLogin] = useState(false);
  const [aSubmeterRegisto, setASubmeterRegisto] = useState(false);
  const [mostrarPasseLogin, setMostrarPasseLogin] = useState(false);
  const [mostrarPasseRegisto, setMostrarPasseRegisto] = useState(false);
  const [manterSessao, setManterSessao] = useState(true);

  const [emailLogin, setEmailLogin] = useState("");
  const [passeLogin, setPasseLogin] = useState("");

  const [empresaNome, setEmpresaNome] = useState("");
  const [nif, setNif] = useState("");
  const [nome, setNome] = useState("");
  const [emailRegisto, setEmailRegisto] = useState("");
  const [telefone, setTelefone] = useState("");
  const [passeRegisto, setPasseRegisto] = useState("");
  const [passeConfirmacao, setPasseConfirmacao] = useState("");
  const [aceitoTermos, setAceitoTermos] = useState(false);
  const [aMostrarSucesso, setAMostrarSucesso] = useState(false);
  const [pendenteConfirmacao, setPendenteConfirmacao] = useState(false);
  const [aReenviarConfirmacao, setAReenviarConfirmacao] = useState(false);

  useEffect(() => {
    if (sessao && !aMostrarSucesso) {
      navegar(sessao.ambito === "plataforma" ? "/fs-admin" : "/app", { replace: true });
    }
  }, [sessao, navegar, aMostrarSucesso]);

  const mudarModo = (novo: Modo) => {
    setModo(novo);
    setErro(null);
    setSucesso(null);
    setPendenteConfirmacao(false);
  };

  const submeterLogin = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErro(null);
    setSucesso(null);
    setASubmeterLogin(true);
    try {
      const sessao = await entrar(emailLogin, passeLogin, "farmacia", undefined, manterSessao);
      navegar(sessao.ambito === "plataforma" ? "/fs-admin" : "/app", { replace: true });
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível concluir o pedido.");
    } finally {
      setASubmeterLogin(false);
    }
  };

  const reenviarConfirmacao = async () => {
    setAReenviarConfirmacao(true);
    setErro(null);
    try {
      await pedir("/auth/reenviar-confirmacao", { metodo: "POST", corpo: { email: emailRegisto } });
      setSucesso("Novo código enviado. Verifique a sua caixa de correio.");
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível reenviar.");
    } finally {
      setAReenviarConfirmacao(false);
    }
  };

  const submeterRegisto = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErro(null);
    setSucesso(null);
    if (passeRegisto.length < 8 || !/[A-Za-z]/.test(passeRegisto) || !/\d/.test(passeRegisto)) {
      setErro("A palavra-passe deve ter pelo menos 8 caracteres, incluindo letras e números.");
      return;
    }
    if (passeRegisto !== passeConfirmacao) {
      setErro("As palavras-passe não coincidem.");
      return;
    }
    if (!aceitoTermos) {
      setErro("Tem de aceitar os termos e a política de privacidade.");
      return;
    }
    setASubmeterRegisto(true);
    try {
      const resultado = await registar({
        empresaNome,
        nome,
        email: emailRegisto,
        palavraPasse: passeRegisto,
        nif: nif || undefined,
        telefone: telefone || undefined,
      });
      if ((resultado as any)?.pendente_confirmacao) {
        const token = (resultado as any)?.token_confirmacao;
        setAMostrarSucesso(true);
        setPendenteConfirmacao(true);
        setSucesso(
          "Conta criada. Confirme o seu email para activar a conta. Verifique a sua caixa de correio."
            + (token ? ` (Desenvolvimento: código ${token})` : ""),
        );
        return;
      }
      const sessao = resultado as any;
      setAMostrarSucesso(true);
      setSucesso("Conta criada com sucesso. A abrir o painel da sua farmácia…");
      window.setTimeout(
        () => navegar(sessao.ambito === "plataforma" ? "/fs-admin" : "/app", { replace: true }),
        750,
      );
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível concluir o pedido.");
    } finally {
      setASubmeterRegisto(false);
    }
  };

  return (
    <div className="min-h-screen bg-app">
      <div className="mx-auto grid min-h-screen w-full max-w-[1500px] lg:grid-cols-[1.02fr_.98fr]">
        {/* Painel institucional: visível apenas onde há espaço para respirar. */}
        <aside className="relative hidden overflow-hidden bg-navy-950 p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-14">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(100%_75%_at_15%_0%,#1B5607_0%,#071108_55%,#030603_100%)]" />
          <div className="pointer-events-none absolute -right-28 top-1/4 h-80 w-80 rounded-full bg-mint-500/20 blur-[110px]" />
          <div className="pointer-events-none absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-sky-500/15 blur-[120px]" />

          <div className="relative">
            <Link to="/" aria-label="LUGAFARMA — página inicial">
              <Logotipo tamanho={68} tom="claro" />
            </Link>
            <p className="mt-10 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[.06] px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-mint-200">
              <Sparkles className="h-3.5 w-3.5" /> Gestão farmacêutica inteligente
            </p>
            <h1 className="mt-5 max-w-xl font-display text-4xl font-semibold leading-[1.08] tracking-tight xl:text-5xl">
              A sua farmácia,
              <span className="block bg-gradient-to-r from-mint-300 via-sky-200 to-white bg-clip-text text-transparent">
                mais organizada.
              </span>
            </h1>
            <p className="mt-5 max-w-lg text-sm leading-relaxed text-sky-100/65 xl:text-base">
              Stock por lote, POS, facturação, compras e indicadores reais num único espaço.
              A plataforma da FS TRADING para farmácias angolanas.
            </p>
          </div>

          <div className="relative mt-10 grid gap-3 sm:grid-cols-2">
            {[
              [ShieldCheck, "Isolamento por farmácia", "Cada empresa com os seus próprios dados."],
              [LockKeyhole, "Acesso por perfil", "Permissões verificadas no servidor."],
              [WifiOff, "Operação offline", "Vendas pendentes sincronizadas com segurança."],
              [Sparkles, "LUGAFARMA IA", "Informação real, sem dados inventados."],
            ].map(([Icone, titulo, detalhe]) => (
              <div key={String(titulo)} className="rounded-xl border border-white/10 bg-white/[.045] px-3.5 py-3 backdrop-blur-sm">
                <p className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Icone className="h-3.5 w-3.5 text-mint-300" /> {String(titulo)}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-sky-100/55">{String(detalhe)}</p>
              </div>
            ))}
          </div>

          <p className="relative mt-10 text-[11px] uppercase tracking-[0.18em] text-sky-100/30">
            Uma solução da FS TRADING — Soluções Inteligentes
          </p>
        </aside>

        <main className="flex min-w-0 items-center justify-center px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
          <div className="w-full max-w-[520px]">
            <div className="mb-6 flex items-center justify-between gap-4">
              <Link to="/" className="inline-flex items-center gap-2 text-xs font-medium text-muted transition hover:text-content">
                <ArrowLeft className="h-4 w-4" /> Voltar ao site
              </Link>
              <Link to="/" aria-label="LUGAFARMA — página inicial" className="lg:hidden">
                <Logotipo tamanho={34} tom="claro" />
              </Link>
              <span className="hidden items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-mint-600 sm:flex">
                <ShieldCheck className="h-3.5 w-3.5" /> Acesso seguro
              </span>
            </div>

            <div className="rounded-2xl border border-line bg-surface p-5 shadow-pop sm:p-7">
              <div className="mb-5 flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-mint-100 text-mint-600 dark:bg-mint-500/15 dark:text-mint-300">
                  {modo === "entrar" ? <LockKeyhole className="h-5 w-5" /> : <UserRound className="h-5 w-5" />}
                </span>
                <div>
                  <h2 className="font-display text-xl font-semibold tracking-tight text-content">
                    {modo === "entrar" ? "Iniciar sessão" : "Criar conta"}
                  </h2>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted">
                    {modo === "entrar"
                      ? "Entre no painel da sua farmácia para continuar."
                      : "Registe a farmácia e comece a operar com dados reais."}
                  </p>
                </div>
              </div>

              <SelectorModo modo={modo} aoMudar={mudarModo} />

              <div className="mt-5" aria-live="polite">
                {erro && <Alerta>{erro}</Alerta>}
                {sucesso && (
                  <div className="space-y-2">
                    <Alerta tom="sucesso">{sucesso}</Alerta>
                    {pendenteConfirmacao && (
                      <button
                        type="button"
                        onClick={reenviarConfirmacao}
                        disabled={aReenviarConfirmacao}
                        className="text-xs font-semibold text-mint-600 transition hover:text-mint-500 hover:underline disabled:opacity-50"
                      >
                        {aReenviarConfirmacao ? "A reenviar…" : "Reenviar confirmação"}
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="relative mt-5 overflow-hidden">
                {modo === "entrar" ? (
                  <section
                    id="painel-entrar"
                    role="tabpanel"
                    aria-labelledby="separador-entrar"
                    className="animate-form-esquerda"
                  >
                    <form onSubmit={submeterLogin} className="space-y-4">
                      <Campo
                        etiqueta="E-mail"
                        name="email"
                        type="email"
                        autoComplete="username"
                        required
                        value={emailLogin}
                        onChange={(evento) => setEmailLogin(evento.target.value)}
                        placeholder="nome@farmacia.ao"
                      />
                      <div className="relative">
                        <Campo
                          etiqueta="Palavra-passe"
                          name="password"
                          type={mostrarPasseLogin ? "text" : "password"}
                          autoComplete="current-password"
                          required
                          value={passeLogin}
                          onChange={(evento) => setPasseLogin(evento.target.value)}
                          placeholder="••••••••"
                          className="pr-11"
                        />
                        <button
                          type="button"
                          onClick={() => setMostrarPasseLogin((valor) => !valor)}
                          className="absolute right-3 top-[34px] rounded-md p-1 text-muted transition hover:bg-surface-3 hover:text-content"
                          aria-label={mostrarPasseLogin ? "Ocultar palavra-passe" : "Mostrar palavra-passe"}
                        >
                          {mostrarPasseLogin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <label className="flex cursor-pointer items-center gap-2 text-muted">
                          <input
                            type="checkbox"
                            checked={manterSessao}
                            onChange={(evento) => setManterSessao(evento.target.checked)}
                            className="h-4 w-4 rounded border-line accent-mint-600"
                          />
                          Manter sessão iniciada
                        </label>
                        <Link to="/recuperar" className="font-semibold text-mint-600 transition hover:text-mint-500 hover:underline">
                          Recuperar palavra-passe
                        </Link>
                      </div>

                      <Botao type="submit" bloco carregando={aSubmeterLogin} className="h-11 rounded-xl">
                        {aSubmeterLogin ? "A entrar…" : "Entrar"}
                        {!aSubmeterLogin && <ArrowRight className="h-4 w-4" />}
                      </Botao>
                    </form>
                  </section>
                ) : (
                  <section
                    id="painel-registar"
                    role="tabpanel"
                    aria-labelledby="separador-registar"
                    className="animate-form-direita"
                  >
                    <form onSubmit={submeterRegisto} className="space-y-3.5">
                      <Campo
                        etiqueta="Nome da farmácia ou empresa"
                        name="empresaNome"
                        required
                        value={empresaNome}
                        onChange={(evento) => setEmpresaNome(evento.target.value)}
                        placeholder="Ex.: Farmácia Central"
                      />
                      <Campo
                        etiqueta="NIF (opcional)"
                        name="nif"
                        value={nif}
                        onChange={(evento) => setNif(evento.target.value)}
                        placeholder="NIF da empresa"
                      />
                      <Campo
                        etiqueta="Nome completo do responsável"
                        name="nome"
                        autoComplete="name"
                        required
                        value={nome}
                        onChange={(evento) => setNome(evento.target.value)}
                        placeholder="Nome do responsável"
                      />
                      <Campo
                        etiqueta="E-mail empresarial"
                        name="email-registo"
                        type="email"
                        autoComplete="email"
                        required
                        value={emailRegisto}
                        onChange={(evento) => setEmailRegisto(evento.target.value)}
                        placeholder="nome@farmacia.ao"
                      />
                      <Campo
                        etiqueta="Contacto telefónico"
                        name="telefone"
                        type="tel"
                        autoComplete="tel"
                        value={telefone}
                        onChange={(evento) => setTelefone(evento.target.value)}
                        placeholder="+244 9xx xxx xxx"
                      />
                      <div className="grid gap-3.5 sm:grid-cols-2">
                        <div className="relative">
                          <Campo
                            etiqueta="Palavra-passe"
                            name="password-registo"
                            type={mostrarPasseRegisto ? "text" : "password"}
                            autoComplete="new-password"
                            required
                            value={passeRegisto}
                            onChange={(evento) => setPasseRegisto(evento.target.value)}
                            placeholder="••••••••"
                            ajuda="Mínimo 8 caracteres, com letras e números."
                            className="pr-11"
                          />
                          <button
                            type="button"
                            onClick={() => setMostrarPasseRegisto((valor) => !valor)}
                            className="absolute right-3 top-[34px] rounded-md p-1 text-muted transition hover:bg-surface-3 hover:text-content"
                            aria-label={mostrarPasseRegisto ? "Ocultar palavra-passe" : "Mostrar palavra-passe"}
                          >
                            {mostrarPasseRegisto ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                        <Campo
                          etiqueta="Confirmar palavra-passe"
                          name="passwordConfirm"
                          type="password"
                          autoComplete="new-password"
                          required
                          value={passeConfirmacao}
                          onChange={(evento) => setPasseConfirmacao(evento.target.value)}
                          placeholder="••••••••"
                        />
                      </div>

                      <label className="flex cursor-pointer items-start gap-2 text-xs leading-relaxed text-muted">
                        <input
                          type="checkbox"
                          checked={aceitoTermos}
                          onChange={(evento) => setAceitoTermos(evento.target.checked)}
                          className="mt-0.5 h-4 w-4 rounded border-line accent-mint-600"
                        />
                        <span>
                          Aceito os{" "}
                          <Link to="/termos" className="font-semibold text-mint-600 hover:underline">termos de utilização</Link>
                          {" "}e a{" "}
                          <Link to="/privacidade" className="font-semibold text-mint-600 hover:underline">política de privacidade</Link>.
                        </span>
                      </label>

                      <Botao
                        type="submit"
                        bloco
                        carregando={aSubmeterRegisto}
                        disabled={!aceitoTermos}
                        className="h-11 rounded-xl"
                      >
                        {aSubmeterRegisto ? "A criar conta…" : "Criar conta"}
                        {!aSubmeterRegisto && <ArrowRight className="h-4 w-4" />}
                      </Botao>
                    </form>
                  </section>
                )}
              </div>
            </div>

            <div className="mt-5 flex flex-col items-center gap-2 text-center text-[11px] text-muted">
              <p className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-mint-600" />
                Dados isolados por empresa · Perfis definidos no servidor · Auditoria permanente
              </p>
            </div>
          </div>
        </main>
      </div>
      <RodapeInstitucional />
    </div>
  );
}
