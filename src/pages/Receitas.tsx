import { useCallback, useEffect, useState } from "react";
import { ClipboardPlus, Plus } from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dataAO } from "../lib/format";
import { useAvisos } from "../lib/toasts";
import {
  Alerta, Botao, Campo, Cartao, Modal, Pagina, Selo, Seletor, SkeletonTabela, Tabela, Td, Th, Vazio,
} from "../components/ui";

interface Receita {
  id: string;
  numero: string;
  medico_nome: string;
  medico_ordem: string | null;
  data_emissao: string;
  validade: string | null;
  estado: string;
  cliente_nome: string | null;
  seguradora_nome: string | null;
}

interface Opcao { id: string; nome: string }

type TomSelo = "sucesso" | "aviso" | "erro" | "neutro" | "info";

const ESTADOS: Record<string, { rotulo: string; tom: TomSelo }> = {
  activa: { rotulo: "Activa", tom: "info" },
  dispensada: { rotulo: "Dispensada", tom: "sucesso" },
  expirada: { rotulo: "Expirada", tom: "aviso" },
  cancelada: { rotulo: "Cancelada", tom: "erro" },
};

export default function Receitas() {
  const { temPermissao } = useAuth();
  const avisos = useAvisos();
  const [receitas, setReceitas] = useState<Receita[]>([]);
  const [clientes, setClientes] = useState<Opcao[]>([]);
  const [seguradoras, setSeguradoras] = useState<Opcao[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [modalAberto, setModalAberto] = useState(false);
  const [aSubmeter, setASubmeter] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [formulario, setFormulario] = useState({
    clienteId: "", seguradoraId: "", medicoNome: "", medicoOrdem: "",
    dataEmissao: new Date().toISOString().slice(0, 10), validade: "", observacoes: "",
  });

  const podeEscrever = temPermissao("receitas:escrever");

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const [lista, listaClientes, listaSeguradoras] = await Promise.all([
        pedir<{ dados: Receita[] }>("/receitas"),
        pedir<{ dados: Opcao[] }>("/clientes").catch(() => ({ dados: [] })),
        pedir<{ dados: Opcao[] }>("/seguradoras").catch(() => ({ dados: [] })),
      ]);
      setReceitas(lista.dados);
      setClientes(listaClientes.dados);
      setSeguradoras(listaSeguradoras.dados);
    } catch {
      setReceitas([]);
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const submeter = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErro(null);
    if (!formulario.medicoNome.trim()) {
      setErro("Indique o nome do médico prescritor.");
      return;
    }
    setASubmeter(true);
    try {
      await pedir("/receitas", {
        metodo: "POST",
        corpo: {
          clienteId: formulario.clienteId || null,
          seguradoraId: formulario.seguradoraId || null,
          medicoNome: formulario.medicoNome,
          medicoOrdem: formulario.medicoOrdem,
          dataEmissao: formulario.dataEmissao,
          validade: formulario.validade || null,
          observacoes: formulario.observacoes,
        },
      });
      avisos.sucesso("Receita registada com sucesso.");
      setModalAberto(false);
      setFormulario((actual) => ({ ...actual, medicoNome: "", medicoOrdem: "", observacoes: "", validade: "" }));
      await carregar();
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível registar a receita.");
    } finally {
      setASubmeter(false);
    }
  };

  const alterarEstado = async (receita: Receita, estado: string) => {
    try {
      await pedir(`/receitas/${receita.id}`, { metodo: "PATCH", corpo: { estado } });
      avisos.sucesso(`Receita ${receita.numero} marcada como ${estado}.`);
      await carregar();
    } catch (falha) {
      avisos.erro(falha instanceof ErroApi ? falha.message : "Não foi possível actualizar a receita.");
    }
  };

  return (
    <Pagina
      titulo="Receitas Médicas"
      descricao="Registo de prescrições recebidas, médico prescritor e estado de dispensa."
      accoes={
        podeEscrever ? (
          <Botao icone={<Plus className="h-4 w-4" />} onClick={() => setModalAberto(true)}>
            Nova receita
          </Botao>
        ) : undefined
      }
    >
      <Cartao className="overflow-hidden">
        {carregando ? (
          <SkeletonTabela linhas={6} colunas={5} />
        ) : receitas.length === 0 ? (
          <Vazio
            titulo="Ainda não existem registos"
            descricao="Registe as receitas apresentadas pelos pacientes para manter o histórico clínico da farmácia."
            icone={<ClipboardPlus className="h-5 w-5" />}
          />
        ) : (
          <Tabela
            cabecalho={
              <tr>
                <Th>Número</Th>
                <Th>Data</Th>
                <Th>Paciente</Th>
                <Th>Médico</Th>
                <Th>Seguradora</Th>
                <Th>Estado</Th>
                <Th className="text-right">Acções</Th>
              </tr>
            }
          >
            {receitas.map((receita) => (
              <tr key={receita.id} className="transition-colors hover:bg-surface-2/70">
                <Td className="font-mono text-[12px]">{receita.numero}</Td>
                <Td className="text-xs text-muted">{dataAO(receita.data_emissao)}</Td>
                <Td className="text-xs">{receita.cliente_nome ?? "—"}</Td>
                <Td className="text-xs">
                  {receita.medico_nome}
                  {receita.medico_ordem && <span className="block text-[11px] text-faint">Ordem {receita.medico_ordem}</span>}
                </Td>
                <Td className="text-xs text-muted">{receita.seguradora_nome ?? "—"}</Td>
                <Td>
                  <Selo tom={ESTADOS[receita.estado]?.tom ?? "neutro"}>
                    {ESTADOS[receita.estado]?.rotulo ?? receita.estado}
                  </Selo>
                </Td>
                <Td className="text-right">
                  {podeEscrever && receita.estado === "activa" ? (
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => void alterarEstado(receita, "dispensada")}
                        className="rounded-md border border-line px-2 py-1 text-[11px] font-medium text-muted transition hover:border-mint-500/50 hover:text-mint-600"
                      >
                        Dispensar
                      </button>
                      <button
                        type="button"
                        onClick={() => void alterarEstado(receita, "cancelada")}
                        className="rounded-md border border-line px-2 py-1 text-[11px] font-medium text-muted transition hover:border-alert-500/50 hover:text-alert-500"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-faint">—</span>
                  )}
                </Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      <Modal aberto={modalAberto} titulo="Nova receita" descricao="Registe a prescrição apresentada pelo paciente." onFechar={() => setModalAberto(false)} largura="max-w-2xl">
        <form onSubmit={submeter} className="space-y-4" noValidate>
          {erro && <Alerta tom="erro">{erro}</Alerta>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo
              etiqueta="Médico prescritor"
              value={formulario.medicoNome}
              onChange={(evento) => setFormulario((actual) => ({ ...actual, medicoNome: evento.target.value }))}
              required
            />
            <Campo
              etiqueta="Nº de ordem do médico"
              value={formulario.medicoOrdem}
              onChange={(evento) => setFormulario((actual) => ({ ...actual, medicoOrdem: evento.target.value }))}
            />
            <Seletor
              etiqueta="Paciente"
              vazio="Consumidor final"
              value={formulario.clienteId}
              onChange={(evento) => setFormulario((actual) => ({ ...actual, clienteId: evento.target.value }))}
              opcoes={clientes.map((cliente) => ({ valor: cliente.id, etiqueta: cliente.nome }))}
            />
            <Seletor
              etiqueta="Seguradora"
              vazio="Sem comparticipação"
              value={formulario.seguradoraId}
              onChange={(evento) => setFormulario((actual) => ({ ...actual, seguradoraId: evento.target.value }))}
              opcoes={seguradoras.map((seguradora) => ({ valor: seguradora.id, etiqueta: seguradora.nome }))}
            />
            <Campo
              etiqueta="Data de emissão"
              type="date"
              value={formulario.dataEmissao}
              onChange={(evento) => setFormulario((actual) => ({ ...actual, dataEmissao: evento.target.value }))}
            />
            <Campo
              etiqueta="Validade"
              type="date"
              value={formulario.validade}
              onChange={(evento) => setFormulario((actual) => ({ ...actual, validade: evento.target.value }))}
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <Botao variante="secundario" type="button" onClick={() => setModalAberto(false)}>Cancelar</Botao>
            <Botao type="submit" carregando={aSubmeter}>Registar receita</Botao>
          </div>
        </form>
      </Modal>
    </Pagina>
  );
}
