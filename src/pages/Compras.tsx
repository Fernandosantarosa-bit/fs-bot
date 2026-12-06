import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3, Check, CheckCircle2, ClipboardList, FileText, PackageCheck, Plus, Printer,
  Receipt, RotateCcw, Search, ShoppingCart, Trash2, Truck, Wallet, X, XCircle,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ErroApi, lerSessao, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import CabecalhoImpressao from "../components/CabecalhoImpressao";
import { dataAO, dataHoraAO, hojeAo, kz, paraCentavos } from "../lib/format";
import {
  Alerta, AreaTexto, Botao, Campo, Carregando, Cartao, Kpi, Modal, Pagina, Selo, Seletor,
  Tabela, Td, Th, Vazio, cn,
} from "../components/ui";

/* ------------------------------- Tipos ---------------------------------- */

interface PrecoARevisar {
  medicamentoId: string;
  medicamentoNome: string;
  custoAnteriorCentavos: number;
  custoNovoCentavos: number;
  precoVendaCentavos: number;
  precoVendaSugeridoCentavos: number;
  percentagemLucro: number;
  ajusteManual: boolean;
  precoDesactualizado: boolean;
  vendeAbaixoDoCusto: boolean;
}

interface Opcao { id: string; nome: string }
interface Filial { id: string; nome: string }

interface Painel {
  periodo: { desde: string; ate: string; filial_id: string | null };
  indicadores: {
    total_compras: number; valor_total_centavos: number; pendentes: number; recebidas: number;
    parciais: number; canceladas: number; divida_centavos: number; pagamentos_quantidade: number;
    pagamentos_centavos: number; devolucoes_quantidade: number; devolucoes_centavos: number;
  };
  produtos_mais_comprados: { id: string; nome: string; quantidade: number; valor_centavos: number }[];
  fornecedores_mais_utilizados: { id: string; nome: string; encomendas: number; valor_centavos: number }[];
  serie_mensal: { mes: string; encomendas: number; valor_centavos: number }[];
}

interface FornecedorSaldo {
  id: string; nome: string; razao_social: string | null; nif: string | null; telefone: string | null;
  email: string | null; endereco: string | null; pais: string | null; pessoa_contacto: string | null;
  condicoes_pagamento: string | null; prazo_entrega_dias: number; ativo: number;
  total_encomendas: number; total_compras_centavos: number; ultima_compra: string | null;
  total_faturado_centavos: number; total_pago_centavos: number; total_devolvido_centavos: number;
  saldo_divida_centavos: number;
}

interface Requisicao {
  id: string; numero: string; estado: string; total_centavos: number; prazo_entrega: string | null;
  observacoes: string | null; fornecedor_id: string | null; fornecedor_nome: string | null;
  total_itens: number; criado_em: string; ordem_id: string | null;
}

interface ItemOrdem {
  id: string; medicamento_id: string; medicamento_nome: string; quantidade: number;
  quantidade_recebida: number; quantidade_danificada: number; quantidade_pendente: number;
  preco_unitario_centavos: number; lote_id: string | null; numero_lote: string | null;
  data_validade: string | null;
}

interface Ordem {
  id: string; numero: string; estado: string; total_centavos: number; criado_em: string;
  fornecedor_id: string; fornecedor_nome: string; filial_nome: string | null;
  prazo_entrega: string | null; condicoes_pagamento: string | null; observacoes: string | null;
  quantidade_pedida: number; quantidade_recebida: number; total_rececoes: number;
  total_faturado_centavos: number; itens: ItemOrdem[];
  rececoes: { id: string; numero: string; criado_em: string; documento: string | null }[];
  faturas: { id: string; numero: string; total_centavos: number; estado_pagamento: string }[];
  eventos?: { id: string; acao: string; estado_anterior: string | null; estado_novo: string | null;
    utilizador_nome: string | null; criado_em: string }[];
}

interface Fatura {
  id: string; numero: string; numero_fornecedor: string | null; data_emissao: string;
  data_vencimento: string | null; total_centavos: number; pago_centavos: number;
  saldo_centavos: number; estado_pagamento: string; fornecedor_nome: string; ordem_numero: string | null;
  anexo_nome: string | null; compra_id: string | null; fornecedor_id: string;
}

interface Pagamento {
  id: string; valor_centavos: number; data_pagamento: string; metodo: string; referencia: string | null;
  estado: string; fornecedor_nome: string; fatura_numero: string; fatura_total_centavos: number;
  utilizador_nome: string | null; comprovativo: string | null;
}

interface Devolucao {
  id: string; numero: string; motivo_tipo: string; motivo: string; estado: string;
  total_centavos: number; criado_em: string; fornecedor_nome: string; ordem_numero: string | null;
  itens: { medicamento_nome: string; numero_lote: string | null; quantidade: number }[];
}

interface Lote {
  id: string; numero_lote: string; data_validade: string; medicamento: string;
  medicamento_id: string; quantidade: number; bloqueado: number;
}

interface LinhaFormulario {
  medicamentoId: string; quantidade: string; preco: string; desconto: string; iva: string;
}

const linhaVazia = (): LinhaFormulario => ({ medicamentoId: "", quantidade: "1", preco: "0,00", desconto: "0,00", iva: "0" });

const ESTADOS: Record<string, { rotulo: string; tom: "neutro" | "sucesso" | "aviso" | "erro" | "info" }> = {
  rascunho: { rotulo: "Rascunho", tom: "neutro" },
  pendente: { rotulo: "Pendente", tom: "aviso" },
  parcial: { rotulo: "Parcial", tom: "info" },
  recebida: { rotulo: "Recebida", tom: "sucesso" },
  anulada: { rotulo: "Anulada", tom: "erro" },
  aprovada: { rotulo: "Aprovada", tom: "sucesso" },
  rejeitada: { rotulo: "Rejeitada", tom: "erro" },
  convertida: { rotulo: "Convertida", tom: "info" },
  pendente_pagamento: { rotulo: "Pendente", tom: "aviso" },
};

function SeloEstado({ estado }: { estado: string }) {
  const definicao = ESTADOS[estado] ?? { rotulo: estado, tom: "neutro" as const };
  return <Selo tom={definicao.tom}>{definicao.rotulo}</Selo>;
}

function SeloPagamento({ estado }: { estado: string }) {
  const mapa: Record<string, { rotulo: string; tom: "neutro" | "sucesso" | "aviso" | "erro" | "info" }> = {
    pendente: { rotulo: "Pendente", tom: "aviso" },
    parcial: { rotulo: "Pago parcial", tom: "info" },
    paga: { rotulo: "Paga", tom: "sucesso" },
    anulada: { rotulo: "Anulada", tom: "erro" },
    registado: { rotulo: "Registado", tom: "sucesso" },
    anulado: { rotulo: "Anulado", tom: "erro" },
    registada: { rotulo: "Registada", tom: "sucesso" },
  };
  const definicao = mapa[estado] ?? { rotulo: estado, tom: "neutro" as const };
  return <Selo tom={definicao.tom}>{definicao.rotulo}</Selo>;
}

async function exportarRelatorio(tipo: string, formato: "csv" | "xls", desde: string, ate: string, filialId: string) {
  const sessao = lerSessao();
  const parametros = new URLSearchParams({ formato, desde, ate });
  if (filialId) parametros.set("filialId", filialId);
  const resposta = await fetch(`/api/compras/exportar/${tipo}?${parametros.toString()}`, {
    headers: sessao ? { Authorization: `Bearer ${sessao.token}` } : {},
  });
  if (!resposta.ok) throw new Error("Não foi possível exportar o relatório.");
  const blob = await resposta.blob();
  const url = URL.createObjectURL(blob);
  const ligacao = document.createElement("a");
  ligacao.href = url;
  ligacao.download = `compras-${tipo}-${desde}_${ate}.${formato}`;
  document.body.appendChild(ligacao);
  ligacao.click();
  ligacao.remove();
  URL.revokeObjectURL(url);
}

/* ------------------------------- Página --------------------------------- */

type Aba = "painel" | "requisicoes" | "encomendas" | "recepcoes" | "faturas" | "pagamentos" | "devolucoes" | "fornecedores" | "relatorios";

const ABAS: { chave: Aba; etiqueta: string; icone: typeof ShoppingCart }[] = [
  { chave: "painel", etiqueta: "Painel", icone: BarChart3 },
  { chave: "requisicoes", etiqueta: "Requisições", icone: ClipboardList },
  { chave: "encomendas", etiqueta: "Encomendas", icone: ShoppingCart },
  { chave: "recepcoes", etiqueta: "Recepções", icone: Truck },
  { chave: "faturas", etiqueta: "Facturas", icone: FileText },
  { chave: "pagamentos", etiqueta: "Pagamentos", icone: Wallet },
  { chave: "devolucoes", etiqueta: "Devoluções", icone: RotateCcw },
  { chave: "fornecedores", etiqueta: "Fornecedores", icone: PackageCheck },
  { chave: "relatorios", etiqueta: "Relatórios", icone: Receipt },
];

export default function Compras() {
  const { temPermissao } = useAuth();
  const [aba, setAba] = useState<Aba>("painel");
  const [desde, setDesde] = useState(() => `${hojeAo().slice(0, 7)}-01`);
  const [ate, setAte] = useState(hojeAo());
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [painel, setPainel] = useState<Painel | null>(null);
  const [carregandoPainel, setCarregandoPainel] = useState(true);

  const [requisicoes, setRequisicoes] = useState<Requisicao[]>([]);
  const [ordens, setOrdens] = useState<Ordem[]>([]);
  const [recepcoes, setRecepcoes] = useState<{ id: string; numero: string; ordem_numero: string; fornecedor_nome: string; criado_em: string; quantidade_recebida: number; quantidade_danificada: number; quantidade_em_falta: number; total_itens: number }[]>([]);
  const [faturas, setFaturas] = useState<Fatura[]>([]);
  const [pagamentos, setPagamentos] = useState<Pagamento[]>([]);
  const [devolucoes, setDevolucoes] = useState<Devolucao[]>([]);
  const [fornecedores, setFornecedores] = useState<FornecedorSaldo[]>([]);
  const [catalogoFornecedores, setCatalogoFornecedores] = useState<Opcao[]>([]);
  const [medicamentos, setMedicamentos] = useState<Opcao[]>([]);
  const [filiais, setFiliais] = useState<Filial[]>([]);
  const [lotes, setLotes] = useState<Lote[]>([]);
  const [carregandoLista, setCarregandoLista] = useState(false);
  const [pesquisa, setPesquisa] = useState("");

  const [modal, setModal] = useState<null | "requisicao" | "encomenda" | "fatura" | "pagamento" | "devolucao" | "ordem" | "historico">(null);
  const [ordemActiva, setOrdemActiva] = useState<Ordem | null>(null);
  const [fornecedorActivo, setFornecedorActivo] = useState<FornecedorSaldo | null>(null);
  const [historico, setHistorico] = useState<{ encomendas: Ordem[]; faturas: Fatura[]; pagamentos: Pagamento[]; devolucoes: Devolucao[] } | null>(null);

  const podeEscrever = temPermissao("compras:escrever");
  const podeAprovar = temPermissao("compras:aprovar");
  const podeReceber = temPermissao("compras:receber");
  const podePagar = temPermissao("compras:pagar");
  const podeDevolver = temPermissao("compras:devolver");

  const anunciar = (mensagem: string) => {
    setAviso(mensagem);
    window.setTimeout(() => setAviso(null), 5000);
  };

  const carregarPainel = useCallback(async () => {
    setCarregandoPainel(true);
    setErro(null);
    try {
      setPainel(await pedir<Painel>(`/compras/painel?desde=${desde}&ate=${ate}`));
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar o painel de compras.");
    } finally {
      setCarregandoPainel(false);
    }
  }, [desde, ate]);

  const carregarAba = useCallback(async () => {
    setCarregandoLista(true);
    setErro(null);
    try {
      if (aba === "requisicoes") {
        const r = await pedir<{ dados: Requisicao[] }>(`/compras/requisicoes?desde=${desde}&ate=${ate}`);
        setRequisicoes(r.dados);
      } else if (aba === "encomendas") {
        const r = await pedir<{ dados: Ordem[] }>(`/compras/ordens?desde=${desde}&ate=${ate}`);
        setOrdens(r.dados);
      } else if (aba === "recepcoes") {
        const r = await pedir<{ dados: typeof recepcoes }>(`/compras/recepcoes?desde=${desde}&ate=${ate}`);
        setRecepcoes(r.dados);
      } else if (aba === "faturas") {
        const r = await pedir<{ dados: Fatura[] }>(`/compras/faturas?desde=${desde}&ate=${ate}`);
        setFaturas(r.dados);
      } else if (aba === "pagamentos") {
        const r = await pedir<{ dados: Pagamento[] }>(`/compras/pagamentos?desde=${desde}&ate=${ate}`);
        setPagamentos(r.dados);
      } else if (aba === "devolucoes") {
        const r = await pedir<{ dados: Devolucao[] }>(`/compras/devolucoes?desde=${desde}&ate=${ate}`);
        setDevolucoes(r.dados);
      } else if (aba === "fornecedores") {
        const r = await pedir<{ dados: FornecedorSaldo[] }>("/compras/fornecedores");
        setFornecedores(r.dados);
      } else if (aba === "relatorios") {
        setLotes((await pedir<{ dados: Lote[] }>("/lotes")).dados);
      }
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar os dados.");
    } finally {
      setCarregandoLista(false);
    }
  }, [aba, desde, ate]);

  useEffect(() => {
    pedir<{ dados: Opcao[] }>("/medicamentos").then((r) => setMedicamentos(r.dados)).catch(() => setMedicamentos([]));
    pedir<{ dados: Opcao[] }>("/fornecedores").then((r) => setCatalogoFornecedores(r.dados)).catch(() => setCatalogoFornecedores([]));
    pedir<{ dados: Filial[] }>("/filiais").then((r) => setFiliais(r.dados)).catch(() => setFiliais([]));
  }, []);

  useEffect(() => { if (aba === "painel") void carregarPainel(); }, [aba, carregarPainel]);
  useEffect(() => { if (aba !== "painel") void carregarAba(); }, [aba, carregarAba]);

  const ordensFiltradas = useMemo(
    () => ordens.filter((o) => `${o.numero} ${o.fornecedor_nome}`.toLowerCase().includes(pesquisa.toLowerCase())),
    [ordens, pesquisa],
  );
  const faturasFiltradas = useMemo(
    () => faturas.filter((f) => `${f.numero} ${f.numero_fornecedor ?? ""} ${f.fornecedor_nome}`.toLowerCase().includes(pesquisa.toLowerCase())),
    [faturas, pesquisa],
  );
  const fornecedoresFiltrados = useMemo(
    () => fornecedores.filter((f) => `${f.nome} ${f.nif ?? ""}`.toLowerCase().includes(pesquisa.toLowerCase())),
    [fornecedores, pesquisa],
  );

  /* ---------------------------- Acções API ------------------------------ */

  const abrirOrdem = async (id: string) => {
    try {
      setOrdemActiva(await pedir<{ dados: Ordem }>(`/compras/ordens/${id}`).then((r) => r.dados));
      setModal("ordem");
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível abrir a encomenda.");
    }
  };

  const aprovar = async (requisicao: Requisicao) => {
    try {
      await pedir(`/compras/requisicoes/${requisicao.id}/aprovar`, { metodo: "POST", corpo: {} });
      anunciar(`Requisição ${requisicao.numero} aprovada.`);
      await carregarAba();
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível aprovar.");
    }
  };

  const rejeitar = async (requisicao: Requisicao) => {
    const motivo = window.prompt(`Motivo da rejeição de ${requisicao.numero}:`);
    if (!motivo) return;
    try {
      await pedir(`/compras/requisicoes/${requisicao.id}/rejeitar`, { metodo: "POST", corpo: { motivo } });
      anunciar(`Requisição ${requisicao.numero} rejeitada.`);
      await carregarAba();
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível rejeitar.");
    }
  };

  const converter = async (requisicao: Requisicao) => {
    try {
      const resposta = await pedir<{ dados: Ordem }>(`/compras/requisicoes/${requisicao.id}/ordem`, {
        metodo: "POST", corpo: { operacaoId: `conv-${requisicao.id}` },
      });
      anunciar(`Encomenda ${resposta.dados.numero} criada a partir de ${requisicao.numero}.`);
      setAba("encomendas");
      await carregarAba();
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível converter a requisição.");
    }
  };

  const anularOrdem = async (ordem: Ordem) => {
    const motivo = window.prompt(`Motivo da anulação de ${ordem.numero}:`);
    if (!motivo) return;
    try {
      await pedir(`/compras/ordens/${ordem.id}/anular`, { metodo: "POST", corpo: { motivo } });
      anunciar(`Encomenda ${ordem.numero} anulada.`);
      setModal(null);
      await carregarAba();
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível anular.");
    }
  };

  const anularFatura = async (fatura: Fatura) => {
    const motivo = window.prompt(`Motivo da anulação da factura ${fatura.numero}:`);
    if (!motivo) return;
    try {
      await pedir(`/compras/faturas/${fatura.id}/anular`, { metodo: "POST", corpo: { motivo } });
      anunciar("Factura anulada com registo auditável.");
      await carregarAba();
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível anular a factura.");
    }
  };

  const anularPagamento = async (pagamento: Pagamento) => {
    const motivo = window.prompt(`Motivo da anulação do pagamento de ${kz(pagamento.valor_centavos)}:`);
    if (!motivo) return;
    try {
      await pedir(`/compras/pagamentos/${pagamento.id}/anular`, { metodo: "POST", corpo: { motivo } });
      anunciar("Pagamento anulado e lançamento contabilístico revertido.");
      await carregarAba();
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível anular o pagamento.");
    }
  };

  const abrirHistorico = async (fornecedor: FornecedorSaldo) => {
    try {
      const r = await pedir<{ dados: typeof historico }>(`/compras/fornecedores/${fornecedor.id}/historico`);
      setFornecedorActivo(fornecedor);
      setHistorico(r.dados);
      setModal("historico");
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar o histórico.");
    }
  };

  /* ------------------------------ Render -------------------------------- */

  const kpis = painel?.indicadores;

  return (
    <Pagina
      titulo="Compras e Fornecedores"
      descricao="Requisição, encomenda, recepção por lote, factura, pagamento e devolução — tudo rastreado."
      accoes={
        <div className="flex flex-wrap items-center gap-2">
          <div className="hidden items-center gap-2 sm:flex">
            <Campo type="date" value={desde} onChange={(e) => setDesde(e.target.value)} aria-label="Desde" />
            <span className="text-xs text-faint">a</span>
            <Campo type="date" value={ate} onChange={(e) => setAte(e.target.value)} aria-label="Até" />
          </div>
          {podeEscrever && (
            <Botao icone={<Plus className="h-4 w-4" />} onClick={() => setModal("encomenda")}>Nova encomenda</Botao>
          )}
        </div>
      }
    >
      {erro && <Alerta>{erro}</Alerta>}
      {aviso && <Alerta tom="sucesso">{aviso}</Alerta>}

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {ABAS.map((item) => {
          const Icone = item.icone;
          return (
            <button
              key={item.chave}
              type="button"
              onClick={() => { setPesquisa(""); setAba(item.chave); }}
              className={cn(
                "inline-flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium transition",
                aba === item.chave
                  ? "border-mint-500 bg-mint-50 text-mint-600 shadow-sm"
                  : "border-line bg-surface text-muted hover:border-mint-300 hover:text-content",
              )}
            >
              <Icone className="h-4 w-4" />
              {item.etiqueta}
            </button>
          );
        })}
      </div>

      {aba === "painel" && (
        carregandoPainel ? <Carregando /> : !painel || !kpis ? (
          <Vazio titulo="Sem indicadores" descricao="Ainda não existem compras registadas para o período seleccionado." />
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Kpi etiqueta="Total de compras" valor={String(kpis.total_compras)} detalhe={kz(kpis.valor_total_centavos)} icone={<ShoppingCart className="h-5 w-5" />} />
              <Kpi etiqueta="Pendentes" valor={String(kpis.pendentes)} detalhe="Encomendas por receber" tom="amber" icone={<Truck className="h-5 w-5" />} />
              <Kpi etiqueta="Recebidas / parciais" valor={`${kpis.recebidas} / ${kpis.parciais}`} detalhe={`Anuladas: ${kpis.canceladas}`} tom="mint" icone={<CheckCircle2 className="h-5 w-5" />} />
              <Kpi etiqueta="Dívida a fornecedores" valor={kz(kpis.divida_centavos)} detalhe="Facturas por liquidar" tom="navy" icone={<Wallet className="h-5 w-5" />} />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Kpi etiqueta="Pagamentos efectuados" valor={String(kpis.pagamentos_quantidade)} detalhe={kz(kpis.pagamentos_centavos)} tom="mint" />
              <Kpi etiqueta="Devoluções" valor={String(kpis.devolucoes_quantidade)} detalhe={kz(kpis.devolucoes_centavos)} tom="amber" />
              <Kpi etiqueta="Produtos comprados" valor={String(painel.produtos_mais_comprados.length)} detalhe="Top produtos no período" />
            </div>

            <div className="grid gap-4 xl:grid-cols-3">
              <Cartao titulo="Evolução mensal" descricao="Valor das encomendas por mês" className="xl:col-span-2">
                {painel.serie_mensal.length === 0 ? (
                  <Vazio titulo="Sem série temporal" descricao="Registe compras para ver a evolução." />
                ) : (
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={painel.serie_mensal} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line))" vertical={false} />
                        <XAxis dataKey="mes" tick={{ fontSize: 11 }} stroke="rgb(var(--faint))" />
                        <YAxis tick={{ fontSize: 11 }} stroke="rgb(var(--faint))" tickFormatter={(valor: number) => `${Math.round(valor / 100)}`} />
                        <Tooltip formatter={(valor) => kz(Number(valor))} labelFormatter={(rotulo) => `Mês ${rotulo}`} />
                        <Bar dataKey="valor_centavos" name="Compras" fill="#1B5607" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Cartao>

              <Cartao titulo="Fornecedores mais utilizados">
                {painel.fornecedores_mais_utilizados.length === 0 ? (
                  <Vazio titulo="Sem fornecedores" descricao="Ainda não há compras no período." />
                ) : (
                  <ul className="space-y-2.5">
                    {painel.fornecedores_mais_utilizados.map((f) => (
                      <li key={f.id} className="flex items-center justify-between gap-2 border-b border-line/60 pb-2 last:border-0">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-content">{f.nome}</p>
                          <p className="text-[11px] text-muted">{f.encomendas} encomenda(s)</p>
                        </div>
                        <span className="whitespace-nowrap font-mono text-xs text-content">{kz(f.valor_centavos)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Cartao>
            </div>

            <Cartao titulo="Produtos mais comprados">
              {painel.produtos_mais_comprados.length === 0 ? (
                <Vazio titulo="Sem produtos" descricao="Nenhuma linha de compra no período." />
              ) : (
                <Tabela cabecalho={<tr><Th>Produto</Th><Th className="text-right">Quantidade</Th><Th className="text-right">Valor</Th></tr>}>
                  {painel.produtos_mais_comprados.map((p) => (
                    <tr key={p.id} className="hover:bg-surface-2/60">
                      <Td>{p.nome}</Td>
                      <Td className="text-right font-mono text-xs">{p.quantidade}</Td>
                      <Td className="text-right font-mono text-xs">{kz(p.valor_centavos)}</Td>
                    </tr>
                  ))}
                </Tabela>
              )}
            </Cartao>
          </div>
        )
      )}

      {aba !== "painel" && (
        <Cartao>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
              <Campo className="pl-9" placeholder="Pesquisar…" value={pesquisa} onChange={(e) => setPesquisa(e.target.value)} />
            </div>
            <div className="ml-auto flex gap-2">
              {aba === "requisicoes" && podeEscrever && (
                <Botao icone={<Plus className="h-4 w-4" />} variante="secundario" onClick={() => setModal("requisicao")}>Nova requisição</Botao>
              )}
              {aba === "faturas" && podeEscrever && (
                <Botao icone={<Plus className="h-4 w-4" />} variante="secundario" onClick={() => setModal("fatura")}>Registar factura</Botao>
              )}
              {aba === "pagamentos" && podePagar && (
                <Botao icone={<Plus className="h-4 w-4" />} variante="secundario" onClick={() => setModal("pagamento")}>Registar pagamento</Botao>
              )}
              {aba === "devolucoes" && podeDevolver && (
                <Botao icone={<Plus className="h-4 w-4" />} variante="secundario" onClick={() => setModal("devolucao")}>Nova devolução</Botao>
              )}
            </div>
          </div>

          {carregandoLista ? <Carregando /> : (
            <>
              {aba === "requisicoes" && (
                requisicoes.length === 0 ? <Vazio titulo="Sem requisições" descricao="Crie uma requisição para iniciar o processo de compra." /> : (
                  <Tabela cabecalho={<tr><Th>Requisição</Th><Th>Fornecedor</Th><Th>Data</Th><Th>Estado</Th><Th className="text-right">Total</Th><Th /></tr>}>
                    {requisicoes.map((r) => (
                      <tr key={r.id} className="hover:bg-surface-2/60">
                        <Td><p className="font-mono text-xs font-medium">{r.numero}</p><p className="text-[11px] text-muted">{r.total_itens} item(s)</p></Td>
                        <Td>{r.fornecedor_nome ?? "—"}</Td>
                        <Td><span className="text-xs text-muted">{dataAO(r.criado_em)}</span></Td>
                        <Td><SeloEstado estado={r.estado} /></Td>
                        <Td className="text-right font-mono text-xs">{kz(r.total_centavos)}</Td>
                        <Td>
                          <div className="flex justify-end gap-1">
                            {r.estado === "pendente" && podeAprovar && (
                              <>
                                <button type="button" title="Aprovar" onClick={() => void aprovar(r)} className="rounded-md p-1.5 text-mint-600 hover:bg-mint-50"><Check className="h-4 w-4" /></button>
                                <button type="button" title="Rejeitar" onClick={() => void rejeitar(r)} className="rounded-md p-1.5 text-alert-600 hover:bg-alert-50"><X className="h-4 w-4" /></button>
                              </>
                            )}
                            {r.estado === "aprovada" && podeEscrever && (
                              <Botao variante="fantasma" onClick={() => void converter(r)}>Gerar encomenda</Botao>
                            )}
                          </div>
                        </Td>
                      </tr>
                    ))}
                  </Tabela>
                )
              )}

              {aba === "encomendas" && (
                ordensFiltradas.length === 0 ? <Vazio titulo="Sem encomendas" descricao="Crie uma encomenda ou converta uma requisição aprovada." /> : (
                  <Tabela cabecalho={<tr><Th>Encomenda</Th><Th>Fornecedor</Th><Th>Progresso</Th><Th>Estado</Th><Th className="text-right">Total</Th><Th /></tr>}>
                    {ordensFiltradas.map((o) => (
                      <tr key={o.id} className="cursor-pointer hover:bg-surface-2/60" onClick={() => void abrirOrdem(o.id)}>
                        <Td><p className="font-mono text-xs font-medium">{o.numero}</p><p className="text-[11px] text-muted">{dataAO(o.criado_em)}</p></Td>
                        <Td>{o.fornecedor_nome}</Td>
                        <Td>
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-surface-3">
                              <div className="h-full rounded-full bg-mint-500" style={{ width: `${Math.min(100, o.quantidade_pedida ? (o.quantidade_recebida / o.quantidade_pedida) * 100 : 0)}%` }} />
                            </div>
                            <span className="text-[11px] text-muted">{o.quantidade_recebida}/{o.quantidade_pedida}</span>
                          </div>
                        </Td>
                        <Td><SeloEstado estado={o.estado} /></Td>
                        <Td className="text-right font-mono text-xs">{kz(o.total_centavos)}</Td>
                        <Td className="text-right"><span className="text-[11px] text-mint-600">Abrir</span></Td>
                      </tr>
                    ))}
                  </Tabela>
                )
              )}

              {aba === "recepcoes" && (
                recepcoes.length === 0 ? <Vazio titulo="Sem recepções" descricao="Confirme a entrada de mercadoria numa encomenda." /> : (
                  <Tabela cabecalho={<tr><Th>Recepção</Th><Th>Encomenda</Th><Th>Fornecedor</Th><Th>Data</Th><Th className="text-right">Recebido</Th><Th className="text-right">Danificado</Th><Th className="text-right">Em falta</Th></tr>}>
                    {recepcoes.map((r) => (
                      <tr key={r.id} className="hover:bg-surface-2/60">
                        <Td className="font-mono text-xs">{r.numero}</Td>
                        <Td className="font-mono text-xs">{r.ordem_numero}</Td>
                        <Td>{r.fornecedor_nome}</Td>
                        <Td><span className="text-xs text-muted">{dataHoraAO(r.criado_em)}</span></Td>
                        <Td className="text-right font-mono text-xs text-mint-600">{r.quantidade_recebida}</Td>
                        <Td className="text-right font-mono text-xs text-alert-600">{r.quantidade_danificada}</Td>
                        <Td className="text-right font-mono text-xs text-amberx-600">{r.quantidade_em_falta}</Td>
                      </tr>
                    ))}
                  </Tabela>
                )
              )}

              {aba === "faturas" && (
                faturasFiltradas.length === 0 ? <Vazio titulo="Sem facturas" descricao="Registe a factura do fornecedor para controlar a dívida." /> : (
                  <Tabela cabecalho={<tr><Th>Factura</Th><Th>Fornecedor</Th><Th>Emissão</Th><Th>Vencimento</Th><Th className="text-right">Total</Th><Th className="text-right">Saldo</Th><Th>Pagamento</Th><Th /></tr>}>
                    {faturasFiltradas.map((f) => (
                      <tr key={f.id} className="hover:bg-surface-2/60">
                        <Td><p className="font-mono text-xs font-medium">{f.numero}</p>{f.numero_fornecedor && <p className="text-[11px] text-muted">{f.numero_fornecedor}</p>}</Td>
                        <Td>{f.fornecedor_nome}</Td>
                        <Td><span className="text-xs text-muted">{dataAO(f.data_emissao)}</span></Td>
                        <Td><span className="text-xs text-muted">{dataAO(f.data_vencimento)}</span></Td>
                        <Td className="text-right font-mono text-xs">{kz(f.total_centavos)}</Td>
                        <Td className={cn("text-right font-mono text-xs", f.saldo_centavos > 0 ? "text-alert-600" : "text-mint-600")}>{kz(f.saldo_centavos)}</Td>
                        <Td><SeloPagamento estado={f.estado_pagamento} /></Td>
                        <Td className="text-right">
                          {f.estado_pagamento !== "anulada" && temPermissao("compras:anular") && (
                            <button type="button" onClick={() => void anularFatura(f)} className="rounded-md p-1.5 text-faint hover:bg-alert-50 hover:text-alert-600" title="Anular factura"><XCircle className="h-4 w-4" /></button>
                          )}
                        </Td>
                      </tr>
                    ))}
                  </Tabela>
                )
              )}

              {aba === "pagamentos" && (
                pagamentos.length === 0 ? <Vazio titulo="Sem pagamentos" descricao="Registe pagamentos totais ou parciais às facturas." /> : (
                  <Tabela cabecalho={<tr><Th>Data</Th><Th>Fornecedor</Th><Th>Factura</Th><Th>Meio</Th><Th>Referência</Th><Th className="text-right">Valor</Th><Th>Estado</Th><Th /></tr>}>
                    {pagamentos.map((p) => (
                      <tr key={p.id} className="hover:bg-surface-2/60">
                        <Td><span className="text-xs text-muted">{dataAO(p.data_pagamento)}</span></Td>
                        <Td>{p.fornecedor_nome}</Td>
                        <Td className="font-mono text-xs">{p.fatura_numero}</Td>
                        <Td className="capitalize">{p.metodo}</Td>
                        <Td className="text-xs text-muted">{p.referencia ?? "—"}</Td>
                        <Td className="text-right font-mono text-xs">{kz(p.valor_centavos)}</Td>
                        <Td><SeloPagamento estado={p.estado} /></Td>
                        <Td className="text-right">
                          {p.estado === "registado" && podePagar && (
                            <button type="button" onClick={() => void anularPagamento(p)} className="rounded-md p-1.5 text-faint hover:bg-alert-50 hover:text-alert-600" title="Anular pagamento"><XCircle className="h-4 w-4" /></button>
                          )}
                        </Td>
                      </tr>
                    ))}
                  </Tabela>
                )
              )}

              {aba === "devolucoes" && (
                devolucoes.length === 0 ? <Vazio titulo="Sem devoluções" descricao="Registe devoluções de produtos danificados, incorrectos ou fora de validade." /> : (
                  <Tabela cabecalho={<tr><Th>Devolução</Th><Th>Fornecedor</Th><Th>Motivo</Th><Th>Data</Th><Th className="text-right">Valor</Th><Th>Estado</Th></tr>}>
                    {devolucoes.map((d) => (
                      <tr key={d.id} className="hover:bg-surface-2/60">
                        <Td><p className="font-mono text-xs font-medium">{d.numero}</p><p className="text-[11px] text-muted">{d.itens.length} lote(s)</p></Td>
                        <Td>{d.fornecedor_nome}</Td>
                        <Td className="capitalize">{d.motivo_tipo.replace("_", " ")}</Td>
                        <Td><span className="text-xs text-muted">{dataAO(d.criado_em)}</span></Td>
                        <Td className="text-right font-mono text-xs">{kz(d.total_centavos)}</Td>
                        <Td><SeloPagamento estado={d.estado} /></Td>
                      </tr>
                    ))}
                  </Tabela>
                )
              )}

              {aba === "fornecedores" && (
                fornecedoresFiltrados.length === 0 ? <Vazio titulo="Sem fornecedores" descricao="Crie fornecedores no módulo Fornecedores." /> : (
                  <Tabela cabecalho={<tr><Th>Fornecedor</Th><Th>NIF</Th><Th>Contacto</Th><Th>Condições</Th><Th className="text-right">Compras</Th><Th className="text-right">Dívida</Th><Th /></tr>}>
                    {fornecedoresFiltrados.map((f) => (
                      <tr key={f.id} className="cursor-pointer hover:bg-surface-2/60" onClick={() => void abrirHistorico(f)}>
                        <Td><p className="font-medium text-content">{f.nome}</p><p className="text-[11px] text-muted">{f.pais ?? "—"}{f.pessoa_contacto ? ` · ${f.pessoa_contacto}` : ""}</p></Td>
                        <Td className="font-mono text-xs">{f.nif ?? "—"}</Td>
                        <Td className="text-xs">{f.telefone ?? f.email ?? "—"}</Td>
                        <Td className="text-xs">{f.condicoes_pagamento ?? "—"}{f.prazo_entrega_dias ? ` · ${f.prazo_entrega_dias} dias` : ""}</Td>
                        <Td className="text-right font-mono text-xs">{kz(f.total_compras_centavos)}</Td>
                        <Td className={cn("text-right font-mono text-xs", f.saldo_divida_centavos > 0 ? "text-alert-600" : "text-mint-600")}>{kz(f.saldo_divida_centavos)}</Td>
                        <Td className="text-right"><span className="text-[11px] text-mint-600">Histórico</span></Td>
                      </tr>
                    ))}
                  </Tabela>
                )
              )}

              {aba === "relatorios" && (
                <Relatorios desde={desde} ate={ate} />
              )}
            </>
          )}
        </Cartao>
      )}

      {/* ------------------------------ Modais ----------------------------- */}
      {modal === "requisicao" && (
        <FormularioRequisicao
          medicamentos={medicamentos}
          fornecedores={catalogoFornecedores}
          onFechar={() => setModal(null)}
          onCriado={async (mensagem) => { setModal(null); anunciar(mensagem); setAba("requisicoes"); await carregarAba(); }}
        />
      )}
      {modal === "encomenda" && (
        <FormularioEncomenda
          medicamentos={medicamentos}
          fornecedores={catalogoFornecedores}
          filiais={filiais}
          onFechar={() => setModal(null)}
          onCriado={async (mensagem) => { setModal(null); anunciar(mensagem); setAba("encomendas"); await carregarAba(); }}
        />
      )}
      {modal === "fatura" && (
        <FormularioFatura
          fornecedores={catalogoFornecedores}
          ordens={ordens}
          onFechar={() => setModal(null)}
          onCriado={async (mensagem) => { setModal(null); anunciar(mensagem); setAba("faturas"); await carregarAba(); }}
        />
      )}
      {modal === "pagamento" && (
        <FormularioPagamento
          faturas={faturas}
          onFechar={() => setModal(null)}
          onCriado={async (mensagem) => { setModal(null); anunciar(mensagem); setAba("pagamentos"); await carregarAba(); }}
        />
      )}
      {modal === "devolucao" && (
        <FormularioDevolucao
          fornecedores={catalogoFornecedores}
          lotes={lotes.length ? lotes : []}
          onCarregarLotes={async () => { const r = await pedir<{ dados: Lote[] }>("/lotes"); setLotes(r.dados); }}
          onFechar={() => setModal(null)}
          onCriado={async (mensagem) => { setModal(null); anunciar(mensagem); setAba("devolucoes"); await carregarAba(); }}
        />
      )}
      {modal === "ordem" && ordemActiva && (
        <DetalheOrdem
          ordem={ordemActiva}
          podeReceber={podeReceber}
          podeAnular={temPermissao("compras:anular")}
          onFechar={() => { setModal(null); setOrdemActiva(null); }}
          onActualizar={async () => { await abrirOrdem(ordemActiva.id); await carregarAba(); }}
          onAnular={() => void anularOrdem(ordemActiva)}
        />
      )}
      {modal === "historico" && fornecedorActivo && historico && (
        <Modal aberto titulo={fornecedorActivo.nome} descricao="Histórico completo de compras, facturas, pagamentos e devoluções" onFechar={() => setModal(null)} largura="max-w-4xl">
          <div className="grid gap-3 sm:grid-cols-4">
            <Kpi etiqueta="Compras" valor={kz(fornecedorActivo.total_compras_centavos)} detalhe={`${fornecedorActivo.total_encomendas} encomenda(s)`} />
            <Kpi etiqueta="Facturado" valor={kz(fornecedorActivo.total_faturado_centavos)} />
            <Kpi etiqueta="Pago" valor={kz(fornecedorActivo.total_pago_centavos)} tom="mint" />
            <Kpi etiqueta="Dívida" valor={kz(fornecedorActivo.saldo_divida_centavos)} tom="navy" />
          </div>
          <div className="mt-4 space-y-3">
            <h4 className="text-sm font-semibold text-content">Encomendas</h4>
            {historico.encomendas.length === 0 ? <p className="text-sm text-muted">Sem encomendas.</p> : (
              <Tabela cabecalho={<tr><Th>Número</Th><Th>Data</Th><Th>Estado</Th><Th className="text-right">Total</Th></tr>}>
                {historico.encomendas.map((o) => (
                  <tr key={o.id}><Td className="font-mono text-xs">{o.numero}</Td><Td className="text-xs">{dataAO(o.criado_em)}</Td><Td><SeloEstado estado={o.estado} /></Td><Td className="text-right font-mono text-xs">{kz(o.total_centavos)}</Td></tr>
                ))}
              </Tabela>
            )}
            <h4 className="text-sm font-semibold text-content">Facturas</h4>
            {historico.faturas.length === 0 ? <p className="text-sm text-muted">Sem facturas.</p> : (
              <Tabela cabecalho={<tr><Th>Factura</Th><Th>Emissão</Th><Th>Estado</Th><Th className="text-right">Total</Th><Th className="text-right">Pago</Th></tr>}>
                {historico.faturas.map((f) => (
                  <tr key={f.id}><Td className="font-mono text-xs">{f.numero}</Td><Td className="text-xs">{dataAO(f.data_emissao)}</Td><Td><SeloPagamento estado={f.estado_pagamento} /></Td><Td className="text-right font-mono text-xs">{kz(f.total_centavos)}</Td><Td className="text-right font-mono text-xs">{kz(f.pago_centavos)}</Td></tr>
                ))}
              </Tabela>
            )}
            <h4 className="text-sm font-semibold text-content">Pagamentos</h4>
            {historico.pagamentos.length === 0 ? <p className="text-sm text-muted">Sem pagamentos.</p> : (
              <Tabela cabecalho={<tr><Th>Data</Th><Th>Factura</Th><Th>Meio</Th><Th className="text-right">Valor</Th><Th>Estado</Th></tr>}>
                {historico.pagamentos.map((p) => (
                  <tr key={p.id}><Td className="text-xs">{dataAO(p.data_pagamento)}</Td><Td className="font-mono text-xs">{p.fatura_numero}</Td><Td className="capitalize">{p.metodo}</Td><Td className="text-right font-mono text-xs">{kz(p.valor_centavos)}</Td><Td><SeloPagamento estado={p.estado} /></Td></tr>
                ))}
              </Tabela>
            )}
            <h4 className="text-sm font-semibold text-content">Devoluções</h4>
            {historico.devolucoes.length === 0 ? <p className="text-sm text-muted">Sem devoluções.</p> : (
              <Tabela cabecalho={<tr><Th>Número</Th><Th>Data</Th><Th>Motivo</Th><Th className="text-right">Valor</Th></tr>}>
                {historico.devolucoes.map((d) => (
                  <tr key={d.id}><Td className="font-mono text-xs">{d.numero}</Td><Td className="text-xs">{dataAO(d.criado_em)}</Td><Td className="capitalize">{d.motivo_tipo}</Td><Td className="text-right font-mono text-xs">{kz(d.total_centavos)}</Td></tr>
                ))}
              </Tabela>
            )}
          </div>
        </Modal>
      )}
    </Pagina>
  );
}

/* --------------------------- Componentes de forma ------------------------- */

function LinhasProdutos({
  linhas, setLinhas, medicamentos,
}: {
  linhas: LinhaFormulario[];
  setLinhas: (linhas: LinhaFormulario[]) => void;
  medicamentos: Opcao[];
}) {
  const actualizar = (indice: number, campo: keyof LinhaFormulario, valor: string) => {
    setLinhas(linhas.map((linha, i) => (i === indice ? { ...linha, [campo]: valor } : linha)));
  };
  const total = linhas.reduce((soma, linha) => {
    const bruto = Number(linha.quantidade || 0) * paraCentavos(linha.preco || "0");
    const desconto = paraCentavos(linha.desconto || "0");
    const base = Math.max(0, bruto - desconto);
    return soma + base + Math.round((base * Number(linha.iva || 0)) / 100);
  }, 0);

  return (
    <div className="space-y-3 rounded-md border border-line p-3">
      {linhas.map((linha, indice) => (
        <div key={indice} className="grid gap-2 sm:grid-cols-7">
          <div className="sm:col-span-2">
            <Seletor
              etiqueta={indice === 0 ? "Produto" : undefined}
              opcoes={medicamentos.map((m) => ({ valor: m.id, etiqueta: m.nome }))}
              vazio="Selecione"
              required
              value={linha.medicamentoId}
              onChange={(e) => actualizar(indice, "medicamentoId", e.target.value)}
            />
          </div>
          <Campo etiqueta={indice === 0 ? "Qtd" : undefined} type="number" min="1" required value={linha.quantidade} onChange={(e) => actualizar(indice, "quantidade", e.target.value)} />
          <Campo etiqueta={indice === 0 ? "Preço (Kz)" : undefined} inputMode="decimal" required value={linha.preco} onChange={(e) => actualizar(indice, "preco", e.target.value)} />
          <Campo etiqueta={indice === 0 ? "Desc. (Kz)" : undefined} inputMode="decimal" value={linha.desconto} onChange={(e) => actualizar(indice, "desconto", e.target.value)} />
          <Campo etiqueta={indice === 0 ? "IVA %" : undefined} inputMode="decimal" value={linha.iva} onChange={(e) => actualizar(indice, "iva", e.target.value)} />
          <div className="flex items-end">
            {linhas.length > 1 && (
              <button type="button" onClick={() => setLinhas(linhas.filter((_, i) => i !== indice))} className="rounded-md p-2 text-faint hover:bg-alert-50 hover:text-alert-600" aria-label="Remover linha">
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Botao type="button" variante="fantasma" icone={<Plus className="h-4 w-4" />} onClick={() => setLinhas([...linhas, linhaVazia()])}>Adicionar linha</Botao>
        <p className="text-sm text-muted">Total: <span className="font-semibold text-content">{kz(total)}</span></p>
      </div>
    </div>
  );
}

function FormularioRequisicao({
  medicamentos, fornecedores, onFechar, onCriado,
}: {
  medicamentos: Opcao[]; fornecedores: Opcao[]; onFechar: () => void; onCriado: (mensagem: string) => Promise<void>;
}) {
  const [fornecedorId, setFornecedorId] = useState("");
  const [prazo, setPrazo] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [linhas, setLinhas] = useState<LinhaFormulario[]>([linhaVazia()]);
  const [erro, setErro] = useState<string | null>(null);
  const [aProcessar, setAProcessar] = useState(false);

  const submeter = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErro(null);
    setAProcessar(true);
    try {
      const resposta = await pedir<{ dados: Requisicao }>("/compras/requisicoes", {
        metodo: "POST",
        corpo: {
          fornecedorId: fornecedorId || null,
          prazoEntrega: prazo || null,
          observacoes: observacoes || null,
          itens: linhas.filter((l) => l.medicamentoId).map((l) => ({
            medicamentoId: l.medicamentoId,
            quantidade: Number(l.quantidade),
            precoCentavos: paraCentavos(l.preco),
            descontoCentavos: paraCentavos(l.desconto),
            ivaPercentagem: Number(l.iva || 0),
          })),
        },
      });
      await onCriado(`Requisição ${resposta.dados.numero} criada. Aguarda aprovação.`);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível criar a requisição.");
    } finally {
      setAProcessar(false);
    }
  };

  return (
    <Modal aberto titulo="Nova requisição de compra" descricao="Indique produtos e quantidades pretendidas. A encomenda só é gerada após aprovação." onFechar={onFechar} largura="max-w-4xl">
      <form onSubmit={submeter} className="space-y-4">
        {erro && <Alerta>{erro}</Alerta>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Seletor etiqueta="Fornecedor pretendido" opcoes={fornecedores.map((f) => ({ valor: f.id, etiqueta: f.nome }))} vazio="A definir" value={fornecedorId} onChange={(e) => setFornecedorId(e.target.value)} />
          <Campo etiqueta="Prazo de entrega" type="date" value={prazo} onChange={(e) => setPrazo(e.target.value)} />
        </div>
        <LinhasProdutos linhas={linhas} setLinhas={setLinhas} medicamentos={medicamentos} />
        <AreaTexto etiqueta="Observações" rows={2} value={observacoes} onChange={(e) => setObservacoes(e.target.value)} />
        <div className="flex justify-end gap-2 border-t border-line/70 pt-3">
          <Botao type="button" variante="secundario" onClick={onFechar}>Cancelar</Botao>
          <Botao type="submit" carregando={aProcessar}>Guardar requisição</Botao>
        </div>
      </form>
    </Modal>
  );
}

function FormularioEncomenda({
  medicamentos, fornecedores, filiais, onFechar, onCriado,
}: {
  medicamentos: Opcao[]; fornecedores: Opcao[]; filiais: Filial[]; onFechar: () => void; onCriado: (mensagem: string) => Promise<void>;
}) {
  const [fornecedorId, setFornecedorId] = useState("");
  const [filialId, setFilialId] = useState("");
  const [prazo, setPrazo] = useState("");
  const [condicoes, setCondicoes] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [linhas, setLinhas] = useState<LinhaFormulario[]>([linhaVazia()]);
  const [erro, setErro] = useState<string | null>(null);
  const [aProcessar, setAProcessar] = useState(false);

  const submeter = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErro(null);
    setAProcessar(true);
    try {
      const resposta = await pedir<{ dados: Ordem }>("/compras/ordens", {
        metodo: "POST",
        corpo: {
          fornecedorId,
          filialId: filialId || undefined,
          prazoEntrega: prazo || null,
          condicoesPagamento: condicoes || null,
          observacoes: observacoes || null,
          operacaoId: `ordem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          itens: linhas.filter((l) => l.medicamentoId).map((l) => ({
            medicamentoId: l.medicamentoId,
            quantidade: Number(l.quantidade),
            precoCentavos: paraCentavos(l.preco),
            descontoCentavos: paraCentavos(l.desconto),
            ivaPercentagem: Number(l.iva || 0),
          })),
        },
      });
      await onCriado(`Encomenda ${resposta.dados.numero} criada. O stock só muda na recepção.`);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível criar a encomenda.");
    } finally {
      setAProcessar(false);
    }
  };

  return (
    <Modal aberto titulo="Nova encomenda" descricao="Criar encomenda não altera o stock. A entrada ocorre apenas na recepção confirmada." onFechar={onFechar} largura="max-w-4xl">
      <form onSubmit={submeter} className="space-y-4">
        {erro && <Alerta>{erro}</Alerta>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Seletor etiqueta="Fornecedor" opcoes={fornecedores.map((f) => ({ valor: f.id, etiqueta: f.nome }))} vazio="Selecione" required value={fornecedorId} onChange={(e) => setFornecedorId(e.target.value)} />
          {filiais.length > 1 ? (
            <Seletor etiqueta="Filial de destino" opcoes={filiais.map((f) => ({ valor: f.id, etiqueta: f.nome }))} vazio="Filial activa" value={filialId} onChange={(e) => setFilialId(e.target.value)} />
          ) : (
            <Campo etiqueta="Condições de pagamento" value={condicoes} onChange={(e) => setCondicoes(e.target.value)} placeholder="30 dias" />
          )}
          <Campo etiqueta="Prazo de entrega" type="date" value={prazo} onChange={(e) => setPrazo(e.target.value)} />
          {filiais.length > 1 && <Campo etiqueta="Condições de pagamento" value={condicoes} onChange={(e) => setCondicoes(e.target.value)} placeholder="30 dias" />}
        </div>
        <LinhasProdutos linhas={linhas} setLinhas={setLinhas} medicamentos={medicamentos} />
        <AreaTexto etiqueta="Observações" rows={2} value={observacoes} onChange={(e) => setObservacoes(e.target.value)} />
        <div className="flex justify-end gap-2 border-t border-line/70 pt-3">
          <Botao type="button" variante="secundario" onClick={onFechar}>Cancelar</Botao>
          <Botao type="submit" carregando={aProcessar}>Criar encomenda</Botao>
        </div>
      </form>
    </Modal>
  );
}

function FormularioFatura({
  fornecedores, ordens, onFechar, onCriado,
}: {
  fornecedores: Opcao[]; ordens: Ordem[]; onFechar: () => void; onCriado: (mensagem: string) => Promise<void>;
}) {
  const [fornecedorId, setFornecedorId] = useState("");
  const [compraId, setCompraId] = useState("");
  const [numero, setNumero] = useState("");
  const [numeroFornecedor, setNumeroFornecedor] = useState("");
  const [emissao, setEmissao] = useState(hojeAo());
  const [vencimento, setVencimento] = useState("");
  const [subtotal, setSubtotal] = useState("0,00");
  const [imposto, setImposto] = useState("0,00");
  const [anexo, setAnexo] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [aProcessar, setAProcessar] = useState(false);

  const submeter = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErro(null);
    setAProcessar(true);
    try {
      const resposta = await pedir<{ dados: Fatura }>("/compras/faturas", {
        metodo: "POST",
        corpo: {
          fornecedorId,
          compraId: compraId || null,
          numero,
          numeroFornecedor: numeroFornecedor || null,
          dataEmissao: emissao,
          dataVencimento: vencimento || null,
          subtotalCentavos: paraCentavos(subtotal),
          impostoCentavos: paraCentavos(imposto),
          anexoNome: anexo || null,
          observacoes: observacoes || null,
        },
      });
      await onCriado(`Factura ${resposta.dados.numero} registada (${kz(resposta.dados.total_centavos)}).`);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível registar a factura.");
    } finally {
      setAProcessar(false);
    }
  };

  return (
    <Modal aberto titulo="Registar factura de fornecedor" descricao="Documento interno de controlo de dívida. Não é validado fiscalmente pela AGT." onFechar={onFechar} largura="max-w-3xl">
      <form onSubmit={submeter} className="space-y-4">
        {erro && <Alerta>{erro}</Alerta>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Seletor etiqueta="Fornecedor" opcoes={fornecedores.map((f) => ({ valor: f.id, etiqueta: f.nome }))} vazio="Selecione" required value={fornecedorId} onChange={(e) => setFornecedorId(e.target.value)} />
          <Seletor etiqueta="Encomenda associada" opcoes={ordens.map((o) => ({ valor: o.id, etiqueta: `${o.numero} · ${o.fornecedor_nome}` }))} vazio="Sem encomenda" value={compraId} onChange={(e) => setCompraId(e.target.value)} />
          <Campo etiqueta="Número interno" required value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="FT 2026/001" />
          <Campo etiqueta="Número do fornecedor" value={numeroFornecedor} onChange={(e) => setNumeroFornecedor(e.target.value)} />
          <Campo etiqueta="Data de emissão" type="date" required value={emissao} onChange={(e) => setEmissao(e.target.value)} />
          <Campo etiqueta="Data de vencimento" type="date" value={vencimento} onChange={(e) => setVencimento(e.target.value)} />
          <Campo etiqueta="Subtotal (Kz)" inputMode="decimal" required value={subtotal} onChange={(e) => setSubtotal(e.target.value)} />
          <Campo etiqueta="Imposto (Kz)" inputMode="decimal" value={imposto} onChange={(e) => setImposto(e.target.value)} />
          <Campo etiqueta="Anexo (nome/referência)" value={anexo} onChange={(e) => setAnexo(e.target.value)} placeholder="factura-2026-001.pdf" />
        </div>
        <AreaTexto etiqueta="Observações" rows={2} value={observacoes} onChange={(e) => setObservacoes(e.target.value)} />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-3">
          <p className="text-sm text-muted">Total: <span className="font-semibold text-content">{kz(paraCentavos(subtotal) + paraCentavos(imposto))}</span></p>
          <div className="flex gap-2">
            <Botao type="button" variante="secundario" onClick={onFechar}>Cancelar</Botao>
            <Botao type="submit" carregando={aProcessar}>Registar factura</Botao>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function FormularioPagamento({
  faturas, onFechar, onCriado,
}: {
  faturas: Fatura[]; onFechar: () => void; onCriado: (mensagem: string) => Promise<void>;
}) {
  const emDivida = faturas.filter((f) => f.saldo_centavos > 0 && f.estado_pagamento !== "anulada");
  const [faturaId, setFaturaId] = useState("");
  const [valor, setValor] = useState("");
  const [data, setData] = useState(hojeAo());
  const [metodo, setMetodo] = useState("dinheiro");
  const [referencia, setReferencia] = useState("");
  const [comprovativo, setComprovativo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [aProcessar, setAProcessar] = useState(false);

  const fatura = emDivida.find((f) => f.id === faturaId);

  const submeter = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErro(null);
    setAProcessar(true);
    try {
      await pedir("/compras/pagamentos", {
        metodo: "POST",
        corpo: {
          faturaId, valorCentavos: paraCentavos(valor), dataPagamento: data, metodo,
          referencia: referencia || null, comprovativo: comprovativo || null,
          operacaoId: `pag-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        },
      });
      await onCriado("Pagamento registado e lançado na tesouraria/contabilidade.");
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível registar o pagamento.");
    } finally {
      setAProcessar(false);
    }
  };

  return (
    <Modal aberto titulo="Registar pagamento a fornecedor" descricao="Pagamento integral ou parcial. Cada pagamento gera um único lançamento contabilístico." onFechar={onFechar} largura="max-w-2xl">
      <form onSubmit={submeter} className="space-y-4">
        {erro && <Alerta>{erro}</Alerta>}
        {emDivida.length === 0 && <Alerta tom="aviso">Não existem facturas com saldo pendente.</Alerta>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Seletor
            etiqueta="Factura"
            opcoes={emDivida.map((f) => ({ valor: f.id, etiqueta: `${f.numero} · ${f.fornecedor_nome} · saldo ${kz(f.saldo_centavos)}` }))}
            vazio="Selecione"
            required
            value={faturaId}
            onChange={(e) => { setFaturaId(e.target.value); const alvo = emDivida.find((f) => f.id === e.target.value); if (alvo) setValor((alvo.saldo_centavos / 100).toFixed(2)); }}
          />
          <Campo etiqueta="Valor (Kz)" inputMode="decimal" required value={valor} onChange={(e) => setValor(e.target.value)} />
          <Campo etiqueta="Data do pagamento" type="date" required value={data} onChange={(e) => setData(e.target.value)} />
          <Seletor etiqueta="Meio de pagamento" opcoes={["dinheiro", "transferencia", "multicaixa", "cartao", "cheque"].map((m) => ({ valor: m, etiqueta: m }))} value={metodo} onChange={(e) => setMetodo(e.target.value)} />
          <Campo etiqueta="Referência da operação" value={referencia} onChange={(e) => setReferencia(e.target.value)} />
          <Campo etiqueta="Comprovativo" value={comprovativo} onChange={(e) => setComprovativo(e.target.value)} placeholder="comprovativo.pdf" />
        </div>
        {fatura && <p className="text-xs text-muted">Saldo pendente: <span className="font-medium text-content">{kz(fatura.saldo_centavos)}</span></p>}
        <div className="flex justify-end gap-2 border-t border-line/70 pt-3">
          <Botao type="button" variante="secundario" onClick={onFechar}>Cancelar</Botao>
          <Botao type="submit" carregando={aProcessar} disabled={emDivida.length === 0}>Registar pagamento</Botao>
        </div>
      </form>
    </Modal>
  );
}

function FormularioDevolucao({
  fornecedores, lotes, onCarregarLotes, onFechar, onCriado,
}: {
  fornecedores: Opcao[]; lotes: Lote[]; onCarregarLotes: () => Promise<void>;
  onFechar: () => void; onCriado: (mensagem: string) => Promise<void>;
}) {
  const [fornecedorId, setFornecedorId] = useState("");
  const [loteId, setLoteId] = useState("");
  const [quantidade, setQuantidade] = useState("1");
  const [motivoTipo, setMotivoTipo] = useState("danificado");
  const [motivo, setMotivo] = useState("");
  const [documento, setDocumento] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [aProcessar, setAProcessar] = useState(false);

  useEffect(() => { void onCarregarLotes().catch(() => undefined); }, [onCarregarLotes]);

  const lote = lotes.find((l) => l.id === loteId);

  const submeter = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErro(null);
    setAProcessar(true);
    try {
      const resposta = await pedir<{ dados: { devolucao: Devolucao } }>("/compras/devolucoes", {
        metodo: "POST",
        corpo: {
          fornecedorId, motivoTipo, motivo, documento: documento || null,
          itens: [{ loteId, quantidade: Number(quantidade) }],
          operacaoId: `dev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        },
      });
      await onCriado(`Devolução ${resposta.dados.devolucao.numero} registada. Stock actualizado.`);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível registar a devolução.");
    } finally {
      setAProcessar(false);
    }
  };

  return (
    <Modal aberto titulo="Devolução ao fornecedor" descricao="Só é possível devolver quantidades com stock disponível no lote." onFechar={onFechar} largura="max-w-2xl">
      <form onSubmit={submeter} className="space-y-4">
        {erro && <Alerta>{erro}</Alerta>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Seletor etiqueta="Fornecedor" opcoes={fornecedores.map((f) => ({ valor: f.id, etiqueta: f.nome }))} vazio="Selecione" required value={fornecedorId} onChange={(e) => setFornecedorId(e.target.value)} />
          <Seletor
            etiqueta="Lote"
            opcoes={lotes.filter((l) => Number(l.quantidade) > 0).map((l) => ({ valor: l.id, etiqueta: `${l.medicamento} · ${l.numero_lote} · ${l.quantidade} un.` }))}
            vazio="Selecione"
            required
            value={loteId}
            onChange={(e) => setLoteId(e.target.value)}
          />
          <Campo etiqueta="Quantidade a devolver" type="number" min="1" required value={quantidade} onChange={(e) => setQuantidade(e.target.value)} />
          <Seletor
            etiqueta="Motivo"
            opcoes={[
              { valor: "danificado", etiqueta: "Produto danificado" },
              { valor: "incorrecto", etiqueta: "Produto incorrecto" },
              { valor: "fora_validade", etiqueta: "Fora de validade" },
              { valor: "recolhido", etiqueta: "Produto recolhido" },
              { valor: "outro", etiqueta: "Outro" },
            ]}
            value={motivoTipo}
            onChange={(e) => setMotivoTipo(e.target.value)}
          />
          <Campo etiqueta="Documento de suporte" value={documento} onChange={(e) => setDocumento(e.target.value)} />
        </div>
        <AreaTexto etiqueta="Descrição do motivo" rows={2} required value={motivo} onChange={(e) => setMotivo(e.target.value)} />
        {lote && <p className="text-xs text-muted">Disponível no lote: <span className="font-medium text-content">{lote.quantidade}</span> unidades</p>}
        <div className="flex justify-end gap-2 border-t border-line/70 pt-3">
          <Botao type="button" variante="secundario" onClick={onFechar}>Cancelar</Botao>
          <Botao type="submit" carregando={aProcessar}>Registar devolução</Botao>
        </div>
      </form>
    </Modal>
  );
}

function DetalheOrdem({
  ordem, podeReceber, podeAnular, onFechar, onActualizar, onAnular,
}: {
  ordem: Ordem; podeReceber: boolean; podeAnular: boolean;
  onFechar: () => void; onActualizar: () => Promise<void>; onAnular: () => void;
}) {
  const abertos = ordem.itens.filter((i) => i.quantidade_pendente > 0);
  const [linhas, setLinhas] = useState(
    abertos.map((item) => ({
      itemId: item.id, quantidadeRecebida: String(item.quantidade_pendente), quantidadeDanificada: "0",
      numeroLote: item.numero_lote ?? "", dataFabrico: "", dataValidade: item.data_validade ?? "",
      custoUnitarioCentavos: (item.preco_unitario_centavos / 100).toFixed(2),
    })),
  );
  const [documento, setDocumento] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [aProcessar, setAProcessar] = useState(false);
  const [precosARevisar, setPrecosARevisar] = useState<PrecoARevisar[]>([]);

  const actualizar = (indice: number, campo: string, valor: string) => {
    setLinhas(linhas.map((linha, i) => (i === indice ? { ...linha, [campo]: valor } : linha)));
  };

  const receber = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErro(null);
    setAProcessar(true);
    try {
      const resposta = await pedir<{ dados: { precosARevisar?: PrecoARevisar[] } }>("/compras/recepcoes", {
        metodo: "POST",
        corpo: {
          ordemId: ordem.id,
          documento: documento || null,
          observacoes: observacoes || null,
          operacaoId: `rec-${ordem.id}-${Date.now()}`,
          itens: linhas.map((linha) => ({
            itemId: linha.itemId,
            quantidadeRecebida: Number(linha.quantidadeRecebida || 0),
            quantidadeDanificada: Number(linha.quantidadeDanificada || 0),
            numeroLote: linha.numeroLote,
            dataFabrico: linha.dataFabrico || null,
            dataValidade: linha.dataValidade,
            custoUnitarioCentavos: paraCentavos(linha.custoUnitarioCentavos),
          })),
        },
      });
      setPrecosARevisar(resposta.dados?.precosARevisar ?? []);
      await onActualizar();
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível registar a recepção.");
    } finally {
      setAProcessar(false);
    }
  };

  return (
    <Modal aberto titulo={`Encomenda ${ordem.numero}`} descricao={`${ordem.fornecedor_nome} · ${ordem.filial_nome ?? ""}`} onFechar={onFechar} largura="max-w-5xl">
      <div className="space-y-4">
        {erro && <Alerta>{erro}</Alerta>}
        {precosARevisar.length > 0 && (
          <Alerta tom="aviso">
            <p className="font-medium">Custo de aquisição actualizado — reveja o preço de venda</p>
            <p className="mt-1 text-xs">
              O preço de venda <strong>não</strong> foi alterado automaticamente. Actualize-o em Medicamentos para
              manter a margem pretendida; as vendas já registadas não são afectadas.
            </p>
            <ul className="mt-2 space-y-1 text-xs">
              {precosARevisar.map((preco) => (
                <li key={preco.medicamentoId}>
                  <span className="font-medium">{preco.medicamentoNome}</span>: custo {kz(preco.custoAnteriorCentavos)} →{" "}
                  {kz(preco.custoNovoCentavos)} · preço actual {kz(preco.precoVendaCentavos)} · sugerido{" "}
                  {kz(preco.precoVendaSugeridoCentavos)} ({preco.percentagemLucro}%)
                  {preco.vendeAbaixoDoCusto && (
                    <span className="ml-1 font-semibold text-alert-600">Vende abaixo do custo</span>
                  )}
                </li>
              ))}
            </ul>
          </Alerta>
        )}
        <div className="grid gap-3 sm:grid-cols-4">
          <Kpi etiqueta="Estado" valor={ESTADOS[ordem.estado]?.rotulo ?? ordem.estado} />
          <Kpi etiqueta="Total" valor={kz(ordem.total_centavos)} />
          <Kpi etiqueta="Recebido" valor={`${ordem.quantidade_recebida}/${ordem.quantidade_pedida}`} tom="mint" />
          <Kpi etiqueta="Recepções" valor={String(ordem.rececoes.length)} />
        </div>

        <Tabela cabecalho={<tr><Th>Produto</Th><Th className="text-right">Pedido</Th><Th className="text-right">Recebido</Th><Th className="text-right">Pendente</Th><Th className="text-right">Preço</Th></tr>}>
          {ordem.itens.map((item) => (
            <tr key={item.id}>
              <Td>{item.medicamento_nome}</Td>
              <Td className="text-right font-mono text-xs">{item.quantidade}</Td>
              <Td className="text-right font-mono text-xs text-mint-600">{item.quantidade_recebida}</Td>
              <Td className="text-right font-mono text-xs text-amberx-600">{item.quantidade_pendente}</Td>
              <Td className="text-right font-mono text-xs">{kz(item.preco_unitario_centavos)}</Td>
            </tr>
          ))}
        </Tabela>

        {ordem.estado !== "recebida" && ordem.estado !== "anulada" && podeReceber && abertos.length > 0 && (
          <form onSubmit={receber} className="space-y-3 rounded-md border border-mint-300/60 bg-mint-50/40 p-3">
            <h4 className="text-sm font-semibold text-content">Registar recepção</h4>
            <p className="text-xs text-muted">Pode receber apenas parte. Indique lote e validade por produto. Danificados não entram no stock.</p>
            {linhas.map((linha, indice) => {
              const item = abertos[indice];
              return (
                <div key={linha.itemId} className="grid gap-2 rounded-md border border-line bg-surface p-2 sm:grid-cols-6">
                  <p className="text-xs font-medium text-content sm:col-span-6">{item.medicamento_nome} <span className="text-muted">(pendente: {item.quantidade_pendente})</span></p>
                  <Campo etiqueta="Recebida" type="number" min="0" value={linha.quantidadeRecebida} onChange={(e) => actualizar(indice, "quantidadeRecebida", e.target.value)} />
                  <Campo etiqueta="Danificada" type="number" min="0" value={linha.quantidadeDanificada} onChange={(e) => actualizar(indice, "quantidadeDanificada", e.target.value)} />
                  <Campo etiqueta="Lote" value={linha.numeroLote} onChange={(e) => actualizar(indice, "numeroLote", e.target.value)} />
                  <Campo etiqueta="Fabrico" type="date" value={linha.dataFabrico} onChange={(e) => actualizar(indice, "dataFabrico", e.target.value)} />
                  <Campo etiqueta="Validade" type="date" value={linha.dataValidade} onChange={(e) => actualizar(indice, "dataValidade", e.target.value)} />
                  <Campo etiqueta="Custo (Kz)" inputMode="decimal" value={linha.custoUnitarioCentavos} onChange={(e) => actualizar(indice, "custoUnitarioCentavos", e.target.value)} />
                </div>
              );
            })}
            <div className="grid gap-2 sm:grid-cols-2">
              <Campo etiqueta="Documento de entrega" value={documento} onChange={(e) => setDocumento(e.target.value)} placeholder="Guia de entrega" />
              <Campo etiqueta="Observações" value={observacoes} onChange={(e) => setObservacoes(e.target.value)} />
            </div>
            <div className="flex justify-end">
              <Botao type="submit" carregando={aProcessar} icone={<PackageCheck className="h-4 w-4" />}>Confirmar recepção</Botao>
            </div>
          </form>
        )}

        {ordem.rececoes.length > 0 && (
          <div>
            <h4 className="mb-2 text-sm font-semibold text-content">Histórico de recepções</h4>
            <Tabela cabecalho={<tr><Th>Recepção</Th><Th>Data</Th><Th>Documento</Th></tr>}>
              {ordem.rececoes.map((r) => (
                <tr key={r.id}><Td className="font-mono text-xs">{r.numero}</Td><Td className="text-xs">{dataHoraAO(r.criado_em)}</Td><Td className="text-xs">{r.documento ?? "—"}</Td></tr>
              ))}
            </Tabela>
          </div>
        )}

        {ordem.eventos && ordem.eventos.length > 0 && (
          <div>
            <h4 className="mb-2 text-sm font-semibold text-content">Histórico de alterações</h4>
            <ul className="space-y-1.5">
              {ordem.eventos.map((evento) => (
                <li key={evento.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
                  <span className="font-medium text-content capitalize">{evento.acao.replace("_", " ")}</span>
                  {evento.estado_anterior && <span>{evento.estado_anterior} → {evento.estado_novo}</span>}
                  <span>· {evento.utilizador_nome ?? "sistema"}</span>
                  <span>· {dataHoraAO(evento.criado_em)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-line/70 pt-3">
          {podeAnular && ordem.estado !== "anulada" && ordem.estado !== "recebida" && (
            <Botao variante="secundario" onClick={onAnular}>Anular encomenda</Botao>
          )}
          <Botao variante="fantasma" onClick={onFechar}>Fechar</Botao>
        </div>
      </div>
    </Modal>
  );
}

function Relatorios({ desde, ate }: { desde: string; ate: string }) {
  const [tipos, setTipos] = useState<{ chave: string; titulo: string }[]>([]);
  const [tipo, setTipo] = useState("periodo");
  const [dados, setDados] = useState<{ titulo: string; linhas: Record<string, unknown>[]; total_linhas: number } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aCarregar, setACarregar] = useState(false);

  useEffect(() => {
    pedir<{ dados: { chave: string; titulo: string }[] }>("/compras/relatorios")
      .then((r) => setTipos(r.dados)).catch(() => setTipos([]));
  }, []);

  useEffect(() => {
    setACarregar(true);
    setErro(null);
    pedir<{ titulo: string; linhas: Record<string, unknown>[]; total_linhas: number }>(`/compras/relatorios/${tipo}?desde=${desde}&ate=${ate}`)
      .then(setDados)
      .catch((falha) => setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar o relatório."))
      .finally(() => setACarregar(false));
  }, [tipo, desde, ate]);

  const colunas = useMemo(() => (dados && dados.linhas.length > 0 ? Object.keys(dados.linhas[0]) : []), [dados]);

  return (
    <div className="space-y-3">
      <CabecalhoImpressao titulo="Relatório de compras" />
      {erro && <Alerta>{erro}</Alerta>}
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-full sm:max-w-xs">
          <Seletor etiqueta="Relatório" opcoes={tipos.map((t) => ({ valor: t.chave, etiqueta: t.titulo }))} value={tipo} onChange={(e) => setTipo(e.target.value)} />
        </div>
        <div className="ml-auto flex gap-2 print:hidden">
          <Botao variante="secundario" onClick={() => void exportarRelatorio(tipo, "csv", desde, ate, "")}>CSV</Botao>
          <Botao variante="secundario" onClick={() => void exportarRelatorio(tipo, "xls", desde, ate, "")}>Excel</Botao>
          <Botao variante="secundario" icone={<Printer className="h-4 w-4" />} onClick={() => window.print()}>PDF</Botao>
        </div>
      </div>
      {aCarregar ? <Carregando /> : !dados || dados.linhas.length === 0 ? (
        <Vazio titulo="Sem dados" descricao="Não existem registos para o período selecionado." />
      ) : (
        <>
          <p className="text-xs text-muted">{dados.total_linhas} registo(s) · {dados.titulo}</p>
          <Tabela cabecalho={<tr>{colunas.map((c) => <Th key={c}>{c.replace(/_/g, " ")}</Th>)}</tr>}>
            {dados.linhas.map((linha, indice) => (
              <tr key={indice} className="hover:bg-surface-2/60">
                {colunas.map((c) => (
                  <Td key={c} className={typeof linha[c] === "number" && /centavos|total/.test(c) ? "text-right font-mono text-xs" : "text-xs"}>
                    {/centavos/.test(c) && typeof linha[c] === "number" ? kz(linha[c] as number) : String(linha[c] ?? "—")}
                  </Td>
                ))}
              </tr>
            ))}
          </Tabela>
        </>
      )}
    </div>
  );
}
