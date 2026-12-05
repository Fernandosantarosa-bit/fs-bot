import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, ArrowUpRight, Info, Lightbulb, Sparkles, TrendingDown } from "lucide-react";
import { pedir } from "../lib/api";
import { kz } from "../lib/format";
import { Cartao, Pagina, Skeleton, Vazio } from "../components/ui";

interface Insight {
  tipo: "critico" | "atencao" | "oportunidade" | "info";
  titulo: string;
  detalhe: string;
  modulo: string;
  accao: string;
}

interface Reposicao {
  medicamento_id: string;
  nome: string;
  stock_actual: number;
  media_venda_dia: number;
  cobertura_dias: number;
  quantidade_sugerida: number;
  justificacao: string;
}

interface Resposta {
  gerado_em: string;
  tipo_analise: string;
  nota: string;
  base: {
    produtos: number;
    vendas_30d: number;
    facturacao_30d_centavos: number;
    despesas_30d_centavos: number;
    desde: string;
    ate: string;
  };
  insights: Insight[];
  baixa_rotacao: { id: string; nome: string; stock: number }[];
  reposicao: Reposicao[];
  comparacao_filiais: { filial_id: string; nome: string; documentos: number; total_centavos: number }[];
  anomalias: Insight[];
}

const ESTILOS: Record<Insight["tipo"], { icone: typeof Info; classe: string; rotulo: string }> = {
  critico: { icone: AlertTriangle, classe: "border-alert-500/30 bg-alert-50/70 text-alert-600 dark:bg-alert-500/10", rotulo: "Crítico" },
  atencao: { icone: TrendingDown, classe: "border-amberx-500/30 bg-amberx-50/70 text-amberx-600 dark:bg-amberx-500/10", rotulo: "Atenção" },
  oportunidade: { icone: Lightbulb, classe: "border-mint-500/30 bg-mint-50/70 text-mint-600 dark:bg-mint-500/10", rotulo: "Oportunidade" },
  info: { icone: Info, classe: "border-sky-500/30 bg-app/70 text-sky-500 dark:bg-app0/10", rotulo: "Informação" },
};

export default function FarmGestIA() {
  const [dados, setDados] = useState<Resposta | null>(null);
  const [carregando, setCarregando] = useState(true);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      setDados(await pedir<Resposta>("/ia/insights"));
    } catch {
      setDados(null);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  return (
    <Pagina
      titulo="LUGAFARMA IA"
      descricao="Análise determinística dos registos reais da farmácia: rupturas, validades, margens, reposição e despesas."
    >
      <div className="relative overflow-hidden rounded-xl border border-line bg-gradient-to-br from-navy-900 via-navy-800 to-sky-500 px-5 py-5 text-white shadow-brilho">
        <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-mint-400/20 blur-2xl animate-flutuar" />
        <div className="relative flex flex-wrap items-start gap-3">
          <span className="rounded-lg bg-surface/15 p-2"><Sparkles className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-sm font-semibold">Motor de insights do LUGAFARMA</p>
            <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-sky-100/90">
              Regras de análise aplicadas sobre vendas, stock, lotes e despesas. Não recorre a modelos generativos
              nem a dados estimados — cada conclusão é verificável nos registos da empresa.
            </p>
          </div>
        </div>
        {dados && (
          <div className="relative mt-4 grid gap-2 text-[11px] sm:grid-cols-4">
            <div className="rounded-lg bg-surface/10 px-3 py-2">
              <p className="text-sky-200/80">Produtos analisados</p>
              <p className="font-display text-sm font-semibold">{dados.base.produtos}</p>
            </div>
            <div className="rounded-lg bg-surface/10 px-3 py-2">
              <p className="text-sky-200/80">Vendas (30 dias)</p>
              <p className="font-display text-sm font-semibold">{dados.base.vendas_30d}</p>
            </div>
            <div className="rounded-lg bg-surface/10 px-3 py-2">
              <p className="text-sky-200/80">Facturação (30 dias)</p>
              <p className="font-display text-sm font-semibold">{kz(dados.base.facturacao_30d_centavos)}</p>
            </div>
            <div className="rounded-lg bg-surface/10 px-3 py-2">
              <p className="text-sky-200/80">Despesas (30 dias)</p>
              <p className="font-display text-sm font-semibold">{kz(dados.base.despesas_30d_centavos)}</p>
            </div>
          </div>
        )}
      </div>

      {carregando ? (
        <div className="grid gap-3 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, indice) => (
            <div key={indice} className="rounded-xl border border-line bg-surface p-4">
              <Skeleton className="w-2/5" />
              <Skeleton className="mt-3 h-3 w-full" />
              <Skeleton className="mt-2 w-4/5" />
            </div>
          ))}
        </div>
      ) : (dados?.insights.length ?? 0) === 0 ? (
        <Vazio
          titulo="Sem insights para apresentar"
          descricao="Assim que existirem vendas, lotes e despesas suficientes, a análise é apresentada aqui."
          icone={<Sparkles className="h-5 w-5" />}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {dados?.insights.map((insight) => {
            const estilo = ESTILOS[insight.tipo];
            const Icone = estilo.icone;
            return (
              <Cartao key={insight.titulo} className="animate-surgir">
                <div className="flex items-start gap-3">
                  <span className={`rounded-lg border p-2 ${estilo.classe}`}>
                    <Icone className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-faint">{estilo.rotulo}</p>
                    <p className="mt-0.5 font-display text-[13px] font-semibold text-content">{insight.titulo}</p>
                    <p className="mt-1 text-xs leading-relaxed text-muted">{insight.detalhe}</p>
                    <Link
                      to={insight.modulo}
                      className="mt-2 inline-flex items-center gap-1 text-[12px] font-semibold text-sky-500 transition hover:gap-1.5"
                    >
                      {insight.accao} <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              </Cartao>
            );
          })}
        </div>
      )}

      {dados && dados.reposicao.length > 0 && (
        <Cartao titulo="Reposição sugerida" className="mt-4">
          <p className="mb-3 text-xs text-muted">
            Quantidades calculadas a partir da média real de vendas dos últimos 30 dias. Sugestão, não obrigação.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
                  <th className="py-2">Produto</th>
                  <th className="py-2">Stock actual</th>
                  <th className="py-2">Média/dia</th>
                  <th className="py-2">Sugerido</th>
                </tr>
              </thead>
              <tbody>
                {dados.reposicao.map((r) => (
                  <tr key={r.medicamento_id} className="border-t border-line">
                    <td className="py-2 font-medium">{r.nome}</td>
                    <td className="py-2">{r.stock_actual}</td>
                    <td className="py-2">{r.media_venda_dia}</td>
                    <td className="py-2 font-semibold text-sky-500">{r.quantidade_sugerida}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11px] text-faint">{dados.reposicao[0]?.justificacao}</p>
        </Cartao>
      )}

      {dados && dados.baixa_rotacao.length > 0 && (
        <Cartao titulo="Baixa rotação (sem venda em 60 dias)" className="mt-4">
          <ul className="space-y-1 text-sm">
            {dados.baixa_rotacao.slice(0, 10).map((p) => (
              <li key={p.id} className="flex justify-between">
                <span>{p.nome}</span>
                <span className="text-muted">{p.stock} un.</span>
              </li>
            ))}
          </ul>
        </Cartao>
      )}

      {dados && dados.comparacao_filiais.length > 1 && (
        <Cartao titulo="Comparação por filial (30 dias)" className="mt-4">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-faint">
                  <th className="py-2">Filial</th>
                  <th className="py-2">Documentos</th>
                  <th className="py-2">Facturação</th>
                </tr>
              </thead>
              <tbody>
                {dados.comparacao_filiais.map((f) => (
                  <tr key={f.filial_id} className="border-t border-line">
                    <td className="py-2 font-medium">{f.nome}</td>
                    <td className="py-2">{f.documentos}</td>
                    <td className="py-2">{kz(f.total_centavos)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Cartao>
      )}
    </Pagina>
  );
}
