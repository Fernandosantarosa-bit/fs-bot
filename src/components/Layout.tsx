import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Bell, ChevronDown, ChevronLeft, CloudUpload, HelpCircle, LogOut, Menu, Moon, Search, Sun, Wifi, WifiOff, X,
} from "lucide-react";
import { useAuth } from "../lib/auth";
import { pedir } from "../lib/api";
import { ETIQUETAS_PAPEL } from "../lib/format";
import { chaveDispositivo, contarFila, lerFila, removerDaFila, type OperacaoPendente } from "../lib/offline";
import { useTema } from "../lib/tema";
import { NAVEGACAO } from "../lib/navegacao";
import { cn } from "./ui";
import PaletaComandos from "./CommandPalette";
import Logotipo from "./Logotipo";
import RodapeInstitucional from "./RodapeInstitucional";
import AssistenteFlutuante from "./AssistenteFlutuante";

interface Alerta {
  id: string;
  tom: "erro" | "aviso" | "info";
  titulo: string;
  detalhe: string;
  para: string;
}

interface RespostaPainel {
  produtos: { stock_baixo: number; disponiveis: number };
  validades: { expirados: number; a_expirar: number };
  vendas_dia: { documentos: number };
}

export default function Layout() {
  const { sessao, sair, temPermissao, mudarFilial } = useAuth();
  const { aplicado, alternar } = useTema();
  const navegar = useNavigate();
  const localizacao = useLocation();

  const [menuAberto, setMenuAberto] = useState(false);
  const [recolhido, setRecolhido] = useState(() => {
    try {
      return localStorage.getItem("farmgest-menu-recolhido") === "1";
    } catch {
      return false;
    }
  });
  const [online, setOnline] = useState(() => navigator.onLine);
  const [pendentes, setPendentes] = useState(0);
  const [aSincronizar, setASincronizar] = useState(false);
  const [avisoSync, setAvisoSync] = useState<string | null>(null);
  const [paletaAberta, setPaletaAberta] = useState(false);
  const [notificacoesAbertas, setNotificacoesAbertas] = useState(false);
  const [alertas, setAlertas] = useState<Alerta[]>([]);
  const [avisosSistema, setAvisosSistema] = useState<{ id: string; titulo: string; conteudo: string; tipo: string }[]>([]);
  const [alertaSubscricao, setAlertaSubscricao] = useState<string | null>(null);
  const [bannerTrial, setBannerTrial] = useState<{ texto: string; tom: "info" | "aviso" | "erro"; restante?: string } | null>(null);

  const actualizarPendentes = useCallback(() => {
    contarFila().then(setPendentes).catch(() => undefined);
  }, []);

  const sincronizar = useCallback(async () => {
    if (!navigator.onLine) return;
    const fila: OperacaoPendente[] = await lerFila();
    if (fila.length === 0) return;
    setASincronizar(true);
    try {
      const resposta = await pedir<{
        aplicadas: number;
        conflitos: number;
        resultados: { operacaoId: string; estado: string }[];
      }>("/sync/operacoes", {
        metodo: "POST",
        corpo: {
          dispositivo: { identificador: chaveDispositivo(), nome: "Navegador", plataforma: navigator.platform },
          operacoes: fila.map((operacao) => ({
            operacaoId: operacao.operacaoId,
            filialId: operacao.filialId,
            caixaId: operacao.caixaId,
            clienteId: operacao.clienteId,
            itens: operacao.itens,
            pagamentos: operacao.pagamentos,
            descontoCentavos: operacao.descontoCentavos,
          })),
        },
      });
      const concluidas = resposta.resultados.filter((r) => r.estado === "aplicada" || r.estado === "duplicada");
      for (const resultado of concluidas) await removerDaFila(resultado.operacaoId);
      setAvisoSync(
        resposta.conflitos > 0
          ? `${resposta.aplicadas} operação(ões) sincronizada(s), ${resposta.conflitos} em conflito.`
          : `${resposta.aplicadas} operação(ões) sincronizada(s) com sucesso.`,
      );
      window.setTimeout(() => setAvisoSync(null), 6000);
    } catch {
      setAvisoSync("Não foi possível sincronizar agora. As vendas pendentes permanecem guardadas.");
      window.setTimeout(() => setAvisoSync(null), 6000);
    } finally {
      setASincronizar(false);
      actualizarPendentes();
    }
  }, [actualizarPendentes]);

  useEffect(() => {
    actualizarPendentes();
    const aoFicarOnline = () => {
      setOnline(true);
      void sincronizar();
    };
    const aoFicarOffline = () => setOnline(false);
    const aoEnfileirar = () => actualizarPendentes();
    window.addEventListener("online", aoFicarOnline);
    window.addEventListener("offline", aoFicarOffline);
    window.addEventListener("farmgest:fila", aoEnfileirar);
    const intervalo = window.setInterval(() => {
      if (navigator.onLine) void sincronizar();
    }, 60000);
    return () => {
      window.removeEventListener("online", aoFicarOnline);
      window.removeEventListener("offline", aoFicarOffline);
      window.removeEventListener("farmgest:fila", aoEnfileirar);
      window.clearInterval(intervalo);
    };
  }, [actualizarPendentes, sincronizar]);

  const carregarAlertas = useCallback(async () => {
    if (!temPermissao("dashboard:ler")) return;
    try {
      const painel = await pedir<RespostaPainel>("/painel");
      const lista: Alerta[] = [];
      if (painel.validades.expirados > 0) {
        lista.push({
          id: "expirados",
          tom: "erro",
          titulo: `${painel.validades.expirados} lote(s) expirado(s)`,
          detalhe: "Existem lotes fora da validade registados na empresa.",
          para: "/app/lotes",
        });
      }
      if (painel.validades.a_expirar > 0) {
        lista.push({
          id: "a-expirar",
          tom: "aviso",
          titulo: `${painel.validades.a_expirar} lote(s) expiram em 60 dias`,
          detalhe: "Priorize a dispensa destes lotes para reduzir perdas.",
          para: "/app/lotes",
        });
      }
      if (painel.produtos.stock_baixo > 0) {
        lista.push({
          id: "stock",
          tom: "aviso",
          titulo: `${painel.produtos.stock_baixo} produto(s) em stock mínimo`,
          detalhe: "Reveja as reposições junto dos fornecedores.",
          para: "/app/stock",
        });
      }
      if (painel.vendas_dia.documentos > 0) {
        lista.push({
          id: "vendas",
          tom: "info",
          titulo: `${painel.vendas_dia.documentos} venda(s) registada(s) hoje`,
          detalhe: "Consulte os documentos emitidos no módulo de facturação.",
          para: "/app/faturacao",
        });
      }
      setAlertas(lista);
    } catch {
      /* sem dados de painel: nao apresentar notificacoes */
    }
  }, [temPermissao]);

  useEffect(() => {
    void carregarAlertas();
    const intervalo = window.setInterval(() => void carregarAlertas(), 120000);
    return () => window.clearInterval(intervalo);
  }, [carregarAlertas]);

  useEffect(() => {
    let cancelado = false;
    pedir<{ id: string; titulo: string; conteudo: string; tipo: string }[]>("/avisos")
      .then((lista) => {
        if (!cancelado) setAvisosSistema(Array.isArray(lista) ? lista : []);
      })
      .catch(() => undefined);
    return () => {
      cancelado = true;
    };
  }, []);

  useEffect(() => {
    if (!temPermissao("configuracoes:ler")) return;
    let cancelado = false;
    pedir<{ dados: { subscricao: { estado: string; fim?: string | null } | null } }>("/subscricoes/actual")
      .then((r) => {
        if (cancelado) return;
        const s = r?.dados?.subscricao;
        if (!s) return;
        if (s.estado === "suspensa_pagamento") setAlertaSubscricao("A assinatura está suspensa por falta de pagamento. Regularize para reactivar.");
        else if (s.estado === "expirada") setAlertaSubscricao("A assinatura expirou. Renove para manter o acesso.");
        else if (s.fim) {
          const dias = Math.ceil((new Date(s.fim).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
          if (dias <= 7 && dias >= 0) setAlertaSubscricao(`A assinatura vence em ${dias} dia(s). Renove atempadamente.`);
        }
      })
      .catch(() => undefined);
    return () => { cancelado = true; };
  }, [temPermissao]);

  // Banner de período experimental / assinatura
  useEffect(() => {
    if (!temPermissao("configuracoes:ler")) return;
    let cancelado = false;
    const calcular = async () => {
      try {
        const r = await pedir<{ dados: { subscricao: any } }>("/subscricoes/actual");
        if (cancelado) return;
        const s = r?.dados?.subscricao;
        const empresa = sessao?.empresa;
        // Verificar trial
        const trialFim = (empresa as any)?.trial_fim;
        if (trialFim && (!s || s.estado !== "activa")) {
          const fim = new Date(trialFim);
          const agora = new Date();
          const diff = fim.getTime() - agora.getTime();
          if (diff <= 0) {
            setBannerTrial({ texto: "O seu período experimental terminou. Escolha um pacote para reativar o acesso.", tom: "erro" });
            return;
          }
          const dias = Math.floor(diff / (1000 * 60 * 60 * 24));
          const horas = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
          const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
          const restante = `${dias}d ${horas}h ${mins}m`;
          if (dias >= 4) {
            setBannerTrial({ texto: "Bem-vindo ao LUGAFARMA! Está a utilizar o período experimental gratuito de 5 dias.", tom: "info", restante });
          } else if (dias >= 2) {
            setBannerTrial({ texto: `Atenção! Faltam ${dias} dias para terminar o seu período gratuito.`, tom: "aviso", restante });
          } else if (dias === 1) {
            setBannerTrial({ texto: "O seu período experimental termina amanhã. Escolha um pacote para continuar a utilizar o LUGAFARMA.", tom: "aviso", restante });
          } else if (horas > 0) {
            setBannerTrial({ texto: `Atenção! Faltam ${horas} horas para terminar o seu período experimental.`, tom: "erro", restante });
          } else {
            setBannerTrial({ texto: "Último dia! O seu acesso gratuito termina hoje.", tom: "erro", restante });
          }
          return;
        }
        // Assinatura activa
        if (s && s.estado === "activa" && s.fim) {
          const fim = new Date(s.fim);
          const agora = new Date();
          const diff = fim.getTime() - agora.getTime();
          const dias = Math.ceil(diff / (1000 * 60 * 60 * 24));
          if (dias <= 3 && dias >= 0) {
            setBannerTrial({ texto: `A sua assinatura do plano ${s.plano_nome ?? ""} vence em ${dias} dia(s). Renove atempadamente.`, tom: "aviso", restante: `${dias} dias` });
          } else {
            setBannerTrial(null);
          }
        } else {
          setBannerTrial(null);
        }
      } catch {
        // ignore
      }
    };
    void calcular();
    const intervalo = setInterval(() => void calcular(), 60000);
    return () => { cancelado = true; clearInterval(intervalo); };
  }, [temPermissao, sessao]);

  useEffect(() => {
    const aoTeclar = (evento: KeyboardEvent) => {
      if ((evento.metaKey || evento.ctrlKey) && evento.key.toLowerCase() === "k") {
        evento.preventDefault();
        setPaletaAberta((aberto) => !aberto);
      }
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, []);

  useEffect(() => {
    setMenuAberto(false);
    setNotificacoesAbertas(false);
  }, [localizacao.pathname]);

  useEffect(() => {
    try {
      localStorage.setItem("farmgest-menu-recolhido", recolhido ? "1" : "0");
    } catch {
      /* armazenamento indisponivel */
    }
  }, [recolhido]);

  const gruposVisiveis = useMemo(
    () =>
      NAVEGACAO.map((grupo) => ({ ...grupo, itens: grupo.itens.filter((item) => temPermissao(item.permissao)) }))
        .filter((grupo) => grupo.itens.length > 0),
    [temPermissao],
  );

  if (!sessao) return null;

  const filialActiva = sessao.filiais.find((f) => f.id === sessao.filial_id);
  const iniciais = sessao.utilizador.nome
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0]?.toUpperCase())
    .join("");

  return (
    <div className="min-h-screen bg-app lg:flex">
      {menuAberto && (
        <button
          type="button"
          aria-label="Fechar menu"
          className="fixed inset-0 z-30 bg-navy-950/60 backdrop-blur-sm animate-entrar lg:hidden"
          onClick={() => setMenuAberto(false)}
        />
      )}

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex flex-col border-r border-navy-800 bg-gradient-to-b from-navy-950 via-navy-900 to-navy-800 text-white transition-all duration-300 ease-suave lg:sticky lg:top-0 lg:h-screen lg:translate-x-0",
          recolhido ? "w-[86px]" : "w-[268px]",
          menuAberto ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className={cn("flex items-center gap-3 px-4 py-5", recolhido && "justify-center px-2")}>
          <Link to="/app" className="flex min-w-0 items-center gap-3" aria-label="LUGAFARMA — painel">
            <Logotipo tamanho={recolhido ? 34 : 52} compacto={recolhido} tom="claro" />
          </Link>
          <button
            type="button"
            className="ml-auto rounded-md p-1.5 text-sky-200 hover:bg-surface/10 lg:hidden"
            onClick={() => setMenuAberto(false)}
            aria-label="Fechar menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex min-h-0 flex-1 flex-col" aria-label="Menu principal">
          <div className="scroll-suave flex-1 space-y-4 overflow-y-auto px-2.5 pb-4">
            {gruposVisiveis.map((grupo) => (
              <div key={grupo.grupo}>
                {!recolhido && (
                  <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-sky-300/60">
                    {grupo.grupo}
                  </p>
                )}
                <div className="space-y-0.5">
                  {grupo.itens.map((item) => (
                    <NavLink
                      key={item.para}
                      to={item.para}
                      end={item.fim}
                      title={recolhido ? item.etiqueta : undefined}
                      className={({ isActive }) =>
                        cn(
                          "group relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition-all duration-200",
                          recolhido && "justify-center px-0",
                          isActive
                            ? "bg-surface/12 font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,.08)]"
                            : "text-sky-100/75 hover:bg-surface/[.07] hover:text-white",
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <span
                            className={cn(
                              "absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-mint-400 transition-opacity",
                              isActive ? "opacity-100" : "opacity-0",
                            )}
                          />
                          <item.icone className="h-4 w-4 shrink-0" />
                          {!recolhido && <span className="truncate">{item.etiqueta}</span>}
                          {!recolhido && item.destaque && (
                            <span className="ml-auto rounded-full bg-mint-400/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-mint-300">
                              Novo
                            </span>
                          )}
                        </>
                      )}
                    </NavLink>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </nav>

        <div className={cn("border-t border-white/10 px-3 py-3", recolhido && "px-2")}>
          <button
            type="button"
            onClick={() => setRecolhido((valor) => !valor)}
            className={cn(
              "hidden w-full items-center gap-2 rounded-lg px-2.5 py-2 text-[12px] text-sky-200/80 transition hover:bg-surface/10 hover:text-white lg:flex",
              recolhido && "justify-center",
            )}
            aria-label={recolhido ? "Expandir menu" : "Recolher menu"}
          >
            <ChevronLeft className={cn("h-4 w-4 transition-transform duration-300", recolhido && "rotate-180")} />
            {!recolhido && <span>Recolher menu</span>}
          </button>
          {!recolhido && (
            <p className="mt-1 px-1 text-[10px] uppercase tracking-[0.16em] text-sky-300/50">LUGAFARMA · Plataforma</p>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 border-b border-line vidro">
          <div className="flex flex-wrap items-center gap-2.5 px-4 py-2.5 sm:px-6">
            <button
              type="button"
              className="rounded-xl border border-line bg-surface p-2 text-muted transition hover:border-sky-300 hover:text-content lg:hidden"
              onClick={() => setMenuAberto(true)}
              aria-label="Abrir menu"
            >
              <Menu className="h-4.5 w-4.5" />
            </button>

            <Link to="/app" className="shrink-0 lg:hidden" aria-label="LUGAFARMA — painel">
              <Logotipo tamanho={26} />
            </Link>

            <div className="hidden min-w-0 md:block">
              <p className="truncate font-display text-sm font-semibold text-content">{sessao.empresa.nome}</p>
              <p className="truncate text-[11px] text-muted">
                {filialActiva ? `${filialActiva.nome} · ${filialActiva.codigo}` : "Sem filial activa"}
              </p>
            </div>

            <Link
              to={`/ajuda?modulo=${encodeURIComponent(localizacao.pathname)}`}
              className="rounded-xl border border-line bg-surface p-2 text-muted transition hover:border-sky-300 hover:text-content"
              aria-label="Ajuda"
              title="Ajuda"
            >
              <HelpCircle className="h-4 w-4" />
            </Link>

            <button
              type="button"
              onClick={() => setPaletaAberta(true)}
              className="group flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2 text-left text-[13px] text-faint transition hover:border-sky-300 hover:bg-surface md:max-w-md"
            >
              <Search className="h-4 w-4 shrink-0 text-faint transition group-hover:text-sky-500" />
              <span className="truncate">Pesquisar produtos, clientes, documentos…</span>
              <kbd className="ml-auto hidden rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted sm:block">
                ⌘K
              </kbd>
            </button>

            <div className="ml-auto flex items-center gap-1.5">
              <span
                className={cn(
                  "hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold sm:inline-flex",
                  online ? "bg-mint-50 text-mint-600 dark:bg-mint-500/15 dark:text-mint-300" : "bg-alert-50 text-alert-600 dark:bg-alert-500/15",
                )}
              >
                {online ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                {online ? "Online" : "Offline"}
              </span>

              {pendentes > 0 && (
                <button
                  type="button"
                  onClick={() => void sincronizar()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-amberx-50 px-2.5 py-1 text-[11px] font-semibold text-amberx-600 transition hover:brightness-95 dark:bg-amberx-500/15 dark:text-amberx-100"
                  title="Sincronizar operações pendentes"
                >
                  <CloudUpload className={cn("h-3.5 w-3.5", aSincronizar && "animate-pulse")} />
                  {pendentes}
                </button>
              )}

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotificacoesAbertas((valor) => !valor)}
                  className="relative rounded-xl border border-line bg-surface p-2 text-muted transition hover:border-sky-300 hover:text-content"
                  aria-label="Notificações"
                  aria-expanded={notificacoesAbertas}
                >
                  <Bell className="h-4 w-4" />
                  {alertas.length > 0 && (
                    <span className="absolute right-1.5 top-1.5 flex h-2 w-2">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-alert-500 opacity-60" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-alert-500" />
                    </span>
                  )}
                </button>

                {notificacoesAbertas && (
                  <>
                    <button
                      type="button"
                      className="fixed inset-0 z-30 cursor-default"
                      aria-label="Fechar notificações"
                      onClick={() => setNotificacoesAbertas(false)}
                    />
                    <div className="absolute right-0 top-11 z-40 w-[320px] overflow-hidden rounded-xl border border-line bg-surface shadow-pop animate-surgir">
                      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
                        <p className="font-display text-sm font-semibold text-content">Notificações</p>
                        <span className="text-[11px] text-faint">{alertas.length} activa(s)</span>
                      </div>
                      {alertas.length === 0 ? (
                        <p className="px-4 py-6 text-center text-xs text-muted">
                          Sem alertas. Os avisos aparecem aqui quando existirem dados que o justifiquem.
                        </p>
                      ) : (
                        <ul className="divide-y divide-line/70">
                          {alertas.map((alerta) => (
                            <li key={alerta.id}>
                              <Link
                                to={alerta.para}
                                onClick={() => setNotificacoesAbertas(false)}
                                className="block px-4 py-2.5 transition hover:bg-surface-2"
                              >
                                <p className="flex items-center gap-1.5 text-[13px] font-medium text-content">
                                  <span
                                    className={cn(
                                      "h-1.5 w-1.5 rounded-full",
                                      alerta.tom === "erro" ? "bg-alert-500" : alerta.tom === "aviso" ? "bg-amberx-500" : "bg-app0",
                                    )}
                                  />
                                  {alerta.titulo}
                                </p>
                                <p className="mt-0.5 pl-3 text-[11px] leading-snug text-muted">{alerta.detalhe}</p>
                              </Link>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={alternar}
                className="rounded-xl border border-line bg-surface p-2 text-muted transition hover:border-sky-300 hover:text-content"
                aria-label={aplicado === "escuro" ? "Activar modo claro" : "Activar modo escuro"}
                title={aplicado === "escuro" ? "Modo claro" : "Modo escuro"}
              >
                {aplicado === "escuro" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>

              {sessao.filiais.length > 1 && (
                <div className="relative hidden sm:block">
                  <select
                    value={sessao.filial_id ?? ""}
                    onChange={(evento) => mudarFilial(evento.target.value)}
                    className="appearance-none rounded-lg border border-line bg-surface py-2 pl-3 pr-7 text-xs font-medium text-content focus:border-sky-400 focus:outline-none"
                    aria-label="Filial activa"
                  >
                    {sessao.filiais.map((filial) => (
                      <option key={filial.id} value={filial.id}>{filial.nome}</option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint" />
                </div>
              )}

              <div className="flex items-center gap-2 rounded-xl border border-line bg-surface px-2 py-1.5">
                {sessao.utilizador.avatar_url ? (
                  <img
                    src={sessao.utilizador.avatar_url}
                    alt="Avatar"
                    className="h-7 w-7 rounded-full object-cover"
                  />
                ) : (
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-navy-700 to-sky-500 text-[11px] font-bold text-white">
                    {iniciais || "TF"}
                  </span>
                )}
                <span className="hidden text-right sm:block">
                  <span className="block max-w-[120px] truncate text-[11px] font-semibold text-content">
                    {sessao.utilizador.nome}
                  </span>
                  <span className="block text-[10px] text-faint">{ETIQUETAS_PAPEL[sessao.papel] ?? sessao.papel}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    sair();
                    navegar("/entrar");
                  }}
                  className="rounded-md p-1 text-faint transition hover:text-alert-500"
                  aria-label="Terminar sessão"
                  title="Terminar sessão"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {!online && (
            <div className="border-t border-amberx-500/20 bg-amberx-50 px-4 py-1.5 text-[11px] font-medium text-amberx-600 dark:bg-amberx-500/10 dark:text-amberx-100 sm:px-6">
              Modo offline: pode continuar a vender. Os comprovativos ficam pendentes de sincronização.
            </div>
          )}
          {avisoSync && (
            <div className="border-t border-sky-500/20 bg-app px-4 py-1.5 text-[11px] font-medium text-sky-500 dark:bg-app0/10 dark:text-sky-300 sm:px-6">
              {avisoSync}
            </div>
          )}
        {avisosSistema.length > 0 && (
          <div className="border-b border-sky-500/20 bg-app px-4 py-2 text-[12px] text-sky-500 dark:bg-app0/10 dark:text-sky-300 sm:px-6">
            {avisosSistema.map((aviso) => (
              <p key={aviso.id} className="font-medium">
                <strong>{aviso.titulo}:</strong> {aviso.conteudo}
              </p>
            ))}
          </div>
        )}
        {bannerTrial && (
          <div className={`border-b px-4 py-2 text-[12px] font-medium sm:px-6 ${
            bannerTrial.tom === "erro"
              ? "border-red-500/20 bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-300"
              : bannerTrial.tom === "aviso"
                ? "border-amber-500/20 bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300"
                : "border-blue-500/20 bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300"
          }`}>
            {bannerTrial.texto}
            {bannerTrial.restante && <span className="ml-2 font-bold">({bannerTrial.restante})</span>}
            <Link to="/app/assinatura" className="ml-3 underline">Escolher Pacote</Link>
          </div>
        )}
        {alertaSubscricao && (
          <div className="border-b border-amberx-500/20 bg-amberx-50 px-4 py-2 text-[12px] font-medium text-amberx-600 dark:bg-amberx-500/10 dark:text-amberx-100 sm:px-6">
            {alertaSubscricao} <Link to="/app/assinatura" className="underline">Gerir assinatura</Link>
          </div>
        )}
        </header>

        <main className="flex-1 px-4 py-5 sm:px-6 sm:py-6">
          <div key={localizacao.pathname} className="pagina-entrar mx-auto w-full max-w-[1440px]">
            <Outlet />
          </div>
        </main>
        <RodapeInstitucional />
      </div>

      <AssistenteFlutuante />
      <PaletaComandos aberta={paletaAberta} onFechar={() => setPaletaAberta(false)} />
    </div>
  );
}
