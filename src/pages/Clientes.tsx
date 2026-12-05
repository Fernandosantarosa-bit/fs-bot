import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity, ArrowRight, Download, FileSpreadsheet, FileText, Gift, Pencil, Plus, Printer,
  Search, Settings2, ShoppingBag, Star, UserMinus, UserPlus, Users, Wallet,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ErroApi, lerSessao, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import {
  ETIQUETAS_SEGMENTO, type ClienteCRM, type ListaClientes, type PainelClientes, type Recompensa,
} from "../lib/clientes";
import { dataAO, hojeAo, kz, paraCentavos } from "../lib/format";
import {
  Alerta, Botao, Campo, Carregando, Cartao, Kpi, Modal, Pagina, Seletor, Selo,
  Tabela, Td, Th, Vazio,
} from "../components/ui";
import FormularioCliente from "../components/FormularioCliente";

const RELATORIOS: { valor: string; etiqueta: string }[] = [
  { valor: "novos", etiqueta: "Novos clientes" },
  { valor: "activos", etiqueta: "Clientes activos" },
  { valor: "inactivos", etiqueta: "Clientes inactivos" },
  { valor: "frequencia", etiqueta: "Frequência de compras" },
  { valor: "valor_medio", etiqueta: "Valor médio por cliente" },
  { valor: "fidelizacao", etiqueta: "Fidelização" },
  { valor: "pontos", etiqueta: "Pontos acumulados e utilizados" },
  { valor: "evolucao", etiqueta: "Evolução de clientes" },
];

function inicioHaMeses(meses: number) {
  const data = new Date();
  data.setMonth(data.getMonth() - meses);
  return data.toISOString().slice(0, 10);
}

function descarregarFicheiro(nome: string, conteudo: BlobPart, tipo: string) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: tipo }));
  const link = document.createElement("a");
  link.href = url;
  link.download = nome;
  link.click();
  URL.revokeObjectURL(url);
}

export default function Clientes() {
  const { temPermissao, sessao } = useAuth();
  const [q, setQ] = useState("");
  const [qAplicada, setQAplicada] = useState("");
  const [segmento, setSegmento] = useState("");
  const [desde, setDesde] = useState(() => inicioHaMeses(11));
  const [ate, setAte] = useState(() => hojeAo());
  const [ordenar, setOrdenar] = useState("nome");
  const [pagina, setPagina] = useState(1);
  const [lista, setLista] = useState<ListaClientes | null>(null);
  const [sugestoes, setSugestoes] = useState<ClienteCRM[]>([]);
  const [painel, setPainel] = useState<PainelClientes | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [modalFormulario, setModalFormulario] = useState(false);
  const [clienteEdicao, setClienteEdicao] = useState<ClienteCRM | null>(null);
  const [modalRelatorios, setModalRelatorios] = useState(false);
  const [tipoRelatorio, setTipoRelatorio] = useState("novos");
  const [aExportar, setAExportar] = useState<string | null>(null);
  const [modalPrograma, setModalPrograma] = useState(false);
  const [programa, setPrograma] = useState({
    activo: false, pontosPor1000Kz: "10", valorPontoCentavos: "100", validadeDias: "365", minimoResgate: "1",
  });
  const [recompensas, setRecompensas] = useState<Recompensa[]>([]);
  const [novaRecompensa, setNovaRecompensa] = useState({ nome: "", pontos: "10", desconto: "0" });
  const [aGuardarPrograma, setAGuardarPrograma] = useState(false);
  const [erroPrograma, setErroPrograma] = useState<string | null>(null);

  useEffect(() => {
    const temporizador = window.setTimeout(() => {
      setQAplicada(q.trim());
      setPagina(1);
    }, 300);
    return () => window.clearTimeout(temporizador);
  }, [q]);

  useEffect(() => {
    const termo = q.trim();
    if (termo.length < 2) {
      setSugestoes([]);
      return;
    }
    const controlador = new AbortController();
    const temporizador = window.setTimeout(async () => {
      try {
        const resposta = await pedir<ListaClientes>(
          `/clientes?q=${encodeURIComponent(termo)}&limite=5`,
          { sinal: controlador.signal },
        );
        setSugestoes(resposta.dados);
      } catch {
        /* sugestoes sao auxiliares; a pesquisa principal trata dos erros */
      }
    }, 220);
    return () => {
      window.clearTimeout(temporizador);
      controlador.abort();
    };
  }, [q]);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const parametros = new URLSearchParams({
        q: qAplicada, segmento, desde, ate, ordenar,
        pagina: String(pagina), limite: "20",
      });
      const [clientes, resumo] = await Promise.all([
        pedir<ListaClientes>(`/clientes?${parametros.toString()}`),
        pedir<{ dados: PainelClientes }>(`/clientes/painel?desde=${desde}&ate=${ate}`),
      ]);
      setLista(clientes);
      setPainel(resumo.dados);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar o CRM de clientes.");
    } finally {
      setCarregando(false);
    }
  }, [qAplicada, segmento, desde, ate, ordenar, pagina]);

  useEffect(() => { void carregar(); }, [carregar, sessao?.filial_id]);

  useEffect(() => {
    if (!aviso) return;
    const temporizador = window.setTimeout(() => setAviso(null), 5000);
    return () => window.clearTimeout(temporizador);
  }, [aviso]);

  const abrirNovo = () => {
    setClienteEdicao(null);
    setModalFormulario(true);
  };

  const abrirEdicao = (cliente: ClienteCRM) => {
    setClienteEdicao(cliente);
    setModalFormulario(true);
  };

  const exportar = async (formato: "csv" | "xls" | "pdf") => {
    setAExportar(formato);
    setErro(null);
    const janela = formato === "pdf" ? window.open("", "_blank") : null;
    try {
      const sessaoActual = lerSessao();
      const resposta = await fetch(
        `/api/clientes/relatorios/${tipoRelatorio}?formato=${formato === "pdf" ? "xls" : formato}&desde=${desde}&ate=${ate}`,
        { headers: sessaoActual ? { Authorization: `Bearer ${sessaoActual.token}` } : {} },
      );
      if (!resposta.ok) {
        const corpo = await resposta.json().catch(() => null);
        throw new Error(corpo?.erro ?? "Não foi possível exportar o relatório.");
      }
      if (formato === "pdf") {
        const html = await resposta.text();
        if (!janela) throw new Error("O navegador bloqueou a janela de impressão. Permita pop-ups para este site.");
        const marca = `<img src="${window.location.origin}/marca/lugafarma-logo.png" alt="LUGAFARMA — Saúde Sempre ao Seu Alcance" style="height:44px;width:auto;margin-bottom:12px" />`;
        janela.document.open();
        janela.document.write(html.replace("<body>", `<body>${marca}`));
        janela.document.close();
        janela.focus();
        window.setTimeout(() => janela.print(), 400);
      } else {
        const conteudo = await resposta.blob();
        descarregarFicheiro(
          `clientes-${tipoRelatorio}.${formato}`,
          conteudo,
          formato === "csv" ? "text/csv;charset=utf-8" : "application/vnd.ms-excel",
        );
      }
      setAviso("Relatório gerado. A exportação ficou registada na auditoria.");
      setModalRelatorios(false);
    } catch (falha) {
      janela?.close();
      setErro(falha instanceof Error ? falha.message : "Não foi possível exportar o relatório.");
    } finally {
      setAExportar(null);
    }
  };

  const abrirPrograma = async () => {
    setModalPrograma(true);
    setErroPrograma(null);
    try {
      const [config, premiacoes] = await Promise.all([
        pedir<{ dados: { activo: number; pontos_por_1000_kz: number; valor_ponto_centavos: number; validade_dias: number; minimo_resgate: number } }>("/clientes/fidelizacao/config"),
        pedir<{ dados: Recompensa[] }>("/clientes/fidelizacao/recompensas"),
      ]);
      setPrograma({
        activo: Number(config.dados.activo) === 1,
        pontosPor1000Kz: String(config.dados.pontos_por_1000_kz ?? 10),
        valorPontoCentavos: String(config.dados.valor_ponto_centavos ?? 100),
        validadeDias: String(config.dados.validade_dias ?? 365),
        minimoResgate: String(config.dados.minimo_resgate ?? 1),
      });
      setRecompensas(premiacoes.dados);
    } catch (falha) {
      setErroPrograma(falha instanceof ErroApi ? falha.message : "Não foi possível carregar o programa.");
    }
  };

  const guardarPrograma = async () => {
    setAGuardarPrograma(true);
    setErroPrograma(null);
    try {
      await pedir("/clientes/fidelizacao/config", {
        metodo: "PUT",
        corpo: {
          activo: programa.activo,
          pontosPor1000Kz: Number(programa.pontosPor1000Kz) || 0,
          valorPontoCentavos: Number(programa.valorPontoCentavos) || 0,
          validadeDias: Number(programa.validadeDias) || 0,
          minimoResgate: Number(programa.minimoResgate) || 1,
        },
      });
      setAviso("Configuração de fidelização guardada e auditada.");
      setModalPrograma(false);
    } catch (falha) {
      setErroPrograma(falha instanceof ErroApi ? falha.message : "Não foi possível guardar a configuração.");
    } finally {
      setAGuardarPrograma(false);
    }
  };

  const criarRecompensa = async () => {
    if (!novaRecompensa.nome.trim() || Number(novaRecompensa.pontos) <= 0) {
      setErroPrograma("Indique o nome da recompensa e os pontos necessários.");
      return;
    }
    setAGuardarPrograma(true);
    setErroPrograma(null);
    try {
      const resposta = await pedir<{ dados: Recompensa }>("/clientes/fidelizacao/recompensas", {
        metodo: "POST",
        corpo: {
          nome: novaRecompensa.nome.trim(),
          pontos: Number(novaRecompensa.pontos),
          descontoCentavos: paraCentavos(novaRecompensa.desconto || "0"),
        },
      });
      setRecompensas((actuais) => [...actuais, resposta.dados]);
      setNovaRecompensa({ nome: "", pontos: "10", desconto: "0" });
      setAviso("Recompensa criada. O registo ficou auditado.");
    } catch (falha) {
      setErroPrograma(falha instanceof ErroApi ? falha.message : "Não foi possível criar a recompensa.");
    } finally {
      setAGuardarPrograma(false);
    }
  };

  const desactivarRecompensa = async (recompensa: Recompensa) => {
    try {
      await pedir(`/clientes/fidelizacao/recompensas/${recompensa.id}`, { metodo: "PATCH", corpo: { activo: false } });
      setRecompensas((actuais) => actuais.filter((item) => item.id !== recompensa.id));
      setAviso("Recompensa desactivada. Os resgates históricos mantêm-se.");
    } catch (falha) {
      setErroPrograma(falha instanceof ErroApi ? falha.message : "Não foi possível desactivar a recompensa.");
    }
  };

  const segmentosPainel = useMemo(() => {
    if (!painel) return [];
    const mapa = new Map(painel.segmentos.map((item) => [item.segmento, item.total]));
    return Object.entries(ETIQUETAS_SEGMENTO)
      .filter(([chave]) => mapa.has(chave) || chave === "alto_valor")
      .map(([chave, etiqueta]) => ({ chave, etiqueta, total: mapa.get(chave) ?? 0 }));
  }, [painel]);

  const indicadores = painel?.indicadores;
  const podeFidelizacao = temPermissao("clientes:fidelizacao");
  const podeExportar = temPermissao("clientes:exportar");

  return (
    <Pagina
      titulo="Clientes e pacientes"
      descricao="CRM farmacêutico integrado com o POS, vendas, facturação e fidelização — com privacidade e isolamento por organização."
      accoes={(
        <>
          {podeExportar && (
            <Botao variante="secundario" icone={<Download className="h-4 w-4" />} onClick={() => setModalRelatorios(true)}>
              Exportar
            </Botao>
          )}
          {podeFidelizacao && (
            <Botao variante="secundario" icone={<Settings2 className="h-4 w-4" />} onClick={() => void abrirPrograma()}>
              Fidelização
            </Botao>
          )}
          {temPermissao("clientes:escrever") && (
            <Botao icone={<Plus className="h-4 w-4" />} onClick={abrirNovo}>Novo cliente</Botao>
          )}
        </>
      )}
    >
      {erro && <Alerta tom="erro">{erro}</Alerta>}
      {aviso && <Alerta tom="sucesso">{aviso}</Alerta>}

      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-line bg-surface px-4 py-3">
        <div className="min-w-[150px] flex-1">
          <Campo etiqueta="Desde" type="date" value={desde} onChange={(e) => { setDesde(e.target.value); setPagina(1); }} />
        </div>
        <div className="min-w-[150px] flex-1">
          <Campo etiqueta="Até" type="date" value={ate} onChange={(e) => { setAte(e.target.value); setPagina(1); }} />
        </div>
        <div className="flex flex-wrap gap-1.5 pb-0.5">
          <button type="button" onClick={() => { setDesde(`${hojeAo().slice(0, 7)}-01`); setAte(hojeAo()); }} className="rounded-full border border-line px-2.5 py-1 text-[11px] font-medium text-muted hover:border-mint-400 hover:text-content">Este mês</button>
          <button type="button" onClick={() => { setDesde(inicioHaMeses(3)); setAte(hojeAo()); }} className="rounded-full border border-line px-2.5 py-1 text-[11px] font-medium text-muted hover:border-mint-400 hover:text-content">90 dias</button>
          <button type="button" onClick={() => { setDesde(inicioHaMeses(11)); setAte(hojeAo()); }} className="rounded-full border border-line px-2.5 py-1 text-[11px] font-medium text-muted hover:border-mint-400 hover:text-content">12 meses</button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4">
        <Kpi etiqueta="Total clientes" valor={String(indicadores?.total_clientes ?? "—")} detalhe={`${indicadores?.anonimizados ?? 0} anonimizado(s)`} icone={<Users className="h-4 w-4" />} tom="navy" />
        <Kpi etiqueta="Novos" valor={String(indicadores?.novos ?? "—")} detalhe={`${desde} a ${ate}`} icone={<UserPlus className="h-4 w-4" />} tom="mint" />
        <Kpi etiqueta="Activos" valor={String(indicadores?.activos ?? "—")} detalhe="Compra nos últimos 90 dias" icone={<Activity className="h-4 w-4" />} tom="sky" />
        <Kpi etiqueta="Sem compras" valor={String(indicadores?.sem_compras_recentes ?? "—")} detalhe={`${indicadores?.inactivos ?? 0} inactivo(s)`} icone={<UserMinus className="h-4 w-4" />} tom="amber" />
        <Kpi etiqueta="Compras" valor={String(indicadores?.compras_total ?? "—")} detalhe={`${indicadores?.transaccoes_periodo ?? 0} no período`} icone={<ShoppingBag className="h-4 w-4" />} tom="navy" />
        <Kpi etiqueta="Valor médio" valor={kz(indicadores?.valor_medio_cliente_centavos ?? 0)} detalhe="No período seleccionado" icone={<Wallet className="h-4 w-4" />} tom="mint" />
        <Kpi etiqueta="Frequência" valor={`${indicadores?.frequencia_compras ?? 0}×`} detalhe="Compras por cliente no período" icone={<Star className="h-4 w-4" />} tom="sky" />
        <Kpi etiqueta="Fidelização" valor={String(indicadores?.inscritos_fidelizacao ?? "—")} detalhe={`${painel?.fidelizacao.saldo ?? 0} pontos em circulação`} icone={<Gift className="h-4 w-4" />} tom="amber" />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.35fr_1fr]">
        <Cartao titulo="Evolução de novos registos" descricao="Clientes criados por mês no período seleccionado">
          {!painel || painel.evolucao.length === 0 ? (
            <Vazio titulo="Sem novos registos" descricao="Ainda não existem clientes criados no período." icone={<UserPlus className="h-5 w-5" />} />
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={painel.evolucao} margin={{ top: 5, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line))" vertical={false} />
                  <XAxis dataKey="mes" tick={{ fontSize: 11 }} stroke="rgb(var(--faint))" />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} stroke="rgb(var(--faint))" />
                  <Tooltip
                    contentStyle={{ borderRadius: 10, border: "1px solid rgb(var(--line))", background: "rgb(var(--surface))", fontSize: 12 }}
                    formatter={(valor) => [String(valor), "Novos clientes"]}
                  />
                  <Bar dataKey="total" fill="#1B5607" radius={[6, 6, 0, 0]} maxBarSize={46} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          {(painel?.segmentos.length ?? 0) > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {segmentosPainel.map((item) => (
              <button
                key={item.chave}
                type="button"
                onClick={() => { setSegmento(segmento === item.chave ? "" : item.chave); setPagina(1); }}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                  segmento === item.chave
                    ? "border-mint-500 bg-mint-500 text-white"
                    : "border-line bg-surface-2 text-muted hover:border-mint-400 hover:text-content"
                }`}
              >
                {item.etiqueta} · {item.total}
              </button>
            ))}
          </div>
          )}
        </Cartao>

        <Cartao titulo="Maior volume de compras" descricao="Clientes com mais valor facturado no período">
          {!painel || painel.top_clientes.length === 0 ? (
            <Vazio titulo="Sem compras no período" descricao="As vendas concluídas no POS alimentam este indicador." icone={<ShoppingBag className="h-5 w-5" />} />
          ) : (
            <ol className="divide-y divide-line/70">
              {painel.top_clientes.map((cliente, indice) => (
                <li key={cliente.id} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-surface-3 text-[11px] font-bold text-muted">{indice + 1}</span>
                  <div className="min-w-0 flex-1">
                    <Link to={`/app/clientes/${cliente.id}`} className="block truncate text-xs font-semibold text-content hover:text-mint-600">{cliente.nome}</Link>
                    <p className="truncate text-[10px] text-faint">{cliente.codigo_cliente ?? "—"} · {cliente.compras} compra(s)</p>
                  </div>
                  <span className="shrink-0 text-xs font-semibold text-content">{kz(cliente.total_centavos)}</span>
                </li>
              ))}
            </ol>
          )}
        </Cartao>
      </div>

      <Cartao
        titulo="Clientes"
        descricao="Pesquisa por nome, código, telefone, email, NIF ou documento. Dados clínicos não são usados para segmentação comercial."
        acao={(
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
              <input
                value={q}
                onChange={(evento) => setQ(evento.target.value)}
                placeholder="Pesquisar cliente…"
                className="w-full rounded-md border border-line bg-surface-2 py-2 pl-9 pr-3 text-sm text-content placeholder:text-faint focus:border-mint-400 focus:outline-none focus:ring-4 focus:ring-mint-500/10"
                aria-label="Pesquisar clientes"
                autoComplete="off"
              />
              {q.trim().length >= 2 && sugestoes.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-lg border border-line bg-surface shadow-pop">
                  {sugestoes.map((cliente) => (
                    <Link
                      key={cliente.id}
                      to={`/app/clientes/${cliente.id}`}
                      onClick={() => { setQ(""); setSugestoes([]); }}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs transition hover:bg-surface-2"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-content">{cliente.nome}</span>
                        <span className="block truncate text-[10px] text-faint">{cliente.codigo_cliente ?? "Sem código"} · {cliente.telefone ?? "Sem telefone"}</span>
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-faint" />
                    </Link>
                  ))}
                </div>
              )}
            </div>
            <Seletor
              value={segmento}
              onChange={(evento) => { setSegmento(evento.target.value); setPagina(1); }}
              vazio="Todos os segmentos"
              opcoes={Object.entries(ETIQUETAS_SEGMENTO).map(([valor, etiqueta]) => ({ valor, etiqueta }))}
              className="min-w-[160px]"
            />
            <Seletor
              value={ordenar}
              onChange={(evento) => { setOrdenar(evento.target.value); setPagina(1); }}
              opcoes={[
                { valor: "nome", etiqueta: "Ordenar por nome" },
                { valor: "registo", etiqueta: "Registo mais recente" },
                { valor: "recente", etiqueta: "Compra mais recente" },
                { valor: "valor", etiqueta: "Maior valor" },
                { valor: "compras", etiqueta: "Mais compras" },
                { valor: "pontos", etiqueta: "Mais pontos" },
              ]}
              className="min-w-[170px]"
            />
          </div>
        )}
      >
        {carregando && !lista ? (
          <Carregando texto="A carregar clientes e indicadores…" />
        ) : !lista || lista.dados.length === 0 ? (
          <Vazio
            titulo={qAplicada || segmento ? "Nenhum cliente encontrado" : "Ainda não existem clientes"}
            descricao={qAplicada || segmento ? "Ajuste a pesquisa ou o segmento seleccionado." : "Crie o primeiro cliente ou registe-o no POS durante o atendimento."}
            icone={<Users className="h-5 w-5" />}
            acao={temPermissao("clientes:escrever") ? <Botao onClick={abrirNovo} icone={<Plus className="h-4 w-4" />}>Novo cliente</Botao> : undefined}
          />
        ) : (
          <>
            <Tabela cabecalho={(
              <tr>
                <Th>Cliente</Th><Th>Contacto</Th><Th>Tipo</Th><Th className="text-right">Compras</Th>
                <Th className="text-right">Valor</Th><Th>Última compra</Th><Th className="text-right">Pontos</Th>
                <Th>Segmento</Th><Th />
              </tr>
            )}>
              {lista.dados.map((cliente) => (
                <tr key={cliente.id} className={`transition-colors hover:bg-surface-2/70 ${cliente.anonimizado ? "opacity-70" : ""}`}>
                  <Td>
                    <Link to={`/app/clientes/${cliente.id}`} className="group block min-w-[170px]">
                      <span className="block font-medium text-content group-hover:text-mint-600">{cliente.nome}</span>
                      <span className="block font-mono text-[10px] text-faint">{cliente.codigo_cliente ?? "Sem código"}{cliente.anonimizado ? " · anonimizado" : ""}</span>
                    </Link>
                  </Td>
                  <Td>
                    <span className="block text-xs">{cliente.telefone ?? "—"}</span>
                    <span className="block max-w-[180px] truncate text-[10px] text-faint">{cliente.email ?? (cliente.nif ? `NIF ${cliente.nif}` : "Sem email")}</span>
                  </Td>
                  <Td><Selo tom={cliente.tipo === "paciente" ? "info" : "neutro"}>{cliente.tipo === "paciente" ? "Paciente" : "Cliente"}</Selo></Td>
                  <Td className="text-right">{cliente.total_compras ?? 0}</Td>
                  <Td className="text-right font-medium">{kz(cliente.total_compras_centavos ?? 0)}</Td>
                  <Td><span className="text-xs text-muted">{dataAO(cliente.ultima_compra)}</span></Td>
                  <Td className="text-right"><span className="font-semibold text-mint-600">{cliente.pontos_saldo ?? 0}</span></Td>
                  <Td><Selo tom={cliente.segmento === "inactivo" ? "aviso" : cliente.segmento === "frequente" || cliente.segmento === "recente" ? "sucesso" : "neutro"}>{ETIQUETAS_SEGMENTO[cliente.segmento ?? ""] ?? "—"}</Selo></Td>
                  <Td className="text-right">
                    <div className="flex items-center justify-end gap-0.5">
                      <Link to={`/app/clientes/${cliente.id}`} className="rounded-md p-1.5 text-muted hover:bg-app hover:text-content" aria-label={`Abrir perfil de ${cliente.nome}`}>
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                      {temPermissao("clientes:escrever") && !cliente.anonimizado && (
                        <button type="button" onClick={() => abrirEdicao(cliente)} className="rounded-md p-1.5 text-muted hover:bg-app hover:text-content" aria-label={`Editar ${cliente.nome}`}>
                          <Pencil className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </Td>
                </tr>
              ))}
            </Tabela>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted">
                {lista.total} cliente(s) · página {lista.pagina} de {lista.paginas}
              </p>
              <div className="flex gap-2">
                <Botao variante="secundario" disabled={lista.pagina <= 1} onClick={() => setPagina((valor) => Math.max(1, valor - 1))}>Anterior</Botao>
                <Botao variante="secundario" disabled={lista.pagina >= lista.paginas} onClick={() => setPagina((valor) => valor + 1)}>Seguinte</Botao>
              </div>
            </div>
          </>
        )}
      </Cartao>

      <FormularioCliente
        aberto={modalFormulario}
        cliente={clienteEdicao}
        onFechar={() => setModalFormulario(false)}
        onGuardado={(cliente) => {
          setAviso(clienteEdicao ? `Cliente ${cliente.nome} actualizado.` : `Cliente ${cliente.nome} criado com o código ${cliente.codigo_cliente}.`);
          void carregar();
        }}
      />

      <Modal
        aberto={modalRelatorios}
        titulo="Relatórios de clientes"
        descricao="Ficheiros gerados no servidor com os dados reais da organização. A exportação exige permissão e fica auditada."
        onFechar={() => setModalRelatorios(false)}
        largura="max-w-lg"
      >
        <div className="space-y-4">
          <Seletor
            etiqueta="Relatório" value={tipoRelatorio}
            onChange={(evento) => setTipoRelatorio(evento.target.value)}
            opcoes={RELATORIOS}
          />
          <div className="rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-xs text-muted">
            Período: <strong className="text-content">{dataAO(desde)}</strong> a <strong className="text-content">{dataAO(ate)}</strong>.
            Em relatórios de fidelização e pontos, o período filtra os registos pela data de criação.
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <Botao variante="secundario" carregando={aExportar === "csv"} icone={<FileText className="h-4 w-4" />} onClick={() => void exportar("csv")}>CSV</Botao>
            <Botao variante="secundario" carregando={aExportar === "xls"} icone={<FileSpreadsheet className="h-4 w-4" />} onClick={() => void exportar("xls")}>Excel</Botao>
            <Botao carregando={aExportar === "pdf"} icone={<Printer className="h-4 w-4" />} onClick={() => void exportar("pdf")}>PDF</Botao>
          </div>
          <p className="text-[11px] leading-relaxed text-faint">
            O PDF é produzido pela impressão do navegador (guarde como PDF). O Excel abre no Excel ou LibreOffice.
            Nenhum dado clínico é incluído em relatórios comerciais.
          </p>
        </div>
      </Modal>

      <Modal
        aberto={modalPrograma}
        titulo="Programa de fidelização"
        descricao="Regras configuráveis por organização. Compras anuladas ou devolvidas revertem sempre os pontos."
        onFechar={() => setModalPrograma(false)}
        largura="max-w-2xl"
      >
        <div className="space-y-5">
          {erroPrograma && <Alerta tom="erro">{erroPrograma}</Alerta>}
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line bg-surface-2 px-3 py-2.5">
            <input
              type="checkbox" checked={programa.activo}
              onChange={(evento) => setPrograma((actual) => ({ ...actual, activo: evento.target.checked }))}
              className="mt-0.5 h-4 w-4 rounded border-line text-mint-600 focus:ring-mint-500"
            />
            <span>
              <span className="block text-xs font-semibold text-content">Programa activo</span>
              <span className="block text-[11px] text-muted">Desactivado, não são atribuídos pontos. O histórico mantém-se.</span>
            </span>
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <Campo etiqueta="Pontos por cada 1.000 Kz" type="number" min={0} value={programa.pontosPor1000Kz} onChange={(e) => setPrograma((a) => ({ ...a, pontosPor1000Kz: e.target.value }))} ajuda="Ex.: 10 pontos por 1.000 Kz." />
            <Campo etiqueta="Valor de cada ponto (cêntimos)" type="number" min={0} value={programa.valorPontoCentavos} onChange={(e) => setPrograma((a) => ({ ...a, valorPontoCentavos: e.target.value }))} ajuda="Valor interno de referência." />
            <Campo etiqueta="Validade dos pontos (dias)" type="number" min={0} value={programa.validadeDias} onChange={(e) => setPrograma((a) => ({ ...a, validadeDias: e.target.value }))} ajuda="0 desactiva a expiração automática." />
            <Campo etiqueta="Mínimo de pontos para resgate" type="number" min={1} value={programa.minimoResgate} onChange={(e) => setPrograma((a) => ({ ...a, minimoResgate: e.target.value }))} />
          </div>

          <div className="space-y-2 rounded-xl border border-line p-3">
            <h3 className="font-display text-xs font-semibold uppercase tracking-[0.08em] text-muted">Recompensas</h3>
            {recompensas.length === 0 ? (
              <p className="text-xs text-faint">Sem recompensas activas. Crie a primeira abaixo.</p>
            ) : (
              <ul className="divide-y divide-line/70">
                {recompensas.map((recompensa) => (
                  <li key={recompensa.id} className="flex items-center justify-between gap-2 py-1.5">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-content">{recompensa.nome}</p>
                      <p className="text-[10px] text-faint">{recompensa.pontos} pontos · {kz(recompensa.desconto_centavos)} de desconto</p>
                    </div>
                    <button type="button" onClick={() => void desactivarRecompensa(recompensa)} className="text-[11px] font-semibold text-alert-600 hover:underline">Desactivar</button>
                  </li>
                ))}
              </ul>
            )}
            <div className="grid gap-2 sm:grid-cols-[1.4fr_.6fr_.8fr_auto]">
              <Campo placeholder="Nome da recompensa" value={novaRecompensa.nome} onChange={(e) => setNovaRecompensa((a) => ({ ...a, nome: e.target.value }))} />
              <Campo placeholder="Pontos" type="number" min={1} value={novaRecompensa.pontos} onChange={(e) => setNovaRecompensa((a) => ({ ...a, pontos: e.target.value }))} />
              <Campo placeholder="Desconto (Kz)" type="number" min={0} value={novaRecompensa.desconto} onChange={(e) => setNovaRecompensa((a) => ({ ...a, desconto: e.target.value }))} />
              <Botao variante="secundario" onClick={() => void criarRecompensa()} carregando={aGuardarPrograma}>Adicionar</Botao>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <Botao variante="secundario" onClick={() => setModalPrograma(false)}>Fechar</Botao>
            <Botao onClick={() => void guardarPrograma()} carregando={aGuardarPrograma}>Guardar configuração</Botao>
          </div>
        </div>
      </Modal>
    </Pagina>
  );
}
