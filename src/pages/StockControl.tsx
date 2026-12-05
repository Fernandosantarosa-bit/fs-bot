import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ClipboardCheck, Download, EyeOff, FileBarChart,
  Printer, RefreshCw, ScanLine, Search, Settings2,
} from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dataAO, dataHoraAO, kz } from "../lib/format";
import {
  Alerta, AreaTexto, Botao, Campo, Carregando, Cartao, Kpi, Modal, Pagina, Seletor,
  Selo, Tabela, Td, Th, Vazio,
} from "../components/ui";

interface Painel {
  stock: {
    stock_fisico: number; stock_disponivel: number; stock_reservado: number;
    stock_bloqueado: number; stock_quarentena: number; stock_danificado: number;
    stock_expirado: number; stock_recolhido: number; stock_devolvido: number;
    valor_custo_centavos: number;
  };
  diferencas: { total: number; unidades: number; valor_centavos: number; itens: Diferenca[] };
  expirados: { unidades: number; valor_centavos: number };
  proximos_validade: { unidades: number; valor_centavos: number; dias: number };
  movimentos_hoje: { quantidade: number; entradas: number; saidas: number; ajustes: number };
  perdas: {
    movimentos: number; unidades: number; valor_movimentos_centavos: number;
    valor_stock_expirado_centavos: number; valor_identificado_centavos: number;
  };
  excesso_stock: {
    total: number; valor_centavos: number;
    itens: { medicamento_id: string; medicamento: string; stock_fisico: number; stock_disponivel: number;
      stock_minimo: number; vendas_30_dias: number; cobertura_dias: number | null;
      valor_custo_centavos: number; parado: boolean; excessivo: boolean }[];
  };
  reposicao: { medicamento_id: string; medicamento: string; stock_disponivel: number;
    stock_minimo: number; media_venda_dia: number; dias_cobertura: number | null; sugestao_quantidade: number }[];
  config: Config;
  actualizado_em: string;
}
interface Config {
  limite_ajuste_unidades: number; limite_ajuste_valor_centavos: number;
  limite_ajustes_dia: number; validade_alerta_dias: number; movimentos_anormais_dia: number;
}
interface Diferenca {
  id: string; medicamento: string; numero_lote: string; numero: string; estado: string;
  quantidade_sistema: number; quantidade_contada: number; diferenca: number; valor_centavos: number;
}
interface AlertaStock {
  id: string; tipo: string; severidade: string; titulo: string; detalhe: string;
  estado: string; referencia_tipo: string | null; referencia_id: string | null; criado_em: string;
}
interface ItemInventario {
  id: string; medicamento: string; numero_lote: string; data_validade: string;
  quantidade_sistema?: number; quantidade_contada: number | null;
  quantidade_primeira_contagem: number | null; quantidade_segunda_contagem: number | null;
  diferenca?: number | null; justificacao: string | null; ajustado: number;
  local_nome: string | null; item_armazem_nome: string | null; codigo_barras: string | null;
  contagem_cega?: boolean;
}
interface Inventario {
  id: string; numero: string; estado: string; tipo: string; contagem_cega: number;
  armazem_id: string; armazem_nome: string; iniciado_em: string; total_itens: number;
  contados: number; divergencias: number | null; contagem_oculta?: boolean;
  aprovacao_id?: string | null; aprovacao?: Aprovacao | null; observacoes?: string | null;
  itens?: ItemInventario[];
}
interface Aprovacao {
  id: string; tipo: string; referencia_tipo: string; referencia_id: string; resumo: string;
  valor_centavos: number; estado: string; solicitado_por: string; solicitado_nome: string;
  solicitado_em: string; decidido_por: string | null; decidido_nome: string | null;
  decidido_em: string | null; decisao_motivo: string | null;
}
interface Movimento {
  id: string; tipo: string; quantidade: number; quantidade_antes: number; quantidade_depois: number;
  motivo: string | null; referencia_tipo: string | null; referencia_id: string | null;
  criado_em: string; medicamento: string; numero_lote: string; data_validade: string;
  funcionario: string | null; armazem: string | null; localizacao: string | null;
}
interface Relatorio {
  titulo: string; desde: string; ate: string; colunas: string[];
  linhas: (string | number | null)[][];
}
interface Armazem { id: string; nome: string; codigo: string }
interface Local { id: string; nome: string; armazem_id: string; corredor: string | null; prateleira: string | null }
interface Categoria { id: string; nome: string }
interface Lote { id: string; numero_lote: string; medicamento: string; data_validade: string }
interface Utilizador { utilizador_id: string; nome: string; papel: string }

type Aba = "fiscalizacao" | "irregularidades" | "contagens" | "aprovacoes" | "rastreabilidade" | "relatorios";

const ABAS: { id: Aba; nome: string }[] = [
  { id: "fiscalizacao", nome: "Fiscalização" },
  { id: "irregularidades", nome: "Irregularidades" },
  { id: "contagens", nome: "Inventário e conferência" },
  { id: "aprovacoes", nome: "Aprovações" },
  { id: "rastreabilidade", nome: "Rastreabilidade" },
  { id: "relatorios", nome: "Relatórios" },
];

const RELATORIOS = [
  { id: "diferencas_inventario", nome: "Diferenças de inventário" },
  { id: "movimentos_funcionario", nome: "Movimentos por funcionário" },
  { id: "perdas_periodo", nome: "Perdas por período" },
  { id: "expirados", nome: "Produtos expirados" },
  { id: "proximos_validade", nome: "Próximos do vencimento" },
  { id: "sem_movimentacao", nome: "Produtos sem movimentação" },
  { id: "historico_ajustes", nome: "Histórico de ajustes" },
  { id: "danificados_devolvidos", nome: "Danificados e devolvidos" },
  { id: "desempenho_armazem", nome: "Desempenho por armazém" },
];

const TIPOS_INVENTARIO = [
  { valor: "geral", etiqueta: "Inventário geral" },
  { valor: "categoria", etiqueta: "Por categoria" },
  { valor: "armazem", etiqueta: "Por armazém" },
  { valor: "prateleira", etiqueta: "Por prateleira/localização" },
  { valor: "lote", etiqueta: "Por lote" },
];

const TIPOS_MOVIMENTO = [
  "entrada", "saida", "venda", "ajuste", "perda", "quebra", "vencimento", "devolucao",
  "transferencia_saida", "transferencia_entrada", "estorno",
];

const TOM_ESTADO: Record<string, "sucesso" | "aviso" | "erro" | "info" | "neutro"> = {
  aberto: "info", aguarda_aprovacao: "aviso", concluido: "sucesso", rejeitado: "erro",
  cancelado: "neutro", pendente: "aviso", aprovada: "sucesso", rejeitada: "erro",
  novo: "aviso", em_analise: "info", resolvido: "sucesso",
};
const TOM_SEVERIDADE: Record<string, "sucesso" | "aviso" | "erro" | "info" | "neutro"> = {
  critica: "erro", alta: "erro", media: "aviso", baixa: "info",
};
const TOM_MOVIMENTO: Record<string, "sucesso" | "aviso" | "erro" | "info" | "neutro"> = {
  entrada: "sucesso", transferencia_entrada: "sucesso", venda: "info", saida: "aviso",
  ajuste: "aviso", perda: "erro", quebra: "erro", vencimento: "erro", devolucao: "neutro", estorno: "neutro",
};

const hoje = () => new Date().toISOString().slice(0, 10);
const ha30dias = () => new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
const doTipo = (tipo: string) => tipo.replace(/_/g, " ");

function baixar(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export default function StockControl() {
  const { sessao, temPermissao } = useAuth();
  const podeEscrever = temPermissao("stock:escrever");
  const podeAprovar = temPermissao("stock:aprovar");
  const podeConfigurar = temPermissao("stock:configurar");

  const [aba, setAba] = useState<Aba>("fiscalizacao");
  const [painel, setPainel] = useState<Painel | null>(null);
  const [inventarios, setInventarios] = useState<Inventario[]>([]);
  const [alertas, setAlertas] = useState<AlertaStock[]>([]);
  const [aprovacoes, setAprovacoes] = useState<Aprovacao[]>([]);
  const [movimentos, setMovimentos] = useState<Movimento[]>([]);
  const [relatorio, setRelatorio] = useState<Relatorio | null>(null);
  const [armazens, setArmazens] = useState<Armazem[]>([]);
  const [locais, setLocais] = useState<Local[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [lotes, setLotes] = useState<Lote[]>([]);
  const [utilizadores, setUtilizadores] = useState<Utilizador[]>([]);
  const [inventarioAberto, setInventarioAberto] = useState<Inventario | null>(null);

  const [carregando, setCarregando] = useState(true);
  const [aProcessar, setAProcessar] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [modalInventario, setModalInventario] = useState(false);
  const [tipoInventario, setTipoInventario] = useState("geral");
  const [armazemInventario, setArmazemInventario] = useState("");
  const [categoriaInventario, setCategoriaInventario] = useState("");
  const [localInventario, setLocalInventario] = useState("");
  const [loteInventario, setLoteInventario] = useState("");
  const [contagemCega, setContagemCega] = useState(true);
  const [observacoesInventario, setObservacoesInventario] = useState("");

  const [contagens, setContagens] = useState<Record<string, string>>({});
  const [justificacoes, setJustificacoes] = useState<Record<string, string>>({});
  const [segundas, setSegundas] = useState<Record<string, string>>({});
  const [codigo, setCodigo] = useState("");
  const [itemDestacado, setItemDestacado] = useState<string | null>(null);

  const [modalConfig, setModalConfig] = useState(false);
  const [config, setConfig] = useState<Config | null>(null);

  const [tipoRelatorio, setTipoRelatorio] = useState("diferencas_inventario");
  const [desde, setDesde] = useState(ha30dias());
  const [ate, setAte] = useState(hoje());
  const [movTipo, setMovTipo] = useState("");
  const [movFuncionario, setMovFuncionario] = useState("");
  const [movDesde, setMovDesde] = useState(ha30dias());
  const [movAte, setMovAte] = useState(hoje());

  const executar = async (acao: () => Promise<void>, mensagem?: string) => {
    setAProcessar(true);
    setErro(null);
    try {
      await acao();
      if (mensagem) {
        setAviso(mensagem);
        window.setTimeout(() => setAviso(null), 5000);
      }
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Operação não concluída.");
    } finally {
      setAProcessar(false);
    }
  };

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const [p, i, al, ap, a] = await Promise.all([
        pedir<{ dados: Painel }>("/stock-control/painel"),
        pedir<{ dados: Inventario[] }>("/stock-control/inventarios"),
        pedir<{ dados: AlertaStock[] }>("/stock-control/alertas"),
        pedir<{ dados: Aprovacao[] }>("/stock-control/aprovacoes?estado=pendente"),
        pedir<{ dados: Armazem[] }>("/stock/armazens"),
      ]);
      setPainel(p.dados);
      setInventarios(i.dados);
      setAlertas(al.dados);
      setAprovacoes(ap.dados);
      setConfig(p.dados.config);
      setArmazens(a.dados);
      setArmazemInventario((actual) => actual || a.dados[0]?.id || "");
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar o STOCK CONTROL.");
    } finally {
      setCarregando(false);
    }
  }, []);

  const carregarAuxiliares = useCallback(async () => {
    const resultados = await Promise.allSettled([
      pedir<{ dados: Categoria[] }>("/categorias"),
      temPermissao("lotes:ler") ? pedir<{ dados: Lote[] }>("/lotes") : Promise.resolve({ dados: [] }),
      temPermissao("utilizadores:ler") ? pedir<{ dados: Utilizador[] }>("/utilizadores") : Promise.resolve({ dados: [] }),
    ]);
    if (resultados[0].status === "fulfilled") setCategorias(resultados[0].value.dados);
    if (resultados[1].status === "fulfilled") setLotes(resultados[1].value.dados);
    if (resultados[2].status === "fulfilled") setUtilizadores(resultados[2].value.dados);
  }, [temPermissao]);

  useEffect(() => {
    void carregar();
    void carregarAuxiliares();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessao?.filial_id]);

  useEffect(() => {
    if (!armazemInventario) return;
    void pedir<{ dados: Local[] }>(`/stock/locais?armazemId=${armazemInventario}`)
      .then((r) => setLocais(r.dados))
      .catch(() => setLocais([]));
  }, [armazemInventario]);

  const carregarMovimentos = useCallback(async () => {
    const q = new URLSearchParams();
    if (movTipo) q.set("tipo", movTipo);
    if (movFuncionario) q.set("utilizadorId", movFuncionario);
    if (movDesde) q.set("desde", movDesde);
    if (movAte) q.set("ate", movAte);
    const r = await pedir<{ dados: Movimento[] }>(`/stock-control/rastreabilidade?${q}`);
    setMovimentos(r.dados);
  }, [movAte, movDesde, movFuncionario, movTipo]);

  useEffect(() => {
    if (aba !== "rastreabilidade") return;
    void carregarMovimentos().catch((falha) => {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar os movimentos.");
    });
  }, [aba, carregarMovimentos]);

  const gerarRelatorio = async () => {
    await executar(async () => {
      const q = new URLSearchParams({ desde, ate });
      const r = await pedir<{ dados: Relatorio }>(`/stock-control/relatorios/${tipoRelatorio}?${q}`);
      setRelatorio(r.dados);
    });
  };

  const exportar = async (formato: "xls" | "pdf") => {
    setAProcessar(true);
    setErro(null);
    try {
      const resposta = await fetch(
        `/api/stock-control/relatorios/${tipoRelatorio}/exportar?desde=${desde}&ate=${ate}&formato=${formato}`,
        {
          headers: {
            ...(sessao ? { Authorization: `Bearer ${sessao.token}` } : {}),
            ...(sessao?.filial_id ? { "X-Filial-Id": sessao.filial_id } : {}),
          },
        },
      );
      if (!resposta.ok) throw new Error("Não foi possível exportar o relatório.");
      const blob = await resposta.blob();
      if (formato === "pdf") {
        const html = await blob.text();
        const moldura = document.createElement("iframe");
        moldura.style.position = "fixed";
        moldura.style.width = "0";
        moldura.style.height = "0";
        moldura.style.border = "0";
        moldura.srcdoc = html;
        document.body.appendChild(moldura);
        window.setTimeout(() => moldura.remove(), 60000);
      } else {
        baixar(blob, `stock-control-${tipoRelatorio}-${desde}_${ate}.xls`);
      }
    } catch (falha) {
      setErro(falha instanceof Error ? falha.message : "Falha na exportação.");
    } finally {
      setAProcessar(false);
    }
  };

  const abrirInventario = async (inventario: Inventario) => {
    await executar(async () => {
      const r = await pedir<{ dados: Inventario }>(`/stock-control/inventarios/${inventario.id}`);
      setInventarioAberto(r.dados);
      setContagens(Object.fromEntries((r.dados.itens ?? []).map((i) =>
        [i.id, i.quantidade_contada === null ? "" : String(i.quantidade_contada)])));
      setJustificacoes(Object.fromEntries((r.dados.itens ?? []).map((i) => [i.id, i.justificacao ?? ""])));
      setSegundas({});
      setItemDestacado(null);
    });
  };

  const criarInventario = async () => {
    await executar(async () => {
      const r = await pedir<{ dados: Inventario }>("/stock-control/inventarios", {
        metodo: "POST",
        corpo: {
          tipo: tipoInventario,
          armazemId: armazemInventario || null,
          categoriaId: categoriaInventario || null,
          localStockId: localInventario || null,
          loteId: loteInventario || null,
          contagemCega,
          observacoes: observacoesInventario || null,
        },
      });
      setModalInventario(false);
      setObservacoesInventario("");
      setInventarioAberto(r.dados);
      setContagens({});
      setJustificacoes({});
      await carregar();
    }, "Inventário criado. A contagem pode começar.");
  };

  const registarContagem = async (item: ItemInventario) => {
    if (!inventarioAberto) return;
    const valor = contagens[item.id];
    if (valor === "" || valor === undefined) {
      setErro("Indique a quantidade contada.");
      return;
    }
    await executar(async () => {
      const r = await pedir<{ dados: Inventario }>(
        `/stock-control/inventarios/${inventarioAberto.id}/contagens`,
        {
          metodo: "POST",
          corpo: { itemId: item.id, quantidade: Number(valor), justificacao: justificacoes[item.id] || null },
        },
      );
      setInventarioAberto(r.dados);
    }, "Contagem registada.");
  };

  const registarSegunda = async (item: ItemInventario) => {
    if (!inventarioAberto) return;
    const valor = segundas[item.id];
    if (valor === "" || valor === undefined) {
      setErro("Indique a quantidade da segunda contagem.");
      return;
    }
    await executar(async () => {
      const r = await pedir<{ dados: Inventario }>(
        `/stock-control/inventarios/${inventarioAberto.id}/segunda-contagem`,
        { metodo: "POST", corpo: { itemId: item.id, quantidade: Number(valor) } },
      );
      setInventarioAberto(r.dados);
    }, "Segunda contagem registada.");
  };

  const procurarCodigo = async () => {
    if (!inventarioAberto || !codigo.trim()) return;
    await executar(async () => {
      const r = await pedir<{ dados: ItemInventario[] }>(
        `/stock-control/inventarios/${inventarioAberto.id}/procurar?codigo=${encodeURIComponent(codigo.trim())}`,
      );
      if (r.dados.length === 1) {
        setItemDestacado(r.dados[0].id);
        setContagens((actual) => ({ ...actual, [r.dados[0].id]: actual[r.dados[0].id] ?? "" }));
        setAviso(`Produto encontrado: ${r.dados[0].medicamento} · lote ${r.dados[0].numero_lote}.`);
      } else {
        setAviso(`${r.dados.length} lotes encontrados para este código. Seleccione a linha correcta.`);
      }
      setCodigo("");
    });
  };

  const finalizar = async () => {
    if (!inventarioAberto) return;
    const observacoes = window.prompt("Observações finais (opcional):") ?? "";
    await executar(async () => {
      const r = await pedir<{ dados: Inventario }>(
        `/stock-control/inventarios/${inventarioAberto.id}/finalizar`,
        { metodo: "POST", corpo: { observacoes: observacoes || null } },
      );
      setInventarioAberto(r.dados);
      await carregar();
      setAviso(r.dados.estado === "aguarda_aprovacao"
        ? "Diferenças relevantes: inventário enviado para aprovação independente."
        : "Inventário concluído e ajustes lançados.");
    });
  };

  const decidir = (aprovacao: Aprovacao, decisao: "aprovada" | "rejeitada") => {
    const motivo = window.prompt(decisao === "aprovada"
      ? "Observação da aprovação (opcional):"
      : "Motivo da rejeição (obrigatório):");
    if (decisao === "rejeitada" && !motivo) return;
    void executar(async () => {
      await pedir(`/stock-control/aprovacoes/${aprovacao.id}/decidir`, {
        metodo: "POST", corpo: { decisao, motivo: motivo || null },
      });
      await carregar();
    }, decisao === "aprovada" ? "Aprovação registada e ajustes lançados." : "Aprovação rejeitada.");
  };

  const estornar = (movimento: Movimento) => {
    const justificacao = window.prompt("Justificação obrigatória do estorno:");
    if (!justificacao) return;
    void executar(async () => {
      await pedir(`/stock-control/movimentos/${movimento.id}/estorno`, {
        metodo: "POST", corpo: { justificacao },
      });
      await carregarMovimentos();
      await carregar();
    }, "Estorno registado. O movimento original mantém-se na auditoria.");
  };

  const analisarAlerta = async (alerta: AlertaStock, estado: string) => {
    await executar(async () => {
      await pedir(`/stock-control/alertas/${alerta.id}`, { metodo: "PATCH", corpo: { estado } });
      await carregar();
    }, "Estado do alerta actualizado.");
  };

  const guardarConfig = async () => {
    if (!config) return;
    await executar(async () => {
      const r = await pedir<{ dados: Config }>("/stock-control/config", {
        metodo: "PATCH",
        corpo: {
          limiteAjusteUnidades: Number(config.limite_ajuste_unidades),
          limiteAjusteValorCentavos: Number(config.limite_ajuste_valor_centavos),
          limiteAjustesDia: Number(config.limite_ajustes_dia),
          validadeAlertaDias: Number(config.validade_alerta_dias),
          movimentosAnormaisDia: Number(config.movimentos_anormais_dia),
        },
      });
      setConfig(r.dados);
      setModalConfig(false);
      await carregar();
    }, "Limites de controlo actualizados.");
  };

  const pendentes = useMemo(() => aprovacoes.filter((a) => a.estado === "pendente"), [aprovacoes]);
  const alertasAbertos = useMemo(() => alertas.filter((a) => a.estado !== "resolvido"), [alertas]);
  const minhas = (solicitadoPor: string) => solicitadoPor === sessao?.utilizador.id;

  return (
    <Pagina
      titulo="STOCK CONTROL"
      descricao="Fiscalização, rastreabilidade e prevenção de perdas. Alertas para análise — sem acusações automáticas."
      accoes={(
        <div className="flex gap-2">
          {podeConfigurar && (
            <Botao variante="secundario" icone={<Settings2 className="h-4 w-4" />} onClick={() => setModalConfig(true)}>
              Limites
            </Botao>
          )}
          <Botao variante="secundario" icone={<RefreshCw className="h-4 w-4" />} onClick={() => void carregar()} carregando={carregando}>
            Actualizar
          </Botao>
        </div>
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
            {item.id === "irregularidades" && alertasAbertos.length > 0 && (
              <span className="ml-1.5 rounded-full bg-rose-500 px-1.5 text-[10px] text-white">{alertasAbertos.length}</span>
            )}
            {item.id === "aprovacoes" && pendentes.length > 0 && (
              <span className="ml-1.5 rounded-full bg-amber-500 px-1.5 text-[10px] text-white">{pendentes.length}</span>
            )}
          </button>
        ))}
      </div>

      {aba === "fiscalizacao" && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi etiqueta="Stock físico" valor={String(painel?.stock.stock_fisico ?? 0)} detalhe="Existência real" />
            <Kpi etiqueta="Stock disponível" valor={String(painel?.stock.stock_disponivel ?? 0)} detalhe="Físico − reservado − bloqueado" tom="mint" />
            <Kpi etiqueta="Reservado" valor={String(painel?.stock.stock_reservado ?? 0)} detalhe="Comprometido" tom="amber" />
            <Kpi etiqueta="Bloqueado" valor={String(painel?.stock.stock_bloqueado ?? 0)} detalhe={`Quarentena: ${painel?.stock.stock_quarentena ?? 0}`} tom="amber" />
            <Kpi etiqueta="Diferenças de inventário" valor={String(painel?.diferencas.unidades ?? 0)} detalhe={`${painel?.diferencas.total ?? 0} linha(s) · ${kz(painel?.diferencas.valor_centavos ?? 0)}`} tom="amber" />
            <Kpi etiqueta="Expirados" valor={String(painel?.expirados.unidades ?? 0)} detalhe={kz(painel?.expirados.valor_centavos ?? 0)} tom="amber" />
            <Kpi etiqueta="Próximos do vencimento" valor={String(painel?.proximos_validade.unidades ?? 0)} detalhe={`${painel?.proximos_validade.dias ?? 0} dias · ${kz(painel?.proximos_validade.valor_centavos ?? 0)}`} tom="amber" />
            <Kpi etiqueta="Valor das perdas identificadas" valor={kz(painel?.perdas.valor_identificado_centavos ?? 0)} detalhe={`${painel?.perdas.unidades ?? 0} unidade(s) em 30 dias`} tom="amber" />
            <Kpi etiqueta="Stock excessivo" valor={String(painel?.excesso_stock.total ?? 0)} detalhe={kz(painel?.excesso_stock.valor_centavos ?? 0)} tom="amber" />
            <Kpi etiqueta="Produtos a repor" valor={String(painel?.reposicao.length ?? 0)} detalhe="Sugestões de reposição" tom="sky" />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <Kpi etiqueta="Entradas hoje" valor={String(painel?.movimentos_hoje.entradas ?? 0)} tom="mint" />
            <Kpi etiqueta="Saídas hoje" valor={String(painel?.movimentos_hoje.saidas ?? 0)} tom="sky" />
            <Kpi etiqueta="Ajustes hoje" valor={String(painel?.movimentos_hoje.ajustes ?? 0)} tom="amber" />
            <Kpi etiqueta="Movimentos hoje" valor={String(painel?.movimentos_hoje.quantidade ?? 0)} tom="navy" />
            <Kpi etiqueta="Valor a custo" valor={kz(painel?.stock.valor_custo_centavos ?? 0)} detalhe="Inventário valorizado" tom="mint" />
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <Cartao titulo="Stock excessivo e parado" descricao="Produtos sem vendas ou com cobertura superior a 180 dias.">
              {!painel?.excesso_stock.itens.length ? <Vazio titulo="Sem excesso identificado" descricao="O stock está alinhado com a procura recente." /> : (
                <Tabela cabecalho={<tr><Th>Produto</Th><Th className="text-right">Físico</Th><Th className="text-right">Cobertura</Th><Th className="text-right">Valor</Th></tr>}>
                  {painel.excesso_stock.itens.slice(0, 8).map((p) => (
                    <tr key={p.medicamento_id}>
                      <Td>{p.medicamento}<p className="text-[10px] text-muted">{p.parado ? "Sem vendas em 30 dias" : "Cobertura elevada"}</p></Td>
                      <Td className="text-right">{p.stock_fisico}</Td>
                      <Td className="text-right">{p.cobertura_dias === null ? "—" : `${p.cobertura_dias} d`}</Td>
                      <Td className="text-right text-xs">{kz(p.valor_custo_centavos)}</Td>
                    </tr>
                  ))}
                </Tabela>
              )}
            </Cartao>
            <Cartao titulo="Reposição sugerida" descricao="Média de vendas, prazo de fornecimento e disponibilidade.">
              {!painel?.reposicao.length ? <Vazio titulo="Sem rutura prevista" descricao="Não há produtos abaixo do ponto de reposição." /> : (
                <Tabela cabecalho={<tr><Th>Produto</Th><Th className="text-right">Disponível</Th><Th className="text-right">Cobertura</Th><Th className="text-right">Comprar</Th></tr>}>
                  {painel.reposicao.slice(0, 8).map((p) => (
                    <tr key={p.medicamento_id}>
                      <Td>{p.medicamento}</Td>
                      <Td className="text-right">{p.stock_disponivel}</Td>
                      <Td className="text-right">{p.dias_cobertura === null ? "—" : `${p.dias_cobertura} d`}</Td>
                      <Td className="text-right font-semibold text-mint-700">{p.sugestao_quantidade}</Td>
                    </tr>
                  ))}
                </Tabela>
              )}
            </Cartao>
          </div>

          <Cartao titulo="Diferenças em análise" descricao="Contagens por aprovar ou ajustar. Nenhum funcionário é acusado automaticamente.">
            {!painel?.diferencas.itens.length ? (
              <Vazio titulo="Sem diferenças em aberto" descricao="As divergências aparecem aqui até serem justificadas e aprovadas." />
            ) : (
              <div className="overflow-x-auto">
                <Tabela cabecalho={<tr><Th>Inventário</Th><Th>Produto</Th><Th>Lote</Th><Th className="text-right">Sistema</Th><Th className="text-right">Contado</Th><Th className="text-right">Diferença</Th><Th className="text-right">Valor</Th><Th>Estado</Th></tr>}>
                  {painel.diferencas.itens.map((d) => (
                    <tr key={d.id}>
                      <Td><span className="font-mono text-xs">{d.numero}</span></Td>
                      <Td>{d.medicamento}</Td>
                      <Td><span className="font-mono text-xs">{d.numero_lote}</span></Td>
                      <Td className="text-right">{d.quantidade_sistema}</Td>
                      <Td className="text-right">{d.quantidade_contada}</Td>
                      <Td className={`text-right font-semibold ${d.diferenca < 0 ? "text-rose-600" : "text-amber-600"}`}>{d.diferenca}</Td>
                      <Td className="text-right text-xs">{kz(d.valor_centavos)}</Td>
                      <Td><Selo tom={TOM_ESTADO[d.estado] ?? "neutro"}>{doTipo(d.estado)}</Selo></Td>
                    </tr>
                  ))}
                </Tabela>
              </div>
            )}
          </Cartao>
        </>
      )}

      {aba === "irregularidades" && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi etiqueta="Alertas abertos" valor={String(alertasAbertos.length)} detalhe="Para análise do responsável" tom="amber" />
            <Kpi etiqueta="Severidade crítica" valor={String(alertas.filter((a) => a.severidade === "critica" && a.estado !== "resolvido").length)} tom="amber" />
            <Kpi etiqueta="Em análise" valor={String(alertas.filter((a) => a.estado === "em_analise").length)} tom="sky" />
            <Kpi etiqueta="Resolvidos" valor={String(alertas.filter((a) => a.estado === "resolvido").length)} tom="mint" />
          </div>
          <Cartao
            titulo="Sinais de irregularidade"
            descricao="Diferenças, saídas sem documento, ajustes excessivos, repetições, stock negativo, preços e padrões anormais."
          >
            {alertas.length === 0 ? (
              <Vazio titulo="Sem sinais detectados" descricao="O sistema voltará a analisar os movimentos na próxima actualização." />
            ) : (
              <div className="space-y-2">
                {alertas.map((a) => (
                  <div key={a.id} className="rounded-xl border border-line bg-surface-2/40 p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Selo tom={TOM_SEVERIDADE[a.severidade] ?? "neutro"}>{a.severidade}</Selo>
                          <p className="font-medium text-content">{a.titulo}</p>
                        </div>
                        <p className="mt-1 text-xs leading-relaxed text-muted">{a.detalhe}</p>
                        <p className="mt-1 text-[10px] uppercase tracking-wide text-faint">{doTipo(a.tipo)} · {dataHoraAO(a.criado_em)}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Selo tom={TOM_ESTADO[a.estado] ?? "neutro"}>{doTipo(a.estado)}</Selo>
                        {podeEscrever && a.estado === "novo" && (
                          <button className="text-xs text-sky-600" onClick={() => void analisarAlerta(a, "em_analise")}>Analisar</button>
                        )}
                        {podeEscrever && a.estado !== "resolvido" && (
                          <button className="text-xs text-mint-700" onClick={() => void analisarAlerta(a, "resolvido")}>Resolver</button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Cartao>
        </>
      )}

      {aba === "contagens" && (
        <>
          <Cartao
            titulo="Inventário e conferência"
            descricao="Inventário geral, por categoria, armazém, prateleira ou lote. Contagem cega e segunda contagem para diferenças relevantes."
            acao={podeEscrever ? (
              <Botao icone={<ClipboardCheck className="h-4 w-4" />} onClick={() => setModalInventario(true)}>Novo inventário</Botao>
            ) : undefined}
          >
            {inventarios.length === 0 ? (
              <Vazio titulo="Sem inventários" descricao="Abra um inventário para iniciar a conferência física." />
            ) : (
              <div className="overflow-x-auto">
                <Tabela cabecalho={<tr><Th>Número</Th><Th>Tipo</Th><Th>Armazém</Th><Th>Estado</Th><Th className="text-right">Itens</Th><Th className="text-right">Contados</Th><Th className="text-right">Divergências</Th><Th /></tr>}>
                  {inventarios.map((i) => (
                    <tr key={i.id}>
                      <Td><span className="font-mono text-xs">{i.numero}</span></Td>
                      <Td><span className="text-xs">{doTipo(i.tipo ?? "geral")}{i.contagem_cega ? " · cega" : ""}</span></Td>
                      <Td>{i.armazem_nome}</Td>
                      <Td><Selo tom={TOM_ESTADO[i.estado] ?? "neutro"}>{doTipo(i.estado)}</Selo></Td>
                      <Td className="text-right">{i.total_itens}</Td>
                      <Td className="text-right">{i.contados}</Td>
                      <Td className="text-right text-rose-600">{i.divergencias ?? "—"}</Td>
                      <Td className="text-right"><button className="text-xs text-sky-600" onClick={() => void abrirInventario(i)}>Abrir</button></Td>
                    </tr>
                  ))}
                </Tabela>
              </div>
            )}
          </Cartao>

          {inventarioAberto && (
            <Cartao
              titulo={`Contagem ${inventarioAberto.numero}`}
              descricao={`${inventarioAberto.armazem_nome} · ${doTipo(inventarioAberto.estado)}${inventarioAberto.contagem_cega ? " · contagem cega" : ""}`}
              acao={inventarioAberto.estado === "aberto" && podeEscrever ? (
                <Botao onClick={() => void finalizar()} carregando={aProcessar}>Finalizar conferência</Botao>
              ) : inventarioAberto.estado === "aguarda_aprovacao" ? (
                <Selo tom="aviso">Aguarda aprovação independente</Selo>
              ) : undefined}
            >
              {inventarioAberto.contagem_cega && inventarioAberto.contagem_oculta && (
                <div className="mb-4 flex items-start gap-2 rounded-xl border border-sky-500/25 bg-app px-3 py-2 text-xs text-sky-700 dark:text-sky-300">
                  <EyeOff className="mt-0.5 h-4 w-4 shrink-0" />
                  Contagem cega: as quantidades esperadas estão ocultas. Registe apenas o que contar fisicamente.
                </div>
              )}

              {inventarioAberto.estado === "aberto" && podeEscrever && (
                <div className="mb-4 flex flex-wrap items-end gap-2 rounded-xl border border-line bg-surface-2/40 p-3">
                  <div className="min-w-[220px] flex-1">
                    <Campo
                      etiqueta="Contagem por código de barras ou lote"
                      value={codigo}
                      onChange={(e) => setCodigo(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void procurarCodigo(); } }}
                      placeholder="Digitalize ou escreva o código e prima Enter"
                    />
                  </div>
                  <Botao variante="secundario" icone={<ScanLine className="h-4 w-4" />} onClick={() => void procurarCodigo()}>
                    Procurar
                  </Botao>
                </div>
              )}

              <div className="overflow-x-auto">
                <Tabela cabecalho={(
                  <tr>
                    <Th>Produto</Th><Th>Lote</Th><Th>Localização</Th>
                    {!inventarioAberto.contagem_oculta && <Th className="text-right">Sistema</Th>}
                    <Th>Primeira contagem</Th>
                    {!inventarioAberto.contagem_oculta && <Th className="text-right">Diferença</Th>}
                    <Th>Justificação</Th>
                    {!inventarioAberto.contagem_oculta && <Th>Segunda contagem</Th>}
                    <Th />
                  </tr>
                )}>
                  {(inventarioAberto.itens ?? []).map((item) => {
                    const diff = item.diferenca ?? 0;
                    const relevante = Math.abs(diff) >= 5;
                    return (
                      <tr key={item.id} className={itemDestacado === item.id ? "bg-sky-500/10" : ""}>
                        <Td>
                          <p className="font-medium">{item.medicamento}</p>
                          <p className="text-[10px] text-muted">{item.codigo_barras ?? "—"} · {item.item_armazem_nome ?? inventarioAberto.armazem_nome}</p>
                        </Td>
                        <Td><span className="font-mono text-xs">{item.numero_lote}</span><p className="text-[10px] text-muted">{dataAO(item.data_validade)}</p></Td>
                        <Td><span className="text-xs">{item.local_nome ?? "—"}</span></Td>
                        {!inventarioAberto.contagem_oculta && <Td className="text-right">{item.quantidade_sistema}</Td>}
                        <Td>
                          <input
                            type="number" min="0" value={contagens[item.id] ?? ""}
                            disabled={inventarioAberto.estado !== "aberto"}
                            onChange={(e) => setContagens((actual) => ({ ...actual, [item.id]: e.target.value }))}
                            className="w-20 rounded-md border border-line px-2 py-1 text-sm"
                          />
                        </Td>
                        {!inventarioAberto.contagem_oculta && (
                          <Td className={`text-right font-semibold ${diff < 0 ? "text-rose-600" : diff > 0 ? "text-amber-600" : "text-muted"}`}>
                            {item.quantidade_contada === null ? "—" : diff}
                          </Td>
                        )}
                        <Td>
                          <input
                            value={justificacoes[item.id] ?? ""}
                            disabled={inventarioAberto.estado !== "aberto"}
                            onChange={(e) => setJustificacoes((actual) => ({ ...actual, [item.id]: e.target.value }))}
                            placeholder="Obrigatória se divergir"
                            className="w-full min-w-[160px] rounded-md border border-line px-2 py-1 text-xs"
                          />
                        </Td>
                        {!inventarioAberto.contagem_oculta && (
                          <Td>
                            {relevante ? (
                              <div className="flex items-center gap-1">
                                <input
                                  type="number" min="0" value={segundas[item.id] ?? ""}
                                  disabled={inventarioAberto.estado !== "aberto"}
                                  onChange={(e) => setSegundas((actual) => ({ ...actual, [item.id]: e.target.value }))}
                                  className="w-16 rounded-md border border-amber-400 px-2 py-1 text-sm"
                                  placeholder="2.ª"
                                />
                                <button className="text-[11px] text-amber-700" onClick={() => void registarSegunda(item)}>Registar</button>
                              </div>
                            ) : <span className="text-[10px] text-muted">—</span>}
                          </Td>
                        )}
                        <Td className="text-right">
                          {inventarioAberto.estado === "aberto" && podeEscrever && (
                            <button className="text-xs text-sky-600" onClick={() => void registarContagem(item)}>Registar</button>
                          )}
                        </Td>
                      </tr>
                    );
                  })}
                </Tabela>
              </div>
            </Cartao>
          )}
        </>
      )}

      {aba === "aprovacoes" && (
        <Cartao
          titulo="Aprovação independente"
          descricao="Ajustes relevantes e inventários com diferenças materiais exigem decisão de outro utilizador autorizado."
        >
          {aprovacoes.length === 0 ? (
            <Vazio titulo="Sem aprovações pendentes" descricao="Os pedidos de ajuste aparecem aqui até serem decididos." />
          ) : (
            <div className="space-y-2">
              {aprovacoes.map((a) => (
                <div key={a.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-line bg-surface-2/40 p-3">
                  <div>
                    <p className="font-medium text-content">{a.resumo}</p>
                    <p className="mt-1 text-xs text-muted">
                      Solicitado por {a.solicitado_nome ?? "—"} em {dataHoraAO(a.solicitado_em)} · valor {kz(a.valor_centavos)}
                    </p>
                    <p className="text-[10px] uppercase tracking-wide text-faint">{doTipo(a.tipo)} · {doTipo(a.referencia_tipo)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Selo tom={TOM_ESTADO[a.estado] ?? "neutro"}>{doTipo(a.estado)}</Selo>
                    {podeAprovar && a.estado === "pendente" && !minhas(a.solicitado_por) && (
                      <>
                        <Botao variante="sucesso" onClick={() => decidir(a, "aprovada")}>Aprovar</Botao>
                        <Botao variante="perigo" onClick={() => decidir(a, "rejeitada")}>Rejeitar</Botao>
                      </>
                    )}
                    {podeAprovar && a.estado === "pendente" && minhas(a.solicitado_por) && (
                      <span className="text-xs text-muted">Aguarda outro aprovador</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Cartao>
      )}

      {aba === "rastreabilidade" && (
        <>
          <Cartao titulo="Filtros de rastreabilidade" descricao="Cada movimento confirmado é imutável; correcções fazem-se por estorno auditável.">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <Seletor vazio="Todos os tipos" opcoes={TIPOS_MOVIMENTO.map((t) => ({ valor: t, etiqueta: doTipo(t) }))} value={movTipo} onChange={(e) => setMovTipo(e.target.value)} />
              <Seletor
                vazio="Todos os funcionários"
                opcoes={utilizadores.map((u) => ({ valor: u.utilizador_id, etiqueta: `${u.nome} (${u.papel})` }))}
                value={movFuncionario}
                onChange={(e) => setMovFuncionario(e.target.value)}
              />
              <Campo type="date" value={movDesde} onChange={(e) => setMovDesde(e.target.value)} etiqueta="Desde" />
              <Campo type="date" value={movAte} onChange={(e) => setMovAte(e.target.value)} etiqueta="Até" />
            </div>
            <div className="mt-3">
              <Botao variante="secundario" icone={<Search className="h-4 w-4" />} onClick={() => void carregarMovimentos()}>Aplicar filtros</Botao>
            </div>
          </Cartao>

          <Cartao titulo="Movimentos auditáveis" descricao="Produto, lote, antes, quantidade, depois, operação, funcionário, data, armazém e localização.">
            {movimentos.length === 0 ? <Vazio titulo="Sem movimentos" descricao="Ajuste o período ou o tipo de operação." /> : (
              <div className="overflow-x-auto">
                <Tabela cabecalho={<tr><Th>Data/Hora</Th><Th>Produto</Th><Th>Lote</Th><Th>Tipo</Th><Th className="text-right">Antes</Th><Th className="text-right">Qtd.</Th><Th className="text-right">Depois</Th><Th>Funcionário</Th><Th>Localização</Th><Th>Justificação</Th><Th /></tr>}>
                  {movimentos.map((m) => (
                    <tr key={m.id}>
                      <Td><span className="text-xs">{dataHoraAO(m.criado_em)}</span></Td>
                      <Td>{m.medicamento}</Td>
                      <Td><span className="font-mono text-xs">{m.numero_lote}</span></Td>
                      <Td><Selo tom={TOM_MOVIMENTO[m.tipo] ?? "neutro"}>{doTipo(m.tipo)}</Selo></Td>
                      <Td className="text-right">{m.quantidade_antes}</Td>
                      <Td className={`text-right font-semibold ${m.quantidade < 0 ? "text-rose-600" : "text-mint-700"}`}>{m.quantidade}</Td>
                      <Td className="text-right">{m.quantidade_depois}</Td>
                      <Td><span className="text-xs">{m.funcionario ?? "—"}</span></Td>
                      <Td><span className="text-xs">{m.armazem ?? "—"}{m.localizacao ? ` · ${m.localizacao}` : ""}</span></Td>
                      <Td><span className="text-xs text-muted">{m.motivo ?? "—"}{m.referencia_tipo ? ` (${m.referencia_tipo})` : ""}</span></Td>
                      <Td className="text-right">
                        {podeEscrever && !["venda", "transferencia_saida", "transferencia_entrada", "estorno"].includes(m.tipo) && (
                          <button className="text-xs text-rose-600" onClick={() => estornar(m)}>Estornar</button>
                        )}
                      </Td>
                    </tr>
                  ))}
                </Tabela>
              </div>
            )}
          </Cartao>
        </>
      )}

      {aba === "relatorios" && (
        <>
          <Cartao titulo="Relatórios de controlo" descricao="PDF e Excel com diferenças, funcionários, perdas, validade, ajustes e desempenho por armazém.">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
              <Seletor etiqueta="Relatório" opcoes={RELATORIOS.map((r) => ({ valor: r.id, etiqueta: r.nome }))} value={tipoRelatorio} onChange={(e) => setTipoRelatorio(e.target.value)} />
              <Campo etiqueta="Desde" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} />
              <Campo etiqueta="Até" type="date" value={ate} onChange={(e) => setAte(e.target.value)} />
              <div className="flex items-end">
                <Botao icone={<FileBarChart className="h-4 w-4" />} onClick={() => void gerarRelatorio()} carregando={aProcessar}>Gerar</Botao>
              </div>
              <div className="flex items-end gap-2">
                <Botao variante="secundario" icone={<Download className="h-4 w-4" />} onClick={() => void exportar("xls")}>Excel</Botao>
                <Botao variante="secundario" icone={<Printer className="h-4 w-4" />} onClick={() => void exportar("pdf")}>PDF</Botao>
              </div>
            </div>
          </Cartao>

          {relatorio && (
            <Cartao titulo={relatorio.titulo} descricao={`Período: ${dataAO(relatorio.desde)} a ${dataAO(relatorio.ate)}`}>
              <div className="overflow-x-auto">
                <Tabela cabecalho={<tr>{relatorio.colunas.map((c) => <Th key={c}>{c}</Th>)}</tr>}>
                  {relatorio.linhas.map((linha, indice) => (
                    <tr key={indice}>{linha.map((celula, coluna) => <Td key={coluna}>{celula ?? "—"}</Td>)}</tr>
                  ))}
                </Tabela>
              </div>
              {relatorio.linhas.length === 0 && <p className="py-6 text-center text-sm text-muted">Sem registos no período.</p>}
            </Cartao>
          )}
        </>
      )}

      <Modal aberto={modalInventario} titulo="Novo inventário" descricao="Escolha o âmbito da contagem. A contagem cega oculta a quantidade esperada." onFechar={() => setModalInventario(false)}>
        <div className="space-y-3">
          <Seletor etiqueta="Tipo de inventário" opcoes={TIPOS_INVENTARIO} value={tipoInventario} onChange={(e) => setTipoInventario(e.target.value)} />
          <Seletor etiqueta="Armazém" vazio="Armazém principal" opcoes={armazens.map((a) => ({ valor: a.id, etiqueta: a.nome }))} value={armazemInventario} onChange={(e) => { setArmazemInventario(e.target.value); setLocalInventario(""); }} />
          {tipoInventario === "categoria" && (
            <Seletor etiqueta="Categoria" vazio="Todas as categorias" opcoes={categorias.map((c) => ({ valor: c.id, etiqueta: c.nome }))} value={categoriaInventario} onChange={(e) => setCategoriaInventario(e.target.value)} />
          )}
          {tipoInventario === "prateleira" && (
            <Seletor etiqueta="Prateleira / localização" vazio="Seleccione" opcoes={locais.map((l) => ({ valor: l.id, etiqueta: `${l.nome}${l.prateleira ? ` · ${l.prateleira}` : ""}` }))} value={localInventario} onChange={(e) => setLocalInventario(e.target.value)} />
          )}
          {tipoInventario === "lote" && (
            <Seletor etiqueta="Lote" vazio="Seleccione" opcoes={lotes.map((l) => ({ valor: l.id, etiqueta: `${l.numero_lote} · ${l.medicamento}` }))} value={loteInventario} onChange={(e) => setLoteInventario(e.target.value)} />
          )}
          <label className="flex items-center gap-2 rounded-xl border border-line bg-surface-2/50 px-3 py-2 text-sm">
            <input type="checkbox" checked={contagemCega} onChange={(e) => setContagemCega(e.target.checked)} />
            Contagem cega (não mostrar a quantidade esperada ao operador)
          </label>
          <AreaTexto etiqueta="Observações" value={observacoesInventario} onChange={(e) => setObservacoesInventario(e.target.value)} rows={2} />
          <div className="flex justify-end gap-2">
            <Botao variante="secundario" onClick={() => setModalInventario(false)}>Cancelar</Botao>
            <Botao onClick={() => void criarInventario()} carregando={aProcessar}>Criar inventário</Botao>
          </div>
        </div>
      </Modal>

      <Modal aberto={modalConfig} titulo="Limites de controlo" descricao="Definem quando um ajuste exige aprovação independente e quando um padrão é sinalizado." onFechar={() => setModalConfig(false)}>
        {config && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo etiqueta="Limite de ajuste (unidades)" type="number" min="0" value={config.limite_ajuste_unidades} onChange={(e) => setConfig({ ...config, limite_ajuste_unidades: Number(e.target.value) })} />
              <Campo etiqueta="Limite de ajuste (cêntimos)" type="number" min="0" value={config.limite_ajuste_valor_centavos} onChange={(e) => setConfig({ ...config, limite_ajuste_valor_centavos: Number(e.target.value) })} />
              <Campo etiqueta="Ajustes por utilizador / 30 dias" type="number" min="0" value={config.limite_ajustes_dia} onChange={(e) => setConfig({ ...config, limite_ajustes_dia: Number(e.target.value) })} />
              <Campo etiqueta="Alerta de validade (dias)" type="number" min="0" value={config.validade_alerta_dias} onChange={(e) => setConfig({ ...config, validade_alerta_dias: Number(e.target.value) })} />
              <Campo etiqueta="Movimentos anormais por dia" type="number" min="0" value={config.movimentos_anormais_dia} onChange={(e) => setConfig({ ...config, movimentos_anormais_dia: Number(e.target.value) })} />
            </div>
            <p className="text-xs text-muted">A aprovação é sempre feita por um utilizador diferente de quem solicitou o ajuste.</p>
            <div className="flex justify-end gap-2">
              <Botao variante="secundario" onClick={() => setModalConfig(false)}>Cancelar</Botao>
              <Botao onClick={() => void guardarConfig()} carregando={aProcessar}>Guardar limites</Botao>
            </div>
          </div>
        )}
      </Modal>

      {carregando && !painel && <Carregando />}
    </Pagina>
  );
}
