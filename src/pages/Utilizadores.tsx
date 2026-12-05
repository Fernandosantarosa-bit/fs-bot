import { useCallback, useEffect, useState } from "react";
import { Plus, ShieldCheck } from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dataHoraAO, ETIQUETAS_PAPEL } from "../lib/format";
import {
  Alerta, Botao, Campo, Carregando, Cartao, Modal, Pagina, Selo, Seletor, Tabela, Td, Th, Vazio,
} from "../components/ui";

interface Membro {
  membro_id: string; utilizador_id: string; nome: string; email: string; telefone: string | null;
  papel: string; ativo: number; criado_em: string; ultimo_acesso_em: string | null;
  filiais_restritas: string | null;
}

export default function Utilizadores() {
  const { temPermissao, sessao } = useAuth();
  const [membros, setMembros] = useState<Membro[]>([]);
  const [perfis, setPerfis] = useState<string[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [modal, setModal] = useState(false);
  const [aProcessar, setAProcessar] = useState(false);
  const [formulario, setFormulario] = useState({ nome: "", email: "", telefone: "", papel: "operador_caixa", palavraPasse: "" });

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const resposta = await pedir<{ dados: Membro[]; perfis: string[] }>("/utilizadores");
      setMembros(resposta.dados);
      setPerfis(resposta.perfis);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar a equipa.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => { void carregar(); }, [carregar, sessao?.filial_id]);

  const criar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setAProcessar(true);
    setErro(null);
    try {
      await pedir("/utilizadores", { metodo: "POST", corpo: formulario });
      setAviso("Utilizador criado e associado a esta empresa.");
      setModal(false);
      setFormulario({ nome: "", email: "", telefone: "", papel: "operador_caixa", palavraPasse: "" });
      await carregar();
      window.setTimeout(() => setAviso(null), 4000);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível criar o utilizador.");
    } finally {
      setAProcessar(false);
    }
  };

  const alterar = async (membro: Membro, alteracoes: { papel?: string; ativo?: boolean }) => {
    try {
      await pedir(`/utilizadores/${membro.membro_id}`, { metodo: "PATCH", corpo: alteracoes });
      setAviso("Permissões actualizadas.");
      await carregar();
      window.setTimeout(() => setAviso(null), 4000);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível actualizar as permissões.");
    }
  };

  return (
    <Pagina
      titulo="Utilizadores e permissões"
      descricao="Perfis definem o que cada pessoa pode fazer. As permissões são verificadas no servidor em cada pedido."
      accoes={temPermissao("utilizadores:escrever") ? (
        <Botao icone={<Plus className="h-4 w-4" />} onClick={() => setModal(true)}>Novo utilizador</Botao>
      ) : undefined}
    >
      {erro && <Alerta>{erro}</Alerta>}
      {aviso && <Alerta tom="sucesso">{aviso}</Alerta>}

      <Cartao>
        {carregando ? (
          <Carregando />
        ) : membros.length === 0 ? (
          <Vazio titulo="Sem utilizadores" descricao="Convide a equipa da farmácia." />
        ) : (
          <Tabela cabecalho={(
            <tr>
              <Th>Utilizador</Th>
              <Th>Perfil</Th>
              <Th>Filiais</Th>
              <Th>Último acesso</Th>
              <Th>Estado</Th>
              <Th />
            </tr>
          )}>
            {membros.map((membro) => (
              <tr key={membro.membro_id}>
                <Td>
                  <p className="font-medium text-content">{membro.nome}</p>
                  <p className="text-[11px] text-muted">{membro.email}</p>
                </Td>
                <Td>
                  {temPermissao("utilizadores:escrever") && membro.utilizador_id !== sessao?.utilizador.id ? (
                    <select
                      value={membro.papel}
                      onChange={(evento) => void alterar(membro, { papel: evento.target.value })}
                      className="rounded-md border border-line px-2 py-1 text-xs text-content focus:border-sky-500 focus:outline-none"
                    >
                      {perfis.map((perfil) => (
                        <option key={perfil} value={perfil}>{ETIQUETAS_PAPEL[perfil] ?? perfil}</option>
                      ))}
                    </select>
                  ) : (
                    <Selo tom="info">{ETIQUETAS_PAPEL[membro.papel] ?? membro.papel}</Selo>
                  )}
                </Td>
                <Td><span className="text-xs">{membro.filiais_restritas ?? "Todas"}</span></Td>
                <Td><span className="text-xs text-muted">{dataHoraAO(membro.ultimo_acesso_em)}</span></Td>
                <Td>{Number(membro.ativo) === 1 ? <Selo tom="sucesso">Activo</Selo> : <Selo tom="erro">Inactivo</Selo>}</Td>
                <Td className="text-right">
                  {temPermissao("utilizadores:escrever") && membro.utilizador_id !== sessao?.utilizador.id && (
                    <button
                      type="button"
                      onClick={() => void alterar(membro, { ativo: Number(membro.ativo) === 0 })}
                      className="text-xs font-medium text-content hover:underline"
                    >
                      {Number(membro.ativo) === 1 ? "Desactivar" : "Activar"}
                    </button>
                  )}
                </Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>

      <Cartao titulo="Perfis de acesso" descricao="Resumo das permissões por função (aplicadas no servidor)">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { perfil: "proprietario", texto: "Acesso total à empresa, filiais, equipa e finanças." },
            { perfil: "gerente", texto: "Cadastros, compras, stock, caixa, relatórios e equipa." },
            { perfil: "farmaceutico", texto: "POS, stock, lotes, aprovação de ajustes e autorização de descontos." },
            { perfil: "responsavel_armazem", texto: "Armazém, contagens, aprovação independente e relatórios de stock." },
            { perfil: "operador_stock", texto: "Entradas, contagens e movimentos; não aprova ajustes." },
            { perfil: "operador_caixa", texto: "POS, consulta de vendas e caixa do turno." },
            { perfil: "contabilista", texto: "Leitura financeira, relatórios e auditoria." },
            { perfil: "superadministrador", texto: "Perfil reservado à administração da plataforma." },
          ].map((item) => (
            <div key={item.perfil} className="rounded-md border border-line px-3 py-2.5">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-content">
                <ShieldCheck className="h-3.5 w-3.5 text-mint-600" /> {ETIQUETAS_PAPEL[item.perfil]}
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-muted">{item.texto}</p>
            </div>
          ))}
        </div>
      </Cartao>

      <Modal aberto={modal} titulo="Novo utilizador" descricao="O utilizador fica associado a esta empresa com o perfil escolhido." onFechar={() => setModal(false)}>
        <form onSubmit={criar} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo etiqueta="Nome" required value={formulario.nome} onChange={(e) => setFormulario({ ...formulario, nome: e.target.value })} />
            <Campo etiqueta="Email" type="email" required value={formulario.email} onChange={(e) => setFormulario({ ...formulario, email: e.target.value })} />
            <Campo etiqueta="Telefone" value={formulario.telefone} onChange={(e) => setFormulario({ ...formulario, telefone: e.target.value })} />
            <Seletor
              etiqueta="Perfil"
              opcoes={perfis.map((perfil) => ({ valor: perfil, etiqueta: ETIQUETAS_PAPEL[perfil] ?? perfil }))}
              value={formulario.papel}
              onChange={(e) => setFormulario({ ...formulario, papel: e.target.value })}
            />
          </div>
          <Campo
            etiqueta="Palavra-passe inicial"
            type="password"
            required
            value={formulario.palavraPasse}
            onChange={(e) => setFormulario({ ...formulario, palavraPasse: e.target.value })}
            ajuda="Mínimo 8 caracteres, com letras e números."
          />
          <div className="flex justify-end gap-2 border-t border-line/70 pt-3">
            <Botao type="button" variante="secundario" onClick={() => setModal(false)}>Cancelar</Botao>
            <Botao type="submit" carregando={aProcessar}>Criar utilizador</Botao>
          </div>
        </form>
      </Modal>
    </Pagina>
  );
}
