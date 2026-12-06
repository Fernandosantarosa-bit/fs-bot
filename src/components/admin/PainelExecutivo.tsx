import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity, Bell, Building2, CalendarDays, CheckCircle2, CircleDollarSign, CreditCard, FolderTree,
  KeyRound, LifeBuoy, LockKeyhole, RefreshCw, Server, ShieldAlert, ShieldCheck, TrendingUp, Users,
} from "lucide-react";
import { ErroApi, pedir } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { dataHoraAO, kz } from "../../lib/format";
import {
  BotaoPainel, CabecalhoPainel, CartaoIndicador, GrupoPainel, ListaBarras, MolduraCartao, PainelVazio, SeloPainel,
  SuperficiePainel,
} from "../painel";
import DashboardCharts from "./DashboardCharts";

interface Evento {
  id: string;
  acao: string;
  entidade: string;
  utilizador_nome: string | null;
  criado_em: string;
}

interface DashboardPlataforma {
  plataforma: { nome: string; empresa_id: string };
  farmacias: { total: number; activas: number; suspensas: number; pendentes: number };
  utilizadores: { total: number; online?: number };
  organizacoes?: { total: number; activas: number };
  filiais?: { total: number; activas: number };
  subscricoes: { activas: number; expiradas: number; a_vencer?: number };
  licencas: { activas: number };
  suporte: { abertos: number; total: number };
  notificacoes?: { nao_lidas: number };
  receita?: {
    bruta_centavos: number; recebida_centavos: number; reembolsos_centavos: number; pendente_centavos: number;
    mes_atual_centavos: number; mes_anterior_centavos: number; evolucao_percentual: number | null; moeda: string;
  };
  pagamentos?: { pendentes: number; pendentes_centavos: number };
  seguranca: { alertas: number; administradores?: number };
  sessao: { ultimo_acesso_em: string | null };
  receita_efectiva: { valor_centavos: number | null; moeda: string; estado: string; motivo: string };
  servicos: { nome: string; estado: string }[];
  eventos: Evento[];
  actualizado_em: string;
}

interface TopFarmacia {
  id: string; nome: string; subscricoes_activas: number; receita_confirmada_centavos: number;
  filiais_activas: number; utilizadores: number;
}

function mensagemErro(falha: unknown) {
  return falha instanceof ErroApi ? falha.message : "Não foi possível carregar os indicadores da plataforma.";
}

export default function PainelExecutivo() {
  const { sessao } = useAuth();
  const [dados, setDados] = useState<DashboardPlataforma | null>(null);
  const [top, setTop] = useState<TopFarmacia[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [agora, setAgora] = useState(() => new Date());

  useEffect(() => {
    const intervalo = window.setInterval(() => setAgora(new Date()), 30_000);
    return () => window.clearInterval(intervalo);
  }, []);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const [principal, farmacias] = await Promise.all([
        pedir<{ dados: DashboardPlataforma }>("/admin/dashboard"),
        pedir<{ dados: TopFarmacia[] }>("/admin/dashboard/top-farmacias?limit=5").catch(() => ({ dados: [] })),
      ]);
      setDados(principal.dados);
      setTop(farmacias.dados ?? []);
      setAgora(new Date());
    } catch (falha) {
      setErro(mensagemErro(falha));
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const dataLuanda = agora.toLocaleDateString("pt-PT", {
    timeZone: "Africa/Luanda", weekday: "long", day: "2-digit", month: "long", year: "numeric",
  });
  const horaLuanda = agora.toLocaleTimeString("pt-PT", { timeZone: "Africa/Luanda", hour: "2-digit", minute: "2-digit" });

  const estadoApi = dados?.servicos.find((servico) => servico.nome.toLowerCase().includes("api"))?.estado ?? "indisponivel";
  const estadoBaseDados = dados?.servicos.find((servico) => servico.nome.toLowerCase().includes("base"))?.estado ?? "indisponivel";

  const alertas = useMemo(() => {
    if (!dados) return [];
    return [
      { etiqueta: "Farmácias pendentes", valor: dados.farmacias.pendentes, detalhe: "Sem subscrição activa", tom: dados.farmacias.pendentes > 0 ? ("ambar" as const) : ("verde" as const) },
      { etiqueta: "Subscrições a vencer", valor: dados.subscricoes.a_vencer ?? 0, detalhe: "Próximos 30 dias", tom: (dados.subscricoes.a_vencer ?? 0) > 0 ? ("ambar" as const) : ("verde" as const) },
      { etiqueta: "Pagamentos pendentes", valor: dados.pagamentos?.pendentes ?? 0, detalhe: "Aguardam validação", tom: (dados.pagamentos?.pendentes ?? 0) > 0 ? ("ambar" as const) : ("verde" as const) },
      { etiqueta: "Alertas de segurança", valor: dados.seguranca.alertas, detalhe: "Falhas de login nas últimas 24 h", tom: dados.seguranca.alertas > 0 ? ("vermelho" as const) : ("verde" as const) },
    ];
  }, [dados]);

  return (
    <SuperficiePainel>
      <CabecalhoPainel
        sobretitulo="Centro de controlo · FS TRADING"
        titulo="Visão consolidada da plataforma LUGAFARMA"
        descricao={
          <>
            {sessao?.utilizador.nome ?? "Superadministrador"} · {dataLuanda}, {horaLuanda} (Luanda) · perfil{" "}
            <span className="font-medium text-slate-200">{sessao?.papel ?? "—"}</span>
            {dados?.sessao.ultimo_acesso_em ? ` · último acesso ${dataHoraAO(dados.sessao.ultimo_acesso_em)}` : ""}
          </>
        }
        selos={
          <>
            <SeloPainel tom={estadoApi === "operacional" ? "verde" : "ambar"}>
              <span className={`h-1.5 w-1.5 rounded-full ${estadoApi === "operacional" ? "bg-emerald-400" : "bg-amber-400"}`} /> API {estadoApi}
            </SeloPainel>
            <SeloPainel tom={estadoBaseDados === "operacional" ? "azul" : "ambar"}>
              <span className={`h-1.5 w-1.5 rounded-full ${estadoBaseDados === "operacional" ? "bg-sky-400" : "bg-amber-400"}`} /> Base de dados {estadoBaseDados}
            </SeloPainel>
            <SeloPainel tom="neutro">
              <ShieldCheck className="h-3 w-3 text-emerald-300" /> Sessão protegida · expira em 4 h
            </SeloPainel>
          </>
        }
        accoes={
          <BotaoPainel aoClicar={() => void carregar()} icone={<RefreshCw className={`h-3.5 w-3.5 ${carregando ? "animate-spin" : ""}`} />}>
            Actualizar indicadores
          </BotaoPainel>
        }
        actualizadoEm={dados ? dataHoraAO(dados.actualizado_em) : undefined}
        carregando={carregando}
      />

      {erro && (
        <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-[12px] text-rose-200">{erro}</div>
      )}

      {!dados && carregando ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, indice) => (
            <div key={indice} className="cartao-premium h-[118px] animate-pulse bg-white/[.03]" />
          ))}
        </div>
      ) : dados ? (
        <>
          <GrupoPainel
            titulo="Saúde da rede"
            descricao="Farmácias, organizações, filiais e utilizadores registados na plataforma."
            icone={Building2}
            contagem={`${dados.farmacias.total} farmácias`}
          >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <CartaoIndicador etiqueta="Farmácias activas" valor={String(dados.farmacias.activas)} detalhe={`de ${dados.farmacias.total} registadas`} icone={CheckCircle2} tom="verde" />
              <CartaoIndicador etiqueta="Farmácias pendentes" valor={String(dados.farmacias.pendentes)} detalhe="Sem subscrição activa" icone={Activity} tom={dados.farmacias.pendentes > 0 ? "ambar" : "neutro"} />
              <CartaoIndicador etiqueta="Farmácias suspensas" valor={String(dados.farmacias.suspensas)} detalhe="Acesso operacional bloqueado" icone={ShieldAlert} tom={dados.farmacias.suspensas > 0 ? "vermelho" : "neutro"} />
              <CartaoIndicador etiqueta="Utilizadores de farmácias" valor={String(dados.utilizadores.total)} detalhe={dados.utilizadores.online != null ? `${dados.utilizadores.online} online (15 min)` : undefined} icone={Users} tom="azul" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <CartaoIndicador etiqueta="Organizações" valor={String(dados.organizacoes?.total ?? 0)} detalhe={`${dados.organizacoes?.activas ?? 0} activas`} icone={Building2} tom="neutro" />
              <CartaoIndicador etiqueta="Filiais" valor={String(dados.filiais?.total ?? 0)} detalhe={`${dados.filiais?.activas ?? 0} activas`} icone={FolderTree} tom="azul" />
              <CartaoIndicador etiqueta="Subscrições activas" valor={String(dados.subscricoes.activas)} detalhe={`${dados.subscricoes.expiradas} expirada(s)`} icone={CreditCard} tom="verde" />
              <CartaoIndicador etiqueta="Licenças activas" valor={String(dados.licencas.activas)} detalhe="Emitidas para farmácias" icone={KeyRound} tom="neutro" />
            </div>
          </GrupoPainel>

          <GrupoPainel
            titulo="Receita e pagamentos"
            descricao="Apenas pagamentos registados na base de dados — nenhum valor é estimado."
            icone={CircleDollarSign}
            tom="azul"
          >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <CartaoIndicador
                etiqueta="Receita do mês"
                valor={dados.receita ? kz(dados.receita.mes_atual_centavos) : "—"}
                detalhe={dados.receita ? `Mês anterior ${kz(dados.receita.mes_anterior_centavos)}` : undefined}
                variacao={dados.receita?.evolucao_percentual ?? null}
                notaVariacao="Evolução face ao mês anterior"
                icone={TrendingUp}
                tom="verde"
              />
              <CartaoIndicador etiqueta="Receita recebida" valor={dados.receita ? kz(dados.receita.recebida_centavos) : "—"} detalhe={dados.receita ? `Bruta ${kz(dados.receita.bruta_centavos)}` : undefined} icone={CircleDollarSign} tom="verde" />
              <CartaoIndicador etiqueta="Pagamentos pendentes" valor={dados.pagamentos ? kz(dados.pagamentos.pendentes_centavos) : "—"} detalhe={`${dados.pagamentos?.pendentes ?? 0} pagamento(s) por validar`} icone={CalendarDays} tom="ambar" />
              <CartaoIndicador
                etiqueta="Receita confirmada"
                valor={dados.receita_efectiva.valor_centavos == null ? "Não configurada" : kz(dados.receita_efectiva.valor_centavos)}
                detalhe={dados.receita_efectiva.motivo}
                icone={CircleDollarSign}
                tom="azul"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <CartaoIndicador etiqueta="Subscrições a vencer" valor={String(dados.subscricoes.a_vencer ?? 0)} detalhe="Próximos 30 dias" icone={CalendarDays} tom={(dados.subscricoes.a_vencer ?? 0) > 0 ? "ambar" : "neutro"} />
              <CartaoIndicador etiqueta="Subscrições expiradas" valor={String(dados.subscricoes.expiradas)} detalhe="Requerem renovação" icone={CreditCard} tom={dados.subscricoes.expiradas > 0 ? "vermelho" : "neutro"} />
              <CartaoIndicador etiqueta="Reembolsos" valor={dados.receita ? kz(dados.receita.reembolsos_centavos) : "—"} detalhe="Valores devolvidos a farmácias" icone={Activity} tom="neutro" />
              <CartaoIndicador etiqueta="Receita pendente" valor={dados.receita ? kz(dados.receita.pendente_centavos) : "—"} detalhe="Por confirmar na tesouraria" icone={CalendarDays} tom="ambar" />
            </div>
          </GrupoPainel>

          <GrupoPainel
            titulo="Operação, suporte e segurança"
            descricao="Alertas accionáveis da administração da plataforma."
            icone={LifeBuoy}
            contagem={alertas.filter((alerta) => alerta.tom !== "verde").length}
            tom="ambar"
          >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <CartaoIndicador etiqueta="Suporte pendente" valor={String(dados.suporte.abertos)} detalhe={`${dados.suporte.total} ticket(s) no total`} icone={LifeBuoy} tom={dados.suporte.abertos > 0 ? "azul" : "neutro"} />
              <CartaoIndicador etiqueta="Alertas de segurança" valor={String(dados.seguranca.alertas)} detalhe="Falhas de login nas últimas 24 h" icone={LockKeyhole} tom={dados.seguranca.alertas > 0 ? "vermelho" : "verde"} />
              <CartaoIndicador etiqueta="Notificações não lidas" valor={String(dados.notificacoes?.nao_lidas ?? 0)} detalhe="Mensagens da plataforma" icone={Bell} tom="neutro" />
              <CartaoIndicador etiqueta="Administradores FS" valor={String(dados.seguranca.administradores ?? 0)} detalhe="Contas com acesso à plataforma" icone={ShieldCheck} tom="azul" />
            </div>

            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {alertas.map((alerta) => (
                <div key={alerta.etiqueta} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[.035] px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-[11.5px] font-medium text-slate-100">{alerta.etiqueta}</p>
                    <p className="truncate text-[10.5px] text-slate-500">{alerta.detalhe}</p>
                  </div>
                  <SeloPainel tom={alerta.tom}>{alerta.valor}</SeloPainel>
                </div>
              ))}
            </div>
          </GrupoPainel>

          <GrupoPainel titulo="Evolução da plataforma" descricao="Séries diárias reais: novas farmácias, subscrições, receita e acções." icone={TrendingUp} tom="azul">
            <div className="painel-escuro rounded-2xl border border-white/10 !p-3">
              <DashboardCharts />
            </div>
          </GrupoPainel>

          <GrupoPainel titulo="Destaques e estado técnico" descricao="Top farmácias por receita confirmada, serviços e auditoria." icone={Server} tom="neutro" abertoInicial={false}>
            <div className="grid gap-3 lg:grid-cols-3">
              <MolduraCartao titulo="Top farmácias por receita" descricao="Classificação por pagamentos confirmados.">
                <ListaBarras
                  itens={top.map((farmacia) => ({
                    chave: farmacia.id,
                    etiqueta: farmacia.nome,
                    detalhe: `${farmacia.subscricoes_activas} subscrição(ões) · ${farmacia.utilizadores} utilizador(es)`,
                    valor: farmacia.receita_confirmada_centavos,
                    valorFormatado: kz(farmacia.receita_confirmada_centavos),
                  }))}
                  vazio={<PainelVazio titulo="Sem receita confirmada" descricao="Ainda não existem farmácias com pagamentos confirmados." icone={TrendingUp} />}
                />
              </MolduraCartao>

              <MolduraCartao titulo="Estado dos serviços" descricao="Verificação directa do ambiente em execução.">
                <ul className="space-y-2">
                  {dados.servicos.map((servico) => (
                    <li key={servico.nome} className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[.03] px-3 py-2.5">
                      <span className="flex min-w-0 items-center gap-2 text-[11.5px] font-medium text-slate-200">
                        <Server className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
                        <span className="truncate" title={servico.nome}>{servico.nome}</span>
                      </span>
                      <SeloPainel tom={servico.estado === "operacional" ? "verde" : servico.estado === "local" ? "azul" : "ambar"}>
                        {servico.estado}
                      </SeloPainel>
                    </li>
                  ))}
                </ul>
              </MolduraCartao>

              <MolduraCartao titulo="Actividade recente" descricao="Auditoria da administração da plataforma.">
                {dados.eventos.length === 0 ? (
                  <PainelVazio titulo="Sem actividade registada" descricao="As acções da administração aparecem aqui." icone={Activity} />
                ) : (
                  <ul className="space-y-2.5">
                    {dados.eventos.slice(0, 8).map((evento) => (
                      <li key={evento.id} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400/80" />
                        <div className="min-w-0">
                          <p className="truncate text-[11.5px] font-medium text-slate-100" title={evento.acao}>{evento.acao.replace(/\./g, " · ")}</p>
                          <p className="text-[10px] text-slate-500">{evento.utilizador_nome ?? "Sistema"} · {dataHoraAO(evento.criado_em)}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </MolduraCartao>
            </div>

            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
              {[
                ["Isolamento por tenant", "As consultas operacionais continuam limitadas à empresa.", ShieldCheck],
                ["Sem dados clínicos", "O portal não mostra receitas, vendas, stock ou documentos fiscais.", LockKeyhole],
                ["Acesso excepcional", "Concessões de suporte têm prazo máximo de 24 horas.", Activity],
                ["Sessão curta", "A sessão administrativa expira ao fim de 4 horas.", KeyRound],
              ].map(([titulo, detalhe, Icone]) => {
                const IconeSeguro = Icone as typeof ShieldCheck;
                return (
                  <div key={String(titulo)} className="rounded-xl border border-white/10 bg-white/[.03] px-3.5 py-3">
                    <p className="flex items-center gap-1.5 text-[11.5px] font-semibold text-slate-100">
                      <IconeSeguro className="h-3.5 w-3.5 text-emerald-300" /> {String(titulo)}
                    </p>
                    <p className="mt-1 text-[10.5px] leading-relaxed text-slate-500">{String(detalhe)}</p>
                  </div>
                );
              })}
            </div>
          </GrupoPainel>
        </>
      ) : null}
    </SuperficiePainel>
  );
}
