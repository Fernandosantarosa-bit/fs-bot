import { useEffect, useState } from "react";
import { LockKeyhole, ShieldCheck } from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import {
  CANAIS_COMUNICACAO, ETIQUETAS_CANAL, canaisDoCliente, type ClienteCRM,
} from "../lib/clientes";
import { Alerta, AreaTexto, Botao, Campo, Modal, Seletor } from "./ui";

interface Props {
  aberto: boolean;
  cliente?: ClienteCRM | null;
  onFechar: () => void;
  onGuardado: (cliente: ClienteCRM) => void;
}

interface Formulario {
  nome: string;
  tipo: string;
  telefone: string;
  email: string;
  nif: string;
  documentoNumero: string;
  dataNascimento: string;
  sexo: string;
  endereco: string;
  municipio: string;
  provincia: string;
  pais: string;
  finalidadeDados: string;
  observacoesAdministrativas: string;
  preferenciasAtendimento: string;
  estadoRelacionamento: string;
  consentimentoDados: boolean;
  consentimentoComercial: boolean;
  fidelizacaoInscrito: boolean;
  canais: string[];
}

const VAZIO: Formulario = {
  nome: "", tipo: "cliente", telefone: "", email: "", nif: "", documentoNumero: "",
  dataNascimento: "", sexo: "", endereco: "", municipio: "", provincia: "Luanda",
  pais: "Angola", finalidadeDados: "", observacoesAdministrativas: "",
  preferenciasAtendimento: "", estadoRelacionamento: "activo",
  consentimentoDados: false, consentimentoComercial: false, fidelizacaoInscrito: false,
  canais: [],
};

function aPartirDoCliente(cliente?: ClienteCRM | null): Formulario {
  if (!cliente) return { ...VAZIO };
  return {
    nome: cliente.nome ?? "",
    tipo: cliente.tipo === "paciente" ? "paciente" : "cliente",
    telefone: cliente.telefone ?? "",
    email: cliente.email ?? "",
    nif: cliente.nif ?? "",
    documentoNumero: cliente.documento_numero ?? "",
    dataNascimento: cliente.data_nascimento ? cliente.data_nascimento.slice(0, 10) : "",
    sexo: cliente.sexo ?? "",
    endereco: cliente.endereco ?? "",
    municipio: cliente.municipio ?? "",
    provincia: cliente.provincia ?? "",
    pais: cliente.pais ?? "Angola",
    finalidadeDados: cliente.finalidade_dados ?? "",
    observacoesAdministrativas: cliente.observacoes_administrativas ?? "",
    preferenciasAtendimento: cliente.preferencias_atendimento ?? "",
    estadoRelacionamento: cliente.estado_relacionamento ?? "activo",
    consentimentoDados: Number(cliente.consentimento_dados) === 1,
    consentimentoComercial: Number(cliente.consentimento_comercial) === 1,
    fidelizacaoInscrito: Number(cliente.fidelizacao_inscrito) === 1,
    canais: canaisDoCliente(cliente.canais_comunicacao),
  };
}

function Caixa({ etiqueta, marcado, onChange, ajuda, desactivado }: {
  etiqueta: string; marcado: boolean; onChange: (valor: boolean) => void;
  ajuda?: string; desactivado?: boolean;
}) {
  return (
    <label className={`flex items-start gap-2.5 rounded-lg border border-line bg-surface-2 px-3 py-2.5 ${desactivado ? "opacity-60" : "cursor-pointer hover:border-mint-500/50"}`}>
      <input
        type="checkbox"
        checked={marcado}
        disabled={desactivado}
        onChange={(evento) => onChange(evento.target.checked)}
        className="mt-0.5 h-4 w-4 rounded border-line text-mint-600 focus:ring-mint-500"
      />
      <span>
        <span className="block text-xs font-semibold text-content">{etiqueta}</span>
        {ajuda && <span className="mt-0.5 block text-[11px] leading-relaxed text-muted">{ajuda}</span>}
      </span>
    </label>
  );
}

export default function FormularioCliente({ aberto, cliente, onFechar, onGuardado }: Props) {
  const [formulario, setFormulario] = useState<Formulario>(() => aPartirDoCliente(cliente));
  const [erro, setErro] = useState<string | null>(null);
  const [aGuardar, setAGuardar] = useState(false);

  useEffect(() => {
    if (!aberto) return;
    setFormulario(aPartirDoCliente(cliente));
    setErro(null);
  }, [aberto, cliente]);

  const definir = <C extends keyof Formulario>(campo: C, valor: Formulario[C]) =>
    setFormulario((actual) => ({ ...actual, [campo]: valor }));

  const alternarCanal = (canal: string, activo: boolean) => {
    setFormulario((actual) => ({
      ...actual,
      canais: activo ? [...new Set([...actual.canais, canal])] : actual.canais.filter((c) => c !== canal),
    }));
  };

  const validar = (): string | null => {
    if (!formulario.nome.trim()) return "Indique o nome completo do cliente.";
    if ((formulario.dataNascimento || formulario.sexo) && !formulario.finalidadeDados.trim()) {
      return "Data de nascimento e sexo só podem ser guardados com a finalidade da recolha definida.";
    }
    if (formulario.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(formulario.email)) return "Email inválido.";
    if (formulario.nif && !/^\d{9,14}$/.test(formulario.nif.replace(/\s/g, ""))) return "NIF inválido: use 9 a 14 dígitos.";
    if (formulario.telefone) {
      const digitos = formulario.telefone.replace(/\D/g, "");
      if (digitos.length < 7 || digitos.length > 15) return "Telefone inválido.";
    }
    return null;
  };

  const guardar = async () => {
    const problema = validar();
    if (problema) {
      setErro(problema);
      return;
    }
    setAGuardar(true);
    setErro(null);
    try {
      const corpo = {
        nome: formulario.nome.trim(),
        tipo: formulario.tipo,
        telefone: formulario.telefone || null,
        email: formulario.email || null,
        nif: formulario.nif || null,
        documentoNumero: formulario.documentoNumero || null,
        dataNascimento: formulario.dataNascimento || null,
        sexo: formulario.sexo || null,
        endereco: formulario.endereco || null,
        municipio: formulario.municipio || null,
        provincia: formulario.provincia || null,
        pais: formulario.pais || "Angola",
        finalidadeDados: formulario.finalidadeDados || null,
        observacoesAdministrativas: formulario.observacoesAdministrativas || null,
        preferenciasAtendimento: formulario.preferenciasAtendimento || null,
        consentimentoDados: formulario.consentimentoDados,
        consentimentoComercial: formulario.consentimentoComercial,
        canaisComunicacao: formulario.canais,
        fidelizacaoInscrito: formulario.fidelizacaoInscrito,
        ...(cliente ? { estadoRelacionamento: formulario.estadoRelacionamento } : {}),
      };
      const resposta = cliente
        ? await pedir<{ dados: ClienteCRM }>(`/clientes/${cliente.id}`, { metodo: "PATCH", corpo })
        : await pedir<{ dados: ClienteCRM }>("/clientes", { metodo: "POST", corpo });
      onGuardado(resposta.dados);
      onFechar();
    } catch (falha) {
      if (falha instanceof ErroApi) {
        const campo = falha.detalhes?.campo;
        setErro(campo ? `${falha.message} (${String(campo)})` : falha.message);
      } else {
        setErro("Não foi possível guardar o cliente.");
      }
    } finally {
      setAGuardar(false);
    }
  };

  return (
    <Modal
      aberto={aberto}
      titulo={cliente ? `Editar ${cliente.nome}` : "Novo cliente ou paciente"}
      descricao={cliente ? `Código ${cliente.codigo_cliente ?? "—"} · os dados pessoais ficam protegidos por perfil de acesso.` : "Registo único por organização. O código de cliente é gerado automaticamente."}
      onFechar={onFechar}
      largura="max-w-4xl"
    >
      <div className="space-y-5">
        {erro && <Alerta tom="erro">{erro}</Alerta>}

        <section className="space-y-3">
          <h3 className="font-display text-xs font-semibold uppercase tracking-[0.08em] text-muted">Identificação</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Campo etiqueta="Nome completo *" value={formulario.nome} onChange={(e) => definir("nome", e.target.value)} placeholder="Nome do cliente ou paciente" autoFocus />
            </div>
            <Seletor
              etiqueta="Tipo de registo" value={formulario.tipo}
              onChange={(e) => definir("tipo", e.target.value)}
              opcoes={[{ valor: "cliente", etiqueta: "Cliente" }, { valor: "paciente", etiqueta: "Paciente" }]}
            />
            <Campo etiqueta="NIF (quando aplicável)" value={formulario.nif} onChange={(e) => definir("nif", e.target.value)} inputMode="numeric" placeholder="9 a 14 dígitos" />
            <Campo etiqueta="Telefone" value={formulario.telefone} onChange={(e) => definir("telefone", e.target.value)} placeholder="+244 923 000 000" />
            <Campo etiqueta="Email" type="email" value={formulario.email} onChange={(e) => definir("email", e.target.value)} placeholder="email@dominio.ao" />
            <Campo etiqueta="N.º de documento" value={formulario.documentoNumero} onChange={(e) => definir("documentoNumero", e.target.value)} placeholder="BI, passaporte ou outro" ajuda="Guardado apenas para identificação e facturação." />
            <Campo etiqueta="Data de nascimento" type="date" value={formulario.dataNascimento} onChange={(e) => definir("dataNascimento", e.target.value)} ajuda="Só recolher quando necessário e com finalidade definida." />
            <Seletor
              etiqueta="Sexo" value={formulario.sexo}
              onChange={(e) => definir("sexo", e.target.value)}
              vazio="Não recolher"
              opcoes={[
                { valor: "F", etiqueta: "Feminino" },
                { valor: "M", etiqueta: "Masculino" },
                { valor: "outro", etiqueta: "Outro" },
                { valor: "nao_informado", etiqueta: "Prefere não informar" },
              ]}
              ajuda="Dado opcional, apenas com finalidade legítima."
            />
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="font-display text-xs font-semibold uppercase tracking-[0.08em] text-muted">Contacto e localização</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Campo etiqueta="Endereço" value={formulario.endereco} onChange={(e) => definir("endereco", e.target.value)} placeholder="Rua, número, bairro" />
            </div>
            <Campo etiqueta="Município" value={formulario.municipio} onChange={(e) => definir("municipio", e.target.value)} />
            <Campo etiqueta="Província" value={formulario.provincia} onChange={(e) => definir("provincia", e.target.value)} />
            <Campo etiqueta="País" value={formulario.pais} onChange={(e) => definir("pais", e.target.value)} />
            {cliente && (
              <Seletor
                etiqueta="Estado do relacionamento" value={formulario.estadoRelacionamento}
                onChange={(e) => definir("estadoRelacionamento", e.target.value)}
                opcoes={[
                  { valor: "activo", etiqueta: "Activo" },
                  { valor: "inactivo", etiqueta: "Inactivo" },
                  { valor: "bloqueado", etiqueta: "Bloqueado" },
                ]}
              />
            )}
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="font-display text-xs font-semibold uppercase tracking-[0.08em] text-muted">Atendimento</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <AreaTexto
              etiqueta="Preferências de atendimento (autorizadas)" rows={2}
              value={formulario.preferenciasAtendimento}
              onChange={(e) => definir("preferenciasAtendimento", e.target.value)}
              placeholder="Ex.: contacto por telefone, atendimento no balcão 1"
            />
            <AreaTexto
              etiqueta="Observações administrativas" rows={2}
              value={formulario.observacoesAdministrativas}
              onChange={(e) => definir("observacoesAdministrativas", e.target.value)}
              placeholder="Notas operacionais visíveis à equipa autorizada"
            />
          </div>
        </section>

        <section className="space-y-3 rounded-xl border border-mint-500/25 bg-mint-50/40 p-3.5 dark:bg-mint-500/5">
          <div className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-mint-600" />
            <div>
              <h3 className="font-display text-xs font-semibold uppercase tracking-[0.08em] text-content">Privacidade e consentimento</h3>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                Dados de saúde e informações clínicas têm protecção reforçada e não são usados para marketing.
                O consentimento comercial é opcional e pode ser retirado a qualquer momento.
              </p>
            </div>
          </div>
          <AreaTexto
            etiqueta="Finalidade da recolha" rows={2}
            value={formulario.finalidadeDados}
            onChange={(e) => definir("finalidadeDados", e.target.value)}
            placeholder="Ex.: prestação de cuidados farmacêuticos, histórico de compras e facturação"
            erro={(formulario.dataNascimento || formulario.sexo) && !formulario.finalidadeDados ? "Obrigatória quando indica data de nascimento ou sexo." : undefined}
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <Caixa
              etiqueta="Consentimento para tratamento de dados"
              ajuda="Necessário para gerir a relação e o histórico autorizado."
              marcado={formulario.consentimentoDados}
              onChange={(valor) => definir("consentimentoDados", valor)}
            />
            <Caixa
              etiqueta="Consentimento para comunicações comerciais"
              ajuda="Sem este consentimento não são registadas campanhas comerciais."
              marcado={formulario.consentimentoComercial}
              onChange={(valor) => definir("consentimentoComercial", valor)}
            />
          </div>
          <div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Canais autorizados</p>
            <div className="flex flex-wrap gap-2">
              {CANAIS_COMUNICACAO.map((canal) => {
                const activo = formulario.canais.includes(canal);
                return (
                  <button
                    key={canal}
                    type="button"
                    onClick={() => alternarCanal(canal, !activo)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      activo ? "border-mint-500 bg-mint-500 text-white" : "border-line bg-surface text-muted hover:border-mint-400"
                    }`}
                  >
                    {ETIQUETAS_CANAL[canal] ?? canal}
                  </button>
                );
              })}
            </div>
          </div>
          <Caixa
            etiqueta="Inscrever no programa de fidelização"
            ajuda="A acumulação só ocorre em compras concluídas elegíveis, nunca em vendas anuladas ou devolvidas."
            marcado={formulario.fidelizacaoInscrito}
            onChange={(valor) => definir("fidelizacaoInscrito", valor)}
          />
        </section>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <p className="flex items-center gap-1 text-[11px] text-faint">
            <LockKeyhole className="h-3.5 w-3.5" /> Cada consulta e alteração fica registada em auditoria.
          </p>
          <div className="flex gap-2">
            <Botao variante="secundario" onClick={onFechar}>Cancelar</Botao>
            <Botao onClick={() => void guardar()} carregando={aGuardar}>{cliente ? "Guardar alterações" : "Criar cliente"}</Botao>
          </div>
        </div>
      </div>
    </Modal>
  );
}
