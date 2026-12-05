import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { pedir } from "../lib/api";
import EmailOficial from "../components/EmailOficial";

interface Categoria { id: string; nome: string; descricao?: string; ordem: number }
interface Artigo { id: string; categoria_id?: string; titulo: string; descricao?: string; palavras_chave?: string; modulo?: string; versao_sistema?: string; autor?: string; actualizado_em?: string }
interface ArtigoCompleto extends Artigo { conteudo: string; relacionados?: Artigo[] }
interface Anexo { id: string; nome: string; tipo?: string; tamanho?: number; criado_em?: string }

export default function Ajuda() {
  const [params] = useSearchParams();
  const moduloContexto = params.get("modulo") || "";
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [artigos, setArtigos] = useState<Artigo[]>([]);
  const [busca, setBusca] = useState("");
  const [categoriaActiva, setCategoriaActiva] = useState<string | null>(null);
  const [artigoAberto, setArtigoAberto] = useState<ArtigoCompleto | null>(null);
  const [estado, setEstado] = useState<any>(null);
  const [ticketForm, setTicketForm] = useState({ categoria: "outro", assunto: "", descricao: "", prioridade: "media", modulo: "" });
  const [ticketMsg, setTicketMsg] = useState<string | null>(null);
  const [nps, setNps] = useState<number | "">("");
  const [avaliacaoMsg, setAvaliacaoMsg] = useState<string | null>(null);
  const [perguntaAssistente, setPerguntaAssistente] = useState("");
  const [assistenteResposta, setAssistenteResposta] = useState<string | null>(null);
  const [assistenteArtigos, setAssistenteArtigos] = useState<{ id: string; titulo: string; trecho: string }[]>([]);
  const [assistenteCarregando, setAssistenteCarregando] = useState(false);
  const [ticketsFarmacia, setTicketsFarmacia] = useState<{ id: string; numero: string; assunto: string; estado: string }[]>([]);
  const [anexosPorTicket, setAnexosPorTicket] = useState<Record<string, Anexo[]>>({});
  const [anexoFicheiro, setAnexoFicheiro] = useState<File | null>(null);
  const [anexoTicketId, setAnexoTicketId] = useState<string | null>(null);
  const [anexoMsg, setAnexoMsg] = useState<string | null>(null);

  async function carregar() {
    try {
      const c = await pedir<{ dados: Categoria[] }>("/ajuda/categorias");
      setCategorias(c.dados || []);
      const qs = new URLSearchParams();
      if (busca) qs.set("q", busca);
      if (categoriaActiva) qs.set("categoria", categoriaActiva);
      if (moduloContexto) qs.set("modulo", moduloContexto);
      const a = await pedir<{ dados: Artigo[] }>(`/ajuda/artigos${qs.toString() ? `?${qs.toString()}` : ""}`);
      setArtigos(a.dados || []);
      const e = await pedir<{ dados: any }>("/estado");
      setEstado(e.dados);
      try {
        const ts = await pedir<{ dados: { id: string; numero: string; assunto: string; estado: string }[] }>("/suporte/tickets");
        setTicketsFarmacia(ts.dados || []);
      } catch {
        setTicketsFarmacia([]);
      }
    } catch {
      /* silencioso */
    }
  }

  useEffect(() => { carregar(); }, [busca, categoriaActiva, moduloContexto]);

  async function abrirArtigo(id: string) {
    try {
      const r = await pedir<{ dados: ArtigoCompleto }>(`/ajuda/artigos/${id}`);
      setArtigoAberto(r.dados);
    } catch {
      setArtigoAberto(null);
    }
  }

  async function abrirTicket() {
    setTicketMsg(null);
    try {
      const r = await pedir<{ dados: { numero: string } }>("/suporte/tickets", { metodo: "POST", corpo: ticketForm });
      setTicketMsg(`Pedido criado: ${r.dados.numero}`);
      setTicketForm({ categoria: "outro", assunto: "", descricao: "", prioridade: "media", modulo: "" });
    } catch (e: any) {
      setTicketMsg(e?.message ?? "Não foi possível criar o pedido.");
    }
  }

  async function enviarAvaliacao() {
    setAvaliacaoMsg(null);
    try {
      await pedir("/avaliacoes/lugafarma", { metodo: "POST", corpo: { npsScore: nps === "" ? null : nps, satisfacao_geral: null } });
      setAvaliacaoMsg("Obrigado por avaliar o LUGAFARMA. A sua opinião ajuda-nos a melhorar continuamente a plataforma.");
    } catch (e: any) {
      setAvaliacaoMsg(e?.message ?? "Não foi possível enviar a avaliação.");
    }
  }

  async function carregarAnexos(ticketId: string) {
    try {
      const r = await pedir<{ dados: Anexo[] }>(`/suporte/tickets/${ticketId}/anexos`);
      setAnexosPorTicket((prev) => ({ ...prev, [ticketId]: r.dados || [] }));
    } catch {
      setAnexosPorTicket((prev) => ({ ...prev, [ticketId]: [] }));
    }
  }

  function paraBase64(ficheiro: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const leitor = new FileReader();
      leitor.onload = () => {
        const res = String(leitor.result || "");
        const idx = res.indexOf(",");
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      leitor.onerror = () => reject(leitor.error);
      leitor.readAsDataURL(ficheiro);
    });
  }

  async function enviarAnexo(ticketId: string) {
    setAnexoMsg(null);
    if (!anexoFicheiro) { setAnexoMsg("Seleccione um ficheiro."); return; }
    try {
      const dadosBase64 = await paraBase64(anexoFicheiro);
      await pedir(`/suporte/tickets/${ticketId}/anexos`, { metodo: "POST", corpo: { nome: anexoFicheiro.name, tipo: anexoFicheiro.type, dadosBase64 } });
      setAnexoFicheiro(null);
      setAnexoTicketId(null);
      await carregarAnexos(ticketId);
      setAnexoMsg("Anexo enviado.");
    } catch (e: any) {
      setAnexoMsg(e?.message ?? "Não foi possível enviar o anexo.");
    }
  }

  async function descarregarAnexo(ticketId: string, anexoId: string, nome: string) {
    try {
      const r = await pedir<{ dados: { nome: string; tipo?: string; dadosBase64: string } }>(`/suporte/tickets/${ticketId}/anexos/${anexoId}`);
      const bin = atob(r.dados.dadosBase64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const blob = new Blob([arr], { type: r.dados.tipo || "application/octet-stream" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = nome; a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setAnexoMsg(e?.message ?? "Não foi possível descarregar o anexo.");
    }
  }

  async function perguntarAssistente() {
    if (!perguntaAssistente.trim()) return;
    setAssistenteCarregando(true);
    setAssistenteResposta(null);
    setAssistenteArtigos([]);
    try {
      const r = await pedir<{ dados: { resposta: string; artigos: { id: string; titulo: string; trecho: string }[] } }>("/ajuda/assistente", { metodo: "POST", corpo: { pergunta: perguntaAssistente, modulo: moduloContexto || undefined } });
      setAssistenteResposta(r.dados.resposta);
      setAssistenteArtigos(r.dados.artigos || []);
    } catch (e: any) {
      setAssistenteResposta(e?.message ?? "Não foi possível obter resposta.");
    } finally {
      setAssistenteCarregando(false);
    }
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <h1 className="text-2xl font-bold text-green-900">Centro de Apoio LUGAFARMA</h1>
      <p className="text-gray-600">Aprenda, encontre respostas e contacte a equipa de assistência técnica da FS TRADING.</p>
      <div className="rounded-lg border border-green-200 bg-white p-4">
        <p className="text-sm font-semibold text-green-900">Contacto oficial da LUGAFARMA</p>
        <p className="mt-1 text-xs text-gray-600">
          Para assuntos de suporte, demonstração ou informação institucional. O botão abre o seu programa de email;
          esta página não envia mensagens automaticamente.
        </p>
        <EmailOficial className="mt-3" />
      </div>
      {moduloContexto && <p className="text-sm text-green-700">Contexto: {moduloContexto}</p>}
      <div className="bg-amber-50 border border-amber-200 rounded p-3 text-sm text-amber-800">
        <strong>Em desenvolvimento:</strong> notificações por e-mail, percursos de formação, tutoriais em vídeo e exportação PDF/Excel (disponível em CSV). As funcionalidades acima listadas não estão disponíveis nesta versão.
      </div>

      <div className="flex gap-2">
        <input className="border rounded px-3 py-2 flex-1" placeholder="Pesquisar artigos, módulos, palavras-chave..." value={busca} onChange={(e) => setBusca(e.target.value)} />
      </div>

      {estado && (
        <div className="bg-white border rounded p-4">
          <h2 className="font-semibold mb-2">Estado dos serviços</h2>
          <ul className="text-sm space-y-1">
            <li>Aplicação: {estado.aplicacao}</li>
            <li>Autenticação: {estado.autenticacao}</li>
            <li>Base de dados: {estado.base_dados}</li>
            <li>Sincronização: {estado.sincronizacao}</li>
            <li>Integrações: {estado.integracoes}</li>
          </ul>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <aside className="md:col-span-1 space-y-2">
          <button onClick={() => setCategoriaActiva(null)} className={`block w-full text-left px-3 py-2 rounded ${categoriaActiva === null ? "bg-green-100" : "hover:bg-gray-100"}`}>Todas as categorias</button>
          {categorias.map((c) => (
            <button key={c.id} onClick={() => setCategoriaActiva(c.id)} className={`block w-full text-left px-3 py-2 rounded ${categoriaActiva === c.id ? "bg-green-100" : "hover:bg-gray-100"}`}>
              {c.nome}
            </button>
          ))}
        </aside>
        <main className="md:col-span-3 space-y-3">
          {artigoAberto ? (
            <div className="bg-white border rounded p-4 space-y-3">
              <button onClick={() => setArtigoAberto(null)} className="text-sm text-green-700">← Voltar</button>
              <h2 className="text-xl font-bold">{artigoAberto.titulo}</h2>
              {artigoAberto.descricao && <p className="text-gray-600">{artigoAberto.descricao}</p>}
              <div className="whitespace-pre-wrap text-sm">{artigoAberto.conteudo}</div>
              {artigoAberto.relacionados && artigoAberto.relacionados.length > 0 && (
                <div>
                  <h3 className="font-semibold mt-3">Artigos relacionados</h3>
                  <ul className="list-disc pl-5 text-sm">
                    {artigoAberto.relacionados.map((r) => (
                      <li key={r.id} className="cursor-pointer text-green-700" onClick={() => abrirArtigo(r.id)}>{r.titulo}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            artigos.map((a) => (
              <div key={a.id} className="bg-white border rounded p-4 cursor-pointer hover:shadow" onClick={() => abrirArtigo(a.id)}>
                <h3 className="font-semibold text-green-800">{a.titulo}</h3>
                {a.descricao && <p className="text-sm text-gray-600">{a.descricao}</p>}
                {a.modulo && <span className="text-xs text-gray-500">Módulo: {a.modulo}</span>}
              </div>
            ))
          )}
          {!artigoAberto && artigos.length === 0 && <p className="text-gray-500">Sem artigos publicados.</p>}
        </main>
      </div>

      {/* Assistente */}
      <section className="bg-white border rounded p-4 space-y-3">
        <h2 className="font-semibold">Assistente de suporte</h2>
        <p className="text-sm text-gray-600">Pergunte em linguagem natural. As respostas baseiam-se na base de conhecimento.</p>
        <div className="flex gap-2">
          <input className="border rounded px-3 py-2 flex-1" placeholder="Ex.: como faço uma venda no POS?" value={perguntaAssistente} onChange={(e) => setPerguntaAssistente(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") perguntarAssistente(); }} />
          <button onClick={perguntarAssistente} disabled={assistenteCarregando} className="bg-green-700 text-white px-4 py-2 rounded disabled:opacity-50">{assistenteCarregando ? "A procurar..." : "Perguntar"}</button>
        </div>
        {assistenteResposta && <div className="bg-gray-50 border rounded p-3 text-sm whitespace-pre-wrap">{assistenteResposta}</div>}
        {assistenteArtigos.length > 0 && (
          <ul className="list-disc pl-5 text-sm space-y-1">
            {assistenteArtigos.map((a) => (
              <li key={a.id} className="cursor-pointer text-green-700" onClick={() => abrirArtigo(a.id)}>{a.titulo}</li>
            ))}
          </ul>
        )}
      </section>

      {/* Tickets */}
      <section className="bg-white border rounded p-4 space-y-3">
        <h2 className="font-semibold">Abrir pedido de assistência</h2>
        {ticketMsg && <p className="text-sm text-green-700">{ticketMsg}</p>}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <select className="border rounded px-3 py-2" value={ticketForm.categoria} onChange={(e) => setTicketForm({ ...ticketForm, categoria: e.target.value })}>
            {["acesso","pos","stock","faturacao","compras","rh","relatorios","outro"].map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select className="border rounded px-3 py-2" value={ticketForm.prioridade} onChange={(e) => setTicketForm({ ...ticketForm, prioridade: e.target.value })}>
            {["baixa","media","alta","critica"].map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <input className="border rounded px-3 py-2 md:col-span-2" placeholder="Assunto" value={ticketForm.assunto} onChange={(e) => setTicketForm({ ...ticketForm, assunto: e.target.value })} />
          <input className="border rounded px-3 py-2 md:col-span-2" placeholder="Módulo afectado" value={ticketForm.modulo} onChange={(e) => setTicketForm({ ...ticketForm, modulo: e.target.value })} />
          <textarea className="border rounded px-3 py-2 md:col-span-2" rows={4} placeholder="Descrição do problema" value={ticketForm.descricao} onChange={(e) => setTicketForm({ ...ticketForm, descricao: e.target.value })} />
        </div>
        <button onClick={abrirTicket} className="bg-green-700 text-white px-4 py-2 rounded">Enviar pedido</button>
      </section>

      {/* Meus pedidos */}
      <section className="bg-white border rounded p-4 space-y-3">
        <h2 className="font-semibold">Meus pedidos de assistência</h2>
        {anexoMsg && <p className="text-sm text-green-700">{anexoMsg}</p>}
        {ticketsFarmacia.length === 0 && <p className="text-gray-500 text-sm">Sem pedidos.</p>}
        {ticketsFarmacia.map((t) => (
          <div key={t.id} className="border rounded p-3 space-y-2">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-medium">{t.numero} — {t.assunto}</div>
                <div className="text-xs text-gray-500">{t.estado}</div>
              </div>
              <button onClick={() => carregarAnexos(t.id)} className="text-sm text-green-700">Ver anexos</button>
            </div>
            {anexosPorTicket[t.id] && (
              <div className="space-y-2">
                <ul className="text-sm space-y-1">
                  {anexosPorTicket[t.id].map((a) => (
                    <li key={a.id} className="flex items-center justify-between border rounded px-2 py-1">
                      <span>{a.nome} {a.tamanho ? `(${a.tamanho} B)` : ""}</span>
                      <button onClick={() => descarregarAnexo(t.id, a.id, a.nome)} className="text-green-700 text-xs">Descarregar</button>
                    </li>
                  ))}
                  {anexosPorTicket[t.id].length === 0 && <li className="text-gray-500">Sem anexos.</li>}
                </ul>
                <div className="flex items-center gap-2">
                  <input type="file" onChange={(e) => { setAnexoFicheiro(e.target.files?.[0] || null); setAnexoTicketId(t.id); }} className="text-sm" />
                  <button onClick={() => enviarAnexo(t.id)} disabled={anexoTicketId !== t.id || !anexoFicheiro} className="bg-green-700 text-white px-3 py-1 rounded text-sm disabled:opacity-50">Anexar</button>
                </div>
              </div>
            )}
          </div>
        ))}
      </section>

      {/* Avaliação */}
      <section className="bg-white border rounded p-4 space-y-3">
        <h2 className="font-semibold">Avalie o LUGAFARMA</h2>
        {avaliacaoMsg && <p className="text-sm text-green-700">{avaliacaoMsg}</p>}
        <label className="block text-sm">Probabilidade de recomendar o LUGAFARMA a outra farmácia (0-10)</label>
        <input type="number" min={0} max={10} className="border rounded px-3 py-2" value={nps} onChange={(e) => setNps(e.target.value === "" ? "" : Number(e.target.value))} />
        <button onClick={enviarAvaliacao} className="bg-green-700 text-white px-4 py-2 rounded">Enviar avaliação</button>
      </section>
    </div>
  );
}
