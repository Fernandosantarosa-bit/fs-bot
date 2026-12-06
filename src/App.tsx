import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { type ReactNode } from "react";
import { useAuth } from "./lib/auth";
import Layout from "./components/Layout";
import WhatsAppButton from "./components/WhatsAppButton";
import Landing from "./pages/Landing";
import Termos from "./pages/Termos";
import Privacidade from "./pages/Privacidade";
import SobrePlataforma from "./pages/SobrePlataforma";
import Contactos from "./pages/Contactos";
import Demonstracao from "./pages/Demonstracao";
import Entrar from "./pages/Entrar";
import Bloqueado from "./pages/Bloqueado";
import Recuperar from "./pages/Recuperar";
import Dashboard from "./pages/Dashboard";
import POS from "./pages/POS";
import Vendas from "./pages/Vendas";
import Caixa from "./pages/Caixa";
import Stock from "./pages/Stock";
import StockControl from "./pages/StockControl";
import AlertasValidade from "./pages/AlertasValidade";
import Lotes from "./pages/Lotes";
import Compras from "./pages/Compras";
import Medicamentos from "./pages/Medicamentos";
import Categorias from "./pages/Categorias";
import Clientes from "./pages/Clientes";
import ClientePerfil from "./pages/ClientePerfil";
import Fornecedores from "./pages/Fornecedores";
import Relatorios from "./pages/Relatorios";
import Lucros from "./pages/Lucros";
import Ocorrencias from "./pages/Ocorrencias";
import Auditoria from "./pages/Auditoria";
import Filiais from "./pages/Filiais";
import Utilizadores from "./pages/Utilizadores";
import Empresa from "./pages/Empresa";
import Faturacao from "./pages/Faturacao";
import FacturacaoFs from "./pages/admin/FacturacaoFs";
import MensagensFarmacia from "./pages/MensagensFarmacia";
import Facturas from "./pages/Facturas";
import FacturaImpressao from "./pages/FacturaImpressao";
import Receitas from "./pages/Receitas";
import Controlados from "./pages/Controlados";
import Seguradoras from "./pages/Seguradoras";
import Tesouraria from "./pages/Tesouraria";
import Contabilidade from "./pages/Contabilidade";
import ConformidadeFiscal from "./pages/ConformidadeFiscal";
import RecursosHumanos from "./pages/RecursosHumanos";
import FarmGestIA from "./pages/FarmGestIA";
import AssistenteIA from "./pages/AssistenteIA";
import Importacao from "./pages/Importacao";
import Configuracoes from "./pages/Configuracoes";
import MeuPerfil from "./pages/MeuPerfil";
import Admin from "./pages/Admin";
import AdminEntrar from "./pages/AdminEntrar";
import PrimeiroAcessoFS from "./pages/PrimeiroAcessoFS";
import PortalFSTrading from "./pages/PortalFSTrading";
import ConfirmarEmail from "./pages/ConfirmarEmail";
import Ajuda from "./pages/Ajuda";
import Convite from "./pages/Convite";
import AdminSuporte from "./pages/AdminSuporte";
import Assinatura from "./pages/Assinatura";

function Protegido({ children }: { children: ReactNode }) {
  const { sessao } = useAuth();
  if (!sessao) return <Navigate to="/entrar" replace />;
  if (sessao.ambito === "plataforma") return <Navigate to="/fs-admin" replace />;
  return <>{children}</>;
}

function ProtegidoAdmin({ children }: { children: ReactNode }) {
  const { sessao } = useAuth();
  if (!sessao) return <Navigate to="/fs-admin/entrar" replace />;
  if (sessao.ambito !== "plataforma") {
    return <Navigate to="/fs-admin/entrar" replace />;
  }
  return <>{children}</>;
}

export default function App() {
  const localizacao = useLocation();
  const mostrarWhatsApp =
    !localizacao.pathname.startsWith("/admin") &&
    !localizacao.pathname.startsWith("/fs-admin") &&
    localizacao.pathname !== "/entrar" &&
    localizacao.pathname !== "/recuperar";
  return (
    <>
      <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/entrar" element={<Entrar />} />
      <Route path="/bloqueado" element={<Bloqueado />} />
      <Route path="/admin/entrar" element={<AdminEntrar />} />
      <Route path="/fs-admin/entrar" element={<AdminEntrar />} />
      <Route path="/fs-admin/primeiro-acesso" element={<PrimeiroAcessoFS />} />
      <Route path="/fs-admin" element={<ProtegidoAdmin><Admin /></ProtegidoAdmin>} />
      <Route path="/fs-admin/portal" element={<PortalFSTrading />} />
      <Route path="/fs-admin/facturacao-fs" element={<ProtegidoAdmin><FacturacaoFs /></ProtegidoAdmin>} />
      <Route path="/confirmar-email" element={<ConfirmarEmail />} />
      <Route path="/convite" element={<Convite />} />
      <Route path="/ajuda" element={<Protegido><Ajuda /></Protegido>} />
      <Route path="/admin/suporte" element={<ProtegidoAdmin><AdminSuporte /></ProtegidoAdmin>} />
      <Route path="/recuperar" element={<Recuperar />} />
      <Route path="/redefinir-palavra-passe" element={<Recuperar />} />
      <Route path="/farmacia" element={<Protegido><Layout /></Protegido>}>
        <Route index element={<Dashboard />} />
      </Route>
      <Route
        path="/app"
        element={(
          <Protegido>
            <Layout />
          </Protegido>
        )}
      >
        <Route index element={<Dashboard />} />
        <Route path="pos" element={<POS />} />
        <Route path="vendas" element={<Vendas />} />
        <Route path="caixa" element={<Caixa />} />
        <Route path="stock" element={<Stock />} />
        <Route path="stock-control" element={<StockControl />} />
        <Route path="alertas-validade" element={<AlertasValidade />} />
        <Route path="lotes" element={<Lotes />} />
        <Route path="compras" element={<Compras />} />
        <Route path="medicamentos" element={<Medicamentos />} />
        <Route path="categorias" element={<Categorias />} />
        <Route path="clientes" element={<Clientes />} />
        <Route path="clientes/:id" element={<ClientePerfil />} />
        <Route path="fornecedores" element={<Fornecedores />} />
        <Route path="relatorios" element={<Relatorios />} />
        <Route path="lucros" element={<Lucros />} />
        <Route path="ocorrencias" element={<Ocorrencias />} />
        <Route path="auditoria" element={<Auditoria />} />
        <Route path="filiais" element={<Filiais />} />
        <Route path="utilizadores" element={<Utilizadores />} />
        <Route path="faturacao" element={<Faturacao />} />
        <Route path="facturas" element={<Facturas />} />
        <Route path="factura/:id" element={<FacturaImpressao />} />
        <Route path="receitas" element={<Receitas />} />
        <Route path="controlados" element={<Controlados />} />
        <Route path="seguradoras" element={<Seguradoras />} />
        <Route path="tesouraria" element={<Tesouraria />} />
        <Route path="contabilidade" element={<Contabilidade />} />
        <Route path="conformidade-fiscal" element={<ConformidadeFiscal />} />
        <Route path="rh" element={<RecursosHumanos />} />
        <Route path="ia" element={<FarmGestIA />} />
        <Route path="assistente" element={<AssistenteIA />} />
        <Route path="importacao" element={<Importacao />} />
        <Route path="configuracoes" element={<Configuracoes />} />
        <Route path="perfil" element={<MeuPerfil />} />
        <Route path="mensagens-admin" element={<MensagensFarmacia />} />
        <Route path="assinatura" element={<Assinatura />} />
        <Route path="empresa" element={<Empresa />} />
      </Route>
      <Route
        path="/admin"
        element={(
          <ProtegidoAdmin>
            <Admin />
          </ProtegidoAdmin>
        )}
      />
      <Route path="/admin/*" element={<Navigate to="/fs-admin" replace />} />
      <Route path="termos" element={<Termos />} />
      <Route path="privacidade" element={<Privacidade />} />
      <Route path="sobre" element={<SobrePlataforma />} />
      <Route path="contactos" element={<Contactos />} />
      <Route path="demonstracao" element={<Demonstracao />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
      {mostrarWhatsApp && <WhatsAppButton />}
    </>
  );
}
