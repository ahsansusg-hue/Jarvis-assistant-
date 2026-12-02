import React, { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Progress } from "@/components/ui/progress";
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

  const vramPct =
    telemetry.vramUsedGb !== null &&
    telemetry.vramTotalGb !== null &&
    telemetry.vramTotalGb > 0
      ? (telemetry.vramUsedGb / telemetry.vramTotalGb) * 100
      : telemetry.gpuPercent ?? 0;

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
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-struct bg-panel px-5 py-2.5">
            <TabsList>
              <TabsTrigger value="diagnostics">HARDWARE TELEMETRY</TabsTrigger>
              <TabsTrigger value="modes">MODE SETTINGS</TabsTrigger>
            </TabsList>

            <Badge variant={isConnected ? "ok" : "warn"}>
              {isConnected ? "BRIDGE: ONLINE" : "BRIDGE: STANDBY"}
            </Badge>
          </div>

          {/* Tab 1: Live Hardware Diagnostics */}
          <TabsContent value="diagnostics" className="flex flex-col gap-3 p-5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle>PROCESSOR / CPU</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2 p-3">
                  <div className="text-[16px] font-semibold text-foreground tabular-nums">
                    {telemetry.cpuPercent.toFixed(1)}% LOAD
                  </div>
                  <Progress value={telemetry.cpuPercent} />
                  <div className="text-[10px] text-[var(--hud-ink-muted)] tabular-nums">
                    {telemetry.cpuCores} LOGICAL CORES // {telemetry.cpuFreqMhz} MHZ
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>SYSTEM MEMORY / RAM</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2 p-3">
                  <div className="text-[16px] font-semibold text-foreground tabular-nums">
                    {telemetry.ramUsedGb.toFixed(2)} / {telemetry.ramTotalGb.toFixed(1)} GB
                  </div>
                  <Progress value={telemetry.ramPercent} />
                  <div className="text-[10px] text-[var(--hud-ink-muted)] tabular-nums">
                    ALLOCATION: {telemetry.ramPercent.toFixed(1)}%
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex-row items-center justify-between">
                  <CardTitle>GPU ACCELERATOR &amp; VRAM</CardTitle>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-6 px-2 text-[9px]"
                    onClick={onUnloadVram}
                  >
                    FLUSH VRAM
                  </Button>
                </CardHeader>
                <CardContent className="flex flex-col gap-2 p-3">
                  <div className="text-[16px] font-semibold text-primary tabular-nums">
                    {telemetry.gpuPercent !== null
                      ? `${telemetry.gpuPercent.toFixed(0)}% UTIL`
                      : "UNAVAILABLE"}
                  </div>
                  <Progress value={vramPct} />
                  <div className="text-[10px] text-[var(--hud-ink-muted)] tabular-nums">
                    {telemetry.gpuName} //{" "}
                    {telemetry.vramUsedGb !== null && telemetry.vramTotalGb !== null
                      ? `${telemetry.vramUsedGb.toFixed(2)} / ${telemetry.vramTotalGb.toFixed(1)} GB VRAM`
                      : "NO NVIDIA-SMI"}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>STORAGE &amp; POWER</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2 p-3">
                  <div className="text-[16px] font-semibold text-foreground tabular-nums">
                    {telemetry.diskUsedGb.toFixed(0)} / {telemetry.diskTotalGb.toFixed(0)} GB
                  </div>
                  <Progress value={telemetry.diskPercent} />
                  <div className="text-[10px] text-[var(--hud-ink-muted)] tabular-nums">
                    DISK {telemetry.diskPercent.toFixed(1)}% //{" "}
                    {telemetry.batteryPercent !== null
                      ? `BAT ${telemetry.batteryPercent}% (${telemetry.powerPlugged ? "AC" : "DC"})`
                      : "AC DESKTOP"}
                  </div>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardContent className="grid grid-cols-1 gap-2.5 p-3 text-[11px] sm:grid-cols-3">
                <div className="flex flex-col gap-1">
                  <span className="text-[9px] uppercase tracking-[0.12em] text-[var(--hud-ink-muted)]">
                    LOCAL BRAIN (OLLAMA)
                  </span>
                  <div className="flex items-center gap-2 font-semibold text-foreground tabular-nums">
                    <span>{telemetry.ollamaModel}</span>
                    <Badge variant={telemetry.ollamaOnline ? "ok" : "warn"}>
                      {telemetry.ollamaOnline ? "ONLINE" : "STANDBY"}
                    </Badge>
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-[9px] uppercase tracking-[0.12em] text-[var(--hud-ink-muted)]">
                    WEBSOCKET ENDPOINT
                  </span>
                  <span className="truncate text-foreground tabular-nums">
                    {wsUrl}
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-[9px] uppercase tracking-[0.12em] text-[var(--hud-ink-muted)]">
                    LAST TELEMETRY TICK
                  </span>
                  <span className="text-foreground tabular-nums">
                    {telemetry.timestamp}
                  </span>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Tab 2: Mode-Specific Configuration using FieldGroup / FieldSet / Field */}
          <TabsContent value="modes" className="p-5">
            <FieldGroup>
              <FieldSet>
                <FieldLegend>CORE PARAMETERS</FieldLegend>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <Field>
                    <FieldLabel htmlFor="cfg-address-as">ADDRESS AS</FieldLabel>
                    <Input
                      id="cfg-address-as"
                      value={draft.address_as}
                      onChange={(e) =>
                        setDraft({ ...draft, address_as: e.target.value })
                      }
                    />
                  </Field>

                  <Field>
                    <FieldLabel htmlFor="cfg-ollama-model">
                      OLLAMA MODEL
                    </FieldLabel>
                    <Input
                      id="cfg-ollama-model"
                      value={draft.ollama_model}
                      onChange={(e) =>
                        setDraft({ ...draft, ollama_model: e.target.value })
                      }
                    />
                  </Field>

                  <div className="flex flex-col justify-between gap-2">
                    <Field orientation="horizontal">
                      <FieldLabel htmlFor="cfg-reticle">CAD RETICLE</FieldLabel>
                      <Switch
                        id="cfg-reticle"
                        checked={draft.show_reticle}
                        onCheckedChange={(checked) =>
                          setDraft({ ...draft, show_reticle: checked })
                        }
                      />
                    </Field>
                    <Field orientation="horizontal">
                      <FieldLabel htmlFor="cfg-brackets">L-BRACKETS</FieldLabel>
                      <Switch
                        id="cfg-brackets"
                        checked={draft.show_brackets}
                        onCheckedChange={(checked) =>
                          setDraft({ ...draft, show_brackets: checked })
                        }
                      />
                    </Field>
                  </div>
                </div>
              </FieldSet>

              <FieldSet>
                <FieldLegend className="text-[#FF7A00]">
                  GAMING MODE // #FF7A00
                </FieldLegend>
                <Field orientation="horizontal">
                  <div>
                    <FieldLabel htmlFor="cfg-unload-vram">
                      UNLOAD OLLAMA VRAM ON SWITCH
                    </FieldLabel>
                    <FieldDescription>
                      Frees GPU memory immediately when entering Gaming mode.
                    </FieldDescription>
                  </div>
                  <Switch
                    id="cfg-unload-vram"
                    checked={Boolean(draft.modes.Gaming.unload_vram)}
                    onCheckedChange={(checked) =>
                      setDraft({
                        ...draft,
                        modes: {
                          ...draft.modes,
                          Gaming: {
                            ...draft.modes.Gaming,
                            unload_vram: checked,
                          },
                        },
                      })
                    }
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="cfg-game-exe">
                    TARGET GAME EXECUTABLE PATH
                  </FieldLabel>
                  <Input
                    id="cfg-game-exe"
                    value={draft.modes.Gaming.current_game || ""}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        modes: {
                          ...draft.modes,
                          Gaming: {
                            ...draft.modes.Gaming,
                            current_game: e.target.value,
                          },
                        },
                      })
                    }
                    placeholder="D:/Games/.../game.exe"
                  />
                </Field>
              </FieldSet>

              <FieldSet>
                <FieldLegend className="text-[#00FF9D]">
                  PRODUCTIVITY MODE // #00FF9D
                </FieldLegend>
                <Field>
                  <FieldLabel>AUTO-LAUNCH APPLICATION LIST</FieldLabel>
                  <div className="flex flex-wrap gap-1.5">
                    {draft.modes.Productivity.apps.map((app) => (
                      <Badge key={app} variant="muted" className="gap-1.5 py-1">
                        <span>{app}</span>
                        <button
                          type="button"
                          onClick={() => removeProductivityApp(app)}
                          className="text-[var(--hud-ink-muted)] hover:text-status-crit"
                          aria-label={`Remove ${app}`}
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </Badge>
                    ))}
                    {draft.modes.Productivity.apps.length === 0 && (
                      <FieldDescription>
                        NO APPLICATIONS CONFIGURED
                      </FieldDescription>
                    )}
                  </div>
                  <InputGroup>
                    <InputGroupInput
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
                    <InputGroupAddon align="inline-end" className="p-0">
                      <InputGroupButton
                        type="button"
                        variant="secondary"
                        onClick={addProductivityApp}
                      >
                        <Plus data-icon="inline-start" />
                        <span>ADD</span>
                      </InputGroupButton>
                    </InputGroupAddon>
                  </InputGroup>
                </Field>
              </FieldSet>

              <FieldSet>
                <FieldLegend className="text-[#B829FF]">
                  BATLA MODE // #B829FF
                </FieldLegend>
                <Field>
                  <FieldLabel htmlFor="cfg-batla-quote">
                    GATEKEEPER UNLOCK QUOTE
                  </FieldLabel>
                  <Input
                    id="cfg-batla-quote"
                    value={draft.batla_quote}
                    onChange={(e) =>
                      setDraft({ ...draft, batla_quote: e.target.value })
                    }
                  />
                </Field>
              </FieldSet>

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
            </FieldGroup>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
};
