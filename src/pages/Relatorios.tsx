import { useCallback, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ErroApi, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dataAO, ETIQUETAS_METODO, hojeAo, kz } from "../lib/format";
import CabecalhoImpressao from "../components/CabecalhoImpressao";
import {
  Alerta, Botao, Campo, Carregando, Cartao, Kpi, Pagina, Selo, Tabela, Td, Th, Vazio,
} from "../components/ui";

interface RelatorioVendas {
  periodo: { desde: string; ate: string };
  resumo: { vendas: number; total_centavos: number; descontos_centavos: number; ticket_medio_centavos: number; anuladas: number };
  por_dia: { dia: string; vendas: number; total: number }[];
  por_metodo: { metodo: string; total: number }[];
  por_utilizador: { utilizador: string | null; vendas: number; total: number }[];
}

interface RelatorioStock {
  total_produtos: number;
  em_alerta: number;
  por_categoria: { categoria: string; produtos: number; valor: number }[];
}

export default function Relatorios() {
  const { sessao } = useAuth();
  const [aba, setAba] = useState<"vendas" | "stock">("vendas");
  const [desde, setDesde] = useState(() => {
    const data = new Date(Date.now() - 29 * 86400000);
    return data.toISOString().slice(0, 10);
  });
  const [ate, setAte] = useState(hojeAo);
  const [vendas, setVendas] = useState<RelatorioVendas | null>(null);
  const [stock, setStock] = useState<RelatorioStock | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      if (aba === "vendas") {
        const resposta = await pedir<RelatorioVendas>(`/relatorios/vendas?desde=${desde}&ate=${ate}`);
        setVendas(resposta);
      } else {
        const resposta = await pedir<RelatorioStock>("/relatorios/stock");
        setStock(resposta);
      }
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar o relatório.");
    } finally {
      setCarregando(false);
    }
  }, [aba, desde, ate]);

  useEffect(() => { void carregar(); }, [carregar, sessao?.filial_id]);

  const serie = (vendas?.por_dia ?? []).map((linha) => ({
    ...linha,
    etiqueta: linha.dia.slice(5).split("-").reverse().join("/"),
  }));

  return (
    <Pagina
      titulo="Relatórios"
      descricao="Análise de vendas e de inventário da filial activa, com base nos registos reais da base de dados."
      accoes={(
        <div className="flex rounded-md bg-surface-3 p-1 text-xs font-medium">
          {(["vendas", "stock"] as const).map((opcao) => (
            <button
              key={opcao}
              type="button"
              onClick={() => setAba(opcao)}
              className={`rounded px-3 py-1.5 capitalize transition ${aba === opcao ? "bg-surface text-content shadow-sm" : "text-muted"}`}
            >
              {opcao === "vendas" ? "Vendas" : "Inventário"}
            </button>
          ))}
        </div>
      )}
    >
      <CabecalhoImpressao titulo="Relatório de operação" />
      {erro && <Alerta>{erro}</Alerta>}

      {aba === "vendas" && (
        <>
          <Cartao titulo="Período" descricao="Seleccione o intervalo a analisar">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-40"><Campo etiqueta="Desde" type="date" value={desde} onChange={(evento) => setDesde(evento.target.value)} /></div>
              <div className="w-40"><Campo etiqueta="Até" type="date" value={ate} onChange={(evento) => setAte(evento.target.value)} /></div>
              <Botao variante="secundario" carregando={carregando} onClick={() => void carregar()}>Actualizar</Botao>
            </div>
          </Cartao>

          {carregando && !vendas ? (
            <Cartao><Carregando /></Cartao>
          ) : vendas ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Kpi etiqueta="Total facturado" valor={kz(vendas.resumo.total_centavos)} detalhe={`${vendas.resumo.vendas} venda(s)`} />
                <Kpi etiqueta="Ticket médio" valor={kz(vendas.resumo.ticket_medio_centavos)} detalhe="Por venda concluída" tom="mint" />
                <Kpi etiqueta="Descontos concedidos" valor={kz(vendas.resumo.descontos_centavos)} detalhe="Autorizados no POS" tom="amber" />
                <Kpi etiqueta="Vendas anuladas" valor={String(vendas.resumo.anuladas)} detalhe="Com reposição de stock" tom="sky" />
              </div>

              <Cartao titulo="Evolução diária" descricao={`${dataAO(vendas.periodo.desde)} a ${dataAO(vendas.periodo.ate)}`}>
                {serie.length === 0 ? (
                  <Vazio titulo="Sem vendas no período" descricao="Ajuste o intervalo ou registe vendas no POS." />
                ) : (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={serie} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E7EDF3" vertical={false} />
                        <XAxis dataKey="etiqueta" tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} tickFormatter={(valor) => `${Math.round(Number(valor) / 100)}`} />
                        <Tooltip formatter={(valor: number) => kz(valor)} contentStyle={{ borderRadius: 8, border: "1px solid #E2E8F0", fontSize: 12 }} />
                        <Bar dataKey="total" fill="#2F6B1F" radius={[4, 4, 0, 0]} name="Total" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Cartao>

              <div className="grid gap-4 lg:grid-cols-2">
                <Cartao titulo="Por método de pagamento">
                  {vendas.por_metodo.length === 0 ? (
                    <Vazio titulo="Sem recebimentos" />
                  ) : (
                    <ul className="divide-y divide-line/70">
                      {vendas.por_metodo.map((linha) => (
                        <li key={linha.metodo} className="flex items-center justify-between py-2.5 text-sm">
                          <span className="text-muted">{ETIQUETAS_METODO[linha.metodo] ?? linha.metodo}</span>
                          <span className="font-semibold text-content">{kz(linha.total)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Cartao>

                <Cartao titulo="Por operador">
                  {vendas.por_utilizador.length === 0 ? (
                    <Vazio titulo="Sem vendas por operador" />
                  ) : (
                    <Tabela cabecalho={(
                      <tr>
                        <Th>Operador</Th>
                        <Th className="text-right">Vendas</Th>
                        <Th className="text-right">Total</Th>
                      </tr>
                    )}>
                      {vendas.por_utilizador.map((linha, indice) => (
                        <tr key={`${linha.utilizador}-${indice}`}>
                          <Td>{linha.utilizador ?? "—"}</Td>
                          <Td className="text-right">{linha.vendas}</Td>
                          <Td className="text-right font-medium text-content">{kz(linha.total)}</Td>
                        </tr>
                      ))}
                    </Tabela>
                  )}
                </Cartao>
              </div>
            </>
          ) : null}
        </>
      )}

      {aba === "stock" && (
        carregando && !stock ? (
          <Cartao><Carregando /></Cartao>
        ) : stock ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Kpi etiqueta="Produtos em catálogo" valor={String(stock.total_produtos)} detalhe="Activos na filial" />
              <Kpi etiqueta="Produtos em alerta" valor={String(stock.em_alerta)} detalhe="Sem stock ou abaixo do mínimo" tom="amber" />
            </div>
            <Cartao titulo="Valor de inventário por categoria" descricao="Calculado ao preço de compra dos lotes em stock">
              {stock.por_categoria.length === 0 ? (
                <Vazio titulo="Sem stock registado" descricao="Receba compras para dar entrada de lotes." />
              ) : (
                <Tabela cabecalho={(
                  <tr>
                    <Th>Categoria</Th>
                    <Th className="text-right">Produtos</Th>
                    <Th className="text-right">Valor</Th>
                    <Th>Representatividade</Th>
                  </tr>
                )}>
                  {stock.por_categoria.map((linha) => {
                    const totalCategoria = stock.por_categoria.reduce((soma, item) => soma + item.valor, 0) || 1;
                    const percentagem = Math.round((linha.valor / totalCategoria) * 100);
                    return (
                      <tr key={linha.categoria}>
                        <Td>{linha.categoria}</Td>
                        <Td className="text-right">{linha.produtos}</Td>
                        <Td className="text-right font-medium text-content">{kz(linha.valor)}</Td>
                        <Td>
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-surface-3">
                              <div className="h-full rounded-full bg-app0" style={{ width: `${percentagem}%` }} />
                            </div>
                            <Selo>{percentagem}%</Selo>
                          </div>
                        </Td>
                      </tr>
                    );
                  })}
                </Tabela>
              )}
            </Cartao>
          </>
        ) : null
      )}
    </Pagina>
  );
}
