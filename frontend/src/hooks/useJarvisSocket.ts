import { useCallback, useEffect, useRef, useState } from "react";
import { browserAppLaunchAdapter } from "@/lib/appLauncher";
import { formatTimestamp } from "@/lib/utils";
import type {
  AckStatus,
  ConnectionState,
  DeviceAction,
  DeviceOrigin,
  DeviceRole,
  JarvisMode,
  JarvisSettings,
  JarvisTask,
  LogEntry,
  LogLevel,
  RegisteredDevice,
  SystemTelemetry,
  TargetDevice,
  WsInboundMessage,
} from "@/types/jarvis";

function resolveDefaultWsUrl(): string {
  const envUrl = import.meta.env.VITE_JARVIS_WS_URL;
  if (envUrl) return envUrl;
  if (typeof window !== "undefined") {
    const proto = window.location.protocol === "https:" ? "wss" : "ws";
    const host = window.location.hostname || "localhost";
    return `${proto}://${host}:8765/ws`;
  }
  return "ws://localhost:8765/ws";
}

const DEFAULT_WS_URL = resolveDefaultWsUrl();
const DEVICE_ID_KEY = "jarvis_device_id";
const DEVICE_NAME_KEY = "jarvis_device_name";
const DEFAULT_CLIENT_ALLOW: DeviceAction[] = ["open_app", "notify"];

const DEFAULT_SETTINGS: JarvisSettings = {
  address_as: "Boss",
  active_mode: "Normal",
  chat_speak_mode: "Speak",
  sound_effects: true,
  show_reticle: true,
  show_brackets: true,
  auto_listen_after_reply: false,
  ollama_model: "qwen2.5:3b",
  batla_quote: "JA CHAT SEY KOUD JA",
  modes: {
    Normal: {
      color: "#54ACBF",
      apps: [],
      prompt_modifier: "Respond clearly, concisely, and helpfully.",
      current_game: "",
      unload_vram: true,
    },
    Gaming: {
      color: "#B4182D",
      apps: [],
      current_game: "",
      unload_vram: true,
      prompt_modifier:
        "Keep responses ultra-brief so the user can focus on gaming.",
    },
    Productivity: {
      color: "#E4E4E7",
      apps: ["code"],
      prompt_modifier:
        "Maximize precision, structure, and actionable engineering depth for productivity tasks.",
    },
    Batla: {
      color: "#C48CB3",
      apps: [],
      prompt_modifier: "Playful cursed gatekeeper mode.",
    },
  },
  devices: {},
};

const INITIAL_TASKS: JarvisTask[] = [
  { id: 1, title: "Learn Git workflow and build Jarvis core", status: "completed" },
  { id: 2, title: "Calibrate CAD telemetry HUD shaders", status: "pending" },
  { id: 3, title: "Verify Ollama VRAM flush hook", status: "pending" },
];

const INITIAL_DEVICES: RegisteredDevice[] = [];

const INITIAL_TELEMETRY: SystemTelemetry = {
  cpuPercent: 18.4,
  cpuFreqMhz: 3820,
  cpuCores: 12,
  ramPercent: 54.2,
  ramUsedGb: 8.7,
  ramTotalGb: 16.0,
  gpuPercent: 14.0,
  gpuName: "GPU",
  vramUsedGb: 1.2,
  vramTotalGb: 4.0,
  diskPercent: 61.5,
  diskUsedGb: 314.8,
  diskTotalGb: 512.0,
  batteryPercent: 94,
  powerPlugged: true,
  ollamaOnline: false,
  ollamaModel: "qwen2.5:3b",
  timestamp: formatTimestamp(),
};

export interface TelemetryHistory {
  cpu: number[];
  ram: number[];
  gpu: number[];
  disk: number[];
}

const INITIAL_HISTORY: TelemetryHistory = {
  cpu: [14, 19, 16, 22, 18, 25, 20, 17, 21, 18.4],
  ram: [51, 52, 52, 53, 53, 54, 54, 53, 54, 54.2],
  gpu: [10, 12, 15, 11, 16, 13, 18, 14, 12, 14.0],
  disk: [60, 60, 61, 61, 61, 61, 61, 61, 61, 61.5],
};

function generateUuidV4(): string {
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

function detectDeviceRole(): DeviceRole {
  if (typeof window === "undefined") return "other";
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (window.innerWidth < 1024 || /android|iphone|ipad|ipod|mobile/i.test(ua)) {
    return "mobile";
  }
  return "desktop";
}

function detectPlatformLabel(): string {
  if (typeof navigator === "undefined") return "Browser";
  const ua = navigator.userAgent || "";
  if (/android/i.test(ua)) return "Android";
  if (/iphone|ipad|ipod/i.test(ua)) return "iOS";
  if (/windows/i.test(ua)) return "Windows";
  if (/mac os x|macintosh/i.test(ua)) return "macOS";
  if (/linux/i.test(ua)) return "Linux";
  return "Browser";
}

function getOrCreateDeviceId(): string {
  if (typeof window === "undefined") return "00000000-0000-4000-8000-000000000000";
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

function getOrCreateDeviceName(role: DeviceRole): string {
  const fallback =
    role === "mobile"
      ? "Mobile Client"
      : role === "desktop"
        ? "Desktop Client"
        : "Client Node";
  if (typeof window === "undefined") return fallback;
  try {
    const existing = window.localStorage.getItem(DEVICE_NAME_KEY);
    if (existing && existing.trim()) return existing.trim();
    window.localStorage.setItem(DEVICE_NAME_KEY, fallback);
    return fallback;
  } catch {
    return fallback;
  }
}

function inferCommandAction(text: string): DeviceAction {
  const lower = text.trim().toLowerCase();
  if (
    lower.startsWith("unlock ") ||
    lower.startsWith("lock ") ||
    lower === "unlock" ||
    lower === "lock"
  ) {
    return "cross_unlock";
  }
  if (lower.startsWith("notify ") || lower.startsWith("alert ")) {
    return "notify";
  }
  if (lower.startsWith("open ") || lower.startsWith("launch ")) {
    return "open_app";
  }
  return "spoken_task";
}

function extractAppTarget(text: string, payload?: Record<string, unknown>): string {
  const fromPayload = payload && typeof payload.app === "string" ? payload.app.trim() : "";
  if (fromPayload) return fromPayload;
  const clean = text.trim();
  const lower = clean.toLowerCase();
  if (lower.startsWith("open ") || lower.startsWith("launch ")) {
    return clean.split(/\s+/, 2).length > 1
      ? clean.slice(clean.indexOf(" ") + 1).trim()
      : "";
  }
  return clean;
}

function makeLog(level: LogLevel, message: string, timestamp?: string): LogEntry {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: timestamp || formatTimestamp(),
    level,
    message,
    createdAtMs: Date.now(),
  };
}

interface UseJarvisSocketOptions {
  activeMode: JarvisMode;
  onModeSync: (mode: JarvisMode) => void;
}

export function useJarvisSocket({
  activeMode,
  onModeSync,
}: UseJarvisSocketOptions) {
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("connecting");
  const [settings, setSettings] = useState<JarvisSettings>(DEFAULT_SETTINGS);
  const [tasks, setTasks] = useState<JarvisTask[]>(INITIAL_TASKS);
  const [telemetry, setTelemetry] = useState<SystemTelemetry>(INITIAL_TELEMETRY);
  const [telemetryHistory, setTelemetryHistory] =
    useState<TelemetryHistory>(INITIAL_HISTORY);
  const telemetryRef = useRef<SystemTelemetry>(INITIAL_TELEMETRY);
  telemetryRef.current = telemetry;
  const [installedApps, setInstalledApps] = useState<
    { id: string; name: string; target: string }[]
  >([]);
  const [devices, setDevices] = useState<RegisteredDevice[]>(INITIAL_DEVICES);
  const devicesRef = useRef<RegisteredDevice[]>(INITIAL_DEVICES);
  devicesRef.current = devices;

  const [logs, setLogs] = useState<LogEntry[]>(() => [
    makeLog("SYS", "HUD INITIALIZED (LOCAL STANDBY)"),
    makeLog("SYS", `TARGET SOCKET: ${DEFAULT_WS_URL}`),
    makeLog("JRV", "Instrumentation ready, Boss."),
  ]);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [audioAmplitude, setAudioAmplitude] = useState(0);

  const [role, setRole] = useState<DeviceRole>(() => detectDeviceRole());
  const origin: DeviceOrigin = role === "mobile" ? "mobile" : "pc";
  const [localDeviceName, setLocalDeviceName] = useState<string>(() =>
    getOrCreateDeviceName(detectDeviceRole())
  );
  const [targetDevice, setTargetDevice] = useState<TargetDevice>("local");

  const deviceIdRef = useRef<string>(getOrCreateDeviceId());
  const roleRef = useRef<DeviceRole>(role);
  roleRef.current = role;
  const originRef = useRef<DeviceOrigin>(origin);
  originRef.current = origin;
  const localDeviceNameRef = useRef<string>(localDeviceName);
  localDeviceNameRef.current = localDeviceName;
  const platformRef = useRef<string>(detectPlatformLabel());
  const targetDeviceRef = useRef<TargetDevice>(targetDevice);
  targetDeviceRef.current = targetDevice;
  const localAllowRef = useRef<DeviceAction[]>([...DEFAULT_CLIENT_ALLOW]);
  const pendingCommandsRef = useRef<Map<string, { target: string; action: DeviceAction }>>(
    new Map()
  );

  useEffect(() => {
    const onResize = () => {
      const next = detectDeviceRole();
      setRole((prev) => (prev === next ? prev : next));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const heartbeatTimerRef = useRef<number | null>(null);
  const connectDelayTimerRef = useRef<number | null>(null);
  const speechTimerRef = useRef<number | null>(null);
  const lastLogRef = useRef<{ message: string; atMs: number }>({
    message: "",
    atMs: 0,
  });
  const activeModeRef = useRef<JarvisMode>(activeMode);
  activeModeRef.current = activeMode;
  const lastModeSwitchAtRef = useRef<number>(0);
  const onModeSyncRef = useRef(onModeSync);
  onModeSyncRef.current = onModeSync;

  const appendLog = useCallback(
    (level: LogLevel, message: string, timestamp?: string) => {
      const cleanMsg = message.trim();
      if (!cleanMsg) return;
      const now = Date.now();
      if (
        lastLogRef.current.message === cleanMsg &&
        now - lastLogRef.current.atMs < 1000
      ) {
        return;
      }
      lastLogRef.current = { message: cleanMsg, atMs: now };

      setLogs((prev) => {
        const tail = prev[prev.length - 1];
        if (
          tail &&
          tail.message === cleanMsg &&
          now - (tail.createdAtMs ?? 0) < 1000
        ) {
          return prev;
        }
        return [...prev.slice(-149), makeLog(level, cleanMsg, timestamp)];
      });
    },
    []
  );

  const pushTelemetrySample = useCallback((snap: SystemTelemetry) => {
    setTelemetry(snap);
    const gpuOrVram =
      snap.vramUsedGb !== null && snap.vramTotalGb
        ? (snap.vramUsedGb / snap.vramTotalGb) * 100
        : (snap.gpuPercent ?? 0);
    setTelemetryHistory((prev) => ({
      cpu: [...prev.cpu.slice(-9), snap.cpuPercent],
      ram: [...prev.ram.slice(-9), snap.ramPercent],
      gpu: [...prev.gpu.slice(-9), Number(gpuOrVram.toFixed(1))],
      disk: [...prev.disk.slice(-9), snap.diskPercent],
    }));
  }, []);

  const pulseSpeechEnvelope = useCallback((durationMs = 1500) => {
    if (speechTimerRef.current) {
      window.clearInterval(speechTimerRef.current);
    }
    setIsSpeaking(true);
    const start = performance.now();
    speechTimerRef.current = window.setInterval(() => {
      const elapsed = performance.now() - start;
      if (elapsed >= durationMs) {
        if (speechTimerRef.current) window.clearInterval(speechTimerRef.current);
        speechTimerRef.current = null;
        setIsSpeaking(false);
        setAudioAmplitude(0);
        return;
      }
      const env = Math.sin((elapsed / durationMs) * Math.PI);
      const wave = 0.35 + 0.65 * Math.abs(Math.sin(elapsed * 0.018));
      setAudioAmplitude(Number((env * wave).toFixed(3)));
    }, 45);
  }, []);

  const sendWs = useCallback((payload: Record<string, unknown>): boolean => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const getDeviceLabel = useCallback((id: string): string => {
    const match = devicesRef.current.find((d) => d.device_id === id);
    return match?.name || id;
  }, []);

  const sendRegister = useCallback(
    (ws: WebSocket, overrideName?: string) => {
      const nameToSend = (overrideName ?? localDeviceNameRef.current).trim() || "Client Node";
      ws.send(
        JSON.stringify({
          type: "register",
          device_id: deviceIdRef.current,
          name: nameToSend,
          role: roleRef.current,
          platform: platformRef.current,
          allow: localAllowRef.current,
        })
      );
    },
    []
  );

  useEffect(() => {
    let disposed = false;
    let attempt = 0;

    const closeExistingSocket = () => {
      const existing = wsRef.current;
      if (existing) {
        existing.onopen = null;
        existing.onmessage = null;
        existing.onerror = null;
        existing.onclose = null;
        if (
          existing.readyState === WebSocket.OPEN ||
          existing.readyState === WebSocket.CONNECTING
        ) {
          existing.close();
        }
        wsRef.current = null;
      }
    };

    const connect = () => {
      if (disposed) return;
      closeExistingSocket();
      setConnectionState("connecting");

      try {
        const ws = new WebSocket(DEFAULT_WS_URL);
        wsRef.current = ws;

        ws.onopen = () => {
          if (disposed || wsRef.current !== ws) {
            ws.close();
            return;
          }
          attempt = 0;
          setConnectionState("connected");
          appendLog("SYS", "WS BRIDGE CONNECTED");

          sendRegister(ws);

          if (heartbeatTimerRef.current) {
            window.clearInterval(heartbeatTimerRef.current);
          }
          heartbeatTimerRef.current = window.setInterval(() => {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: "heartbeat",
                  device_id: deviceIdRef.current,
                })
              );
            }
          }, 15000);
        };

        ws.onmessage = (event) => {
          if (disposed || wsRef.current !== ws) return;
          try {
            const msg = JSON.parse(event.data) as WsInboundMessage;
            switch (msg.type) {
              case "init_state": {
                if (msg.settings) setSettings(msg.settings);
                if (msg.tasks) setTasks(msg.tasks);
                if (Array.isArray(msg.devices)) {
                  setDevices(msg.devices);
                  const self = msg.devices.find(
                    (d) => d.device_id === deviceIdRef.current
                  );
                  if (self && Array.isArray(self.allow)) {
                    localAllowRef.current = self.allow;
                  }
                }
                if (msg.telemetry) pushTelemetrySample(msg.telemetry);
                if (msg.activeMode) {
                  activeModeRef.current = msg.activeMode;
                  onModeSyncRef.current(msg.activeMode);
                }
                break;
              }
              case "devices_updated": {
                if (Array.isArray(msg.devices)) {
                  setDevices(msg.devices);
                  const self = msg.devices.find(
                    (d) => d.device_id === deviceIdRef.current
                  );
                  if (self) {
                    if (Array.isArray(self.allow)) {
                      localAllowRef.current = self.allow;
                    }
                    if (self.name && self.name !== localDeviceNameRef.current) {
                      localDeviceNameRef.current = self.name;
                      setLocalDeviceName(self.name);
                      try {
                        window.localStorage.setItem(DEVICE_NAME_KEY, self.name);
                      } catch {
                        // Ignore storage errors
                      }
                    }
                  }
                }
                break;
              }
              case "device_ping": {
                if (
                  !msg.device_id ||
                  msg.device_id === deviceIdRef.current
                ) {
                  ws.send(
                    JSON.stringify({
                      type: "device_pong",
                      device_id: deviceIdRef.current,
                    })
                  );
                }
                break;
              }
              case "device_pong": {
                const targetLabel = msg.device_id
                  ? getDeviceLabel(msg.device_id)
                  : "device";
                if (msg.ok) {
                  const msText =
                    typeof msg.latencyMs === "number" ? ` (${msg.latencyMs}ms)` : "";
                  appendLog("SYS", `PING OK: ${targetLabel}${msText}`, msg.timestamp);
                } else {
                  appendLog(
                    "ERR",
                    msg.message || `PING FAILED: ${targetLabel} offline`,
                    msg.timestamp
                  );
                }
                break;
              }
              case "ack": {
                const cmdId = msg.id || "";
                const pending = cmdId ? pendingCommandsRef.current.get(cmdId) : undefined;
                if (cmdId) pendingCommandsRef.current.delete(cmdId);
                const status = msg.status || "error";
                const devLabel = msg.device_id
                  ? getDeviceLabel(msg.device_id)
                  : pending?.target || "peer";
                const detail = msg.detail || "No detail returned.";
                const level: LogLevel =
                  status === "ok" ? "SYS" : status === "denied" ? "MOD" : "ERR";
                appendLog(
                  level,
                  `[ACK ${status.toUpperCase()}] ${devLabel}: ${detail}`,
                  msg.timestamp
                );
                break;
              }
              case "command": {
                const cmdId = msg.id || generateUuidV4();
                const action: DeviceAction = msg.action || "notify";
                const cmdPayload = msg.payload || {};
                const cmdText =
                  typeof cmdPayload.text === "string"
                    ? cmdPayload.text
                    : typeof msg.text === "string"
                      ? msg.text
                      : "";
                const fromLabel = msg.from ? getDeviceLabel(msg.from) : "peer";

                const sendAck = (status: AckStatus, detail: string) => {
                  if (ws.readyState === WebSocket.OPEN) {
                    ws.send(
                      JSON.stringify({
                        type: "ack",
                        id: cmdId,
                        device_id: deviceIdRef.current,
                        status,
                        detail,
                      })
                    );
                  }
                };

                const selfEntry = devicesRef.current.find(
                  (d) => d.device_id === deviceIdRef.current
                );
                const allowList = selfEntry?.allow ?? localAllowRef.current;

                if (!allowList.includes(action)) {
                  const detail = `Action '${action}' disabled in local allowlist.`;
                  appendLog("MOD", `[FROM ${fromLabel}] ${detail}`, msg.timestamp);
                  sendAck("denied", detail);
                  break;
                }

                if (action === "open_app") {
                  const appName = extractAppTarget(cmdText, cmdPayload);
                  const res = browserAppLaunchAdapter.launch({
                    app: appName,
                    role: roleRef.current,
                    platform: platformRef.current,
                    allowed: true,
                  });
                  appendLog(
                    res.status === "ok" ? "SYS" : "ERR",
                    `[FROM ${fromLabel}] ${res.detail}`,
                    msg.timestamp
                  );
                  sendAck(res.status, res.detail);
                  break;
                }

                if (action === "cross_unlock") {
                  const approved =
                    typeof window !== "undefined" &&
                    window.confirm(
                      `Peer "${fromLabel}" requested OS-native auth/unlock confirmation on this device. Approve?`
                    );
                  const detail = approved
                    ? "Local approval confirmed; complete unlock with OS-native auth (no PIN/password stored)."
                    : "Cross-unlock request denied by local user.";
                  appendLog(
                    approved ? "SYS" : "MOD",
                    `[FROM ${fromLabel}] ${detail}`,
                    msg.timestamp
                  );
                  sendAck(approved ? "ok" : "denied", detail);
                  break;
                }

                // notify or spoken_task
                const spokenText = cmdText || "Ping notification received.";
                appendLog("JRV", `[FROM ${fromLabel}] ${spokenText}`, msg.timestamp);
                if (
                  originRef.current === "mobile" &&
                  typeof window !== "undefined" &&
                  "speechSynthesis" in window
                ) {
                  try {
                    window.speechSynthesis.cancel();
                    const utter = new SpeechSynthesisUtterance(spokenText);
                    utter.rate = 1.02;
                    window.speechSynthesis.speak(utter);
                  } catch {
                    // Ignore browser speech synthesis failures
                  }
                }
                pulseSpeechEnvelope(1100);
                sendAck("ok", `Delivered '${action}': ${spokenText}`);
                break;
              }
              case "telemetry": {
                if (msg.telemetry) pushTelemetrySample(msg.telemetry);
                break;
              }
              case "mode_changed": {
                if (msg.activeMode) {
                  activeModeRef.current = msg.activeMode;
                  onModeSyncRef.current(msg.activeMode);
                  appendLog(
                    "MOD",
                    msg.message || `MODE -> ${msg.activeMode.toUpperCase()}`,
                    msg.timestamp
                  );
                }
                break;
              }
              case "apps_list": {
                if (Array.isArray(msg.apps)) {
                  setInstalledApps(msg.apps);
                }
                break;
              }
              case "tasks_updated": {
                if (msg.tasks) setTasks(msg.tasks);
                if (msg.message) appendLog("SYS", msg.message, msg.timestamp);
                break;
              }
              case "settings_updated": {
                if (msg.settings) setSettings(msg.settings);
                if (msg.message) appendLog("SYS", msg.message, msg.timestamp);
                break;
              }
              case "speaking": {
                setIsSpeaking(Boolean(msg.isSpeaking));
                setAudioAmplitude(
                  typeof msg.audioAmplitude === "number"
                    ? msg.audioAmplitude
                    : msg.isSpeaking
                      ? 0.65
                      : 0
                );
                break;
              }
              case "speak": {
                if (
                  originRef.current === "mobile" &&
                  msg.text &&
                  (!msg.device_id || msg.device_id === deviceIdRef.current) &&
                  typeof window !== "undefined" &&
                  "speechSynthesis" in window
                ) {
                  try {
                    window.speechSynthesis.cancel();
                    const utter = new SpeechSynthesisUtterance(msg.text);
                    utter.rate = 1.02;
                    window.speechSynthesis.speak(utter);
                  } catch {
                    // Ignore browser speech synthesis failures
                  }
                }
                break;
              }
              case "listening": {
                setIsListening(Boolean(msg.isListening));
                break;
              }
              case "log": {
                if (msg.message) {
                  appendLog(msg.level || "JRV", msg.message, msg.timestamp);
                  if (msg.level === "JRV") {
                    pulseSpeechEnvelope(1400);
                  }
                }
                break;
              }
              case "error": {
                if (msg.message) appendLog("ERR", msg.message, msg.timestamp);
                break;
              }
            }
          } catch {
            // Ignore malformed socket frames
          }
        };

        ws.onerror = () => {
          // Handled on close
        };

        ws.onclose = () => {
          if (disposed || wsRef.current !== ws) return;
          if (heartbeatTimerRef.current) {
            window.clearInterval(heartbeatTimerRef.current);
            heartbeatTimerRef.current = null;
          }
          wsRef.current = null;
          setConnectionState("disconnected");
          setDevices((prev) => prev.map((d) => ({ ...d, online: false })));
          if (attempt === 0) {
            appendLog(
              "SYS",
              "BRIDGE STANDBY (START websocket_bridge.py FOR LIVE LINK)"
            );
          }
          attempt += 1;
          const delay = Math.min(12000, 2500 + attempt * 1500);
          reconnectTimerRef.current = window.setTimeout(connect, delay);
        };
      } catch {
        setConnectionState("disconnected");
      }
    };

    // Defer initial connection past React StrictMode synchronous double-mount
    connectDelayTimerRef.current = window.setTimeout(connect, 20);

    return () => {
      disposed = true;
      if (heartbeatTimerRef.current) {
        window.clearInterval(heartbeatTimerRef.current);
        heartbeatTimerRef.current = null;
      }
      if (connectDelayTimerRef.current) {
        window.clearTimeout(connectDelayTimerRef.current);
        connectDelayTimerRef.current = null;
      }
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (speechTimerRef.current) {
        window.clearInterval(speechTimerRef.current);
        speechTimerRef.current = null;
      }
      closeExistingSocket();
    };
  }, [appendLog, getDeviceLabel, pulseSpeechEnvelope, pushTelemetrySample, sendRegister]);

  // Subtle deterministic telemetry simulation when Python WebSocket is disconnected
  useEffect(() => {
    if (connectionState === "connected") return;
    const timer = window.setInterval(() => {
      const prev = telemetryRef.current;
      const cpuDelta = (Math.random() - 0.5) * 3.2;
      const cpuPercent = Number(
        Math.max(6, Math.min(68, prev.cpuPercent + cpuDelta)).toFixed(1)
      );
      const gpuBase = activeMode === "Gaming" ? 4.0 : 14.0;
      const gpuPercent = Number(
        Math.max(2, Math.min(82, gpuBase + (Math.random() - 0.5) * 4.5)).toFixed(1)
      );
      const vramUsedGb =
        activeMode === "Gaming" && settings.modes.Gaming.unload_vram
          ? 0.4
          : 1.2;
      const nextSnap: SystemTelemetry = {
        ...prev,
        cpuPercent,
        gpuPercent,
        vramUsedGb,
        timestamp: formatTimestamp(),
      };
      pushTelemetrySample(nextSnap);
    }, 1800);
    return () => window.clearInterval(timer);
  }, [connectionState, activeMode, settings.modes.Gaming.unload_vram, pushTelemetrySample]);

  const requestApps = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "list_apps" }));
    }
  }, []);

  const switchMode = useCallback(
    (nextMode: JarvisMode) => {
      const now = Date.now();
      if (
        nextMode === activeModeRef.current ||
        now - lastModeSwitchAtRef.current < 500
      ) {
        return;
      }
      lastModeSwitchAtRef.current = now;
      activeModeRef.current = nextMode;

      onModeSync(nextMode);
      setSettings((prev) => ({ ...prev, active_mode: nextMode }));
      if (!sendWs({ type: "set_mode", mode: nextMode })) {
        if (nextMode === "Gaming" && settings.modes.Gaming.unload_vram) {
          appendLog("MOD", "MODE -> GAMING (VRAM UNLOAD ARMED)");
        } else {
          appendLog("MOD", `MODE -> ${nextMode.toUpperCase()}`);
        }
      }
    },
    [appendLog, onModeSync, sendWs, settings.modes.Gaming.unload_vram]
  );

  const toggleMic = useCallback(() => {
    const next = !isListening;
    setIsListening(next);
    if (!sendWs({ type: "toggle_mic", enabled: next })) {
      appendLog(
        "SYS",
        next
          ? "VOICE CAPTURE ARMED (STANDBY: CONNECT PYTHON BRIDGE FOR JARVIS_EARS)"
          : "VOICE CAPTURE DISARMED"
      );
      if (next) {
        pulseSpeechEnvelope(900);
      }
    }
  }, [appendLog, isListening, pulseSpeechEnvelope, sendWs]);

  const updateSettings = useCallback(
    (nextSettings: JarvisSettings) => {
      setSettings(nextSettings);

      const selfCfg = nextSettings.devices?.[deviceIdRef.current];
      if (selfCfg) {
        if (typeof selfCfg.name === "string" && selfCfg.name.trim()) {
          const cleanName = selfCfg.name.trim();
          localDeviceNameRef.current = cleanName;
          setLocalDeviceName(cleanName);
          try {
            window.localStorage.setItem(DEVICE_NAME_KEY, cleanName);
          } catch {
            // Ignore storage errors
          }
        }
        if (Array.isArray(selfCfg.allow)) {
          localAllowRef.current = selfCfg.allow;
        }
        if (
          selfCfg.role === "desktop" ||
          selfCfg.role === "mobile" ||
          selfCfg.role === "other"
        ) {
          roleRef.current = selfCfg.role;
          setRole(selfCfg.role);
        }
      }

      if (!sendWs({ type: "update_settings", settings: nextSettings })) {
        appendLog("SYS", "SETTINGS APPLIED TO LOCAL SESSION BUFFER");
      } else if (wsRef.current && selfCfg) {
        sendRegister(wsRef.current, selfCfg.name);
      }
    },
    [appendLog, sendRegister, sendWs]
  );

  const toggleTaskStatus = useCallback(
    (taskId: number) => {
      if (!sendWs({ type: "task_action", action: "toggle", taskId })) {
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  status: t.status === "completed" ? "pending" : "completed",
                }
              : t
          )
        );
        appendLog("SYS", `TASK #${taskId} STATUS TOGGLED`);
      }
    },
    [appendLog, sendWs]
  );

  const addTask = useCallback(
    (title: string) => {
      const clean = title.trim();
      if (!clean) return;
      if (!sendWs({ type: "task_action", action: "add", title: clean })) {
        setTasks((prev) => {
          const nextId =
            prev.length > 0 ? Math.max(...prev.map((t) => t.id)) + 1 : 1;
          return [...prev, { id: nextId, title: clean, status: "pending" }];
        });
        appendLog("SYS", `TASK REGISTERED: "${clean}"`);
      }
    },
    [appendLog, sendWs]
  );

  const unloadVram = useCallback(() => {
    if (!sendWs({ type: "unload_vram" })) {
      appendLog("JRV", "Standby simulation: Ollama keep_alive set to 0. VRAM cleared.");
      pulseSpeechEnvelope(1100);
    }
  }, [appendLog, pulseSpeechEnvelope, sendWs]);

  const sendCommand = useCallback(
    (rawText: string) => {
      const text = rawText.trim();
      if (!text) return;

      const cmdId = generateUuidV4();
      const action = inferCommandAction(text);
      const selectedTarget =
        !targetDeviceRef.current || targetDeviceRef.current === "local"
          ? deviceIdRef.current
          : targetDeviceRef.current;

      const payload: Record<string, unknown> = { text };
      if (action === "open_app") {
        payload.app = extractAppTarget(text);
      }

      appendLog("CMD", text);
      pendingCommandsRef.current.set(cmdId, { target: selectedTarget, action });

      if (
        sendWs({
          type: "command",
          id: cmdId,
          from: deviceIdRef.current,
          target: selectedTarget,
          action,
          payload,
        })
      ) {
        return;
      }

      pendingCommandsRef.current.delete(cmdId);

      // Clean offline/standby command processor so UI works immediately
      const lower = text.toLowerCase();
      const addr = settings.address_as || "Boss";

      if (lower === "help") {
        appendLog(
          "JRV",
          "LOCAL COMMANDS: status | mode <normal|gaming|productivity|batla> | add task <title> | complete task <id> | unload vram"
        );
        pulseSpeechEnvelope(1000);
        return;
      }

      if (lower.startsWith("mode ")) {
        const target = lower.replace("mode ", "").trim();
        const match = (
          ["Normal", "Gaming", "Productivity", "Batla"] as JarvisMode[]
        ).find((m) => m.toLowerCase() === target);
        if (match) {
          switchMode(match);
          appendLog("JRV", `${match} mode active, ${addr}.`);
          pulseSpeechEnvelope(900);
          return;
        }
      }

      if (lower.includes("unload vram") || lower.includes("free vram")) {
        unloadVram();
        return;
      }

      if (lower.startsWith("add task ")) {
        const title = text.slice(9).trim();
        if (title) {
          addTask(title);
          appendLog("JRV", `Logged task "${title}", ${addr}.`);
          pulseSpeechEnvelope(900);
          return;
        }
      }

      if (lower.startsWith("complete task ")) {
        const idNum = parseInt(lower.replace("complete task ", "").trim(), 10);
        if (!Number.isNaN(idNum)) {
          toggleTaskStatus(idNum);
          appendLog("JRV", `Updated task #${idNum}, ${addr}.`);
          pulseSpeechEnvelope(900);
          return;
        }
      }

      if (lower.includes("status") || lower.includes("diagnostics")) {
        appendLog(
          "JRV",
          `CPU ${telemetry.cpuPercent.toFixed(0)}%, RAM ${telemetry.ramUsedGb.toFixed(1)}/${telemetry.ramTotalGb.toFixed(0)} GB, VRAM ${telemetry.vramUsedGb?.toFixed(1) ?? "N/A"}/${telemetry.vramTotalGb?.toFixed(0) ?? "N/A"} GB.`
        );
        pulseSpeechEnvelope(1300);
        return;
      }

      if (activeMode === "Batla") {
        const quote = settings.batla_quote || "JA CHAT SEY KOUD JA";
        if (!lower.includes(quote.toLowerCase()) && text.split(" ").length >= 5) {
          appendLog(
            "JRV",
            `Gatekeeper lock active, ${addr}. Include "${quote}" to unlock full reasoning.`
          );
          pulseSpeechEnvelope(1300);
          return;
        }
      }

      appendLog(
        "JRV",
        `Bridge offline (${DEFAULT_WS_URL}). Start websocket_bridge.py to route "${text}" to ${settings.ollama_model}.`
      );
      pulseSpeechEnvelope(1200);
    },
    [
      activeMode,
      addTask,
      appendLog,
      pulseSpeechEnvelope,
      sendWs,
      settings.address_as,
      settings.batla_quote,
      settings.ollama_model,
      switchMode,
      telemetry.cpuPercent,
      telemetry.ramTotalGb,
      telemetry.ramUsedGb,
      telemetry.vramTotalGb,
      telemetry.vramUsedGb,
      toggleTaskStatus,
      unloadVram,
    ]
  );

  const requestDevices = useCallback(() => {
    sendWs({ type: "list_devices" });
  }, [sendWs]);

  const pingDevice = useCallback(
    (targetDeviceId: string) => {
      if (!sendWs({ type: "device_ping", device_id: targetDeviceId })) {
        appendLog(
          "ERR",
          `Cannot ping ${getDeviceLabel(targetDeviceId)}: bridge offline.`
        );
      }
    },
    [appendLog, getDeviceLabel, sendWs]
  );

  return {
    connectionState,
    wsUrl: DEFAULT_WS_URL,
    settings,
    tasks,
    installedApps,
    devices,
    telemetry,
    telemetryHistory,
    logs,
    isSpeaking,
    isListening,
    audioAmplitude,
    origin,
    deviceId: deviceIdRef.current,
    localDeviceId: deviceIdRef.current,
    localDeviceName,
    targetDevice,
    setTargetDevice,
    switchMode,
    requestApps,
    requestDevices,
    pingDevice,
    toggleMic,
    updateSettings,
    toggleTaskStatus,
    addTask,
    unloadVram,
    sendCommand,
    appendLog,
  };
}
