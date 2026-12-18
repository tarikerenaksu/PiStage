"""Global display-mode database and VESA CVT reduced-blanking timing generator.

Sources of modes shown to the user, in priority order:
1. Detected: modes the connected monitor advertises over EDID (read live from wlr-randr / xrandr).
2. Panels: a catalog of common HDMI panel geometries (bar/stretched LCDs, round, portable, projectors, TVs).
3. Standards: VESA DMT computer modes and CTA-861 broadcast/TV formats (50 Hz and 60 Hz regions).
4. Custom: any width x height x refresh, with CVT-RB v1 timing for panels that report no usable EDID.
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Tuple

# Raspberry Pi 5 drives two HDMI outputs at up to 4Kp60 each (594 MHz class pixel clock).
PI5_MAX_PIXEL_CLOCK_MHZ = 600.0
PI5_MAX_WIDTH = 4096
PI5_MAX_HEIGHT = 4096

COMMON_REFRESH_RATES = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 72, 75, 90, 100, 120, 144, 165, 240]


def _std(id_: str, name: str, w: int, h: int, rates: List[float], source: str, tags: str = "") -> Dict[str, Any]:
    return {"id": id_, "name": name, "width": w, "height": h, "rates": rates, "group": "standard", "source": source, "tags": tags, "rotation": 0}


def _panel(id_: str, name: str, w: int, h: int, rates: List[float], category: str, tags: str = "", rotation: int = 0) -> Dict[str, Any]:
    return {"id": id_, "name": name, "width": w, "height": h, "rates": rates, "group": "panel", "source": category, "tags": tags, "rotation": rotation}


STANDARD_MODES: List[Dict[str, Any]] = [
    # VESA Display Monitor Timings (computer monitors)
    _std("dmt-640x480", "VGA", 640, 480, [60, 72, 75], "VESA DMT", "vga 4:3"),
    _std("dmt-800x600", "SVGA", 800, 600, [56, 60, 72, 75], "VESA DMT", "svga 4:3"),
    _std("dmt-1024x768", "XGA", 1024, 768, [60, 70, 75], "VESA DMT", "xga 4:3"),
    _std("dmt-1152x864", "XGA+", 1152, 864, [75], "VESA DMT", "4:3"),
    _std("dmt-1280x768", "WXGA (5:3)", 1280, 768, [60], "VESA DMT", "wxga"),
    _std("dmt-1280x800", "WXGA (16:10)", 1280, 800, [60], "VESA DMT", "wxga"),
    _std("dmt-1280x960", "SXGA- (4:3)", 1280, 960, [60], "VESA DMT", "4:3"),
    _std("dmt-1280x1024", "SXGA", 1280, 1024, [60, 75], "VESA DMT", "sxga 5:4"),
    _std("dmt-1360x768", "WXGA (1360)", 1360, 768, [60], "VESA DMT", "hd tv"),
    _std("dmt-1366x768", "HD / WXGA", 1366, 768, [60], "VESA DMT", "laptop hd"),
    _std("dmt-1400x1050", "SXGA+", 1400, 1050, [60], "VESA DMT", "4:3"),
    _std("dmt-1440x900", "WXGA+", 1440, 900, [60, 75], "VESA DMT", "16:10"),
    _std("dmt-1600x900", "HD+", 1600, 900, [60], "VESA DMT", "16:9"),
    _std("dmt-1600x1200", "UXGA", 1600, 1200, [60], "VESA DMT", "uxga 4:3"),
    _std("dmt-1680x1050", "WSXGA+", 1680, 1050, [60], "VESA DMT", "16:10"),
    _std("dmt-1920x1200", "WUXGA", 1920, 1200, [60], "VESA DMT", "wuxga 16:10"),
    _std("dmt-2048x1152", "QWXGA", 2048, 1152, [60], "VESA DMT", "16:9"),
    _std("dmt-2560x1440", "QHD / WQHD", 2560, 1440, [60], "VESA DMT", "qhd 1440p 2k"),
    _std("dmt-2560x1600", "WQXGA", 2560, 1600, [60], "VESA DMT", "16:10"),
    # CTA-861 broadcast / TV formats (both 50 Hz and 60 Hz regions)
    _std("cta-480p", "480p (NTSC region)", 720, 480, [59.94, 60], "CTA-861", "sd ntsc tv"),
    _std("cta-576p", "576p (PAL region)", 720, 576, [50], "CTA-861", "sd pal tv"),
    _std("cta-720p", "720p HD", 1280, 720, [50, 59.94, 60], "CTA-861", "hd tv 720p"),
    _std("cta-1080p", "1080p Full HD", 1920, 1080, [23.976, 24, 25, 29.97, 30, 50, 59.94, 60], "CTA-861", "fhd tv 1080p"),
    _std("cta-2160p", "2160p 4K UHD", 3840, 2160, [23.976, 24, 25, 29.97, 30, 50, 59.94, 60], "CTA-861", "4k uhd tv 2160p"),
    _std("cta-4096", "4096 × 2160 DCI 4K", 4096, 2160, [24, 25, 30, 50, 60], "CTA-861", "4k dci cinema"),
    # High refresh monitors
    _std("hr-1080p", "1080p high refresh", 1920, 1080, [75, 100, 120, 144, 165, 240], "High refresh", "gaming 144hz"),
    _std("hr-1440p", "1440p high refresh", 2560, 1440, [75, 100, 120], "High refresh", "gaming 120hz qhd"),
    # Ultrawide
    _std("uw-2560x1080", "UW-FHD 21:9", 2560, 1080, [60, 75, 100], "Ultrawide", "ultrawide 21:9"),
    _std("uw-3440x1440", "UW-QHD 21:9", 3440, 1440, [30, 50, 60], "Ultrawide", "ultrawide 21:9"),
    _std("uw-3840x1080", "Super ultrawide 32:9", 3840, 1080, [60, 120], "Ultrawide", "ultrawide 32:9"),
    _std("uw-3840x1600", "UW-QHD+ 24:10", 3840, 1600, [30, 60], "Ultrawide", "ultrawide"),
]

PANEL_CATALOG: List[Dict[str, Any]] = [
    # Stretched / bar LCDs (sensor panels, case screens, desk bars)
    _panel("bar-1280x400", "7.9″ bar panel", 1280, 400, [60], "Bar / stretched", "bar stretched sensor panel"),
    _panel("bar-1920x480", "8.8″ bar panel", 1920, 480, [60], "Bar / stretched", "bar stretched sensor panel aida64"),
    _panel("bar-1920x720", "12.3″ automotive bar", 1920, 720, [60], "Bar / stretched", "bar automotive"),
    _panel("bar-2560x720", "14.5″ desk bar (Xeneon Edge class)", 2560, 720, [60], "Bar / stretched", "bar xeneon edge desk"),
    _panel("bar-3840x1100", "14″ ultra-wide bar", 3840, 1100, [60], "Bar / stretched", "bar stretched"),
    # Square & round
    _panel("round-480", "2.1″–4″ round / square", 480, 480, [60], "Square / round", "round square circular"),
    _panel("round-720", "4″ square / round", 720, 720, [60], "Square / round", "round square circular"),
    _panel("round-800", "3.4″ round", 800, 800, [60], "Square / round", "round circular"),
    _panel("round-1080", "5″ round / square", 1080, 1080, [60], "Square / round", "round square circular"),
    # Small HDMI LCDs
    _panel("lcd-800x480", "5″ / 7″ HDMI LCD", 800, 480, [60], "Small HDMI LCD", "small touch lcd"),
    _panel("lcd-1024x600", "7″ HDMI LCD", 1024, 600, [60], "Small HDMI LCD", "small touch lcd 7 inch"),
    _panel("lcd-1024x768", "8″ / 9.7″ 4:3 LCD", 1024, 768, [60], "Small HDMI LCD", "small lcd 4:3"),
    _panel("lcd-1280x720", "7″ HD LCD", 1280, 720, [60], "Small HDMI LCD", "small lcd hd"),
    _panel("lcd-1280x800", "10.1″ HDMI LCD", 1280, 800, [60], "Small HDMI LCD", "small lcd 10 inch"),
    _panel("lcd-1920x1200", "10.1″ WUXGA LCD", 1920, 1200, [60], "Small HDMI LCD", "lcd wuxga"),
    # Portable monitors
    _panel("port-1920x1080", "13.3″–15.6″ portable monitor", 1920, 1080, [60], "Portable monitor", "portable usb-c"),
    _panel("port-2560x1600", "16″ portable 2.5K", 2560, 1600, [60, 120], "Portable monitor", "portable 2.5k"),
    _panel("port-3840x2160", "15.6″ portable 4K OLED", 3840, 2160, [60], "Portable monitor", "portable 4k oled"),
    # Portrait (landscape-native panels rotated 90°)
    _panel("pt-1080x1920", "Portrait Full HD", 1920, 1080, [60], "Portrait", "portrait vertical signage", rotation=90),
    _panel("pt-1200x1920", "Portrait WUXGA", 1920, 1200, [60], "Portrait", "portrait vertical", rotation=90),
    _panel("pt-2160x3840", "Portrait 4K signage", 3840, 2160, [30, 60], "Portrait", "portrait vertical signage 4k", rotation=90),
    _panel("pt-480x1920", "Vertical 8.8″ bar", 1920, 480, [60], "Portrait", "portrait vertical bar", rotation=90),
    _panel("pt-400x1280", "Vertical 7.9″ bar", 1280, 400, [60], "Portrait", "portrait vertical bar", rotation=90),
    # Projectors & TVs
    _panel("proj-854x480", "Pico projector (FWVGA)", 854, 480, [60], "Projector / TV", "projector pico"),
    _panel("proj-1280x800", "WXGA projector", 1280, 800, [60], "Projector / TV", "projector"),
    _panel("tv-720p", "HD TV (PAL / NTSC)", 1280, 720, [50, 60], "Projector / TV", "tv"),
    _panel("tv-1080p", "Full HD TV (PAL / NTSC)", 1920, 1080, [24, 50, 60], "Projector / TV", "tv"),
    _panel("tv-2160p", "4K UHD TV (PAL / NTSC)", 3840, 2160, [24, 30, 50, 60], "Projector / TV", "tv 4k"),
]

_KNOWN_RATIOS: List[Tuple[int, int, str]] = [
    (1, 1, "1:1"), (5, 4, "5:4"), (4, 3, "4:3"), (3, 2, "3:2"), (16, 10, "16:10"), (5, 3, "5:3"),
    (16, 9, "16:9"), (2, 1, "2:1"), (64, 27, "21:9"), (43, 18, "21:9"), (21, 9, "21:9"), (12, 5, "24:10"), (8, 3, "8:3"), (3, 1, "3:1"),
    (16, 5, "16:5"), (32, 9, "32:9"), (4, 1, "4:1"),
]


def aspect_label(width: int, height: int) -> str:
    if width <= 0 or height <= 0:
        return "—"
    g = math.gcd(width, height)
    rw, rh = width // g, height // g
    for kw, kh, label in _KNOWN_RATIOS:
        if (rw, rh) == (kw, kh):
            return label
    ratio = width / height
    best = min(_KNOWN_RATIOS, key=lambda r: abs(ratio - r[0] / r[1]))
    diff = abs(ratio - best[0] / best[1]) / (best[0] / best[1])
    if diff < 0.01:
        return best[2]
    if diff < 0.03:
        return f"≈{best[2]}"
    if rw <= 64 and rh <= 64:
        return f"{rw}:{rh}"
    return f"{ratio:.2f}:1"


def _vsync_lines(width: int, height: int) -> int:
    ratio = width / height
    for target, lines in ((4 / 3, 4), (16 / 9, 5), (16 / 10, 6), (5 / 4, 7), (15 / 9, 7)):
        if abs(ratio - target) < 0.01:
            return lines
    return 10


def cvt_rb_timing(width: int, height: int, refresh: float) -> Dict[str, Any]:
    """VESA CVT 1.2 reduced-blanking (v1) timing, the same math as `cvt -r`."""
    h_blank, h_sync, h_front = 160, 32, 48
    v_front, min_v_back, min_vblank_us, clock_step = 3, 6, 460.0, 0.25

    v_sync = _vsync_lines(width, height)
    h_period_est = ((1_000_000.0 / refresh) - min_vblank_us) / height
    if h_period_est <= 0:
        raise ValueError("Refresh rate too high for this vertical resolution")
    vbi_lines = int(min_vblank_us / h_period_est) + 1
    act_vbi = max(vbi_lines, v_front + v_sync + min_v_back)

    v_total = height + act_vbi
    h_total = width + h_blank
    pclk = clock_step * math.floor((refresh * v_total * h_total / 1_000_000.0) / clock_step)
    actual_refresh = pclk * 1_000_000.0 / (h_total * v_total)

    hss, hse = width + h_front, width + h_front + h_sync
    vss, vse = height + v_front, height + v_front + v_sync
    name = f"{width}x{height}_{refresh:g}R"
    return {
        "name": name,
        "pixel_clock_mhz": round(pclk, 2),
        "h_total": h_total,
        "v_total": v_total,
        "h_freq_khz": round(pclk * 1000.0 / h_total, 2),
        "actual_refresh": round(actual_refresh, 3),
        "modeline_args": [f"{pclk:.2f}", str(width), str(hss), str(hse), str(h_total),
                          str(height), str(vss), str(vse), str(v_total), "+hsync", "-vsync"],
        "modeline": f'Modeline "{name}" {pclk:.2f} {width} {hss} {hse} {h_total} {height} {vss} {vse} {v_total} +hsync -vsync',
    }


def kernel_video_arg(output: str, width: int, height: int, refresh: float, rotation: int = 0, force_enable: bool = False) -> str:
    """Kernel KMS `video=` argument for /boot/firmware/cmdline.txt (applies before the desktop starts)."""
    arg = f"video={output}:{width}x{height}M@{int(round(refresh))}"
    if force_enable:
        arg += "D"
    if rotation in (90, 180, 270):
        arg += f",rotate={rotation}"
    return arg


def analyze_mode(output: str, width: int, height: int, refresh: float, rotation: int = 0, force_enable: bool = False) -> Dict[str, Any]:
    warnings: List[str] = []
    if not (160 <= width <= 8192 and 120 <= height <= 8192):
        raise ValueError("Resolution must be between 160×120 and 8192×8192")
    if not (1 <= refresh <= 360):
        raise ValueError("Refresh rate must be between 1 and 360 Hz")

    timing = cvt_rb_timing(width, height, refresh)
    if timing["pixel_clock_mhz"] > PI5_MAX_PIXEL_CLOCK_MHZ:
        warnings.append(
            f"Pixel clock {timing['pixel_clock_mhz']} MHz exceeds the Raspberry Pi 5 4Kp60 limit (~{PI5_MAX_PIXEL_CLOCK_MHZ:.0f} MHz). Lower the refresh rate."
        )
    if width > PI5_MAX_WIDTH or height > PI5_MAX_HEIGHT:
        warnings.append(f"{width}×{height} is larger than 4K; Raspberry Pi 5 may refuse this mode.")
    if width % 8:
        warnings.append("Width is not a multiple of 8; some monitors round it (e.g. 1366 → 1368).")

    eff_w, eff_h = (height, width) if rotation in (90, 270) else (width, height)
    return {
        "width": width,
        "height": height,
        "refresh": refresh,
        "rotation": rotation,
        "effective_width": eff_w,
        "effective_height": eff_h,
        "aspect": aspect_label(eff_w, eff_h),
        "megapixels": round(width * height / 1_000_000, 2),
        "timing": timing,
        "kernel_arg": kernel_video_arg(output, width, height, refresh, rotation, force_enable),
        "within_limits": not warnings or all("multiple of 8" in w for w in warnings),
        "warnings": warnings,
    }


def build_catalog(detected: Optional[List[Dict[str, Any]]] = None) -> Dict[str, Any]:
    """Merges EDID-detected modes with panel and standard catalogs."""
    entries: List[Dict[str, Any]] = []

    grouped: Dict[Tuple[int, int], Dict[str, Any]] = {}
    for m in detected or []:
        key = (int(m["width"]), int(m["height"]))
        g = grouped.setdefault(key, {"rates": [], "preferred": False, "current": False})
        rate = round(float(m.get("refresh", 60)), 3)
        if rate not in g["rates"]:
            g["rates"].append(rate)
        g["preferred"] = g["preferred"] or bool(m.get("preferred"))
        g["current"] = g["current"] or bool(m.get("current"))

    for (w, h), g in grouped.items():
        label = "Native (preferred)" if g["preferred"] else ("Current" if g["current"] else "Monitor mode")
        entries.append({
            "id": f"edid-{w}x{h}",
            "name": label,
            "width": w,
            "height": h,
            "rates": sorted(g["rates"], reverse=True),
            "group": "detected",
            "source": "EDID",
            "tags": "edid detected monitor native" if g["preferred"] else "edid detected monitor",
            "rotation": 0,
            "preferred": g["preferred"],
        })
    entries.sort(key=lambda e: (not e.get("preferred"), -(e["width"] * e["height"])))

    for e in PANEL_CATALOG + STANDARD_MODES:
        entries.append(dict(e))

    for e in entries:
        eff_w, eff_h = (e["height"], e["width"]) if e.get("rotation") in (90, 270) else (e["width"], e["height"])
        e["aspect"] = aspect_label(eff_w, eff_h)

    return {
        "entries": entries,
        "refresh_rates": COMMON_REFRESH_RATES,
        "limits": {"max_pixel_clock_mhz": PI5_MAX_PIXEL_CLOCK_MHZ, "max_width": PI5_MAX_WIDTH, "max_height": PI5_MAX_HEIGHT},
    }
