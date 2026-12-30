import os
import re
import subprocess
import threading
import time

try:
    import psutil
except ImportError:
    psutil = None

try:
    import winsound
except ImportError:
    winsound = None


class JarvisModeEngine:
    def __init__(self, config, system, brain):
        self.config = config
        self.system = system
        self.brain = brain
        self._mode_lock = threading.Lock()
        self._last_mode_switch_ts = 0.0
        self._locked_apps: list[str] = []

    def _is_app_running(self, target: str) -> bool:
        if psutil is None:
            return False
        raw = (target or "").strip().strip('"')
        if not raw:
            return False
        base = os.path.basename(raw).lower()
        stem = os.path.splitext(base)[0]
        candidates = {base, stem, f"{stem}.exe"}
        try:
            for proc in psutil.process_iter(["name"]):
                pname = (proc.info.get("name") or "").strip().lower()
                if not pname:
                    continue
                pstem = os.path.splitext(pname)[0]
                if pname in candidates or pstem == stem:
                    return True
        except Exception:
            return False
        return False

    def enforce_mode_lock(self):
        """Ensures locked apps for the active mode remain running without duplicating existing windows."""
        if not self._locked_apps:
            return []
        actions = []
        for app in self._locked_apps:
            if not self._is_app_running(app):
                res = self.launch_target(app)
                if res:
                    actions.append(res)
        return actions

    def address(self):
        return (self.config.settings.get("address_as") or "Boss").strip()

    def launch_target(self, target):
        target = (target or "").strip().strip('"')
        if not target:
            return ""
        if os.path.isfile(target) and target.lower().endswith(".exe"):
            try:
                cwd = os.path.dirname(target) or None
                subprocess.Popen([target], cwd=cwd, shell=False)
                return f"Launched {os.path.basename(target)}"
            except Exception as e:
                return f"Could not launch {os.path.basename(target)}: {e}"
        return self.system.open_app(target)

    def play_fx(self, fx_type="mode_switch"):
        if not self.config.settings.get("sound_effects", True) or winsound is None:
            return

        def _worker():
            try:
                if fx_type == "mode_switch":
                    seq = [(420, 45), (680, 50), (1040, 75)]
                elif fx_type == "arc_assemble":
                    seq = [(260, 40), (390, 40), (520, 45), (780, 55), (1240, 90)]
                elif fx_type == "batla_lock":
                    seq = [(310, 80), (210, 120)]
                else:
                    seq = [(580, 40), (880, 60)]

                for freq, dur in seq:
                    winsound.Beep(freq, dur)
                    if fx_type == "arc_assemble":
                        time.sleep(0.02)
            except Exception:
                try:
                    winsound.MessageBeep(winsound.MB_ICONASTERISK)
                except Exception:
                    pass

        threading.Thread(target=_worker, daemon=True).start()

    def activate_mode(self, mode_name, force=False):
        modes = self.config.settings.get("modes", {})
        matched = None
        for key in modes:
            if key.lower() == mode_name.lower():
                matched = key
                break

        if not matched:
            return f"Mode '{mode_name}' isn't registered, {self.address()}."

        with self._mode_lock:
            prev_mode = self.config.settings.get("active_mode")
            now = time.monotonic()

            if not force and prev_mode == matched:
                return f"{matched} Mode already active."

            if not force and (now - self._last_mode_switch_ts) < 1.5:
                return f"{matched} Mode switch ignored (cooldown active)."

            self._last_mode_switch_ts = now
            self.config.settings["active_mode"] = matched
            self.config.save_settings()

        mode_cfg = modes[matched]

        self.play_fx("arc_assemble" if matched == "Developer" else "mode_switch")
        actions_taken = [f"{matched} Mode live"]

        mode_apps = [app.strip() for app in mode_cfg.get("apps", []) if app.strip()]
        self._locked_apps = list(mode_apps)

        if matched == "Gaming":
            if mode_cfg.get("unload_vram", True) and hasattr(self.brain, "unload_model"):
                actions_taken.append(self.brain.unload_model())
            game = mode_cfg.get("current_game", "").strip()
            if game:
                if self._is_app_running(game):
                    actions_taken.append(f"{os.path.basename(game)} already running")
                else:
                    actions_taken.append(self.launch_target(game))

        for app in mode_apps:
            if self._is_app_running(app):
                actions_taken.append(f"{app} already running")
            else:
                actions_taken.append(self.launch_target(app))

        self.config.record_activity(f"Switched to {matched} Mode")
        return " | ".join(actions_taken)

    @staticmethod
    def detect_mode_intent(text):
        """
        Parses typed or spoken mode commands for Normal, Gaming, Productivity, and Batla.
        Returns canonical mode key ('Normal' | 'Gaming' | 'Productivity' | 'Batla') or None.
        """
        if not text:
            return None

        cleaned = re.sub(r"[^a-z0-9\s]", " ", text.lower())
        cleaned = " ".join(cleaned.split())
        if not cleaned:
            return None

        # Strip common wake/politeness prefixes & trailing fillers
        prefixes = (
            "hey jarvis ",
            "ok jarvis ",
            "okay jarvis ",
            "yo jarvis ",
            "jarvis ",
            "please ",
            "can you ",
            "could you ",
            "would you ",
            "just ",
            "now ",
        )
        changed = True
        while changed:
            changed = False
            for p in prefixes:
                if cleaned.startswith(p):
                    cleaned = cleaned[len(p) :].strip()
                    changed = True

        for suffix in (" please", " now", " right now", " boss", " for me"):
            if cleaned.endswith(suffix):
                cleaned = cleaned[: -len(suffix)].strip()

        if not cleaned:
            return None

        canonical_aliases = {
            "normal": "Normal",
            "standard": "Normal",
            "default": "Normal",
            "gaming": "Gaming",
            "game": "Gaming",
            "productivity": "Productivity",
            "productive": "Productivity",
            "work": "Productivity",
            "focus": "Productivity",
            "coding": "Productivity",
            "batla": "Batla",
            "butla": "Batla",
            "butler": "Batla",
        }

        # 1. Exact single-word or bare alias after filler stripping
        if cleaned in canonical_aliases:
            return canonical_aliases[cleaned]

        # 2. Direct verb/prefix patterns: "mode gaming", "switch to gaming mode", "activate batla", etc.
        action_patterns = (
            r"^(?:mode|set mode(?: to)?|switch(?: mode)? to|change(?: mode)? to|go to|enter|activate|enable|turn on|put on|start|launch)\s+([a-z0-9]+)(?:\s+mode)?$",
            r"^([a-z0-9]+)\s+mode(?:\s+(?:on|now|activate|enabled))?$",
        )
        for pat in action_patterns:
            m = re.match(pat, cleaned)
            if m:
                token = m.group(1)
                if token in canonical_aliases:
                    return canonical_aliases[token]

        # 3. Short natural spoken phrases containing an explicit multi-word mode phrase
        words = cleaned.split()
        if len(words) <= 8:
            explicit_phrases = (
                ("normal mode", "Normal"),
                ("standard mode", "Normal"),
                ("default mode", "Normal"),
                ("mode normal", "Normal"),
                ("switch to normal", "Normal"),
                ("activate normal", "Normal"),
                ("gaming mode", "Gaming"),
                ("game mode", "Gaming"),
                ("mode gaming", "Gaming"),
                ("switch to gaming", "Gaming"),
                ("activate gaming", "Gaming"),
                ("lets game", "Gaming"),
                ("let us game", "Gaming"),
                ("productivity mode", "Productivity"),
                ("work mode", "Productivity"),
                ("focus mode", "Productivity"),
                ("coding mode", "Productivity"),
                ("mode productivity", "Productivity"),
                ("switch to productivity", "Productivity"),
                ("activate productivity", "Productivity"),
                ("batla mode", "Batla"),
                ("butla mode", "Batla"),
                ("butler mode", "Batla"),
                ("mode batla", "Batla"),
                ("switch to batla", "Batla"),
                ("activate batla", "Batla"),
                ("switch to butla", "Batla"),
                ("activate butla", "Batla"),
            )
            padded = f" {cleaned} "
            for phrase, mode_key in explicit_phrases:
                if f" {phrase} " in padded:
                    return mode_key

        return None

    def check_custom_keyword(self, user_text):
        lower = user_text.lower().strip()
        keywords = self.config.settings.get("custom_keywords", {})
        for trigger, apps in keywords.items():
            if trigger.lower() in lower:
                self.play_fx("macro_run")
                launched = [self.launch_target(app) for app in apps if app.strip()]
                self.config.record_activity(f"Ran '{trigger}'")
                if launched:
                    return f"Running '{trigger}': " + ", ".join(launched)
                return f"Triggered '{trigger}', {self.address()} (no apps linked yet)."
        return None

    def is_complex_query(self, text):
        words = text.strip().split()
        complex_markers = [
            "why", "how", "explain", "code", "error", "debug", "build",
            "algorithm", "difference", "compare", "design", "optimize", "write"
        ]
        lower = text.lower()
        return len(words) >= 6 or any(m in lower for m in complex_markers)

    def process_query(self, user_text):
        macro_res = self.check_custom_keyword(user_text)
        if macro_res:
            return macro_res

        addr = self.address()

        # Wake-word / conversational greetings before any Ollama call
        greet_norm = " ".join(re.sub(r"[^a-z\s']", " ", (user_text or "").lower()).split())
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
            return f"Online, {addr}. Ready for commands."
        active_mode = self.config.settings.get("active_mode", "Normal")
        mode_cfg = self.config.settings["modes"].get(active_mode, {})

        if active_mode == "Batla":
            required_quote = (
                self.config.settings.get("batla_quote")
                or os.getenv("JARVIS_BATLA_QUOTE")
                or ""
            ).strip()
            if (
                required_quote
                and self.is_complex_query(user_text)
                and required_quote.lower() not in user_text.lower()
            ):
                self.play_fx("batla_lock")
                return (
                    f"Ohho {addr}, big serious question? Say the magic line "
                    f"('{required_quote}') first, then I'll drop the real answer."
                )
            if required_quote:
                cleaned = user_text.replace(required_quote, "").replace(required_quote.lower(), "").strip()
                user_text = cleaned or user_text

        context_notes = [f"Address the user as '{addr}'."]
        if self.config.settings.get("intro_tweak", {}).get("enabled", True):
            tone = self.config.settings["intro_tweak"].get("persona_tone", "")
            if tone:
                context_notes.append(f"Style: {tone}.")

        if self.config.settings.get("ideology", {}).get("enabled", True):
            last_work = self.config.memory.get("last_work", "")
            if last_work:
                context_notes.append(f"Recent work context: {last_work}.")

        modifier = mode_cfg.get("prompt_modifier", "")
        if modifier:
            context_notes.append(f"Mode rule ({active_mode}): {modifier}")

        enriched_prompt = f"[Context: {' '.join(context_notes)}]\n{addr}: {user_text}"
        self.config.record_activity(user_text[:65])
        return self.brain.think(enriched_prompt)

    def generate_ideology_idea(self):
        last_work = self.config.memory.get("last_work", "desktop tools & Python")
        recent = ", ".join(self.config.memory.get("recent_activities", [])[:3])
        prompt = (
            f"Address me as '{self.address()}'. Based on my recent work ({last_work}; "
            f"recent log: {recent}), pitch ONE sharp, practical next step in 2 short sentences."
        )
        return self.brain.think(prompt)