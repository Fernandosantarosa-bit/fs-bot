import { useState } from "react";
import { pedir } from "../lib/api";

interface Fonte { id: string; titulo: string }
interface Mensagem { role: "user" | "assistant"; content: string; fontes?: Fonte[]; modelo?: string; gerado?: boolean; aviso?: string }

export default function AssistenteIA() {
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [input, setInput] = useState("");
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar() {
    const texto = input.trim();
    if (!texto || carregando) return;
    const novas: Mensagem[] = [...mensagens, { role: "user", content: texto }];
    setMensagens(novas);
    setInput("");
    setCarregando(true);
    setErro(null);
    try {
      const r = await pedir<{ dados: { resposta: string; fontes: Fonte[]; modelo: string; gerado: boolean; aviso?: string } }>(
        "/ia/chat",
        { metodo: "POST", corpo: { mensagens: novas, modulo: "assistente" } },
      );
      setMensagens([...novas, { role: "assistant", content: r.dados.resposta, fontes: r.dados.fontes, modelo: r.dados.modelo, gerado: r.dados.gerado, aviso: r.dados.aviso }]);
    } catch (e: any) {
      setErro(e?.message ?? "Não foi possível obter resposta.");
    } finally {
      setCarregando(false);
    }
  }

  function copiar(texto: string) {
    try { navigator.clipboard.writeText(texto); } catch { /* ignore */ }
  }

  function novaConversa() {
    setMensagens([]);
    setErro(null);
  }

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-green-900">LUGAFARMA AI — Assistente Universal</h1>
        <button onClick={novaConversa} className="border px-3 py-1 rounded text-sm">Nova conversa</button>
      </div>
      <p className="text-sm text-gray-600">
        Assistente inteligente da plataforma. As respostas baseiam-se na base de conhecimento interna e, quando configurado, num modelo de IA generativa.
      </p>

      <div className="bg-white border rounded p-4 min-h-[400px] max-h-[60vh] overflow-y-auto space-y-3">
        {mensagens.length === 0 && (
          <p className="text-gray-500 text-sm">Faça uma pergunta para começar.</p>
        )}
        {mensagens.map((m, i) => (
          <div key={i} className={`p-3 rounded ${m.role === "user" ? "bg-green-50 ml-8" : "bg-gray-50 mr-8"}`}>
            <div className="text-xs text-gray-500 mb-1">{m.role === "user" ? "Você" : "LUGAFARMA AI"}</div>
            <div className="whitespace-pre-wrap text-sm">{m.content}</div>
            {m.role === "assistant" && (
              <div className="mt-2 flex items-center gap-2">
                <button onClick={() => copiar(m.content)} className="text-xs text-green-700">Copiar</button>
                {m.modelo && <span className="text-xs text-gray-400">modelo: {m.modelo}{m.gerado === false ? " (sem geração)" : ""}</span>}
              </div>
            )}
            {m.role === "assistant" && m.fontes && m.fontes.length > 0 && (
              <div className="mt-2 text-xs text-gray-500">
                Fontes: {m.fontes.map((f) => f.titulo).join(", ")}
              </div>
            )}
            {m.role === "assistant" && m.aviso && (
              <div className="mt-2 text-xs text-amber-700">{m.aviso}</div>
            )}
          </div>
        ))}
        {carregando && <div className="text-sm text-gray-500">A processar...</div>}
      </div>

      {erro && <p className="text-sm text-red-600">{erro}</p>}

      <div className="flex gap-2">
        <input
          className="border rounded px-3 py-2 flex-1"
          placeholder="Pergunte qualquer coisa..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") enviar(); }}
          disabled={carregando}
        />
        <button onClick={enviar} disabled={carregando || !input.trim()} className="bg-green-700 text-white px-4 py-2 rounded disabled:opacity-50">
          Enviar
        </button>
      </div>
    </div>
  );
}
