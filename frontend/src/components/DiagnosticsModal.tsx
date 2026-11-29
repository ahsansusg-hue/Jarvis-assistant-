import React, { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { JarvisSettings, SystemTelemetry } from "@/types/jarvis";

interface DiagnosticsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  telemetry: SystemTelemetry;
  settings: JarvisSettings;
  wsUrl: string;
  isConnected: boolean;
  onSaveSettings: (next: JarvisSettings) => void;
  onUnloadVram: () => void;
}

export const DiagnosticsModal: React.FC<DiagnosticsModalProps> = ({
  open,
  onOpenChange,
  telemetry,
  settings,
  wsUrl,
  isConnected,
  onSaveSettings,
  onUnloadVram,
}) => {
  const [draft, setDraft] = useState<JarvisSettings>(settings);
  const [newAppInput, setNewAppInput] = useState("");

  useEffect(() => {
    if (open) {
      setDraft(JSON.parse(JSON.stringify(settings)) as JarvisSettings);
    }
  }, [open, settings]);

  const handleSave = () => {
    onSaveSettings(draft);
    onOpenChange(false);
  };

  const addProductivityApp = () => {
    const clean = newAppInput.trim();
    if (!clean) return;
    setDraft((prev) => {
      const existing = prev.modes.Productivity.apps || [];
      if (existing.includes(clean)) return prev;
      return {
        ...prev,
        modes: {
          ...prev.modes,
          Productivity: {
            ...prev.modes.Productivity,
            apps: [...existing, clean],
          },
        },
      };
    });
    setNewAppInput("");
  };

  const removeProductivityApp = (app: string) => {
    setDraft((prev) => ({
      ...prev,
      modes: {
        ...prev.modes,
        Productivity: {
          ...prev.modes.Productivity,
          apps: prev.modes.Productivity.apps.filter((item) => item !== app),
        },
      },
    }));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            SYSTEM DIAGNOSTICS &amp; MODE CONFIGURATION
          </DialogTitle>
          <DialogDescription>
            LIVE HARDWARE TELEMETRY // JARVIS_SETTINGS.JSON SYNC
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="diagnostics" className="w-full">
          <div className="hud-theme-transition flex items-center justify-between border-b border-[var(--hud-hairline-dim)] bg-[#080D18] px-5 py-2.5">
            <TabsList>
              <TabsTrigger value="diagnostics">HARDWARE TELEMETRY</TabsTrigger>
              <TabsTrigger value="modes">MODE SETTINGS</TabsTrigger>
            </TabsList>

            <Badge variant={isConnected ? "active" : "muted"}>
              {isConnected ? "BRIDGE: ONLINE" : "BRIDGE: STANDBY"}
            </Badge>
          </div>

          {/* Tab 1: Live Hardware Diagnostics */}
          <TabsContent value="diagnostics" className="p-5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="border border-[var(--hud-hairline-dim)] bg-[#060911] p-3">
                <div className="text-[10px] uppercase tracking-[0.12em] text-[#6E7E94]">
                  PROCESSOR / CPU
                </div>
                <div className="mt-1 text-[16px] font-semibold text-[#D8E2EE] tabular-nums">
                  {telemetry.cpuPercent.toFixed(1)}% LOAD
                </div>
                <div className="mt-1 text-[11px] text-[#7D8DA3] tabular-nums">
                  {telemetry.cpuCores} LOGICAL CORES // {telemetry.cpuFreqMhz} MHZ
                </div>
              </div>

              <div className="border border-[var(--hud-hairline-dim)] bg-[#060911] p-3">
                <div className="text-[10px] uppercase tracking-[0.12em] text-[#6E7E94]">
                  SYSTEM MEMORY / RAM
                </div>
                <div className="mt-1 text-[16px] font-semibold text-[#D8E2EE] tabular-nums">
                  {telemetry.ramUsedGb.toFixed(2)} / {telemetry.ramTotalGb.toFixed(1)} GB
                </div>
                <div className="mt-1 text-[11px] text-[#7D8DA3] tabular-nums">
                  ALLOCATION: {telemetry.ramPercent.toFixed(1)}%
                </div>
              </div>

              <div className="border border-[var(--hud-hairline-dim)] bg-[#060911] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase tracking-[0.12em] text-[#6E7E94]">
                    GPU ACCELERATOR &amp; VRAM
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-6 px-2 text-[9px]"
                    onClick={onUnloadVram}
                  >
                    FLUSH VRAM
                  </Button>
                </div>
                <div className="mt-1 text-[16px] font-semibold text-[var(--hud-accent)] tabular-nums">
                  {telemetry.gpuPercent !== null
                    ? `${telemetry.gpuPercent.toFixed(0)}% UTIL`
                    : "UNAVAILABLE"}
                </div>
                <div className="mt-1 text-[11px] text-[#7D8DA3] tabular-nums">
                  {telemetry.gpuName} //{" "}
                  {telemetry.vramUsedGb !== null && telemetry.vramTotalGb !== null
                    ? `${telemetry.vramUsedGb.toFixed(2)} / ${telemetry.vramTotalGb.toFixed(1)} GB VRAM`
                    : "NO NVIDIA-SMI"}
                </div>
              </div>

              <div className="border border-[var(--hud-hairline-dim)] bg-[#060911] p-3">
                <div className="text-[10px] uppercase tracking-[0.12em] text-[#6E7E94]">
                  STORAGE &amp; POWER
                </div>
                <div className="mt-1 text-[16px] font-semibold text-[#D8E2EE] tabular-nums">
                  {telemetry.diskUsedGb.toFixed(0)} / {telemetry.diskTotalGb.toFixed(0)} GB
                </div>
                <div className="mt-1 text-[11px] text-[#7D8DA3] tabular-nums">
                  DISK {telemetry.diskPercent.toFixed(1)}% //{" "}
                  {telemetry.batteryPercent !== null
                    ? `BAT ${telemetry.batteryPercent}% (${telemetry.powerPlugged ? "AC" : "DC"})`
                    : "AC DESKTOP"}
                </div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2.5 border border-[var(--hud-hairline-dim)] bg-[#060911] p-3 text-[11px] sm:grid-cols-3">
              <div>
                <div className="text-[9px] uppercase tracking-[0.12em] text-[#6E7E94]">
                  LOCAL BRAIN (OLLAMA)
                </div>
                <div className="mt-0.5 font-semibold text-[#D8E2EE] tabular-nums">
                  {telemetry.ollamaModel} //{" "}
                  <span
                    className={
                      telemetry.ollamaOnline
                        ? "text-[#00FF9D]"
                        : "text-[#FF7A00]"
                    }
                  >
                    {telemetry.ollamaOnline ? "ONLINE" : "STANDBY"}
                  </span>
                </div>
              </div>
              <div>
                <div className="text-[9px] uppercase tracking-[0.12em] text-[#6E7E94]">
                  WEBSOCKET ENDPOINT
                </div>
                <div className="mt-0.5 truncate text-[#D8E2EE] tabular-nums">
                  {wsUrl}
                </div>
              </div>
              <div>
                <div className="text-[9px] uppercase tracking-[0.12em] text-[#6E7E94]">
                  LAST TELEMETRY TICK
                </div>
                <div className="mt-0.5 text-[#D8E2EE] tabular-nums">
                  {telemetry.timestamp}
                </div>
              </div>
            </div>
          </TabsContent>

          {/* Tab 2: Mode-Specific Configuration */}
          <TabsContent value="modes" className="space-y-4 p-5">
            {/* General Core Params */}
            <div className="grid grid-cols-1 gap-3 border border-[var(--hud-hairline-dim)] bg-[#060911] p-3.5 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[9px] uppercase tracking-[0.12em] text-[#6E7E94]">
                  ADDRESS AS
                </label>
                <Input
                  value={draft.address_as}
                  onChange={(e) =>
                    setDraft({ ...draft, address_as: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="mb-1 block text-[9px] uppercase tracking-[0.12em] text-[#6E7E94]">
                  OLLAMA MODEL
                </label>
                <Input
                  value={draft.ollama_model}
                  onChange={(e) =>
                    setDraft({ ...draft, ollama_model: e.target.value })
                  }
                />
              </div>
              <div className="flex flex-col justify-between gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase tracking-[0.1em] text-[#8A9BB0]">
                    CAD RETICLE
                  </span>
                  <Switch
                    checked={draft.show_reticle}
                    onCheckedChange={(checked) =>
                      setDraft({ ...draft, show_reticle: checked })
                    }
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase tracking-[0.1em] text-[#8A9BB0]">
                    L-BRACKETS
                  </span>
                  <Switch
                    checked={draft.show_brackets}
                    onCheckedChange={(checked) =>
                      setDraft({ ...draft, show_brackets: checked })
                    }
                  />
                </div>
              </div>
            </div>

            {/* Gaming Mode Settings */}
            <div className="border border-[var(--hud-hairline-dim)] bg-[#060911] p-3.5">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#FF7A00]">
                  GAMING MODE // #FF7A00
                </span>
                <div className="flex items-center gap-2.5">
                  <span className="text-[10px] uppercase tracking-[0.1em] text-[#8A9BB0]">
                    UNLOAD OLLAMA VRAM ON SWITCH
                  </span>
                  <Switch
                    checked={Boolean(draft.modes.Gaming.unload_vram)}
                    onCheckedChange={(checked) =>
                      setDraft({
                        ...draft,
                        modes: {
                          ...prevModes(draft),
                          Gaming: {
                            ...draft.modes.Gaming,
                            unload_vram: checked,
                          },
                        },
                      })
                    }
                  />
                </div>
              </div>
              <label className="mb-1 block text-[9px] uppercase tracking-[0.12em] text-[#6E7E94]">
                TARGET GAME EXECUTABLE PATH
              </label>
              <Input
                value={draft.modes.Gaming.current_game || ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    modes: {
                      ...prevModes(draft),
                      Gaming: {
                        ...draft.modes.Gaming,
                        current_game: e.target.value,
                      },
                    },
                  })
                }
                placeholder="D:/Games/.../game.exe"
              />
            </div>

            {/* Productivity Mode Settings */}
            <div className="border border-[var(--hud-hairline-dim)] bg-[#060911] p-3.5">
              <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#00FF9D]">
                PRODUCTIVITY MODE // #00FF9D
              </div>
              <label className="mb-1.5 block text-[9px] uppercase tracking-[0.12em] text-[#6E7E94]">
                AUTO-LAUNCH APPLICATION LIST
              </label>
              <div className="mb-2 flex flex-wrap gap-1.5">
                {draft.modes.Productivity.apps.map((app) => (
                  <span
                    key={app}
                    className="inline-flex items-center gap-1.5 border border-[var(--hud-hairline)] bg-[#080D18] px-2 py-1 text-[11px] text-[#D8E2EE]"
                  >
                    <span>{app}</span>
                    <button
                      type="button"
                      onClick={() => removeProductivityApp(app)}
                      className="text-[#6E7E94] hover:text-[#EF4444]"
                      aria-label={`Remove ${app}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </span>
                ))}
                {draft.modes.Productivity.apps.length === 0 && (
                  <span className="text-[11px] text-[#56667D]">
                    NO APPLICATIONS CONFIGURED
                  </span>
                )}
              </div>
              <div className="flex gap-1.5">
                <Input
                  value={newAppInput}
                  onChange={(e) => setNewAppInput(e.target.value)}
                  placeholder="Add app command or shortcut (e.g. code, github)"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addProductivityApp();
                    }
                  }}
                />
                <Button type="button" size="sm" onClick={addProductivityApp}>
                  <Plus className="h-3.5 w-3.5" />
                  <span>ADD</span>
                </Button>
              </div>
            </div>

            {/* Batla Mode Settings */}
            <div className="border border-[var(--hud-hairline-dim)] bg-[#060911] p-3.5">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#B829FF]">
                BATLA MODE // #B829FF
              </div>
              <label className="mb-1 block text-[9px] uppercase tracking-[0.12em] text-[#6E7E94]">
                GATEKEEPER UNLOCK QUOTE
              </label>
              <Input
                value={draft.batla_quote}
                onChange={(e) =>
                  setDraft({ ...draft, batla_quote: e.target.value })
                }
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                CANCEL
              </Button>
              <Button type="button" variant="default" onClick={handleSave}>
                APPLY &amp; SAVE CONFIG
              </Button>
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
};

function prevModes(draft: JarvisSettings) {
  return draft.modes;
}
