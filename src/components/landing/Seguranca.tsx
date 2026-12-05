import { Building2, FileSearch, KeyRound, Lock, ShieldCheck, UserCog } from "lucide-react";
import Revelar from "../Revelar";

const PILARES = [
  { icone: KeyRound, titulo: "Controlo de acessos", texto: "Sessão com token assinado, expiração e palavra-passe protegida por hash." },
  { icone: UserCog, titulo: "Perfis e permissões", texto: "Proprietário, gerente, farmacêutico, caixa e contabilista com acessos distintos." },
  { icone: FileSearch, titulo: "Auditoria de operações", texto: "Cada criação, alteração e anulação fica registada com autor e momento." },
  { icone: Lock, titulo: "Protecção de dados", texto: "Acesso à API sempre autenticado; dados sensíveis não circulam no cliente." },
  { icone: Building2, titulo: "Isolamento entre farmácias", texto: "Cada empresa só alcança os seus próprios registos, filiais e utilizadores." },
  { icone: ShieldCheck, titulo: "Sincronização segura", texto: "Operações repetidas são rejeitadas por identificador único, evitando duplicações." },
];

export default function Seguranca() {
  return (
    <section id="seguranca" className="scroll-mt-24 border-y border-line/70 bg-app py-20 sm:py-24 lg:py-28">
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <Revelar>
              <span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-muted">
                <ShieldCheck className="h-3.5 w-3.5 text-mint-500" /> Segurança e confiança
              </span>
            </Revelar>
            <Revelar atraso={80}>
              <h2 className="mt-5 font-display text-3xl font-semibold tracking-tight text-content sm:text-4xl">
                Segurança desenhada para dados de saúde
              </h2>
            </Revelar>
            <Revelar atraso={140}>
              <p className="mt-4 max-w-md text-base leading-relaxed text-muted">
                O LUGAFARMA aplica isolamento por empresa, permissões por perfil e registo de auditoria
                em todas as operações relevantes — desde o primeiro dia de utilização.
              </p>
            </Revelar>
            <Revelar atraso={200}>
              <p className="mt-6 rounded-xl border border-line/80 bg-surface px-4 py-3 text-[11px] leading-relaxed text-faint">
                O LUGAFARMA não se apresenta como certificado por entidades reguladoras. A preparação
                para requisitos fiscais e legais angolanos é feita de forma progressiva e documentada.
              </p>
            </Revelar>
          </div>

          <ul className="grid gap-3 sm:grid-cols-2">
            {PILARES.map(({ icone: Icone, titulo, texto }, indice) => (
              <Revelar como="li" key={titulo} atraso={(indice % 2) * 80}>
                <div className="group flex h-full gap-3.5 rounded-2xl border border-line/80 bg-surface p-5 shadow-card transition-all duration-300 hover:-translate-y-1 hover:border-mint-300/70 motion-reduce:hover:translate-y-0">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-mint-50 text-mint-600 transition-colors duration-300 group-hover:bg-mint-500 group-hover:text-white dark:bg-mint-500/10 dark:text-mint-300">
                    <Icone className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="font-display text-sm font-semibold text-content">{titulo}</h3>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{texto}</p>
                  </div>
                </div>
              </Revelar>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
