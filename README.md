# JARVIS v1.0.0-alpha

Cross-device AI assistant with a monochrome OLED CAD HUD. Isolated per-device sessions. Universal API adapter for cloud providers plus zero-touch local Ollama provisioning (`qwen2.5:3b`).

---

## Core Features

### First-Run Onboarding
Two mutually exclusive paths, no vendor lock-in:

| Path | Target | Flow |
|------|--------|------|
| **Cloud API** | Mobile & Desktop | Universal OpenAI-compatible `Base URL` + `API Key` + `Model ID`. Native adapters for **Google Gemini** and **Anthropic Claude**. Live key verification. Keys stored strictly locally (`localStorage` on mobile, `jarvis_settings.json` on desktop). |
| **Absolute Service** | Desktop (Windows) | One-click probe of local Ollama at `http://127.0.0.1:11434`. If missing: auto-installs Ollama via `winget` or direct `.exe`, starts the service, pulls `qwen2.5:3b`. Zero manual steps. |

### Universal API Adapter
- **OpenAI-compatible**: OpenAI, OpenRouter, Groq, DeepSeek, custom gateways.
- **Native Google Gemini**: `generativelanguage.googleapis.com` with API key in query string.
- **Native Anthropic Claude**: `api.anthropic.com` with `x-api-key` header and `anthropic-version`.
- **Verification**: Live endpoint ping (`/models` or `/chat/completions` for OpenAI-compatible; `generateContent` for Gemini; `/v1/messages` for Anthropic). Latency reported in milliseconds.
- **Privacy**: API keys never transmitted over WebSocket, never logged, never committed.

### Cross-Device WebSocket Bridge (`websocket_bridge.py`)
- **Protocol**: FastAPI + WebSocket at `ws://0.0.0.0:8765/ws` with REST fallbacks.
- **Device Registry**: Dynamic peer discovery. Each client registers with a UUID, role (`desktop` | `mobile` | `other`), display name, and capability allowlist.
- **Isolated Chat Logs**: Conversation history stays on the originating device. Bridge routes commands but does not aggregate transcripts.
- **Voice Capture**: Per-device mic arming (`toggle_mic`). Audio processed locally on the host bridge; transcripts never leave the device that spoke them.
- **Telemetry Broadcast**: 1.5 s interval — CPU, RAM, GPU/VRAM, disk, battery, Ollama status. Devices heartbeat every 10 s; stale peers marked offline at 45 s, evicted at 180 s.
- **Command/ACK Wire Format**: `command` → `pending` → `ack` (ok / denied / error). Timeouts at 12 s.
- **Routing Modes**: `LOCAL` (default, execute on origin) vs `TARGETED` (allow cross-device). Configured per-peer in Devices tab.
- **Pairing Token**: Optional `JARVIS_PAIRING_TOKEN` env var gates new peer registration.

### Crisp Monochrome OLED UI
Palette (CSS custom properties):
```
--hud-canvas:        #000000
--hud-surface:       #09090b
--hud-surface-recessed: #050506
--hud-surface-elevated: #111113
--hud-border-struct: #27272a
--hud-ink:           #fafafa
--hud-ink-secondary: #a1a1aa
--hud-ink-muted:     #71717a
--hud-accent:        #fafafa
```
Micro-animations: `140ms–220ms` `cubic-bezier(0.22, 1, 0.36, 1)` — transform + opacity only. Respects `prefers-reduced-motion`.

### Native Windows Desktop Packaging (Tauri v2)
- **Output**: `Jarvis_0.1.0_x64-setup.exe` (NSIS) and `Jarvis_0.1.0_x64_en-US.msi`.
- **Identifier**: `com.jarvis.app`
- **Product Name**: `Jarvis`
- **Version**: `0.1.0` (Alpha)
- **Frontend**: React 18 + Vite + TypeScript + Tailwind CSS + @radix-ui primitives + Three.js / React Three Fiber for CAD viewport.

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────┐
│                         FRONTEND (Tauri v2)                         │
│  React 18 + Vite + TypeScript + Tailwind + Three.js (CAD viewport) │
│  ─────────────────────────────────────────────────────────────────  │
│  • HudWorkspace (desktop split: 70% CAD / 30% Telemetry Panel)      │
│  • MobileHud (stacked, <1024px)                                     │
│  • FirstRunSetup (Identity → Path → Cloud / Ollama)                │
│  • TopNavBar, TelemetryCommandPanel, DiagnosticsModal, ToastHost   │
│  • useJarvisSocket hook (WS lifecycle, command queue, state sync)  │
└──────────────────────────────┬──────────────────────────────────────┘
                               │ ws://<host>:8765/ws
                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    PYTHON WEBSOCKET BRIDGE                          │
│  FastAPI + Uvicorn — websocket_bridge.py (port 8765)               │
│  ─────────────────────────────────────────────────────────────────  │
│  • JarvisBridgeRuntime: device registry, telemetry loops, TTL       │
│  • Command router: NL target parsing → allowlist check → dispatch  │
│  • JarvisModeEngine: Normal / Gaming / Productivity / Batla modes  │
│  • JarvisSystem: OS telemetry (psutil), app launch, lock/unlock    │
│  • JarvisEars / JarvisSpeaker: optional voice I/O (host-side)      │
│  • TaskEngine: persistent tasks.json (add / toggle / delete)       │
│  • OllamaProvisioner: background install → serve → pull qwen2.5:3b │
└──────────────────────────────┬──────────────────────────────────────┘
                               │
              ┌────────────────┴────────────────┐
              ▼                                 ▼
    ┌───────────────────────┐         ┌───────────────────────┐
    │   LOCAL OLLAMA        │         │      CLOUD API        │
    │   (qwen2.5:3b)        │         │  OpenAI / OpenRouter  │
    │   http://127.0.0.1:11434         │  Groq / DeepSeek      │
    │   Auto-provisioned    │         │  Gemini (native)      │
    │   Zero-touch install  │         │  Anthropic (native)   │
    └───────────────────────┘         └───────────────────────┘
```

---

## Quick Start (Alpha v1.0.0-alpha)

> **Alpha Note**: The Python WebSocket bridge (`websocket_bridge.py`) runs as a standalone process alongside the Tauri desktop app. In post-Alpha it will be bundled as a Tauri sidecar.

### Option A — Install Windows Release (Recommended)
1. Download from **GitHub Releases**:
   - `Jarvis_0.1.0_x64-setup.exe` (NSIS installer)
   - `Jarvis_0.1.0_x64_en-US.msi` (Windows Installer)
2. Install the `.exe` or `.msi`.
3. Open a terminal and start the bridge:
   ```bash
   python websocket_bridge.py
   ```
   Bridge listens on `ws://0.0.0.0:8765/ws` and `http://0.0.0.0:8765` (REST).
4. Launch **Jarvis** from Start Menu. First-run onboarding appears automatically.

### Option B — Run from Source
**Prerequisites**: Python 3.11+, Node.js 20+, Rust 1.92+ (for Tauri), Git.

```bash
# 1. Clone
git clone https://github.com/<your-org>/Jarvis-assistant-.git
cd Jarvis-assistant-

# 2. Python backend dependencies
pip install -r requirements.txt  # fastapi, uvicorn, psutil, pydantic, etc.

# 3. Frontend dependencies
cd frontend
npm install

# 4. Start bridge (terminal 1)
cd ..
python websocket_bridge.py

# 5. Dev frontend + Tauri (terminal 2)
cd frontend
npx tauri dev       # hot-reload dev
# or
npx tauri build     # produces .exe / .msi in src-tauri/target/release/bundle/
```

### Re-Open Onboarding Anytime
- **URL**: Append `?setup=1` to the app URL (desktop: triggers via Tauri deep link; mobile: open `http://<host>:5173?setup=1`).
- **Settings UI**: Open Diagnostics Modal → **Reset Setup** button.
- **Programmatic**: `localStorage.clear()` + `resetBridgeLlmConfig()` (see `localConfig.ts`).

---

## Project Structure

```
Jarvis-assistant-/
├── websocket_bridge.py          # FastAPI + WS bridge (entry point)
├── jarvis_brain.py              # LLM orchestration (local Ollama + cloud)
├── jarvis_config.py             # Settings persistence (jarvis_settings.json)
├── jarvis_core.py               # TaskEngine (tasks.json)
├── jarvis_ears.py               # Voice capture (host-side, optional)
├── jarvis_gui.py                # Legacy GUI (superseded by Tauri)
├── jarvis_llm.py                # Universal cloud adapters (OpenAI/Gemini/Anthropic)
├── jarvis_modes.py              # ModeEngine (Normal/Gaming/Productivity/Batla)
├── jarvis_ollama.py             # Ollama probe + zero-touch provisioner
├── jarvis_settings.json         # Runtime settings (device registry, API keys, modes)
├── jarvis_speaker.py            # TTS (host-side, optional)
├── jarvis_system.py             # OS telemetry, app launch, lock/unlock
├── main.py                      # Legacy entry (superseded)
├── requirements.txt             # Python deps
│
├── frontend/
│   ├── src/
│   │   ├── App.tsx              # Root: setup gate → HudWorkspace / MobileHud
│   │   ├── main.tsx             # React bootstrap
│   │   ├── index.css            # OLED monochrome design tokens + micro-motion
│   │   ├── components/
│   │   │   ├── FirstRunSetup.tsx      # 4-step onboarding (Identity/Path/Cloud/Ollama)
│   │   │   ├── HudWorkspace.tsx       # Desktop split workspace
│   │   │   ├── MobileHud.tsx          # Stacked mobile layout
│   │   │   ├── TelemetryCommandPanel.tsx
│   │   │   ├── TopNavBar.tsx
│   │   │   ├── DiagnosticsModal.tsx
│   │   │   ├── ToastHost.tsx
│   │   │   ├── viewport/
│   │   │   │   ├── CadCoreViewport.tsx    # Three.js CAD core (sphere/reactor)
│   │   │   │   ├── GeodesicSphereAssembly.tsx
│   │   │   │   ├── AxialArcReactorAssembly.tsx
│   │   │   │   ├── DegreeTickOverlay.tsx
│   │   │   │   ├── SelectiveBloomEffect.tsx
│   │   │   │   └── TaskCalloutLayer.tsx
│   │   │   └── ui/                  # Radix-based primitives (Button, Card, Input, etc.)
│   │   ├── context/ModeContext.tsx      # Active mode + color sync
│   │   ├── hooks/useJarvisSocket.ts     # WS lifecycle, command queue, state sync
│   │   ├── lib/
│   │   │   ├── localConfig.ts           # localStorage keys, device ID, setup flags
│   │   │   ├── llmPresets.ts            # Provider presets, verification, Ollama probe
│   │   │   ├── appLauncher.ts           # Tauri invoke wrappers
│   │   │   └── utils.ts                 # cn() class merger
│   │   └── types/jarvis.ts              # Shared TS interfaces
│   │
│   ├── src-tauri/
│   │   ├── Cargo.toml              # Rust crate (tauri 2.13, serde, log)
│   │   ├── tauri.conf.json         # Bundle config (NSIS + MSI, icons)
│   │   ├── build.rs                # Tauri build script
│   │   ├── capabilities/default.json
│   │   └── src/
│   │       ├── main.rs             # Tauri entry
│   │       └── lib.rs              # Commands / plugins
│   │
│   ├── package.json                # npm scripts (dev, build, tauri dev/build)
│   ├── tailwind.config.ts
│   ├── tsconfig.json
│   └── vite.config.ts
│
└── model/                          # Legacy speech model assets (unused in Alpha)
```

---

## Configuration & Privacy

| Setting | Desktop Storage | Mobile Storage | Notes |
|---------|----------------|----------------|-------|
| API Keys (`llm_api_key`) | `jarvis_settings.json` (repo root, gitignored) | `localStorage.jarvis_llm_api_key` | **Never** sent over WS. Stripped via `_strip_secret_settings()` before any broadcast. |
| Device Registry | `jarvis_settings.json` → `devices.{id}` | `localStorage` (per-device) | UUIDs generated client-side (`crypto.randomUUID()`). No hardcoded device names. |
| Pairing Token | `JARVIS_PAIRING_TOKEN` env var (optional) | Same | Gates `/ws` register messages via HMAC. |
| Bridge URL | Auto-detected (`ws://<LAN_IP>:8765`) | Same | Override via `VITE_JARVIS_BRIDGE_URL` / `VITE_JARVIS_WS_PORT`. |

**Git Hygiene**: `jarvis_settings.json`, `jarvis_memory.json`, `tasks.json`, `*.log`, `__pycache__/`, `node_modules/`, `frontend/dist/`, `frontend/src-tauri/target/` are all in `.gitignore`.

---

## Roadmap (Post-Alpha)

1. **Tauri Sidecar Bundling** — Package `websocket_bridge.py` + Python runtime as a Tauri sidecar (`tauri.conf.json` → `bundle.externalBin`). Single installer, zero manual bridge start.
2. **Android APK** — `tauri build --target aarch64-linux-android` + Capacitor fallback for mobile HUD.
3. **Proactive Greetings / Expo Mode** — `ideology.proactive_ideas` flag + `intro_tweak.welcome_template` → contextual welcome on connect.
4. **Native Unlock Hook** — `JARVIS_NATIVE_UNLOCK_WEBHOOK` for biometric/PIN-assisted cross-device unlock (Windows Hello, Android BiometricPrompt).
5. **Streaming LLM Responses** — SSE / WS streaming from cloud adapters + Ollama `/api/generate` stream.
6. **Plugin/Tool Registry** — Declarative `keyword_apps` → function calling schema for extensible device actions.

---

## License / Contributing

**License**: MIT — see `LICENSE` (to be added).

**Contributing**: Issues and PRs welcome. Keep changes minimal, typed, and consistent with the monochrome CAD telemetry aesthetic. No emojis, no marketing copy, no untyped `any`.

```
JARVIS // v1.0.0-alpha // AEROSPACE CAD TELEMETRY TONE
```