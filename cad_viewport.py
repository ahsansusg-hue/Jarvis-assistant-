import math
import tkinter as tk


def hex_to_rgb(hex_color):
    hex_color = (hex_color or "#00E5FF").strip().lstrip("#")
    if len(hex_color) != 6:
        return (0.0, 229.0, 255.0)
    try:
        return tuple(float(int(hex_color[i:i + 2], 16)) for i in (0, 2, 4))
    except ValueError:
        return (0.0, 229.0, 255.0)


def rgb_to_hex(rgb):
    r = max(0, min(255, int(round(rgb[0]))))
    g = max(0, min(255, int(round(rgb[1]))))
    b = max(0, min(255, int(round(rgb[2]))))
    return f"#{r:02x}{g:02x}{b:02x}"


def lerp_hex(c1, c2, t):
    t = max(0.0, min(1.0, float(t)))
    r1, g1, b1 = hex_to_rgb(c1)
    r2, g2, b2 = hex_to_rgb(c2)
    return rgb_to_hex((
        r1 + (r2 - r1) * t,
        g1 + (g2 - g1) * t,
        b1 + (b2 - b1) * t,
    ))


def smoothstep(edge0, edge1, x):
    if edge0 == edge1:
        return 0.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


class ModeColorEngine:
    """Smoothly interpolates active mode accent color and derives flat CAD shades."""

    def __init__(self, initial_hex="#00E5FF"):
        self.current_rgb = hex_to_rgb(initial_hex)
        self.target_rgb = self.current_rgb
        self.current_hex = rgb_to_hex(self.current_rgb)

    def set_target(self, hex_color):
        self.target_rgb = hex_to_rgb(hex_color)

    def step(self, dt, rate=9.0):
        alpha = 1.0 - math.exp(-rate * max(0.0, dt))
        self.current_rgb = (
            self.current_rgb[0] + (self.target_rgb[0] - self.current_rgb[0]) * alpha,
            self.current_rgb[1] + (self.target_rgb[1] - self.current_rgb[1]) * alpha,
            self.current_rgb[2] + (self.target_rgb[2] - self.current_rgb[2]) * alpha,
        )
        self.current_hex = rgb_to_hex(self.current_rgb)
        return self.current_hex

    def palette(self):
        acc = self.current_hex
        return {
            "accent": acc,
            "bright": lerp_hex(acc, "#E6F4F8", 0.35),
            "hairline": lerp_hex("#060911", acc, 0.34),
            "hairline_dim": lerp_hex("#060911", acc, 0.16),
            "surface": lerp_hex("#080D18", acc, 0.05),
            "panel": lerp_hex("#0A101D", acc, 0.08),
            "ink_on_accent": "#060911",
        }


class CadViewport3D:
    """
    Renders either:
      - 'sphere': CAD geodesic node sphere with latitude/longitude meridians and nodes
      - 'reactor': Axial-stack 3D Arc Reactor with mechanical vertical separation
    """

    def __init__(self, node_count=72):
        self.view_mode = "sphere"  # 'sphere' | 'reactor'
        self.explode_target = 0.0  # 0.0 = assembled, 1.0 = separated axial stack
        self.explode_amt = 0.0
        self.yaw = 0.0
        self.pitch = 0.34
        self.roll = 0.0
        self.time = 0.0
        self.nodes = self._build_fibonacci_nodes(node_count)

    def _build_fibonacci_nodes(self, count):
        pts = []
        golden_angle = math.pi * (3.0 - math.sqrt(5.0))
        for i in range(count):
            y = 1.0 - (2.0 * i) / float(max(1, count - 1))
            r_xz = math.sqrt(max(0.0, 1.0 - y * y))
            theta = i * golden_angle
            pts.append((math.cos(theta) * r_xz, y, math.sin(theta) * r_xz))
        return pts

    def set_view_mode(self, mode):
        if mode in ("sphere", "reactor"):
            self.view_mode = mode

    def toggle_view_mode(self):
        self.view_mode = "reactor" if self.view_mode == "sphere" else "sphere"
        return self.view_mode

    def toggle_explode(self):
        self.explode_target = 0.0 if self.explode_target > 0.5 else 1.0
        return self.explode_target

    def step(self, dt, is_speaking=False):
        dt = max(0.001, min(0.05, dt))
        rate = 1.35 if is_speaking else 0.55
        self.time += dt * rate
        self.yaw += dt * (0.95 if is_speaking else 0.42)
        self.pitch = 0.34 + 0.16 * math.sin(self.time * 0.45)
        self.roll = 0.05 * math.cos(self.time * 0.35)

        # Mechanical damped easing for axial stack separation/assembly
        blend = 1.0 - math.exp(-7.5 * dt)
        self.explode_amt += (self.explode_target - self.explode_amt) * blend

    def _project(self, x, y, z, cx, cy, scale, fov=3.6):
        cyaw, syaw = math.cos(self.yaw), math.sin(self.yaw)
        x1 = x * cyaw + z * syaw
        z1 = -x * syaw + z * cyaw
        y1 = y

        cpit, spit = math.cos(self.pitch), math.sin(self.pitch)
        x2 = x1
        y2 = y1 * cpit - z1 * spit
        z2 = y1 * spit + z1 * cpit

        crol, srol = math.cos(self.roll), math.sin(self.roll)
        x3 = x2 * crol - y2 * srol
        y3 = x2 * srol + y2 * crol

        denom = max(0.9, fov - z2)
        persp = fov / denom
        return cx + x3 * scale * persp, cy + y3 * scale * persp, z2

    def _ring_segments(self, radius, y_offset, count, cx, cy, scale, phase=0.0):
        pts = []
        for i in range(count):
            ang = (2.0 * math.pi * i) / count + phase
            pts.append(self._project(
                math.cos(ang) * radius,
                y_offset,
                math.sin(ang) * radius,
                cx, cy, scale
            ))
        return pts

    def draw(self, canvas, w, h, palette, is_speaking=False):
        cx, cy = w * 0.5, h * 0.5
        base_scale = min(w, h) * 0.25

        self._draw_cad_frame(canvas, w, h, cx, cy, base_scale * 1.32, palette)

        if self.view_mode == "reactor":
            self._draw_axial_reactor(canvas, cx, cy, base_scale, palette, is_speaking)
        else:
            self._draw_geodesic_sphere(canvas, cx, cy, base_scale, palette, is_speaking)

    def _draw_cad_frame(self, canvas, w, h, cx, cy, ring_r, palette):
        hair = palette["hairline"]
        dim = palette["hairline_dim"]

        # Outer thin CAD reference ring + axis crosshairs
        canvas.create_oval(cx - ring_r, cy - ring_r, cx + ring_r, cy + ring_r, outline=dim, width=1)
        tick_len = 8.0
        for deg in range(0, 360, 30):
            rad = math.radians(deg)
            r0 = ring_r - (tick_len if deg % 90 == 0 else tick_len * 0.5)
            r1 = ring_r + (tick_len * 0.5 if deg % 90 == 0 else 0.0)
            canvas.create_line(
                cx + math.cos(rad) * r0, cy + math.sin(rad) * r0,
                cx + math.cos(rad) * r1, cy + math.sin(rad) * r1,
                fill=hair if deg % 90 == 0 else dim, width=1
            )

        # Corner L-brackets inside viewport
        pad = 18.0
        arm = 16.0
        for x0, y0, sx, sy in [
            (pad, pad, 1.0, 1.0),
            (w - pad, pad, -1.0, 1.0),
            (pad, h - pad, 1.0, -1.0),
            (w - pad, h - pad, -1.0, -1.0),
        ]:
            canvas.create_line(x0, y0, x0 + sx * arm, y0, fill=hair, width=1)
            canvas.create_line(x0, y0, x0, y0 + sy * arm, fill=hair, width=1)

    def _draw_geodesic_sphere(self, canvas, cx, cy, scale, palette, is_speaking):
        accent = palette["accent"]
        bright = palette["bright"]
        hair = palette["hairline"]
        dim = palette["hairline_dim"]

        pulse = (0.04 * math.sin(self.time * 7.0)) if is_speaking else (0.012 * math.sin(self.time * 2.0))
        r_active = scale * (1.0 + pulse)

        # Latitude & longitude CAD wire rings
        for lat in (-0.55, 0.0, 0.55):
            r_lat = math.sqrt(max(0.0, 1.0 - lat * lat))
            pts = self._ring_segments(r_lat, lat, 32, cx, cy, r_active)
            for i in range(len(pts)):
                p0, p1 = pts[i], pts[(i + 1) % len(pts)]
                col = hair if (p0[2] + p1[2]) * 0.5 > -0.15 else dim
                canvas.create_line(p0[0], p0[1], p1[0], p1[1], fill=col, width=1)

        proj = [self._project(x, y, z, cx, cy, r_active) for x, y, z in self.nodes]

        # Crisp 1px geodesic chords between nearby front-facing nodes
        max_d2 = (r_active * 0.44) ** 2
        n = len(proj)
        for i in range(n):
            x1, y1, z1 = proj[i]
            if z1 < -0.25:
                continue
            for j in range(i + 1, n):
                x2, y2, z2 = proj[j]
                if z2 < -0.25:
                    continue
                if (x1 - x2) ** 2 + (y1 - y2) ** 2 <= max_d2:
                    canvas.create_line(x1, y1, x2, y2, fill=dim, width=1)

        # Depth-sorted crisp nodes (no glow halos)
        ordered = sorted(proj, key=lambda item: item[2])
        for sx, sy, z in ordered:
            depth = (z + 1.0) * 0.5
            rad = 1.5 + 2.1 * depth + (0.6 * abs(math.sin(self.time * 8.0)) if is_speaking else 0.0)
            col = bright if z > 0.45 else (accent if z > -0.1 else hair)
            canvas.create_oval(sx - rad, sy - rad, sx + rad, sy + rad, fill=col, outline="")

    def _draw_axial_reactor(self, canvas, cx, cy, scale, palette, is_speaking):
        """
        Axial column exploded-view Arc Reactor matching 1001220824_2.mp4:
          - Segmented active outer bezel ring
          - Frosted / metallic diffuser dish
          - Toothed collar with vertical blue-tipped pins
          - Copper winding core
          - Dark multi-ribbed base cradle
        """
        e = smoothstep(0.0, 1.0, self.explode_amt)
        speech_lift = (0.03 * math.sin(self.time * 8.5)) if is_speaking else 0.0
        sep = e + speech_lift

        accent = palette["accent"]
        bright = palette["bright"]
        hair = palette["hairline"]
        frosted = "#C8D3DF"
        frosted_dim = "#5D6B7A"
        copper = "#C87D4B"
        copper_hi = "#E29D6B"
        pin_col = "#3B82F6"
        pin_tip = "#93C5FD"
        cradle_dark = "#182230"
        cradle_rib = "#2C3B4E"

        # Axial Y offsets (negative = higher up the column, positive = lower)
        y_bezel = -0.14 - sep * 0.72
        y_dish = 0.02 - sep * 0.28
        y_collar = 0.16 + sep * 0.12
        y_coil = 0.27 + sep * 0.40
        y_cradle = 0.42 + sep * 0.76

        items = []

        # 1. Dark multi-ribbed lower cradle
        rib_count = 14
        for i in range(rib_count):
            ang = (2.0 * math.pi * i) / rib_count + self.yaw * 0.25
            ca, sa = math.cos(ang), math.sin(ang)
            p_top = self._project(ca * 0.74, y_cradle - 0.14, sa * 0.74, cx, cy, scale)
            p_mid = self._project(ca * 0.60, y_cradle + 0.04, sa * 0.60, cx, cy, scale)
            p_bot = self._project(ca * 0.34, y_cradle + 0.18, sa * 0.34, cx, cy, scale)
            z_mid = (p_top[2] + p_mid[2] + p_bot[2]) / 3.0
            rib_c = cradle_rib if z_mid > 0.0 else cradle_dark
            items.append((z_mid, "line", (p_top[0], p_top[1], p_mid[0], p_mid[1], rib_c, 3)))
            items.append((z_mid - 0.01, "line", (p_mid[0], p_mid[1], p_bot[0], p_bot[1], cradle_rib, 2)))

        base_ring = self._ring_segments(0.36, y_cradle + 0.17, 20, cx, cy, scale, self.yaw * 0.25)
        for i in range(20):
            p0, p1 = base_ring[i], base_ring[(i + 1) % 20]
            items.append(((p0[2] + p1[2]) * 0.5, "line", (p0[0], p0[1], p1[0], p1[1], cradle_rib, 2)))

        # 2. Copper winding spool core
        for turn in range(4):
            ty = y_coil - 0.045 + turn * 0.03
            coil_pts = self._ring_segments(0.30, ty, 22, cx, cy, scale, self.yaw * 0.5)
            for i in range(22):
                p0, p1 = coil_pts[i], coil_pts[(i + 1) % 22]
                z_avg = (p0[2] + p1[2]) * 0.5
                col = copper_hi if z_avg > 0.1 else copper
                items.append((z_avg, "line", (p0[0], p0[1], p1[0], p1[1], col, 2)))

        # 3. Toothed collar + vertical blue-tipped pins
        collar_pts = self._ring_segments(0.62, y_collar, 24, cx, cy, scale, self.yaw * 0.65)
        for i in range(24):
            p0, p1 = collar_pts[i], collar_pts[(i + 1) % 24]
            z_avg = (p0[2] + p1[2]) * 0.5
            col = frosted if z_avg > 0.0 else frosted_dim
            items.append((z_avg, "line", (p0[0], p0[1], p1[0], p1[1], col, 2)))
            if i % 2 == 0:
                ang = (2.0 * math.pi * i) / 24 + self.yaw * 0.65
                p_out = self._project(math.cos(ang) * 0.70, y_collar, math.sin(ang) * 0.70, cx, cy, scale)
                items.append((z_avg, "line", (p0[0], p0[1], p_out[0], p_out[1], col, 2)))

        pin_count = 12
        for i in range(pin_count):
            ang = (2.0 * math.pi * i) / pin_count + self.yaw * 0.65
            px, pz = math.cos(ang) * 0.52, math.sin(ang) * 0.52
            p_root = self._project(px, y_collar + 0.02, pz, cx, cy, scale)
            p_head = self._project(px, y_collar - 0.13, pz, cx, cy, scale)
            z_avg = (p_root[2] + p_head[2]) * 0.5
            items.append((z_avg, "line", (p_root[0], p_root[1], p_head[0], p_head[1], pin_col, 2)))
            items.append((z_avg + 0.02, "dot", (p_head[0], p_head[1], 2.6, pin_tip)))

        # 4. Frosted diffuser dish
        dish_outer = self._ring_segments(0.74, y_dish, 24, cx, cy, scale, self.yaw * 0.8)
        dish_inner = self._ring_segments(0.34, y_dish + 0.07, 24, cx, cy, scale, self.yaw * 0.8)
        for i in range(24):
            p0, p1 = dish_outer[i], dish_outer[(i + 1) % 24]
            z_avg = (p0[2] + p1[2]) * 0.5
            col = frosted if z_avg > 0.0 else frosted_dim
            items.append((z_avg, "line", (p0[0], p0[1], p1[0], p1[1], col, 2)))
            items.append((z_avg - 0.01, "line", (dish_outer[i][0], dish_outer[i][1], dish_inner[i][0], dish_inner[i][1], hair, 1)))

        # 5. Segmented active outer bezel ring (mode-tinted)
        seg_count = 12
        bezel_pts = self._ring_segments(0.86, y_bezel, seg_count, cx, cy, scale, self.yaw)
        for i in range(seg_count):
            p0 = bezel_pts[i]
            p1 = bezel_pts[(i + 1) % seg_count]
            z_avg = (p0[2] + p1[2]) * 0.5
            seg_col = bright if z_avg > 0.25 else accent
            items.append((z_avg, "line", (p0[0], p0[1], p1[0], p1[1], seg_col, 4)))
            mx, my = (p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5
            items.append((z_avg + 0.02, "dot", (mx, my, 2.2, bright)))

        # Central hub axis reference
        hub = self._project(0.0, y_dish * 0.5 + y_coil * 0.5, 0.0, cx, cy, scale)
        hub_r = scale * (0.11 + (0.025 * abs(math.sin(self.time * 8.0)) if is_speaking else 0.0))
        items.append((hub[2] + 0.04, "ring", (hub[0], hub[1], hub_r * 1.45, hair)))
        items.append((hub[2] + 0.05, "dot", (hub[0], hub[1], hub_r, bright)))

        items.sort(key=lambda entry: entry[0])
        for _, kind, payload in items:
            if kind == "line":
                x0, y0, x1, y1, col, w_px = payload
                canvas.create_line(x0, y0, x1, y1, fill=col, width=w_px)
            elif kind == "dot":
                dx, dy, rad, col = payload
                canvas.create_oval(dx - rad, dy - rad, dx + rad, dy + rad, fill=col, outline="")
            elif kind == "ring":
                hx, hy, rad, col = payload
                canvas.create_oval(hx - rad, hy - rad, hx + rad, hy + rad, outline=col, width=1)