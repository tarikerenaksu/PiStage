"""HDMI-A-2 output mode manager.

Each mode decides what physically runs on the second HDMI port:

  canvas   Telemetry canvas scenes (Chromium kiosk -> /display)
  media    Photos / videos / slideshow (browser renderer, or mpv with hardware decoding)
  app      One web page or native program fullscreen, cursor kept off the screen
  desktop  Plain extended desktop (PiStage releases the output)
  mirror   1:1 copy of HDMI-A-1 (layout overlap, wl-mirror, or xrandr --same-as)

The manager owns the long-running process, restarts it if it crashes, and waits for the
desktop session at boot. On non-Linux hosts it only plans commands (simulation).
"""

from __future__ import annotations

import os
import shlex
import shutil
import signal
import subprocess
import threading
import time
from collections import deque
from pathlib import Path
from typing import Any, Callable, Deque, Dict, List, Optional, Tuple

from .hdmi_control import HDMIController, physical_port_label, x11_name

MODE_LABELS = {
    "canvas": "Telemetry Canvas",
    "media": "Photo & Video",
    "app": "Application",
    "desktop": "Extended Desktop",
    "mirror": "Mirror",
}

APP_PRESETS: List[Dict[str, Any]] = [
    {"id": "custom-web", "name": "Custom web page", "kind": "web", "url": "https://", "identifier": "pistage-web"},
    {"id": "home-assistant", "name": "Home Assistant dashboard", "kind": "web",
     "url": "http://homeassistant.local:8123/lovelace/0", "identifier": "pistage-web"},
    {"id": "grafana", "name": "Grafana dashboard (kiosk)", "kind": "web",
     "url": "http://localhost:3000/dashboards?kiosk", "identifier": "pistage-web"},
    {"id": "windy", "name": "Windy weather radar", "kind": "web", "url": "https://www.windy.com", "identifier": "pistage-web"},
    {"id": "vlc", "name": "VLC media player", "kind": "native", "command": "vlc --fullscreen --no-video-title-show --mouse-hide-timeout=0",
     "identifier": "vlc", "force_fullscreen": True},
    {"id": "kodi", "name": "Kodi media center", "kind": "native", "command": "kodi --standalone",
     "identifier": "kodi", "force_fullscreen": False},
    {"id": "obs", "name": "OBS Studio", "kind": "native", "command": "obs", "identifier": "com.obsproject.Studio",
     "force_fullscreen": True},
    {"id": "htop", "name": "Terminal running htop", "kind": "native", "command": "lxterminal --no-remote -e htop",
     "identifier": "lxterminal", "force_fullscreen": True},
    {"id": "custom-native", "name": "Custom program", "kind": "native", "command": "", "identifier": "",
     "force_fullscreen": True},
]

BROWSER_PLAYABLE = {"image", "gif", "video"}
LABWC_BEGIN = "<!-- PISTAGE:BEGIN (managed by PiStage, edits here are overwritten) -->"
LABWC_END = "<!-- PISTAGE:END -->"
LABWC_KB_BEGIN = "<!-- PISTAGE-KB:BEGIN (managed by PiStage) -->"
LABWC_KB_END = "<!-- PISTAGE-KB:END -->"
_LEGACY_LABWC_MARKERS = (
    ("<!-- PIDISPLAY:BEGIN (managed by PiDisplay, edits here are overwritten) -->", "<!-- PIDISPLAY:END -->"),
    ("<!-- PIDISPLAY-KB:BEGIN (managed by PiDisplay) -->", "<!-- PIDISPLAY-KB:END -->"),
)


def _fmt(cmd: List[str]) -> str:
    return " ".join(shlex.quote(c) for c in cmd)


class OutputManager:
    def __init__(self, hdmi: HDMIController, base_dir: Path, media_dir: Path, port: int = 5050) -> None:
        self.hdmi = hdmi
        self.base_dir = base_dir
        self.media_dir = media_dir
        self.port = port
        self.kiosk_script = base_dir / "pi" / "launch_hdmi1_kiosk.sh"
        self.log_path = media_dir.parent / "output.log"
        self.simulated = not hdmi.is_linux

        self._lock = threading.RLock()
        self._plan: Optional[Dict[str, Any]] = None
        self._proc: Optional[subprocess.Popen] = None
        self._aux: List[subprocess.Popen] = []
        self._cursor_stop: Optional[threading.Event] = None
        self._spawn_sig: Optional[Tuple] = None
        self._pending_oneshots = False
        self._started_at = 0.0
        self._restart_times: Deque[float] = deque(maxlen=6)
        self._state = "idle"
        self._errors: List[str] = []
        self._log: Deque[str] = deque(maxlen=40)

    # ------------------------------------------------------------------ public
    def apply(self, output_cfg: Dict[str, Any], display_cfg: Dict[str, Any], media_library: List[Dict[str, Any]]) -> Dict[str, Any]:
        with self._lock:
            plan = self._build_plan(output_cfg, display_cfg, media_library)
            self._plan = plan
            self._errors = list(plan["warnings"])
            self._note(f"apply → {plan['summary']}")

            new_sig = (tuple(plan["spawn"]), tuple(sorted(plan["spawn_env"].items()))) if plan["spawn"] else None
            alive = self._proc is not None and self._proc.poll() is None
            restart_needed = new_sig != self._spawn_sig or (new_sig is not None and not alive and not self.simulated)

            if restart_needed:
                self._stop_processes()

            if self.simulated:
                self._spawn_sig = new_sig
                self._state = "simulated" if plan["spawn"] or plan["oneshot"] else "idle"
                self._started_at = time.time() if restart_needed else self._started_at
                return self.status()

            if self.hdmi.session_kind() == "none":
                self._pending_oneshots = True
                self._spawn_sig = None
                self._state = "waiting for desktop session"
                return self.status()

            self._run_oneshots(plan)
            if restart_needed:
                self._spawn_sig = new_sig
                if plan["spawn"]:
                    self._start_spawn(plan)
                else:
                    self._state = "applied"
            # Always keep cursor guard synchronized even when no new process was spawned (e.g. existing window cast or toggling hide_cursor)
            self._sync_cursor_guard(plan)
            return self.status()

    def tick(self) -> None:
        """Supervisor: called every few seconds by the server loop."""
        if self.simulated:
            return
        with self._lock:
            plan = self._plan
            if not plan:
                return
            if self.hdmi.session_kind() == "none":
                self._state = "waiting for desktop session"
                return
            if self._pending_oneshots:
                self._note("desktop session detected, applying output configuration")
                self._run_oneshots(plan)
                if plan["spawn"]:
                    self._spawn_sig = (tuple(plan["spawn"]), tuple(sorted(plan["spawn_env"].items())))
                    self._start_spawn(plan)
                else:
                    self._state = "applied"
                return
            if not plan["spawn"] or self._proc is None:
                return
            code = self._proc.poll()
            if code is None:
                return
            self._note(f"process exited with code {code}")
            if not plan.get("restart", True):
                self._state = f"exited ({code})"
                return
            now = time.time()
            recent = [t for t in self._restart_times if now - t < 60]
            if len(recent) >= 5:
                self._state = "crash loop: stopped after 5 restarts in 60 s"
                self._errors.append(f"{plan['spawn'][0]} keeps exiting. Check the command and data/output.log.")
                self._proc = None
                return
            self._restart_times.append(now)
            self._start_spawn(plan)

    def restart(self) -> Dict[str, Any]:
        with self._lock:
            self._stop_processes()
            self._spawn_sig = None
            if self._plan and self._plan["spawn"] and not self.simulated:
                self._start_spawn(self._plan)
                self._spawn_sig = (tuple(self._plan["spawn"]), tuple(sorted(self._plan["spawn_env"].items())))
            return self.status()

    def release_to_desktop(self, display_cfg: Dict[str, Any]) -> Dict[str, Any]:
        """Stops all PiStage output processes, clears managed labwc window rules, and restores normal desktop use."""
        with self._lock:
            self._stop_processes()
            self._spawn_sig = None
            target = display_cfg.get("output", "HDMI-A-2")
            listing = self.hdmi.list_outputs(target)
            outputs = listing["outputs"]
            primary = next((o for o in outputs if o["name"] not in (target, x11_name(target))), None)
            self._errors = []

            if not self.simulated and self.hdmi.session_kind() == "wayland":
                try:
                    self._clear_labwc_rules()
                except Exception as exc:
                    self._errors.append(f"labwc cleanup: {exc}")

                # Wake output and restore preferred/current mode at 0 deg rotation, 1x scale
                t_out = self.hdmi.find_output(target, outputs)
                if t_out is not None:
                    pref = next((m for m in t_out.get("modes", []) if m.get("preferred")), None)
                    cur = next((m for m in t_out.get("modes", []) if m.get("current")), None)
                    chosen = cur or pref
                    restore_disp = dict(display_cfg)
                    restore_disp["power"] = True
                    restore_disp["rotation"] = 0
                    if chosen:
                        restore_disp["width"] = chosen["width"]
                        restore_disp["height"] = chosen["height"]
                        restore_disp["refresh"] = chosen["refresh"]
                    pos = self._extended_position(primary, restore_disp, "right-of")
                    cmds = self.hdmi.build_mode_commands(restore_disp, position=pos, scale=1.0, outputs=outputs)
                    self._errors += self.hdmi.run_commands(cmds)

            self._plan = {
                "mode": "desktop",
                "summary": f"Released {physical_port_label(target)} to normal Raspberry Pi desktop",
                "oneshot": [],
                "spawn": None,
                "spawn_env": {},
                "aux": [],
                "restart": False,
                "warnings": [],
                "media_engine": None,
                "snapshot_target": target,
            }
            self._state = "applied" if not self.simulated else "simulated"
            self._note(self._plan["summary"])
            return self.status()

    def shutdown(self) -> None:
        with self._lock:
            self._stop_processes()

    def preview_strategy(self, mode: str) -> str:
        """How the Studio should preview the target port: /display iframe, or a live grim screen capture."""
        plan = self._plan or {}
        if plan.get("disconnected"):
            return "iframe"
        if mode in ("canvas",):
            return "iframe"
        if mode == "media":
            engine = plan.get("media_engine") or "browser"
            if engine == "browser":
                return "iframe"
        if self.hdmi.is_linux and self.hdmi.snapshot_supported():
            return "snapshot"
        if self.hdmi.is_windows and mode == "mirror" and self.hdmi.snapshot_supported():
            return "snapshot"
        return "iframe"

    def status(self) -> Dict[str, Any]:
        with self._lock:
            plan = self._plan or {}
            alive = self._proc is not None and self._proc.poll() is None
            mode = plan.get("mode", "canvas")
            return {
                "mode": mode,
                "mode_label": MODE_LABELS.get(mode, mode),
                "summary": plan.get("summary", ""),
                "state": self._state,
                "simulated": self.simulated,
                "session": self.hdmi.session_kind(),
                "pid": self._proc.pid if alive else None,
                "uptime_sec": int(time.time() - self._started_at) if (alive or self.simulated) and self._started_at else 0,
                "process": _fmt(plan["spawn"]) if plan.get("spawn") else None,
                "commands": [_fmt(c) if isinstance(c, list) else f"# {c['label']}" for c in plan.get("oneshot", [])]
                + ([_fmt(plan["spawn"]) + "   # supervised"] if plan.get("spawn") else [])
                + [_fmt(a) + "   # helper" for a in plan.get("aux", [])],
                "errors": list(self._errors),
                "log": list(self._log)[-12:],
                "preview": self.preview_strategy(mode),
                "snapshot_target": plan.get("snapshot_target"),
            }

    # ------------------------------------------------------------------ planning
    def _build_plan(self, out: Dict[str, Any], disp: Dict[str, Any], library: List[Dict[str, Any]]) -> Dict[str, Any]:
        mode = out.get("mode", "canvas")
        target = disp.get("output", "HDMI-A-2")
        session = self.hdmi.session_kind()
        wayland = session in ("wayland", "simulation", "none")
        tool_ok = (lambda name: True) if self.simulated else (lambda name: bool(shutil.which(name)))

        listing = self.hdmi.list_outputs(target)
        outputs = listing["outputs"]
        primary = next((o for o in outputs if o["name"] not in (target, x11_name(target))), None)

        plan: Dict[str, Any] = {
            "mode": mode, "summary": "", "oneshot": [], "spawn": None, "spawn_env": {}, "aux": [],
            "restart": True, "warnings": [], "media_engine": None, "snapshot_target": target,
            "post_fullscreen_id": None, "post_hide_cursor": False,
        }

        def need(tool: str, pkg: Optional[str] = None) -> bool:
            if tool_ok(tool):
                return True
            plan["warnings"].append(f"`{tool}` is not installed. Run: sudo apt install {pkg or tool}")
            return False

        if not disp.get("power", True):
            plan["oneshot"] = self.hdmi.build_mode_commands(disp, outputs=outputs)
            plan["summary"] = f"{physical_port_label(target)} powered off"
            return plan

        if not self.simulated and self.hdmi.find_output(target, outputs) is None:
            port_lbl = physical_port_label(target)
            avail = ", ".join(f"{o.get('port', o['name'])} ({o['name']})" for o in outputs) or "none"
            plan["disconnected"] = True
            plan["warnings"].append(
                f"{port_lbl} ({target}) is not connected right now (connected: {avail}). "
                f"Plug a display into {port_lbl} or click a connected display in HDMI1 Display to switch ports."
            )
            plan["summary"] = f"Waiting for display on {port_lbl} ({target})"
            return plan

        desktop = out.get("desktop", {})
        extended_pos = self._extended_position(primary, disp, desktop.get("position", "right-of"))
        hide_cursor = bool(out.get("hide_cursor", True))

        if mode == "mirror":
            self._plan_mirror(plan, out.get("mirror", {}), disp, target, primary, outputs, extended_pos, session, need)
            return plan

        scale = float(desktop.get("scale", 1.0)) if mode == "desktop" else None
        plan["oneshot"] += self.hdmi.build_mode_commands(disp, position=extended_pos, scale=scale, outputs=outputs)

        if mode == "desktop":
            where = desktop.get("position", "right-of").replace("-", " ")
            prim_lbl = physical_port_label(primary["name"]) if primary else "HDMI0"
            plan["summary"] = f"Extended desktop {where} {prim_lbl} at {scale:g}× scale"
            return plan

        if mode == "canvas":
            self._spawn_kiosk(plan, f"http://127.0.0.1:{self.port}/display", "display")
            plan["oneshot"].append({
                "label": f"labwc window rule: pistage-display → {target}",
                "fn": lambda: self._ensure_labwc_rules(target, "pistage-display", False, hide_cursor),
            })
            plan["summary"] = "Telemetry canvas in Chromium kiosk"
        elif mode == "media":
            self._plan_media(plan, out.get("media", {}), library, target, hide_cursor, need)
        elif mode == "app":
            self._plan_app(plan, out.get("app", {}), target, primary, extended_pos, disp, session, hide_cursor, need)

        wants_cursor_hide = bool(plan["spawn"]) or (mode == "app" and out.get("app", {}).get("kind") == "existing")
        if hide_cursor and wants_cursor_hide:
            self._plan_cursor(plan, desktop.get("position", "right-of"), session, target, primary, need)
        return plan

    def _extended_position(self, primary: Optional[Dict[str, Any]], disp: Dict[str, Any], where: str) -> Tuple[int, int]:
        if primary is None:
            return (0, 0)
        pw = int(primary["width"])
        ph = int(primary["height"]) if primary else 1080
        px = int(primary.get("x", 0)) if primary else 0
        py = int(primary.get("y", 0)) if primary else 0
        w, h = int(disp.get("width", 1920)), int(disp.get("height", 1080))
        if int(disp.get("rotation", 0)) in (90, 270):
            w, h = h, w
        if where == "left-of":
            return (px - w, py)
        if where == "above":
            return (px, py - h)
        if where == "below":
            return (px, py + ph)
        return (px + pw, py)

    def _spawn_kiosk(self, plan: Dict[str, Any], url: str, profile: str, app_class: str = "pistage-display") -> None:
        plan["spawn"] = ["bash", str(self.kiosk_script)]
        plan["spawn_env"] = {
            "PISTAGE_URL": url,
            "PISTAGE_PROFILE": profile,
            "PISTAGE_CLASS": app_class,
            "PISTAGE_OUTPUT": plan["snapshot_target"],
        }

    def _plan_media(self, plan: Dict[str, Any], media: Dict[str, Any], library: List[Dict[str, Any]], target: str, hide_cursor: bool, need: Callable) -> None:
        by_id = {m["id"]: m for m in library}
        items = [by_id[i] for i in media.get("items", []) if i in by_id]
        engine = media.get("engine", "browser")
        plan["media_engine"] = engine
        if engine == "mpv" and items and need("mpv"):
            dur = max(1, int(media.get("image_duration", 10)))
            args = ["mpv", "--fs", f"--fs-screen-name={target}", "--no-osc", "--osd-level=0", "--no-terminal",
                    "--cursor-autohide=always", "--hwdec=auto-safe", "--loop-playlist=inf",
                    f"--image-display-duration={dur}"]
            fit = media.get("fit", "contain")
            if fit == "cover":
                args.append("--panscan=1.0")
            elif fit == "fill":
                args.append("--keepaspect=no")
            if media.get("shuffle"):
                args.append("--shuffle")
            if media.get("mute", True):
                args.append("--mute=yes")
            args += [str(self.media_dir / m["filename"]) for m in items]
            plan["spawn"] = args
            plan["summary"] = f"mpv playing {len(items)} item(s) with hardware decoding"
            return
        plan["media_engine"] = "browser"
        self._spawn_kiosk(plan, f"http://127.0.0.1:{self.port}/display", "display")
        unsupported = [m["name"] for m in items if m.get("kind") not in BROWSER_PLAYABLE]
        if unsupported:
            plan["warnings"].append(f"Browser engine skips {len(unsupported)} file(s) it cannot decode; switch to mpv for MKV/MOV/HEVC.")
        plan["summary"] = f"Browser player: {len(items)} item(s)" if items else "Browser player: no media selected"

    def _plan_app(
        self,
        plan: Dict[str, Any],
        app: Dict[str, Any],
        target: str,
        primary: Optional[Dict[str, Any]],
        extended_pos: Tuple[int, int],
        disp: Dict[str, Any],
        session: str,
        hide_cursor: bool,
        need: Callable,
    ) -> None:
        plan["restart"] = bool(app.get("restart_on_exit", True))
        kind = app.get("kind", "existing")

        if kind == "existing":
            app_id = (app.get("window_app_id") or "").strip()
            title = (app.get("window_title") or "").strip()
            wid = (app.get("window_id") or "").strip()
            fullscreen = bool(app.get("force_fullscreen", True))
            primary_name = primary["name"] if primary else "HDMI-A-1"

            if not app_id and not title and not wid:
                plan["warnings"].append(f"Select an open window from the main desktop ({physical_port_label(primary_name)}).")
                plan["summary"] = "Open window: none selected"
                return

            if session == "x11":
                if need("wmctrl"):
                    target_arg = wid if wid.startswith("0x") else (title or app_id)
                    id_flags = ["-i", "-r", target_arg] if wid.startswith("0x") else ["-r", target_arg]
                    w, h = int(disp.get("width", 1920)), int(disp.get("height", 1080))
                    if int(disp.get("rotation", 0)) in (90, 270):
                        w, h = h, w
                    plan["oneshot"].append(["wmctrl", *id_flags, "-b", "remove,maximized_vert,maximized_horz,fullscreen"])
                    plan["oneshot"].append(["wmctrl", *id_flags, "-e", f"0,{extended_pos[0]},{extended_pos[1]},{w},{h}"])
                    if fullscreen:
                        plan["oneshot"].append(["wmctrl", *id_flags, "-b", "add,fullscreen"])
            else:
                # Wayland (labwc): focus existing window via wlrctl, move to target output if multi-monitor,
                # and set fullscreen directly via wlrctl toplevel fullscreen.
                same_output = primary is None or primary_name == target
                if not same_output:
                    plan["oneshot"].append({
                        "label": f"labwc keybinds: MoveToOutput {target} (C-A-S-F10) & return to {primary_name} (C-A-S-F12)",
                        "fn": lambda: self._ensure_labwc_keybinds(target, primary_name),
                    })
                if need("wlrctl"):
                    match_args: List[str] = []
                    if app_id:
                        match_args.append(f"app_id:{app_id}")
                    if title:
                        match_args.append(f"title:{title}")
                    plan["oneshot"].append(["wlrctl", "toplevel", "focus", *match_args])
                    if not same_output and need("wtype"):
                        plan["oneshot"].append(["wtype", "-M", "ctrl", "-M", "alt", "-M", "shift", "-k", "F10", "-m", "shift", "-m", "alt", "-m", "ctrl"])
                    if fullscreen:
                        plan["oneshot"].append(["wlrctl", "toplevel", "fullscreen", *match_args])

            label = title or app_id
            plan["summary"] = f"Open window `{label}` → {physical_port_label(target)}{' (fullscreen)' if fullscreen else ''}"
            return

        if kind == "web":
            url = (app.get("url") or "").strip()
            if not url or url in ("https://", "http://"):
                plan["warnings"].append("Enter a web address for the application.")
                plan["summary"] = "Application: no URL set"
                return
            self._spawn_kiosk(plan, url, "web", "pistage-web")
            plan["oneshot"].append({"label": f"labwc window rule: pistage-web → {target}",
                                    "fn": lambda: self._ensure_labwc_rules(target, "pistage-web", False, hide_cursor)})
            plan["summary"] = f"Web page {url}"
            return

        command = (app.get("command") or "").strip()
        if not command:
            plan["warnings"].append("Enter the program to run.")
            plan["summary"] = "Application: no command set"
            return
        try:
            argv = shlex.split(command)
        except ValueError as exc:
            plan["warnings"].append(f"Command could not be parsed: {exc}")
            return
        # Ensure lxterminal runs in its own supervised process rather than delegating to an existing daemon
        if argv[0] in ("lxterminal", "/usr/bin/lxterminal") and "--no-remote" not in argv:
            argv.insert(1, "--no-remote")
        # Ensure VLC hides its cursor/fullscreen controller immediately when hide_cursor is enabled
        if hide_cursor and argv[0] in ("vlc", "/usr/bin/vlc") and not any(a.startswith("--mouse-hide-timeout") for a in argv):
            argv.append("--mouse-hide-timeout=0")
        if not self.simulated and not shutil.which(argv[0]):
            plan["warnings"].append(f"`{argv[0]}` was not found on the Raspberry Pi.")
        identifier = (app.get("identifier") or Path(argv[0]).name).strip()
        fullscreen = bool(app.get("force_fullscreen", True))
        plan["oneshot"].append({"label": f"labwc window rule: {identifier} → {target}{' + fullscreen' if fullscreen else ''}",
                                "fn": lambda: self._ensure_labwc_rules(target, identifier, fullscreen, hide_cursor)})
        plan["spawn"] = argv
        if fullscreen:
            plan["post_fullscreen_id"] = identifier
        plan["summary"] = f"Program `{command}`"

    def return_window(self, output_cfg: Dict[str, Any], display_cfg: Dict[str, Any]) -> Dict[str, Any]:
        """Pulls the currently cast HDMI-A-2 open window back to the primary display (HDMI-A-1)."""
        app = output_cfg.get("app", {})
        app_id = (app.get("window_app_id") or "").strip()
        title = (app.get("window_title") or "").strip()
        wid = (app.get("window_id") or "").strip()
        target = display_cfg.get("output", "HDMI-A-2")
        listing = self.hdmi.list_outputs(target)
        primary = next((o for o in listing["outputs"] if o["name"] not in (target, x11_name(target))), None)
        primary_name = primary["name"] if primary else "HDMI-A-1"

        if not app_id and not title and not wid:
            return {"ok": False, "message": "No open window is currently selected."}

        if self.simulated:
            return {"ok": True, "simulated": True, "message": f"Simulation: returned `{title or app_id}` to {physical_port_label(primary_name)}"}

        session = self.hdmi.session_kind()
        cmds: List[List[str]] = []
        if session == "x11":
            target_arg = wid if wid.startswith("0x") else (title or app_id)
            id_flags = ["-i", "-r", target_arg] if wid.startswith("0x") else ["-r", target_arg]
            cmds.append(["wmctrl", *id_flags, "-b", "remove,fullscreen"])
            cmds.append(["wmctrl", *id_flags, "-e", "0,80,80,1280,720"])
        else:
            self._ensure_labwc_keybinds(target, primary_name)
            focus_cmd = ["wlrctl", "toplevel", "focus"]
            if app_id:
                focus_cmd.append(f"app_id:{app_id}")
            if title:
                focus_cmd.append(f"title:{title}")
            cmds.append(focus_cmd)
            cmds.append(["wtype", "-M", "ctrl", "-M", "alt", "-M", "shift", "-k", "F12", "-m", "shift", "-m", "alt", "-m", "ctrl"])

        errs = self.hdmi.run_commands(cmds)
        if errs:
            return {"ok": False, "message": "; ".join(errs)}
        return {"ok": True, "message": f"Returned `{title or app_id}` to {physical_port_label(primary_name)}"}

    def _plan_mirror(self, plan, mirror, disp, target, primary, outputs, extended_pos, session, need) -> None:
        source_name = mirror.get("source") or (primary["name"] if primary else "HDMI-A-1")
        src = self.hdmi.find_output(source_name, outputs)
        method = mirror.get("method", "auto")
        scaling = mirror.get("scaling", "fit")
        same_size = bool(src) and (src["width"], src["height"]) == (int(disp.get("width", 1920)), int(disp.get("height", 1080)))

        src_lbl = physical_port_label(source_name)
        if session == "x11":
            plan["oneshot"] += self.hdmi.build_mode_commands(disp, outputs=outputs)
            cmd = ["xrandr", "--output", x11_name(target), "--same-as", x11_name(source_name)]
            if src and not same_size and scaling != "exact":
                cmd += ["--scale-from", f"{src['width']}x{src['height']}"]
            plan["oneshot"].append(cmd)
            plan["summary"] = f"Mirroring {src_lbl} (xrandr --same-as)"
            return

        if method == "auto":
            method = "overlap" if same_size else "wl-mirror"
        if method == "overlap" and src:
            plan["oneshot"] += self.hdmi.build_mode_commands(disp, position=(int(src["x"]), int(src["y"])), outputs=outputs)
            plan["summary"] = f"Mirroring {src_lbl} by overlapping outputs (zero overhead)"
            if not same_size:
                plan["warnings"].append("Resolutions differ: overlap mirror shows the top-left area only. Use wl-mirror to scale.")
            return

        plan["oneshot"] += self.hdmi.build_mode_commands(disp, position=extended_pos, outputs=outputs)
        if need("wl-mirror"):
            args = ["wl-mirror", "--fullscreen-output", target, "--scaling", scaling]
            if not mirror.get("show_cursor", True):
                args.append("--no-show-cursor")
            args.append(source_name)
            plan["spawn"] = args
        plan["summary"] = f"Mirroring {src_lbl} with wl-mirror ({scaling})"

    def _plan_cursor(
        self,
        plan: Dict[str, Any],
        where: str,
        session: str,
        target: str,
        primary: Optional[Dict[str, Any]],
        need: Callable,
    ) -> None:
        if session == "x11":
            if need("unclutter"):
                plan["aux"].append(["unclutter", "-idle", "0.5", "-root"])
            return
        # Wayland (labwc):
        # - On dual-monitor setups, move pointer cleanly onto the primary screen (HDMI0) so it leaves HDMI1.
        # - On single-monitor setups, keep pointer continuously pinned at bottom-right (20000, 20000) while
        #   hide_cursor is active so moving the mouse on pcmanfm / vlc / htop immediately evicts it off-screen
        #   and Chromium's `cursor: none` triggers right after every transition.
        single_screen = primary is None or primary["name"] == target
        if not single_screen:
            dx, dy = {"left-of": ("20000", "20000"), "above": ("20000", "20000")}.get(where, ("-20000", "20000"))
        else:
            dx, dy = ("20000", "20000")
        if need("wlrctl"):
            plan["oneshot"].append(["wlrctl", "pointer", "move", dx, dy])
            plan["post_hide_cursor"] = {"dx": dx, "dy": dy, "continuous": single_screen}

    # ------------------------------------------------------------------ execution
    def _run_oneshots(self, plan: Dict[str, Any]) -> None:
        self._pending_oneshots = False
        cmds: List[List[str]] = []
        for step in plan["oneshot"]:
            if isinstance(step, dict):
                try:
                    step["fn"]()
                except Exception as exc:
                    self._errors.append(f"{step['label']}: {exc}")
            else:
                cmds.append(step)
        self._errors += self.hdmi.run_commands(cmds)

    def _start_spawn(self, plan: Dict[str, Any]) -> None:
        env = self.hdmi.session_env()
        env.update(plan["spawn_env"])
        try:
            log = open(self.log_path, "ab")
            self._proc = subprocess.Popen(plan["spawn"], env=env, stdout=log, stderr=subprocess.STDOUT,
                                          stdin=subprocess.DEVNULL, start_new_session=True, cwd=str(self.base_dir))
            self._started_at = time.time()
            self._state = "running"
            self._note(f"started pid {self._proc.pid}: {_fmt(plan['spawn'])}")
        except Exception as exc:
            self._proc = None
            self._state = "failed to start"
            self._errors.append(f"Could not start {plan['spawn'][0]}: {exc}")
            return
        for aux in plan["aux"]:
            try:
                self._aux.append(subprocess.Popen(aux, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                                  start_new_session=True))
            except Exception as exc:
                self._errors.append(f"Helper {aux[0]} failed: {exc}")

        if plan.get("post_fullscreen_id"):
            proc_ref = self._proc
            threading.Thread(
                target=self._post_spawn_fullscreen,
                args=(proc_ref, plan.get("post_fullscreen_id")),
                daemon=True,
            ).start()

    def _stop_cursor_guard(self) -> None:
        if self._cursor_stop is not None:
            self._cursor_stop.set()
            self._cursor_stop = None

    def _sync_cursor_guard(self, plan: Dict[str, Any]) -> None:
        """Starts or stops the Wayland pointer-eviction guard based on the active plan."""
        self._stop_cursor_guard()
        cfg = plan.get("post_hide_cursor")
        if not cfg or self.simulated or self.hdmi.session_kind() != "wayland" or not shutil.which("wlrctl"):
            return
        stop_ev = threading.Event()
        self._cursor_stop = stop_ev
        dx, dy = cfg["dx"], cfg["dy"]
        continuous = bool(cfg.get("continuous"))
        env = self.hdmi.session_env()

        def _guard() -> None:
            # First run a few post-map pulses so newly mapped windows (Chromium / VLC / pcmanfm) hide immediately
            for delay in (0.25, 0.9, 1.8):
                if stop_ev.wait(delay):
                    return
                subprocess.run(["wlrctl", "pointer", "move", dx, dy], env=env,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=2)
            # On single-screen kiosk/app mode, continuously pin cursor off-screen so bumping/moving the mouse
            # cannot bring the cursor onto pcmanfm, VLC, or htop until Normal Desktop or hide_cursor=False.
            while continuous and not stop_ev.wait(0.2):
                subprocess.run(["wlrctl", "pointer", "move", dx, dy], env=env,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=2)

        threading.Thread(target=_guard, daemon=True).start()

    def _post_spawn_fullscreen(self, proc: Optional[subprocess.Popen], app_id: str) -> None:
        """Waits for a newly spawned Wayland window to map and forces deterministic fullscreen via wlrctl."""
        env = self.hdmi.session_env()
        if self.hdmi.session_kind() != "wayland" or not shutil.which("wlrctl"):
            return
        found = False
        for _ in range(35):
            if proc is not None and proc.poll() is not None:
                return
            try:
                out = subprocess.check_output(["wlrctl", "toplevel", "list"], env=env, text=True, timeout=2)
                if any(line.split(":", 1)[0].strip().lower() == app_id.lower() for line in out.splitlines() if ":" in line):
                    found = True
                    break
            except Exception:
                pass
            time.sleep(0.2)

        if found:
            for delay in (0.05, 0.45):
                time.sleep(delay)
                if proc is not None and proc.poll() is not None:
                    return
                subprocess.run(["wlrctl", "toplevel", "focus", f"app_id:{app_id}"], env=env,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=3)
                subprocess.run(["wlrctl", "toplevel", "fullscreen", f"app_id:{app_id}"], env=env,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=3)

    def _stop_processes(self) -> None:
        self._stop_cursor_guard()
        for proc in ([self._proc] if self._proc else []) + self._aux:
            if proc.poll() is not None:
                continue
            try:
                if hasattr(os, "killpg"):
                    os.killpg(proc.pid, signal.SIGTERM)
                else:
                    proc.terminate()
                proc.wait(timeout=4)
            except Exception:
                try:
                    if hasattr(os, "killpg"):
                        os.killpg(proc.pid, signal.SIGKILL)
                    else:
                        proc.kill()
                except Exception:
                    pass
        if self._proc:
            self._note("stopped previous output process")
        self._proc = None
        self._aux = []
        self._state = "idle"

    @staticmethod
    def _strip_labwc_block(text: str, begin: str, end: str) -> str:
        if begin in text and end in text:
            start = text.index(begin)
            start = text.rfind("\n", 0, start)
            if start < 0:
                start = 0
            stop = text.index(end) + len(end)
            return text[:start] + text[stop:]
        return text

    @staticmethod
    def _inject_labwc_section(text: str, section: str, begin: str, end: str, block: str) -> str:
        """Inserts or replaces a managed XML block inside either <openbox_config> or <labwc_config>."""
        if begin in text and end in text:
            start = text.index(begin)
            start = text.rfind("\n", 0, start) + 1
            stop = text.index(end) + len(end)
            return text[:start] + block + text[stop:]
        open_tag = f"<{section}>"
        if open_tag in text:
            return text.replace(open_tag, f"{open_tag}\n{block}", 1)
        for root_close in ("</openbox_config>", "</labwc_config>"):
            if root_close in text:
                return text.replace(root_close, f"  <{section}>\n{block}\n  </{section}>\n{root_close}", 1)
        return text + f"\n  <{section}>\n{block}\n  </{section}>\n"

    def _ensure_labwc_rules(self, target: str, identifier: str, fullscreen: bool, hide_cursor: bool = False) -> None:
        """Writes a managed block into ~/.config/labwc/rc.xml that pins PiStage windows to the target output."""
        rc = Path.home() / ".config" / "labwc" / "rc.xml"
        rc.parent.mkdir(parents=True, exist_ok=True)
        hc = '<action name="HideCursor"/>' if hide_cursor else ""
        rules = [
            f'    <windowRule title="PiStage — HDMI1*"><action name="MoveToOutput" output="{target}"/>{hc}</windowRule>',
            f'    <windowRule identifier="pistage-*"><action name="MoveToOutput" output="{target}"/>{hc}</windowRule>',
        ]
        if identifier and not identifier.startswith("pistage-"):
            dec = ' serverDecoration="no"' if fullscreen else ""
            # Pin to target output & optionally hide cursor; deterministic fullscreen is applied post-map via wlrctl
            rules.append(f'    <windowRule identifier="{identifier}"{dec}><action name="MoveToOutput" output="{target}"/>{hc}</windowRule>')
        block = "\n".join([f"    {LABWC_BEGIN}", *rules, f"    {LABWC_END}"])

        text = rc.read_text(encoding="utf-8") if rc.exists() else '<?xml version="1.0"?>\n<openbox_config xmlns="http://openbox.org/3.4/rc">\n</openbox_config>\n'
        text = self._strip_labwc_block(text, *_LEGACY_LABWC_MARKERS[0])
        text = self._inject_labwc_section(text, "windowRules", LABWC_BEGIN, LABWC_END, block)
        rc.write_text(text, encoding="utf-8")
        if shutil.which("labwc"):
            subprocess.run(["labwc", "--reconfigure"], env=self.hdmi.session_env(), timeout=5,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def _clear_labwc_rules(self) -> None:
        """Removes managed PiStage window rules from ~/.config/labwc/rc.xml so normal desktop apps open freely."""
        rc = Path.home() / ".config/labwc/rc.xml"
        if not rc.exists():
            return
        orig = rc.read_text(encoding="utf-8")
        text = self._strip_labwc_block(orig, LABWC_BEGIN, LABWC_END)
        text = self._strip_labwc_block(text, *_LEGACY_LABWC_MARKERS[0])
        if text != orig:
            rc.write_text(text, encoding="utf-8")
            if shutil.which("labwc"):
                subprocess.run(["labwc", "--reconfigure"], env=self.hdmi.session_env(), timeout=5,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def _ensure_labwc_keybinds(self, target: str, primary: str) -> None:
        """Installs PiStage MoveToOutput, HideCursor, and emergency Release-to-Desktop shortcuts in rc.xml."""
        rc = Path.home() / ".config" / "labwc" / "rc.xml"
        rc.parent.mkdir(parents=True, exist_ok=True)
        block = "\n".join([
            f"    {LABWC_KB_BEGIN}",
            '    <keybind key="C-A-S-F9"><action name="HideCursor"/></keybind>',
            f'    <keybind key="C-A-S-F11"><action name="MoveToOutput" output="{target}"/><action name="HideCursor"/></keybind>',
            f'    <keybind key="C-A-S-F10"><action name="MoveToOutput" output="{target}"/></keybind>',
            f'    <keybind key="C-A-S-F12"><action name="ToggleFullscreen"/><action name="MoveToOutput" output="{primary}"/></keybind>',
            f'    <keybind key="C-A-S-BackSpace"><action name="Execute" command="curl -fsS -X POST http://127.0.0.1:{self.port}/api/output/release"/></keybind>',
            f"    {LABWC_KB_END}",
        ])
        text = rc.read_text(encoding="utf-8") if rc.exists() else '<?xml version="1.0"?>\n<openbox_config xmlns="http://openbox.org/3.4/rc">\n</openbox_config>\n'
        text = self._strip_labwc_block(text, *_LEGACY_LABWC_MARKERS[1])
        text = self._inject_labwc_section(text, "keyboard", LABWC_KB_BEGIN, LABWC_KB_END, block)
        rc.write_text(text, encoding="utf-8")
        if shutil.which("labwc"):
            subprocess.run(["labwc", "--reconfigure"], env=self.hdmi.session_env(), timeout=5,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def _note(self, msg: str) -> None:
        self._log.append(f"{time.strftime('%H:%M:%S')} {msg}")
