import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./lib/auth";
import { ProvedorTema } from "./lib/tema";
import { ProvedorAvisos } from "./lib/toasts";
import "./index.css";

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}

const raiz = document.getElementById("root")!;
// O index.html usa estilos inline no #root para o ecrã de arranque. Remove-os para
// que o layout da aplicação ocupe toda a largura em telemóvel e desktop.
raiz.removeAttribute("style");

ReactDOM.createRoot(raiz).render(
  <React.StrictMode>
    <ProvedorTema>
      <ProvedorAvisos>
        <BrowserRouter>
          <AuthProvider>
            <App />
          </AuthProvider>
        </BrowserRouter>
      </ProvedorAvisos>
    </ProvedorTema>
  </React.StrictMode>,
);
