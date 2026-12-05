import { useEffect, useState } from "react";
import { pedir } from "../lib/api";

interface Ticket { id: string; numero: string; assunto: string; descricao: string; empresa_id: string; categoria: string; prioridade: string; estado: string; responsavel_id?: string | null; criado_em: string; actualizado_em?: string }
interface Resposta { id: string; utilizador_nome: string; mensagem: string; interno: number; criado_em: string }
interface Artigo { id: string; titulo: string; descricao?: string; conteudo: string; estado: string; modulo?: string; versao_sistema?: string }
interface Anexo { id: string; nome: string; tipo?: string; tamanho?: number; criado_em?: string }

export default function AdminSuporte() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [artigos, setArtigos] = useState<Artigo[]>([]);
  const [tecnicos, setTecnicos] = useState<{ id: string; nome: string }[]>([]);
  const [qualidade, setQualidade] = useState<any>(null);
  const [avaliacoes, setAvaliacoes] = useState<any>(null);
  const [ticketAberto, setTicketAberto] = useState<Ticket | null>(null);
  const [respostas, setRespostas] = useState<Resposta[]>([]);
  const [anexos, setAnexos] = useState<Anexo[]>([]);
  const [novaResposta, setNovaResposta] = useState("");
  const [interno, setInterno] = useState(false);
  const [artigoEdit, setArtigoEdit] = useState<Artigo | null>(null);
  const [novoArtigo, setNovoArtigo] = useState({ titulo: "", conteudo: "", descricao: "", estado: "rascunho", modulo: "", versaoSistema: "1.0.0", autor: "FS TRADING" });
  const [msg, setMsg] = useState<string | null>(null);
  const [avisos, setAvisos] = useState<{ id: string; titulo: string; conteudo: string; tipo: string; ativo: number }[]>([]);
  const [novoAviso, setNovoAviso] = useState({ titulo: "", conteudo: "", tipo: "info" });

  async function carregarAvisos() {
    try {
      const r = await pedir<{ id: string; titulo: string; conteudo: string; tipo: string; ativo: number }[]>("/admin/avisos");
      setAvisos(r ?? []);
    } catch {
      setAvisos([]);
    }
  }

  async function criarAviso() {
    if (!novoAviso.titulo.trim() || !novoAviso.conteudo.trim()) return;
    try {
      await pedir("/admin/avisos", { metodo: "POST", corpo: novoAviso });
      setNovoAviso({ titulo: "", conteudo: "", tipo: "info" });
      await carregarAvisos();
      setMsg("Aviso criado.");
    } catch (e: any) {
      setMsg(e?.message ?? "Erro ao criar aviso.");
    }
  }

  async function alternarAviso(id: string, ativo: boolean) {
    try {
      await pedir(`/admin/avisos/${id}`, { metodo: "PATCH", corpo: { ativo: !ativo } });
      await carregarAvisos();
    } catch (e: any) {
      setMsg(e?.message ?? "Erro.");
    }
  }

  async function carregar() {
    try {
      const t = await pedir<{ dados: { dados: Ticket[] } | Ticket[] }>("/admin/tickets");
      setTickets(Array.isArray(t.dados) ? t.dados : (t.dados as any)?.dados || []);
      const a = await pedir<{ dados: Artigo[] }>("/admin/ajuda/artigos");
      setArtigos(a.dados || []);
      const seg = await pedir<{ dados: { administradores: { id: string; nome: string }[] } }>("/admin/seguranca");
      setTecnicos((seg.dados?.administradores || []).map((x) => ({ id: x.id, nome: x.nome })));
      const q = await pedir<{ dados: any }>("/admin/avaliacoes/suporte");
      setQualidade(q.dados);
      const av = await pedir<{ dados: any }>("/admin/avaliacoes/lugafarma");
      setAvaliacoes(av.dados);
    } catch {
      /* silencioso */
    }
  }

  useEffect(() => { carregar(); carregarAvisos(); }, []);

  async function abrirTicket(t: Ticket) {
    setTicketAberto(t);
    try {
      const r = await pedir<{ dados: { ticket: Ticket; respostas: Resposta[]; anexos?: Anexo[] } }>(`/admin/tickets/${t.id}`);
      setRespostas(r.dados.respostas || []);
      setAnexos(r.dados.anexos || []);
    } catch {
      setRespostas([]);
    }
  }

  async function descarregarAnexoAdmin(anexoId: string, nome: string) {
    if (!ticketAberto) return;
    try {
      const r = await pedir<{ dados: { nome: string; tipo?: string; dadosBase64: string } }>(`/admin/tickets/${ticketAberto.id}/anexos/${anexoId}`);
      const bin = atob(r.dados.dadosBase64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const blob = new Blob([arr], { type: r.dados.tipo || "application/octet-stream" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = nome; a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setMsg(e?.message ?? "Não foi possível descarregar o anexo.");
    }
  }

  async function responder() {
    if (!ticketAberto || !novaResposta.trim()) return;
    setMsg(null);
    try {
      await pedir(`/admin/tickets/${ticketAberto.id}/respostas`, { metodo: "POST", corpo: { mensagem: novaResposta, interno } });
      setNovaResposta("");
      await abrirTicket(ticketAberto);
      carregar();
    } catch (e: any) {
      setMsg(e?.message ?? "Erro ao responder.");
    }
  }

  async function alterarTicket(id: string, patch: Record<string, unknown>) {
    try {
      await pedir(`/admin/tickets/${id}`, { metodo: "PATCH", corpo: patch });
      carregar();
      if (ticketAberto?.id === id) {
        const t = tickets.find((x) => x.id === id);
        if (t) setTicketAberto({ ...t, ...patch } as Ticket);
      }
    } catch (e: any) {
      setMsg(e?.message ?? "Erro ao actualizar ticket.");
    }
  }

  async function criarArtigo() {
    setMsg(null);
    try {
      await pedir("/admin/ajuda/artigos", { metodo: "POST", corpo: novoArtigo });
      setMsg("Artigo criado.");
      setNovoArtigo({ titulo: "", conteudo: "", descricao: "", estado: "rascunho", modulo: "", versaoSistema: "1.0.0", autor: "FS TRADING" });
      carregar();
    } catch (e: any) {
      setMsg(e?.message ?? "Erro ao criar artigo.");
    }
  }

  async function exportar(rota: string, nome: string) {
    try {
      const sessao = JSON.parse(localStorage.getItem("farmgest.sessao") || sessionStorage.getItem("farmgest.sessao") || "null");
      const r = await fetch(`/api${rota}`, { headers: sessao ? { Authorization: `Bearer ${sessao.token}` } : {} });
      if (!r.ok) throw new Error("Falha ao exportar.");
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = nome; a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setMsg(e?.message ?? "Erro ao exportar.");
    }
  }

  async function guardarArtigo() {
    if (!artigoEdit) return;
    setMsg(null);
    try {
      await pedir(`/admin/ajuda/artigos/${artigoEdit.id}`, { metodo: "PATCH", corpo: { titulo: artigoEdit.titulo, descricao: artigoEdit.descricao, conteudo: artigoEdit.conteudo, estado: artigoEdit.estado, modulo: artigoEdit.modulo, versaoSistema: artigoEdit.versao_sistema } });
      setMsg("Artigo actualizado.");
      setArtigoEdit(null);
      carregar();
    } catch (e: any) {
      setMsg(e?.message ?? "Erro ao actualizar artigo.");
    }
  }

  return (
    <div className="p-6 space-y-6">
      <h1 className="text-2xl font-bold text-green-900">Centro de Apoio — FS TRADING</h1>
      <div className="bg-amber-50 border border-amber-200 rounded p-3 text-sm text-amber-800">
        <strong>Em desenvolvimento:</strong> painel de melhoria contínua, exportação PDF/Excel (disponível em CSV), gestão de vídeos/tutoriais e notas internas avançadas. Apenas as secções abaixo estão operacionais.
      </div>
      {msg && <p className="text-sm text-green-700">{msg}</p>}

      <section className="bg-white border rounded p-4">
        <h2 className="font-semibold mb-2">Tickets recebidos</h2>
        <div className="space-y-2">
          {tickets.map((t) => (
            <div key={t.id} className="border rounded">
              <div className="p-3 flex items-center justify-between cursor-pointer" onClick={() => abrirTicket(t)}>
                <div>
                  <div className="font-medium">{t.numero} — {t.assunto}</div>
                  <div className="text-xs text-gray-500">{t.empresa_id} · {t.categoria} · {t.prioridade} · {t.estado}</div>
                </div>
                <select value={t.estado} onClick={(e) => e.stopPropagation()} onChange={(e) => alterarTicket(t.id, { estado: e.target.value })} className="border rounded px-2 py-1">
                  {["aberto","recebido","em_analise","em_atendimento","aguarda_cliente","resolvido","encerrado"].map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              {ticketAberto?.id === t.id && (
                <div className="border-t p-3 space-y-3 bg-gray-50">
                  <p className="text-sm">{ticketAberto.descricao}</p>
                  <div className="flex items-center gap-2">
                    <label className="text-sm">Técnico:</label>
                    <select value={ticketAberto.responsavel_id ?? ""} onChange={(e) => alterarTicket(t.id, { responsavelId: e.target.value || null })} className="border rounded px-2 py-1 text-sm">
                      <option value="">— não atribuído —</option>
                      {tecnicos.map((tec) => <option key={tec.id} value={tec.id}>{tec.nome}</option>)}
                    </select>
                  </div>
                  <div className="space-y-2">
                    <div className="text-sm font-medium">Anexos</div>
                    {anexos.length === 0 && <p className="text-xs text-gray-500">Sem anexos.</p>}
                    <ul className="text-sm space-y-1">
                      {anexos.map((a) => (
                        <li key={a.id} className="flex items-center justify-between border rounded px-2 py-1">
                          <span>{a.nome} {a.tamanho ? `(${a.tamanho} B)` : ""}</span>
                          <button onClick={() => descarregarAnexoAdmin(a.id, a.nome)} className="text-green-700 text-xs">Descarregar</button>
                        </li>
                      ))}
                    </ul>
                    {respostas.map((r) => (
                      <div key={r.id} className={`text-sm p-2 rounded ${r.interno ? "bg-yellow-50 border border-yellow-200" : "bg-white border"}`}>
                        <div className="text-xs text-gray-500">{r.utilizador_nome} · {r.criado_em}{r.interno ? " · interno" : ""}</div>
                        <div>{r.mensagem}</div>
                      </div>
                    ))}
                  </div>
                  <textarea className="border rounded px-3 py-2 w-full text-sm" rows={3} placeholder="Resposta" value={novaResposta} onChange={(e) => setNovaResposta(e.target.value)} />
                  <div className="flex items-center gap-3">
                    <label className="text-sm flex items-center gap-1"><input type="checkbox" checked={interno} onChange={(e) => setInterno(e.target.checked)} /> Nota interna</label>
                    <button onClick={responder} className="bg-green-700 text-white px-3 py-1 rounded text-sm">Enviar</button>
                  </div>
                </div>
              )}
            </div>
          ))}
          {tickets.length === 0 && <p className="text-gray-500 text-sm">Sem tickets.</p>}
        </div>
      </section>

      <section className="bg-white border rounded p-4 space-y-3">
        <h2 className="font-semibold">Criar artigo da base de conhecimento</h2>
        {msg && <p className="text-sm text-green-700">{msg}</p>}
        <input className="border rounded px-3 py-2 w-full" placeholder="Título" value={novoArtigo.titulo} onChange={(e) => setNovoArtigo({ ...novoArtigo, titulo: e.target.value })} />
        <input className="border rounded px-3 py-2 w-full" placeholder="Descrição" value={novoArtigo.descricao} onChange={(e) => setNovoArtigo({ ...novoArtigo, descricao: e.target.value })} />
        <textarea className="border rounded px-3 py-2 w-full" rows={6} placeholder="Conteúdo" value={novoArtigo.conteudo} onChange={(e) => setNovoArtigo({ ...novoArtigo, conteudo: e.target.value })} />
        <div className="flex gap-2">
          <input className="border rounded px-3 py-2" placeholder="Módulo" value={novoArtigo.modulo} onChange={(e) => setNovoArtigo({ ...novoArtigo, modulo: e.target.value })} />
          <select className="border rounded px-3 py-2" value={novoArtigo.estado} onChange={(e) => setNovoArtigo({ ...novoArtigo, estado: e.target.value })}>
            {["rascunho","em_revisao","publicado","arquivado"].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <button onClick={criarArtigo} className="bg-green-700 text-white px-4 py-2 rounded">Criar artigo</button>
      </section>

      <section className="bg-white border rounded p-4 space-y-2">
        <h2 className="font-semibold mb-2">Artigos existentes (editar)</h2>
        {artigos.map((a) => (
          <div key={a.id} className="border rounded p-3 space-y-2">
            {artigoEdit?.id === a.id ? (
              <>
                <input className="border rounded px-3 py-2 w-full" value={artigoEdit.titulo} onChange={(e) => setArtigoEdit({ ...artigoEdit, titulo: e.target.value })} />
                <input className="border rounded px-3 py-2 w-full" value={artigoEdit.descricao ?? ""} onChange={(e) => setArtigoEdit({ ...artigoEdit, descricao: e.target.value })} />
                <textarea className="border rounded px-3 py-2 w-full" rows={5} value={artigoEdit.conteudo} onChange={(e) => setArtigoEdit({ ...artigoEdit, conteudo: e.target.value })} />
                <div className="flex gap-2">
                  <input className="border rounded px-3 py-2" value={artigoEdit.modulo ?? ""} onChange={(e) => setArtigoEdit({ ...artigoEdit, modulo: e.target.value })} placeholder="Módulo" />
                  <select className="border rounded px-3 py-2" value={artigoEdit.estado} onChange={(e) => setArtigoEdit({ ...artigoEdit, estado: e.target.value })}>
                    {["rascunho","em_revisao","publicado","arquivado"].map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <button onClick={guardarArtigo} className="bg-green-700 text-white px-3 py-1 rounded text-sm">Guardar</button>
                  <button onClick={() => setArtigoEdit(null)} className="border px-3 py-1 rounded text-sm">Cancelar</button>
                </div>
              </>
            ) : (
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-medium">{a.titulo}</div>
                  <div className="text-xs text-gray-500">{a.estado} · {a.modulo ?? "—"}</div>
                </div>
                <button onClick={() => setArtigoEdit(a)} className="border px-3 py-1 rounded text-sm">Editar</button>
              </div>
            )}
          </div>
        ))}
        {artigos.length === 0 && <p className="text-gray-500 text-sm">Sem artigos.</p>}
      </section>

      <section className="bg-white border rounded p-4 space-y-2">
        <h2 className="font-semibold mb-2">Exportações</h2>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => exportar("/admin/export/tickets", "lugafarma-tickets.csv")} className="border px-3 py-1 rounded text-sm">Tickets (CSV)</button>
          <button onClick={() => exportar("/admin/export/avaliacoes/suporte", "lugafarma-avaliacoes-suporte.csv")} className="border px-3 py-1 rounded text-sm">Avaliações Suporte (CSV)</button>
          <button onClick={() => exportar("/admin/export/avaliacoes/lugafarma", "lugafarma-avaliacoes-lugafarma.csv")} className="border px-3 py-1 rounded text-sm">Avaliações LUGAFARMA (CSV)</button>
        </div>
      </section>

      <section className="bg-white border rounded p-4 space-y-2">
        <h2 className="font-semibold mb-2">Avisos do sistema</h2>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input value={novoAviso.titulo} onChange={(e) => setNovoAviso({ ...novoAviso, titulo: e.target.value })} placeholder="Título" className="border rounded px-2 py-1 text-sm flex-1" />
          <select value={novoAviso.tipo} onChange={(e) => setNovoAviso({ ...novoAviso, tipo: e.target.value })} className="border rounded px-2 py-1 text-sm">
            <option value="info">Info</option>
            <option value="manutencao">Manutenção</option>
            <option value="incidente">Incidente</option>
          </select>
        </div>
        <textarea value={novoAviso.conteudo} onChange={(e) => setNovoAviso({ ...novoAviso, conteudo: e.target.value })} placeholder="Conteúdo" className="border rounded px-2 py-1 text-sm w-full" rows={2} />
        <button onClick={criarAviso} className="border px-3 py-1 rounded text-sm">Criar aviso</button>
        <ul className="divide-y text-sm">
          {avisos.map((a) => (
            <li key={a.id} className="py-2 flex items-center justify-between gap-2">
              <span className={a.ativo ? "" : "opacity-50 line-through"}>{a.titulo}</span>
              <button onClick={() => alternarAviso(a.id, !!a.ativo)} className="border px-2 py-0.5 rounded text-xs">{a.ativo ? "Desactivar" : "Activar"}</button>
            </li>
          ))}
        </ul>
      </section>

      <section className="bg-white border rounded p-4">
        <h2 className="font-semibold mb-2">Qualidade — Suporte</h2>
        {qualidade ? (
          <div className="text-sm space-y-1">
            <div>Total de avaliações: {qualidade.total}</div>
            <div>Média geral: {qualidade.media_geral ?? "Sem avaliações disponíveis"}</div>
          </div>
        ) : <p className="text-gray-500 text-sm">Sem dados.</p>}
      </section>

      <section className="bg-white border rounded p-4">
        <h2 className="font-semibold mb-2">Qualidade — LUGAFARMA</h2>
        {avaliacoes ? (
          <div className="text-sm space-y-1">
            <div>Total de avaliações: {avaliacoes.total}</div>
            <div>NPS: {avaliacoes.nps ?? "Sem avaliações disponíveis"}</div>
            <div>Satisfação geral média: {avaliacoes.medias?.sg ?? "Sem avaliações disponíveis"}</div>
          </div>
        ) : <p className="text-gray-500 text-sm">Sem dados.</p>}
      </section>
    </div>
  );
}
