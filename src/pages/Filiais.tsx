import { useCallback, useEffect, useState } from "react";
import { Building2, Plus } from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dataAO } from "../lib/format";
import {
  Alerta, Botao, Campo, Carregando, Cartao, Modal, Pagina, Selo, Tabela, Td, Th, Vazio,
} from "../components/ui";

interface Filial {
  id: string; nome: string; codigo: string; endereco: string | null; telefone: string | null;
  municipio: string | null; provincia: string | null; principal: number; criado_em: string;
  caixas_abertas: number;
}

interface FormularioFilial {
  nome: string; codigo: string; endereco: string; telefone: string; municipio: string; provincia: string;
}

const vazio: FormularioFilial = { nome: "", codigo: "", endereco: "", telefone: "", municipio: "", provincia: "" };

export default function Filiais() {
  const { temPermissao, sessao } = useAuth();
  const [filiais, setFiliais] = useState<Filial[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [modal, setModal] = useState(false);
  const [emEdicao, setEmEdicao] = useState<Filial | null>(null);
  const [formulario, setFormulario] = useState<FormularioFilial>(vazio);
  const [aProcessar, setAProcessar] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const resposta = await pedir<{ dados: Filial[] }>("/filiais");
      setFiliais(resposta.dados);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar as filiais.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => { void carregar(); }, [carregar, sessao?.filial_id]);

  const abrirNova = () => {
    setEmEdicao(null);
    setFormulario(vazio);
    setModal(true);
  };

  const abrirEdicao = (filial: Filial) => {
    setEmEdicao(filial);
    setFormulario({
      nome: filial.nome, codigo: filial.codigo, endereco: filial.endereco ?? "",
      telefone: filial.telefone ?? "", municipio: filial.municipio ?? "", provincia: filial.provincia ?? "",
    });
    setModal(true);
  };

  const guardar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setAProcessar(true);
    setErro(null);
    try {
      if (emEdicao) {
        await pedir(`/filiais/${emEdicao.id}`, { metodo: "PATCH", corpo: formulario });
        setAviso("Filial actualizada.");
      } else {
        await pedir("/filiais", { metodo: "POST", corpo: formulario });
        setAviso("Filial criada com locais de stock e caixa.");
      }
      setModal(false);
      await carregar();
      window.setTimeout(() => setAviso(null), 4000);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível guardar a filial.");
    } finally {
      setAProcessar(false);
    }
  };

  return (
    <Pagina
      titulo="Empresa e filiais"
      descricao="Unidades operacionais da empresa. Cada filial tem stock, caixa e permissões próprias."
      accoes={temPermissao("filiais:escrever") ? (
        <Botao icone={<Plus className="h-4 w-4" />} onClick={abrirNova}>Nova filial</Botao>
      ) : undefined}
    >
      {erro && <Alerta>{erro}</Alerta>}
      {aviso && <Alerta tom="sucesso">{aviso}</Alerta>}

      <Cartao>
        {carregando ? (
          <Carregando />
        ) : filiais.length === 0 ? (
          <Vazio titulo="Sem filiais" descricao="Crie a primeira filial para começar a operar." />
        ) : (
          <Tabela cabecalho={(
            <tr>
              <Th>Filial</Th>
              <Th>Código</Th>
              <Th>Localização</Th>
              <Th>Contacto</Th>
              <Th>Caixa</Th>
              <Th>Criada em</Th>
              <Th />
            </tr>
          )}>
            {filiais.map((filial) => (
              <tr key={filial.id} className="hover:bg-surface-2/70">
                <Td>
                  <div className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-faint" />
                    <div>
                      <p className="font-medium text-content">{filial.nome}</p>
                      {Number(filial.principal) === 1 && <Selo tom="info">Principal</Selo>}
                    </div>
                  </div>
                </Td>
                <Td><span className="font-mono text-xs">{filial.codigo}</span></Td>
                <Td><span className="text-xs">{[filial.municipio, filial.provincia].filter(Boolean).join(" · ") || "—"}</span></Td>
                <Td><span className="text-xs">{filial.telefone ?? "—"}</span></Td>
                <Td>{filial.caixas_abertas > 0 ? <Selo tom="sucesso">Aberta</Selo> : <Selo>Fechada</Selo>}</Td>
                <Td><span className="text-xs text-muted">{dataAO(filial.criado_em)}</span></Td>
                <Td className="text-right">
                  {temPermissao("filiais:escrever") && (
                    <button
                      type="button"
                      onClick={() => abrirEdicao(filial)}
                      className="text-xs font-medium text-content hover:underline"
                    >
                      Editar
                    </button>
                  )}
                </Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      <Modal
        aberto={modal}
        titulo={emEdicao ? "Editar filial" : "Nova filial"}
        descricao="O código identifica a filial na numeração de documentos."
        onFechar={() => setModal(false)}
      >
        <form onSubmit={guardar} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo etiqueta="Nome" required value={formulario.nome} onChange={(e) => setFormulario({ ...formulario, nome: e.target.value })} />
            <Campo
              etiqueta="Código"
              required
              disabled={Boolean(emEdicao)}
              value={formulario.codigo}
              onChange={(e) => setFormulario({ ...formulario, codigo: e.target.value.toUpperCase() })}
              placeholder="TAL"
            />
            <Campo etiqueta="Município" value={formulario.municipio} onChange={(e) => setFormulario({ ...formulario, municipio: e.target.value })} />
            <Campo etiqueta="Província" value={formulario.provincia} onChange={(e) => setFormulario({ ...formulario, provincia: e.target.value })} />
            <Campo etiqueta="Telefone" value={formulario.telefone} onChange={(e) => setFormulario({ ...formulario, telefone: e.target.value })} />
            <Campo etiqueta="Endereço" value={formulario.endereco} onChange={(e) => setFormulario({ ...formulario, endereco: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2 border-t border-line/70 pt-3">
            <Botao type="button" variante="secundario" onClick={() => setModal(false)}>Cancelar</Botao>
            <Botao type="submit" carregando={aProcessar}>{emEdicao ? "Guardar" : "Criar filial"}</Botao>
          </div>
        </form>
      </Modal>
    </Pagina>
  );
}
