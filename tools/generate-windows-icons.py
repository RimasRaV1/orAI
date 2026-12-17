#!/usr/bin/env python3
"""Generates Nordic atmospheric Windows .ico, app PNGs, and System Tray icons for orAI.

Matches the harmonic soundwave visual identity from macos/generate-icon.swift
using only the Python standard library (zero external dependencies).
"""

import math
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "src-tauri", "icons")


def clamp(v, lo=0.0, hi=1.0):
    return lo if v < lo else (hi if v > hi else v)


def lerp(a, b, t):
    return a + (b - a) * t


def blend_over(dst, src):
    sr, sg, sb, sa = src
    dr, dg, db, da = dst
    out_a = sa + da * (1.0 - sa)
    if out_a <= 1e-6:
        return (0.0, 0.0, 0.0, 0.0)
    r = (sr * sa + dr * da * (1.0 - sa)) / out_a
    g = (sg * sa + dg * da * (1.0 - sa)) / out_a
    b = (sb * sa + db * da * (1.0 - sa)) / out_a
    return (r, g, b, out_a)


def sdf_rounded_box(px, py, cx, cy, hx, hy, radius):
    qx = abs(px - cx) - (hx - radius)
    qy = abs(py - cy) - (hy - radius)
    outside = math.hypot(max(qx, 0.0), max(qy, 0.0))
    inside = min(max(qx, qy), 0.0)
    return outside + inside - radius


def harmonic_wave_y(nx, amplitude, cycles, shift, v_offset):
    """Evaluates the raised-cosine-enveloped harmonic wave at normalized x in [0, 1]."""
    u = (nx - 0.5) * 2.0  # -1..1
    if abs(u) >= 1.0:
        return 0.5 + v_offset
    env = math.pow(max(0.0, math.cos(u * math.pi * 0.5)), 2.2)
    wave = math.cos((u + shift) * math.pi * cycles)
    return 0.5 + v_offset - wave * amplitude * env


def sample_wave_polyline(x0, x1, amplitude, cycles, shift, v_offset, steps=96):
    """Precomputes polyline segments for exact Euclidean distance and round caps."""
    span = x1 - x0
    pts = []
    for i in range(steps + 1):
        nx = i / steps
        pts.append((x0 + nx * span, harmonic_wave_y(nx, amplitude, cycles, shift, v_offset)))
    segs = []
    for i in range(steps):
        ax, ay = pts[i]
        bx, by = pts[i + 1]
        dx = bx - ax
        dy = by - ay
        len2 = dx * dx + dy * dy
        segs.append((ax, ay, dx, dy, len2))
    return segs


def polyline_distance(px, py, segs):
    """Exact minimum Euclidean distance from (px, py) to a precomputed polyline."""
    best = 1e9
    for ax, ay, dx, dy, len2 in segs:
        if len2 <= 1e-12:
            d2 = (px - ax) ** 2 + (py - ay) ** 2
        else:
            t = ((px - ax) * dx + (py - ay) * dy) / len2
            if t < 0.0:
                t = 0.0
            elif t > 1.0:
                t = 1.0
            cx = ax + t * dx
            cy = ay + t * dy
            d2 = (px - cx) ** 2 + (py - cy) ** 2
        if d2 < best:
            best = d2
    return math.sqrt(best)


def render_app_icon(size):
    """Renders the rounded-squircle atmospheric app icon at size x size RGBA."""
    buf = bytearray(size * size * 4)
    inset = 0.06
    hx = 0.5 - inset
    hy = 0.5 - inset
    radius = (1.0 - 2.0 * inset) * 0.2237
    aa = 1.15 / size

    x0 = inset + (1.0 - 2.0 * inset) * 0.13
    x1 = 1.0 - x0

    segs1 = sample_wave_polyline(x0, x1, 0.14, 2.85, -0.22, 0.022, steps=84)
    segs2 = sample_wave_polyline(x0, x1, 0.18, 2.15, 0.15, 0.005, steps=84)
    segs3 = sample_wave_polyline(x0, x1, 0.21, 2.35, -0.03, 0.018, steps=84)

    for y in range(size):
        py = (y + 0.5) / size
        for x in range(size):
            px = (x + 0.5) / size

            # Rounded card alpha
            d_card = sdf_rounded_box(px, py, 0.5, 0.5, hx, hy, radius)
            card_alpha = clamp(0.5 - d_card / aa)
            if card_alpha <= 0.0:
                continue

            # Deep atmospheric slate-navy diagonal gradient (top-right lighter like Nordic twilight)
            gt = clamp((px - inset) * 0.55 + (1.0 - py - inset) * 0.45)
            bg_r = lerp(0.028, 0.088, gt)
            bg_g = lerp(0.064, 0.190, gt)
            bg_b = lerp(0.125, 0.295, gt)
            col = (bg_r, bg_g, bg_b, 1.0)

            # Upper-right aurora cyan bloom
            da = math.hypot(px - 0.66, py - 0.24) / 0.58
            if da < 1.0:
                t = (1.0 - da) ** 2
                col = blend_over(col, (0.30, 0.88, 0.84, 0.34 * t))

            # Lower-left cool indigo bloom
            dc = math.hypot(px - 0.26, py - 0.76) / 0.48
            if dc < 1.0:
                t = (1.0 - dc) ** 2
                col = blend_over(col, (0.24, 0.44, 0.84, 0.24 * t))

            # Subtle horizon ring (visible at >= 48px)
            if size >= 48:
                d_ring = abs(math.hypot(px - 0.5, py - 0.5) - 0.30)
                ring_a = clamp(1.0 - d_ring / max(aa, 0.004)) * 0.12
                if ring_a > 0.0:
                    col = blend_over(col, (0.70, 0.94, 0.98, ring_a))

            # Subtle horizon centerline
            if size >= 32 and x0 <= px <= x1:
                d_line = abs(py - 0.5)
                line_a = clamp(1.0 - d_line / max(aa, 0.003)) * 0.14
                if line_a > 0.0:
                    col = blend_over(col, (0.75, 0.96, 1.0, line_a))

            # Wave 1: Tertiary soft indigo-cyan harmonic
            d1 = polyline_distance(px, py, segs1)
            w1 = max(0.0085, 0.75 / size)
            a1 = clamp(0.5 - (d1 - w1) / aa) * 0.38
            if a1 > 0.0:
                col = blend_over(col, (0.36, 0.72, 0.94, a1))

            # Wave 2: Secondary aurora teal-cyan harmonic
            d2 = polyline_distance(px, py, segs2)
            w2 = max(0.012, 1.0 / size)
            a2 = clamp(0.5 - (d2 - w2) / aa) * 0.68
            if a2 > 0.0:
                col = blend_over(col, (0.36, 0.90, 0.87, a2))

            # Wave 3: Primary luminous ice-white soundwave + soft glow
            d3 = polyline_distance(px, py, segs3)
            glow_a = math.exp(-((d3 / 0.042) ** 2)) * 0.38
            if glow_a > 0.01:
                col = blend_over(col, (0.45, 0.94, 0.96, glow_a))
            w3 = max(0.0165, 1.35 / size)
            a3 = clamp(0.5 - (d3 - w3) / aa) * 0.98
            if a3 > 0.0:
                col = blend_over(col, (0.96, 0.995, 1.0, a3))

            # Zenith star dot
            d_dot = math.hypot(px - 0.71, py - 0.27)
            dot_r = max(0.017, 1.1 / size)
            dot_glow = math.exp(-((d_dot / 0.04) ** 2)) * 0.45
            if dot_glow > 0.01:
                col = blend_over(col, (0.60, 0.98, 0.96, dot_glow))
            dot_a = clamp(0.5 - (d_dot - dot_r) / aa) * 0.94
            if dot_a > 0.0:
                col = blend_over(col, (0.94, 0.995, 1.0, dot_a))

            # Crisp glass inner rim highlight
            rim_d = abs(d_card + max(0.004, 0.8 / size))
            rim_a = clamp(1.0 - rim_d / max(aa, 0.005)) * 0.22
            if rim_a > 0.0:
                col = blend_over(col, (0.84, 0.95, 1.0, rim_a))

            idx = (y * size + x) * 4
            buf[idx] = int(clamp(col[0]) * 255 + 0.5)
            buf[idx + 1] = int(clamp(col[1]) * 255 + 0.5)
            buf[idx + 2] = int(clamp(col[2]) * 255 + 0.5)
            buf[idx + 3] = int(clamp(col[3] * card_alpha) * 255 + 0.5)

    return bytes(buf)


def render_tray_icon(size, playing=False):
    """Renders a crisp, high-contrast System Tray waveform icon for Windows 11."""
    buf = bytearray(size * size * 4)
    aa = 1.15 / size

    if playing:
        segs_w2 = sample_wave_polyline(0.18, 0.82, 0.16, 1.9, 0.18, 0.015, steps=64)
        segs_w1 = sample_wave_polyline(0.15, 0.85, 0.21, 2.1, -0.02, 0.0, steps=64)
    else:
        segs_w2 = sample_wave_polyline(0.12, 0.88, 0.17, 1.9, 0.18, 0.015, steps=64)
        segs_w1 = sample_wave_polyline(0.09, 0.91, 0.23, 2.1, -0.02, 0.0, steps=64)

    for y in range(size):
        py = (y + 0.5) / size
        for x in range(size):
            px = (x + 0.5) / size
            col = (0.0, 0.0, 0.0, 0.0)

            if playing:
                # Filled subtle dark-aurora circle badge with luminous cyan-white waveform
                d_bg = math.hypot(px - 0.5, py - 0.5) - 0.45
                bg_a = clamp(0.5 - d_bg / aa)
                if bg_a > 0.0:
                    col = blend_over(col, (0.08, 0.27, 0.38, 0.98 * bg_a))
                    rim = clamp(1.0 - abs(d_bg + 0.022) / (aa * 1.5)) * 0.65
                    if rim > 0.0:
                        col = blend_over(col, (0.45, 0.94, 0.92, rim * bg_a))

                d_w2 = polyline_distance(px, py, segs_w2)
                a_w2 = clamp(0.5 - (d_w2 - 0.026) / aa) * 0.72
                if a_w2 > 0.0:
                    col = blend_over(col, (0.42, 0.94, 0.90, a_w2))

                d_w1 = polyline_distance(px, py, segs_w1)
                a_w1 = clamp(0.5 - (d_w1 - 0.042) / aa) * 0.99
                if a_w1 > 0.0:
                    col = blend_over(col, (0.98, 1.0, 1.0, a_w1))
            else:
                # Clean dark-haloed luminous soundwave readable on both dark & light Windows 11 taskbars
                d_w2 = polyline_distance(px, py, segs_w2)
                d_w1 = polyline_distance(px, py, segs_w1)

                halo = clamp(0.5 - (min(d_w1, d_w2) - 0.082) / (aa * 1.5)) * 0.68
                if halo > 0.0:
                    col = blend_over(col, (0.04, 0.08, 0.15, halo))

                a_w2 = clamp(0.5 - (d_w2 - 0.028) / aa) * 0.68
                if a_w2 > 0.0:
                    col = blend_over(col, (0.52, 0.86, 0.98, a_w2))

                a_w1 = clamp(0.5 - (d_w1 - 0.044) / aa) * 0.99
                if a_w1 > 0.0:
                    col = blend_over(col, (0.96, 0.99, 1.0, a_w1))

            idx = (y * size + x) * 4
            buf[idx] = int(clamp(col[0]) * 255 + 0.5)
            buf[idx + 1] = int(clamp(col[1]) * 255 + 0.5)
            buf[idx + 2] = int(clamp(col[2]) * 255 + 0.5)
            buf[idx + 3] = int(clamp(col[3]) * 255 + 0.5)

    return bytes(buf)


def encode_png(width, height, rgba_bytes):
    def chunk(tag, data):
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    raw = bytearray()
    stride = width * 4
    for y in range(height):
        raw.append(0)  # Filter type 0 (None)
        raw.extend(rgba_bytes[y * stride : (y + 1) * stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + chunk(b"IEND", b"")
    )


def encode_ico(sized_pngs):
    """Encodes a standard Windows multi-resolution ICO file with embedded PNG frames."""
    count = len(sized_pngs)
    header = struct.pack("<HHH", 0, 1, count)
    entries = bytearray()
    offset = 6 + count * 16
    blobs = bytearray()

    for size, png_data in sized_pngs:
        dim = 0 if size >= 256 else size
        entries.extend(
            struct.pack(
                "<BBBBHHII",
                dim,
                dim,
                0,
                0,
                1,
                32,
                len(png_data),
                offset,
            )
        )
        blobs.extend(png_data)
        offset += len(png_data)

    return header + bytes(entries) + bytes(blobs)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)

    # Multi-resolution app icon sizes for .ico and Tauri bundle
    ico_sizes = [16, 32, 48, 64, 128, 256]
    rendered_pngs = {}
    for s in ico_sizes:
        rgba = render_app_icon(s)
        rendered_pngs[s] = encode_png(s, s, rgba)

    # Write Tauri bundle PNGs
    with open(os.path.join(OUT_DIR, "32x32.png"), "wb") as f:
        f.write(rendered_pngs[32])
    with open(os.path.join(OUT_DIR, "128x128.png"), "wb") as f:
        f.write(rendered_pngs[128])
    with open(os.path.join(OUT_DIR, "128x128@2x.png"), "wb") as f:
        f.write(rendered_pngs[256])
    with open(os.path.join(OUT_DIR, "icon.png"), "wb") as f:
        f.write(rendered_pngs[256])

    # Write multi-resolution Windows .ico
    ico_bytes = encode_ico([(s, rendered_pngs[s]) for s in ico_sizes])
    with open(os.path.join(OUT_DIR, "icon.ico"), "wb") as f:
        f.write(ico_bytes)

    # Write System Tray icons (idle & playing)
    tray_idle_png = encode_png(32, 32, render_tray_icon(32, playing=False))
    tray_playing_png = encode_png(32, 32, render_tray_icon(32, playing=True))
    with open(os.path.join(OUT_DIR, "tray-idle.png"), "wb") as f:
        f.write(tray_idle_png)
    with open(os.path.join(OUT_DIR, "tray-playing.png"), "wb") as f:
        f.write(tray_playing_png)

    print(f"Generated Windows icons in {OUT_DIR}")


if __name__ == "__main__":
    main()
