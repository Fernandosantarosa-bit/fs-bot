import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { Download, Printer } from "lucide-react";
import { pedir } from "../lib/api";
import { dataHoraAO, kz } from "../lib/format";
import { Botao, Cartao, Pagina, SkeletonTabela, Vazio } from "../components/ui";

interface Dados {
  documento: any;
  linhas: any[];
  contribuinte: any;
  estabelecimento: any;
  pagamentos: any[];
  total_impressoes: number;
  proxima_via: number;
  etiqueta_via: string;
  totais_por_taxa: any[];
  valor_por_extenso: string;
  nome_ficheiro: string;
  aviso_fiscal: string;
}

const LARGURA: Record<string, string> = {
  a4: "210mm",
  termica80: "80mm",
  termica58: "58mm",
};

export default function FacturaImpressao() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const formato = (params.get("formato") ?? "a4").toLowerCase();
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);

  const carregar = async () => {
    if (!id) return;
    setCarregando(true);
    try {
      const r = await pedir<{ dados: Dados }>(`/fiscal/facturas/${id}`);
      setDados(r.dados);
    } catch (e: any) {
      setErro(e?.message ?? "Erro ao carregar documento.");
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => { void carregar(); }, [id]);

  const registar = async () => {
    if (!id) return;
    try { await pedir(`/fiscal/facturas/${id}/impressao`, { metodo: "POST", corpo: { formato } }); } catch { /* ignore */ }
    await carregar();
  };

  const imprimir = async () => {
    await registar();
    window.print();
  };

  const pdf = () => {
    if (!id || !dados) return;
    const url = `${import.meta.env.VITE_API_URL ?? ""}/fiscal/facturas/${id}/pdf?formato=${formato}`;
    const a = document.createElement("a");
    a.href = url;
    a.download = dados.nome_ficheiro;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  if (carregando) return <Pagina titulo="Documento"><SkeletonTabela linhas={6} colunas={3} /></Pagina>;
  if (erro || !dados) return <Pagina titulo="Documento"><Vazio titulo="Erro" descricao={erro ?? "Documento nao encontrado."} /></Pagina>;

  const d = dados.documento;
  const c = dados.contribuinte || {};
  const largura = LARGURA[formato] ?? "210mm";


  return (
    <Pagina titulo={d.numero ?? "Documento"} descricao={`${dados.etiqueta_via} · ${formato.toUpperCase()}`}>
      <div className="flex flex-wrap gap-2">
        <Botao onClick={imprimir} icone={<Printer className="h-4 w-4" />}>Imprimir</Botao>
        <Botao variante="secundario" onClick={pdf} icone={<Download className="h-4 w-4" />}>Descarregar PDF</Botao>
      </div>

      <style>{`@media print { .no-print { display: none !important; } body { background: #fff; } }`}</style>

      <div style={{ width: largura, maxWidth: "100%" }} className="mx-auto mt-4">
      <Cartao className="bg-white text-slate-900">
        <div id="documento-fiscal" className="p-4 text-[11px] leading-tight" style={{ width: largura }}>
          <div className="flex justify-between border-b pb-2">
            <div>
              <div className="text-base font-bold">{c.denominacao_social ?? "Emitente nao configurado"}</div>
              <div className="text-[10px]">Nome comercial: {c.nome_comercial ?? "FS TRADING"}</div>
              <div className="text-[10px]">NIF: {c.nif ?? "—"}</div>
              <div className="text-[10px]">Sede fiscal: {c.sede_fiscal ?? "—"}</div>
              <div className="text-[10px]">Regime de IVA: {c.regime_iva ?? "—"}</div>
              <div className="text-[10px]">Estabelecimento: {dados.estabelecimento?.codigo ?? "—"} — {dados.estabelecimento?.designacao ?? "—"}</div>
            </div>
            <div className="border p-2 text-right">
              <div className="font-bold">{String(d.tipo).replace(/_/g, " ").toUpperCase()}</div>
              <div className="font-mono font-bold">{d.numero ?? "(rascunho)"}</div>
              <div>Serie: {d.serie ?? "—"}</div>
              <div>Ano: {d.ano ?? "—"}</div>
              <div>{dataHoraAO(d.emitido_em ?? d.criado_em)}</div>
            </div>
          </div>

          <div className="mt-2 border-b pb-2">
            <div className="font-bold">Adquirente</div>
            <div>Nome: {d.adquirente_nome ?? "Consumidor final"}</div>
            <div>NIF: {d.adquirente_nif ?? "—"}</div>
            <div>Endereco: {d.adquirente_endereco ?? "—"}</div>
            <div>Telefone: {d.adquirente_telefone ?? "—"}</div>
            <div>E-mail: {d.adquirente_email ?? "—"}</div>
          </div>

          <table className="mt-2 w-full border-collapse text-[10px]">
            <thead>
              <tr className="border-b">
                <th className="text-left">Descricao</th>
                <th className="text-right">Qtd</th>
                <th className="text-right">P. Unit.</th>
                <th className="text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {dados.linhas.map((l, i) => (
                <tr key={i} className="border-b">
                  <td className="py-1">{l.descricao}{Number(l.taxa_imposto) > 0 ? ` (IVA ${Number(l.taxa_imposto).toFixed(2)}%)` : l.motivo_isencao ? ` (Isento: ${l.motivo_isencao})` : ""}</td>
                  <td className="text-right">{Number(l.quantidade_milesimos ?? 0) / 1000}</td>
                  <td className="text-right">{kz(l.preco_unitario_centavos)}</td>
                  <td className="text-right">{kz(l.total_centavos)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-2 flex justify-end">
            <table className="text-[10px]">
              <tbody>
                <tr><td className="pr-4">Subtotal</td><td className="text-right">{kz(d.subtotal_centavos)}</td></tr>
                {Number(d.desconto_centavos ?? 0) > 0 && <tr><td className="pr-4">Desconto</td><td className="text-right">-{kz(d.desconto_centavos)}</td></tr>}
                <tr><td className="pr-4">Imposto</td><td className="text-right">{kz(d.imposto_centavos)}</td></tr>
                <tr><td className="pr-4 font-bold">TOTAL</td><td className="text-right font-bold">{kz(d.total_centavos)}</td></tr>
              </tbody>
            </table>
          </div>

          {dados.totais_por_taxa?.length > 0 && (
            <div className="mt-2">
              <div className="font-bold">Resumo de impostos</div>
              {dados.totais_por_taxa.map((g, i) => (
                <div key={i} className="text-[9px]">
                  {g.taxa > 0 ? `IVA ${g.taxa.toFixed(2)}%` : (g.motivo || "Isento")} — Base {kz(g.base)} · Imposto {kz(g.imposto)} · Total {kz(g.total)}
                </div>
              ))}
            </div>
          )}

          {dados.pagamentos?.length > 0 && (
            <div className="mt-2">
              <div className="font-bold">Pagamentos</div>
              {dados.pagamentos.map((p, i) => (
                <div key={i} className="text-[9px]">{p.metodo} — {kz(p.valor_centavos)}{p.referencia ? ` (ref. ${p.referencia})` : ""}</div>
              ))}
              {d.forma_pagamento && <div className="text-[9px]">Forma: {d.forma_pagamento}</div>}
            </div>
          )}

          <div className="mt-2 font-bold">Valor por extenso: {dados.valor_por_extenso}</div>
          {d.local_operacao && <div className="mt-1 text-[9px]">Local de operacao: {d.local_operacao}</div>}
          {d.observacoes && <div className="mt-1 text-[9px]">Observacoes: {d.observacoes}</div>}

          <div className="mt-3 border-t pt-2 text-[8px]">
            <div>Hash de integridade: {d.hash_integridade ?? "—"}</div>
            <div>Software: {c.software_nome ?? "LUGAFARMA"} v{c.software_versao ?? "—"} · Estado AGT: {c.estado_validacao ?? "nao_submetido"}</div>
            <div className="font-bold">{dados.etiqueta_via}</div>
            <div>{dados.aviso_fiscal}</div>
            <div className="mt-1">Impressoes anteriores: {dados.total_impressoes}</div>
          </div>
        </div>
      </Cartao>
      </div>
    </Pagina>
  );
}
