import { useCallback, useEffect, useState } from "react";
import { FileText, Info, Search } from "lucide-react";
import { pedir } from "../lib/api";
import { dataHoraAO, kz } from "../lib/format";
import { Cartao, Kpi, Pagina, Selo, SkeletonTabela, Tabela, Td, Th, Vazio } from "../components/ui";

interface Documento {
  id: string;
  numero: string;
  criado_em: string;
  estado: string;
  origem: string | null;
  total_centavos: number;
  desconto_centavos: number;
  filial_nome: string | null;
  utilizador_nome: string | null;
  cliente_nome: string | null;
  linhas: number;
}

interface Resposta {
  periodo: { desde: string; ate: string };
  totais: { documentos: number; total_centavos: number; descontos_centavos: number };
  estado_fiscal: { integrado: boolean; mensagem: string };
  documentos: Documento[];
}

const hoje = () => new Date().toISOString().slice(0, 10);
const haDias = (dias: number) => new Date(Date.now() - dias * 86400000).toISOString().slice(0, 10);

export default function Faturacao() {
  const [desde, setDesde] = useState(haDias(30));
  const [ate, setAte] = useState(hoje());
  const [termo, setTermo] = useState("");
  const [estado, setEstado] = useState("");
  const [dados, setDados] = useState<Resposta | null>(null);
  const [carregando, setCarregando] = useState(true);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const parametros = new URLSearchParams({ desde, ate });
      if (termo.trim()) parametros.set("q", termo.trim());
      if (estado) parametros.set("estado", estado);
      setDados(await pedir<Resposta>(`/faturacao?${parametros.toString()}`));
    } catch {
      setDados(null);
    } finally {
      setCarregando(false);
    }
  }, [desde, ate, termo, estado]);

  useEffect(() => {
    const temporizador = window.setTimeout(() => void carregar(), 260);
    return () => window.clearTimeout(temporizador);
  }, [carregar]);

  return (
    <Pagina
      titulo="Facturação"
      descricao="Documentos emitidos, totais facturados e descontos concedidos no período selecionado."
    >
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-[11px] font-semibold uppercase tracking-wide text-muted">
          Desde
          <input
            type="date"
            value={desde}
            onChange={(evento) => setDesde(evento.target.value)}
            className="mt-1 block rounded-md border border-line bg-surface-2 px-3 py-2 text-sm text-content focus:border-sky-400 focus:outline-none"
          />
        </label>
        <label className="text-[11px] font-semibold uppercase tracking-wide text-muted">
          Até
          <input
            type="date"
            value={ate}
            onChange={(evento) => setAte(evento.target.value)}
            className="mt-1 block rounded-md border border-line bg-surface-2 px-3 py-2 text-sm text-content focus:border-sky-400 focus:outline-none"
          />
        </label>
        <label className="min-w-[200px] flex-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
          Pesquisar
          <span className="relative mt-1 block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
            <input
              value={termo}
              onChange={(evento) => setTermo(evento.target.value)}
              placeholder="Número do documento ou cliente"
              className="w-full rounded-md border border-line bg-surface-2 py-2 pl-9 pr-3 text-sm text-content placeholder:text-faint focus:border-sky-400 focus:outline-none"
            />
          </span>
        </label>
        <label className="text-[11px] font-semibold uppercase tracking-wide text-muted">
          Estado
          <select
            value={estado}
            onChange={(evento) => setEstado(evento.target.value)}
            className="mt-1 block rounded-md border border-line bg-surface-2 px-3 py-2 text-sm text-content focus:border-sky-400 focus:outline-none"
          >
            <option value="">Todos</option>
            <option value="concluida">Concluída</option>
            <option value="anulada">Anulada</option>
          </select>
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Kpi etiqueta="Documentos" valor={String(dados?.totais.documentos ?? 0)} detalhe="Vendas concluídas no período" icone={<FileText className="h-4 w-4" />} tom="navy" />
        <Kpi etiqueta="Total facturado" valor={kz(dados?.totais.total_centavos ?? 0)} detalhe="Valor bruto com descontos aplicados" tom="sky" />
        <Kpi etiqueta="Descontos" valor={kz(dados?.totais.descontos_centavos ?? 0)} detalhe="Concedidos no período" tom="amber" />
      </div>

      <div className="flex items-start gap-2 rounded-lg border border-line bg-surface-2/60 px-3.5 py-2.5 text-xs text-muted">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-500" />
        <p>{dados?.estado_fiscal.mensagem ?? "Documentos internos. A integração fiscal está preparada mas não activa."}</p>
      </div>

      <Cartao className="overflow-hidden">
        {carregando ? (
          <SkeletonTabela linhas={7} colunas={5} />
        ) : (dados?.documentos.length ?? 0) === 0 ? (
          <Vazio
            titulo="Ainda não existem registos"
            descricao="As vendas concluídas no POS aparecem aqui como documentos de facturação."
          />
        ) : (
          <Tabela
            cabecalho={
              <tr>
                <Th>Documento</Th>
                <Th>Data</Th>
                <Th>Cliente</Th>
                <Th>Filial</Th>
                <Th>Estado</Th>
                <Th className="text-right">Total</Th>
              </tr>
            }
          >
            {dados?.documentos.map((documento) => (
              <tr key={documento.id} className="transition-colors hover:bg-surface-2/70">
                <Td>
                  <span className="font-mono text-[12px] font-medium text-content">{documento.numero}</span>
                  <span className="ml-2 text-[11px] text-faint">{documento.linhas} linha(s)</span>
                </Td>
                <Td className="whitespace-nowrap text-xs text-muted">{dataHoraAO(documento.criado_em)}</Td>
                <Td className="text-xs">{documento.cliente_nome ?? "Consumidor final"}</Td>
                <Td className="text-xs text-muted">{documento.filial_nome ?? "—"}</Td>
                <Td>
                  {documento.estado === "concluida" ? (
                    <Selo tom="sucesso">Concluída</Selo>
                  ) : (
                    <Selo tom="erro">Anulada</Selo>
                  )}
                </Td>
                <Td className="text-right font-medium">{kz(documento.total_centavos)}</Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>
    </Pagina>
  );
}
