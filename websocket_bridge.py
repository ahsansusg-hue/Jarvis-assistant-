"""
J.A.R.V.I.S. // FastAPI + WebSocket Bridge Server
Dynamic peer device registry + Command/ACK wire protocol.
Connects modular Python backend (jarvis_brain, jarvis_ears, jarvis_speaker,
jarvis_system, jarvis_modes, jarvis_config, jarvis_core, tasks.json) over
ws://0.0.0.0:8765/ws and REST endpoints.
"""

from __future__ import annotations

import asyncio
import glob
import hmac
import json
import os
import platform
import re
import socket
import subprocess
import threading
import time
import traceback
import uuid
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any, Dict, List, Optional, Set

import psutil
import uvicorn
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from jarvis_brain import JarvisBrain
from jarvis_config import JarvisConfig
from jarvis_core import TaskEngine
from jarvis_modes import JarvisModeEngine
from jarvis_system import JarvisSystem

try:
    from jarvis_ears import JarvisEars
except Exception:
    JarvisEars = None  # type: ignore[assignment,misc]

try:
    from jarvis_speaker import JarvisSpeaker
except Exception:
    JarvisSpeaker = None  # type: ignore[assignment,misc]

VALID_ROLES = ("desktop", "mobile", "other")
VALID_ACTIONS = ("open_app", "notify", "spoken_task", "cross_unlock")
DEFAULT_PEER_ALLOW = ["open_app", "notify"]
DEVICE_TTL_SECONDS = 45.0
DEVICE_EVICT_SECONDS = 180.0
ACK_TIMEOUT_SECONDS = 12.0


def now_hms() -> str:
    return datetime.now().strftime("%H:%M:%S")


def _detect_local_ipv4() -> str:
    override = (os.getenv("JARVIS_LAN_ADDRESS") or "").strip()
    if override:
        return override
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            addr = str(info[4][0])
            if addr and not addr.startswith("127."):
                return addr
    except Exception:
        pass
    return ""


def _detect_host_platform() -> str:
    sys_name = platform.system() or "Host"
    rel = platform.release() or ""
    return f"{sys_name} {rel}".strip()


def _normalize_role(raw: Any) -> str:
    val = str(raw or "other").strip().lower()
    if val in VALID_ROLES:
        return val
    if val in ("pc", "laptop", "workstation", "windows", "macos", "linux"):
        return "desktop"
    if val in ("phone", "android", "ios", "tablet"):
        return "mobile"
    return "other"


def _normalize_allow(raw: Any, fallback: Optional[List[str]] = None) -> List[str]:
    if isinstance(raw, list):
        out = [str(item).strip().lower() for item in raw if str(item).strip().lower() in VALID_ACTIONS]
        return list(dict.fromkeys(out))
    if isinstance(raw, dict):
        # Support legacy dict format if encountered in saved settings
        mapping = {
            "open_apps": "open_app",
            "open_app": "open_app",
            "notify": "notify",
            "spoken_tasks": "spoken_task",
            "spoken_task": "spoken_task",
            "cross_unlock": "cross_unlock",
        }
        out = []
        for k, enabled in raw.items():
            canonical = mapping.get(str(k).lower())
            if canonical and bool(enabled) and canonical not in out:
                out.append(canonical)
        return out
    return list(fallback if fallback is not None else DEFAULT_PEER_ALLOW)


def _sanitize_device_cfg(raw_cfg: Dict[str, Any]) -> Dict[str, Any]:
    """Keep only permitted metadata; never persist raw PINs, passwords, or secrets."""
    routing = str(raw_cfg.get("routing", "LOCAL")).strip().upper()
    if routing not in ("LOCAL", "TARGETED"):
        routing = "LOCAL"
    cleaned: Dict[str, Any] = {
        "routing": routing,
        "allow": _normalize_allow(raw_cfg.get("allow", raw_cfg.get("allowlist"))),
    }
    if "role" in raw_cfg and raw_cfg["role"] is not None:
        cleaned["role"] = _normalize_role(raw_cfg["role"])
    for field in ("device_id", "name", "platform", "lan_address"):
        if field in raw_cfg and raw_cfg[field] is not None:
            cleaned[field] = str(raw_cfg[field]).strip()
    return cleaned


def list_installed_apps() -> List[Dict[str, str]]:
    roots = [
        os.path.expandvars(r"%APPDATA%\Microsoft\Windows\Start Menu\Programs"),
        os.path.expandvars(r"%PROGRAMDATA%\Microsoft\Windows\Start Menu\Programs"),
    ]
    seen: Dict[str, Dict[str, str]] = {}
    for root in roots:
        if not os.path.isdir(root):
            continue
        for path in glob.glob(os.path.join(root, "**", "*"), recursive=True):
            ext = os.path.splitext(path)[1].lower()
            if ext not in {".lnk", ".exe"}:
                continue
            name = os.path.splitext(os.path.basename(path))[0].strip()
            if not name or any(skip in name.lower() for skip in ("uninstall", "readme", "help")):
                continue
            key = name.lower()
            if key not in seen:
                seen[key] = {
                    "id": key.replace(" ", "-"),
                    "name": name,
                    "target": path,
                }
    return sorted(seen.values(), key=lambda item: item["name"].lower())


def _is_process_running(target: str) -> bool:
    stem = os.path.splitext(os.path.basename(target))[0].lower()
    if not stem:
        return False
    for proc in psutil.process_iter(["name"]):
        try:
            pname = (proc.info.get("name") or "").lower()
            if pname == f"{stem}.exe" or pname == stem:
                return True
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            continue
    return False


class CommandRequest(BaseModel):
    text: str
    target: Optional[str] = None
    action: Optional[str] = None


class TaskCreateRequest(BaseModel):
    title: str


class TaskPatchRequest(BaseModel):
    status: str


class JarvisBridgeRuntime:
    def __init__(self) -> None:
        self.config = JarvisConfig()
        self.task_engine = TaskEngine(filename="tasks.json")
        self.system = JarvisSystem()
        model_name = self.config.settings.get("ollama_model") or os.getenv("JARVIS_OLLAMA_MODEL") or ""
        self.brain = JarvisBrain(task_engine=self.task_engine, model=model_name)
        self.mode_engine = JarvisModeEngine(self.config, self.system, self.brain)

        self.speaker = self._init_speaker()
        self.ears = None  # Lazy-initialized when VOICE / MIC is armed
        self.mic_enabled = False
        self._mic_stop_event = threading.Event()
        self._mic_thread: Optional[threading.Thread] = None
        self._speak_lock = threading.Lock()
        self._is_speaking = False
        self._speaking_cooldown_until = 0.0

        self.clients: Set[WebSocket] = set()
        self.device_sockets: Dict[str, WebSocket] = {}
        self.socket_device_ids: Dict[WebSocket, str] = {}
        self._pending_pings: Dict[str, tuple[WebSocket, float]] = {}
        self._pending_acks: Dict[str, tuple[Optional[WebSocket], str, str, float]] = {}
        self.host_lan_ip = _detect_local_ipv4()
        self.pairing_token = (os.getenv("JARVIS_PAIRING_TOKEN") or "").strip()

        # Dynamic UUID for the bridge host process (zero hardcoded device names/IDs)
        host_id = str(self.config.settings.get("host_device_id") or "").strip()
        if not host_id:
            host_id = str(uuid.uuid4())
            self.config.settings["host_device_id"] = host_id
            self.config.save_settings()
        self.host_device_id = host_id

        self.registry: Dict[str, Dict[str, Any]] = {}
        self._init_host_peer()
        self.loop: Optional[asyncio.AbstractEventLoop] = None

    def _init_host_peer(self) -> None:
        saved_devices = self.config.settings.get("devices")
        saved_cfg = (
            saved_devices.get(self.host_device_id, {})
            if isinstance(saved_devices, dict)
            else {}
        )
        default_name = socket.gethostname() or "Host Desktop"
        sanitized = _sanitize_device_cfg(saved_cfg) if isinstance(saved_cfg, dict) else {}
        self.registry[self.host_device_id] = {
            "device_id": self.host_device_id,
            "name": sanitized.get("name") or default_name,
            "role": sanitized.get("role") or "desktop",
            "platform": _detect_host_platform(),
            "lan_address": self.host_lan_ip,
            "routing": sanitized.get("routing") or "LOCAL",
            "allow": sanitized.get("allow") or ["open_app", "notify", "spoken_task"],
            "online": True,
            "is_host": True,
            "last_heartbeat": now_hms(),
            "last_heartbeat_ts": time.monotonic(),
            "last_ping_ms": 0,
        }

    def _persist_device_prefs(self, device_id: str, entry: Dict[str, Any]) -> None:
        devices = self.config.settings.setdefault("devices", {})
        if not isinstance(devices, dict):
            devices = {}
            self.config.settings["devices"] = devices
        devices[device_id] = {
            "device_id": device_id,
            "name": entry["name"],
            "role": entry["role"],
            "routing": entry["routing"],
            "allow": list(entry["allow"]),
        }
        self.config.save_settings()

    def register_peer(
        self,
        websocket: WebSocket,
        device_id: str,
        name: str = "",
        role: str = "other",
        platform_str: str = "",
        allow: Optional[Any] = None,
    ) -> Dict[str, Any]:
        clean_id = (device_id or "").strip() or str(uuid.uuid4())
        norm_role = _normalize_role(role)
        client_ip = ""
        try:
            if websocket.client and websocket.client.host:
                client_ip = str(websocket.client.host)
        except Exception:
            client_ip = ""

        # If this websocket was previously registered under a different ID, detach old binding
        old_id = self.socket_device_ids.get(websocket)
        if old_id and old_id != clean_id and self.device_sockets.get(old_id) is websocket:
            self.device_sockets.pop(old_id, None)

        self.device_sockets[clean_id] = websocket
        self.socket_device_ids[websocket] = clean_id

        saved_devices = self.config.settings.get("devices")
        saved_cfg = (
            saved_devices.get(clean_id, {})
            if isinstance(saved_devices, dict) and isinstance(saved_devices.get(clean_id), dict)
            else {}
        )
        existing = self.registry.get(clean_id, {})

        resolved_name = (
            str(saved_cfg.get("name") or "").strip()
            or (name or "").strip()
            or existing.get("name")
            or f"{norm_role.capitalize()} Peer"
        )
        resolved_routing = str(
            saved_cfg.get("routing") or existing.get("routing") or "LOCAL"
        ).upper()
        if resolved_routing not in ("LOCAL", "TARGETED"):
            resolved_routing = "LOCAL"

        if saved_cfg.get("allow") is not None:
            resolved_allow = _normalize_allow(saved_cfg.get("allow"))
        elif allow is not None:
            resolved_allow = _normalize_allow(allow)
        elif existing.get("allow") is not None:
            resolved_allow = list(existing["allow"])
        else:
            resolved_allow = list(DEFAULT_PEER_ALLOW)

        entry: Dict[str, Any] = {
            "device_id": clean_id,
            "name": resolved_name,
            "role": norm_role,
            "platform": (platform_str or "").strip() or existing.get("platform") or norm_role.capitalize(),
            "lan_address": client_ip or existing.get("lan_address") or "",
            "routing": resolved_routing,
            "allow": resolved_allow,
            "online": True,
            "is_host": clean_id == self.host_device_id,
            "last_heartbeat": now_hms(),
            "last_heartbeat_ts": time.monotonic(),
            "last_ping_ms": existing.get("last_ping_ms"),
        }
        self.registry[clean_id] = entry
        return entry

    def touch_peer_heartbeat(self, websocket: WebSocket, device_id: str = "") -> Optional[str]:
        resolved = self.socket_device_ids.get(websocket) or (device_id or "").strip()
        if not resolved or resolved not in self.registry:
            return None
        client_ip = ""
        try:
            if websocket.client and websocket.client.host:
                client_ip = str(websocket.client.host)
        except Exception:
            client_ip = ""
        entry = self.registry[resolved]
        entry["online"] = True
        entry["last_heartbeat"] = now_hms()
        entry["last_heartbeat_ts"] = time.monotonic()
        if client_ip:
            entry["lan_address"] = client_ip
        return resolved

    def unregister_socket(self, websocket: WebSocket) -> Optional[str]:
        self.clients.discard(websocket)
        dev_id = self.socket_device_ids.pop(websocket, None)
        if dev_id and self.device_sockets.get(dev_id) is websocket:
            self.device_sockets.pop(dev_id, None)
            entry = self.registry.get(dev_id)
            if entry and not entry.get("is_host"):
                entry["online"] = False
            return dev_id
        return None

    def cleanup_stale_peers(self) -> bool:
        """Marks expired peers offline and evicts long-stale disconnected entries."""
        changed = False
        now_mono = time.monotonic()
        to_evict: List[str] = []

        # Keep host heartbeat fresh
        host_entry = self.registry.get(self.host_device_id)
        if host_entry:
            host_entry["online"] = True
            host_entry["last_heartbeat_ts"] = now_mono
            host_entry["last_heartbeat"] = now_hms()

        for dev_id, entry in list(self.registry.items()):
            if entry.get("is_host"):
                continue
            age = now_mono - float(entry.get("last_heartbeat_ts", 0.0))
            if entry.get("online") and age > DEVICE_TTL_SECONDS:
                entry["online"] = False
                changed = True
            if not entry.get("online") and age > DEVICE_EVICT_SECONDS and dev_id not in self.device_sockets:
                to_evict.append(dev_id)

        for dev_id in to_evict:
            self.registry.pop(dev_id, None)
            changed = True

        # Timeout pending ACKs
        for cmd_id, (origin_ws, target_id, _action, sent_at) in list(self._pending_acks.items()):
            if now_mono - sent_at > ACK_TIMEOUT_SECONDS:
                self._pending_acks.pop(cmd_id, None)
                if origin_ws is not None:
                    self.send_to_client_threadsafe(
                        origin_ws,
                        {
                            "type": "ack",
                            "id": cmd_id,
                            "device_id": target_id,
                            "status": "error",
                            "detail": f"ACK timeout waiting for '{self._get_device_label(target_id)}'.",
                            "timestamp": now_hms(),
                        },
                    )
        return changed

    def apply_device_overrides(self, devices_patch: Dict[str, Any]) -> None:
        if not isinstance(devices_patch, dict):
            return
        saved = self.config.settings.setdefault("devices", {})
        if not isinstance(saved, dict):
            saved = {}
            self.config.settings["devices"] = saved

        for dev_id, raw_cfg in devices_patch.items():
            if not isinstance(raw_cfg, dict):
                continue
            sanitized = _sanitize_device_cfg(raw_cfg)
            if dev_id in self.registry:
                entry = self.registry[dev_id]
                if sanitized.get("name"):
                    entry["name"] = sanitized["name"]
                if sanitized.get("role"):
                    entry["role"] = sanitized["role"]
                entry["routing"] = sanitized["routing"]
                entry["allow"] = sanitized["allow"]
                saved[dev_id] = {
                    "device_id": dev_id,
                    "name": entry["name"],
                    "role": entry["role"],
                    "routing": entry["routing"],
                    "allow": list(entry["allow"]),
                }
            else:
                # Persist only preferences for registered or explicitly updated entries
                saved[dev_id] = {
                    **saved.get(dev_id, {}),
                    **sanitized,
                    "device_id": dev_id,
                }

    def get_devices_payload(self) -> List[Dict[str, Any]]:
        entries = sorted(
            self.registry.values(),
            key=lambda item: (0 if item.get("is_host") else 1, str(item.get("name", "")).lower()),
        )
        return [
            {
                "device_id": entry["device_id"],
                "name": entry["name"],
                "role": entry["role"],
                "platform": entry["platform"],
                "lan_address": entry["lan_address"],
                "routing": entry["routing"],
                "allow": list(entry["allow"]),
                "online": bool(entry["online"]),
                "is_host": bool(entry.get("is_host", False)),
                "last_heartbeat": entry["last_heartbeat"],
                "last_ping_ms": entry.get("last_ping_ms"),
            }
            for entry in entries
        ]

    def _get_device_label(self, device_id: str) -> str:
        entry = self.registry.get(device_id)
        if entry and entry.get("name"):
            return str(entry["name"])
        return device_id

    def _find_peer_by_selector(self, selector: str) -> Optional[str]:
        """Resolve a registered peer by exact device_id, alias/name, or role."""
        clean = (selector or "").strip().lower()
        if not clean:
            return None

        # 1. Exact device_id match
        if selector in self.registry:
            return selector
        for dev_id in self.registry:
            if dev_id.lower() == clean:
                return dev_id

        # 2. Exact user-editable label match
        for dev_id, entry in self.registry.items():
            if str(entry.get("name", "")).strip().lower() == clean:
                return dev_id

        # 3. Role alias match (prefer online peers, then host)
        role_map = {
            "desktop": "desktop",
            "pc": "desktop",
            "laptop": "desktop",
            "computer": "desktop",
            "host": "desktop",
            "mobile": "mobile",
            "phone": "mobile",
            "handset": "mobile",
            "tablet": "mobile",
            "other": "other",
        }
        desired_role = role_map.get(clean)
        if desired_role:
            candidates = [
                entry
                for entry in self.registry.values()
                if entry.get("role") == desired_role
            ]
            if candidates:
                candidates.sort(
                    key=lambda e: (
                        0 if e.get("online") else 1,
                        0 if e.get("is_host") else 1,
                        -float(e.get("last_heartbeat_ts", 0.0)),
                    )
                )
                return str(candidates[0]["device_id"])

        return None

    def _init_speaker(self):
        if JarvisSpeaker is None:
            return None
        try:
            return JarvisSpeaker()
        except Exception as exc:
            print(f"[BRIDGE] Speaker init skipped: {exc}")
            return None

    def _ensure_ears(self):
        if self.ears is not None:
            return self.ears
        if JarvisEars is None:
            return None
        try:
            self.ears = JarvisEars()
            return self.ears
        except Exception as exc:
            print(f"[BRIDGE] Ears init failed: {exc}")
            return None

    def collect_telemetry(self) -> Dict[str, Any]:
        cpu_pct = psutil.cpu_percent(interval=None)
        cpu_freq = psutil.cpu_freq()
        ram = psutil.virtual_memory()

        disk_root = os.path.abspath(os.sep)
        disk = psutil.disk_usage(disk_root)

        gpu_pct: Optional[float] = None
        vram_used_gb: Optional[float] = None
        vram_total_gb: Optional[float] = None
        gpu_name = "GPU"

        try:
            gpu_out = (
                subprocess.check_output(
                    [
                        "nvidia-smi",
                        "--query-gpu=name,utilization.gpu,memory.used,memory.total",
                        "--format=csv,noheader,nounits",
                    ],
                    stderr=subprocess.DEVNULL,
                    timeout=1.5,
                )
                .decode("utf-8")
                .strip()
            )
            if gpu_out:
                first_line = gpu_out.splitlines()[0]
                name, util, mem_used, mem_total = [
                    x.strip() for x in first_line.split(",")
                ]
                gpu_name = name
                gpu_pct = float(util)
                vram_used_gb = round(float(mem_used) / 1024.0, 2)
                vram_total_gb = round(float(mem_total) / 1024.0, 2)
        except Exception:
            pass

        battery = psutil.sensors_battery()
        return {
            "cpuPercent": round(float(cpu_pct), 1),
            "cpuFreqMhz": int(cpu_freq.current) if cpu_freq else 0,
            "cpuCores": psutil.cpu_count(logical=True) or 1,
            "ramPercent": round(float(ram.percent), 1),
            "ramUsedGb": round(ram.used / (1024**3), 2),
            "ramTotalGb": round(ram.total / (1024**3), 1),
            "gpuPercent": gpu_pct,
            "gpuName": gpu_name,
            "vramUsedGb": vram_used_gb,
            "vramTotalGb": vram_total_gb,
            "diskPercent": round(float(disk.percent), 1),
            "diskUsedGb": round(disk.used / (1024**3), 1),
            "diskTotalGb": round(disk.total / (1024**3), 1),
            "batteryPercent": round(float(battery.percent), 0) if battery else None,
            "powerPlugged": bool(battery.power_plugged) if battery else None,
            "ollamaOnline": bool(self.brain.is_active),
            "ollamaModel": self.brain.model,
            "timestamp": now_hms(),
        }

    def get_init_payload(self) -> Dict[str, Any]:
        return {
            "type": "init_state",
            "activeMode": self.config.settings.get("active_mode", "Normal"),
            "settings": self.config.settings,
            "tasks": self.task_engine.list_tasks(),
            "devices": self.get_devices_payload(),
            "telemetry": self.collect_telemetry(),
        }

    async def broadcast(self, message: Dict[str, Any]) -> None:
        if not self.clients:
            return
        raw = json.dumps(message)
        stale: List[WebSocket] = []
        for ws in list(self.clients):
            try:
                await ws.send_text(raw)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self.unregister_socket(ws)

    def broadcast_threadsafe(self, message: Dict[str, Any]) -> None:
        if self.loop and self.loop.is_running():
            asyncio.run_coroutine_threadsafe(self.broadcast(message), self.loop)

    async def send_to_client(self, websocket: WebSocket, message: Dict[str, Any]) -> None:
        try:
            await websocket.send_text(json.dumps(message))
        except Exception:
            self.unregister_socket(websocket)

    def send_to_client_threadsafe(self, websocket: WebSocket, message: Dict[str, Any]) -> None:
        if self.loop and self.loop.is_running():
            asyncio.run_coroutine_threadsafe(
                self.send_to_client(websocket, message), self.loop
            )

    def emit_log(self, level: str, message: str) -> None:
        self.broadcast_threadsafe(
            {
                "type": "log",
                "level": level,
                "message": message,
                "timestamp": now_hms(),
            }
        )

    def emit_ack(
        self,
        cmd_id: str,
        device_id: str,
        status: str,
        detail: str,
        origin_ws: Optional[WebSocket] = None,
    ) -> Dict[str, Any]:
        ack = {
            "type": "ack",
            "id": cmd_id,
            "device_id": device_id,
            "status": status,
            "detail": detail,
            "timestamp": now_hms(),
        }
        if origin_ws is not None:
            self.send_to_client_threadsafe(origin_ws, ack)
        return ack

    def respond_for_origin(
        self,
        text: str,
        origin_device_id: str,
        ws: Optional[WebSocket] = None,
    ) -> None:
        entry = self.registry.get(origin_device_id)
        is_mobile = bool(entry and entry.get("role") == "mobile")
        if is_mobile:
            if ws is not None and self.config.settings.get("chat_speak_mode", "Speak") == "Speak":
                self.send_to_client_threadsafe(
                    ws,
                    {
                        "type": "speak",
                        "text": text,
                        "device_id": origin_device_id,
                        "timestamp": now_hms(),
                    },
                )
            return
        self.speak_async(text)

    def speak_async(self, text: str) -> None:
        if (
            self.speaker is None
            or not getattr(self.speaker, "is_active", False)
            or self.config.settings.get("chat_speak_mode", "Speak") != "Speak"
        ):
            return

        def _on_start() -> None:
            self._is_speaking = True
            self.broadcast_threadsafe(
                {"type": "speaking", "isSpeaking": True, "audioAmplitude": 0.72}
            )

        def _on_end() -> None:
            self._is_speaking = False
            self._speaking_cooldown_until = time.monotonic() + 0.35
            self.broadcast_threadsafe(
                {"type": "speaking", "isSpeaking": False, "audioAmplitude": 0.0}
            )

        if hasattr(self.speaker, "enqueue"):
            self.speaker.enqueue(text, on_start=_on_start, on_end=_on_end)
            return

        def _fallback_worker() -> None:
            with self._speak_lock:
                _on_start()
                try:
                    self.speaker.speak(text)
                finally:
                    _on_end()

        threading.Thread(target=_fallback_worker, daemon=True).start()

    def _detect_mode_intent(self, text: str) -> Optional[str]:
        return self.mode_engine.detect_mode_intent(text)

    @staticmethod
    def _classify_action(lower: str, explicit_action: Optional[str] = None) -> str:
        if explicit_action and explicit_action.strip().lower() in VALID_ACTIONS:
            return explicit_action.strip().lower()
        if any(p in lower for p in ("cross unlock", "cross-unlock", "unlock ", "lock ")):
            if any(k in lower for k in ("unlock", "lock screen", "lock pc", "lock desktop", "lock phone", "lock mobile")):
                return "cross_unlock"
        if lower.startswith(("notify ", "alert ", "ping ")):
            return "notify"
        if lower.startswith(("open ", "launch ")):
            return "open_app"
        return "spoken_task"

    def _parse_target_from_text(
        self,
        clean: str,
        origin_device_id: str,
        explicit_target: Optional[str] = None,
    ) -> tuple[str, str, bool]:
        """Returns (target_device_id, stripped_command, is_explicitly_targeted)."""
        text = clean.strip()

        # 1. Explicit target selector from wire envelope (device_id, alias/name, or role)
        if explicit_target and explicit_target.strip().lower() not in ("", "auto", "local"):
            resolved = self._find_peer_by_selector(explicit_target)
            if resolved:
                return resolved, text, resolved != origin_device_id
            # Return unresolved explicit selector so caller produces clear error ACK
            return explicit_target.strip(), text, True

        # 2. Natural-language "on <alias|role|id>, <cmd>" or "<cmd> on <alias|role|id>"
        m_prefix = re.match(
            r"^on\s+(?:the\s+|my\s+)?([a-z0-9._\-\s]{1,40}?)[,:]\s+(.+)$",
            text,
            flags=re.IGNORECASE,
        )
        if m_prefix:
            resolved = self._find_peer_by_selector(m_prefix.group(1))
            if resolved:
                return resolved, m_prefix.group(2).strip(), resolved != origin_device_id

        m_suffix = re.match(
            r"^(.+?)\s+on\s+(?:the\s+|my\s+)?([a-z0-9._\-]{2,40})$",
            text,
            flags=re.IGNORECASE,
        )
        if m_suffix:
            resolved = self._find_peer_by_selector(m_suffix.group(2))
            if resolved:
                return resolved, m_suffix.group(1).strip(), resolved != origin_device_id

        # 3. Cross-unlock targeting by role if stated (e.g. "unlock mobile", "unlock desktop")
        m_unlock = re.match(
            r"^(?:cross[\s\-]?)?(?:un)?lock\s+(?:the\s+|my\s+)?([a-z0-9._\-]+)$",
            text,
            flags=re.IGNORECASE,
        )
        if m_unlock:
            resolved = self._find_peer_by_selector(m_unlock.group(1))
            if resolved:
                return resolved, text, True

        # Default strictly to LOCAL origin device
        return origin_device_id, text, False

    def _is_action_allowed(self, target_device_id: str, action: str) -> bool:
        entry = self.registry.get(target_device_id)
        if not entry:
            return False
        allow = entry.get("allow")
        if not isinstance(allow, list):
            return False
        return action in allow

    def execute_command_envelope(
        self,
        cmd_id: str,
        from_device_id: str,
        target_selector: Optional[str],
        action: Optional[str],
        payload: Dict[str, Any],
        source_ws: Optional[WebSocket] = None,
    ) -> Dict[str, Any]:
        raw_text = str(payload.get("text") or "").strip()
        raw_app = str(payload.get("app") or "").strip()
        if not raw_text and raw_app:
            raw_text = f"open {raw_app}"
        if not raw_text and payload.get("message"):
            raw_text = str(payload.get("message")).strip()

        if not raw_text:
            return self.emit_ack(
                cmd_id,
                from_device_id or self.host_device_id,
                "error",
                "Empty command payload.",
                source_ws,
            )

        origin_id = (
            from_device_id
            if from_device_id in self.registry
            else self.host_device_id
        )
        target_id, clean_text, is_explicit = self._parse_target_from_text(
            raw_text, origin_id, target_selector
        )
        lower = clean_text.lower()

        if target_id not in self.registry:
            detail = f"Target peer '{target_id}' is not registered."
            self.emit_log("ERR", detail)
            return self.emit_ack(cmd_id, target_id, "error", detail, source_ws)

        keyword_apps = self.config.settings.get("keyword_apps") or {}
        matched_key = next(
            (
                k
                for k in keyword_apps
                if k.lower() == lower
                or lower == f"open {k.lower()}"
                or lower == f"launch {k.lower()}"
            ),
            None,
        )
        resolved_action = "open_app" if matched_key else self._classify_action(lower, action)

        # Enforce LOCAL vs TARGETED when crossing devices
        is_cross_device = target_id != origin_id
        target_entry = self.registry[target_id]
        if is_cross_device and is_explicit and target_entry.get("routing") != "TARGETED":
            detail = f"Denied: '{target_entry['name']}' routing is LOCAL (enable TARGETED in Devices tab)."
            self.emit_log("SYS", detail)
            return self.emit_ack(cmd_id, target_id, "denied", detail, source_ws)

        # Validate target device allowlist BEFORE forwarding or executing
        if not self._is_action_allowed(target_id, resolved_action):
            detail = f"Denied: action '{resolved_action}' disabled in '{target_entry['name']}' allowlist."
            self.emit_log("SYS", detail)
            return self.emit_ack(cmd_id, target_id, "denied", detail, source_ws)

        # Forward to remote WebSocket peer when not targeting the bridge host itself
        if not target_entry.get("is_host", False) and (is_cross_device or source_ws is not None):
            peer_ws = self.device_sockets.get(target_id)
            # Only forward remote WS execution if the target has a distinct live WS peer
            if peer_ws is not None and (is_cross_device or resolved_action in ("open_app", "notify", "cross_unlock")):
                # If origin is a desktop browser asking to open an app with no host target, run on host bridge
                if (
                    not is_cross_device
                    and target_entry.get("role") == "desktop"
                    and resolved_action == "open_app"
                ):
                    pass
                else:
                    outbound_payload = {
                        **payload,
                        "text": clean_text,
                        "app": raw_app
                        or (clean_text.split(" ", 1)[1].strip() if lower.startswith(("open ", "launch ")) and " " in clean_text else ""),
                    }
                    self._pending_acks[cmd_id] = (
                        source_ws,
                        target_id,
                        resolved_action,
                        time.monotonic(),
                    )
                    self.send_to_client_threadsafe(
                        peer_ws,
                        {
                            "type": "command",
                            "id": cmd_id,
                            "from": origin_id,
                            "target": target_id,
                            "action": resolved_action,
                            "payload": outbound_payload,
                        },
                    )
                    return {
                        "type": "pending",
                        "id": cmd_id,
                        "device_id": target_id,
                        "status": "pending",
                        "detail": "Dispatched to peer; awaiting ACK.",
                    }
            elif is_cross_device:
                detail = f"Target peer '{target_entry['name']}' is offline."
                self.emit_log("ERR", detail)
                return self.emit_ack(cmd_id, target_id, "error", detail, source_ws)

        # Local execution on the bridge host
        status, detail = self._execute_local_host_action(
            clean_text,
            lower,
            resolved_action,
            matched_key,
            keyword_apps,
            origin_id,
            source_ws,
        )
        return self.emit_ack(cmd_id, self.host_device_id, status, detail, source_ws)

    def _execute_local_host_action(
        self,
        clean: str,
        lower: str,
        action: str,
        matched_key: Optional[str],
        keyword_apps: Dict[str, Any],
        origin_id: str,
        source_ws: Optional[WebSocket],
    ) -> tuple[str, str]:
        # OS-native lock/unlock flow (never stores raw PINs or passwords)
        if action == "cross_unlock":
            if lower.startswith("lock") and platform.system() == "Windows":
                try:
                    import ctypes
                    ok = bool(ctypes.windll.user32.LockWorkStation())
                    detail = "OS workstation lock invoked." if ok else "OS lock request declined."
                    status = "ok" if ok else "error"
                except Exception as exc:
                    status, detail = "error", f"OS lock error: {exc}"
            else:
                status = "denied"
                detail = "Cross-unlock requires OS-native auth or explicit local approval; no raw PINs/passwords stored."
            self.emit_log("SYS", detail)
            self.respond_for_origin(detail, origin_id, source_ws)
            return status, detail

        if action == "notify":
            msg = clean.split(" ", 1)[1].strip() if lower.startswith(("notify ", "alert ")) and " " in clean else clean
            self.emit_log("JRV", msg)
            self.respond_for_origin(msg, origin_id, source_ws)
            return "ok", msg

        if matched_key:
            targets = keyword_apps.get(matched_key) or []
            launched, skipped = [], []
            for app_target in targets:
                if _is_process_running(app_target):
                    skipped.append(os.path.basename(app_target))
                    continue
                res_item = self.mode_engine.launch_target(app_target)
                launched.append(res_item)
            summary = f"[{matched_key}] " + " | ".join(
                launched + [f"already running: {s}" for s in skipped]
            )
            self.emit_log("JRV", summary.strip())
            self.respond_for_origin(f"Launching {matched_key}.", origin_id, source_ws)
            return "ok", summary.strip()

        detected_mode = self._detect_mode_intent(clean)
        if detected_mode:
            prev_mode = self.config.settings.get("active_mode", "Normal")
            res = self.mode_engine.activate_mode(detected_mode, force=False)
            active = self.config.settings.get("active_mode", "Normal")
            if active != prev_mode:
                self.broadcast_threadsafe(
                    {
                        "type": "mode_changed",
                        "activeMode": active,
                        "message": res,
                        "timestamp": now_hms(),
                    }
                )
            else:
                self.emit_log("MOD", res)
            self.respond_for_origin(res, origin_id, source_ws)
            return "ok", res

        # Fast-path: VRAM unload
        if any(p in lower for p in ("unload model", "free vram", "unload vram", "clear vram")):
            res = self.brain.unload_model()
            self.emit_log("JRV", res)
            self.respond_for_origin(res, origin_id, source_ws)
            return "ok", res

        # Fast-path: System diagnostics
        if any(p in lower for p in ("system status", "status report", "check system")):
            res = str(self.system.get_system_status())
            self.emit_log("JRV", res)
            self.respond_for_origin(res, origin_id, source_ws)
            return "ok", res

        # Fast-path: Task add
        if any(lower.startswith(p) for p in ("add task ", "new task ", "remind me to ")):
            title = clean
            for prefix in ("add task ", "new task ", "remind me to "):
                if lower.startswith(prefix):
                    title = clean[len(prefix) :].strip()
                    break
            if not title:
                return "error", "Specify a task title."
            res = self.task_engine.add_task(title)
            self.broadcast_threadsafe(
                {
                    "type": "tasks_updated",
                    "tasks": self.task_engine.list_tasks(),
                    "message": res,
                    "timestamp": now_hms(),
                }
            )
            self.emit_log("JRV", res)
            self.respond_for_origin(res, origin_id, source_ws)
            return "ok", res

        # Fast-path: Task complete
        if any(lower.startswith(p) for p in ("complete task ", "finish task ", "mark task ", "done with ")):
            target_task = lower
            for prefix in ("complete task ", "finish task ", "mark task ", "done with "):
                if target_task.startswith(prefix):
                    target_task = target_task[len(prefix) :].strip()
                    break
            if not target_task:
                return "error", "Specify a task ID or keyword."
            res = self.task_engine.complete_task(target_task)
            self.broadcast_threadsafe(
                {
                    "type": "tasks_updated",
                    "tasks": self.task_engine.list_tasks(),
                    "message": res,
                    "timestamp": now_hms(),
                }
            )
            self.emit_log("JRV", res)
            self.respond_for_origin(res, origin_id, source_ws)
            return "ok", res

        # Fast-path: Allowlisted desktop app launch (multi-target)
        if action == "open_app" or lower.startswith(("open ", "launch ")):
            raw_target = (
                clean.split(" ", 1)[1].strip()
                if lower.startswith(("open ", "launch ")) and " " in clean
                else clean
            )
            targets = self._split_app_targets(raw_target)
            if not targets:
                return "error", "Specify an application target."
            results = []
            had_error = False
            for t in targets:
                if _is_process_running(t):
                    results.append(f"{t} already running")
                else:
                    launched_msg = self.mode_engine.launch_target(t)
                    if any(w in launched_msg.lower() for w in ("could not", "error", "warning")):
                        had_error = True
                    results.append(launched_msg)
            res = " | ".join(results)
            self.emit_log("ERR" if had_error else "JRV", res)
            self.respond_for_origin(res, origin_id, source_ws)
            return ("error" if had_error else "ok"), res

        # Mode Engine + Ollama Brain fallback
        reply = str(self.mode_engine.process_query(clean))
        self.emit_log("JRV", reply)
        self.respond_for_origin(reply, origin_id, source_ws)
        return "ok", reply

    def execute_command(
        self,
        text: str,
        target: Optional[str] = None,
        action: Optional[str] = None,
    ) -> str:
        res = self.execute_command_envelope(
            cmd_id=str(uuid.uuid4()),
            from_device_id=self.host_device_id,
            target_selector=target,
            action=action,
            payload={"text": text},
            source_ws=None,
        )
        return str(res.get("detail", ""))

    @staticmethod
    def _split_app_targets(raw_target: str) -> List[str]:
        normalized = raw_target.replace(" & ", ",").replace(" + ", ",").replace(" / ", ",")
        parts: List[str] = []
        for chunk in normalized.split(","):
            for piece in re.split(r"\s+and\s+", chunk, flags=re.IGNORECASE):
                cleaned = piece.strip().strip('"').strip("'")
                if cleaned:
                    parts.append(cleaned)
        return list(dict.fromkeys(parts))

    def set_mic_enabled(self, enabled: bool) -> None:
        self.mic_enabled = enabled
        self.broadcast_threadsafe({"type": "listening", "isListening": enabled})
        if not enabled:
            self._mic_stop_event.set()
            self.emit_log("SYS", "VOICE CAPTURE DISARMED")
            return

        ears = self._ensure_ears()
        if ears is None:
            self.mic_enabled = False
            self.broadcast_threadsafe({"type": "listening", "isListening": False})
            self.emit_log("ERR", "JarvisEars audio device unavailable on host.")
            return

        self._mic_stop_event.clear()
        if self._mic_thread and self._mic_thread.is_alive():
            return

        def _listen_loop() -> None:
            self.emit_log("SYS", "VOICE CAPTURE ARMED")
            while self.mic_enabled and not self._mic_stop_event.is_set():
                if self._is_speaking or time.monotonic() < self._speaking_cooldown_until:
                    time.sleep(0.12)
                    continue
                try:
                    transcript = ears.listen_command(stop_event=self._mic_stop_event)
                    if transcript and self.mic_enabled:
                        self.emit_log("CMD", transcript)
                        self.execute_command(transcript)
                except Exception as exc:
                    self.emit_log("ERR", f"Mic stream error: {exc}")
                    break
                time.sleep(0.1)
            self.mic_enabled = False
            self.broadcast_threadsafe({"type": "listening", "isListening": False})

        self._mic_thread = threading.Thread(target=_listen_loop, daemon=True)
        self._mic_thread.start()


runtime = JarvisBridgeRuntime()


async def telemetry_loop() -> None:
    psutil.cpu_percent(interval=None)
    while True:
        await asyncio.sleep(1.5)
        if runtime.clients:
            snap = await asyncio.to_thread(runtime.collect_telemetry)
            await runtime.broadcast({"type": "telemetry", "telemetry": snap})


async def registry_ttl_loop() -> None:
    while True:
        await asyncio.sleep(10.0)
        changed = runtime.cleanup_stale_peers()
        if changed and runtime.clients:
            await runtime.broadcast(
                {
                    "type": "devices_updated",
                    "devices": runtime.get_devices_payload(),
                    "timestamp": now_hms(),
                }
            )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    runtime.loop = asyncio.get_running_loop()
    t1 = asyncio.create_task(telemetry_loop())
    t2 = asyncio.create_task(registry_ttl_loop())
    try:
        yield
    finally:
        runtime.mic_enabled = False
        t1.cancel()
        t2.cancel()


app = FastAPI(
    title="J.A.R.V.I.S. Telemetry Bridge",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "ollamaOnline": runtime.brain.is_active,
        "model": runtime.brain.model,
        "activeMode": runtime.config.settings.get("active_mode", "Normal"),
        "registeredDevices": len(runtime.registry),
    }


@app.get("/api/state")
def get_state() -> Dict[str, Any]:
    return runtime.get_init_payload()


@app.get("/api/telemetry")
def get_telemetry() -> Dict[str, Any]:
    return runtime.collect_telemetry()


@app.get("/api/devices")
def get_devices() -> List[Dict[str, Any]]:
    return runtime.get_devices_payload()


@app.get("/api/tasks")
def get_tasks() -> List[Dict[str, Any]]:
    return runtime.task_engine.list_tasks()


@app.post("/api/tasks")
async def create_task(req: TaskCreateRequest) -> Dict[str, Any]:
    msg = runtime.task_engine.add_task(req.title)
    tasks = runtime.task_engine.list_tasks()
    await runtime.broadcast(
        {"type": "tasks_updated", "tasks": tasks, "message": msg, "timestamp": now_hms()}
    )
    return {"message": msg, "tasks": tasks}


@app.patch("/api/tasks/{task_id}")
async def patch_task(task_id: int, req: TaskPatchRequest) -> Dict[str, Any]:
    tasks = runtime.task_engine.list_tasks()
    target = next((t for t in tasks if int(t.get("id", -1)) == task_id), None)
    if target is None:
        raise HTTPException(status_code=404, detail="Task not found")
    target["status"] = "completed" if req.status == "completed" else "pending"
    runtime.task_engine.save_tasks()
    msg = f"Task #{task_id} set to {target['status']}."
    await runtime.broadcast(
        {"type": "tasks_updated", "tasks": tasks, "message": msg, "timestamp": now_hms()}
    )
    return {"message": msg, "tasks": tasks}


@app.delete("/api/tasks/{task_id}")
async def remove_task(task_id: int) -> Dict[str, Any]:
    msg = runtime.task_engine.delete_task(task_id)
    tasks = runtime.task_engine.list_tasks()
    await runtime.broadcast(
        {"type": "tasks_updated", "tasks": tasks, "message": msg, "timestamp": now_hms()}
    )
    return {"message": msg, "tasks": tasks}


@app.get("/api/settings")
def get_settings() -> Dict[str, Any]:
    return runtime.config.settings


@app.post("/api/settings")
async def save_settings(new_settings: Dict[str, Any]) -> Dict[str, Any]:
    devices_patch = new_settings.pop("devices", None)
    if isinstance(devices_patch, dict):
        runtime.apply_device_overrides(devices_patch)
    runtime.config.settings.update(new_settings)
    runtime.config.save_settings()
    runtime.brain.model = runtime.config.settings.get("ollama_model", runtime.brain.model)
    await runtime.broadcast(
        {
            "type": "settings_updated",
            "settings": runtime.config.settings,
            "message": "SETTINGS SAVED TO JARVIS_SETTINGS.JSON",
            "timestamp": now_hms(),
        }
    )
    await runtime.broadcast(
        {
            "type": "devices_updated",
            "devices": runtime.get_devices_payload(),
            "timestamp": now_hms(),
        }
    )
    return runtime.config.settings


@app.post("/api/mode/{mode_name}")
async def set_mode_rest(mode_name: str) -> Dict[str, Any]:
    res = await asyncio.to_thread(runtime.mode_engine.activate_mode, mode_name)
    active = runtime.config.settings.get("active_mode", "Normal")
    await runtime.broadcast(
        {
            "type": "mode_changed",
            "activeMode": active,
            "message": res,
            "timestamp": now_hms(),
        }
    )
    return {"activeMode": active, "message": res}


@app.post("/api/command")
async def post_command(req: CommandRequest) -> Dict[str, Any]:
    reply = await asyncio.to_thread(
        runtime.execute_command, req.text, req.target, req.action
    )
    return {"reply": reply}


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    await websocket.accept()
    runtime.clients.add(websocket)
    try:
        init_payload = await asyncio.to_thread(runtime.get_init_payload)
        await websocket.send_text(json.dumps(init_payload))

        while True:
            raw = await websocket.receive_text()
            payload = json.loads(raw)
            if isinstance(payload, str):
                payload = json.loads(payload)
            if not isinstance(payload, dict):
                continue
            msg_type = payload.get("type")

            if msg_type == "list_apps":
                await websocket.send_text(
                    json.dumps({"type": "apps_list", "apps": list_installed_apps()})
                )
                continue

            if msg_type == "list_devices":
                await websocket.send_text(
                    json.dumps(
                        {
                            "type": "devices_updated",
                            "devices": runtime.get_devices_payload(),
                            "timestamp": now_hms(),
                        }
                    )
                )
                continue

            if msg_type == "register":
                if runtime.pairing_token:
                    provided = str(payload.get("pairing_token") or "")
                    if not hmac.compare_digest(provided, runtime.pairing_token):
                        await websocket.send_text(
                            json.dumps(
                                {
                                    "type": "error",
                                    "message": "Pairing token rejected.",
                                    "timestamp": now_hms(),
                                }
                            )
                        )
                        continue
                runtime.register_peer(
                    websocket=websocket,
                    device_id=str(payload.get("device_id", "")),
                    name=str(payload.get("name", "")),
                    role=str(payload.get("role", "other")),
                    platform_str=str(payload.get("platform", "")),
                    allow=payload.get("allow"),
                )
                await runtime.broadcast(
                    {
                        "type": "devices_updated",
                        "devices": runtime.get_devices_payload(),
                        "timestamp": now_hms(),
                    }
                )
                continue

            if msg_type == "heartbeat":
                dev_id = str(payload.get("device_id", ""))
                runtime.touch_peer_heartbeat(websocket, dev_id)
                await runtime.broadcast(
                    {
                        "type": "devices_updated",
                        "devices": runtime.get_devices_payload(),
                        "timestamp": now_hms(),
                    }
                )
                continue

            if msg_type == "device_ping":
                target_id = str(payload.get("device_id", runtime.host_device_id)).strip()
                target_entry = runtime.registry.get(target_id)
                if not target_entry:
                    await websocket.send_text(
                        json.dumps(
                            {
                                "type": "device_pong",
                                "device_id": target_id,
                                "ok": False,
                                "message": f"Peer '{target_id}' not registered.",
                                "timestamp": now_hms(),
                            }
                        )
                    )
                elif target_entry.get("is_host"):
                    target_entry["online"] = True
                    target_entry["last_heartbeat"] = now_hms()
                    target_entry["last_heartbeat_ts"] = time.monotonic()
                    target_entry["last_ping_ms"] = 0
                    await websocket.send_text(
                        json.dumps(
                            {
                                "type": "device_pong",
                                "device_id": target_id,
                                "ok": True,
                                "latencyMs": 0,
                                "timestamp": now_hms(),
                            }
                        )
                    )
                    await runtime.broadcast(
                        {
                            "type": "devices_updated",
                            "devices": runtime.get_devices_payload(),
                            "timestamp": now_hms(),
                        }
                    )
                else:
                    target_ws = runtime.device_sockets.get(target_id)
                    if target_ws is None:
                        await websocket.send_text(
                            json.dumps(
                                {
                                    "type": "device_pong",
                                    "device_id": target_id,
                                    "ok": False,
                                    "message": f"'{target_entry['name']}' is offline.",
                                    "timestamp": now_hms(),
                                }
                            )
                        )
                    else:
                        runtime._pending_pings[target_id] = (websocket, time.monotonic())
                        await runtime.send_to_client(
                            target_ws,
                            {
                                "type": "device_ping",
                                "device_id": target_id,
                                "timestamp": now_hms(),
                            },
                        )
                continue

            if msg_type == "device_pong":
                pong_dev = runtime.touch_peer_heartbeat(
                    websocket, str(payload.get("device_id", ""))
                )
                if pong_dev:
                    pending = runtime._pending_pings.pop(pong_dev, None)
                    if pending is not None:
                        requester_ws, sent_at = pending
                        latency_ms = max(0, int((time.monotonic() - sent_at) * 1000))
                        runtime.registry[pong_dev]["last_ping_ms"] = latency_ms
                        await runtime.send_to_client(
                            requester_ws,
                            {
                                "type": "device_pong",
                                "device_id": pong_dev,
                                "ok": True,
                                "latencyMs": latency_ms,
                                "timestamp": now_hms(),
                            },
                        )
                    await runtime.broadcast(
                        {
                            "type": "devices_updated",
                            "devices": runtime.get_devices_payload(),
                            "timestamp": now_hms(),
                        }
                    )
                continue

            if msg_type == "ack":
                cmd_id = str(payload.get("id", "")).strip()
                ack_dev = str(payload.get("device_id", "")).strip()
                ack_status = str(payload.get("status", "ok")).strip().lower()
                if ack_status not in ("ok", "denied", "error"):
                    ack_status = "error"
                ack_detail = str(payload.get("detail", "")).strip()
                pending_ack = runtime._pending_acks.pop(cmd_id, None)
                ack_msg = {
                    "type": "ack",
                    "id": cmd_id,
                    "device_id": ack_dev,
                    "status": ack_status,
                    "detail": ack_detail,
                    "timestamp": now_hms(),
                }
                if pending_ack is not None:
                    origin_ws, _tid, _act, _ts = pending_ack
                    if origin_ws is not None:
                        await runtime.send_to_client(origin_ws, ack_msg)
                else:
                    await runtime.broadcast(ack_msg)
                continue

            if msg_type == "command":
                cmd_id = str(payload.get("id") or uuid.uuid4())
                from_id = str(
                    payload.get("from")
                    or runtime.socket_device_ids.get(websocket)
                    or runtime.host_device_id
                )
                target_sel = payload.get("target")
                target_str = str(target_sel).strip() if target_sel is not None else None
                action_val = payload.get("action")
                action_str = str(action_val).strip() if action_val is not None else None
                cmd_payload = payload.get("payload")
                if not isinstance(cmd_payload, dict):
                    cmd_payload = {"text": str(payload.get("text", ""))}
                threading.Thread(
                    target=runtime.execute_command_envelope,
                    args=(cmd_id, from_id, target_str, action_str, cmd_payload, websocket),
                    daemon=True,
                ).start()

            elif msg_type == "set_mode":
                mode_name = str(payload.get("mode", "Normal"))
                prev_mode = runtime.config.settings.get("active_mode", "Normal")
                res = await asyncio.to_thread(
                    runtime.mode_engine.activate_mode, mode_name, False
                )
                active = runtime.config.settings.get("active_mode", "Normal")
                if active != prev_mode:
                    await runtime.broadcast(
                        {
                            "type": "mode_changed",
                            "activeMode": active,
                            "message": res,
                            "timestamp": now_hms(),
                        }
                    )

            elif msg_type == "toggle_mic":
                enabled = bool(payload.get("enabled", False))
                runtime.set_mic_enabled(enabled)

            elif msg_type == "unload_vram":
                res = await asyncio.to_thread(runtime.brain.unload_model)
                runtime.emit_log("JRV", res)
                runtime.speak_async(res)

            elif msg_type == "task_action":
                action = payload.get("action")
                tasks = runtime.task_engine.list_tasks()
                info = ""
                if action == "add":
                    title = str(payload.get("title", "")).strip()
                    if title:
                        info = runtime.task_engine.add_task(title)
                elif action == "toggle":
                    tid = int(payload.get("taskId", -1))
                    for t in tasks:
                        if int(t.get("id", -1)) == tid:
                            t["status"] = (
                                "pending" if t.get("status") == "completed" else "completed"
                            )
                            runtime.task_engine.save_tasks()
                            info = f"Task #{tid} marked {t['status']}."
                            break
                elif action == "delete":
                    tid = int(payload.get("taskId", -1))
                    info = runtime.task_engine.delete_task(tid)

                await runtime.broadcast(
                    {
                        "type": "tasks_updated",
                        "tasks": runtime.task_engine.list_tasks(),
                        "message": info,
                        "timestamp": now_hms(),
                    }
                )

            elif msg_type == "update_settings":
                new_cfg = payload.get("settings")
                if isinstance(new_cfg, dict):
                    devices_patch = new_cfg.pop("devices", None)
                    if isinstance(devices_patch, dict):
                        runtime.apply_device_overrides(devices_patch)
                    runtime.config.settings.update(new_cfg)
                    runtime.config.save_settings()
                    runtime.brain.model = runtime.config.settings.get(
                        "ollama_model", runtime.brain.model
                    )
                    await runtime.broadcast(
                        {
                            "type": "settings_updated",
                            "settings": runtime.config.settings,
                            "message": "SETTINGS SYNCED TO JARVIS_SETTINGS.JSON",
                            "timestamp": now_hms(),
                        }
                    )
                    await runtime.broadcast(
                        {
                            "type": "devices_updated",
                            "devices": runtime.get_devices_payload(),
                            "timestamp": now_hms(),
                        }
                    )

    except WebSocketDisconnect:
        disconnected_id = runtime.unregister_socket(websocket)
        if disconnected_id:
            await runtime.broadcast(
                {
                    "type": "devices_updated",
                    "devices": runtime.get_devices_payload(),
                    "timestamp": now_hms(),
                }
            )
    except Exception as exc:
        traceback.print_exc()
        disconnected_id = runtime.unregister_socket(websocket)
        if disconnected_id:
            await runtime.broadcast(
                {
                    "type": "devices_updated",
                    "devices": runtime.get_devices_payload(),
                    "timestamp": now_hms(),
                }
            )
        print(f"[BRIDGE] WebSocket error: {exc}")


if __name__ == "__main__":
    bridge_host = os.getenv("JARVIS_BRIDGE_HOST") or "0.0.0.0"
    bridge_port = int(os.getenv("JARVIS_BRIDGE_PORT") or "8765")
    print("==================================================")
    print(f"  J.A.R.V.I.S. // TELEMETRY BRIDGE (: {bridge_port})        ")
    print("==================================================")
    uvicorn.run(app, host=bridge_host, port=bridge_port, log_level="info")
