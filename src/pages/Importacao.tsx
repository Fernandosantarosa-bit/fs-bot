import { useMemo, useState } from "react";
import { FileUp, Upload } from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { useAvisos } from "../lib/toasts";
import { Alerta, AreaTexto, Botao, Cartao, Pagina, Selo, Seletor, Tabela, Td, Th } from "../components/ui";

type Tipo = "medicamentos" | "clientes" | "fornecedores";

const MODELOS: Record<Tipo, { colunas: string[]; descricao: string }> = {
  medicamentos: {
    colunas: ["nome", "dci", "dosagem", "formaFarmaceutica", "unidade", "precoCompra", "precoVenda", "stockMinimo", "codigoBarras"],
    descricao: "Preços em kwanzas (inteiros ou com decimais). O código de barras é único por farmácia.",
  },
  clientes: {
    colunas: ["nome", "telefone", "email", "nif", "tipo"],
    descricao: "O tipo aceita «particular» ou «instituicao».",
  },
  fornecedores: {
    colunas: ["nome", "nif", "telefone", "email", "endereco"],
    descricao: "O nome do fornecedor é obrigatório.",
  },
};

function dividirLinha(linha: string, separador: string) {
  return linha.split(separador).map((valor) => valor.trim());
}

export default function Importacao() {
  const avisos = useAvisos();
  const [tipo, setTipo] = useState<Tipo>("medicamentos");
  const [texto, setTexto] = useState("");
  const [aImportar, setAImportar] = useState(false);
  const [resultado, setResultado] = useState<{ inseridos: number; ignorados: number; detalhes_ignorados: { linha: number; motivo: string }[] } | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const modelo = MODELOS[tipo];

  const linhas = useMemo(() => {
    const conteudo = texto.trim();
    if (!conteudo) return [];
    const primeira = conteudo.split(/\r?\n/)[0];
    const separador = primeira.includes(";") ? ";" : primeira.includes("\t") ? "\t" : ",";
    const todas = conteudo.split(/\r?\n/).filter((linha) => linha.trim());
    const cabecalho = dividirLinha(todas[0], separador).map((valor) => valor.toLowerCase());
    const corpo = todas.slice(1);
    return corpo.map((linha) => {
      const valores = dividirLinha(linha, separador);
      const registo: Record<string, string> = {};
      cabecalho.forEach((coluna, indice) => {
        registo[coluna] = valores[indice] ?? "";
      });
      return registo;
    });
  }, [texto]);

  const importar = async () => {
    setErro(null);
    setResultado(null);
    if (linhas.length === 0) {
      setErro("Cole as linhas no formato CSV (primeira linha com os nomes das colunas).");
      return;
    }
    setAImportar(true);
    try {
      const resposta = await pedir<{ inseridos: number; ignorados: number; detalhes_ignorados: { linha: number; motivo: string }[] }>(
        `/importacao/${tipo}`,
        { metodo: "POST", corpo: { linhas } },
      );
      setResultado(resposta);
      avisos.sucesso(`${resposta.inseridos} registo(s) importado(s).`);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha.message : "Não foi possível concluir a importação.");
    } finally {
      setAImportar(false);
    }
  };

  return (
    <Pagina
      titulo="Importação de Dados"
      descricao="Carregue catálogo, clientes ou fornecedores a partir de ficheiros CSV para arrancar a operação com dados reais."
      accoes={<Botao icone={<Upload className="h-4 w-4" />} carregando={aImportar} onClick={() => void importar()}>Importar</Botao>}
    >
      <div className="grid gap-3 lg:grid-cols-3">
        <Cartao titulo="1. Escolher origem" descricao="Cada tipo tem o seu conjunto de colunas." className="lg:col-span-1">
          <div className="space-y-3">
            <Seletor
              etiqueta="Tipo de dados"
              value={tipo}
              onChange={(evento) => {
                setTipo(evento.target.value as Tipo);
                setTexto("");
                setResultado(null);
              }}
              opcoes={[
                { valor: "medicamentos", etiqueta: "Medicamentos e produtos" },
                { valor: "clientes", etiqueta: "Clientes e pacientes" },
                { valor: "fornecedores", etiqueta: "Fornecedores" },
              ]}
            />
            <div className="rounded-lg border border-line bg-surface-2/60 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Colunas esperadas</p>
              <p className="mt-1 font-mono text-[11px] leading-relaxed text-content">{modelo.colunas.join(" ; ")}</p>
              <p className="mt-2 text-[11px] text-muted">{modelo.descricao}</p>
            </div>
            <button
              type="button"
              onClick={() => setTexto(`${modelo.colunas.join(";")}\n`)}
              className="text-[12px] font-semibold text-sky-500 hover:underline"
            >
              Inserir cabeçalho
            </button>
          </div>
        </Cartao>

        <Cartao titulo="2. Colar dados" descricao="Aceita separador «;», vírgula ou tabulação. A primeira linha são as colunas." className="lg:col-span-2">
          <AreaTexto
            rows={10}
            value={texto}
            onChange={(evento) => setTexto(evento.target.value)}
            placeholder={modelo.colunas.join(";")}
            className="font-mono text-[12px]"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted">
            <Selo tom={linhas.length > 0 ? "sucesso" : "neutro"}>{linhas.length} linha(s) detectada(s)</Selo>
            <span>Máximo de 2000 linhas por importação.</span>
          </div>
        </Cartao>
      </div>

      {erro && <Alerta tom="erro">{erro}</Alerta>}

      {resultado && (
        <Alerta tom={resultado.ignorados > 0 ? "aviso" : "sucesso"}>
          <p>
            {resultado.inseridos} registo(s) importado(s) com sucesso
            {resultado.ignorados > 0 ? ` e ${resultado.ignorados} ignorado(s).` : "."}
          </p>
          {resultado.detalhes_ignorados.length > 0 && (
            <ul className="mt-1 space-y-0.5 text-[11px]">
              {resultado.detalhes_ignorados.slice(0, 8).map((item) => (
                <li key={`${item.linha}-${item.motivo}`}>Linha {item.linha}: {item.motivo}</li>
              ))}
            </ul>
          )}
        </Alerta>
      )}

      {linhas.length > 0 && (
        <Cartao
          titulo="3. Pré-visualização"
          descricao="Confirme as primeiras linhas antes de importar."
          className="overflow-hidden"
          acao={<Selo tom="info">{linhas.length} registo(s)</Selo>}
        >
          <Tabela
            cabecalho={
              <tr>
                {Object.keys(linhas[0]).map((coluna) => (
                  <Th key={coluna}>{coluna}</Th>
                ))}
              </tr>
            }
          >
            {linhas.slice(0, 5).map((linha, indice) => (
              <tr key={indice}>
                {Object.keys(linhas[0]).map((coluna) => (
                  <Td key={coluna} className="max-w-[180px] truncate text-[12px]">{linha[coluna] || "—"}</Td>
                ))}
              </tr>
            ))}
          </Tabela>
          <p className="mt-2 flex items-center gap-1.5 text-[11px] text-faint">
            <FileUp className="h-3.5 w-3.5" /> A importação é registada na auditoria e não cria dados duplicados por código de barras.
          </p>
        </Cartao>
      )}
    </Pagina>
  );
}
