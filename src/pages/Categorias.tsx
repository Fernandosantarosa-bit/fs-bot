import { useAuth } from "../lib/auth";
import { dataAO } from "../lib/format";
import RecursoPage from "../components/RecursoPage";
import { Selo } from "../components/ui";

export default function Categorias() {
  const { temPermissao } = useAuth();
  return (
    <RecursoPage
      titulo="Categorias farmacêuticas"
      descricao="Organize o catálogo por família terapêutica ou tipo de produto."
      endpoint="/categorias"
      singular="Categoria"
      podeEscrever={temPermissao("categorias:escrever")}
      colunas={[
        { chave: "nome", titulo: "Categoria", render: (item) => <span className="font-medium text-content">{String(item.nome)}</span> },
        { chave: "descricao", titulo: "Descrição" },
        { chave: "criado_em", titulo: "Criada em", render: (item) => <span className="text-xs text-muted">{dataAO(String(item.criado_em ?? ""))}</span> },
        { chave: "ativo", titulo: "Estado", render: (item) => (Number(item.ativo) === 1 ? <Selo tom="sucesso">Activa</Selo> : <Selo>Inactiva</Selo>) },
      ]}
      campos={[
        { nome: "nome", etiqueta: "Nome da categoria", obrigatorio: true, lugar: "Analgésicos" },
        { nome: "descricao", etiqueta: "Descrição", tipo: "textarea" },
        {
          nome: "margemPercentagem",
          etiqueta: "Percentagem de lucro padrão (%)",
          tipo: "numero",
          ajuda: "Acréscimo sobre o custo aplicado aos novos produtos desta categoria. 0 usa a percentagem padrão da empresa.",
        },
      ]}
    />
  );
}
