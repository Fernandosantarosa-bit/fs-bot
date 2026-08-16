import type { Config } from "tailwindcss";

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        graphite: {
          950: "#0D0F12",
          900: "#12151A",
          800: "#1A1E24",
          700: "#242931",
          600: "#333A44",
        },
        ink: {
          100: "#F4F5F7",
          300: "#C7CCD3",
          500: "#8B929D",
        },
        signal: {
          buy: "#1F8A6E",
          "buy-soft": "#173A32",
          sell: "#C4463A",
          "sell-soft": "#3A211E",
          hold: "#8B7A2E",
          "hold-soft": "#332C15",
        },
        brand: {
          500: "#3E6FE0",
        },
      },
      fontFamily: {
        display: ["Sora", "system-ui", "sans-serif"],
        body: ["Inter", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "monospace"],
      },
      borderRadius: {
        sm: "6px",
        md: "10px",
        lg: "14px",
      },
    },
  },
  plugins: [],
} satisfies Config;
