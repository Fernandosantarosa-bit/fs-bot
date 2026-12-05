import type { Config } from "tailwindcss";

/** Cores semanticas: mudam com o tema atraves das variaveis CSS em src/index.css. */
const cor = (variavel: string) => `rgb(var(${variavel}) / <alpha-value>)`;

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        surface: { DEFAULT: cor("--surface"), 2: cor("--surface-2"), 3: cor("--surface-3") },
        content: cor("--content"),
        muted: cor("--muted"),
        faint: cor("--faint"),
        line: cor("--line"),
        app: cor("--app"),
        admin: {
          bg: "#0B1220",
          sidebar: "#101B2C",
          surface: "#111C2C",
          green: "#00B879",
          green2: "#16A36A",
          lime: "#A3E635",
          text: "#94A3B8",
          line: "#22344D",
        },
        navy: {
          950: "#030603",
          900: "#06120A",
          800: "#0A2410",
          700: "#103D0A",
          600: "#185A08",
          500: "#23780B",
        },
        sky: {
          50: "#F5FBEF",
          100: "#EAF7DB",
          200: "#D7F0B8",
          300: "#B4E67D",
          400: "#7ED321",
          500: "#4FAF12",
          600: "#2B7A08",
        },
        mint: {
          50: "#F7FFEC",
          100: "#E6FFD0",
          300: "#B6F26B",
          400: "#8FE03A",
          500: "#5DBB18",
          600: "#2B7A08",
          700: "#0B3D0B",
        },
        alert: {
          50: "#FEF3F2",
          100: "#FDE5E2",
          500: "#D9503F",
          600: "#B93A2B",
        },
        amberx: {
          50: "#FFFAEB",
          100: "#FDF0C7",
          500: "#C98A0B",
          600: "#9C6A06",
        },
      },
      fontFamily: {
        display: ["Sora", "system-ui", "sans-serif"],
        body: ["Inter", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "monospace"],
      },
      borderRadius: { sm: "8px", md: "12px", lg: "16px", xl: "22px", "2xl": "28px" },
      boxShadow: {
        card: "0 1px 2px rgb(var(--sombra) / .05), 0 14px 40px -24px rgb(var(--sombra) / .24)",
        pop: "0 32px 90px -36px rgb(var(--sombra) / .48)",
        brilho: "0 0 0 1px rgb(var(--surface-3)), 0 20px 46px -26px rgb(108 203 31 / .38)",
      },
      keyframes: {
        "surgir": {
          from: { opacity: "0", transform: "translateY(8px) scale(.995)" },
          to: { opacity: "1", transform: "translateY(0) scale(1)" },
        },
        "entrar": { from: { opacity: "0" }, to: { opacity: "1" } },
        "deslizar": {
          from: { opacity: "0", transform: "translateX(14px)" },
          to: { opacity: "1", transform: "translateX(0)" },
        },
        brilho: {
          "0%": { backgroundPosition: "-320px 0" },
          "100%": { backgroundPosition: "320px 0" },
        },
        flutuar: {
          "0%,100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-5px)" },
        },
        pulsar: {
          "0%,100%": { opacity: "1" },
          "50%": { opacity: ".45" },
        },
        crescer: { from: { transform: "scaleY(0)" }, to: { transform: "scaleY(1)" } },
      },
      animation: {
        surgir: "surgir .38s cubic-bezier(.22,.61,.36,1) both",
        entrar: "entrar .3s ease-out both",
        deslizar: "deslizar .32s cubic-bezier(.22,.61,.36,1) both",
        brilho: "brilho 1.4s linear infinite",
        flutuar: "flutuar 6s ease-in-out infinite",
        pulsar: "pulsar 2.4s ease-in-out infinite",
        crescer: "crescer .6s cubic-bezier(.22,.61,.36,1) both",
      },
      transitionTimingFunction: { suave: "cubic-bezier(.22,.61,.36,1)" },
    },
  },
  plugins: [],
} satisfies Config;
