import { useEffect, useState } from "react";
import { useAuth } from "../lib/auth";
import { pedir } from "../lib/api";
import { kz } from "../lib/format";
import RecursoPage, { type CampoFormulario, type Registro } from "../components/RecursoPage";
import { Selo } from "../components/ui";

export default function Medicamentos() {
  const { temPermissao } = useAuth();
  const [categorias, setCategorias] = useState<{ valor: string; etiqueta: string }[]>([]);

  useEffect(() => {
    pedir<{ dados: Registro[] }>("/categorias")
      .then((resposta) => setCategorias(resposta.dados.map((c) => ({ valor: String(c.id), etiqueta: String(c.nome) }))))
      .catch(() => setCategorias([]));
  }, []);

  const campos: CampoFormulario[] = [
    { nome: "nome", etiqueta: "Nome comercial", obrigatorio: true, lugar: "Nome comercial do medicamento" },
    { nome: "dci", etiqueta: "DCI / substância activa", lugar: "Substância activa" },
    { nome: "codigoBarras", etiqueta: "Código de barras", lugar: "7890000000011" },
    { nome: "categoriaId", etiqueta: "Categoria", tipo: "select", opcoes: categorias },
    { nome: "formaFarmaceutica", etiqueta: "Forma farmacêutica", lugar: "Comprimido" },
    { nome: "dosagem", etiqueta: "Dosagem", lugar: "500 mg" },
    { nome: "unidade", etiqueta: "Unidade", lugar: "unidade" },
    { nome: "precoCompraCentavos", etiqueta: "Preço de compra (Kz)", tipo: "dinheiro" },
    { nome: "precoVendaCentavos", etiqueta: "Preço de venda (Kz)", tipo: "dinheiro" },
    { nome: "ivaPercentagem", etiqueta: "IVA (%)", tipo: "numero" },
    { nome: "stockMinimo", etiqueta: "Stock mínimo", tipo: "numero" },
    { nome: "stockMaximo", etiqueta: "Stock máximo (0 = sem limite)", tipo: "numero" },
    { nome: "requerReceita", etiqueta: "Exige receita médica", tipo: "checkbox" },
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
        { chave: "classificacao_atc", titulo: "ATC", render: (item) => <span className="font-mono text-xs">{item.classificacao_atc ? String(item.classificacao_atc) : "—"}</span> },
        { chave: "categoria_terapeutica", titulo: "Categoria terapêutica", render: (item) => (item.categoria_terapeutica ? String(item.categoria_terapeutica) : "—") },
        { chave: "conservacao", titulo: "Conservação", render: (item) => (item.conservacao ? String(item.conservacao) : "—") },
        { chave: "preco_venda_centavos", titulo: "Preço de venda", render: (item) => <span className="font-medium text-content">{kz(Number(item.preco_venda_centavos))}</span> },
        { chave: "stock_minimo", titulo: "Stock mínimo", render: (item) => <span className="text-xs">{Number(item.stock_minimo)} un.</span> },
        { chave: "stock_maximo", titulo: "Stock máximo", render: (item) => <span className="text-xs">{Number(item.stock_maximo) > 0 ? `${Number(item.stock_maximo)} un.` : "Sem limite"}</span> },
        { chave: "requer_receita", titulo: "Receita", render: (item) => (Number(item.requer_receita) === 1 ? <Selo tom="aviso">Sim</Selo> : <Selo>Não</Selo>) },
      ]}
      campos={campos}
      nota={null}
    />
  );
}
