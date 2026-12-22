import { useCallback, useEffect, useRef, useState } from "react";
import { formatTimestamp } from "@/lib/utils";
import type {
  ConnectionState,
  DeviceOrigin,
  JarvisMode,
  JarvisSettings,
  JarvisTask,
  LogEntry,
  LogLevel,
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
      current_game: "D:/Games/Blasphemous/Blasphemous 2/Blasphemous 2.exe",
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
};

const INITIAL_TASKS: JarvisTask[] = [
  { id: 1, title: "Learn Git workflow and build Jarvis core", status: "completed" },
  { id: 2, title: "Calibrate CAD telemetry HUD shaders", status: "pending" },
  { id: 3, title: "Verify Ollama VRAM flush hook", status: "pending" },
];

const INITIAL_TELEMETRY: SystemTelemetry = {
  cpuPercent: 18.4,
  cpuFreqMhz: 3820,
  cpuCores: 12,
  ramPercent: 54.2,
  ramUsedGb: 8.7,
  ramTotalGb: 16.0,
  gpuPercent: 14.0,
  gpuName: "NVIDIA T1200 Laptop GPU",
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

function getOrCreateDeviceId(): string {
  if (typeof window === "undefined") return "dev-ssr";
  const key = "jarvis_device_id";
  const existing = window.sessionStorage.getItem(key);
  if (existing) return existing;
  const created = `dev-${Math.random().toString(36).slice(2, 10)}`;
  window.sessionStorage.setItem(key, created);
  return created;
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
  const [logs, setLogs] = useState<LogEntry[]>(() => [
    makeLog("SYS", "HUD INITIALIZED (LOCAL STANDBY)"),
    makeLog("SYS", `TARGET SOCKET: ${DEFAULT_WS_URL}`),
    makeLog("JRV", "Instrumentation ready, Boss."),
  ]);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [audioAmplitude, setAudioAmplitude] = useState(0);
  const [origin, setOrigin] = useState<DeviceOrigin>(() =>
    typeof window !== "undefined" && window.innerWidth < 1024 ? "mobile" : "pc"
  );
  const [targetDevice, setTargetDevice] = useState<TargetDevice>("auto");
  const deviceIdRef = useRef<string>(getOrCreateDeviceId());
  const originRef = useRef<DeviceOrigin>(origin);
  originRef.current = origin;
  const targetDeviceRef = useRef<TargetDevice>(targetDevice);
  targetDeviceRef.current = targetDevice;

  useEffect(() => {
    const onResize = () => {
      const next: DeviceOrigin = window.innerWidth < 1024 ? "mobile" : "pc";
      setOrigin((prev) => (prev === next ? prev : next));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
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
        };

        ws.onmessage = (event) => {
          if (disposed || wsRef.current !== ws) return;
          try {
            const msg = JSON.parse(event.data) as
              | WsInboundMessage
              | (Omit<WsInboundMessage, "type"> & {
                  type: "apps_list";
                  apps?: { id: string; name: string; target: string }[];
                });
            switch (msg.type) {
              case "init_state": {
                if (msg.settings) setSettings(msg.settings);
                if (msg.tasks) setTasks(msg.tasks);
                if (msg.telemetry) pushTelemetrySample(msg.telemetry);
                if (msg.activeMode) {
                  activeModeRef.current = msg.activeMode;
                  onModeSyncRef.current(msg.activeMode);
                }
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
                  (!msg.deviceId || msg.deviceId === deviceIdRef.current) &&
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
          wsRef.current = null;
          setConnectionState("disconnected");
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
  }, [appendLog, pulseSpeechEnvelope, pushTelemetrySample]);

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
      if (!sendWs({ type: "update_settings", settings: nextSettings })) {
        appendLog("SYS", "SETTINGS APPLIED TO LOCAL SESSION BUFFER");
      }
    },
    [appendLog, sendWs]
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

      appendLog("CMD", text);
      if (
        sendWs({
          type: "command",
          text,
          origin: originRef.current,
          deviceId: deviceIdRef.current,
          target: targetDeviceRef.current,
        })
      ) {
        return;
      }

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

  return {
    connectionState,
    wsUrl: DEFAULT_WS_URL,
    settings,
    tasks,
    installedApps,
    telemetry,
    telemetryHistory,
    logs,
    isSpeaking,
    isListening,
    audioAmplitude,
    origin,
    deviceId: deviceIdRef.current,
    targetDevice,
    setTargetDevice,
    switchMode,
    requestApps,
    toggleMic,
    updateSettings,
    toggleTaskStatus,
    addTask,
    unloadVram,
    sendCommand,
    appendLog,
  };
}
