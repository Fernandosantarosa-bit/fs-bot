import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart3, Download, Eye, FileText, Printer, RotateCcw, Search,
  ShoppingBag, TrendingUp, UserRound, Wallet, XCircle,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ErroApi, pedir } from "../lib/api";
import { Marca } from "../components/Logotipo";
import { useAuth } from "../lib/auth";
import { dataHoraAO, ETIQUETAS_METODO, hojeAo, kz } from "../lib/format";
import {
  Alerta, AreaTexto, Botao, Carregando, Cartao, Kpi, Modal, Pagina, Selo,
  Tabela, Td, Th, Vazio,
} from "../components/ui";

interface VendaResumo {
  id: string; numero: string; total_centavos: number; desconto_centavos: number;
  estado: string; origem: string; estado_pagamento: string; devolvida_centavos: number;
  criado_em: string; utilizador_nome: string | null; cliente_nome: string | null;
  filial_nome: string | null; total_itens: number; documento_numero: string | null;
}

interface Pagamento {
  id: string; metodo: string; valor_centavos: number; referencia: string | null;
  estado: string; confirmado_em: string | null; confirmado_por_nome: string | null;
}

interface ItemVenda {
  id: string; descricao: string; quantidade: number; quantidade_devolvida: number;
  preco_unitario_centavos: number; total_centavos: number;
  numero_lote: string | null; data_validade: string | null;
}

interface VendaDetalhe extends VendaResumo {
  subtotal_centavos: number; motivo_anulacao: string | null;
  cliente_id: string | null; cliente_nif: string | null; receita_numero: string | null;
  documento_fiscal_id: string | null; documento_tipo: string | null; documento_estado: string | null;
  documento_emitido_em: string | null;
  itens: ItemVenda[];
  pagamentos: Pagamento[];
  devolucoes: { id: string; numero: string; tipo: string; motivo: string; total_centavos: number; criado_em: string; utilizador_nome?: string | null }[];
  eventos: { id: string; acao: string; detalhe: string | null; criado_em: string; utilizador_nome: string | null }[];
}

interface Painel {
  periodo: { desde: string; ate: string };
  hoje: { transaccoes: number; total: number };
  mes: { transaccoes: number; total: number };
  periodo_resumo: { transaccoes: number; total: number };
  ticket_medio_centavos: number;
  metodos_pagamento: { metodo: string; vendas: number; total: number }[];
  produtos_mais_vendidos: { medicamento_id: string; nome: string; quantidade: number; total: number }[];
  operadores: { utilizador_id: string | null; utilizador_nome: string | null; vendas: number; total: number }[];
  devolucoes: { total: number; valor: number };
  pendentes: { total: number; valor: number; vendas_em_espera: number };
  serie_diaria: { dia: string; vendas: number; total: number }[];
}

interface HistoricoCliente {
  cliente: { id: string; nome: string; nif: string | null; telefone: string | null };
  vendas: { id: string; numero: string; total_centavos: number; estado: string; estado_pagamento: string; criado_em: string; documento_numero: string | null }[];
  documentos: { id: string; tipo: string; serie: string | null; numero: string | null; total_centavos: number; estado: string }[];
  saldo_pendente_centavos: number;
  total_compras_centavos: number;
}

const inicioMes = () => `${hojeAo().slice(0, 7)}-01`;

function descarregar(nome: string, conteudo: string, tipo: string) {
  const blob = new Blob([conteudo], { type: tipo });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = nome;
  link.click();
  URL.revokeObjectURL(url);
}

export default function Vendas() {
  const { temPermissao, sessao } = useAuth();
  const [vendas, setVendas] = useState<VendaResumo[]>([]);
  const [painel, setPainel] = useState<Painel | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [estado, setEstado] = useState("");
  const [desde, setDesde] = useState(inicioMes());
  const [ate, setAte] = useState(hojeAo());
  const [detalhe, setDetalhe] = useState<VendaDetalhe | null>(null);
  const [aAnular, setAAnular] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [documentoAnulacao, setDocumentoAnulacao] = useState("");
  const [aProcessar, setAProcessar] = useState(false);
  const [aDevolver, setADevolver] = useState(false);
  const [devolucao, setDevolucao] = useState<{ motivo: string; documento: string; itens: Record<string, string> }>({ motivo: "", documento: "", itens: {} });
  const [historico, setHistorico] = useState<HistoricoCliente | null>(null);
  const [segundaVia, setSegundaVia] = useState(false);
  const [confirmaPagamento, setConfirmaPagamento] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const parametros = new URLSearchParams();
      if (estado) parametros.set("estado", estado);
      if (desde) parametros.set("desde", desde);
      if (ate) parametros.set("ate", ate);
      const [lista, resumo] = await Promise.all([
        pedir<{ dados: VendaResumo[] }>(`/vendas?${parametros.toString()}`),
        pedir<{ dados: Painel }>(`/vendas/painel?desde=${desde}&ate=${ate}`),
      ]);
      setVendas(lista.dados);
      setPainel(resumo.dados);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar as vendas.");
    } finally {
      setCarregando(false);
    }
  }, [estado, desde, ate]);

  useEffect(() => { void carregar(); }, [carregar, sessao?.filial_id]);

  const abrirDetalhe = async (id: string) => {
    setErro(null);
    try {
      const resposta = await pedir<{ dados: VendaDetalhe }>(`/vendas/${id}`);
      setDetalhe(resposta.dados);
      setMotivo("");
      setDocumentoAnulacao("");
      setADevolver(false);
      setDevolucao({ motivo: "", documento: "", itens: {} });
      setSegundaVia(false);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível abrir a venda.");
    }
  };

  const anular = async () => {
    if (!detalhe) return;
    setAProcessar(true);
    setErro(null);
    try {
      await pedir(`/vendas/${detalhe.id}/anular`, { metodo: "POST", corpo: { motivo, documento: documentoAnulacao || null } });
      setAviso(`Venda ${detalhe.numero} anulada. O stock foi reposto e a operação ficou registada em auditoria.`);
      setAAnular(false);
      setDetalhe(null);
      await carregar();
      window.setTimeout(() => setAviso(null), 5000);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível anular a venda.");
    } finally {
      setAProcessar(false);
    }
  };

  const devolver = async () => {
    if (!detalhe) return;
    const itens = Object.entries(devolucao.itens)
      .map(([itemVendaId, valor]) => ({ itemVendaId, quantidade: Number(valor) }))
      .filter((item) => Number.isInteger(item.quantidade) && item.quantidade > 0);
    if (itens.length === 0) {
      setErro("Indique a quantidade a devolver por artigo.");
      return;
    }
    if (devolucao.motivo.trim().length < 5) {
      setErro("Indique o motivo da devolução (mínimo 5 caracteres).");
      return;
    }
    setAProcessar(true);
    setErro(null);
    try {
      const resposta = await pedir<{ dados: { numero: string; total_centavos: number } }>(`/vendas/${detalhe.id}/devolucoes`, {
        metodo: "POST",
        corpo: { motivo: devolucao.motivo, documento: devolucao.documento || null, itens, avaliar: true },
      });
      setAviso(`Devolução ${resposta.dados.numero} registada (${kz(resposta.dados.total_centavos)}). O produto ficou em quarentena para avaliação antes de voltar ao stock disponível.`);
      setADevolver(false);
      await abrirDetalhe(detalhe.id);
      await carregar();
      window.setTimeout(() => setAviso(null), 6000);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível registar a devolução.");
    } finally {
      setAProcessar(false);
    }
  };

  const confirmarPagamento = async (pagamento: Pagamento) => {
    if (!detalhe) return;
    setConfirmaPagamento(pagamento.id);
    setErro(null);
    try {
      await pedir(`/vendas/${detalhe.id}/pagamentos/${pagamento.id}/confirmar`, {
        metodo: "POST", corpo: { referencia: pagamento.referencia ?? null },
      });
      await abrirDetalhe(detalhe.id);
      await carregar();
      setAviso("Pagamento confirmado. A venda fica com pagamento confirmado e o responsável registado.");
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível confirmar o pagamento.");
    } finally {
      setConfirmaPagamento(null);
    }
  };

  const abrirHistorico = async () => {
    if (!detalhe?.cliente_id) return;
    try {
      const resposta = await pedir<{ dados: HistoricoCliente }>(`/vendas/clientes/${detalhe.cliente_id}/historico`);
      setHistorico(resposta.dados);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível abrir o histórico do cliente.");
    }
  };

  const imprimir = (via: boolean) => {
    setSegundaVia(via);
    window.setTimeout(() => window.print(), 60);
  };

  const exportar = (formato: "csv" | "xls") => {
    if (!painel) return;
    const linhas = [
      ["Indicador", "Valor"],
      ["Vendas do dia (Kz)", (painel.hoje.total / 100).toFixed(2)],
      ["Transacções do dia", String(painel.hoje.transaccoes)],
      ["Vendas do mês (Kz)", (painel.mes.total / 100).toFixed(2)],
      ["Período (Kz)", (painel.periodo_resumo.total / 100).toFixed(2)],
      ["Transacções do período", String(painel.periodo_resumo.transaccoes)],
      ["Ticket médio (Kz)", (painel.ticket_medio_centavos / 100).toFixed(2)],
      ["Devoluções (Kz)", (painel.devolucoes.valor / 100).toFixed(2)],
      ["Pagamentos pendentes (Kz)", (painel.pendentes.valor / 100).toFixed(2)],
      [],
      ["Método", "Vendas", "Total (Kz)"],
      ...painel.metodos_pagamento.map((m) => [ETIQUETAS_METODO[m.metodo] ?? m.metodo, String(m.vendas), (m.total / 100).toFixed(2)]),
      [],
      ["Produto", "Quantidade", "Total (Kz)"],
      ...painel.produtos_mais_vendidos.map((p) => [p.nome, String(p.quantidade), (p.total / 100).toFixed(2)]),
      [],
      ["Operador", "Vendas", "Total (Kz)"],
      ...painel.operadores.map((o) => [o.utilizador_nome ?? "—", String(o.vendas), (o.total / 100).toFixed(2)]),
    ];
    if (formato === "csv") {
      descarregar(`vendas-${desde}-${ate}.csv`, `\ufeff${linhas.map((l) => l.join(";")).join("\n")}`, "text/csv;charset=utf-8");
      return;
    }
    const tabela = `<table>${linhas.map((l) => `<tr>${l.map((c) => `<td>${String(c ?? "").replace(/</g, "&lt;")}</td>`).join("")}</tr>`).join("")}</table>`;
    descarregar(
      `vendas-${desde}-${ate}.xls`,
      `<html><head><meta charset="utf-8" /></head><body>${tabela}</body></html>`,
      "application/vnd.ms-excel",
    );
  };

  const totalDevolver = useMemo(() => {
    if (!detalhe) return 0;
    return detalhe.itens.reduce((soma, item) => {
      const qtd = Number(devolucao.itens[item.id] ?? 0);
      if (!Number.isInteger(qtd) || qtd <= 0) return soma;
      return soma + Math.round((item.total_centavos / item.quantidade) * qtd);
    }, 0);
  }, [detalhe, devolucao.itens]);

  const maximoGrafico = useMemo(() => Math.max(1, ...(painel?.serie_diaria.map((d) => d.total) ?? [1])), [painel]);

  return (
    <Pagina
      titulo="Vendas e painel"
      descricao="Indicadores reais, histórico com rastreio por lote, devoluções e documentos."
      accoes={(
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={desde} onChange={(evento) => setDesde(evento.target.value)} aria-label="Desde" className="rounded-md border border-line bg-surface px-2 py-1.5 text-xs text-content" />
          <input type="date" value={ate} onChange={(evento) => setAte(evento.target.value)} aria-label="Até" className="rounded-md border border-line bg-surface px-2 py-1.5 text-xs text-content" />
          <div className="flex items-center gap-1.5">
            <Search className="h-4 w-4 text-faint" />
            <select
              value={estado}
              onChange={(evento) => setEstado(evento.target.value)}
              className="rounded-md border border-line bg-surface px-3 py-2 text-xs font-medium text-content focus:border-sky-500 focus:outline-none"
            >
              <option value="">Todas</option>
              <option value="concluida">Concluídas</option>
              <option value="anulada">Anuladas</option>
            </select>
          </div>
          <Botao variante="secundario" onClick={() => exportar("csv")} icone={<Download className="h-3.5 w-3.5" />}>CSV</Botao>
          <Botao variante="secundario" onClick={() => exportar("xls")} icone={<Download className="h-3.5 w-3.5" />}>Excel</Botao>
        </div>
      )}
    >
      {erro && <Alerta>{erro}</Alerta>}
      {aviso && <Alerta tom="sucesso">{aviso}</Alerta>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi etiqueta="Vendas do dia" valor={kz(painel?.hoje.total ?? 0)} detalhe={`${painel?.hoje.transaccoes ?? 0} transacção(ões)`} icone={<ShoppingBag className="h-4 w-4" />} tom="mint" />
        <Kpi etiqueta="Vendas do mês" valor={kz(painel?.mes.total ?? 0)} detalhe={`${painel?.mes.transaccoes ?? 0} transacção(ões)`} icone={<TrendingUp className="h-4 w-4" />} tom="sky" />
        <Kpi etiqueta="Ticket médio" valor={kz(painel?.ticket_medio_centavos ?? 0)} detalhe={`Período ${desde} a ${ate}`} icone={<BarChart3 className="h-4 w-4" />} />
        <Kpi etiqueta="Pendentes / espera" valor={String(painel?.pendentes.total ?? 0)} detalhe={`${kz(painel?.pendentes.valor ?? 0)} · ${painel?.pendentes.vendas_em_espera ?? 0} em espera`} icone={<Wallet className="h-4 w-4" />} tom="amber" />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
        <Cartao titulo="Facturação no período" descricao={`${painel?.periodo_resumo.transaccoes ?? 0} venda(s) concluída(s)`}>
          {!painel || painel.serie_diaria.length === 0 ? (
            <div className="flex h-56 items-center justify-center text-sm text-muted">Sem vendas no período seleccionado.</div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={painel.serie_diaria} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line))" vertical={false} />
                  <XAxis dataKey="dia" tick={{ fontSize: 10 }} stroke="rgb(var(--faint))" />
                  <YAxis domain={[0, Math.round(maximoGrafico * 1.15)]} tick={{ fontSize: 10 }} stroke="rgb(var(--faint))" tickFormatter={(valor) => `${Math.round(Number(valor) / 100000)}k`} />
                  <Tooltip formatter={(valor) => kz(Number(valor))} labelFormatter={(dia) => `Dia ${dia}`} />
                  <Bar dataKey="total" name="Total" fill="#14875A" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Cartao>

        <Cartao titulo="Métodos de pagamento" descricao="Valores efectivamente registados no período">
          {!painel || painel.metodos_pagamento.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted">Sem pagamentos registados.</p>
          ) : (
            <ul className="space-y-3">
              {painel.metodos_pagamento.map((metodo) => {
                const maior = Math.max(1, ...painel.metodos_pagamento.map((m) => m.total));
                return (
                  <li key={metodo.metodo}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-content">{ETIQUETAS_METODO[metodo.metodo] ?? metodo.metodo}</span>
                      <span className="text-muted">{kz(metodo.total)} · {metodo.vendas}</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3">
                      <div className="h-full rounded-full bg-gradient-to-r from-emerald-700 to-lime-500" style={{ width: `${(metodo.total / maior) * 100}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-line pt-3 text-center">
            <div>
              <p className="text-[10px] uppercase tracking-wide text-muted">Devoluções</p>
              <p className="font-display text-sm font-semibold text-content">{painel?.devolucoes.total ?? 0}</p>
              <p className="text-[10px] text-faint">{kz(painel?.devolucoes.valor ?? 0)}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wide text-muted">Facturado no período</p>
              <p className="font-display text-sm font-semibold text-content">{kz(painel?.periodo_resumo.total ?? 0)}</p>
              <p className="text-[10px] text-faint">vendas concluídas</p>
            </div>
          </div>
        </Cartao>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Cartao titulo="Produtos mais vendidos" descricao="Quantidades reais no período">
          {!painel || painel.produtos_mais_vendidos.length === 0 ? (
            <Vazio titulo="Sem dados" descricao="Ainda não existem vendas no período." />
          ) : (
            <Tabela cabecalho={(
              <tr><Th>Produto</Th><Th>Qtd</Th><Th className="text-right">Total</Th></tr>
            )}>
              {painel.produtos_mais_vendidos.map((produto) => (
                <tr key={produto.medicamento_id ?? produto.nome}>
                  <Td><span className="text-sm text-content">{produto.nome ?? "—"}</span></Td>
                  <Td>{produto.quantidade}</Td>
                  <Td className="text-right font-medium">{kz(produto.total)}</Td>
                </tr>
              ))}
            </Tabela>
          )}
        </Cartao>
        <Cartao titulo="Operadores com actividade" descricao="Vendas concluídas no período">
          {!painel || painel.operadores.length === 0 ? (
            <Vazio titulo="Sem actividade" descricao="Nenhum operador registou vendas no período." />
          ) : (
            <Tabela cabecalho={(
              <tr><Th>Operador</Th><Th>Vendas</Th><Th className="text-right">Total</Th></tr>
            )}>
              {painel.operadores.map((operador) => (
                <tr key={operador.utilizador_id ?? operador.utilizador_nome}>
                  <Td><span className="text-sm text-content">{operador.utilizador_nome ?? "—"}</span></Td>
                  <Td>{operador.vendas}</Td>
                  <Td className="text-right font-medium">{kz(operador.total)}</Td>
                </tr>
              ))}
            </Tabela>
          )}
        </Cartao>
      </div>

      <Cartao titulo="Histórico de vendas" descricao="Nenhuma venda é eliminada; anulações e devoluções ficam registadas.">
        {carregando ? (
          <Carregando />
        ) : vendas.length === 0 ? (
          <Vazio titulo="Sem vendas registadas" descricao="As vendas concluídas no POS aparecem neste histórico." />
        ) : (
          <Tabela cabecalho={(
            <tr>
              <Th>Documento</Th><Th>Data</Th><Th>Operador</Th><Th>Itens</Th><Th>Estado</Th>
              <Th className="text-right">Total</Th><Th />
            </tr>
          )}>
            {vendas.map((venda) => (
              <tr key={venda.id} className="hover:bg-surface-2/70">
                <Td>
                  <span className="font-mono text-xs font-medium text-content">{venda.numero}</span>
                  {venda.documento_numero && <span className="block text-[10px] text-muted">Fiscal {venda.documento_numero}</span>}
                </Td>
                <Td><span className="text-xs text-muted">{dataHoraAO(venda.criado_em)}</span></Td>
                <Td>{venda.utilizador_nome ?? "—"}</Td>
                <Td><span className="text-xs">{venda.total_itens}</span></Td>
                <Td>
                  <div className="flex flex-wrap gap-1">
                    {venda.estado === "anulada"
                      ? <Selo tom="erro">Anulada</Selo>
                      : venda.origem === "offline"
                        ? <Selo tom="aviso">Offline</Selo>
                        : <Selo tom="sucesso">Concluída</Selo>}
                    {venda.estado_pagamento !== "confirmado" && venda.estado !== "anulada" && <Selo tom="aviso">Pagamento pendente</Selo>}
                    {venda.devolvida_centavos > 0 && <Selo tom="info">Devolvida</Selo>}
                  </div>
                </Td>
                <Td className="text-right font-medium text-content">{kz(venda.total_centavos)}</Td>
                <Td className="text-right">
                  <button type="button" onClick={() => void abrirDetalhe(venda.id)} className="rounded-md p-1.5 text-muted hover:bg-app hover:text-content" aria-label="Ver detalhe">
                    <Eye className="h-4 w-4" />
                  </button>
                </Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      <Modal
        aberto={Boolean(detalhe)}
        titulo={detalhe ? `Venda ${detalhe.numero}` : "Venda"}
        descricao={detalhe ? dataHoraAO(detalhe.criado_em) : undefined}
        onFechar={() => { setDetalhe(null); setAAnular(false); setADevolver(false); setHistorico(null); }}
        largura="max-w-3xl"
      >
        {detalhe && (
          <div className="space-y-4">
            <div className="grid gap-2 text-xs sm:grid-cols-3">
              <div><p className="text-muted">Filial</p><p className="font-medium text-content">{detalhe.filial_nome ?? "—"}</p></div>
              <div><p className="text-muted">Operador</p><p className="font-medium text-content">{detalhe.utilizador_nome ?? "—"}</p></div>
              <div><p className="text-muted">Cliente</p><p className="font-medium text-content">{detalhe.cliente_nome ?? "Consumidor final"}</p></div>
              {detalhe.receita_numero && <div><p className="text-muted">Receita</p><p className="font-medium text-content">{detalhe.receita_numero}</p></div>}
              <div><p className="text-muted">Pagamento</p><p className="font-medium text-content">{detalhe.estado_pagamento === "confirmado" ? "Confirmado" : "Pendente"}</p></div>
              <div><p className="text-muted">Documento fiscal</p><p className="font-medium text-content">{detalhe.documento_numero ?? "Não emitido"}</p></div>
            </div>

            <div className={`recibo-impressao recibo-80 mx-auto rounded-lg border border-line p-4`}>
              <div className="text-center">
                <Marca tamanho={34} className="mx-auto mb-1" />
                <p className="font-display text-sm font-bold uppercase">{sessao?.empresa.nome}</p>
                <p className="text-[11px]">{detalhe.filial_nome ?? "Filial"}</p>
                <p className="font-mono text-[11px]">{detalhe.numero}</p>
                <p className="text-[10px]">{dataHoraAO(detalhe.criado_em)}</p>
                {segundaVia && <p className="mt-1 border border-current py-0.5 text-[10px] font-bold uppercase">2.ª via</p>}
              </div>
              <div className="mt-2 border-y border-dashed border-current py-1 text-[10px]">
                <p>Cliente: {detalhe.cliente_nome ?? "Consumidor final"}{detalhe.cliente_nif ? ` · NIF ${detalhe.cliente_nif}` : ""}</p>
                <p>Operador: {detalhe.utilizador_nome ?? "—"}</p>
              </div>
              <ul className="mt-2 space-y-1 text-[10px]">
                {detalhe.itens.map((item) => (
                  <li key={item.id} className="flex justify-between gap-2">
                    <span>{item.quantidade} × {item.descricao}</span>
                    <span>{kz(item.total_centavos)}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-2 space-y-0.5 border-t border-dashed border-current pt-1 text-[10px]">
                <div className="flex justify-between"><span>Subtotal</span><span>{kz(detalhe.subtotal_centavos)}</span></div>
                {detalhe.desconto_centavos > 0 && <div className="flex justify-between"><span>Desconto</span><span>-{kz(detalhe.desconto_centavos)}</span></div>}
                <div className="flex justify-between text-xs font-bold"><span>Total</span><span>{kz(detalhe.total_centavos)}</span></div>
                {detalhe.pagamentos.map((pagamento) => (
                  <div key={pagamento.id} className="flex justify-between">
                    <span>{ETIQUETAS_METODO[pagamento.metodo] ?? pagamento.metodo}{pagamento.referencia ? ` · ${pagamento.referencia}` : ""}{pagamento.estado !== "confirmado" ? " (pendente)" : ""}</span>
                    <span>{kz(pagamento.valor_centavos)}</span>
                  </div>
                ))}
              </div>
              <p className="mt-2 border-t border-dashed border-current pt-1 text-center text-[9px]">
                {detalhe.documento_numero
                  ? `Documento fiscal ${detalhe.documento_numero} (${detalhe.documento_estado ?? "emitido"}). Validação AGT apenas com confirmação oficial.`
                  : "Comprovativo interno. Não substitui documento fiscal nem confirma validação da AGT."}
              </p>
            </div>

            {detalhe.estado === "anulada" && (
              <Alerta tom="aviso">Venda anulada. Motivo: {detalhe.motivo_anulacao ?? "não indicado"}.</Alerta>
            )}

            <div className="sem-impressao grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-line p-3">
                <p className="text-xs font-semibold text-content">Pagamentos</p>
                <ul className="mt-1 space-y-1.5">
                  {detalhe.pagamentos.map((pagamento) => (
                    <li key={pagamento.id} className="text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span>{ETIQUETAS_METODO[pagamento.metodo] ?? pagamento.metodo} · {kz(pagamento.valor_centavos)}</span>
                        <Selo tom={pagamento.estado === "confirmado" ? "sucesso" : "aviso"}>{pagamento.estado}</Selo>
                      </div>
                      {pagamento.referencia && <p className="text-[10px] text-faint">Ref. {pagamento.referencia}</p>}
                      {pagamento.estado !== "confirmado" && pagamento.metodo !== "dinheiro" && temPermissao("pos:confirmar_pagamento") && (
                        <button
                          type="button"
                          onClick={() => void confirmarPagamento(pagamento)}
                          disabled={confirmaPagamento === pagamento.id}
                          className="mt-1 rounded bg-amber-700 px-2 py-0.5 text-[10px] font-semibold text-white disabled:opacity-50"
                        >
                          {confirmaPagamento === pagamento.id ? "A confirmar…" : "Confirmar recebimento"}
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border border-line p-3">
                <p className="text-xs font-semibold text-content">Devoluções</p>
                {detalhe.devolucoes.length === 0 ? (
                  <p className="mt-1 text-[11px] text-muted">Sem devoluções registadas.</p>
                ) : (
                  <ul className="mt-1 space-y-1 text-[11px]">
                    {detalhe.devolucoes.map((d) => (
                      <li key={d.id}>
                        <span className="font-mono">{d.numero}</span> · {kz(d.total_centavos)} · {d.tipo}
                        <span className="block text-[10px] text-faint">{d.motivo}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {aDevolver ? (
              <div className="sem-impressao space-y-3 rounded-lg border border-amber-200 bg-amber-50/40 p-3">
                <p className="text-xs font-semibold text-amber-900">Devolução total ou parcial</p>
                <div className="space-y-2">
                  {detalhe.itens.map((item) => {
                    const disponivel = item.quantidade - (item.quantidade_devolvida ?? 0);
                    return (
                      <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="min-w-0 flex-1 truncate">{item.descricao} <span className="text-faint">(devolvido {item.quantidade_devolvida ?? 0}/{item.quantidade})</span></span>
                        <input
                          type="number" min={0} max={disponivel} step={1}
                          value={devolucao.itens[item.id] ?? ""}
                          onChange={(evento) => setDevolucao((actual) => ({ ...actual, itens: { ...actual.itens, [item.id]: evento.target.value } }))}
                          className="w-20 rounded-md border border-line bg-white px-2 py-1 text-right text-[11px]"
                          aria-label={`Quantidade a devolver de ${item.descricao}`}
                        />
                      </div>
                    );
                  })}
                </div>
                <AreaTexto etiqueta="Motivo (obrigatório)" value={devolucao.motivo} onChange={(evento) => setDevolucao((actual) => ({ ...actual, motivo: evento.target.value }))} placeholder="Ex.: embalagem fechada devolvida pelo cliente" />
                <AreaTexto etiqueta="Documento de suporte (opcional)" value={devolucao.documento} onChange={(evento) => setDevolucao((actual) => ({ ...actual, documento: evento.target.value }))} placeholder="N.º do documento ou comprovativo" />
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-content">Valor estimado: {kz(totalDevolver)}</span>
                  <div className="flex gap-2">
                    <Botao variante="secundario" onClick={() => setADevolver(false)}>Cancelar</Botao>
                    <Botao carregando={aProcessar} onClick={() => void devolver()} icone={<RotateCcw className="h-4 w-4" />}>Registar devolução</Botao>
                  </div>
                </div>
              </div>
            ) : (
              detalhe.estado === "concluida" && temPermissao("pos:devolver") && detalhe.itens.some((i) => i.quantidade - (i.quantidade_devolvida ?? 0) > 0) && (
                <div className="sem-impressao flex flex-wrap justify-end gap-2">
                  <Botao variante="secundario" onClick={() => setADevolver(true)} icone={<RotateCcw className="h-4 w-4" />}>Devolução</Botao>
                </div>
              )
            )}

            {aAnular ? (
              <div className="sem-impressao space-y-3 rounded-md border border-alert-100 bg-alert-50/40 p-3">
                <AreaTexto etiqueta="Motivo da anulação (obrigatório)" value={motivo} onChange={(evento) => setMotivo(evento.target.value)} placeholder="Ex.: venda registada em duplicado no balcão 2" />
                <AreaTexto etiqueta="Documento de suporte (opcional)" value={documentoAnulacao} onChange={(evento) => setDocumentoAnulacao(evento.target.value)} placeholder="N.º do documento ou referência interna" />
                <div className="flex justify-end gap-2">
                  <Botao variante="secundario" onClick={() => setAAnular(false)}>Cancelar</Botao>
                  <Botao variante="perigo" carregando={aProcessar} onClick={() => void anular()}>Confirmar anulação</Botao>
                </div>
              </div>
            ) : (
              detalhe.estado === "concluida" && temPermissao("vendas:anular") && !detalhe.documento_fiscal_id && (
                <div className="sem-impressao flex justify-end">
                  <Botao variante="perigo" icone={<XCircle className="h-4 w-4" />} onClick={() => setAAnular(true)}>Anular venda</Botao>
                </div>
              )
            )}

            {detalhe.documento_fiscal_id && detalhe.estado === "concluida" && (
              <Alerta tom="info">
                Documento fiscal emitido. Correções fazem-se por nota de crédito no módulo de Facturação; a venda não é apagada.
              </Alerta>
            )}

            {detalhe.eventos.length > 0 && (
              <div className="sem-impressao">
                <p className="text-xs font-semibold text-content">Rastreabilidade</p>
                <ul className="mt-1 space-y-1 text-[10px] text-muted">
                  {detalhe.eventos.map((evento) => (
                    <li key={evento.id}>{dataHoraAO(evento.criado_em)} · {evento.acao}{evento.utilizador_nome ? ` · ${evento.utilizador_nome}` : ""}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="sem-impressao flex flex-wrap justify-end gap-2">
              {detalhe.cliente_id && (
                <Botao variante="secundario" onClick={() => void abrirHistorico()} icone={<UserRound className="h-4 w-4" />}>Histórico do cliente</Botao>
              )}
              <Botao variante="secundario" onClick={() => imprimir(true)} icone={<Printer className="h-4 w-4" />}>2.ª via</Botao>
              <Botao variante="secundario" onClick={() => imprimir(false)} icone={<FileText className="h-4 w-4" />}>Imprimir</Botao>
            </div>

            <p className="sem-impressao text-[11px] text-faint">
              Anulações repõem stock e ficam em auditoria. Devoluções repõem o lote original apenas após validação; lotes expirados ficam bloqueados. Nenhum registo é eliminado.
            </p>
          </div>
        )}
      </Modal>

      <Modal
        aberto={Boolean(historico)}
        titulo={historico ? `Histórico de ${historico.cliente.nome}` : "Histórico do cliente"}
        descricao={historico ? `NIF ${historico.cliente.nif ?? "—"} · ${historico.cliente.telefone ?? "sem contacto"}` : undefined}
        onFechar={() => setHistorico(null)}
        largura="max-w-2xl"
      >
        {historico && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 text-center">
              <div className="rounded-lg bg-surface-2 p-2">
                <p className="text-[10px] uppercase tracking-wide text-muted">Total de compras</p>
                <p className="font-display text-sm font-semibold text-content">{kz(historico.total_compras_centavos)}</p>
              </div>
              <div className="rounded-lg bg-surface-2 p-2">
                <p className="text-[10px] uppercase tracking-wide text-muted">Saldo pendente</p>
                <p className="font-display text-sm font-semibold text-content">{kz(historico.saldo_pendente_centavos)}</p>
              </div>
            </div>
            {historico.vendas.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted">Sem compras registadas.</p>
            ) : (
              <ul className="max-h-64 space-y-1.5 overflow-y-auto">
                {historico.vendas.map((venda) => (
                  <li key={venda.id} className="flex items-center justify-between rounded-md border border-line px-2 py-1.5 text-[11px]">
                    <span className="font-mono">{venda.numero}{venda.documento_numero ? ` · ${venda.documento_numero}` : ""}</span>
                    <span className="text-muted">{dataHoraAO(venda.criado_em)}</span>
                    <span className="font-semibold">{kz(venda.total_centavos)}</span>
                  </li>
                ))}
              </ul>
            )}
            {historico.documentos.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-content">Documentos emitidos</p>
                <ul className="mt-1 space-y-1 text-[11px] text-muted">
                  {historico.documentos.map((documento) => (
                    <li key={documento.id}>{documento.tipo} {documento.numero} · {kz(documento.total_centavos)} · {documento.estado}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Modal>
    </Pagina>
  );
}
