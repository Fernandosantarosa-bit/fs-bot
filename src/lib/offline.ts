export interface ItemCatalogoLocal {
  id: string;
  nome: string;
  dci: string | null;
  codigo_barras: string | null;
  dosagem: string | null;
  preco_centavos: number;
  stock_valido: number;
}

export interface OperacaoPendente {
  operacaoId: string;
  criadoEm: string;
  filialId: string | null;
  caixaId: string | null;
  clienteId: string | null;
  descricao: string;
  totalCentavos: number;
  itens: { medicamentoId: string; quantidade: number; precoCentavos: number }[];
  pagamentos: { metodo: string; valorCentavos: number }[];
  descontoCentavos: number;
  observacoes?: string | null;
  receitaId?: string | null;
  estado: "pendente";
}

const NOME_BD = "farmgest-offline";
const VERSAO = 1;
const LOJA_CATALOGO = "catalogo";
const LOJA_FILA = "fila";

function abrirBase(): Promise<IDBDatabase> {
  return new Promise((resolver, rejeitar) => {
    if (typeof indexedDB === "undefined") return rejeitar(new Error("IndexedDB indisponível"));
    const pedido = indexedDB.open(NOME_BD, VERSAO);
    pedido.onupgradeneeded = () => {
      const bd = pedido.result;
      if (!bd.objectStoreNames.contains(LOJA_CATALOGO)) bd.createObjectStore(LOJA_CATALOGO, { keyPath: "id" });
      if (!bd.objectStoreNames.contains(LOJA_FILA)) bd.createObjectStore(LOJA_FILA, { keyPath: "operacaoId" });
    };
    pedido.onsuccess = () => resolver(pedido.result);
    pedido.onerror = () => rejeitar(pedido.error ?? new Error("Falha ao abrir armazenamento local"));
  });
}

async function comLoja<T>(loja: string, modo: IDBTransactionMode, accao: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const bd = await abrirBase();
  return new Promise<T>((resolver, rejeitar) => {
    const transaccao = bd.transaction(loja, modo);
    const pedido = accao(transaccao.objectStore(loja));
    pedido.onsuccess = () => resolver(pedido.result);
    pedido.onerror = () => rejeitar(pedido.error ?? new Error("Falha no armazenamento local"));
    transaccao.oncomplete = () => bd.close();
  });
}

export async function guardarCatalogoLocal(itens: ItemCatalogoLocal[]) {
  try {
    const bd = await abrirBase();
    const transaccao = bd.transaction(LOJA_CATALOGO, "readwrite");
    const loja = transaccao.objectStore(LOJA_CATALOGO);
    loja.clear();
    for (const item of itens) loja.put(item);
    await new Promise((resolver) => { transaccao.oncomplete = () => { bd.close(); resolver(null); }; });
  } catch {
    /* armazenamento local indisponível: a aplicação continua a funcionar */
  }
}

export async function lerCatalogoLocal(): Promise<ItemCatalogoLocal[]> {
  try {
    return await comLoja<ItemCatalogoLocal[]>(LOJA_CATALOGO, "readonly", (loja) => loja.getAll() as IDBRequest<ItemCatalogoLocal[]>);
  } catch {
    return [];
  }
}

export async function enfileirarOperacao(operacao: OperacaoPendente) {
  await comLoja(LOJA_FILA, "readwrite", (loja) => loja.put(operacao) as unknown as IDBRequest<unknown>);
}

export async function lerFila(): Promise<OperacaoPendente[]> {
  try {
    const lista = await comLoja<OperacaoPendente[]>(LOJA_FILA, "readonly", (loja) => loja.getAll() as IDBRequest<OperacaoPendente[]>);
    return lista.sort((a, b) => a.criadoEm.localeCompare(b.criadoEm));
  } catch {
    return [];
  }
}

export async function removerDaFila(operacaoId: string) {
  await comLoja(LOJA_FILA, "readwrite", (loja) => loja.delete(operacaoId) as unknown as IDBRequest<unknown>);
}

export async function contarFila(): Promise<number> {
  try {
    return await comLoja<number>(LOJA_FILA, "readonly", (loja) => loja.count() as IDBRequest<number>);
  } catch {
    return 0;
  }
}

export const chaveDispositivo = () => {
  const existente = localStorage.getItem("farmgest.dispositivo");
  if (existente) return existente;
  const novo = `dev-${Math.random().toString(36).slice(2, 10)}`;
  localStorage.setItem("farmgest.dispositivo", novo);
  return novo;
};
