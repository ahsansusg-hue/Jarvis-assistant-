import glob
import os
import platform
import subprocess
import webbrowser

import psutil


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
        """Universal launcher that dynamically resolves any app on the host."""
        app_name = app_name.strip()
        app_lower = app_name.lower()

        try:
            if "youtube" in app_lower:
                webbrowser.open("https://www.youtube.com")
                return "Opening YouTube."
            if "github" in app_lower:
                webbrowser.open("https://github.com")
                return "Opening GitHub."

            if os.path.exists(app_name):
                JarvisSystem._launch_target(app_name)
                return f"Successfully launched target path: '{app_name}'."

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
            import psutil
            import subprocess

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
