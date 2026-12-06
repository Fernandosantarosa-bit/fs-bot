import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import {
  AlertTriangle, ArrowUpRight, Boxes, CalendarClock, CircleDollarSign, Clock, History, PackageCheck, PackagePlus,
  ReceiptText, ScanLine, ShoppingCart, Sparkles, TrendingUp, Wallet,
} from "lucide-react";
import { pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dataAO, dataHoraAO, kz } from "../lib/format";
import { Skeleton } from "../components/ui";
import {
  BotaoPainel, CabecalhoPainel, CartaoIndicador, FiltroPeriodo, GrupoPainel, ListaBarras, MolduraCartao,
  PainelVazio, PERIODOS, SeloPainel, SuperficiePainel, resolverPeriodo, type ChavePeriodo,
} from "../components/painel";

interface Painel {
  data: string;
  tem_dados: boolean;
  vendas_dia: { total_centavos: number; documentos: number };
  facturacao_mes: { total_centavos: number; documentos: number };
  produtos: { disponiveis: number; stock_baixo: number; total: number };
  validades: { expirados: number; a_expirar: number };
  compras_mes: { total_centavos: number; documentos: number };
  despesas_mes: { total_centavos: number; registos: number };
  lucro_mes: {
    facturado_centavos: number; custo_centavos: number; despesas_centavos: number;
    margem_bruta_centavos: number; liquido_centavos: number;
  };
  valor_stock_centavos: number;
  serie_14d: { dia: string; total_centavos: number; documentos: number }[];
  top_produtos: { nome: string; quantidade: number; total: number }[];
  actividade: { criado_em: string; acao: string; entidade: string; utilizador: string | null }[];
}

interface RelatorioVendas {
  resumo: { vendas: number; total_centavos: number; descontos_centavos: number; ticket_medio_centavos: number; anuladas: number };
  por_dia: { dia: string; vendas: number; total: number }[];
  por_metodo: { metodo: string; total: number }[];
  por_utilizador: { utilizador: string | null; vendas: number; total: number }[];
}

interface RelatorioLucros {
  indicadores: {
    quantidade_vendas: number; unidades_vendidas: number; receita_liquida_centavos: number;
    devolucoes_centavos: number; custo_centavos: number; lucro_bruto_centavos: number;
    margem_bruta_percentagem: number; despesas_centavos: number; lucro_liquido_centavos: number;
    margem_liquida_percentagem: number; ticket_medio_centavos: number; despesas_pendentes_centavos: number;
  };
  serie: { chave: string; etiqueta: string; documentos: number; receita_centavos: number; custo_centavos: number; lucro_bruto_centavos: number; despesas_centavos: number }[];
  tem_dados: boolean;
}

function useContagem(valor: number, duracao = 650) {
  const [mostrado, setMostrado] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setMostrado(valor);
      return;
    }
    let frame = 0;
    const inicio = performance.now();
    const passo = (agora: number) => {
      const progresso = Math.min(1, (agora - inicio) / duracao);
      setMostrado(Math.round(valor * (1 - Math.pow(1 - progresso, 3))));
      if (progresso < 1) frame = requestAnimationFrame(passo);
    };
    frame = requestAnimationFrame(passo);
    return () => cancelAnimationFrame(frame);
  }, [valor, duracao]);
  return mostrado;
}

function useConsulta<T>(caminho: string | null) {
  const [dados, setDados] = useState<T | null>(null);
  const [carregando, setCarregando] = useState(Boolean(caminho));
  const [erro, setErro] = useState(false);

  useEffect(() => {
    if (!caminho) {
      setDados(null);
      setCarregando(false);
      return;
    }
    let activo = true;
    setCarregando(true);
    setErro(false);
    pedir<T>(caminho)
      .then((resposta) => {
        if (activo) setDados(resposta);
      })
      .catch(() => {
        if (activo) setErro(true);
      })
      .finally(() => {
        if (activo) setCarregando(false);
      });
    return () => {
      activo = false;
    };
  }, [caminho]);

  return { dados, carregando, erro };
}

const EIXO = { fill: "#7f9c92", fontSize: 10.5 };
const GRELHA = { stroke: "rgba(255,255,255,.07)", strokeDasharray: "3 4", vertical: false };

const TOOLTIP = {
  background: "rgba(8,22,18,.96)",
  border: "1px solid rgba(16,185,129,.3)",
  borderRadius: 12,
  color: "#eaf6f0",
  fontSize: 11.5,
  padding: "8px 10px",
  boxShadow: "0 24px 50px -24px rgba(0,0,0,.95)",
} as const;

const eixoCompacto = (valor: number) =>
  new Intl.NumberFormat("pt-PT", { notation: "compact", maximumFractionDigits: 1 }).format(Math.round(valor));

function diaCurto(dia: string) {
  if (!dia) return "";
  const data = new Date(`${dia.slice(0, 10)}T12:00:00`);
  return data.toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit" });
}

function CabecalhoGrafico({ titulo, descricao, extra }: { titulo: string; descricao?: string; extra?: React.ReactNode }) {
  return (
    <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <h2 className="font-display text-[12.5px] font-semibold text-white">{titulo}</h2>
        {descricao && <p className="mt-0.5 text-[10.5px] text-slate-400">{descricao}</p>}
      </div>
      {extra}
    </div>
  );
}

export default function Dashboard() {
  const { sessao, temPermissao } = useAuth();
  const [chave, setChave] = useState<ChavePeriodo>("30");
  const [desdePersonalizado, setDesdePersonalizado] = useState("");
  const [atePersonalizado, setAtePersonalizado] = useState("");
  const [actualizado, setActualizado] = useState(() => new Date().toISOString());
  const [aActualizar, setAActualizar] = useState(false);

  const periodo = useMemo(
    () => resolverPeriodo(chave, desdePersonalizado, atePersonalizado),
    [chave, desdePersonalizado, atePersonalizado],
  );

  const podeRelatorios = temPermissao("relatorios:ler");

  const [painel, setPainel] = useState<Painel | null>(null);
  const [carregandoPainel, setCarregandoPainel] = useState(true);

  const carregarPainel = useCallback(async () => {
    setAActualizar(true);
    try {
      setPainel(await pedir<Painel>("/painel"));
      setActualizado(new Date().toISOString());
    } catch {
      /* mantém os últimos dados conhecidos */
    } finally {
      setCarregandoPainel(false);
      setAActualizar(false);
    }
  }, []);

  useEffect(() => {
    void carregarPainel();
    const intervalo = window.setInterval(() => void carregarPainel(), 60000);
    return () => window.clearInterval(intervalo);
  }, [carregarPainel]);

  const vendas = useConsulta<RelatorioVendas>(
    podeRelatorios ? `/relatorios/vendas?desde=${periodo.desde}&ate=${periodo.ate}` : null,
  );
  const lucros = useConsulta<RelatorioLucros>(
    podeRelatorios ? `/relatorios/lucros?desde=${periodo.desde}&ate=${periodo.ate}` : null,
  );

  const indicadores = lucros.dados?.indicadores;
  const resumo = vendas.dados?.resumo;

  const receitaPeriodo = indicadores?.receita_liquida_centavos ?? resumo?.total_centavos ?? painel?.facturacao_mes.total_centavos ?? 0;
  const lucroPeriodo = indicadores?.lucro_liquido_centavos ?? painel?.lucro_mes.liquido_centavos ?? 0;
  const documentosPeriodo = indicadores?.quantidade_vendas ?? resumo?.vendas ?? painel?.facturacao_mes.documentos ?? 0;
  const ticketPeriodo = indicadores?.ticket_medio_centavos ?? resumo?.ticket_medio_centavos ?? 0;
  const despesasPeriodo = indicadores?.despesas_centavos ?? painel?.despesas_mes.total_centavos ?? 0;

  const receita = useContagem(receitaPeriodo);
  const lucro = useContagem(lucroPeriodo);
  const documentos = useContagem(documentosPeriodo);
  const stock = useContagem(painel?.valor_stock_centavos ?? 0);

  const serie = useMemo(() => {
    if (lucros.dados?.serie?.length) {
      return lucros.dados.serie.map((ponto) => ({
        etiqueta: ponto.etiqueta,
        receita: ponto.receita_centavos / 100,
        lucro: ponto.lucro_bruto_centavos / 100,
        despesas: ponto.despesas_centavos / 100,
      }));
    }
    if (vendas.dados?.por_dia?.length) {
      return vendas.dados.por_dia.map((ponto) => ({
        etiqueta: diaCurto(ponto.dia),
        receita: ponto.total / 100,
        lucro: 0,
        despesas: 0,
      }));
    }
    return (painel?.serie_14d ?? []).map((ponto) => ({
      etiqueta: diaCurto(ponto.dia),
      receita: ponto.total_centavos / 100,
      lucro: 0,
      despesas: 0,
    }));
  }, [lucros.dados, vendas.dados, painel]);

  const temSerie = serie.some((ponto) => ponto.receita > 0 || ponto.lucro > 0 || ponto.despesas > 0);

  const metodos = useMemo(
    () =>
      (vendas.dados?.por_metodo ?? [])
        .map((item) => ({
          metodo: item.metodo.replace(/_/g, " ").replace(/\b\w/g, (letra) => letra.toUpperCase()),
          total: Math.round(item.total) / 100,
        }))
        .sort((a, b) => b.total - a.total),
    [vendas.dados],
  );

  const alertas = useMemo(() => {
    if (!painel) return [];
    const lista: { titulo: string; detalhe: string; para: string; tom: "vermelho" | "ambar" | "azul" }[] = [];
    if (painel.validades.expirados > 0) {
      lista.push({ titulo: `${painel.validades.expirados} lote(s) expirado(s)`, detalhe: "Regularize as quebras destes lotes.", para: "/app/lotes", tom: "vermelho" });
    }
    if (painel.validades.a_expirar > 0) {
      lista.push({ titulo: `${painel.validades.a_expirar} lote(s) a expirar em 60 dias`, detalhe: "Dispensar primeiro (FEFO) para evitar perdas.", para: "/app/lotes", tom: "ambar" });
    }
    if (painel.produtos.stock_baixo > 0) {
      lista.push({ titulo: `${painel.produtos.stock_baixo} produto(s) em stock mínimo`, detalhe: "Considere repor junto do fornecedor.", para: "/app/stock", tom: "ambar" });
    }
    if (painel.despesas_mes.total_centavos > 0 && painel.facturacao_mes.total_centavos > 0) {
      const peso = (painel.despesas_mes.total_centavos / painel.facturacao_mes.total_centavos) * 100;
      if (peso > 40) {
        lista.push({ titulo: `Despesas em ${peso.toFixed(0)}% da facturação`, detalhe: "Reveja as categorias com maior peso na tesouraria.", para: "/app/tesouraria", tom: "azul" });
      }
    }
    return lista;
  }, [painel]);

  const atalhos = [
    { para: "/app/compras", etiqueta: "Entrada de stock", icone: PackagePlus, permissao: "compras:receber" },
    { para: "/app/pos", etiqueta: "Venda rápida", icone: ScanLine, permissao: "pos:escrever" },
    { para: "/app/stock", etiqueta: "Consultar stock", icone: Boxes, permissao: "stock:ler" },
    { para: "/app/compras", etiqueta: "Histórico de entradas", icone: History, permissao: "compras:ler" },
    { para: "/app/vendas", etiqueta: "Histórico de vendas", icone: ShoppingCart, permissao: "vendas:ler" },
  ].filter((atalho) => temPermissao(atalho.permissao));

  const primeiroNome = sessao?.utilizador.nome.split(" ")[0] ?? "";
  const horaActualizada = (() => {
    const data = new Date(actualizado);
    return data.toLocaleTimeString("pt-PT", { timeZone: "Africa/Luanda", hour: "2-digit", minute: "2-digit" });
  })();

  return (
    <SuperficiePainel>
      <CabecalhoPainel
        sobretitulo="Painel operacional · Farmácia"
        titulo={`Bom trabalho, ${primeiroNome}`}
        descricao={
          <span>
            Visão de {periodo.rotulo.toLowerCase()} ({dataAO(periodo.desde)} a {dataAO(periodo.ate)}) · todos os valores
            são calculados a partir de vendas, compras e despesas registadas na empresa.
          </span>
        }
        selos={
          <>
            <SeloPainel tom="verde">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Dados reais
            </SeloPainel>
            <SeloPainel tom="neutro">
              <Clock className="h-3 w-3" /> Actualização automática a cada 60 s
            </SeloPainel>
            {sessao?.empresa && <SeloPainel tom="azul">{sessao.empresa.nome}</SeloPainel>}
          </>
        }
        accoes={
          <>
            <BotaoPainel para="/app/pos" variante="principal" icone={<ReceiptText className="h-3.5 w-3.5" />}>
              Nova venda
            </BotaoPainel>
            <BotaoPainel para="/app/tesouraria" icone={<Wallet className="h-3.5 w-3.5" />}>
              Registar despesa
            </BotaoPainel>
          </>
        }
        filtro={
          <FiltroPeriodo
            valor={chave}
            desde={desdePersonalizado || periodo.desde}
            ate={atePersonalizado || periodo.ate}
            aoMudar={setChave}
            aoMudarDatas={(inicio, fim) => {
              setDesdePersonalizado(inicio);
              setAtePersonalizado(fim);
              setChave("personalizado");
            }}
            nota={podeRelatorios ? undefined : "Sem permissão de relatórios: indicadores do período usam o resumo mensal."}
          />
        }
        aoActualizar={() => void carregarPainel()}
        actualizadoEm={horaActualizada}
        carregando={aActualizar}
      />

      {carregandoPainel && !painel ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, indice) => (
            <div key={indice} className="cartao-premium p-4">
              <Skeleton className="w-1/3" />
              <Skeleton className="mt-3 h-6 w-2/3" />
              <Skeleton className="mt-2 w-1/2" />
            </div>
          ))}
        </div>
      ) : (
        <>
          <GrupoPainel
            titulo="Indicadores do período"
            descricao={`Vendas concluídas, receita líquida de devoluções e resultado de ${periodo.rotulo.toLowerCase()}.`}
            icone={TrendingUp}
            contagem={`${documentosPeriodo} doc.`}
          >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <CartaoIndicador etiqueta="Receita líquida" valor={kz(receita)} detalhe={`${documentosPeriodo} documento(s) · ticket médio ${kz(ticketPeriodo)}`} icone={TrendingUp} tom="verde" />
              <CartaoIndicador
                etiqueta="Lucro líquido"
                valor={kz(lucro)}
                detalhe={`Margem líquida ${(indicadores?.margem_liquida_percentagem ?? 0).toFixed(1)}%`}
                icone={ArrowUpRight}
                tom={lucroPeriodo >= 0 ? "verde" : "vermelho"}
              />
              <CartaoIndicador etiqueta="Despesas" valor={kz(despesasPeriodo)} detalhe={`${kz(indicadores?.despesas_pendentes_centavos ?? 0)} ainda pendentes`} icone={Wallet} tom="ambar" para="/app/tesouraria" />
              <CartaoIndicador etiqueta="Resultado bruto" valor={kz(indicadores?.lucro_bruto_centavos ?? painel?.lucro_mes.margem_bruta_centavos ?? 0)} detalhe={`Custo das vendas ${kz(indicadores?.custo_centavos ?? 0)}`} icone={CircleDollarSign} tom="azul" para="/app/lucros" />
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <CartaoIndicador etiqueta="Documentos emitidos" valor={String(documentos)} detalhe={`${resumo?.anuladas ?? 0} anulada(s) no período`} icone={ReceiptText} tom="neutro" />
              <CartaoIndicador etiqueta="Unidades vendidas" valor={String(indicadores?.unidades_vendidas ?? 0)} detalhe="Somatório das linhas de venda" icone={PackageCheck} tom="verde" />
              <CartaoIndicador etiqueta="Devoluções" valor={kz(indicadores?.devolucoes_centavos ?? 0)} detalhe="Valor devolvido no período" icone={ArrowUpRight} tom="ambar" para="/app/ocorrencias" />
              <CartaoIndicador etiqueta="Descontos concedidos" valor={kz(resumo?.descontos_centavos ?? 0)} detalhe="Total de descontos nas vendas" icone={Sparkles} tom="azul" />
            </div>
          </GrupoPainel>

          <GrupoPainel
            titulo="Evolução e composição"
            descricao="Séries diárias e formas de pagamento do período seleccionado."
            icone={TrendingUp}
            tom="azul"
          >
            <div className="grid gap-3 xl:grid-cols-[1.35fr_1fr]">
              <MolduraCartao>
                <CabecalhoGrafico
                  titulo="Receita e resultado por dia"
                  descricao="Receita líquida, lucro bruto e despesas registadas."
                  extra={<SeloPainel tom="verde">{periodo.rotulo}</SeloPainel>}
                />
                {lucros.carregando && !lucros.dados ? (
                  <div className="grid h-[248px] place-items-center text-[11px] text-slate-500">A calcular séries reais…</div>
                ) : !temSerie ? (
                  <PainelVazio titulo="Sem movimentos neste período" descricao="Quando existirem vendas ou despesas, os gráficos aparecem automaticamente." icone={TrendingUp} />
                ) : (
                  <div className="h-[248px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={serie} margin={{ top: 6, right: 6, left: -8, bottom: 0 }}>
                        <defs>
                          <linearGradient id="gReceita" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#10b981" stopOpacity={0.42} />
                            <stop offset="100%" stopColor="#10b981" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid {...GRELHA} />
                        <XAxis dataKey="etiqueta" tick={EIXO} axisLine={false} tickLine={false} minTickGap={16} />
                        <YAxis yAxisId="receita" tick={EIXO} axisLine={false} tickLine={false} width={54} tickFormatter={eixoCompacto} />
                        <YAxis yAxisId="despesas" orientation="right" tick={EIXO} axisLine={false} tickLine={false} width={54} tickFormatter={eixoCompacto} />
                        <Tooltip
                          contentStyle={TOOLTIP}
                          formatter={(valor: number | string, nome: string) => [kz(Math.round(Number(valor) * 100)), nome]}
                        />
                        <Area yAxisId="receita" type="monotone" dataKey="receita" name="Receita" stroke="#10b981" strokeWidth={2.2} fill="url(#gReceita)" />
                        <Line yAxisId="receita" type="monotone" dataKey="lucro" name="Lucro bruto" stroke="#a3e635" strokeWidth={2} dot={false} />
                        <Bar yAxisId="despesas" dataKey="despesas" name="Despesas" fill="#f59e0b" opacity={0.55} radius={[4, 4, 0, 0]} maxBarSize={16} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </MolduraCartao>

              <MolduraCartao>
                <CabecalhoGrafico titulo="Formas de pagamento" descricao="Valores recebidos por método no período." />
                {metodos.length === 0 ? (
                  <PainelVazio titulo="Sem pagamentos registados" descricao="Os métodos aparecem após a primeira venda concluída." icone={Wallet} />
                ) : (
                  <div className="h-[248px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={metodos} layout="vertical" margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
                        <CartesianGrid {...GRELHA} horizontal={false} />
                        <XAxis type="number" tick={EIXO} axisLine={false} tickLine={false} tickFormatter={eixoCompacto} />
                        <YAxis type="category" dataKey="metodo" tick={EIXO} axisLine={false} tickLine={false} width={92} />
                        <Tooltip contentStyle={TOOLTIP} formatter={(valor: number | string) => [kz(Math.round(Number(valor) * 100)), "Recebido"]} />
                        <Bar dataKey="total" name="Recebido" fill="#38bdf8" radius={[0, 6, 6, 0]} maxBarSize={22} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </MolduraCartao>
            </div>
          </GrupoPainel>

          <GrupoPainel
            titulo="Situação actual do inventário"
            descricao="Estado neste momento — independente do período seleccionado."
            icone={Boxes}
            contagem={`${painel?.produtos.total ?? 0} produtos`}
            tom="neutro"
          >
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <CartaoIndicador etiqueta="Valor do stock" valor={kz(stock)} detalhe="Lotes válidos a preço de compra" icone={Boxes} tom="azul" para="/app/stock" />
              <CartaoIndicador etiqueta="Produtos disponíveis" valor={String(painel?.produtos.disponiveis ?? 0)} detalhe={`de ${painel?.produtos.total ?? 0} no catálogo`} icone={PackageCheck} tom="verde" para="/app/stock" />
              <CartaoIndicador etiqueta="Stock baixo" valor={String(painel?.produtos.stock_baixo ?? 0)} detalhe="Produtos no mínimo ou em ruptura" icone={AlertTriangle} tom="ambar" para="/app/stock" />
              <CartaoIndicador etiqueta="Lotes a expirar" valor={String(painel?.validades.a_expirar ?? 0)} detalhe={`${painel?.validades.expirados ?? 0} já expirado(s)`} icone={CalendarClock} tom={painel?.validades.expirados ? "vermelho" : "ambar"} para="/app/lotes" />
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <CartaoIndicador etiqueta="Vendas de hoje" valor={kz(painel?.vendas_dia.total_centavos ?? 0)} detalhe={`${painel?.vendas_dia.documentos ?? 0} documento(s) hoje`} icone={ReceiptText} tom="verde" para="/app/vendas" />
              <CartaoIndicador etiqueta="Facturação do mês" valor={kz(painel?.facturacao_mes.total_centavos ?? 0)} detalhe={`${painel?.facturacao_mes.documentos ?? 0} venda(s) no mês`} icone={TrendingUp} tom="azul" />
              <CartaoIndicador etiqueta="Compras do mês" valor={kz(painel?.compras_mes.total_centavos ?? 0)} detalhe={`${painel?.compras_mes.documentos ?? 0} compra(s) no mês`} icone={PackagePlus} tom="neutro" para="/app/compras" />
              <CartaoIndicador etiqueta="Despesas do mês" valor={kz(painel?.despesas_mes.total_centavos ?? 0)} detalhe={`${painel?.despesas_mes.registos ?? 0} registo(s) no mês`} icone={Wallet} tom="ambar" para="/app/tesouraria" />
            </div>
          </GrupoPainel>

          <GrupoPainel
            titulo="Alertas e destaques"
            descricao="Situações accionáveis e o que mais se vendeu nos últimos 30 dias."
            icone={AlertTriangle}
            contagem={alertas.length}
            tom={alertas.length ? "ambar" : "verde"}
          >
            <div className="grid gap-3 lg:grid-cols-3">
              <MolduraCartao
                titulo="Alertas inteligentes"
                descricao="Gerados apenas quando existem dados que o justifiquem."
                acao={<SeloPainel tom={alertas.length ? "ambar" : "verde"}>{alertas.length ? `${alertas.length} activo(s)` : "Sem alertas"}</SeloPainel>}
              >
                {alertas.length === 0 ? (
                  <PainelVazio titulo="Tudo em ordem" descricao="Não existem lotes vencidos, rupturas ou despesas fora do normal." icone={PackageCheck} />
                ) : (
                  <ul className="space-y-2">
                    {alertas.map((alerta) => (
                      <li key={alerta.titulo}>
                        <Link
                          to={alerta.para}
                          className="group flex items-start gap-2.5 rounded-xl border border-white/8 bg-white/[.03] px-3 py-2.5 transition hover:border-emerald-400/35 hover:bg-white/[.06]"
                        >
                          <span
                            className={
                              alerta.tom === "vermelho"
                                ? "mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-400"
                                : alerta.tom === "ambar"
                                  ? "mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
                                  : "mt-0.5 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400"
                            }
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block text-[11.5px] font-medium leading-snug text-slate-100">{alerta.titulo}</span>
                            <span className="block text-[10.5px] leading-snug text-slate-500">{alerta.detalhe}</span>
                          </span>
                          <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-600 transition group-hover:text-emerald-300" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </MolduraCartao>

              <MolduraCartao titulo="Produtos mais vendidos" descricao="Receita dos últimos 30 dias.">
                <ListaBarras
                  itens={(painel?.top_produtos ?? []).map((produto) => ({
                    chave: produto.nome,
                    etiqueta: produto.nome,
                    detalhe: `${produto.quantidade} unidade(s)`,
                    valor: produto.total,
                    valorFormatado: kz(produto.total),
                    para: "/app/relatorios",
                  }))}
                  vazio={<PainelVazio titulo="Ainda sem vendas" descricao="As vendas realizadas no POS aparecem aqui automaticamente." icone={ShoppingCart} />}
                />
              </MolduraCartao>

              <MolduraCartao titulo="Actividade recente" descricao="Registos de auditoria da empresa.">
                {(painel?.actividade.length ?? 0) === 0 ? (
                  <PainelVazio titulo="Sem registos" descricao="Cada operação realizada fica registada nesta lista." icone={History} />
                ) : (
                  <ul className="space-y-2.5">
                    {painel?.actividade.map((evento, indice) => (
                      <li key={`${evento.criado_em}-${indice}`} className="flex items-start gap-2.5">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400/80" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[11.5px] text-slate-200">
                            <span className="font-medium capitalize">{evento.acao}</span>{" "}
                            <span className="text-slate-500">{evento.entidade.replace(/_/g, " ")}</span>
                          </span>
                          <span className="block text-[10px] text-slate-500">
                            {dataHoraAO(evento.criado_em)} · {evento.utilizador ?? "sistema"}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </MolduraCartao>
            </div>
          </GrupoPainel>

          {atalhos.length > 0 && (
            <GrupoPainel titulo="Operações rápidas" descricao="Atalhos para as tarefas do dia." icone={ScanLine} tom="azul" abertoInicial={false}>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
                {atalhos.map((atalho) => (
                  <Link
                    key={atalho.etiqueta}
                    to={atalho.para}
                    className="group flex items-center gap-2 rounded-xl border border-white/10 bg-white/[.035] px-3 py-2.5 text-[11.5px] font-medium text-slate-200 transition hover:border-emerald-400/40 hover:bg-white/[.07] hover:text-white"
                  >
                    <atalho.icone className="h-4 w-4 shrink-0 text-emerald-300" />
                    <span className="truncate">{atalho.etiqueta}</span>
                  </Link>
                ))}
              </div>
            </GrupoPainel>
          )}

          {!painel?.tem_dados && (
            <div className="cartao-premium flex flex-wrap items-center gap-3 px-4 py-3.5">
              <Sparkles className="h-4 w-4 text-emerald-300" />
              <p className="min-w-0 flex-1 text-[11.5px] leading-relaxed text-slate-400">
                A farmácia ainda não tem dados operacionais. Registe produtos, compras e vendas para que os indicadores
                passem a apresentar valores reais.
              </p>
              <BotaoPainel para="/app/importacao" variante="principal">Importar dados</BotaoPainel>
            </div>
          )}
        </>
      )}

      <p className="px-1 text-[10px] text-slate-500">
        Período aplicado: {dataAO(periodo.desde)} a {dataAO(periodo.ate)} · {PERIODOS.find((item) => item.chave === chave)?.rotulo}
        {vendas.erro || lucros.erro ? " · alguns indicadores não puderam ser carregados agora." : ""}
      </p>
    </SuperficiePainel>
  );
}
