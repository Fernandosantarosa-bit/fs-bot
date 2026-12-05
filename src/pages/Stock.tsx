import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle, ArrowLeftRight, Boxes, ClipboardCheck, Download, Printer, RefreshCw,
  Search, Warehouse,
} from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dataAO, dataHoraAO, kz } from "../lib/format";
import {
  Alerta, AreaTexto, Botao, Campo, Carregando, Cartao, Kpi, Modal, Pagina, Seletor, Selo,
  Tabela, Td, Th, Vazio,
} from "../components/ui";

interface LotePainel {
  lote_id: string; numero_lote: string; data_validade: string; quantidade_fisica: number;
  quantidade_reservada: number; quantidade_disponivel: number; estado_comercial: string;
}
interface ProdutoPainel {
  id: string; nome: string; dci: string | null; categoria: string | null; categoria_id: string | null; dosagem: string | null;
  preco_venda_centavos: number; stock_minimo: number; stock_fisico: number; stock_disponivel: number;
  stock_reservado: number; stock_bloqueado: number; stock_quarentena: number; stock_danificado: number;
  stock_expirado: number; stock_devolvido: number; valor_custo_centavos: number;
  proxima_validade: string | null; estado: string; lotes: LotePainel[];
}
interface Painel {
  kpis: {
    stock_fisico: number; stock_disponivel: number; stock_reservado: number; stock_bloqueado: number;
    stock_quarentena: number; stock_danificado: number; stock_expirado: number; stock_devolvido: number;
    valor_custo_centavos: number; produtos: number; abaixo_minimo: number; proximos_validade: number;
    expirados: number; reservas_activas: number; quantidade_reservada: number; em_transito: number;
    movimentos_periodo: number; quantidade_movimentada: number;
  };
  produtos: ProdutoPainel[];
}
interface Armazem {
  id: string; nome: string; codigo: string; tipo: string; endereco: string | null;
  stock_fisico: number; stock_disponivel: number; total_locais: number; ativo: number;
}
interface Local {
  id: string; nome: string; codigo: string | null; corredor: string | null; prateleira: string | null;
  posicao: string | null; armazem_id: string; armazem_nome: string | null;
}
interface StockLocal {
  local_id: string; local_nome: string; local_codigo: string; corredor: string | null;
  prateleira: string | null; posicao: string | null; armazem_nome: string; medicamento: string;
  numero_lote: string; data_validade: string; estado_lote: string; quantidade: number;
}
interface Reserva {
  id: string; medicamento: string; numero_lote: string; quantidade: number; quantidade_consumida: number;
  estado: string; expira_em: string; origem_tipo: string; motivo: string | null; expirada: number;
}
interface Transferencia {
  id: string; numero: string; origem_nome: string; destino_nome: string; estado: string;
  quantidade_total: number; quantidade_recebida: number; criado_em: string; expedida_em: string | null;
  recebida_em: string | null; itens?: { id: string; medicamento: string; numero_lote: string; quantidade: number; quantidade_recebida: number }[];
  observacoes: string | null;
}
interface Inventario {
  id: string; numero: string; armazem_nome: string; estado: string; iniciado_em: string;
  total_itens: number; contados: number; divergencias: number;
  itens?: { id: string; medicamento: string; numero_lote: string; quantidade_sistema: number; quantidade_contada: number | null; diferenca: number | null; justificacao: string | null }[];
}
interface Avaliacao {
  id: string; medicamento: string; numero_lote: string; quantidade: number; estado: string;
  motivo: string | null; criado_em: string; devolucao_numero: string | null;
}
interface Alertas {
  total: number; stock_minimo: { id: string; nome: string; stock_disponivel: number; stock_minimo: number }[];
  proximos_validade: { lote_id: string; medicamento: string; numero_lote: string; data_validade: string; quantidade: number }[];
  expirados: { lote_id: string; medicamento: string; numero_lote: string; data_validade: string; quantidade: number }[];
  bloqueados: { lote_id: string; medicamento: string; numero_lote: string; estado_lote: string; quantidade: number }[];
  reservas: { id: string; medicamento: string; expira_em: string; expirada: number }[];
  discrepancias: { id: string; medicamento: string; numero_lote: string; diferenca: number }[];
  reposicao: { medicamento_id: string; medicamento: string; stock_disponivel: number; sugestao_quantidade: number; dias_cobertura: number | null }[];
}
interface Relatorio {
  titulo: string; desde: string; ate: string; colunas: string[];
  linhas: (string | number | null)[][];
}

type Aba = "visao" | "armazens" | "reservas" | "transferencias" | "inventario" | "alertas" | "relatorios";

const ABAS: { id: Aba; nome: string }[] = [
  { id: "visao", nome: "Visão geral" },
  { id: "armazens", nome: "Armazéns" },
  { id: "reservas", nome: "Reservas" },
  { id: "transferencias", nome: "Transferências" },
  { id: "inventario", nome: "Inventário" },
  { id: "alertas", nome: "Alertas" },
  { id: "relatorios", nome: "Relatórios" },
];

const hoje = () => new Date().toISOString().slice(0, 10);
const daquiA30 = () => new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
const ha30dias = () => new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);

const TOM_ESTADO: Record<string, "sucesso" | "aviso" | "erro" | "info" | "neutro"> = {
  activo: "sucesso", normal: "sucesso", confirmada: "sucesso", recebida: "sucesso", concluido: "sucesso",
  reintegrado: "sucesso", activa: "info", rascunho: "neutro", aberto: "info", expedida: "aviso",
  parcial: "aviso", stock_minimo: "aviso", pendente: "aviso", quarentena: "aviso", devolvido: "aviso",
  sem_stock: "erro", expirado: "erro", danificado: "erro", bloqueado: "erro", recolhido: "erro",
  cancelada: "neutro", cancelado: "neutro", rejeitado: "erro", consumida: "neutro", expirada: "erro",
};

function baixar(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export default function Stock() {
  const { temPermissao, sessao } = useAuth();
  const podeEscrever = temPermissao("stock:escrever");
  const [aba, setAba] = useState<Aba>("visao");
  const [painel, setPainel] = useState<Painel | null>(null);
  const [armazens, setArmazens] = useState<Armazem[]>([]);
  const [locais, setLocais] = useState<Local[]>([]);
  const [stockLocal, setStockLocal] = useState<StockLocal[]>([]);
  const [reservas, setReservas] = useState<Reserva[]>([]);
  const [transferencias, setTransferencias] = useState<Transferencia[]>([]);
  const [inventarios, setInventarios] = useState<Inventario[]>([]);
  const [avaliacoes, setAvaliacoes] = useState<Avaliacao[]>([]);
  const [alertas, setAlertas] = useState<Alertas | null>(null);
  const [relatorio, setRelatorio] = useState<Relatorio | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [aProcessar, setAProcessar] = useState(false);

  const [termo, setTermo] = useState("");
  const [categoria, setCategoria] = useState("");
  const [armazemFiltro, setArmazemFiltro] = useState("");
  const [validadeDe, setValidadeDe] = useState("");
  const [validadeAte, setValidadeAte] = useState("");
  const [loteFiltro, setLoteFiltro] = useState("");
  const [movDesde, setMovDesde] = useState("");
  const [movAte, setMovAte] = useState("");

  const [modalArmazem, setModalArmazem] = useState(false);
  const [nomeArmazem, setNomeArmazem] = useState("");
  const [codigoArmazem, setCodigoArmazem] = useState("");
  const [tipoArmazem, setTipoArmazem] = useState("secundario");
  const [enderecoArmazem, setEnderecoArmazem] = useState("");

  const [modalLocal, setModalLocal] = useState(false);
  const [localArmazem, setLocalArmazem] = useState("");
  const [nomeLocal, setNomeLocal] = useState("");
  const [corredorLocal, setCorredorLocal] = useState("");
  const [prateleiraLocal, setPrateleiraLocal] = useState("");
  const [posicaoLocal, setPosicaoLocal] = useState("");

  const [modalReserva, setModalReserva] = useState(false);
  const [reservaMedicamento, setReservaMedicamento] = useState("");
  const [reservaQuantidade, setReservaQuantidade] = useState("1");
  const [reservaExpira, setReservaExpira] = useState(daquiA30());
  const [reservaOrigem, setReservaOrigem] = useState("manual");
  const [reservaMotivo, setReservaMotivo] = useState("");

  const [modalTransferencia, setModalTransferencia] = useState(false);
  const [origemTransferencia, setOrigemTransferencia] = useState("");
  const [destinoTransferencia, setDestinoTransferencia] = useState("");
  const [medicamentoTransferir, setMedicamentoTransferir] = useState("");
  const [quantidadeTransferir, setQuantidadeTransferir] = useState("1");
  const [observacoesTransferencia, setObservacoesTransferencia] = useState("");
  const [expedirJa, setExpedirJa] = useState(true);

  const [modalInventario, setModalInventario] = useState(false);
  const [armazemInventario, setArmazemInventario] = useState("");
  const [observacoesInventario, setObservacoesInventario] = useState("");
  const [inventarioAberto, setInventarioAberto] = useState<Inventario | null>(null);
  const [contagens, setContagens] = useState<Record<string, string>>({});
  const [justificacoes, setJustificacoes] = useState<Record<string, string>>({});

  const [tipoRelatorio, setTipoRelatorio] = useState("entradas_saidas");
  const [desdeRelatorio, setDesdeRelatorio] = useState(ha30dias());
  const [ateRelatorio, setAteRelatorio] = useState(hoje());

  const consultar = useCallback(async () => {
    const q = new URLSearchParams();
    if (termo) q.set("q", termo);
    if (categoria) q.set("categoriaId", categoria);
    if (armazemFiltro) q.set("armazemId", armazemFiltro);
    if (validadeDe) q.set("validadeDe", validadeDe);
    if (validadeAte) q.set("validadeAte", validadeAte);
    if (loteFiltro) q.set("loteNumero", loteFiltro);
    if (movDesde) q.set("desde", movDesde);
    if (movAte) q.set("ate", movAte);
    return pedir<{ dados: Painel }>(`/stock/painel${q.toString() ? `?${q}` : ""}`);
  }, [armazemFiltro, categoria, loteFiltro, movAte, movDesde, termo, validadeAte, validadeDe]);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const [p, a, l, sl, r, t, i, av, al] = await Promise.all([
        consultar(),
        pedir<{ dados: Armazem[] }>("/stock/armazens"),
        pedir<{ dados: Local[] }>("/stock/locais"),
        pedir<{ dados: StockLocal[] }>("/stock/por-local"),
        pedir<{ dados: Reserva[] }>("/stock/reservas"),
        pedir<{ dados: Transferencia[] }>("/stock/transferencias"),
        pedir<{ dados: Inventario[] }>("/stock/inventarios"),
        pedir<{ dados: Avaliacao[] }>("/stock/devolucoes-avaliacao"),
        pedir<{ dados: Alertas }>("/stock/alertas-inteligentes"),
      ]);
      setPainel(p.dados);
      setArmazens(a.dados);
      setLocais(l.dados);
      setStockLocal(sl.dados);
      setReservas(r.dados);
      setTransferencias(t.dados);
      setInventarios(i.dados);
      setAvaliacoes(av.dados);
      setAlertas(al.dados);
      setOrigemTransferencia((actual) => actual || a.dados[0]?.id || "");
      setDestinoTransferencia((actual) => actual || a.dados[1]?.id || a.dados[0]?.id || "");
      setArmazemInventario((actual) => actual || a.dados[0]?.id || "");
      setLocalArmazem((actual) => actual || a.dados[0]?.id || "");
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar o stock.");
    } finally {
      setCarregando(false);
    }
  }, [consultar]);

  useEffect(() => {
    void carregar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessao?.filial_id]);
  useEffect(() => {
    const timer = window.setTimeout(() => { void carregar(); }, 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [termo, categoria, armazemFiltro, validadeDe, validadeAte, loteFiltro, movDesde, movAte]);

  const executar = async (acao: () => Promise<void>, mensagem?: string) => {
    setAProcessar(true);
    setErro(null);
    try {
      await acao();
      if (mensagem) {
        setAviso(mensagem);
        window.setTimeout(() => setAviso(null), 5000);
      }
      await carregar();
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Operação não concluída.");
    } finally {
      setAProcessar(false);
    }
  };

  const produtos = painel?.produtos ?? [];
  const kpis = painel?.kpis;
  const categorias = useMemo(() => {
    const mapa = new Map<string, string>();
    for (const p of produtos) {
      if (p.categoria_id && p.categoria) mapa.set(p.categoria_id, p.categoria);
    }
    return [...mapa.entries()].map(([id, nome]) => ({ id, nome })).sort((a, b) => a.nome.localeCompare(b.nome));
  }, [produtos]);

  const criarArmazem = async (evento: React.FormEvent) => {
    evento.preventDefault();
    await executar(async () => {
      await pedir("/stock/armazens", {
        metodo: "POST",
        corpo: { nome: nomeArmazem, codigo: codigoArmazem, tipo: tipoArmazem, endereco: enderecoArmazem || null },
      });
      setModalArmazem(false);
      setNomeArmazem(""); setCodigoArmazem(""); setEnderecoArmazem("");
    }, "Armazém criado.");
  };

  const criarLocal = async (evento: React.FormEvent) => {
    evento.preventDefault();
    await executar(async () => {
      await pedir("/stock/locais", {
        metodo: "POST",
        corpo: {
          armazemId: localArmazem, nome: nomeLocal,
          corredor: corredorLocal || null, prateleira: prateleiraLocal || null, posicao: posicaoLocal || null,
        },
      });
      setModalLocal(false);
      setNomeLocal(""); setCorredorLocal(""); setPrateleiraLocal(""); setPosicaoLocal("");
    }, "Localização criada.");
  };

  const criarReserva = async (evento: React.FormEvent) => {
    evento.preventDefault();
    await executar(async () => {
      const resposta = await pedir<{ dados: { quantidade: number } }>("/stock/reservas", {
        metodo: "POST",
        corpo: {
          medicamentoId: reservaMedicamento, quantidade: Number(reservaQuantidade),
          expiraEm: reservaExpira, origemTipo: reservaOrigem, motivo: reservaMotivo || null,
        },
      });
      setModalReserva(false);
      setReservaMotivo("");
      setAviso(`Reserva criada: ${resposta.dados.quantidade} unidade(s).`);
      window.setTimeout(() => setAviso(null), 5000);
    });
  };

  const criarTransferencia = async (evento: React.FormEvent) => {
    evento.preventDefault();
    await executar(async () => {
      await pedir("/stock/transferencias-armazem", {
        metodo: "POST",
        corpo: {
          armazemOrigemId: origemTransferencia, armazemDestinoId: destinoTransferencia,
          itens: [{ medicamentoId: medicamentoTransferir, quantidade: Number(quantidadeTransferir) }],
          observacoes: observacoesTransferencia || null, expedir: expedirJa,
        },
      });
      setModalTransferencia(false);
      setObservacoesTransferencia("");
      setAviso(expedirJa ? "Transferência criada e expedida. Aguarda recepção no destino." : "Transferência criada em rascunho.");
      window.setTimeout(() => setAviso(null), 5000);
    });
  };

  const criarInventario = async (evento: React.FormEvent) => {
    evento.preventDefault();
    await executar(async () => {
      const resposta = await pedir<{ dados: Inventario }>("/stock/inventarios", {
        metodo: "POST",
        corpo: { armazemId: armazemInventario, observacoes: observacoesInventario || null },
      });
      setModalInventario(false);
      setAviso(`Inventário ${resposta.dados.numero} aberto.`);
      window.setTimeout(() => setAviso(null), 5000);
      setAba("inventario");
      setInventarioAberto(resposta.dados);
      const mapa: Record<string, string> = {};
      const just: Record<string, string> = {};
      for (const item of resposta.dados.itens ?? []) {
        mapa[item.id] = String(item.quantidade_contada ?? item.quantidade_sistema);
        just[item.id] = item.justificacao ?? "";
      }
      setContagens(mapa);
      setJustificacoes(just);
    });
  };

  const abrirInventario = async (id: string) => {
    await executar(async () => {
      const resposta = await pedir<{ dados: Inventario }>(`/stock/inventarios/${id}`);
      setInventarioAberto(resposta.dados);
      const mapa: Record<string, string> = {};
      const just: Record<string, string> = {};
      for (const item of resposta.dados.itens ?? []) {
        mapa[item.id] = String(item.quantidade_contada ?? item.quantidade_sistema);
        just[item.id] = item.justificacao ?? "";
      }
      setContagens(mapa);
      setJustificacoes(just);
    });
  };

  const guardarContagens = async () => {
    if (!inventarioAberto) return;
    await executar(async () => {
      await pedir(`/stock/inventarios/${inventarioAberto.id}/contagens`, {
        metodo: "POST",
        corpo: {
          contagens: (inventarioAberto.itens ?? []).map((item) => ({
            itemId: item.id, quantidadeContada: Number(contagens[item.id] ?? 0),
            justificacao: justificacoes[item.id] || null,
          })),
        },
      });
    }, "Contagens guardadas.");
  };

  const carregarRelatorio = async () => {
    await executar(async () => {
      const resposta = await pedir<{ dados: Relatorio }>(
        `/stock/relatorios/${tipoRelatorio}?desde=${desdeRelatorio}&ate=${ateRelatorio}`,
      );
      setRelatorio(resposta.dados);
    });
  };

  const exportar = async (formato: "csv" | "xls" | "pdf") => {
    setAProcessar(true);
    setErro(null);
    try {
      const sessaoActual = sessao;
      const resposta = await fetch(
        `/api/stock/relatorios/${tipoRelatorio}/exportar?desde=${desdeRelatorio}&ate=${ateRelatorio}&formato=${formato}`,
        {
          headers: {
            ...(sessaoActual ? { Authorization: `Bearer ${sessaoActual.token}` } : {}),
            ...(sessaoActual?.filial_id ? { "X-Filial-Id": sessaoActual.filial_id } : {}),
          },
        },
      );
      if (!resposta.ok) throw new Error("Não foi possível exportar o relatório.");
      const blob = await resposta.blob();
      if (formato === "pdf") {
        const html = await blob.text();
        const moldura = document.createElement("iframe");
        moldura.style.position = "fixed";
        moldura.style.right = "0";
        moldura.style.bottom = "0";
        moldura.style.width = "0";
        moldura.style.height = "0";
        moldura.style.border = "0";
        moldura.srcdoc = html;
        document.body.appendChild(moldura);
        window.setTimeout(() => moldura.remove(), 60000);
      } else {
        baixar(blob, `stock-${tipoRelatorio}-${desdeRelatorio}_${ateRelatorio}.${formato}`);
      }
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Falha na exportação.");
    } finally {
      setAProcessar(false);
    }
  };

  const acaoTransferencia = (t: Transferencia, accao: "expedir" | "receber" | "cancelar") => {
    const motivo = accao === "cancelar"
      ? window.prompt("Motivo do cancelamento da transferência:")
      : null;
    if (accao === "cancelar" && !motivo) return;
    void executar(async () => {
      await pedir(`/stock/transferencias/${t.id}/${accao}`, {
        metodo: "POST", corpo: accao === "cancelar" ? { motivo } : {},
      });
    }, `Transferência ${t.numero}: ${accao === "expedir" ? "expedida" : accao === "receber" ? "recebida no destino" : "cancelada"}.`);
  };

  const acaoReserva = (r: Reserva, accao: "confirmar" | "cancelar") => {
    const motivo = accao === "cancelar" ? window.prompt("Motivo do cancelamento da reserva:") : null;
    if (accao === "cancelar" && !motivo) return;
    void executar(async () => {
      await pedir(`/stock/reservas/${r.id}/${accao}`, { metodo: "POST", corpo: accao === "cancelar" ? { motivo } : {} });
    }, accao === "confirmar" ? "Reserva confirmada." : "Reserva cancelada.");
  };

  const avaliarDevolucao = (a: Avaliacao, decisao: "reintegrar" | "rejeitar") => {
    const motivo = window.prompt(decisao === "reintegrar"
      ? "Observações da reintegração (opcional):"
      : "Motivo da rejeição/danificação:");
    if (decisao === "rejeitar" && !motivo) return;
    void executar(async () => {
      await pedir(`/stock/devolucoes-avaliacao/${a.id}/avaliar`, {
        metodo: "POST", corpo: { decisao, motivo: motivo || null },
      });
    }, decisao === "reintegrar" ? "Produto reintegrado no stock disponível." : "Devolução rejeitada e bloqueada.");
  };

  return (
    <Pagina
      titulo="Gestão e separação de stock"
      descricao="Stock físico, reservado, disponível e bloqueado por lote, armazém e localização."
      accoes={(
        <Botao variante="secundario" icone={<RefreshCw className="h-4 w-4" />} onClick={() => void carregar()} carregando={carregando}>
          Actualizar
        </Botao>
      )}
    >
      {erro && <Alerta>{erro}</Alerta>}
      {aviso && <Alerta tom="sucesso">{aviso}</Alerta>}

      <div className="flex flex-wrap gap-1 rounded-lg border border-line bg-surface p-1">
        {ABAS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setAba(item.id)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
              aba === item.id ? "bg-navy-700 text-white" : "text-muted hover:bg-surface-2 hover:text-content"
            }`}
          >
            {item.nome}
            {item.id === "alertas" && alertas && alertas.total > 0 && (
              <span className="ml-1.5 rounded-full bg-rose-500 px-1.5 text-[10px] text-white">{alertas.total}</span>
            )}
          </button>
        ))}
      </div>

      {aba === "visao" && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi etiqueta="Stock físico" valor={String(kpis?.stock_fisico ?? 0)} detalhe="Unidades existentes" />
            <Kpi etiqueta="Disponível para venda" valor={String(kpis?.stock_disponivel ?? 0)} detalhe="Físico − reservado − bloqueado" tom="mint" />
            <Kpi etiqueta="Reservado" valor={String(kpis?.stock_reservado ?? 0)} detalhe={`${kpis?.reservas_activas ?? 0} reserva(s) activa(s)`} tom="amber" />
            <Kpi etiqueta="Bloqueado" valor={String(kpis?.stock_bloqueado ?? 0)} detalhe={`Quarentena: ${kpis?.stock_quarentena ?? 0} · Expirado: ${kpis?.stock_expirado ?? 0}`} tom="amber" />
            <Kpi etiqueta="Abaixo do mínimo" valor={String(kpis?.abaixo_minimo ?? 0)} detalhe="Produtos a repor" tom="amber" />
            <Kpi etiqueta="Próximos do vencimento" valor={String(kpis?.proximos_validade ?? 0)} detalhe="Nos próximos 60 dias" tom="amber" />
            <Kpi etiqueta="Valor a custo real" valor={kz(kpis?.valor_custo_centavos ?? 0)} detalhe="Inventário valorizado" tom="mint" />
            <Kpi etiqueta="Em trânsito" valor={String(kpis?.em_transito ?? 0)} detalhe="Transferências por receber" tom="navy" />
          </div>

          <Cartao titulo="Posição por produto" descricao="Cada lote é classificado uma única vez. O disponível nunca conta stock bloqueado ou reservado.">
            <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
                <input
                  value={termo}
                  onChange={(e) => setTermo(e.target.value)}
                  placeholder="Produto, DCI ou código…"
                  className="w-full rounded-md border border-line py-2 pl-9 pr-3 text-sm focus:border-sky-500 focus:outline-none"
                />
              </div>
              <Seletor
                vazio="Todas as categorias"
                opcoes={categorias.map((c) => ({ valor: c.id, etiqueta: c.nome }))}
                value={categoria}
                onChange={(e) => setCategoria(e.target.value)}
              />
              <Seletor
                vazio="Todos os armazéns"
                opcoes={armazens.map((a) => ({ valor: a.id, etiqueta: a.nome }))}
                value={armazemFiltro}
                onChange={(e) => setArmazemFiltro(e.target.value)}
              />
              <input
                value={loteFiltro}
                onChange={(e) => setLoteFiltro(e.target.value)}
                placeholder="Filtrar por lote…"
                className="w-full rounded-md border border-line px-3 py-2 text-sm"
              />
              <label className="flex items-center gap-2 text-xs text-muted">
                Validade de
                <input type="date" value={validadeDe} onChange={(e) => setValidadeDe(e.target.value)} className="w-full rounded-md border border-line px-2 py-1.5 text-sm" />
              </label>
              <label className="flex items-center gap-2 text-xs text-muted">
                até
                <input type="date" value={validadeAte} onChange={(e) => setValidadeAte(e.target.value)} className="w-full rounded-md border border-line px-2 py-1.5 text-sm" />
              </label>
              <label className="flex items-center gap-2 text-xs text-muted">
                Movimentos de
                <input type="date" value={movDesde} onChange={(e) => setMovDesde(e.target.value)} className="w-full rounded-md border border-line px-2 py-1.5 text-sm" />
              </label>
              <label className="flex items-center gap-2 text-xs text-muted">
                até
                <input type="date" value={movAte} onChange={(e) => setMovAte(e.target.value)} className="w-full rounded-md border border-line px-2 py-1.5 text-sm" />
              </label>
            </div>

            {carregando && !painel ? <Carregando /> : produtos.length === 0 ? (
              <Vazio titulo="Sem produtos" descricao="Ajuste os filtros ou receba compras para criar stock." />
            ) : (
              <div className="overflow-x-auto">
                <Tabela cabecalho={(
                  <tr>
                    <Th>Medicamento</Th>
                    <Th>Categoria</Th>
                    <Th>Próxima validade</Th>
                    <Th className="text-right">Físico</Th>
                    <Th className="text-right">Reservado</Th>
                    <Th className="text-right">Disponível</Th>
                    <Th className="text-right">Bloqueado</Th>
                    <Th className="text-right">Mínimo</Th>
                    <Th className="text-right">Valor a custo</Th>
                    <Th>Estado</Th>
                  </tr>
                )}>
                  {produtos.map((p) => (
                    <tr key={p.id} className="hover:bg-surface-2/70">
                      <Td>
                        <p className="font-medium text-content">{p.nome}</p>
                        <p className="text-[11px] text-muted">{p.dci ?? p.dosagem ?? "—"}</p>
                      </Td>
                      <Td><span className="text-xs">{p.categoria ?? "—"}</span></Td>
                      <Td><span className="text-xs">{p.proxima_validade ? dataAO(p.proxima_validade) : "—"}</span></Td>
                      <Td className="text-right">{p.stock_fisico}</Td>
                      <Td className="text-right text-amber-600">{p.stock_reservado}</Td>
                      <Td className="text-right font-semibold text-mint-700">{p.stock_disponivel}</Td>
                      <Td className="text-right text-rose-600">{p.stock_bloqueado}</Td>
                      <Td className="text-right text-xs text-muted">{p.stock_minimo}</Td>
                      <Td className="text-right text-xs">{kz(p.valor_custo_centavos)}</Td>
                      <Td><Selo tom={TOM_ESTADO[p.estado] ?? "neutro"}>{p.estado.replace("_", " ")}</Selo></Td>
                    </tr>
                  ))}
                </Tabela>
              </div>
            )}
          </Cartao>
        </>
      )}

      {aba === "armazens" && (
        <>
          <Cartao
            titulo="Armazéns da farmácia"
            descricao="Cada armazém tem localizações próprias e stock calculado pelos movimentos."
            acao={podeEscrever ? (
              <div className="flex gap-2">
                <Botao variante="secundario" onClick={() => setModalLocal(true)}>Nova localização</Botao>
                <Botao icone={<Warehouse className="h-4 w-4" />} onClick={() => setModalArmazem(true)}>Novo armazém</Botao>
              </div>
            ) : undefined}
          >
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {armazens.map((a) => (
                <div key={a.id} className="rounded-lg border border-line bg-surface-2/50 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-content">{a.nome}</p>
                      <p className="text-[11px] uppercase tracking-wide text-muted">{a.codigo} · {a.tipo}</p>
                    </div>
                    <Selo tom={a.ativo ? "sucesso" : "neutro"}>{a.ativo ? "Activo" : "Inactivo"}</Selo>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                    <div><p className="text-lg font-semibold">{a.stock_fisico}</p><p className="text-muted">Físico</p></div>
                    <div><p className="text-lg font-semibold text-mint-700">{a.stock_disponivel}</p><p className="text-muted">Disponível</p></div>
                    <div><p className="text-lg font-semibold">{a.total_locais}</p><p className="text-muted">Locais</p></div>
                  </div>
                  {a.endereco && <p className="mt-2 text-xs text-muted">{a.endereco}</p>}
                </div>
              ))}
            </div>
          </Cartao>

          <Cartao titulo="Stock por localização" descricao="Quantidade física por corredor, prateleira e posição.">
            {stockLocal.length === 0 ? <Vazio titulo="Sem stock localizado" descricao="As entradas antigas aparecem como sem localização até serem organizadas." /> : (
              <div className="overflow-x-auto">
                <Tabela cabecalho={<tr><Th>Armazém</Th><Th>Localização</Th><Th>Medicamento</Th><Th>Lote</Th><Th>Validade</Th><Th className="text-right">Quantidade</Th></tr>}>
                  {stockLocal.map((s) => (
                    <tr key={`${s.local_id}-${s.numero_lote}-${s.medicamento}`}>
                      <Td>{s.armazem_nome}</Td>
                      <Td>
                        <p>{s.local_nome}</p>
                        <p className="text-[10px] text-muted">{[s.corredor, s.prateleira, s.posicao].filter(Boolean).join(" · ") || s.local_codigo}</p>
                      </Td>
                      <Td>{s.medicamento}</Td>
                      <Td><span className="font-mono text-xs">{s.numero_lote}</span></Td>
                      <Td><span className="text-xs">{dataAO(s.data_validade)}</span></Td>
                      <Td className="text-right font-medium">{s.quantidade}</Td>
                    </tr>
                  ))}
                </Tabela>
              </div>
            )}
          </Cartao>

          <Cartao titulo="Localizações" descricao="Corredor, prateleira e posição para contagens e picking.">
            {locais.length === 0 ? <Vazio titulo="Sem localizações" descricao="Crie corredores e prateleiras para organizar o stock." /> : (
              <Tabela cabecalho={<tr><Th>Armazém</Th><Th>Localização</Th><Th>Corredor</Th><Th>Prateleira</Th><Th>Posição</Th></tr>}>
                {locais.map((l) => (
                  <tr key={l.id}>
                    <Td>{l.armazem_nome ?? "—"}</Td>
                    <Td><span className="font-medium">{l.nome}</span> {l.codigo && <span className="text-[10px] text-muted">({l.codigo})</span>}</Td>
                    <Td>{l.corredor ?? "—"}</Td>
                    <Td>{l.prateleira ?? "—"}</Td>
                    <Td>{l.posicao ?? "—"}</Td>
                  </tr>
                ))}
              </Tabela>
            )}
          </Cartao>
        </>
      )}

      {aba === "reservas" && (
        <>
          <Cartao
            titulo="Reservas de stock"
            descricao="A reserva reduz a disponibilidade comercial, mas não o stock físico."
            acao={podeEscrever ? <Botao onClick={() => setModalReserva(true)}>Nova reserva</Botao> : undefined}
          >
            {reservas.length === 0 ? <Vazio titulo="Sem reservas" descricao="Reserve stock para encomendas com prazo controlado." /> : (
              <div className="overflow-x-auto">
                <Tabela cabecalho={(
                  <tr><Th>Medicamento</Th><Th>Lote</Th><Th className="text-right">Qtd.</Th><Th>Expira</Th><Th>Origem</Th><Th>Estado</Th><Th /></tr>
                )}>
                  {reservas.map((r) => (
                    <tr key={r.id}>
                      <Td>{r.medicamento}</Td>
                      <Td><span className="font-mono text-xs">{r.numero_lote}</span></Td>
                      <Td className="text-right">{r.quantidade - r.quantidade_consumida}</Td>
                      <Td><span className={`text-xs ${r.expirada ? "text-rose-600" : ""}`}>{dataHoraAO(r.expira_em)}</span></Td>
                      <Td><span className="text-xs">{r.origem_tipo}</span></Td>
                      <Td><Selo tom={TOM_ESTADO[r.estado] ?? "neutro"}>{r.estado}</Selo></Td>
                      <Td className="text-right">
                        {podeEscrever && ["activa", "confirmada"].includes(r.estado) && (
                          <div className="flex justify-end gap-1">
                            {r.estado === "activa" && <button className="text-xs text-sky-600" onClick={() => acaoReserva(r, "confirmar")}>Confirmar</button>}
                            <button className="text-xs text-rose-600" onClick={() => acaoReserva(r, "cancelar")}>Cancelar</button>
                          </div>
                        )}
                      </Td>
                    </tr>
                  ))}
                </Tabela>
              </div>
            )}
          </Cartao>

          <Cartao titulo="Devoluções em avaliação" descricao="Produtos devolvidos ficam bloqueados até decisão de reintegração.">
            {avaliacoes.length === 0 ? <Vazio titulo="Sem devoluções pendentes" descricao="As devoluções avaliadas aparecem no histórico." /> : (
              <Tabela cabecalho={<tr><Th>Medicamento</Th><Th>Lote</Th><Th className="text-right">Qtd.</Th><Th>Devolução</Th><Th>Motivo</Th><Th /></tr>}>
                {avaliacoes.map((a) => (
                  <tr key={a.id}>
                    <Td>{a.medicamento}</Td>
                    <Td><span className="font-mono text-xs">{a.numero_lote}</span></Td>
                    <Td className="text-right">{a.quantidade}</Td>
                    <Td><span className="text-xs">{a.devolucao_numero ?? "—"}</span></Td>
                    <Td><span className="text-xs text-muted">{a.motivo ?? "—"}</span></Td>
                    <Td className="text-right">
                      {podeEscrever && (
                        <div className="flex justify-end gap-2">
                          <button className="text-xs text-mint-700" onClick={() => avaliarDevolucao(a, "reintegrar")}>Reintegrar</button>
                          <button className="text-xs text-rose-600" onClick={() => avaliarDevolucao(a, "rejeitar")}>Rejeitar</button>
                        </div>
                      )}
                    </Td>
                  </tr>
                ))}
              </Tabela>
            )}
          </Cartao>
        </>
      )}

      {aba === "transferencias" && (
        <Cartao
          titulo="Transferências entre armazéns"
          descricao="Duas fases: expedição baixa na origem; recepção dá entrada no destino."
          acao={podeEscrever ? <Botao icone={<ArrowLeftRight className="h-4 w-4" />} onClick={() => setModalTransferencia(true)}>Nova transferência</Botao> : undefined}
        >
          {transferencias.length === 0 ? <Vazio titulo="Sem transferências" descricao="Crie uma transferência para mover stock entre armazéns." /> : (
            <div className="space-y-3">
              {transferencias.map((t) => (
                <div key={t.id} className="rounded-lg border border-line p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium text-content">{t.numero} <span className="text-xs font-normal text-muted">{t.origem_nome} → {t.destino_nome}</span></p>
                      <p className="text-[11px] text-muted">{dataHoraAO(t.criado_em)} · {t.quantidade_recebida}/{t.quantidade_total} recebidas</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Selo tom={TOM_ESTADO[t.estado] ?? "neutro"}>{t.estado}</Selo>
                      {podeEscrever && t.estado === "rascunho" && <Botao variante="secundario" onClick={() => acaoTransferencia(t, "expedir")}>Expedir</Botao>}
                      {podeEscrever && ["expedida", "parcial"].includes(t.estado) && <Botao onClick={() => acaoTransferencia(t, "receber")}>Confirmar recepção</Botao>}
                      {podeEscrever && ["rascunho", "expedida", "parcial"].includes(t.estado) && (
                        <button className="text-xs text-rose-600" onClick={() => acaoTransferencia(t, "cancelar")}>Cancelar</button>
                      )}
                    </div>
                  </div>
                  {t.itens && t.itens.length > 0 && (
                    <div className="mt-2 grid gap-1 text-xs text-muted sm:grid-cols-2">
                      {t.itens.map((i) => <span key={i.id}>{i.medicamento} · lote {i.numero_lote}: {i.quantidade_recebida}/{i.quantidade}</span>)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Cartao>
      )}

      {aba === "inventario" && (
        <>
          <Cartao
            titulo="Inventários físicos"
            descricao="Contagem por lote e localização, com ajustes justificados."
            acao={podeEscrever ? <Botao icone={<ClipboardCheck className="h-4 w-4" />} onClick={() => setModalInventario(true)}>Novo inventário</Botao> : undefined}
          >
            {inventarios.length === 0 ? <Vazio titulo="Sem inventários" descricao="Abra um inventário para contar o armazém." /> : (
              <Tabela cabecalho={<tr><Th>Número</Th><Th>Armazém</Th><Th>Estado</Th><Th className="text-right">Itens</Th><Th className="text-right">Contados</Th><Th className="text-right">Divergências</Th><Th /></tr>}>
                {inventarios.map((i) => (
                  <tr key={i.id}>
                    <Td><span className="font-mono text-xs">{i.numero}</span></Td>
                    <Td>{i.armazem_nome}</Td>
                    <Td><Selo tom={TOM_ESTADO[i.estado] ?? "neutro"}>{i.estado}</Selo></Td>
                    <Td className="text-right">{i.total_itens}</Td>
                    <Td className="text-right">{i.contados}</Td>
                    <Td className="text-right text-rose-600">{i.divergencias}</Td>
                    <Td className="text-right"><button className="text-xs text-sky-600" onClick={() => void abrirInventario(i.id)}>Abrir</button></Td>
                  </tr>
                ))}
              </Tabela>
            )}
          </Cartao>

          {inventarioAberto && (
            <Cartao
              titulo={`Contagem ${inventarioAberto.numero}`}
              descricao={`${inventarioAberto.armazem_nome} · ${inventarioAberto.estado}`}
              acao={inventarioAberto.estado === "aberto" && podeEscrever ? (
                <div className="flex gap-2">
                  <Botao variante="secundario" onClick={() => void guardarContagens()} carregando={aProcessar}>Guardar contagens</Botao>
                  <Botao onClick={() => {
                    const obs = window.prompt("Observações finais (opcional):") ?? "";
                    void executar(async () => {
                      await pedir(`/stock/inventarios/${inventarioAberto.id}/finalizar`, { metodo: "POST", corpo: { observacoes: obs || null } });
                      setInventarioAberto(null);
                    }, "Inventário concluído e ajustes lançados.");
                  }}>Finalizar</Botao>
                </div>
              ) : undefined}
            >
              <div className="overflow-x-auto">
                <Tabela cabecalho={<tr><Th>Medicamento</Th><Th>Lote</Th><Th className="text-right">Sistema</Th><Th>Contagem</Th><Th>Justificação</Th></tr>}>
                  {(inventarioAberto.itens ?? []).map((item) => (
                    <tr key={item.id}>
                      <Td>{item.medicamento}</Td>
                      <Td><span className="font-mono text-xs">{item.numero_lote}</span></Td>
                      <Td className="text-right">{item.quantidade_sistema}</Td>
                      <Td>
                        <input
                          type="number" min="0" value={contagens[item.id] ?? ""}
                          disabled={inventarioAberto.estado !== "aberto"}
                          onChange={(e) => setContagens((act) => ({ ...act, [item.id]: e.target.value }))}
                          className="w-24 rounded-md border border-line px-2 py-1 text-sm"
                        />
                      </Td>
                      <Td>
                        <input
                          value={justificacoes[item.id] ?? ""}
                          disabled={inventarioAberto.estado !== "aberto"}
                          onChange={(e) => setJustificacoes((act) => ({ ...act, [item.id]: e.target.value }))}
                          placeholder="Obrigatória se divergir"
                          className="w-full rounded-md border border-line px-2 py-1 text-sm"
                        />
                      </Td>
                    </tr>
                  ))}
                </Tabela>
              </div>
            </Cartao>
          )}
        </>
      )}

      {aba === "alertas" && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi etiqueta="Total de alertas" valor={String(alertas?.total ?? 0)} tom="amber" />
            <Kpi etiqueta="Stock mínimo" valor={String(alertas?.stock_minimo.length ?? 0)} tom="amber" />
            <Kpi etiqueta="Expirados" valor={String(alertas?.expirados.length ?? 0)} tom="amber" />
            <Kpi etiqueta="Reservas a expirar" valor={String(alertas?.reservas.length ?? 0)} tom="amber" />
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            <Cartao titulo="Reposição sugerida" descricao="Média de vendas, prazo de fornecimento e stock disponível.">
              {!alertas?.reposicao.length ? <Vazio titulo="Sem sugestões" descricao="Não há produtos em risco de rutura." /> : (
                <Tabela cabecalho={<tr><Th>Medicamento</Th><Th className="text-right">Disponível</Th><Th className="text-right">Cobertura</Th><Th className="text-right">Comprar</Th></tr>}>
                  {alertas.reposicao.map((r) => (
                    <tr key={r.medicamento_id}>
                      <Td>{r.medicamento}</Td>
                      <Td className="text-right">{r.stock_disponivel}</Td>
                      <Td className="text-right">{r.dias_cobertura ?? "—"} dias</Td>
                      <Td className="text-right font-semibold text-mint-700">{r.sugestao_quantidade}</Td>
                    </tr>
                  ))}
                </Tabela>
              )}
            </Cartao>
            <Cartao titulo="Lotes bloqueados" descricao="Expirados, danificados, recolhidos ou em quarentena.">
              {!alertas?.bloqueados.length ? <Vazio titulo="Sem lotes bloqueados" /> : (
                <Tabela cabecalho={<tr><Th>Lote</Th><Th>Medicamento</Th><Th>Estado</Th><Th className="text-right">Qtd.</Th></tr>}>
                  {alertas.bloqueados.map((l) => (
                    <tr key={l.lote_id}>
                      <Td><span className="font-mono text-xs">{l.numero_lote}</span></Td>
                      <Td>{l.medicamento}</Td>
                      <Td><Selo tom={TOM_ESTADO[l.estado_lote] ?? "erro"}>{l.estado_lote}</Selo></Td>
                      <Td className="text-right">{l.quantidade}</Td>
                    </tr>
                  ))}
                </Tabela>
              )}
            </Cartao>
            <Cartao titulo="Próximos do vencimento" descricao="Prioridade FEFO nos próximos 60 dias.">
              {!alertas?.proximos_validade.length ? <Vazio titulo="Nada a expirar" /> : (
                <Tabela cabecalho={<tr><Th>Lote</Th><Th>Medicamento</Th><Th>Validade</Th><Th className="text-right">Qtd.</Th></tr>}>
                  {alertas.proximos_validade.map((l) => (
                    <tr key={l.lote_id}>
                      <Td><span className="font-mono text-xs">{l.numero_lote}</span></Td>
                      <Td>{l.medicamento}</Td>
                      <Td><span className="text-xs">{dataAO(l.data_validade)}</span></Td>
                      <Td className="text-right">{l.quantidade}</Td>
                    </tr>
                  ))}
                </Tabela>
              )}
            </Cartao>
            <Cartao titulo="Divergências de inventário" descricao="Contagens por reconciliar em inventários abertos.">
              {!alertas?.discrepancias.length ? <Vazio titulo="Sem divergências" /> : (
                <Tabela cabecalho={<tr><Th>Medicamento</Th><Th>Lote</Th><Th className="text-right">Diferença</Th></tr>}>
                  {alertas.discrepancias.map((d) => (
                    <tr key={d.id}>
                      <Td>{d.medicamento}</Td>
                      <Td><span className="font-mono text-xs">{d.numero_lote}</span></Td>
                      <Td className="text-right text-rose-600">{d.diferenca}</Td>
                    </tr>
                  ))}
                </Tabela>
              )}
            </Cartao>
          </div>
        </>
      )}

      {aba === "relatorios" && (
        <Cartao
          titulo="Relatórios de stock"
          descricao="Entradas e saídas, perdas, reservas e transferências com exportação."
        >
          <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            <Seletor
              value={tipoRelatorio} onChange={(e) => setTipoRelatorio(e.target.value)}
              opcoes={[
                { valor: "entradas_saidas", etiqueta: "Entradas e saídas" },
                { valor: "perdas_expirados", etiqueta: "Perdas e expirados" },
                { valor: "reservas", etiqueta: "Reservas" },
                { valor: "transferencias", etiqueta: "Transferências" },
              ]}
            />
            <Campo etiqueta="Desde" type="date" value={desdeRelatorio} onChange={(e) => setDesdeRelatorio(e.target.value)} />
            <Campo etiqueta="Até" type="date" value={ateRelatorio} onChange={(e) => setAteRelatorio(e.target.value)} />
            <div className="flex items-end"><Botao onClick={() => void carregarRelatorio()} carregando={aProcessar}>Gerar</Botao></div>
            <div className="flex items-end gap-2">
              <Botao variante="secundario" icone={<Download className="h-4 w-4" />} onClick={() => void exportar("csv")}>CSV</Botao>
              <Botao variante="secundario" onClick={() => void exportar("xls")}>Excel</Botao>
              <Botao variante="secundario" icone={<Printer className="h-4 w-4" />} onClick={() => void exportar("pdf")}>PDF</Botao>
            </div>
          </div>
          {!relatorio ? <Vazio titulo="Sem relatório gerado" descricao="Escolha o tipo e o período e clique em Gerar." /> : (
            <div className="overflow-x-auto">
              <p className="mb-2 text-xs text-muted">{relatorio.titulo} · {dataAO(relatorio.desde)} a {dataAO(relatorio.ate)} · {relatorio.linhas.length} linha(s)</p>
              <Tabela cabecalho={<tr>{relatorio.colunas.map((c) => <Th key={c}>{c}</Th>)}</tr>}>
                {relatorio.linhas.map((linha, indice) => (
                  <tr key={indice}>{linha.map((valor, i) => <Td key={i}>{valor ?? "—"}</Td>)}</tr>
                ))}
              </Tabela>
            </div>
          )}
        </Cartao>
      )}

      <Modal aberto={modalArmazem} titulo="Novo armazém" onFechar={() => setModalArmazem(false)}>
        <form onSubmit={criarArmazem} className="space-y-3">
          <Campo etiqueta="Nome" required value={nomeArmazem} onChange={(e) => setNomeArmazem(e.target.value)} />
          <Campo etiqueta="Código" required value={codigoArmazem} onChange={(e) => setCodigoArmazem(e.target.value)} placeholder="Ex.: ARM-02" />
          <Seletor etiqueta="Tipo" value={tipoArmazem} onChange={(e) => setTipoArmazem(e.target.value)} opcoes={[
            { valor: "secundario", etiqueta: "Secundário" }, { valor: "quarentena", etiqueta: "Quarentena" },
            { valor: "devolucoes", etiqueta: "Devoluções" }, { valor: "principal", etiqueta: "Principal" },
          ]} />
          <Campo etiqueta="Endereço (opcional)" value={enderecoArmazem} onChange={(e) => setEnderecoArmazem(e.target.value)} />
          <div className="flex justify-end gap-2 border-t border-line/70 pt-3">
            <Botao type="button" variante="secundario" onClick={() => setModalArmazem(false)}>Cancelar</Botao>
            <Botao type="submit" carregando={aProcessar}>Criar armazém</Botao>
          </div>
        </form>
      </Modal>

      <Modal aberto={modalLocal} titulo="Nova localização" onFechar={() => setModalLocal(false)}>
        <form onSubmit={criarLocal} className="space-y-3">
          <Seletor etiqueta="Armazém" required value={localArmazem} onChange={(e) => setLocalArmazem(e.target.value)}
            opcoes={armazens.map((a) => ({ valor: a.id, etiqueta: a.nome }))} />
          <Campo etiqueta="Nome" required value={nomeLocal} onChange={(e) => setNomeLocal(e.target.value)} />
          <div className="grid grid-cols-3 gap-2">
            <Campo etiqueta="Corredor" value={corredorLocal} onChange={(e) => setCorredorLocal(e.target.value)} />
            <Campo etiqueta="Prateleira" value={prateleiraLocal} onChange={(e) => setPrateleiraLocal(e.target.value)} />
            <Campo etiqueta="Posição" value={posicaoLocal} onChange={(e) => setPosicaoLocal(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 border-t border-line/70 pt-3">
            <Botao type="button" variante="secundario" onClick={() => setModalLocal(false)}>Cancelar</Botao>
            <Botao type="submit" carregando={aProcessar}>Criar localização</Botao>
          </div>
        </form>
      </Modal>

      <Modal aberto={modalReserva} titulo="Nova reserva" descricao="A quantidade fica indisponível para outras vendas até confirmação ou expiração." onFechar={() => setModalReserva(false)}>
        <form onSubmit={criarReserva} className="space-y-3">
          <Seletor etiqueta="Medicamento" required value={reservaMedicamento} onChange={(e) => setReservaMedicamento(e.target.value)}
            vazio="Selecione" opcoes={produtos.map((p) => ({ valor: p.id, etiqueta: `${p.nome} (${p.stock_disponivel} disp.)` }))} />
          <Campo etiqueta="Quantidade" type="number" min="1" required value={reservaQuantidade} onChange={(e) => setReservaQuantidade(e.target.value)} />
          <Campo etiqueta="Expira em" type="date" required value={reservaExpira} onChange={(e) => setReservaExpira(e.target.value)} />
          <Seletor etiqueta="Origem" value={reservaOrigem} onChange={(e) => setReservaOrigem(e.target.value)}
            opcoes={[{ valor: "manual", etiqueta: "Manual" }, { valor: "encomenda", etiqueta: "Encomenda" }, { valor: "venda", etiqueta: "Venda" }]} />
          <AreaTexto etiqueta="Motivo (opcional)" rows={2} value={reservaMotivo} onChange={(e) => setReservaMotivo(e.target.value)} />
          <div className="flex justify-end gap-2 border-t border-line/70 pt-3">
            <Botao type="button" variante="secundario" onClick={() => setModalReserva(false)}>Cancelar</Botao>
            <Botao type="submit" carregando={aProcessar}>Reservar</Botao>
          </div>
        </form>
      </Modal>

      <Modal aberto={modalTransferencia} titulo="Nova transferência" descricao="A baixa na origem só acontece na expedição; a entrada no destino exige confirmação." onFechar={() => setModalTransferencia(false)}>
        <form onSubmit={criarTransferencia} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Seletor etiqueta="Armazém de origem" required value={origemTransferencia} onChange={(e) => setOrigemTransferencia(e.target.value)}
              opcoes={armazens.map((a) => ({ valor: a.id, etiqueta: a.nome }))} />
            <Seletor etiqueta="Armazém de destino" required value={destinoTransferencia} onChange={(e) => setDestinoTransferencia(e.target.value)}
              opcoes={armazens.filter((a) => a.id !== origemTransferencia).map((a) => ({ valor: a.id, etiqueta: a.nome }))} />
          </div>
          <Seletor etiqueta="Medicamento" required value={medicamentoTransferir} onChange={(e) => setMedicamentoTransferir(e.target.value)}
            vazio="Selecione" opcoes={produtos.map((p) => ({ valor: p.id, etiqueta: `${p.nome} (${p.stock_disponivel} disp.)` }))} />
          <Campo etiqueta="Quantidade" type="number" min="1" required value={quantidadeTransferir} onChange={(e) => setQuantidadeTransferir(e.target.value)} ajuda="A saída segue FEFO." />
          <AreaTexto etiqueta="Observações (opcional)" rows={2} value={observacoesTransferencia} onChange={(e) => setObservacoesTransferencia(e.target.value)} />
          <label className="flex items-center gap-2 text-sm text-content">
            <input type="checkbox" checked={expedirJa} onChange={(e) => setExpedirJa(e.target.checked)} />
            Expedir imediatamente (baixa na origem)
          </label>
          <div className="flex justify-end gap-2 border-t border-line/70 pt-3">
            <Botao type="button" variante="secundario" onClick={() => setModalTransferencia(false)}>Cancelar</Botao>
            <Botao type="submit" carregando={aProcessar}>{expedirJa ? "Criar e expedir" : "Criar rascunho"}</Botao>
          </div>
        </form>
      </Modal>

      <Modal aberto={modalInventario} titulo="Novo inventário" onFechar={() => setModalInventario(false)}>
        <form onSubmit={criarInventario} className="space-y-3">
          <Seletor etiqueta="Armazém" required value={armazemInventario} onChange={(e) => setArmazemInventario(e.target.value)}
            opcoes={armazens.map((a) => ({ valor: a.id, etiqueta: a.nome }))} />
          <AreaTexto etiqueta="Observações (opcional)" rows={2} value={observacoesInventario} onChange={(e) => setObservacoesInventario(e.target.value)} />
          <p className="text-xs text-muted">O inventário congela a fotografia do sistema por lote. Contagens divergentes exigem justificação antes do ajuste.</p>
          <div className="flex justify-end gap-2 border-t border-line/70 pt-3">
            <Botao type="button" variante="secundario" onClick={() => setModalInventario(false)}>Cancelar</Botao>
            <Botao type="submit" carregando={aProcessar}>Abrir inventário</Botao>
          </div>
        </form>
      </Modal>

      {alertas && alertas.expirados.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{alertas.expirados.length} lote(s) expirado(s) com stock. Estes lotes estão automaticamente bloqueados para venda no servidor.</span>
        </div>
      )}
      {kpis && (
        <div className="flex items-center gap-2 text-[11px] text-muted">
          <Boxes className="h-3.5 w-3.5" />
          {kpis.produtos} produto(s) · {kpis.movimentos_periodo} movimento(s) no período · {kpis.quantidade_movimentada} unidade(s) movimentada(s)
        </div>
      )}
    </Pagina>
  );
}
