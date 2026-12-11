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
        canvas: "var(--hud-canvas)",
        panel: "var(--hud-surface)",
        "panel-recessed": "var(--hud-surface-recessed)",
        "panel-elevated": "var(--hud-surface-elevated)",
        struct: "var(--hud-border-struct)",
        border: "var(--hud-hairline)",
        "border-dim": "var(--hud-hairline-dim)",
        input: "var(--hud-border-struct)",
        ring: "var(--hud-accent)",
        background: "var(--hud-canvas)",
        foreground: "var(--hud-ink)",
        specular: "var(--hud-specular)",
        delta: "var(--hud-delta)",
        primary: {
          DEFAULT: "var(--hud-accent)",
          foreground: "var(--hud-ink-on-accent)",
        },
        secondary: {
          DEFAULT: "var(--hud-surface-elevated)",
          foreground: "var(--hud-ink)",
        },
        muted: {
          DEFAULT: "var(--hud-surface-recessed)",
          foreground: "var(--hud-ink-muted)",
        },
        accent: {
          DEFAULT: "var(--hud-accent)",
          foreground: "var(--hud-ink-on-accent)",
        },
        destructive: {
          DEFAULT: "var(--hud-status-crit)",
          foreground: "#FAFAFA",
        },
        status: {
          ok: "var(--hud-status-ok)",
          warn: "var(--hud-status-warn)",
          crit: "var(--hud-status-crit)",
        },
        popover: {
          DEFAULT: "var(--hud-surface)",
          foreground: "var(--hud-ink)",
        },
        card: {
          DEFAULT: "var(--hud-surface)",
          foreground: "var(--hud-ink)",
        },
      },
    },
  },
  plugins: [],
};

export default config;
