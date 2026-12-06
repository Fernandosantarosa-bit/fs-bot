import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { CornerDownLeft, Loader2, Search } from "lucide-react";
import { pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { NAVEGACAO } from "../lib/navegacao";
import { cn } from "./ui";

interface ItemResultado {
  id: string;
  titulo: string;
  detalhe: string;
  rota: string;
  grupo: string;
}

interface RespostaPesquisa {
  grupos: { modulo: string; rota: string; itens: { id: string; titulo: string; detalhe?: string }[] }[];
}

export default function PaletaComandos({ aberta, onFechar }: { aberta: boolean; onFechar: () => void }) {
  const navegar = useNavigate();
  const { temPermissao } = useAuth();
  const entrada = useRef<HTMLInputElement>(null);
  const [termo, setTermo] = useState("");
  const [resultados, setResultados] = useState<ItemResultado[]>([]);
  const [aPesquisar, setAPesquisar] = useState(false);
  const [activo, setActivo] = useState(0);

  const modulos = useMemo<ItemResultado[]>(
    () =>
      NAVEGACAO.flatMap((grupo) => grupo.itens)
        .filter((item) => temPermissao(item.permissao))
        .map((item) => ({
          id: `modulo-${item.para}`,
          titulo: item.etiqueta,
          detalhe: "Ir para o módulo",
          rota: item.para,
          grupo: "Navegação",
        })),
    [temPermissao],
  );

  const modulosFiltrados = useMemo(() => {
    const alvo = termo.trim().toLowerCase();
    if (!alvo) return modulos.slice(0, 6);
    return modulos.filter((modulo) => modulo.titulo.toLowerCase().includes(alvo)).slice(0, 5);
  }, [modulos, termo]);

  useEffect(() => {
    if (!aberta) return;
    setTermo("");
    setResultados([]);
    setActivo(0);
    window.setTimeout(() => entrada.current?.focus(), 40);
  }, [aberta]);

  useEffect(() => {
    if (!aberta) return;
    const alvo = termo.trim();
    if (alvo.length < 2) {
      setResultados([]);
      return;
    }
    let cancelado = false;
    setAPesquisar(true);
    const temporizador = window.setTimeout(async () => {
      try {
        const resposta = await pedir<RespostaPesquisa>(`/pesquisa?q=${encodeURIComponent(alvo)}`);
        if (cancelado) return;
        setResultados(
          resposta.grupos.flatMap((grupo) =>
            grupo.itens.map((item) => ({
              id: item.id,
              titulo: item.titulo,
              detalhe: item.detalhe ?? "",
              rota: grupo.rota,
              grupo: grupo.modulo,
            })),
          ),
        );
        setActivo(0);
      } catch {
        if (!cancelado) setResultados([]);
      } finally {
        if (!cancelado) setAPesquisar(false);
      }
    }, 220);
    return () => {
      cancelado = true;
      window.clearTimeout(temporizador);
    };
  }, [termo, aberta]);

  const itens = useMemo(() => [...modulosFiltrados, ...resultados], [modulosFiltrados, resultados]);

  useEffect(() => {
    if (!aberta) return;
    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") {
        evento.preventDefault();
        onFechar();
      } else if (evento.key === "ArrowDown") {
        evento.preventDefault();
        setActivo((indice) => (itens.length === 0 ? 0 : (indice + 1) % itens.length));
      } else if (evento.key === "ArrowUp") {
        evento.preventDefault();
        setActivo((indice) => (itens.length === 0 ? 0 : (indice - 1 + itens.length) % itens.length));
      } else if (evento.key === "Enter" && itens[activo]) {
        evento.preventDefault();
        navegar(itens[activo].rota);
        onFechar();
      }
    };
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [aberta, itens, activo, navegar, onFechar]);

  if (!aberta) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[140] overflow-y-auto overscroll-contain bg-navy-950/55 px-3 backdrop-blur-sm animate-entrar"
      onClick={onFechar}
    >
      <div className="flex min-h-full items-start justify-center py-3 sm:pt-[10vh]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Pesquisa global"
        className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-pop animate-surgir sm:max-h-[min(38rem,calc(100dvh-12vh))]"
        onClick={(evento) => evento.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-line px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-faint" />
          <input
            ref={entrada}
            value={termo}
            onChange={(evento) => setTermo(evento.target.value)}
            placeholder="Pesquisar módulos, produtos, clientes, documentos…"
            className="w-full bg-transparent text-sm text-content placeholder:text-faint focus:outline-none"
            aria-label="Termo de pesquisa"
          />
          {aPesquisar && <Loader2 className="h-4 w-4 animate-spin text-faint" />}
          <kbd className="hidden rounded border border-line px-1.5 py-0.5 font-mono text-[10px] text-faint sm:block">esc</kbd>
        </div>

        <div className="scroll-suave min-h-0 flex-1 overflow-y-auto overscroll-contain py-1.5">
          {itens.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-muted">
              {termo.trim().length < 2
                ? "Escreva pelo menos dois caracteres para pesquisar registos."
                : "Nenhum resultado encontrado nos registos da empresa."}
            </p>
          ) : (
            itens.map((item, indice) => (
              <button
                key={`${item.grupo}-${item.id}`}
                type="button"
                onMouseEnter={() => setActivo(indice)}
                onClick={() => {
                  navegar(item.rota);
                  onFechar();
                }}
                className={cn(
                  "flex w-full items-center gap-3 px-4 py-2 text-left transition-colors",
                  indice === activo ? "bg-surface-2" : "hover:bg-surface-2/60",
                )}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface-3 text-[10px] font-semibold uppercase text-muted">
                  {item.grupo.slice(0, 2)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-content">{item.titulo}</span>
                  <span className="block truncate text-[11px] text-faint">
                    {item.grupo}
                    {item.detalhe ? ` · ${item.detalhe}` : ""}
                  </span>
                </span>
                {indice === activo && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-faint" />}
              </button>
            ))
          )}
        </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
