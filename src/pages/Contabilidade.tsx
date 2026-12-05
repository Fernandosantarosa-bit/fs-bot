import { useCallback, useEffect, useState } from "react";
import { BookOpen } from "lucide-react";
import { pedir } from "../lib/api";
import { kz } from "../lib/format";
import { Cartao, Kpi, Pagina, Skeleton, SkeletonTabela, Tabela, Td, Th, Vazio } from "../components/ui";

interface Resumo {
  periodo: { desde: string; ate: string };
  vendas: { documentos: number; total_centavos: number; descontos_centavos: number };
  custo_mercadorias_centavos: number;
  margem_bruta_centavos: number;
  despesas: { total_centavos: number; registos: number };
  resultado_liquido_centavos: number;
  por_mes: { mes: string; facturado: number; custo: number }[];
  despesas_por_categoria: { categoria: string; total: number }[];
}

const haDias = (dias: number) => new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);

export default function Contabilidade() {
  const [desde, setDesde] = useState(haDias(90));
  const [ate, setAte] = useState(new Date().toISOString().slice(0, 10));
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [carregando, setCarregando] = useState(true);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      setResumo(await pedir<Resumo>(`/contabilidade/resumo?desde=${desde}&ate=${ate}`));
    } catch {
      setResumo(null);
    } finally {
      setCarregando(false);
    }
  }, [desde, ate]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const maximoCategoria = Math.max(...(resumo?.despesas_por_categoria.map((c) => Number(c.total)) ?? [1]), 1);

  return (
    <Pagina
      titulo="Contabilidade"
      descricao="Resultado do período calculado a partir de vendas, custo das mercadorias e despesas registadas."
      accoes={
        <div className="flex items-end gap-2">
          <input
            type="date"
            value={desde}
            onChange={(evento) => setDesde(evento.target.value)}
            aria-label="Data inicial"
            className="rounded-md border border-line bg-surface-2 px-3 py-2 text-sm text-content focus:border-sky-400 focus:outline-none"
          />
          <input
            type="date"
            value={ate}
            onChange={(evento) => setAte(evento.target.value)}
            aria-label="Data final"
            className="rounded-md border border-line bg-surface-2 px-3 py-2 text-sm text-content focus:border-sky-400 focus:outline-none"
          />
        </div>
      }
    >
      {carregando ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, indice) => (
            <div key={indice} className="rounded-xl border border-line bg-surface p-4">
              <Skeleton className="w-1/3" />
              <Skeleton className="mt-3 h-5 w-2/3" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Kpi etiqueta="Facturação" valor={kz(resumo?.vendas.total_centavos ?? 0)} detalhe={`${resumo?.vendas.documentos ?? 0} venda(s)`} tom="navy" icone={<BookOpen className="h-4 w-4" />} />
          <Kpi etiqueta="Custo das mercadorias" valor={kz(resumo?.custo_mercadorias_centavos ?? 0)} detalhe="Custo de compra dos lotes vendidos" tom="amber" />
          <Kpi etiqueta="Margem bruta" valor={kz(resumo?.margem_bruta_centavos ?? 0)} detalhe="Facturação menos custo" tom="sky" />
          <Kpi etiqueta="Resultado líquido" valor={kz(resumo?.resultado_liquido_centavos ?? 0)} detalhe={`Após ${kz(resumo?.despesas.total_centavos ?? 0)} de despesas`} tom={(resumo?.resultado_liquido_centavos ?? 0) >= 0 ? "mint" : "amber"} />
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        <Cartao titulo="Evolução mensal" descricao="Facturação e custo por mês no período." className="overflow-hidden">
          {carregando ? (
            <SkeletonTabela linhas={4} colunas={3} />
          ) : (resumo?.por_mes.length ?? 0) === 0 ? (
            <Vazio titulo="Ainda não existem registos" descricao="Sem vendas ou despesas no período selecionado." />
          ) : (
            <Tabela
              cabecalho={
                <tr>
                  <Th>Mês</Th>
                  <Th className="text-right">Facturado</Th>
                  <Th className="text-right">Custo</Th>
                  <Th className="text-right">Margem</Th>
                </tr>
              }
            >
              {resumo?.por_mes.map((linha) => (
                <tr key={linha.mes}>
                  <Td className="text-[13px]">{linha.mes}</Td>
                  <Td className="text-right">{kz(Number(linha.facturado))}</Td>
                  <Td className="text-right text-muted">{kz(Number(linha.custo))}</Td>
                  <Td className="text-right font-medium">{kz(Number(linha.facturado) - Number(linha.custo))}</Td>
                </tr>
              ))}
            </Tabela>
          )}
        </Cartao>

        <Cartao titulo="Despesas por categoria" descricao="Peso relativo no período selecionado.">
          {(resumo?.despesas_por_categoria.length ?? 0) === 0 ? (
            <Vazio titulo="Ainda não existem registos" descricao="As despesas registadas na tesouraria aparecem aqui por categoria." />
          ) : (
            <ul className="space-y-3">
              {resumo?.despesas_por_categoria.map((categoria) => (
                <li key={categoria.categoria}>
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="text-content">{categoria.categoria}</span>
                    <span className="font-medium text-muted">{kz(Number(categoria.total))}</span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-sky-500 to-mint-500 transition-all duration-700"
                      style={{ width: `${Math.max(4, (Number(categoria.total) / maximoCategoria) * 100)}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Cartao>
      </div>
    </Pagina>
  );
}
