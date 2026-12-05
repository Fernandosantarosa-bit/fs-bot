import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft, CalendarDays, Download, FileCheck2, FileText, Gift, LockKeyhole, Mail,
  MessageSquare, Pencil, Phone, Printer, ShieldCheck, ShoppingBag, Star, Trash2,
  TrendingUp, UserRound, Wallet,
} from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import {
  ETIQUETAS_CANAL, ETIQUETAS_SEGMENTO, canaisDoCliente, type DocumentoPessoal,
  type PerfilCliente,
} from "../lib/clientes";
import { dataAO, dataHoraAO, ETIQUETAS_METODO, kz } from "../lib/format";
import {
  Alerta, AreaTexto, Botao, Campo, Carregando, Cartao, Kpi, Modal, Pagina, Seletor,
  Selo, Tabela, Td, Th, Vazio,
} from "../components/ui";
import FormularioCliente from "../components/FormularioCliente";

type Aba = "resumo" | "fidelizacao" | "comunicacoes" | "privacidade";

const ABAS: { valor: Aba; etiqueta: string }[] = [
  { valor: "resumo", etiqueta: "Resumo e compras" },
  { valor: "fidelizacao", etiqueta: "Fidelização" },
  { valor: "comunicacoes", etiqueta: "Comunicações" },
  { valor: "privacidade", etiqueta: "Privacidade" },
];

const TIPOS_MOVIMENTO: Record<string, string> = {
  acumulacao: "Acumulação",
  reversao_anulacao: "Reversão por anulação",
  reversao_devolucao: "Reversão por devolução",
  resgate: "Resgate",
  expiracao: "Expiração",
  ajuste: "Ajuste",
};

const escaparHtml = (valor: unknown) =>
  String(valor ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export default function ClientePerfil() {
  const { id } = useParams<{ id: string }>();
  const { temPermissao, sessao } = useAuth();
  const [perfil, setPerfil] = useState<PerfilCliente | null>(null);
  const [aba, setAba] = useState<Aba>("resumo");
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [modalEditar, setModalEditar] = useState(false);
  const [aProcessar, setAProcessar] = useState<string | null>(null);
  const [comunicacao, setComunicacao] = useState({ canal: "telefone", assunto: "", mensagem: "", campanha: false });
  const [documento, setDocumento] = useState<{ nome: string; tipo: string; finalidade: string; conteudoBase64: string; tamanho: number } | null>(null);
  const [erroDocumento, setErroDocumento] = useState<string | null>(null);
  const [modalAnonimizar, setModalAnonimizar] = useState(false);
  const [motivoAnonimizacao, setMotivoAnonimizacao] = useState("");
  const [confirmarAnonimizacao, setConfirmarAnonimizacao] = useState(false);
  const [politica, setPolitica] = useState({ retencaoMeses: "60", finalidadePadrao: "Gestão da relação e obrigações legais" });
  const [erroPolitica, setErroPolitica] = useState<string | null>(null);
  const [aGuardarPolitica, setAGuardarPolitica] = useState(false);

  const carregar = useCallback(async (mostrarCarregamento = false) => {
    if (!id) return;
    if (mostrarCarregamento) setCarregando(true);
    setErro(null);
    try {
      const resposta = await pedir<{ dados: PerfilCliente }>(`/clientes/${id}/perfil`);
      setPerfil(resposta.dados);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível abrir o perfil do cliente.");
    } finally {
      setCarregando(false);
    }
  }, [id]);

  useEffect(() => { void carregar(true); }, [carregar, sessao?.filial_id]);

  useEffect(() => {
    if (!aviso) return;
    const temporizador = window.setTimeout(() => setAviso(null), 6000);
    return () => window.clearTimeout(temporizador);
  }, [aviso]);

  useEffect(() => {
    if (!temPermissao("clientes:privacidade")) return;
    void (async () => {
      try {
        const resposta = await pedir<{ dados: { retencao_meses: number; finalidade_padrao: string } }>("/clientes/privacidade/config");
        setPolitica({
          retencaoMeses: String(resposta.dados.retencao_meses ?? 60),
          finalidadePadrao: resposta.dados.finalidade_padrao ?? "Gestão da relação e obrigações legais",
        });
      } catch {
        /* a política é opcional para a consulta do perfil */
      }
    })();
  }, [temPermissao]);

  const cliente = perfil?.cliente;
  const agregados = perfil?.agregados;
  const fidelizacao = perfil?.fidelizacao;
  const podeEscrever = temPermissao("clientes:escrever");
  const podeFidelizacao = temPermissao("clientes:fidelizacao");
  const podeComunicar = temPermissao("clientes:comunicar");
  const podePrivacidade = temPermissao("clientes:privacidade");

  const consentimentoComercial = useMemo(
    () => perfil?.consentimentos.find((consentimento) => consentimento.tipo === "comercial")?.accao === "concedido",
    [perfil],
  );

  const accao = async (chave: string, operacao: () => Promise<void>, sucesso: string) => {
    setAProcessar(chave);
    setErro(null);
    try {
      await operacao();
      setAviso(sucesso);
      await carregar();
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "A operação não foi concluída.");
    } finally {
      setAProcessar(null);
    }
  };

  const alternarFidelizacao = () => {
    if (!id || !fidelizacao) return;
    void accao(
      "inscricao",
      async () => {
        await pedir(`/clientes/${id}/fidelizacao/inscricao`, {
          metodo: "POST", corpo: { inscrito: !fidelizacao.inscrito },
        });
      },
      fidelizacao.inscrito ? "Cliente retirado do programa de fidelização." : "Cliente inscrito no programa de fidelização.",
    );
  };

  const resgatar = (recompensaId: string, nome: string, pontos: number) => {
    if (!id) return;
    if (!window.confirm(`Resgatar “${nome}” por ${pontos} pontos? O resgate fica auditado e não pode ser revertido automaticamente.`)) return;
    void accao(
      `resgate-${recompensaId}`,
      async () => {
        await pedir(`/clientes/${id}/fidelizacao/resgatar`, { metodo: "POST", corpo: { recompensaId } });
      },
      "Resgate criado. Apresente o código no atendimento para aplicar o desconto autorizado.",
    );
  };

  const utilizarResgate = (resgateId: string, codigo: string) => {
    if (!id) return;
    if (!window.confirm(`Marcar o resgate ${codigo} como utilizado? Confirme que o desconto autorizado foi aplicado no atendimento.`)) return;
    void accao(
      `utilizar-${resgateId}`,
      async () => {
        await pedir(`/clientes/${id}/fidelizacao/resgates/${resgateId}/utilizar`, {
          metodo: "PATCH", corpo: { vendaId: null },
        });
      },
      "Resgate marcado como utilizado. A operação ficou auditada.",
    );
  };

  const expirarPontos = () => {
    if (!id) return;
    void accao(
      "expirar",
      async () => { await pedir(`/clientes/${id}/fidelizacao/expirar`, { metodo: "POST" }); },
      "Validade dos pontos verificada. As expirações aplicáveis ficaram registadas.",
    );
  };

  const registarComunicacao = () => {
    if (!id) return;
    if (comunicacao.mensagem.trim().length < 3) {
      setErro("Escreva a mensagem ou o resumo do contacto.");
      return;
    }
    void accao(
      "comunicacao",
      async () => {
        await pedir(`/clientes/${id}/comunicacoes`, {
          metodo: "POST",
          corpo: {
            canal: comunicacao.canal,
            assunto: comunicacao.assunto || null,
            mensagem: comunicacao.mensagem.trim(),
            campanha: comunicacao.campanha,
            enviar: false,
          },
        });
      },
      "Contacto registado no histórico. Nenhuma mensagem é enviada automaticamente sem integração oficial.",
    );
    setComunicacao((actual) => ({ ...actual, assunto: "", mensagem: "", campanha: false }));
  };

  const alterarConsentimento = (concedido: boolean) => {
    if (!id) return;
    void accao(
      "consentimento",
      async () => {
        await pedir(`/clientes/${id}/consentimentos`, {
          metodo: "POST",
          corpo: {
            tipo: "comercial",
            accao: concedido ? "concedido" : "revogado",
            finalidade: concedido
              ? "Comunicações comerciais e campanhas autorizadas"
              : "Pedido de cancelamento de comunicações comerciais",
            canal: "email",
          },
        });
      },
      concedido ? "Consentimento comercial registado." : "Comunicações comerciais canceladas. O opt-out fica registado.",
    );
  };

  const escolherDocumento = (ficheiro: File | undefined) => {
    setErroDocumento(null);
    if (!ficheiro) return;
    if (ficheiro.size > 700 * 1024) {
      setErroDocumento("O documento deve ter no máximo 700 KB para este envio.");
      return;
    }
    const leitor = new FileReader();
    leitor.onload = () => {
      const resultado = String(leitor.result ?? "");
      setDocumento({
        nome: ficheiro.name,
        tipo: ficheiro.type === "application/pdf" ? "pdf" : ficheiro.type.startsWith("image/") ? "imagem" : "outro",
        finalidade: "",
        conteudoBase64: resultado.includes(",") ? resultado.split(",")[1] : resultado,
        tamanho: ficheiro.size,
      });
    };
    leitor.readAsDataURL(ficheiro);
  };

  const anexarDocumento = () => {
    if (!id || !documento) return;
    if (documento.finalidade.trim().length < 5) {
      setErroDocumento("Indique a finalidade legítima e a autorização para guardar este documento.");
      return;
    }
    void accao(
      "documento",
      async () => {
        await pedir(`/clientes/${id}/documentos`, {
          metodo: "POST",
          corpo: {
            nome: documento.nome, tipo: documento.tipo,
            finalidade: documento.finalidade.trim(), conteudoBase64: documento.conteudoBase64,
          },
        });
      },
      "Documento anexado com finalidade registada. O acesso fica limitado a perfis autorizados.",
    );
    setDocumento(null);
  };

  const abrirDocumento = async (item: DocumentoPessoal) => {
    if (!id) return;
    setErro(null);
    try {
      const resposta = await pedir<{ dados: { conteudo: string; nome: string } }>(`/clientes/${id}/documentos/${item.id}`);
      const binario = atob(resposta.dados.conteudo);
      const bytes = new Uint8Array(binario.length);
      for (let i = 0; i < binario.length; i += 1) bytes[i] = binario.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: item.tipo === "pdf" ? "application/pdf" : "application/octet-stream" }));
      window.open(url, "_blank", "noopener,noreferrer");
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível abrir o documento.");
    }
  };

  const removerDocumento = (item: DocumentoPessoal) => {
    if (!id || !window.confirm(`Remover “${item.nome}”? O ficheiro deixa de estar acessível, mas o registo de auditoria mantém-se.`)) return;
    void accao(
      "remover-documento",
      async () => { await pedir(`/clientes/${id}/documentos/${item.id}`, { metodo: "DELETE" }); },
      "Documento removido do acesso activo. A operação ficou auditada.",
    );
  };

  const exportarDados = async () => {
    if (!id) return;
    setAProcessar("exportar");
    setErro(null);
    try {
      const resposta = await pedir<{ dados: unknown }>(`/clientes/${id}/exportar`);
      const url = URL.createObjectURL(new Blob([JSON.stringify(resposta.dados, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `dados-cliente-${cliente?.codigo_cliente ?? id}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setAviso("Exportação de dados gerada. A consulta ficou registada em auditoria.");
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível exportar os dados.");
    } finally {
      setAProcessar(null);
    }
  };

  const guardarPolitica = async () => {
    setAGuardarPolitica(true);
    setErroPolitica(null);
    try {
      await pedir("/clientes/privacidade/config", {
        metodo: "PUT",
        corpo: {
          retencaoMeses: Number(politica.retencaoMeses) || 0,
          finalidadePadrao: politica.finalidadePadrao,
        },
      });
      setAviso("Política de conservação actualizada.");
    } catch (falha) {
      setErroPolitica(falha instanceof ErroApi ? falha.message : "Não foi possível guardar a política.");
    } finally {
      setAGuardarPolitica(false);
    }
  };

  const anonimizar = () => {
    if (!id) return;
    if (motivoAnonimizacao.trim().length < 10 || !confirmarAnonimizacao) {
      setErro("Indique o motivo (mínimo 10 caracteres) e confirme que foi avaliada a retenção legal.");
      return;
    }
    void accao(
      "anonimizar",
      async () => {
        await pedir(`/clientes/${id}/anonimizar`, { metodo: "POST", corpo: { motivo: motivoAnonimizacao.trim() } });
        setModalAnonimizar(false);
        setMotivoAnonimizacao("");
        setConfirmarAnonimizacao(false);
      },
      "Dados pessoais anonimizados. Documentos fiscais e registos obrigatórios foram preservados.",
    );
  };

  const imprimirHistorico = () => {
    if (!perfil) return;
    const janela = window.open("", "_blank");
    if (!janela) {
      setErro("O navegador bloqueou a janela de impressão.");
      return;
    }
    const linhas = perfil.vendas.map((venda) => `
      <tr>
        <td>${escaparHtml(dataHoraAO(venda.criado_em))}</td>
        <td>${escaparHtml(venda.documento_numero ?? venda.numero)}</td>
        <td>${escaparHtml(venda.total_itens)}</td>
        <td>${escaparHtml(kz(venda.total_centavos))}</td>
        <td>${escaparHtml(kz(venda.desconto_centavos))}</td>
        <td>${escaparHtml(venda.metodos ?? "—")}</td>
        <td>${escaparHtml(venda.filial_nome ?? "—")}</td>
        <td>${escaparHtml(venda.estado)}</td>
      </tr>`).join("");
    janela.document.write(`<!doctype html><html lang="pt"><head><meta charset="utf-8" />
      <title>Histórico de compras — ${escaparHtml(cliente?.nome)}</title>
      <style>
        body{font-family:system-ui,sans-serif;margin:24px;color:#111}
        h1{font-size:18px;margin:0 0 4px} p{margin:2px 0;font-size:12px;color:#444}
        table{width:100%;border-collapse:collapse;margin-top:16px;font-size:11px}
        th,td{border:1px solid #bbb;padding:5px;text-align:left} th{background:#eef7f2}
        .total{margin-top:12px;font-size:12px}
      </style></head><body>
      <img src="${window.location.origin}/marca/lugafarma-logo.png" alt="LUGAFARMA — Saúde Sempre ao Seu Alcance" style="height:44px;width:auto;margin-bottom:12px" />
      <h1>${escaparHtml(sessao?.empresa.nome ?? "LUGAFARMA")}</h1>
      <p>Histórico de compras autorizado — ${escaparHtml(cliente?.nome)} (${escaparHtml(cliente?.codigo_cliente ?? "—")})</p>
      <p>Emitido em ${escaparHtml(dataHoraAO(new Date().toISOString()))}. Documento interno; não substitui facturas nem documentos fiscais.</p>
      <table><thead><tr><th>Data</th><th>Documento</th><th>Itens</th><th>Total</th><th>Desconto</th><th>Pagamento</th><th>Farmácia</th><th>Estado</th></tr></thead>
      <tbody>${linhas || '<tr><td colspan="8">Sem compras registadas.</td></tr>'}</tbody></table>
      <p class="total">Total de compras: ${escaparHtml(kz(agregados?.total_centavos ?? 0))} · ${agregados?.total_compras ?? 0} compra(s)</p>
      </body></html>`);
    janela.document.close();
    janela.focus();
    window.setTimeout(() => janela.print(), 350);
  };

  if (carregando && !perfil) {
    return <Pagina titulo="Perfil do cliente"><Carregando texto="A carregar perfil e histórico autorizado…" /></Pagina>;
  }

  if (!perfil || !cliente) {
    return (
      <Pagina
        titulo="Perfil do cliente"
        accoes={<Link to="/app/clientes" className="text-sm font-medium text-mint-600 hover:underline">Voltar aos clientes</Link>}
      >
        <Alerta tom="erro">{erro ?? "Cliente não encontrado nesta organização."}</Alerta>
      </Pagina>
    );
  }

  const iniciais = cliente.nome.split(/\s+/).slice(0, 2).map((parte) => parte[0]?.toUpperCase()).join("");

  return (
    <Pagina
      titulo={cliente.nome}
      descricao={`${cliente.codigo_cliente ?? "Sem código"} · ${cliente.tipo === "paciente" ? "Paciente" : "Cliente"}${cliente.anonimizado ? " · dados anonimizados" : ""}`}
      accoes={(
        <>
          <Link to="/app/clientes" className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-3 py-2 text-sm font-medium text-content hover:bg-surface-2">
            <ArrowLeft className="h-4 w-4" /> Voltar
          </Link>
          <Botao variante="secundario" icone={<Printer className="h-4 w-4" />} onClick={imprimirHistorico}>Imprimir histórico</Botao>
          {podeEscrever && !cliente.anonimizado && (
            <Botao icone={<Pencil className="h-4 w-4" />} onClick={() => setModalEditar(true)}>Editar</Botao>
          )}
        </>
      )}
    >
      {erro && <Alerta tom="erro">{erro}</Alerta>}
      {aviso && <Alerta tom="sucesso">{aviso}</Alerta>}

      <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
        <Cartao>
          <div className="flex flex-wrap items-start gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-mint-600 to-mint-400 font-display text-lg font-bold text-white shadow-sm">
              {iniciais || <UserRound className="h-5 w-5" />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="font-display text-lg font-semibold text-content">{cliente.nome}</h1>
                <Selo tom={cliente.estado_relacionamento === "activo" ? "sucesso" : cliente.estado_relacionamento === "bloqueado" ? "erro" : "neutro"}>
                  {cliente.estado_relacionamento ?? "activo"}
                </Selo>
                <Selo tom={agregados?.segmento === "inactivo" ? "aviso" : "info"}>
                  {ETIQUETAS_SEGMENTO[agregados?.segmento ?? ""] ?? "Sem segmento"}
                </Selo>
                {Number(cliente.fidelizacao_inscrito) === 1 && <Selo tom="sucesso"><Gift className="h-3 w-3" /> Fidelizado</Selo>}
              </div>
              <div className="mt-2 grid gap-x-6 gap-y-1.5 text-xs sm:grid-cols-2">
                <span className="flex items-center gap-1.5 text-muted"><Phone className="h-3.5 w-3.5" /> {cliente.telefone ?? "Sem telefone"}</span>
                <span className="flex items-center gap-1.5 text-muted"><Mail className="h-3.5 w-3.5" /> {cliente.email ?? "Sem email"}</span>
                <span className="text-muted">NIF: {cliente.nif ?? "—"}</span>
                <span className="text-muted">Documento: {cliente.documento_numero ?? "—"}</span>
                <span className="text-muted">Nascimento: {dataAO(cliente.data_nascimento)}</span>
                <span className="text-muted">Registado em {dataAO(cliente.criado_em)}</span>
              </div>
              <p className="mt-2 text-xs text-muted">
                {[cliente.endereco, cliente.municipio, cliente.provincia, cliente.pais].filter(Boolean).join(" · ") || "Sem endereço registado"}
              </p>
            </div>
          </div>
          <div className="mt-4 grid gap-3 border-t border-line pt-3 sm:grid-cols-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Preferências de atendimento</p>
              <p className="mt-1 text-xs leading-relaxed text-content/90">{cliente.preferencias_atendimento ?? "Sem preferências autorizadas."}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Observações administrativas</p>
              <p className="mt-1 text-xs leading-relaxed text-content/90">{cliente.observacoes_administrativas ?? "Sem observações."}</p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Finalidade da recolha</p>
              <p className="mt-1 text-xs leading-relaxed text-content/90">{cliente.finalidade_dados ?? "Não definida."}</p>
            </div>
          </div>
        </Cartao>

        <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
          <Kpi etiqueta="Total de compras" valor={kz(agregados?.total_centavos ?? 0)} detalhe={`${agregados?.total_compras ?? 0} transacção(ões)`} icone={<ShoppingBag className="h-4 w-4" />} tom="navy" />
          <Kpi etiqueta="Ticket médio" valor={kz(agregados?.ticket_medio_centavos ?? 0)} detalhe={`Devolvido: ${kz(agregados?.devolvido_centavos ?? 0)}`} icone={<Wallet className="h-4 w-4" />} tom="mint" />
          <Kpi etiqueta="Última compra" valor={dataAO(agregados?.ultima_compra)} detalhe={agregados?.frequencia_media_dias ? `Frequência ~${agregados.frequencia_media_dias} dias` : "Sem frequência calculada"} icone={<CalendarDays className="h-4 w-4" />} tom="sky" />
          <Kpi etiqueta="Saldo de pontos" valor={String(fidelizacao?.saldo ?? 0)} detalhe={fidelizacao?.activo ? "Programa activo" : "Programa inactivo"} icone={<Star className="h-4 w-4" />} tom="amber" />
        </div>
      </div>

      <div className="scroll-suave flex gap-1 overflow-x-auto border-b border-line">
        {ABAS.filter((item) => item.valor !== "privacidade" || podePrivacidade).map((item) => (
          <button
            key={item.valor}
            type="button"
            onClick={() => setAba(item.valor)}
            className={`whitespace-nowrap border-b-2 px-3.5 py-2.5 text-sm font-medium transition ${
              aba === item.valor
                ? "border-mint-500 text-mint-600"
                : "border-transparent text-muted hover:text-content"
            }`}
          >
            {item.etiqueta}
          </button>
        ))}
      </div>

      {aba === "resumo" && (
        <div className="space-y-4">
          <Cartao titulo="Histórico de compras" descricao="Vendas reais do POS, incluindo devoluções e documentos fiscais. Nenhuma compra é criada ou duplicada pelo CRM." acao={(
            <Botao variante="secundario" icone={<Printer className="h-4 w-4" />} onClick={imprimirHistorico}>Imprimir</Botao>
          )}>
            {perfil.vendas.length === 0 ? (
              <Vazio titulo="Sem compras registadas" descricao="Quando o cliente comprar no POS, o histórico aparece automaticamente." icone={<ShoppingBag className="h-5 w-5" />} />
            ) : (
              <Tabela cabecalho={(
                <tr>
                  <Th>Data</Th><Th>Documento</Th><Th>Itens</Th><Th>Pagamento</Th><Th>Farmácia</Th>
                  <Th>Estado</Th><Th className="text-right">Desconto</Th><Th className="text-right">Total</Th>
                </tr>
              )}>
                {perfil.vendas.map((venda) => (
                  <tr key={venda.id} className="hover:bg-surface-2/70">
                    <Td><span className="whitespace-nowrap text-xs text-muted">{dataHoraAO(venda.criado_em)}</span></Td>
                    <Td>
                      <span className="block font-mono text-[11px] font-medium text-content">{venda.documento_numero ?? venda.numero}</span>
                      {venda.receita_numero && <span className="block text-[10px] text-faint">Receita {venda.receita_numero}</span>}
                    </Td>
                    <Td>{venda.total_itens}</Td>
                    <Td><span className="text-xs">{venda.metodos ? venda.metodos.split(",").map((m) => ETIQUETAS_METODO[m] ?? m).join(", ") : "—"}</span></Td>
                    <Td><span className="text-xs">{venda.filial_nome ?? "—"}</span></Td>
                    <Td>
                      <div className="flex flex-wrap gap-1">
                        <Selo tom={venda.estado === "anulada" ? "erro" : "sucesso"}>{venda.estado === "anulada" ? "Anulada" : "Concluída"}</Selo>
                        {venda.estado_pagamento !== "confirmado" && <Selo tom="aviso">Pagamento pendente</Selo>}
                        {venda.origem === "offline" && <Selo tom="info">Offline</Selo>}
                      </div>
                    </Td>
                    <Td className="text-right text-xs">{kz(venda.desconto_centavos)}</Td>
                    <Td className="text-right font-medium">{kz(venda.total_centavos)}</Td>
                  </tr>
                ))}
              </Tabela>
            )}
          </Cartao>

          <div className="grid gap-4 lg:grid-cols-2">
            <Cartao titulo="Facturas e recibos" descricao="Documentos fiscais ligados às compras deste cliente">
              {perfil.documentos.length === 0 ? (
                <Vazio titulo="Sem documentos fiscais" descricao="Os documentos emitidos no POS aparecem aqui." icone={<FileCheck2 className="h-5 w-5" />} />
              ) : (
                <Tabela cabecalho={<tr><Th>Documento</Th><Th>Tipo</Th><Th>Estado</Th><Th className="text-right">Total</Th></tr>}>
                  {perfil.documentos.map((documentoFiscal) => (
                    <tr key={documentoFiscal.id}>
                      <Td><span className="font-mono text-xs">{documentoFiscal.numero ?? documentoFiscal.serie ?? "—"}</span></Td>
                      <Td><span className="text-xs">{documentoFiscal.tipo}</span></Td>
                      <Td><Selo tom={documentoFiscal.estado === "anulado" ? "erro" : "sucesso"}>{documentoFiscal.estado}</Selo></Td>
                      <Td className="text-right">{kz(documentoFiscal.total_centavos)}</Td>
                    </tr>
                  ))}
                </Tabela>
              )}
            </Cartao>
            <Cartao titulo="Devoluções" descricao="Devoluções parciais ou totais com reposição de stock">
              {perfil.devolucoes.length === 0 ? (
                <Vazio titulo="Sem devoluções" descricao="As devoluções registadas no POS são apresentadas aqui." icone={<TrendingUp className="h-5 w-5" />} />
              ) : (
                <Tabela cabecalho={<tr><Th>Devolução</Th><Th>Venda</Th><Th>Motivo</Th><Th className="text-right">Total</Th></tr>}>
                  {perfil.devolucoes.map((devolucao) => (
                    <tr key={devolucao.id}>
                      <Td><span className="font-mono text-xs">{devolucao.numero}</span><span className="block text-[10px] text-faint">{dataAO(devolucao.criado_em)}</span></Td>
                      <Td><span className="text-xs">{devolucao.venda_numero}</span></Td>
                      <Td><span className="block max-w-[180px] truncate text-xs" title={devolucao.motivo}>{devolucao.motivo}</span></Td>
                      <Td className="text-right">{kz(devolucao.total_centavos)}</Td>
                    </tr>
                  ))}
                </Tabela>
              )}
            </Cartao>
          </div>
        </div>
      )}

      {aba === "fidelizacao" && fidelizacao && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
            <Cartao>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Saldo disponível</p>
                  <p className="mt-1 font-display text-3xl font-semibold text-content">{fidelizacao.saldo} <span className="text-sm font-normal text-muted">pontos</span></p>
                  <p className="mt-1 text-xs text-muted">
                    {fidelizacao.config.pontos_por_1000_kz} pontos por 1.000 Kz · validade {fidelizacao.config.validade_dias} dias
                  </p>
                </div>
                <span className="rounded-xl bg-mint-50 p-2.5 text-mint-600 dark:bg-mint-500/10"><Gift className="h-5 w-5" /></span>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                {podeFidelizacao && (
                  <Botao variante={fidelizacao.inscrito ? "secundario" : "primario"} carregando={aProcessar === "inscricao"} onClick={alternarFidelizacao}>
                    {fidelizacao.inscrito ? "Retirar do programa" : "Inscrever no programa"}
                  </Botao>
                )}
                {podeFidelizacao && fidelizacao.inscrito && (
                  <Botao variante="secundario" carregando={aProcessar === "expirar"} onClick={expirarPontos}>Verificar validade</Botao>
                )}
              </div>
              {!fidelizacao.activo && (
                <p className="mt-3 rounded-lg border border-amberx-500/25 bg-amberx-50 px-3 py-2 text-[11px] text-amberx-600 dark:bg-amberx-500/10">
                  O programa está desactivado. O saldo histórico é preservado, mas não são atribuídos novos pontos.
                </p>
              )}
              <p className="mt-3 text-[11px] leading-relaxed text-faint">
                Apenas compras concluídas e elegíveis acumulam pontos. Anulações revertem todos os pontos; devoluções revertem proporcionalmente.
                Todas as operações são auditadas.
              </p>
            </Cartao>

            <Cartao titulo="Recompensas disponíveis" descricao="Resgate autorizado por permissão de fidelização">
              {fidelizacao.recompensas.length === 0 ? (
                <Vazio titulo="Sem recompensas activas" descricao="A configuração de recompensas está disponível no dashboard de clientes." icone={<Gift className="h-5 w-5" />} />
              ) : (
                <ul className="space-y-2">
                  {fidelizacao.recompensas.map((recompensa) => (
                    <li key={recompensa.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-content">{recompensa.nome}</p>
                        <p className="text-[11px] text-muted">{recompensa.pontos} pontos · desconto {kz(recompensa.desconto_centavos)}</p>
                      </div>
                      {podeFidelizacao && (
                        <Botao
                          variante="secundario"
                          disabled={fidelizacao.saldo < recompensa.pontos || !fidelizacao.inscrito}
                          carregando={aProcessar === `resgate-${recompensa.id}`}
                          onClick={() => resgatar(recompensa.id, recompensa.nome, recompensa.pontos)}
                        >
                          Resgatar
                        </Botao>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Cartao>
          </div>

          <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
            <Cartao titulo="Histórico de pontos" descricao="Movimentos imutáveis com venda, motivo e responsável">
              {fidelizacao.historico.length === 0 ? (
                <Vazio titulo="Sem movimentos de pontos" descricao="Os pontos acumulados no POS aparecem neste histórico." icone={<Star className="h-5 w-5" />} />
              ) : (
                <Tabela cabecalho={<tr><Th>Data</Th><Th>Operação</Th><Th>Motivo</Th><Th>Venda</Th><Th className="text-right">Pontos</Th></tr>}>
                  {fidelizacao.historico.map((movimento) => (
                    <tr key={movimento.id}>
                      <Td><span className="whitespace-nowrap text-xs text-muted">{dataHoraAO(movimento.criado_em)}</span></Td>
                      <Td><span className="text-xs">{TIPOS_MOVIMENTO[movimento.tipo] ?? movimento.tipo}</span></Td>
                      <Td><span className="block max-w-[220px] truncate text-xs text-muted" title={movimento.motivo}>{movimento.motivo}</span></Td>
                      <Td><span className="font-mono text-[10px]">{movimento.venda_numero ?? "—"}</span></Td>
                      <Td className={`text-right font-semibold ${movimento.pontos >= 0 ? "text-mint-600" : "text-alert-600"}`}>
                        {movimento.pontos > 0 ? "+" : ""}{movimento.pontos}
                      </Td>
                    </tr>
                  ))}
                </Tabela>
              )}
            </Cartao>
            <Cartao titulo="Resgates" descricao="Códigos apresentados no atendimento">
              {fidelizacao.resgates.length === 0 ? (
                <Vazio titulo="Sem resgates" descricao="Nenhum resgate foi efectuado por este cliente." icone={<Gift className="h-5 w-5" />} />
              ) : (
                <ul className="divide-y divide-line/70">
                  {fidelizacao.resgates.map((resgate) => (
                    <li key={resgate.id} className="flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-content">{resgate.codigo}</p>
                        <p className="truncate text-[10px] text-faint">{resgate.recompensa_nome ?? "Recompensa"} · {resgate.pontos} pontos</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Selo tom={resgate.estado === "utilizado" ? "sucesso" : resgate.estado === "cancelado" ? "erro" : "aviso"}>{resgate.estado}</Selo>
                        {resgate.estado === "disponivel" && podeFidelizacao && (
                          <button
                            type="button"
                            onClick={() => utilizarResgate(resgate.id, resgate.codigo)}
                            disabled={aProcessar === `utilizar-${resgate.id}`}
                            className="rounded border border-line px-1.5 py-0.5 text-[10px] font-semibold text-mint-700 hover:bg-surface-2 disabled:opacity-50"
                          >
                            Utilizar
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Cartao>
          </div>
        </div>
      )}

      {aba === "comunicacoes" && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
            <Cartao titulo="Registar contacto" descricao="Registo administrativo. Nenhuma mensagem é enviada sem integração oficial.">
              {podeComunicar ? (
                <div className="space-y-3">
                  <Seletor
                    etiqueta="Canal" value={comunicacao.canal}
                    onChange={(evento) => setComunicacao((actual) => ({ ...actual, canal: evento.target.value }))}
                    opcoes={Object.entries(ETIQUETAS_CANAL).map(([valor, etiqueta]) => ({ valor, etiqueta }))}
                  />
                  <Campo etiqueta="Assunto" value={comunicacao.assunto} onChange={(evento) => setComunicacao((actual) => ({ ...actual, assunto: evento.target.value }))} placeholder="Ex.: Confirmação de encomenda" />
                  <AreaTexto etiqueta="Mensagem ou resumo" rows={3} value={comunicacao.mensagem} onChange={(evento) => setComunicacao((actual) => ({ ...actual, mensagem: evento.target.value }))} />
                  <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2">
                    <input
                      type="checkbox" checked={comunicacao.campanha}
                      onChange={(evento) => setComunicacao((actual) => ({ ...actual, campanha: evento.target.checked }))}
                      className="mt-0.5 h-4 w-4 rounded border-line text-mint-600 focus:ring-mint-500"
                    />
                    <span className="text-[11px] leading-relaxed text-muted">Esta comunicação faz parte de uma campanha comercial. Exige consentimento comercial activo.</span>
                  </label>
                  <Botao carregando={aProcessar === "comunicacao"} onClick={registarComunicacao}>Registar contacto</Botao>
                  <p className="text-[11px] leading-relaxed text-faint">
                    Integração WhatsApp/SMS/email não configurada. Por segurança, o sistema não simula envios: apenas registra o contacto e o consentimento.
                  </p>
                </div>
              ) : (
                <p className="text-xs text-muted">O seu perfil não tem permissão para registar comunicações.</p>
              )}
            </Cartao>

            <Cartao titulo="Preferências e consentimento" descricao="O opt-out é imediato e fica registado">
              <div className="rounded-lg border border-line bg-surface-2 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-content">Comunicações comerciais</p>
                    <p className="text-[11px] text-muted">{consentimentoComercial ? "Consentimento activo" : "Sem consentimento activo"}</p>
                  </div>
                  <Selo tom={consentimentoComercial ? "sucesso" : "aviso"}>{consentimentoComercial ? "Autorizado" : "Bloqueado"}</Selo>
                </div>
                {podeComunicar && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Botao variante="secundario" carregando={aProcessar === "consentimento"} onClick={() => alterarConsentimento(!consentimentoComercial)}>
                      {consentimentoComercial ? "Cancelar comunicações" : "Registar consentimento"}
                    </Botao>
                  </div>
                )}
              </div>
              <div className="mt-3">
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Canais registados</p>
                <div className="flex flex-wrap gap-1.5">
                  {canaisDoCliente(cliente.canais_comunicacao).map((canal) => (
                    <Selo key={canal} tom="info">{ETIQUETAS_CANAL[canal] ?? canal}</Selo>
                  ))}
                  {canaisDoCliente(cliente.canais_comunicacao).length === 0 ? <span className="text-xs text-faint">Nenhum canal autorizado.</span> : null}
                </div>
              </div>
              <div className="mt-4">
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">Histórico de consentimentos</p>
                {perfil.consentimentos.length === 0 ? (
                  <p className="text-xs text-faint">Sem registos de consentimento.</p>
                ) : (
                  <ul className="divide-y divide-line/70">
                    {perfil.consentimentos.map((consentimento) => (
                      <li key={consentimento.id} className="flex items-start justify-between gap-2 py-1.5">
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-content">{consentimento.tipo} · {consentimento.accao}</p>
                          <p className="truncate text-[10px] text-faint">{consentimento.finalidade ?? "Sem finalidade indicada"}</p>
                        </div>
                        <span className="shrink-0 text-[10px] text-faint">{dataAO(consentimento.criado_em)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Cartao>
          </div>

          <Cartao titulo="Histórico de comunicações" descricao="Contactos administrativos e campanhas autorizadas">
            {perfil.comunicacoes.length === 0 ? (
              <Vazio titulo="Sem comunicações registadas" descricao="Os contactos registados pela equipa aparecem aqui." icone={<MessageSquare className="h-5 w-5" />} />
            ) : (
              <Tabela cabecalho={<tr><Th>Data</Th><Th>Canal</Th><Th>Assunto</Th><Th>Mensagem</Th><Th>Campanha</Th><Th>Estado</Th></tr>}>
                {perfil.comunicacoes.map((item) => (
                  <tr key={item.id}>
                    <Td><span className="whitespace-nowrap text-xs text-muted">{dataHoraAO(item.criado_em)}</span></Td>
                    <Td><span className="text-xs">{ETIQUETAS_CANAL[item.canal] ?? item.canal}</span></Td>
                    <Td><span className="text-xs">{item.assunto ?? "—"}</span></Td>
                    <Td><span className="block max-w-[260px] truncate text-xs text-muted" title={item.mensagem}>{item.mensagem}</span></Td>
                    <Td>{item.campanha ? <Selo tom="aviso">Sim</Selo> : <span className="text-xs text-faint">Não</span>}</Td>
                    <Td><Selo tom={item.estado === "enviado" ? "sucesso" : "neutro"}>{item.estado}</Selo></Td>
                  </tr>
                ))}
              </Tabela>
            )}
          </Cartao>
        </div>
      )}

      {aba === "privacidade" && podePrivacidade && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <Cartao titulo="Documentos pessoais" descricao="Apenas com necessidade legítima, finalidade registada e autorização adequada">
              <div className="space-y-2">
                <input
                  type="file"
                  accept=".pdf,image/*"
                  onChange={(evento) => escolherDocumento(evento.target.files?.[0])}
                  className="block w-full rounded-md border border-line bg-surface-2 px-2.5 py-1.5 text-xs text-content file:mr-3 file:rounded file:border-0 file:bg-surface-3 file:px-2 file:py-1 file:text-xs file:font-medium file:text-content"
                />
                {documento && (
                  <div className="rounded-lg border border-line bg-surface-2 p-2.5">
                    <p className="text-xs font-medium text-content">{documento.nome} <span className="text-faint">({Math.round(documento.tamanho / 1024)} KB)</span></p>
                    <AreaTexto
                      etiqueta="Finalidade e autorização" rows={2}
                      value={documento.finalidade}
                      onChange={(evento) => setDocumento((actual) => actual ? { ...actual, finalidade: evento.target.value } : actual)}
                      placeholder="Ex.: comprovativo de beneficiário para facturação, autorizado pelo titular"
                    />
                    <div className="mt-2 flex gap-2">
                      <Botao variante="secundario" onClick={() => setDocumento(null)}>Cancelar</Botao>
                      <Botao carregando={aProcessar === "documento"} onClick={anexarDocumento}>Anexar</Botao>
                    </div>
                  </div>
                )}
                {erroDocumento && <Alerta tom="erro">{erroDocumento}</Alerta>}
                {perfil.documentos_pessoais.length === 0 ? (
                  <p className="py-2 text-xs text-faint">Sem documentos pessoais anexados.</p>
                ) : (
                  <ul className="divide-y divide-line/70">
                    {perfil.documentos_pessoais.map((item) => (
                      <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-content">{item.nome}</p>
                          <p className="truncate text-[10px] text-faint">{item.finalidade} · {Math.round(item.tamanho_bytes / 1024)} KB</p>
                        </div>
                        <div className="flex gap-1">
                          <button type="button" onClick={() => void abrirDocumento(item)} className="rounded p-1.5 text-muted hover:bg-surface-2 hover:text-content" aria-label="Abrir documento"><FileText className="h-3.5 w-3.5" /></button>
                          <button type="button" onClick={() => removerDocumento(item)} className="rounded p-1.5 text-alert-600 hover:bg-alert-50" aria-label="Remover documento"><Trash2 className="h-3.5 w-3.5" /></button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Cartao>

            <Cartao titulo="Direitos do titular" descricao="Acesso, correcção, exportação e anonimização quando legalmente permitido">
              <div className="space-y-3">
                <div className="rounded-lg border border-line bg-surface-2 px-3 py-2.5">
                  <p className="text-xs font-semibold text-content">Exportação de dados</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-muted">Gera um ficheiro JSON com dados cadastrais, compras, consentimentos e fidelização. O acesso fica auditado.</p>
                  <Botao variante="secundario" className="mt-2" icone={<Download className="h-4 w-4" />} carregando={aProcessar === "exportar"} onClick={() => void exportarDados()}>Exportar dados</Botao>
                </div>
                <div className="rounded-lg border border-line bg-surface-2 px-3 py-2.5">
                  <p className="text-xs font-semibold text-content">Política de conservação</p>
                  <div className="mt-2 grid gap-2 sm:grid-cols-[.6fr_1.4fr]">
                    <Campo etiqueta="Retenção (meses)" type="number" min={0} value={politica.retencaoMeses} onChange={(evento) => setPolitica((actual) => ({ ...actual, retencaoMeses: evento.target.value }))} />
                    <Campo etiqueta="Finalidade padrão" value={politica.finalidadePadrao} onChange={(evento) => setPolitica((actual) => ({ ...actual, finalidadePadrao: evento.target.value }))} />
                  </div>
                  {erroPolitica && <p className="mt-1 text-[11px] text-alert-600">{erroPolitica}</p>}
                  <Botao variante="secundario" className="mt-2" carregando={aGuardarPolitica} onClick={() => void guardarPolitica()}>Guardar política</Botao>
                </div>
                {temPermissao("clientes:anonimizar") && !cliente.anonimizado && (
                  <div className="rounded-lg border border-alert-500/25 bg-alert-50/60 px-3 py-2.5 dark:bg-alert-500/10">
                    <p className="text-xs font-semibold text-alert-600">Anonimização</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                      Remove os dados pessoais e mantém o código e os registos obrigatórios. É bloqueada quando existem documentos fiscais que devem ser conservados.
                    </p>
                    <Botao variante="perigo" className="mt-2" onClick={() => setModalAnonimizar(true)}>Anonimizar cliente</Botao>
                  </div>
                )}
              </div>
            </Cartao>
          </div>

          <Cartao titulo="Registo de acessos" descricao="Consultas, alterações, exportações e operações sobre documentos">
            {perfil.acessos.length === 0 ? (
              <Vazio titulo="Sem acessos registados" descricao="As consultas autorizadas a este perfil são registadas aqui." icone={<LockKeyhole className="h-5 w-5" />} />
            ) : (
              <Tabela cabecalho={<tr><Th>Data</Th><Th>Utilizador</Th><Th>Acção</Th><Th>Detalhe</Th></tr>}>
                {perfil.acessos.map((acesso) => (
                  <tr key={acesso.id}>
                    <Td><span className="whitespace-nowrap text-xs text-muted">{dataHoraAO(acesso.criado_em)}</span></Td>
                    <Td><span className="text-xs">{acesso.utilizador_nome ?? "Sistema"}</span></Td>
                    <Td><Selo tom="info">{acesso.acao}</Selo></Td>
                    <Td><span className="block max-w-[280px] truncate text-xs text-muted" title={acesso.detalhe ?? ""}>{acesso.detalhe ?? "—"}</span></Td>
                  </tr>
                ))}
              </Tabela>
            )}
            <p className="mt-3 flex items-center gap-1 text-[11px] text-faint">
              <ShieldCheck className="h-3.5 w-3.5" /> Dados clínicos e de saúde têm acesso restrito e não são utilizados para segmentação comercial.
            </p>
          </Cartao>
        </div>
      )}

      <FormularioCliente
        aberto={modalEditar}
        cliente={cliente}
        onFechar={() => setModalEditar(false)}
        onGuardado={() => {
          setAviso("Dados do cliente actualizados.");
          void carregar();
        }}
      />

      <Modal
        aberto={modalAnonimizar}
        titulo="Anonimizar dados pessoais"
        descricao="Operação irreversível. O histórico de vendas, documentos fiscais e auditoria são preservados sem identificar a pessoa."
        onFechar={() => setModalAnonimizar(false)}
        largura="max-w-lg"
      >
        <div className="space-y-3">
          <AreaTexto
            etiqueta="Motivo e fundamento legal" rows={3}
            value={motivoAnonimizacao}
            onChange={(evento) => setMotivoAnonimizacao(evento.target.value)}
            placeholder="Ex.: pedido de eliminação do titular, sem documentos fiscais associados"
          />
          <label className="flex items-start gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2.5">
            <input
              type="checkbox" checked={confirmarAnonimizacao}
              onChange={(evento) => setConfirmarAnonimizacao(evento.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-line text-alert-600 focus:ring-alert-500"
            />
            <span className="text-[11px] leading-relaxed text-muted">
              Confirmo que foi avaliada a obrigação de conservação fiscal e que a anonimização é legalmente permitida.
            </span>
          </label>
          <div className="flex justify-end gap-2">
            <Botao variante="secundario" onClick={() => setModalAnonimizar(false)}>Cancelar</Botao>
            <Botao variante="perigo" carregando={aProcessar === "anonimizar"} onClick={anonimizar}>Confirmar anonimização</Botao>
          </div>
        </div>
      </Modal>
    </Pagina>
  );
}
