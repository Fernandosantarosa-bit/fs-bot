import RecursoPage from "../components/RecursoPage";
import { useAuth } from "../lib/auth";
import { kz } from "../lib/format";
import { Selo } from "../components/ui";

export default function RecursosHumanos() {
  const { temPermissao } = useAuth();
  return (
    <RecursoPage
      titulo="Recursos Humanos"
      descricao="Equipa da farmácia, funções e vencimentos registados nesta filial."
      endpoint="/funcionarios"
      singular="Funcionário"
      podeEscrever={temPermissao("recursos_humanos:escrever")}
      colunas={[
        { chave: "nome", titulo: "Nome" },
        { chave: "funcao", titulo: "Função" },
        { chave: "telefone", titulo: "Telefone" },
        { chave: "admissao", titulo: "Admissão" },
        {
          chave: "salario_centavos",
          titulo: "Salário",
          render: (item) => kz(Number(item.salario_centavos ?? 0)),
        },
        {
          chave: "ativo",
          titulo: "Estado",
          render: (item) => (item.ativo ? <Selo tom="sucesso">Activo</Selo> : <Selo tom="neutro">Inactivo</Selo>),
        },
      ]}
      campos={[
        { nome: "nome", etiqueta: "Nome completo", obrigatorio: true },
        { nome: "funcao", etiqueta: "Função", obrigatorio: true, lugar: "Ex.: Farmacêutico" },
        { nome: "nif", etiqueta: "NIF" },
        { nome: "telefone", etiqueta: "Telefone" },
        { nome: "email", etiqueta: "Email", tipo: "email" },
        { nome: "admissao", etiqueta: "Data de admissão", tipo: "data" },
        { nome: "salario_centavos", etiqueta: "Salário (Kz)", tipo: "dinheiro", lugar: "0,00" },
      ]}
    />
  );
}
