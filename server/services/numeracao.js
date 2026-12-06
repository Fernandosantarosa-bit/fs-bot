import { get, run } from "../db.js";

const PREFIXOS = {
  venda: "VND", compra: "CMP", transferencia: "TRF", ajuste: "AJU", receita: "RCT", despesa: "DSP",
  requisicao: "REQ", recepcao: "REC", fatura_fornecedor: "FTF", pagamento_fornecedor: "PGF",
  devolucao_fornecedor: "DVF", devolucao_venda: "DVV", cliente: "CLI", inventario: "INV",
  ocorrencia: "OCV",
};

/** Gera numeracao sequencial por empresa/filial/ano. Deve correr dentro de uma transacao. */
export function proximoNumero(empresaId, filialId, tipo) {
  const ano = new Date().getFullYear();
  const prefixo = PREFIXOS[tipo] ?? "DOC";
  const existente = get(
    `SELECT id, valor FROM sequencias WHERE empresa_id = ? AND filial_id IS ? AND tipo = ? AND ano = ?`,
    [empresaId, filialId, tipo, ano],
  );
  let valor = 1;
  if (existente) {
    valor = existente.valor + 1;
    run(`UPDATE sequencias SET valor = ? WHERE id = ?`, [valor, existente.id]);
  } else {
    run(`INSERT INTO sequencias (empresa_id, filial_id, tipo, ano, valor) VALUES (?,?,?,?,1)`, [
      empresaId, filialId, tipo, ano,
    ]);
  }
  const codigoFilial = filialId ? String(filialId).slice(0, 4).toUpperCase() : "GERAL";
  return `${prefixo}-${codigoFilial}-${ano}-${String(valor).padStart(5, "0")}`;
}
