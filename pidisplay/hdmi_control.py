"""Raspberry Pi 5 HDMI output controller.

Wayland (labwc / wayfire, Raspberry Pi OS Bookworm+) uses wlr-randr; X11 uses xrandr.
On Windows / macOS dev machines every command is generated but not executed (simulation).
"""

from __future__ import annotations

import io
import os
import platform
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from .modes import analyze_mode, cvt_rb_timing, kernel_video_arg

TRANSFORM_WAYLAND = {0: "normal", 90: "90", 180: "180", 270: "270"}
ROTATE_X11 = {0: "normal", 90: "right", 180: "inverted", 270: "left"}


def x11_name(output: str) -> str:
    """Raspberry Pi KMS names connectors HDMI-A-1/2 on Wayland and HDMI-1/2 on X11."""
    return output.replace("HDMI-A-", "HDMI-")


def physical_port_label(connector: str) -> str:
    """Maps Raspberry Pi 5 Linux KMS/X11 connector names to physical board ports (HDMI0 / HDMI1)."""
    if connector in ("HDMI-A-1", "HDMI-1", "HDMI0"):
        return "HDMI0"
    if connector in ("HDMI-A-2", "HDMI-2", "HDMI1"):
        return "HDMI1"
    return connector


def _sim_modes(preferred: Tuple[int, int, float]) -> List[Dict[str, Any]]:
    rows = [
        (1920, 1080, 60.0), (1920, 1080, 59.94), (1920, 1080, 50.0), (1920, 1080, 30.0), (1920, 1080, 25.0), (1920, 1080, 24.0),
        (1680, 1050, 59.954), (1600, 900, 60.0), (1440, 900, 59.887), (1280, 1024, 75.025), (1280, 1024, 60.02),
        (1280, 720, 60.0), (1280, 720, 50.0), (1024, 768, 60.004), (800, 600, 60.317), (720, 576, 50.0), (720, 480, 59.94), (640, 480, 59.94),
    ]
    return [
        {"width": w, "height": h, "refresh": r, "preferred": (w, h, r) == preferred, "current": (w, h, r) == preferred}
        for (w, h, r) in rows
    ]


class HDMIController:
    def __init__(self) -> None:
        system = platform.system().lower()
        self.is_linux = system == "linux"
        self.is_windows = system == "windows"
        self.has_wlr_randr = bool(shutil.which("wlr-randr"))
        self.has_wlopm = bool(shutil.which("wlopm"))
        self.has_xrandr = bool(shutil.which("xrandr"))
        self.has_ddcutil = bool(shutil.which("ddcutil"))
        self.has_grim = bool(shutil.which("grim"))

    # ------------------------------------------------------------------ session
    def session_env(self) -> Dict[str, str]:
        env = dict(os.environ)
        uid = os.getuid() if hasattr(os, "getuid") else 1000
        env.setdefault("XDG_RUNTIME_DIR", f"/run/user/{uid}")
        runtime = env["XDG_RUNTIME_DIR"]
        if "WAYLAND_DISPLAY" not in env:
            for candidate in ("wayland-0", "wayland-1"):
                if os.path.exists(os.path.join(runtime, candidate)):
                    env["WAYLAND_DISPLAY"] = candidate
                    break
        env.setdefault("DISPLAY", ":0")
        bus = os.path.join(runtime, "bus")
        if os.path.exists(bus):
            env.setdefault("DBUS_SESSION_BUS_ADDRESS", f"unix:path={bus}")
        return env

    def session_kind(self) -> str:
        """'wayland', 'x11', 'none' (no desktop yet), or 'simulation' on non-Linux hosts."""
        if not self.is_linux:
            return "simulation"
        env = self.session_env()
        wl = env.get("WAYLAND_DISPLAY")
        if wl and os.path.exists(os.path.join(env["XDG_RUNTIME_DIR"], wl)):
            return "wayland"
        if os.path.exists("/tmp/.X11-unix/X0"):
            return "x11"
        return "none"

    # ------------------------------------------------------------------ outputs
    def list_outputs(self, target: str = "HDMI-A-2") -> Dict[str, Any]:
        kind = self.session_kind()
        outputs: List[Dict[str, Any]] = []
        backend = kind

        if kind == "simulation":
            backend = "simulation (dev host)"
            outputs = [
                {"name": "HDMI-A-1", "description": "Generic FHD Monitor (simulated)", "connected": True, "enabled": True,
                 "width": 1920, "height": 1080, "refresh": 60.0, "x": 0, "y": 0, "scale": 1.0, "transform": "normal",
                 "modes": _sim_modes((1920, 1080, 60.0))},
                {"name": "HDMI-A-2", "description": "Generic FHD Monitor (simulated)", "connected": True, "enabled": True,
                 "width": 1920, "height": 1080, "refresh": 60.0, "x": 1920, "y": 0, "scale": 1.0, "transform": "normal",
                 "modes": _sim_modes((1920, 1080, 60.0))},
            ]
        elif kind == "wayland" and self.has_wlr_randr:
            try:
                raw = subprocess.check_output(["wlr-randr"], env=self.session_env(), text=True, timeout=4)
                outputs = self._parse_wlr_randr(raw)
                backend = "wayland (wlr-randr)"
            except Exception as exc:
                backend = f"wayland (wlr-randr error: {exc})"
        elif kind == "x11" and self.has_xrandr:
            try:
                raw = subprocess.check_output(["xrandr", "--query"], env=self.session_env(), text=True, timeout=4)
                outputs = self._parse_xrandr(raw)
                backend = "x11 (xrandr)"
            except Exception as exc:
                backend = f"x11 (xrandr error: {exc})"
        else:
            backend = "waiting for desktop session" if kind == "none" else kind

        for o in outputs:
            norm = o["name"].replace("HDMI-", "HDMI-A-") if not o["name"].startswith("HDMI-A-") and o["name"].startswith("HDMI-") else o["name"]
            o["port"] = physical_port_label(o["name"])
            o["role"] = "PiDisplay target" if norm == target or o["name"] == target else "Primary desktop"
        return {"backend": backend, "session": kind, "outputs": outputs}

    @staticmethod
    def _parse_wlr_randr(raw: str) -> List[Dict[str, Any]]:
        outputs: List[Dict[str, Any]] = []
        cur: Optional[Dict[str, Any]] = None
        in_modes = False
        for line in raw.splitlines():
            if line and not line.startswith(" "):
                if cur:
                    outputs.append(cur)
                parts = line.split(" ", 1)
                cur = {"name": parts[0], "description": parts[1].strip().strip('"') if len(parts) > 1 else "",
                       "connected": True, "enabled": True, "width": 0, "height": 0, "refresh": 0.0,
                       "x": 0, "y": 0, "scale": 1.0, "transform": "normal", "modes": []}
                in_modes = False
                continue
            if cur is None:
                continue
            s = line.strip()
            m = re.match(r"(\d+)x(\d+) px, ([\d.]+) Hz(.*)", s)
            if m and in_modes:
                flags = m.group(4)
                mode = {"width": int(m.group(1)), "height": int(m.group(2)), "refresh": float(m.group(3)),
                        "preferred": "preferred" in flags, "current": "current" in flags}
                cur["modes"].append(mode)
                if mode["current"]:
                    cur.update(width=mode["width"], height=mode["height"], refresh=mode["refresh"])
                continue
            in_modes = s.startswith("Modes:")
            if s.startswith("Enabled:"):
                cur["enabled"] = "yes" in s.lower()
            elif s.startswith("Position:"):
                xy = s.split(":", 1)[1].strip().split(",")
                if len(xy) == 2:
                    cur["x"], cur["y"] = int(xy[0]), int(xy[1])
            elif s.startswith("Scale:"):
                try:
                    cur["scale"] = float(s.split(":", 1)[1])
                except ValueError:
                    pass
            elif s.startswith("Transform:"):
                cur["transform"] = s.split(":", 1)[1].strip()
        if cur:
            outputs.append(cur)
        return [o for o in outputs if not o["name"].startswith(("NOOP-", "HEADLESS-"))]

    @staticmethod
    def _parse_xrandr(raw: str) -> List[Dict[str, Any]]:
        outputs: List[Dict[str, Any]] = []
        cur: Optional[Dict[str, Any]] = None
        for line in raw.splitlines():
            if " connected" in line or " disconnected" in line:
                if cur:
                    outputs.append(cur)
                name = line.split()[0]
                geo = re.search(r"(\d+)x(\d+)\+(\d+)\+(\d+)", line)
                cur = {"name": name, "description": "", "connected": " connected" in line, "enabled": bool(geo),
                       "width": int(geo.group(1)) if geo else 0, "height": int(geo.group(2)) if geo else 0,
                       "refresh": 0.0, "x": int(geo.group(3)) if geo else 0, "y": int(geo.group(4)) if geo else 0,
                       "scale": 1.0, "transform": "normal", "modes": []}
                continue
            m = re.match(r"\s+(\d+)x(\d+)i?\s+(.*)", line)
            if m and cur is not None:
                w, h = int(m.group(1)), int(m.group(2))
                for rate in re.finditer(r"([\d.]+)([ *+]*)", m.group(3)):
                    flags = rate.group(2)
                    mode = {"width": w, "height": h, "refresh": float(rate.group(1)),
                            "preferred": "+" in flags, "current": "*" in flags}
                    cur["modes"].append(mode)
                    if mode["current"]:
                        cur["refresh"] = mode["refresh"]
        if cur:
            outputs.append(cur)
        return [o for o in outputs if o["connected"]]

    def find_output(self, name: str, outputs: Optional[List[Dict[str, Any]]] = None) -> Optional[Dict[str, Any]]:
        outputs = outputs if outputs is not None else self.list_outputs(name)["outputs"]
        for o in outputs:
            if o["name"] in (name, x11_name(name)):
                return o
        return None

    # ------------------------------------------------------------------ mode commands
    def build_mode_commands(
        self,
        display: Dict[str, Any],
        position: Optional[Tuple[int, int]] = None,
        scale: Optional[float] = None,
        outputs: Optional[List[Dict[str, Any]]] = None,
    ) -> List[List[str]]:
        output = display.get("output", "HDMI-A-2")
        power = bool(display.get("power", True))
        width = int(display.get("width", 1920))
        height = int(display.get("height", 1080))
        refresh = float(display.get("refresh", 60))
        rotation = int(display.get("rotation", 0))
        kind = self.session_kind()

        target = self.find_output(output, outputs)
        edid_rate: Optional[float] = None
        for m in (target or {}).get("modes", []):
            if m["width"] == width and m["height"] == height and abs(m["refresh"] - refresh) < 0.6:
                edid_rate = m["refresh"]
                break

        if kind == "x11":
            xo = x11_name(output)
            if not power:
                return [["xrandr", "--output", xo, "--off"]]
            cmds: List[List[str]] = []
            if edid_rate is not None:
                cmd = ["xrandr", "--output", xo, "--mode", f"{width}x{height}", "--rate", f"{edid_rate:.2f}"]
            else:
                t = cvt_rb_timing(width, height, refresh)
                cmds.append(["xrandr", "--newmode", t["name"], *t["modeline_args"]])
                cmds.append(["xrandr", "--addmode", xo, t["name"]])
                cmd = ["xrandr", "--output", xo, "--mode", t["name"]]
            cmd += ["--rotate", ROTATE_X11.get(rotation, "normal")]
            if position is not None:
                cmd += ["--pos", f"{position[0]}x{position[1]}"]
            cmds.append(cmd)
            return cmds

        # Wayland (and simulation previews show Wayland commands, the Raspberry Pi OS default)
        if not power:
            if self.has_wlopm or kind == "simulation":
                return [["wlopm", "--off", output]]
            return [["wlr-randr", "--output", output, "--off"]]
        cmds_wl: List[List[str]] = []
        if self.has_wlopm or kind == "simulation":
            cmds_wl.append(["wlopm", "--on", output])
        cmd = ["wlr-randr", "--output", output, "--on"]
        if edid_rate is not None:
            cmd += ["--mode", f"{width}x{height}@{edid_rate:.3f}Hz"]
        else:
            cmd += ["--custom-mode", f"{width}x{height}@{refresh:g}Hz"]
        cmd += ["--transform", TRANSFORM_WAYLAND.get(rotation, "normal")]
        if scale:
            cmd += ["--scale", f"{scale:g}"]
        if position is not None:
            cmd += ["--pos", f"{position[0]},{position[1]}"]
        cmds_wl.append(cmd)
        return cmds_wl

    def brightness_command(self, display: Dict[str, Any]) -> Optional[List[str]]:
        if not display.get("power", True):
            return None
        level = max(0, min(100, int(display.get("brightness", 100))))
        return ["ddcutil", "--display", "2", "--noverify", "setvcp", "10", str(level)]

    def run_commands(self, commands: List[List[str]]) -> List[str]:
        """Executes commands in the desktop session. Returns error strings (empty when all succeeded)."""
        errors: List[str] = []
        if self.session_kind() in ("simulation", "none"):
            return errors
        env = self.session_env()
        for cmd in commands:
            if not shutil.which(cmd[0]):
                errors.append(f"{cmd[0]} is not installed")
                continue
            try:
                res = subprocess.run(cmd, env=env, capture_output=True, text=True, timeout=6)
                if res.returncode != 0:
                    errors.append(f"{' '.join(cmd)} → {res.stderr.strip() or res.returncode}")
            except Exception as exc:
                errors.append(f"{' '.join(cmd)} → {exc}")
        return errors

    def set_brightness(self, display: Dict[str, Any]) -> None:
        cmd = self.brightness_command(display)
        if cmd and self.is_linux and self.has_ddcutil:
            subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    # ------------------------------------------------------------------ snapshots
    def snapshot_supported(self) -> bool:
        if self.is_linux:
            return self.has_grim and self.session_kind() == "wayland"
        if self.is_windows:
            try:
                from PIL import ImageGrab  # noqa: F401
                return True
            except Exception:
                return False
        return False

    def snapshot(self, output: str) -> Optional[Tuple[bytes, str]]:
        """Screen capture of an output: grim PNG on the Pi, JPEG on a Windows dev host."""
        if self.is_linux and self.snapshot_supported():
            try:
                data = subprocess.check_output(
                    ["grim", "-o", output, "-s", "0.5", "-t", "png", "-"],
                    env=self.session_env(), timeout=5,
                )
                return (data, "image/png")
            except Exception:
                return None
        if self.is_windows:
            try:
                from PIL import ImageGrab

                img = ImageGrab.grab()
                img.thumbnail((960, 960))
                buf = io.BytesIO()
                img.convert("RGB").save(buf, "JPEG", quality=70)
                return (buf.getvalue(), "image/jpeg")
            except Exception:
                return None
        return None

    # ------------------------------------------------------------------ boot persistence
    def persist_boot(self, display: Dict[str, Any]) -> Dict[str, Any]:
        output = display.get("output", "HDMI-A-2")
        info = analyze_mode(output, int(display.get("width", 1920)), int(display.get("height", 1080)),
                            float(display.get("refresh", 60)), int(display.get("rotation", 0)),
                            bool(display.get("force_enable", False)))
        arg = info["kernel_arg"]
        if not self.is_linux:
            return {"ok": True, "simulated": True, "kernel_arg": arg,
                    "message": f"Simulation: would add `{arg}` to /boot/firmware/cmdline.txt"}

        path = next((p for p in (Path("/boot/firmware/cmdline.txt"), Path("/boot/cmdline.txt")) if p.exists()), None)
        if path is None:
            return {"ok": False, "kernel_arg": arg, "message": "cmdline.txt not found"}
        tokens = [t for t in path.read_text().split() if not t.startswith(f"video={output}:")]
        tokens.append(arg)
        new_line = " ".join(tokens) + "\n"
        try:
            subprocess.run(["sudo", "-n", "cp", str(path), f"{path}.pidisplay.bak"], check=True, timeout=5)
            subprocess.run(["sudo", "-n", "tee", str(path)], input=new_line, text=True, check=True,
                           stdout=subprocess.DEVNULL, timeout=5)
        except Exception as exc:
            return {"ok": False, "kernel_arg": arg,
                    "message": f"Needs passwordless sudo to edit {path} ({exc}). Add `{arg}` manually."}
        return {"ok": True, "kernel_arg": arg, "message": f"Saved to {path} (backup: {path}.pidisplay.bak). Reboot to apply."}
