import { useCallback, useEffect, useState } from "react";
import { Lock, Unlock, Wallet } from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { dataHoraAO, ETIQUETAS_METODO, kz, paraCentavos } from "../lib/format";
import {
  Alerta, Botao, Campo, Carregando, Cartao, Kpi, Pagina, Selo, Tabela, Td, Th, Vazio,
} from "../components/ui";

interface Caixa {
  id: string; nome: string; estado: string; saldo_inicial_centavos: number;
  saldo_final_centavos: number | null; aberta_em: string | null; fechada_em: string | null;
  aberta_por_nome: string | null; total_recebido: number;
}

interface Resumo {
  por_metodo: { metodo: string; total_centavos: number }[];
  vendas: number;
  total_centavos: number;
  total_dinheiro_centavos: number;
}

export default function Caixa() {
  const { temPermissao, sessao } = useAuth();
  const [caixas, setCaixas] = useState<Caixa[]>([]);
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [saldoInicial, setSaldoInicial] = useState("0,00");
  const [saldoContado, setSaldoContado] = useState("");
  const [aProcessar, setAProcessar] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const resposta = await pedir<{ dados: Caixa[] }>("/caixas");
      setCaixas(resposta.dados);
      const aberta = resposta.dados.find((caixa) => caixa.estado === "aberta");
      if (aberta) {
        const detalhe = await pedir<{ dados: Resumo }>(`/caixas/${aberta.id}/resumo`);
        setResumo(detalhe.dados);
        setSaldoContado(((aberta.saldo_inicial_centavos + detalhe.dados.total_dinheiro_centavos) / 100).toFixed(2));
      } else {
        setResumo(null);
      }
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível carregar as caixas.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => { void carregar(); }, [carregar, sessao?.filial_id]);

  const aberta = caixas.find((caixa) => caixa.estado === "aberta") ?? null;

  const abrir = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setAProcessar(true);
    setErro(null);
    try {
      await pedir("/caixas/abrir", { metodo: "POST", corpo: { saldoInicialCentavos: paraCentavos(saldoInicial) } });
      setAviso("Caixa aberta. As vendas do POS passam a ficar associadas a este turno.");
      await carregar();
      window.setTimeout(() => setAviso(null), 5000);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível abrir a caixa.");
    } finally {
      setAProcessar(false);
    }
  };

  const fechar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (!aberta) return;
    if (!window.confirm("Fechar a caixa do turno? O resumo fica registado em auditoria.")) return;
    setAProcessar(true);
    setErro(null);
    try {
      await pedir(`/caixas/${aberta.id}/fechar`, {
        metodo: "POST",
        corpo: { saldoContadoCentavos: saldoContado ? paraCentavos(saldoContado) : null },
      });
      setAviso("Caixa fechada. Resumo do turno guardado.");
      await carregar();
      window.setTimeout(() => setAviso(null), 5000);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível fechar a caixa.");
    } finally {
      setAProcessar(false);
    }
  };

  return (
    <Pagina
      titulo="Caixa e pagamentos"
      descricao="Abertura e fecho de turno, com resumo por método de pagamento da filial activa."
    >
      {erro && <Alerta>{erro}</Alerta>}
      {aviso && <Alerta tom="sucesso">{aviso}</Alerta>}

      {carregando ? (
        <Cartao><Carregando /></Cartao>
      ) : aberta ? (
        <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
          <Cartao titulo="Turno em curso" descricao={`Aberto em ${dataHoraAO(aberta.aberta_em)} por ${aberta.aberta_por_nome ?? "—"}`}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Kpi etiqueta="Fundo de maneio" valor={kz(aberta.saldo_inicial_centavos)} detalhe="Valor inicial do turno" />
              <Kpi etiqueta="Recebido em dinheiro" valor={kz(resumo?.total_dinheiro_centavos ?? 0)} detalhe="Para conferência de gaveta" tom="mint" />
              <Kpi etiqueta="Vendas no turno" valor={String(resumo?.vendas ?? 0)} detalhe={`Total ${kz(resumo?.total_centavos ?? 0)}`} tom="sky" />
              <Kpi etiqueta="Estado" valor="Aberta" detalhe={aberta.nome} tom="amber" />
            </div>

            <div className="mt-4">
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Recebimentos por método</h3>
              {resumo && resumo.por_metodo.length > 0 ? (
                <ul className="divide-y divide-line/70 rounded-md border border-line">
                  {resumo.por_metodo.map((linha) => (
                    <li key={linha.metodo} className="flex items-center justify-between px-3 py-2 text-sm">
                      <span className="text-muted">{ETIQUETAS_METODO[linha.metodo] ?? linha.metodo}</span>
                      <span className="font-medium text-content">{kz(linha.total_centavos)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">Ainda sem recebimentos neste turno.</p>
              )}
            </div>
          </Cartao>

          <Cartao titulo="Fechar turno" descricao="Confirme o dinheiro contado na gaveta">
            {temPermissao("caixa:escrever") ? (
              <form onSubmit={fechar} className="space-y-3">
                <Campo
                  etiqueta="Dinheiro contado (Kz)"
                  inputMode="decimal"
                  value={saldoContado}
                  onChange={(evento) => setSaldoContado(evento.target.value)}
                  ajuda="Valor esperado: fundo de maneio + recebimentos em dinheiro."
                />
                <Botao type="submit" bloco variante="secundario" carregando={aProcessar} icone={<Lock className="h-4 w-4" />}>
                  Fechar caixa
                </Botao>
              </form>
            ) : (
              <p className="text-sm text-muted">O seu perfil não tem permissão para fechar a caixa.</p>
            )}
          </Cartao>
        </div>
      ) : (
        <Cartao titulo="Abrir caixa" descricao="Nenhuma caixa aberta nesta filial">
          {temPermissao("caixa:escrever") ? (
            <form onSubmit={abrir} className="flex flex-wrap items-end gap-3">
              <div className="w-48">
                <Campo
                  etiqueta="Fundo de maneio (Kz)"
                  inputMode="decimal"
                  value={saldoInicial}
                  onChange={(evento) => setSaldoInicial(evento.target.value)}
                />
              </div>
              <Botao type="submit" carregando={aProcessar} icone={<Unlock className="h-4 w-4" />}>Abrir caixa</Botao>
              <p className="text-xs text-muted">O POS funciona sem caixa aberta, mas o turno não fica identificado.</p>
            </form>
          ) : (
            <p className="text-sm text-muted">O seu perfil não tem permissão para abrir a caixa.</p>
          )}
        </Cartao>
      )}

      <Cartao titulo="Histórico de caixas" descricao="Turnos registados nesta filial">
        {caixas.length === 0 ? (
          <Vazio titulo="Sem turnos registados" descricao="Abra a caixa para começar a controlar o turno." />
        ) : (
          <Tabela cabecalho={(
            <tr>
              <Th>Caixa</Th>
              <Th>Abertura</Th>
              <Th>Fecho</Th>
              <Th className="text-right">Fundo</Th>
              <Th className="text-right">Recebido</Th>
              <Th>Estado</Th>
            </tr>
          )}>
            {caixas.map((caixa) => (
              <tr key={caixa.id}>
                <Td>
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium text-content">
                    <Wallet className="h-3.5 w-3.5 text-faint" /> {caixa.nome}
                  </span>
                </Td>
                <Td><span className="text-xs text-muted">{dataHoraAO(caixa.aberta_em)}</span></Td>
                <Td><span className="text-xs text-muted">{dataHoraAO(caixa.fechada_em)}</span></Td>
                <Td className="text-right text-xs">{kz(caixa.saldo_inicial_centavos)}</Td>
                <Td className="text-right text-xs font-medium text-content">{kz(caixa.total_recebido)}</Td>
                <Td>{caixa.estado === "aberta" ? <Selo tom="sucesso">Aberta</Selo> : <Selo>Fechada</Selo>}</Td>
              </tr>
            ))}
          </Tabela>
        )}
      </Cartao>
    </Pagina>
  );
}
