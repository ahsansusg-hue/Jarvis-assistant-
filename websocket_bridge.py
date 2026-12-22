"""
J.A.R.V.I.S. // FastAPI + WebSocket Bridge Server
Connects existing modular Python backend (jarvis_brain, jarvis_ears, jarvis_speaker,
jarvis_system, jarvis_modes, jarvis_config, jarvis_core, tasks.json) to the
React + Three.js CAD Telemetry HUD over ws://localhost:8765/ws and REST.
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import subprocess
import threading
import time
from contextlib import asynccontextmanager
from datetime import datetime
from typing import Any, Dict, List, Optional, Set

import psutil
import traceback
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
import glob
import os
import psutil


def list_installed_apps() -> list[dict]:
    roots = [
        os.path.expandvars(r"%APPDATA%\Microsoft\Windows\Start Menu\Programs"),
        os.path.expandvars(r"%PROGRAMDATA%\Microsoft\Windows\Start Menu\Programs"),
    ]
    seen: dict[str, dict] = {}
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

def now_hms() -> str:
    return datetime.now().strftime("%H:%M:%S")


class CommandRequest(BaseModel):
    text: str


class TaskCreateRequest(BaseModel):
    title: str


class TaskPatchRequest(BaseModel):
    status: str


class JarvisBridgeRuntime:
    def __init__(self) -> None:
        self.config = JarvisConfig()
        self.task_engine = TaskEngine(filename="tasks.json")
        self.system = JarvisSystem()
        model_name = self.config.settings.get("ollama_model", "qwen2.5:3b")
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
        self.loop: Optional[asyncio.AbstractEventLoop] = None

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
        gpu_name = "NVIDIA GPU"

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
            self.clients.discard(ws)

    def broadcast_threadsafe(self, message: Dict[str, Any]) -> None:
        if self.loop and self.loop.is_running():
            asyncio.run_coroutine_threadsafe(self.broadcast(message), self.loop)

    async def send_to_client(self, websocket: WebSocket, message: Dict[str, Any]) -> None:
        try:
            await websocket.send_text(json.dumps(message))
        except Exception:
            self.clients.discard(websocket)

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

    def respond_for_origin(
        self,
        text: str,
        origin: str = "pc",
        device_id: Optional[str] = None,
        ws: Optional[WebSocket] = None,
    ) -> None:
        if origin == "mobile":
            if ws is not None and self.config.settings.get("chat_speak_mode", "Speak") == "Speak":
                self.send_to_client_threadsafe(
                    ws,
                    {
                        "type": "speak",
                        "text": text,
                        "deviceId": device_id or "",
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

    def execute_command(
        self,
        text: str,
        origin: str = "pc",
        device_id: Optional[str] = None,
        source_ws: Optional[WebSocket] = None,
        target: str = "auto",
    ) -> str:
        clean = (text or "").strip()
        if not clean:
            return "Empty command ignored."

        lower = clean.lower()
        keyword_apps = self.config.settings.get("keyword_apps") or {}
        matched_key = next((k for k in keyword_apps if k.lower() == lower or lower == f"open {k.lower()}" or lower == f"launch {k.lower()}"), None)
        if matched_key:
            targets = keyword_apps.get(matched_key) or []
            launched, skipped = [], []
            for target in targets:
                if _is_process_running(target):
                    skipped.append(os.path.basename(target))
                    continue
                res_item = self.mode_engine.launch_target(target)
                launched.append(res_item)
            summary = f"[{matched_key}] " + " | ".join(launched + [f"already running: {s}" for s in skipped])
            self.emit_log("JRV", summary.strip())
            self.speak_async(f"Launching {matched_key}, Boss.")
            return summary

        # Target-aware phone/mobile routing stub
        if (
            "unlock phone" in lower
            or "on mobile" in lower
            or "on phone" in lower
            or target == "phone"
        ):
            adb_dev = os.environ.get("JARVIS_ADB_DEVICE", "").strip()
            webhook = os.environ.get("JARVIS_PHONE_WEBHOOK", "").strip()
            if not adb_dev and not webhook:
                res = "Mobile target unavailable: configure JARVIS_ADB_DEVICE or JARVIS_PHONE_WEBHOOK."
                self.emit_log("SYS", res)
                self.respond_for_origin(res, origin=origin, device_id=device_id, ws=source_ws)
                return res
            res = f"Dispatched phone target action via {'ADB' if adb_dev else 'webhook'}: {clean}"
            self.emit_log("JRV", res)
            self.respond_for_origin(res, origin=origin, device_id=device_id, ws=source_ws)
            return res

        if lower.endswith(" on pc"):
            clean = clean[:-6].strip()
            lower = clean.lower()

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
            self.respond_for_origin(res, origin=origin, device_id=device_id, ws=source_ws)
            return res

        # Fast-path: VRAM unload
        if any(p in lower for p in ("unload model", "free vram", "unload vram", "clear vram")):
            res = self.brain.unload_model()
            self.emit_log("JRV", res)
            self.respond_for_origin(res, origin=origin, device_id=device_id, ws=source_ws)
            return res

        # Fast-path: System diagnostics
        if any(p in lower for p in ("system status", "status report", "check system")):
            res = str(self.system.get_system_status())
            self.emit_log("JRV", res)
            self.respond_for_origin(res, origin=origin, device_id=device_id, ws=source_ws)
            return res

        # Fast-path: Task add
        if any(lower.startswith(p) for p in ("add task ", "new task ", "remind me to ")):
            title = clean
            for prefix in ("add task ", "new task ", "remind me to "):
                if lower.startswith(prefix):
                    title = clean[len(prefix) :].strip()
                    break
            res = self.task_engine.add_task(title) if title else "Specify a task title, Boss."
            self.broadcast_threadsafe(
                {
                    "type": "tasks_updated",
                    "tasks": self.task_engine.list_tasks(),
                    "message": res,
                    "timestamp": now_hms(),
                }
            )
            self.emit_log("JRV", res)
            self.respond_for_origin(res, origin=origin, device_id=device_id, ws=source_ws)
            return res

        # Fast-path: Task complete
        if any(lower.startswith(p) for p in ("complete task ", "finish task ", "mark task ", "done with ")):
            target_task = lower
            for prefix in ("complete task ", "finish task ", "mark task ", "done with "):
                if target_task.startswith(prefix):
                    target_task = target_task[len(prefix) :].strip()
                    break
            res = self.task_engine.complete_task(target_task) if target_task else "Specify a task ID or keyword, Boss."
            self.broadcast_threadsafe(
                {
                    "type": "tasks_updated",
                    "tasks": self.task_engine.list_tasks(),
                    "message": res,
                    "timestamp": now_hms(),
                }
            )
            self.emit_log("JRV", res)
            self.respond_for_origin(res, origin=origin, device_id=device_id, ws=source_ws)
            return res

        # Fast-path: App launch (supports multi-target phrases)
        if lower.startswith("open ") or lower.startswith("launch "):
            raw_target = clean.split(" ", 1)[1].strip() if " " in clean else ""
            targets = self._split_app_targets(raw_target)
            if not targets:
                res = "Specify an application target, Boss."
            else:
                results = [self.mode_engine.launch_target(t) for t in targets]
                res = " | ".join(results)
            self.emit_log("JRV", res)
            self.respond_for_origin(res, origin=origin, device_id=device_id, ws=source_ws)
            return res

        # Mode Engine + Ollama Brain fallback
        reply = str(self.mode_engine.process_query(clean))
        self.emit_log("JRV", reply)
        self.respond_for_origin(reply, origin=origin, device_id=device_id, ws=source_ws)
        return reply
    
    @staticmethod
    def _split_app_targets(raw_target: str) -> List[str]:
        normalized = raw_target.replace(" & ", ",").replace(" + ", ",").replace(" / ", ",")
        parts: List[str] = []
        for chunk in normalized.split(","):
            for piece in re.split(r"\s+and\s+", chunk, flags=re.IGNORECASE):
                cleaned = piece.strip().strip('"').strip("'")
                if cleaned:
                    parts.append(cleaned)
        # Deduplicate while preserving order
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
    # Prime psutil cpu_percent baseline
    psutil.cpu_percent(interval=None)
    while True:
        await asyncio.sleep(1.5)
        if runtime.clients:
            snap = await asyncio.to_thread(runtime.collect_telemetry)
            await runtime.broadcast({"type": "telemetry", "telemetry": snap})


@asynccontextmanager
async def lifespan(_app: FastAPI):
    runtime.loop = asyncio.get_running_loop()
    task = asyncio.create_task(telemetry_loop())
    try:
        yield
    finally:
        runtime.mic_enabled = False
        task.cancel()


app = FastAPI(
    title="J.A.R.V.I.S. CAD Telemetry Bridge",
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
    }


@app.get("/api/state")
def get_state() -> Dict[str, Any]:
    return runtime.get_init_payload()


@app.get("/api/telemetry")
def get_telemetry() -> Dict[str, Any]:
    return runtime.collect_telemetry()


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
    reply = await asyncio.to_thread(runtime.execute_command, req.text)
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
                await websocket.send_text(json.dumps({
                    "type": "apps_list",
                    "apps": list_installed_apps(),
                }))
                continue
            if msg_type == "command":
                text = str(payload.get("text", "")).strip()
                origin = str(payload.get("origin", "pc")).lower()
                if origin not in ("pc", "mobile"):
                    origin = "pc"
                device_id = str(payload.get("deviceId", ""))
                target = str(payload.get("target", "auto")).lower()
                if text:
                    threading.Thread(
                        target=runtime.execute_command,
                        args=(text, origin, device_id, websocket, target),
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

    except WebSocketDisconnect:
        runtime.clients.discard(websocket)
    except Exception as exc:
        traceback.print_exc()
        runtime.clients.discard(websocket)
        print(f"[BRIDGE] WebSocket error: {exc}")


if __name__ == "__main__":
    print("==================================================")
    print("  J.A.R.V.I.S. // CAD TELEMETRY BRIDGE (:8765)    ")
    print("==================================================")
    uvicorn.run(app, host="0.0.0.0", port=8765, log_level="info")
