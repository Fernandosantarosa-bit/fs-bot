import { BrainCircuit, CheckCircle2, Clock3, ShieldAlert, Sparkles, TrendingUp } from "lucide-react";
import Revelar from "../Revelar";

const CAPACIDADES = [
  { texto: "Análise inteligente de stock", estado: "Disponível" },
  { texto: "Sugestões de reposição por rupturas e stock mínimo", estado: "Disponível" },
  { texto: "Identificação de produtos próximos da validade", estado: "Disponível" },
  { texto: "Análise de vendas, margem e ticket médio", estado: "Disponível" },
  { texto: "Previsão de procura", estado: "Planeado" },
  { texto: "Relatórios automáticos periódicos", estado: "Planeado" },
];

const SINAIS = [
  { icone: ShieldAlert, rotulo: "Lotes vencidos com stock" },
  { icone: TrendingUp, rotulo: "Produtos em ruptura" },
  { icone: Clock3, rotulo: "Validades a 60 dias" },
  { icone: BrainCircuit, rotulo: "Margem abaixo de 10%" },
];

export default function Inteligencia() {
  return (
    <section id="solucoes" className="relative scroll-mt-24 overflow-hidden bg-navy-950 py-20 text-white sm:py-24 lg:py-28">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(90%_70%_at_80%_10%,#123A5E_0%,transparent_60%)]" />
      <div className="pointer-events-none absolute -left-20 bottom-0 h-72 w-72 rounded-full bg-mint-500/15 blur-[110px]" />

      <div className="relative mx-auto grid w-full max-w-7xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:gap-16 lg:px-8">
        <div>
          <Revelar>
            <span className="inline-flex items-center gap-2 rounded-full border border-mint-300/25 bg-mint-500/10 px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-mint-100">
              <Sparkles className="h-3.5 w-3.5" /> Inteligência farmacêutica
            </span>
          </Revelar>
          <Revelar atraso={80}>
            <h2 className="mt-5 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
              LUGAFARMA IA lê a sua operação real
            </h2>
          </Revelar>
          <Revelar atraso={140}>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-sky-100/65">
              Um motor de regras que analisa lotes, stock, vendas e despesas registados pela própria
              farmácia e devolve alertas accionáveis — sem inventar números e sem enviar dados para fora.
            </p>
          </Revelar>

          <ul className="mt-8 grid gap-2.5 sm:grid-cols-2">
            {CAPACIDADES.map((capacidade, indice) => {
              const disponivel = capacidade.estado === "Disponível";
              return (
                <Revelar como="li" key={capacidade.texto} atraso={180 + indice * 50}>
                  <div className="flex h-full items-start gap-2.5 rounded-xl border border-white/10 bg-white/[0.04] p-3">
                    {disponivel ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-mint-300" />
                    ) : (
                      <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-sky-300/70" />
                    )}
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium leading-snug text-white/90">{capacidade.texto}</p>
                      <p
                        className={
                          "mt-0.5 text-[10px] uppercase tracking-[0.14em] " +
                          (disponivel ? "text-mint-300/70" : "text-sky-200/40")
                        }
                      >
                        {capacidade.estado}
                      </p>
                    </div>
                  </div>
                </Revelar>
              );
            })}
          </ul>
        </div>

        <Revelar atraso={200}>
          <div className="relative rounded-[26px] border border-white/12 bg-gradient-to-br from-white/[0.08] to-white/[0.02] p-5 shadow-[0_40px_100px_-40px_rgba(0,0,0,.9)] backdrop-blur-xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-mint-500">
                  <Sparkles className="h-4 w-4 text-white" />
                </span>
                <div>
                  <p className="font-display text-sm font-semibold">LUGAFARMA IA</p>
                  <p className="text-[10px] text-sky-100/45">Insights calculados sobre dados reais</p>
                </div>
              </div>
              <span className="rounded-full border border-mint-300/25 bg-mint-500/10 px-2 py-0.5 text-[9px] font-medium uppercase tracking-[0.16em] text-mint-200">
                Activo
              </span>
            </div>

            <div className="mt-5 space-y-2.5">
              {SINAIS.map(({ icone: Icone, rotulo }) => (
                <div
                  key={rotulo}
                  className="flex items-center gap-3 rounded-xl border border-white/8 bg-navy-900/60 p-3 transition-colors hover:border-white/20"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5">
                    <Icone className="h-4 w-4 text-sky-300" />
                  </span>
                  <p className="text-[12px] font-medium text-white/85">{rotulo}</p>
                  <span className="ml-auto h-1.5 w-14 rounded-full bg-white/8" />
                </div>
              ))}
            </div>

            <p className="mt-4 rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2 text-[10px] leading-relaxed text-sky-100/45">
              Ilustração de interface. Os alertas reais são gerados a partir dos lotes, vendas e despesas
              registados pela sua farmácia — nunca a partir de dados de demonstração.
            </p>
          </div>
        </Revelar>
      </div>
    </section>
  );
}
