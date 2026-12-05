export interface ClienteCRM {
  id: string;
  nome: string;
  codigo_cliente: string | null;
  tipo: "cliente" | "paciente" | string;
  nif: string | null;
  telefone: string | null;
  email: string | null;
  endereco: string | null;
  municipio: string | null;
  provincia: string | null;
  pais: string | null;
  data_nascimento: string | null;
  sexo: string | null;
  notas: string | null;
  observacoes_administrativas: string | null;
  preferencias_atendimento: string | null;
  estado_relacionamento: string | null;
  finalidade_dados: string | null;
  consentimento_comercial: number;
  consentimento_dados: number;
  canais_comunicacao: string | null;
  fidelizacao_inscrito: number;
  anonimizado: number;
  documento_numero: string | null;
  criado_em: string;
  actualizado_em: string | null;
  total_compras?: number;
  total_compras_centavos?: number;
  ultima_compra?: string | null;
  pontos_saldo?: number;
  segmento?: string;
}

export interface ListaClientes {
  dados: ClienteCRM[];
  total: number;
  pagina: number;
  limite: number;
  paginas: number;
  segmentos: Record<string, string>;
}

export interface PainelClientes {
  periodo: { desde: string; ate: string };
  indicadores: {
    total_clientes: number;
    novos: number;
    activos: number;
    sem_compras_recentes: number;
    inactivos: number;
    inscritos_fidelizacao: number;
    anonimizados: number;
    compras_total: number;
    facturado_total_centavos: number;
    transaccoes_periodo: number;
    facturado_periodo_centavos: number;
    clientes_compradores_periodo: number;
    valor_medio_cliente_centavos: number;
    frequencia_compras: number;
  };
  top_clientes: {
    id: string; nome: string; codigo_cliente: string | null; telefone: string | null;
    compras: number; total_centavos: number;
  }[];
  segmentos: { segmento: string; total: number }[];
  evolucao: { mes: string; total: number }[];
  fidelizacao: { pontos_emitidos: number; pontos_resgatados: number; saldo: number };
}

export interface MovimentoPontos {
  id: string;
  tipo: string;
  pontos: number;
  motivo: string;
  venda_id: string | null;
  venda_numero: string | null;
  utilizador_nome: string | null;
  criado_em: string;
}

export interface Recompensa {
  id: string;
  nome: string;
  descricao: string | null;
  pontos: number;
  desconto_centavos: number;
  activo: number;
}

export interface Resgate {
  id: string;
  codigo: string;
  pontos: number;
  desconto_centavos: number;
  estado: string;
  venda_id: string | null;
  criado_em: string;
  recompensa_nome: string | null;
}

export interface Fidelizacao {
  activo: boolean;
  inscrito: boolean;
  saldo: number;
  config: {
    activo: number;
    pontos_por_1000_kz: number;
    valor_ponto_centavos: number;
    validade_dias: number;
    minimo_resgate: number;
  };
  historico: MovimentoPontos[];
  recompensas: Recompensa[];
  resgates: Resgate[];
}

export interface Comunicacao {
  id: string;
  canal: string;
  direccao: string;
  assunto: string | null;
  mensagem: string;
  campanha: number;
  estado: string;
  consentimento: number;
  utilizador_nome: string | null;
  criado_em: string;
}

export interface Consentimento {
  id: string;
  tipo: string;
  accao: string;
  finalidade: string | null;
  canal: string | null;
  utilizador_nome: string | null;
  criado_em: string;
}

export interface DocumentoPessoal {
  id: string;
  nome: string;
  tipo: string;
  finalidade: string;
  tamanho_bytes: number;
  activo: number;
  criado_em: string;
}

export interface AcessoCliente {
  id: string;
  utilizador_nome: string | null;
  acao: string;
  detalhe: string | null;
  criado_em: string;
}

export interface VendaPerfil {
  id: string;
  numero: string;
  criado_em: string;
  total_centavos: number;
  desconto_centavos: number;
  estado: string;
  estado_pagamento: string;
  origem: string;
  filial_nome: string | null;
  total_itens: number;
  metodos: string | null;
  documento_numero: string | null;
  receita_numero: string | null;
}

export interface PerfilCliente {
  cliente: ClienteCRM;
  agregados: {
    total_compras: number;
    total_centavos: number;
    ultima_compra: string | null;
    primeira_compra: string | null;
    devolvido_centavos: number;
    ticket_medio_centavos: number;
    frequencia_media_dias: number | null;
    segmento: string;
    saldo_pendente_centavos: number;
  };
  vendas: VendaPerfil[];
  documentos: {
    id: string; tipo: string; serie: string | null; numero: string | null;
    total_centavos: number; estado: string; emitido_em: string | null;
  }[];
  devolucoes: {
    id: string; numero: string; tipo: string; motivo: string;
    total_centavos: number; criado_em: string; venda_numero: string;
  }[];
  comunicacoes: Comunicacao[];
  consentimentos: Consentimento[];
  documentos_pessoais: DocumentoPessoal[];
  acessos: AcessoCliente[];
  fidelizacao: Fidelizacao;
  pode_clinico: boolean;
}

export const ETIQUETAS_SEGMENTO: Record<string, string> = {
  recente: "Recente",
  frequente: "Frequente",
  ocasional: "Ocasional",
  inactivo: "Inactivo",
  activo: "Activo",
  sem_compras: "Sem compras",
  fidelizado: "Fidelizado",
  alto_valor: "Alto valor",
};

export const ETIQUETAS_CANAL: Record<string, string> = {
  telefone: "Telefone",
  email: "Email",
  whatsapp: "WhatsApp",
  sms: "SMS",
  presencial: "Presencial",
};

export const CANAIS_COMUNICACAO = ["telefone", "email", "whatsapp", "sms", "presencial"];

export function canaisDoCliente(valor: string | null | undefined): string[] {
  try {
    const lista = JSON.parse(valor ?? "[]");
    return Array.isArray(lista) ? lista.filter((canal) => typeof canal === "string") : [];
  } catch {
    return [];
  }
}
