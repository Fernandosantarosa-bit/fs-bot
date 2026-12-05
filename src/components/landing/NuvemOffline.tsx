import { Cloud, CloudOff, MonitorSmartphone, RefreshCw } from "lucide-react";
import Revelar from "../Revelar";

const PILARES = [
  { icone: Cloud, titulo: "Na nuvem", texto: "API central com base de dados relacional, acessível de qualquer dispositivo autorizado." },
  { icone: CloudOff, titulo: "Sem internet", texto: "Consulta de catálogo, clientes e indicadores em cache local para não parar o atendimento." },
  { icone: RefreshCw, titulo: "Sincronização segura", texto: "As operações feitas offline são enviadas com identificador único, sem duplicar vendas." },
  { icone: MonitorSmartphone, titulo: "Várias filiais", texto: "Cada filial com o seu stock e caixa, ligada à mesma empresa e às mesmas permissões." },
];

export default function NuvemOffline() {
  return (
    <section className="bg-surface py-20 sm:py-24 lg:py-28">
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-center lg:gap-16">
          <div>
            <Revelar>
              <span className="inline-flex items-center gap-2 rounded-full border border-sky-200/80 bg-sky-50 px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-sky-500 dark:border-sky-500/25 dark:bg-sky-500/10 dark:text-sky-300">
                <Cloud className="h-3.5 w-3.5" /> Cloud + Offline
              </span>
            </Revelar>
            <Revelar atraso={80}>
              <h2 className="mt-5 font-display text-3xl font-semibold tracking-tight text-content sm:text-4xl">
                A farmácia não pára quando a internet falha
              </h2>
            </Revelar>
            <Revelar atraso={140}>
              <p className="mt-4 text-base leading-relaxed text-muted">
                O LUGAFARMA foi concebido para funcionar em rede instável: os dados vivem no servidor e
                a aplicação mantém uma cópia local do que precisa para continuar a atender.
              </p>
            </Revelar>
            <Revelar atraso={200}>
              <div className="mt-6 flex items-start gap-3 rounded-2xl border border-line/80 bg-app p-4">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-mint-50 text-mint-600 dark:bg-mint-500/10 dark:text-mint-300">
                  <RefreshCw className="h-4 w-4" />
                </span>
                <p className="text-xs leading-relaxed text-muted">
                  A operação offline cobre consulta e venda no ponto de venda. Outras operações exigem
                  ligação ao servidor, para que o stock e a facturação nunca fiquem divergentes.
                </p>
              </div>
            </Revelar>
          </div>

          <ul className="grid gap-3 sm:grid-cols-2">
            {PILARES.map(({ icone: Icone, titulo, texto }, indice) => (
              <Revelar como="li" key={titulo} atraso={indice * 90}>
                <div className="group h-full rounded-2xl border border-line/80 bg-app p-5 transition-all duration-300 hover:-translate-y-1 hover:border-sky-300/70 hover:bg-surface motion-reduce:hover:translate-y-0">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500/12 to-mint-500/12 text-sky-500 transition-transform duration-300 group-hover:scale-105 dark:text-sky-300">
                    <Icone className="h-5 w-5" />
                  </span>
                  <h3 className="mt-3.5 font-display text-sm font-semibold text-content">{titulo}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{texto}</p>
                </div>
              </Revelar>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
