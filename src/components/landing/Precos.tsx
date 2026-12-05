import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, Sparkles, CalendarDays, ShieldCheck } from "lucide-react";
import Revelar from "../Revelar";
import { kz } from "../../lib/format";

type Periodicidade = "mensal" | "anual";

interface PlanoApi {
  codigo: string;
  nome: string;
  preco_centavos: number;
  preco_normal_centavos: number;
  preco_promocional_centavos: number;
  preco_anual_centavos: number;
  max_utilizadores?: number;
  max_farmacias?: number;
  campanha_activa?: number;
  elegibilidade?: string | null;
  funcionalidades?: string[] | null;
}

interface Plano {
  codigo: string;
  nome: string;
  normal: number;
  promocional: number;
  anual: number;
  poupancaMensal: number;
  limite: string;
  recomendado?: boolean;
  funcionalidades: string[];
  elegibilidade?: string | null;
  campanhaActiva: boolean;
}

const OFICIAIS: Record<string, Omit<Plano, "funcionalidades"> & { funcionalidades: string[] }> = {
  ESSENCIAL: {
    codigo: "ESSENCIAL",
    nome: "Essencial",
    normal: 1250000,
    promocional: 990000,
    anual: 9900000,
    poupancaMensal: 260000,
    limite: "1 farmácia · 2 utilizadores",
    recomendado: false,
    funcionalidades: ["Gestão de stock por lote e validade", "Registo de vendas e POS", "Controlo de clientes", "Relatórios básicos", "Suporte por e-mail"],
    campanhaActiva: true,
  },
  PROFISSIONAL: {
    codigo: "PROFISSIONAL",
    nome: "Profissional",
    normal: 2500000,
    promocional: 1990000,
    anual: 19900000,
    poupancaMensal: 510000,
    limite: "1 farmácia · 5 utilizadores",
    recomendado: true,
    funcionalidades: ["Tudo do plano Essencial", "Gestão multi-filial", "Relatórios avançados e indicadores", "Gestão de compras e fornecedores", "Permissões por utilizador", "Suporte prioritário"],
    campanhaActiva: true,
  },
  EMPRESARIAL: {
    codigo: "EMPRESARIAL",
    nome: "Empresarial",
    normal: 4500000,
    promocional: 3490000,
    anual: 34900000,
    poupancaMensal: 1010000,
    limite: "Até 15 utilizadores · multi-farmácia",
    recomendado: false,
    funcionalidades: ["Tudo do plano Profissional", "Gestão multi-farmácia", "Controlo de acesso avançado", "Relatórios consolidados", "Acompanhamento dedicado"],
    campanhaActiva: true,
  },
};

function adaptar(p: PlanoApi): Plano {
  const base = OFICIAIS[p.codigo] ?? OFICIAIS.ESSENCIAL;
  const normal = p.preco_normal_centavos && p.preco_normal_centavos > 0 ? p.preco_normal_centavos : base.normal;
  const promocional = p.preco_promocional_centavos && p.preco_promocional_centavos > 0 ? p.preco_promocional_centavos : (p.preco_centavos || base.promocional);
  const anual = p.preco_anual_centavos && p.preco_anual_centavos > 0 ? p.preco_anual_centavos : base.anual;
  const limite = p.max_utilizadores
    ? `${p.max_farmacias ?? 1} farmácia · ${p.max_utilizadores} utilizadores`
    : base.limite;
  return {
    codigo: p.codigo,
    nome: p.nome || base.nome,
    normal,
    promocional,
    anual,
    poupancaMensal: Math.max(0, normal - promocional),
    limite,
    recomendado: base.recomendado,
    funcionalidades: (p.funcionalidades && p.funcionalidades.length) ? p.funcionalidades : base.funcionalidades,
    elegibilidade: p.elegibilidade ?? base.elegibilidade ?? null,
    campanhaActiva: Number(p.campanha_activa ?? 1) === 1,
  };
}

export default function Precos() {
  const [periodicidade, setPeriodicidade] = useState<Periodicidade>("mensal");
  const [planos, setPlanos] = useState<Plano[]>(Object.values(OFICIAIS));

  useEffect(() => {
    let cancelado = false;
    fetch("/api/planos")
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelado || !json?.dados?.length) return;
        const adaptados = (json.dados as PlanoApi[]).map(adaptar);
        if (adaptados.length) setPlanos(adaptados);
      })
      .catch(() => { /* mantém valores oficiais */ });
    return () => { cancelado = true; };
  }, []);

  return (
    <section id="precos" className="scroll-mt-24 bg-surface py-20 sm:py-24 lg:py-28">
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <Revelar>
            <span className="inline-flex rounded-full border border-line bg-app px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">
              Planos e preços
            </span>
          </Revelar>
          <Revelar atraso={80}>
            <h2 className="mt-5 font-display text-3xl font-semibold tracking-tight text-content sm:text-4xl">
              ESCOLHA O PLANO IDEAL PARA A SUA FARMÁCIA
            </h2>
          </Revelar>
          <Revelar atraso={160}>
            <p className="mt-4 text-base leading-relaxed text-muted">
              Tecnologia inteligente, controlo total e gestão farmacêutica simplificada. Escolha a solução ideal para o crescimento da sua farmácia.
            </p>
          </Revelar>

          <Revelar atraso={220}>
            <div className="mt-6 inline-flex flex-col items-center gap-1 rounded-2xl border border-mint-300/40 bg-mint-50 px-5 py-3 text-sm text-mint-700 dark:bg-mint-500/10 dark:text-mint-300">
              <span className="flex items-center gap-2 font-semibold">
                <Sparkles className="h-4 w-4" />
                LUGAFARMA — PREÇOS ESPECIAIS DE LANÇAMENTO
              </span>
              <span className="text-xs text-muted">
                Preços promocionais nos primeiros 3 meses de adesão. Novas adesões durante a campanha. Após o período promocional, o cliente é informado do preço normal antes da renovação.
              </span>
            </div>
          </Revelar>

          <Revelar atraso={280}>
            <div className="mt-8 inline-flex items-center gap-2 rounded-full border border-line bg-app p-1">
              <button
                type="button"
                onClick={() => setPeriodicidade("mensal")}
                className={`rounded-full px-4 py-2 text-sm font-medium transition ${periodicidade === "mensal" ? "bg-gradient-to-r from-sky-600 to-mint-500 text-white shadow" : "text-content/80 hover:text-content"}`}
              >
                Mensal
              </button>
              <button
                type="button"
                onClick={() => setPeriodicidade("anual")}
                className={`rounded-full px-4 py-2 text-sm font-medium transition ${periodicidade === "anual" ? "bg-gradient-to-r from-sky-600 to-mint-500 text-white shadow" : "text-content/80 hover:text-content"}`}
              >
                Anual
              </button>
            </div>
            {periodicidade === "anual" && (
              <p className="mt-2 text-xs text-muted">
                Preços anuais promocionais, equivalentes a 10 mensalidades promocionais. Poupança face a 12 mensalidades promocionais.
              </p>
            )}
          </Revelar>
        </div>

        <div className="mt-12 grid gap-5 lg:grid-cols-3">
          {planos.map((plano, i) => {
            const preco = periodicidade === "anual" ? plano.anual : (plano.campanhaActiva ? plano.promocional : plano.normal);
            const poupancaAnual = periodicidade === "anual"
              ? plano.promocional * 12 - plano.anual
              : null;
            return (
              <Revelar key={plano.codigo} atraso={i * 90}>
                <div
                  className={`relative flex h-full flex-col rounded-2xl border bg-app p-6 shadow-card transition-all duration-300 hover:-translate-y-1 motion-reduce:hover:translate-y-0 ${
                    plano.recomendado ? "border-mint-500/60 ring-2 ring-mint-500/30" : "border-line/80"
                  }`}
                >
                  {plano.recomendado && (
                    <span className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-r from-sky-600 to-mint-500 px-4 py-1 text-[11px] font-semibold uppercase tracking-wider text-white shadow">
                      MAIS RECOMENDADO
                    </span>
                  )}
                  <h3 className="font-display text-xl font-semibold text-content">{plano.nome}</h3>
                  <p className="mt-1 text-xs text-muted">{plano.limite}</p>

                  <div className="mt-5">
                    <p className="text-sm text-muted line-through">{kz(plano.normal)}{periodicidade === "mensal" ? "/mês" : ""}</p>
                    <p className="mt-1 font-display text-3xl font-bold text-content">
                      {kz(preco)}
                      <span className="ml-1 text-sm font-medium text-muted">
                        {periodicidade === "anual" ? "/ano" : "/mês"}
                      </span>
                    </p>
                    {periodicidade === "mensal" && (
                      <p className="mt-1 text-xs font-medium text-mint-600 dark:text-mint-400">
                        Poupança mensal: {kz(plano.poupancaMensal)}
                      </p>
                    )}
                    {periodicidade === "anual" && poupancaAnual !== null && (
                      <p className="mt-1 text-xs font-medium text-mint-600 dark:text-mint-400">
                        Poupança face a 12 mensalidades: {kz(poupancaAnual)}
                      </p>
                    )}
                  </div>

                  <ul className="mt-6 space-y-2.5 flex-1">
                    {plano.funcionalidades.map((f) => (
                      <li key={f} className="flex items-start gap-2 text-sm text-content/90">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-mint-500" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-6 flex flex-col gap-2">
                    <Link
                      to="/entrar?registo=1"
                      className={`inline-flex items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold transition-all duration-300 hover:-translate-y-0.5 ${
                        plano.recomendado
                          ? "bg-gradient-to-r from-sky-600 to-mint-500 text-white shadow-[0_14px_36px_-10px_rgba(34,169,111,.6)]"
                          : "border border-line bg-surface text-content hover:border-mint-300/70"
                      }`}
                    >
                      Adquirir plano <ArrowRight className="h-4 w-4" />
                    </Link>
                  </div>
                </div>
              </Revelar>
            );
          })}
        </div>

        <Revelar atraso={200}>
          <div className="mt-12 rounded-2xl border border-line/80 bg-app p-6 sm:p-8">
            <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-mint-600 dark:text-mint-400">
                  <CalendarDays className="h-4 w-4" /> Período experimental
                </p>
                <h3 className="mt-2 font-display text-2xl font-semibold text-content">
                  EXPERIMENTE O LUGAFARMA GRATUITAMENTE DURANTE 14 DIAS.
                </h3>
                <ul className="mt-3 space-y-1 text-sm text-muted">
                  <li>• Sem cobrança automática.</li>
                  <li>• Acesso experimental ao plano Profissional.</li>
                  <li>• Informação clara sobre a data de término.</li>
                  <li>• Opção de escolher um plano após o período experimental.</li>
                </ul>
              </div>
              <Link
                to="/entrar?registo=1"
                className="inline-flex shrink-0 items-center gap-2 rounded-full bg-gradient-to-r from-sky-600 to-mint-500 px-6 py-3.5 text-sm font-semibold text-white shadow transition-all duration-300 hover:-translate-y-0.5"
              >
                Começar teste gratuito <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
            <p className="mt-4 flex items-center gap-2 text-[11px] text-muted">
              <ShieldCheck className="h-3.5 w-3.5 text-mint-500" />
              Os pagamentos são confirmados apenas após validação real do provedor ou validação administrativa registada.
            </p>
          </div>
        </Revelar>
      </div>
    </section>
  );
}