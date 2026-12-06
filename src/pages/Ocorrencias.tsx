import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, FileWarning, Plus, Printer, RefreshCw, RotateCcw, Search, ShieldCheck, Wrench } from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dataAO, dataHoraAO, kz } from "../lib/format";
import { useAvisos } from "../lib/toasts";
import {
  Alerta, Botao, Campo, Carregando, Cartao, Kpi, Modal, Pagina, Seletor, Selo, Tabela, Td, Th, Vazio,
} from "../components/ui";

type Tipo = "correcao" | "troca" | "devolucao";
type Estado = "pendente" | "executada" | "rejeitada";

interface Ocorrencia {
  id: string;
  numero: string;
  tipo: Tipo;
  estado: Estado;
  motivo: string;
  descricao: string | null;
  venda_id: string;
  venda_numero: string | null;
  venda_total_centavos: number;
  cliente_nome: string | null;
  filial_nome: string | null;
  total_devolvido_centavos: number;
  total_novo_centavos: number;
  diferenca_centavos: number;
  pagamento_centavos: number;
  reembolso_centavos: number;
  reembolso_estado: "nao_aplicavel" | "pendente" | "confirmado";
  devolucao_numero: string | null;
  venda_nova_numero: string | null;
  solicitado_nome: string | null;
  decidido_nome: string | null;
  decidido_em: string | null;
  observacoes: string | null;
  criado_em: string;
  total_itens: number;
  itens?: ItemOcorrencia[];
}

interface ItemOcorrencia {
  id: string;
  papel: "devolvido" | "novo";
  medicamento_nome: string;
  dosagem: string | null;
  numero_lote: string | null;
  data_validade: string | null;
  quantidade: number;
  preco_unitario_centavos: number;
  total_centavos: number;
}

interface Resumo {
  total: number;
  pendentes: number;
  executadas: number;
  rejeitadas: number;
  devolvido_centavos: number;
  reembolsos_centavos: number;
  pagamentos_centavos: number;
}

interface VendaResumo {
  id: string;
  numero: string;
  total_centavos: number;
  estado: string;
  criado_em: string;
  cliente_nome: string | null;
  utilizador_nome: string | null;
}

interface ItemVenda {
  id: string;
  descricao: string;
  medicamento_id: string;
  quantidade: number;
  quantidade_devolvida: number | null;
  preco_unitario_centavos: number;
  total_centavos: number;
  lote_id: string | null;
}

interface VendaDetalhe extends VendaResumo {
  itens: ItemVenda[];
  filial_nome: string | null;
}

interface Produto {
  id: string;
  nome: string;
  dosagem: string | null;
  preco_venda_centavos: number;
  stock_valido: number;
}

const ETIQUETAS_TIPO: Record<Tipo, string> = {
  correcao: "Correcção", troca: "Troca", devolucao: "Devolução",
};

const ETIQUETAS_ESTADO: Record<Estado, string> = {
  pendente: "Pendente", executada: "Executada", rejeitada: "Rejeitada",
};

const TOM_ESTADO = { pendente: "aviso", executada: "sucesso", rejeitada: "erro" } as const;

const hojeISO = () => new Date().toISOString().slice(0, 10);
const inicioMes = () => `${hojeISO().slice(0, 7)}-01`;

export default function Ocorrencias() {
  const { temPermissao, sessao } = useAuth();
  const avisos = useAvisos();
  const [lista, setLista] = useState<Ocorrencia[]>([]);
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [filtros, setFiltros] = useState({ q: "", tipo: "", estado: "", desde: inicioMes(), ate: hojeISO() });

  const [criacaoAberta, setCriacaoAberta] = useState(false);
  const [tipo, setTipo] = useState<Tipo>("devolucao");
  const [pesquisaVenda, setPesquisaVenda] = useState("");
  const [vendas, setVendas] = useState<VendaResumo[]>([]);
  const [venda, setVenda] = useState<VendaDetalhe | null>(null);
  const [quantidades, setQuantidades] = useState<Record<string, number>>({});
  const [pesquisaProduto, setPesquisaProduto] = useState("");
  const [catalogo, setCatalogo] = useState<Produto[]>([]);
  const [novos, setNovos] = useState<Produto[]>([]);
  const [motivo, setMotivo] = useState("");
  const [descricao, setDescricao] = useState("");
  const [metodo, setMetodo] = useState("dinheiro");
  const [aSubmeter, setASubmeter] = useState(false);
  const [erroFormulario, setErroFormulario] = useState<string | null>(null);

  const [detalhe, setDetalhe] = useState<Ocorrencia | null>(null);
  const [aDecidir, setADecidir] = useState(false);

  const podeCriar = temPermissao("vendas:ocorrencias:criar");
  const podeAprovar = temPermissao("vendas:ocorrencias:aprovar");

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const query = new URLSearchParams();
      if (filtros.q.trim()) query.set("q", filtros.q.trim());
      if (filtros.tipo) query.set("tipo", filtros.tipo);
      if (filtros.estado) query.set("estado", filtros.estado);
      if (filtros.desde) query.set("desde", filtros.desde);
      if (filtros.ate) query.set("ate", filtros.ate);
      const [respostaLista, respostaResumo] = await Promise.all([
        pedir<{ dados: Ocorrencia[] }>(`/vendas/ocorrencias?${query.toString()}`),
        pedir<{ dados: Resumo }>(`/vendas/ocorrencias/resumo?desde=${filtros.desde}&ate=${filtros.ate}`),
      ]);
      setLista(respostaLista.dados);
      setResumo(respostaResumo.dados);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar as ocorrências.");
      setLista([]);
    } finally {
      setCarregando(false);
    }
  }, [filtros]);

  useEffect(() => { void carregar(); }, [carregar, sessao?.filial_id]);

  const abrirCriacao = (opcao: Tipo) => {
    setTipo(opcao);
    setPesquisaVenda("");
    setVendas([]);
    setVenda(null);
    setQuantidades({});
    setNovos([]);
    setCatalogo([]);
    setPesquisaProduto("");
    setMotivo("");
    setDescricao("");
    setMetodo("dinheiro");
    setErroFormulario(null);
    setCriacaoAberta(true);
  };

  const procurarVenda = async () => {
    setErroFormulario(null);
    try {
      const resposta = await pedir<{ dados: VendaResumo[] }>(
        `/vendas?q=${encodeURIComponent(pesquisaVenda.trim())}&limite=20`,
      );
      setVendas(resposta.dados.filter((linha) => linha.estado !== "anulada"));
    } catch (falha) {
      setErroFormulario(falha instanceof ErroApi ? falha.message : "Não foi possível pesquisar vendas.");
    }
  };

  const escolherVenda = async (id: string) => {
    setErroFormulario(null);
    try {
      const resposta = await pedir<{ dados: VendaDetalhe }>(`/vendas/${id}/ocorrencias`);
      setVenda(resposta.dados);
      setQuantidades({});
    } catch (falha) {
      setErroFormulario(falha instanceof ErroApi ? falha.message : "Não foi possível abrir a venda.");
    }
  };

  const procurarProduto = async (termo: string) => {
    setPesquisaProduto(termo);
    if (termo.trim().length < 2) { setCatalogo([]); return; }
    try {
      const resposta = await pedir<{ dados: Produto[] }>(`/pos/catalogo?q=${encodeURIComponent(termo.trim())}`);
      setCatalogo(resposta.dados);
    } catch {
      setCatalogo([]);
    }
  };

  const totalDevolvido = useMemo(() => {
    if (!venda) return 0;
    return venda.itens.reduce((soma, item) => {
      const quantidade = quantidades[item.id] ?? 0;
      const precoUnitario = Number(item.total_centavos) / Math.max(1, Number(item.quantidade));
      return soma + Math.round(precoUnitario * quantidade);
    }, 0);
  }, [venda, quantidades]);

  const totalNovo = useMemo(
    () => novos.reduce((soma, produto) => soma + produto.preco_venda_centavos, 0),
    [novos],
  );
  const diferenca = totalNovo - totalDevolvido;
  const itensSelecionados = Object.values(quantidades).filter((qtd) => qtd > 0).length;

  const submeter = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (!venda) { setErroFormulario("Selecione primeiro a venda a tratar."); return; }
    const itens = Object.entries(quantidades)
      .filter(([, qtd]) => qtd > 0)
      .map(([itemVendaId, quantidade]) => ({ itemVendaId, quantidade }));
    if (itens.length === 0) { setErroFormulario("Indique pelo menos um artigo da venda."); return; }
    if (tipo === "troca" && novos.length === 0) {
      setErroFormulario("Uma troca tem de incluir o produto novo.");
      return;
    }
    if (motivo.trim().length < 5) { setErroFormulario("Descreva o motivo (mínimo 5 caracteres)."); return; }
    setASubmeter(true);
    setErroFormulario(null);
    try {
      await pedir("/vendas/ocorrencias", {
        metodo: "POST",
        corpo: {
          vendaId: venda.id,
          tipo,
          motivo: motivo.trim(),
          descricao: descricao.trim() || null,
          itens,
          novosItens: novos.map((produto) => ({ medicamentoId: produto.id, quantidade: 1 })),
          metodo: diferenca > 0 ? metodo : null,
        },
      });
      avisos.sucesso("Ocorrência registada. Fica pendente até aprovação.");
      setCriacaoAberta(false);
      await carregar();
    } catch (falha) {
      setErroFormulario(falha instanceof ErroApi ? falha.message : "Não foi possível registar a ocorrência.");
    } finally {
      setASubmeter(false);
    }
  };

  const abrirDetalhe = async (id: string) => {
    try {
      const resposta = await pedir<{ dados: Ocorrencia }>(`/vendas/ocorrencias/${id}`);
      setDetalhe(resposta.dados);
    } catch (falha) {
      avisos.erro(falha instanceof ErroApi ? falha.message : "Não foi possível abrir a ocorrência.");
    }
  };

  const decidir = async (acao: "aprovar" | "rejeitar" | "reembolso") => {
    if (!detalhe) return;
    if (acao === "rejeitar") {
      const justificacao = window.prompt("Motivo da rejeição (mínimo 5 caracteres):");
      if (!justificacao) return;
      if (justificacao.trim().length < 5) { avisos.erro("Justificação demasiado curta."); return; }
      setADecidir(true);
      try {
        await pedir(`/vendas/ocorrencias/${detalhe.id}/rejeitar`, { metodo: "POST", corpo: { motivo: justificacao.trim() } });
        avisos.sucesso("Ocorrência rejeitada.");
        setDetalhe(null);
        await carregar();
      } catch (falha) {
        avisos.erro(falha instanceof ErroApi ? falha.message : "Não foi possível rejeitar.");
      } finally {
        setADecidir(false);
      }
      return;
    }
    setADecidir(true);
    try {
      await pedir(`/vendas/ocorrencias/${detalhe.id}/${acao}`, { metodo: "POST", corpo: {} });
      avisos.sucesso(
        acao === "aprovar"
          ? "Ocorrência aprovada e executada: stock e vendas actualizados."
          : "Reembolso confirmado.",
      );
      setDetalhe(null);
      await carregar();
    } catch (falha) {
      avisos.erro(falha instanceof ErroApi ? falha.message : "Não foi possível concluir a operação.");
    } finally {
      setADecidir(false);
    }
  };

  return (
    <Pagina
      titulo="Gestão de Ocorrências de Vendas"
      descricao="Correcções, trocas e devoluções com pedido, aprovação e avaliação farmacêutica. A venda original nunca é apagada."
      accoes={(
        <div className="flex flex-wrap gap-2">
          {podeCriar && (
            <>
              <Botao variante="secundario" icone={<Wrench className="h-4 w-4" />} onClick={() => abrirCriacao("correcao")}>
                Corrigir venda
              </Botao>
              <Botao variante="secundario" icone={<ArrowLeftRight className="h-4 w-4" />} onClick={() => abrirCriacao("troca")}>
                Nova troca
              </Botao>
              <Botao icone={<RotateCcw className="h-4 w-4" />} onClick={() => abrirCriacao("devolucao")}>
                Nova devolução
              </Botao>
            </>
          )}
        </div>
      )}
    >
      {erro && <Alerta>{erro}</Alerta>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi etiqueta="Pendentes" valor={String(resumo?.pendentes ?? 0)} detalhe="À espera de aprovação" tom="amber" icone={<FileWarning className="h-4 w-4" />} />
        <Kpi etiqueta="Executadas" valor={String(resumo?.executadas ?? 0)} detalhe="No período selecionado" tom="mint" icone={<ShieldCheck className="h-4 w-4" />} />
        <Kpi etiqueta="Valor devolvido" valor={kz(resumo?.devolvido_centavos ?? 0)} detalhe={`${resumo?.rejeitadas ?? 0} rejeitadas`} tom="navy" />
        <Kpi etiqueta="Reembolsos" valor={kz(resumo?.reembolsos_centavos ?? 0)} detalhe={`${kz(resumo?.pagamentos_centavos ?? 0)} recebidos em trocas`} tom="sky" />
      </div>

      <Cartao titulo="Histórico de ocorrências" descricao="Pesquise por número da venda, cliente, produto ou funcionário">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(evento) => { evento.preventDefault(); void carregar(); }}
        >
          <div className="min-w-[220px] flex-1">
            <Campo etiqueta="Pesquisar" value={filtros.q} placeholder="Venda, cliente, produto, funcionário"
              onChange={(evento) => setFiltros({ ...filtros, q: evento.target.value })} />
          </div>
          <div className="w-36">
            <Seletor etiqueta="Tipo" value={filtros.tipo} vazio="Todos"
              opcoes={[
                { valor: "correcao", etiqueta: "Correcção" },
                { valor: "troca", etiqueta: "Troca" },
                { valor: "devolucao", etiqueta: "Devolução" },
              ]}
              onChange={(evento) => setFiltros({ ...filtros, tipo: evento.target.value })} />
          </div>
          <div className="w-36">
            <Seletor etiqueta="Estado" value={filtros.estado} vazio="Todos"
              opcoes={[
                { valor: "pendente", etiqueta: "Pendente" },
                { valor: "executada", etiqueta: "Executada" },
                { valor: "rejeitada", etiqueta: "Rejeitada" },
              ]}
              onChange={(evento) => setFiltros({ ...filtros, estado: evento.target.value })} />
          </div>
          <div className="w-36">
            <Campo etiqueta="Desde" type="date" value={filtros.desde}
              onChange={(evento) => setFiltros({ ...filtros, desde: evento.target.value })} />
          </div>
          <div className="w-36">
            <Campo etiqueta="Até" type="date" value={filtros.ate}
              onChange={(evento) => setFiltros({ ...filtros, ate: evento.target.value })} />
          </div>
          <Botao type="submit" variante="secundario" icone={<RefreshCw className="h-4 w-4" />}>Actualizar</Botao>
        </form>
      </Cartao>

      {carregando ? (
        <Carregando />
      ) : lista.length === 0 ? (
        <Vazio
          titulo="Sem ocorrências no período"
          descricao="Não existem correcções, trocas ou devoluções registadas para estes filtros."
          icone={<FileWarning className="h-5 w-5" />}
        />
      ) : (
        <Cartao>
          <Tabela
            cabecalho={(
              <tr>
                <Th>Número</Th>
                <Th>Data</Th>
                <Th>Tipo</Th>
                <Th>Venda</Th>
                <Th className="text-right">Devolvido</Th>
                <Th className="text-right">Diferença</Th>
                <Th>Estado</Th>
                <Th>Solicitado</Th>
                <Th />
              </tr>
            )}
          >
            {lista.map((linha) => (
              <tr key={linha.id}>
                <Td className="font-mono text-xs">{linha.numero}</Td>
                <Td className="text-xs">{dataAO(linha.criado_em)}</Td>
                <Td className="text-xs">{ETIQUETAS_TIPO[linha.tipo]}</Td>
                <Td className="font-mono text-xs">{linha.venda_numero ?? "—"}</Td>
                <Td className="text-right font-mono text-xs">{kz(linha.total_devolvido_centavos)}</Td>
                <Td className={`text-right font-mono text-xs ${linha.diferenca_centavos > 0 ? "text-amberx-600" : ""}`}>
                  {linha.tipo === "devolucao" || linha.diferenca_centavos === 0
                    ? "—"
                    : `${linha.diferenca_centavos > 0 ? "+" : "−"} ${kz(Math.abs(linha.diferenca_centavos))}`}
                </Td>
                <Td><Selo tom={TOM_ESTADO[linha.estado]}>{ETIQUETAS_ESTADO[linha.estado]}</Selo></Td>
                <Td className="text-xs">{linha.solicitado_nome ?? "—"}</Td>
                <Td>
                  <Botao variante="fantasma" onClick={() => void abrirDetalhe(linha.id)}>Ver</Botao>
                </Td>
              </tr>
            ))}
          </Tabela>
        </Cartao>
      )}

      <Modal
        aberto={criacaoAberta}
        titulo={`Nova ${ETIQUETAS_TIPO[tipo].toLowerCase()}`}
        descricao="Localize a venda original. Nada é alterado até à aprovação."
        onFechar={() => setCriacaoAberta(false)}
        largura="max-w-3xl"
      >
        <form className="space-y-4" onSubmit={submeter}>
          <div className="flex flex-wrap gap-1 rounded-md bg-surface-3 p-1 text-xs font-medium">
            {(["correcao", "troca", "devolucao"] as Tipo[]).map((opcao) => (
              <button
                key={opcao}
                type="button"
                onClick={() => { setTipo(opcao); setNovos([]); }}
                className={`rounded px-3 py-1.5 transition ${tipo === opcao ? "bg-surface text-content shadow-sm" : "text-muted"}`}
              >
                {ETIQUETAS_TIPO[opcao]}
              </button>
            ))}
          </div>

          {!venda ? (
            <div className="space-y-3">
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <Campo
                    etiqueta="Número da venda ou cliente"
                    value={pesquisaVenda}
                    placeholder="Ex.: VND-AB12-2026-00042"
                    onChange={(evento) => setPesquisaVenda(evento.target.value)}
                  />
                </div>
                <Botao type="button" variante="secundario" icone={<Search className="h-4 w-4" />} onClick={() => void procurarVenda()}>
                  Procurar
                </Botao>
              </div>
              {vendas.length > 0 && (
                <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-line p-1">
                  {vendas.map((linha) => (
                    <button
                      key={linha.id}
                      type="button"
                      onClick={() => void escolherVenda(linha.id)}
                      className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm transition hover:bg-surface-2"
                    >
                      <span className="font-mono text-xs">{linha.numero}</span>
                      <span className="truncate text-xs text-muted">{linha.cliente_nome ?? "Consumidor final"}</span>
                      <span className="font-mono text-xs">{kz(linha.total_centavos)}</span>
                      <span className="text-xs text-faint">{dataAO(linha.criado_em)}</span>
                    </button>
                  ))}
                </div>
              )}
              {vendas.length === 0 && pesquisaVenda.trim().length > 0 && (
                <p className="text-xs text-faint">Sem vendas encontradas. Confirme o número.</p>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-lg border border-line bg-surface-2/60 px-3 py-2 text-xs">
                <p className="font-medium text-content">{venda.numero} · {kz(venda.total_centavos)}</p>
                <p className="text-faint">
                  {dataHoraAO(venda.criado_em)} · {venda.cliente_nome ?? "Consumidor final"} · {venda.utilizador_nome ?? "—"}
                </p>
                <button type="button" className="mt-1 text-[11px] font-medium text-mint-600" onClick={() => setVenda(null)}>
                  Escolher outra venda
                </button>
              </div>

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Artigos a devolver ou corrigir</p>
                <div className="space-y-2">
                  {venda.itens.map((item) => {
                    const disponivel = Number(item.quantidade) - Number(item.quantidade_devolvida ?? 0);
                    return (
                      <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line px-3 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm text-content">{item.descricao}</p>
                          <p className="text-[11px] text-faint">
                            {kz(item.preco_unitario_centavos)} · disponível para devolução: {disponivel}
                          </p>
                        </div>
                        <input
                          type="number"
                          min={0}
                          max={disponivel}
                          value={quantidades[item.id] ?? 0}
                          disabled={disponivel === 0}
                          onChange={(evento) => {
                            const valor = Math.max(0, Math.min(disponivel, Number(evento.target.value) || 0));
                            setQuantidades({ ...quantidades, [item.id]: valor });
                          }}
                          className="h-9 w-20 rounded-md border border-line bg-surface px-2 text-right text-sm"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {tipo !== "devolucao" && (
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Produtos novos</p>
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <Campo
                        etiqueta="Pesquisar produto"
                        value={pesquisaProduto}
                        placeholder="Nome, DCI ou código de barras"
                        onChange={(evento) => void procurarProduto(evento.target.value)}
                      />
                    </div>
                  </div>
                  {catalogo.length > 0 && (
                    <div className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-lg border border-line p-1">
                      {catalogo.map((produto) => (
                        <button
                          key={produto.id}
                          type="button"
                          onClick={() => {
                            setNovos([...novos, produto]);
                            setCatalogo([]);
                            setPesquisaProduto("");
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm transition hover:bg-surface-2"
                        >
                          <span className="truncate">{produto.nome}{produto.dosagem ? ` ${produto.dosagem}` : ""}</span>
                          <span className="shrink-0 font-mono text-xs">{kz(produto.preco_venda_centavos)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {novos.length > 0 && (
                    <ul className="mt-2 space-y-1">
                      {novos.map((produto, indice) => (
                        <li key={`${produto.id}-${indice}`} className="flex items-center justify-between gap-2 rounded-md bg-surface-2 px-3 py-1.5 text-sm">
                          <span className="truncate">{produto.nome}</span>
                          <span className="font-mono text-xs">{kz(produto.preco_venda_centavos)}</span>
                          <button
                            type="button"
                            className="text-[11px] font-medium text-alert-600"
                            onClick={() => setNovos(novos.filter((_, posicao) => posicao !== indice))}
                          >
                            Remover
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <Campo etiqueta="Motivo" value={motivo} required placeholder="Ex.: produto errado"
                  onChange={(evento) => setMotivo(evento.target.value)} />
                <Campo etiqueta="Descrição do erro" value={descricao}
                  onChange={(evento) => setDescricao(evento.target.value)} />
              </div>

              {diferenca > 0 && (
                <div className="w-56">
                  <Seletor etiqueta="Meio de pagamento da diferença" value={metodo}
                    opcoes={[
                      { valor: "dinheiro", etiqueta: "Dinheiro" },
                      { valor: "multicaixa", etiqueta: "Multicaixa" },
                      { valor: "transferencia", etiqueta: "Transferência" },
                      { valor: "cartao", etiqueta: "Cartão" },
                    ]}
                    onChange={(evento) => setMetodo(evento.target.value)} />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm">
                <span className="text-xs text-muted">{itensSelecionados} artigo(s) · devolvido {kz(totalDevolvido)} · novo {kz(totalNovo)}</span>
                <span className={`font-mono text-sm font-semibold ${diferenca > 0 ? "text-amberx-600" : diferenca < 0 ? "text-mint-600" : "text-content"}`}>
                  {diferenca === 0 ? "Sem diferença" : diferenca > 0 ? `A pagar ${kz(diferenca)}` : `A reembolsar ${kz(-diferenca)}`}
                </span>
              </div>
            </div>
          )}

          {erroFormulario && <Alerta>{erroFormulario}</Alerta>}

          <div className="flex justify-end gap-2">
            <Botao type="button" variante="secundario" onClick={() => setCriacaoAberta(false)}>Cancelar</Botao>
            <Botao type="submit" disabled={!venda || aSubmeter} icone={<Plus className="h-4 w-4" />}>
              {aSubmeter ? "A registar…" : "Registar pedido"}
            </Botao>
          </div>
        </form>
      </Modal>

      <Modal
        aberto={Boolean(detalhe)}
        titulo={detalhe ? `Ocorrência ${detalhe.numero}` : "Ocorrência"}
        descricao={detalhe ? `${ETIQUETAS_TIPO[detalhe.tipo]} · ${dataHoraAO(detalhe.criado_em)}` : undefined}
        onFechar={() => setDetalhe(null)}
        largura="max-w-2xl"
      >
        {detalhe && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Selo tom={TOM_ESTADO[detalhe.estado]}>{ETIQUETAS_ESTADO[detalhe.estado]}</Selo>
              <span className="text-muted">Venda {detalhe.venda_numero} · {kz(detalhe.venda_total_centavos)}</span>
              <span className="text-muted">· solicitado por {detalhe.solicitado_nome ?? "—"}</span>
              {detalhe.decidido_nome && <span className="text-muted">· decidido por {detalhe.decidido_nome}</span>}
            </div>

            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Motivo</p>
              <p className="text-sm text-content">{detalhe.motivo}</p>
              {detalhe.descricao && <p className="mt-1 text-xs text-faint">{detalhe.descricao}</p>}
              {detalhe.observacoes && <p className="mt-1 text-xs text-faint">{detalhe.observacoes}</p>}
            </div>

            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">Artigos</p>
              <Tabela
                cabecalho={(
                  <tr>
                    <Th>Artigo</Th>
                    <Th>Papel</Th>
                    <Th className="text-right">Qtd.</Th>
                    <Th className="text-right">Valor</Th>
                  </tr>
                )}
              >
                {(detalhe.itens ?? []).map((item) => (
                  <tr key={item.id}>
                    <Td className="text-xs">
                      {item.medicamento_nome}
                      {item.numero_lote && <span className="ml-1 text-faint">lote {item.numero_lote}</span>}
                    </Td>
                    <Td className="text-xs">{item.papel === "novo" ? "Novo" : "Devolvido"}</Td>
                    <Td className="text-right font-mono text-xs">{item.quantidade}</Td>
                    <Td className="text-right font-mono text-xs">{kz(item.total_centavos)}</Td>
                  </tr>
                ))}
              </Tabela>
            </div>

            <div className="grid gap-2 text-sm sm:grid-cols-2">
              <div className="flex justify-between border-b border-line/60 py-1">
                <span className="text-muted">Devolvido</span><span className="font-mono">{kz(detalhe.total_devolvido_centavos)}</span>
              </div>
              <div className="flex justify-between border-b border-line/60 py-1">
                <span className="text-muted">Produtos novos</span><span className="font-mono">{kz(detalhe.total_novo_centavos)}</span>
              </div>
              <div className="flex justify-between border-b border-line/60 py-1">
                <span className="text-muted">
                  {detalhe.diferenca_centavos > 0
                    ? "Diferença a pagar"
                    : detalhe.diferenca_centavos < 0 ? "Diferença a reembolsar" : "Diferença"}
                </span>
                <span className="font-mono">{kz(Math.abs(detalhe.diferenca_centavos))}</span>
              </div>
              <div className="flex justify-between border-b border-line/60 py-1">
                <span className="text-muted">Reembolso</span>
                <span className="font-mono">
                  {kz(detalhe.reembolso_centavos)}
                  {detalhe.reembolso_centavos > 0 && (
                    <span className={`ml-2 text-[11px] ${detalhe.reembolso_estado === "confirmado" ? "text-mint-600" : "text-amberx-600"}`}>
                      {detalhe.reembolso_estado === "confirmado" ? "confirmado" : "pendente"}
                    </span>
                  )}
                </span>
              </div>
            </div>

            {detalhe.devolucao_numero && (
              <p className="text-xs text-faint">
                Devolução {detalhe.devolucao_numero} registada; os produtos ficaram em avaliação farmacêutica
                (não voltam automaticamente ao stock vendável).
              </p>
            )}
            {detalhe.venda_nova_numero && (
              <p className="text-xs text-faint">Venda substituta {detalhe.venda_nova_numero} criada com os produtos novos.</p>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <Botao variante="fantasma" icone={<Printer className="h-4 w-4" />} onClick={() => window.print()}>
                Comprovativo
              </Botao>
              {detalhe.reembolso_centavos > 0 && detalhe.reembolso_estado === "pendente" && podeAprovar && (
                <Botao variante="secundario" disabled={aDecidir} onClick={() => void decidir("reembolso")}>
                  Confirmar reembolso
                </Botao>
              )}
              {detalhe.estado === "pendente" && podeAprovar && (
                <>
                  <Botao variante="secundario" disabled={aDecidir} onClick={() => void decidir("rejeitar")}>
                    Rejeitar
                  </Botao>
                  <Botao disabled={aDecidir} onClick={() => void decidir("aprovar")}>
                    {aDecidir ? "A processar…" : "Aprovar e executar"}
                  </Botao>
                </>
              )}
            </div>
          </div>
        )}
      </Modal>

      {detalhe && (
        <div className="recibo-impressao recibo-a4 hidden bg-white text-black print:block">
          <h1 className="text-lg font-semibold">Ocorrência {detalhe.numero}</h1>
          <p className="mb-3 text-xs">
            {ETIQUETAS_TIPO[detalhe.tipo]} · {ETIQUETAS_ESTADO[detalhe.estado]} · {dataHoraAO(detalhe.criado_em)}
          </p>
          <p className="text-xs">Venda {detalhe.venda_numero} · {kz(detalhe.venda_total_centavos)} · {detalhe.cliente_nome ?? "Consumidor final"}</p>
          <p className="mb-3 text-xs">Motivo: {detalhe.motivo}</p>
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-black">
                <th className="py-1 text-left">Artigo</th><th className="py-1 text-left">Papel</th>
                <th className="py-1 text-right">Qtd.</th><th className="py-1 text-right">Valor</th>
              </tr>
            </thead>
            <tbody>
              {(detalhe.itens ?? []).map((item) => (
                <tr key={item.id} className="border-b border-black/10">
                  <td className="py-1">{item.medicamento_nome}</td>
                  <td className="py-1">{item.papel === "novo" ? "Novo" : "Devolvido"}</td>
                  <td className="py-1 text-right">{item.quantidade}</td>
                  <td className="py-1 text-right">{kz(item.total_centavos)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-xs">Devolvido: {kz(detalhe.total_devolvido_centavos)} · Novos: {kz(detalhe.total_novo_centavos)} · Reembolso: {kz(detalhe.reembolso_centavos)}</p>
          <p className="mt-6 text-[10px]">Solicitado por {detalhe.solicitado_nome ?? "—"} · Aprovado por {detalhe.decidido_nome ?? "—"}</p>
        </div>
      )}
    </Pagina>
  );
}
