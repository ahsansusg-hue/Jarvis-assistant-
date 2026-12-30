import React, { useEffect, useState } from "react";
import { getOrCreateDeviceId, saveLocalSetup } from "@/lib/localConfig";

interface FirstRunSetupProps {
  onComplete: () => void;
}

export const FirstRunSetup: React.FC<FirstRunSetupProps> = ({ onComplete }) => {
  const [displayName, setDisplayName] = useState<string>("");
  const [llmApiKey, setLlmApiKey] = useState<string>("");
  const [pairingToken, setPairingToken] = useState<string>("");
  const [deviceId, setDeviceId] = useState<string>("");
  const [error, setError] = useState<string>("");

  useEffect(() => {
    setDeviceId(getOrCreateDeviceId());
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!llmApiKey.trim()) {
      setError("AI/LLM API key is required.");
      return;
    }
    if (!pairingToken.trim()) {
      setError("Local pairing token/PIN is required.");
      return;
    }
    saveLocalSetup({
      displayName,
      llmApiKey,
      pairingToken,
    });
    onComplete();
  };

  return (
    <div className="flex min-h-dvh w-full items-center justify-center bg-canvas px-4 text-foreground">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md border border-struct bg-panel p-5"
      >
        <div className="border-b border-struct pb-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[var(--hud-ink-muted)]">
            J.A.R.V.I.S. ALPHA
          </p>
          <h1 className="mt-1.5 font-mono text-sm font-semibold uppercase tracking-[0.14em] text-foreground">
            First-Run Setup
          </h1>
          <p className="mt-2 text-xs text-[var(--hud-ink-secondary)]">
            Local configuration only. Values stay on this device.
          </p>
        </div>

        <div className="mt-5 space-y-4">
          <label className="block">
            <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--hud-ink-secondary)]">
              Display name (optional)
            </span>
            <input
              type="text"
              autoComplete="nickname"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Operator"
              className="w-full border border-struct bg-panel-recessed px-3 py-2 text-sm text-foreground outline-none placeholder:text-[var(--hud-ink-muted)] focus:border-[var(--hud-accent)]"
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--hud-ink-secondary)]">
              AI/LLM API key
            </span>
            <input
              type="password"
              autoComplete="off"
              required
              value={llmApiKey}
              onChange={(e) => setLlmApiKey(e.target.value)}
              placeholder="Stored locally only"
              className="w-full border border-struct bg-panel-recessed px-3 py-2 text-sm text-foreground outline-none placeholder:text-[var(--hud-ink-muted)] focus:border-[var(--hud-accent)]"
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--hud-ink-secondary)]">
              Local pairing token/PIN
            </span>
            <input
              type="password"
              autoComplete="off"
              required
              value={pairingToken}
              onChange={(e) => setPairingToken(e.target.value)}
              placeholder="WebSocket bridge pairing token"
              className="w-full border border-struct bg-panel-recessed px-3 py-2 text-sm text-foreground outline-none placeholder:text-[var(--hud-ink-muted)] focus:border-[var(--hud-accent)]"
            />
          </label>
        </div>

        {error && (
          <p className="mt-4 border border-[#5c2128] bg-[#1a0c0e] px-3 py-2 font-mono text-[11px] text-[#fca5a5]">
            {error}
          </p>
        )}

        <div className="mt-5 flex items-center justify-between gap-3 border-t border-struct pt-4">
          <span className="truncate font-mono text-[10px] uppercase tracking-[0.1em] text-[var(--hud-ink-muted)]">
            Device {deviceId.slice(0, 8)}
          </span>
          <button
            type="submit"
            className="border border-[var(--hud-accent)] bg-[var(--hud-accent)] px-4 py-2 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--hud-ink-on-accent)] transition-colors hover:bg-specular"
          >
            Initialize
          </button>
        </div>
      </form>
    </div>
  );
};
