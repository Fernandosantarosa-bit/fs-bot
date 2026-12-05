import { useEffect, useState } from "react";
import { pedir } from "../../lib/api";
import { dataHoraAO, kz } from "../../lib/format";
import { Botao, Cartao, Pagina, Selo, SkeletonTabela, Tabela, Td, Th, Vazio } from "../../components/ui";

const ABAS = [
  { id: "visao", rotulo: "Visão geral" },
  { id: "emitir", rotulo: "Emitir documento" },
  { id: "historico", rotulo: "Histórico" },
  { id: "series", rotulo: "Séries e configuração" },
] as const;
type Aba = (typeof ABAS)[number]["id"];

interface Linha { descricao: string; quantidade: string; preco: string; unidade: string; regimeCodigo: string; desconto: string; }

export default function FacturacaoFs() {
  const [aba, setAba] = useState<Aba>("visao");
  const [overview, setOverview] = useState<any>(null);
  const [facturas, setFacturas] = useState<any[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [pesquisa, setPesquisa] = useState("");
  const [filtroTipo, setFiltroTipo] = useState("");
  const [filtroEstado, setFiltroEstado] = useState("");
  const [filtroDesde, setFiltroDesde] = useState("");
  const [filtroAte, setFiltroAte] = useState("");

  const carregarOverview = async () => {
    try { const r = await pedir<{ dados: any }>("/admin/fs-facturacao/overview"); setOverview(r.dados); } catch (e: any) { setErro(e?.message ?? "Erro"); }
  };
  const carregarFacturas = async () => {
    try {
      const params = new URLSearchParams();
      if (pesquisa) params.set("q", pesquisa);
      if (filtroTipo) params.set("tipo", filtroTipo);
      if (filtroEstado) params.set("estado", filtroEstado);
      if (filtroDesde) params.set("desde", filtroDesde);
      if (filtroAte) params.set("ate", filtroAte);
      const qs = params.toString();
      const r = await pedir<{ dados: any[] }>(`/admin/fs-facturacao/facturas${qs ? `?${qs}` : ""}`);
      setFacturas(r.dados ?? []);
    } catch (e: any) { setErro(e?.message ?? "Erro"); }
  };

  useEffect(() => {
    (async () => { setCarregando(true); await carregarOverview(); await carregarFacturas(); setCarregando(false); })();
  }, []);

  useEffect(() => {
    void carregarFacturas();
  }, [pesquisa, filtroTipo, filtroEstado, filtroDesde, filtroAte]);

  return (
    <Pagina titulo="FACTURAS" descricao="Documentos comerciais e fiscais emitidos pela FS TRADING (separados das farmácias).">
      <div className="flex flex-wrap gap-2">
        {ABAS.map((a) => (
          <Botao key={a.id} variante={aba === a.id ? "primario" : "secundario"} onClick={() => setAba(a.id)}>{a.rotulo}</Botao>
        ))}
      </div>
      {erro && <p className="text-sm text-red-500">{erro}</p>}
      {aba === "visao" && <Visao overview={overview} carregando={carregando} />}
      {aba === "emitir" && <Emitir onEmitido={() => { void carregarFacturas(); setAba("historico"); }} />}
      {aba === "historico" && (
        <div className="space-y-3">
          <Cartao>
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[200px] flex-1">
                <label className="text-xs">Pesquisar
                  <input value={pesquisa} onChange={(e) => setPesquisa(e.target.value)} placeholder="Cliente, NIF, número ou data" className="mt-1 w-full rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
                </label>
              </div>
              <div className="w-40">
                <label className="text-xs">Tipo
                  <select value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)} className="mt-1 w-full rounded border border-line bg-surface-2 px-2 py-1.5 text-sm">
                    <option value="">Todos</option>
                    <option value="factura">Factura</option>
                    <option value="factura_recibo">Factura-recibo</option>
                    <option value="recibo">Recibo</option>
                    <option value="nota_credito">Nota de crédito</option>
                    <option value="nota_debito">Nota de débito</option>
                  </select>
                </label>
              </div>
              <div className="w-40">
                <label className="text-xs">Estado
                  <select value={filtroEstado} onChange={(e) => setFiltroEstado(e.target.value)} className="mt-1 w-full rounded border border-line bg-surface-2 px-2 py-1.5 text-sm">
                    <option value="">Todos</option>
                    <option value="emitido">Emitido</option>
                    <option value="rascunho">Rascunho</option>
                    <option value="anulado">Anulado</option>
                  </select>
                </label>
              </div>
              <div className="w-36">
                <label className="text-xs">Desde
                  <input type="date" value={filtroDesde} onChange={(e) => setFiltroDesde(e.target.value)} className="mt-1 w-full rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
                </label>
              </div>
              <div className="w-36">
                <label className="text-xs">Até
                  <input type="date" value={filtroAte} onChange={(e) => setFiltroAte(e.target.value)} className="mt-1 w-full rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
                </label>
              </div>
            </div>
          </Cartao>
          <Historico facturas={facturas} carregando={carregando} />
        </div>
      )}
      {aba === "series" && <SeriesConfig overview={overview} onReload={carregarOverview} />}
    </Pagina>
  );
}

function Visao({ overview, carregando }: { overview: any; carregando: boolean }) {
  if (carregando) return <SkeletonTabela linhas={4} colunas={3} />;
  if (!overview) return <Vazio titulo="Sem dados" descricao="Configure o perfil fiscal da FS TRADING." />;
  const c = overview.contribuinte;
  const docs = overview.documentos ?? {};
  return (
    <div className="grid gap-4">
      <Cartao>
        <h3 className="text-sm font-semibold">Perfil fiscal do emitente</h3>
        {c ? (
          <div className="mt-2 grid gap-1 text-xs">
            <div>Denominação: <strong>{c.denominacao_social ?? "—"}</strong></div>
            <div>Nome comercial: {c.nome_comercial ?? "—"}</div>
            <div>NIF: {c.nif ?? "—"}</div>
            <div>Sede fiscal: {c.sede_fiscal ?? "—"}</div>
            <div>Regime IVA: {c.regime_iva ?? "—"}</div>
            <div>Estado AGT: {c.estado_validacao ?? "nao_submetido"}</div>
          </div>
        ) : <p className="text-xs text-muted">Perfil fiscal não configurado. Configure em Séries e configuração.</p>}
      </Cartao>
      <Cartao>
        <h3 className="text-sm font-semibold">Resumo</h3>
        <div className="mt-2 grid grid-cols-3 gap-3 text-xs">
          <div>Documentos: <strong>{docs.n ?? 0}</strong></div>
          <div>Total: <strong>{kz(docs.total ?? 0)}</strong></div>
          <div>Estabelecimentos: <strong>{overview.estabelecimentos?.length ?? 0}</strong></div>
          <div>Séries: <strong>{overview.series?.length ?? 0}</strong></div>
        </div>
        {overview.porEstado?.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {overview.porEstado.map((p: any) => <Selo key={p.estado} tom="neutro">{p.estado}: {p.n}</Selo>)}
          </div>
        )}
      </Cartao>
    </div>
  );
}

function Emitir({ onEmitido }: { onEmitido: () => void }) {
  const [tipo, setTipo] = useState("factura");
  const [serieId, setSerieId] = useState("");
  const [estabelecimentoId, setEstabelecimentoId] = useState("");
  const [regimeCodigo, setRegimeCodigo] = useState("");
  const [adquirenteNome, setAdquirenteNome] = useState("");
  const [adquirenteNif, setAdquirenteNif] = useState("");
  const [adquirenteEndereco, setAdquirenteEndereco] = useState("");
  const [formaPagamento, setFormaPagamento] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [linhas, setLinhas] = useState<Linha[]>([{ descricao: "", quantidade: "1", preco: "", unidade: "UN", regimeCodigo: "", desconto: "0" }]);
  const [overview, setOverview] = useState<any>(null);
  const [aEmitir, setAEmitir] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => { (async () => { try { const r = await pedir<{ dados: any }>("/admin/fs-facturacao/overview"); setOverview(r.dados); } catch {} })(); }, []);

  const adicionar = () => setLinhas((l) => [...l, { descricao: "", quantidade: "1", preco: "", unidade: "UN", regimeCodigo: "", desconto: "0" }]);
  const remover = (i: number) => setLinhas((l) => l.filter((_, idx) => idx !== i));

  const emitir = async () => {
    setAEmitir(true); setErro(null);
    try {
      const corpo = {
        tipo, serieId, estabelecimentoId, regimeCodigo: regimeCodigo || undefined,
        adquirenteNome: adquirenteNome || "Consumidor final", adquirenteNif: adquirenteNif || undefined,
        adquirenteEndereco: adquirenteEndereco || undefined, formaPagamento: formaPagamento || undefined,
        observacoes: observacoes || undefined,
        linhas: linhas.map((l) => ({
          descricao: l.descricao, quantidade: Number(l.quantidade), unidade: l.unidade,
          precoUnitarioCentavos: Math.round(Number(l.preco) * 100), descontoCentavos: Math.round(Number(l.desconto || 0) * 100),
          regimeCodigo: l.regimeCodigo || regimeCodigo || undefined,
        })),
      };
      await pedir("/admin/fs-facturacao/documentos", { metodo: "POST", corpo: corpo });
      onEmitido();
    } catch (e: any) { setErro(e?.message ?? "Erro ao emitir."); }
    finally { setAEmitir(false); }
  };

  const series = overview?.series ?? [];
  const estabelecimentos = overview?.estabelecimentos ?? [];
  const regimes = overview?.regimes ?? [];

  return (
    <Cartao>
      <div className="grid gap-3">
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="text-xs">Tipo
            <select value={tipo} onChange={(e) => setTipo(e.target.value)} className="mt-1 w-full rounded border border-line bg-surface-2 px-2 py-1.5 text-sm">
              <option value="factura">Factura</option>
              <option value="factura_recibo">Factura-recibo</option>
              <option value="recibo">Recibo</option>
              <option value="nota_credito">Nota de crédito</option>
              <option value="nota_debito">Nota de débito</option>
            </select>
          </label>
          <label className="text-xs">Estabelecimento
            <select value={estabelecimentoId} onChange={(e) => setEstabelecimentoId(e.target.value)} className="mt-1 w-full rounded border border-line bg-surface-2 px-2 py-1.5 text-sm">
              <option value="">—</option>
              {estabelecimentos.map((e: any) => <option key={e.id} value={e.id}>{e.codigo} — {e.designacao}</option>)}
            </select>
          </label>
          <label className="text-xs">Série
            <select value={serieId} onChange={(e) => setSerieId(e.target.value)} className="mt-1 w-full rounded border border-line bg-surface-2 px-2 py-1.5 text-sm">
              <option value="">—</option>
              {series.filter((s: any) => s.tipo_documento === tipo && s.activo).map((s: any) => <option key={s.id} value={s.id}>{s.prefixo} {s.ano}</option>)}
            </select>
          </label>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs">Regime fiscal (aplicável a todas as linhas sem regime)
            <select value={regimeCodigo} onChange={(e) => setRegimeCodigo(e.target.value)} className="mt-1 w-full rounded border border-line bg-surface-2 px-2 py-1.5 text-sm">
              <option value="">—</option>
              {regimes.filter((r: any) => r.activo).map((r: any) => <option key={r.id} value={r.codigo}>{r.codigo} — {r.taxa_percentagem}%</option>)}
            </select>
          </label>
          <label className="text-xs">Forma de pagamento
            <input value={formaPagamento} onChange={(e) => setFormaPagamento(e.target.value)} className="mt-1 w-full rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
          </label>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="text-xs">Cliente
            <input value={adquirenteNome} onChange={(e) => setAdquirenteNome(e.target.value)} placeholder="Consumidor final" className="mt-1 w-full rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
          </label>
          <label className="text-xs">NIF
            <input value={adquirenteNif} onChange={(e) => setAdquirenteNif(e.target.value)} className="mt-1 w-full rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
          </label>
          <label className="text-xs">Endereço
            <input value={adquirenteEndereco} onChange={(e) => setAdquirenteEndereco(e.target.value)} className="mt-1 w-full rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
          </label>
        </div>

        <div className="space-y-2">
          {linhas.map((l, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-6">
              <input value={l.descricao} onChange={(e) => setLinhas((x) => x.map((r, idx) => idx === i ? { ...r, descricao: e.target.value } : r))} placeholder="Descrição" className="sm:col-span-2 rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
              <input value={l.quantidade} onChange={(e) => setLinhas((x) => x.map((r, idx) => idx === i ? { ...r, quantidade: e.target.value } : r))} placeholder="Qtd" className="rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
              <input value={l.preco} onChange={(e) => setLinhas((x) => x.map((r, idx) => idx === i ? { ...r, preco: e.target.value } : r))} placeholder="Preço (Kz)" className="rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
              <select value={l.regimeCodigo} onChange={(e) => setLinhas((x) => x.map((r, idx) => idx === i ? { ...r, regimeCodigo: e.target.value } : r))} className="rounded border border-line bg-surface-2 px-2 py-1.5 text-sm">
                <option value="">regime</option>
                {regimes.filter((r: any) => r.activo).map((r: any) => <option key={r.id} value={r.codigo}>{r.codigo}</option>)}
              </select>
              <button type="button" onClick={() => remover(i)} className="rounded border border-line px-2 py-1.5 text-xs">Remover</button>
            </div>
          ))}
          <Botao variante="secundario" onClick={adicionar}>Adicionar linha</Botao>
        </div>

        <label className="text-xs">Observações
          <textarea value={observacoes} onChange={(e) => setObservacoes(e.target.value)} className="mt-1 w-full rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" rows={2} />
        </label>

        {erro && <p className="text-sm text-red-500">{erro}</p>}
        <Botao onClick={() => void emitir()} disabled={aEmitir}>{aEmitir ? "A emitir..." : "Emitir documento"}</Botao>
      </div>
    </Cartao>
  );
}

function Historico({ facturas, carregando }: { facturas: any[]; carregando: boolean }) {
  if (carregando) return <SkeletonTabela linhas={5} colunas={5} />;
  if (facturas.length === 0) return <Vazio titulo="Sem documentos" descricao="Os documentos emitidos pela FS TRADING aparecem aqui." />;
  return (
    <Cartao className="overflow-hidden">
      <Tabela cabecalho={<tr><Th>Documento</Th><Th>Data</Th><Th>Cliente</Th><Th>Estado</Th><Th className="text-right">Total</Th><Th></Th></tr>}>
        {facturas.map((doc) => (
          <tr key={doc.id} className="hover:bg-surface-2/70">
            <Td><span className="font-mono text-[12px]">{doc.numero ?? "(rascunho)"}</span> <span className="ml-2 text-[11px] text-faint">{doc.tipo}</span></Td>
            <Td className="text-xs text-muted">{dataHoraAO(doc.emitido_em ?? doc.data_emissao)}</Td>
            <Td className="text-xs">{doc.adquirente_nome ?? "Consumidor final"}</Td>
            <Td><Selo tom={doc.estado === "emitido" ? "sucesso" : "neutro"}>{doc.estado}</Selo></Td>
            <Td className="text-right font-medium">{kz(doc.total_centavos)}</Td>
            <Td className="text-right">
              <div className="flex justify-end gap-1">
                <a href={`/api/admin/fs-facturacao/facturas/${doc.id}/pdf`} target="_blank" rel="noreferrer" className="rounded-md border border-line px-2 py-1 text-xs">PDF</a>
              </div>
            </Td>
          </tr>
        ))}
      </Tabela>
    </Cartao>
  );
}

function SeriesConfig({ overview, onReload }: { overview: any; onReload: () => void }) {
  const [contribuinte, setContribuinte] = useState<any>({});
  const [est, setEst] = useState<any>({ codigo: "", designacao: "", endereco: "" });
  const [serie, setSerie] = useState<any>({ tipoDocumento: "factura", prefixo: "FS", ano: new Date().getFullYear(), estabelecimentoId: "" });
  const [regime, setRegime] = useState<any>({ codigo: "IVA", designacao: "IVA", taxa_percentagem: 14, motivo_nao_liquidacao: "" });
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => { if (overview?.contribuinte) setContribuinte(overview.contribuinte); }, [overview]);

  const guardarContribuinte = async () => {
    setErro(null);
    try { await pedir("/admin/fs-facturacao/contribuinte", { metodo: "POST", corpo: contribuinte }); onReload(); } catch (e: any) { setErro(e?.message ?? "Erro"); }
  };
  const criarEst = async () => {
    setErro(null);
    try { await pedir("/admin/fs-facturacao/estabelecimentos", { metodo: "POST", corpo: est }); setEst({ codigo: "", designacao: "", endereco: "" }); onReload(); } catch (e: any) { setErro(e?.message ?? "Erro"); }
  };
  const criarSerie = async () => {
    setErro(null);
    try { await pedir("/admin/fs-facturacao/series", { metodo: "POST", corpo: serie }); onReload(); } catch (e: any) { setErro(e?.message ?? "Erro"); }
  };
  const criarRegime = async () => {
    setErro(null);
    try { await pedir("/admin/fs-facturacao/regimes", { metodo: "POST", corpo: regime }); onReload(); } catch (e: any) { setErro(e?.message ?? "Erro"); }
  };

  const camposContribuinte = [
    ["denominacao_social", "Denominação social"], ["nome_comercial", "Nome comercial"], ["nif", "NIF"],
    ["natureza_juridica", "Natureza jurídica"], ["sede_fiscal", "Sede fiscal"], ["endereco", "Endereço"],
    ["telefone", "Telefone"], ["email", "E-mail"], ["regime_iva", "Regime de IVA"],
    ["actividade_economica", "Actividade económica"], ["software_nome", "Software"], ["software_versao", "Versão"],
  ];

  return (
    <div className="grid gap-4">
      <Cartao>
        <h3 className="text-sm font-semibold">Perfil fiscal (emitente)</h3>
        <p className="text-[10px] text-muted">Preencha com os dados legais reais da entidade titular. O LUGAFARMA não inventa NIF, morada ou regime.</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {camposContribuinte.map(([k, label]) => (
            <label key={k} className="text-xs">{label}
              <input value={contribuinte?.[k] ?? ""} onChange={(e) => setContribuinte((c: any) => ({ ...c, [k]: e.target.value }))} className="mt-1 w-full rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
            </label>
          ))}
          <label className="text-xs">Estado validação AGT
            <select value={contribuinte?.estado_validacao ?? "nao_submetido"} onChange={(e) => setContribuinte((c: any) => ({ ...c, estado_validacao: e.target.value }))} className="mt-1 w-full rounded border border-line bg-surface-2 px-2 py-1.5 text-sm">
              <option value="nao_submetido">Não submetido</option>
              <option value="em_preparacao">Em preparação</option>
              <option value="submetido">Submetido</option>
              <option value="validado">Validado (só após prova oficial)</option>
              <option value="rejeitado">Rejeitado</option>
            </select>
          </label>
        </div>
        {erro && <p className="text-sm text-red-500">{erro}</p>}
        <Botao className="mt-2" onClick={() => void guardarContribuinte()}>Guardar perfil fiscal</Botao>
      </Cartao>

      <Cartao>
        <h3 className="text-sm font-semibold">Estabelecimento</h3>
        <div className="mt-2 grid gap-2 sm:grid-cols-4">
          <input value={est.codigo} onChange={(e) => setEst({ ...est, codigo: e.target.value })} placeholder="Código" className="rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
          <input value={est.designacao} onChange={(e) => setEst({ ...est, designacao: e.target.value })} placeholder="Designação" className="rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
          <input value={est.endereco} onChange={(e) => setEst({ ...est, endereco: e.target.value })} placeholder="Endereço" className="rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
          <Botao onClick={() => void criarEst()}>Criar</Botao>
        </div>
        {overview?.estabelecimentos?.length > 0 && (
          <ul className="mt-2 text-xs">{overview.estabelecimentos.map((e: any) => <li key={e.id}>{e.codigo} — {e.designacao}</li>)}</ul>
        )}
      </Cartao>

      <Cartao>
        <h3 className="text-sm font-semibold">Série</h3>
        <div className="mt-2 grid gap-2 sm:grid-cols-5">
          <select value={serie.tipoDocumento} onChange={(e) => setSerie({ ...serie, tipoDocumento: e.target.value })} className="rounded border border-line bg-surface-2 px-2 py-1.5 text-sm">
            <option value="factura">factura</option>
            <option value="factura_recibo">factura_recibo</option>
            <option value="recibo">recibo</option>
            <option value="nota_credito">nota_credito</option>
            <option value="nota_debito">nota_debito</option>
          </select>
          <input value={serie.prefixo} onChange={(e) => setSerie({ ...serie, prefixo: e.target.value })} placeholder="Prefixo" className="rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
          <input type="number" value={serie.ano} onChange={(e) => setSerie({ ...serie, ano: Number(e.target.value) })} placeholder="Ano" className="rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
          <select value={serie.estabelecimentoId} onChange={(e) => setSerie({ ...serie, estabelecimentoId: e.target.value })} className="rounded border border-line bg-surface-2 px-2 py-1.5 text-sm">
            <option value="">estab.</option>
            {overview?.estabelecimentos?.map((e: any) => <option key={e.id} value={e.id}>{e.codigo}</option>)}
          </select>
          <Botao onClick={() => void criarSerie()}>Criar série</Botao>
        </div>
        {overview?.series?.length > 0 && (
          <ul className="mt-2 text-xs">{overview.series.map((s: any) => <li key={s.id}>{s.tipo_documento} · {s.prefixo}/{s.ano} · próximo {s.proximo_numero} · {s.activo ? "activa" : "inactiva"}</li>)}</ul>
        )}
      </Cartao>

      <Cartao>
        <h3 className="text-sm font-semibold">Regime fiscal / taxa</h3>
        <div className="mt-2 grid gap-2 sm:grid-cols-5">
          <input value={regime.codigo} onChange={(e) => setRegime({ ...regime, codigo: e.target.value })} placeholder="Código" className="rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
          <input value={regime.designacao} onChange={(e) => setRegime({ ...regime, designacao: e.target.value })} placeholder="Designação" className="rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
          <input type="number" value={regime.taxa_percentagem} onChange={(e) => setRegime({ ...regime, taxa_percentagem: Number(e.target.value) })} placeholder="Taxa %" className="rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
          <input value={regime.motivo_nao_liquidacao} onChange={(e) => setRegime({ ...regime, motivo_nao_liquidacao: e.target.value })} placeholder="Motivo isenção (se aplicável)" className="rounded border border-line bg-surface-2 px-2 py-1.5 text-sm" />
          <Botao onClick={() => void criarRegime()}>Criar regime</Botao>
        </div>
        {overview?.regimes?.length > 0 && (
          <ul className="mt-2 text-xs">{overview.regimes.map((r: any) => <li key={r.id}>{r.codigo} — {r.taxa_percentagem}% {r.motivo_nao_liquidacao ? `(${r.motivo_nao_liquidacao})` : ""}</li>)}</ul>
        )}
      </Cartao>
    </div>
  );
}
