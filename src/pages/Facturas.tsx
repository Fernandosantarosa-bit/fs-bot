import { useCallback, useEffect, useState } from "react";
import { Download, Printer, Search } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { pedir } from "../lib/api";
import { dataHoraAO, kz } from "../lib/format";
import { Botao, Cartao, Pagina, Selo, SkeletonTabela, Tabela, Td, Th, Vazio } from "../components/ui";

interface Factura {
  id: string;
  tipo: string;
  serie: string | null;
  numero: string | null;
  data_emissao: string | null;
  emitido_em: string | null;
  estado: string;
  adquirente_nome: string | null;
  adquirente_nif: string | null;
  total_centavos: number;
  total_impressoes: number;
  ultima_via: number | null;
  venda_numero: string | null;
}

const TIPOS = [
  { v: "", l: "Todos os tipos" },
  { v: "factura", l: "Factura" },
  { v: "factura_recibo", l: "Factura-recibo" },
  { v: "recibo", l: "Recibo" },
  { v: "nota_credito", l: "Nota de credito" },
  { v: "nota_debito", l: "Nota de debito" },
];

const ESTADOS = [
  { v: "", l: "Todos os estados" },
  { v: "rascunho", l: "Rascunho" },
  { v: "emitido", l: "Emitido" },
  { v: "corrigido", l: "Corrigido" },
];

const hoje = () => new Date().toISOString().slice(0, 10);
const haDias = (d: number) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);

export default function Facturas() {
  const navigate = useNavigate();
  const [desde, setDesde] = useState(haDias(30));
  const [ate, setAte] = useState(hoje());
  const [termo, setTermo] = useState("");
  const [tipo, setTipo] = useState("");
  const [estado, setEstado] = useState("");
  const [dados, setDados] = useState<Factura[]>([]);
  const [carregando, setCarregando] = useState(true);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const p = new URLSearchParams({ desde, ate });
      if (termo.trim()) p.set("q", termo.trim());
      if (tipo) p.set("tipo", tipo);
      if (estado) p.set("estado", estado);
      const r = await pedir<{ dados: Factura[] }>(`/fiscal/facturas?${p.toString()}`);
      setDados(r.dados ?? []);
    } catch {
      setDados([]);
    } finally {
      setCarregando(false);
    }
  }, [desde, ate, termo, tipo, estado]);

  useEffect(() => {
    const t = window.setTimeout(() => void carregar(), 260);
    return () => window.clearTimeout(t);
  }, [carregar]);

  const abrir = (id: string, formato = "a4") =>
    navigate(`/app/factura/${id}?formato=${formato}`);

  return (
    <Pagina titulo="Facturas e documentos fiscais" descricao="Historico imutavel de documentos emitidos pela farmacia.">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-[11px] font-semibold uppercase tracking-wide text-muted">
          Desde
          <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="mt-1 block rounded-md border border-line bg-surface-2 px-3 py-2 text-sm text-content" />
        </label>
        <label className="text-[11px] font-semibold uppercase tracking-wide text-muted">
          Ate
          <input type="date" value={ate} onChange={(e) => setAte(e.target.value)} className="mt-1 block rounded-md border border-line bg-surface-2 px-3 py-2 text-sm text-content" />
        </label>
        <label className="min-w-[200px] flex-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
          Pesquisar
          <span className="relative mt-1 block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
            <input value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Numero, cliente ou NIF" className="w-full rounded-md border border-line bg-surface-2 py-2 pl-9 pr-3 text-sm text-content placeholder:text-faint" />
          </span>
        </label>
        <label className="text-[11px] font-semibold uppercase tracking-wide text-muted">
          Tipo
          <select value={tipo} onChange={(e) => setTipo(e.target.value)} className="mt-1 block rounded-md border border-line bg-surface-2 px-3 py-2 text-sm text-content">
            {TIPOS.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}
          </select>
        </label>
        <label className="text-[11px] font-semibold uppercase tracking-wide text-muted">
          Estado
          <select value={estado} onChange={(e) => setEstado(e.target.value)} className="mt-1 block rounded-md border border-line bg-surface-2 px-3 py-2 text-sm text-content">
            {ESTADOS.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}
          </select>
        </label>
      </div>

      <Cartao className="overflow-hidden">
        {carregando ? <SkeletonTabela linhas={7} colunas={6} /> : dados.length === 0 ? (
          <Vazio titulo="Sem documentos" descricao="Os documentos emitidos aparecem aqui." />
        ) : (
          <Tabela cabecalho={
            <tr>
              <Th>Documento</Th><Th>Data</Th><Th>Cliente</Th><Th>Estado</Th><Th>Impressoes</Th><Th className="text-right">Total</Th><Th></Th>
            </tr>
          }>
            {dados.map((doc) => (
              <tr key={doc.id} className="transition-colors hover:bg-surface-2/70">
                <Td>
                  <span className="font-mono text-[12px] font-medium text-content">{doc.numero ?? "(rascunho)"}</span>
                  <span className="ml-2 text-[11px] text-faint">{doc.tipo}</span>
                </Td>
                <Td className="whitespace-nowrap text-xs text-muted">{dataHoraAO(doc.emitido_em ?? doc.data_emissao)}</Td>
                <Td className="text-xs">{doc.adquirente_nome ?? "Consumidor final"}</Td>
                <Td><Selo tom={doc.estado === "emitido" ? "sucesso" : doc.estado === "corrigido" ? "neutro" : "aviso"}>{doc.estado}</Selo></Td>
                <Td className="text-xs text-muted">{doc.total_impressoes ?? 0}</Td>
                <Td className="text-right font-medium">{kz(doc.total_centavos)}</Td>
                <Td className="text-right">
                  <div className="flex justify-end gap-1">
                    <Botao variante="secundario" onClick={() => abrir(doc.id, "a4")} icone={<Printer className="h-3.5 w-3.5" />}>A4</Botao>
                    <Botao variante="secundario" onClick={() => abrir(doc.id, "termica80")} icone={<Printer className="h-3.5 w-3.5" />}>80</Botao>
                    <Botao variante="secundario" onClick={() => abrir(doc.id, "termica58")} icone={<Printer className="h-3.5 w-3.5" />}>58</Botao>
                    <Botao variante="secundario" onClick={() => abrir(doc.id, "a4")} icone={<Download className="h-3.5 w-3.5" />}>PDF</Botao>
                  </div>
                </Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>
    </Pagina>
  );
}
