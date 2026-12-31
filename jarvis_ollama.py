"""Local Ollama probing and zero-touch provisioning.

Probe: GET http://127.0.0.1:11434/api/tags
Provision (background thread): install Ollama if missing, start the service,
pull the target model, and report crisp monochrome progress steps.
"""

from __future__ import annotations

import json
import os
import platform
import re
import shutil
import subprocess
import threading
import time
import urllib.request
from typing import Any, Dict, List, Optional

DEFAULT_OLLAMA_HOST = "http://127.0.0.1:11434"
TARGET_OLLAMA_MODEL = "qwen2.5:3b"
OLLAMA_WINDOWS_DOWNLOAD = "https://ollama.com/download/OllamaSetup.exe"


def _clean_host(host: Optional[str] = None) -> str:
    raw = (host or os.getenv("JARVIS_OLLAMA_HOST") or os.getenv("OLLAMA_HOST") or DEFAULT_OLLAMA_HOST).strip()
    if "://" not in raw:
        raw = f"http://{raw}"
    return raw.rstrip("/")


def probe_ollama(host: Optional[str] = None, timeout: float = 2.5) -> Dict[str, Any]:
    base = _clean_host(host)
    result: Dict[str, Any] = {
        "online": False,
        "host": base,
        "models": [],
        "targetModel": TARGET_OLLAMA_MODEL,
        "targetPresent": False,
        "error": "",
    }
    try:
        req = urllib.request.Request(f"{base}/api/tags", method="GET")
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status != 200:
                result["error"] = f"HTTP {resp.status}"
                return result
            data = json.loads(resp.read().decode("utf-8"))
        models: List[str] = []
        for item in data.get("models", []) or []:
            name = str(item.get("name") or item.get("model") or "").strip()
            if name and name not in models:
                models.append(name)
        result["online"] = True
        result["models"] = models
        result["targetPresent"] = any(
            m == TARGET_OLLAMA_MODEL or m.split(":")[0] == TARGET_OLLAMA_MODEL.split(":")[0]
            for m in models
        )
        return result
    except Exception as exc:
        result["error"] = str(exc)
        return result


def _find_ollama_binary() -> Optional[str]:
    found = shutil.which("ollama")
    if found and os.path.isfile(found):
        return found
    candidates: List[str] = []
    home = os.path.expanduser("~")
    if platform.system() == "Windows":
        local_app = os.getenv("LOCALAPPDATA") or os.path.join(home, "AppData", "Local")
        program_files = os.getenv("ProgramFiles") or r"C:\Program Files"
        candidates.extend(
            [
                os.path.join(local_app, "Programs", "Ollama", "ollama.exe"),
                os.path.join(program_files, "Ollama", "ollama.exe"),
            ]
        )
    elif platform.system() == "Darwin":
        candidates.extend(
            [
                "/Applications/Ollama.app/Contents/Resources/ollama",
                os.path.join(home, ".local", "bin", "ollama"),
            ]
        )
    else:
        candidates.extend(
            [
                "/usr/local/bin/ollama",
                "/usr/bin/ollama",
                os.path.join(home, ".local", "bin", "ollama"),
            ]
        )
    for path in candidates:
        if path and os.path.isfile(path):
            return path
    return None


class OllamaProvisioner:
    """Runs install -> start -> pull in a background thread with progress state."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._thread: Optional[threading.Thread] = None
        self._state: Dict[str, Any] = self._fresh_state()

    @staticmethod
    def _fresh_state() -> Dict[str, Any]:
        return {
            "status": "idle",
            "step": "idle",
            "message": "Waiting to start.",
            "percent": 0,
            "done": False,
            "error": "",
            "host": _clean_host(),
            "targetModel": TARGET_OLLAMA_MODEL,
            "models": [],
        }

    def snapshot(self) -> Dict[str, Any]:
        with self._lock:
            return dict(self._state)

    def is_running(self) -> bool:
        with self._lock:
            return self._state.get("status") == "running" and self._thread is not None and self._thread.is_alive()

    def _set(self, **fields: Any) -> None:
        with self._lock:
            self._state.update(fields)

    def start(self) -> Dict[str, Any]:
        with self._lock:
            if self._state.get("status") == "running" and self._thread is not None and self._thread.is_alive():
                return dict(self._state)
            self._state = self._fresh_state()
            self._state.update(
                {
                    "status": "running",
                    "step": "probe",
                    "message": "Probing local Ollama service...",
                    "percent": 5,
                }
            )
            self._thread = threading.Thread(target=self._run, daemon=True)
            self._thread.start()
            return dict(self._state)

    def _run(self) -> None:
        try:
            host = _clean_host()
            self._set(host=host)
            probe = probe_ollama(host)
            if probe.get("online"):
                models = probe.get("models") or []
                self._set(models=models, step="models", message="Ollama is online. Checking models...", percent=35)
                if not probe.get("targetPresent"):
                    binary = _find_ollama_binary() or "ollama"
                    self._pull_model(binary, host)
                else:
                    self._set(
                        status="done",
                        step="done",
                        message=f"Local core ready ({TARGET_OLLAMA_MODEL}).",
                        percent=100,
                        done=True,
                        models=models,
                    )
                self._finalize_models(host)
                return

            binary = _find_ollama_binary()
            if not binary:
                self._set(step="install", message="Installing Ollama...", percent=12)
                binary = self._install_ollama()
                if not binary:
                    raise RuntimeError(
                        "Ollama install could not be completed automatically. Install it from ollama.com and retry."
                    )
            else:
                self._set(step="install", message="Ollama binary found.", percent=25)

            self._set(step="start", message="Starting Ollama service...", percent=35)
            if not self._start_service(binary, host):
                raise RuntimeError("Ollama service did not respond after start.")

            self._set(step="models", message="Checking installed models...", percent=45)
            probe = probe_ollama(host)
            models = probe.get("models") or []
            if not probe.get("targetPresent"):
                self._pull_model(binary, host)
            else:
                self._set(percent=100)

            self._finalize_models(host)
        except Exception as exc:
            self._set(
                status="error",
                step="error",
                message=str(exc),
                error=str(exc),
                done=False,
            )

    def _finalize_models(self, host: str) -> None:
        final_probe = probe_ollama(host)
        models = final_probe.get("models") or []
        if not final_probe.get("online"):
            raise RuntimeError("Ollama service is not reachable after setup.")
        self._set(
            status="done",
            step="done",
            message=f"Local core ready ({TARGET_OLLAMA_MODEL}).",
            percent=100,
            done=True,
            error="",
            models=models,
            targetPresent=bool(final_probe.get("targetPresent")),
        )

    def _install_ollama(self) -> Optional[str]:
        system = platform.system()
        try:
            if system == "Windows":
                winget = shutil.which("winget")
                if winget:
                    self._set(message="Installing Ollama via winget...", percent=16)
                    res = subprocess.run(
                        [
                            winget,
                            "install",
                            "-e",
                            "--id",
                            "Ollama.Ollama",
                            "--silent",
                            "--accept-package-agreements",
                            "--accept-source-agreements",
                        ],
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        timeout=600,
                        check=False,
                    )
                    binary = _find_ollama_binary()
                    if binary:
                        return binary
                    if res.returncode == 0:
                        time.sleep(2)
                        binary = _find_ollama_binary()
                        if binary:
                            return binary
                self._set(message="Downloading Ollama installer...", percent=20)
                import tempfile

                installer_path = os.path.join(tempfile.gettempdir(), "JarvisOllamaSetup.exe")
                urllib.request.urlretrieve(OLLAMA_WINDOWS_DOWNLOAD, installer_path)
                self._set(message="Running Ollama installer...", percent=28)
                subprocess.run(
                    [installer_path, "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=900,
                    check=False,
                )
                time.sleep(2)
                return _find_ollama_binary()
            # Linux / macOS: official install script
            self._set(message="Installing Ollama via install script...", percent=20)
            subprocess.run(
                "curl -fsSL https://ollama.com/install.sh | sh",
                shell=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=900,
                check=False,
            )
            return _find_ollama_binary()
        except Exception:
            return _find_ollama_binary()

    def _start_service(self, binary: str, host: str) -> bool:
        if probe_ollama(host).get("online"):
            return True
        kwargs: Dict[str, Any] = {}
        if platform.system() == "Windows":
            kwargs["creationflags"] = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(
                subprocess, "CREATE_NEW_PROCESS_GROUP", 0
            )
        try:
            subprocess.Popen(
                [binary, "serve"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                **kwargs,
            )
        except Exception:
            pass
        deadline = time.monotonic() + 35.0
        while time.monotonic() < deadline:
            if probe_ollama(host).get("online"):
                return True
            time.sleep(1.0)
        return False

    def _pull_model(self, binary: str, host: str) -> None:
        self._set(step="pull", message=f"Pulling {TARGET_OLLAMA_MODEL}...", percent=48)
        percent_pattern = re.compile(r"(\d{1,3})%")
        kwargs: Dict[str, Any] = {}
        if platform.system() == "Windows":
            kwargs["creationflags"] = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        proc = subprocess.Popen(
            [binary, "pull", TARGET_OLLAMA_MODEL],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
            **kwargs,
        )
        last_percent = 48
        try:
            if proc.stdout is not None:
                for raw_line in proc.stdout:
                    line = raw_line.strip()
                    if not line:
                        continue
                    match = percent_pattern.search(line)
                    if match:
                        pull_pct = max(0, min(100, int(match.group(1))))
                        mapped = 48 + int(pull_pct * 0.5)
                        if mapped > last_percent:
                            last_percent = mapped
                            self._set(percent=mapped, message=f"Pulling {TARGET_OLLAMA_MODEL}... {pull_pct}%")
                    elif line.lower().startswith(("verifying", "writing manifest", "success")):
                        self._set(message=f"Finalizing {TARGET_OLLAMA_MODEL}...", percent=max(last_percent, 97))
            proc.wait(timeout=1800)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass
        if proc.returncode not in (0, None):
            raise RuntimeError(f"Model pull failed with exit code {proc.returncode}.")
        self._set(percent=99, message="Model pull complete.")
