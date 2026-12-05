import { useState } from "react";
import { Check, Copy, Mail } from "lucide-react";
import { MARCA } from "../lib/marca";
import { cn } from "./ui";

interface Props {
  /** Usar sobre fundos escuros (rodapé navy). */
  invertido?: boolean;
  compacto?: boolean;
  mostrarBotao?: boolean;
  className?: string;
}

/**
 * Contacto oficial da LUGAFARMA.
 * O endereço é apenas apresentado no frontend; nenhuma credencial de email
 * é guardada ou utilizada aqui. O botão abre o programa de email do utilizador.
 */
export default function EmailOficial({
  invertido = false,
  compacto = false,
  mostrarBotao = true,
  className,
}: Props) {
  const email = MARCA.contacto.email;
  const [copiado, setCopiado] = useState(false);

  async function copiar() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(email);
      } else {
        throw new Error("clipboard indisponivel");
      }
    } catch {
      const area = document.createElement("textarea");
      area.value = email;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setCopiado(true);
    window.setTimeout(() => setCopiado(false), 2000);
  }

  const link = invertido
    ? "text-sky-100/80 hover:text-white"
    : "text-content hover:text-mint-600";
  const botao = invertido
    ? "border-white/20 text-white hover:bg-white/10"
    : "border-line bg-app text-content hover:border-mint-500/40 hover:text-mint-600";
  const copiarBotao = invertido
    ? "text-sky-100/60 hover:text-white"
    : "text-muted hover:text-content";

  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-2", className)}>
      <a
        href={`mailto:${email}`}
        className={cn("inline-flex items-center gap-2 text-sm font-medium", link)}
        aria-label={`Enviar email para ${email}`}
      >
        <Mail className={compacto ? "h-3.5 w-3.5" : "h-4 w-4"} aria-hidden="true" />
        <span className={compacto ? "text-xs" : "text-sm"}>{email}</span>
      </a>

      {mostrarBotao && (
        <a
          href={`mailto:${email}?subject=Contacto%20LUGAFARMA`}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
            botao,
          )}
        >
          <Mail className="h-3.5 w-3.5" aria-hidden="true" />
          Enviar email
        </a>
      )}

      <button
        type="button"
        onClick={() => void copiar()}
        className={cn("inline-flex items-center gap-1.5 text-xs font-medium transition-colors", copiarBotao)}
        aria-label={copiado ? "Endereço copiado" : `Copiar ${email}`}
      >
        {copiado ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
        <span aria-live="polite">{copiado ? "Copiado" : "Copiar"}</span>
      </button>
    </div>
  );
}
