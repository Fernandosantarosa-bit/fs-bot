import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Camera, Trash2, X } from "lucide-react";
import { ErroApi, pedir } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ETIQUETAS_PAPEL } from "../lib/format";
import { Alerta, Botao, Campo, Cartao, Pagina } from "../components/ui";

interface Perfil {
  id: string;
  nome: string;
  nome_apresentacao: string | null;
  email: string;
  email_pendente: string | null;
  telefone: string | null;
  avatar_url: string | null;
  departamento: string | null;
  idioma: string | null;
  cargo: string;
  empresa: { id: string; nome: string; tipo: string } | null;
  filial: { id: string; nome: string; codigo: string } | null;
  ultimo_acesso_em: string | null;
  criado_em: string;
  ambito: string;
}

function mensagemErro(falha: unknown) {
  return falha instanceof ErroApi ? falha.message : "Não foi possível concluir a operação.";
}

function formatarData(valor: string | null) {
  if (!valor) return "—";
  try {
    return new Date(valor).toLocaleString("pt-PT");
  } catch {
    return valor;
  }
}

export default function MeuPerfil() {
  const { sessao, actualizarSessao } = useAuth();
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  // Dados editáveis
  const [nome, setNome] = useState("");
  const [nomeApresentacao, setNomeApresentacao] = useState("");
  const [telefone, setTelefone] = useState("");
  const [departamento, setDepartamento] = useState("");
  const [idioma, setIdioma] = useState("");
  const [aGuardar, setAGuardar] = useState(false);

  // Foto
  const [preview, setPreview] = useState<string | null>(null);
  const [aCarregarFoto, setACarregarFoto] = useState(false);
  const inputFotoRef = useRef<HTMLInputElement>(null);

  // Email
  const [novoEmail, setNovoEmail] = useState("");
  const [aSolicitarEmail, setASolicitarEmail] = useState(false);
  const [erroEmail, setErroEmail] = useState<string | null>(null);
  const [avisoEmail, setAvisoEmail] = useState<string | null>(null);

  // Palavra-passe
  const navegar = useNavigate();
  const { sair } = useAuth();
  const [passe, setPasse] = useState({ atual: "", nova: "", confirmar: "" });
  const [aAlterarPasse, setAAlterarPasse] = useState(false);
  const [erroPasse, setErroPasse] = useState<string | null>(null);
  const [avisoPasse, setAvisoPasse] = useState<string | null>(null);

  const carregar = async () => {
    setCarregando(true);
    setErro(null);
    try {
      const resposta = await pedir<{ dados: Perfil }>("/auth/perfil");
      const p = resposta.dados;
      setPerfil(p);
      setNome(p.nome ?? "");
      setNomeApresentacao(p.nome_apresentacao ?? "");
      setTelefone(p.telefone ?? "");
      setDepartamento(p.departamento ?? "");
      setIdioma(p.idioma ?? "");
      setPreview(null);
    } catch (falha) {
      setErro(mensagemErro(falha));
    } finally {
      setCarregando(false);
    }
  };

  useEffect(() => {
    void carregar();
  }, []);

  const guardarDados = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErro(null);
    setAviso(null);
    setAGuardar(true);
    try {
      const resposta = await pedir<{ dados: Perfil }>("/auth/perfil", {
        metodo: "PUT",
        corpo: {
          nome,
          nome_apresentacao: nomeApresentacao,
          telefone,
          departamento,
          idioma,
        },
      });
      const p = resposta.dados;
      setPerfil(p);
      setAviso("Perfil actualizado com sucesso.");
      if (sessao) {
        actualizarSessao({
          ...sessao,
          utilizador: {
            ...sessao.utilizador,
            nome: p.nome,
            avatar_url: p.avatar_url,
          },
        });
      }
    } catch (falha) {
      setErro(mensagemErro(falha));
    } finally {
      setAGuardar(false);
    }
  };

  const seleccionarFoto = (evento: React.ChangeEvent<HTMLInputElement>) => {
    const ficheiro = evento.target.files?.[0];
    if (!ficheiro) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(ficheiro.type)) {
      setErro("Formato inválido. Use JPG, PNG ou WebP.");
      return;
    }
    if (ficheiro.size > 2 * 1024 * 1024) {
      setErro("A imagem não pode exceder 2 MB.");
      return;
    }
    const leitor = new FileReader();
    leitor.onload = () => {
      const resultado = String(leitor.result ?? "");
      // Recorte quadrado central via canvas.
      const img = new Image();
      img.onload = () => {
        const lado = Math.min(img.width, img.height);
        const sx = (img.width - lado) / 2;
        const sy = (img.height - lado) / 2;
        const canvas = document.createElement("canvas");
        const tamanho = 256;
        canvas.width = tamanho;
        canvas.height = tamanho;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, sx, sy, lado, lado, 0, 0, tamanho, tamanho);
        setPreview(canvas.toDataURL("image/jpeg", 0.9));
      };
      img.src = resultado;
    };
    leitor.readAsDataURL(ficheiro);
    // reset input
    evento.target.value = "";
  };

  const guardarFoto = async () => {
    if (!preview) return;
    setACarregarFoto(true);
    setErro(null);
    try {
      const resposta = await pedir<{ dados: { avatar_url: string | null } }>("/auth/perfil/foto", {
        metodo: "POST",
        corpo: { dataUrl: preview },
      });
      const url = resposta.dados.avatar_url;
      setPerfil((p) => (p ? { ...p, avatar_url: url } : p));
      setPreview(null);
      if (sessao) {
        actualizarSessao({
          ...sessao,
          utilizador: { ...sessao.utilizador, avatar_url: url },
        });
      }
      setAviso("Fotografia actualizada.");
    } catch (falha) {
      setErro(mensagemErro(falha));
    } finally {
      setACarregarFoto(false);
    }
  };

  const removerFoto = async () => {
    setACarregarFoto(true);
    setErro(null);
    try {
      await pedir("/auth/perfil/foto", { metodo: "DELETE" });
      setPerfil((p) => (p ? { ...p, avatar_url: null } : p));
      setPreview(null);
      if (sessao) {
        actualizarSessao({
          ...sessao,
          utilizador: { ...sessao.utilizador, avatar_url: null },
        });
      }
      setAviso("Fotografia removida.");
    } catch (falha) {
      setErro(mensagemErro(falha));
    } finally {
      setACarregarFoto(false);
    }
  };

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

  const solicitarEmail = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setErroEmail(null);
    setAvisoEmail(null);
    setASolicitarEmail(true);
    try {
      const resposta = await pedir<{ dados: { email_pendente: string; email_enviado: boolean; motivo: string | null } }>(
        "/auth/perfil/email/solicitar",
        { metodo: "POST", corpo: { novoEmail } },
      );
      setPerfil((p) => (p ? { ...p, email_pendente: resposta.dados.email_pendente } : p));
      if (resposta.dados.email_enviado) {
        setAvisoEmail("Pedido registado. Foi enviado um e-mail de confirmação para o novo endereço.");
      } else {
        setAvisoEmail(
          `Pedido registado. O e-mail não foi enviado (${resposta.dados.motivo ?? "provedor não configurado"}). Contacte o suporte para confirmar manualmente.`,
        );
      }
      setNovoEmail("");
    } catch (falha) {
      setErroEmail(mensagemErro(falha));
    } finally {
      setASolicitarEmail(false);
    }
  };

  const avatarUrl = preview || perfil?.avatar_url;
  const iniciais = (perfil?.nome || sessao?.utilizador.nome || "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

  return (
    <Pagina titulo="Meu Perfil" descricao="Gerir os seus dados pessoais, fotografia e informações da conta.">
      {erro && <Alerta>{erro}</Alerta>}
      {aviso && <Alerta tom="sucesso">{aviso}</Alerta>}

      {carregando ? (
        <p className="text-sm text-muted">A carregar perfil…</p>
      ) : (
        <>
          {/* A. Fotografia e identificação */}
          <Cartao titulo="Fotografia e identificação" descricao="A fotografia é apresentada no cabeçalho e nos menus.">
            <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
              <div className="relative">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt="Fotografia de perfil"
                    className="h-24 w-24 rounded-full object-cover ring-2 ring-line"
                  />
                ) : (
                  <span className="flex h-24 w-24 items-center justify-center rounded-full bg-gradient-to-br from-navy-700 to-sky-500 text-2xl font-bold text-white">
                    {iniciais || "TF"}
                  </span>
                )}
                {preview && (
                  <span className="absolute -bottom-1 -right-1 rounded-full bg-amberx-500 px-2 py-0.5 text-[10px] font-semibold text-white">
                    Pré-visualização
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={inputFotoRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={seleccionarFoto}
                />
                <Botao
                  type="button"
                  variante="secundario"
                  onClick={() => inputFotoRef.current?.click()}
                >
                  <Camera className="mr-1.5 h-4 w-4" /> Alterar fotografia
                </Botao>
                {preview && (
                  <>
                    <Botao type="button" carregando={aCarregarFoto} onClick={guardarFoto}>
                      Guardar fotografia
                    </Botao>
                    <Botao
                      type="button"
                      variante="fantasma"
                      onClick={() => setPreview(null)}
                    >
                      <X className="mr-1.5 h-4 w-4" /> Cancelar
                    </Botao>
                  </>
                )}
                {perfil?.avatar_url && !preview && (
                  <Botao type="button" variante="perigo" carregando={aCarregarFoto} onClick={removerFoto}>
                    <Trash2 className="mr-1.5 h-4 w-4" /> Remover
                  </Botao>
                )}
              </div>
            </div>
            <p className="mt-3 text-[11px] text-muted">
              Formatos aceites: JPG, PNG, WebP. Tamanho máximo: 2 MB. A imagem é recortada automaticamente para quadrado.
            </p>
          </Cartao>

          {/* B. Dados pessoais */}
          <Cartao titulo="Dados pessoais" descricao="Nome e informações de apresentação.">
            <form onSubmit={guardarDados} className="space-y-3">
              <div className="grid gap-3 md:grid-cols-2">
                <Campo
                  etiqueta="Nome completo"
                  required
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                />
                <Campo
                  etiqueta="Nome de apresentação"
                  value={nomeApresentacao}
                  onChange={(e) => setNomeApresentacao(e.target.value)}
                  ajuda="Como pretende ser identificado na interface."
                />
                <Campo
                  etiqueta="Departamento"
                  value={departamento}
                  onChange={(e) => setDepartamento(e.target.value)}
                />
                <Campo
                  etiqueta="Idioma preferencial"
                  value={idioma}
                  onChange={(e) => setIdioma(e.target.value)}
                  placeholder="pt-PT"
                />
              </div>
              <div className="flex items-center gap-3">
                <Botao type="submit" carregando={aGuardar}>Guardar alterações</Botao>
                <span className="text-[11px] text-muted">
                  Cargo e permissões não são alteráveis por aqui.
                </span>
              </div>
            </form>
          </Cartao>

          {/* C. Contactos */}
          <Cartao titulo="Contactos" descricao="Telefone e e-mail da conta.">
            <div className="space-y-3">
              <Campo
                etiqueta="Telefone"
                value={telefone}
                onChange={(e) => setTelefone(e.target.value)}
              />
              <div className="rounded-lg border border-line bg-surface-2/60 px-3 py-2.5">
                <p className="text-[11px] uppercase tracking-wide text-muted">E-mail actual</p>
                <p className="mt-0.5 text-[13px] font-medium text-content">{perfil?.email ?? sessao?.utilizador.email}</p>
                {perfil?.email_pendente && (
                  <p className="mt-1 text-[11px] text-amberx-600">
                    Alteração pendente para: {perfil.email_pendente}
                  </p>
                )}
              </div>
              <form onSubmit={solicitarEmail} className="flex flex-wrap items-end gap-2">
                <div className="min-w-[240px] flex-1">
                  <Campo
                    etiqueta="Novo e-mail"
                    type="email"
                    value={novoEmail}
                    onChange={(e) => setNovoEmail(e.target.value)}
                    ajuda="Será enviado um link de confirmação para o novo endereço."
                  />
                </div>
                <Botao type="submit" variante="secundario" carregando={aSolicitarEmail}>
                  Solicitar alteração
                </Botao>
              </form>
              {erroEmail && <Alerta>{erroEmail}</Alerta>}
              {avisoEmail && <Alerta tom="sucesso">{avisoEmail}</Alerta>}
            </div>
          </Cartao>

          {/* D. Informações da conta */}
          <Cartao titulo="Informações da conta" descricao="Dados de identificação e acesso.">
            <dl className="grid gap-2 text-[13px] sm:grid-cols-2">
              <div className="rounded-lg border border-line bg-surface-2/60 px-3 py-2.5">
                <dt className="text-[11px] uppercase tracking-wide text-muted">Cargo / função</dt>
                <dd className="mt-0.5 font-medium text-content">
                  {ETIQUETAS_PAPEL[perfil?.cargo ?? ""] ?? perfil?.cargo ?? "—"}
                </dd>
              </div>
              <div className="rounded-lg border border-line bg-surface-2/60 px-3 py-2.5">
                <dt className="text-[11px] uppercase tracking-wide text-muted">Empresa</dt>
                <dd className="mt-0.5 font-medium text-content">{perfil?.empresa?.nome ?? "—"}</dd>
              </div>
              <div className="rounded-lg border border-line bg-surface-2/60 px-3 py-2.5">
                <dt className="text-[11px] uppercase tracking-wide text-muted">Filial</dt>
                <dd className="mt-0.5 font-medium text-content">
                  {perfil?.filial ? `${perfil.filial.nome} (${perfil.filial.codigo})` : "Todas"}
                </dd>
              </div>
              <div className="rounded-lg border border-line bg-surface-2/60 px-3 py-2.5">
                <dt className="text-[11px] uppercase tracking-wide text-muted">Estado</dt>
                <dd className="mt-0.5 font-medium text-content">Activa</dd>
              </div>
              <div className="rounded-lg border border-line bg-surface-2/60 px-3 py-2.5">
                <dt className="text-[11px] uppercase tracking-wide text-muted">Criada em</dt>
                <dd className="mt-0.5 font-medium text-content">{formatarData(perfil?.criado_em ?? null)}</dd>
              </div>
              <div className="rounded-lg border border-line bg-surface-2/60 px-3 py-2.5">
                <dt className="text-[11px] uppercase tracking-wide text-muted">Último acesso</dt>
                <dd className="mt-0.5 font-medium text-content">{formatarData(perfil?.ultimo_acesso_em ?? null)}</dd>
              </div>
            </dl>
          </Cartao>

          {/* E. Segurança */}
          <Cartao titulo="Segurança e autenticação" descricao="Palavra-passe e sessões.">
            {erroPasse && <Alerta>{erroPasse}</Alerta>}
            {avisoPasse && <Alerta tom="sucesso">{avisoPasse}</Alerta>}
            <form onSubmit={alterarPasse} className="mt-3 grid gap-3 md:grid-cols-3">
              <Campo etiqueta="Palavra-passe actual" type="password" autoComplete="current-password" required value={passe.atual} onChange={(e) => setPasse({ ...passe, atual: e.target.value })} />
              <Campo etiqueta="Nova palavra-passe" type="password" autoComplete="new-password" required value={passe.nova} onChange={(e) => setPasse({ ...passe, nova: e.target.value })} ajuda="Mínimo 8 caracteres, com letras e números." />
              <Campo etiqueta="Confirmar nova palavra-passe" type="password" autoComplete="new-password" required value={passe.confirmar} onChange={(e) => setPasse({ ...passe, confirmar: e.target.value })} />
              <div className="md:col-span-3 flex flex-wrap items-center gap-3">
                <Botao type="submit" carregando={aAlterarPasse}>Alterar palavra-passe</Botao>
                <p className="text-[11px] text-muted">Ao confirmar, todas as sessões desta conta são revogadas.</p>
              </div>
            </form>
          </Cartao>
        </>
      )}
    </Pagina>
  );
}
