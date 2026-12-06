import { useEffect, useMemo, useState } from "react";
import {
  Bar, CartesianGrid, ComposedChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { ArrowDownRight, ArrowUpRight, Download, FileText, TrendingUp } from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { hojeAo, kz } from "../lib/format";
import CabecalhoImpressao from "../components/CabecalhoImpressao";
import {
  Alerta, Botao, Campo, Carregando, Cartao, Kpi, Pagina, Tabela, Td, Th, Vazio,
} from "../components/ui";

type Preset = "dia" | "semana" | "mes" | "ano" | "intervalo";

interface Indicadores {
  quantidade_vendas: number;
  unidades_vendidas: number;
  receita_produtos_centavos: number;
  desconto_global_centavos: number;
  desconto_linhas_centavos: number;
  receita_centavos: number;
  devolucoes_centavos: number;
  devolucoes_documentos: number;
  devolucoes_custo_centavos: number;
  receita_liquida_centavos: number;
  custo_centavos: number;
  lucro_bruto_centavos: number;
  margem_bruta_percentagem: number;
  despesas_centavos: number;
  despesas_registos: number;
  despesas_pagas_centavos: number;
  despesas_pendentes_centavos: number;
  lucro_liquido_centavos: number;
  margem_liquida_percentagem: number;
  ticket_medio_centavos: number;
}

interface LinhaProduto {
  medicamento_id: string;
  nome: string;
  dosagem: string | null;
  qtd_vendida: number;
  desconto_centavos: number;
  receita_centavos: number;
  custo_centavos: number;
  lucro_centavos: number;
  margem_percentagem: number;
}

interface LinhaCategoria extends Omit<LinhaProduto, "medicamento_id" | "nome" | "dosagem" | "desconto_centavos"> {
  categoria: string;
}

interface Resposta {
  periodo: { desde: string; ate: string; dias: number; granularidade: "dia" | "mes" };
  indicadores: Indicadores;
  reconciliacao: {
    receita_cabecalhos_centavos: number;
    soma_linhas_centavos: number;
    desconto_global_centavos: number;
    diferenca_centavos: number;
    vendas_sem_custo_centavos: number;
  };
  tem_dados: boolean;
  serie: { chave: string; etiqueta: string; documentos: number; receita_centavos: number; custo_centavos: number; lucro_bruto_centavos: number; despesas_centavos: number }[];
  mensal: { mes: string; etiqueta: string; receita_centavos: number; custo_centavos: number; lucro_bruto_centavos: number }[];
  produtos: LinhaProduto[];
  categorias: LinhaCategoria[];
  despesas_por_categoria: { categoria: string; registos: number; total_centavos: number; pagas_centavos: number; pendentes_centavos: number }[];
}

function iso(data: Date) {
  return data.toISOString().slice(0, 10);
}

function intervaloDoPreset(preset: Preset, desdeActual: string, ateActual: string) {
  const hoje = hojeAo();
  const referencia = new Date(`${hoje}T00:00:00Z`);
  switch (preset) {
    case "dia":
      return { desde: hoje, ate: hoje };
    case "semana": {
      const deslocamento = (referencia.getUTCDay() + 6) % 7;
      const inicio = new Date(referencia);
      inicio.setUTCDate(referencia.getUTCDate() - deslocamento);
      return { desde: iso(inicio), ate: hoje };
    }
    case "mes":
      return { desde: `${hoje.slice(0, 7)}-01`, ate: hoje };
    case "ano":
      return { desde: `${hoje.slice(0, 4)}-01-01`, ate: hoje };
    default:
      return { desde: desdeActual, ate: ateActual };
  }
}

function baixarCSV(nome: string, linhas: (string | number)[][]) {
  const conteudo = "\uFEFF" + linhas
    .map((linha) => linha.map((celula) => `"${String(celula).replace(/"/g, '""')}"`).join(";"))
    .join("\r\n");
  const url = URL.createObjectURL(new Blob([conteudo], { type: "text/csv;charset=utf-8;" }));
  const ligacao = document.createElement("a");
  ligacao.href = url;
  ligacao.download = nome;
  document.body.appendChild(ligacao);
  ligacao.click();
  ligacao.remove();
  URL.revokeObjectURL(url);
}

const valorPercentagem = (valor: number) => `${valor.toFixed(2).replace(".", ",")}%`;

export default function Lucros() {
  const { sessao } = useAuth();
  const [preset, setPreset] = useState<Preset>("mes");
  const [desde, setDesde] = useState(() => `${hojeAo().slice(0, 7)}-01`);
  const [ate, setAte] = useState(hojeAo);
  const [dados, setDados] = useState<Resposta | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let activo = true;
    setCarregando(true);
    setErro(null);
    pedir<Resposta>(`/relatorios/lucros?desde=${encodeURIComponent(desde)}&ate=${encodeURIComponent(ate)}`)
      .then((resposta) => { if (activo) setDados(resposta); })
      .catch((falha) => {
        if (!activo) return;
        setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar o relatório de lucros.");
        setDados(null);
      })
      .finally(() => { if (activo) setCarregando(false); });
    return () => { activo = false; };
  }, [desde, ate, sessao?.filial_id]);

  const aplicarPreset = (opcao: Preset) => {
    setPreset(opcao);
    if (opcao === "intervalo") return;
    const novo = intervaloDoPreset(opcao, desde, ate);
    setDesde(novo.desde);
    setAte(novo.ate);
  };

  const indicadores = dados?.indicadores;
  const lucroPositivo = (indicadores?.lucro_liquido_centavos ?? 0) >= 0;

  const serie = useMemo(
    () => (dados?.serie ?? []).map((linha) => ({
      ...linha,
      receita: linha.receita_centavos / 100,
      custo: linha.custo_centavos / 100,
      lucro: linha.lucro_bruto_centavos / 100,
      despesas: linha.despesas_centavos / 100,
    })),
    [dados],
  );

  const mensal = useMemo(
    () => (dados?.mensal ?? []).map((linha) => ({
      ...linha,
      receita: linha.receita_centavos / 100,
      lucro: linha.lucro_bruto_centavos / 100,
    })),
    [dados],
  );

  const exportarExcel = () => {
    if (!dados || !indicadores) return;
    const linhas: (string | number)[][] = [
      ["Lucros e Rentabilidade", `${desde} a ${ate}`],
      [],
      ["Indicador", "Valor (Kz)"],
      ["Receita das vendas", indicadores.receita_centavos / 100],
      ["Descontos concedidos", indicadores.desconto_global_centavos / 100],
      ["Devoluções de venda", indicadores.devolucoes_centavos / 100],
      ["Receita líquida", indicadores.receita_liquida_centavos / 100],
      ["Custo dos lotes dispensados", indicadores.custo_centavos / 100],
      ["Lucro bruto", indicadores.lucro_bruto_centavos / 100],
      ["Margem bruta (%)", indicadores.margem_bruta_percentagem],
      ["Despesas pagas", indicadores.despesas_pagas_centavos / 100],
      ["Despesas pendentes", indicadores.despesas_pendentes_centavos / 100],
      ["Lucro líquido", indicadores.lucro_liquido_centavos / 100],
      ["Margem líquida (%)", indicadores.margem_liquida_percentagem],
      [],
      ["Produto", "Dosagem", "Unidades", "Receita (Kz)", "Custo (Kz)", "Lucro (Kz)", "Margem (%)"],
      ...dados.produtos.map((p) => [
        p.nome, p.dosagem ?? "", p.qtd_vendida,
        p.receita_centavos / 100, p.custo_centavos / 100, p.lucro_centavos / 100, p.margem_percentagem,
      ]),
      [],
      ["Período", "Receita (Kz)", "Custo (Kz)", "Lucro bruto (Kz)", "Despesas (Kz)"],
      ...dados.serie.map((s) => [
        s.chave, s.receita_centavos / 100, s.custo_centavos / 100, s.lucro_bruto_centavos / 100, s.despesas_centavos / 100,
      ]),
    ];
    baixarCSV(`lucros-${desde}-a-${ate}.csv`, linhas);
  };

  return (
    <Pagina
      titulo="Lucros e Rentabilidade"
      descricao="Resultado real da farmácia: vendas, custo dos lotes dispensados, devoluções, descontos e despesas operacionais."
      accoes={(
        <div className="flex flex-wrap gap-2">
          <Botao variante="secundario" icone={<Download className="h-4 w-4" />} onClick={exportarExcel} disabled={!dados?.tem_dados}>
            Excel
          </Botao>
          <Botao variante="secundario" icone={<FileText className="h-4 w-4" />} onClick={() => window.print()} disabled={!dados?.tem_dados}>
            PDF
          </Botao>
        </div>
      )}
    >
      <div className="sem-impressao space-y-5">
        {erro && <Alerta>{erro}</Alerta>}

        <Cartao titulo="Período" descricao="Escolha o intervalo a analisar. Os totais usam os movimentos reais registados.">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-wrap gap-1 rounded-md bg-surface-3 p-1 text-xs font-medium">
              {([
                ["dia", "Dia"], ["semana", "Semana"], ["mes", "Mês"], ["ano", "Ano"], ["intervalo", "Intervalo"],
              ] as [Preset, string][]).map(([opcao, etiqueta]) => (
                <button
                  key={opcao}
                  type="button"
                  onClick={() => aplicarPreset(opcao)}
                  className={`rounded px-3 py-1.5 transition ${preset === opcao ? "bg-surface text-content shadow-sm" : "text-muted hover:text-content"}`}
                >
                  {etiqueta}
                </button>
              ))}
            </div>
            <div className="w-40">
              <Campo
                etiqueta="Desde"
                type="date"
                value={desde}
                max={ate}
                onChange={(evento) => { setPreset("intervalo"); setDesde(evento.target.value); }}
              />
            </div>
            <div className="w-40">
              <Campo
                etiqueta="Até"
                type="date"
                value={ate}
                min={desde}
                onChange={(evento) => { setPreset("intervalo"); setAte(evento.target.value); }}
              />
            </div>
            {dados && (
              <p className="pb-2 text-xs text-faint">
                {dados.periodo.dias} {dados.periodo.dias === 1 ? "dia" : "dias"} · série {dados.periodo.granularidade === "mes" ? "mensal" : "diária"}
              </p>
            )}
          </div>
        </Cartao>

        {carregando && !dados ? (
          <Carregando />
        ) : !dados ? (
          <Vazio titulo="Sem relatório" descricao="Não foi possível obter os indicadores para este período." icone={<TrendingUp className="h-5 w-5" />} />
        ) : !dados.tem_dados ? (
          <Vazio
            titulo="Sem movimentos no período"
            descricao={`Não existem vendas, devoluções ou despesas entre ${desde.split("-").reverse().join("/")} e ${ate.split("-").reverse().join("/")}. Ajuste o período para ver indicadores reais — não são apresentados valores estimados.`}
            icone={<TrendingUp className="h-5 w-5" />}
          />
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Kpi etiqueta="Receita líquida" valor={kz(indicadores?.receita_liquida_centavos)} detalhe={`${indicadores?.quantidade_vendas ?? 0} vendas · ${kz(indicadores?.ticket_medio_centavos)} médio`} icone={<TrendingUp className="h-4 w-4" />} tom="navy" />
              <Kpi etiqueta="Custo dos lotes" valor={kz(indicadores?.custo_centavos)} detalhe="Custo real dos lotes dispensados" tom="sky" />
              <Kpi etiqueta="Lucro bruto" valor={kz(indicadores?.lucro_bruto_centavos)} detalhe={`Margem ${valorPercentagem(indicadores?.margem_bruta_percentagem ?? 0)}`} tom="mint" />
              <Kpi etiqueta="Lucro líquido" valor={kz(indicadores?.lucro_liquido_centavos)} detalhe={`Margem ${valorPercentagem(indicadores?.margem_liquida_percentagem ?? 0)}`} tom={lucroPositivo ? "mint" : "amber"} />
            </div>

            <Cartao
              titulo="Como os números fecham"
              descricao="Cada linha vem dos registos de vendas, lotes, devoluções e despesas do período."
            >
              <dl className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
                {[
                  ["Vendas a preço de tabela", indicadores?.receita_produtos_centavos],
                  ["Descontos concedidos", indicadores?.desconto_global_centavos],
                  ["Receita das vendas", indicadores?.receita_centavos],
                  ["Devoluções registadas", indicadores?.devolucoes_centavos],
                  ["Receita líquida", indicadores?.receita_liquida_centavos],
                  ["Custo dos lotes dispensados", indicadores?.custo_centavos],
                  ["Lucro bruto", indicadores?.lucro_bruto_centavos],
                  ["Despesas pagas", indicadores?.despesas_pagas_centavos],
                  ["Despesas pendentes", indicadores?.despesas_pendentes_centavos],
                  ["Despesas totais", indicadores?.despesas_centavos],
                  ["Lucro líquido", indicadores?.lucro_liquido_centavos],
                ].map(([etiqueta, valor]) => (
                  <div key={String(etiqueta)} className="flex items-baseline justify-between gap-3 border-b border-line/60 py-1.5">
                    <dt className="text-muted">{etiqueta}</dt>
                    <dd className={`font-mono text-sm ${Number(valor) < 0 ? "text-alert-600" : "text-content"}`}>{kz(Number(valor ?? 0))}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-faint">
                <span className="inline-flex items-center gap-1">
                  {lucroPositivo ? <ArrowUpRight className="h-3.5 w-3.5 text-mint-600" /> : <ArrowDownRight className="h-3.5 w-3.5 text-alert-600" />}
                  {lucroPositivo ? "Resultado positivo" : "Resultado negativo"} no período
                </span>
                <span>·</span>
                <span>{indicadores?.unidades_vendidas ?? 0} unidades vendidas</span>
                <span>·</span>
                <span>{indicadores?.devolucoes_documentos ?? 0} devoluções</span>
                {dados.reconciliacao.diferenca_centavos !== 0 && (
                  <>
                    <span>·</span>
                    <span className="text-alert-600">
                      Diferença de {kz(dados.reconciliacao.diferenca_centavos)} entre cabeçalhos e linhas
                    </span>
                  </>
                )}
                {dados.reconciliacao.vendas_sem_custo_centavos > 0 && (
                  <>
                    <span>·</span>
                    <span className="text-amberx-600">
                      {kz(dados.reconciliacao.vendas_sem_custo_centavos)} vendidos sem lote associado (custo não contabilizado)
                    </span>
                  </>
                )}
              </div>
            </Cartao>

            <div className="grid gap-4 xl:grid-cols-2">
              <Cartao titulo="Evolução do resultado" descricao={`Receita, custo e despesas por ${dados.periodo.granularidade === "mes" ? "mês" : "dia"}`}>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={serie}>
                      <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-line" />
                      <XAxis dataKey="etiqueta" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} tickFormatter={(valor) => (Number(valor) >= 1000 ? `${Math.round(Number(valor) / 1000)}k` : `${Math.round(Number(valor))}`)} />
                      <Tooltip formatter={(valor) => kz(Number(valor) * 100)} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="receita" name="Receita" fill="#0f766e" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="custo" name="Custo" fill="#94a3b8" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="lucro" name="Lucro bruto" fill="#0284c7" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="despesas" name="Despesas" fill="#f59e0b" radius={[3, 3, 0, 0]} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </Cartao>

              <Cartao titulo="Comparação mensal" descricao="Últimos seis meses até ao fim do período">
                <div className="h-64">
                  {mensal.length === 0 ? (
                    <Vazio titulo="Sem histórico" descricao="Ainda não existem meses com vendas." />
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={mensal}>
                        <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-line" />
                        <XAxis dataKey="etiqueta" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} tickFormatter={(valor) => (Number(valor) >= 1000 ? `${Math.round(Number(valor) / 1000)}k` : `${Math.round(Number(valor))}`)} />
                        <Tooltip formatter={(valor) => kz(Number(valor) * 100)} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="receita" name="Receita" fill="#0f766e" radius={[3, 3, 0, 0]} />
                        <Bar dataKey="lucro" name="Lucro bruto" fill="#0284c7" radius={[3, 3, 0, 0]} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </Cartao>
            </div>

            <Cartao titulo="Rentabilidade por produto" descricao="Receita e custo calculados linha a linha pelo lote dispensado. Os descontos globais da venda aparecem na reconciliação acima, não em cada produto.">
              <Tabela
                vazio={dados.produtos.length === 0}
                cabecalho={(
                  <tr>
                    <Th>Produto</Th>
                    <Th className="text-right">Unid.</Th>
                    <Th className="text-right">Receita</Th>
                    <Th className="text-right">Custo</Th>
                    <Th className="text-right">Lucro</Th>
                    <Th className="text-right">Margem</Th>
                  </tr>
                )}
              >
                {dados.produtos.map((linha) => (
                  <tr key={linha.medicamento_id}>
                    <Td>
                      <span className="font-medium text-content">{linha.nome}</span>
                      {linha.dosagem && <span className="ml-1 text-xs text-faint">{linha.dosagem}</span>}
                    </Td>
                    <Td className="text-right font-mono text-xs">{linha.qtd_vendida}</Td>
                    <Td className="text-right font-mono text-xs">{kz(linha.receita_centavos)}</Td>
                    <Td className="text-right font-mono text-xs">{kz(linha.custo_centavos)}</Td>
                    <Td className={`text-right font-mono text-xs ${linha.lucro_centavos < 0 ? "text-alert-600" : "text-content"}`}>{kz(linha.lucro_centavos)}</Td>
                    <Td className="text-right font-mono text-xs">{valorPercentagem(linha.margem_percentagem)}</Td>
                  </tr>
                ))}
              </Tabela>
            </Cartao>

            <div className="grid gap-4 xl:grid-cols-2">
              <Cartao titulo="Por categoria" descricao="Contribuição de cada categoria para o lucro bruto">
                <Tabela
                  vazio={dados.categorias.length === 0}
                  cabecalho={(
                    <tr>
                      <Th>Categoria</Th>
                      <Th className="text-right">Receita</Th>
                      <Th className="text-right">Lucro</Th>
                      <Th className="text-right">Margem</Th>
                    </tr>
                  )}
                >
                  {dados.categorias.map((linha) => (
                    <tr key={linha.categoria}>
                      <Td className="text-xs">{linha.categoria}</Td>
                      <Td className="text-right font-mono text-xs">{kz(linha.receita_centavos)}</Td>
                      <Td className="text-right font-mono text-xs">{kz(linha.lucro_centavos)}</Td>
                      <Td className="text-right font-mono text-xs">{valorPercentagem(linha.margem_percentagem)}</Td>
                    </tr>
                  ))}
                </Tabela>
              </Cartao>

              <Cartao titulo="Despesas pagas e pendentes" descricao="Registos da tesouraria no período, por categoria">
                <Tabela
                  vazio={dados.despesas_por_categoria.length === 0}
                  cabecalho={(
                    <tr>
                      <Th>Categoria</Th>
                      <Th className="text-right">Pago</Th>
                      <Th className="text-right">Pendente</Th>
                    </tr>
                  )}
                >
                  {dados.despesas_por_categoria.map((linha) => (
                    <tr key={linha.categoria}>
                      <Td className="text-xs">{linha.categoria}</Td>
                      <Td className="text-right font-mono text-xs">{kz(linha.pagas_centavos)}</Td>
                      <Td className={`text-right font-mono text-xs ${linha.pendentes_centavos > 0 ? "text-amberx-600" : "text-content"}`}>{kz(linha.pendentes_centavos)}</Td>
                    </tr>
                  ))}
                </Tabela>
              </Cartao>
            </div>
          </>
        )}
      </div>

      {dados?.tem_dados && indicadores && (
        <div className="recibo-impressao recibo-a4 hidden bg-white text-black print:block">
          <CabecalhoImpressao titulo="Lucros e Rentabilidade" />
          <p className="mb-4 text-xs">
            Período: {desde.split("-").reverse().join("/")} a {ate.split("-").reverse().join("/")} · {indicadores.quantidade_vendas} vendas · {indicadores.unidades_vendidas} unidades
          </p>
          <table className="mb-4 w-full border-collapse text-xs">
            <tbody>
              {[
                ["Receita das vendas", indicadores.receita_centavos],
                ["Descontos concedidos", indicadores.desconto_global_centavos],
                ["Devoluções", indicadores.devolucoes_centavos],
                ["Receita líquida", indicadores.receita_liquida_centavos],
                ["Custo dos lotes dispensados", indicadores.custo_centavos],
                ["Lucro bruto", indicadores.lucro_bruto_centavos],
                ["Margem bruta", null],
                ["Despesas pagas", indicadores.despesas_pagas_centavos],
                ["Despesas pendentes", indicadores.despesas_pendentes_centavos],
                ["Lucro líquido", indicadores.lucro_liquido_centavos],
              ].map(([etiqueta, valor]) => (
                <tr key={String(etiqueta)} className="border-b border-black/15">
                  <td className="py-1">{etiqueta}</td>
                  <td className="py-1 text-right">
                    {valor === null ? valorPercentagem(indicadores.margem_bruta_percentagem) : kz(Number(valor))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-black">
                <th className="py-1 text-left">Produto</th>
                <th className="py-1 text-right">Unid.</th>
                <th className="py-1 text-right">Receita</th>
                <th className="py-1 text-right">Custo</th>
                <th className="py-1 text-right">Lucro</th>
              </tr>
            </thead>
            <tbody>
              {dados.produtos.map((linha) => (
                <tr key={linha.medicamento_id} className="border-b border-black/10">
                  <td className="py-1">{linha.nome}{linha.dosagem ? ` ${linha.dosagem}` : ""}</td>
                  <td className="py-1 text-right">{linha.qtd_vendida}</td>
                  <td className="py-1 text-right">{kz(linha.receita_centavos)}</td>
                  <td className="py-1 text-right">{kz(linha.custo_centavos)}</td>
                  <td className="py-1 text-right">{kz(linha.lucro_centavos)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Pagina>
  );
}
