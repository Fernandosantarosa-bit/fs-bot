import { useCallback, useEffect, useState } from "react";
import { Search } from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dataHoraAO } from "../lib/format";
import { Alerta, Carregando, Cartao, Pagina, Selo, Tabela, Td, Th, Vazio } from "../components/ui";

interface Registo {
  id: string; criado_em: string; utilizador_nome: string | null; acao: string;
  entidade: string; entidade_id: string | null; detalhes: string | null; ip: string | null;
}

const ETIQUETAS_ACAO: Record<string, string> = {
  criar: "Criação", actualizar: "Actualização", desactivar: "Desactivação", vender: "Venda",
  anular: "Anulação", receber: "Recepção", transferir: "Transferência", login: "Início de sessão",
  login_falhado: "Tentativa falhada", abrir_caixa: "Abertura de caixa", fechar_caixa: "Fecho de caixa",
  sincronizar: "Sincronização", ajuste_inventario: "Ajuste de inventário",
  bloquear_lote: "Bloqueio de lote", desbloquear_lote: "Desbloqueio de lote",
  alterar_palavra_passe: "Alteração de palavra-passe", pedido_recuperacao: "Pedido de recuperação",
};

export default function Auditoria() {
  const { sessao } = useAuth();
  const [registos, setRegistos] = useState<Registo[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [termo, setTermo] = useState("");

  const carregar = useCallback(async (pesquisa: string) => {
    setCarregando(true);
    setErro(null);
    try {
      const resposta = await pedir<{ dados: Registo[] }>(`/auditoria?limite=200${pesquisa ? `&q=${encodeURIComponent(pesquisa)}` : ""}`);
      setRegistos(resposta.dados);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar a auditoria.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    const temporizador = window.setTimeout(() => void carregar(termo), 280);
    return () => window.clearTimeout(temporizador);
  }, [carregar, termo, sessao?.filial_id]);

  return (
    <Pagina
      titulo="Auditoria de operações"
      descricao="Registo permanente das acções realizadas nesta empresa. Os registos não podem ser alterados nem eliminados."
    >
      {erro && <Alerta>{erro}</Alerta>}
      <Cartao>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
            <input
              value={termo}
              onChange={(evento) => setTermo(evento.target.value)}
              placeholder="Pesquisar por acção, entidade ou utilizador…"
              className="w-full rounded-md border border-line py-2 pl-9 pr-3 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/10"
            />
          </div>
          <span className="text-xs text-muted">{registos.length} registo(s)</span>
        </div>

        {carregando ? (
          <Carregando />
        ) : registos.length === 0 ? (
          <Vazio titulo="Sem registos de auditoria" descricao="As operações realizadas na aplicação aparecem aqui." />
        ) : (
          <Tabela cabecalho={(
            <tr>
              <Th>Data e hora</Th>
              <Th>Utilizador</Th>
              <Th>Acção</Th>
              <Th>Entidade</Th>
              <Th>Detalhes</Th>
            </tr>
          )}>
            {registos.map((registo) => (
              <tr key={registo.id} className="align-top">
                <Td><span className="whitespace-nowrap text-xs text-muted">{dataHoraAO(registo.criado_em)}</span></Td>
                <Td><span className="text-sm">{registo.utilizador_nome ?? "Sistema"}</span></Td>
                <Td><Selo tom={registo.acao === "login_falhado" ? "erro" : registo.acao === "anular" ? "aviso" : "info"}>{ETIQUETAS_ACAO[registo.acao] ?? registo.acao}</Selo></Td>
                <Td><span className="text-xs capitalize text-muted">{registo.entidade}</span></Td>
                <Td>
                  <span className="line-clamp-2 max-w-md text-[11px] text-muted">
                    {registo.detalhes ?? "—"}
                  </span>
                </Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>
    </Pagina>
  );
}
