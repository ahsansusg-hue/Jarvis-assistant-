import math
import importlib
import os
import tkinter as tk

try:
    Image = importlib.import_module("PIL.Image")
    ImageDraw = importlib.import_module("PIL.ImageDraw")
    ImageEnhance = importlib.import_module("PIL.ImageEnhance")
    ImageFilter = importlib.import_module("PIL.ImageFilter")
    ImageTk = importlib.import_module("PIL.ImageTk")
    HAS_PIL = True
except ImportError:
    HAS_PIL = False


def hex_to_rgb(hex_color):
    hex_color = (hex_color or "#00E5FF").lstrip("#")
    if len(hex_color) != 6:
        return (0, 229, 255)
    try:
        return tuple(int(hex_color[i:i + 2], 16) for i in (0, 2, 4))
    except ValueError:
        return (0, 229, 255)


def rgb_to_hex(rgb):
    return "#{:02x}{:02x}{:02x}".format(
        max(0, min(255, int(rgb[0]))),
        max(0, min(255, int(rgb[1]))),
        max(0, min(255, int(rgb[2]))),
    )


def blend_hex(c1, c2, t):
    t = max(0.0, min(1.0, float(t)))
    r1, g1, b1 = hex_to_rgb(c1)
    r2, g2, b2 = hex_to_rgb(c2)
    return rgb_to_hex((r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t))


def build_mode_palette(accent_hex):
    """Derives a consistent HUD palette from a single mode accent color."""
    accent = accent_hex if (accent_hex and accent_hex.startswith("#") and len(accent_hex) == 7) else "#00E5FF"
    return {
        "accent": accent,
        "bright": blend_hex(accent, "#FFFFFF", 0.45),
        "soft": blend_hex("#070C16", accent, 0.55),
        "border": blend_hex("#0A1220", accent, 0.38),
        "panel_tint": blend_hex("#060A12", accent, 0.08),
        "badge_fg": "#05080F",
    }


class RenderedHudViewport:
    """
    Renders a crisp, anti-aliased visual viewport (Arc Reactor / Particle Core / HUD)
    tinted dynamically to the active mode's color and pulsed by speech rhythm.
    """

    def __init__(self, asset_path="assets/reactor_hud.png"):
        self.asset_path = asset_path
        self._base_img = None
        self._tk_photo = None
        self.phase = 0.0
        self.particles = self._init_particles(56)
        if HAS_PIL and os.path.exists(self.asset_path):
            try:
                self._base_img = Image.open(self.asset_path).convert("RGBA")
            except Exception:
                self._base_img = None

    def _init_particles(self, count):
        out = []
        golden_angle = math.pi * (3.0 - math.sqrt(5.0))
        for i in range(count):
            t = i / float(max(1, count - 1))
            rad = 0.16 + 0.72 * math.sqrt(t)
            ang = i * golden_angle
            speed = 0.35 + 0.65 * (1.0 - t)
            size = 1.6 + 2.4 * (1.0 - t * 0.6)
            out.append([rad, ang, speed, size])
        return out

    def step(self, dt=0.025, is_speaking=False, rhythm=0.0):
        self.phase += dt * (2.6 if is_speaking else 0.9)
        for p in self.particles:
            p[1] += dt * p[2] * (1.8 if is_speaking else 0.55)

    def _tint_pil_image(self, img, accent_rgb, pulse):
        # Tint cyan/bright highlights toward the active mode color while preserving dark background
        r_acc, g_acc, b_acc = accent_rgb
        overlay = Image.new("RGBA", img.size, (r_acc, g_acc, b_acc, int(55 + 45 * pulse)))
        tinted = Image.alpha_composite(img, overlay)

        # Slight rhythmic zoom/pulse around center
        scale = 1.0 + 0.035 * pulse
        w, h = tinted.size
        nw, nh = int(w * scale), int(h * scale)
        resized = tinted.resize((nw, nh), Image.Resampling.LANCZOS)
        left = (nw - w) // 2
        top = (nh - h) // 2
        cropped = resized.crop((left, top, left + w, top + h))

        boost = 1.0 + 0.22 * pulse
        return ImageEnhance.Brightness(cropped).enhance(boost)

    def render(self, canvas, w, h, palette, mode_name, is_speaking=False, rhythm=0.0, view_style="reactor_hud"):
        canvas.delete("all")
        if w < 120 or h < 120:
            return

        pulse = rhythm if is_speaking else (0.15 * (0.5 + 0.5 * math.sin(self.phase * 1.4)))
        accent = palette["accent"]
        bright = palette["bright"]
        border_c = palette["border"]
        soft_c = palette["soft"]

        # 1. If Pillow + rendered asset available, draw high-res tinted visual base
        if HAS_PIL and self._base_img is not None:
            fit_w = max(160, int(w - 36))
            fit_h = max(120, int(h - 44))
            ratio = min(fit_w / self._base_img.width, fit_h / self._base_img.height)
            tw = max(120, int(self._base_img.width * ratio))
            th = max(90, int(self._base_img.height * ratio))

            scaled_src = self._base_img.resize((tw, th), Image.Resampling.LANCZOS)
            tinted_frame = self._tint_pil_image(scaled_src, hex_to_rgb(accent), pulse)
            self._tk_photo = ImageTk.PhotoImage(tinted_frame)
            canvas.create_image(w / 2, h / 2 - 6, image=self._tk_photo)
        else:
            # Clean anti-aliased multi-layer particle & core render
            cx, cy = w / 2, h / 2 - 6
            base_r = min(w, h) * 0.25 * (1.0 + 0.14 * pulse)

            if HAS_PIL:
                # Offscreen super-sampled core render for smooth edges & glow
                ss = 2
                sz = int(base_r * 2.8)
                if sz > 40:
                    off = Image.new("RGBA", (sz * ss, sz * ss), (6, 9, 17, 0))
                    draw = ImageDraw.Draw(off)
                    oc = (sz * ss) // 2
                    r_acc, g_acc, b_acc = hex_to_rgb(accent)

                    # Outer soft aura
                    aura_r = int(base_r * (1.18 + 0.16 * pulse) * ss)
                    draw.ellipse(
                        (oc - aura_r, oc - aura_r, oc + aura_r, oc + aura_r),
                        outline=(r_acc, g_acc, b_acc, 120),
                        width=4 * ss
                    )

                    # Inner reactor rings
                    for ring_scale, width_px, alpha in [
                        (0.92, 3, 180),
                        (0.66, 2, 140),
                        (0.38, 3, 220),
                    ]:
                        rr = int(base_r * ring_scale * ss)
                        draw.ellipse(
                            (oc - rr, oc - rr, oc + rr, oc + rr),
                            outline=(r_acc, g_acc, b_acc, alpha),
                            width=width_px * ss
                        )

                    # Bright center core
                    core_r = int(base_r * (0.18 + 0.08 * pulse) * ss)
                    draw.ellipse(
                        (oc - core_r, oc - core_r, oc + core_r, oc + core_r),
                        fill=(235, 252, 255, 245)
                    )

                    blurred = off.filter(ImageFilter.GaussianBlur(radius=1.2))
                    final_img = blurred.resize((sz, sz), Image.Resampling.LANCZOS)
                    self._tk_photo = ImageTk.PhotoImage(final_img)
                    canvas.create_image(cx, cy, image=self._tk_photo)
            else:
                # Pure Tk fallback without PIL
                for mult, col, w_line in [(1.15, soft_c, 2), (0.90, accent, 2), (0.55, bright, 2)]:
                    rr = base_r * mult
                    canvas.create_oval(cx - rr, cy - rr, cx + rr, cy + rr, outline=col, width=w_line)
                cr = base_r * (0.18 + 0.07 * pulse)
                canvas.create_oval(cx - cr, cy - cr, cx + cr, cy + cr, fill=bright, outline="")

            # Orbiting particle core points (inspired by video_1.mp4)
            for rad_norm, ang, _, p_size in self.particles:
                r_orb = base_r * (rad_norm + 0.06 * pulse * math.sin(ang * 2.0))
                px = cx + math.cos(ang) * r_orb
                py = cy + math.sin(ang) * r_orb * 0.85
                rad = p_size * (1.0 + 0.35 * pulse)
                canvas.create_oval(px - rad, py - rad, px + rad, py + rad, fill=bright if rad > 2.5 else accent, outline="")

        # 2. Clean mode-tinted HUD frame corners & status caption
        pad, br = 16, 14
        for x0, y0, dx, dy in [
            (pad, pad, br, br),
            (w - pad, pad, -br, br),
            (pad, h - pad, br, -br),
            (w - pad, h - pad, -br, -br),
        ]:
            canvas.create_line(x0, y0, x0 + dx, y0, fill=accent, width=2)
            canvas.create_line(x0, y0, x0, y0 + dy, fill=accent, width=2)

        state_label = "VOICE OUTPUT ACTIVE" if is_speaking else f"{mode_name.upper()} VIEWPORT // ONLINE"
        canvas.create_text(
            w / 2, h - 14,
            text=state_label,
            fill=bright if is_speaking else soft_c,
            font=("Consolas", 8, "bold")
        )