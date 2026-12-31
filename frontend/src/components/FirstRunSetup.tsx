import React, { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import {
  getOrCreateDeviceId,
  getStoredLlmConfig,
  saveLocalSetup,
  saveStoredLlmConfig,
} from "@/lib/localConfig";
import {
  LLM_PRESETS,
  OLLAMA_HOST,
  OLLAMA_TARGET_MODEL,
  fetchOllamaProvisionStatus,
  getPreset,
  isBridgeReachable,
  isDesktopClient,
  probeOllama,
  saveLlmConfigToBridge,
  startOllamaProvision,
  verifyLlmConfig,
  type LlmAdapter,
  type LlmProviderId,
  type OllamaProvisionState,
} from "@/lib/llmPresets";

interface FirstRunSetupProps {
  onComplete: () => void;
}

type Step = "identity" | "path" | "cloud" | "ollama";
type VerifyState = "idle" | "checking" | "ok" | "fail";
type OllamaUi = "idle" | "probing" | "online" | "missing" | "installing" | "error";

interface CloudDraft {
  providerId: LlmProviderId;
  adapter: LlmAdapter;
  baseUrl: string;
  model: string;
  apiKey: string;
}

const STEP_ORDER: Step[] = ["identity", "path", "cloud", "ollama"];
const STEP_LABELS = ["IDENTITY", "PATH", "CONFIG"] as const;

function stepIndex(step: Step): number {
  if (step === "identity") return 0;
  if (step === "path") return 1;
  return 2;
}

function readCloudDraft(): CloudDraft {
  const stored = getStoredLlmConfig();
  const hasCloud = Boolean(stored.provider && stored.provider !== "ollama");
  const providerId: LlmProviderId = hasCloud
    ? (stored.provider as LlmProviderId)
    : "openai";
  const preset = getPreset(providerId);
  return {
    providerId,
    adapter:
      hasCloud && (stored.adapter === "openai" || stored.adapter === "gemini" || stored.adapter === "anthropic")
        ? stored.adapter
        : preset.adapter,
    baseUrl: hasCloud && stored.baseUrl ? stored.baseUrl : preset.baseUrl,
    model: hasCloud && stored.model ? stored.model : preset.defaultModel,
    apiKey: stored.apiKey || "",
  };
}

export const FirstRunSetup: React.FC<FirstRunSetupProps> = ({ onComplete }) => {
  const [deviceId] = useState<string>(() => getOrCreateDeviceId());
  const [displayName, setDisplayName] = useState<string>("");
  const [pairingToken, setPairingToken] = useState<string>("");
  const [step, setStep] = useState<Step>("identity");
  const [direction, setDirection] = useState<"forward" | "back">("forward");

  const [cloud, setCloud] = useState<CloudDraft>(() => readCloudDraft());
  const [showKey, setShowKey] = useState<boolean>(false);
  const [verify, setVerify] = useState<{ state: VerifyState; message: string }>({
    state: "idle",
    message: "",
  });
  const [finishing, setFinishing] = useState<boolean>(false);

  const [ollamaUi, setOllamaUi] = useState<OllamaUi>("idle");
  const [ollamaMessage, setOllamaMessage] = useState<string>("READY TO PROBE LOCAL CORE.");
  const [ollamaModels, setOllamaModels] = useState<string[]>([]);
  const [ollamaModel, setOllamaModel] = useState<string>("");
  const [ollamaPercent, setOllamaPercent] = useState<number>(0);
  const pollRef = useRef<number | null>(null);
  const autoEnterRef = useRef<number | null>(null);
  const mountedRef = useRef<boolean>(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pollRef.current) window.clearInterval(pollRef.current);
      if (autoEnterRef.current) window.clearTimeout(autoEnterRef.current);
    };
  }, []);

  const goTo = (next: Step) => {
    setDirection(STEP_ORDER.indexOf(next) >= STEP_ORDER.indexOf(step) ? "forward" : "back");
    setStep(next);
    setVerify({ state: "idle", message: "" });
  };

  const updateCloud = (patch: Partial<CloudDraft>) => {
    setCloud((prev) => ({ ...prev, ...patch }));
    setVerify({ state: "idle", message: "" });
  };

  const handlePreset = (id: LlmProviderId) => {
    const preset = getPreset(id);
    setCloud({
      providerId: id,
      adapter: preset.adapter,
      baseUrl: preset.baseUrl,
      model: preset.defaultModel,
      apiKey: cloud.apiKey,
    });
    setVerify({ state: "idle", message: "" });
  };

  const persistAndEnter = async (
    config: {
      provider: string;
      adapter: string;
      baseUrl: string;
      model: string;
      apiKey: string;
      ollamaModel?: string;
      storeLocalKey: boolean;
    }
  ) => {
    setFinishing(true);
    let savedToBridge = false;
    if (isDesktopClient()) {
      const reachable = await isBridgeReachable();
      if (reachable) {
        savedToBridge = await saveLlmConfigToBridge({
          provider: config.provider,
          adapter: config.adapter,
          baseUrl: config.baseUrl,
          model: config.model,
          apiKey: config.apiKey,
          ollamaModel: config.ollamaModel,
        });
      }
    }
    const storeKey = config.storeLocalKey && !savedToBridge;
    saveStoredLlmConfig(
      {
        provider: config.provider as CloudDraft["providerId"] | "ollama",
        adapter: config.adapter as CloudDraft["adapter"],
        baseUrl: config.baseUrl,
        model: config.model,
        apiKey: config.apiKey,
      },
      { storeKey }
    );
    saveLocalSetup({
      displayName: displayName.trim(),
      llmApiKey: storeKey ? config.apiKey : "",
      pairingToken: pairingToken.trim(),
    });
    onComplete();
  };

  const handleVerify = async () => {
    setVerify({ state: "checking", message: "PINGING ENDPOINT..." });
    const result = await verifyLlmConfig({
      provider: cloud.providerId,
      adapter: cloud.adapter,
      baseUrl: cloud.baseUrl.trim(),
      apiKey: cloud.apiKey.trim(),
      model: cloud.model.trim(),
    });
    if (!mountedRef.current) return;
    setVerify({
      state: result.ok ? "ok" : "fail",
      message: result.message || (result.ok ? "VERIFIED" : "VERIFICATION FAILED"),
    });
  };

  const handleCloudEnter = async () => {
    if (verify.state !== "ok" || finishing) return;
    await persistAndEnter({
      provider: cloud.providerId,
      adapter: cloud.adapter,
      baseUrl: cloud.baseUrl.trim(),
      model: cloud.model.trim(),
      apiKey: cloud.apiKey.trim(),
      storeLocalKey: true,
    });
  };

  const handleOllamaEnter = async (modelToUse?: string) => {
    if (finishing) return;
    const cleanModel = (modelToUse || ollamaModel || OLLAMA_TARGET_MODEL).trim();
    await persistAndEnter({
      provider: "ollama",
      adapter: "",
      baseUrl: OLLAMA_HOST,
      model: cleanModel,
      apiKey: "",
      ollamaModel: cleanModel,
      storeLocalKey: false,
    });
  };

  const applyProvision = (snap: OllamaProvisionState) => {
    setOllamaPercent(Math.max(0, Math.min(100, Number(snap.percent) || 0)));
    if (snap.message) setOllamaMessage(String(snap.message).toUpperCase());
  };

  const handleProbeOllama = async () => {
    if (pollRef.current) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
    setOllamaUi("probing");
    setOllamaPercent(0);
    setOllamaMessage("PROBING 127.0.0.1:11434 ...");
    const probe = await probeOllama();
    if (!mountedRef.current) return;
    if (probe.online) {
      const chosen = probe.targetPresent ? OLLAMA_TARGET_MODEL : probe.models[0] || OLLAMA_TARGET_MODEL;
      setOllamaModels(probe.models);
      setOllamaModel(chosen);
      setOllamaUi("online");
      setOllamaPercent(100);
      setOllamaMessage(`LOCAL CORE ONLINE · ${chosen.toUpperCase()}`);
    } else {
      setOllamaModels([]);
      setOllamaModel("");
      setOllamaUi("missing");
      setOllamaMessage("OLLAMA NOT DETECTED ON THIS DEVICE.");
    }
  };

  const handleInstallOllama = async () => {
    setOllamaUi("installing");
    setOllamaPercent(4);
    setOllamaMessage("STARTING LOCAL CORE PROVISION...");
    const start = await startOllamaProvision();
    if (!mountedRef.current) return;
    if (!start) {
      setOllamaUi("error");
      setOllamaMessage("BRIDGE OFFLINE · START websocket_bridge.py ON DESKTOP TO AUTO-INSTALL OLLAMA.");
      return;
    }
    applyProvision(start);
    if (pollRef.current) window.clearInterval(pollRef.current);
    pollRef.current = window.setInterval(async () => {
      const snap = await fetchOllamaProvisionStatus();
      if (!mountedRef.current || !snap) return;
      applyProvision(snap);
      if (snap.done) {
        if (pollRef.current) {
          window.clearInterval(pollRef.current);
          pollRef.current = null;
        }
        const target = snap.targetModel || OLLAMA_TARGET_MODEL;
        setOllamaModels(snap.models || []);
        setOllamaModel(target);
        setOllamaUi("online");
        setOllamaPercent(100);
        setOllamaMessage(`LOCAL CORE READY · ${target.toUpperCase()}`);
        autoEnterRef.current = window.setTimeout(() => {
          if (mountedRef.current) void handleOllamaEnter(target);
        }, 500);
      } else if (snap.status === "error") {
        if (pollRef.current) {
          window.clearInterval(pollRef.current);
          pollRef.current = null;
        }
        setOllamaUi("error");
        setOllamaMessage((snap.error || snap.message || "PROVISION FAILED").toUpperCase());
      }
    }, 900);
  };

  const activeStepIdx = stepIndex(step);
  const verifyBadge = (() => {
    if (verify.state === "checking") {
      return { text: "CHECKING", className: "border-[#27272a] bg-[#09090b] text-[#71717a]" };
    }
    if (verify.state === "ok") {
      return { text: "VERIFIED", className: "border-[#fafafa] bg-[#fafafa] text-[#000000]" };
    }
    if (verify.state === "fail") {
      return { text: "FAILED", className: "border-[#5c2128] bg-[#1a0c0e] text-[#fca5a5]" };
    }
    return { text: "UNVERIFIED", className: "border-[#27272a] bg-[#09090b] text-[#71717a]" };
  })();

  const ollamaBadge = (() => {
    if (ollamaUi === "probing" || ollamaUi === "installing") {
      return { text: ollamaUi === "installing" ? "PROVISIONING" : "PROBING", className: "border-[#27272a] bg-[#09090b] text-[#71717a]" };
    }
    if (ollamaUi === "online") {
      return { text: "AVAILABLE", className: "border-[#fafafa] bg-[#fafafa] text-[#000000]" };
    }
    if (ollamaUi === "missing" || ollamaUi === "error") {
      return { text: "OFFLINE", className: "border-[#5c2128] bg-[#1a0c0e] text-[#fca5a5]" };
    }
    return { text: "STANDBY", className: "border-[#27272a] bg-[#09090b] text-[#71717a]" };
  })();

  return (
    <div className="flex min-h-dvh w-full items-center justify-center overflow-y-auto bg-black px-3 py-5 text-[#fafafa] sm:px-4">
      <div className="hud-modal-pop w-full max-w-2xl border border-[#27272a] bg-[#09090b]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#27272a] px-4 py-4 sm:px-5">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#71717a]">
              J.A.R.V.I.S. // FIRST-RUN
            </p>
            <h1 className="mt-1.5 font-mono text-sm font-semibold uppercase tracking-[0.16em] text-[#fafafa]">
              Configure Intelligence Core
            </h1>
            <p className="mt-2 text-[11px] text-[#71717a]">
              Local configuration only. Keys stay on this device.
            </p>
          </div>
          <span className="shrink-0 border border-[#27272a] bg-black px-2 py-1 font-mono text-[9px] uppercase tracking-[0.14em] text-[#71717a]">
            {deviceId.slice(0, 8)}
          </span>
        </div>

        {/* Step indicator with sliding underline */}
        <div className="flex items-stretch gap-0 border-b border-[#27272a] bg-black px-4 sm:px-5">
          {STEP_LABELS.map((label, idx) => (
            <div
              key={label}
              data-active={idx === activeStepIdx}
              className="hud-step-indicator relative px-3 py-2.5 font-mono text-[10px] uppercase tracking-[0.16em] first:pl-0"
            >
              <span className={idx === activeStepIdx ? "text-[#fafafa]" : "text-[#71717a]"}>
                {String(idx + 1).padStart(2, "0")} {label}
              </span>
            </div>
          ))}
        </div>

        {/* Step Body */}
        <div className="p-4 sm:p-5">
          <div key={step} className={direction === "forward" ? "hud-step-forward" : "hud-step-back"}>
            {step === "identity" && (
              <div className="space-y-4">
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#71717a]">
                    IDENTITY
                  </p>
                  <h2 className="mt-1 text-sm font-semibold uppercase tracking-[0.12em] text-[#fafafa]">
                    Operator Profile
                  </h2>
                </div>

                <label className="block">
                  <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a]">
                    Display name (optional)
                  </span>
                  <input
                    type="text"
                    autoComplete="nickname"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Operator"
                    className="hud-input"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a]">
                    Bridge pairing token / PIN (optional)
                  </span>
                  <input
                    type="password"
                    autoComplete="off"
                    value={pairingToken}
                    onChange={(e) => setPairingToken(e.target.value)}
                    placeholder="Only needed if JARVIS_PAIRING_TOKEN is set"
                    className="hud-input"
                  />
                </label>

                <div className="flex items-center justify-end border-t border-[#27272a] pt-4">
                  <button type="button" className="hud-btn hud-btn-primary" onClick={() => goTo("path")}>
                    Continue
                  </button>
                </div>
              </div>
            )}

            {step === "path" && (
              <div className="space-y-4">
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#71717a]">
                    INTELLIGENCE CORE
                  </p>
                  <h2 className="mt-1 text-sm font-semibold uppercase tracking-[0.12em] text-[#fafafa]">
                    Select Runtime Path
                  </h2>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => goTo("cloud")}
                    className="hud-choice group flex flex-col items-start gap-2 border border-[#27272a] bg-black p-4 text-left"
                  >
                    <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#71717a]">
                      PATH A
                    </span>
                    <span className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-[#fafafa]">
                      Cloud API
                    </span>
                    <span className="text-[11px] leading-relaxed text-[#71717a]">
                      OpenAI, OpenRouter, Groq, DeepSeek, Gemini, Anthropic,
                      or any OpenAI-compatible endpoint. Works standalone on
                      mobile or desktop.
                    </span>
                    <span className="mt-auto pt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#fafafa]">
                      CONFIGURE →
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => goTo("ollama")}
                    className="hud-choice group flex flex-col items-start gap-2 border border-[#27272a] bg-black p-4 text-left"
                  >
                    <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-[#71717a]">
                      PATH B
                    </span>
                    <span className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-[#fafafa]">
                      Local Ollama
                    </span>
                    <span className="text-[11px] leading-relaxed text-[#71717a]">
                      Absolute service. One-click probe of local Ollama
                      (qwen2.5:3b) with zero-touch install on desktop.
                    </span>
                    <span className="mt-auto pt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#fafafa]">
                      CONNECT →
                    </span>
                  </button>
                </div>

                <div className="flex items-center justify-between border-t border-[#27272a] pt-4">
                  <button type="button" className="hud-btn" onClick={() => goTo("identity")}>
                    Back
                  </button>
                  <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#71717a]">
                    Choose one path to continue
                  </span>
                </div>
              </div>
            )}

            {step === "cloud" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#71717a]">
                      PATH A // CLOUD API
                    </p>
                    <h2 className="mt-1 text-sm font-semibold uppercase tracking-[0.12em] text-[#fafafa]">
                      Universal Provider Adapter
                    </h2>
                  </div>
                  <span
                    className={cn(
                      "border px-2 py-1 font-mono text-[9px] uppercase tracking-[0.14em] transition-colors duration-150",
                      verifyBadge.className
                    )}
                  >
                    {verifyBadge.text}
                  </span>
                </div>

                <div>
                  <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a]">
                    Preset
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {LLM_PRESETS.map((preset) => {
                      const active = cloud.providerId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          data-active={active}
                          onClick={() => handlePreset(preset.id)}
                          className={cn(
                            "hud-chip border px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.1em]",
                            active
                              ? "border-[#fafafa] bg-[#fafafa] text-black"
                              : "border-[#27272a] bg-black text-[#71717a]"
                          )}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block sm:col-span-2">
                    <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a]">
                      Base URL
                    </span>
                    <input
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      value={cloud.baseUrl}
                      onChange={(e) => updateCloud({ baseUrl: e.target.value })}
                      placeholder="https://api.openai.com/v1"
                      className="hud-input"
                    />
                  </label>

                  <label className="block sm:col-span-2">
                    <span className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a]">
                        API Key
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-[#71717a]">
                          Show key
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={showKey}
                          aria-label="Show API key"
                          onClick={() => setShowKey((v) => !v)}
                          className="hud-switch"
                        >
                          <span className="hud-switch-thumb" />
                        </button>
                      </span>
                    </span>
                    <input
                      type={showKey ? "text" : "password"}
                      autoComplete="off"
                      spellCheck={false}
                      value={cloud.apiKey}
                      onChange={(e) => updateCloud({ apiKey: e.target.value })}
                      placeholder={
                        cloud.providerId === "custom"
                          ? "Optional for local endpoints"
                          : "Stored locally only"
                      }
                      className="hud-input"
                    />
                  </label>

                  <label className="block sm:col-span-2">
                    <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.12em] text-[#71717a]">
                      Model ID
                    </span>
                    <input
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      value={cloud.model}
                      onChange={(e) => updateCloud({ model: e.target.value })}
                      placeholder={getPreset(cloud.providerId).modelPlaceholder}
                      className="hud-input"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[#27272a] pt-4">
                  <button
                    type="button"
                    className="hud-btn"
                    onClick={() => goTo("path")}
                    disabled={verify.state === "checking" || finishing}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    className="hud-btn"
                    onClick={handleVerify}
                    disabled={
                      verify.state === "checking" ||
                      finishing ||
                      !cloud.baseUrl.trim() ||
                      !cloud.model.trim()
                    }
                  >
                    {verify.state === "checking" ? "Verifying..." : "Verify Key"}
                  </button>
                  <button
                    type="button"
                    className="hud-btn hud-btn-primary ml-auto"
                    onClick={handleCloudEnter}
                    disabled={verify.state !== "ok" || finishing}
                  >
                    {finishing ? "Entering..." : "Enter HUD"}
                  </button>
                </div>

                {verify.message && (
                  <div
                    aria-live="polite"
                    className={cn(
                      "border px-3 py-2 font-mono text-[10px] uppercase tracking-[0.08em] transition-colors duration-150",
                      verify.state === "ok"
                        ? "border-[#fafafa] bg-black text-[#fafafa]"
                        : verify.state === "fail"
                          ? "border-[#5c2128] bg-[#1a0c0e] text-[#fca5a5]"
                          : "border-[#27272a] bg-black text-[#71717a]"
                    )}
                  >
                    {verify.message}
                  </div>
                )}
              </div>
            )}

            {step === "ollama" && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#71717a]">
                      PATH B // ABSOLUTE SERVICE
                    </p>
                    <h2 className="mt-1 text-sm font-semibold uppercase tracking-[0.12em] text-[#fafafa]">
                      Local Ollama Core
                    </h2>
                  </div>
                  <span
                    className={cn(
                      "border px-2 py-1 font-mono text-[9px] uppercase tracking-[0.14em] transition-colors duration-150",
                      ollamaBadge.className
                    )}
                  >
                    {ollamaBadge.text}
                  </span>
                </div>

                <div className="border border-[#27272a] bg-black p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.1em]">
                    <span className="text-[#71717a]">Endpoint</span>
                    <span className="text-[#fafafa]">{OLLAMA_HOST}/api/tags</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] uppercase tracking-[0.1em]">
                    <span className="text-[#71717a]">Target model</span>
                    <span className="text-[#fafafa]">{OLLAMA_TARGET_MODEL}</span>
                  </div>
                </div>

                <p
                  aria-live="polite"
                  className={cn(
                    "border px-3 py-2 font-mono text-[10px] uppercase tracking-[0.08em]",
                    ollamaUi === "error" || ollamaUi === "missing"
                      ? "border-[#5c2128] bg-[#1a0c0e] text-[#fca5a5]"
                      : "border-[#27272a] bg-black text-[#fafafa]"
                  )}
                >
                  {ollamaMessage}
                </p>

                {(ollamaUi === "installing" || ollamaUi === "probing") && (
                  <div className="space-y-1.5">
                    <div className="hud-progress-track">
                      <div
                        className="hud-progress-fill"
                        style={{
                          transform: `scaleX(${Math.max(0, Math.min(100, ollamaPercent)) / 100})`,
                        }}
                      />
                    </div>
                    <div className="flex justify-between font-mono text-[9px] uppercase tracking-[0.12em] text-[#71717a]">
                      <span>{ollamaUi === "installing" ? "PROVISIONING" : "PROBING"}</span>
                      <span className="tabular-nums">{Math.round(ollamaPercent)}%</span>
                    </div>
                  </div>
                )}

                {ollamaModels.length > 0 && ollamaUi === "online" && (
                  <div className="border border-[#27272a] bg-black p-3 font-mono text-[10px] uppercase tracking-[0.1em] text-[#71717a]">
                    <span>Models: </span>
                    <span className="text-[#fafafa]">{ollamaModels.join(" · ")}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 border-t border-[#27272a] pt-4">
                  <button
                    type="button"
                    className="hud-btn"
                    onClick={() => goTo("path")}
                    disabled={ollamaUi === "installing" || finishing}
                  >
                    Back
                  </button>

                  {ollamaUi !== "online" && (
                    <button
                      type="button"
                      className="hud-btn"
                      onClick={handleProbeOllama}
                      disabled={ollamaUi === "installing" || ollamaUi === "probing" || finishing}
                    >
                      {ollamaUi === "probing" ? "Probing..." : "Connect Ollama"}
                    </button>
                  )}

                  {ollamaUi === "missing" && (
                    <button
                      type="button"
                      className="hud-btn hud-btn-primary"
                      onClick={handleInstallOllama}
                      disabled={finishing}
                    >
                      Install + Pull Model
                    </button>
                  )}

                  {ollamaUi === "error" && (
                    <button
                      type="button"
                      className="hud-btn"
                      onClick={handleProbeOllama}
                      disabled={finishing}
                    >
                      Retry Probe
                    </button>
                  )}

                  {ollamaUi === "online" && (
                    <button
                      type="button"
                      className="hud-btn hud-btn-primary ml-auto"
                      onClick={() => handleOllamaEnter()}
                      disabled={finishing}
                    >
                      {finishing ? "Entering..." : "Enter HUD"}
                    </button>
                  )}

                  {ollamaUi === "idle" && (
                    <span className="ml-auto font-mono text-[9px] uppercase tracking-[0.12em] text-[#71717a]">
                      One click probes local core
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
