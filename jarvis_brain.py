import json
import os
import urllib.error
import urllib.request
from typing import Optional


class JarvisBrain:
    """100% local LLM brain powered by Ollama (zero API keys, zero cloud quotas)."""

    def __init__(
        self,
        task_engine=None,
        model: Optional[str] = None,
        host: Optional[str] = None,
        timeout: int = 45,
    ):
        self.task_engine = task_engine
        self.model = (
            model or os.getenv("JARVIS_OLLAMA_MODEL") or ""
        ).strip()
        self.host = (
            host
            or os.getenv("JARVIS_OLLAMA_HOST")
            or os.getenv("OLLAMA_HOST")
            or "http://127.0.0.1:11434"
        ).strip().rstrip("/")
        self.timeout = timeout
        self.is_active = self._check_connection()

    def _check_connection(self) -> bool:
        if not self.host:
            print("LLM offline — built-in commands & peer Q&A active.")
            return False
        try:
            req = urllib.request.Request(f"{self.host}/api/tags", method="GET")
            with urllib.request.urlopen(req, timeout=3) as resp:
                if resp.status == 200:
                    data = json.loads(resp.read().decode("utf-8"))
                    models = [
                        str(item.get("name", "")).strip()
                        for item in data.get("models", [])
                        if str(item.get("name", "")).strip()
                    ]
                    if not self.model and models:
                        self.model = models[0]
                    print(f"[BRAIN] Local Ollama online ({self.model or 'no model tag'}).")
                    return True
        except Exception as e:
            print(f"[!] Ollama unreachable at {self.host}: {e}")
        return False

    def think(self, prompt: str) -> str:
        """Generates a response locally via Ollama."""
        if not prompt or not prompt.strip():
            return "Say that again, Boss."

        if not self.host:
            return "LLM offline — built-in commands & peer Q&A active."

        if not self.is_active and not self._check_connection():
            return "Local Ollama engine is offline, Boss. Check that the Ollama service is running."

        if not self.model:
            return "No local Ollama model is available, Boss. Pull a model or set JARVIS_OLLAMA_MODEL."

        system_instruction = (
            "You are JARVIS, a sharp, local AI assistant. "
            "Keep replies concise, direct, and punchy (1–2 sentences unless asked for detail)."
        )

        payload = {
            "model": self.model,
            "prompt": prompt,
            "system": system_instruction,
            "stream": False,
            "keep_alive": "15m",
            "options": {
                "temperature": 0.6,
            },
        }

        try:
            req = urllib.request.Request(
                f"{self.host}/api/generate",
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                reply = data.get("response", "").strip()
                return reply if reply else "No response generated, Boss."

        except urllib.error.URLError as e:
            self.is_active = False
            print(f"[!] Ollama connection error: {e}")
            return "Lost connection to local Ollama, Boss."
        except Exception as e:
            print(f"[!] Local brain error: {e}")
            return "Hit a snag processing that locally, Boss."

    def unload_model(self) -> str:
        """Immediately flushes the model from GPU VRAM so you can game at full FPS."""
        if not self.host or not self.model:
            return "VRAM is already clear, Boss."
        payload = {
            "model": self.model,
            "keep_alive": 0,
        }
        try:
            req = urllib.request.Request(
                f"{self.host}/api/generate",
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=5):
                pass
            return "Model unloaded. All 4 gigabytes of VRAM are yours, Boss. Have fun!"
        except Exception:
            return "VRAM is already clear, Boss."
