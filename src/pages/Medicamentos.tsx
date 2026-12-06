import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import { pedir } from "../lib/api";
import { kz } from "../lib/format";
import { calcularPrecoVenda } from "../lib/precificacao";
import RecursoPage, { type CampoFormulario, type PrecificacaoFormulario, type Registro } from "../components/RecursoPage";
import { Alerta, Selo, cn } from "../components/ui";

interface ConfiguracaoPrecificacaoApi {
  lucroPadraoPercentagem: number;
  arredondamentoCentavos: number;
  arredondamentoModo: PrecificacaoFormulario["configuracao"]["arredondamentoModo"];
  percentagensCategoria: Record<string, number>;
  podeAjusteManual: boolean;
}

type FiltroDispensa = "todos" | "com_receita" | "sem_receita" | "pendente";

const FILTROS_DISPENSA: { chave: FiltroDispensa; etiqueta: string }[] = [
  { chave: "todos", etiqueta: "Todos" },
  { chave: "com_receita", etiqueta: "Exigem receita" },
  { chave: "sem_receita", etiqueta: "Não exigem receita" },
  { chave: "pendente", etiqueta: "Classificação pendente" },
];

export default function Medicamentos() {
  const { temPermissao } = useAuth();
  const [categorias, setCategorias] = useState<{ valor: string; etiqueta: string }[]>([]);
  const [precificacao, setPrecificacao] = useState<ConfiguracaoPrecificacaoApi | null>(null);
  const [filtroDispensa, setFiltroDispensa] = useState<FiltroDispensa>("todos");

  useEffect(() => {
    let activo = true;
    pedir<{ dados: Registro[] }>("/categorias")
      .then((resposta) => {
        if (activo) {
          setCategorias(resposta.dados.map((c) => ({ valor: String(c.id), etiqueta: String(c.nome) })));
        }
      })
      .catch(() => setCategorias([]));
    pedir<{ dados: ConfiguracaoPrecificacaoApi }>("/precificacao/configuracao")
      .then((resposta) => {
        if (activo) setPrecificacao(resposta.dados);
      })
      .catch(() => setPrecificacao(null));
    return () => {
      activo = false;
    };
  }, []);

  const filtro = useCallback(
    (item: Registro) => {
      const classificada = Number(item.dispensa_classificada) === 1;
      const exige = Number(item.requer_receita) === 1;
      if (filtroDispensa === "com_receita") return classificada && exige;
      if (filtroDispensa === "sem_receita") return classificada && !exige;
      if (filtroDispensa === "pendente") return !classificada;
      return true;
    },
    [filtroDispensa],
  );

  const campos: CampoFormulario[] = [
    { nome: "nome", etiqueta: "Nome comercial", obrigatorio: true, lugar: "Nome comercial do medicamento" },
    { nome: "dci", etiqueta: "DCI / substância activa", lugar: "Substância activa" },
    { nome: "codigoBarras", etiqueta: "Código de barras", lugar: "7890000000011" },
    { nome: "categoriaId", etiqueta: "Categoria", tipo: "select", opcoes: categorias },
    { nome: "formaFarmaceutica", etiqueta: "Forma farmacêutica", lugar: "Comprimido" },
    { nome: "dosagem", etiqueta: "Dosagem", lugar: "500 mg" },
    { nome: "unidade", etiqueta: "Unidade", lugar: "unidade" },
    { nome: "precoCompraCentavos", etiqueta: "Preço de aquisição (Kz)", tipo: "dinheiro" },
    { nome: "percentagemLucro", etiqueta: "Percentagem de lucro (%)", tipo: "numero" },
    { nome: "precoVendaCentavos", etiqueta: "Preço de venda (Kz)", tipo: "dinheiro" },
    { nome: "ivaPercentagem", etiqueta: "IVA (%)", tipo: "numero" },
    { nome: "stockMinimo", etiqueta: "Stock mínimo", tipo: "numero" },
    { nome: "stockMaximo", etiqueta: "Stock máximo (0 = sem limite)", tipo: "numero" },
    {
      nome: "requerReceita",
      etiqueta: "Tipo de dispensa",
      tipo: "select",
      obrigatorio: true,
      opcoes: [
        { valor: "1", etiqueta: "Exige receita médica" },
        { valor: "0", etiqueta: "Não exige receita médica" },
      ],
      ajuda: "Classificação obrigatória. Só é gravada depois de escolhida por um utilizador autorizado.",
    },
    { nome: "controlado", etiqueta: "Medicamento controlado", tipo: "checkbox" },
    { nome: "categoriaControlo", etiqueta: "Categoria de controlo", lugar: "Psicotrópico / Estupefaciente" },
    { nome: "principioActivo", etiqueta: "Princípio activo", lugar: "Substância activa" },
    { nome: "classificacaoAtc", etiqueta: "Classificação ATC", lugar: "A02BC01" },
    { nome: "categoriaTerapeutica", etiqueta: "Categoria terapêutica", lugar: "Antiulceroso" },
    { nome: "apresentacao", etiqueta: "Apresentação / embalagem", lugar: "Caixa 20 comprimidos" },
    { nome: "concentracao", etiqueta: "Concentração", lugar: "20 mg" },
    { nome: "fabricante", etiqueta: "Fabricante", lugar: "Laboratório" },
    { nome: "laboratorio", etiqueta: "Laboratório", lugar: "Nome do laboratório" },
    { nome: "conservacao", etiqueta: "Requisitos de conservação", tipo: "textarea", lugar: "Conservar abaixo de 25°C, ao abrigo da luz" },
    { nome: "informacaoSeguranca", etiqueta: "Informação de segurança", tipo: "textarea", lugar: "Contraindicações e precauções validadas" },
    { nome: "dataActualizacaoSeguranca", etiqueta: "Data de actualização da segurança", tipo: "data" },
  ];

  return (
    <RecursoPage
      titulo="Medicamentos"
      descricao="Catálogo da empresa com DCI, código de barras, preços em kwanzas, stock mínimo e stock máximo."
      endpoint="/medicamentos"
      singular="Medicamento"
      podeEscrever={temPermissao("medicamentos:escrever")}
      nota={
        <Alerta tom="info">
          O preço de venda é calculado por <strong>acréscimo sobre o custo de aquisição</strong> (markup) e não por
          margem sobre o preço final: preço de venda = preço de aquisição × (1 + percentagem de lucro ÷ 100). A
          percentagem padrão e o arredondamento são definidos em Configuração da empresa.
        </Alerta>
      }
      colunas={[
        {
          chave: "nome",
          titulo: "Medicamento",
          render: (item) => (
            <div>
              <p className="font-medium text-content">{String(item.nome)}</p>
              <p className="text-xs text-muted">
                {item.dci ? String(item.dci) : "DCI não indicada"}
                {item.dosagem ? ` · ${String(item.dosagem)}` : ""}
              </p>
            </div>
          ),
        },
        { chave: "codigo_barras", titulo: "Código de barras", render: (item) => <span className="font-mono text-xs">{item.codigo_barras ? String(item.codigo_barras) : "—"}</span> },
        { chave: "forma_farmaceutica", titulo: "Forma" },
        { chave: "preco_compra_centavos", titulo: "Aquisição", render: (item) => <span className="text-xs text-muted">{kz(Number(item.preco_compra_centavos))}</span> },
        {
          chave: "percentagem_lucro",
          titulo: "Lucro (%)",
          render: (item) => (
            <span className="inline-flex items-center gap-1.5 text-xs">
              {item.percentagem_lucro === null || item.percentagem_lucro === undefined
                ? "Padrão"
                : `${Number(item.percentagem_lucro)}%`}
              {Number(item.preco_ajustado_manualmente) === 1 && <Selo tom="aviso">Manual</Selo>}
            </span>
          ),
        },
        {
          chave: "preco_venda_centavos",
          titulo: "Preço de venda",
          render: (item) => {
            const percentagem = item.percentagem_lucro;
            const calculado =
              precificacao && percentagem !== null && percentagem !== undefined
                ? calcularPrecoVenda(Number(item.preco_compra_centavos), Number(percentagem), {
                    lucroPadraoPercentagem: precificacao.lucroPadraoPercentagem,
                    arredondamentoCentavos: precificacao.arredondamentoCentavos,
                    arredondamentoModo: precificacao.arredondamentoModo,
                  })
                : null;
            const aRever =
              calculado !== null &&
              Number(item.preco_ajustado_manualmente) !== 1 &&
              calculado.precoVendaCentavos !== Number(item.preco_venda_centavos);
            return (
              <span className="inline-flex flex-wrap items-center gap-1.5">
                <span className="font-medium text-content">{kz(Number(item.preco_venda_centavos))}</span>
                {aRever && <Selo tom="aviso">A rever</Selo>}
              </span>
            );
          },
        },
        {
          chave: "lucro_unitario",
          titulo: "Lucro / un.",
          render: (item) => (
            <span className="text-xs text-mint-600">
              {kz(Number(item.preco_venda_centavos) - Number(item.preco_compra_centavos))}
            </span>
          ),
        },
        { chave: "stock_minimo", titulo: "Stock mínimo", render: (item) => <span className="text-xs">{Number(item.stock_minimo)} un.</span> },
        { chave: "stock_maximo", titulo: "Stock máximo", render: (item) => <span className="text-xs">{Number(item.stock_maximo) > 0 ? `${Number(item.stock_maximo)} un.` : "Sem limite"}</span> },
        {
          chave: "requer_receita",
          titulo: "Dispensa",
          render: (item) => {
            if (Number(item.dispensa_classificada) !== 1) return <Selo>Pendente</Selo>;
            return Number(item.requer_receita) === 1
              ? <Selo tom="aviso">Exige receita</Selo>
              : <Selo tom="sucesso">Sem receita</Selo>;
          },
        },
      ]}
      campos={campos}
      filtro={filtro}
      accoesExtra={
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por tipo de dispensa">
          {FILTROS_DISPENSA.map((opcao) => (
            <button
              key={opcao.chave}
              type="button"
              onClick={() => setFiltroDispensa(opcao.chave)}
              aria-pressed={filtroDispensa === opcao.chave}
              className={cn(
                "rounded-md border px-2.5 py-1.5 text-[11px] font-semibold transition",
                filtroDispensa === opcao.chave
                  ? "border-mint-500 bg-mint-500/15 text-mint-600"
                  : "border-line bg-surface-2 text-muted hover:text-content",
              )}
            >
              {opcao.etiqueta}
            </button>
          ))}
        </div>
      }
      precificacao={
        precificacao
          ? {
              campoCompra: "precoCompraCentavos",
              campoPercentagem: "percentagemLucro",
              campoVenda: "precoVendaCentavos",
              campoCategoria: "categoriaId",
              configuracao: {
                lucroPadraoPercentagem: precificacao.lucroPadraoPercentagem,
                arredondamentoCentavos: precificacao.arredondamentoCentavos,
                arredondamentoModo: precificacao.arredondamentoModo,
                percentagensCategoria: precificacao.percentagensCategoria,
              },
              podeAjustarManualmente: precificacao.podeAjusteManual,
            }
          : undefined
      }
    />
  );
}
