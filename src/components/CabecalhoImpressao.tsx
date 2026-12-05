import { MARCA } from "../lib/marca";

export default function CabecalhoImpressao({ titulo }: { titulo: string }) {
  return (
    <div className="mb-6 hidden items-center justify-between gap-6 border-b border-line pb-4 print:flex">
      <img
        src={MARCA.produto.logotipoPng}
        alt={`${MARCA.produto.nome} — ${MARCA.produto.slogan}`}
        style={{ height: 42, width: "auto" }}
      />
      <div className="text-right">
        <p className="font-display text-sm font-semibold text-content">{titulo}</p>
        <p className="mt-0.5 text-[10px] uppercase tracking-[0.18em] text-faint">
          {MARCA.produto.nome} · {MARCA.produto.slogan}
        </p>
      </div>
    </div>
  );
}
