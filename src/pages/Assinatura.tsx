import { useEffect, useState } from "react";
import { pedir } from "../lib/api";
import { dataAO, kz, paraCentavos } from "../lib/format";
import { Alerta, Botao, Campo, Carregando, Cartao, Kpi, Modal, Pagina, Selo, Tabela, Td, Th, Vazio } from "../components/ui";
import EmailOficial from "../components/EmailOficial";

interface Plano { id: string; codigo: string; nome: string; descricao?: string; preco_centavos: number; periodicidade: string; limites?: any; funcionalidades?: any; periodo_teste_dias?: number; max_farmacias?: number; max_utilizadores?: number; armazenamento_mb?: number }
interface Sub { id: string; estado: string; inicio: string; fim?: string | null; cancelado_em?: string | null; motivo_cancelamento?: string | null; plano_codigo?: string; plano_nome?: string; plano_descricao?: string; preco_centavos?: number; periodicidade?: string; funcionalidades?: any }
interface Pagamento { id: string; valor_centavos: number; metodo: string; estado: string; referencia?: string; comprovativo_nome?: string; criado_em: string; validado_em?: string }
interface AlertaItem { id: string; tipo: string; titulo: string; mensagem: string; lido: number; criado_em: string }

export default function Assinatura() {
  const [dados, setDados] = useState<any>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [modalPagamento, setModalPagamento] = useState(false);
  const [modalMudanca, setModalMudanca] = useState(false);
  const [modalCancelar, setModalCancelar] = useState(false);
  const [formPag, setFormPag] = useState({ valor: "", metodo: "referencia", referencia: "" });
  const [formMud, setFormMud] = useState({ planoId: "", motivo: "" });
  const [formCanc, setFormCanc] = useState({ motivo: "" });

  async function carregar() {
    setCarregando(true);
    setErro(null);
    try {
      const r = await pedir<{ dados: any }>("/subscricoes/actual");
      setDados(r.dados);
    } catch (e: any) {
      setErro(e?.message ?? "Erro ao carregar assinatura.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => { carregar(); }, []);

  async function criarPagamento(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await pedir("/subscricoes/pagamentos", {
        metodo: "POST",
        corpo: { valorCentavos: paraCentavos(formPag.valor), metodo: formPag.metodo, referencia: formPag.referencia || null },
      });
      setModalPagamento(false);
      setFormPag({ valor: "", metodo: "referencia", referencia: "" });
      setMsg("Pagamento registado como pendente de validação.");
      await carregar();
    } catch (err: any) {
      setMsg(err?.message ?? "Erro ao registar pagamento.");
    }
  }

  async function solicitarMudanca(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await pedir("/subscricoes/solicitar-mudanca", { metodo: "POST", corpo: { planoId: formMud.planoId, motivo: formMud.motivo || null } });
      setModalMudanca(false);
      setFormMud({ planoId: "", motivo: "" });
      setMsg("Solicitação de mudança de plano registada.");
      await carregar();
    } catch (err: any) {
      setMsg(err?.message ?? "Erro ao solicitar mudança.");
    }
  }

  async function cancelar(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await pedir("/subscricoes/cancelar", { metodo: "POST", corpo: { motivo: formCanc.motivo || null } });
      setModalCancelar(false);
      setFormCanc({ motivo: "" });
      setMsg("Cancelamento solicitado.");
      await carregar();
    } catch (err: any) {
      setMsg(err?.message ?? "Erro ao cancelar.");
    }
  }

  async function renovar() {
    setMsg(null);
    try {
      const sub = dados?.subscricao;
      await pedir("/subscricoes/renovar", { metodo: "POST", corpo: { planoId: sub?.plano_id ?? sub?.planoId, renovacaoAutomatica: false } });
      setMsg("Renovação solicitada.");
      await carregar();
    } catch (err: any) {
      setMsg(err?.message ?? "Erro ao renovar.");
    }
  }

  async function marcarLido(id: string) {
    try {
      await pedir(`/subscricoes/alertas/${id}/ler`, { metodo: "POST", corpo: {} });
      await carregar();
    } catch { /* silencioso */ }
  }

  if (carregando) return <Carregando texto="A carregar assinatura…" />;
  if (erro) return <Pagina titulo="Assinatura"><Alerta>{erro}</Alerta></Pagina>;

  const sub: Sub | null = dados?.subscricao ?? null;
  const planos: Plano[] = dados?.planosDisponiveis ?? [];
  const pagamentos: Pagamento[] = dados?.pagamentos ?? [];
  const alertas: AlertaItem[] = dados?.alertas ?? [];

  return (
    <Pagina titulo="Assinatura e planos" descricao="Gestão da subscrição da farmácia. Os pagamentos só são confirmados após validação.">
      {msg && <Alerta tom="sucesso">{msg}</Alerta>}
      {alertas.filter((a) => !a.lido).map((a) => (
        <Alerta key={a.id} tom={a.tipo === "expirada" || a.tipo === "suspensa" ? "erro" : "aviso"}>
          <div className="flex items-start justify-between gap-2">
            <div><strong>{a.titulo}</strong> — {a.mensagem}</div>
            <button className="text-xs underline" onClick={() => marcarLido(a.id)}>Marcar como lido</button>
          </div>
        </Alerta>
      ))}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi etiqueta="Plano actual" valor={sub?.plano_nome ?? "Sem plano"} />
        <Kpi etiqueta="Estado" valor={sub?.estado ?? "—"} />
        <Kpi etiqueta="Preço" valor={sub?.preco_centavos != null ? kz(sub.preco_centavos) : "—"} detalhe={sub?.periodicidade} />
        <Kpi etiqueta="Vencimento" valor={sub?.fim ? dataAO(sub.fim) : "Sem fim"} />
      </div>

      <Cartao titulo="Plano actual" descricao="Detalhes da subscrição em vigor.">
        {!sub ? (
          <Vazio titulo="Sem subscrição" descricao="A farmácia ainda não tem uma subscrição atribuída." />
        ) : (
          <div className="space-y-2 text-sm">
            <p><strong>Plano:</strong> {sub.plano_nome} ({sub.plano_codigo})</p>
            <p><strong>Estado:</strong> <Selo tom={sub.estado === "activa" ? "sucesso" : sub.estado === "expirada" ? "erro" : "info"}>{sub.estado}</Selo></p>
            <p><strong>Início:</strong> {dataAO(sub.inicio)}</p>
            <p><strong>Fim:</strong> {sub.fim ? dataAO(sub.fim) : "Sem data de fim"}</p>
            {sub.cancelado_em && <p><strong>Cancelado em:</strong> {dataAO(sub.cancelado_em)} — {sub.motivo_cancelamento}</p>}
            <div className="flex flex-wrap gap-2 pt-2">
              <Botao onClick={() => setModalPagamento(true)}>Registar pagamento</Botao>
              <Botao variante="secundario" onClick={() => setModalMudanca(true)}>Mudar de plano</Botao>
              <Botao variante="secundario" onClick={renovar}>Renovar</Botao>
              <Botao variante="perigo" onClick={() => setModalCancelar(true)}>Cancelar assinatura</Botao>
            </div>
          </div>
        )}
      </Cartao>

      <Cartao titulo="Contacto comercial" descricao="Dúvidas sobre planos, pagamentos ou subscrições.">
        <p className="text-sm text-muted">
          Fale com a equipa LUGAFARMA antes de alterar ou renovar a subscrição. O contacto é feito pelo seu
          programa de email; não é efectuado qualquer envio automático a partir desta página.
        </p>
        <EmailOficial className="mt-3" />
      </Cartao>

      <Cartao titulo="Planos disponíveis" descricao="Valores configurados pela administração.">
        {planos.length === 0 ? <Vazio titulo="Sem planos" descricao="Ainda não existem planos activos." /> : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {planos.map((p) => (
              <div key={p.id} className="rounded-xl border border-line bg-surface px-4 py-4">
                <p className="font-semibold text-content">{p.nome}</p>
                <p className="text-xs text-muted">{p.codigo} · {p.periodicidade}</p>
                <p className="mt-2 font-display text-lg font-semibold">{kz(p.preco_centavos)}</p>
                {p.descricao && <p className="mt-1 text-xs text-muted">{p.descricao}</p>}
                <p className="mt-2 text-[11px] text-muted">Até {p.max_utilizadores} utilizadores · {p.max_farmacias} farmácia(s) · {p.armazenamento_mb} MB</p>
              </div>
            ))}
          </div>
        )}
      </Cartao>

      <Cartao titulo="Histórico de pagamentos" descricao="Pagamentos registados e respectivo estado.">
        {pagamentos.length === 0 ? <Vazio titulo="Sem pagamentos" descricao="Ainda não existem pagamentos registados." /> : (
          <Tabela cabecalho={<tr><Th>Data</Th><Th>Valor</Th><Th>Método</Th><Th>Estado</Th><Th>Referência</Th><Th>Comprovativo</Th></tr>}>
            {pagamentos.map((p) => (
              <tr key={p.id}>
                <Td>{dataAO(p.criado_em)}</Td>
                <Td>{kz(p.valor_centavos)}</Td>
                <Td>{p.metodo}</Td>
                <Td><Selo tom={p.estado === "confirmado" ? "sucesso" : p.estado === "recusado" ? "erro" : "aviso"}>{p.estado}</Selo></Td>
                <Td>{p.referencia ?? "—"}</Td>
                <Td>{p.comprovativo_nome ?? "—"}</Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      <Modal aberto={modalPagamento} titulo="Registar pagamento" descricao="O pagamento fica pendente até validação pela administração." onFechar={() => setModalPagamento(false)}>
        <form onSubmit={criarPagamento} className="space-y-3">
          <Campo etiqueta="Valor (Kz)" inputMode="decimal" required value={formPag.valor} onChange={(e) => setFormPag({ ...formPag, valor: e.target.value })} />
          <select className="border rounded px-3 py-2 w-full" value={formPag.metodo} onChange={(e) => setFormPag({ ...formPag, metodo: e.target.value })}>
            <option value="referencia">Referência</option>
            <option value="multicaixa_express">Multicaixa Express</option>
            <option value="transferencia">Transferência bancária</option>
            <option value="tpa">TPA</option>
            <option value="outro">Outro</option>
          </select>
          <Campo etiqueta="Referência (opcional)" value={formPag.referencia} onChange={(e) => setFormPag({ ...formPag, referencia: e.target.value })} />
          <div className="flex justify-end gap-2 border-t border-line/70 pt-3">
            <Botao type="button" variante="secundario" onClick={() => setModalPagamento(false)}>Cancelar</Botao>
            <Botao type="submit">Registar</Botao>
          </div>
        </form>
      </Modal>

      <Modal aberto={modalMudanca} titulo="Mudar de plano" descricao="A solicitação aguarda validação." onFechar={() => setModalMudanca(false)}>
        <form onSubmit={solicitarMudanca} className="space-y-3">
          <select className="border rounded px-3 py-2 w-full" required value={formMud.planoId} onChange={(e) => setFormMud({ ...formMud, planoId: e.target.value })}>
            <option value="">Seleccionar plano</option>
            {planos.map((p) => <option key={p.id} value={p.id}>{p.nome} · {kz(p.preco_centavos)}</option>)}
          </select>
          <Campo etiqueta="Motivo (opcional)" value={formMud.motivo} onChange={(e) => setFormMud({ ...formMud, motivo: e.target.value })} />
          <div className="flex justify-end gap-2 border-t border-line/70 pt-3">
            <Botao type="button" variante="secundario" onClick={() => setModalMudanca(false)}>Cancelar</Botao>
            <Botao type="submit">Solicitar</Botao>
          </div>
        </form>
      </Modal>

      <Modal aberto={modalCancelar} titulo="Cancelar assinatura" descricao="Os dados da farmácia não são apagados." onFechar={() => setModalCancelar(false)}>
        <form onSubmit={cancelar} className="space-y-3">
          <Campo etiqueta="Motivo" value={formCanc.motivo} onChange={(e) => setFormCanc({ ...formCanc, motivo: e.target.value })} />
          <div className="flex justify-end gap-2 border-t border-line/70 pt-3">
            <Botao type="button" variante="secundario" onClick={() => setModalCancelar(false)}>Voltar</Botao>
            <Botao type="submit" variante="perigo">Confirmar cancelamento</Botao>
          </div>
        </form>
      </Modal>
    </Pagina>
  );
}
