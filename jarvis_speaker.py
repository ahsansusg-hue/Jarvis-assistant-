import queue
import threading
from typing import Callable, Optional

import win32com.client

try:
    import pythoncom
except ImportError:
    pythoncom = None  # type: ignore[assignment]


class JarvisSpeaker:
    """Thread-safe Windows SAPI5 speech engine backed by a single dedicated COM worker queue."""

    def __init__(self, rate: int = 0, volume: int = 100):
        self.rate = rate
        self.volume = volume
        self.is_active = False
        self._queue: queue.Queue = queue.Queue()
        self._ready_event = threading.Event()
        self._worker_thread = threading.Thread(
            target=self._tts_worker,
            name="JarvisTTSWorker",
            daemon=True,
        )
        self._worker_thread.start()
        self._ready_event.wait(timeout=3.0)

    def _tts_worker(self) -> None:
        com_initialized = False
        voice = None
        if pythoncom is not None:
            try:
                pythoncom.CoInitialize()
                com_initialized = True
            except Exception as exc:
                print(f"[!] TTS COM init error: {exc}")

        try:
            voice = win32com.client.Dispatch("SAPI.SPVoice")
            voice.Rate = self.rate
            voice.Volume = self.volume
            self.is_active = True
            print("[SPEAKER] Direct Windows SAPI voice engine online (dedicated COM worker).")
        except Exception as exc:
            self.is_active = False
            print(f"[!] Direct speaker init error: {exc}")
        finally:
            self._ready_event.set()

        try:
            while True:
                item = self._queue.get()
                if item is None:
                    self._queue.task_done()
                    break

                text, on_start, on_end, done_evt = item
                try:
                    if on_start is not None:
                        on_start()
                    if self.is_active and voice is not None and text:
                        print(f"JARVIS (Voice): {text}")
                        voice.Speak(text, 1)
                except Exception as exc:
                    print(f"[!] Speech synthesis error: {exc}")
                finally:
                    if on_end is not None:
                        try:
                            on_end()
                        except Exception:
                            pass
                    if done_evt is not None:
                        done_evt.set()
                    self._queue.task_done()
        finally:
            if com_initialized and pythoncom is not None:
                try:
                    pythoncom.CoUninitialize()
                except Exception:
                    pass

    def enqueue(
        self,
        text: str,
        on_start: Optional[Callable[[], None]] = None,
        on_end: Optional[Callable[[], None]] = None,
    ) -> None:
        """Queues speech non-blockingly on the single dedicated COM worker thread."""
        clean = str(text or "").strip()
        if not self.is_active or not clean:
            return
        self._queue.put((clean, on_start, on_end, None))

    def speak(self, text: str) -> None:
        """Speaks synchronously via the dedicated COM worker thread."""
        clean = str(text or "").strip()
        if not self.is_active or not clean:
            return
        if threading.current_thread() is self._worker_thread:
            return
        done_evt = threading.Event()
        self._queue.put((clean, None, None, done_evt))
        done_evt.wait()
