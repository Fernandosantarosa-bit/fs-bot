import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "./ui";

/**
 * Revela o conteudo quando entra no viewport. Usa IntersectionObserver (sem scroll
 * listeners) e desactiva a animacao quando o utilizador pede menos movimento.
 */
export default function Revelar({
  children,
  atraso = 0,
  className,
  como = "div",
}: {
  children: ReactNode;
  atraso?: number;
  className?: string;
  como?: "div" | "section" | "li" | "article";
}) {
  const referencia = useRef<HTMLDivElement | null>(null);
  const [visivel, setVisivel] = useState(false);

  useEffect(() => {
    const elemento = referencia.current;
    if (!elemento) return;
    if (!("IntersectionObserver" in window)) {
      setVisivel(true);
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setVisivel(true);
      return;
    }
    const observador = new IntersectionObserver(
      (entradas) => {
        for (const entrada of entradas) {
          if (entrada.isIntersecting) {
            setVisivel(true);
            observador.disconnect();
          }
        }
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.08 },
    );
    observador.observe(elemento);
    return () => observador.disconnect();
  }, []);

  const Elemento = como as "div";

  return (
    <Elemento
      ref={referencia}
      style={{ transitionDelay: `${atraso}ms` }}
      className={cn(
        "transition-all duration-700 ease-suave motion-reduce:transition-none",
        visivel ? "translate-y-0 opacity-100 blur-0" : "translate-y-6 opacity-0 blur-[2px]",
        className,
      )}
    >
      {children}
    </Elemento>
  );
}
