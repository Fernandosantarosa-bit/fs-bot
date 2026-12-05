import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowDownUp, ChevronLeft, ChevronRight, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { kzInput, paraCentavos } from "../lib/format";
import { useAvisos } from "../lib/toasts";
import {
  Alerta, AreaTexto, Botao, Campo, Cartao, Modal, Pagina, Seletor, SkeletonTabela, Tabela, Td, Th, Vazio, cn,
} from "./ui";

export type Registro = Record<string, unknown>;

export interface Coluna {
  chave: string;
  titulo: string;
  render?: (item: Registro) => ReactNode;
  className?: string;
}

export interface CampoFormulario {
  nome: string;
  etiqueta: string;
  tipo?: "texto" | "numero" | "dinheiro" | "data" | "select" | "checkbox" | "email" | "textarea";
  opcoes?: { valor: string; etiqueta: string }[];
  obrigatorio?: boolean;
  ajuda?: string;
  lugar?: string;
}

interface Props {
  titulo: string;
  descricao: string;
  endpoint: string;
  singular: string;
  colunas: Coluna[];
  campos: CampoFormulario[];
  podeEscrever: boolean;
  nota?: ReactNode;
  accoesExtra?: ReactNode;
  porPagina?: number;
}

type ValoresFormulario = Record<string, string | boolean>;

const POR_PAGINA = 12;

function validarCampo(campo: CampoFormulario, valor: string | boolean): string | null {
  if (campo.tipo === "checkbox") return null;
  const texto = String(valor ?? "").trim();
  if (!texto) return campo.obrigatorio ? `Indique ${campo.etiqueta.toLowerCase()}.` : null;
  if (campo.tipo === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(texto)) return "Email inválido.";
  if (campo.tipo === "dinheiro" && !/^\d+([.,]\d{1,2})?$/.test(texto.replace(/\s/g, ""))) return "Valor inválido.";
  if (campo.tipo === "numero" && Number.isNaN(Number(texto))) return "Número inválido.";
  if (campo.tipo === "data" && !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return "Data inválida.";
  return null;
}

export default function RecursoPage({
  titulo, descricao, endpoint, singular, colunas, campos, podeEscrever, nota, accoesExtra, porPagina = POR_PAGINA,
}: Props) {
  const avisos = useAvisos();
  const [itens, setItens] = useState<Registro[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [pesquisa, setPesquisa] = useState("");
  const [ordem, setOrdem] = useState<{ chave: string; asc: boolean } | null>(null);
  const [pagina, setPagina] = useState(0);
  const [modalAberto, setModalAberto] = useState(false);
  const [emEdicao, setEmEdicao] = useState<Registro | null>(null);
  const [valores, setValores] = useState<ValoresFormulario>({});
  const [erros, setErros] = useState<Record<string, string | null>>({});
  const [erroFormulario, setErroFormulario] = useState<string | null>(null);
  const [aSubmeter, setASubmeter] = useState(false);
  const [aRemover, setARemover] = useState<Registro | null>(null);
  const [aDesactivar, setADesactivar] = useState(false);

  const carregar = useCallback(async (termo = "") => {
    setCarregando(true);
    setErro(null);
    try {
      const resposta = await pedir<{ dados: Registro[] }>(`${endpoint}${termo ? `?q=${encodeURIComponent(termo)}` : ""}`);
      setItens(resposta.dados);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar os registos.");
      setItens([]);
    } finally {
      setCarregando(false);
    }
  }, [endpoint]);

  useEffect(() => {
    const temporizador = window.setTimeout(() => void carregar(pesquisa), 260);
    return () => window.clearTimeout(temporizador);
  }, [carregar, pesquisa]);

  useEffect(() => {
    setPagina(0);
  }, [pesquisa, ordem]);

  const ordenados = useMemo(() => {
    if (!ordem) return itens;
    const copia = [...itens];
    copia.sort((a, b) => {
      const va = a[ordem.chave];
      const vb = b[ordem.chave];
      const na = Number(va);
      const nb = Number(vb);
      const comparacao =
        !Number.isNaN(na) && !Number.isNaN(nb) && va !== null && vb !== null && va !== "" && vb !== ""
          ? na - nb
          : String(va ?? "").localeCompare(String(vb ?? ""), "pt");
      return ordem.asc ? comparacao : -comparacao;
    });
    return copia;
  }, [itens, ordem]);

  const totalPaginas = Math.max(1, Math.ceil(ordenados.length / porPagina));
  const visiveis = ordenados.slice(pagina * porPagina, pagina * porPagina + porPagina);

  const abrirNovo = () => {
    const iniciais: ValoresFormulario = {};
    for (const campo of campos) iniciais[campo.nome] = campo.tipo === "checkbox" ? false : "";
    setValores(iniciais);
    setErros({});
    setEmEdicao(null);
    setErroFormulario(null);
    setModalAberto(true);
  };

  const abrirEdicao = (item: Registro) => {
    const iniciais: ValoresFormulario = {};
    for (const campo of campos) {
      const bruto = item[campo.nome];
      if (campo.tipo === "checkbox") iniciais[campo.nome] = Boolean(bruto);
      else if (campo.tipo === "dinheiro") iniciais[campo.nome] = kzInput(Number(bruto ?? 0));
      else if (campo.tipo === "data") iniciais[campo.nome] = bruto ? String(bruto).slice(0, 10) : "";
      else iniciais[campo.nome] = bruto === null || bruto === undefined ? "" : String(bruto);
    }
    setValores(iniciais);
    setErros({});
    setEmEdicao(item);
    setErroFormulario(null);
    setModalAberto(true);
  };

  const alterar = (campo: CampoFormulario, valor: string | boolean) => {
    setValores((actuais) => ({ ...actuais, [campo.nome]: valor }));
    setErros((actuais) => ({ ...actuais, [campo.nome]: validarCampo(campo, valor) }));
  };

  const submeter = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErroFormulario(null);

    const novosErros: Record<string, string | null> = {};
    for (const campo of campos) novosErros[campo.nome] = validarCampo(campo, valores[campo.nome]);
    setErros(novosErros);
    if (Object.values(novosErros).some(Boolean)) {
      setErroFormulario("Corrija os campos assinalados antes de guardar.");
      return;
    }

    const corpo: Record<string, unknown> = {};
    for (const campo of campos) {
      const valor = valores[campo.nome];
      if (campo.tipo === "checkbox") {
        corpo[campo.nome] = Boolean(valor);
        continue;
      }
      const texto = String(valor ?? "").trim();
      if (!texto) continue;
      if (campo.tipo === "dinheiro") corpo[campo.nome] = paraCentavos(texto);
      else if (campo.tipo === "numero") corpo[campo.nome] = Number(texto);
      else corpo[campo.nome] = texto;
    }

    setASubmeter(true);
    try {
      if (emEdicao) {
        await pedir(`${endpoint}/${String(emEdicao.id)}`, { metodo: "PATCH", corpo });
        avisos.sucesso(`${singular} actualizado com sucesso.`);
      } else {
        await pedir(endpoint, { metodo: "POST", corpo });
        avisos.sucesso(`${singular} criado com sucesso.`);
      }
      setModalAberto(false);
      await carregar(pesquisa);
    } catch (falha) {
      setErroFormulario(falha instanceof ErroApi ? falha.message : "Não foi possível guardar o registo.");
    } finally {
      setASubmeter(false);
    }
  };

  const confirmarRemocao = async () => {
    if (!aRemover) return;
    setADesactivar(true);
    try {
      await pedir(`${endpoint}/${String(aRemover.id)}`, { metodo: "DELETE" });
      avisos.sucesso(`${singular} removido do sistema.`);
      setARemover(null);
      await carregar(pesquisa);
    } catch (falha) {
      avisos.erro(falha instanceof ErroApi ? falha.message : "Não foi possível remover o registo.");
    } finally {
      setADesactivar(false);
    }
  };

  return (
    <Pagina
      titulo={titulo}
      descricao={descricao}
      accoes={
        <>
          {accoesExtra}
          {podeEscrever && (
            <Botao icone={<Plus className="h-4 w-4" />} onClick={abrirNovo}>
              Novo {singular.toLowerCase()}
            </Botao>
          )}
        </>
      }
    >
      {nota}

      <Cartao className="overflow-hidden">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
            <input
              value={pesquisa}
              onChange={(evento) => setPesquisa(evento.target.value)}
              placeholder={`Filtrar ${titulo.toLowerCase()}…`}
              aria-label="Filtro instantâneo"
              className="w-full rounded-md border border-line bg-surface-2 py-2 pl-9 pr-3 text-sm text-content placeholder:text-faint transition-colors focus:border-sky-400 focus:bg-surface focus:outline-none focus:ring-4 focus:ring-sky-500/10"
            />
          </div>
          <span className="ml-auto text-[11px] font-medium text-faint">
            {carregando ? "A carregar…" : `${ordenados.length} registo(s)`}
          </span>
        </div>

        {erro && <div className="mb-3"><Alerta tom="erro">{erro}</Alerta></div>}

        {carregando ? (
          <div className="px-1 py-2">
            <SkeletonTabela linhas={7} colunas={Math.max(3, colunas.length)} />
          </div>
        ) : ordenados.length === 0 ? (
          <Vazio
            titulo="Ainda não existem registos"
            descricao={
              pesquisa
                ? "Nenhum registo corresponde ao filtro aplicado."
                : `Assim que criar o primeiro ${singular.toLowerCase()}, ele aparece aqui. O LUGAFARMA só apresenta dados reais registados na sua farmácia.`
            }
            acao={
              podeEscrever && !pesquisa ? (
                <Botao variante="secundario" icone={<Plus className="h-4 w-4" />} onClick={abrirNovo}>
                  Criar {singular.toLowerCase()}
                </Botao>
              ) : undefined
            }
          />
        ) : (
          <>
            <Tabela
              cabecalho={
                <tr>
                  {colunas.map((coluna) => (
                    <Th key={coluna.chave} className={coluna.className}>
                      <button
                        type="button"
                        onClick={() =>
                          setOrdem((actual) =>
                            actual?.chave === coluna.chave ? { chave: coluna.chave, asc: !actual.asc } : { chave: coluna.chave, asc: true },
                          )
                        }
                        className="inline-flex items-center gap-1 transition hover:text-content"
                      >
                        {coluna.titulo}
                        <ArrowDownUp
                          className={cn(
                            "h-3 w-3 transition-opacity",
                            ordem?.chave === coluna.chave ? "text-sky-500 opacity-100" : "opacity-30",
                          )}
                        />
                      </button>
                    </Th>
                  ))}
                  {podeEscrever && <Th className="text-right">Acções</Th>}
                </tr>
              }
            >
              {visiveis.map((item, indice) => (
                <tr
                  key={String(item.id ?? indice)}
                  className="transition-colors hover:bg-surface-2/70"
                >
                  {colunas.map((coluna) => (
                    <Td key={coluna.chave} className={coluna.className}>
                      {coluna.render ? coluna.render(item) : (item[coluna.chave] as ReactNode) ?? "—"}
                    </Td>
                  ))}
                  {podeEscrever && (
                    <Td className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => abrirEdicao(item)}
                          className="rounded-md p-1.5 text-muted transition hover:bg-surface-3 hover:text-sky-500"
                          aria-label="Editar"
                          title="Editar"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setARemover(item)}
                          className="rounded-md p-1.5 text-muted transition hover:bg-alert-50 hover:text-alert-500 dark:hover:bg-alert-500/10"
                          aria-label="Remover"
                          title="Remover"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </Td>
                  )}
                </tr>
              ))}
            </Tabela>

            {totalPaginas > 1 && (
              <div className="mt-3 flex items-center justify-between gap-2 text-xs text-muted">
                <span>
                  Página {pagina + 1} de {totalPaginas}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPagina((valor) => Math.max(0, valor - 1))}
                    disabled={pagina === 0}
                    className="rounded-md border border-line p-1.5 transition hover:bg-surface-2 disabled:opacity-40"
                    aria-label="Página anterior"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPagina((valor) => Math.min(totalPaginas - 1, valor + 1))}
                    disabled={pagina >= totalPaginas - 1}
                    className="rounded-md border border-line p-1.5 transition hover:bg-surface-2 disabled:opacity-40"
                    aria-label="Página seguinte"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </Cartao>

      <Modal
        aberto={modalAberto}
        titulo={`${emEdicao ? "Editar" : "Novo"} ${singular.toLowerCase()}`}
        descricao="Os campos assinalados são obrigatórios."
        onFechar={() => setModalAberto(false)}
        largura="max-w-2xl"
      >
        <form onSubmit={submeter} className="space-y-4" noValidate>
          {erroFormulario && <Alerta tom="erro">{erroFormulario}</Alerta>}
          <div className="grid gap-3 sm:grid-cols-2">
            {campos.map((campo) => {
              const valor = valores[campo.nome];
              if (campo.tipo === "checkbox") {
                return (
                  <label
                    key={campo.nome}
                    className="flex items-center gap-2 rounded-md border border-line bg-surface-2 px-3 py-2.5 text-sm text-content"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(valor)}
                      onChange={(evento) => alterar(campo, evento.target.checked)}
                      className="h-4 w-4 rounded border-line text-sky-500 focus:ring-sky-400"
                    />
                    {campo.etiqueta}
                  </label>
                );
              }
              if (campo.tipo === "select") {
                return (
                  <Seletor
                    key={campo.nome}
                    etiqueta={campo.etiqueta}
                    value={String(valor ?? "")}
                    onChange={(evento) => alterar(campo, evento.target.value)}
                    opcoes={campo.opcoes ?? []}
                    vazio={campo.obrigatorio ? "Selecione…" : "—"}
                    erro={erros[campo.nome] ?? undefined}
                    ajuda={campo.ajuda}
                  />
                );
              }
              if (campo.tipo === "textarea") {
                return (
                  <div key={campo.nome} className="sm:col-span-2">
                    <AreaTexto
                      etiqueta={campo.etiqueta}
                      value={String(valor ?? "")}
                      onChange={(evento) => alterar(campo, evento.target.value)}
                      erro={erros[campo.nome] ?? undefined}
                      rows={3}
                      placeholder={campo.lugar}
                    />
                  </div>
                );
              }
              return (
                <Campo
                  key={campo.nome}
                  etiqueta={campo.etiqueta}
                  type={campo.tipo === "dinheiro" || campo.tipo === "numero" ? "text" : campo.tipo === "data" ? "date" : campo.tipo === "email" ? "email" : "text"}
                  inputMode={campo.tipo === "dinheiro" || campo.tipo === "numero" ? "decimal" : undefined}
                  value={String(valor ?? "")}
                  onChange={(evento) => alterar(campo, evento.target.value)}
                  erro={erros[campo.nome] ?? undefined}
                  ajuda={campo.ajuda}
                  valido={Boolean(String(valor ?? "").trim()) && !erros[campo.nome]}
                  placeholder={campo.lugar}
                />
              );
            })}
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-3">
            <Botao variante="secundario" type="button" onClick={() => setModalAberto(false)}>
              Cancelar
            </Botao>
            <Botao type="submit" carregando={aSubmeter}>
              {emEdicao ? "Guardar alterações" : `Criar ${singular.toLowerCase()}`}
            </Botao>
          </div>
        </form>
      </Modal>

      <Modal
        aberto={Boolean(aRemover)}
        titulo={`Remover ${singular.toLowerCase()}`}
        onFechar={() => setARemover(null)}
        largura="max-w-md"
      >
        <p className="text-sm text-muted">
          Confirma a remoção deste registo? A operação fica registada na auditoria e não pode ser desfeita
          a partir deste ecrã.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Botao variante="secundario" onClick={() => setARemover(null)}>Cancelar</Botao>
          <Botao variante="perigo" carregando={aDesactivar} onClick={() => void confirmarRemocao()}>
            Remover
          </Botao>
        </div>
      </Modal>
    </Pagina>
  );
}
