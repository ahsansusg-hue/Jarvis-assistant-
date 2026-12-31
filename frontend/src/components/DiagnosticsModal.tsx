import React, { useEffect, useMemo, useState } from "react";
import {
  AppWindow,
  Cpu,
  Laptop,
  Radio,
  Search,
  Sliders,
  Smartphone,
  Volume2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type {
  DeviceAction,
  DeviceRole,
  DeviceRoutingMode,
  RegisteredDevice,
  SystemTelemetry,
} from "@/types/jarvis";

export interface InstalledAppEntry {
  id: string;
  name: string;
  target: string;
}

interface ModeConfig {
  color?: string;
  apps?: string[];
  current_game?: string;
  unload_vram?: boolean;
  prompt_modifier?: string;
}

interface DiagnosticsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  telemetry: SystemTelemetry;
  settings: Record<string, unknown>;
  wsUrl: string;
  isConnected: boolean;
  installedApps?: InstalledAppEntry[];
  onRequestApps?: () => void;
  devices?: RegisteredDevice[];
  localDeviceId?: string;
  onRequestDevices?: () => void;
  onPingDevice?: (deviceId: string) => void;
  onSaveSettings: (next: Record<string, unknown>) => void;
  onUnloadVram: () => void;
  onResetSetup?: () => void;
}

const DEFAULT_OLLAMA_MODEL = import.meta.env.VITE_JARVIS_OLLAMA_MODEL ?? "";

const MODE_NAMES = ["Normal", "Gaming", "Productivity", "Batla"] as const;
type ModeName = (typeof MODE_NAMES)[number];

const DEFAULT_MODES: Record<ModeName, ModeConfig> = {
  Normal: {
    color: "#00E5FF",
    apps: [],
    current_game: "",
    unload_vram: true,
    prompt_modifier: "Respond clearly, concisely, and helpfully.",
  },
  Gaming: {
    color: "#FF7A00",
    apps: [],
    current_game: "",
    unload_vram: true,
    prompt_modifier: "Keep responses ultra-brief so the user can focus on gaming.",
  },
  Productivity: {
    color: "#00FF9D",
    apps: ["code"],
    current_game: "",
    unload_vram: false,
    prompt_modifier:
      "Maximize precision, structure, and actionable engineering depth for productivity tasks.",
  },
  Batla: {
    color: "#B829FF",
    apps: [],
    current_game: "",
    unload_vram: false,
    prompt_modifier: "Playful cursed gatekeeper mode.",
  },
};

const PillSwitch: React.FC<{
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel?: string;
}> = ({ checked, disabled = false, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={() => !disabled && onChange(!checked)}
    style={{
      borderRadius: 9999,
      width: 48,
      height: 26,
      padding: 2,
      display: "inline-flex",
      alignItems: "center",
      justifyContent: checked ? "flex-end" : "flex-start",
      backgroundColor: checked ? "#09090b" : "#000000",
      border: checked ? "1.5px solid #ffffff" : "1.5px solid #3f3f46",
      transition: "all 150ms ease",
      flexShrink: 0,
    }}
    className={cn(disabled && "cursor-not-allowed opacity-40")}
  >
    <span
      style={{
        borderRadius: 9999,
        width: 18,
        height: 18,
        display: "block",
        backgroundColor: checked ? "#ffffff" : "transparent",
        border: checked ? "2px solid #09090b" : "2px solid #71717a",
        boxShadow: checked ? "0 0 0 1.5px #ffffff" : "none",
        transition: "all 150ms ease",
      }}
    />
  </button>
);

export const DiagnosticsModal: React.FC<DiagnosticsModalProps> = ({
  open,
  onOpenChange,
  telemetry,
  settings,
  wsUrl,
  isConnected,
  installedApps = [],
  onRequestApps,
  devices = [],
  localDeviceId = "",
  onRequestDevices,
  onPingDevice,
  onSaveSettings,
  onUnloadVram,
  onResetSetup,
}) => {
  const [tab, setTab] = useState<
    "keywords" | "personal" | "modes" | "system" | "devices"
  >("keywords");

  // Devices tab state (live registry drafts: label, role, routing, allow)
  const [deviceDrafts, setDeviceDrafts] = useState<
    Record<
      string,
      {
        name: string;
        role: DeviceRole;
        routing: DeviceRoutingMode;
        allow: DeviceAction[];
      }
    >
  >({});
  const [pingingId, setPingingId] = useState<string | null>(null);

  // Keyword Apps state
  const [keywordApps, setKeywordApps] = useState<Record<string, string[]>>({});
  const [activeKeyword, setActiveKeyword] = useState<string>("");
  const [newKeyword, setNewKeyword] = useState<string>("");
  const [search, setSearch] = useState<string>("");

  // Personal tab state
  const [addressAs, setAddressAs] = useState<string>("Boss");
  const [personaTone, setPersonaTone] = useState<string>(
    "Sharp, witty, loyal engineering companion"
  );
  const [welcomeTemplate, setWelcomeTemplate] = useState<string>(
    "Welcome back, Boss. Last session we worked on: {last_work}."
  );
  const [introEnabled, setIntroEnabled] = useState<boolean>(true);
  const [ollamaModel, setOllamaModel] = useState<string>(DEFAULT_OLLAMA_MODEL);
  const [chatSpeakMode, setChatSpeakMode] = useState<string>("Speak");
  const [ideologyEnabled, setIdeologyEnabled] = useState<boolean>(true);
  const [proactiveIdeas, setProactiveIdeas] = useState<boolean>(true);
  const [soundEffects, setSoundEffects] = useState<boolean>(true);
  const [showReticle, setShowReticle] = useState<boolean>(true);
  const [showBrackets, setShowBrackets] = useState<boolean>(true);
  const [autoListenAfterReply, setAutoListenAfterReply] =
    useState<boolean>(false);

  // Mode Settings tab state
  const [activeMode, setActiveMode] = useState<string>("Normal");
  const [editingMode, setEditingMode] = useState<ModeName>("Gaming");
  const [modesMap, setModesMap] = useState<Record<string, ModeConfig>>(
    DEFAULT_MODES
  );
  const [batlaQuote, setBatlaQuote] = useState<string>("");

  // System & Developer state
  const [devUnlocked, setDevUnlocked] = useState<boolean>(false);
  const [devUiTheme, setDevUiTheme] = useState<string>("default_sphere");
  const [devCoreStyle, setDevCoreStyle] = useState<string>("arc_reactor");
  const [devDotCount, setDevDotCount] = useState<number>(114);
  const [devPulseIntensity, setDevPulseIntensity] = useState<number>(1.35);
  const [devExplodeAmount, setDevExplodeAmount] = useState<number>(1);

  useEffect(() => {
    if (!open) return;

    const rawKw = (settings.keyword_apps as Record<string, string[]>) || {};
    const normalizedKw: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(rawKw)) {
      normalizedKw[k] = Array.isArray(v) ? v : [];
    }
    setKeywordApps(normalizedKw);
    const keys = Object.keys(normalizedKw);
    setActiveKeyword((prev) =>
      prev && normalizedKw[prev] ? prev : keys[0] || ""
    );

    const intro = (settings.intro_tweak as Record<string, unknown>) || {};
    const ideology = (settings.ideology as Record<string, unknown>) || {};

    setAddressAs(String(settings.address_as ?? "Boss"));
    setPersonaTone(
      String(
        intro.persona_tone ?? "Sharp, witty, loyal engineering companion"
      )
    );
    setWelcomeTemplate(
      String(
        intro.welcome_template ??
          "Welcome back, Boss. Last session we worked on: {last_work}."
      )
    );
    setIntroEnabled(Boolean(intro.enabled ?? true));
    setOllamaModel(
      String(settings.ollama_model ?? telemetry.ollamaModel ?? DEFAULT_OLLAMA_MODEL)
    );
    setChatSpeakMode(String(settings.chat_speak_mode ?? "Speak"));
    setIdeologyEnabled(Boolean(ideology.enabled ?? true));
    setProactiveIdeas(Boolean(ideology.proactive_ideas ?? true));
    setSoundEffects(Boolean(settings.sound_effects ?? true));
    setShowReticle(Boolean(settings.show_reticle ?? true));
    setShowBrackets(Boolean(settings.show_brackets ?? true));
    setAutoListenAfterReply(Boolean(settings.auto_listen_after_reply ?? false));

    const rawModes = (settings.modes as Record<string, ModeConfig>) || {};
    const mergedModes: Record<string, ModeConfig> = {};
    for (const name of MODE_NAMES) {
      mergedModes[name] = { ...DEFAULT_MODES[name], ...(rawModes[name] || {}) };
    }
    setModesMap(mergedModes);
    setActiveMode(String(settings.active_mode ?? "Normal"));
    setBatlaQuote(String(settings.batla_quote ?? ""));

    setDevUnlocked(Boolean(settings.developer_mode_unlocked ?? false));
    setDevUiTheme(String(settings.dev_ui_theme ?? "default_sphere"));
    setDevCoreStyle(String(settings.dev_core_style ?? "arc_reactor"));
    setDevDotCount(Number(settings.dev_dot_count ?? 114));
    setDevPulseIntensity(Number(settings.dev_pulse_intensity ?? 1.35));
    setDevExplodeAmount(Number(settings.dev_explode_amount ?? 1));

    const nextDrafts: Record<
      string,
      {
        name: string;
        role: DeviceRole;
        routing: DeviceRoutingMode;
        allow: DeviceAction[];
      }
    > = {};
    for (const liveDev of devices) {
      const routing: DeviceRoutingMode =
        liveDev.routing === "TARGETED" ? "TARGETED" : "LOCAL";
      const allow: DeviceAction[] = Array.isArray(liveDev.allow)
        ? liveDev.allow
        : ["open_app", "notify"];
      nextDrafts[liveDev.device_id] = {
        name: liveDev.name || liveDev.device_id,
        role: liveDev.role || "other",
        routing,
        allow,
      };
    }
    setDeviceDrafts(nextDrafts);

    onRequestApps?.();
    onRequestDevices?.();
  }, [open, settings, telemetry.ollamaModel, onRequestApps, onRequestDevices]);

  // Merge newly registered live peers while the modal stays open without overwriting edits
  useEffect(() => {
    if (!open || devices.length === 0) return;
    setDeviceDrafts((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const liveDev of devices) {
        if (!next[liveDev.device_id]) {
          next[liveDev.device_id] = {
            name: liveDev.name || liveDev.device_id,
            role: liveDev.role || "other",
            routing: liveDev.routing === "TARGETED" ? "TARGETED" : "LOCAL",
            allow: Array.isArray(liveDev.allow)
              ? liveDev.allow
              : ["open_app", "notify"],
          };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [open, devices]);

  const filteredApps = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return installedApps;
    return installedApps.filter(
      (app) =>
        app.name.toLowerCase().includes(q) ||
        app.target.toLowerCase().includes(q)
    );
  }, [installedApps, search]);

  if (!open) return null;

  const selectedTargets = activeKeyword ? keywordApps[activeKeyword] || [] : [];
  const currentModeCfg = modesMap[editingMode] || DEFAULT_MODES[editingMode];

  const updateModeField = <K extends keyof ModeConfig>(
    field: K,
    value: ModeConfig[K]
  ) => {
    setModesMap((prev) => ({
      ...prev,
      [editingMode]: {
        ...(prev[editingMode] || DEFAULT_MODES[editingMode]),
        [field]: value,
      },
    }));
  };

  const handleAddKeyword = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newKeyword.trim().toLowerCase();
    if (!clean) return;
    setKeywordApps((prev) => ({
      ...prev,
      [clean]: prev[clean] ?? [],
    }));
    setActiveKeyword(clean);
    setNewKeyword("");
  };

  const handleToggleApp = (target: string, checked: boolean) => {
    if (!activeKeyword) return;
    setKeywordApps((prev) => {
      const current = new Set(prev[activeKeyword] || []);
      if (checked) current.add(target);
      else current.delete(target);
      return { ...prev, [activeKeyword]: Array.from(current) };
    });
  };

  const getBaseDraft = (deviceId: string) => {
    const liveDev = devices.find((d) => d.device_id === deviceId);
    return (
      deviceDrafts[deviceId] ?? {
        name: liveDev?.name || deviceId,
        role: liveDev?.role || "other",
        routing: (liveDev?.routing === "TARGETED"
          ? "TARGETED"
          : "LOCAL") as DeviceRoutingMode,
        allow: Array.isArray(liveDev?.allow)
          ? liveDev.allow
          : (["open_app", "notify"] as DeviceAction[]),
      }
    );
  };

  const handleDeviceNameChange = (deviceId: string, name: string) => {
    setDeviceDrafts((prev) => ({
      ...prev,
      [deviceId]: { ...getBaseDraft(deviceId), name },
    }));
  };

  const handleDeviceRoleChange = (deviceId: string, role: DeviceRole) => {
    setDeviceDrafts((prev) => ({
      ...prev,
      [deviceId]: { ...getBaseDraft(deviceId), role },
    }));
  };

  const handleDeviceRoutingChange = (
    deviceId: string,
    routing: DeviceRoutingMode
  ) => {
    setDeviceDrafts((prev) => ({
      ...prev,
      [deviceId]: { ...getBaseDraft(deviceId), routing },
    }));
  };

  const handleDeviceAllowChange = (
    deviceId: string,
    action: DeviceAction,
    checked: boolean
  ) => {
    setDeviceDrafts((prev) => {
      const base = getBaseDraft(deviceId);
      const nextSet = new Set<DeviceAction>(base.allow);
      if (checked) nextSet.add(action);
      else nextSet.delete(action);
      return {
        ...prev,
        [deviceId]: { ...base, allow: Array.from(nextSet) },
      };
    });
  };

  const handlePingDevice = (deviceId: string) => {
    setPingingId(deviceId);
    onPingDevice?.(deviceId);
    window.setTimeout(() => {
      setPingingId((cur) => (cur === deviceId ? null : cur));
    }, 1200);
  };

  const handleSave = () => {
    const prevIntro = (settings.intro_tweak as Record<string, unknown>) || {};
    const prevIdeology = (settings.ideology as Record<string, unknown>) || {};
    const nextDevices: Record<string, Record<string, unknown>> = {};
    for (const liveDev of devices) {
      const draft = deviceDrafts[liveDev.device_id] ?? {
        name: liveDev.name,
        role: liveDev.role,
        routing: liveDev.routing,
        allow: liveDev.allow,
      };
      nextDevices[liveDev.device_id] = {
        device_id: liveDev.device_id,
        name: draft.name.trim() || liveDev.name,
        role: draft.role,
        routing: draft.routing,
        allow: Array.from(new Set(draft.allow)),
      };
    }

    onSaveSettings({
      ...settings,
      address_as: addressAs.trim() || "Boss",
      active_mode: activeMode,
      chat_speak_mode: chatSpeakMode,
      sound_effects: soundEffects,
      show_reticle: showReticle,
      show_brackets: showBrackets,
      auto_listen_after_reply: autoListenAfterReply,
      ollama_model: ollamaModel.trim() || DEFAULT_OLLAMA_MODEL,
      developer_mode_unlocked: devUnlocked,
      dev_ui_theme: devUiTheme.trim() || "default_sphere",
      dev_core_style: devCoreStyle.trim() || "arc_reactor",
      dev_dot_count: Number.isFinite(devDotCount) ? devDotCount : 114,
      dev_pulse_intensity: Number.isFinite(devPulseIntensity)
        ? devPulseIntensity
        : 1.35,
      dev_explode_amount: Number.isFinite(devExplodeAmount)
        ? devExplodeAmount
        : 1,
      batla_quote: batlaQuote,
      intro_tweak: {
        ...prevIntro,
        enabled: introEnabled,
        persona_tone: personaTone,
        welcome_template: welcomeTemplate,
      },
      ideology: {
        ...prevIdeology,
        enabled: ideologyEnabled,
        proactive_ideas: proactiveIdeas,
      },
      modes: modesMap,
      keyword_apps: keywordApps,
      devices: nextDevices,
    });
    onOpenChange(false);
  };

  return (
    <div className="hud-overlay-fade fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="hud-modal-pop flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#09090B] text-zinc-50">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-base font-semibold tracking-tight text-white">
                Settings
              </h2>
              <span
                className={cn(
                  "seedance-status-pill",
                  !isConnected && "seedance-status-pill-offline"
                )}
              >
                {isConnected ? "AVAILABLE" : "OFFLINE"}
              </span>
            </div>
            <p className="mt-1 font-mono text-xs text-zinc-400">{wsUrl}</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="rounded-full text-zinc-300 hover:bg-zinc-900 hover:text-white"
            onClick={() => onOpenChange(false)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-zinc-800 bg-zinc-900/50 px-5 py-2.5">
          {[
            { id: "keywords", label: "Keyword Apps", icon: AppWindow },
            { id: "personal", label: "Personal", icon: Volume2 },
            { id: "modes", label: "Mode Settings", icon: Sliders },
            { id: "system", label: "System & Dev", icon: Cpu },
            { id: "devices", label: "Devices", icon: Smartphone },
          ].map(({ id, label, icon: Icon }) => {
            const isActive = tab === id;
            return (
              <button
                key={id}
                type="button"
                data-active={isActive}
                onClick={() => setTab(id as typeof tab)}
                className={cn(
                  "seedance-pill inline-flex items-center gap-2 px-3.5 py-1.5 text-sm font-medium",
                  isActive && "border-white bg-white text-zinc-950"
                )}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {tab === "keywords" && (
            <div className="grid gap-5 md:grid-cols-[210px_minmax(0,1fr)]">
              <div className="flex flex-col gap-3">
                <form onSubmit={handleAddKeyword} className="flex gap-2">
                  <Input
                    value={newKeyword}
                    onChange={(e) => setNewKeyword(e.target.value)}
                    placeholder="e.g. coding"
                    className="h-9 rounded-xl border-zinc-800 bg-zinc-900 text-sm text-white placeholder:text-zinc-500"
                  />
                  <Button
                    type="submit"
                    data-active="true"
                    className="seedance-pill h-9 border-white bg-white px-4 text-zinc-950 hover:bg-zinc-200"
                  >
                    Add
                  </Button>
                </form>

                <div className="flex flex-col gap-1.5">
                  {Object.keys(keywordApps).length === 0 ? (
                    <p className="rounded-xl border border-dashed border-zinc-800 p-3 text-xs text-zinc-400">
                      Add a keyword to assign apps.
                    </p>
                  ) : (
                    Object.keys(keywordApps).map((kw) => (
                      <button
                        key={kw}
                        type="button"
                        onClick={() => setActiveKeyword(kw)}
                        className={cn(
                          "flex items-center justify-between rounded-xl border px-3 py-2 text-left text-sm transition-colors",
                          activeKeyword === kw
                            ? "border-white bg-zinc-900 text-white"
                            : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                        )}
                      >
                        <span className="truncate font-medium">{kw}</span>
                        <span className="ml-2 font-mono text-xs text-zinc-400 tabular-nums">
                          {(keywordApps[kw] || []).length}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>

              <div className="flex min-w-0 flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium text-white">
                    {activeKeyword
                      ? `Apps for "${activeKeyword}"`
                      : "Select a keyword"}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="seedance-pill h-8 shrink-0 px-3 text-xs text-zinc-200"
                    onClick={() => onRequestApps?.()}
                  >
                    Rescan
                  </Button>
                </div>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search installed apps..."
                    className="h-9 rounded-xl border-zinc-800 bg-zinc-950 pl-9 text-sm text-white placeholder:text-zinc-500"
                  />
                </div>

                <div className="max-h-72 divide-y divide-zinc-800/80 overflow-x-hidden overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950">
                  {filteredApps.length === 0 ? (
                    <div className="p-4 text-center text-sm text-zinc-400">
                      No apps found. Click Rescan if bridge is running.
                    </div>
                  ) : (
                    filteredApps.map((app) => {
                      const checked = selectedTargets.includes(app.target);
                      return (
                        <div
                          key={app.target}
                          title={app.target}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-zinc-900/70"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900 text-zinc-200">
                              <AppWindow className="h-4 w-4" />
                            </span>
                            <span className="truncate text-sm font-medium text-white">
                              {app.name}
                            </span>
                          </div>
                          <PillSwitch
                            checked={checked}
                            disabled={!activeKeyword}
                            ariaLabel={`Toggle ${app.name}`}
                            onChange={(val) => handleToggleApp(app.target, val)}
                          />
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === "personal" && (
            <div className="space-y-4 text-sm">
              <div className="grid gap-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 md:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs text-zinc-400">
                    How may I address you?
                  </label>
                  <Input
                    value={addressAs}
                    onChange={(e) => setAddressAs(e.target.value)}
                    className="h-9 rounded-xl border-zinc-800 bg-zinc-950 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs text-zinc-400">
                    Local Model Tag
                  </label>
                  <Input
                    value={ollamaModel}
                    onChange={(e) => setOllamaModel(e.target.value)}
                    className="h-9 rounded-xl border-zinc-800 bg-zinc-950 text-white"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="mb-1.5 block text-xs text-zinc-400">
                    How should I talk and act with you?
                  </label>
                  <Input
                    value={personaTone}
                    onChange={(e) => setPersonaTone(e.target.value)}
                    className="h-9 rounded-xl border-zinc-800 bg-zinc-950 text-white"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="mb-1.5 block text-xs text-zinc-400">
                    Welcome Template
                  </label>
                  <Input
                    value={welcomeTemplate}
                    onChange={(e) => setWelcomeTemplate(e.target.value)}
                    className="h-9 rounded-xl border-zinc-800 bg-zinc-950 text-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
                <div>
                  <div className="font-medium text-white">Voice Output</div>
                  <div className="text-xs text-zinc-400">
                    Speak or mute replies.
                  </div>
                </div>
                <div className="flex gap-1.5">
                  {["Speak", "Silent"].map((m) => {
                    const isActive = chatSpeakMode === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        data-active={isActive}
                        onClick={() => setChatSpeakMode(m)}
                        className={cn(
                          "seedance-pill px-3.5 py-1.5 text-xs font-medium",
                          isActive && "border-white bg-white text-zinc-950"
                        )}
                      >
                        {m}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-900/40">
                {[
                  {
                    label: "Remember & greet with last session context",
                    checked: introEnabled,
                    onChange: setIntroEnabled,
                  },
                  {
                    label: "Enable ideology & proactive next-step ideas",
                    checked: ideologyEnabled && proactiveIdeas,
                    onChange: (v: boolean) => {
                      setIdeologyEnabled(v);
                      setProactiveIdeas(v);
                    },
                  },
                  {
                    label: "Sound cues on mode & action events",
                    checked: soundEffects,
                    onChange: setSoundEffects,
                  },
                  {
                    label: "Outer HUD reticle ring",
                    checked: showReticle,
                    onChange: setShowReticle,
                  },
                  {
                    label: "Corner frame brackets",
                    checked: showBrackets,
                    onChange: setShowBrackets,
                  },
                  {
                    label: "Listen again automatically after speaking",
                    checked: autoListenAfterReply,
                    onChange: setAutoListenAfterReply,
                  },
                ].map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between gap-3 px-4 py-3"
                  >
                    <span className="text-white">{row.label}</span>
                    <PillSwitch
                      checked={row.checked}
                      ariaLabel={row.label}
                      onChange={row.onChange}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "modes" && (
            <div className="space-y-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
                <div className="flex flex-wrap gap-1.5">
                  {MODE_NAMES.map((mode) => {
                    const isActive = editingMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        data-active={isActive}
                        onClick={() => setEditingMode(mode)}
                        className={cn(
                          "seedance-pill px-3.5 py-1.5 text-xs font-medium",
                          isActive && "border-white bg-white text-zinc-950"
                        )}
                      >
                        {mode}
                      </button>
                    );
                  })}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="seedance-pill h-8 px-3.5 text-xs text-white"
                  onClick={() => setActiveMode(editingMode)}
                >
                  {activeMode === editingMode ? "Active Mode" : "Set Active"}
                </Button>
              </div>

              <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs text-zinc-400">
                      Game Executable (.exe) for {editingMode}
                    </label>
                    <Input
                      value={currentModeCfg.current_game ?? ""}
                      onChange={(e) =>
                        updateModeField("current_game", e.target.value)
                      }
                      placeholder="D:/Games/.../game.exe"
                      className="h-9 rounded-xl border-zinc-800 bg-zinc-950 text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs text-zinc-400">
                      Mode Accent Color (Hex)
                    </label>
                    <Input
                      value={currentModeCfg.color ?? "#00E5FF"}
                      onChange={(e) => updateModeField("color", e.target.value)}
                      className="h-9 rounded-xl border-zinc-800 bg-zinc-950 text-white"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3.5 py-2.5">
                  <span className="text-white">
                    Free GPU VRAM when entering {editingMode} Mode
                  </span>
                  <PillSwitch
                    checked={Boolean(currentModeCfg.unload_vram)}
                    ariaLabel={`Free GPU VRAM when entering ${editingMode} Mode`}
                    onChange={(v) => updateModeField("unload_vram", v)}
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs text-zinc-400">
                    Apps to Launch in This Mode (comma-separated)
                  </label>
                  <Input
                    value={(currentModeCfg.apps || []).join(", ")}
                    onChange={(e) =>
                      updateModeField(
                        "apps",
                        e.target.value
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean)
                      )
                    }
                    placeholder="code, steam"
                    className="h-9 rounded-xl border-zinc-800 bg-zinc-950 text-white"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs text-zinc-400">
                    Prompt Modifier
                  </label>
                  <Input
                    value={currentModeCfg.prompt_modifier ?? ""}
                    onChange={(e) =>
                      updateModeField("prompt_modifier", e.target.value)
                    }
                    className="h-9 rounded-xl border-zinc-800 bg-zinc-950 text-white"
                  />
                </div>

                {editingMode === "Batla" && (
                  <div>
                    <label className="mb-1.5 block text-xs text-zinc-400">
                      Batla Quote
                    </label>
                    <Input
                      value={batlaQuote}
                      onChange={(e) => setBatlaQuote(e.target.value)}
                      className="h-9 rounded-xl border-zinc-800 bg-zinc-950 text-white"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "system" && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 tabular-nums">
                <div>
                  <div className="text-xs text-zinc-400">CPU</div>
                  <div className="text-base font-semibold text-white">
                    {telemetry.cpuPercent.toFixed(0)}%
                  </div>
                </div>
                <div>
                  <div className="text-xs text-zinc-400">RAM</div>
                  <div className="text-base font-semibold text-white">
                    {telemetry.ramUsedGb.toFixed(1)} /{" "}
                    {telemetry.ramTotalGb.toFixed(0)} GB
                  </div>
                </div>
                <div>
                  <div className="text-xs text-zinc-400">GPU</div>
                  <div className="text-base font-semibold text-white">
                    {telemetry.gpuName}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-zinc-400">Model</div>
                  <div className="text-base font-semibold text-white">
                    {telemetry.ollamaModel}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-zinc-800 p-4">
                <div>
                  <div className="font-medium text-white">Unload VRAM</div>
                  <div className="text-xs text-zinc-400">
                    Free local Ollama model memory before heavy tasks.
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="seedance-pill px-4 text-white"
                  onClick={onUnloadVram}
                >
                  Unload
                </Button>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-zinc-800 p-4">
                <div>
                  <div className="font-medium text-white">
                    First-Run Onboarding
                  </div>
                  <div className="text-xs text-zinc-400">
                    Clear local setup and reopen the setup screen.
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="px-4 text-white"
                  onClick={() => {
                    onResetSetup?.();
                    onOpenChange(false);
                  }}
                >
                  Re-run Setup
                </Button>
              </div>

              <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-medium text-white">
                    Developer Mode Unlocked
                  </span>
                  <PillSwitch
                    checked={devUnlocked}
                    ariaLabel="Developer Mode Unlocked"
                    onChange={setDevUnlocked}
                  />
                </div>

                <div className="grid gap-3 md:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs text-zinc-400">
                      Dev UI Theme
                    </label>
                    <Input
                      value={devUiTheme}
                      onChange={(e) => setDevUiTheme(e.target.value)}
                      className="h-9 rounded-xl border-zinc-800 bg-zinc-950 text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs text-zinc-400">
                      Dev Core Style
                    </label>
                    <Input
                      value={devCoreStyle}
                      onChange={(e) => setDevCoreStyle(e.target.value)}
                      className="h-9 rounded-xl border-zinc-800 bg-zinc-950 text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs text-zinc-400">
                      Dot Count
                    </label>
                    <Input
                      type="number"
                      value={devDotCount}
                      onChange={(e) => setDevDotCount(Number(e.target.value))}
                      className="h-9 rounded-xl border-zinc-800 bg-zinc-950 text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs text-zinc-400">
                      Pulse Intensity
                    </label>
                    <Input
                      type="number"
                      step="0.05"
                      value={devPulseIntensity}
                      onChange={(e) =>
                        setDevPulseIntensity(Number(e.target.value))
                      }
                      className="h-9 rounded-xl border-zinc-800 bg-zinc-950 text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs text-zinc-400">
                      Explode Amount
                    </label>
                    <Input
                      type="number"
                      step="0.05"
                      value={devExplodeAmount}
                      onChange={(e) =>
                        setDevExplodeAmount(Number(e.target.value))
                      }
                      className="h-9 rounded-xl border-zinc-800 bg-zinc-950 text-white"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
          {tab === "devices" && (
            <div className="space-y-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/40 px-4 py-3">
                <div>
                  <div className="font-medium text-white">
                    Live Peer Registry
                  </div>
                  <div className="text-xs text-zinc-400">
                    Commands execute locally by default. Explicitly targeted
                    commands forward only when the peer is set to TARGETED and
                    allows the action.
                  </div>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="seedance-pill h-8 shrink-0 px-3.5 text-xs text-zinc-200"
                  onClick={() => onRequestDevices?.()}
                >
                  Refresh
                </Button>
              </div>

              {devices.length === 0 ? (
                <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/30 p-6 text-center text-xs text-zinc-400">
                  No peers currently registered. Connect the bridge or open a
                  client to register dynamically.
                </div>
              ) : (
                <div className="space-y-3">
                  {devices.map((dev) => {
                    const isOnline = isConnected && dev.online;
                    const isThisClient =
                      Boolean(localDeviceId) && dev.device_id === localDeviceId;
                    const draft = deviceDrafts[dev.device_id] ?? {
                      name: dev.name,
                      role: dev.role || "other",
                      routing: dev.routing || "LOCAL",
                      allow: Array.isArray(dev.allow)
                        ? dev.allow
                        : ["open_app", "notify"],
                    };
                    const DevIcon =
                      draft.role === "mobile" ? Smartphone : Laptop;

                    return (
                      <div
                        key={dev.device_id}
                        className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="flex min-w-0 flex-1 items-start gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-zinc-800 bg-zinc-950 text-zinc-200">
                              <DevIcon className="h-4 w-4" />
                            </span>
                            <div className="min-w-0 flex-1 space-y-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <Input
                                  value={draft.name}
                                  aria-label={`Label for ${dev.device_id}`}
                                  onChange={(e) =>
                                    handleDeviceNameChange(
                                      dev.device_id,
                                      e.target.value
                                    )
                                  }
                                  className="h-8 max-w-[220px] rounded-xl border-zinc-800 bg-zinc-950 text-sm font-medium text-white"
                                />
                                {isThisClient && (
                                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-400">
                                    (THIS)
                                  </span>
                                )}
                                {dev.is_host && (
                                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-400">
                                    (HOST)
                                  </span>
                                )}
                                <span
                                  className={cn(
                                    "seedance-status-pill",
                                    !isOnline && "seedance-status-pill-offline"
                                  )}
                                >
                                  {isOnline ? "AVAILABLE" : "OFFLINE"}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                {(["desktop", "mobile", "other"] as DeviceRole[]).map(
                                  (roleOpt) => {
                                    const activeRole = draft.role === roleOpt;
                                    return (
                                      <button
                                        key={roleOpt}
                                        type="button"
                                        data-active={activeRole}
                                        onClick={() =>
                                          handleDeviceRoleChange(
                                            dev.device_id,
                                            roleOpt
                                          )
                                        }
                                        className={cn(
                                          "seedance-pill px-2 py-0.5 font-mono text-[10px] uppercase",
                                          activeRole &&
                                            "border-white bg-white text-zinc-950"
                                        )}
                                      >
                                        {roleOpt}
                                      </button>
                                    );
                                  }
                                )}
                              </div>

                              <div className="break-all font-mono text-xs text-zinc-400">
                                {dev.device_id} · {dev.platform || "Unknown"} ·{" "}
                                {dev.lan_address || "unassigned"}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <div className="flex gap-1">
                              {(["LOCAL", "TARGETED"] as DeviceRoutingMode[]).map(
                                (modeOpt) => {
                                  const isActive = draft.routing === modeOpt;
                                  return (
                                    <button
                                      key={modeOpt}
                                      type="button"
                                      data-active={isActive}
                                      onClick={() =>
                                        handleDeviceRoutingChange(
                                          dev.device_id,
                                          modeOpt
                                        )
                                      }
                                      className={cn(
                                        "seedance-pill px-2.5 py-1 font-mono text-[11px] font-medium",
                                        isActive &&
                                          "border-white bg-white text-zinc-950"
                                      )}
                                    >
                                      {modeOpt}
                                    </button>
                                  );
                                }
                              )}
                            </div>
                            <button
                              type="button"
                              disabled={!isConnected}
                              onClick={() => handlePingDevice(dev.device_id)}
                              className="seedance-pill inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              <Radio className="h-3.5 w-3.5" />
                              {pingingId === dev.device_id
                                ? "Pinging..."
                                : "Test Ping"}
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-2.5 font-mono text-xs text-zinc-400">
                          <span>
                            Last heartbeat:{" "}
                            <span className="text-zinc-200 tabular-nums">
                              {dev.last_heartbeat || "—"}
                            </span>
                          </span>
                          <span>
                            Ping latency:{" "}
                            <span className="text-zinc-200 tabular-nums">
                              {typeof dev.last_ping_ms === "number"
                                ? `${dev.last_ping_ms}ms`
                                : "—"}
                            </span>
                          </span>
                        </div>

                        <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950">
                          {[
                            {
                              key: "open_app" as const,
                              label: "Allow opening apps",
                              desc: "Permit targeted app launches on this peer.",
                            },
                            {
                              key: "notify" as const,
                              label: "Allow notifications",
                              desc: "Permit delivered alerts and short prompts.",
                            },
                            {
                              key: "spoken_task" as const,
                              label: "Allow running spoken tasks",
                              desc: "Permit spoken queries and task updates.",
                            },
                            {
                              key: "cross_unlock" as const,
                              label: "Allow OS-native cross-unlock",
                              desc: "Triggers OS-native auth or explicit local approval only. No raw PINs or passwords are stored.",
                            },
                          ].map((perm) => (
                            <div
                              key={perm.key}
                              className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                            >
                              <div>
                                <div className="text-sm text-white">
                                  {perm.label}
                                </div>
                                <div className="text-xs text-zinc-500">
                                  {perm.desc}
                                </div>
                              </div>
                              <PillSwitch
                                checked={draft.allow.includes(perm.key)}
                                ariaLabel={`${draft.name}: ${perm.label}`}
                                onChange={(val) =>
                                  handleDeviceAllowChange(
                                    dev.device_id,
                                    perm.key,
                                    val
                                  )
                                }
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-5 py-3">
          <Button
            type="button"
            variant="ghost"
            className="seedance-pill px-4 text-zinc-300"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            data-active="true"
            className="seedance-pill border-white bg-white px-5 text-zinc-950 hover:bg-zinc-200"
            onClick={handleSave}
          >
            Save Settings
          </Button>
        </div>
      </div>
    </div>
  );
};