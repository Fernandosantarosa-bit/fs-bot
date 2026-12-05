import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Activity, Archive, BarChart3, Bell, Building2, CalendarDays, CheckCircle2, Clock,
  ChevronLeft, ChevronRight, CircleDollarSign, ClipboardList, CreditCard, Database, Download,
  FolderTree, Globe, KeyRound, LayoutDashboard, LifeBuoy, LockKeyhole, LogOut, Menu,
  Plug, Plus, ReceiptText, RefreshCw, Search, Send, Server, Settings2, ShieldAlert, ShieldCheck,
  UserCheck, UserPlus, Users, X,
} from "lucide-react";
import { ErroApi, lerSessao, pedir, pode } from "../lib/api";
import FacturacaoFs from "./admin/FacturacaoFs";
import MensagensFs from "./admin/MensagensFs";
import { useAuth } from "../lib/auth";
import { dataAO, dataHoraAO, hojeAo, kz, kzInput, paraCentavos } from "../lib/format";
import {
  Alerta, Botao, Campo, Carregando, Cartao, Kpi, Modal, Pagina, Selo, Seletor,
  Tabela, Td, Th, Vazio, cn,
} from "../components/ui";
import Logotipo from "../components/Logotipo";
import RodapeInstitucional from "../components/RodapeInstitucional";
import AdminFab, { type AccaoRapida, type PreferenciasAdmin } from "../components/admin/AdminFab";
import DashboardCharts from "../components/admin/DashboardCharts";

type Aba = "dashboard" | "farmacias" | "organizacoes" | "utilizadores" | "planos" | "subscricoes" | "pagamentos" | "licencas"
  | "suporte" | "notificacoes" | "integracoes" | "configuracoes" | "auditoria" | "monitorizacao" | "backups" | "relatorios"
  | "seguranca" | "membros" | "convites" | "portal" | "facturacao_fs" | "mensagens_fs" | "trials";

const ABAS: { id: Aba; rotulo: string; grupo: string; icone: typeof LayoutDashboard }[] = [
  { id: "dashboard", rotulo: "Dashboard executivo", grupo: "Visão geral", icone: LayoutDashboard },
  { id: "relatorios", rotulo: "Relatórios", grupo: "Visão geral", icone: BarChart3 },
  { id: "farmacias", rotulo: "Farmácias", grupo: "Gestão", icone: Building2 },
  { id: "organizacoes", rotulo: "Organizações e filiais", grupo: "Gestão", icone: FolderTree },
  { id: "utilizadores", rotulo: "Utilizadores", grupo: "Gestão", icone: Users },
  { id: "membros", rotulo: "Equipa FS TRADING", grupo: "Gestão", icone: UserPlus },
  { id: "convites", rotulo: "Convites e aprovações", grupo: "Gestão", icone: UserCheck },
  { id: "planos", rotulo: "Planos", grupo: "Comercial", icone: CreditCard },
  { id: "subscricoes", rotulo: "Subscrições", grupo: "Comercial", icone: CalendarDays },
  { id: "pagamentos", rotulo: "Pagamentos", grupo: "Comercial", icone: CircleDollarSign },
  { id: "licencas", rotulo: "Licenças", grupo: "Comercial", icone: KeyRound },
  { id: "suporte", rotulo: "Suporte", grupo: "Operação", icone: LifeBuoy },
  { id: "notificacoes", rotulo: "Notificações", grupo: "Operação", icone: Bell },
  { id: "integracoes", rotulo: "Integrações", grupo: "Operação", icone: Plug },
  { id: "seguranca", rotulo: "Segurança", grupo: "Controlo", icone: ShieldCheck },
  { id: "auditoria", rotulo: "Auditoria e actividade", grupo: "Controlo", icone: ClipboardList },
  { id: "monitorizacao", rotulo: "Monitorização", grupo: "Controlo", icone: Activity },
  { id: "backups", rotulo: "Backups", grupo: "Controlo", icone: Archive },
  { id: "configuracoes", rotulo: "Configurações", grupo: "Sistema", icone: Settings2 },
  { id: "portal", rotulo: "Portal FS TRADING", grupo: "Sistema", icone: Globe },
  { id: "facturacao_fs", rotulo: "FACTURAS", grupo: "Gestão", icone: ReceiptText },
  { id: "mensagens_fs", rotulo: "Mensagens", grupo: "Comunicação", icone: Send },
  { id: "trials", rotulo: "Testes e Assinaturas", grupo: "Comercial", icone: Clock },
];

const GRUPOS = ["Visão geral", "Gestão", "Comercial", "Operação", "Comunicação", "Controlo", "Sistema"];

const PERMISSAO_ABA: Record<Aba, string> = {
  dashboard: "plataforma:painel:ler",
  relatorios: "plataforma:relatorios",
  farmacias: "plataforma:farmacias:ler",
  organizacoes: "plataforma:farmacias:ler",
  utilizadores: "plataforma:utilizadores:ler",
  planos: "plataforma:subscricoes:gerir",
  subscricoes: "plataforma:subscricoes:ler",
  pagamentos: "plataforma:pagamentos:ler",
  licencas: "plataforma:licencas:gerir",
  suporte: "plataforma:suporte",
  notificacoes: "plataforma:painel:ler",
  integracoes: "plataforma:integracoes",
  configuracoes: "plataforma:configuracao",
  auditoria: "plataforma:auditoria",
  monitorizacao: "plataforma:seguranca",
  backups: "plataforma:seguranca",
  seguranca: "plataforma:seguranca",
  membros: "plataforma:membros:ler",
  convites: "plataforma:membros:ler",
  portal: "plataforma:painel:ler",
  facturacao_fs: "fs_trading.invoices.view",
  mensagens_fs: "fs_trading.invoices.view",
  trials: "plataforma:subscricoes:ler",
};

interface Paginacao {
  pagina: number;
  limite: number;
  total: number;
  paginas: number;
}

interface Dashboard {
  plataforma: { nome: string; empresa_id: string };
  farmacias: { total: number; activas: number; suspensas: number; pendentes: number };
  utilizadores: { total: number; online?: number };
  organizacoes?: { total: number; activas: number };
  filiais?: { total: number; activas: number };
  subscricoes: { activas: number; expiradas: number; a_vencer?: number };
  licencas: { activas: number };
  suporte: { abertos: number; total: number };
  notificacoes?: { nao_lidas: number };
  receita?: { bruta_centavos: number; recebida_centavos: number; reembolsos_centavos: number; pendente_centavos: number; mes_atual_centavos: number; mes_anterior_centavos: number; evolucao_percentual: number | null; moeda: string };
  pagamentos?: { pendentes: number; pendentes_centavos: number };
  seguranca: { alertas: number; administradores?: number };
  sessao: { ultimo_acesso_em: string | null };
  receita_efectiva: { valor_centavos: number | null; moeda: string; estado: string; motivo: string };
  servicos: { nome: string; estado: string }[];
  eventos: Evento[];
  actualizado_em: string;
}

interface Evento {
  id: string; acao: string; entidade: string; entidade_id: string | null;
  detalhes: string | null; utilizador_nome: string | null; criado_em: string;
}

interface Farmacia {
  id: string; nome: string; nif: string | null; email: string | null; telefone: string | null;
  ativo: number; activa: boolean; criado_em: string; utilizadores: number; filiais: number;
  tickets?: number; subscricao_estado: string | null; plano_nome: string | null; licenca_estado: string | null;
  responsavel: string | null; filial_principal: string | null; provincia: string | null; municipio: string | null;
  estado?: string | null;
}

interface UtilizadorAdmin {
  id: string; nome: string; email: string; telefone: string | null; ativo: number;
  criado_em: string; ultimo_acesso_em: string | null; membro_id: string; papel: string;
  membro_ativo: number; empresa_id: string; empresa_nome: string;
}

interface Plano {
  id: string; codigo: string; nome: string; descricao: string | null;
  preco_centavos: number; preco_normal_centavos?: number; preco_promocional_centavos?: number; preco_anual_centavos?: number;
  periodicidade: string; activo: number; criado_em: string;
  campanha_inicio?: string | null; campanha_fim?: string | null; elegibilidade?: string | null; campanha_activa?: number;
  max_farmacias?: number; max_utilizadores?: number;
}

interface Subscricao {
  id: string; empresa_id: string; empresa_nome?: string; plano_id: string; plano_nome?: string | null;
  plano_codigo?: string | null; estado: string; inicio: string; fim: string | null;
  renovacao_automatica: number; motivo: string | null; criado_em: string;
}

interface Licenca {
  id: number; empresa_id: string; empresa_nome?: string; chave: string; estado: string;
  emitida_em: string; expira_em: string | null;
}

interface Ticket {
  id: string; empresa_id: string; empresa_nome?: string; numero: string; categoria: string;
  assunto: string; descricao: string; prioridade: string; estado: string; criado_em: string;
  actualizado_em: string | null; resolvido_em: string | null;
}

interface RespostaTicket {
  id: string; utilizador_nome: string | null; mensagem: string; interno: number; criado_em: string;
}

interface Integracao {
  id: string; nome: string; tipo: string; estado: string; url: string | null;
  configuracao: string | null; criado_em: string; actualizado_em: string | null;
}

interface AdministradorPlataforma {
  id: string; nome: string; email: string; ativo: number; ultimo_acesso_em: string | null;
  admin_ativo: number; mfa_habilitado: number; criado_em: string;
}

interface AcessoExcepcional {
  id: string; empresa_id: string; empresa_nome: string; utilizador_id: string;
  utilizador_nome: string | null; motivo: string; inicio: string; fim: string;
  revogado: number; criado_em: string;
}

interface RespostaLista<T> {
  dados: T[];
  paginacao?: Paginacao;
}

function mensagemErro(falha: unknown) {
  return falha instanceof ErroApi ? falha.message : "Não foi possível concluir a operação.";
}

function useRecurso<T>(caminho: string) {
  const [dados, setDados] = useState<T | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      setDados(await pedir<T>(caminho));
    } catch (falha) {
      setErro(mensagemErro(falha));
    } finally {
      setCarregando(false);
    }
  }, [caminho]);

  useEffect(() => { void carregar(); }, [carregar]);

  return { dados, carregando, erro, recarregar: carregar };
}

function PaginacaoBarra({ paginacao, aoMudar }: { paginacao?: Paginacao; aoMudar: (pagina: number) => void }) {
  if (!paginacao) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
      <span>{paginacao.total} registo(s) · página {paginacao.pagina} de {paginacao.paginas}</span>
      <div className="flex gap-2">
        <Botao
          variante="secundario"
          className="px-2.5 py-1.5"
          disabled={paginacao.pagina <= 1}
          onClick={() => aoMudar(paginacao.pagina - 1)}
          icone={<ChevronLeft className="h-3.5 w-3.5" />}
        >
          Anterior
        </Botao>
        <Botao
          variante="secundario"
          className="px-2.5 py-1.5"
          disabled={paginacao.pagina >= paginacao.paginas}
          onClick={() => aoMudar(paginacao.pagina + 1)}
        >
          Seguinte <ChevronRight className="h-3.5 w-3.5" />
        </Botao>
      </div>
    </div>
  );
}

/* ------------------------------- DASHBOARD ------------------------------- */

function SecaoDashboard() {
  const { sessao } = useAuth();
  const { dados, carregando, erro } = useRecurso<{ dados: Dashboard }>("/admin/dashboard");
  const topFarmacias = useRecurso<{ dados: { id: string; nome: string; subscricoes_activas: number; receita_confirmada_centavos: number; filiais_activas: number; utilizadores: number }[]; actualizado_em: string }>("/admin/dashboard/top-farmacias?limit=5");
  const [agora, setAgora] = useState(() => new Date());

  useEffect(() => {
    const intervalo = window.setInterval(() => setAgora(new Date()), 30_000);
    return () => window.clearInterval(intervalo);
  }, []);

  if (carregando) return <Carregando texto="A carregar indicadores reais da plataforma…" />;
  if (erro) return <Alerta>{erro}</Alerta>;
  if (!dados) return null;
  const d = dados.dados;
  const dataLuanda = agora.toLocaleDateString("pt-PT", {
    timeZone: "Africa/Luanda", weekday: "long", day: "2-digit", month: "long", year: "numeric",
  });
  const horaLuanda = agora.toLocaleTimeString("pt-PT", {
    timeZone: "Africa/Luanda", hour: "2-digit", minute: "2-digit",
  });
  const estadoApi = d.servicos.find((servico) => servico.nome.toLowerCase().includes("api"))?.estado ?? "indisponivel";
  const estadoBaseDados = d.servicos.find((servico) => servico.nome.toLowerCase().includes("base"))?.estado ?? "indisponivel";

  return (
    <Pagina
      titulo="Bem-vindo ao Centro de Controlo FS TRADING."
      descricao={`${sessao?.utilizador.nome ?? "Superadministrador"} · ${dataLuanda} · ${horaLuanda} (Luanda)`}
      accoes={<span className="text-xs text-muted">Actualizado {dataHoraAO(d.actualizado_em)}</span>}
    >
      <div className="admin-glass relative overflow-hidden rounded-2xl px-5 py-5">
        <div className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-admin-green/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/4 h-48 w-48 rounded-full bg-admin-lime/10 blur-3xl" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-admin-lime">Centro de Controlo · FS TRADING</p>
            <p className="mt-1 font-display text-lg font-semibold text-content sm:text-xl">Visão consolidada da plataforma LUGAFARMA</p>
            <p className="mt-1 text-xs text-muted">
              Sessão de {sessao?.utilizador.email ?? "—"} · perfil {sessao?.papel ?? "—"}
              {d.sessao.ultimo_acesso_em ? ` · último acesso ${dataHoraAO(d.sessao.ultimo_acesso_em)}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-admin-green/25 bg-admin-green/10 px-2.5 py-1 text-[10px] font-semibold text-admin-lime">
              <span className="h-1.5 w-1.5 rounded-full bg-admin-green" /> API {estadoApi}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/20 bg-sky-400/10 px-2.5 py-1 text-[10px] font-semibold text-sky-300">
              <span className="h-1.5 w-1.5 rounded-full bg-sky-400" /> Base de dados {estadoBaseDados}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[.04] px-2.5 py-1 text-[10px] font-semibold text-muted">
              <ShieldCheck className="h-3 w-3 text-admin-green" /> Sessão protegida
            </span>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <Kpi etiqueta="Total de farmácias" valor={String(d.farmacias.total)} icone={<Building2 className="h-5 w-5" />} tom="navy" />
        <Kpi etiqueta="Farmácias activas" valor={String(d.farmacias.activas)} detalhe={`${d.farmacias.suspensas} suspensa(s)`} icone={<CheckCircle2 className="h-5 w-5" />} tom="mint" />
        <Kpi etiqueta="Farmácias pendentes" valor={String(d.farmacias.pendentes)} detalhe="Sem subscrição activa" icone={<Activity className="h-5 w-5" />} tom="amber" />
        <Kpi etiqueta="Farmácias suspensas" valor={String(d.farmacias.suspensas)} detalhe="Acesso operacional bloqueado" icone={<ShieldAlert className="h-5 w-5" />} tom="navy" />
        <Kpi etiqueta="Utilizadores de farmácias" valor={String(d.utilizadores.total)} detalhe={d.utilizadores.online != null ? `${d.utilizadores.online} online (15 min)` : undefined} icone={<Users className="h-5 w-5" />} tom="sky" />
        <Kpi etiqueta="Organizações" valor={String(d.organizacoes?.total ?? 0)} detalhe={`${d.organizacoes?.activas ?? 0} activas`} icone={<Building2 className="h-5 w-5" />} tom="navy" />
        <Kpi etiqueta="Filiais" valor={String(d.filiais?.total ?? 0)} detalhe={`${d.filiais?.activas ?? 0} activas`} icone={<FolderTree className="h-5 w-5" />} tom="sky" />
        <Kpi etiqueta="Subscrições a vencer" valor={String(d.subscricoes.a_vencer ?? 0)} detalhe="Próximos 30 dias" icone={<CalendarDays className="h-5 w-5" />} tom="amber" />
        <Kpi etiqueta="Pagamentos pendentes" valor={String(d.pagamentos?.pendentes ?? 0)} detalhe={d.pagamentos ? kz(d.pagamentos.pendentes_centavos) : undefined} icone={<CircleDollarSign className="h-5 w-5" />} tom="amber" />
        <Kpi etiqueta="Receita do mês" valor={d.receita ? kz(d.receita.mes_atual_centavos) : "—"} detalhe={d.receita?.evolucao_percentual != null ? `Evolução ${d.receita.evolucao_percentual}%` : undefined} icone={<CircleDollarSign className="h-5 w-5" />} tom="mint" />
        <Kpi etiqueta="Subscrições activas" valor={String(d.subscricoes.activas)} icone={<CreditCard className="h-5 w-5" />} tom="mint" />
        <Kpi etiqueta="Subscrições expiradas" valor={String(d.subscricoes.expiradas)} icone={<CalendarDays className="h-5 w-5" />} tom="amber" />
        <Kpi
          etiqueta="Receita confirmada"
          valor={d.receita_efectiva.valor_centavos == null ? "Não configurada" : kz(d.receita_efectiva.valor_centavos)}
          detalhe={d.receita_efectiva.motivo}
          icone={<CircleDollarSign className="h-5 w-5" />}
          tom="mint"
        />
        <Kpi etiqueta="Suporte pendente" valor={String(d.suporte.abertos)} detalhe={`${d.suporte.total} no total`} icone={<LifeBuoy className="h-5 w-5" />} tom="sky" />
        <Kpi etiqueta="Alertas de segurança" valor={String(d.seguranca.alertas)} detalhe="Falhas de login nas últimas 24 h" icone={<LockKeyhole className="h-5 w-5" />} tom="amber" />
        <Kpi etiqueta="Notificações não lidas" valor={String(d.notificacoes?.nao_lidas ?? 0)} icone={<Bell className="h-5 w-5" />} tom="sky" />
        <Kpi etiqueta="Administradores FS" valor={String(d.seguranca.administradores ?? 0)} icone={<ShieldCheck className="h-5 w-5" />} tom="navy" />
      </div>

      <Cartao titulo="Alertas accionáveis" descricao="Situações que exigem atenção da administração da plataforma.">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { etiqueta: "Farmácias pendentes", valor: d.farmacias.pendentes, tom: d.farmacias.pendentes > 0 ? "aviso" : "sucesso", detalhe: "Sem subscrição activa" },
            { etiqueta: "Subscrições a vencer", valor: d.subscricoes.a_vencer ?? 0, tom: (d.subscricoes.a_vencer ?? 0) > 0 ? "aviso" : "sucesso", detalhe: "Próximos 30 dias" },
            { etiqueta: "Pagamentos pendentes", valor: d.pagamentos?.pendentes ?? 0, tom: (d.pagamentos?.pendentes ?? 0) > 0 ? "aviso" : "sucesso", detalhe: "Aguardam validação" },
            { etiqueta: "Alertas de segurança", valor: d.seguranca.alertas, tom: d.seguranca.alertas > 0 ? "erro" : "sucesso", detalhe: "Falhas de login 24 h" },
          ].map((alerta) => (
            <div key={alerta.etiqueta} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2.5">
              <div>
                <p className="text-xs font-medium text-content">{alerta.etiqueta}</p>
                <p className="text-[11px] text-muted">{alerta.detalhe}</p>
              </div>
              <Selo tom={alerta.tom === "erro" ? "erro" : alerta.tom === "aviso" ? "aviso" : "sucesso"}>{alerta.valor}</Selo>
            </div>
          ))}
        </div>
      </Cartao>

      <Cartao titulo="Top farmácias por receita" descricao="Classificação real por pagamentos confirmados. Sem dados fictícios.">
        {topFarmacias.carregando ? <Carregando /> : !topFarmacias.dados?.dados.length ? (
          <Vazio titulo="Sem dados" descricao="Ainda não existem farmácias com receita confirmada." />
        ) : (
          <ul className="divide-y divide-line/70">
            {topFarmacias.dados.dados.map((farmacia, indice) => (
              <li key={farmacia.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                <span className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-admin-green/15 text-[10px] font-bold text-admin-lime">{indice + 1}</span>
                  <span className="truncate font-medium text-content">{farmacia.nome}</span>
                </span>
                <span className="flex shrink-0 items-center gap-3 text-muted">
                  <span>{farmacia.subscricoes_activas} sub.</span>
                  <span className="font-semibold text-content">{kz(farmacia.receita_confirmada_centavos)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Cartao>

      <DashboardCharts />

      <div className="grid gap-4 lg:grid-cols-[1.1fr_.9fr]">
        <Cartao titulo="Estado dos serviços" descricao="Verificação directa do ambiente em execução.">
          <div className="grid gap-2 sm:grid-cols-2">
            {d.servicos.map((servico) => (
              <div key={servico.nome} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2.5">
                <span className="flex min-w-0 items-center gap-2 text-xs font-medium text-content">
                  <Server className="h-3.5 w-3.5 shrink-0 text-admin-green" />
                  <span className="truncate">{servico.nome}</span>
                </span>
                <Selo tom={servico.estado === "operacional" ? "sucesso" : servico.estado === "local" ? "info" : "aviso"}>
                  {servico.estado}
                </Selo>
              </div>
            ))}
          </div>
        </Cartao>

        <Cartao titulo="Actividade recente" descricao="Auditoria da administração da plataforma.">
          {d.eventos.length === 0 ? (
            <Vazio titulo="Sem actividade registada" descricao="As acções da administração aparecem aqui." />
          ) : (
            <ul className="divide-y divide-line/70">
              {d.eventos.map((evento) => (
                <li key={evento.id} className="flex items-start gap-2 py-2.5 text-xs">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-admin-green" />
                  <div className="min-w-0">
                    <p className="truncate font-medium text-content">{evento.acao.replace(/\./g, " · ")}</p>
                    <p className="text-[11px] text-muted">
                      {evento.utilizador_nome ?? "Sistema"} · {dataHoraAO(evento.criado_em)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Cartao>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Isolamento por tenant", "As consultas operacionais continuam limitadas à empresa.", ShieldCheck],
          ["Sem dados clínicos", "O portal não mostra receitas, vendas, stock ou documentos fiscais.", LockKeyhole],
          ["Acesso excepcional", "Concessões de suporte têm prazo máximo de 24 horas.", Activity],
          ["Sessão curta", "A sessão administrativa expira ao fim de 4 horas.", KeyRound],
        ].map(([titulo, detalhe, Icone]) => (
          <div key={String(titulo)} className="rounded-xl border border-line bg-surface px-3.5 py-3">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-content">
              <Icone className="h-3.5 w-3.5 text-admin-green" /> {String(titulo)}
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted">{String(detalhe)}</p>
          </div>
        ))}
      </div>
    </Pagina>
  );
}

/* -------------------------------- FARMÁCIAS ------------------------------- */

function SecaoFarmacias() {
  const [pesquisa, setPesquisa] = useState("");
  const [consulta, setConsulta] = useState("");
  const [estado, setEstado] = useState("");
  const [pagina, setPagina] = useState(1);
  const [detalhe, setDetalhe] = useState<Farmacia | null>(null);
  const [detalheAberto, setDetalheAberto] = useState(false);
  const caminho = `/admin/farmacias?limit=20&page=${pagina}${consulta ? `&q=${encodeURIComponent(consulta)}` : ""}${estado ? `&estado=${estado}` : ""}`;
  const { dados, carregando, erro, recarregar } = useRecurso<RespostaLista<Farmacia>>(caminho);
  const [erroAcao, setErroAcao] = useState<string | null>(null);

  const abrir = async (farmacia: Farmacia) => {
    setErroAcao(null);
    try {
      const resposta = await pedir<{ dados: { empresa: Farmacia; subscricao: Subscricao | null; licenca: Licenca | null; agregados: { utilizadores: number; filiais: number; tickets: number } } }>(`/admin/farmacias/${farmacia.id}`);
      setDetalhe({ ...farmacia, ...resposta.dados.empresa, ...resposta.dados.agregados });
      setDetalheAberto(true);
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  const suspender = async (farmacia: Farmacia) => {
    const motivo = window.prompt(`Motivo da suspensão de ${farmacia.nome}:`);
    if (!motivo?.trim()) return;
    try {
      await pedir(`/admin/farmacias/${farmacia.id}/suspender`, { metodo: "PATCH", corpo: { motivo } });
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  const reactivar = async (farmacia: Farmacia) => {
    if (!window.confirm(`Reactivar ${farmacia.nome}?`)) return;
    try {
      await pedir(`/admin/farmacias/${farmacia.id}/reativar`, { metodo: "PATCH", corpo: {} });
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  const aprovar = async (farmacia: Farmacia) => {
    if (!window.confirm(`Aprovar ${farmacia.nome}?`)) return;
    try {
      await pedir(`/admin/farmacias/${farmacia.id}/aprovar`, { metodo: "PATCH", corpo: {} });
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  const rejeitar = async (farmacia: Farmacia) => {
    const motivo = window.prompt(`Motivo da rejeição de ${farmacia.nome}:`);
    if (!motivo?.trim()) return;
    try {
      await pedir(`/admin/farmacias/${farmacia.id}/rejeitar`, { metodo: "PATCH", corpo: { motivo } });
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  return (
    <Pagina titulo="Farmácias" descricao="Gestão de tenants. O detalhe mostra apenas agregados operacionais, nunca dados clínicos ou fiscais.">
      {erro && <Alerta>{erro}</Alerta>}
      {erroAcao && <Alerta>{erroAcao}</Alerta>}
      <Cartao>
        <form
          onSubmit={(evento) => { evento.preventDefault(); setPagina(1); setConsulta(pesquisa); }}
          className="mb-4 flex flex-wrap items-end gap-2"
        >
          <div className="min-w-[220px] flex-1">
            <Campo etiqueta="Pesquisar" value={pesquisa} onChange={(evento) => setPesquisa(evento.target.value)} placeholder="Nome, NIF ou e-mail" />
          </div>
          <div className="w-44">
            <Seletor
              etiqueta="Estado"
              value={estado}
              onChange={(evento) => { setPagina(1); setEstado(evento.target.value); }}
              opcoes={[{ valor: "", etiqueta: "Todos" }, { valor: "activa", etiqueta: "Activas" }, { valor: "suspensa", etiqueta: "Suspensas" }]}
            />
          </div>
          <Botao type="submit" variante="secundario" icone={<Search className="h-4 w-4" />}>Filtrar</Botao>
        </form>

        {carregando ? <Carregando /> : (
          <>
            {!dados?.dados.length ? <Vazio titulo="Sem farmácias" descricao="Ainda não existem farmácias registadas." /> : (
              <Tabela cabecalho={(
                <tr>
                  <Th>Farmácia</Th><Th>Localização</Th><Th>Responsável</Th><Th>Plano</Th>
                  <Th>Registo</Th><Th>Equipa</Th><Th>Estado</Th><Th />
                </tr>
              )}>
                {dados.dados.map((farmacia) => (
                  <tr key={farmacia.id}>
                    <Td>
                      <button type="button" onClick={() => void abrir(farmacia)} className="text-left font-medium text-content hover:text-admin-green">
                        {farmacia.nome}
                      </button>
                      <p className="text-[11px] text-muted">{farmacia.nif ?? "NIF não indicado"} · {farmacia.email ?? "sem e-mail"}</p>
                    </Td>
                    <Td className="text-xs text-muted">
                      {farmacia.municipio || farmacia.provincia
                        ? `${farmacia.municipio ?? "—"}${farmacia.provincia ? ` · ${farmacia.provincia}` : ""}`
                        : "—"}
                    </Td>
                    <Td className="text-xs">{farmacia.responsavel ?? "—"}</Td>
                    <Td>
                      <p>{farmacia.plano_nome ?? "—"}</p>
                      <p className="text-[10px] text-muted">{farmacia.subscricao_estado ?? "sem subscrição"}</p>
                    </Td>
                    <Td className="text-xs text-muted">{dataAO(farmacia.criado_em)}</Td>
                    <Td>{farmacia.utilizadores} utilizador(es)</Td>
                    <Td>
                      <div className="flex flex-col gap-1">
                        {farmacia.activa ? <Selo tom="sucesso">Activa</Selo> : <Selo tom="erro">Suspensa</Selo>}
                        {farmacia.estado && farmacia.estado !== "aprovada" && (
                          <Selo tom={farmacia.estado === "pendente_aprovacao" ? "aviso" : "neutro"}>
                            {farmacia.estado === "pendente_aprovacao" ? "Pendente" : farmacia.estado === "rejeitada" ? "Rejeitada" : farmacia.estado}
                          </Selo>
                        )}
                      </div>
                    </Td>
                    <Td className="text-right">
                      <div className="flex justify-end gap-2 flex-wrap">
                        <Botao variante="secundario" className="px-2 py-1 text-xs" onClick={() => void abrir(farmacia)}>Detalhe</Botao>
                        {farmacia.estado === "pendente_aprovacao" && (
                          <>
                            <Botao variante="sucesso" className="px-2 py-1 text-xs" onClick={() => void aprovar(farmacia)}>Aprovar</Botao>
                            <Botao variante="perigo" className="px-2 py-1 text-xs" onClick={() => void rejeitar(farmacia)}>Rejeitar</Botao>
                          </>
                        )}
                        {farmacia.activa && farmacia.estado !== "pendente_aprovacao"
                          ? <Botao variante="perigo" className="px-2 py-1 text-xs" onClick={() => void suspender(farmacia)}>Suspender</Botao>
                          : farmacia.estado !== "pendente_aprovacao" && (
                            <Botao variante="sucesso" className="px-2 py-1 text-xs" onClick={() => void reactivar(farmacia)}>Reactivar</Botao>
                          )}
                      </div>
                    </Td>
                  </tr>
                ))}
              </Tabela>
            )}
            <PaginacaoBarra paginacao={dados?.paginacao} aoMudar={setPagina} />
          </>
        )}
      </Cartao>

      <Modal aberto={detalheAberto} titulo={detalhe?.nome ?? "Farmácia"} descricao="Resumo administrativo sem acesso a dados clínicos, fiscais ou operacionais." onFechar={() => setDetalheAberto(false)}>
        {detalhe && (
          <div className="space-y-4">
            <div className="grid gap-2 sm:grid-cols-3">
              <Kpi etiqueta="Utilizadores" valor={String(detalhe.utilizadores)} />
              <Kpi etiqueta="Filiais" valor={String(detalhe.filiais)} />
              <Kpi etiqueta="Tickets" valor={String(detalhe.tickets)} />
            </div>
            <div className="rounded-lg border border-line bg-surface-2 px-3 py-3 text-xs leading-relaxed text-muted">
              <p><strong className="text-content">NIF:</strong> {detalhe.nif ?? "não indicado"}</p>
              <p><strong className="text-content">E-mail:</strong> {detalhe.email ?? "não indicado"}</p>
              <p><strong className="text-content">Responsável:</strong> {detalhe.responsavel ?? "não indicado"}</p>
              <p><strong className="text-content">Localização:</strong> {[detalhe.municipio, detalhe.provincia].filter(Boolean).join(" · ") || "não indicada"}</p>
              <p><strong className="text-content">Criada em:</strong> {dataAO(detalhe.criado_em)}</p>
              <p className="mt-2 text-[11px]">
                O acesso a receitas, vendas, stock, documentos fiscais ou dados de pacientes não é concedido
                por este portal. Qualquer apoio excepcional exige autorização temporária na área de Segurança.
              </p>
            </div>
          </div>
        )}
      </Modal>
    </Pagina>
  );
}

/* ------------------------------- UTILIZADORES ----------------------------- */

function SecaoUtilizadores() {
  const [pesquisa, setPesquisa] = useState("");
  const [consulta, setConsulta] = useState("");
  const [pagina, setPagina] = useState(1);
  const caminho = `/admin/utilizadores?limit=25&page=${pagina}${consulta ? `&q=${encodeURIComponent(consulta)}` : ""}`;
  const { dados, carregando, erro, recarregar } = useRecurso<RespostaLista<UtilizadorAdmin>>(caminho);
  const [erroAcao, setErroAcao] = useState<string | null>(null);

  const alterar = async (utilizador: UtilizadorAdmin) => {
    const ativo = Number(utilizador.ativo) === 0;
    if (!window.confirm(`${ativo ? "Reactivar" : "Desactivar"} ${utilizador.nome}?`)) return;
    try {
      await pedir(`/admin/utilizadores/${utilizador.id}/estado`, {
        metodo: "PATCH",
        corpo: { ativo, motivo: ativo ? "Reactivado pela administração FS" : "Desactivado pela administração FS" },
      });
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  return (
    <Pagina titulo="Utilizadores" descricao="Contas com vínculo a farmácias. Alterações globais de estado são auditadas.">
      {erro && <Alerta>{erro}</Alerta>}
      {erroAcao && <Alerta>{erroAcao}</Alerta>}
      <Cartao>
        <form onSubmit={(evento) => { evento.preventDefault(); setPagina(1); setConsulta(pesquisa); }} className="mb-4 flex flex-wrap items-end gap-2">
          <div className="min-w-[240px] flex-1">
            <Campo etiqueta="Pesquisar" value={pesquisa} onChange={(evento) => setPesquisa(evento.target.value)} placeholder="Nome, e-mail ou farmácia" />
          </div>
          <Botao type="submit" variante="secundario" icone={<Search className="h-4 w-4" />}>Filtrar</Botao>
        </form>
        {carregando ? <Carregando /> : !dados?.dados.length ? (
          <Vazio titulo="Sem utilizadores" descricao="Não existem contas de farmácia para apresentar." />
        ) : (
          <>
            <Tabela cabecalho={(
              <tr><Th>Utilizador</Th><Th>Farmácia</Th><Th>Perfil</Th><Th>Último acesso</Th><Th>Estado</Th><Th /></tr>
            )}>
              {dados.dados.map((utilizador) => (
                <tr key={`${utilizador.membro_id}-${utilizador.id}`}>
                  <Td>
                    <p className="font-medium text-content">{utilizador.nome}</p>
                    <p className="text-[11px] text-muted">{utilizador.email}</p>
                  </Td>
                  <Td>{utilizador.empresa_nome}</Td>
                  <Td>{utilizador.papel}</Td>
                  <Td>{dataHoraAO(utilizador.ultimo_acesso_em)}</Td>
                  <Td>{Number(utilizador.ativo) === 1 ? <Selo tom="sucesso">Activo</Selo> : <Selo tom="erro">Inactivo</Selo>}</Td>
                  <Td className="text-right">
                    <Botao variante={Number(utilizador.ativo) === 1 ? "perigo" : "sucesso"} className="px-2 py-1 text-xs" onClick={() => void alterar(utilizador)}>
                      {Number(utilizador.ativo) === 1 ? "Desactivar" : "Activar"}
                    </Botao>
                  </Td>
                </tr>
              ))}
            </Tabela>
            <PaginacaoBarra paginacao={dados.paginacao} aoMudar={setPagina} />
          </>
        )}
      </Cartao>
    </Pagina>
  );
}

/* ---------------------------------- PLANOS -------------------------------- */

function SecaoPlanos() {
  const { dados, carregando, erro, recarregar } = useRecurso<{ dados: Plano[] }>("/admin/planos");
  const [aberto, setAberto] = useState(false);
  const [editando, setEditando] = useState<Plano | null>(null);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [formulario, setFormulario] = useState({ codigo: "", nome: "", descricao: "", preco: "", precoNormal: "", precoPromocional: "", precoAnual: "", periodicidade: "mensal", campanhaInicio: "", campanhaFim: "", elegibilidade: "", campanhaActiva: true, maxUtilizadores: "", maxFarmacias: "" });

  const abrirNovo = () => {
    setEditando(null);
    setFormulario({ codigo: "", nome: "", descricao: "", preco: "", precoNormal: "", precoPromocional: "", precoAnual: "", periodicidade: "mensal", campanhaInicio: "", campanhaFim: "", elegibilidade: "", campanhaActiva: true, maxUtilizadores: "", maxFarmacias: "" });
    setAberto(true);
  };

  const abrirEditar = (plano: Plano) => {
    setEditando(plano);
    setFormulario({
      codigo: plano.codigo,
      nome: plano.nome,
      descricao: plano.descricao ?? "",
      preco: kzInput(plano.preco_centavos),
      precoNormal: kzInput(plano.preco_normal_centavos ?? 0),
      precoPromocional: kzInput(plano.preco_promocional_centavos ?? plano.preco_centavos),
      precoAnual: kzInput(plano.preco_anual_centavos ?? 0),
      periodicidade: plano.periodicidade,
      campanhaInicio: plano.campanha_inicio ?? "",
      campanhaFim: plano.campanha_fim ?? "",
      elegibilidade: plano.elegibilidade ?? "",
      campanhaActiva: Number(plano.campanha_activa ?? 1) === 1,
      maxUtilizadores: String(plano.max_utilizadores ?? ""),
      maxFarmacias: String(plano.max_farmacias ?? ""),
    });
    setAberto(true);
  };

  const guardar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErroAcao(null);
    try {
      const corpo: any = {
        codigo: formulario.codigo,
        nome: formulario.nome,
        descricao: formulario.descricao || null,
        precoCentavos: paraCentavos(formulario.precoPromocional || formulario.preco),
        precoNormalCentavos: paraCentavos(formulario.precoNormal),
        precoPromocionalCentavos: paraCentavos(formulario.precoPromocional),
        precoAnualCentavos: paraCentavos(formulario.precoAnual),
        periodicidade: formulario.periodicidade,
        campanhaInicio: formulario.campanhaInicio || null,
        campanhaFim: formulario.campanhaFim || null,
        elegibilidade: formulario.elegibilidade || null,
        campanhaActiva: formulario.campanhaActiva,
        maxUtilizadores: formulario.maxUtilizadores ? Number(formulario.maxUtilizadores) : undefined,
        maxFarmacias: formulario.maxFarmacias ? Number(formulario.maxFarmacias) : undefined,
      };
      if (editando) {
        await pedir(`/admin/planos/${editando.id}`, { metodo: "PATCH", corpo });
      } else {
        await pedir("/admin/planos", { metodo: "POST", corpo });
      }
      setAberto(false);
      setEditando(null);
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  const alternar = async (plano: Plano) => {
    try {
      await pedir(`/admin/planos/${plano.id}`, { metodo: "PATCH", corpo: { activo: Number(plano.activo) === 0 } });
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  return (
    <Pagina
      titulo="Planos"
      descricao="Catálogo comercial da plataforma. Os valores são introduzidos pela administração; não há preços inventados."
      accoes={<Botao icone={<Plus className="h-4 w-4" />} onClick={abrirNovo}>Novo plano</Botao>}
    >
      {erro && <Alerta>{erro}</Alerta>}
      {erroAcao && <Alerta>{erroAcao}</Alerta>}
      <Cartao>
        {carregando ? <Carregando /> : !dados?.dados.length ? (
          <Vazio titulo="Sem planos" descricao="Crie o primeiro plano para poder atribuir subscrições." />
        ) : (
          <Tabela cabecalho={<tr><Th>Plano</Th><Th>Normal</Th><Th>Promocional</Th><Th>Anual</Th><Th>Campanha</Th><Th>Estado</Th><Th /></tr>}>
            {dados.dados.map((plano) => (
              <tr key={plano.id}>
                <Td>
                  <p className="font-medium text-content">{plano.nome}</p>
                  <p className="text-[11px] text-muted">{plano.codigo} · até {plano.max_utilizadores} utilizadores</p>
                </Td>
                <Td>{kz(plano.preco_normal_centavos ?? 0)}</Td>
                <Td className="font-semibold">{kz(plano.preco_promocional_centavos ?? plano.preco_centavos)}</Td>
                <Td>{kz(plano.preco_anual_centavos ?? 0)}</Td>
                <Td>{Number(plano.campanha_activa ?? 1) === 1 ? <Selo tom="sucesso">Activa</Selo> : <Selo tom="neutro">Inactiva</Selo>}</Td>
                <Td>{Number(plano.activo) === 1 ? <Selo tom="sucesso">Activo</Selo> : <Selo tom="neutro">Inactivo</Selo>}</Td>
                <Td className="text-right">
                  <div className="flex justify-end gap-2">
                    <Botao variante="secundario" className="px-2 py-1 text-xs" onClick={() => void abrirEditar(plano)}>Editar</Botao>
                    <Botao variante="secundario" className="px-2 py-1 text-xs" onClick={() => void alternar(plano)}>
                      {Number(plano.activo) === 1 ? "Desactivar" : "Activar"}
                    </Botao>
                  </div>
                </Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      <Modal aberto={aberto} titulo={editando ? "Editar plano" : "Novo plano"} descricao="Os valores são guardados e auditados." onFechar={() => { setAberto(false); setEditando(null); }}>
        <form onSubmit={guardar} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo etiqueta="Código" required value={formulario.codigo} onChange={(evento) => setFormulario({ ...formulario, codigo: evento.target.value.toUpperCase() })} placeholder="ESSENCIAL" disabled={Boolean(editando)} />
            <Campo etiqueta="Nome" required value={formulario.nome} onChange={(evento) => setFormulario({ ...formulario, nome: evento.target.value })} placeholder="Plano Essencial" />
            <Campo etiqueta="Preço normal (Kz)" inputMode="decimal" value={formulario.precoNormal} onChange={(evento) => setFormulario({ ...formulario, precoNormal: evento.target.value })} />
            <Campo etiqueta="Preço promocional (Kz)" inputMode="decimal" value={formulario.precoPromocional} onChange={(evento) => setFormulario({ ...formulario, precoPromocional: evento.target.value })} />
            <Campo etiqueta="Preço anual (Kz)" inputMode="decimal" value={formulario.precoAnual} onChange={(evento) => setFormulario({ ...formulario, precoAnual: evento.target.value })} />
            <Seletor
              etiqueta="Periodicidade"
              value={formulario.periodicidade}
              onChange={(evento) => setFormulario({ ...formulario, periodicidade: evento.target.value })}
              opcoes={["mensal", "trimestral", "semestral", "anual"].map((valor) => ({ valor, etiqueta: valor }))}
            />
            <Campo etiqueta="Início da campanha" type="date" value={formulario.campanhaInicio} onChange={(evento) => setFormulario({ ...formulario, campanhaInicio: evento.target.value })} />
            <Campo etiqueta="Fim da campanha" type="date" value={formulario.campanhaFim} onChange={(evento) => setFormulario({ ...formulario, campanhaFim: evento.target.value })} />
            <Campo etiqueta="Elegibilidade" value={formulario.elegibilidade} onChange={(evento) => setFormulario({ ...formulario, elegibilidade: evento.target.value })} />
            <Campo etiqueta="Máx. utilizadores" inputMode="numeric" value={formulario.maxUtilizadores} onChange={(evento) => setFormulario({ ...formulario, maxUtilizadores: evento.target.value })} />
            <Campo etiqueta="Máx. farmácias" inputMode="numeric" value={formulario.maxFarmacias} onChange={(evento) => setFormulario({ ...formulario, maxFarmacias: evento.target.value })} />
          </div>
          <Campo etiqueta="Descrição" value={formulario.descricao} onChange={(evento) => setFormulario({ ...formulario, descricao: evento.target.value })} placeholder="Limites e funcionalidades do plano" />
          <label className="flex items-center gap-2 text-sm text-content">
            <input type="checkbox" checked={formulario.campanhaActiva} onChange={(evento) => setFormulario({ ...formulario, campanhaActiva: evento.target.checked })} />
            Campanha promocional activa
          </label>
          <div className="flex justify-end gap-2 border-t border-line/70 pt-3">
            <Botao type="button" variante="secundario" onClick={() => { setAberto(false); setEditando(null); }}>Cancelar</Botao>
            <Botao type="submit">Guardar</Botao>
          </div>
        </form>
      </Modal>
    </Pagina>
  );
}

/* ------------------------------- SUBSCRIÇÕES ------------------------------ */

function SecaoSubscricoes() {
  const { dados, carregando, erro, recarregar } = useRecurso<RespostaLista<Subscricao>>("/admin/subscricoes?limit=50");
  const farmacias = useRecurso<RespostaLista<Farmacia>>("/admin/farmacias?limit=100");
  const planos = useRecurso<{ dados: Plano[] }>("/admin/planos");
  const [aberto, setAberto] = useState(false);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [formulario, setFormulario] = useState({ empresaId: "", planoId: "", inicio: hojeAo(), fim: "", estado: "pendente" });

  const criar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErroAcao(null);
    try {
      await pedir("/admin/subscricoes", {
        metodo: "POST",
        corpo: { ...formulario, fim: formulario.fim || null },
      });
      setAberto(false);
      setFormulario({ empresaId: "", planoId: "", inicio: hojeAo(), fim: "", estado: "pendente" });
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  return (
    <Pagina
      titulo="Subscrições"
      descricao="Atribuição de planos e estados comerciais. Uma nova subscrição activa substitui a anterior."
      accoes={<Botao icone={<Plus className="h-4 w-4" />} onClick={() => setAberto(true)}>Nova subscrição</Botao>}
    >
      {erro && <Alerta>{erro}</Alerta>}
      {erroAcao && <Alerta>{erroAcao}</Alerta>}
      <Cartao>
        {carregando ? <Carregando /> : !dados?.dados.length ? (
          <Vazio titulo="Sem subscrições" descricao="Atribua um plano a uma farmácia." />
        ) : (
          <Tabela cabecalho={<tr><Th>Farmácia</Th><Th>Plano</Th><Th>Período</Th><Th>Renovação</Th><Th>Estado</Th></tr>}>
            {dados.dados.map((subscricao) => (
              <tr key={subscricao.id}>
                <Td className="font-medium">{subscricao.empresa_nome ?? subscricao.empresa_id}</Td>
                <Td>{subscricao.plano_nome ?? subscricao.plano_id}</Td>
                <Td>{dataAO(subscricao.inicio)} → {subscricao.fim ? dataAO(subscricao.fim) : "sem fim"}</Td>
                <Td>{Number(subscricao.renovacao_automatica) === 1 ? "Sim" : "Não"}</Td>
                <Td><Selo tom={subscricao.estado === "activa" ? "sucesso" : subscricao.estado === "expirada" ? "erro" : "info"}>{subscricao.estado}</Selo></Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      <Modal aberto={aberto} titulo="Nova subscrição" descricao="Seleccione uma farmácia, um plano e o período." onFechar={() => setAberto(false)}>
        <form onSubmit={criar} className="space-y-3">
          <Seletor
            etiqueta="Farmácia"
            required
            vazio="Seleccionar farmácia"
            value={formulario.empresaId}
            onChange={(evento) => setFormulario({ ...formulario, empresaId: evento.target.value })}
            opcoes={(farmacias.dados?.dados ?? []).map((f) => ({ valor: f.id, etiqueta: f.nome }))}
          />
          <Seletor
            etiqueta="Plano"
            required
            vazio="Seleccionar plano"
            value={formulario.planoId}
            onChange={(evento) => setFormulario({ ...formulario, planoId: evento.target.value })}
            opcoes={(planos.dados?.dados ?? []).map((p) => ({ valor: p.id, etiqueta: `${p.nome} · ${kz(p.preco_centavos)}` }))}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo etiqueta="Início" type="date" required value={formulario.inicio} onChange={(evento) => setFormulario({ ...formulario, inicio: evento.target.value })} />
            <Campo etiqueta="Fim (opcional)" type="date" value={formulario.fim} onChange={(evento) => setFormulario({ ...formulario, fim: evento.target.value })} />
            <Seletor
              etiqueta="Estado"
              value={formulario.estado}
              onChange={(evento) => setFormulario({ ...formulario, estado: evento.target.value })}
              opcoes={["pendente", "activa", "expirada", "cancelada"].map((valor) => ({ valor, etiqueta: valor }))}
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-line/70 pt-3">
            <Botao type="button" variante="secundario" onClick={() => setAberto(false)}>Cancelar</Botao>
            <Botao type="submit">Atribuir</Botao>
          </div>
        </form>
      </Modal>
    </Pagina>
  );
}

/* --------------------------------- LICENÇAS ------------------------------- */

function SecaoLicencas() {
  const { dados, carregando, erro, recarregar } = useRecurso<RespostaLista<Licenca>>("/admin/licencas?limit=50");
  const farmacias = useRecurso<RespostaLista<Farmacia>>("/admin/farmacias?limit=100");
  const [aberto, setAberto] = useState(false);
  const [chaveEmitida, setChaveEmitida] = useState<string | null>(null);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [formulario, setFormulario] = useState({ empresaId: "", expiraEm: "" });

  const emitir = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErroAcao(null);
    try {
      const resposta = await pedir<{ dados: Licenca; aviso: string }>("/admin/licencas", {
        metodo: "POST",
        corpo: { empresaId: formulario.empresaId, expiraEm: formulario.expiraEm || null },
      });
      setChaveEmitida(resposta.dados.chave);
      setAberto(false);
      setFormulario({ empresaId: "", expiraEm: "" });
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  const revogar = async (licenca: Licenca) => {
    if (!window.confirm(`Revogar a licença de ${licenca.empresa_nome ?? licenca.empresa_id}?`)) return;
    try {
      await pedir(`/admin/licencas/${licenca.id}`, { metodo: "PATCH", corpo: { estado: "revogada" } });
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  return (
    <Pagina
      titulo="Licenças"
      descricao="Emissão e revogação de licenças por farmácia. A chave é mostrada uma única vez."
      accoes={<Botao icone={<KeyRound className="h-4 w-4" />} onClick={() => setAberto(true)}>Emitir licença</Botao>}
    >
      {erro && <Alerta>{erro}</Alerta>}
      {erroAcao && <Alerta>{erroAcao}</Alerta>}
      {chaveEmitida && (
        <Alerta tom="sucesso">
          Licença emitida. Guarde a chave num local seguro; ela não voltará a ser apresentada: <strong className="font-mono">{chaveEmitida}</strong>
        </Alerta>
      )}
      <Cartao>
        {carregando ? <Carregando /> : !dados?.dados.length ? (
          <Vazio titulo="Sem licenças" descricao="Emita a primeira licença para uma farmácia." />
        ) : (
          <Tabela cabecalho={<tr><Th>Farmácia</Th><Th>Chave</Th><Th>Emissão</Th><Th>Expira</Th><Th>Estado</Th><Th /></tr>}>
            {dados.dados.map((licenca) => (
              <tr key={licenca.id}>
                <Td className="font-medium">{licenca.empresa_nome ?? licenca.empresa_id}</Td>
                <Td><span className="font-mono text-xs">{licenca.chave}</span></Td>
                <Td>{dataAO(licenca.emitida_em)}</Td>
                <Td>{licenca.expira_em ? dataAO(licenca.expira_em) : "—"}</Td>
                <Td><Selo tom={licenca.estado === "activa" ? "sucesso" : "erro"}>{licenca.estado}</Selo></Td>
                <Td className="text-right">
                  {licenca.estado === "activa" && <Botao variante="perigo" className="px-2 py-1 text-xs" onClick={() => void revogar(licenca)}>Revogar</Botao>}
                </Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      <Modal aberto={aberto} titulo="Emitir licença" descricao="A chave é gerada pelo servidor e apresentada apenas nesta operação." onFechar={() => setAberto(false)}>
        <form onSubmit={emitir} className="space-y-3">
          <Seletor
            etiqueta="Farmácia"
            required
            vazio="Seleccionar farmácia"
            value={formulario.empresaId}
            onChange={(evento) => setFormulario({ ...formulario, empresaId: evento.target.value })}
            opcoes={(farmacias.dados?.dados ?? []).map((f) => ({ valor: f.id, etiqueta: f.nome }))}
          />
          <Campo etiqueta="Expira em (opcional)" type="date" value={formulario.expiraEm} onChange={(evento) => setFormulario({ ...formulario, expiraEm: evento.target.value })} />
          <div className="flex justify-end gap-2 border-t border-line/70 pt-3">
            <Botao type="button" variante="secundario" onClick={() => setAberto(false)}>Cancelar</Botao>
            <Botao type="submit">Emitir chave</Botao>
          </div>
        </form>
      </Modal>
    </Pagina>
  );
}

/* --------------------------------- SUPORTE -------------------------------- */

function SecaoSuporte() {
  const { dados, carregando, erro, recarregar } = useRecurso<RespostaLista<Ticket>>("/admin/tickets?limit=50");
  const [selecionado, setSelecionado] = useState<Ticket | null>(null);
  const [respostas, setRespostas] = useState<RespostaTicket[]>([]);
  const [mensagem, setMensagem] = useState("");
  const [estado, setEstado] = useState("aberto");
  const [erroAcao, setErroAcao] = useState<string | null>(null);

  const abrir = async (ticket: Ticket) => {
    setErroAcao(null);
    try {
      const resposta = await pedir<{ dados: { ticket: Ticket; respostas: RespostaTicket[] } }>(`/admin/tickets/${ticket.id}`);
      setSelecionado(resposta.dados.ticket);
      setRespostas(resposta.dados.respostas);
      setEstado(resposta.dados.ticket.estado);
      setMensagem("");
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  const responder = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (!selecionado || !mensagem.trim()) return;
    setErroAcao(null);
    try {
      await pedir(`/admin/tickets/${selecionado.id}/respostas`, { metodo: "POST", corpo: { mensagem } });
      if (estado !== selecionado.estado) {
        await pedir(`/admin/tickets/${selecionado.id}`, { metodo: "PATCH", corpo: { estado } });
      }
      await recarregar();
      await abrir(selecionado);
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  return (
    <Pagina titulo="Suporte" descricao="Pedidos das farmácias e respostas da administração. O histórico é auditado.">
      {erro && <Alerta>{erro}</Alerta>}
      {erroAcao && <Alerta>{erroAcao}</Alerta>}
      <Cartao>
        {carregando ? <Carregando /> : !dados?.dados.length ? (
          <Vazio titulo="Sem pedidos" descricao="Os pedidos de suporte das farmácias aparecem aqui." />
        ) : (
          <Tabela cabecalho={<tr><Th>Ticket</Th><Th>Farmácia</Th><Th>Assunto</Th><Th>Prioridade</Th><Th>Estado</Th><Th /></tr>}>
            {dados.dados.map((ticket) => (
              <tr key={ticket.id}>
                <Td><span className="font-mono text-xs">{ticket.numero}</span><p className="text-[11px] text-muted">{dataHoraAO(ticket.criado_em)}</p></Td>
                <Td>{ticket.empresa_nome ?? ticket.empresa_id}</Td>
                <Td className="font-medium">{ticket.assunto}</Td>
                <Td>{ticket.prioridade}</Td>
                <Td><Selo tom={ticket.estado === "resolvido" || ticket.estado === "fechado" ? "sucesso" : "info"}>{ticket.estado}</Selo></Td>
                <Td className="text-right"><Botao variante="secundario" className="px-2 py-1 text-xs" onClick={() => void abrir(ticket)}>Abrir</Botao></Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      <Modal aberto={Boolean(selecionado)} titulo={selecionado ? `${selecionado.numero} · ${selecionado.assunto}` : "Ticket"} descricao={selecionado?.empresa_nome} onFechar={() => setSelecionado(null)} largura="max-w-2xl">
        {selecionado && (
          <div className="space-y-4">
            <div className="rounded-lg border border-line bg-surface-2 px-3 py-3 text-sm leading-relaxed text-content">
              {selecionado.descricao}
            </div>
            <div className="space-y-2">
              {respostas.length === 0 ? <p className="text-xs text-muted">Sem respostas registadas.</p> : respostas.map((resposta) => (
                <div key={resposta.id} className="rounded-lg border border-line px-3 py-2">
                  <p className="text-[11px] font-medium text-content">{resposta.utilizador_nome ?? "Suporte"} · {dataHoraAO(resposta.criado_em)}</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted">{resposta.mensagem}</p>
                </div>
              ))}
            </div>
            <form onSubmit={responder} className="space-y-3 border-t border-line/70 pt-3">
              <Seletor
                etiqueta="Estado do ticket"
                value={estado}
                onChange={(evento) => setEstado(evento.target.value)}
                opcoes={["aberto", "em_progresso", "resolvido", "fechado"].map((valor) => ({ valor, etiqueta: valor }))}
              />
              <Campo etiqueta="Resposta" value={mensagem} onChange={(evento) => setMensagem(evento.target.value)} placeholder="Escreva a resposta ao pedido…" />
              <div className="flex justify-end"><Botao type="submit" icone={<Send className="h-4 w-4" />}>Enviar resposta</Botao></div>
            </form>
          </div>
        )}
      </Modal>
    </Pagina>
  );
}

/* ------------------------------- INTEGRAÇÕES ------------------------------ */

function SecaoIntegracoes() {
  const { dados, carregando, erro, recarregar } = useRecurso<{ dados: Integracao[] }>("/admin/integracoes");
  const [aberto, setAberto] = useState(false);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [formulario, setFormulario] = useState({ nome: "", tipo: "pagamentos", estado: "inactiva", url: "" });

  const criar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErroAcao(null);
    try {
      await pedir("/admin/integracoes", { metodo: "POST", corpo: { ...formulario, url: formulario.url || null } });
      setAberto(false);
      setFormulario({ nome: "", tipo: "pagamentos", estado: "inactiva", url: "" });
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  const alternar = async (integracao: Integracao) => {
    try {
      await pedir(`/admin/integracoes/${integracao.id}`, {
        metodo: "PATCH",
        corpo: { estado: integracao.estado === "activa" ? "inactiva" : "activa" },
      });
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  return (
    <Pagina
      titulo="Integrações"
      descricao="Registo de serviços externos da plataforma. Credenciais não são guardadas neste ecrã."
      accoes={<Botao icone={<Plus className="h-4 w-4" />} onClick={() => setAberto(true)}>Nova integração</Botao>}
    >
      {erro && <Alerta>{erro}</Alerta>}
      {erroAcao && <Alerta>{erroAcao}</Alerta>}
      <Cartao>
        {carregando ? <Carregando /> : !dados?.dados.length ? (
          <Vazio titulo="Sem integrações" descricao="A receita efectiva só aparece quando existir uma integração de pagamentos activa." />
        ) : (
          <Tabela cabecalho={<tr><Th>Integração</Th><Th>Tipo</Th><Th>URL</Th><Th>Estado</Th><Th /></tr>}>
            {dados.dados.map((integracao) => (
              <tr key={integracao.id}>
                <Td className="font-medium">{integracao.nome}</Td>
                <Td>{integracao.tipo}</Td>
                <Td><span className="text-xs text-muted">{integracao.url ?? "—"}</span></Td>
                <Td><Selo tom={integracao.estado === "activa" ? "sucesso" : integracao.estado === "erro" ? "erro" : "neutro"}>{integracao.estado}</Selo></Td>
                <Td className="text-right"><Botao variante="secundario" className="px-2 py-1 text-xs" onClick={() => void alternar(integracao)}>{integracao.estado === "activa" ? "Desactivar" : "Activar"}</Botao></Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      <Modal aberto={aberto} titulo="Nova integração" descricao="Metadados apenas. As credenciais devem ser configuradas no ambiente do servidor." onFechar={() => setAberto(false)}>
        <form onSubmit={criar} className="space-y-3">
          <Campo etiqueta="Nome" required value={formulario.nome} onChange={(evento) => setFormulario({ ...formulario, nome: evento.target.value })} placeholder="Ex.: Gateway de pagamentos" />
          <div className="grid gap-3 sm:grid-cols-2">
            <Seletor etiqueta="Tipo" value={formulario.tipo} onChange={(evento) => setFormulario({ ...formulario, tipo: evento.target.value })} opcoes={["pagamentos", "email", "sms", "armazenamento", "outro"].map((valor) => ({ valor, etiqueta: valor }))} />
            <Seletor etiqueta="Estado" value={formulario.estado} onChange={(evento) => setFormulario({ ...formulario, estado: evento.target.value })} opcoes={["inactiva", "activa", "erro"].map((valor) => ({ valor, etiqueta: valor }))} />
          </div>
          <Campo etiqueta="URL (opcional)" value={formulario.url} onChange={(evento) => setFormulario({ ...formulario, url: evento.target.value })} placeholder="https://…" />
          <div className="flex justify-end gap-2 border-t border-line/70 pt-3">
            <Botao type="button" variante="secundario" onClick={() => setAberto(false)}>Cancelar</Botao>
            <Botao type="submit">Registar</Botao>
          </div>
        </form>
      </Modal>
    </Pagina>
  );
}

/* ------------------------------- CONFIGURAÇÕES ---------------------------- */

function SecaoConfiguracoes() {
  const { dados, carregando, erro, recarregar } = useRecurso<{ dados: { valores: Record<string, string | null> } }>("/admin/configuracoes");
  const [valores, setValores] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState<string | null>(null);
  const [erroAcao, setErroAcao] = useState<string | null>(null);

  useEffect(() => {
    if (dados) {
      setValores({
        nome_plataforma: dados.dados.valores.nome_plataforma ?? "",
        email_suporte: dados.dados.valores.email_suporte ?? "",
        url_publica: dados.dados.valores.url_publica ?? "",
        aviso_manutencao: dados.dados.valores.aviso_manutencao ?? "",
      });
    }
  }, [dados]);

  const guardar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErroAcao(null);
    setAviso(null);
    try {
      await pedir("/admin/configuracoes", { metodo: "PUT", corpo: { valores } });
      setAviso("Configurações guardadas e auditadas.");
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  return (
    <Pagina titulo="Configurações globais" descricao="Identidade da plataforma e informação de suporte. Não altera dados das farmácias.">
      {erro && <Alerta>{erro}</Alerta>}
      {erroAcao && <Alerta>{erroAcao}</Alerta>}
      {aviso && <Alerta tom="sucesso">{aviso}</Alerta>}
      <Cartao>
        {carregando ? <Carregando /> : (
          <form onSubmit={guardar} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo etiqueta="Nome da plataforma" value={valores.nome_plataforma ?? ""} onChange={(evento) => setValores({ ...valores, nome_plataforma: evento.target.value })} />
              <Campo etiqueta="E-mail de suporte" type="email" value={valores.email_suporte ?? ""} onChange={(evento) => setValores({ ...valores, email_suporte: evento.target.value })} />
              <Campo etiqueta="URL pública" value={valores.url_publica ?? ""} onChange={(evento) => setValores({ ...valores, url_publica: evento.target.value })} placeholder="https://…" />
              <Campo etiqueta="Aviso de manutenção" value={valores.aviso_manutencao ?? ""} onChange={(evento) => setValores({ ...valores, aviso_manutencao: evento.target.value })} placeholder="Mensagem curta para a plataforma" />
            </div>
            <div className="flex justify-end"><Botao type="submit">Guardar configurações</Botao></div>
          </form>
        )}
      </Cartao>
    </Pagina>
  );
}

/* --------------------------------- AUDITORIA ------------------------------ */

function SecaoAuditoria() {
  const [pesquisa, setPesquisa] = useState("");
  const [consulta, setConsulta] = useState("");
  const caminho = `/admin/auditoria?limit=50${consulta ? `&q=${encodeURIComponent(consulta)}` : ""}`;
  const { dados, carregando, erro } = useRecurso<RespostaLista<Evento>>(caminho);

  return (
    <Pagina titulo="Auditoria" descricao="Acções da administração FS TRADING. Registos imutáveis, sem conteúdo clínico.">
      {erro && <Alerta>{erro}</Alerta>}
      <Cartao>
        <form onSubmit={(evento) => { evento.preventDefault(); setConsulta(pesquisa); }} className="mb-4 flex flex-wrap items-end gap-2">
          <div className="min-w-[240px] flex-1"><Campo etiqueta="Pesquisar" value={pesquisa} onChange={(evento) => setPesquisa(evento.target.value)} placeholder="Acção, entidade ou utilizador" /></div>
          <Botao type="submit" variante="secundario" icone={<Search className="h-4 w-4" />}>Filtrar</Botao>
        </form>
        {carregando ? <Carregando /> : !dados?.dados.length ? <Vazio titulo="Sem registos" descricao="As acções da administração serão registadas aqui." /> : (
          <Tabela cabecalho={<tr><Th>Data</Th><Th>Acção</Th><Th>Entidade</Th><Th>Utilizador</Th><Th>Detalhe</Th></tr>}>
            {dados.dados.map((evento) => (
              <tr key={evento.id}>
                <Td><span className="text-xs">{dataHoraAO(evento.criado_em)}</span></Td>
                <Td><span className="font-mono text-[11px]">{evento.acao}</span></Td>
                <Td>{evento.entidade}{evento.entidade_id ? ` · ${evento.entidade_id.slice(0, 8)}` : ""}</Td>
                <Td>{evento.utilizador_nome ?? "—"}</Td>
                <Td><span className="line-clamp-2 text-xs text-muted">{evento.detalhes ?? "—"}</span></Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>
    </Pagina>
  );
}

/* --------------------------- PAGAMENTOS SAAS ----------------------------- */

function SecaoPagamentosSubscricao() {
  const { dados, carregando, erro, recarregar } = useRecurso<RespostaLista<any>>("/admin/pagamentos-subscricao?limit=50");
  const [erroAcao, setErroAcao] = useState<string | null>(null);

  const validar = async (id: string) => {
    if (!window.confirm("Validar este pagamento e activar a subscrição?")) return;
    setErroAcao(null);
    try {
      await pedir(`/admin/pagamentos-subscricao/${id}/validar`, { metodo: "POST", corpo: {} });
      await recarregar();
    } catch (falha) { setErroAcao(mensagemErro(falha)); }
  };

  const recusar = async (id: string) => {
    const motivo = window.prompt("Motivo da recusa:");
    if (!motivo?.trim()) return;
    setErroAcao(null);
    try {
      await pedir(`/admin/pagamentos-subscricao/${id}/recusar`, { metodo: "POST", corpo: { motivo } });
      await recarregar();
    } catch (falha) { setErroAcao(mensagemErro(falha)); }
  };

  const exportar = async () => {
    try {
      const sessao = lerSessao();
      const r = await fetch("/api/admin/export/pagamentos-subscricao", { headers: sessao ? { Authorization: `Bearer ${sessao.token}` } : {} });
      if (!r.ok) throw new Error("Falha ao exportar.");
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = "lugafarma-pagamentos-subscricao.csv"; a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) { setErroAcao(e?.message ?? "Erro ao exportar."); }
  };

  return (
    <Pagina titulo="Pagamentos SaaS" descricao="Pagamentos de subscrição registados pelas farmácias. Validação manual e auditoria."
      accoes={<Botao variante="secundario" onClick={exportar}>Exportar CSV</Botao>}>
      {erro && <Alerta>{erro}</Alerta>}
      {erroAcao && <Alerta>{erroAcao}</Alerta>}
      <Cartao>
        {carregando ? <Carregando /> : !dados?.dados.length ? (
          <Vazio titulo="Sem pagamentos" descricao="Os pagamentos registados pelas farmácias aparecem aqui." />
        ) : (
          <Tabela cabecalho={<tr><Th>Empresa</Th><Th>Valor</Th><Th>Método</Th><Th>Estado</Th><Th>Criado em</Th><Th /></tr>}>
            {dados.dados.map((p: any) => (
              <tr key={p.id}>
                <Td className="font-medium">{p.empresa_nome ?? p.empresa_id}</Td>
                <Td>{kz(p.valor_centavos)}</Td>
                <Td>{p.metodo}</Td>
                <Td><Selo tom={p.estado === "confirmado" ? "sucesso" : p.estado === "recusado" ? "erro" : "aviso"}>{p.estado}</Selo></Td>
                <Td>{dataAO(p.criado_em)}</Td>
                <Td className="text-right">
                  {p.estado === "pendente" && (
                    <div className="flex justify-end gap-2">
                      <Botao variante="sucesso" className="px-2 py-1 text-xs" onClick={() => void validar(p.id)}>Validar</Botao>
                      <Botao variante="perigo" className="px-2 py-1 text-xs" onClick={() => void recusar(p.id)}>Recusar</Botao>
                    </div>
                  )}
                </Td>
              </tr>
            ))}
          </Tabela>
        )}
        <PaginacaoBarra paginacao={dados?.paginacao} aoMudar={() => {}} />
      </Cartao>
    </Pagina>
  );
}

/* -------------------------------- RELATÓRIOS ------------------------------ */

function SecaoRelatorios() {
  const { dados, carregando, erro } = useRecurso<{ dados: { farmacias: { total: number; activas: number; suspensas: number }; utilizadores: { total: number }; filiais: { total: number; activas: number }; licencas: { activas: number }; seguranca: { alertas_24h: number }; receita: { confirmada_centavos: number; pendente_centavos: number; moeda: string }; pagamentos: { pendentes: number; pendentes_centavos: number }; subscricoes: { estado: string; total: number }[]; tickets: { estado: string; total: number }[]; gerado_em: string } }>("/admin/relatorios");
  const [erroExport, setErroExport] = useState<string | null>(null);

  const exportar = async (formato: "csv" | "excel" | "pdf" = "csv") => {
    setErroExport(null);
    const caminho = formato === "excel" ? "/api/admin/relatorios/export/excel" : formato === "pdf" ? "/api/admin/relatorios/export/pdf" : "/api/admin/relatorios/export";
    const nome = formato === "excel" ? "lugafarma-relatorio-plataforma.xls" : formato === "pdf" ? "lugafarma-relatorio-plataforma.pdf" : "lugafarma-relatorio-plataforma.csv";
    try {
      const sessao = lerSessao();
      const resposta = await fetch(caminho, {
        headers: sessao ? { Authorization: `Bearer ${sessao.token}` } : {},
      });
      if (!resposta.ok) throw new Error("Não foi possível exportar o relatório.");
      const blob = await resposta.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = nome;
      link.click();
      URL.revokeObjectURL(url);
    } catch (falha) {
      setErroExport(falha instanceof Error ? falha.message : "Não foi possível exportar.");
    }
  };

  return (
    <Pagina
      titulo="Relatórios administrativos"
      descricao="Agregados da plataforma. Não incluem pacientes, medicamentos, vendas ou documentos fiscais das farmácias."
      accoes={
        <div className="flex flex-wrap gap-2">
          <Botao variante="secundario" icone={<Download className="h-4 w-4" />} onClick={() => void exportar("csv")}>CSV</Botao>
          <Botao variante="secundario" icone={<Download className="h-4 w-4" />} onClick={() => void exportar("excel")}>Excel</Botao>
          <Botao variante="secundario" icone={<Download className="h-4 w-4" />} onClick={() => void exportar("pdf")}>PDF</Botao>
        </div>
      }
    >
      {erro && <Alerta>{erro}</Alerta>}
      {erroExport && <Alerta>{erroExport}</Alerta>}
      {carregando || !dados ? <Carregando /> : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi etiqueta="Farmácias" valor={String(dados.dados.farmacias.total)} detalhe={`${dados.dados.farmacias.activas} activas · ${dados.dados.farmacias.suspensas} suspensas`} icone={<Building2 className="h-5 w-5" />} />
            <Kpi etiqueta="Utilizadores" valor={String(dados.dados.utilizadores.total)} icone={<Users className="h-5 w-5" />} />
            <Kpi etiqueta="Filiais" valor={String(dados.dados.filiais.total)} detalhe={`${dados.dados.filiais.activas} activas`} icone={<FolderTree className="h-5 w-5" />} />
            <Kpi etiqueta="Licenças activas" valor={String(dados.dados.licencas.activas)} icone={<KeyRound className="h-5 w-5" />} />
            <Kpi etiqueta="Receita confirmada" valor={kz(dados.dados.receita.confirmada_centavos)} icone={<CircleDollarSign className="h-5 w-5" />} tom="mint" />
            <Kpi etiqueta="Receita pendente" valor={kz(dados.dados.receita.pendente_centavos)} icone={<CircleDollarSign className="h-5 w-5" />} tom="amber" />
            <Kpi etiqueta="Pagamentos pendentes" valor={String(dados.dados.pagamentos.pendentes)} icone={<CreditCard className="h-5 w-5" />} />
            <Kpi etiqueta="Alertas de segurança" valor={String(dados.dados.seguranca.alertas_24h)} icone={<ShieldAlert className="h-5 w-5" />} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Cartao titulo="Subscrições por estado">
              {dados.dados.subscricoes.length === 0 ? <Vazio titulo="Sem subscrições" /> : (
                <ul className="divide-y divide-line/70">{dados.dados.subscricoes.map((linha) => <li key={linha.estado} className="flex justify-between py-2 text-sm"><span className="text-muted">{linha.estado}</span><strong>{linha.total}</strong></li>)}</ul>
              )}
            </Cartao>
            <Cartao titulo="Tickets por estado">
              {dados.dados.tickets.length === 0 ? <Vazio titulo="Sem tickets" /> : (
                <ul className="divide-y divide-line/70">{dados.dados.tickets.map((linha) => <li key={linha.estado} className="flex justify-between py-2 text-sm"><span className="text-muted">{linha.estado}</span><strong>{linha.total}</strong></li>)}</ul>
              )}
            </Cartao>
          </div>
          <p className="text-xs text-muted">Gerado em {dataHoraAO(dados.dados.gerado_em)}</p>
        </>
      )}
    </Pagina>
  );
}

/* --------------------------------- SEGURANÇA ------------------------------ */

function SecaoSeguranca() {
  const { sair } = useAuth();
  const navegar = useNavigate();
  const { dados, carregando, erro, recarregar } = useRecurso<{ dados: { administradores: AdministradorPlataforma[]; acessos: AcessoExcepcional[] } }>("/admin/seguranca");
  const farmacias = useRecurso<RespostaLista<Farmacia>>("/admin/farmacias?limit=100");
  const [mfa, setMfa] = useState<{ segredo: string; otpauth_url: string; qr?: string } | null>(null);
  const [codigosRecuperacao, setCodigosRecuperacao] = useState<string[] | null>(null);
  const [codigo, setCodigo] = useState("");
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [acesso, setAcesso] = useState({ empresaId: "", motivo: "", fim: "" });
  const [passe, setPasse] = useState({ atual: "", nova: "", confirmar: "" });
  const [aAlterarPasse, setAAlterarPasse] = useState(false);

  const alterarPasse = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErroAcao(null);
    setAviso(null);
    if (passe.nova !== passe.confirmar) {
      setErroAcao("A confirmação da nova palavra-passe não coincide.");
      return;
    }
    if (passe.nova.length < 8 || !/[A-Za-z]/.test(passe.nova) || !/\d/.test(passe.nova)) {
      setErroAcao("A nova palavra-passe deve ter pelo menos 8 caracteres, incluindo letras e números.");
      return;
    }
    setAAlterarPasse(true);
    try {
      await pedir("/auth/alterar-palavra-passe", {
        metodo: "POST",
        corpo: { palavraPasseAtual: passe.atual, palavraPasseNova: passe.nova },
      });
      setPasse({ atual: "", nova: "", confirmar: "" });
      setAviso("Palavra-passe alterada. Todas as sessões foram revogadas; inicie sessão novamente com a nova palavra-passe.");
      window.setTimeout(() => {
        sair();
        navegar("/fs-admin/entrar", { replace: true });
      }, 1500);
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    } finally {
      setAAlterarPasse(false);
    }
  };

  const iniciarMfa = async () => {
    setErroAcao(null);
    try {
      const resposta = await pedir<{ dados: { segredo: string; otpauth_url: string; qr?: string } }>("/admin/seguranca/mfa/iniciar", { metodo: "POST", corpo: {} });
      setMfa(resposta.dados);
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  const confirmarMfa = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErroAcao(null);
    try {
      const resposta = await pedir<{ dados: { ok: boolean; codigosRecuperacao?: string[] } }>("/admin/seguranca/mfa/confirmar", { metodo: "POST", corpo: { codigo } });
      setMfa(null);
      setCodigo("");
      setCodigosRecuperacao(resposta.dados.codigosRecuperacao ?? null);
      setAviso("MFA activada. O próximo login pedirá o código.");
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  const conceder = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErroAcao(null);
    try {
      await pedir("/admin/acessos-excepcionais", { metodo: "POST", corpo: acesso });
      setAcesso({ empresaId: "", motivo: "", fim: "" });
      setAviso("Acesso excepcional registado. É temporário e auditado.");
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  const revogar = async (id: string) => {
    try {
      await pedir(`/admin/acessos-excepcionais/${id}/revogar`, { metodo: "PATCH", corpo: {} });
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  return (
    <Pagina titulo="Segurança" descricao="Administradores FS, MFA e acessos excepcionais de suporte. Nenhum acesso clínico é aberto automaticamente.">
      {erro && <Alerta>{erro}</Alerta>}
      {erroAcao && <Alerta>{erroAcao}</Alerta>}
      {aviso && <Alerta tom="sucesso">{aviso}</Alerta>}

      <Cartao titulo="Administradores da plataforma" descricao="Contas criadas exclusivamente por provisionamento seguro.">
        {carregando ? <Carregando /> : (
          <Tabela cabecalho={<tr><Th>Administrador</Th><Th>Estado</Th><Th>MFA</Th><Th>Último acesso</Th></tr>}>
            {(dados?.dados.administradores ?? []).map((admin) => (
              <tr key={admin.id}>
                <Td><p className="font-medium">{admin.nome}</p><p className="text-[11px] text-muted">{admin.email}</p></Td>
                <Td>{Number(admin.admin_ativo) === 1 ? <Selo tom="sucesso">Activo</Selo> : <Selo tom="erro">Inactivo</Selo>}</Td>
                <Td>{Number(admin.mfa_habilitado) === 1 ? <Selo tom="sucesso">Activa</Selo> : <Selo tom="aviso">Inactiva</Selo>}</Td>
                <Td>{dataHoraAO(admin.ultimo_acesso_em)}</Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      <Cartao
        titulo="Palavra-passe da minha conta"
        descricao="Altere a credencial desta conta. A nova palavra-passe não é apresentada nem guardada em texto simples."
      >
        <form onSubmit={alterarPasse} className="grid gap-3 md:grid-cols-3">
          <Campo
            etiqueta="Palavra-passe actual"
            type="password"
            autoComplete="current-password"
            required
            value={passe.atual}
            onChange={(evento) => setPasse({ ...passe, atual: evento.target.value })}
          />
          <Campo
            etiqueta="Nova palavra-passe"
            type="password"
            autoComplete="new-password"
            required
            value={passe.nova}
            onChange={(evento) => setPasse({ ...passe, nova: evento.target.value })}
            ajuda="Mínimo 8 caracteres, com letras e números."
          />
          <Campo
            etiqueta="Confirmar nova palavra-passe"
            type="password"
            autoComplete="new-password"
            required
            value={passe.confirmar}
            onChange={(evento) => setPasse({ ...passe, confirmar: evento.target.value })}
          />
          <div className="md:col-span-3 flex flex-wrap items-center gap-3">
            <Botao type="submit" carregando={aAlterarPasse}>Alterar palavra-passe</Botao>
            <p className="text-[11px] text-muted">
              Ao confirmar, todas as sessões desta conta são revogadas. Volte a entrar com a nova palavra-passe.
            </p>
          </div>
        </form>
      </Cartao>

      <div className="grid gap-4 lg:grid-cols-2">
        <Cartao titulo="Autenticação multifactor" descricao="TOTP compatível com aplicações autenticadoras.">
          {codigosRecuperacao ? (
            <div className="space-y-3">
              <Alerta tom="sucesso">MFA activada. Guarde estes códigos de recuperação num local seguro; são apresentados uma única vez.</Alerta>
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-line bg-surface-2 p-3 font-mono text-xs">
                {codigosRecuperacao.map((c) => <span key={c}>{c}</span>)}
              </div>
              <Botao type="button" variante="secundario" onClick={() => setCodigosRecuperacao(null)}>Fechar</Botao>
            </div>
          ) : mfa ? (
            <form onSubmit={confirmarMfa} className="space-y-3">
              {mfa.qr && <img src={mfa.qr} alt="QR Code MFA" className="mx-auto h-40 w-40" />}
              <Alerta tom="info">
                Ou introduza este segredo manualmente: <strong className="break-all font-mono">{mfa.segredo}</strong>
              </Alerta>
              <Campo etiqueta="Código de 6 dígitos" inputMode="numeric" maxLength={6} required value={codigo} onChange={(evento) => setCodigo(evento.target.value.replace(/\D/g, "").slice(0, 6))} />
              <div className="flex gap-2"><Botao type="submit">Confirmar MFA</Botao><Botao type="button" variante="secundario" onClick={() => setMfa(null)}>Cancelar</Botao></div>
            </form>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs leading-relaxed text-muted">A MFA é opcional. Quando activa, o login exige um código TOTP para além da palavra-passe.</p>
              <Botao variante="secundario" icone={<LockKeyhole className="h-4 w-4" />} onClick={() => void iniciarMfa()}>Configurar MFA</Botao>
            </div>
          )}
        </Cartao>

        <Cartao titulo="Acesso excepcional de suporte" descricao="Máximo 24 horas. Registado e revogável.">
          <form onSubmit={conceder} className="space-y-3">
            <Seletor etiqueta="Farmácia" required vazio="Seleccionar farmácia" value={acesso.empresaId} onChange={(evento) => setAcesso({ ...acesso, empresaId: evento.target.value })} opcoes={(farmacias.dados?.dados ?? []).map((f) => ({ valor: f.id, etiqueta: f.nome }))} />
            <Campo etiqueta="Motivo" required value={acesso.motivo} onChange={(evento) => setAcesso({ ...acesso, motivo: evento.target.value })} placeholder="Pedido de suporte n.º…" />
            <Campo etiqueta="Termina em" type="date" required value={acesso.fim} onChange={(evento) => setAcesso({ ...acesso, fim: evento.target.value })} />
            <Botao type="submit">Registar concessão</Botao>
          </form>
        </Cartao>
      </div>

      <Cartao titulo="Concessões registadas">
        {!dados?.dados.acessos.length ? <Vazio titulo="Sem concessões" descricao="Nenhum acesso excepcional foi autorizado." /> : (
          <Tabela cabecalho={<tr><Th>Farmácia</Th><Th>Motivo</Th><Th>Período</Th><Th>Estado</Th><Th /></tr>}>
            {dados.dados.acessos.map((item) => (
              <tr key={item.id}>
                <Td>{item.empresa_nome}</Td>
                <Td>{item.motivo}</Td>
                <Td>{dataAO(item.inicio)} → {dataAO(item.fim)}</Td>
                <Td>{Number(item.revogado) === 1 ? <Selo tom="neutro">Revogado</Selo> : <Selo tom="info">Registado</Selo>}</Td>
                <Td className="text-right">{Number(item.revogado) === 0 && <Botao variante="perigo" className="px-2 py-1 text-xs" onClick={() => void revogar(item.id)}>Revogar</Botao>}</Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>
    </Pagina>
  );
}

/* ----------------------------- EQUIPA FS TRADING --------------------------- */

interface MembroFS {
  id: string; utilizador_id: string; papel: string; ativo: number;
  data_entrada: string | null; origem: string | null; convidado_por: string | null;
  nome: string; email: string; ultimo_acesso_em: string | null;
  convidado_por_nome: string | null; admin_ativo: number | null; mfa_habilitado: number | null;
}

interface RegistoFS {
  id: string; nome: string; email: string; telefone: string | null; funcao_pretendida: string | null;
  justificacao: string | null; estado: string; email_confirmado_em: string | null;
  papel_atribuido: string | null; aprovado_por: string | null; aprovado_em: string | null;
  rejeitado_por: string | null; rejeitado_em: string | null; motivo_decisao: string | null;
  suspensao_por: string | null; suspenso_em: string | null; revogado_por: string | null; revogado_em: string | null;
  utilizador_id: string; criado_em: string; actualizado_em: string;
}

interface ConviteFS {
  id: string; email: string; nome: string | null; papel: string; estado: string;
  criado_em: string; expira_em: string; aceite_em: string | null; revogado_em: string | null;
  criado_por_nome: string | null;
}

function SecaoMembros() {
  const { dados, carregando, erro, recarregar } = useRecurso<{
    dados: { empresa: { id: string; nome: string }; membros: MembroFS[]; convites: ConviteFS[]; papeis: string[] };
  }>("/admin/membros");
  const { dados: dadosRegistos, recarregar: recarregarRegistos } = useRecurso<{ dados: RegistoFS[] }>("/admin/registos-fs");
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [convite, setConvite] = useState({ email: "", nome: "", papel: "tecnico_fs" });
  const [tokenGerado, setTokenGerado] = useState<string | null>(null);
  const [linkGerado, setLinkGerado] = useState<string | null>(null);

  const convidar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErroAcao(null);
    setAviso(null);
    setTokenGerado(null);
    setLinkGerado(null);
    try {
      const resposta = await pedir<{ dados: { token: string; caminho_aceitacao: string; convite: ConviteFS } }>(
        "/admin/membros/convites", { metodo: "POST", corpo: convite },
      );
      setTokenGerado(resposta.dados.token);
      setLinkGerado(`${window.location.origin}${resposta.dados.caminho_aceitacao}`);
      setAviso(`Convite criado para ${convite.email}. Envie o link abaixo por email manualmente.`);
      setConvite({ email: "", nome: "", papel: "tecnico_fs" });
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  const alterar = async (membro: MembroFS, campos: { papel?: string; ativo?: boolean }) => {
    setErroAcao(null);
    try {
      await pedir(`/admin/membros/${membro.id}`, { metodo: "PATCH", corpo: campos });
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  const revogar = async (id: string) => {
    if (!window.confirm("Revogar este convite?")) return;
    setErroAcao(null);
    try {
      await pedir(`/admin/convites/${id}`, { metodo: "DELETE" });
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  const copiar = async (texto: string) => {
    try { await navigator.clipboard.writeText(texto); setAviso("Copiado para a área de transferência."); }
    catch { setErroAcao("Não foi possível copiar."); }
  };

  const aprovarRegisto = async (registo: RegistoFS) => {
    const papel = window.prompt("Perfil a atribuir (administrador_fs ou tecnico_fs):", "tecnico_fs");
    if (!papel) return;
    setErroAcao(null);
    try {
      await pedir(`/admin/registos-fs/${registo.id}/aprovar`, { metodo: "POST", corpo: { papel } });
      await recarregar();
      await recarregarRegistos();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };
  const rejeitarRegisto = async (registo: RegistoFS) => {
    const motivo = window.prompt("Motivo da rejeição (opcional):") ?? "";
    setErroAcao(null);
    try {
      await pedir(`/admin/registos-fs/${registo.id}/rejeitar`, { metodo: "POST", corpo: { motivo } });
      await recarregarRegistos();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };
  const suspenderRegisto = async (registo: RegistoFS) => {
    const motivo = window.prompt("Motivo da suspensão (opcional):") ?? "";
    setErroAcao(null);
    try {
      await pedir(`/admin/registos-fs/${registo.id}/suspender`, { metodo: "POST", corpo: { motivo } });
      await recarregarRegistos();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };
  const revogarRegisto = async (registo: RegistoFS) => {
    if (!window.confirm("Revogar o acesso deste membro?")) return;
    const motivo = window.prompt("Motivo (opcional):") ?? "";
    setErroAcao(null);
    try {
      await pedir(`/admin/registos-fs/${registo.id}/revogar`, { metodo: "POST", corpo: { motivo } });
      await recarregarRegistos();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  if (carregando) return <Carregando texto="A carregar equipa FS TRADING…" />;
  if (erro) return <Alerta>{erro}</Alerta>;
  if (!dados) return null;
  const d = dados.dados;

  return (
    <Pagina titulo="Equipa FS TRADING" descricao="Membros internos da organização gestora. Convites auditados e revogáveis.">
      {erroAcao && <Alerta>{erroAcao}</Alerta>}
      {aviso && <Alerta tom="sucesso">{aviso}</Alerta>}

      <Cartao titulo="Organização" descricao="Estrutura reutilizada e independente das farmácias clientes.">
        <div className="grid gap-2 text-sm sm:grid-cols-2">
          <p><span className="text-muted">Nome:</span> {d.empresa.nome}</p>
          <p><span className="text-muted">Tipo:</span> plataforma (organização gestora)</p>
          <p><span className="text-muted">Membros activos:</span> {d.membros.filter((m) => m.ativo).length}</p>
          <p><span className="text-muted">Convites pendentes:</span> {d.convites.filter((c) => c.estado === "pendente").length}</p>
        </div>
      </Cartao>

      <Cartao titulo="Convidar membro" descricao="O convite não cria conta; exige código, email e palavra-passe do convidado.">
        <form onSubmit={convidar} className="grid gap-3 md:grid-cols-4">
          <div className="md:col-span-2"><Campo etiqueta="Email" type="email" required value={convite.email} onChange={(e) => setConvite({ ...convite, email: e.target.value })} /></div>
          <div><Campo etiqueta="Nome (opcional)" value={convite.nome} onChange={(e) => setConvite({ ...convite, nome: e.target.value })} /></div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-muted">Perfil</label>
            <select
              value={convite.papel}
              onChange={(e) => setConvite({ ...convite, papel: e.target.value })}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-content"
            >
              {d.papeis.map((papel) => (
                <option key={papel} value={papel}>{papel}</option>
              ))}
            </select>
          </div>
          <div className="md:col-span-4"><Botao type="submit" icone={<UserPlus className="h-4 w-4" />}>Criar convite</Botao></div>
        </form>

        {tokenGerado && linkGerado && (
          <div className="mt-4 space-y-2 rounded-xl border border-line bg-surface-2 p-3 text-xs">
            <p className="font-semibold text-content">Convite criado. Copie e envie por email manualmente:</p>
            <div className="flex flex-wrap gap-2">
              <Botao variante="secundario" className="px-2 py-1 text-xs" onClick={() => void copiar(linkGerado)}>Copiar link</Botao>
              <Botao variante="secundario" className="px-2 py-1 text-xs" onClick={() => void copiar(tokenGerado)}>Copiar código</Botao>
            </div>
            <p className="break-all font-mono text-[11px] text-muted">{linkGerado}</p>
            <p className="text-muted">Código: {tokenGerado}</p>
          </div>
        )}
      </Cartao>

      <Cartao titulo="Membros">
        {d.membros.length === 0 ? <Vazio titulo="Sem membros" descricao="Ainda não existem membros internos registados." /> : (
          <Tabela cabecalho={<tr><Th>Nome</Th><Th>Email</Th><Th>Perfil</Th><Th>Estado</Th><Th>Entrada</Th><Th>Convidado por</Th><Th /></tr>}>
            {d.membros.map((membro) => (
              <tr key={membro.id}>
                <Td><p className="font-medium">{membro.nome}</p></Td>
                <Td className="text-xs text-muted">{membro.email}</Td>
                <Td>
                  <select
                    value={membro.papel}
                    disabled={membro.papel === "superadministrador" && d.membros.filter((m) => m.papel === "superadministrador" && m.ativo).length <= 1}
                    onChange={(e) => void alterar(membro, { papel: e.target.value })}
                    className="rounded border border-line bg-surface px-2 py-1 text-xs"
                  >
                    {d.papeis.concat("superadministrador").map((papel) => (
                      <option key={papel} value={papel}>{papel}</option>
                    ))}
                  </select>
                </Td>
                <Td>{membro.ativo ? <Selo tom="sucesso">Activo</Selo> : <Selo tom="neutro">Inactivo</Selo>}</Td>
                <Td className="text-xs">{membro.data_entrada ? new Date(membro.data_entrada).toLocaleDateString("pt-PT") : "—"}</Td>
                <Td className="text-xs text-muted">{membro.convidado_por_nome ?? "—"}</Td>
                <Td className="text-right">
                  {membro.papel !== "superadministrador" && (
                    <Botao
                      variante="secundario"
                      className="px-2 py-1 text-xs"
                      onClick={() => void alterar(membro, { ativo: !membro.ativo })}
                    >
                      {membro.ativo ? "Desactivar" : "Reactivar"}
                    </Botao>
                  )}
                </Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      <Cartao titulo="Convites">
        {d.convites.length === 0 ? <Vazio titulo="Sem convites" descricao="Nenhum convite foi emitido." /> : (
          <Tabela cabecalho={<tr><Th>Email</Th><Th>Perfil</Th><Th>Estado</Th><Th>Criado em</Th><Th>Expira em</Th><Th /></tr>}>
            {d.convites.map((convite) => (
              <tr key={convite.id}>
                <Td>{convite.email}{convite.nome ? ` · ${convite.nome}` : ""}</Td>
                <Td>{convite.papel}</Td>
                <Td><Selo tom={convite.estado === "aceite" ? "sucesso" : convite.estado === "pendente" ? "aviso" : "neutro"}>{convite.estado}</Selo></Td>
                <Td className="text-xs">{new Date(convite.criado_em).toLocaleDateString("pt-PT")}</Td>
                <Td className="text-xs">{new Date(convite.expira_em).toLocaleDateString("pt-PT")}</Td>
                <Td className="text-right">
                  {convite.estado === "pendente" && (
                    <Botao variante="perigo" className="px-2 py-1 text-xs" onClick={() => void revogar(convite.id)}>Revogar</Botao>
                  )}
                </Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      <Cartao titulo="Candidaturas de registo FS TRADING" descricao="Registo self-service com confirmação de email e aprovação manual.">
        {(!dadosRegistos?.dados || dadosRegistos.dados.length === 0) ? <Vazio titulo="Sem candidaturas" descricao="Nenhum pedido de registo." /> : (
          <Tabela cabecalho={<tr><Th>Nome</Th><Th>Email</Th><Th>Função pretendida</Th><Th>Estado</Th><Th>Registo</Th><Th /></tr>}>
            {dadosRegistos.dados.map((registo) => (
              <tr key={registo.id}>
                <Td><p className="font-medium">{registo.nome}</p></Td>
                <Td className="text-xs text-muted">{registo.email}</Td>
                <Td className="text-xs">{registo.funcao_pretendida ?? "—"}</Td>
                <Td><Selo tom={registo.estado === "aprovado" ? "sucesso" : registo.estado === "email_confirmado" ? "aviso" : registo.estado === "rejeitado" || registo.estado === "revogado" ? "neutro" : "aviso"}>{registo.estado}</Selo></Td>
                <Td className="text-xs">{new Date(registo.criado_em).toLocaleDateString("pt-PT")}</Td>
                <Td className="text-right space-x-1">
                  {registo.estado === "email_confirmado" && (
                    <Botao variante="secundario" className="px-2 py-1 text-xs" onClick={() => void aprovarRegisto(registo)}>Aprovar</Botao>
                  )}
                  {registo.estado === "email_confirmado" && (
                    <Botao variante="perigo" className="px-2 py-1 text-xs" onClick={() => void rejeitarRegisto(registo)}>Rejeitar</Botao>
                  )}
                  {registo.estado === "aprovado" && (
                    <>
                      <Botao variante="secundario" className="px-2 py-1 text-xs" onClick={() => void suspenderRegisto(registo)}>Suspender</Botao>
                      <Botao variante="perigo" className="px-2 py-1 text-xs" onClick={() => void revogarRegisto(registo)}>Revogar</Botao>
                    </>
                  )}
                </Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>
    </Pagina>
  );
}

/* --------------------------- ORGANIZAÇÕES E FILIAIS ----------------------- */

interface FilialAdmin {
  id: string; nome: string; codigo: string; municipio: string | null; provincia: string | null;
  principal: boolean; activa: boolean;
}

interface OrganizacaoAdmin {
  id: string; nome: string; nif: string | null; email: string | null; telefone: string | null;
  ativo: number; activa: boolean; criado_em: string; utilizadores: number; filiais_activas: number;
  subscricoes_activas: number; receita_confirmada_centavos: number;
  filiais: FilialAdmin[];
}

function SecaoOrganizacoes() {
  const { dados, carregando, erro, recarregar } = useRecurso<{ dados: OrganizacaoAdmin[]; actualizado_em: string }>("/admin/organizacoes");
  const [pesquisa, setPesquisa] = useState("");

  const lista = useMemo(() => {
    const termo = pesquisa.trim().toLowerCase();
    if (!dados?.dados) return [];
    if (!termo) return dados.dados;
    return dados.dados.filter((organizacao) =>
      [organizacao.nome, organizacao.nif, organizacao.email, ...organizacao.filiais.map((filial) => filial.nome)]
        .some((valor) => String(valor ?? "").toLowerCase().includes(termo)),
    );
  }, [dados, pesquisa]);

  return (
    <Pagina
      titulo="Organizações e filiais"
      descricao="Estrutura das farmácias clientes. O portal mostra apenas a organização e as filiais, sem aceder a dados clínicos ou fiscais."
      accoes={<Botao variante="secundario" icone={<RefreshCw className="h-4 w-4" />} onClick={() => void recarregar()}>Actualizar</Botao>}
    >
      {erro && <Alerta>{erro}</Alerta>}
      <Cartao>
        <div className="mb-4 max-w-md">
          <Campo
            etiqueta="Pesquisar organização ou filial"
            value={pesquisa}
            onChange={(evento) => setPesquisa(evento.target.value)}
            placeholder="Nome, NIF, e-mail ou filial"
          />
        </div>
        {carregando ? <Carregando /> : lista.length === 0 ? (
          <Vazio titulo="Sem organizações" descricao="Não existem farmácias que correspondam à pesquisa." icone={<FolderTree className="h-5 w-5" />} />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {lista.map((organizacao) => (
              <article key={organizacao.id} className="rounded-2xl border border-line bg-surface-2/55 p-4 transition hover:border-admin-green/25 hover:bg-surface-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate font-display text-sm font-semibold text-content">{organizacao.nome}</h3>
                    <p className="mt-0.5 text-[11px] text-muted">{organizacao.nif ?? "NIF não indicado"} · {organizacao.email ?? "sem e-mail"}</p>
                  </div>
                  <Selo tom={organizacao.activa ? "sucesso" : "erro"}>{organizacao.activa ? "Activa" : "Suspensa"}</Selo>
                </div>
                <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                  <div className="rounded-lg border border-line bg-surface px-2 py-2">
                    <p className="font-display text-base font-semibold text-content">{organizacao.utilizadores}</p>
                    <p className="text-[9px] uppercase tracking-wide text-muted">Membros</p>
                  </div>
                  <div className="rounded-lg border border-line bg-surface px-2 py-2">
                    <p className="font-display text-base font-semibold text-content">{organizacao.filiais_activas}</p>
                    <p className="text-[9px] uppercase tracking-wide text-muted">Filiais</p>
                  </div>
                  <div className="rounded-lg border border-line bg-surface px-2 py-2">
                    <p className="font-display text-base font-semibold text-content">{organizacao.subscricoes_activas}</p>
                    <p className="text-[9px] uppercase tracking-wide text-muted">Subscrições</p>
                  </div>
                  <div className="rounded-lg border border-line bg-surface px-2 py-2">
                    <p className="font-display text-xs font-semibold text-content">{kz(organizacao.receita_confirmada_centavos)}</p>
                    <p className="text-[9px] uppercase tracking-wide text-muted">Receita</p>
                  </div>
                </div>
                <details className="group mt-3 rounded-lg border border-line bg-surface px-3 py-2">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[11px] font-semibold text-content">
                    <span>Filiais ({organizacao.filiais.length})</span>
                    <ChevronRight className="h-3.5 w-3.5 text-muted transition group-open:rotate-90" />
                  </summary>
                  {organizacao.filiais.length === 0 ? (
                    <p className="pt-2 text-[11px] text-muted">Sem filiais registadas.</p>
                  ) : (
                    <ul className="mt-2 divide-y divide-line/60">
                      {organizacao.filiais.map((filial) => (
                        <li key={filial.id} className="flex items-center justify-between gap-2 py-1.5 text-[11px]">
                          <span className="min-w-0 truncate text-content">
                            {filial.nome} <span className="text-faint">· {filial.codigo}</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            {filial.principal && <Selo tom="info">Principal</Selo>}
                            <Selo tom={filial.activa ? "sucesso" : "neutro"}>{filial.activa ? "Activa" : "Inactiva"}</Selo>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </details>
              </article>
            ))}
          </div>
        )}
      </Cartao>
    </Pagina>
  );
}

/* --------------------------- CONVITES E APROVAÇÕES ------------------------ */

function SecaoConvites() {
  const { sessao } = useAuth();
  const podeGerir = pode(sessao, "plataforma:membros:gerir");
  const membros = useRecurso<{ dados: { empresa: { id: string; nome: string }; membros: MembroFS[]; convites: ConviteFS[]; papeis: string[] } }>("/admin/membros");
  const registos = useRecurso<{ dados: RegistoFS[] }>("/admin/registos-fs");
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const convitesPendentes = (membros.dados?.dados.convites ?? []).filter((convite) => convite.estado === "pendente");
  const registosPendentes = (registos.dados?.dados ?? []).filter((registo) => registo.estado === "email_confirmado");

  const revogar = async (convite: ConviteFS) => {
    if (!window.confirm(`Revogar o convite de ${convite.email}?`)) return;
    setErroAcao(null);
    setAviso(null);
    try {
      await pedir(`/admin/convites/${convite.id}`, { metodo: "DELETE" });
      setAviso("Convite revogado.");
      await membros.recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  const aprovar = async (registo: RegistoFS) => {
    const papel = window.prompt("Perfil a atribuir (administrador_fs ou tecnico_fs):", "tecnico_fs");
    if (!papel) return;
    setErroAcao(null);
    setAviso(null);
    try {
      await pedir(`/admin/registos-fs/${registo.id}/aprovar`, { metodo: "POST", corpo: { papel } });
      setAviso(`Candidatura de ${registo.nome} aprovada.`);
      await Promise.all([membros.recarregar(), registos.recarregar()]);
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  const rejeitar = async (registo: RegistoFS) => {
    const motivo = window.prompt("Motivo da rejeição (opcional):") ?? "";
    setErroAcao(null);
    setAviso(null);
    try {
      await pedir(`/admin/registos-fs/${registo.id}/rejeitar`, { metodo: "POST", corpo: { motivo } });
      setAviso("Candidatura rejeitada.");
      await registos.recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  if (membros.carregando || registos.carregando) return <Carregando texto="A carregar convites e aprovações…" />;
  if (membros.erro) return <Alerta>{membros.erro}</Alerta>;
  if (registos.erro) return <Alerta>{registos.erro}</Alerta>;

  return (
    <Pagina
      titulo="Convites e aprovações"
      descricao="Fluxos de entrada da equipa FS TRADING. Cada decisão fica registada na auditoria."
      accoes={<Botao variante="secundario" icone={<RefreshCw className="h-4 w-4" />} onClick={() => { void membros.recarregar(); void registos.recarregar(); }}>Actualizar</Botao>}
    >
      {erroAcao && <Alerta>{erroAcao}</Alerta>}
      {aviso && <Alerta tom="sucesso">{aviso}</Alerta>}
      {!podeGerir && <Alerta tom="info">O seu perfil pode consultar os pedidos, mas não aprovar ou revogar membros.</Alerta>}

      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi etiqueta="Convites pendentes" valor={String(convitesPendentes.length)} icone={<UserPlus className="h-5 w-5" />} tom="sky" />
        <Kpi etiqueta="Candidaturas por aprovar" valor={String(registosPendentes.length)} icone={<UserCheck className="h-5 w-5" />} tom="mint" />
        <Kpi etiqueta="Membros activos" valor={String((membros.dados?.dados.membros ?? []).filter((membro) => membro.ativo).length)} icone={<Users className="h-5 w-5" />} tom="navy" />
      </div>

      <Cartao titulo="Convites pendentes" descricao="Links de adesão emitidos pelo servidor e ainda não utilizados.">
        {convitesPendentes.length === 0 ? (
          <Vazio titulo="Sem convites pendentes" descricao="Todos os convites emitidos foram aceites ou revogados." />
        ) : (
          <Tabela cabecalho={<tr><Th>E-mail</Th><Th>Nome</Th><Th>Perfil</Th><Th>Emitido</Th><Th>Expira</Th><Th /></tr>}>
            {convitesPendentes.map((convite) => (
              <tr key={convite.id}>
                <Td className="text-xs">{convite.email}</Td>
                <Td className="text-xs">{convite.nome ?? "—"}</Td>
                <Td className="text-xs">{convite.papel}</Td>
                <Td className="text-xs text-muted">{dataAO(convite.criado_em)}</Td>
                <Td className="text-xs text-muted">{dataAO(convite.expira_em)}</Td>
                <Td className="text-right">
                  {podeGerir && <Botao variante="perigo" className="px-2 py-1 text-xs" onClick={() => void revogar(convite)}>Revogar</Botao>}
                </Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      <Cartao titulo="Candidaturas de registo" descricao="Pedidos com e-mail confirmado à espera de decisão.">
        {registosPendentes.length === 0 ? (
          <Vazio titulo="Sem candidaturas pendentes" descricao="Não existem pedidos com e-mail confirmado à espera de aprovação." />
        ) : (
          <Tabela cabecalho={<tr><Th>Nome</Th><Th>E-mail</Th><Th>Função pretendida</Th><Th>Registo</Th><Th /></tr>}>
            {registosPendentes.map((registo) => (
              <tr key={registo.id}>
                <Td><p className="font-medium">{registo.nome}</p></Td>
                <Td className="text-xs text-muted">{registo.email}</Td>
                <Td className="text-xs">{registo.funcao_pretendida ?? "—"}</Td>
                <Td className="text-xs text-muted">{dataAO(registo.criado_em)}</Td>
                <Td className="space-x-1 text-right">
                  {podeGerir && <Botao variante="sucesso" className="px-2 py-1 text-xs" onClick={() => void aprovar(registo)}>Aprovar</Botao>}
                  {podeGerir && <Botao variante="perigo" className="px-2 py-1 text-xs" onClick={() => void rejeitar(registo)}>Rejeitar</Botao>}
                </Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>
    </Pagina>
  );
}

/* ------------------------------- NOTIFICAÇÕES ----------------------------- */

interface NotificacaoAdmin {
  id: string; tipo: string; titulo: string; descricao: string; modulo: string;
  criado_em: string; lida: boolean;
}

function SecaoNotificacoes({ aoNavegar }: { aoNavegar: (aba: Aba) => void }) {
  const { dados, carregando, erro, recarregar } = useRecurso<{ dados: { itens: NotificacaoAdmin[]; nao_lidas: number; actualizado_em: string } }>("/admin/notificacoes");
  const [erroAcao, setErroAcao] = useState<string | null>(null);

  const marcar = async (item: NotificacaoAdmin) => {
    if (item.lida) return;
    try {
      await pedir(`/admin/notificacoes/${encodeURIComponent(item.id)}/lida`, { metodo: "POST", corpo: {} });
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    }
  };

  if (carregando) return <Carregando texto="A carregar notificações reais…" />;
  if (erro) return <Alerta>{erro}</Alerta>;
  if (!dados) return null;

  return (
    <Pagina
      titulo="Notificações"
      descricao="Eventos reais dos módulos da plataforma. A leitura é registada por utilizador."
      accoes={<Botao variante="secundario" icone={<RefreshCw className="h-4 w-4" />} onClick={() => void recarregar()}>Actualizar</Botao>}
    >
      {erroAcao && <Alerta>{erroAcao}</Alerta>}
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi etiqueta="Não lidas" valor={String(dados.dados.nao_lidas)} icone={<Bell className="h-5 w-5" />} tom="mint" />
        <Kpi etiqueta="Total de eventos" valor={String(dados.dados.itens.length)} icone={<Activity className="h-5 w-5" />} tom="sky" />
        <Kpi etiqueta="Actualizado" valor={dataHoraAO(dados.dados.actualizado_em)} icone={<RefreshCw className="h-5 w-5" />} tom="navy" />
      </div>
      <Cartao titulo="Todos os eventos" descricao="Farmacêuticas, suporte, pagamentos, renovações, segurança e backups.">
        {dados.dados.itens.length === 0 ? (
          <Vazio titulo="Sem notificações" descricao="Não existem eventos pendentes neste momento." icone={<Bell className="h-5 w-5" />} />
        ) : (
          <ul className="divide-y divide-line/60">
            {dados.dados.itens.map((item) => (
              <li key={item.id} className="flex flex-wrap items-start gap-3 py-3">
                <span className={cn(
                  "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
                  item.lida ? "bg-surface-3 text-muted" : "bg-admin-green/12 text-admin-green",
                )}>
                  <Bell className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-content">{item.titulo}</p>
                    {!item.lida && <Selo tom="sucesso">Nova</Selo>}
                  </div>
                  <p className="mt-0.5 text-xs text-muted">{item.descricao}</p>
                  <p className="mt-1 text-[10px] text-faint">{dataHoraAO(item.criado_em)}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Botao variante="secundario" className="px-2 py-1 text-xs" onClick={() => aoNavegar(item.modulo as Aba)}>Abrir</Botao>
                  {!item.lida && <Botao variante="fantasma" className="px-2 py-1 text-xs" onClick={() => void marcar(item)}>Marcar lida</Botao>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Cartao>
    </Pagina>
  );
}

/* ------------------------------- MONITORIZAÇÃO ---------------------------- */

interface MonitorizacaoAdmin {
  actualizado_em: string;
  sistema: {
    estado: string; uptime_segundos: number; memoria_rss_bytes: number; memoria_heap_bytes: number;
    carga_1m: number; plataforma: string; arquitectura: string; node: string; host: string;
  };
  base_dados: {
    estado: string; ficheiro: string; tamanho_bytes: number; wal_bytes: number; tabelas: Record<string, number>;
  };
  backups: { total: number; ultimo: BackupFicheiro | null; pasta_configurada: boolean };
  servicos: { nome: string; estado: string }[];
}

interface BackupFicheiro { nome: string; tamanho_bytes: number; criado_em: string }

function formatarBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const unidades = ["B", "KB", "MB", "GB"];
  const indice = Math.min(unidades.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** indice).toFixed(indice === 0 ? 0 : 1)} ${unidades[indice]}`;
}

function formatarDuracao(segundos: number) {
  const total = Math.max(0, Math.round(segundos));
  const dias = Math.floor(total / 86_400);
  const horas = Math.floor((total % 86_400) / 3_600);
  const minutos = Math.floor((total % 3_600) / 60);
  if (dias > 0) return `${dias}d ${horas}h`;
  if (horas > 0) return `${horas}h ${minutos}m`;
  return `${minutos}m`;
}

function SecaoMonitorizacao() {
  const { dados, carregando, erro, recarregar } = useRecurso<{ dados: MonitorizacaoAdmin }>("/admin/monitorizacao");

  useEffect(() => {
    const intervalo = window.setInterval(() => { void recarregar(); }, 30_000);
    return () => window.clearInterval(intervalo);
  }, [recarregar]);

  if (carregando) return <Carregando texto="A consultar o ambiente em execução…" />;
  if (erro) return <Alerta>{erro}</Alerta>;
  if (!dados) return null;
  const d = dados.dados;

  return (
    <Pagina
      titulo="Monitorização"
      descricao="Estado técnico do servidor, base de dados e backups. Actualização automática a cada 30 segundos."
      accoes={<Botao variante="secundario" icone={<RefreshCw className="h-4 w-4" />} onClick={() => void recarregar()}>Actualizar agora</Botao>}
    >
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi etiqueta="API" valor={d.sistema.estado} detalhe={`Node ${d.sistema.node}`} icone={<Server className="h-5 w-5" />} tom="mint" />
        <Kpi etiqueta="Base de dados" valor={d.base_dados.estado} detalhe={`${formatarBytes(d.base_dados.tamanho_bytes)} · WAL ${formatarBytes(d.base_dados.wal_bytes)}`} icone={<Database className="h-5 w-5" />} tom="sky" />
        <Kpi etiqueta="Memória residente" valor={formatarBytes(d.sistema.memoria_rss_bytes)} detalhe={`Heap ${formatarBytes(d.sistema.memoria_heap_bytes)}`} icone={<Activity className="h-5 w-5" />} tom="navy" />
        <Kpi etiqueta="Tempo de execução" valor={formatarDuracao(d.sistema.uptime_segundos)} detalhe={`${d.sistema.plataforma}/${d.sistema.arquitectura}`} icone={<RefreshCw className="h-5 w-5" />} tom="amber" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Cartao titulo="Serviços" descricao="Verificação directa do ambiente.">
          <ul className="space-y-2">
            {d.servicos.map((servico) => (
              <li key={servico.nome} className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-xs">
                <span className="flex items-center gap-2 text-content"><Server className="h-3.5 w-3.5 text-admin-green" /> {servico.nome}</span>
                <Selo tom={servico.estado === "operacional" ? "sucesso" : "aviso"}>{servico.estado}</Selo>
              </li>
            ))}
          </ul>
        </Cartao>

        <Cartao titulo="Base de dados" descricao={`Ficheiro ${d.base_dados.ficheiro}`}>
          <div className="mb-3 grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-line bg-surface-2 px-3 py-2">
              <p className="text-[10px] uppercase tracking-wide text-muted">Tamanho</p>
              <p className="mt-1 font-display text-sm font-semibold text-content">{formatarBytes(d.base_dados.tamanho_bytes)}</p>
            </div>
            <div className="rounded-lg border border-line bg-surface-2 px-3 py-2">
              <p className="text-[10px] uppercase tracking-wide text-muted">WAL</p>
              <p className="mt-1 font-display text-sm font-semibold text-content">{formatarBytes(d.base_dados.wal_bytes)}</p>
            </div>
          </div>
          <div className="scroll-suave max-h-60 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <tbody className="divide-y divide-line/60">
                {Object.entries(d.base_dados.tabelas).map(([tabela, total]) => (
                  <tr key={tabela}>
                    <td className="py-1.5 text-muted">{tabela}</td>
                    <td className="py-1.5 text-right font-semibold text-content">{total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Cartao>
      </div>

      <Cartao titulo="Backups" descricao="Cópias de segurança persistentes da base de dados SQLite.">
        {d.backups.total === 0 ? (
          <Vazio titulo="Sem backups" descricao="Crie o primeiro backup no módulo Backups." icone={<Archive className="h-5 w-5" />} />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <div>
              <p className="font-medium text-content">{d.backups.ultimo?.nome}</p>
              <p className="text-xs text-muted">{d.backups.ultimo ? `${dataHoraAO(d.backups.ultimo.criado_em)} · ${formatarBytes(d.backups.ultimo.tamanho_bytes)}` : "—"}</p>
            </div>
            <Selo tom="sucesso">{d.backups.total} backup(s)</Selo>
          </div>
        )}
      </Cartao>
    </Pagina>
  );
}

/* --------------------------------- BACKUPS -------------------------------- */

function SecaoBackups() {
  const { dados, carregando, erro, recarregar } = useRecurso<{ dados: { ficheiros: BackupFicheiro[]; actualizado_em: string } }>("/admin/backups");
  const [aCriar, setACriar] = useState(false);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const criar = async () => {
    if (!window.confirm("Criar um backup completo da base de dados agora? A operação pode demorar alguns segundos.")) return;
    setACriar(true);
    setErroAcao(null);
    setAviso(null);
    try {
      await pedir("/admin/backups", { metodo: "POST", corpo: {} });
      setAviso("Backup criado com sucesso. O ficheiro está disponível para descarga.");
      await recarregar();
    } catch (falha) {
      setErroAcao(mensagemErro(falha));
    } finally {
      setACriar(false);
    }
  };

  const descarregar = async (nome: string) => {
    setErroAcao(null);
    try {
      const sessao = lerSessao();
      if (!sessao) throw new Error("Sessão expirada. Inicie sessão novamente.");
      const baseApi = (import.meta.env.VITE_API_BASE_URL ?? "").toString().replace(/\/$/, "");
      const resposta = await fetch(`${baseApi}/api/admin/backups/${encodeURIComponent(nome)}/download`, {
        headers: { Authorization: `Bearer ${sessao.token}` },
      });
      if (!resposta.ok) throw new Error("Não foi possível descarregar o backup.");
      const blob = await resposta.blob();
      const url = URL.createObjectURL(blob);
      const ligacao = document.createElement("a");
      ligacao.href = url;
      ligacao.download = nome;
      document.body.appendChild(ligacao);
      ligacao.click();
      ligacao.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 2_000);
    } catch (falha) {
      setErroAcao(falha instanceof Error ? falha.message : "Não foi possível descarregar o backup.");
    }
  };

  return (
    <Pagina
      titulo="Backups"
      descricao="Cópias de segurança verificáveis da base de dados. A criação é auditada e nunca substitui os dados existentes."
      accoes={<Botao carregando={aCriar} icone={<Archive className="h-4 w-4" />} onClick={() => void criar()}>Criar backup</Botao>}
    >
      {erro && <Alerta>{erro}</Alerta>}
      {erroAcao && <Alerta>{erroAcao}</Alerta>}
      {aviso && <Alerta tom="sucesso">{aviso}</Alerta>}
      <Cartao titulo="Ficheiros disponíveis" descricao="Guardados no volume persistente do servidor.">
        {carregando ? <Carregando /> : !dados?.dados.ficheiros.length ? (
          <Vazio titulo="Sem backups" descricao="Crie o primeiro backup para proteger a base de dados." icone={<Archive className="h-5 w-5" />} />
        ) : (
          <Tabela cabecalho={<tr><Th>Ficheiro</Th><Th>Criado</Th><Th>Tamanho</Th><Th /></tr>}>
            {dados.dados.ficheiros.map((ficheiro) => (
              <tr key={ficheiro.nome}>
                <Td className="font-mono text-xs">{ficheiro.nome}</Td>
                <Td className="text-xs text-muted">{dataHoraAO(ficheiro.criado_em)}</Td>
                <Td className="text-xs">{formatarBytes(ficheiro.tamanho_bytes)}</Td>
                <Td className="text-right">
                  <Botao variante="secundario" className="px-2 py-1 text-xs" icone={<Download className="h-3.5 w-3.5" />} onClick={() => void descarregar(ficheiro.nome)}>Descarregar</Botao>
                </Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>
    </Pagina>
  );
}

/* ---------------------------------- SHELL --------------------------------- */

function SecaoPortalFSTrading() {
  return (
    <div className="space-y-4">
      <Cartao>
        <h2 className="font-display text-xl font-semibold text-content">Portal FS TRADING</h2>
        <p className="mt-2 text-sm text-muted">
          A FS TRADING — Soluções Inteligentes é a empresa responsável pelo desenvolvimento, operação e suporte da plataforma LUGAFARMA.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-line bg-surface-2 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-faint">Site oficial</p>
            <a
              href="https://fstrading.freebuff.page/"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex items-center gap-2 font-semibold text-mint-600 transition hover:text-mint-500 hover:underline"
            >
              Visitar site oficial da FS TRADING
              <Globe className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>
          <div className="rounded-xl border border-line bg-surface-2 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-faint">Contacto e suporte</p>
            <p className="mt-2 text-sm text-content">Suporte técnico da plataforma LUGAFARMA através do portal FS TRADING.</p>
          </div>
          <div className="rounded-xl border border-line bg-surface-2 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-faint">Identidade</p>
            <p className="mt-2 text-sm text-content">LUGAFARMA — Plataforma de Gestão Farmacêutica.</p>
          </div>
          <div className="rounded-xl border border-line bg-surface-2 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-faint">Informações</p>
            <p className="mt-2 text-sm text-content">Acesso à plataforma, documentação e informações institucionais no site oficial.</p>
          </div>
        </div>
      </Cartao>
    </div>
  );
}

interface TrialKpis {
  total_farmacias: number;
  em_trial: number;
  iniciados_hoje: number;
  a_terminar: number;
  expirados: number;
  bloqueados: number;
  assinaturas_activas: number;
  a_vencer: number;
  assinaturas_expiradas: number;
  taxa_conversao: number;
}

interface TrialRow {
  id: string;
  empresa_nome: string;
  criado_em: string;
  trial_inicio: string | null;
  trial_fim: string | null;
  trial_atribuido: number;
  estado_empresa: string;
  responsavel: string | null;
  responsavel_email: string | null;
  subscricao_estado: string | null;
  plano_nome: string | null;
  subscricao_fim: string | null;
  subscricao_inicio: string | null;
  estado_trial: string;
  tempo_restante_ms: number;
  tempo_restante_fmt: string;
}

function SecaoTrials() {
  const [pesquisa, setPesquisa] = useState("");
  const [filtroEstado, setFiltroEstado] = useState("");
  const [pagina, setPagina] = useState(1);
  const [kpis, setKpis] = useState<TrialKpis | null>(null);
  const [linhas, setLinhas] = useState<TrialRow[]>([]);
  const linhasFiltradas = filtroEstado ? linhas.filter((l) => l.estado_trial === filtroEstado) : linhas;
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [modalEstender, setModalEstender] = useState<TrialRow | null>(null);
  const [diasEstender, setDiasEstender] = useState(5);
  const [motivoEstender, setMotivoEstender] = useState("");
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);

  const carregarKpis = useCallback(async () => {
    try {
      const r = await pedir<{ dados: TrialKpis }>("/admin/trials/kpis");
      setKpis(r.dados);
    } catch (e) {
      setErro(mensagemErro(e));
    }
  }, []);

  const carregarLinhas = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(pagina));
      params.set("limit", "50");
      if (pesquisa) params.set("q", pesquisa);
      const r = await pedir<{ dados: TrialRow[]; total: number; paginas: number }>(`/admin/trials?${params.toString()}`);
      setLinhas(r.dados ?? []);
    } catch (e) {
      setErro(mensagemErro(e));
    } finally {
      setCarregando(false);
    }
  }, [pagina, pesquisa, filtroEstado]);

  useEffect(() => { void carregarKpis(); }, [carregarKpis]);
  useEffect(() => { void carregarLinhas(); }, [carregarLinhas]);

  const estender = async () => {
    if (!modalEstender) return;
    if (motivoEstender.trim().length < 5) {
      setErroAcao("O motivo é obrigatório (mínimo 5 caracteres).");
      return;
    }
    setAGuardar(true);
    setErroAcao(null);
    try {
      await pedir(`/admin/trials/${modalEstender.id}/estender`, {
        metodo: "PATCH",
        corpo: { dias: diasEstender, motivo: motivoEstender.trim() },
      });
      setModalEstender(null);
      setMotivoEstender("");
      setDiasEstender(5);
      await Promise.all([carregarKpis(), carregarLinhas()]);
    } catch (e) {
      setErroAcao(mensagemErro(e));
    } finally {
      setAGuardar(false);
    }
  };

  const corEstado = (estado: string) => {
    switch (estado) {
      case "TESTE_GRATUITO": return "info";
      case "TESTE_A_TERMINAR": return "aviso";
      case "TESTE_EXPIRADO":
      case "ACESSO_BLOQUEADO": return "erro";
      case "ASSINATURA_ATIVA": return "sucesso";
      case "ASSINATURA_A_TERMINAR": return "aviso";
      case "ASSINATURA_EXPIRADA": return "erro";
      default: return "info";
    }
  };

  const labelEstado = (estado: string) => {
    switch (estado) {
      case "TESTE_GRATUITO": return "Teste gratuito";
      case "TESTE_A_TERMINAR": return "Teste a terminar";
      case "TESTE_EXPIRADO": return "Teste expirado";
      case "ACESSO_BLOQUEADO": return "Acesso bloqueado";
      case "ASSINATURA_ATIVA": return "Assinatura activa";
      case "ASSINATURA_A_TERMINAR": return "Assinatura a terminar";
      case "ASSINATURA_EXPIRADA": return "Assinatura expirada";
      default: return estado;
    }
  };

  return (
    <Pagina
      titulo="Gestão de Testes Gratuitos e Assinaturas"
      descricao="Controlo operacional do período experimental de 5 dias e das assinaturas contratadas pelas farmácias."
    >
      {erro && <Alerta>{erro}</Alerta>}
      {erroAcao && <Alerta>{erroAcao}</Alerta>}

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
        <Kpi etiqueta="Em teste" valor={String(kpis?.em_trial ?? 0)} detalhe="Teste gratuito activo" tom="sky" />
        <Kpi etiqueta="Iniciados hoje" valor={String(kpis?.iniciados_hoje ?? 0)} detalhe="Novos registos" tom="mint" />
        <Kpi etiqueta="A terminar" valor={String(kpis?.a_terminar ?? 0)} detalhe="Próximas 48h" tom="amber" />
        <Kpi etiqueta="Expirados" valor={String(kpis?.expirados ?? 0)} detalhe="Sem assinatura" tom="amber" />
        <Kpi etiqueta="Bloqueados" valor={String(kpis?.bloqueados ?? 0)} detalhe="Acesso bloqueado" tom="amber" />
        <Kpi etiqueta="Assinaturas activas" valor={String(kpis?.assinaturas_activas ?? 0)} detalhe="Contratos vigentes" tom="mint" />
        <Kpi etiqueta="A vencer" valor={String(kpis?.a_vencer ?? 0)} detalhe="Próximos 7 dias" tom="amber" />
        <Kpi etiqueta="Assinaturas expiradas" valor={String(kpis?.assinaturas_expiradas ?? 0)} detalhe="Vencidas" tom="amber" />
        <Kpi etiqueta="Taxa de conversão" valor={`${kpis?.taxa_conversao ?? 0}%`} detalhe="Trial → assinatura" tom="sky" />
        <Kpi etiqueta="Total farmácias" valor={String(kpis?.total_farmacias ?? 0)} detalhe="Organizações" tom="navy" />
      </div>

      {/* Filtros */}
      <Cartao>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
            <input
              type="search"
              value={pesquisa}
              onChange={(e) => { setPesquisa(e.target.value); setPagina(1); }}
              placeholder="Pesquisar por farmácia ou responsável..."
              className="w-full rounded-lg border border-line bg-surface pl-9 pr-3 py-2 text-sm"
            />
          </div>
          <select
            value={filtroEstado}
            onChange={(e) => { setFiltroEstado(e.target.value); setPagina(1); }}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-sm"
          >
            <option value="">Todos os estados</option>
            <option value="TESTE_GRATUITO">Teste gratuito</option>
            <option value="TESTE_A_TERMINAR">Teste a terminar</option>
            <option value="ACESSO_BLOQUEADO">Acesso bloqueado</option>
            <option value="ASSINATURA_ATIVA">Assinatura activa</option>
            <option value="ASSINATURA_A_TERMINAR">Assinatura a terminar</option>
            <option value="ASSINATURA_EXPIRADA">Assinatura expirada</option>
          </select>
        </div>
      </Cartao>

      {/* Tabela */}
      <Cartao>
        {carregando ? <Carregando /> : linhasFiltradas.length === 0 ? (
          <Vazio titulo="Sem resultados" descricao="Nenhuma farmácia corresponde aos filtros." />
        ) : (
          <Tabela cabecalho={<tr>
            <Th>Farmácia</Th>
            <Th>Responsável</Th>
            <Th>Registo</Th>
            <Th>Início trial</Th>
            <Th>Fim trial</Th>
            <Th>Tempo restante</Th>
            <Th>Estado</Th>
            <Th>Pacote</Th>
            <Th>Subscrição</Th>
            <Th>Acções</Th>
          </tr>}>
            {linhasFiltradas.map((l) => (
              <tr key={l.id}>
                <Td className="font-medium">{l.empresa_nome}</Td>
                <Td>{l.responsavel ?? "—"}</Td>
                <Td>{dataAO(l.criado_em)}</Td>
                <Td>{l.trial_inicio ? dataAO(l.trial_inicio) : "—"}</Td>
                <Td>{l.trial_fim ? dataAO(l.trial_fim) : "—"}</Td>
                <Td>{l.tempo_restante_fmt}</Td>
                <Td><Selo tom={corEstado(l.estado_trial) as any}>{labelEstado(l.estado_trial)}</Selo></Td>
                <Td>{l.plano_nome ?? "—"}</Td>
                <Td>{l.subscricao_estado ?? "—"}</Td>
                <Td>
                  <Botao variante="secundario" onClick={() => { setModalEstender(l); setMotivoEstender(""); setDiasEstender(5); }}>
                    Estender teste
                  </Botao>
                </Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      {/* Modal estender */}
      <Modal aberto={!!modalEstender} titulo="Estender período experimental" descricao={modalEstender ? `Farmácia: ${modalEstender.empresa_nome}` : ""} onFechar={() => setModalEstender(null)}>
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Dias a adicionar</label>
            <input
              type="number"
              min={1}
              max={365}
              value={diasEstender}
              onChange={(e) => setDiasEstender(Number(e.target.value))}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted">Motivo (obrigatório)</label>
            <textarea
              value={motivoEstender}
              onChange={(e) => setMotivoEstender(e.target.value)}
              rows={3}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
              placeholder="Indique o motivo da extensão..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Botao variante="secundario" onClick={() => setModalEstender(null)}>Cancelar</Botao>
            <Botao onClick={estender} disabled={aGuardar}>
              {aGuardar ? "A guardar..." : "Confirmar extensão"}
            </Botao>
          </div>
        </div>
      </Modal>
    </Pagina>
  );
}

export default function Admin() {
  const { sessao, sair } = useAuth();
  const navegar = useNavigate();
  const [parametros, setParametros] = useSearchParams();
  const [menuAberto, setMenuAberto] = useState(false);
  const [preferencias, setPreferencias] = useState<PreferenciasAdmin>(() => {
    try {
      const guardadas = localStorage.getItem("fs.admin.preferencias");
      if (guardadas) return { ...{ claro: false, contraste: false, reduzirAnimacoes: false, textoGrande: false }, ...JSON.parse(guardadas) };
    } catch { /* preferências opcionais */ }
    return { claro: false, contraste: false, reduzirAnimacoes: false, textoGrande: false };
  });

  useEffect(() => {
    try { localStorage.setItem("fs.admin.preferencias", JSON.stringify(preferencias)); } catch { /* armazenamento indisponível */ }
  }, [preferencias]);

  useEffect(() => {
    let cancelado = false;
    const enviar = () => {
      const s = lerSessao();
      if (!s) return;
      fetch("/api/admin/presenca/heartbeat", { method: "POST", headers: { Authorization: `Bearer ${s.token}` } }).catch(() => {});
    };
    enviar();
    const intervalo = window.setInterval(() => { if (!cancelado) enviar(); }, 60_000);
    return () => { cancelado = true; window.clearInterval(intervalo); };
  }, []);

  const abasPermitidas = useMemo(
    () => ABAS.filter((item) => pode(sessao, PERMISSAO_ABA[item.id])),
    [sessao],
  );
  const accoesRapidas = useMemo<AccaoRapida[]>(() => {
    const lista: AccaoRapida[] = [];
    const adicionar = (permissao: string, accao: AccaoRapida) => {
      if (pode(sessao, permissao)) lista.push(accao);
    };
    adicionar("plataforma:farmacias:ler", { rotulo: "Gerir farmácias", descricao: "Aprovar, suspender e consultar", icone: Building2, modulo: "farmacias" });
    adicionar("plataforma:membros:gerir", { rotulo: "Convidar membro", descricao: "Emitir convite com perfil", icone: UserPlus, modulo: "membros" });
    adicionar("plataforma:utilizadores:ler", { rotulo: "Gerir utilizadores", descricao: "Equipas das farmácias", icone: Users, modulo: "utilizadores" });
    adicionar("plataforma:subscricoes:gerir", { rotulo: "Gerir subscrição", descricao: "Planos, renovações e estados", icone: CreditCard, modulo: "subscricoes" });
    adicionar("plataforma:subscricoes:gerir", { rotulo: "Planos e campanhas", descricao: "Preços e períodos promocionais", icone: CalendarDays, modulo: "planos" });
    adicionar("plataforma:suporte", { rotulo: "Abrir suporte", descricao: "Pedidos e respostas", icone: LifeBuoy, modulo: "suporte" });
    adicionar("plataforma:relatorios", { rotulo: "Gerar relatório", descricao: "Exportações e indicadores", icone: BarChart3, modulo: "relatorios" });
    return lista;
  }, [sessao]);
  const aba = useMemo<Aba>(() => {
    const valor = parametros.get("seccao");
    return abasPermitidas.some((item) => item.id === valor)
      ? (valor as Aba)
      : (abasPermitidas[0]?.id ?? "dashboard");
  }, [parametros, abasPermitidas]);

  if (!sessao || sessao.ambito !== "plataforma") return null;

  const irPara = (id: Aba) => {
    setParametros({ seccao: id });
    setMenuAberto(false);
  };

  const iniciais = sessao.utilizador.nome.split(" ").filter(Boolean).slice(0, 2).map((parte) => parte[0]?.toUpperCase()).join("");
  const rotulo = ABAS.find((item) => item.id === aba)?.rotulo ?? "Dashboard global";

  return (
    <div className={cn(
      "admin-shell min-h-screen lg:flex",
      preferencias.claro && "admin-claro",
      preferencias.contraste && "admin-contraste",
      preferencias.reduzirAnimacoes && "admin-sem-animacoes",
      preferencias.textoGrande && "admin-texto-grande",
    )}>
      {menuAberto && <button type="button" aria-label="Fechar menu" className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden" onClick={() => setMenuAberto(false)} />}
      <aside className={cn(
        "admin-sidebar fixed inset-y-0 left-0 z-40 flex w-[276px] flex-col border-r border-white/10 text-white transition-transform duration-300 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0",
        menuAberto ? "translate-x-0" : "-translate-x-full",
      )}>
        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-5">
          <Logotipo tamanho={44} tom="claro" />
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-semibold">FS TRADING ADMIN</p>
            <p className="truncate text-[9px] uppercase tracking-[0.18em] text-admin-lime">LUGAFARMA · CONTROL CENTER</p>
          </div>
          <button type="button" onClick={() => setMenuAberto(false)} className="ml-auto rounded-md p-1.5 text-sky-200 lg:hidden" aria-label="Fechar menu"><X className="h-4 w-4" /></button>
        </div>

        <div className="border-b border-white/10 px-4 py-3">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-admin-lime">Administração global</p>
          <p className="mt-1 truncate text-[11px] text-admin-text">{sessao.empresa.nome}</p>
          <span className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-admin-green/25 bg-admin-green/10 px-2 py-0.5 text-[9px] font-semibold text-admin-lime">
            <ShieldCheck className="h-3 w-3" /> Sessão segura
          </span>
        </div>

        <nav className="scroll-suave flex-1 space-y-4 overflow-y-auto px-2.5 py-4" aria-label="Menu do portal FS">
          {GRUPOS.map((grupo) => {
            const itens = abasPermitidas.filter((item) => item.grupo === grupo);
            if (itens.length === 0) return null;
            return (
              <div key={grupo}>
                <p className="px-3 pb-1.5 text-[9px] font-semibold uppercase tracking-[0.18em] text-admin-text/55">{grupo}</p>
                <div className="space-y-0.5">
                  {itens.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => irPara(item.id)}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] transition",
                        aba === item.id ? "bg-admin-green/15 text-white shadow-[inset_3px_0_0_#00B879]" : "text-admin-text hover:bg-white/[.07] hover:text-white",
                      )}
                    >
                      <item.icone className={cn("h-4 w-4 shrink-0", aba === item.id ? "text-admin-lime" : "text-admin-text/75")} />
                      <span className="truncate">{item.rotulo}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-3">
          <div className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[.04] px-2.5 py-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-admin-green to-admin-lime text-[11px] font-bold text-admin-bg">{iniciais || "FS"}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-semibold">{sessao.utilizador.nome}</p>
              <p className="truncate text-[9px] text-admin-text/80">{sessao.utilizador.email}</p>
            </div>
            <button
              type="button"
              onClick={() => { sair(); navegar("/fs-admin/entrar", { replace: true }); }}
              className="rounded-md p-1 text-admin-text transition hover:bg-white/10 hover:text-white"
              title="Terminar sessão"
              aria-label="Terminar sessão"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1 bg-app text-content">
        <header className="sticky top-0 z-20 border-b border-white/10 bg-admin-bg/90 backdrop-blur">
          <div className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
            <button type="button" className="rounded-lg border border-white/10 bg-white/[.05] p-2 text-admin-text lg:hidden" onClick={() => setMenuAberto(true)} aria-label="Abrir menu"><Menu className="h-4 w-4" /></button>
            <div className="min-w-0">
              <p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-admin-lime">FS TRADING · Control Center</p>
              <p className="truncate font-display text-sm font-semibold text-white">{rotulo}</p>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden items-center gap-1.5 rounded-full border border-admin-green/30 bg-admin-green/10 px-2.5 py-1 text-[10px] font-semibold text-admin-lime sm:inline-flex">
                <span className="h-1.5 w-1.5 rounded-full bg-admin-green" /> Sessão protegida
              </span>
              <Link to="/" className="hidden rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-admin-text transition hover:text-white sm:block">Site</Link>
              <button type="button" onClick={() => { sair(); navegar("/fs-admin/entrar", { replace: true }); }} className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-admin-text transition hover:text-white">
                <LogOut className="h-3.5 w-3.5" /> Sair
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] px-4 py-5 pb-28 sm:px-6 sm:py-6 sm:pb-24">
          <div key={aba} className="pagina-entrar">
            {aba === "dashboard" && <SecaoDashboard />}
            {aba === "farmacias" && <SecaoFarmacias />}
            {aba === "organizacoes" && <SecaoOrganizacoes />}
            {aba === "utilizadores" && <SecaoUtilizadores />}
            {aba === "planos" && <SecaoPlanos />}
            {aba === "subscricoes" && <SecaoSubscricoes />}
            {aba === "pagamentos" && <SecaoPagamentosSubscricao />}
            {aba === "licencas" && <SecaoLicencas />}
            {aba === "suporte" && <SecaoSuporte />}
            {aba === "notificacoes" && <SecaoNotificacoes aoNavegar={irPara} />}
            {aba === "integracoes" && <SecaoIntegracoes />}
            {aba === "configuracoes" && <SecaoConfiguracoes />}
            {aba === "auditoria" && <SecaoAuditoria />}
            {aba === "monitorizacao" && <SecaoMonitorizacao />}
            {aba === "backups" && <SecaoBackups />}
            {aba === "relatorios" && <SecaoRelatorios />}
            {aba === "seguranca" && <SecaoSeguranca />}
            {aba === "membros" && <SecaoMembros />}
            {aba === "convites" && <SecaoConvites />}
            {aba === "portal" && <SecaoPortalFSTrading />}
            {aba === "facturacao_fs" && <FacturacaoFs />}
            {aba === "mensagens_fs" && <MensagensFs />}
            {aba === "trials" && <SecaoTrials />}
          </div>
        </main>
        <RodapeInstitucional />
      </div>

      <AdminFab
        aoNavegar={irPara}
        accoes={accoesRapidas}
        preferencias={preferencias}
        aoAlterarPreferencias={setPreferencias}
      />
    </div>
  );
}
