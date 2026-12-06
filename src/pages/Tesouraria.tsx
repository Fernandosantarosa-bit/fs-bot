import { useCallback, useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Wallet } from "lucide-react";
import RecursoPage from "../components/RecursoPage";
import { useAuth } from "../lib/auth";
import { pedir } from "../lib/api";
import { kz } from "../lib/format";
import { Kpi, Selo, Skeleton } from "../components/ui";

interface Resumo {
  periodo: { desde: string; dias: number };
  despesas: { total_centavos: number; registos: number };
  entradas: { total_centavos: number; registos: number };
  saldo_centavos: number;
  despesas_por_categoria: { categoria: string; total: number; registos: number }[];
  entradas_por_metodo: { metodo: string; total: number }[];
}

function ResumoTesouraria() {
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [carregando, setCarregando] = useState(true);

  const carregar = useCallback(async () => {
    try {
      setResumo(await pedir<Resumo>("/tesouraria/resumo?dias=30"));
    } catch {
      setResumo(null);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (carregando) {
    return (
      <div className="grid gap-3 sm:grid-cols-3">
        {Array.from({ length: 3 }).map((_, indice) => (
          <div key={indice} className="rounded-xl border border-line bg-surface p-4">
            <Skeleton className="w-1/3" />
            <Skeleton className="mt-3 h-5 w-2/3" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi
          etiqueta="Entradas (30 dias)"
          valor={kz(resumo?.entradas.total_centavos ?? 0)}
          detalhe={`${resumo?.entradas.registos ?? 0} venda(s) concluída(s)`}
          icone={<ArrowUpRight className="h-4 w-4" />}
          tom="mint"
        />
        <Kpi
          etiqueta="Despesas (30 dias)"
          valor={kz(resumo?.despesas.total_centavos ?? 0)}
          detalhe={`${resumo?.despesas.registos ?? 0} registo(s)`}
          icone={<ArrowDownLeft className="h-4 w-4" />}
          tom="amber"
        />
        <Kpi
          etiqueta="Saldo do período"
          valor={kz(resumo?.saldo_centavos ?? 0)}
          detalhe={resumo ? `Desde ${resumo.periodo.desde}` : "Sem dados"}
          icone={<Wallet className="h-4 w-4" />}
          tom={(resumo?.saldo_centavos ?? 0) >= 0 ? "navy" : "amber"}
        />
      </div>

      {(resumo?.despesas_por_categoria.length ?? 0) > 0 && (
        <div className="flex flex-wrap gap-2">
          {resumo?.despesas_por_categoria.slice(0, 6).map((categoria) => (
            <Selo key={categoria.categoria} tom="neutro">
              {categoria.categoria}: {kz(categoria.total)}
            </Selo>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Tesouraria() {
  const { temPermissao } = useAuth();
  return (
    <RecursoPage
      titulo="Tesouraria"
      descricao="Entradas de vendas, despesas operacionais e saldo do período, calculados a partir dos registos reais."
      endpoint="/despesas"
      singular="Despesa"
      podeEscrever={temPermissao("tesouraria:escrever")}
      nota={<ResumoTesouraria />}
      colunas={[
        { chave: "data_despesa", titulo: "Data" },
        { chave: "categoria", titulo: "Categoria" },
        { chave: "descricao", titulo: "Descrição" },
        { chave: "metodo", titulo: "Método" },
        {
          chave: "pago",
          titulo: "Estado",
          render: (item) => (
            <Selo tom={Number(item.pago) === 1 ? "sucesso" : "aviso"}>
              {Number(item.pago) === 1 ? "Pago" : "Pendente"}
            </Selo>
          ),
        },
        {
          chave: "valor_centavos",
          titulo: "Valor",
          className: "text-right",
          render: (item) => (
            <span className="font-medium text-content">{kz(Number(item.valor_centavos ?? 0))}</span>
          ),
        },
      ]}
      campos={[
        { nome: "descricao", etiqueta: "Descrição", obrigatorio: true, lugar: "Ex.: Renda do espaço" },
        { nome: "categoria", etiqueta: "Categoria", obrigatorio: true, lugar: "Ex.: Instalações" },
        { nome: "valorCentavos", etiqueta: "Valor (Kz)", tipo: "dinheiro", obrigatorio: true, lugar: "0,00" },
        { nome: "dataDespesa", etiqueta: "Data", tipo: "data", obrigatorio: true },
        { nome: "pago", etiqueta: "Despesa já paga", tipo: "checkbox" },
        { nome: "dataPagamento", etiqueta: "Data de pagamento", tipo: "data" },
        {
          nome: "metodo",
          etiqueta: "Método de pagamento",
          tipo: "select",
          opcoes: [
            { valor: "dinheiro", etiqueta: "Dinheiro" },
            { valor: "transferencia", etiqueta: "Transferência" },
            { valor: "multicaixa", etiqueta: "Multicaixa" },
            { valor: "cheque", etiqueta: "Cheque" },
          ],
        },
        { nome: "referencia", etiqueta: "Referência do documento" },
      ]}
    />
  );
}
