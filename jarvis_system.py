import glob
import os
import platform
import re
import subprocess
import webbrowser

import psutil

COMMON_WEB_URLS = {
    "youtube": ("https://www.youtube.com", "YouTube"),
    "yt": ("https://www.youtube.com", "YouTube"),
    "github": ("https://github.com", "GitHub"),
    "spotify": ("https://open.spotify.com", "Spotify"),
    "maps": ("https://maps.google.com", "Google Maps"),
    "calendar": ("https://calendar.google.com", "Calendar"),
}

COMMON_WINDOWS_APPS = {
    "chrome": ("chrome.exe", "Chrome"),
    "google chrome": ("chrome.exe", "Chrome"),
    "vscode": ("code", "VS Code"),
    "vs code": ("code", "VS Code"),
    "visual studio code": ("code", "VS Code"),
    "code": ("code", "VS Code"),
    "notepad": ("notepad.exe", "Notepad"),
    "calculator": ("calc.exe", "Calculator"),
    "calc": ("calc.exe", "Calculator"),
    "explorer": ("explorer.exe", "File Explorer"),
    "file explorer": ("explorer.exe", "File Explorer"),
    "files": ("explorer.exe", "File Explorer"),
    "cmd": ("cmd.exe", "Command Prompt"),
    "command prompt": ("cmd.exe", "Command Prompt"),
    "powershell": ("powershell.exe", "PowerShell"),
    "power shell": ("powershell.exe", "PowerShell"),
    "terminal": ("wt.exe", "Terminal"),
    "settings": ("ms-settings:", "Settings"),
    "system settings": ("ms-settings:", "Settings"),
}

_TRAILING_TARGET_RE = re.compile(
    r"\s+on\s+(?:the\s+|my\s+)?(?:mobile\s+client|phone|mobile|android|handset|laptop|pc|desktop|computer|windows|host|this\s+device|both(?:\s+devices)?)$",
    flags=re.IGNORECASE,
)


def _normalize_app_token(raw: str) -> str:
    cleaned = (raw or "").strip().strip('"').strip("'").rstrip(".!?")
    cleaned = _TRAILING_TARGET_RE.sub("", cleaned).strip()
    return cleaned


class JarvisSystem:
    @staticmethod
    def _launch_target(target: str) -> None:
        if platform.system() == "Windows":
            os.startfile(target)
            return
        opener = "open" if platform.system() == "Darwin" else "xdg-open"
        subprocess.Popen(
            [opener, target],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

    @staticmethod
    def _find_shortcut(app_name):
        """Dynamically searches platform application folders for any app name."""
        app_name_lower = app_name.lower()
        patterns = []

        if platform.system() == "Windows":
            for root in (os.getenv("PROGRAMDATA"), os.getenv("APPDATA")):
                if root:
                    patterns.append(
                        os.path.join(
                            root,
                            "Microsoft",
                            "Windows",
                            "Start Menu",
                            "Programs",
                            "**",
                            "*.lnk",
                        )
                    )
        elif platform.system() == "Darwin":
            patterns.append(
                os.path.join(os.path.expanduser("~"), "Applications", "**", "*.app")
            )
        else:
            patterns.append(
                os.path.join(
                    os.path.expanduser("~"),
                    ".local",
                    "share",
                    "applications",
                    "**",
                    "*.desktop",
                )
            )

        for pattern in patterns:
            for shortcut in glob.glob(pattern, recursive=True):
                filename = os.path.basename(shortcut).lower()
                if app_name_lower in filename:
                    return shortcut
        return None

    @staticmethod
    def open_app(app_name):
        """Universal launcher mapping common desktop/web apps with safe fallbacks."""
        app_name = _normalize_app_token(app_name)
        app_lower = app_name.lower()
        if not app_lower:
            return "Notice: Empty application target."

        try:
            # Direct URL or known web app fallback
            if re.match(r"^https?://", app_lower):
                webbrowser.open(app_name)
                return f"Opening {app_name}."
            if app_lower in COMMON_WEB_URLS:
                url, label = COMMON_WEB_URLS[app_lower]
                webbrowser.open(url)
                return f"Opening {label} ({url})."

            # Direct filesystem path
            if os.path.exists(app_name):
                JarvisSystem._launch_target(app_name)
                return f"Launched '{app_name}'."

            # Common desktop apps (Windows safe handlers + shortcut fallback)
            if app_lower in COMMON_WINDOWS_APPS:
                target_cmd, label = COMMON_WINDOWS_APPS[app_lower]
                if platform.system() == "Windows":
                    try:
                        if target_cmd.startswith("ms-"):
                            os.startfile(target_cmd)
                        elif target_cmd == "code":
                            subprocess.Popen(
                                ["cmd", "/c", "code"],
                                stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL,
                            )
                        else:
                            subprocess.Popen(
                                [target_cmd],
                                stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL,
                            )
                        return f"Opening {label}."
                    except Exception:
                        shortcut = JarvisSystem._find_shortcut(label) or JarvisSystem._find_shortcut(app_lower)
                        if shortcut:
                            JarvisSystem._launch_target(shortcut)
                            return f"Opening {label}."
                        if app_lower == "terminal":
                            subprocess.Popen(["powershell.exe"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                            return "Opening PowerShell."
                else:
                    JarvisSystem._launch_target(target_cmd)
                    return f"Opening {label}."

            shortcut_path = JarvisSystem._find_shortcut(app_name)
            if shortcut_path:
                JarvisSystem._launch_target(shortcut_path)
                return f"Dispatched launch sequence for '{app_name}', Boss."

            JarvisSystem._launch_target(app_name)
            return f"Dispatched launch sequence for '{app_name}'."

        except FileNotFoundError:
            return f"Notice: Target '{app_name}' could not be located on the system, Boss."
        except Exception as e:
            return f"Safeguard active: Could not launch '{app_name}'. Error: {e}"

    @staticmethod
    def get_system_status():
        """Returns real-time CPU, RAM, GPU VRAM, and battery telemetry."""
        try:
            cpu_pct = psutil.cpu_percent(interval=0.4)
            ram = psutil.virtual_memory()
            ram_used_gb = ram.used / (1024 ** 3)
            ram_total_gb = ram.total / (1024 ** 3)

            parts = [
                f"CPU load is at {cpu_pct:.0f} percent",
                f"RAM is at {ram.percent:.0f} percent, using {ram_used_gb:.1f} of {ram_total_gb:.0f} gigabytes",
            ]

            try:
                gpu_out = subprocess.check_output(
                    [
                        "nvidia-smi",
                        "--query-gpu=utilization.gpu,memory.used,memory.total",
                        "--format=csv,noheader,nounits",
                    ],
                    stderr=subprocess.DEVNULL,
                    timeout=2,
                ).decode("utf-8").strip()

                gpu_util, vram_used, vram_total = [x.strip() for x in gpu_out.split(",")]
                vram_used_gb = int(vram_used) / 1024
                vram_total_gb = int(vram_total) / 1024
                parts.append(
                    f"GPU is at {gpu_util} percent with {vram_used_gb:.1f} of {vram_total_gb:.0f} gigabytes VRAM allocated"
                )
            except Exception:
                pass

            battery = psutil.sensors_battery()
            if battery:
                power_state = "plugged in" if battery.power_plugged else "on battery"
                parts.append(f"Battery is at {battery.percent:.0f} percent and {power_state}")

            return "System diagnostics live, Boss. " + ". ".join(parts) + "."

        except ImportError:
            return "Telemetry module psutil is missing, Boss. Run pip install psutil to enable live diagnostics."
        except Exception as e:
            return f"Diagnostics hit a snag, Boss: {e}"
