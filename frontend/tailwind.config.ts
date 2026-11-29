import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        mono: [
          '"JetBrains Mono"',
          '"Fira Code"',
          "Consolas",
          '"Liberation Mono"',
          "Menlo",
          "monospace",
        ],
        sans: [
          '"JetBrains Mono"',
          '"Fira Code"',
          "Consolas",
          "monospace",
        ],
      },
      borderRadius: {
        none: "0px",
        sm: "0px",
        DEFAULT: "0px",
        md: "0px",
        lg: "0px",
        xl: "0px",
        "2xl": "0px",
        full: "0px",
      },
      colors: {
        canvas: "#060911",
        panel: "#080D18",
        "panel-elevated": "#0A101D",
        border: "var(--hud-hairline)",
        input: "var(--hud-hairline)",
        ring: "var(--hud-accent)",
        background: "#060911",
        foreground: "#D8E2EE",
        primary: {
          DEFAULT: "var(--hud-accent)",
          foreground: "#060911",
        },
        secondary: {
          DEFAULT: "#0A101D",
          foreground: "#D8E2EE",
        },
        muted: {
          DEFAULT: "#0C1322",
          foreground: "#6E7E94",
        },
        accent: {
          DEFAULT: "var(--hud-accent)",
          foreground: "#060911",
        },
        destructive: {
          DEFAULT: "#EF4444",
          foreground: "#060911",
        },
        popover: {
          DEFAULT: "#080D18",
          foreground: "#D8E2EE",
        },
        card: {
          DEFAULT: "#080D18",
          foreground: "#D8E2EE",
        },
      },
    },
  },
  plugins: [],
};

export default config;
