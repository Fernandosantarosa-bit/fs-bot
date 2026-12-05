import { useEffect, useState } from "react";
import { pedir } from "../../lib/api";
import { dataHoraAO } from "../../lib/format";
import { Botao, Cartao, Campo, Pagina, Selo, SkeletonTabela, Tabela, Td, Th, Vazio, Seletor, Modal } from "../../components/ui";

interface Mensagem {
  id: string;
  titulo: string;
  conteudo: string;
  prioridade: string;
  destinatario_tipo: string;
  destinatario_ids: string[] | null;
  estado: string;
  criado_por_nome: string;
  criado_em: string;
  enviado_em: string | null;
  respostas_count: number;
  leituras_count: number;
  total_destinatarios: number;
}

interface Farmacia { id: string; nome: string; nif: string | null; }

const PRIORIDADES = [
  { valor: "baixa", etiqueta: "Baixa" },
  { valor: "normal", etiqueta: "Normal" },
  { valor: "alta", etiqueta: "Alta" },
  { valor: "urgente", etiqueta: "Urgente" },
];

const DESTINATARIOS = [
  { valor: "todas", etiqueta: "Todas as farmácias" },
  { valor: "selecionadas", etiqueta: "Farmácias selecionadas" },
  { valor: "especifica", etiqueta: "Farmácia específica" },
];

export default function MensagensFs() {
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [farmacias, setFarmacias] = useState<Farmacia[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [pesquisa, setPesquisa] = useState("");
  const [filtroEstado, setFiltroEstado] = useState("");
  const [modalNova, setModalNova] = useState(false);
  const [modalDetalhe, setModalDetalhe] = useState(false);
  const [detalhe, setDetalhe] = useState<any>(null);
  const [selecionada, setSelecionada] = useState<Mensagem | null>(null);
  const [editando, setEditando] = useState<Mensagem | null>(null);

  const [titulo, setTitulo] = useState("");
  const [conteudo, setConteudo] = useState("");
  const [prioridade, setPrioridade] = useState("normal");
  const [destTipo, setDestTipo] = useState("todas");
  const [destIds, setDestIds] = useState<string[]>([]);
  const [aGuardar, setAGuardar] = useState(false);

  const carregar = async () => {
    try {
      const params = new URLSearchParams();
      if (pesquisa) params.set("q", pesquisa);
      if (filtroEstado) params.set("estado", filtroEstado);
      const qs = params.toString();
      const r = await pedir<{ dados: Mensagem[] }>(`/admin/fs-mensagens${qs ? `?${qs}` : ""}`);
      setMensagens(r.dados ?? []);
    } catch (e: any) { setErro(e?.message ?? "Erro"); }
  };

  const carregarFarmacias = async () => {
    try {
      const r = await pedir<{ dados: Farmacia[] }>("/admin/fs-mensagens/farmacias");
      setFarmacias(r.dados ?? []);
    } catch {}
  };

  useEffect(() => {
    (async () => { setCarregando(true); await carregar(); await carregarFarmacias(); setCarregando(false); })();
  }, []);

  useEffect(() => { void carregar(); }, [pesquisa, filtroEstado]);

  const resetForm = () => {
    setTitulo(""); setConteudo(""); setPrioridade("normal"); setDestTipo("todas"); setDestIds([]); setEditando(null);
  };

  const abrirNova = () => { resetForm(); setModalNova(true); };

  const abrirEditar = (m: Mensagem) => {
    setEditando(m);
    setTitulo(m.titulo);
    setConteudo(m.conteudo);
    setPrioridade(m.prioridade);
    setDestTipo(m.destinatario_tipo);
    setDestIds(m.destinatario_ids ?? []);
    setModalNova(true);
  };

  const guardar = async (enviar: boolean) => {
    setAGuardar(true);
    try {
      const corpo: any = { titulo, conteudo, prioridade, destinatarioTipo: destTipo, enviar };
      if (destTipo !== "todas") corpo.destinatarioIds = destIds;
      if (editando) {
        await pedir(`/admin/fs-mensagens/${editando.id}`, { metodo: "PUT", corpo });
      } else {
        await pedir("/admin/fs-mensagens", { metodo: "POST", corpo });
      }
      setModalNova(false);
      resetForm();
      await carregar();
    } catch (e: any) { setErro(e?.message ?? "Erro"); }
    finally { setAGuardar(false); }
  };

  const corrigir = async (m: Mensagem) => {
    const novoConteudo = prompt("Conteúdo da correção:");
    if (!novoConteudo) return;
    try {
      await pedir(`/admin/fs-mensagens/${m.id}/corrigir`, { metodo: "POST", corpo: { conteudo: novoConteudo, titulo: `Correção: ${m.titulo}` } });
      await carregar();
    } catch (e: any) { setErro(e?.message ?? "Erro"); }
  };

  const verDetalhe = async (m: Mensagem) => {
    setSelecionada(m);
    setModalDetalhe(true);
    try {
      const r = await pedir<{ dados: any }>(`/admin/fs-mensagens/${m.id}`);
      setDetalhe(r.dados);
    } catch (e: any) { setErro(e?.message ?? "Erro"); }
  };

  const prioridadeCor = (p: string) => {
    switch (p) {
      case "urgente": return "bg-red-500/20 text-red-400";
      case "alta": return "bg-orange-500/20 text-orange-400";
      case "baixa": return "bg-slate-500/20 text-slate-400";
      default: return "bg-blue-500/20 text-blue-400";
    }
  };

  return (
    <Pagina titulo="Mensagens" descricao="Comunicação da FS TRADING para as farmácias.">
      <div className="flex flex-wrap items-center gap-3">
        <Botao onClick={abrirNova}>Nova Mensagem</Botao>
        <input
          className="rounded-md border border-line bg-card px-3 py-1.5 text-sm"
          placeholder="Pesquisar..."
          value={pesquisa}
          onChange={(e) => setPesquisa(e.target.value)}
        />
        <Seletor etiqueta="" opcoes={[{ valor: "", etiqueta: "Todos os estados" }, { valor: "rascunho", etiqueta: "Rascunhos" }, { valor: "enviado", etiqueta: "Enviados" }]} value={filtroEstado} onChange={(e: any) => setFiltroEstado(e.target.value)} />
      </div>

      {erro && <p className="text-sm text-red-500 mt-2">{erro}</p>}

      {carregando ? <SkeletonTabela /> : (
        mensagens.length === 0 ? <Vazio titulo="Sem mensagens." /> : (
          <Tabela cabecalho={<tr><Th>Título</Th><Th>Prioridade</Th><Th>Destinatários</Th><Th>Estado</Th><Th>Enviado em</Th><Th>Respostas</Th><Th>Ações</Th></tr>}>
            <tbody>
              {mensagens.map((m) => (
                <tr key={m.id}>
                  <Td>{m.titulo}</Td>
                  <Td><span className={`rounded px-2 py-0.5 text-xs ${prioridadeCor(m.prioridade)}`}>{m.prioridade}</span></Td>
                  <Td>{m.destinatario_tipo === "todas" ? "Todas" : `${m.total_destinatarios} farmácia(s)`}</Td>
                  <Td><Selo>{m.estado}</Selo></Td>
                  <Td>{m.enviado_em ? dataHoraAO(m.enviado_em) : "—"}</Td>
                  <Td>{m.respostas_count}</Td>
                  <Td className="flex gap-1">
                    <Botao variante="secundario" onClick={() => verDetalhe(m)}>Ver</Botao>
                    {m.estado === "rascunho" && <Botao variante="secundario" onClick={() => abrirEditar(m)}>Editar</Botao>}
                    {m.estado === "enviado" && <Botao variante="secundario" onClick={() => corrigir(m)}>Corrigir</Botao>}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Tabela>
        )
      )}

      <Modal aberto={modalNova} titulo={editando ? "Editar Rascunho" : "Nova Mensagem"} onFechar={() => { setModalNova(false); resetForm(); }}>
        <div className="space-y-4">
          <Campo etiqueta="Título" value={titulo} onChange={(e: any) => setTitulo(e.target.value)} />
          <div>
            <label className="text-sm font-medium">Conteúdo</label>
            <textarea className="w-full rounded-md border border-line bg-card p-2 text-sm" rows={6} value={conteudo} onChange={(e) => setConteudo(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-medium">Prioridade</label>
              <Seletor opcoes={PRIORIDADES} value={prioridade} onChange={(e: any) => setPrioridade(e.target.value)} />
            </div>
            <div>
              <label className="text-sm font-medium">Destinatários</label>
              <Seletor opcoes={DESTINATARIOS} value={destTipo} onChange={(e: any) => setDestTipo(e.target.value)} />
            </div>
          </div>
          {destTipo !== "todas" && (
            <div>
              <label className="text-sm font-medium">Selecionar farmácias</label>
              <div className="max-h-40 overflow-y-auto border border-line rounded-md p-2">
                {farmacias.map((f) => (
                  <label key={f.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={destIds.includes(f.id)} onChange={(e) => {
                      if (e.target.checked) setDestIds([...destIds, f.id]);
                      else setDestIds(destIds.filter((id) => id !== f.id));
                    }} />
                    {f.nome}
                  </label>
                ))}
              </div>
            </div>
          )}
          <div className="flex gap-2 justify-end">
            <Botao variante="secundario" onClick={() => guardar(false)} disabled={aGuardar}>Guardar Rascunho</Botao>
            <Botao onClick={() => guardar(true)} disabled={aGuardar}>{aGuardar ? "A enviar..." : "Enviar"}</Botao>
          </div>
        </div>
      </Modal>

      <Modal aberto={modalDetalhe} titulo={selecionada?.titulo ?? "Detalhe"} onFechar={() => { setModalDetalhe(false); setDetalhe(null); }}>
        <div className="space-y-4">
          <div className="text-sm whitespace-pre-wrap">{detalhe?.conteudo ?? selecionada?.conteudo}</div>
          <div className="text-xs text-muted">
            <p>Prioridade: {selecionada?.prioridade}</p>
            <p>Estado: {selecionada?.estado}</p>
            <p>Enviado: {selecionada?.enviado_em ? dataHoraAO(selecionada.enviado_em) : "—"}</p>
            <p>Leituras: {selecionada?.leituras_count}/{selecionada?.total_destinatarios}</p>
          </div>
          {detalhe?.respostas?.length > 0 && (
            <div>
              <h3 className="font-medium mt-3">Respostas das farmácias</h3>
              {detalhe.respostas.map((r: any) => (
                <Cartao key={r.id} className="mt-2 p-2">
                  <p className="text-sm font-medium">{r.utilizador_nome}</p>
                  <p className="text-sm">{r.conteudo}</p>
                  <p className="text-xs text-muted">{dataHoraAO(r.criado_em)}</p>
                </Cartao>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </Pagina>
  );
}