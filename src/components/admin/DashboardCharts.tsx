import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart,
  Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { Activity, Building2, CircleDollarSign, CreditCard, RefreshCw, TrendingUp } from "lucide-react";
import { ErroApi, pedir } from "../../lib/api";
import { kz } from "../../lib/format";
import { Alerta, Botao, Carregando, Cartao, Vazio, cn } from "../ui";

interface Serie {
  dia: string;
  valor: number;
}

interface RespostaSeries {
  dados: {
    dias: number;
    desde: string;
    farmacias: Serie[];
    subscricoes: Serie[];
    receita: Serie[];
    actividade: Serie[];
    planos: { nome: string; total: number }[];
    actualizado_em: string;
  };
}

const PERIODOS = [
  { valor: 1, rotulo: "Hoje" },
  { valor: 7, rotulo: "7 dias" },
  { valor: 30, rotulo: "30 dias" },
  { valor: 90, rotulo: "90 dias" },
];

const CORES = ["#00B879", "#A3E635", "#16A36A", "#38BDF8", "#F59E0B", "#F472B6"];

const eixo = { fill: "#94A3B8", fontSize: 11 };
const grelha = { stroke: "#22344D", strokeDasharray: "3 3", vertical: false };
const tooltip = {
  background: "#101B2C",
  border: "1px solid #22344D",
  borderRadius: 12,
  color: "#F8FAFC",
  fontSize: 12,
  boxShadow: "0 18px 40px -20px rgba(0,0,0,.75)",
};

function diaCurto(dia: string) {
  const data = new Date(`${dia}T00:00:00`);
  return data.toLocaleDateString("pt-PT", { day: "2-digit", month: "2-digit" });
}

function mensagemErro(falha: unknown) {
  return falha instanceof ErroApi ? falha.message : "Não foi possível carregar a série temporal.";
}

export default function DashboardCharts() {
  const [dias, setDias] = useState(30);
  const [resposta, setResposta] = useState<RespostaSeries | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      setResposta(await pedir<RespostaSeries>(`/admin/dashboard/series?dias=${dias}`));
    } catch (falha) {
      setErro(mensagemErro(falha));
    } finally {
      setCarregando(false);
    }
  }, [dias]);

  useEffect(() => { void carregar(); }, [carregar]);

  const dados = useMemo(() => {
    if (!resposta?.dados) return [];
    const d = resposta.dados;
    return d.farmacias.map((ponto, indice) => ({
      dia: diaCurto(ponto.dia),
      farmacias: ponto.valor,
      subscricoes: d.subscricoes[indice]?.valor ?? 0,
      receita: (d.receita[indice]?.valor ?? 0) / 100,
      actividade: d.actividade[indice]?.valor ?? 0,
    }));
  }, [resposta]);

  const totais = useMemo(() => ({
    farmacias: dados.reduce((soma, item) => soma + item.farmacias, 0),
    subscricoes: dados.reduce((soma, item) => soma + item.subscricoes, 0),
    receita: dados.reduce((soma, item) => soma + item.receita, 0),
    actividade: dados.reduce((soma, item) => soma + item.actividade, 0),
  }), [dados]);

  const planos = resposta?.dados.planos ?? [];
  const semDados = dados.length === 0 || totais.farmacias + totais.subscricoes + totais.actividade === 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-content">Evolução da plataforma</h2>
          <p className="mt-0.5 text-xs text-muted">
            Séries diárias calculadas directamente na base de dados. Nenhum valor é estimado.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {PERIODOS.map((periodo) => (
            <button
              key={periodo.valor}
              type="button"
              aria-pressed={dias === periodo.valor}
              onClick={() => setDias(periodo.valor)}
              className={cn(
                "rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition",
                dias === periodo.valor
                  ? "border-admin-green/45 bg-admin-green/15 text-admin-lime"
                  : "border-line bg-surface-2 text-muted hover:border-admin-green/30 hover:text-content",
              )}
            >
              {periodo.rotulo}
            </button>
          ))}
          <Botao
            variante="fantasma"
            className="px-2 py-1.5"
            onClick={() => void carregar()}
            icone={<RefreshCw className={cn("h-3.5 w-3.5", carregando && "animate-spin")} />}
            aria-label="Actualizar gráficos"
          >
            <span className="hidden sm:inline">Actualizar</span>
          </Botao>
        </div>
      </div>

      {erro && <Alerta>{erro}</Alerta>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { etiqueta: "Novas farmácias", valor: String(totais.farmacias), icone: Building2, cor: "text-admin-green" },
          { etiqueta: "Novas subscrições", valor: String(totais.subscricoes), icone: CreditCard, cor: "text-admin-lime" },
          { etiqueta: "Receita confirmada", valor: kz(Math.round(totais.receita * 100)), icone: CircleDollarSign, cor: "text-sky-400" },
          { etiqueta: "Acções administrativas", valor: String(totais.actividade), icone: Activity, cor: "text-amber-400" },
        ].map((item) => (
          <div key={item.etiqueta} className="admin-glass rounded-2xl px-4 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">{item.etiqueta}</p>
              <item.icone className={cn("h-4 w-4", item.cor)} />
            </div>
            <p className="mt-1.5 font-display text-xl font-semibold text-content">{item.valor}</p>
          </div>
        ))}
      </div>

      {carregando && !resposta ? (
        <Carregando texto="A calcular séries reais da plataforma…" />
      ) : semDados ? (
        <Cartao>
          <Vazio
            titulo="Sem movimentos neste período"
            descricao="Quando existirem novos registos, subscrições, pagamentos ou acções administrativas, os gráficos aparecem aqui automaticamente."
            icone={<TrendingUp className="h-5 w-5" />}
          />
        </Cartao>
      ) : (
        <>
          <div className="grid gap-4 xl:grid-cols-2">
            <Cartao titulo="Crescimento de farmácias e subscrições" descricao="Novos registos por dia no período seleccionado.">
              <ResponsiveContainer width="100%" height={260}>
                <AreaChart data={dados} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <defs>
                    <linearGradient id="gradFarmacias" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#00B879" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#00B879" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="gradSubscricoes" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#A3E635" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#A3E635" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid {...grelha} />
                  <XAxis dataKey="dia" tick={eixo} axisLine={false} tickLine={false} minTickGap={18} />
                  <YAxis tick={eixo} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={tooltip} />
                  <Legend wrapperStyle={{ fontSize: 11, color: "#94A3B8" }} />
                  <Area type="monotone" dataKey="farmacias" name="Farmácias" stroke="#00B879" strokeWidth={2.2} fill="url(#gradFarmacias)" />
                  <Area type="monotone" dataKey="subscricoes" name="Subscrições" stroke="#A3E635" strokeWidth={2.2} fill="url(#gradSubscricoes)" />
                </AreaChart>
              </ResponsiveContainer>
            </Cartao>

            <Cartao titulo="Receita confirmada" descricao="Apenas pagamentos com estado confirmado, em AOA.">
              <ResponsiveContainer width="100%" height={260}>
                <LineChart data={dados} margin={{ top: 8, right: 8, left: -4, bottom: 0 }}>
                  <CartesianGrid {...grelha} />
                  <XAxis dataKey="dia" tick={eixo} axisLine={false} tickLine={false} minTickGap={18} />
                  <YAxis tick={eixo} axisLine={false} tickLine={false} width={58} />
                  <Tooltip contentStyle={tooltip} formatter={(valor: number | string) => [kz(Math.round(Number(valor) * 100)), "Receita"]} />
                  <Line type="monotone" dataKey="receita" name="Receita" stroke="#38BDF8" strokeWidth={2.4} dot={false} activeDot={{ r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
            </Cartao>
          </div>

          <div className="grid gap-4 xl:grid-cols-[1.15fr_.85fr]">
            <Cartao titulo="Actividade administrativa" descricao="Acções auditadas da organização FS TRADING.">
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={dados} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid {...grelha} />
                  <XAxis dataKey="dia" tick={eixo} axisLine={false} tickLine={false} minTickGap={18} />
                  <YAxis tick={eixo} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={tooltip} />
                  <Bar dataKey="actividade" name="Acções" fill="#16A36A" radius={[5, 5, 0, 0]} maxBarSize={26} />
                </BarChart>
              </ResponsiveContainer>
            </Cartao>

            <Cartao titulo="Distribuição dos planos" descricao="Subscrições de farmácias agrupadas por plano.">
              {planos.length === 0 ? (
                <Vazio titulo="Sem planos associados" descricao="Ainda não existem subscrições para distribuir." />
              ) : (
                <ResponsiveContainer width="100%" height={240}>
                  <PieChart>
                    <Pie data={planos} dataKey="total" nameKey="nome" innerRadius={54} outerRadius={86} paddingAngle={3} stroke="none">
                      {planos.map((plano, indice) => <Cell key={plano.nome} fill={CORES[indice % CORES.length]} />)}
                    </Pie>
                    <Tooltip contentStyle={tooltip} formatter={(valor: number | string) => [`${valor} subscrição(ões)`, "Total"]} />
                    <Legend wrapperStyle={{ fontSize: 11, color: "#94A3B8" }} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </Cartao>
          </div>
        </>
      )}
    </div>
  );
}
