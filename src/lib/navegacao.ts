import {
  BarChart3,
  TrendingUp,
  FileWarning, BookOpen, Boxes, Building2, CalendarClock, ClipboardPlus, HelpCircle, LayoutDashboard,
  Pill, ReceiptText, ScanLine, Send, Settings2, ShieldAlert, ShieldCheck, ShoppingCart, Sparkles,
  Tag, Truck, Upload, UserCog, Users, Wallet, BadgeCheck, Tags, CreditCard,
} from "lucide-react";

export interface Modulo {
  para: string;
  etiqueta: string;
  icone: typeof LayoutDashboard;
  permissao: string;
  fim?: boolean;
  destaque?: boolean;
}

export interface Grupo {
  grupo: string;
  itens: Modulo[];
}

/**
 * Navegação do LUGAFARMA 1.0.
 *
 * A sequência principal segue a ordem oficial da gestão: Dashboard, Vendas/POS,
 * catálogo e stock, clínica, financeiro, gestão e configurações. Os módulos
 * complementares ficam agrupados no fim, sem perder o acesso existente.
 */
export const NAVEGACAO: Grupo[] = [
  {
    grupo: "Visão geral",
    itens: [
      { para: "/app", etiqueta: "Painel de Controlo", icone: LayoutDashboard, permissao: "dashboard:ler", fim: true },
      { para: "/ajuda", etiqueta: "Centro de Apoio", icone: HelpCircle, permissao: "dashboard:ler" },
    ],
  },
  {
    grupo: "Vendas e POS",
    itens: [
      { para: "/app/pos", etiqueta: "Ponto de Venda (POS)", icone: ScanLine, permissao: "pos:escrever", destaque: true },
      { para: "/app/vendas", etiqueta: "Vendas", icone: Tag, permissao: "vendas:ler" },
      { para: "/app/ocorrencias", etiqueta: "Ocorrências de Vendas", icone: FileWarning, permissao: "vendas:ocorrencias:ler" },
    ],
  },
  {
    grupo: "Produtos e stock",
    itens: [
      { para: "/app/medicamentos", etiqueta: "Medicamentos e Produtos", icone: Pill, permissao: "medicamentos:ler" },
      { para: "/app/stock", etiqueta: "Gestão de Stock", icone: Boxes, permissao: "stock:ler" },
      { para: "/app/stock-control", etiqueta: "Stock Control", icone: ShieldAlert, permissao: "stock:ler" },
      { para: "/app/lotes", etiqueta: "Lotes e Validades", icone: CalendarClock, permissao: "lotes:ler" },
      { para: "/app/compras", etiqueta: "Compras", icone: ShoppingCart, permissao: "compras:ler" },
      { para: "/app/fornecedores", etiqueta: "Fornecedores", icone: Truck, permissao: "fornecedores:ler" },
    ],
  },
  {
    grupo: "Clínica",
    itens: [
      { para: "/app/clientes", etiqueta: "Clientes e Pacientes", icone: Users, permissao: "clientes:ler" },
      { para: "/app/receitas", etiqueta: "Receitas Médicas", icone: ClipboardPlus, permissao: "receitas:ler" },
    ],
  },
  {
    grupo: "Financeiro",
    itens: [
      { para: "/app/faturacao", etiqueta: "Facturação", icone: ReceiptText, permissao: "faturacao:ler" },
      { para: "/app/facturas", etiqueta: "Histórico de facturas", icone: ReceiptText, permissao: "fiscal:ler" },
      { para: "/app/tesouraria", etiqueta: "Tesouraria", icone: Wallet, permissao: "tesouraria:ler" },
      { para: "/app/contabilidade", etiqueta: "Contabilidade", icone: BookOpen, permissao: "contabilidade:ler" },
    ],
  },
  {
    grupo: "Comunicação",
    itens: [
      { para: "/app/mensagens-admin", etiqueta: "Mensagens da Administração", icone: Send, permissao: "dashboard:ler" },
    ],
  },
  {
    grupo: "Gestão",
    itens: [
      { para: "/app/rh", etiqueta: "Recursos Humanos", icone: UserCog, permissao: "recursos_humanos:ler" },
      { para: "/app/relatorios", etiqueta: "Relatórios e Análises", icone: BarChart3, permissao: "relatorios:ler" },
      { para: "/app/lucros", etiqueta: "Lucros e Rentabilidade", icone: TrendingUp, permissao: "relatorios:ler" },
      { para: "/app/configuracoes", etiqueta: "Configurações e Segurança", icone: Settings2, permissao: "empresas:ler" },
      { para: "/app/assinatura", etiqueta: "Assinatura e planos", icone: CreditCard, permissao: "configuracoes:ler" },
    ],
  },
  {
    grupo: "Outros módulos",
    itens: [
      { para: "/app/caixa", etiqueta: "Caixa e pagamentos", icone: Wallet, permissao: "caixa:ler" },
      { para: "/app/categorias", etiqueta: "Categorias", icone: Tags, permissao: "categorias:ler" },
      { para: "/app/controlados", etiqueta: "Medicamentos Controlados", icone: ShieldAlert, permissao: "controlados:ler" },
      { para: "/app/seguradoras", etiqueta: "Seguradoras e Comparticipações", icone: BadgeCheck, permissao: "seguradoras:ler" },
      { para: "/app/conformidade-fiscal", etiqueta: "Conformidade Fiscal AGT", icone: ShieldCheck, permissao: "fiscal:ler" },
      { para: "/app/filiais", etiqueta: "Filiais e Farmácias", icone: Building2, permissao: "filiais:ler" },
      { para: "/app/ia", etiqueta: "LUGAFARMA IA", icone: Sparkles, permissao: "ia:ler", destaque: true },
      { para: "/app/assistente", etiqueta: "Assistente IA Universal", icone: Sparkles, permissao: "ia:ler" },
      { para: "/app/importacao", etiqueta: "Importação de Dados", icone: Upload, permissao: "importacao:escrever" },
      { para: "/app/utilizadores", etiqueta: "Utilizadores e Acessos", icone: UserCog, permissao: "utilizadores:ler" },
      { para: "/app/auditoria", etiqueta: "Auditoria", icone: ShieldCheck, permissao: "auditoria:ler" },
    ],
  },
];
