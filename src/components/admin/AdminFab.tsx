import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Bell, Building2, Check, ChevronRight, Clock3, Contrast, CreditCard, Database,
  LifeBuoy, MessageSquare, Moon, Plus, Settings2, ShieldAlert, Sparkles, Sun, Type,
  UserPlus, X, type LucideIcon,
} from "lucide-react";
import { ErroApi, pedir } from "../../lib/api";
import { cn } from "../ui";

export type ModuloAdmin =
  | "dashboard" | "farmacias" | "organizacoes" | "utilizadores" | "membros"
  | "convites" | "planos" | "subscricoes" | "pagamentos" | "relatorios"
  | "suporte" | "notificacoes" | "seguranca" | "auditoria" | "monitorizacao"
  | "backups" | "configuracoes" | "licencas" | "integracoes";

export interface AccaoRapida {
  rotulo: string;
  descricao?: string;
  icone: LucideIcon;
  modulo: ModuloAdmin;
}

export interface PreferenciasAdmin {
  claro: boolean;
  contraste: boolean;
  reduzirAnimacoes: boolean;
  textoGrande: boolean;
}

interface Notificacao {
  id: string;
  tipo: string;
  titulo: string;
  descricao: string;
  modulo: string;
  criado_em: string;
  lida: boolean;
}

const ICONE_TIPO: Record<string, LucideIcon> = {
  aprovacao: UserPlus,
  suporte: LifeBuoy,
  pagamento: CreditCard,
  renovacao: Clock3,
  farmacia: Building2,
  seguranca: ShieldAlert,
  backup: Database,
};

const MODULOS: ModuloAdmin[] = [
  "dashboard", "farmacias", "organizacoes", "utilizadores", "membros", "convites",
  "planos", "subscricoes", "pagamentos", "relatorios", "suporte", "notificacoes",
  "seguranca", "auditoria", "monitorizacao", "backups", "configuracoes", "licencas", "integracoes",
];

function mensagemErro(falha: unknown) {
  return falha instanceof ErroApi ? falha.message : "Não foi possível carregar as notificações.";
}

function tempoRelativo(iso: string) {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return "—";
  const minutos = Math.max(0, Math.round((Date.now() - data.getTime()) / 60_000));
  if (minutos < 1) return "agora";
  if (minutos < 60) return `há ${minutos} min`;
  const horas = Math.round(minutos / 60);
  if (horas < 24) return `há ${horas} h`;
  const dias = Math.round(horas / 24);
  if (dias < 30) return `há ${dias} dia(s)`;
  return data.toLocaleDateString("pt-PT");
}

export default function AdminFab({
  aoNavegar,
  accoes,
  preferencias,
  aoAlterarPreferencias,
}: {
  aoNavegar: (modulo: ModuloAdmin) => void;
  accoes: AccaoRapida[];
  preferencias: PreferenciasAdmin;
  aoAlterarPreferencias: (preferencias: PreferenciasAdmin) => void;
}) {
  const [menuAberto, setMenuAberto] = useState(false);
  const [painelNotificacoes, setPainelNotificacoes] = useState(false);
  const [menuAcessibilidade, setMenuAcessibilidade] = useState(false);
  const [notificacoes, setNotificacoes] = useState<Notificacao[]>([]);
  const [naoLidas, setNaoLidas] = useState(0);
  const [carregandoNotificacoes, setCarregandoNotificacoes] = useState(false);
  const [erroNotificacoes, setErroNotificacoes] = useState<string | null>(null);

  const carregarNotificacoes = useCallback(async () => {
    setCarregandoNotificacoes(true);
    setErroNotificacoes(null);
    try {
      const resposta = await pedir<{ dados: { itens: Notificacao[]; nao_lidas: number } }>("/admin/notificacoes");
      setNotificacoes(resposta.dados.itens);
      setNaoLidas(resposta.dados.nao_lidas);
    } catch (falha) {
      setErroNotificacoes(mensagemErro(falha));
    } finally {
      setCarregandoNotificacoes(false);
    }
  }, []);

  useEffect(() => { void carregarNotificacoes(); }, [carregarNotificacoes]);

  useEffect(() => {
    const intervalo = window.setInterval(() => { void carregarNotificacoes(); }, 60_000);
    return () => window.clearInterval(intervalo);
  }, [carregarNotificacoes]);

  useEffect(() => {
    if (!painelNotificacoes) return;
    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setPainelNotificacoes(false);
    };
    document.addEventListener("keydown", aoTeclar);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", aoTeclar);
      document.body.style.overflow = "";
    };
  }, [painelNotificacoes]);

  const abrir = (modulo: string) => {
    const destino = MODULOS.includes(modulo as ModuloAdmin) ? (modulo as ModuloAdmin) : "dashboard";
    aoNavegar(destino);
    setPainelNotificacoes(false);
    setMenuAberto(false);
    setMenuAcessibilidade(false);
  };

  const marcarLida = async (item: Notificacao) => {
    if (item.lida) return;
    try {
      await pedir(`/admin/notificacoes/${encodeURIComponent(item.id)}/lida`, { metodo: "POST", corpo: {} });
      setNotificacoes((atuais) => atuais.map((notificacao) =>
        notificacao.id === item.id ? { ...notificacao, lida: true } : notificacao));
      setNaoLidas((total) => Math.max(0, total - 1));
    } catch {
      // A leitura falhou; o item continua visível e pode ser tentado novamente.
    }
  };

  const opcoesAcessibilidade = useMemo(() => [
    {
      rotulo: preferencias.claro ? "Tema escuro" : "Tema claro",
      detalhe: "Alterna as superfícies do painel.",
      icone: preferencias.claro ? Moon : Sun,
      activo: preferencias.claro,
      aoClicar: () => aoAlterarPreferencias({ ...preferencias, claro: !preferencias.claro }),
    },
    {
      rotulo: "Contraste aumentado",
      detalhe: "Reforça o contraste do texto e das bordas.",
      icone: Contrast,
      activo: preferencias.contraste,
      aoClicar: () => aoAlterarPreferencias({ ...preferencias, contraste: !preferencias.contraste }),
    },
    {
      rotulo: "Reduzir animações",
      detalhe: "Remove transições e movimentos decorativos.",
      icone: Sparkles,
      activo: preferencias.reduzirAnimacoes,
      aoClicar: () => aoAlterarPreferencias({ ...preferencias, reduzirAnimacoes: !preferencias.reduzirAnimacoes }),
    },
    {
      rotulo: "Texto maior",
      detalhe: "Aumenta ligeiramente o tamanho base.",
      icone: Type,
      activo: preferencias.textoGrande,
      aoClicar: () => aoAlterarPreferencias({ ...preferencias, textoGrande: !preferencias.textoGrande }),
    },
  ], [preferencias, aoAlterarPreferencias]);

  return (
    <>
      <div className="fixed bottom-5 right-4 z-40 flex items-center gap-2 pb-[env(safe-area-inset-bottom)] sm:right-6">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => { setPainelNotificacoes(true); setMenuAberto(false); setMenuAcessibilidade(false); void carregarNotificacoes(); }}
            className="relative flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface/95 text-content shadow-pop backdrop-blur transition hover:-translate-y-0.5 hover:border-admin-green/40 hover:text-admin-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-green"
            title="Notificações"
            aria-label={`Notificações${naoLidas > 0 ? `, ${naoLidas} não lidas` : ""}`}
          >
            <Bell className="h-[18px] w-[18px]" />
            {naoLidas > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex min-h-5 min-w-5 items-center justify-center rounded-full bg-admin-lime px-1 text-[10px] font-bold text-admin-bg animate-[admin-badge-pulsar_2.4s_ease-in-out_infinite]">
                {naoLidas > 99 ? "99+" : naoLidas}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => abrir("suporte")}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface/95 text-content shadow-pop backdrop-blur transition hover:-translate-y-0.5 hover:border-admin-green/40 hover:text-admin-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-green"
            title="Centro de suporte FS TRADING"
            aria-label="Abrir centro de suporte"
          >
            <LifeBuoy className="h-[18px] w-[18px]" />
          </button>
          <button
            type="button"
            onClick={() => { setMenuAcessibilidade((valor) => !valor); setMenuAberto(false); }}
            className={cn(
              "flex h-11 w-11 items-center justify-center rounded-full border bg-surface/95 text-content shadow-pop backdrop-blur transition hover:-translate-y-0.5 hover:border-admin-green/40 hover:text-admin-green focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-green",
              menuAcessibilidade ? "border-admin-green/50 text-admin-green" : "border-line",
            )}
            title="Preferências de acessibilidade"
            aria-label="Abrir preferências de acessibilidade"
            aria-expanded={menuAcessibilidade}
          >
            <Settings2 className="h-[18px] w-[18px]" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => { setMenuAberto((valor) => !valor); setMenuAcessibilidade(false); }}
          className="admin-fab-shadow flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-admin-green to-admin-green2 text-white transition hover:-translate-y-1 hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-lime focus-visible:ring-offset-2 focus-visible:ring-offset-admin-bg active:scale-95"
          title="Acções rápidas"
          aria-label="Abrir acções rápidas"
          aria-expanded={menuAberto}
        >
          <Plus className={cn("h-6 w-6 transition-transform duration-300", menuAberto && "rotate-45")} />
        </button>

        {menuAberto && (
          <div className="admin-glass animate-surgir absolute bottom-[4.35rem] right-0 w-[min(19rem,calc(100vw-2rem))] origin-bottom-right rounded-2xl p-2 shadow-pop">
            <div className="flex items-center justify-between px-2.5 py-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-admin-lime">Acções rápidas</p>
              <span className="text-[9px] text-muted">Apenas com permissão</span>
            </div>
            <div className="space-y-0.5">
              {accoes.map((accao) => (
                <button
                  key={accao.rotulo}
                  type="button"
                  onClick={() => abrir(accao.modulo)}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition hover:bg-white/[.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-green"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-admin-green/12 text-admin-green">
                    <accao.icone className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12px] font-semibold text-content">{accao.rotulo}</span>
                    {accao.descricao && <span className="block truncate text-[10px] text-muted">{accao.descricao}</span>}
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-faint" />
                </button>
              ))}
            </div>
          </div>
        )}

        {menuAcessibilidade && (
          <div className="admin-glass animate-surgir absolute bottom-[4.35rem] right-0 w-[min(19rem,calc(100vw-2rem))] origin-bottom-right rounded-2xl p-2 shadow-pop">
            <div className="flex items-center justify-between px-2.5 py-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-admin-lime">Acessibilidade</p>
              <Type className="h-3.5 w-3.5 text-muted" />
            </div>
            <div className="space-y-0.5">
              {opcoesAcessibilidade.map((opcao) => (
                <button
                  key={opcao.rotulo}
                  type="button"
                  onClick={opcao.aoClicar}
                  aria-pressed={opcao.activo}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition hover:bg-white/[.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-green"
                >
                  <span className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                    opcao.activo ? "bg-admin-lime/15 text-admin-lime" : "bg-white/[.05] text-muted",
                  )}>
                    <opcao.icone className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12px] font-semibold text-content">{opcao.rotulo}</span>
                    <span className="block text-[10px] text-muted">{opcao.detalhe}</span>
                  </span>
                  {opcao.activo && <Check className="h-4 w-4 shrink-0 text-admin-lime" />}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {painelNotificacoes && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <button
            type="button"
            aria-label="Fechar notificações"
            className="absolute inset-0 bg-black/55 backdrop-blur-sm"
            onClick={() => setPainelNotificacoes(false)}
          />
          <aside className="admin-shell relative flex h-full w-full max-w-md flex-col border-l border-line bg-surface shadow-pop">
            <header className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-admin-lime">Centro de notificações</p>
                <h2 className="mt-1 font-display text-lg font-semibold text-content">Eventos da plataforma</h2>
                <p className="mt-0.5 text-xs text-muted">
                  {naoLidas > 0 ? `${naoLidas} notificação(ões) não lida(s).` : "Tudo em dia."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPainelNotificacoes(false)}
                className="rounded-lg p-2 text-muted transition hover:bg-surface-2 hover:text-content"
                aria-label="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="scroll-suave flex-1 overflow-y-auto px-3 py-3">
              {carregandoNotificacoes && notificacoes.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-admin-green border-t-transparent" />
                  A carregar eventos reais…
                </div>
              ) : erroNotificacoes ? (
                <div className="m-2 rounded-xl border border-alert-500/30 bg-alert-500/10 px-3 py-3 text-xs text-alert-500">
                  {erroNotificacoes}
                  <button type="button" onClick={() => void carregarNotificacoes()} className="ml-2 font-semibold underline">Tentar novamente</button>
                </div>
              ) : notificacoes.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 px-5 py-16 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-admin-green/10 text-admin-green"><Bell className="h-5 w-5" /></span>
                  <p className="font-display text-sm font-semibold text-content">Sem notificações</p>
                  <p className="text-xs text-muted">Não existem eventos pendentes neste momento.</p>
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {notificacoes.map((item) => {
                    const Icone = ICONE_TIPO[item.tipo] ?? MessageSquare;
                    return (
                      <li key={item.id}>
                        <div className={cn(
                          "rounded-xl border px-3 py-3 transition",
                          item.lida ? "border-line/60 bg-surface-2/40" : "border-admin-green/20 bg-admin-green/[.055]",
                        )}>
                          <div className="flex items-start gap-2.5">
                            <span className={cn(
                              "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                              item.lida ? "bg-surface-3 text-muted" : "bg-admin-green/15 text-admin-green",
                            )}>
                              <Icone className="h-4 w-4" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <p className="text-[12px] font-semibold leading-tight text-content">{item.titulo}</p>
                                {!item.lida && <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-admin-lime" />}
                              </div>
                              <p className="mt-1 text-[11px] leading-relaxed text-muted">{item.descricao}</p>
                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                <span className="text-[10px] text-faint">{tempoRelativo(item.criado_em)}</span>
                                <button type="button" onClick={() => abrir(item.modulo)} className="text-[10px] font-semibold text-admin-green hover:underline">
                                  Abrir módulo
                                </button>
                                {!item.lida && (
                                  <button type="button" onClick={() => void marcarLida(item)} className="text-[10px] font-semibold text-muted hover:text-content">
                                    Marcar como lida
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <footer className="border-t border-line px-4 py-3 text-[10px] text-faint">
              Actualizado automaticamente a cada 60 segundos. Os eventos vêm dos módulos reais da plataforma.
            </footer>
          </aside>
        </div>
      )}
    </>
  );
}
