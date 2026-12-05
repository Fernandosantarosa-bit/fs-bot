import { CheckCircle2, Layers, Lock, BarChart3, Package, Users, Zap } from "lucide-react";
import Revelar from "../Revelar";

const BENEFICIOS = [
  { icone: Layers, titulo: "Gestão centralizada", texto: "Todas as operações da farmácia num único sistema, com uma única fonte de verdade." },
  { icone: Package, titulo: "Melhor controlo operacional", texto: "Stock por lote e por filial, com movimentos registados e auditáveis." },
  { icone: CheckCircle2, titulo: "Acompanhamento de stock e validades", texto: "Alertas de validade próxima e bloqueio de lotes vencidos." },
  { icone: BarChart3, titulo: "Informação organizada", texto: "Relatórios e indicadores a partir dos registos reais da operação." },
  { icone: Users, titulo: "Permissões por utilizador", texto: "Perfis distintos com acessos ajustados a cada função." },
  { icone: Zap, titulo: "Relatórios para apoiar decisões", texto: "Dados consolidados para analisar vendas, stock e desempenho." },
  { icone: Lock, titulo: "Acesso seguro", texto: "Sessões autenticadas, isolamento por farmácia e registo de auditoria." },
];

export default function PorqueEscolher() {
  return (
    <section id="porque" className="scroll-mt-24 bg-surface py-20 sm:py-24 lg:py-28">
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <Revelar>
            <span className="inline-flex rounded-full border border-line bg-app px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">
              Porquê escolher
            </span>
          </Revelar>
          <Revelar atraso={80}>
            <h2 className="mt-5 font-display text-3xl font-semibold tracking-tight text-content sm:text-4xl">
              Porquê escolher o LUGAFARMA?
            </h2>
          </Revelar>
        </div>
        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {BENEFICIOS.map(({ titulo, texto, icone: Icone }, i) => (
            <Revelar como="li" key={titulo} atraso={(i % 3) * 70}>
              <div className="group flex h-full gap-3.5 rounded-2xl border border-line/80 bg-app p-5 shadow-card transition-all duration-300 hover:-translate-y-1 hover:border-mint-300/70 motion-reduce:hover:translate-y-0">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-mint-50 text-mint-600 transition-colors duration-300 group-hover:bg-mint-500 group-hover:text-white dark:bg-mint-500/10 dark:text-mint-300">
                  <Icone className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-semibold text-content">{titulo}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{texto}</p>
                </div>
              </div>
            </Revelar>
          ))}
        </ul>
      </div>
    </section>
  );
}
