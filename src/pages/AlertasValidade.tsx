import { useEffect, useState } from "react";
import { pedir } from "../lib/api";

export default function AlertasValidade() {
  const [dias, setDias] = useState(60);
  const [lista, setLista] = useState<any[]>([]);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    setCarregando(true);
    pedir<any>(`/stock/alertas/validade?dias=${dias}`)
      .then((r) => setLista([...(r.expirados ?? []), ...(r.proximos ?? [])]))
      .catch(() => setLista([]))
      .finally(() => setCarregando(false));
  }, [dias]);

  return (
    <div className="p-4 sm:p-6 space-y-4">
      <h1 className="text-2xl font-semibold text-content">Alertas de Validade</h1>
      <div className="flex flex-wrap gap-2">
        {[1, 15, 30, 60, 90, 180].map((d) => (
          <button key={d} onClick={() => setDias(d)}
            className={`px-3 py-1.5 rounded-lg text-sm border ${dias === d ? "bg-primary text-white border-primary" : "bg-surface text-content border-border"}`}>
            {d === 1 ? "Expirados" : `Ate ${d} dias`}
          </button>
        ))}
      </div>
      <div className="bg-surface border border-border rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-surface-2 text-muted">
            <tr><th className="text-left px-3 py-2">Medicamento</th><th className="text-left px-3 py-2">Lote</th><th className="text-left px-3 py-2">Validade</th><th className="text-right px-3 py-2">Dias</th><th className="text-right px-3 py-2">Qtd.</th><th className="text-left px-3 py-2">Armazem</th></tr>
          </thead>
          <tbody>
            {carregando && <tr><td colSpan={6} className="px-3 py-6 text-center text-muted">A carregar...</td></tr>}
            {!carregando && lista.length === 0 && <tr><td colSpan={6} className="px-3 py-6 text-center text-muted">Sem alertas.</td></tr>}
            {lista.map((l: any) => (
              <tr key={l.lote_id} className="border-t border-border">
                <td className="px-3 py-2 font-medium">{l.medicamento}{l.dosagem ? ` - ${l.dosagem}` : ""}</td>
                <td className="px-3 py-2 font-mono text-xs">{l.numero_lote}</td>
                <td className="px-3 py-2">{l.data_validade}</td>
                <td className="px-3 py-2 text-right">{l.diasRestantes}</td>
                <td className="px-3 py-2 text-right">{l.quantidade}</td>
                <td className="px-3 py-2">{l.armazem ?? "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
