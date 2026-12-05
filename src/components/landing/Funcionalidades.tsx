import {
  BarChart3, Boxes, Building2, Calculator, CalendarClock, CloudOff, FileText, Layers,
  Pill, ReceiptText, ScanLine, ShieldAlert, ShoppingCart, Sparkles, UserCog, Users, Wallet,
} from "lucide-react";
import Revelar from "../Revelar";

const FUNCIONALIDADES = [
  { titulo: "Ponto de Venda (POS)", texto: "Venda rápida com leitura de código de barras, descontos autorizados e troco.", icone: ScanLine },
  { titulo: "Facturação", texto: "Documentos numerados por série, com histórico e anulação auditada.", icone: ReceiptText },
  { titulo: "Gestão de Medicamentos", texto: "Catálogo com DCI, categoria, código de barras, preços e margem.", icone: Pill },
  { titulo: "Stock por Lotes", texto: "Existências reais por lote e por filial, sem contagens paralelas.", icone: Layers },
  { titulo: "Controlo FEFO", texto: "O primeiro lote a expirar é o primeiro a sair, automaticamente.", icone: Boxes },
  { titulo: "Gestão de Validades", texto: "Alertas de produtos a expirar e bloqueio de lotes vencidos.", icone: CalendarClock },
  { titulo: "Compras e Fornecedores", texto: "Encomendas, recepção por lote e entrada automática em stock.", icone: ShoppingCart },
  { titulo: "Clientes e Pacientes", texto: "Fichas com contactos, histórico de compras e comparticipações.", icone: Users },
  { titulo: "Receitas Médicas", texto: "Registo de prescrições com médico, data e estado de aviamento.", icone: FileText },
  { titulo: "Medicamentos Controlados", texto: "Catálogo sinalizado e controlo reforçado de acesso.", icone: ShieldAlert },
  { titulo: "Tesouraria", texto: "Abertura e fecho de caixa, entradas, saídas e resumo por método.", icone: Wallet },
  { titulo: "Contabilidade", texto: "Despesas, compras e vendas consolidados para análise financeira.", icone: Calculator },
  { titulo: "Recursos Humanos", texto: "Equipa, funções e permissões ligadas ao acesso ao sistema.", icone: UserCog },
  { titulo: "Gestão Multi-Filial", texto: "Várias farmácias e filiais com operação e stock separados.", icone: Building2 },
  { titulo: "Relatórios Inteligentes", texto: "Vendas, stock e desempenho a partir dos registos reais da operação.", icone: BarChart3 },
  { titulo: "LUGAFARMA IA", texto: "Motor de regras que analisa stock, validades e vendas da sua farmácia.", icone: Sparkles },
  { titulo: "Operação Offline", texto: "Vendas e consultas continuam sem internet e sincronizam depois.", icone: CloudOff },
];

export default function Funcionalidades() {
  return (
    <section id="funcionalidades" className="relative scroll-mt-24 bg-app py-20 sm:py-24 lg:py-28">
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-2xl text-center">
          <Revelar>
            <span className="inline-flex rounded-full border border-sky-200/70 bg-sky-50 px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-sky-500 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-300">
              Funcionalidades
            </span>
          </Revelar>
          <Revelar atraso={80}>
            <h2 className="mt-5 font-display text-3xl font-semibold tracking-tight text-content sm:text-4xl">
              Tudo o que a sua farmácia precisa, num só lugar
            </h2>
          </Revelar>
          <Revelar atraso={140}>
            <p className="mt-4 text-base leading-relaxed text-muted">
              Dezassete módulos integrados que partilham a mesma base de dados, as mesmas permissões
              e a mesma verdade sobre o stock.
            </p>
          </Revelar>
        </div>

        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FUNCIONALIDADES.map(({ titulo, texto, icone: Icone }, indice) => (
            <Revelar como="li" key={titulo} atraso={(indice % 3) * 70}>
              <article className="group relative h-full overflow-hidden rounded-2xl border border-line/80 bg-surface p-5 shadow-card transition-all duration-300 hover:-translate-y-1 hover:border-sky-300/80 hover:shadow-brilho motion-reduce:hover:translate-y-0">
                <div className="pointer-events-none absolute inset-x-0 -top-24 h-40 bg-[radial-gradient(50%_100%_at_50%_100%,rgba(47,127,196,.14),transparent)] opacity-0 transition-opacity duration-500 group-hover:opacity-100" />
                <span className="relative flex h-11 w-11 items-center justify-center rounded-xl border border-sky-100 bg-gradient-to-br from-sky-50 to-mint-50 text-sky-500 transition-colors duration-300 group-hover:from-sky-500 group-hover:to-mint-500 group-hover:text-white dark:border-sky-500/20 dark:from-sky-500/15 dark:to-mint-500/10 dark:text-sky-300">
                  <Icone className="h-5 w-5" />
                </span>
                <h3 className="relative mt-4 font-display text-[15px] font-semibold text-content">{titulo}</h3>
                <p className="relative mt-2 text-sm leading-relaxed text-muted">{texto}</p>
              </article>
            </Revelar>
          ))}
        </ul>
      </div>
    </section>
  );
}
