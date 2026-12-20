export type JarvisMode = "Normal" | "Gaming" | "Productivity" | "Batla";

export type CoreGeometry = "sphere" | "reactor";

export type StackState = "locked" | "exploded";

export type ConnectionState = "connected" | "connecting" | "disconnected";

export type DeviceOrigin = "pc" | "mobile";

export type TargetDevice = "auto" | "pc" | "phone";

export interface ModeProfile {
  color: string;
  apps: string[];
  prompt_modifier: string;
  current_game?: string;
  unload_vram?: boolean;
}

export interface JarvisSettings {
  address_as: string;
  active_mode: JarvisMode;
  chat_speak_mode: "Speak" | "Silent";
  sound_effects: boolean;
  show_reticle: boolean;
  show_brackets: boolean;
  auto_listen_after_reply: boolean;
  ollama_model: string;
  batla_quote: string;
  modes: Record<JarvisMode, ModeProfile>;
}

export interface JarvisTask {
  id: number;
  title: string;
  status: "pending" | "completed";
}

export interface SystemTelemetry {
  cpuPercent: number;
  cpuFreqMhz: number;
  cpuCores: number;
  ramPercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
  gpuPercent: number | null;
  gpuName: string;
  vramUsedGb: number | null;
  vramTotalGb: number | null;
  diskPercent: number;
  diskUsedGb: number;
  diskTotalGb: number;
  batteryPercent: number | null;
  powerPlugged: boolean | null;
  ollamaOnline: boolean;
  ollamaModel: string;
  timestamp: string;
}

export type LogLevel = "SYS" | "CMD" | "JRV" | "ERR" | "MOD";

export interface LogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  message: string;
  createdAtMs?: number;
}

export interface ModePalette {
  mode: JarvisMode;
  label: string;
  code: string;
  themeTitle: string;
  shadowDeep: string;
  ambient: string;
  mid: string;
  midAlt: string;
  accent: string;
  accentRgb: string;
  accentInk: string;
  specular: string;
  delta: string;
  hairline: string;
  hairlineDim: string;
  surface: string;
  surfaceElevated: string;
}

export interface WsInboundMessage {
  type:
    | "init_state"
    | "telemetry"
    | "log"
    | "mode_changed"
    | "tasks_updated"
    | "settings_updated"
    | "speaking"
    | "speak"
    | "listening"
    | "error";
  payload?: unknown;
  activeMode?: JarvisMode;
  settings?: JarvisSettings;
  tasks?: JarvisTask[];
  telemetry?: SystemTelemetry;
  level?: LogLevel;
  message?: string;
  text?: string;
  deviceId?: string;
  timestamp?: string;
  isSpeaking?: boolean;
  audioAmplitude?: number;
  isListening?: boolean;
}
