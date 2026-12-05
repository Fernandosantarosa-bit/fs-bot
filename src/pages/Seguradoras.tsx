import RecursoPage from "../components/RecursoPage";
import { useAuth } from "../lib/auth";
import { Selo } from "../components/ui";

export default function Seguradoras() {
  const { temPermissao } = useAuth();
  return (
    <RecursoPage
      titulo="Seguradoras e Comparticipações"
      descricao="Entidades que comparticipam medicamentos e a percentagem padrão aplicada nas vendas."
      endpoint="/seguradoras"
      singular="Seguradora"
      podeEscrever={temPermissao("seguradoras:escrever")}
      colunas={[
        { chave: "nome", titulo: "Seguradora" },
        { chave: "nif", titulo: "NIF" },
        { chave: "telefone", titulo: "Telefone" },
        {
          chave: "percentagem_padrao",
          titulo: "Comparticipação",
          render: (item) => `${Number(item.percentagem_padrao ?? 0).toFixed(0)}%`,
        },
        {
          chave: "ativo",
          titulo: "Estado",
          render: (item) =>
            item.ativo ? <Selo tom="sucesso">Activa</Selo> : <Selo tom="neutro">Inactiva</Selo>,
        },
      ]}
      campos={[
        { nome: "nome", etiqueta: "Nome", obrigatorio: true, lugar: "Ex.: Seguradora Nacional" },
        { nome: "nif", etiqueta: "NIF" },
        { nome: "telefone", etiqueta: "Telefone" },
        { nome: "email", etiqueta: "Email", tipo: "email" },
        { nome: "percentagem_padrao", etiqueta: "Percentagem padrão (%)", tipo: "numero", lugar: "0" },
        { nome: "observacoes", etiqueta: "Observações", tipo: "textarea" },
      ]}
    />
  );
}
