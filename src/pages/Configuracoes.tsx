import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Building2, Moon, Palette, ShieldCheck, Sun, Users, Monitor } from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ETIQUETAS_PAPEL } from "../lib/format";
import { useTema, type Tema } from "../lib/tema";
import { Alerta, Botao, Campo, Cartao, Pagina, Selo, cn } from "../components/ui";

interface Empresa {
  nome: string;
  nif: string | null;
  telefone: string | null;
  email: string | null;
  endereco: string | null;
}

const OPCOES_TEMA: { valor: Tema; etiqueta: string; icone: typeof Sun }[] = [
  { valor: "claro", etiqueta: "Claro", icone: Sun },
  { valor: "escuro", etiqueta: "Escuro", icone: Moon },
  { valor: "sistema", etiqueta: "Seguir o sistema", icone: Monitor },
];

function mensagemErro(falha: unknown) {
  return falha instanceof ErroApi ? falha.message : "Não foi possível concluir a operação.";
}

export default function Configuracoes() {
  const { sessao, sair } = useAuth();
  const navegar = useNavigate();
  const { tema, definir } = useTema();
  const [empresa, setEmpresa] = useState<Empresa | null>(null);
  const [passe, setPasse] = useState({ atual: "", nova: "", confirmar: "" });
  const [aAlterarPasse, setAAlterarPasse] = useState(false);
  const [erroPasse, setErroPasse] = useState<string | null>(null);
  const [avisoPasse, setAvisoPasse] = useState<string | null>(null);

  const alterarPasse = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErroPasse(null);
    setAvisoPasse(null);
    if (passe.nova !== passe.confirmar) {
      setErroPasse("A confirmação da nova palavra-passe não coincide.");
      return;
    }
    if (passe.nova.length < 8 || !/[A-Za-z]/.test(passe.nova) || !/\d/.test(passe.nova)) {
      setErroPasse("A nova palavra-passe deve ter pelo menos 8 caracteres, incluindo letras e números.");
      return;
    }
    setAAlterarPasse(true);
    try {
      await pedir("/auth/alterar-palavra-passe", {
        metodo: "POST",
        corpo: { palavraPasseAtual: passe.atual, palavraPasseNova: passe.nova },
      });
      setPasse({ atual: "", nova: "", confirmar: "" });
      setAvisoPasse("Palavra-passe alterada. Todas as sessões foram revogadas; inicie sessão novamente.");
      window.setTimeout(() => {
        sair();
        navegar("/entrar", { replace: true });
      }, 1500);
    } catch (falha) {
      setErroPasse(mensagemErro(falha));
    } finally {
      setAAlterarPasse(false);
    }
  };

  useEffect(() => {
    pedir<{ dados: Empresa }>("/empresa")
      .then((resposta) => setEmpresa(resposta.dados))
      .catch(() => setEmpresa(null));
  }, []);

  if (!sessao) return null;

  return (
    <Pagina
      titulo="Configurações e Segurança"
      descricao="Aparência da aplicação, dados da empresa, filiais e controlo de acessos."
    >
      <Cartao titulo="Aparência" descricao="O tema é guardado neste dispositivo e respeita a preferência do sistema.">
        <div className="flex flex-wrap gap-2">
          {OPCOES_TEMA.map((opcao) => {
            const Icone = opcao.icone;
            const activo = tema === opcao.valor;
            return (
              <button
                key={opcao.valor}
                type="button"
                onClick={() => definir(opcao.valor)}
                aria-pressed={activo}
                className={cn(
                  "flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-sm transition-all duration-200",
                  activo
                    ? "border-sky-400 bg-app text-sky-500 shadow-sm dark:bg-app0/10"
                    : "border-line bg-surface-2 text-muted hover:border-sky-300 hover:text-content",
                )}
              >
                <Icone className="h-4 w-4" />
                {opcao.etiqueta}
              </button>
            );
          })}
        </div>
        <p className="mt-3 flex items-center gap-1.5 text-[11px] text-faint">
          <Palette className="h-3.5 w-3.5" /> As animações são reduzidas automaticamente quando o sistema pede
          «reduzir movimento».
        </p>
      </Cartao>

      <div className="grid gap-3 lg:grid-cols-2">
        <Cartao
          titulo="Meu Perfil"
          descricao="Fotografia, nome, contactos e informações da sua conta."
          acao={
            <Link to="/app/perfil">
              <Botao variante="secundario" className="px-2.5 py-1.5 text-xs">Abrir</Botao>
            </Link>
          }
        >
          <p className="text-[13px] text-content">
            {sessao.utilizador.nome} · {sessao.utilizador.email}
          </p>
          <p className="mt-1 text-[11px] text-muted">
            Actualize a sua fotografia, nome, telefone e idioma. O cargo e as permissões não são alteráveis aqui.
          </p>
        </Cartao>

        <Cartao
          titulo="Empresa"
          descricao="Dados fiscais e de contacto usados nos documentos."
          acao={
            <Link to="/app/empresa">
              <Botao variante="secundario" className="px-2.5 py-1.5 text-xs">Editar</Botao>
            </Link>
          }
        >
          <dl className="space-y-2 text-[13px]">
            <div className="flex justify-between gap-3"><dt className="text-muted">Nome</dt><dd className="text-right font-medium text-content">{empresa?.nome ?? sessao.empresa.nome}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">NIF</dt><dd className="text-right text-content">{empresa?.nif ?? "Não definido"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Telefone</dt><dd className="text-right text-content">{empresa?.telefone ?? "—"}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Email</dt><dd className="text-right text-content">{empresa?.email ?? "—"}</dd></div>
          </dl>
          <p className="mt-3 rounded-md border border-line bg-surface-2/60 px-3 py-2 text-[11px] text-muted">
            O LUGAFARMA não simula certificação fiscal. Os documentos internos estão preparados para futura
            integração com os serviços fiscais angolanos.
          </p>
        </Cartao>

        <Cartao
          titulo="Filiais e acessos"
          descricao="Cada filial tem stock, caixa e documentos próprios."
          acao={
            <Link to="/app/filiais">
              <Botao variante="secundario" className="px-2.5 py-1.5 text-xs">Gerir</Botao>
            </Link>
          }
        >
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
            <Building2 className="h-3.5 w-3.5" /> {sessao.filiais.length} filial(is)
          </div>
          <ul className="mt-2 space-y-1.5 text-[13px]">
            {sessao.filiais.map((filial) => (
              <li key={filial.id} className="flex items-center justify-between gap-2 rounded-md border border-line bg-surface-2/60 px-2.5 py-1.5">
                <span className="truncate text-content">{filial.nome}</span>
                <Selo tom={filial.id === sessao.filial_id ? "sucesso" : "neutro"}>
                  {filial.id === sessao.filial_id ? "Activa" : filial.codigo}
                </Selo>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-center gap-2">
            <Link to="/app/utilizadores" className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-sky-500 hover:underline">
              <Users className="h-3.5 w-3.5" /> Utilizadores e permissões
            </Link>
          </div>
        </Cartao>
      </div>

      <Cartao
        titulo="Palavra-passe da minha conta"
        descricao="Altere a credencial desta conta. A nova palavra-passe não é apresentada nem guardada em texto simples."
      >
        {erroPasse && <Alerta>{erroPasse}</Alerta>}
        {avisoPasse && <Alerta tom="sucesso">{avisoPasse}</Alerta>}
        <form onSubmit={alterarPasse} className="mt-3 grid gap-3 md:grid-cols-3">
          <Campo
            etiqueta="Palavra-passe actual"
            type="password"
            autoComplete="current-password"
            required
            value={passe.atual}
            onChange={(evento) => setPasse({ ...passe, atual: evento.target.value })}
          />
          <Campo
            etiqueta="Nova palavra-passe"
            type="password"
            autoComplete="new-password"
            required
            value={passe.nova}
            onChange={(evento) => setPasse({ ...passe, nova: evento.target.value })}
            ajuda="Mínimo 8 caracteres, com letras e números."
          />
          <Campo
            etiqueta="Confirmar nova palavra-passe"
            type="password"
            autoComplete="new-password"
            required
            value={passe.confirmar}
            onChange={(evento) => setPasse({ ...passe, confirmar: evento.target.value })}
          />
          <div className="md:col-span-3 flex flex-wrap items-center gap-3">
            <Botao type="submit" carregando={aAlterarPasse}>Alterar palavra-passe</Botao>
            <p className="text-[11px] text-muted">
              Ao confirmar, todas as sessões desta conta são revogadas. Volte a entrar com a nova palavra-passe.
            </p>
          </div>
        </form>
      </Cartao>

      <Cartao titulo="Segurança da sessão" descricao="Informação da conta autenticada neste dispositivo.">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-line bg-surface-2/60 px-3 py-2.5">
            <p className="text-[11px] uppercase tracking-wide text-muted">Utilizador</p>
            <p className="mt-0.5 text-[13px] font-medium text-content">{sessao.utilizador.nome}</p>
            <p className="text-[11px] text-faint">{sessao.utilizador.email}</p>
          </div>
          <div className="rounded-lg border border-line bg-surface-2/60 px-3 py-2.5">
            <p className="text-[11px] uppercase tracking-wide text-muted">Perfil</p>
            <p className="mt-0.5 text-[13px] font-medium text-content">{ETIQUETAS_PAPEL[sessao.papel] ?? sessao.papel}</p>
            <p className="text-[11px] text-faint">{sessao.permissoes.length} permissões atribuídas</p>
          </div>
          <div className="rounded-lg border border-line bg-surface-2/60 px-3 py-2.5">
            <p className="text-[11px] uppercase tracking-wide text-muted">Auditoria</p>
            <p className="mt-0.5 flex items-center gap-1.5 text-[13px] font-medium text-content">
              <ShieldCheck className="h-4 w-4 text-mint-500" /> Activada
            </p>
            <Link to="/app/auditoria" className="text-[11px] font-semibold text-sky-500 hover:underline">
              Consultar registos
            </Link>
          </div>
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-muted">
          As palavras-passe são guardadas com bcrypt e as sessões usam tokens assinados com expiração. Nenhum
          dado de uma farmácia é visível para outra: todas as consultas são limitadas à empresa autenticada.
        </p>
      </Cartao>
    </Pagina>
  );
}
