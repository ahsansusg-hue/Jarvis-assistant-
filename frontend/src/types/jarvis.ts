export type JarvisMode = "Normal" | "Gaming" | "Productivity" | "Batla";

export type CoreGeometry = "sphere" | "reactor";

export type StackState = "locked" | "exploded";

export type ConnectionState = "connected" | "connecting" | "disconnected";

export type DeviceRole = "desktop" | "mobile" | "other";

export type DeviceOrigin = "pc" | "mobile";

export type TargetDevice = string;

export type DeviceRoutingMode = "LOCAL" | "TARGETED";

export type DeviceAction =
  | "open_app"
  | "notify"
  | "spoken_task"
  | "cross_unlock"
  | "device_lock"
  | "device_unlock";

export type AckStatus = "ok" | "denied" | "error";

export interface RegisteredDevice {
  device_id: string;
  name: string;
  role: DeviceRole;
  platform: string;
  lan_address: string;
  routing: DeviceRoutingMode;
  allow: DeviceAction[];
  online: boolean;
  is_host?: boolean;
  last_heartbeat: string;
  last_ping_ms?: number | null;
  mode?: JarvisMode | string;
  battery?: number | null;
  charging?: boolean | null;
  cpu?: number | null;
  ram?: number | null;
  active_window?: string;
  status?: string;
  locked?: boolean | null;
}

export interface CommandEnvelope {
  type: "command";
  id: string;
  from: string;
  target: string;
  action: DeviceAction;
  payload: Record<string, unknown>;
}

export interface AckEnvelope {
  type: "ack";
  id: string;
  device_id: string;
  status: AckStatus;
  detail: string;
  timestamp?: string;
}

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
  llm_provider?: string;
  llm_adapter?: string;
  llm_base_url?: string;
  llm_model?: string;
  llm_key_present?: boolean;
  host_device_id?: string;
  modes: Record<JarvisMode, ModeProfile>;
  devices?: Record<string, Partial<RegisteredDevice>>;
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
  actionUrl?: string;
  actionLabel?: string;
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
    | "devices_updated"
    | "device_ping"
    | "device_pong"
    | "command"
    | "device_lock"
    | "device_unlock"
    | "ack"
    | "apps_list"
    | "error";
  id?: string;
  from?: string;
  target?: string;
  device_id?: string;
  status?: AckStatus;
  detail?: string;
  payload?: Record<string, unknown>;
  activeMode?: JarvisMode;
  settings?: JarvisSettings;
  tasks?: JarvisTask[];
  devices?: RegisteredDevice[];
  apps?: { id: string; name: string; target: string }[];
  telemetry?: SystemTelemetry;
  level?: LogLevel;
  message?: string;
  text?: string;
  action?: DeviceAction;
  ok?: boolean;
  latencyMs?: number;
  timestamp?: string;
  isSpeaking?: boolean;
  audioAmplitude?: number;
  isListening?: boolean;
}
