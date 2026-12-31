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
from jarvis_llm import llm_config_from_settings, verify_llm
from jarvis_modes import JarvisModeEngine
from jarvis_ollama import OllamaProvisioner, probe_ollama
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
VALID_ACTIONS = (
    "open_app",
    "notify",
    "spoken_task",
    "cross_unlock",
    "device_lock",
    "device_unlock",
)
DEFAULT_PEER_ALLOW = ["open_app", "notify"]
_SECRET_SETTING_KEYS = ("llm_api_key",)
DEVICE_TTL_SECONDS = 45.0
DEVICE_EVICT_SECONDS = 180.0
ACK_TIMEOUT_SECONDS = 12.0

_MOBILE_TARGET_PHRASES = (
    "on my mobile client",
    "on the mobile client",
    "on mobile client",
    "on my phone",
    "on the phone",
    "on phone",
    "on my mobile",
    "on the mobile",
    "on mobile",
    "on my android",
    "on the android",
    "on android",
    "on my handset",
    "on handset",
)
_DESKTOP_TARGET_PHRASES = (
    "on my laptop",
    "on the laptop",
    "on laptop",
    "on my pc",
    "on the pc",
    "on pc",
    "on my desktop",
    "on the desktop",
    "on desktop",
    "on my computer",
    "on the computer",
    "on computer",
    "on my windows",
    "on windows",
    "on host",
)
_SELF_TARGET_PHRASES = (
    "on this device",
    "on this screen",
    "on this phone",
    "on this laptop",
    "on this computer",
    "on this pc",
    "locally",
    "here",
)
_BOTH_TARGET_PHRASES = ("on both devices", "on both peers", "on both")
_APP_ALIAS_MAP = {
    "yt": "youtube",
    "you tube": "youtube",
    "vs code": "vscode",
    "visual studio code": "vscode",
    "google chrome": "chrome",
    "file explorer": "explorer",
    "files": "explorer",
    "command prompt": "cmd",
    "power shell": "powershell",
    "calc": "calculator",
    "system settings": "settings",
}


def _strip_outer_punct(text: str) -> str:
    return re.sub(r"^[,\s]+|[.,!?;:\s]+$", "", (text or "").strip()).strip()


def _normalize_app_name(raw_app: str) -> str:
    clean = _strip_outer_punct(raw_app).lower()
    clean = re.sub(r"^(?:the\s+|app\s+)", "", clean).strip()
    for phrase in (
        *_BOTH_TARGET_PHRASES,
        *_SELF_TARGET_PHRASES,
        *_MOBILE_TARGET_PHRASES,
        *_DESKTOP_TARGET_PHRASES,
    ):
        clean = re.sub(rf"\s+{re.escape(phrase)}$", "", clean, flags=re.IGNORECASE).strip()
    return _APP_ALIAS_MAP.get(clean, clean)


def _is_peer_state_question(lower: str) -> bool:
    if re.match(r"^(?:open|launch|start|lock|unlock|cross[\s\-]?unlock|notify|alert|mode|add\s+task|complete\s+task)\s+", lower):
        return False
    markers = (
        "connected",
        "online",
        "offline",
        "battery",
        "charging",
        "cpu",
        "ram",
        "memory",
        "mode is",
        "which mode",
        "what mode",
        "is locked",
        "is unlocked",
        "active window",
        "system status",
        "status",
        "peers",
        "which devices",
        "what devices",
        "connected devices",
        "list devices",
        "running on",
        "who is online",
    )
    return any(m in lower for m in markers)


def _get_active_window_title() -> str:
    if platform.system() != "Windows":
        return ""
    try:
        import ctypes
        user32 = ctypes.windll.user32
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return ""
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return ""
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        return buf.value.strip()[:80]
    except Exception:
        return ""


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


def _strip_secret_settings(raw_cfg: Dict[str, Any]) -> Dict[str, Any]:
    """Remove secret keys from settings payloads before persistence or broadcast."""
    out: Dict[str, Any] = {}
    for key, value in (raw_cfg or {}).items():
        lowered = str(key).lower()
        if lowered in _SECRET_SETTING_KEYS or lowered.endswith("_api_key") or lowered == "llm_key_present":
            continue
        out[key] = value
    return out


def sanitize_settings_for_client(settings: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Return a client-safe copy of settings with API keys stripped."""
    source = settings or {}
    clean: Dict[str, Any] = json.loads(json.dumps(source, default=str))
    for key in list(clean.keys()):
        lowered = str(key).lower()
        if lowered in _SECRET_SETTING_KEYS or lowered.endswith("_api_key"):
            clean.pop(key, None)
    clean["llm_key_present"] = bool(str(source.get("llm_api_key") or "").strip())
    return clean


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


class LlmVerifyRequest(BaseModel):
    provider: Optional[str] = None
    adapter: Optional[str] = None
    base_url: Optional[str] = None
    model: Optional[str] = None
    api_key: Optional[str] = None


class JarvisBridgeRuntime:
    def __init__(self) -> None:
        self.config = JarvisConfig()
        self.task_engine = TaskEngine(filename="tasks.json")
        self.system = JarvisSystem()
        model_name = self.config.settings.get("ollama_model") or os.getenv("JARVIS_OLLAMA_MODEL") or ""
        self.brain = JarvisBrain(
            task_engine=self.task_engine,
            model=model_name,
            cloud_config=llm_config_from_settings(self.config.settings),
        )
        self.mode_engine = JarvisModeEngine(self.config, self.system, self.brain)
        self.ollama_provisioner = OllamaProvisioner()
        self._ollama_provision_applied = False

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

    def public_settings(self) -> Dict[str, Any]:
        return sanitize_settings_for_client(self.config.settings)

    def refresh_llm_runtime(self) -> None:
        cfg = self.config.settings
        self.brain.model = str(cfg.get("ollama_model") or self.brain.model or "").strip()
        self.brain.set_cloud_config(llm_config_from_settings(cfg))
        if str(cfg.get("llm_provider") or "").strip().lower() == "ollama":
            self.brain.is_active = self.brain._check_connection()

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
            "mode": str(self.config.settings.get("active_mode", "Normal")),
            "battery": None,
            "charging": None,
            "cpu": None,
            "ram": None,
            "active_window": _get_active_window_title(),
            "status": "active",
            "locked": False,
        }

    def update_host_peer_state(self, snap: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        entry = self.registry.get(self.host_device_id)
        if not entry:
            return {}
        data = snap if snap is not None else self.collect_telemetry()
        entry["online"] = True
        entry["last_heartbeat"] = now_hms()
        entry["last_heartbeat_ts"] = time.monotonic()
        entry["mode"] = str(self.config.settings.get("active_mode", "Normal"))
        entry["cpu"] = data.get("cpuPercent")
        entry["ram"] = data.get("ramPercent")
        entry["battery"] = data.get("batteryPercent")
        entry["charging"] = data.get("powerPlugged")
        win_title = _get_active_window_title()
        if win_title:
            entry["active_window"] = win_title
            # Windows LockApp / LogonUI indicates locked screen heuristic
            if any(k in win_title.lower() for k in ("lock screen", "windows default lock screen")):
                entry["locked"] = True
        entry["status"] = "locked" if entry.get("locked") else "active"
        return data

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

    def _apply_peer_state_fields(self, entry: Dict[str, Any], state: Optional[Dict[str, Any]]) -> None:
        if not isinstance(state, dict):
            return
        if state.get("mode") is not None:
            entry["mode"] = str(state["mode"])
        if "battery" in state and (state["battery"] is None or isinstance(state["battery"], (int, float))):
            entry["battery"] = round(float(state["battery"]), 0) if state["battery"] is not None else None
        if "charging" in state and (state["charging"] is None or isinstance(state["charging"], bool)):
            entry["charging"] = state["charging"]
        if "cpu" in state and (state["cpu"] is None or isinstance(state["cpu"], (int, float))):
            entry["cpu"] = round(float(state["cpu"]), 1) if state["cpu"] is not None else None
        if "ram" in state and (state["ram"] is None or isinstance(state["ram"], (int, float))):
            entry["ram"] = round(float(state["ram"]), 1) if state["ram"] is not None else None
        if state.get("active_window") is not None:
            entry["active_window"] = str(state["active_window"])[:80]
        if state.get("status") is not None:
            entry["status"] = str(state["status"])[:40]
        if "locked" in state and (state["locked"] is None or isinstance(state["locked"], bool)):
            entry["locked"] = state["locked"]

    def register_peer(
        self,
        websocket: WebSocket,
        device_id: str,
        name: str = "",
        role: str = "other",
        platform_str: str = "",
        allow: Optional[Any] = None,
        state: Optional[Dict[str, Any]] = None,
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
            "mode": existing.get("mode", "Normal"),
            "battery": existing.get("battery"),
            "charging": existing.get("charging"),
            "cpu": existing.get("cpu"),
            "ram": existing.get("ram"),
            "active_window": existing.get("active_window", ""),
            "status": existing.get("status", "active"),
            "locked": existing.get("locked", False),
        }
        self._apply_peer_state_fields(entry, state)
        self.registry[clean_id] = entry
        return entry

    def touch_peer_heartbeat(
        self,
        websocket: WebSocket,
        device_id: str = "",
        state: Optional[Dict[str, Any]] = None,
    ) -> Optional[str]:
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
        self._apply_peer_state_fields(entry, state)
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
                "mode": entry.get("mode", "Normal"),
                "battery": entry.get("battery"),
                "charging": entry.get("charging"),
                "cpu": entry.get("cpu"),
                "ram": entry.get("ram"),
                "active_window": entry.get("active_window", ""),
                "status": entry.get("status", "active" if entry.get("online") else "offline"),
                "locked": entry.get("locked", False),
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
            "desktop client": "desktop",
            "pc": "desktop",
            "laptop": "desktop",
            "computer": "desktop",
            "windows": "desktop",
            "host": "desktop",
            "mobile": "mobile",
            "mobile client": "mobile",
            "phone": "mobile",
            "android": "mobile",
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
        snap = self.collect_telemetry()
        self.update_host_peer_state(snap)
        return {
            "type": "init_state",
            "activeMode": self.config.settings.get("active_mode", "Normal"),
            "settings": self.public_settings(),
            "tasks": self.task_engine.list_tasks(),
            "devices": self.get_devices_payload(),
            "telemetry": snap,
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

    def emit_log(
        self,
        level: str,
        message: str,
        target_ws: Optional[WebSocket] = None,
    ) -> None:
        payload = {
            "type": "log",
            "level": level,
            "message": message,
            "timestamp": now_hms(),
        }
        # Conversation logs stay local to the requesting device.
        if target_ws is not None:
            self.send_to_client_threadsafe(target_ws, payload)
        elif level not in ("CMD", "JRV"):
            self.broadcast_threadsafe(payload)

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
        norm_explicit = (explicit_action or "").strip().lower()
        if norm_explicit in ("device_lock", "device_unlock", "cross_unlock", "notify", "open_app"):
            return norm_explicit
        if re.match(r"^(?:cross[\s\-]?)?unlock(?:\s|$)", lower):
            return "device_unlock"
        if re.match(r"^lock(?:\s|$)", lower):
            return "device_lock"
        if lower.startswith(("notify ", "alert ", "ping ")):
            return "notify"
        if lower.startswith(("open ", "launch ", "start ")):
            return "open_app"
        return "spoken_task"

    def _resolve_both_targets(self, origin_device_id: str) -> List[str]:
        """Return unique online targets representing both roles (preferring host for desktop)."""
        selected: List[str] = []
        for desired_role in ("desktop", "mobile"):
            cid = self._find_peer_by_selector(desired_role)
            if cid and cid not in selected:
                selected.append(cid)
        if not selected:
            for dev_id, entry in self.registry.items():
                if entry.get("online") and dev_id not in selected:
                    selected.append(dev_id)
        if not selected:
            selected.append(origin_device_id)
        return selected

    def _parse_targets_from_text(
        self,
        raw_text: str,
        origin_device_id: str,
        explicit_target: Optional[str] = None,
    ) -> tuple[List[str], str, bool, Optional[str]]:
        """
        Shared natural-language target parser.
        NL target phrases in text ALWAYS override target_selector/default TARGET: LOCAL.
        Returns (target_device_ids, cleaned_command, is_explicitly_targeted, normalized_app).
        """
        cleaned = _strip_outer_punct(raw_text)
        cleaned = re.sub(
            r"^(?:(?:hey|ok|okay|yo)\s+jarvis|jarvis)[,\s]+",
            "",
            cleaned,
            flags=re.IGNORECASE,
        )
        cleaned = re.sub(
            r"^(?:please|can you|could you|would you)\s+",
            "",
            cleaned,
            flags=re.IGNORECASE,
        )
        cleaned = _strip_outer_punct(cleaned)
        lower_init = cleaned.lower()
        is_question = _is_peer_state_question(lower_init)

        matched_targets: Optional[List[str]] = None
        is_explicit = False

        if not is_question:
            # 1. Dynamic registered peer names (supports multi-word labels like "Mobile Client")
            peer_phrases: List[tuple[str, str]] = []
            for dev_id, entry in self.registry.items():
                name = str(entry.get("name") or "").strip()
                if len(name) >= 2:
                    for prep in ("on my ", "on the ", "on "):
                        peer_phrases.append((f"{prep}{name}", dev_id))
            peer_phrases.sort(key=lambda item: len(item[0]), reverse=True)

            for phrase, dev_id in peer_phrases:
                ms = re.match(
                    rf"^(.+?)\s+{re.escape(phrase)}$",
                    cleaned,
                    flags=re.IGNORECASE,
                )
                if ms and ms.group(1).strip():
                    cleaned = _strip_outer_punct(ms.group(1))
                    matched_targets = [dev_id]
                    is_explicit = dev_id != origin_device_id
                    break
                mp = re.match(
                    rf"^{re.escape(phrase)}[,:\s]+(.+)$",
                    cleaned,
                    flags=re.IGNORECASE,
                )
                if mp and mp.group(1).strip():
                    cleaned = _strip_outer_punct(mp.group(1))
                    matched_targets = [dev_id]
                    is_explicit = dev_id != origin_device_id
                    break

        if matched_targets is None and not is_question:
            # 2. Both / self / mobile / desktop aliases (longest phrase first)
            alias_groups = (
                ("both", _BOTH_TARGET_PHRASES),
                ("local", _SELF_TARGET_PHRASES),
                ("mobile", _MOBILE_TARGET_PHRASES),
                ("desktop", _DESKTOP_TARGET_PHRASES),
            )
            for kind, phrases in alias_groups:
                hit = None
                for phrase in sorted(phrases, key=len, reverse=True):
                    ms = re.match(
                        rf"^(.+?)\s+{re.escape(phrase)}$",
                        cleaned,
                        flags=re.IGNORECASE,
                    )
                    if ms and ms.group(1).strip():
                        hit = (phrase, ms.group(1))
                        break
                    mp = re.match(
                        rf"^{re.escape(phrase)}[,:\s]+(.+)$",
                        cleaned,
                        flags=re.IGNORECASE,
                    )
                    if mp and mp.group(1).strip():
                        hit = (phrase, mp.group(1))
                        break
                if hit:
                    cleaned = _strip_outer_punct(hit[1])
                    if kind == "both":
                        matched_targets = self._resolve_both_targets(origin_device_id)
                        is_explicit = True
                    elif kind == "local":
                        matched_targets = [origin_device_id]
                        is_explicit = False
                    else:
                        resolved = self._find_peer_by_selector(kind)
                        if resolved:
                            matched_targets = [resolved]
                            is_explicit = resolved != origin_device_id
                        else:
                            matched_targets = [kind]
                            is_explicit = True
                    break

        if matched_targets is None:
            # 3. Direct lock/unlock noun targeting: "lock my laptop", "unlock phone", "lock both devices"
            m_lock = re.match(
                r"^(?:cross[\s\-]?)?(un)?lock\s+(?:the\s+|my\s+)?(.+)$",
                cleaned,
                flags=re.IGNORECASE,
            )
            if m_lock:
                noun = _strip_outer_punct(m_lock.group(2)).lower()
                if noun in ("both", "both devices", "both peers"):
                    matched_targets = self._resolve_both_targets(origin_device_id)
                    cleaned = "unlock" if m_lock.group(1) else "lock"
                    is_explicit = True
                elif noun in ("this device", "this phone", "this laptop", "this pc", "here", "me", "screen"):
                    matched_targets = [origin_device_id]
                    cleaned = "unlock" if m_lock.group(1) else "lock"
                    is_explicit = False
                else:
                    resolved = self._find_peer_by_selector(noun)
                    if resolved:
                        matched_targets = [resolved]
                        cleaned = "unlock" if m_lock.group(1) else "lock"
                        is_explicit = resolved != origin_device_id

        # 4. If no NL target phrase was present, honor explicit envelope selector
        if matched_targets is None:
            sel = (explicit_target or "").strip()
            sel_lower = sel.lower()
            if sel_lower == "both":
                matched_targets = self._resolve_both_targets(origin_device_id)
                is_explicit = True
            elif sel_lower in ("", "auto", "local") or is_question:
                matched_targets = [origin_device_id]
                is_explicit = False
            else:
                resolved = self._find_peer_by_selector(sel)
                if resolved:
                    matched_targets = [resolved]
                    is_explicit = resolved != origin_device_id
                else:
                    matched_targets = [sel]
                    is_explicit = True

        # Normalize "open/launch/start <app>" after target stripping
        normalized_app: Optional[str] = None
        m_open = re.match(r"^(?:open|launch|start)\s+(.+)$", cleaned, flags=re.IGNORECASE)
        if m_open and m_open.group(1).strip():
            normalized_app = _normalize_app_name(m_open.group(1))
            if normalized_app:
                cleaned = f"open {normalized_app}"

        return matched_targets, cleaned, is_explicit, normalized_app

    def _is_action_allowed(
        self,
        target_device_id: str,
        action: str,
        origin_device_id: Optional[str] = None,
    ) -> bool:
        entry = self.registry.get(target_device_id)
        if not entry:
            return False
        # Self lock/unlock request is always permitted (OS still enforces auth policy)
        if origin_device_id and target_device_id == origin_device_id and action in ("device_lock", "device_unlock"):
            return True
        allow = entry.get("allow")
        if not isinstance(allow, list):
            return False
        if action in ("device_lock", "device_unlock"):
            return action in allow or "cross_unlock" in allow
        return action in allow

    def _answer_peer_state_query(self, lower: str, origin_id: str) -> Optional[str]:
        """Answer live peer-state questions directly from the WebSocket registry without Ollama."""
        if not _is_peer_state_question(lower):
            return None

        # Ensure host telemetry is fresh before answering
        self.update_host_peer_state()
        peers = self.get_devices_payload()

        def _fmt_peer_summary(p: Dict[str, Any]) -> str:
            state_lbl = "online" if p.get("online") else "offline"
            bits = [f"{p['name']} ({p['role']}, {state_lbl})"]
            if p.get("mode"):
                bits.append(f"mode: {p['mode']}")
            if p.get("cpu") is not None:
                bits.append(f"CPU {p['cpu']:.0f}%")
            if p.get("ram") is not None:
                bits.append(f"RAM {p['ram']:.0f}%")
            if p.get("battery") is not None:
                chg = " charging" if p.get("charging") else ""
                bits.append(f"battery {p['battery']:.0f}%{chg}")
            if p.get("locked") is True:
                bits.append("locked")
            elif p.get("active_window"):
                bits.append(f"window: {p['active_window']}")
            return ", ".join(bits)

        # List all connected / registered peers
        if any(k in lower for k in ("what devices", "which devices", "connected devices", "list devices", "list peers", "who is online", "show peers")):
            if not peers:
                return "No devices are currently registered."
            return " | ".join(_fmt_peer_summary(p) for p in peers)

        # Determine if user asked about desktop or mobile peer
        ask_mobile = any(k in lower for k in ("phone", "mobile", "android", "handset"))
        ask_desktop = any(k in lower for k in ("laptop", "desktop", "pc", "computer", "windows", "host"))

        target_peer: Optional[Dict[str, Any]] = None
        if ask_mobile:
            pid = self._find_peer_by_selector("mobile")
            target_peer = next((p for p in peers if p["device_id"] == pid), None)
            if not target_peer:
                return "No mobile peer is currently registered."
        elif ask_desktop:
            pid = self._find_peer_by_selector("desktop")
            target_peer = next((p for p in peers if p["device_id"] == pid), None)
            if not target_peer:
                return "No desktop peer is currently registered."

        if target_peer:
            if any(k in lower for k in ("connected", "online", "offline")):
                status_word = "online and connected" if target_peer.get("online") else "offline"
                return f"{target_peer['name']} is {status_word} (last heartbeat {target_peer.get('last_heartbeat') or 'unknown'})."
            if "cpu" in lower:
                cpu = target_peer.get("cpu")
                return (
                    f"{target_peer['name']} CPU is at {cpu:.0f}%."
                    if cpu is not None
                    else f"{target_peer['name']} does not report CPU telemetry."
                )
            if "ram" in lower or "memory" in lower:
                ram = target_peer.get("ram")
                return (
                    f"{target_peer['name']} RAM is at {ram:.0f}%."
                    if ram is not None
                    else f"{target_peer['name']} does not report RAM telemetry."
                )
            if "battery" in lower or "charging" in lower:
                bat = target_peer.get("battery")
                if bat is None:
                    return f"{target_peer['name']} does not report battery level."
                chg = " (charging)" if target_peer.get("charging") else " (on battery)"
                return f"{target_peer['name']} battery is at {bat:.0f}%{chg}."
            if "mode" in lower:
                return f"{target_peer['name']} is in {target_peer.get('mode') or 'Normal'} mode."
            if "locked" in lower or "unlocked" in lower:
                lck = target_peer.get("locked")
                if lck is True:
                    return f"{target_peer['name']} reports locked."
                if lck is False:
                    return f"{target_peer['name']} reports unlocked/active."
                return f"{target_peer['name']} lock state is unavailable."
            if "active window" in lower or "running on" in lower:
                win = target_peer.get("active_window")
                return (
                    f"Active window on {target_peer['name']}: {win}."
                    if win
                    else f"{target_peer['name']} status is {target_peer.get('status') or 'active'}."
                )
            return _fmt_peer_summary(target_peer)

        if lower in ("status", "system status", "status report", "check system"):
            return str(self.system.get_system_status())

        return None

    def _dispatch_to_single_target(
        self,
        cmd_id: str,
        origin_id: str,
        target_id: str,
        clean_text: str,
        lower: str,
        resolved_action: str,
        is_explicit: bool,
        matched_key: Optional[str],
        keyword_apps: Dict[str, Any],
        normalized_app: Optional[str],
        payload: Dict[str, Any],
        source_ws: Optional[WebSocket],
    ) -> Dict[str, Any]:
        if target_id not in self.registry:
            detail = f"Target peer '{target_id}' is not registered."
            self.emit_log("ERR", detail, target_ws=source_ws)
            return self.emit_ack(cmd_id, target_id, "error", detail, source_ws)

        is_cross_device = target_id != origin_id
        target_entry = self.registry[target_id]

        if is_cross_device and is_explicit and target_entry.get("routing") != "TARGETED":
            detail = f"Denied: '{target_entry['name']}' routing is LOCAL (enable TARGETED in Devices tab)."
            self.emit_log("SYS", detail, target_ws=source_ws)
            return self.emit_ack(cmd_id, target_id, "denied", detail, source_ws)

        if not self._is_action_allowed(target_id, resolved_action, origin_device_id=origin_id):
            detail = f"Denied: action '{resolved_action}' disabled in '{target_entry['name']}' allowlist."
            self.emit_log("SYS", detail, target_ws=source_ws)
            return self.emit_ack(cmd_id, target_id, "denied", detail, source_ws)

        # Forward to non-host WebSocket peer
        if not target_entry.get("is_host", False) and (is_cross_device or source_ws is not None):
            peer_ws = self.device_sockets.get(target_id)
            if peer_ws is not None and (
                is_cross_device
                or resolved_action in ("open_app", "notify", "cross_unlock", "device_lock", "device_unlock")
            ):
                # Desktop browser running local open_app with no host target delegates to Python host bridge
                if (
                    not is_cross_device
                    and target_entry.get("role") == "desktop"
                    and resolved_action == "open_app"
                ):
                    pass
                # Desktop browser asking to lock/unlock itself delegates to Python host bridge
                elif (
                    not is_cross_device
                    and target_entry.get("role") == "desktop"
                    and resolved_action in ("device_lock", "device_unlock")
                ):
                    pass
                else:
                    msg_type = (
                        resolved_action
                        if resolved_action in ("device_lock", "device_unlock")
                        else "command"
                    )
                    outbound_payload = {
                        **payload,
                        "text": clean_text,
                        "app": normalized_app or str(payload.get("app") or "").strip(),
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
                            "type": msg_type,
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
                        "detail": f"Dispatched '{clean_text}' to '{target_entry['name']}'; awaiting ACK.",
                    }
            elif is_cross_device:
                detail = f"Target peer '{target_entry['name']}' is offline."
                self.emit_log("ERR", detail, target_ws=source_ws)
                return self.emit_ack(cmd_id, target_id, "error", detail, source_ws)

        # Execute on local bridge host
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

        if not raw_text and action not in ("device_lock", "device_unlock"):
            return self.emit_ack(
                cmd_id,
                from_device_id or self.host_device_id,
                "error",
                "Empty command payload.",
                source_ws,
            )

        if not raw_text:
            raw_text = "lock" if action == "device_lock" else "unlock"

        origin_id = (
            from_device_id
            if from_device_id in self.registry
            else self.host_device_id
        )
        target_ids, clean_text, is_explicit, normalized_app = self._parse_targets_from_text(
            raw_text, origin_id, target_selector
        )
        lower = clean_text.lower()

        # Peer-state Q&A always answers immediately from live registry before routing/Ollama
        qa_reply = self._answer_peer_state_query(lower, origin_id)
        if qa_reply is not None:
            self.emit_log("JRV", qa_reply, target_ws=source_ws)
            self.respond_for_origin(qa_reply, origin_id, source_ws)
            return self.emit_ack(cmd_id, self.host_device_id, "ok", qa_reply, source_ws)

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
        resolved_action = (
            "open_app"
            if matched_key
            else self._classify_action(lower, None if is_explicit else action)
        )
        if normalized_app and not matched_key:
            resolved_action = "open_app"

        # Fan-out for "on both" / "on both devices"
        if len(target_ids) > 1:
            results = []
            for idx, tid in enumerate(target_ids):
                sub_id = cmd_id if idx == 0 else f"{cmd_id}-{idx + 1}"
                res = self._dispatch_to_single_target(
                    sub_id,
                    origin_id,
                    tid,
                    clean_text,
                    lower,
                    resolved_action,
                    True,
                    matched_key,
                    keyword_apps,
                    normalized_app,
                    payload,
                    source_ws,
                )
                results.append(res)
            summary = f"Broadcast '{clean_text}' to {len(target_ids)} targets."
            return {
                "type": "ack",
                "id": cmd_id,
                "device_id": self.host_device_id,
                "status": "ok",
                "detail": summary,
                "results": results,
            }

        single_target = target_ids[0]
        return self._dispatch_to_single_target(
            cmd_id,
            origin_id,
            single_target,
            clean_text,
            lower,
            resolved_action,
            is_explicit,
            matched_key,
            keyword_apps,
            normalized_app,
            payload,
            source_ws,
        )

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
        if action in ("device_lock", "cross_unlock") and lower.startswith("lock"):
            if platform.system() == "Windows":
                try:
                    import ctypes
                    ok = bool(ctypes.windll.user32.LockWorkStation())
                    if ok:
                        host_entry = self.registry.get(self.host_device_id)
                        if host_entry:
                            host_entry["locked"] = True
                            host_entry["status"] = "locked"
                        self.broadcast_threadsafe(
                            {
                                "type": "devices_updated",
                                "devices": self.get_devices_payload(),
                                "timestamp": now_hms(),
                            }
                        )
                        status, detail = "ok", "Windows workstation locked via LockWorkStation()."
                    else:
                        status, detail = "error", "OS lock request declined."
                except Exception as exc:
                    status, detail = "error", f"OS lock error: {exc}"
            else:
                status = "denied"
                detail = "OS requires native agent for lock on this platform."
            self.emit_log("SYS", detail, target_ws=source_ws)
            self.respond_for_origin(detail, origin_id, source_ws)
            return status, detail

        if action in ("device_unlock", "cross_unlock"):
            # Optional native agent hook (Tauri / OS service) if configured
            native_hook = (os.getenv("JARVIS_NATIVE_UNLOCK_WEBHOOK") or "").strip()
            if native_hook:
                status = "denied"
                detail = "Native unlock hook configured but requires explicit local biometric/PIN approval; no raw credentials stored."
            else:
                status = "denied"
                detail = "OS requires native agent / biometric / PIN unlock (Windows blocks silent remote unlock)."
            self.emit_log("SYS", detail, target_ws=source_ws)
            self.respond_for_origin(detail, origin_id, source_ws)
            return status, detail

        if action == "notify":
            msg = clean.split(" ", 1)[1].strip() if lower.startswith(("notify ", "alert ")) and " " in clean else clean
            self.emit_log("JRV", msg, target_ws=source_ws)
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
            self.emit_log("JRV", summary.strip(), target_ws=source_ws)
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
                self.emit_log("MOD", res, target_ws=source_ws)
            self.respond_for_origin(res, origin_id, source_ws)
            return "ok", res

        # Fast-path: VRAM unload
        if any(p in lower for p in ("unload model", "free vram", "unload vram", "clear vram")):
            res = self.brain.unload_model()
            self.emit_log("JRV", res, target_ws=source_ws)
            self.respond_for_origin(res, origin_id, source_ws)
            return "ok", res

        # Fast-path: System diagnostics
        if any(p in lower for p in ("system status", "status report", "check system")):
            res = str(self.system.get_system_status())
            self.emit_log("JRV", res, target_ws=source_ws)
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
            self.emit_log("JRV", res, target_ws=source_ws)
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
            self.emit_log("JRV", res, target_ws=source_ws)
            self.respond_for_origin(res, origin_id, source_ws)
            return "ok", res

        # Fast-path: Allowlisted desktop app launch (multi-target)
        if action == "open_app" or lower.startswith(("open ", "launch ", "start ")):
            raw_target = (
                clean.split(" ", 1)[1].strip()
                if lower.startswith(("open ", "launch ", "start ")) and " " in clean
                else clean
            )
            targets = self._split_app_targets(raw_target)
            if not targets:
                return "error", "Specify an application target."
            results = []
            had_error = False
            web_skip_proc_check = {"youtube", "yt", "github", "spotify", "maps", "calendar", "settings"}
            for t in targets:
                norm_t = _normalize_app_name(t)
                if norm_t not in web_skip_proc_check and not re.match(r"^https?://", norm_t) and _is_process_running(norm_t):
                    results.append(f"{norm_t} already running")
                else:
                    launched_msg = self.mode_engine.launch_target(norm_t)
                    if any(w in launched_msg.lower() for w in ("could not", "error", "warning", "safeguard")):
                        had_error = True
                    results.append(launched_msg)
            res = " | ".join(results)
            self.emit_log("ERR" if had_error else "JRV", res, target_ws=source_ws)
            self.respond_for_origin(res, origin_id, source_ws)
            return ("error" if had_error else "ok"), res

        # Friendly local greetings/help before Ollama fallback
        # Wake-word / conversational greetings
        greet_norm = " ".join(re.sub(r"[^a-z\s']", " ", lower).split())
        if greet_norm in (
            "hi",
            "hello",
            "hey",
            "yo",
            "sup",
            "jarvis",
            "hey jarvis",
            "hi jarvis",
            "yo jarvis",
            "what's up",
            "are you there",
        ):
            host_entry = self.registry.get(self.host_device_id, {})
            online_count = sum(1 for d in self.registry.values() if d.get("online"))
            addr = self.mode_engine.address()
            llm_note = (
                f"LLM ready ({self.brain.model})."
                if self.brain.host and self.brain.is_active
                else "Ollama not set — peer Q&A, apps, modes, tasks, and lock are live."
            )
            reply = f"Online, {addr}. {host_entry.get('name', 'Host')} in {host_entry.get('mode', 'Normal')} mode, {online_count} peer(s) online. {llm_note}"
            self.emit_log("JRV", reply, target_ws=source_ws)
            self.respond_for_origin(reply, origin_id, source_ws)
            return "ok", reply

        if greet_norm == "help":
            reply = "Commands: open <app> [on phone|on laptop|on both] | lock [laptop|phone] | unlock [device] | mode <normal|gaming|productivity|batla> | is my phone connected? | laptop cpu | status | add task <title>"
            self.emit_log("JRV", reply, target_ws=source_ws)
            self.respond_for_origin(reply, origin_id, source_ws)
            return "ok", reply

        # Graceful fallback when JARVIS_OLLAMA_HOST is not configured
        if not self.brain.host:
            reply = "LLM offline — built-in commands & peer Q&A active."
            self.emit_log("JRV", reply, target_ws=source_ws)
            self.respond_for_origin(reply, origin_id, source_ws)
            return "ok", reply

        # Mode Engine + Ollama Brain fallback
        reply = str(self.mode_engine.process_query(clean))
        self.emit_log("JRV", reply, target_ws=source_ws)
        self.respond_for_origin(reply, origin_id, source_ws)
        return "ok", reply

    def execute_command(
        self,
        text: str,
        target: Optional[str] = None,
        action: Optional[str] = None,
        source_ws: Optional[WebSocket] = None,
    ) -> str:
        res = self.execute_command_envelope(
            cmd_id=str(uuid.uuid4()),
            from_device_id=self.host_device_id,
            target_selector=target,
            action=action,
            payload={"text": text},
            source_ws=source_ws,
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

    def set_mic_enabled(
        self,
        enabled: bool,
        origin_ws: Optional[WebSocket] = None,
    ) -> None:
        # Mic state is local to each device; never broadcast it to peer clients.
        self.mic_enabled = enabled
        if not enabled:
            self._mic_stop_event.set()
            self.emit_log("SYS", "VOICE CAPTURE DISARMED", target_ws=origin_ws)
            return

        ears = self._ensure_ears()
        if ears is None:
            self.mic_enabled = False
            self.emit_log("ERR", "JarvisEars audio device unavailable on host.", target_ws=origin_ws)
            return

        self._mic_stop_event.clear()
        if self._mic_thread and self._mic_thread.is_alive():
            return

        def _listen_loop() -> None:
            self.emit_log("SYS", "VOICE CAPTURE ARMED", target_ws=origin_ws)
            while self.mic_enabled and not self._mic_stop_event.is_set():
                if self._is_speaking or time.monotonic() < self._speaking_cooldown_until:
                    time.sleep(0.12)
                    continue
                try:
                    transcript = ears.listen_command(stop_event=self._mic_stop_event)
                    if transcript and self.mic_enabled:
                        self.emit_log("CMD", transcript, target_ws=origin_ws)
                        self.execute_command(transcript, source_ws=origin_ws)
                except Exception as exc:
                    self.emit_log("ERR", f"Mic stream error: {exc}", target_ws=origin_ws)
                    break
                time.sleep(0.1)
            self.mic_enabled = False

        self._mic_thread = threading.Thread(target=_listen_loop, daemon=True)
        self._mic_thread.start()


runtime = JarvisBridgeRuntime()


async def telemetry_loop() -> None:
    psutil.cpu_percent(interval=None)
    tick = 0
    while True:
        await asyncio.sleep(1.5)
        tick += 1
        if runtime.clients:
            snap = await asyncio.to_thread(runtime.collect_telemetry)
            runtime.update_host_peer_state(snap)
            await runtime.broadcast({"type": "telemetry", "telemetry": snap})
            if tick % 4 == 0:
                await runtime.broadcast(
                    {
                        "type": "devices_updated",
                        "devices": runtime.get_devices_payload(),
                        "timestamp": now_hms(),
                    }
                )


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
    return runtime.public_settings()


@app.post("/api/settings")
async def save_settings(new_settings: Dict[str, Any]) -> Dict[str, Any]:
    clean_incoming = dict(new_settings or {})
    clean_incoming.pop("llm_key_present", None)
    devices_patch = clean_incoming.pop("devices", None)
    if isinstance(devices_patch, dict):
        runtime.apply_device_overrides(devices_patch)
    runtime.config.settings.update(clean_incoming)
    runtime.config.save_settings()
    runtime.refresh_llm_runtime()
    await runtime.broadcast(
        {
            "type": "settings_updated",
            "settings": runtime.public_settings(),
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
    return runtime.public_settings()


@app.post("/api/llm/verify")
async def verify_llm_endpoint(req: LlmVerifyRequest) -> Dict[str, Any]:
    stored = llm_config_from_settings(runtime.config.settings)
    provider = (req.provider or stored.get("provider") or "custom").strip().lower()
    if req.api_key is not None and req.api_key != "":
        api_key = req.api_key.strip()
    elif provider == stored.get("provider"):
        api_key = stored.get("api_key", "")
    else:
        api_key = ""
    payload = {
        "provider": provider,
        "adapter": req.adapter or stored.get("adapter") or "",
        "base_url": req.base_url or stored.get("base_url") or "",
        "model": req.model or stored.get("model") or "",
        "api_key": api_key,
    }
    return await asyncio.to_thread(verify_llm, payload)


@app.get("/api/ollama/probe")
async def ollama_probe_endpoint() -> Dict[str, Any]:
    return await asyncio.to_thread(probe_ollama)


@app.post("/api/ollama/provision")
def start_ollama_provision() -> Dict[str, Any]:
    runtime._ollama_provision_applied = False
    return runtime.ollama_provisioner.start()


@app.get("/api/ollama/provision/status")
async def ollama_provision_status() -> Dict[str, Any]:
    snap = runtime.ollama_provisioner.snapshot()
    if snap.get("done") and not runtime._ollama_provision_applied:
        runtime._ollama_provision_applied = True
        model = str(snap.get("targetModel") or "qwen2.5:3b")
        runtime.config.settings["ollama_model"] = model
        runtime.config.settings["llm_provider"] = "ollama"
        runtime.config.settings["llm_model"] = model
        runtime.config.settings["llm_base_url"] = str(snap.get("host") or "")
        runtime.config.save_settings()
        await asyncio.to_thread(runtime.refresh_llm_runtime)
        await runtime.broadcast(
            {
                "type": "settings_updated",
                "settings": runtime.public_settings(),
                "message": "LOCAL OLLAMA READY",
                "timestamp": now_hms(),
            }
        )
    return snap


@app.post("/api/setup/reset")
async def reset_setup() -> Dict[str, Any]:
    for key in ("llm_provider", "llm_adapter", "llm_base_url", "llm_model", "llm_api_key"):
        runtime.config.settings[key] = ""
    runtime.config.save_settings()
    runtime.refresh_llm_runtime()
    await runtime.broadcast(
        {
            "type": "settings_updated",
            "settings": runtime.public_settings(),
            "message": "ONBOARDING RESET",
            "timestamp": now_hms(),
        }
    )
    return {"ok": True, "settings": runtime.public_settings()}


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
                    state=payload.get("state") if isinstance(payload.get("state"), dict) else None,
                )
                await runtime.broadcast(
                    {
                        "type": "devices_updated",
                        "devices": runtime.get_devices_payload(),
                        "timestamp": now_hms(),
                    }
                )
                continue

            if msg_type in ("heartbeat", "state_update"):
                dev_id = str(payload.get("device_id", ""))
                state_obj = payload.get("state") if isinstance(payload.get("state"), dict) else None
                runtime.touch_peer_heartbeat(websocket, dev_id, state=state_obj)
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
                # ACKs go only to the requesting device; never broadcast.
                continue

            if msg_type in ("command", "device_lock", "device_unlock"):
                cmd_id = str(payload.get("id") or uuid.uuid4())
                from_id = str(
                    payload.get("from")
                    or runtime.socket_device_ids.get(websocket)
                    or runtime.host_device_id
                )
                target_sel = payload.get("target")
                target_str = str(target_sel).strip() if target_sel is not None else None
                if msg_type in ("device_lock", "device_unlock"):
                    action_str = msg_type
                else:
                    action_val = payload.get("action")
                    action_str = str(action_val).strip() if action_val is not None else None
                cmd_payload = payload.get("payload")
                if not isinstance(cmd_payload, dict):
                    default_text = (
                        "lock"
                        if msg_type == "device_lock"
                        else "unlock"
                        if msg_type == "device_unlock"
                        else str(payload.get("text", ""))
                    )
                    cmd_payload = {"text": default_text}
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
                runtime.set_mic_enabled(enabled, origin_ws=websocket)

            elif msg_type == "unload_vram":
                res = await asyncio.to_thread(runtime.brain.unload_model)
                runtime.emit_log("JRV", res, target_ws=websocket)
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
                    # API keys are never accepted or broadcast over WebSocket.
                    new_cfg = _strip_secret_settings(new_cfg)
                    devices_patch = new_cfg.pop("devices", None)
                    if isinstance(devices_patch, dict):
                        runtime.apply_device_overrides(devices_patch)
                    runtime.config.settings.update(new_cfg)
                    runtime.config.save_settings()
                    runtime.refresh_llm_runtime()
                    await runtime.broadcast(
                        {
                            "type": "settings_updated",
                            "settings": runtime.public_settings(),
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
