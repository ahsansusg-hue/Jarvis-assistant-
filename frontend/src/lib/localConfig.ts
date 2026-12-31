import type { LlmAdapter, LlmProviderId } from "@/lib/llmPresets";

const DEVICE_ID_KEY = "jarvis_device_id";
const DEVICE_NAME_KEY = "jarvis_device_name";
const LLM_API_KEY_KEY = "jarvis_llm_api_key";
const LLM_PROVIDER_KEY = "jarvis_llm_provider";
const LLM_ADAPTER_KEY = "jarvis_llm_adapter";
const LLM_BASE_URL_KEY = "jarvis_llm_base_url";
const LLM_MODEL_KEY = "jarvis_llm_model";
const PAIRING_TOKEN_KEY = "jarvis_pairing_token";
const SETUP_COMPLETE_KEY = "jarvis_setup_complete";

export interface LocalSetupConfig {
  displayName: string;
  llmApiKey: string;
  pairingToken: string;
}

export interface StoredLlmConfig {
  provider: LlmProviderId | "ollama" | "";
  adapter: LlmAdapter | "";
  baseUrl: string;
  model: string;
  apiKey: string;
}

export function generateUuidV4(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function getOrCreateDeviceId(): string {
  if (typeof window === "undefined") return generateUuidV4();
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_KEY);
    if (existing && existing.trim()) return existing.trim();
    const created = generateUuidV4();
    window.localStorage.setItem(DEVICE_ID_KEY, created);
    return created;
  } catch {
    return generateUuidV4();
  }
}

export function getStoredDeviceName(fallback = "Client Node"): string {
  if (typeof window === "undefined") return fallback;
  try {
    const existing = window.localStorage.getItem(DEVICE_NAME_KEY);
    return existing && existing.trim() ? existing.trim() : fallback;
  } catch {
    return fallback;
  }
}

export function setStoredDeviceName(name: string): void {
  if (typeof window === "undefined") return;
  const clean = name.trim();
  if (!clean) return;
  try {
    window.localStorage.setItem(DEVICE_NAME_KEY, clean);
  } catch {
    // Ignore storage errors
  }
}

export function getStoredPairingToken(): string {
  if (typeof window === "undefined") return "";
  try {
    return (window.localStorage.getItem(PAIRING_TOKEN_KEY) || "").trim();
  } catch {
    return "";
  }
}

export function setStoredPairingToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PAIRING_TOKEN_KEY, token.trim());
  } catch {
    // Ignore storage errors
  }
}

export function getStoredLlmApiKey(): string {
  if (typeof window === "undefined") return "";
  try {
    return (window.localStorage.getItem(LLM_API_KEY_KEY) || "").trim();
  } catch {
    return "";
  }
}

export function getStoredLlmConfig(): StoredLlmConfig {
  const empty: StoredLlmConfig = {
    provider: "",
    adapter: "",
    baseUrl: "",
    model: "",
    apiKey: "",
  };
  if (typeof window === "undefined") return empty;
  try {
    return {
      provider: (window.localStorage.getItem(LLM_PROVIDER_KEY) || "") as StoredLlmConfig["provider"],
      adapter: (window.localStorage.getItem(LLM_ADAPTER_KEY) || "") as StoredLlmConfig["adapter"],
      baseUrl: window.localStorage.getItem(LLM_BASE_URL_KEY) || "",
      model: window.localStorage.getItem(LLM_MODEL_KEY) || "",
      apiKey: window.localStorage.getItem(LLM_API_KEY_KEY) || "",
    };
  } catch {
    return empty;
  }
}

export function saveStoredLlmConfig(
  config: StoredLlmConfig,
  options: { storeKey?: boolean } = {}
): void {
  if (typeof window === "undefined") return;
  const storeKey = options.storeKey !== false;
  try {
    window.localStorage.setItem(LLM_PROVIDER_KEY, config.provider || "");
    window.localStorage.setItem(LLM_ADAPTER_KEY, config.adapter || "");
    window.localStorage.setItem(LLM_BASE_URL_KEY, config.baseUrl || "");
    window.localStorage.setItem(LLM_MODEL_KEY, config.model || "");
    if (storeKey) {
      window.localStorage.setItem(LLM_API_KEY_KEY, (config.apiKey || "").trim());
    } else {
      window.localStorage.removeItem(LLM_API_KEY_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function hasCompletedSetup(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const deviceId = window.localStorage.getItem(DEVICE_ID_KEY);
    return (
      window.localStorage.getItem(SETUP_COMPLETE_KEY) === "true" &&
      Boolean(deviceId && deviceId.trim())
    );
  } catch {
    return true;
  }
}

export function markSetupComplete(): void {
  if (typeof window === "undefined") return;
  try {
    getOrCreateDeviceId();
    window.localStorage.setItem(SETUP_COMPLETE_KEY, "true");
  } catch {
    // Ignore storage errors
  }
}

export function saveLocalSetup(config: LocalSetupConfig): string {
  const deviceId = getOrCreateDeviceId();
  if (typeof window === "undefined") return deviceId;
  try {
    window.localStorage.setItem(SETUP_COMPLETE_KEY, "true");
    if (config.llmApiKey.trim()) {
      window.localStorage.setItem(LLM_API_KEY_KEY, config.llmApiKey.trim());
    } else {
      window.localStorage.removeItem(LLM_API_KEY_KEY);
    }
    window.localStorage.setItem(PAIRING_TOKEN_KEY, config.pairingToken.trim());
    if (config.displayName.trim()) {
      window.localStorage.setItem(DEVICE_NAME_KEY, config.displayName.trim());
    }
  } catch {
    // Ignore storage errors
  }
  return deviceId;
}

export function resetLocalSetup(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(SETUP_COMPLETE_KEY);
    window.localStorage.removeItem(LLM_API_KEY_KEY);
    window.localStorage.removeItem(LLM_PROVIDER_KEY);
    window.localStorage.removeItem(LLM_ADAPTER_KEY);
    window.localStorage.removeItem(LLM_BASE_URL_KEY);
    window.localStorage.removeItem(LLM_MODEL_KEY);
    window.localStorage.removeItem(PAIRING_TOKEN_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function isSetupForcedByUrl(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams(window.location.search);
    const value = params.get("setup");
    return value === "1" || value === "true";
  } catch {
    return false;
  }
}

export function clearSetupQueryParam(): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has("setup")) return;
    url.searchParams.delete("setup");
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // Ignore history errors
  }
}
