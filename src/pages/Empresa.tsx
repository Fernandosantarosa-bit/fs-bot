import { useCallback, useEffect, useState } from "react";
import { Clock, Coins, DownloadCloud, ShieldCheck } from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dataHoraAO, paraCentavos } from "../lib/format";
import { Alerta, Botao, Campo, Carregando, Cartao, Pagina, Seletor, Selo, Tabela, Td, Th } from "../components/ui";

interface DadosEmpresa {
  id: string; nome: string; nif: string | null; endereco: string | null;
  telefone: string | null; email: string | null; moeda: string; fuso_horario: string;
}

interface ConfiguracaoPrecificacao {
  lucroPadraoPercentagem: number;
  arredondamentoCentavos: number;
  arredondamentoModo: "nenhum" | "cima" | "baixo" | "mais_proximo";
  percentagensCategoria: Record<string, number>;
}

interface EstadoSync {
  resumo: { estado: string; total: number }[];
  recentes: { operacao_id: string; estado: string; erro: string | null; criado_em: string }[];
  dispositivos: { id: string; nome: string | null; identificador: string; ultima_sincronizacao: string | null }[];
}

export default function Empresa() {
  const { sessao, temPermissao } = useAuth();
  const [empresa, setEmpresa] = useState<DadosEmpresa | null>(null);
  const [sync, setSync] = useState<EstadoSync | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [aProcessar, setAProcessar] = useState(false);
  const [precificacao, setPrecificacao] = useState<ConfiguracaoPrecificacao | null>(null);
  const [lucroTexto, setLucroTexto] = useState("0");
  const [arredondamentoTexto, setArredondamentoTexto] = useState("0.00");
  const [erroPrecificacao, setErroPrecificacao] = useState<string | null>(null);
  const [aGuardarPrecificacao, setAGuardarPrecificacao] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const resposta = await pedir<{ dados: DadosEmpresa }>("/empresa");
      setEmpresa(resposta.dados);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar a empresa.");
    }
    try {
      const estado = await pedir<EstadoSync>("/sync/estado");
      setSync(estado);
    } catch {
      setSync(null);
    }
    try {
      const configuracao = await pedir<{ dados: ConfiguracaoPrecificacao }>("/precificacao/configuracao");
      setPrecificacao(configuracao.dados);
      setLucroTexto(String(configuracao.dados.lucroPadraoPercentagem));
      setArredondamentoTexto(((configuracao.dados.arredondamentoCentavos ?? 0) / 100).toFixed(2));
    } catch {
      setPrecificacao(null);
    }
  }, []);

  useEffect(() => { void carregar(); }, [carregar, sessao?.filial_id]);

  const guardar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (!empresa) return;
    setAProcessar(true);
    setErro(null);
    try {
      const resposta = await pedir<{ dados: DadosEmpresa }>("/empresa", {
        metodo: "PATCH",
        corpo: {
          nome: empresa.nome, nif: empresa.nif ?? "", endereco: empresa.endereco ?? "",
          telefone: empresa.telefone ?? "", email: empresa.email ?? "",
        },
      });
      setEmpresa(resposta.dados);
      setAviso("Dados da empresa actualizados.");
      window.setTimeout(() => setAviso(null), 4000);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível guardar as alterações.");
    } finally {
      setAProcessar(false);
    }
  };

  const guardarPrecificacao = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (!precificacao) return;
    setAGuardarPrecificacao(true);
    setErroPrecificacao(null);
    try {
      const resposta = await pedir<{ dados: ConfiguracaoPrecificacao }>("/precificacao/configuracao", {
        metodo: "PATCH",
        corpo: {
          lucroPadraoPercentagem: Number(lucroTexto.replace(",", ".")) || 0,
          arredondamentoCentavos: paraCentavos(arredondamentoTexto),
          arredondamentoModo: precificacao.arredondamentoModo,
        },
      });
      setPrecificacao(resposta.dados);
      setLucroTexto(String(resposta.dados.lucroPadraoPercentagem));
      setArredondamentoTexto(((resposta.dados.arredondamentoCentavos ?? 0) / 100).toFixed(2));
      setAviso("Configuração de precificação actualizada.");
      window.setTimeout(() => setAviso(null), 4000);
    } catch (falha) {
      setErroPrecificacao(falha instanceof ErroApi ? falha.message : "Não foi possível guardar a precificação.");
    } finally {
      setAGuardarPrecificacao(false);
    }
  };

  if (!empresa) {
    return <Pagina titulo="Configuração"><Cartao>{erro ? <Alerta>{erro}</Alerta> : <Carregando />}</Cartao></Pagina>;
  }

  return (
    <Pagina titulo="Configuração da empresa" descricao="Dados institucionais, parâmetros regionais e estado de sincronização.">
      {erro && <Alerta>{erro}</Alerta>}
      {aviso && <Alerta tom="sucesso">{aviso}</Alerta>}

      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Cartao titulo="Dados da empresa" descricao="Aparecem nos comprovativos internos e nos relatórios">
          <form onSubmit={guardar} className="space-y-3">
            <Campo etiqueta="Nome" required value={empresa.nome} onChange={(e) => setEmpresa({ ...empresa, nome: e.target.value })} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo etiqueta="NIF" value={empresa.nif ?? ""} onChange={(e) => setEmpresa({ ...empresa, nif: e.target.value })} />
              <Campo etiqueta="Telefone" value={empresa.telefone ?? ""} onChange={(e) => setEmpresa({ ...empresa, telefone: e.target.value })} />
            </div>
            <Campo etiqueta="Email" type="email" value={empresa.email ?? ""} onChange={(e) => setEmpresa({ ...empresa, email: e.target.value })} />
            <Campo etiqueta="Endereço" value={empresa.endereco ?? ""} onChange={(e) => setEmpresa({ ...empresa, endereco: e.target.value })} />
            {temPermissao("empresas:escrever") && (
              <div className="flex justify-end border-t border-line/70 pt-3">
                <Botao type="submit" carregando={aProcessar}>Guardar alterações</Botao>
              </div>
            )}
          </form>
        </Cartao>

        <div className="space-y-4">
          <Cartao titulo="Parâmetros regionais">
            <ul className="space-y-3 text-sm">
              <li className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-muted"><Coins className="h-4 w-4 text-mint-600" /> Moeda</span>
                <span className="font-medium text-content">Kwanza (AOA)</span>
              </li>
              <li className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-muted"><Clock className="h-4 w-4 text-sky-500" /> Fuso horário</span>
                <span className="font-medium text-content">Africa/Luanda</span>
              </li>
              <li className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-muted"><ShieldCheck className="h-4 w-4 text-content" /> Isolamento</span>
                <span className="font-medium text-content">Por empresa</span>
              </li>
            </ul>
          </Cartao>

          <Cartao titulo="Aplicação instalável (PWA)">
            <p className="text-sm leading-relaxed text-muted">
              O LUGAFARMA funciona como aplicação instalável. A interface e o catálogo de medicamentos ficam em
              cache local, permitindo continuar a vender sem internet. As operações ficam numa fila e são
              sincronizadas automaticamente.
            </p>
            <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-muted">
              <DownloadCloud className="h-3.5 w-3.5" /> No navegador, use "Instalar aplicação".
            </p>
          </Cartao>

          <Cartao titulo="Integração fiscal" descricao="Estado actual">
            <p className="text-sm leading-relaxed text-muted">
              A arquitectura está preparada para uma futura integração com os serviços fiscais angolanos, mas
              esta versão <strong>não</strong> emite documentos validados fiscalmente e <strong>não</strong> possui
              certificação AGT. Nenhum comprovativo deve ser tratado como documento fiscal.
            </p>
          </Cartao>
        </div>
      </div>

      <Cartao
        titulo="Precificação de venda"
        descricao="Cálculo automático do preço de venda por acréscimo sobre o custo, exclusivo desta empresa"
      >
        {!precificacao ? (
          <p className="text-sm text-muted">Sem permissão para consultar a configuração de precificação.</p>
        ) : (
          <form onSubmit={guardarPrecificacao} className="space-y-3">
            {erroPrecificacao && <Alerta>{erroPrecificacao}</Alerta>}
            <p className="text-sm leading-relaxed text-muted">
              Preço de venda = preço de aquisição × (1 + percentagem de lucro ÷ 100). A percentagem incide sobre o
              custo de aquisição (markup), não sobre o preço final. As percentagens por categoria definem-se em
              Categorias farmacêuticas e podem ser alteradas produto a produto.
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <Campo
                etiqueta="Percentagem padrão de lucro (%)"
                inputMode="decimal"
                value={lucroTexto}
                onChange={(evento) => setLucroTexto(evento.target.value)}
                ajuda="Preenche automaticamente novos cadastros."
              />
              <Campo
                etiqueta="Arredondamento (Kz)"
                inputMode="decimal"
                value={arredondamentoTexto}
                onChange={(evento) => setArredondamentoTexto(evento.target.value)}
                ajuda="0,00 desactiva o arredondamento."
              />
              <Seletor
                etiqueta="Modo de arredondamento"
                value={precificacao.arredondamentoModo}
                onChange={(evento) =>
                  setPrecificacao({
                    ...precificacao,
                    arredondamentoModo: evento.target.value as ConfiguracaoPrecificacao["arredondamentoModo"],
                  })
                }
                opcoes={[
                  { valor: "nenhum", etiqueta: "Sem arredondamento" },
                  { valor: "cima", etiqueta: "Para cima" },
                  { valor: "baixo", etiqueta: "Para baixo" },
                  { valor: "mais_proximo", etiqueta: "Ao mais próximo" },
                ]}
                vazio="Sem arredondamento"
                ajuda="Aplicado ao preço de venda calculado."
              />
            </div>
            {temPermissao("empresas:escrever") && (
              <div className="flex justify-end border-t border-line/70 pt-3">
                <Botao type="submit" carregando={aGuardarPrecificacao}>
                  Guardar precificação
                </Botao>
              </div>
            )}
          </form>
        )}
      </Cartao>

      <Cartao titulo="Sincronização offline" descricao="Operações registadas nos dispositivos e respectivos estados">
        {!sync ? (
          <p className="text-sm text-muted">Sem informação de sincronização disponível para o seu perfil.</p>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {sync.resumo.length === 0 ? <Selo>Sem operações registadas</Selo> : sync.resumo.map((linha) => (
                <Selo key={linha.estado} tom={linha.estado === "aplicada" ? "sucesso" : linha.estado === "conflito" ? "erro" : "aviso"}>
                  {linha.estado}: {linha.total}
                </Selo>
              ))}
            </div>

            {sync.dispositivos.length > 0 && (
              <Tabela cabecalho={(
                <tr>
                  <Th>Dispositivo</Th>
                  <Th>Identificador</Th>
                  <Th>Última sincronização</Th>
                </tr>
              )}>
                {sync.dispositivos.map((dispositivo) => (
                  <tr key={dispositivo.id}>
                    <Td>{dispositivo.nome ?? "—"}</Td>
                    <Td><span className="font-mono text-[11px]">{dispositivo.identificador}</span></Td>
                    <Td><span className="text-xs text-muted">{dataHoraAO(dispositivo.ultima_sincronizacao)}</span></Td>
                  </tr>
                ))}
              </Tabela>
            )}

            {sync.recentes.length === 0 ? (
              <p className="text-xs text-muted">
                Nenhuma operação offline registada. As vendas feitas sem ligação aparecem aqui após sincronização.
              </p>
            ) : (
              <Tabela cabecalho={(
                <tr>
                  <Th>Operação</Th>
                  <Th>Estado</Th>
                  <Th>Erro</Th>
                  <Th>Data</Th>
                </tr>
              )}>
                {sync.recentes.slice(0, 10).map((linha) => (
                  <tr key={linha.operacao_id}>
                    <Td><span className="font-mono text-[11px]">{linha.operacao_id.slice(0, 12)}</span></Td>
                    <Td><Selo tom={linha.estado === "aplicada" ? "sucesso" : linha.estado === "conflito" ? "erro" : "aviso"}>{linha.estado}</Selo></Td>
                    <Td><span className="text-[11px] text-muted">{linha.erro ?? "—"}</span></Td>
                    <Td><span className="text-xs text-muted">{dataHoraAO(linha.criado_em)}</span></Td>
                  </tr>
                ))}
              </Tabela>
            )}
          </div>
        )}
      </Cartao>
    </Pagina>
  );
}
