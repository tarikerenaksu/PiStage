"""Open desktop window discovery for HDMI-A-1 -> HDMI-A-2 window casting.

- Wayland (Raspberry Pi 5 labwc): `wlrctl toplevel list`
- X11: `wmctrl -lx`
- Windows dev host: real open visible desktop windows via Win32 EnumWindows (fallback samples if none)
"""

from __future__ import annotations

import shutil
import subprocess
from typing import Any, Dict, List

from .hdmi_control import HDMIController

IGNORED_TITLES = {"", "Program Manager", "Default IME", "MSCTFIME UI"}
IGNORED_APP_IDS = {"pistage-display", "pistage-web", "pidisplay-display", "pidisplay-web", "wf-panel-pi", "waybar", "panel"}


def _list_wayland(hdmi: HDMIController) -> Dict[str, Any]:
    if not shutil.which("wlrctl"):
        return {
            "backend": "wayland (wlrctl missing)",
            "windows": [],
            "warning": "`wlrctl` is required to list open desktop windows. Run: sudo apt install wlrctl",
        }
    try:
        raw = subprocess.check_output(["wlrctl", "toplevel", "list"], env=hdmi.session_env(), text=True, timeout=4)
    except Exception as exc:
        return {"backend": "wayland (wlrctl error)", "windows": [], "warning": str(exc)}

    windows: List[Dict[str, Any]] = []
    for idx, line in enumerate(raw.splitlines()):
        if ":" not in line:
            continue
        app_id, title = line.split(":", 1)
        app_id = app_id.strip()
        title = title.strip()
        if not title or app_id.lower() in IGNORED_APP_IDS or "PiDisplay — HDMI1" in title:
            continue
        windows.append({
            "id": f"wl-{idx}-{app_id}",
            "app_id": app_id,
            "title": title,
            "source": "HDMI0",
            "backend": "wayland",
        })
    return {"backend": "wayland (wlrctl)", "windows": windows, "warning": ""}


def _list_x11(hdmi: HDMIController) -> Dict[str, Any]:
    if not shutil.which("wmctrl"):
        return {
            "backend": "x11 (wmctrl missing)",
            "windows": [],
            "warning": "`wmctrl` is required to list open desktop windows. Run: sudo apt install wmctrl",
        }
    try:
        raw = subprocess.check_output(["wmctrl", "-lx"], env=hdmi.session_env(), text=True, timeout=4)
    except Exception as exc:
        return {"backend": "x11 (wmctrl error)", "windows": [], "warning": str(exc)}

    windows: List[Dict[str, Any]] = []
    for line in raw.splitlines():
        parts = line.split(None, 4)
        if len(parts) < 5:
            continue
        wid, _desk, wm_class, _host, title = parts
        app_id = wm_class.split(".")[0].strip()
        title = title.strip()
        if not title or app_id.lower() in IGNORED_APP_IDS or "PiDisplay — HDMI1" in title:
            continue
        windows.append({
            "id": wid,
            "app_id": app_id,
            "title": title,
            "source": "HDMI0",
            "backend": "x11",
        })
    return {"backend": "x11 (wmctrl)", "windows": windows, "warning": ""}


def _list_windows_dev() -> Dict[str, Any]:
    """Lists real open visible desktop windows on Windows so the picker can be tested live."""
    windows: List[Dict[str, Any]] = []
    try:
        import ctypes
        from ctypes import wintypes

        user32 = ctypes.windll.user32
        psapi = ctypes.windll.psapi
        kernel32 = ctypes.windll.kernel32

        enum_proc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

        def callback(hwnd, _lparam):
            if not user32.IsWindowVisible(hwnd):
                return True
            length = user32.GetWindowTextLengthW(hwnd)
            if length <= 0:
                return True
            buf = ctypes.create_unicode_buffer(length + 1)
            user32.GetWindowTextW(hwnd, buf, length + 1)
            title = buf.value.strip()
            if title in IGNORED_TITLES or "PiDisplay — HDMI1" in title:
                return True

            pid = wintypes.DWORD()
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
            app_id = "app"
            hproc = kernel32.OpenProcess(0x0400 | 0x0010, False, pid.value)
            if hproc:
                try:
                    name_buf = ctypes.create_unicode_buffer(260)
                    if psapi.GetModuleBaseNameW(hproc, None, name_buf, 260):
                        app_id = name_buf.value.rsplit(".", 1)[0].lower()
                finally:
                    kernel32.CloseHandle(hproc)

            windows.append({
                "id": f"win-{hwnd}",
                "app_id": app_id,
                "title": title,
                "source": "HDMI0",
                "backend": "simulation",
            })
            return True

        user32.EnumWindows(enum_proc(callback), 0)
    except Exception:
        pass

    if not windows:
        windows = [
            {"id": "sim-chromium", "app_id": "chromium", "title": "YouTube — Chromium", "source": "HDMI0", "backend": "simulation"},
            {"id": "sim-vlc", "app_id": "vlc", "title": "VLC media player", "source": "HDMI0", "backend": "simulation"},
            {"id": "sim-terminal", "app_id": "lxterminal", "title": "pi@raspberrypi: ~", "source": "HDMI0", "backend": "simulation"},
        ]
    return {"backend": "simulation (desktop windows)", "windows": windows[:24], "warning": ""}


def list_open_windows(hdmi: HDMIController) -> Dict[str, Any]:
    kind = hdmi.session_kind()
    if kind == "wayland":
        return _list_wayland(hdmi)
    if kind == "x11":
        return _list_x11(hdmi)
    if kind == "simulation":
        return _list_windows_dev()
    return {"backend": kind, "windows": [], "warning": "Desktop session not detected yet."}
