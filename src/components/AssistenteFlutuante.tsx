import { useState } from "react";
import { MessageCircle, Send, X, Sparkles } from "lucide-react";
import { useAuth } from "../lib/auth";
import { pedir } from "../lib/api";
import { cn } from "./ui";

interface Fonte { id: string; titulo: string }
interface Mensagem { role: "user" | "assistant"; content: string; fontes?: Fonte[] }

export default function AssistenteFlutuante() {
  const { temPermissao } = useAuth();
  const [aberto, setAberto] = useState(false);
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [input, setInput] = useState("");
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  if (!temPermissao("ia:ler")) return null;

  async function enviar() {
    const texto = input.trim();
    if (!texto || carregando) return;
    const novas: Mensagem[] = [...mensagens, { role: "user", content: texto }];
    setMensagens(novas);
    setInput("");
    setCarregando(true);
    setErro(null);
    try {
      const r = await pedir<{ dados: { resposta: string; fontes: Fonte[] } }>(
        "/ia/chat",
        { metodo: "POST", corpo: { mensagens: novas } },
      );
      setMensagens([...novas, { role: "assistant", content: r.dados.resposta, fontes: r.dados.fontes }]);
    } catch (e: any) {
      setErro(e?.message ?? "Não foi possível obter resposta.");
    } finally {
      setCarregando(false);
    }
  }

  return (
    <>
      {!aberto && (
        <button
          type="button"
          onClick={() => setAberto(true)}
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full bg-gradient-to-br from-navy-700 to-sky-500 px-4 py-3 text-sm font-semibold text-white shadow-pop transition hover:brightness-110"
          aria-label="Abrir LUGAFARMA AI"
        >
          <Sparkles className="h-4 w-4" />
          LUGAFARMA AI
        </button>
      )}

      {aberto && (
        <div className="fixed bottom-5 right-5 z-50 flex h-[480px] w-[360px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-pop">
          <div className="flex items-center justify-between border-b border-line bg-gradient-to-r from-navy-900 to-sky-600 px-4 py-3 text-white">
            <div className="flex items-center gap-2">
              <MessageCircle className="h-4 w-4" />
              <span className="text-sm font-semibold">LUGAFARMA AI</span>
            </div>
            <button type="button" onClick={() => setAberto(false)} aria-label="Fechar" className="rounded-md p-1 hover:bg-white/20">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="scroll-suave flex-1 space-y-2 overflow-y-auto px-3 py-3">
            {mensagens.length === 0 && (
              <p className="text-xs text-muted">Pergunte sobre stock, validades, vendas, procedimentos…</p>
            )}
            {mensagens.map((m, i) => (
              <div
                key={i}
                className={cn(
                  "rounded-lg px-3 py-2 text-xs",
                  m.role === "user" ? "ml-6 bg-sky-50 text-content dark:bg-sky-500/10" : "mr-6 bg-surface-2 text-content",
                )}
              >
                <div className="whitespace-pre-wrap">{m.content}</div>
                {m.role === "assistant" && m.fontes && m.fontes.length > 0 && (
                  <div className="mt-1 text-[10px] text-faint">Fontes: {m.fontes.map((f) => f.titulo).join(", ")}</div>
                )}
              </div>
            ))}
            {carregando && <div className="text-xs text-muted">A processar...</div>}
            {erro && <div className="text-xs text-alert-600">{erro}</div>}
          </div>

          <div className="flex items-center gap-2 border-t border-line px-3 py-2">
            <input
              className="flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-content focus:border-sky-400 focus:outline-none"
              placeholder="Escreva a sua pergunta..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void enviar(); }}
              disabled={carregando}
            />
            <button
              type="button"
              onClick={() => void enviar()}
              disabled={carregando || !input.trim()}
              className="rounded-lg bg-sky-500 p-2 text-white transition hover:brightness-110 disabled:opacity-50"
              aria-label="Enviar"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
