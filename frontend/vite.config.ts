import { fileURLToPath, URL } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const envDir = fileURLToPath(new URL("..", import.meta.url));
  const env = loadEnv(mode, envDir, "");
  const bridgeTarget = (env.VITE_JARVIS_BRIDGE_TARGET || "").trim();

  return {
    envDir,
    plugins: [react()],
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
    server: {
      host: true,
      port: 5173,
      strictPort: true,
      watch: {
        ignored: ["**/src-tauri/**"],
      },
      proxy: bridgeTarget
        ? {
            "/api": {
              target: bridgeTarget,
              changeOrigin: true,
            },
            "/ws": {
              target: bridgeTarget.replace(/^http/i, "ws"),
              ws: true,
            },
          }
        : undefined,
    },
    preview: {
      host: true,
      port: 5173,
      strictPort: true,
    },
  };
});
