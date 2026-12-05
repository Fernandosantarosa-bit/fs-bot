import Cabecalho from "../components/landing/Cabecalho";
import Hero from "../components/landing/Hero";
import Funcionalidades from "../components/landing/Funcionalidades";
import Inteligencia from "../components/landing/Inteligencia";
import NuvemOffline from "../components/landing/NuvemOffline";
import Seguranca from "../components/landing/Seguranca";
import PorqueEscolher from "../components/landing/PorqueEscolher";
import Precos from "../components/landing/Precos";
import Sobre from "../components/landing/Sobre";
import ChamadaFinal from "../components/landing/ChamadaFinal";
import Rodape from "../components/landing/Rodape";
import RodapeInstitucional from "../components/RodapeInstitucional";

export default function Landing() {
  return (
    <div className="min-h-screen bg-surface">
      <a
        href="#conteudo"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-content focus:shadow-pop"
      >
        Saltar para o conteúdo
      </a>
      <Cabecalho />
      <main id="conteudo">
        <Hero />
        <Funcionalidades />
        <Inteligencia />
        <NuvemOffline />
        <Seguranca />
        <PorqueEscolher />
        <Precos />
        <Sobre />
        <ChamadaFinal />
      </main>
      <Rodape />
      <RodapeInstitucional />
    </div>
  );
}
