import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

const previewHost = process.env.FARMGEST_PREVIEW_HOST;

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  // Um bundle estatico sem API nao consegue autenticar. Falhar o build em vez
  // de publicar silenciosamente uma SPA que devolve 405 em /api/auth/login.
  if (command === "build") {
    const apiBase = env.VITE_API_BASE_URL?.trim();
    if (!apiBase) {
      throw new Error(
        "VITE_API_BASE_URL is required for production builds. " +
          "Set it to the public backend origin (for example https://<service>.up.railway.app).",
      );
    }

    let parsed: URL;
    try {
      parsed = new URL(apiBase);
    } catch {
      throw new Error(
        `VITE_API_BASE_URL must be an absolute http(s) URL, got "${apiBase}".`,
      );
    }
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.host) {
      throw new Error(
        `VITE_API_BASE_URL must be an absolute http(s) URL, got "${apiBase}".`,
      );
    }
  }

  return {
    plugins: [react()],
    resolve: {
      alias: { "@": path.resolve(__dirname, "./src") },
    },
    server: {
      host: "0.0.0.0",
      port: 3000,
      allowedHosts: previewHost ? [previewHost] : undefined,
      proxy: {
        "/api": {
          target: "http://127.0.0.1:3001",
          changeOrigin: false,
        },
      },
    },
    preview: { host: "0.0.0.0", port: 3000 },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            react: ["react", "react-dom", "react-router-dom"],
            recharts: ["recharts"],
            vendor: ["date-fns", "clsx", "tailwind-merge"],
          },
        },
      },
    },
  };
});
