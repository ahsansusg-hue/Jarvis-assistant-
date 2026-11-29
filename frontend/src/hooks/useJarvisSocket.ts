import { useCallback, useEffect, useRef, useState } from "react";
import { formatTimestamp } from "@/lib/utils";
import type {
  ConnectionState,
  JarvisMode,
  JarvisSettings,
  JarvisTask,
  LogEntry,
  LogLevel,
  SystemTelemetry,
  WsInboundMessage,
} from "@/types/jarvis";

const DEFAULT_WS_URL =
  import.meta.env.VITE_JARVIS_WS_URL || "ws://localhost:8765/ws";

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
      color: "#00E5FF",
      apps: [],
      prompt_modifier: "Respond clearly, concisely, and helpfully.",
      current_game: "",
      unload_vram: true,
    },
    Gaming: {
      color: "#FF7A00",
      apps: [],
      current_game: "D:/Games/Blasphemous/Blasphemous 2/Blasphemous 2.exe",
      unload_vram: true,
      prompt_modifier:
        "Keep responses ultra-brief so the user can focus on gaming.",
    },
    Productivity: {
      color: "#00FF9D",
      apps: ["code"],
      prompt_modifier:
        "Maximize precision, structure, and actionable engineering depth for productivity tasks.",
    },
    Batla: {
      color: "#B829FF",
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

function makeLog(level: LogLevel, message: string, timestamp?: string): LogEntry {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: timestamp || formatTimestamp(),
    level,
    message,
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
  const [logs, setLogs] = useState<LogEntry[]>(() => [
    makeLog("SYS", "CAD HUD INITIALIZED // LOCAL FALLBACK TELEMETRY ACTIVE"),
    makeLog("SYS", `TARGET BRIDGE SOCKET: ${DEFAULT_WS_URL}`),
    makeLog("JRV", "All instrumentation layers online, Boss. Double-click viewport to pin task callouts."),
  ]);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [audioAmplitude, setAudioAmplitude] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const speechTimerRef = useRef<number | null>(null);
  const onModeSyncRef = useRef(onModeSync);
  onModeSyncRef.current = onModeSync;

  const appendLog = useCallback(
    (level: LogLevel, message: string, timestamp?: string) => {
      setLogs((prev) => [...prev.slice(-149), makeLog(level, message, timestamp)]);
    },
    []
  );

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

    const connect = () => {
      if (disposed) return;
      setConnectionState("connecting");

      try {
        const ws = new WebSocket(DEFAULT_WS_URL);
        wsRef.current = ws;

        ws.onopen = () => {
          if (disposed) return;
          attempt = 0;
          setConnectionState("connected");
          appendLog("SYS", "WS BRIDGE CONNECTED // PYTHON CORE LINK ESTABLISHED");
        };

        ws.onmessage = (event) => {
          if (disposed) return;
          try {
            const msg = JSON.parse(event.data) as WsInboundMessage;
            switch (msg.type) {
              case "init_state": {
                if (msg.settings) setSettings(msg.settings);
                if (msg.tasks) setTasks(msg.tasks);
                if (msg.telemetry) setTelemetry(msg.telemetry);
                if (msg.activeMode) onModeSyncRef.current(msg.activeMode);
                break;
              }
              case "telemetry": {
                if (msg.telemetry) setTelemetry(msg.telemetry);
                break;
              }
              case "mode_changed": {
                if (msg.activeMode) {
                  onModeSyncRef.current(msg.activeMode);
                  appendLog("MOD", msg.message || `MODE SHIFT -> ${msg.activeMode.toUpperCase()}`, msg.timestamp);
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
          if (disposed) return;
          wsRef.current = null;
          setConnectionState("disconnected");
          if (attempt === 0) {
            appendLog(
              "SYS",
              "BRIDGE STANDBY // RUN websocket_bridge.py FOR LIVE PYTHON TELEMETRY"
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

    connect();

    return () => {
      disposed = true;
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (speechTimerRef.current) {
        window.clearInterval(speechTimerRef.current);
      }
      wsRef.current?.close();
    };
  }, [appendLog, pulseSpeechEnvelope]);

  // Subtle deterministic telemetry simulation when Python WebSocket is disconnected
  useEffect(() => {
    if (connectionState === "connected") return;
    const timer = window.setInterval(() => {
      setTelemetry((prev) => {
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
        return {
          ...prev,
          cpuPercent,
          gpuPercent,
          vramUsedGb,
          timestamp: formatTimestamp(),
        };
      });
    }, 1800);
    return () => window.clearInterval(timer);
  }, [connectionState, activeMode, settings.modes.Gaming.unload_vram]);

  const switchMode = useCallback(
    (nextMode: JarvisMode) => {
      onModeSync(nextMode);
      setSettings((prev) => ({ ...prev, active_mode: nextMode }));
      if (!sendWs({ type: "set_mode", mode: nextMode })) {
        if (nextMode === "Gaming" && settings.modes.Gaming.unload_vram) {
          appendLog("MOD", "MODE SHIFT -> GAMING // VRAM UNLOAD FLAG ARMED");
        } else {
          appendLog("MOD", `MODE SHIFT -> ${nextMode.toUpperCase()}`);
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
      if (sendWs({ type: "command", text })) {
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
    telemetry,
    logs,
    isSpeaking,
    isListening,
    audioAmplitude,
    switchMode,
    toggleMic,
    updateSettings,
    toggleTaskStatus,
    addTask,
    unloadVram,
    sendCommand,
    appendLog,
  };
}
