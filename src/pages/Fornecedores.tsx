import { useAuth } from "../lib/auth";
import RecursoPage from "../components/RecursoPage";

export default function Fornecedores() {
  const { temPermissao } = useAuth();
  return (
    <RecursoPage
      titulo="Fornecedores"
      descricao="Cadastro completo dos parceiros de compra: identificação fiscal, contactos, condições e prazos."
      endpoint="/fornecedores"
      singular="Fornecedor"
      podeEscrever={temPermissao("fornecedores:escrever")}
      colunas={[
        { chave: "nome", titulo: "Fornecedor", render: (item) => <span className="font-medium text-content">{String(item.nome)}</span> },
        { chave: "razao_social", titulo: "Razão social", render: (item) => (item.razao_social ? String(item.razao_social) : "—") },
        { chave: "nif", titulo: "NIF", render: (item) => (item.nif ? String(item.nif) : "—") },
        { chave: "telefone", titulo: "Telefone", render: (item) => (item.telefone ? String(item.telefone) : "—") },
        { chave: "pessoa_contacto", titulo: "Contacto", render: (item) => (item.pessoa_contacto ? String(item.pessoa_contacto) : "—") },
        { chave: "condicoes_pagamento", titulo: "Condições", render: (item) => (item.condicoes_pagamento ? String(item.condicoes_pagamento) : "—") },
        { chave: "pais", titulo: "País", render: (item) => (item.pais ? String(item.pais) : "—") },
      ]}
      campos={[
        { nome: "nome", etiqueta: "Nome comercial", obrigatorio: true },
        { nome: "razaoSocial", etiqueta: "Razão social" },
        { nome: "nif", etiqueta: "NIF", ajuda: "O NIF não pode repetir-se na mesma empresa." },
        { nome: "telefone", etiqueta: "Telefone principal" },
        { nome: "telefoneContacto", etiqueta: "Telefone do contacto" },
        { nome: "email", etiqueta: "E-mail", tipo: "email" },
        { nome: "endereco", etiqueta: "Endereço" },
        { nome: "pais", etiqueta: "País", lugar: "Angola" },
        { nome: "pessoaContacto", etiqueta: "Pessoa de contacto" },
        { nome: "condicoesPagamento", etiqueta: "Condições de pagamento", lugar: "30 dias" },
        { nome: "prazoEntregaDias", etiqueta: "Prazo habitual de entrega (dias)", tipo: "numero" },
        { nome: "observacoes", etiqueta: "Observações", tipo: "textarea" },
      ]}
      nota={
        <p className="text-xs text-muted">
          O saldo em dívida e o histórico de compras são calculados a partir das facturas e pagamentos reais
          no módulo <span className="font-medium text-content">Compras</span>.
        </p>
      }
    />
  );
}
