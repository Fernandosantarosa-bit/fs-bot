import { useCallback, useEffect, useState } from "react";
import { CalendarClock, Lock, Unlock } from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dataAO, diasAte } from "../lib/format";
import { Alerta, Carregando, Cartao, Pagina, Selo, Tabela, Td, Th, Vazio } from "../components/ui";

interface Lote {
  id: string; numero_lote: string; data_validade: string; data_fabrico: string | null;
  data_entrada: string | null; fabricante: string | null; quantidade_recebida: number;
  bloqueado: number; motivo_bloqueio: string | null; estado_lote: string | null;
  medicamento: string; dosagem: string | null; medicamento_id: string; quantidade: number;
  quantidade_reservada: number; armazem_nome: string | null; local_nome: string | null;
}

const ESTADOS = ["activo", "bloqueado", "quarentena", "danificado", "recolhido", "devolvido"];

export default function Lotes() {
  const { temPermissao, sessao } = useAuth();
  const [lotes, setLotes] = useState<Lote[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const resposta = await pedir<{ dados: Lote[] }>("/lotes");
      setLotes(resposta.dados);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar os lotes.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => { void carregar(); }, [carregar, sessao?.filial_id]);

  const definirEstado = async (lote: Lote, estado: string) => {
    const motivo = estado === "activo"
      ? null
      : window.prompt(`Motivo para marcar o lote como ${estado}:`);
    if (estado !== "activo" && !motivo) return;
    try {
      await pedir(`/lotes/${lote.id}/bloqueio`, { metodo: "POST", corpo: { estado, motivo } });
      await carregar();
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível actualizar o lote.");
    }
  };

  const alternarBloqueio = (lote: Lote) => {
    const estadoActual = lote.estado_lote ?? (Number(lote.bloqueado) === 1 ? "bloqueado" : "activo");
    void definirEstado(lote, estadoActual === "activo" ? "bloqueado" : "activo");
  };

  const estado = (lote: Lote) => {
    const comercial = lote.estado_lote ?? (Number(lote.bloqueado) === 1 ? "bloqueado" : "activo");
    if (comercial !== "activo") return { texto: comercial, tom: comercial === "quarentena" || comercial === "devolvido" ? "aviso" as const : "erro" as const };
    const dias = diasAte(lote.data_validade);
    if (dias < 0) return { texto: "Vencido", tom: "erro" as const };
    if (dias <= 60) return { texto: `Expira em ${dias} dia(s)`, tom: "aviso" as const };
    return { texto: "Válido", tom: "sucesso" as const };
  };

  const vencidos = lotes.filter((lote) => diasAte(lote.data_validade) < 0 && lote.quantidade > 0).length;
  const aExpirar = lotes.filter((lote) => {
    const dias = diasAte(lote.data_validade);
    return dias >= 0 && dias <= 60 && lote.quantidade > 0;
  }).length;

  return (
    <Pagina
      titulo="Lotes e datas de validade"
      descricao="Controlo FEFO por lote, estado comercial e localização. Lotes expirados ou bloqueados nunca são usados em vendas."
    >
      {erro && <Alerta>{erro}</Alerta>}
      {(vencidos > 0 || aExpirar > 0) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {vencidos > 0 && (
            <Alerta tom="erro">{vencidos} lote(s) vencido(s) com stock. Retire do circuito e registe o abate na conferência.</Alerta>
          )}
          {aExpirar > 0 && (
            <Alerta tom="aviso">{aExpirar} lote(s) expiram nos próximos 60 dias. Priorize a saída destes lotes (FEFO).</Alerta>
          )}
        </div>
      )}

      <Cartao titulo="Lotes da filial" descricao="Ordenados pela data de validade mais próxima">
        {carregando ? (
          <Carregando />
        ) : lotes.length === 0 ? (
          <Vazio titulo="Sem lotes nesta filial" descricao="Os lotes são criados aquando da recepção de compras." />
        ) : (
          <div className="overflow-x-auto">
            <Tabela cabecalho={(
              <tr>
                <Th>Medicamento</Th>
                <Th>Lote / fabricante</Th>
                <Th>Entrada / validade</Th>
                <Th>Localização</Th>
                <Th>Estado</Th>
                <Th className="text-right">Recebido</Th>
                <Th className="text-right">Físico</Th>
                <Th className="text-right">Reservado</Th>
                <Th className="text-right">Disponível</Th>
                <Th />
              </tr>
            )}>
              {lotes.map((lote) => {
                const situacao = estado(lote);
                const reservado = Math.min(lote.quantidade, Number(lote.quantidade_reservada ?? 0));
                const disponivel = (lote.estado_lote ?? "activo") === "activo" ? Math.max(0, lote.quantidade - reservado) : 0;
                return (
                  <tr key={lote.id} className="hover:bg-surface-2/70">
                    <Td>
                      <p className="font-medium text-content">{lote.medicamento}</p>
                      <p className="text-[11px] text-muted">{lote.dosagem ?? "—"}</p>
                    </Td>
                    <Td>
                      <span className="font-mono text-xs">{lote.numero_lote}</span>
                      <p className="text-[11px] text-muted">{lote.fabricante ?? "—"}</p>
                    </Td>
                    <Td>
                      <span className="inline-flex items-center gap-1 text-xs">
                        <CalendarClock className="h-3.5 w-3.5 text-faint" /> {dataAO(lote.data_validade)}
                      </span>
                      <p className="text-[10px] text-muted">Entrada: {lote.data_entrada ? dataAO(lote.data_entrada) : "—"}</p>
                    </Td>
                    <Td>
                      <p className="text-xs">{lote.armazem_nome ?? "—"}</p>
                      <p className="text-[10px] text-muted">{lote.local_nome ?? "—"}</p>
                    </Td>
                    <Td>
                      <Selo tom={situacao.tom}>{situacao.texto}</Selo>
                      {lote.motivo_bloqueio && <p className="mt-1 text-[10px] text-muted">{lote.motivo_bloqueio}</p>}
                    </Td>
                    <Td className="text-right text-xs text-muted">{lote.quantidade_recebida ?? 0}</Td>
                    <Td className="text-right font-medium text-content">{lote.quantidade}</Td>
                    <Td className="text-right text-amber-600">{reservado}</Td>
                    <Td className="text-right font-semibold text-mint-700">{disponivel}</Td>
                    <Td className="text-right">
                      {temPermissao("lotes:escrever") && (
                        <div className="flex items-center justify-end gap-1">
                          <select
                            value={lote.estado_lote ?? "activo"}
                            onChange={(e) => void definirEstado(lote, e.target.value)}
                            className="rounded-md border border-line bg-surface px-1.5 py-1 text-[11px]"
                            title="Estado comercial do lote"
                          >
                            {ESTADOS.map((e) => <option key={e} value={e}>{e}</option>)}
                          </select>
                          <button
                            type="button"
                            onClick={() => alternarBloqueio(lote)}
                            className="rounded-md p-1.5 text-muted transition hover:bg-surface-3 hover:text-content"
                            title={Number(lote.bloqueado) === 1 ? "Activar lote" : "Bloquear lote"}
                          >
                            {Number(lote.bloqueado) === 1 ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                          </button>
                        </div>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </Tabela>
          </div>
        )}
      </Cartao>
    </Pagina>
  );
}
