import { useCallback, useEffect, useState } from "react";
import { ShieldAlert } from "lucide-react";
import { pedir } from "../lib/api";
import { dataHoraAO } from "../lib/format";
import { Cartao, Pagina, Selo, SkeletonTabela, Tabela, Td, Th, Vazio } from "../components/ui";

interface ProdutoControlado {
  id: string;
  nome: string;
  dci: string | null;
  dosagem: string | null;
  categoria_controlo: string | null;
  requer_receita: number;
  stock_valido: number;
}

interface Dispensa {
  id: string;
  quantidade: number;
  criado_em: string;
  medicamento: string;
  numero_lote: string | null;
  venda_numero: string | null;
  utilizador_nome: string | null;
}

export default function Controlados() {
  const [produtos, setProdutos] = useState<ProdutoControlado[]>([]);
  const [dispensas, setDispensas] = useState<Dispensa[]>([]);
  const [carregando, setCarregando] = useState(true);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const resposta = await pedir<{ produtos: ProdutoControlado[]; dispensas: Dispensa[] }>("/controlados");
      setProdutos(resposta.produtos);
      setDispensas(resposta.dispensas);
    } catch {
      setProdutos([]);
      setDispensas([]);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  return (
    <Pagina
      titulo="Medicamentos Controlados"
      descricao="Produtos sujeitos a receita especial, stock disponível e histórico de dispensas registadas."
    >
      <div className="flex items-start gap-2 rounded-lg border border-line bg-surface-2/60 px-3.5 py-2.5 text-xs text-muted">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amberx-500" />
        <p>
          O registo de controlados segue as boas práticas farmacêuticas e fica integralmente auditado. Marque o
          produto como controlado no catálogo para que passe a ser acompanhado neste módulo.
        </p>
      </div>

      <Cartao titulo="Produtos controlados" descricao="Stock válido por filial activa." className="overflow-hidden">
        {carregando ? (
          <SkeletonTabela linhas={5} colunas={4} />
        ) : produtos.length === 0 ? (
          <Vazio
            titulo="Ainda não existem registos"
            descricao="Nenhum produto está classificado como controlado. Active essa opção no catálogo de medicamentos."
          />
        ) : (
          <Tabela
            cabecalho={
              <tr>
                <Th>Produto</Th>
                <Th>Categoria</Th>
                <Th>Receita</Th>
                <Th className="text-right">Stock válido</Th>
              </tr>
            }
          >
            {produtos.map((produto) => (
              <tr key={produto.id} className="transition-colors hover:bg-surface-2/70">
                <Td>
                  <span className="block text-[13px] font-medium text-content">{produto.nome}</span>
                  <span className="block text-[11px] text-faint">
                    {[produto.dci, produto.dosagem].filter(Boolean).join(" · ") || "—"}
                  </span>
                </Td>
                <Td className="text-xs">{produto.categoria_controlo ?? "—"}</Td>
                <Td>
                  {produto.requer_receita ? <Selo tom="aviso">Obrigatória</Selo> : <Selo tom="neutro">Não exige</Selo>}
                </Td>
                <Td className="text-right font-medium">{Number(produto.stock_valido ?? 0)}</Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      <Cartao titulo="Dispensas recentes" descricao="Movimentos de saída de produtos controlados." className="overflow-hidden">
        {carregando ? (
          <SkeletonTabela linhas={5} colunas={4} />
        ) : dispensas.length === 0 ? (
          <Vazio titulo="Ainda não existem registos" descricao="As dispensas aparecem aqui após vendas que incluam produtos controlados." />
        ) : (
          <Tabela
            cabecalho={
              <tr>
                <Th>Data</Th>
                <Th>Produto</Th>
                <Th>Lote</Th>
                <Th>Documento</Th>
                <Th className="text-right">Quantidade</Th>
              </tr>
            }
          >
            {dispensas.map((dispensa) => (
              <tr key={dispensa.id} className="transition-colors hover:bg-surface-2/70">
                <Td className="whitespace-nowrap text-xs text-muted">{dataHoraAO(dispensa.criado_em)}</Td>
                <Td className="text-[13px]">{dispensa.medicamento}</Td>
                <Td className="font-mono text-[11px] text-muted">{dispensa.numero_lote ?? "—"}</Td>
                <Td className="font-mono text-[11px] text-muted">{dispensa.venda_numero ?? "—"}</Td>
                <Td className="text-right font-medium">{Math.abs(Number(dispensa.quantidade))}</Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>
    </Pagina>
  );
}
