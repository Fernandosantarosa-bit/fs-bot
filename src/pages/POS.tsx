import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  Banknote, CheckCircle2, ClipboardList, FileText, Minus, Package,
  PauseCircle, PlayCircle, Plus, Printer, ScanLine, Settings, ShoppingBag, Stethoscope,
  Trash2, UserRound, WifiOff, X,
} from "lucide-react";
import { ErroApi, novoOperacaoId, pedir } from "../lib/api";
import { Marca } from "../components/Logotipo";
import { useAuth } from "../lib/auth";
import { dataHoraAO, ETIQUETAS_METODO, kz, paraCentavos } from "../lib/format";
import {
  enfileirarOperacao, guardarCatalogoLocal, lerCatalogoLocal,
  type ItemCatalogoLocal, type OperacaoPendente,
} from "../lib/offline";
import { Alerta, Botao, Campo, Modal, Pagina, Selo, Seletor } from "../components/ui";

interface ItemCatalogo extends Omit<ItemCatalogoLocal, "dosagem"> {
  dosagem?: string | null;
  principio_activo?: string | null;
  forma_farmaceutica?: string | null;
  apresentacao?: string | null;
  concentracao?: string | null;
  fabricante?: string | null;
  categoria?: string | null;
  categoria_id?: string | null;
  requer_receita?: number;
  dispensa_classificada?: number;
  /* O catálogo devolve o preço nesta coluna; o carrinho usa `preco_centavos`. */
  preco_venda_centavos?: number | null;
  controlado?: number;
  categoria_controlo?: string | null;
  imagem_url?: string | null;
}

interface Categoria { id: string; nome: string; total: number }
interface Cliente { id: string; nome: string; nif: string | null; telefone: string | null }
interface Receita { id: string; numero: string; medico_nome: string; cliente_id: string | null; cliente_nome: string | null }
interface Lote { lote_id: string; numero_lote: string; data_validade: string; quantidade: number; dias_para_expirar: number }
interface Espera {
  id: string; referencia: string; estado: string; cliente_nome: string | null;
  total_estimado_centavos: number; criado_em: string; utilizador_nome: string | null;
  itens: { medicamentoId: string; nome: string; quantidade: number; precoCentavos: number; descontoCentavos: number }[];
  desconto_centavos: number; observacoes: string | null;
}

interface ItemCarrinho {
  id: string; nome: string; preco_centavos: number; quantidade: number; stock: number;
  requer_receita?: boolean; dispensa_classificada?: number; controlado?: boolean;
}

interface PagamentoLinha {
  metodo: string; valor: string; referencia: string; confirmado: boolean;
}

interface PagamentoVenda {
  id: string; metodo: string; valor_centavos: number; referencia: string | null;
  estado: string; confirmado_em?: string | null;
}

interface VendaRecibo {
  id?: string; numero: string; total_centavos: number; subtotal_centavos: number;
  desconto_centavos: number; troco_centavos?: number; criado_em: string;
  estado: string; estado_pagamento: string;
  cliente_nome?: string | null; cliente_nif?: string | null; cliente_id?: string | null;
  utilizador_nome?: string | null; receita_numero?: string | null;
  itens: { id?: string; descricao: string; quantidade: number; preco_unitario_centavos: number; total_centavos: number; numero_lote?: string | null; data_validade?: string | null }[];
  pagamentos: PagamentoVenda[];
  documento_fiscal_id?: string | null; documento_numero?: string | null;
  documento_tipo?: string | null; documento_estado?: string | null;
  offline?: boolean; operacaoId?: string;
}

interface ContextoPOS {
  caixa: { id: string; nome: string } | null;
  filial: { id: string; nome: string; codigo: string } | null;
  operador: { id: string; nome: string };
  metodos_pagamento: string[];
  limite_desconto_pct: number;
  config: { metodos_pagamento: string[]; limite_desconto_pct: number };
  pode_autorizar_desconto: boolean;
  pode_devolver: boolean;
  pode_confirmar_pagamento: boolean;
  pode_dispensar_controlados: boolean;
  pode_emitir_documento: boolean;
  series_fiscais: { id: string; tipo_documento: string; ano: number; prefixo: string }[];
  regimes_fiscais: { codigo: string; designacao: string; taxa_percentagem: number }[];
}

const TAMANHOS_PAPEL = [
  { id: "recibo-58", etiqueta: "Térmica 58 mm" },
  { id: "recibo-80", etiqueta: "Térmica 80 mm" },
  { id: "recibo-a4", etiqueta: "A4" },
] as const;

const iniciais = (nome: string) => nome.split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();

export default function POS() {
  const { sessao, temPermissao } = useAuth();
  const [ligado, setLigado] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  const [contexto, setContexto] = useState<ContextoPOS | null>(null);
  const [catalogo, setCatalogo] = useState<ItemCatalogo[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [categoriaId, setCategoriaId] = useState("");
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [receitas, setReceitas] = useState<Receita[]>([]);
  const [esperas, setEsperas] = useState<Espera[]>([]);
  const [carrinho, setCarrinho] = useState<ItemCarrinho[]>([]);
  const [termo, setTermo] = useState("");
  const [clienteId, setClienteId] = useState("");
  const [receitaId, setReceitaId] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [descontoTexto, setDescontoTexto] = useState("");
  const [pagamentos, setPagamentos] = useState<PagamentoLinha[]>([
    { metodo: "dinheiro", valor: "", referencia: "", confirmado: true },
  ]);
  const [processando, setProcessando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [recibo, setRecibo] = useState<VendaRecibo | null>(null);
  const [papel, setPapel] = useState<(typeof TAMANHOS_PAPEL)[number]["id"]>("recibo-80");
  const [segundaVia, setSegundaVia] = useState(false);
  const [aCarregar, setACarregar] = useState(true);
  const [detalhe, setDetalhe] = useState<ItemCatalogo | null>(null);
  const [lotesDetalhe, setLotesDetalhe] = useState<Lote[]>([]);
  const [modalEspera, setModalEspera] = useState(false);
  const [modalCliente, setModalCliente] = useState(false);
  const [modalConfig, setModalConfig] = useState(false);
  const [configForm, setConfigForm] = useState({ limite: "10", metodos: [] as string[] });
  const [novoCliente, setNovoCliente] = useState({ nome: "", nif: "", telefone: "" });
  const [fiscal, setFiscal] = useState({ tipo: "factura_recibo", serieId: "", regimeCodigo: "", adquirenteNome: "", adquirenteNif: "" });
  const [aEmitir, setAEmitir] = useState(false);
  const campoPesquisa = useRef<HTMLInputElement>(null);

  const subtotal = useMemo(
    () => carrinho.reduce((soma, item) => soma + item.preco_centavos * item.quantidade, 0),
    [carrinho],
  );
  const desconto = Math.min(subtotal, paraCentavos(descontoTexto || "0"));
  const total = Math.max(0, subtotal - desconto);
  const percentagemDesconto = subtotal > 0 ? (desconto / subtotal) * 100 : 0;
  const descontoExigeAutorizacao = Boolean(
    contexto && !contexto.pode_autorizar_desconto && percentagemDesconto > contexto.limite_desconto_pct,
  );
  const pagoTotal = useMemo(() => pagamentos.reduce((soma, linha) => {
    if (linha.valor.trim()) return soma + paraCentavos(linha.valor);
    return pagamentos.length === 1 ? soma + total : soma;
  }, 0), [pagamentos, total]);
  const falta = Math.max(0, total - pagoTotal);
  const troco = Math.max(0, pagoTotal - total);
  const precisaReceita = carrinho.some((item) => item.requer_receita || item.controlado);
  /* Produtos sem classificação validada nunca são tratados como "sem receita". */
  const dispensaPendente = carrinho.some((item) => Number(item.dispensa_classificada) !== 1);
  const numeroItens = carrinho.reduce((soma, item) => soma + item.quantidade, 0);
  const metodos = contexto?.metodos_pagamento ?? ["dinheiro", "multicaixa_express", "transferencia", "tpa"];

  const carregarCatalogo = useCallback(async (texto: string, categoria: string) => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      const local = await lerCatalogoLocal();
      const alvo = texto.trim().toLowerCase();
      setCatalogo(local.filter((item) => (!categoria || item.id === categoria)
        && (!alvo
          || item.nome.toLowerCase().includes(alvo)
          || (item.dci ?? "").toLowerCase().includes(alvo)
          || (item.codigo_barras ?? "").includes(alvo))));
      return;
    }
    const parametros = new URLSearchParams();
    if (texto.trim()) parametros.set("q", texto.trim());
    if (categoria) parametros.set("categoriaId", categoria);
    const resposta = await pedir<{ dados: ItemCatalogo[] }>(`/pos/catalogo?${parametros.toString()}`);
    const itens = resposta.dados.map((item) => ({
      ...item,
      preco_centavos: item.preco_venda_centavos ?? item.preco_centavos ?? 0,
    }));
    setCatalogo(itens);
    if (!texto.trim() && !categoria) {
      await guardarCatalogoLocal(itens.map((item) => ({
        id: item.id, nome: item.nome, dci: item.dci, codigo_barras: item.codigo_barras,
        dosagem: item.dosagem ?? null, preco_centavos: item.preco_centavos, stock_valido: item.stock_valido,
      })));
    }
  }, []);

  const carregarEsperas = useCallback(async () => {
    try {
      const resposta = await pedir<{ dados: Espera[] }>("/vendas/espera");
      setEsperas(resposta.dados);
    } catch {
      setEsperas([]);
    }
  }, []);

  const carregarReceitas = useCallback(async (cliente: string) => {
    try {
      const resposta = await pedir<{ dados: Receita[] }>(`/pos/receitas${cliente ? `?clienteId=${cliente}` : ""}`);
      setReceitas(resposta.dados);
    } catch {
      setReceitas([]);
    }
  }, []);

  useEffect(() => {
    const actualizarLigacao = () => setLigado(navigator.onLine);
    window.addEventListener("online", actualizarLigacao);
    window.addEventListener("offline", actualizarLigacao);
    return () => {
      window.removeEventListener("online", actualizarLigacao);
      window.removeEventListener("offline", actualizarLigacao);
    };
  }, []);

  useEffect(() => {
    pedir<ContextoPOS>("/pos/contexto")
      .then((resposta) => {
        setContexto(resposta);
        setPagamentos([{ metodo: resposta.metodos_pagamento[0] ?? "dinheiro", valor: "", referencia: "", confirmado: true }]);
        setFiscal((actual) => ({
          ...actual,
          regimeCodigo: resposta.regimes_fiscais[0]?.codigo ?? "",
        }));
      })
      .catch(() => setContexto(null));
    pedir<{ dados: Categoria[] }>("/pos/categorias").then((r) => setCategorias(r.dados)).catch(() => setCategorias([]));
    pedir<{ dados: Cliente[] }>("/clientes").then((r) => setClientes(r.dados)).catch(() => setClientes([]));
    void carregarEsperas();
    void carregarReceitas("");
    carregarCatalogo("", "")
      .catch(async () => setCatalogo(await lerCatalogoLocal()))
      .finally(() => setACarregar(false));
    window.setTimeout(() => campoPesquisa.current?.focus(), 120);
  }, [carregarCatalogo, carregarEsperas, carregarReceitas]);

  useEffect(() => {
    const temporizador = window.setTimeout(() => { void carregarCatalogo(termo, categoriaId); }, 220);
    return () => window.clearTimeout(temporizador);
  }, [termo, categoriaId, carregarCatalogo]);

  useEffect(() => { void carregarReceitas(clienteId); }, [clienteId, carregarReceitas]);

  const adicionar = (item: ItemCatalogo) => {
    setErro(null);
    if (item.stock_valido <= 0) {
      setErro(`"${item.nome}" não tem stock válido. Lotes vencidos, bloqueados ou em quarentena não são vendidos.`);
      return;
    }
    setCarrinho((actual) => {
      const existente = actual.find((linha) => linha.id === item.id);
      if (existente) {
        if (existente.quantidade >= item.stock_valido) {
          setErro(`Stock disponível de "${item.nome}": ${item.stock_valido} unidade(s).`);
          return actual;
        }
        return actual.map((linha) => (linha.id === item.id ? { ...linha, quantidade: linha.quantidade + 1 } : linha));
      }
      return [...actual, {
        id: item.id, nome: item.nome, preco_centavos: item.preco_centavos,
        quantidade: 1, stock: item.stock_valido,
        requer_receita: Boolean(item.requer_receita), controlado: Boolean(item.controlado),
        dispensa_classificada: Number(item.dispensa_classificada),
      }];
    });
    campoPesquisa.current?.focus();
  };

  const alterarQuantidade = (id: string, delta: number) => {
    setErro(null);
    setCarrinho((actual) => actual.flatMap((linha) => {
      if (linha.id !== id) return [linha];
      const nova = linha.quantidade + delta;
      if (nova <= 0) return [];
      if (nova > linha.stock) {
        setErro(`Stock disponível de "${linha.nome}": ${linha.stock} unidade(s).`);
        return [linha];
      }
      return [{ ...linha, quantidade: nova }];
    }));
  };

  const remover = (id: string) => setCarrinho((actual) => actual.filter((linha) => linha.id !== id));

  const limpar = () => {
    setCarrinho([]);
    setDescontoTexto("");
    setClienteId("");
    setReceitaId("");
    setObservacoes("");
    setSegundaVia(false);
    setPagamentos([{ metodo: metodos[0] ?? "dinheiro", valor: "", referencia: "", confirmado: true }]);
    setErro(null);
  };

  const abrirDetalhe = async (item: ItemCatalogo) => {
    setDetalhe(item);
    setLotesDetalhe([]);
    try {
      const resposta = await pedir<{ dados: Lote[] }>(`/pos/lotes/${item.id}`);
      setLotesDetalhe(resposta.dados);
    } catch {
      setLotesDetalhe([]);
    }
  };

  const adicionarPagamento = () => {
    setPagamentos((actual) => [...actual, { metodo: "multicaixa_express", valor: "", referencia: "", confirmado: false }]);
  };

  const atualizarPagamento = (indice: number, campo: keyof PagamentoLinha, valor: string | boolean) => {
    setPagamentos((actual) => actual.map((linha, i) => (i === indice ? { ...linha, [campo]: valor } : linha)));
  };

  const removerPagamento = (indice: number) => {
    setPagamentos((actual) => actual.length === 1 ? actual : actual.filter((_, i) => i !== indice));
  };

  const pagamentosParaEnviar = () => pagamentos.map((linha) => {
    const valor = linha.valor.trim()
      ? paraCentavos(linha.valor)
      : (pagamentos.length === 1 ? total : 0);
    return {
      metodo: linha.metodo,
      valorCentavos: valor,
      referencia: linha.referencia.trim() || undefined,
      confirmado: linha.confirmado,
    };
  }).filter((linha) => linha.valorCentavos > 0);

  const criarCliente = async () => {
    setErro(null);
    try {
      const resposta = await pedir<{ dados: Cliente }>("/clientes", {
        metodo: "POST",
        corpo: { nome: novoCliente.nome, nif: novoCliente.nif || null, telefone: novoCliente.telefone || null },
      });
      setClientes((actual) => [...actual, resposta.dados]);
      setClienteId(resposta.dados.id);
      setModalCliente(false);
      setNovoCliente({ nome: "", nif: "", telefone: "" });
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível registar o cliente.");
    }
  };

  const guardarEspera = async () => {
    if (carrinho.length === 0) {
      setErro("Adicione artigos antes de guardar a venda em espera.");
      return;
    }
    setProcessando(true);
    setErro(null);
    try {
      await pedir("/vendas/espera", {
        metodo: "POST",
        corpo: {
          clienteId: clienteId || null,
          itens: carrinho.map((item) => ({ medicamentoId: item.id, quantidade: item.quantidade, precoCentavos: item.preco_centavos })),
          descontoCentavos: desconto,
          observacoes: observacoes || null,
        },
      });
      setAviso("Venda guardada em espera. Pode retomá-la neste terminal.");
      setCarrinho([]);
      setDescontoTexto("");
      setObservacoes("");
      await carregarEsperas();
      window.setTimeout(() => setAviso(null), 4000);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível guardar a venda em espera.");
    } finally {
      setProcessando(false);
    }
  };

  const retomarEspera = async (espera: Espera) => {
    setErro(null);
    try {
      const resposta = await pedir<{ dados: Espera }>(`/vendas/espera/${espera.id}/retomar`, { metodo: "POST" });
      const recuperada = resposta.dados;
      setCarrinho(recuperada.itens.map((item) => ({
        id: item.medicamentoId, nome: item.nome, preco_centavos: item.precoCentavos,
        quantidade: item.quantidade, stock: Math.max(item.quantidade, 0),
      })));
      setDescontoTexto(recuperada.desconto_centavos ? (recuperada.desconto_centavos / 100).toFixed(2) : "");
      setObservacoes(recuperada.observacoes ?? "");
      setModalEspera(false);
      setAviso(`Venda ${recuperada.referencia} retomada. Confirme o stock e o pagamento.`);
      await carregarEsperas();
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível retomar a venda.");
    }
  };

  const reciboOffline = (operacaoId: string): VendaRecibo => ({
    numero: `OFF-${operacaoId.slice(0, 8).toUpperCase()}`,
    total_centavos: total, subtotal_centavos: subtotal, desconto_centavos: desconto,
    troco_centavos: troco, criado_em: new Date().toISOString(),
    estado: "pendente_sincronizacao", estado_pagamento: "pendente",
    cliente_nome: clientes.find((c) => c.id === clienteId)?.nome ?? null,
    utilizador_nome: sessao?.utilizador?.nome ?? contexto?.operador.nome ?? null,
    itens: carrinho.map((item) => ({
      descricao: item.nome, quantidade: item.quantidade,
      preco_unitario_centavos: item.preco_centavos, total_centavos: item.preco_centavos * item.quantidade,
    })),
    pagamentos: pagamentosParaEnviar().map((p, i) => ({
      id: `local-${i}`, metodo: p.metodo, valor_centavos: p.valorCentavos,
      referencia: p.referencia ?? null, estado: "pendente",
    })),
    offline: true, operacaoId,
  });

  const finalizar = async () => {
    setErro(null);
    if (carrinho.length === 0) {
      setErro("Adicione pelo menos um medicamento ao carrinho.");
      return;
    }
    if (descontoExigeAutorizacao) {
      setErro(`Descontos acima de ${contexto?.limite_desconto_pct ?? 10}% requerem autorização de gerente ou farmacêutico.`);
      return;
    }
    if (precisaReceita && !receitaId) {
      setErro("O carrinho inclui medicamentos sujeitos a receita. Selecione a receita válida do cliente.");
      return;
    }
    const enviar = pagamentosParaEnviar();
    if (enviar.length === 0) {
      setErro("Indique pelo menos um pagamento.");
      return;
    }
    const soma = enviar.reduce((s, p) => s + p.valorCentavos, 0);
    if (soma < total) {
      setErro(`Faltam ${kz(total - soma)} para completar o pagamento.`);
      return;
    }
    setProcessando(true);
    const operacaoId = novoOperacaoId();
    try {
      if (!ligado) {
        const operacao: OperacaoPendente = {
          operacaoId, criadoEm: new Date().toISOString(),
          filialId: sessao?.filial_id ?? null, caixaId: contexto?.caixa?.id ?? null,
          clienteId: clienteId || null, descricao: `${numeroItens} unidade(s)`,
          totalCentavos: total, itens: carrinho.map((item) => ({
            medicamentoId: item.id, quantidade: item.quantidade, precoCentavos: item.preco_centavos,
          })),
          pagamentos: enviar.map((p) => ({ metodo: p.metodo, valorCentavos: p.valorCentavos })),
          descontoCentavos: desconto, observacoes: observacoes || null, receitaId: receitaId || null,
          estado: "pendente",
        };
        await enfileirarOperacao(operacao);
        window.dispatchEvent(new Event("farmgest:fila"));
        setRecibo(reciboOffline(operacaoId));
        setAviso("Sem ligação: venda guardada localmente, pendente de sincronização. Não é documento fiscal.");
        limpar();
        return;
      }
      const resposta = await pedir<{ dados: VendaRecibo }>("/vendas", {
        metodo: "POST",
        corpo: {
          operacaoId,
          filialId: sessao?.filial_id,
          caixaId: contexto?.caixa?.id ?? null,
          clienteId: clienteId || null,
          receitaId: receitaId || null,
          itens: carrinho.map((item) => ({ medicamentoId: item.id, quantidade: item.quantidade })),
          descontoCentavos: desconto,
          pagamentos: enviar,
          observacoes: observacoes || null,
          origem: "online",
        },
      });
      setRecibo({ ...resposta.dados, offline: false, operacaoId });
      setSegundaVia(false);
      setAviso(resposta.dados.estado_pagamento === "confirmado"
        ? "Venda concluída."
        : "Venda registada com pagamento pendente de confirmação.");
      limpar();
      void carregarCatalogo("", categoriaId);
      window.setTimeout(() => setAviso(null), 5000);
    } catch (falha) {
      if (falha instanceof ErroApi && falha.status === 0) {
        setErro("Sem ligação ao servidor. Guarde a venda em espera ou active o modo offline.");
      } else {
        setErro(falha instanceof ErroApi ? falha.message : "Não foi possível concluir a venda.");
      }
    } finally {
      setProcessando(false);
    }
  };

  const recarregarRecibo = async () => {
    if (!recibo?.id) return;
    const resposta = await pedir<{ dados: VendaRecibo }>(`/vendas/${recibo.id}`);
    setRecibo({ ...resposta.dados, offline: false });
  };

  const confirmarPagamento = async (pagamento: PagamentoVenda) => {
    if (!recibo?.id) return;
    setErro(null);
    try {
      await pedir(`/vendas/${recibo.id}/pagamentos/${pagamento.id}/confirmar`, {
        metodo: "POST", corpo: { referencia: pagamento.referencia ?? null },
      });
      await recarregarRecibo();
      setAviso("Pagamento confirmado e registado com o responsável.");
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível confirmar o pagamento.");
    }
  };

  const emitirDocumento = async () => {
    if (!recibo?.id || recibo.offline) return;
    setAEmitir(true);
    setErro(null);
    try {
      await pedir(`/vendas/${recibo.id}/documento`, {
        metodo: "POST",
        corpo: {
          tipo: fiscal.tipo,
          serieId: fiscal.serieId || undefined,
          regimeCodigo: fiscal.regimeCodigo || undefined,
          adquirenteNome: fiscal.adquirenteNome || recibo.cliente_nome || "Consumidor final",
          adquirenteNif: fiscal.adquirenteNif || recibo.cliente_nif || undefined,
        },
      });
      await recarregarRecibo();
      setAviso("Documento emitido localmente. A AGT não confirmou a validação; registe-a apenas após resposta oficial.");
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível emitir o documento fiscal.");
    } finally {
      setAEmitir(false);
    }
  };

  const imprimir = (via = false, tamanho?: (typeof TAMANHOS_PAPEL)[number]["id"]) => {
    setSegundaVia(via);
    if (tamanho) setPapel(tamanho);
    window.setTimeout(() => window.print(), 60);
  };

  const abrirConfiguracoes = () => {
    if (!contexto) return;
    setConfigForm({
      limite: String(contexto.limite_desconto_pct),
      metodos: [...contexto.metodos_pagamento],
    });
    setModalConfig(true);
  };

  const guardarConfiguracoes = async () => {
    setErro(null);
    try {
      const resposta = await pedir<{ dados: { limite_desconto_pct: number; metodos_pagamento: string[] } }>("/pos/configuracoes", {
        metodo: "PUT",
        corpo: {
          limiteDescontoPct: Number(configForm.limite),
          metodosPagamento: configForm.metodos,
        },
      });
      setContexto((actual) => actual ? {
        ...actual,
        limite_desconto_pct: resposta.dados.limite_desconto_pct,
        metodos_pagamento: resposta.dados.metodos_pagamento,
      } : actual);
      setModalConfig(false);
      setAviso("Configuração do POS actualizada.");
      window.setTimeout(() => setAviso(null), 4000);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível guardar a configuração.");
    }
  };

  const seriesDoTipo = contexto?.series_fiscais.filter((s) => s.tipo_documento === fiscal.tipo) ?? [];

  return (
    <Pagina
      titulo="Terminal POS"
      descricao={contexto?.filial ? `${contexto.filial.nome} · ${contexto.filial.codigo}` : "Ponto de venda farmacêutico"}
      accoes={(
        <div className="flex items-center gap-2">
          {contexto?.pode_autorizar_desconto && (
            <button
              type="button"
              onClick={abrirConfiguracoes}
              aria-label="Configurar POS"
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-2 text-xs font-semibold text-content hover:bg-surface-2"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setModalEspera(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-content hover:bg-surface-2"
          >
            <ClipboardList className="h-3.5 w-3.5" /> Em espera ({esperas.length})
          </button>
          <Link to="/app/caixa" className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-content hover:bg-surface-2">
            Turno de caixa
          </Link>
        </div>
      )}
    >
      <div className="mb-4 overflow-hidden rounded-2xl bg-gradient-to-br from-[#0B1F17] via-[#12352A] to-[#1F6B4A] px-5 py-4 text-white shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-lime-300">LUGAFARMA POS</p>
            <p className="mt-1 font-display text-lg font-semibold">
              {contexto?.caixa ? `Caixa ${contexto.caixa.nome}` : "Caixa não aberta"}
            </p>
            <p className="text-xs text-white/70">
              Operador: {contexto?.operador.nome ?? sessao?.utilizador?.nome ?? "—"} · Desconto até{" "}
              {contexto?.limite_desconto_pct ?? 10}% sem autorização
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 ${ligado ? "bg-lime-400/15 text-lime-200" : "bg-amber-400/15 text-amber-200"}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${ligado ? "bg-lime-300" : "bg-amber-300"}`} />
              {ligado ? "Ligado ao servidor" : "Modo offline"}
            </span>
            <span className="rounded-full bg-white/10 px-2.5 py-1">{numeroItens} unidade(s)</span>
          </div>
        </div>
      </div>

      {erro && <Alerta>{erro}</Alerta>}
      {aviso && <Alerta tom="sucesso">{aviso}</Alerta>}
      {!aCarregar && contexto && !contexto.caixa && (
        <Alerta tom="aviso">
          Não existe caixa aberta nesta filial. As vendas ficam registadas sem turno associado —{" "}
          <Link to="/app/caixa" className="font-semibold underline">abrir caixa</Link>.
        </Alerta>
      )}
      {!ligado && (
        <Alerta tom="aviso">
          <span className="inline-flex items-center gap-1.5">
            <WifiOff className="h-4 w-4" /> Contingência local: catálogo sincronizado e vendas em fila. Comprovativos offline não são documentos fiscais.
          </span>
        </Alerta>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="space-y-4">
          <section className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
            <div className="flex flex-col gap-3">
              <div className="relative">
                <ScanLine className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-emerald-700" />
                <input
                  ref={campoPesquisa}
                  value={termo}
                  onChange={(evento) => setTermo(evento.target.value)}
                  onKeyDown={(evento) => {
                    if (evento.key === "Enter" && catalogo.length > 0) {
                      evento.preventDefault();
                      adicionar(catalogo[0]);
                      setTermo("");
                    }
                  }}
                  placeholder="Nome comercial, DCI, princípio activo ou código de barras — Enter adiciona"
                  aria-label="Pesquisar medicamento"
                  className="w-full rounded-xl border border-line bg-surface-2 py-3 pl-11 pr-24 text-sm text-content placeholder:text-faint focus:border-emerald-500 focus:bg-surface focus:outline-none focus:ring-4 focus:ring-emerald-500/10"
                />
                <button
                  type="button"
                  onClick={() => { setTermo(""); setCategoriaId(""); campoPesquisa.current?.focus(); }}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-muted hover:bg-surface-3"
                >
                  Limpar
                </button>
              </div>
              <div className="scroll-suave flex gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setCategoriaId("")}
                  className={`whitespace-nowrap rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
                    !categoriaId ? "border-emerald-700 bg-emerald-700 text-white" : "border-line bg-surface text-muted hover:border-emerald-300"
                  }`}
                >
                  Todas
                </button>
                {categorias.map((categoria) => (
                  <button
                    key={categoria.id}
                    type="button"
                    onClick={() => setCategoriaId(categoria.id)}
                    className={`whitespace-nowrap rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
                      categoriaId === categoria.id
                        ? "border-emerald-700 bg-emerald-700 text-white"
                        : "border-line bg-surface text-muted hover:border-emerald-300"
                    }`}
                  >
                    {categoria.nome}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {aCarregar ? (
            <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="skeleton h-36 rounded-2xl" />)}
            </div>
          ) : catalogo.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-line bg-surface px-6 py-12 text-center">
              <Package className="mx-auto h-8 w-8 text-faint" />
              <p className="mt-3 font-display text-sm font-semibold text-content">Nenhum medicamento encontrado</p>
              <p className="mt-1 text-xs text-muted">Ajuste a pesquisa, a categoria ou registe o medicamento no catálogo.</p>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
              {catalogo.map((item) => (
                <article
                  key={item.id}
                  className="group relative flex flex-col rounded-2xl border border-line bg-surface p-3 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md"
                >
                  <div className="flex gap-3">
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-emerald-50 to-lime-100 text-emerald-800">
                      {item.imagem_url
                        ? <img src={item.imagem_url} alt={item.nome} className="h-full w-full object-cover" loading="lazy" />
                        : <span className="font-display text-sm font-bold">{iniciais(item.nome)}</span>}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="line-clamp-2 text-sm font-semibold leading-snug text-content">{item.nome}</p>
                        <button
                          type="button"
                          onClick={() => void abrirDetalhe(item)}
                          aria-label={`Informação de ${item.nome}`}
                          className="rounded-md p-1 text-faint hover:bg-surface-2 hover:text-emerald-700"
                        >
                          <Stethoscope className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-muted">
                        {item.dci ?? item.principio_activo ?? "—"}{item.dosagem ? ` · ${item.dosagem}` : ""}
                      </p>
                      <p className="truncate text-[10px] text-faint">{item.apresentacao ?? item.forma_farmaceutica ?? "Apresentação não registada"}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        {item.stock_valido > 0
                          ? <Selo tom={item.stock_valido <= 5 ? "aviso" : "sucesso"}>{item.stock_valido} un.</Selo>
                          : <Selo tom="erro">Sem stock</Selo>}
                        {Boolean(item.controlado) && <Selo tom="erro">Controlado</Selo>}
                        {Boolean(item.requer_receita) && !item.controlado && <Selo tom="aviso">Exige receita</Selo>}
                        {Number(item.dispensa_classificada) !== 1 && <Selo>Dispensa por confirmar</Selo>}
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between border-t border-line/60 pt-2">
                    <span className="font-display text-base font-semibold text-content">{kz(item.preco_centavos)}</span>
                    <button
                      type="button"
                      onClick={() => adicionar(item)}
                      disabled={item.stock_valido <= 0}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" /> Adicionar
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>

        {/* CARRINHO LATERAL */}
        <aside className="xl:sticky xl:top-4 xl:self-start">
          <div className="flex max-h-[calc(100vh-2rem)] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-lg">
            <div className="flex items-center justify-between border-b border-line bg-[#0B1F17] px-4 py-3 text-white">
              <div className="flex items-center gap-2">
                <ShoppingBag className="h-4 w-4 text-lime-300" />
                <span className="font-display text-sm font-semibold">Carrinho</span>
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px]">{numeroItens}</span>
              </div>
              {carrinho.length > 0 && (
                <button type="button" onClick={limpar} className="text-[11px] font-medium text-lime-200 hover:text-white">Limpar</button>
              )}
            </div>

            <div className="scroll-suave flex-1 overflow-y-auto px-4 py-3">
              {carrinho.length === 0 ? (
                <div className="py-10 text-center">
                  <ShoppingBag className="mx-auto h-7 w-7 text-faint" />
                  <p className="mt-2 text-xs text-muted">Carrinho vazio</p>
                  <p className="mt-1 text-[10px] text-faint">Pesquise ou leia o código de barras para começar.</p>
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {carrinho.map((item) => (
                    <li key={item.id} className="rounded-xl border border-line bg-surface-2/50 p-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-content">{item.nome}</p>
                          <p className="text-[10px] text-muted">{kz(item.preco_centavos)} / un. · stock {item.stock}</p>
                        </div>
                        <button type="button" onClick={() => remover(item.id)} className="rounded p-1 text-faint hover:text-alert-600" aria-label={`Remover ${item.nome}`}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        <div className="inline-flex items-center rounded-lg border border-line bg-surface">
                          <button type="button" onClick={() => alterarQuantidade(item.id, -1)} className="px-2 py-1 text-muted hover:text-content" aria-label="Diminuir">
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="min-w-7 text-center text-xs font-semibold text-content">{item.quantidade}</span>
                          <button type="button" onClick={() => alterarQuantidade(item.id, 1)} className="px-2 py-1 text-muted hover:text-content" aria-label="Aumentar">
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                        <span className="text-xs font-semibold text-content">{kz(item.preco_centavos * item.quantidade)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="scroll-suave max-h-[52vh] space-y-3 overflow-y-auto border-t border-line px-4 py-3">
              <div className="flex items-center gap-2">
                <UserRound className="h-3.5 w-3.5 text-emerald-700" />
                <select
                  value={clienteId}
                  onChange={(evento) => setClienteId(evento.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 py-1.5 text-[11px] text-content focus:border-emerald-500 focus:outline-none"
                  aria-label="Cliente"
                >
                  <option value="">Consumidor final</option>
                  {clientes.map((cliente) => (
                    <option key={cliente.id} value={cliente.id}>{cliente.nome}{cliente.nif ? ` · ${cliente.nif}` : ""}</option>
                  ))}
                </select>
                {temPermissao("clientes:escrever") && (
                  <button type="button" onClick={() => setModalCliente(true)} className="rounded-lg border border-line px-2 py-1.5 text-[10px] font-semibold text-muted hover:bg-surface-2">
                    Novo
                  </button>
                )}
              </div>

              {dispensaPendente && (
                <div className="mb-2 rounded-lg border border-alert-500/40 bg-alert-500/10 px-2.5 py-2 text-[11px] text-alert-600">
                  Há produtos no carrinho com classificação de dispensa pendente. Confirme a receita antes de concluir.
                </div>
              )}
              {(precisaReceita || receitaId) && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-800">Receita obrigatória</p>
                  <select
                    value={receitaId}
                    onChange={(evento) => setReceitaId(evento.target.value)}
                    className="mt-1 w-full rounded-md border border-amber-200 bg-white px-2 py-1.5 text-[11px]"
                    aria-label="Receita"
                  >
                    <option value="">Selecione a receita activa</option>
                    {receitas.map((receita) => (
                      <option key={receita.id} value={receita.id}>{receita.numero} · {receita.medico_nome}</option>
                    ))}
                  </select>
                  {receitas.length === 0 && (
                    <p className="mt-1 text-[10px] text-amber-800">
                      Sem receita activa para este cliente. Registe-a em Receitas antes de dispensar.
                    </p>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-muted">Subtotal</span>
                <span className="font-medium text-content">{kz(subtotal)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="desconto" className="text-xs text-muted">
                  Desconto (Kz) <span className="text-[10px] text-faint">limite {contexto?.limite_desconto_pct ?? 10}%</span>
                </label>
                <input
                  id="desconto" inputMode="decimal" value={descontoTexto}
                  onChange={(evento) => setDescontoTexto(evento.target.value)}
                  placeholder="0,00"
                  className="w-24 rounded-lg border border-line px-2 py-1 text-right text-xs focus:border-emerald-500 focus:outline-none"
                />
              </div>
              {descontoExigeAutorizacao && (
                <p className="rounded-md bg-alert-50 px-2 py-1 text-[10px] font-medium text-alert-700">
                  Acima do limite: exige autorização de gerente/farmacêutico.
                </p>
              )}
              <div className="flex items-center justify-between border-t border-line pt-2">
                <span className="font-display text-sm font-semibold text-content">Total</span>
                <span className="font-display text-xl font-bold text-emerald-800">{kz(total)}</span>
              </div>

              <div className="space-y-2">
                {pagamentos.map((linha, indice) => {
                  const electronico = ["transferencia", "multicaixa", "multicaixa_express", "tpa", "cartao"].includes(linha.metodo);
                  return (
                    <div key={indice} className="rounded-lg border border-line bg-surface-2/40 p-2">
                      <div className="flex items-center gap-2">
                        <select
                          value={linha.metodo}
                          onChange={(evento) => atualizarPagamento(indice, "metodo", evento.target.value)}
                          className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1 text-[11px]"
                          aria-label="Método de pagamento"
                        >
                          {metodos.map((metodo) => (
                            <option key={metodo} value={metodo}>{ETIQUETAS_METODO[metodo] ?? metodo}</option>
                          ))}
                        </select>
                        <input
                          inputMode="decimal"
                          value={linha.valor}
                          onChange={(evento) => atualizarPagamento(indice, "valor", evento.target.value)}
                          placeholder={pagamentos.length === 1 ? (total / 100).toFixed(2) : "0,00"}
                          className="w-24 rounded-md border border-line bg-surface px-2 py-1 text-right text-[11px]"
                          aria-label="Valor do pagamento"
                        />
                        {pagamentos.length > 1 && (
                          <button type="button" onClick={() => removerPagamento(indice)} className="p-1 text-faint hover:text-alert-600" aria-label="Remover pagamento">
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                      {electronico && (
                        <div className="mt-1.5 space-y-1">
                          <input
                            value={linha.referencia}
                            onChange={(evento) => atualizarPagamento(indice, "referencia", evento.target.value)}
                            placeholder="Referência / comprovativo"
                            className="w-full rounded-md border border-line bg-surface px-2 py-1 text-[10px]"
                            aria-label="Referência do pagamento"
                          />
                          {contexto?.pode_confirmar_pagamento && (
                            <label className="flex items-center gap-1.5 text-[10px] text-muted">
                              <input
                                type="checkbox"
                                checked={linha.confirmado}
                                onChange={(evento) => atualizarPagamento(indice, "confirmado", evento.target.checked)}
                                className="h-3 w-3 accent-emerald-700"
                              />
                              Já recebido (confirmar agora)
                            </label>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
                <button type="button" onClick={adicionarPagamento} className="text-[11px] font-semibold text-emerald-700 hover:underline">
                  + Adicionar pagamento (misto)
                </button>
              </div>

              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted">Pago</span>
                <span className="font-medium text-content">{kz(pagoTotal)}</span>
              </div>
              {falta > 0 && total > 0 && <p className="text-[11px] font-semibold text-alert-600">Falta {kz(falta)}</p>}
              {troco > 0 && (
                <div className="flex items-center justify-between rounded-md bg-lime-50 px-2 py-1 text-[11px] text-emerald-800">
                  <span>Troco</span><span className="font-bold">{kz(troco)}</span>
                </div>
              )}

              <label className="block">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">Observações</span>
                <textarea
                  value={observacoes}
                  onChange={(evento) => setObservacoes(evento.target.value)}
                  rows={2}
                  placeholder="Notas do atendimento"
                  className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-[11px] focus:border-emerald-500 focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-2 pb-1">
                <Botao variante="secundario" onClick={() => void guardarEspera()} disabled={carrinho.length === 0 || processando} icone={<PauseCircle className="h-4 w-4" />}>
                  Em espera
                </Botao>
                <Botao
                  onClick={() => void finalizar()}
                  carregando={processando}
                  disabled={carrinho.length === 0 || descontoExigeAutorizacao}
                  icone={<CheckCircle2 className="h-4 w-4" />}
                >
                  Concluir
                </Botao>
              </div>
              <p className="pb-1 text-center text-[10px] leading-relaxed text-faint">
                O servidor revalida lotes FEFO, stock, descontos e receita antes de gravar.
              </p>
            </div>
          </div>
        </aside>
      </div>

      {/* ATENDIMENTO FARMACEUTICO */}
      <Modal
        aberto={Boolean(detalhe)}
        titulo={detalhe?.nome ?? "Medicamento"}
        descricao={detalhe ? `${detalhe.dci ?? detalhe.principio_activo ?? "DCI não registada"} · ${detalhe.dosagem ?? "dosagem não registada"}` : undefined}
        onFechar={() => setDetalhe(null)}
        largura="max-w-2xl"
      >
        {detalhe && (
          <div className="space-y-3 text-sm">
            <div className="grid gap-2 rounded-lg bg-surface-2 p-3 text-xs sm:grid-cols-2">
              <p><span className="text-muted">Forma farmacêutica:</span> {detalhe.forma_farmaceutica ?? "—"}</p>
              <p><span className="text-muted">Apresentação:</span> {detalhe.apresentacao ?? "—"}</p>
              <p><span className="text-muted">Concentração:</span> {detalhe.concentracao ?? detalhe.dosagem ?? "—"}</p>
              <p><span className="text-muted">Fabricante:</span> {detalhe.fabricante ?? "—"}</p>
              <p><span className="text-muted">Categoria:</span> {detalhe.categoria ?? "—"}</p>
              <p><span className="text-muted">Preço de venda:</span> {kz(detalhe.preco_centavos)}</p>
            </div>
            {Boolean(detalhe.controlado) && (
              <Alerta tom="aviso">
                Medicamento controlado{detalhe.categoria_controlo ? ` (${detalhe.categoria_controlo})` : ""}. A dispensa exige receita válida e perfil autorizado.
              </Alerta>
            )}
            {Boolean(detalhe.requer_receita) && !detalhe.controlado && (
              <Alerta tom="aviso">
                Este medicamento exige receita médica. Registe ou selecione a receita válida do cliente antes de
                concluir a venda. O POS não substitui a avaliação do farmacêutico.
              </Alerta>
            )}
            {!detalhe.requer_receita && Number(detalhe.dispensa_classificada) === 1 && !detalhe.controlado && (
              <Alerta tom="sucesso">Medicamento sem exigência de receita médica.</Alerta>
            )}
            {Number(detalhe.dispensa_classificada) !== 1 && (
              <Alerta tom="erro">
                Classificação de dispensa pendente. Não presumir dispensa sem receita: confirme a situação legal
                deste produto e corrija o tipo de dispensa em Medicamentos.
              </Alerta>
            )}
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Disponibilidade por lote (FEFO)</p>
              {lotesDetalhe.length === 0 ? (
                <p className="text-xs text-muted">Sem lotes válidos e não bloqueados nesta filial.</p>
              ) : (
                <div className="overflow-hidden rounded-lg border border-line">
                  <table className="w-full text-xs">
                    <thead className="bg-surface-2 text-left text-[10px] uppercase tracking-wide text-muted">
                      <tr><th className="px-2 py-1.5">Lote</th><th className="px-2 py-1.5">Validade</th><th className="px-2 py-1.5 text-right">Quantidade</th><th className="px-2 py-1.5 text-right">Dias</th></tr>
                    </thead>
                    <tbody>
                      {lotesDetalhe.map((lote) => (
                        <tr key={lote.lote_id} className="border-t border-line/70">
                          <td className="px-2 py-1.5 font-mono">{lote.numero_lote}</td>
                          <td className="px-2 py-1.5">{lote.data_validade}</td>
                          <td className="px-2 py-1.5 text-right">{lote.quantidade}</td>
                          <td className="px-2 py-1.5 text-right">
                            <span className={lote.dias_para_expirar <= 30 ? "font-semibold text-alert-600" : "text-muted"}>{lote.dias_para_expirar}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="mt-2 text-[10px] text-faint">O lote é atribuído pelo servidor por validade mais próxima. Lotes vencidos ou bloqueados são excluídos.</p>
            </div>
            <div className="flex justify-end gap-2">
              <Botao variante="secundario" onClick={() => setDetalhe(null)}>Fechar</Botao>
              <Botao onClick={() => { adicionar(detalhe); setDetalhe(null); }} disabled={detalhe.stock_valido <= 0} icone={<Plus className="h-4 w-4" />}>
                Adicionar ao carrinho
              </Botao>
            </div>
          </div>
        )}
      </Modal>

      {/* VENDAS EM ESPERA */}
      <Modal
        aberto={modalEspera}
        titulo="Vendas em espera"
        descricao="Carrinhos guardados por operador, recuperáveis neste terminal"
        onFechar={() => setModalEspera(false)}
        largura="max-w-2xl"
      >
        {esperas.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">Não existem vendas em espera.</p>
        ) : (
          <ul className="space-y-2">
            {esperas.map((espera) => (
              <li key={espera.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3">
                <div>
                  <p className="font-mono text-xs font-semibold text-content">{espera.referencia}</p>
                  <p className="text-[11px] text-muted">
                    {espera.cliente_nome ?? "Consumidor final"} · {espera.itens.length} artigo(s) · {dataHoraAO(espera.criado_em)}
                  </p>
                  <p className="text-[10px] text-faint">Operador: {espera.utilizador_nome ?? "—"}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-content">{kz(espera.total_estimado_centavos)}</span>
                  <Botao variante="secundario" onClick={() => void retomarEspera(espera)} icone={<PlayCircle className="h-4 w-4" />}>
                    Retomar
                  </Botao>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Modal>

      {/* CONFIGURACAO DO POS */}
      <Modal
        aberto={modalConfig}
        titulo="Configuração do POS"
        descricao="Limite de desconto e métodos aceites nesta farmácia"
        onFechar={() => setModalConfig(false)}
      >
        <div className="space-y-4">
          <Campo
            etiqueta="Limite de desconto sem autorização (%)"
            inputMode="decimal"
            value={configForm.limite}
            onChange={(evento) => setConfigForm({ ...configForm, limite: evento.target.value })}
          />
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Métodos de pagamento</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {["dinheiro", "transferencia", "multicaixa", "multicaixa_express", "tpa", "cartao", "credito", "outro"].map((metodo) => (
                <label key={metodo} className="flex items-center gap-2 rounded-md border border-line px-2 py-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={configForm.metodos.includes(metodo)}
                    onChange={(evento) => setConfigForm({
                      ...configForm,
                      metodos: evento.target.checked
                        ? [...configForm.metodos, metodo]
                        : configForm.metodos.filter((m) => m !== metodo),
                    })}
                    className="h-3.5 w-3.5 accent-emerald-700"
                  />
                  {ETIQUETAS_METODO[metodo] ?? metodo}
                </label>
              ))}
            </div>
            <p className="mt-1 text-[10px] text-faint">Pagamentos electrónicos ficam pendentes até confirmação efectiva.</p>
          </div>
          <div className="flex justify-end gap-2">
            <Botao variante="secundario" onClick={() => setModalConfig(false)}>Cancelar</Botao>
            <Botao onClick={() => void guardarConfiguracoes()} disabled={configForm.metodos.length === 0}>Guardar</Botao>
          </div>
        </div>
      </Modal>

      {/* NOVO CLIENTE */}
      <Modal
        aberto={modalCliente}
        titulo="Registar cliente"
        descricao="Dados usados apenas para histórico, documentos e contacto"
        onFechar={() => setModalCliente(false)}
      >
        <div className="space-y-3">
          <Campo etiqueta="Nome" value={novoCliente.nome} onChange={(e) => setNovoCliente({ ...novoCliente, nome: e.target.value })} />
          <Campo etiqueta="NIF (opcional)" value={novoCliente.nif} onChange={(e) => setNovoCliente({ ...novoCliente, nif: e.target.value })} />
          <Campo etiqueta="Contacto (opcional)" value={novoCliente.telefone} onChange={(e) => setNovoCliente({ ...novoCliente, telefone: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Botao variante="secundario" onClick={() => setModalCliente(false)}>Cancelar</Botao>
            <Botao onClick={() => void criarCliente()} disabled={!novoCliente.nome.trim()}>Registar</Botao>
          </div>
        </div>
      </Modal>

      {/* COMPROVATIVO / DOCUMENTO */}
      <Modal
        aberto={Boolean(recibo)}
        titulo={recibo?.documento_numero ? `Documento ${recibo.documento_numero}` : "Comprovativo de venda"}
        descricao={recibo?.offline ? "Pendente de sincronização — não é documento fiscal" : recibo?.estado_pagamento === "pendente" ? "Pagamento pendente de confirmação" : "Venda registada"}
        onFechar={() => setRecibo(null)}
        largura="max-w-3xl"
      >
        {recibo && (
          <div className="space-y-4">
            <div className="sem-impressao flex flex-wrap items-center gap-2">
              {TAMANHOS_PAPEL.map((opcao) => (
                <button
                  key={opcao.id}
                  type="button"
                  onClick={() => setPapel(opcao.id)}
                  className={`rounded-md border px-2.5 py-1.5 text-[11px] font-semibold ${papel === opcao.id ? "border-emerald-700 bg-emerald-700 text-white" : "border-line bg-surface text-muted"}`}
                >
                  {opcao.etiqueta}
                </button>
              ))}
              <span className="ml-auto text-[10px] text-faint">Pré-visualização · impressão pelo navegador</span>
            </div>

            <div className={`recibo-impressao ${papel} mx-auto rounded-lg border border-line p-4 shadow-sm`}>
              <div className="text-center">
                <Marca tamanho={34} className="mx-auto mb-1" />
                <p className="font-display text-sm font-bold uppercase tracking-wide">{sessao?.empresa.nome}</p>
                <p className="text-[11px]">{contexto?.filial?.nome ?? "Filial activa"}</p>
                <p className="mt-1 font-mono text-[11px]">{recibo.numero}</p>
                <p className="text-[10px]">{dataHoraAO(recibo.criado_em)}</p>
                {segundaVia && <p className="mt-1 border border-current py-0.5 text-[10px] font-bold uppercase">2.ª via</p>}
              </div>
              <div className="mt-2 border-y border-dashed border-current py-1 text-[10px]">
                <p>Cliente: {recibo.cliente_nome ?? "Consumidor final"}{recibo.cliente_nif ? ` · NIF ${recibo.cliente_nif}` : ""}</p>
                <p>Operador: {recibo.utilizador_nome ?? contexto?.operador.nome ?? "—"}</p>
                {recibo.receita_numero && <p>Receita: {recibo.receita_numero}</p>}
              </div>
              <table className="mt-2 w-full text-[10px]">
                <thead>
                  <tr className="border-b border-dashed border-current text-left">
                    <th className="py-0.5">Artigo</th><th className="py-0.5 text-right">Qtd</th>
                    <th className="py-0.5 text-right">P.Unit</th><th className="py-0.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {recibo.itens.map((item, indice) => (
                    <tr key={`${item.descricao}-${indice}`} className="align-top">
                      <td className="py-0.5 pr-1">{item.descricao}{item.data_validade ? <span className="block text-[9px]">Val. {item.data_validade}</span> : null}</td>
                      <td className="py-0.5 text-right">{item.quantidade}</td>
                      <td className="py-0.5 text-right">{kz(item.preco_unitario_centavos)}</td>
                      <td className="py-0.5 text-right">{kz(item.total_centavos)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-2 space-y-0.5 border-t border-dashed border-current pt-1 text-[10px]">
                <div className="flex justify-between"><span>Subtotal</span><span>{kz(recibo.subtotal_centavos)}</span></div>
                {recibo.desconto_centavos > 0 && <div className="flex justify-between"><span>Desconto</span><span>-{kz(recibo.desconto_centavos)}</span></div>}
                <div className="flex justify-between text-xs font-bold"><span>Total</span><span>{kz(recibo.total_centavos)}</span></div>
                {recibo.pagamentos.map((pagamento) => (
                  <div key={pagamento.id} className="flex justify-between">
                    <span>{ETIQUETAS_METODO[pagamento.metodo] ?? pagamento.metodo}{pagamento.referencia ? ` · ${pagamento.referencia}` : ""}{pagamento.estado !== "confirmado" ? " (pendente)" : ""}</span>
                    <span>{kz(pagamento.valor_centavos)}</span>
                  </div>
                ))}
                {(recibo.troco_centavos ?? 0) > 0 && <div className="flex justify-between"><span>Troco</span><span>{kz(recibo.troco_centavos)}</span></div>}
              </div>
              <div className="mt-2 border-t border-dashed border-current pt-1 text-center text-[9px] leading-snug">
                {recibo.documento_numero ? (
                  <>
                    <p className="font-semibold">Documento fiscal {recibo.documento_tipo ?? ""} {recibo.documento_numero}</p>
                    <p>Estado: {recibo.documento_estado ?? "emitido"} · hash interno registado.</p>
                    <p>Não foi confirmado pela AGT através deste terminal.</p>
                  </>
                ) : (
                  <p>Comprovativo interno de venda. Não substitui documento fiscal nem confirma validação da AGT.</p>
                )}
                {recibo.offline && <p className="font-semibold">OFFLINE — aguarda sincronização</p>}
                <p>Obrigado pela preferência.</p>
              </div>
            </div>

            {recibo.estado_pagamento === "pendente" && !recibo.offline && (
              <div className="sem-impressao rounded-lg border border-amber-200 bg-amber-50/60 p-3">
                <p className="text-xs font-semibold text-amber-900">Pagamentos pendentes de confirmação</p>
                <ul className="mt-1 space-y-1">
                  {recibo.pagamentos.filter((p) => p.estado !== "confirmado").map((pagamento) => (
                    <li key={pagamento.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span>{ETIQUETAS_METODO[pagamento.metodo] ?? pagamento.metodo} · {kz(pagamento.valor_centavos)}{pagamento.referencia ? ` · ${pagamento.referencia}` : ""}</span>
                      {contexto?.pode_confirmar_pagamento ? (
                        <button type="button" onClick={() => void confirmarPagamento(pagamento)} className="rounded-md bg-amber-700 px-2 py-1 text-[10px] font-semibold text-white">
                          Confirmar recebimento
                        </button>
                      ) : (
                        <span className="text-[10px] text-amber-800">Aguarda confirmação autorizada</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {recibo.documento_numero && recibo.documento_fiscal_id && (
              <div className="sem-impressao flex flex-wrap gap-2">
                <a href={`/app/factura/${recibo.documento_fiscal_id}`} className="rounded-md border border-line px-3 py-1.5 text-xs font-semibold text-content hover:bg-surface-2">
                  Abrir factura (A4 / 80 mm / 58 mm / PDF)
                </a>
              </div>
            )}
            {recibo.documento_numero && (
              <Alerta tom="info">
                Documento {recibo.documento_numero} emitido localmente com numeração e hash internos. A validação da AGT só deve ser registada no módulo fiscal após confirmação oficial.
              </Alerta>
            )}

            {!recibo.offline && !recibo.documento_numero && contexto?.pode_emitir_documento && (
              <div className="sem-impressao rounded-lg border border-line p-3">
                <p className="text-xs font-semibold text-content">Emitir documento fiscal</p>
                <p className="mb-2 text-[10px] text-muted">Usa a série e o regime configurados. O LUGAFARMA não assume o tratamento fiscal dos produtos.</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Seletor
                    etiqueta="Tipo"
                    value={fiscal.tipo}
                    onChange={(e) => setFiscal({ ...fiscal, tipo: e.target.value, serieId: "" })}
                    opcoes={[
                      { valor: "factura_recibo", etiqueta: "Factura/Recibo" },
                      { valor: "factura", etiqueta: "Factura" },
                    ]}
                  />
                  <Seletor
                    etiqueta="Série"
                    value={fiscal.serieId}
                    onChange={(e) => setFiscal({ ...fiscal, serieId: e.target.value })}
                    opcoes={[{ valor: "", etiqueta: seriesDoTipo.length === 1 ? `${seriesDoTipo[0].prefixo} (automática)` : "Selecionar série" },
                      ...seriesDoTipo.map((s) => ({ valor: s.id, etiqueta: `${s.prefixo}/${s.ano}` }))]}
                  />
                  <Seletor
                    etiqueta="Regime fiscal"
                    value={fiscal.regimeCodigo}
                    onChange={(e) => setFiscal({ ...fiscal, regimeCodigo: e.target.value })}
                    opcoes={[{ valor: "", etiqueta: "Selecionar regime" }, ...(contexto?.regimes_fiscais ?? []).map((r) => ({ valor: r.codigo, etiqueta: `${r.designacao} (${r.taxa_percentagem}%)` }))]}
                  />
                  <Campo
                    etiqueta="NIF do adquirente"
                    value={fiscal.adquirenteNif}
                    onChange={(e) => setFiscal({ ...fiscal, adquirenteNif: e.target.value })}
                    placeholder={recibo.cliente_nif ?? "Obrigatório para factura"}
                  />
                  <Campo
                    etiqueta="Nome do adquirente"
                    value={fiscal.adquirenteNome}
                    onChange={(e) => setFiscal({ ...fiscal, adquirenteNome: e.target.value })}
                    placeholder={recibo.cliente_nome ?? "Consumidor final"}
                    className="sm:col-span-2"
                  />
                </div>
                <div className="mt-2 flex justify-end">
                  <Botao onClick={() => void emitirDocumento()} carregando={aEmitir} icone={<FileText className="h-4 w-4" />}>
                    Emitir documento
                  </Botao>
                </div>
              </div>
            )}

            <div className="sem-impressao flex flex-wrap justify-end gap-2">
              <Botao variante="secundario" onClick={() => imprimir(true)} icone={<Printer className="h-4 w-4" />}>2.ª via</Botao>
              <Botao variante="secundario" onClick={() => imprimir(false)} icone={<Printer className="h-4 w-4" />}>Imprimir</Botao>
              <Botao variante="secundario" onClick={() => imprimir(false, "recibo-a4")} icone={<FileText className="h-4 w-4" />}>PDF (A4)</Botao>
              <Botao onClick={() => { setRecibo(null); setSegundaVia(false); campoPesquisa.current?.focus(); }} icone={<Banknote className="h-4 w-4" />}>
                Nova venda
              </Botao>
            </div>
          </div>
        )}
      </Modal>
    </Pagina>
  );
}
