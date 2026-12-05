import { useEffect, useState } from "react";
import { pedir } from "../lib/api";
import { dataHoraAO } from "../lib/format";
import { Botao, Cartao, Pagina, SkeletonTabela, Tabela, Td, Th, Vazio, Modal } from "../components/ui";

interface Mensagem {
  id: string;
  titulo: string;
  conteudo: string;
  prioridade: string;
  criado_por_nome: string;
  criado_em: string;
  enviado_em: string;
  lido: boolean;
  respostas_count: number;
}

export default function MensagensFarmacia() {
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [modalAberto, setModalAberto] = useState(false);
  const [detalhe, setDetalhe] = useState<any>(null);
  const [selecionada, setSelecionada] = useState<Mensagem | null>(null);
  const [resposta, setResposta] = useState("");
  const [aEnviar, setAEnviar] = useState(false);

  const carregar = async () => {
    try {
      const r = await pedir<{ dados: Mensagem[] }>("/mensagens-fs");
      setMensagens(r.dados ?? []);
    } catch (e: any) { setErro(e?.message ?? "Erro"); }
  };

  useEffect(() => {
    (async () => { setCarregando(true); await carregar(); setCarregando(false); })();
  }, []);

  const verDetalhe = async (m: Mensagem) => {
    setSelecionada(m);
    setModalAberto(true);
    setResposta("");
    try {
      const r = await pedir<{ dados: any }>(`/mensagens-fs/${m.id}`);
      setDetalhe(r.dados);
      await carregar();
    } catch (e: any) { setErro(e?.message ?? "Erro"); }
  };

  const enviarResposta = async () => {
    if (!selecionada || !resposta.trim()) return;
    setAEnviar(true);
    try {
      await pedir(`/mensagens-fs/${selecionada.id}/responder`, { metodo: "POST", corpo: { conteudo: resposta } });
      setResposta("");
      const r = await pedir<{ dados: any }>(`/mensagens-fs/${selecionada.id}`);
      setDetalhe(r.dados);
    } catch (e: any) { setErro(e?.message ?? "Erro"); }
    finally { setAEnviar(false); }
  };

  const prioridadeCor = (p: string) => {
    switch (p) {
      case "urgente": return "bg-red-500/20 text-red-400";
      case "alta": return "bg-orange-500/20 text-orange-400";
      case "baixa": return "bg-slate-500/20 text-slate-400";
      default: return "bg-blue-500/20 text-blue-400";
    }
  };

  return (
    <Pagina titulo="Mensagens da Administração" descricao="Comunicados da FS TRADING.">
      {erro && <p className="text-sm text-red-500">{erro}</p>}
      {carregando ? <SkeletonTabela /> : (
        mensagens.length === 0 ? <Vazio titulo="Sem mensagens." /> : (
          <Tabela cabecalho={<tr><Th>Título</Th><Th>Prioridade</Th><Th>De</Th><Th>Enviado em</Th><Th>Lido</Th><Th>Respostas</Th><Th>Ações</Th></tr>}>
            <tbody>
              {mensagens.map((m) => (
                <tr key={m.id} className={m.lido ? "" : "font-semibold"}>
                  <Td>{m.titulo}</Td>
                  <Td><span className={`rounded px-2 py-0.5 text-xs ${prioridadeCor(m.prioridade)}`}>{m.prioridade}</span></Td>
                  <Td>{m.criado_por_nome}</Td>
                  <Td>{dataHoraAO(m.enviado_em)}</Td>
                  <Td>{m.lido ? "Sim" : "Não"}</Td>
                  <Td>{m.respostas_count}</Td>
                  <Td>
                    <Botao variante="secundario" onClick={() => verDetalhe(m)}>Ler</Botao>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Tabela>
        )
      )}

      <Modal aberto={modalAberto} titulo={selecionada?.titulo ?? "Detalhe"} onFechar={() => { setModalAberto(false); setDetalhe(null); }}>
        <div className="space-y-4">
          <div className="text-sm whitespace-pre-wrap">{detalhe?.conteudo ?? selecionada?.conteudo}</div>
          <div className="text-xs text-muted">
            <p>De: {selecionada?.criado_por_nome}</p>
            <p>Prioridade: {selecionada?.prioridade}</p>
            <p>Enviado: {selecionada?.enviado_em ? dataHoraAO(selecionada.enviado_em) : "—"}</p>
          </div>
          {detalhe?.respostas?.length > 0 && (
            <div>
              <h3 className="font-medium mt-3">Respostas</h3>
              {detalhe.respostas.map((r: any) => (
                <Cartao key={r.id} className="mt-2 p-2">
                  <p className="text-sm">{r.conteudo}</p>
                  <p className="text-xs text-muted">{r.utilizador_nome} — {dataHoraAO(r.criado_em)}</p>
                </Cartao>
              ))}
            </div>
          )}
          <div className="mt-3">
            <textarea className="w-full rounded-md border border-line bg-card p-2 text-sm" rows={3} placeholder="Escrever resposta..." value={resposta} onChange={(e) => setResposta(e.target.value)} />
            <Botao className="mt-2" onClick={enviarResposta} disabled={aEnviar || !resposta.trim()}>{aEnviar ? "A enviar..." : "Responder"}</Botao>
          </div>
        </div>
      </Modal>
    </Pagina>
  );
}