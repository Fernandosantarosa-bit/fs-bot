import { useCallback, useEffect, useState } from "react";
import {
  Building2, FileText, ListChecks, Loader2, Package, Stamp,
} from "lucide-react";
import { pedir, ErroApi } from "../lib/api";
import { useAvisos } from "../lib/toasts";
import { kz, dataAO } from "../lib/format";
import { Botao, Cartao, Pagina, Selo } from "../components/ui";
import { cn } from "../components/ui";

const CAMPO =
  "w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-content outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20";

interface Contribuinte {
  empresa_id: string;
  denominacao_social: string | null;
  nif: string | null;
  sede_fiscal: string | null;
  endereco: string | null;
  regime_iva: string | null;
  actividade_economica: string | null;
  software_nome: string;
  software_versao: string;
  estado_validacao: string;
  numero_certificado: string | null;
}

interface Documento {
  id: string;
  tipo: string;
  serie: string | null;
  numero: string | null;
  data_emissao: string | null;
  emitido_em: string | null;
  total_centavos: number;
  imposto_centavos: number;
  estado: string;
  adquirente_nome: string | null;
  hash_integridade: string | null;
  numero_validacao: string | null;
}

interface Estabelecimento { id: string; codigo: string; designacao: string; endereco: string | null; nif: string | null; activo: number }
interface Serie { id: string; tipo_documento: string; ano: number; prefixo: string; proximo_numero: number; activo: number; estabelecimento_codigo: string }
interface Regime { id: string; codigo: string; designacao: string; taxa_percentagem: number; motivo_nao_liquidacao: string | null; activo: number }
interface Resumo {
  contribuinte_completo: boolean;
  estabelecimentos_activos: number;
  series_activas: number;
  regimes_activos: number;
  estado_software: string;
  numero_certificado: string | null;
  emissao_activa: boolean;
  ultimo_documento: { numero: string; hash_integridade: string } | null;
}
interface Documentacao { norma: string; aviso: string; implementado: string[]; pendente: string[] }

interface InventarioLinha {
  medicamento_id: string;
  codigo: string;
  codigo_interno: string | null;
  codigo_barras: string | null;
  descricao: string;
  dosagem: string | null;
  unidade: string;
  quantidade: number;
  custo_unitario_centavos: number;
  valor_centavos: number;
}

interface InventarioValidacao {
  ok: boolean;
  erros: string[];
  avisos: string[];
  dataReferencia: string;
  metodoCusto: string;
  metodoCodigo: string;
  linhas: InventarioLinha[];
  totalProdutos: number;
  totalUnidades: number;
  totalValorCentavos: number;
  aviso: string;
}

const ETIQUETAS_ESTADO: Record<string, string> = {
  rascunho: "Rascunho",
  emitido: "Emitido",
  pendente_comunicacao: "Pendente de comunicação",
  em_validacao: "Em validação",
  validado: "Validado",
  rejeitado: "Rejeitado",
  corrigido: "Corrigido",
};

const TONS_ESTADO: Record<string, "neutro" | "sucesso" | "aviso" | "erro" | "info"> = {
  rascunho: "neutro",
  emitido: "info",
  pendente_comunicacao: "aviso",
  em_validacao: "aviso",
  validado: "sucesso",
  rejeitado: "erro",
  corrigido: "neutro",
};



const ABAS = [
  { chave: "contribuinte", nome: "Contribuinte", icone: Building2 },
  { chave: "series", nome: "Séries e regimes", icone: Stamp },
  { chave: "documentos", nome: "Documentos", icone: FileText },
  { chave: "inventario", nome: "Inventário SAF-T", icone: Package },
  { chave: "certificacao", nome: "Certificação", icone: ListChecks },
] as const;

type Aba = (typeof ABAS)[number]["chave"];

export default function ConformidadeFiscal() {
  const avisos = useAvisos();
  const [aba, setAba] = useState<Aba>("contribuinte");
  const [aCarregar, setACarregar] = useState(false);
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [contribuinte, setContribuinte] = useState<Contribuinte | null>(null);
  const [estabelecimentos, setEstabelecimentos] = useState<Estabelecimento[]>([]);
  const [regimes, setRegimes] = useState<Regime[]>([]);
  const [series, setSeries] = useState<Serie[]>([]);
  const [documentos, setDocumentos] = useState<Documento[]>([]);
  const [documentacao, setDocumentacao] = useState<Documentacao | null>(null);
  const [dataInventario, setDataInventario] = useState(new Date().toISOString().slice(0, 10));
  const [inventario, setInventario] = useState<InventarioValidacao | null>(null);
  const [aInventario, setAInventario] = useState(false);
  const [erroInventario, setErroInventario] = useState<string | null>(null);

  const [formContribuinte, setFormContribuinte] = useState({
    denominacao_social: "",
    nif: "",
    sede_fiscal: "",
    endereco: "",
    regime_iva: "",
    actividade_economica: "",
  });

  const carregar = useCallback(async () => {
    setACarregar(true);
    try {
      const [r, c, e, rg, s, d, doc] = await Promise.all([
        pedir<Resumo>("/fiscal/resumo"),
        pedir<{ dados: Contribuinte | null }>("/fiscal/contribuinte").catch(() => null),
        pedir<{ dados: Estabelecimento[] }>("/fiscal/estabelecimentos"),
        pedir<{ dados: Regime[] }>("/fiscal/regimes"),
        pedir<{ dados: Serie[] }>("/fiscal/series"),
        pedir<{ dados: Documento[] }>("/fiscal/documentos"),
        pedir<Documentacao>("/fiscal/documentacao"),
      ]);
      const contribuinteCarregado = c?.dados ?? null;
      setResumo(r);
      setContribuinte(contribuinteCarregado);
      setEstabelecimentos(e?.dados ?? []);
      setRegimes(rg?.dados ?? []);
      setSeries(s?.dados ?? []);
      setDocumentos(d?.dados ?? []);
      setDocumentacao(doc);
      if (contribuinteCarregado) {
        setFormContribuinte({
          denominacao_social: contribuinteCarregado.denominacao_social ?? "",
          nif: contribuinteCarregado.nif ?? "",
          sede_fiscal: contribuinteCarregado.sede_fiscal ?? "",
          endereco: contribuinteCarregado.endereco ?? "",
          regime_iva: contribuinteCarregado.regime_iva ?? "",
          actividade_economica: contribuinteCarregado.actividade_economica ?? "",
        });
      }
    } catch (e) {
      avisos.erro(e instanceof ErroApi ? e.message : "Não foi possível carregar os dados fiscais.");
    } finally {
      setACarregar(false);
    }
  }, [avisos]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const guardarContribuinte = async () => {
    try {
      await pedir("/fiscal/contribuinte", { metodo: "PUT", corpo: formContribuinte });
      avisos.sucesso("Contribuinte fiscal guardado.");
      await carregar();
    } catch (e) {
      avisos.erro(e instanceof ErroApi ? e.message : "Erro ao guardar.");
    }
  };

  const validarInventario = async () => {
    setErroInventario(null);
    setAInventario(true);
    try {
      const r = await pedir<{ dados: InventarioValidacao }>("/fiscal/saft/inventario/validar", {
        metodo: "POST",
        corpo: { dataReferencia: dataInventario },
      });
      setInventario(r.dados);
    } catch (e) {
      setInventario(null);
      setErroInventario(e instanceof ErroApi ? e.message : "Não foi possível validar o inventário.");
    } finally {
      setAInventario(false);
    }
  };

  async function gerarInventario() {
    setErroInventario(null);
    setAInventario(true);
    try {
      const r = await pedir<{
        dados: {
          validacao: InventarioValidacao;
          linhas: InventarioLinha[];
          xml: string;
          ficheiroNome: string;
          totalProdutos: number;
          exportacaoId: string;
        };
      }>("/fiscal/saft/inventario/gerar", {
        metodo: "POST",
        corpo: { dataReferencia: dataInventario },
      });
      const dados = r.dados;
      setInventario({ ...dados.validacao, linhas: dados.linhas });
      const blob = new Blob([dados.xml], { type: "application/xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = dados.ficheiroNome;
      a.click();
      URL.revokeObjectURL(url);
      avisos.sucesso(`Inventário SAF-T gerado (${dados.totalProdutos} produtos). Exportação registada.`);
      await carregar();
    } catch (e) {
      setErroInventario(e instanceof ErroApi ? e.message : "Não foi possível gerar o inventário.");
    } finally {
      setAInventario(false);
    }
  }

  const seloAgtActivo = Boolean(
    contribuinte?.estado_validacao === "validado" && contribuinte?.numero_certificado,
  );

  return (
    <Pagina titulo="Conformidade Fiscal AGT" descricao="Preparação técnica para o regime fiscal angolano (Decreto Presidencial n.º 71/25).">
      <div className="flex flex-wrap gap-2">
        {ABAS.map((a) => {
          const Icone = a.icone;
          return (
            <button
              key={a.chave}
              onClick={() => setAba(a.chave)}
              className={cn(
                "flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium transition",
                aba === a.chave
                  ? "border-sky-500 bg-sky-500/10 text-sky-600 dark:text-sky-400"
                  : "border-line text-muted hover:text-content",
              )}
            >
              <Icone className="h-4 w-4" />
              {a.nome}
            </button>
          );
        })}
      </div>

      {aCarregar && (
        <div className="flex items-center gap-2 text-muted">
          <Loader2 className="h-4 w-4 animate-spin" /> A carregar…
        </div>
      )}

      {aba === "contribuinte" && (
        <Cartao titulo="Cadastro fiscal do contribuinte" descricao="Dados reais e comprováveis da empresa. Nenhum campo é preenchido automaticamente.">
          <div className="grid gap-3 md:grid-cols-2">
            <label className="space-y-1 text-sm">
              <span className="text-muted">Denominação social</span>
              <input className={CAMPO} value={formContribuinte.denominacao_social} onChange={(e) => setFormContribuinte({ ...formContribuinte, denominacao_social: e.target.value })} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="text-muted">NIF</span>
              <input className={CAMPO} value={formContribuinte.nif} onChange={(e) => setFormContribuinte({ ...formContribuinte, nif: e.target.value })} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="text-muted">Sede fiscal</span>
              <input className={CAMPO} value={formContribuinte.sede_fiscal} onChange={(e) => setFormContribuinte({ ...formContribuinte, sede_fiscal: e.target.value })} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="text-muted">Endereço</span>
              <input className={CAMPO} value={formContribuinte.endereco} onChange={(e) => setFormContribuinte({ ...formContribuinte, endereco: e.target.value })} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="text-muted">Regime de IVA</span>
              <input className={CAMPO} value={formContribuinte.regime_iva} onChange={(e) => setFormContribuinte({ ...formContribuinte, regime_iva: e.target.value })} />
            </label>
            <label className="space-y-1 text-sm">
              <span className="text-muted">Actividade económica</span>
              <input className={CAMPO} value={formContribuinte.actividade_economica} onChange={(e) => setFormContribuinte({ ...formContribuinte, actividade_economica: e.target.value })} />
            </label>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <Botao onClick={guardarContribuinte}>Guardar contribuinte</Botao>
            {contribuinte && (
              <span className="text-xs text-muted">
                Software: {contribuinte.software_nome} v{contribuinte.software_versao} · Estado: {contribuinte.estado_validacao}
                {contribuinte.numero_certificado ? ` · Certificado: ${contribuinte.numero_certificado}` : ""}
              </span>
            )}
          </div>

          <div className="mt-6 grid gap-3 md:grid-cols-3">
            <div className="rounded-md border border-line p-3 text-sm">
              <div className="font-medium">Estabelecimentos activos</div>
              <div className="text-2xl font-bold">{resumo?.estabelecimentos_activos ?? 0}</div>
            </div>
            <div className="rounded-md border border-line p-3 text-sm">
              <div className="font-medium">Séries activas</div>
              <div className="text-2xl font-bold">{resumo?.series_activas ?? 0}</div>
            </div>
            <div className="rounded-md border border-line p-3 text-sm">
              <div className="font-medium">Regimes activos</div>
              <div className="text-2xl font-bold">{resumo?.regimes_activos ?? 0}</div>
            </div>
          </div>
        </Cartao>
      )}


      {aba === "series" && (
        <div className="space-y-4">
          <Cartao titulo="Estabelecimentos fiscais" descricao="Locais de emissão por empresa.">
            <ul className="space-y-2 text-sm">
              {estabelecimentos.length === 0 && <li className="text-muted">Nenhum estabelecimento registado.</li>}
              {estabelecimentos.map((e) => (
                <li key={e.id} className="flex items-center justify-between rounded-md border border-line px-3 py-2">
                  <span>{e.codigo} — {e.designacao}{e.endereco ? ` · ${e.endereco}` : ""}</span>
                  <Selo tom={e.activo ? "sucesso" : "neutro"}>{e.activo ? "Activo" : "Inactivo"}</Selo>
                </li>
              ))}
            </ul>
          </Cartao>

          <Cartao titulo="Regimes fiscais" descricao="Taxas, isenções e motivos de não liquidação configuráveis.">
            <ul className="space-y-2 text-sm">
              {regimes.length === 0 && <li className="text-muted">Nenhum regime registado.</li>}
              {regimes.map((r) => (
                <li key={r.id} className="flex items-center justify-between rounded-md border border-line px-3 py-2">
                  <span>{r.codigo} — {r.designacao} · {Number(r.taxa_percentagem).toFixed(2)}%</span>
                  {r.motivo_nao_liquidacao && <span className="text-xs text-muted">{r.motivo_nao_liquidacao}</span>}
                </li>
              ))}
            </ul>
          </Cartao>

          <Cartao titulo="Séries de facturação" descricao="Numeração sequencial por tipo de documento e ano.">
            <ul className="space-y-2 text-sm">
              {series.length === 0 && <li className="text-muted">Nenhuma série registada.</li>}
              {series.map((s) => (
                <li key={s.id} className="flex items-center justify-between rounded-md border border-line px-3 py-2">
                  <span>{s.tipo_documento} · {s.ano} · {s.prefixo} · próximo: {s.proximo_numero}</span>
                  <Selo tom={s.activo ? "sucesso" : "neutro"}>{s.activo ? "Activa" : "Inactiva"}</Selo>
                </li>
              ))}
            </ul>
          </Cartao>
        </div>
      )}

      {aba === "documentos" && (
        <Cartao titulo="Documentos fiscais" descricao="Histórico imutável. Correcções apenas por nota de crédito.">
          <ul className="space-y-2 text-sm">
            {documentos.length === 0 && <li className="text-muted">Nenhum documento emitido.</li>}
            {documentos.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line px-3 py-2">
                <div>
                  <div className="font-medium">{d.tipo} {d.numero ?? "(rascunho)"} {d.serie ? `· série ${d.serie}` : ""}</div>
                  <div className="text-xs text-muted">
                    {d.data_emissao ? dataAO(d.data_emissao) : "—"} · {d.adquirente_nome ?? "sem adquirente"} · {kz(d.total_centavos)}
                  </div>
                </div>
                <Selo tom={TONS_ESTADO[d.estado] ?? "neutro"}>{ETIQUETAS_ESTADO[d.estado] ?? d.estado}</Selo>
              </li>
            ))}
          </ul>
        </Cartao>
      )}

      {aba === "inventario" && (
        <div className="space-y-4">
          <Cartao
            titulo="Inventário SAF-T — pré-visualização técnica"
            descricao="Existências reais calculadas a partir dos movimentos de stock até à data de referência. Não representa certificação nem submissão à AGT."
          >
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
              <label className="space-y-1 text-sm">
                <span className="text-muted">Data de referência</span>
                <input
                  type="date"
                  className={CAMPO}
                  value={dataInventario}
                  max={new Date().toISOString().slice(0, 10)}
                  onChange={(e) => setDataInventario(e.target.value)}
                />
              </label>
              <Botao variante="secundario" carregando={aInventario} onClick={() => void validarInventario()}>
                Validar dados
              </Botao>
              <Botao carregando={aInventario} onClick={() => void gerarInventario()}>
                Gerar e exportar XML
              </Botao>
            </div>

            <p className="mt-3 rounded-md border border-line bg-app px-3 py-2 text-xs text-muted">
              Método de custeio: <strong>CMP</strong> (custo médio ponderado dos lotes em existência) ou{" "}
              <strong>último custo</strong>, conforme a configuração de compras da empresa. Não são criados
              valores, NIF ou quantidades para preencher lacunas.
            </p>

            {erroInventario && (
              <p className="mt-3 rounded-md border border-alert-500/30 bg-alert-50 px-3 py-2 text-sm text-alert-600">
                {erroInventario}
              </p>
            )}

            {inventario && (
              <div className="mt-4 space-y-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-md border border-line p-3 text-sm">
                    <div className="text-muted">Produtos</div>
                    <div className="text-xl font-semibold">{inventario.totalProdutos}</div>
                  </div>
                  <div className="rounded-md border border-line p-3 text-sm">
                    <div className="text-muted">Unidades</div>
                    <div className="text-xl font-semibold">{inventario.totalUnidades}</div>
                  </div>
                  <div className="rounded-md border border-line p-3 text-sm">
                    <div className="text-muted">Valor da existência final</div>
                    <div className="text-xl font-semibold">{kz(inventario.totalValorCentavos)}</div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Selo tom={inventario.ok ? "sucesso" : "erro"}>
                    {inventario.ok ? "Validação sem erros" : `${inventario.erros.length} erro(s)`}
                  </Selo>
                  <span className="text-muted">Data: {dataAO(inventario.dataReferencia)}</span>
                  <span className="text-muted">Método: {inventario.metodoCodigo}</span>
                </div>

                {inventario.erros.length > 0 && (
                  <ul className="list-disc space-y-1 rounded-md border border-alert-500/30 bg-alert-50 px-5 py-3 text-sm text-alert-600">
                    {inventario.erros.map((erro) => <li key={erro}>{erro}</li>)}
                  </ul>
                )}

                {inventario.avisos.length > 0 && (
                  <ul className="list-disc space-y-1 rounded-md border border-amberx-500/30 bg-amberx-50 px-5 py-3 text-xs text-amberx-600">
                    {inventario.avisos.map((aviso) => <li key={aviso}>{aviso}</li>)}
                  </ul>
                )}

                <div className="scroll-suave overflow-x-auto rounded-md border border-line">
                  <table className="min-w-full text-left text-sm">
                    <thead className="bg-surface-2/80 text-[11px] uppercase tracking-[0.06em] text-muted">
                      <tr>
                        <th className="px-3 py-2">Código</th>
                        <th className="px-3 py-2">Descrição</th>
                        <th className="px-3 py-2 text-right">Quantidade</th>
                        <th className="px-3 py-2">Unidade</th>
                        <th className="px-3 py-2 text-right">Custo unitário</th>
                        <th className="px-3 py-2 text-right">Valor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line/70">
                      {inventario.linhas.length === 0 && (
                        <tr><td colSpan={6} className="px-3 py-6 text-center text-muted">Sem existências positivas.</td></tr>
                      )}
                      {inventario.linhas.map((linha) => (
                        <tr key={linha.medicamento_id}>
                          <td className="px-3 py-2 font-mono text-xs">{linha.codigo}</td>
                          <td className="px-3 py-2">{linha.descricao}{linha.dosagem ? ` · ${linha.dosagem}` : ""}</td>
                          <td className="px-3 py-2 text-right">{linha.quantidade}</td>
                          <td className="px-3 py-2">{linha.unidade}</td>
                          <td className="px-3 py-2 text-right">{kz(linha.custo_unitario_centavos)}</td>
                          <td className="px-3 py-2 text-right font-medium">{kz(linha.valor_centavos)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <p className="text-xs text-faint">{inventario.aviso}</p>
              </div>
            )}
          </Cartao>
        </div>
      )}

      {aba === "certificacao" && (
        <div className="space-y-4">
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${
              seloAgtActivo
                ? "border-mint-500/30 bg-mint-50 text-mint-600"
                : "border-line bg-app text-muted"
            }`}
          >
            <div className="flex items-center gap-3">
              <Stamp className="h-8 w-8" aria-hidden="true" />
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em]">Selo AGT</p>
                <p className="font-display text-base font-semibold">Em conformidade com a AGT</p>
                <p className="mt-1 max-w-xl text-xs">
                  {seloAgtActivo
                    ? "Selo activo apenas porque existe estado validado e número de certificado registados."
                    : "Selo desactivado. Só será activado após confirmação documental da certificação ou validação aplicável. O LUGAFARMA não declara certificação antecipada."}
                </p>
              </div>
            </div>
            <Selo tom={seloAgtActivo ? "sucesso" : "neutro"}>
              {seloAgtActivo ? "Activo" : "Desactivado"}
            </Selo>
          </div>

          <Cartao titulo="Estado de validação fiscal" descricao={documentacao?.aviso}>
            <div className="grid gap-3 md:grid-cols-2 text-sm">
              <div><span className="text-muted">Norma:</span> {documentacao?.norma}</div>
              <div><span className="text-muted">Software:</span> {contribuinte?.software_nome} v{contribuinte?.software_versao}</div>
              <div><span className="text-muted">Estado:</span> {contribuinte?.estado_validacao ?? "nao_submetido"}</div>
              <div><span className="text-muted">Certificado:</span> {contribuinte?.numero_certificado ?? "não atribuído"}</div>
              <div><span className="text-muted">Emissão activa:</span> {resumo?.emissao_activa ? "sim" : "não"}</div>
              <div><span className="text-muted">Contribuinte completo:</span> {resumo?.contribuinte_completo ? "sim" : "não"}</div>
            </div>
          </Cartao>

          <Cartao titulo="Implementado" descricao="Requisitos já contemplados no sistema.">
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {(documentacao?.implementado ?? []).map((i) => <li key={i}>{i}</li>)}
            </ul>
          </Cartao>

          <Cartao titulo="Pendente" descricao="Depende de especificação técnica oficial da AGT.">
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {(documentacao?.pendente ?? []).map((i) => <li key={i}>{i}</li>)}
            </ul>
          </Cartao>

          {resumo?.ultimo_documento && (
            <Cartao titulo="Último documento emitido" descricao="Hash de integridade interno (não substitui o código da AGT).">
              <div className="text-sm">
                <div>Número: {resumo.ultimo_documento.numero}</div>
                <div className="break-all text-xs text-muted">Hash: {resumo.ultimo_documento.hash_integridade}</div>
              </div>
            </Cartao>
          )}
        </div>
      )}
    </Pagina>
  );
}
