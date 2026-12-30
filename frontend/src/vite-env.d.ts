/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_JARVIS_WS_URL?: string;
  readonly VITE_JARVIS_WS_PORT?: string;
  readonly VITE_JARVIS_BRIDGE_TARGET?: string;
  readonly VITE_JARVIS_OLLAMA_MODEL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
