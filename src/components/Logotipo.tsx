import { MARCA } from "../lib/marca";
import { cn } from "./ui";

/**
 * Logótipo oficial LUGAFARMA.
 *
 * - Mantém as cores e proporções originais; nunca é cortado nem redesenhado.
 * - `tom="escuro"` (omissão): para fundos claros, sem qualquer placa.
 * - `tom="claro"`: para fundos escuros, sobre placa branca — o ficheiro oficial
 *   não é recolorido, apenas apresentado num fundo que garante legibilidade.
 *
 * O caminho vem de `src/lib/marca.ts`. Substituir o ficheiro nesse caminho
 * actualiza todas as páginas, sem editar componentes individualmente.
 */
export function Marca({
  className,
  tamanho = 52,
}: {
  className?: string;
  tamanho?: number;
}) {
  return (
    <img
      src={MARCA.produto.logotipo}
      alt={`${MARCA.produto.nome} — ${MARCA.produto.slogan}`}
      width={Math.round(tamanho * MARCA.produto.proporcao)}
      height={tamanho}
      className={cn("shrink-0 object-contain", className)}
      draggable={false}
      decoding="async"
      loading="eager"
    />
  );
}

export default function Logotipo({
  tamanho = 52,
  className,
  tom = "escuro",
  compacto = false,
}: {
  tamanho?: number;
  compacto?: boolean;
  tom?: "escuro" | "claro";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center",
        compacto && "justify-center",
        tom === "claro" &&
          "rounded-xl bg-white/95 p-1.5 shadow-[0_8px_24px_-12px_rgba(0,0,0,.75)] ring-1 ring-white/20",
        className,
      )}
    >
      <Marca
        tamanho={tamanho}
        className={cn(
          "drop-shadow-[0_3px_8px_rgba(3,11,3,.18)]",
          compacto && "max-w-full",
        )}
      />
    </span>
  );
}
