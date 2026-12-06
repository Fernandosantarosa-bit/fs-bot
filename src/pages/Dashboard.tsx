import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle, ArrowUpRight, Boxes, CalendarClock, History, PackageCheck, PackagePlus, ReceiptText,
  ScanLine, ShoppingCart, Sparkles, TrendingUp, Wallet,
} from "lucide-react";
import { pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dataAO, dataHoraAO, kz } from "../lib/format";
import { Botao, Cartao, Kpi, Pagina, Selo, Skeleton, Vazio } from "../components/ui";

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

function useContagem(valor: number, duracao = 700) {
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

function Grafico({ serie }: { serie: Painel["serie_14d"] }) {
  const maximo = Math.max(...serie.map((ponto) => ponto.total_centavos), 1);
  const largura = 560;
  const altura = 150;
  const passo = serie.length > 1 ? largura / (serie.length - 1) : largura;
  const pontos = serie.map((ponto, indice) => {
    const x = indice * passo;
    const y = altura - (ponto.total_centavos / maximo) * (altura - 14) - 2;
    return { x, y, ponto };
  });
  const linha = pontos.map((p, indice) => `${indice === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const area = `${linha} L${largura},${altura} L0,${altura} Z`;
  const temValores = serie.some((ponto) => ponto.total_centavos > 0);

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${largura} ${altura}`} className="h-40 w-full" role="img" aria-label="Facturação dos últimos 14 dias">
        <defs>
          <linearGradient id="gradiente-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2F6B1F" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#2F6B1F" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((fracao) => (
          <line
            key={fracao}
            x1="0"
            x2={largura}
            y1={altura * fracao}
            y2={altura * fracao}
            stroke="currentColor"
            className="text-line"
            strokeDasharray="3 5"
            strokeWidth="1"
          />
        ))}
        <path d={area} fill="url(#gradiente-area)" />
        <path d={linha} fill="none" stroke="#2F6B1F" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        {pontos.map((p) => (
          <circle key={p.ponto.dia} cx={p.x} cy={p.y} r={p.ponto.total_centavos > 0 ? 3 : 0} fill="#1B5607" />
        ))}
      </svg>
      {!temValores && (
        <p className="absolute inset-0 flex items-center justify-center text-xs text-muted">
          Ainda não existem vendas nos últimos 14 dias
        </p>
      )}
      <div className="mt-1 flex justify-between text-[10px] text-faint">
        <span>{dataAO(serie[0]?.dia)}</span>
        <span>{dataAO(serie[serie.length - 1]?.dia)}</span>
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { sessao, temPermissao } = useAuth();
  const [painel, setPainel] = useState<Painel | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      const resposta = await pedir<Painel>("/painel");
      setPainel(resposta);
      setErro(null);
    } catch {
      setErro("Não foi possível carregar o painel. Verifique a ligação ao servidor.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar();
    const intervalo = window.setInterval(() => void carregar(), 60000);
    return () => window.clearInterval(intervalo);
  }, [carregar]);

  const vendasDia = useContagem(painel?.vendas_dia.total_centavos ?? 0);
  const facturacao = useContagem(painel?.facturacao_mes.total_centavos ?? 0);
  const lucro = useContagem(painel?.lucro_mes.liquido_centavos ?? 0);
  const stock = useContagem(painel?.valor_stock_centavos ?? 0);

  const alertas = useMemo(() => {
    if (!painel) return [];
    const lista: { titulo: string; detalhe: string; para: string; tom: "erro" | "aviso" | "info" }[] = [];
    if (painel.validades.expirados > 0) {
      lista.push({
        titulo: `${painel.validades.expirados} lote(s) expirado(s)`,
        detalhe: "Regularize as quebras destes lotes.",
        para: "/app/lotes",
        tom: "erro",
      });
    }
    if (painel.validades.a_expirar > 0) {
      lista.push({
        titulo: `${painel.validades.a_expirar} lote(s) a expirar em 60 dias`,
        detalhe: "Dispensar primeiro (FEFO) para evitar perdas.",
        para: "/app/lotes",
        tom: "aviso",
      });
    }
    if (painel.produtos.stock_baixo > 0) {
      lista.push({
        titulo: `${painel.produtos.stock_baixo} produto(s) em stock mínimo`,
        detalhe: "Considere repor junto do fornecedor.",
        para: "/app/stock",
        tom: "aviso",
      });
    }
    if (painel.despesas_mes.total_centavos > 0 && painel.facturacao_mes.total_centavos > 0) {
      const peso = (painel.despesas_mes.total_centavos / painel.facturacao_mes.total_centavos) * 100;
      if (peso > 40) {
        lista.push({
          titulo: `Despesas em ${peso.toFixed(0)}% da facturação`,
          detalhe: "Reveja as categorias com maior peso na tesouraria.",
          para: "/app/tesouraria",
          tom: "info",
        });
      }
    }
    return lista;
  }, [painel]);

  const nomeCurto = sessao?.utilizador.nome.split(" ")[0] ?? "";

  return (
    <Pagina
      titulo={`Bom trabalho, ${nomeCurto}`}
      descricao={`Visão operacional de ${dataAO(painel?.data)} · todos os indicadores são calculados a partir de registos reais.`}
      accoes={
        <>
          <Link to="/app/pos">
            <Botao icone={<ReceiptText className="h-4 w-4" />}>Nova venda</Botao>
          </Link>
          <Link to="/app/tesouraria">
            <Botao variante="secundario" icone={<Wallet className="h-4 w-4" />}>Registar despesa</Botao>
          </Link>
        </>
      }
    >
      {erro && (
        <div className="rounded-lg border border-alert-500/25 bg-alert-50 px-4 py-3 text-sm text-alert-600 dark:bg-alert-500/10">
          {erro}
        </div>
      )}

      <Cartao titulo="Operações rápidas" descricao="Atalhos para as tarefas do dia">
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
          {[
            { para: "/app/compras", etiqueta: "Entrada de stock", icone: PackagePlus, permissao: "compras:receber" },
            { para: "/app/pos", etiqueta: "Venda rápida", icone: ScanLine, permissao: "pos:escrever" },
            { para: "/app/stock", etiqueta: "Consultar stock", icone: Boxes, permissao: "stock:ler" },
            { para: "/app/compras", etiqueta: "Histórico de entradas", icone: History, permissao: "compras:ler" },
            { para: "/app/vendas", etiqueta: "Histórico de vendas", icone: ShoppingCart, permissao: "vendas:ler" },
          ]
            .filter((atalho) => temPermissao(atalho.permissao))
            .map((atalho) => (
              <Link
                key={atalho.etiqueta}
                to={atalho.para}
                className="group flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-sm font-medium text-content transition hover:border-mint-500/60 hover:bg-surface"
              >
                <atalho.icone className="h-4 w-4 text-mint-600" />
                <span className="truncate">{atalho.etiqueta}</span>
              </Link>
            ))}
        </div>
      </Cartao>

      {carregando ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, indice) => (
            <div key={indice} className="rounded-xl border border-line bg-surface p-4">
              <Skeleton className="w-1/3" />
              <Skeleton className="mt-3 h-6 w-2/3" />
              <Skeleton className="mt-2 w-1/2" />
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi
              etiqueta="Vendas do dia"
              valor={kz(vendasDia)}
              detalhe={`${painel?.vendas_dia.documentos ?? 0} documento(s) hoje`}
              icone={<ReceiptText className="h-4 w-4" />}
              tom="navy"
            />
            <Kpi
              etiqueta="Facturação mensal"
              valor={kz(facturacao)}
              detalhe={`${painel?.facturacao_mes.documentos ?? 0} venda(s) no mês`}
              icone={<TrendingUp className="h-4 w-4" />}
              tom="sky"
            />
            <Kpi
              etiqueta="Lucro líquido do mês"
              valor={kz(lucro)}
              detalhe={`Margem bruta ${kz(painel?.lucro_mes.margem_bruta_centavos ?? 0)}`}
              icone={<ArrowUpRight className="h-4 w-4" />}
              tom={(painel?.lucro_mes.liquido_centavos ?? 0) >= 0 ? "mint" : "amber"}
            />
            <Kpi
              etiqueta="Valor do stock"
              valor={kz(stock)}
              detalhe="Lotes válidos a preço de compra"
              icone={<Boxes className="h-4 w-4" />}
              tom="navy"
            />
          </div>

          <div className="grid gap-3 lg:grid-cols-3">
            <Cartao
              titulo="Facturação dos últimos 14 dias"
              descricao="Valores reais por dia, com base em vendas concluídas."
              className="lg:col-span-2"
              acao={<Selo tom="info">{kz(painel?.facturacao_mes.total_centavos ?? 0)} no mês</Selo>}
            >
              <Grafico serie={painel?.serie_14d ?? []} />
            </Cartao>

            <Cartao titulo="Alertas inteligentes" descricao="Gerados apenas quando existem dados que o justifiquem.">
              {alertas.length === 0 ? (
                <Vazio
                  titulo="Sem alertas activos"
                  descricao="Não existem lotes vencidos, rupturas ou despesas fora do normal."
                  icone={<PackageCheck className="h-5 w-5" />}
                />
              ) : (
                <ul className="space-y-2">
                  {alertas.map((alerta) => (
                    <li key={alerta.titulo}>
                      <Link
                        to={alerta.para}
                        className="group flex items-start gap-2.5 rounded-lg border border-line bg-surface-2/60 px-3 py-2.5 transition hover:border-sky-300 hover:bg-surface-2"
                      >
                        <AlertTriangle
                          className={
                            alerta.tom === "erro"
                              ? "mt-0.5 h-4 w-4 shrink-0 text-alert-500"
                              : alerta.tom === "aviso"
                                ? "mt-0.5 h-4 w-4 shrink-0 text-amberx-500"
                                : "mt-0.5 h-4 w-4 shrink-0 text-sky-500"
                          }
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-medium text-content">{alerta.titulo}</span>
                          <span className="block text-[11px] leading-snug text-muted">{alerta.detalhe}</span>
                        </span>
                        <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-faint transition group-hover:text-sky-500" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Cartao>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Kpi
              etiqueta="Produtos disponíveis"
              valor={String(painel?.produtos.disponiveis ?? 0)}
              detalhe={`de ${painel?.produtos.total ?? 0} produto(s) no catálogo`}
              icone={<PackageCheck className="h-4 w-4" />}
              tom="mint"
            />
            <Kpi
              etiqueta="Stock baixo"
              valor={String(painel?.produtos.stock_baixo ?? 0)}
              detalhe="Produtos no mínimo ou em ruptura"
              icone={<Boxes className="h-4 w-4" />}
              tom="amber"
            />
            <Kpi
              etiqueta="Próximos da validade"
              valor={String(painel?.validades.a_expirar ?? 0)}
              detalhe="Lotes que expiram em 60 dias"
              icone={<CalendarClock className="h-4 w-4" />}
              tom="sky"
            />
            <Kpi
              etiqueta="Produtos expirados"
              valor={String(painel?.validades.expirados ?? 0)}
              detalhe="Lotes fora da validade registados"
              icone={<AlertTriangle className="h-4 w-4" />}
              tom="amber"
            />
            <Kpi
              etiqueta="Compras realizadas"
              valor={kz(painel?.compras_mes.total_centavos ?? 0)}
              detalhe={`${painel?.compras_mes.documentos ?? 0} compra(s) no mês`}
              icone={<Boxes className="h-4 w-4" />}
              tom="navy"
            />
            <Kpi
              etiqueta="Despesas"
              valor={kz(painel?.despesas_mes.total_centavos ?? 0)}
              detalhe={`${painel?.despesas_mes.registos ?? 0} registo(s) no mês`}
              icone={<Wallet className="h-4 w-4" />}
              tom="amber"
            />
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <Cartao titulo="Produtos mais vendidos" descricao="Receita dos últimos 30 dias.">
              {(painel?.top_produtos.length ?? 0) === 0 ? (
                <Vazio titulo="Ainda não existem registos" descricao="As vendas realizadas no POS aparecem aqui automaticamente." />
              ) : (
                <ul className="space-y-2">
                  {painel?.top_produtos.map((produto, indice) => (
                    <li key={produto.nome} className="flex items-center gap-3">
                      <span className="flex h-6 w-6 items-center justify-center rounded-md bg-surface-3 text-[11px] font-semibold text-muted">
                        {indice + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-content">{produto.nome}</span>
                        <span className="block text-[11px] text-faint">{produto.quantidade} unidade(s)</span>
                      </span>
                      <span className="text-[13px] font-semibold text-content">{kz(produto.total)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Cartao>

            <Cartao titulo="Actividade recente" descricao="Registos de auditoria da empresa.">
              {(painel?.actividade.length ?? 0) === 0 ? (
                <Vazio titulo="Ainda não existem registos" descricao="Cada operação realizada fica registada nesta lista." />
              ) : (
                <ul className="space-y-2.5">
                  {painel?.actividade.map((evento, indice) => (
                    <li key={`${evento.criado_em}-${indice}`} className="flex items-start gap-2.5">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-app0" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13px] text-content">
                          <span className="font-medium capitalize">{evento.acao}</span>{" "}
                          <span className="text-muted">{evento.entidade.replace(/_/g, " ")}</span>
                        </span>
                        <span className="block text-[11px] text-faint">
                          {dataHoraAO(evento.criado_em)} · {evento.utilizador ?? "sistema"}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Cartao>
          </div>

          {!painel?.tem_dados && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-line bg-surface-2/50 px-4 py-3.5">
              <Sparkles className="h-4 w-4 text-sky-500" />
              <p className="min-w-0 flex-1 text-[13px] text-muted">
                A farmácia ainda não tem dados operacionais. Registe produtos, compras e vendas para que os
                indicadores passem a apresentar valores reais.
              </p>
              <Link to="/app/importacao" className="text-[13px] font-semibold text-sky-500 hover:underline">
                Importar dados
              </Link>
            </div>
          )}
        </>
      )}
    </Pagina>
  );
}
