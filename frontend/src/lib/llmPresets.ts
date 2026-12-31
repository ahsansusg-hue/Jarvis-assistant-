export type LlmAdapter = "openai" | "gemini" | "anthropic";
export type LlmProviderId =
  | "openai"
  | "openrouter"
  | "groq"
  | "deepseek"
  | "gemini"
  | "anthropic"
  | "custom";

export interface LlmPreset {
  id: LlmProviderId;
  label: string;
  adapter: LlmAdapter;
  baseUrl: string;
  defaultModel: string;
  modelPlaceholder: string;
}

export interface LlmConfig {
  provider: LlmProviderId | "ollama" | "";
  adapter: LlmAdapter | "";
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface VerifyResult {
  ok: boolean;
  status: "verified" | "failed" | "invalid";
  message: string;
  latencyMs: number;
}

export interface OllamaProbe {
  online: boolean;
  host: string;
  models: string[];
  targetModel: string;
  targetPresent: boolean;
  error?: string;
}

export interface OllamaProvisionState {
  status: "idle" | "running" | "done" | "error";
  step: string;
  message: string;
  percent: number;
  done: boolean;
  error: string;
  host?: string;
  targetModel?: string;
  models?: string[];
}

export const OLLAMA_HOST = "http://127.0.0.1:11434";
export const OLLAMA_TARGET_MODEL = "qwen2.5:3b";

export const LLM_PRESETS: LlmPreset[] = [
  {
    id: "openai",
    label: "OpenAI",
    adapter: "openai",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    modelPlaceholder: "gpt-4o-mini",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    adapter: "openai",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "openai/gpt-4o-mini",
    modelPlaceholder: "openai/gpt-4o-mini",
  },
  {
    id: "groq",
    label: "Groq",
    adapter: "openai",
    baseUrl: "https://api.groq.com/openai/v1",
    defaultModel: "llama-3.1-8b-instant",
    modelPlaceholder: "llama-3.1-8b-instant",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    adapter: "openai",
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    modelPlaceholder: "deepseek-chat",
  },
  {
    id: "gemini",
    label: "Gemini",
    adapter: "gemini",
    baseUrl: "https://generativelanguage.googleapis.com",
    defaultModel: "gemini-2.0-flash",
    modelPlaceholder: "gemini-2.0-flash",
  },
  {
    id: "anthropic",
    label: "Anthropic",
    adapter: "anthropic",
    baseUrl: "https://api.anthropic.com",
    defaultModel: "claude-3-5-haiku-latest",
    modelPlaceholder: "claude-3-5-haiku-latest",
  },
  {
    id: "custom",
    label: "Custom / OpenAI-Compatible",
    adapter: "openai",
    baseUrl: "",
    defaultModel: "",
    modelPlaceholder: "model-id",
  },
];

export function getPreset(id: LlmProviderId): LlmPreset {
  return LLM_PRESETS.find((p) => p.id === id) || LLM_PRESETS[LLM_PRESETS.length - 1];
}

export function resolveBridgeBase(): string {
  const envBase = import.meta.env.VITE_JARVIS_BRIDGE_URL;
  if (envBase) return String(envBase).replace(/\/$/, "");
  if (typeof window === "undefined" || !window.location.hostname) return "";
  const port = import.meta.env.VITE_JARVIS_WS_PORT || "8765";
  const proto = window.location.protocol === "https:" ? "https" : "http";
  return `${proto}://${window.location.hostname}:${port}`;
}

export function isDesktopClient(): boolean {
  if (typeof window === "undefined") return true;
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (/android|iphone|ipad|ipod|mobile/i.test(ua)) return false;
  return window.innerWidth >= 1024;
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 6000
): Promise<{ status: number; data: unknown } | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    return { status: res.status, data };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function isBridgeReachable(): Promise<boolean> {
  const base = resolveBridgeBase();
  if (!base) return false;
  const res = await fetchJsonWithTimeout(`${base}/api/health`, { method: "GET" }, 1800);
  return Boolean(res && res.status === 200);
}

export async function saveLlmConfigToBridge(config: {
  provider: string;
  adapter: string;
  baseUrl: string;
  model: string;
  apiKey?: string;
  ollamaModel?: string;
}): Promise<boolean> {
  const base = resolveBridgeBase();
  if (!base) return false;
  const payload: Record<string, string> = {
    llm_provider: config.provider,
    llm_adapter: config.adapter,
    llm_base_url: config.baseUrl,
    llm_model: config.model,
  };
  if (config.apiKey !== undefined) payload.llm_api_key = config.apiKey;
  if (config.ollamaModel) payload.ollama_model = config.ollamaModel;
  const res = await fetchJsonWithTimeout(
    `${base}/api/settings`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    5000
  );
  return Boolean(res && res.status >= 200 && res.status < 300);
}

export async function resetBridgeLlmConfig(): Promise<void> {
  const base = resolveBridgeBase();
  if (!base) return;
  await fetchJsonWithTimeout(`${base}/api/setup/reset`, { method: "POST" }, 3000);
}

function normalizeBase(adapter: LlmAdapter, baseUrl: string): string {
  const raw = baseUrl.trim().replace(/\/+$/, "");
  if (!raw) return "";
  if (adapter === "anthropic" && raw.endsWith("/v1")) {
    return raw.slice(0, -3);
  }
  if (adapter === "gemini" && raw.endsWith("/v1beta")) {
    return raw.slice(0, -7);
  }
  return raw;
}

function extractError(data: unknown, status: number): string {
  let detail = "";
  if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    const err = obj.error;
    if (err && typeof err === "object") {
      const e = err as Record<string, unknown>;
      detail = String(e.message || e.status || "");
    } else if (typeof err === "string") {
      detail = err;
    }
    if (!detail) detail = String(obj.message || obj.detail || "");
  } else if (typeof data === "string") {
    detail = data;
  }
  const trimmed = detail.replace(/\s+/g, " ").slice(0, 180);
  if (status === 401) return `UNAUTHORIZED (401) · CHECK KEY${trimmed ? ` · ${trimmed}` : ""}`;
  if (status === 403) return `FORBIDDEN (403)${trimmed ? ` · ${trimmed}` : ""}`;
  if (status === 404) return `ENDPOINT OR MODEL NOT FOUND (404)`;
  if (status === 429) return `RATE LIMITED OR QUOTA EXCEEDED (429)`;
  return `HTTP ${status}${trimmed ? ` · ${trimmed}` : ""}`;
}

async function verifyDirect(config: LlmConfig): Promise<VerifyResult> {
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  const adapter = (config.adapter || "openai") as LlmAdapter;
  const baseUrl = normalizeBase(adapter, config.baseUrl);
  const model = config.model.trim();
  const apiKey = config.apiKey.trim();
  const provider = config.provider || "custom";

  if (!baseUrl) {
    return { ok: false, status: "invalid", message: "BASE URL IS REQUIRED", latencyMs: elapsed() };
  }
  if (!model) {
    return { ok: false, status: "invalid", message: "MODEL ID IS REQUIRED", latencyMs: elapsed() };
  }
  if (!apiKey && provider !== "custom") {
    return { ok: false, status: "invalid", message: "API KEY IS REQUIRED", latencyMs: elapsed() };
  }

  try {
    if (adapter === "gemini") {
      const modelId = model.startsWith("models/") ? model.slice(7) : model;
      const url = `${baseUrl}/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetchJsonWithTimeout(
        url,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: "ping" }] }],
            generationConfig: { maxOutputTokens: 1 },
          }),
        },
        15000
      );
      if (!res) {
        return { ok: false, status: "failed", message: "CONNECTION FAILED", latencyMs: elapsed() };
      }
      if (res.status >= 200 && res.status < 300) {
        const ms = elapsed();
        return { ok: true, status: "verified", message: `GEMINI VERIFIED (${ms}ms)`, latencyMs: ms };
      }
      return { ok: false, status: "failed", message: extractError(res.data, res.status), latencyMs: elapsed() };
    }

    if (adapter === "anthropic") {
      const res = await fetchJsonWithTimeout(
        `${baseUrl}/v1/messages`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
            "anthropic-dangerous-direct-browser-access": "true",
          },
          body: JSON.stringify({
            model,
            max_tokens: 1,
            messages: [{ role: "user", content: "ping" }],
          }),
        },
        15000
      );
      if (!res) {
        return { ok: false, status: "failed", message: "CONNECTION FAILED", latencyMs: elapsed() };
      }
      if (res.status >= 200 && res.status < 300) {
        const ms = elapsed();
        return { ok: true, status: "verified", message: `ANTHROPIC VERIFIED (${ms}ms)`, latencyMs: ms };
      }
      return { ok: false, status: "failed", message: extractError(res.data, res.status), latencyMs: elapsed() };
    }

    const headers: Record<string, string> = { Accept: "application/json" };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    if (provider === "openrouter") {
      headers["HTTP-Referer"] = "https://jarvis.local";
      headers["X-Title"] = "J.A.R.V.I.S.";
    }
    const modelsRes = await fetchJsonWithTimeout(
      `${baseUrl}/models`,
      { method: "GET", headers },
      12000
    );
    if (modelsRes && modelsRes.status >= 200 && modelsRes.status < 300) {
      const ms = elapsed();
      return {
        ok: true,
        status: "verified",
        message: `${provider.toUpperCase()} VERIFIED (${ms}ms)`,
        latencyMs: ms,
      };
    }
    if (modelsRes && (modelsRes.status === 401 || modelsRes.status === 403 || modelsRes.status === 429)) {
      return {
        ok: false,
        status: "failed",
        message: extractError(modelsRes.data, modelsRes.status),
        latencyMs: elapsed(),
      };
    }
    const chatHeaders: Record<string, string> = {
      "Content-Type": "application/json",
      ...headers,
    };
    const chatRes = await fetchJsonWithTimeout(
      `${baseUrl}/chat/completions`,
      {
        method: "POST",
        headers: chatHeaders,
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: "ping" }],
          max_tokens: 1,
          stream: false,
        }),
      },
      15000
    );
    if (!chatRes) {
      return { ok: false, status: "failed", message: "CONNECTION FAILED", latencyMs: elapsed() };
    }
    if (chatRes.status >= 200 && chatRes.status < 300) {
      const ms = elapsed();
      return {
        ok: true,
        status: "verified",
        message: `${provider.toUpperCase()} VERIFIED (${ms}ms)`,
        latencyMs: ms,
      };
    }
    return {
      ok: false,
      status: "failed",
      message: extractError(chatRes.data, chatRes.status),
      latencyMs: elapsed(),
    };
  } catch (err) {
    return {
      ok: false,
      status: "failed",
      message: err instanceof Error ? `CONNECTION FAILED · ${err.message}` : "CONNECTION FAILED",
      latencyMs: elapsed(),
    };
  }
}

export async function verifyLlmConfig(config: LlmConfig): Promise<VerifyResult> {
  const base = resolveBridgeBase();
  const useBridge = Boolean(base) && (isDesktopClient() || (await isBridgeReachable()));
  if (useBridge) {
    const res = await fetchJsonWithTimeout(
      `${base}/api/llm/verify`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: config.provider,
          adapter: config.adapter,
          base_url: config.baseUrl,
          model: config.model,
          api_key: config.apiKey,
        }),
      },
      20000
    );
    if (res && res.status === 200 && res.data && typeof res.data === "object") {
      const data = res.data as Record<string, unknown>;
      return {
        ok: Boolean(data.ok),
        status: (data.status as VerifyResult["status"]) || (data.ok ? "verified" : "failed"),
        message: String(data.message || (data.ok ? "VERIFIED" : "VERIFICATION FAILED")).toUpperCase(),
        latencyMs: Number(data.latencyMs || 0),
      };
    }
  }
  return verifyDirect(config);
}

export async function probeOllamaDirect(host = OLLAMA_HOST): Promise<OllamaProbe> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${host}/api/tags`, { method: "GET", signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { models?: Array<{ name?: string; model?: string }> };
    const models: string[] = [];
    for (const item of data.models || []) {
      const name = String(item.name || item.model || "").trim();
      if (name && !models.includes(name)) models.push(name);
    }
    const targetPresent = models.some(
      (m) => m === OLLAMA_TARGET_MODEL || m.split(":")[0] === OLLAMA_TARGET_MODEL.split(":")[0]
    );
    return {
      online: true,
      host,
      models,
      targetModel: OLLAMA_TARGET_MODEL,
      targetPresent,
    };
  } catch (err) {
    return {
      online: false,
      host,
      models: [],
      targetModel: OLLAMA_TARGET_MODEL,
      targetPresent: false,
      error: err instanceof Error ? err.message : "unreachable",
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function probeOllama(host = OLLAMA_HOST): Promise<OllamaProbe> {
  const direct = await probeOllamaDirect(host);
  if (direct.online) return direct;
  const base = resolveBridgeBase();
  if (base) {
    const res = await fetchJsonWithTimeout(`${base}/api/ollama/probe`, { method: "GET" }, 5000);
    if (res && res.status === 200 && res.data && typeof res.data === "object") {
      const data = res.data as Record<string, unknown>;
      const models = Array.isArray(data.models) ? (data.models as unknown[]).map(String) : [];
      return {
        online: Boolean(data.online),
        host: String(data.host || host),
        models,
        targetModel: String(data.targetModel || OLLAMA_TARGET_MODEL),
        targetPresent: Boolean(data.targetPresent),
        error: String(data.error || ""),
      };
    }
  }
  return direct;
}

export async function startOllamaProvision(): Promise<OllamaProvisionState | null> {
  const base = resolveBridgeBase();
  if (!base) return null;
  const res = await fetchJsonWithTimeout(`${base}/api/ollama/provision`, { method: "POST" }, 5000);
  if (!res || res.status < 200 || res.status >= 300 || !res.data) return null;
  return res.data as OllamaProvisionState;
}

export async function fetchOllamaProvisionStatus(): Promise<OllamaProvisionState | null> {
  const base = resolveBridgeBase();
  if (!base) return null;
  const res = await fetchJsonWithTimeout(`${base}/api/ollama/provision/status`, { method: "GET" }, 4000);
  if (!res || res.status !== 200 || !res.data) return null;
  return res.data as OllamaProvisionState;
}
