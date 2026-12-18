"""PiStage FastAPI server: real-time WebSocket hub, REST API, automation rule engine, and weather proxy."""

from __future__ import annotations

import asyncio
import datetime
import ipaddress
import json
import mimetypes
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

from urllib.parse import quote
import httpx
from fastapi import FastAPI, File, HTTPException, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles

from . import __version__
from .auth import AuthManager, SESSION_COOKIE
from .hdmi_control import HDMIController, physical_port_label
from .modes import analyze_mode, build_catalog
from .output_manager import APP_PRESETS, MODE_LABELS, OutputManager
from .store import StateStore
from .telemetry import TelemetryHub
from .window_control import list_open_windows

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
DATA_DIR = BASE_DIR.parent / "data"

app = FastAPI(title="PiStage", version=__version__)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

store = StateStore(DATA_DIR)
auth = AuthManager(DATA_DIR)
telemetry = TelemetryHub()
hdmi = HDMIController()
output_manager = OutputManager(hdmi, BASE_DIR.parent, store.media_dir)

HARDWARE_KEYS = {"output", "width", "height", "refresh", "rotation", "power"}
AUTH_PUBLIC_EXACT = {"/login", "/api/auth/login", "/api/auth/logout", "/api/auth/status", "/api/health"}
AUTH_PUBLIC_STATIC = {"/static/studio/studio.css", "/static/shared/icons.js", "/static/shared/stage.css"}
AUTH_BRIDGE_PATHS = {"/api/telemetry/push", "/api/media/now-playing"}


def _client_host(request_or_ws: Any) -> str:
    return request_or_ws.client.host if getattr(request_or_ws, "client", None) else ""


def _is_loopback_host(host: str) -> bool:
    if host in ("127.0.0.1", "::1", "localhost"):
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def _is_request_authenticated(request: Request) -> bool:
    if not auth.is_enabled():
        return True
    if auth.verify_session_token(request.cookies.get(SESSION_COOKIE)):
        return True
    if request.url.path in AUTH_BRIDGE_PATHS:
        header_pw = request.headers.get("x-pistage-password", "")
        if header_pw and auth.verify_password(header_pw):
            return True
    return False


def _safe_next_path(raw: Optional[str]) -> str:
    if not raw or not raw.startswith("/") or raw.startswith("//"):
        return "/studio"
    return raw


@app.middleware("http")
async def auth_middleware(request: Request, call_next):
    if not auth.is_enabled():
        return await call_next(request)

    path = request.url.path
    if path in AUTH_PUBLIC_EXACT or path in AUTH_PUBLIC_STATIC or path.startswith("/static/login/"):
        return await call_next(request)

    # Always keep the local Raspberry Pi HDMI1 kiosk and Ctrl+Alt+Shift+BackSpace recovery hotkey working
    if _is_loopback_host(_client_host(request)):
        if path in ("/display", "/api/output/release") or path.startswith(("/static/", "/media/")):
            return await call_next(request)

    if _is_request_authenticated(request):
        return await call_next(request)

    if path.startswith(("/api/", "/media/")):
        return JSONResponse({"detail": "Authentication required"}, status_code=401)
    next_q = quote(path, safe="/")
    return RedirectResponse(url=f"/login?next={next_q}", status_code=302)


def _require_local_network(request: Request, loopback_only: bool = False) -> None:
    """Process launching and screen capture are only allowed from the LAN (or this machine)."""
    host = request.client.host if request.client else ""
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        raise HTTPException(status_code=403, detail="Unknown client address")
    allowed = ip.is_loopback if loopback_only else (ip.is_loopback or ip.is_private or ip.is_link_local)
    if not allowed:
        raise HTTPException(status_code=403, detail="Only allowed from the local network")


class ConnectionManager:
    def __init__(self) -> None:
        self.displays: Set[WebSocket] = set()
        self.previews: Set[WebSocket] = set()
        self.studios: Set[WebSocket] = set()

    def _bucket(self, role: str) -> Set[WebSocket]:
        return {"display": self.displays, "preview": self.previews}.get(role, self.studios)

    async def connect(self, ws: WebSocket, role: str) -> None:
        await ws.accept()
        self._bucket(role).add(ws)

    def disconnect(self, ws: WebSocket, role: str) -> None:
        self._bucket(role).discard(ws)

    async def broadcast(self, message: Dict[str, Any], target: str = "all") -> None:
        raw = json.dumps(message, ensure_ascii=False)
        targets: List[WebSocket] = []
        if target in ("all", "display"):
            targets.extend(list(self.displays) + list(self.previews))
        if target in ("all", "studio"):
            targets.extend(list(self.studios))

        dead: List[WebSocket] = []
        for ws in targets:
            try:
                await ws.send_text(raw)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.displays.discard(ws)
            self.previews.discard(ws)
            self.studios.discard(ws)


ws_manager = ConnectionManager()

# Runtime weather cache + automation override state
weather_cache: Dict[str, Any] = {
    "city": "Istanbul",
    "temp": 18.0,
    "feels_like": 17.5,
    "humidity": 62,
    "wind_kmh": 11.4,
    "code": 2,
    "condition": "Partly Cloudy",
    "icon": "⛅",
    "updated_at": 0.0,
}

automation_state: Dict[str, Any] = {
    "active_rule_id": None,
    "active_rule_name": None,
    "override_scene_id": None,
    "override_brightness": None,
    "alert_banner": "",
}

WMO_CODES = {
    0: ("Clear Sky", "☀️"),
    1: ("Mainly Clear", "🌤️"),
    2: ("Partly Cloudy", "⛅"),
    3: ("Overcast", "☁️"),
    45: ("Fog", "🌫️"),
    48: ("Rime Fog", "🌫️"),
    51: ("Light Drizzle", "🌦️"),
    53: ("Drizzle", "🌦️"),
    55: ("Heavy Drizzle", "🌧️"),
    61: ("Light Rain", "🌧️"),
    63: ("Rain", "🌧️"),
    65: ("Heavy Rain", "⛈️"),
    71: ("Light Snow", "🌨️"),
    73: ("Snow", "❄️"),
    75: ("Heavy Snow", "❄️"),
    80: ("Rain Showers", "🌦️"),
    95: ("Thunderstorm", "⛈️"),
}


async def refresh_weather(force: bool = False) -> Dict[str, Any]:
    display = store.snapshot()["display"]
    now = time.time()
    if not force and (now - weather_cache["updated_at"]) < 900 and weather_cache["city"] == display.get("weather_city"):
        return weather_cache

    lat = display.get("weather_lat", 41.0082)
    lon = display.get("weather_lon", 28.9784)
    city = display.get("weather_city", "Istanbul")
    url = (
        f"https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
        "&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m"
    )
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            r = await client.get(url)
            if r.status_code == 200:
                cur = r.json().get("current", {})
                code = int(cur.get("weather_code", 0))
                cond, icon = WMO_CODES.get(code, ("Clear", "🌤️"))
                weather_cache.update(
                    {
                        "city": city,
                        "temp": round(float(cur.get("temperature_2m", 20.0)), 1),
                        "feels_like": round(float(cur.get("apparent_temperature", 20.0)), 1),
                        "humidity": int(cur.get("relative_humidity_2m", 50)),
                        "wind_kmh": round(float(cur.get("wind_speed_10m", 5.0)), 1),
                        "code": code,
                        "condition": cond,
                        "icon": icon,
                        "updated_at": now,
                    }
                )
    except Exception:
        weather_cache["city"] = city
    return weather_cache


def _evaluate_rules(state: Dict[str, Any], sample: Dict[str, Any]) -> bool:
    """Evaluates IF->THEN automation rules and updates automation_state. Returns True if changed."""
    active_metrics = sample["active"]
    media = sample["media"]
    now_hour = datetime.datetime.now().hour

    matched_rule: Optional[Dict[str, Any]] = None
    for rule in state.get("rules", []):
        if not rule.get("enabled"):
            continue
        metric_key = rule.get("metric", "cpu_temp")
        op = rule.get("operator", ">=")
        threshold = float(rule.get("threshold", 0))

        if metric_key == "hour":
            val = float(now_hour)
        elif metric_key == "media_playing":
            val = 1.0 if media.get("playing") else 0.0
        else:
            val = float(active_metrics.get(metric_key, 0.0))

        passed = False
        if op == ">=":
            passed = val >= threshold
        elif op == ">":
            passed = val > threshold
        elif op == "<=":
            passed = val <= threshold
        elif op == "<":
            passed = val < threshold
        elif op == "==":
            passed = abs(val - threshold) < 0.01
        elif op == "between":
            end = float(rule.get("threshold_end", 7))
            if threshold <= end:
                passed = threshold <= val <= end
            else:
                passed = val >= threshold or val <= end

        if passed:
            matched_rule = rule
            break

    prev = dict(automation_state)
    if matched_rule:
        action = matched_rule.get("action_type", "switch_scene")
        automation_state["active_rule_id"] = matched_rule["id"]
        automation_state["active_rule_name"] = matched_rule.get("name", "Rule")
        automation_state["override_scene_id"] = (
            matched_rule.get("target_scene") if action in ("switch_scene", "dim_and_scene") else None
        )
        automation_state["override_brightness"] = (
            int(matched_rule.get("target_brightness", 30)) if action in ("dim", "dim_and_scene") else None
        )
        automation_state["alert_banner"] = matched_rule.get("banner_text", "")
    else:
        automation_state["active_rule_id"] = None
        automation_state["active_rule_name"] = None
        automation_state["override_scene_id"] = None
        automation_state["override_brightness"] = None
        automation_state["alert_banner"] = ""

    return prev != automation_state


def _build_full_payload() -> Dict[str, Any]:
    snap = store.snapshot()
    return {
        "type": "state",
        "state": snap,
        "weather": weather_cache,
        "automation": automation_state,
        "output_status": output_manager.status(),
        "app_presets": APP_PRESETS,
        "mode_labels": MODE_LABELS,
        "display_clients": len(ws_manager.displays),
        "studio_clients": len(ws_manager.studios),
        "auth": auth.public_status(),
    }


async def _apply_output() -> Dict[str, Any]:
    snap = store.snapshot()
    return await asyncio.to_thread(output_manager.apply, snap["output"], snap["display"], snap["media_library"])


async def _background_loops() -> None:
    last_playlist_switch = time.time()
    last_weather_check = 0.0
    tick_count = 0

    while True:
        tick_count += 1
        if tick_count % 3 == 0:
            try:
                await asyncio.to_thread(output_manager.tick)
            except Exception:
                pass
        try:
            snap = store.snapshot()
            display_cfg = snap["display"]
            sample = telemetry.sample(mode=display_cfg.get("telemetry_source", "auto"))

            # Periodic weather update
            if time.time() - last_weather_check > 60:
                last_weather_check = time.time()
                asyncio.create_task(refresh_weather())

            # Automation rule evaluation
            rule_changed = _evaluate_rules(snap, sample)
            if rule_changed:
                await ws_manager.broadcast(_build_full_payload())

            # Scene playlist auto-rotation (paused while a rule overrides the scene)
            if display_cfg.get("playlist_enabled") and not automation_state["override_scene_id"]:
                interval = max(5, int(display_cfg.get("playlist_interval", 30)))
                playlist = [s for s in display_cfg.get("playlist_scenes", []) if any(sc["id"] == s for sc in snap["scenes"])]
                if len(playlist) >= 2 and (time.time() - last_playlist_switch) >= interval:
                    last_playlist_switch = time.time()
                    cur_id = snap["active_scene_id"]
                    next_idx = (playlist.index(cur_id) + 1) % len(playlist) if cur_id in playlist else 0
                    store.set_active_scene(playlist[next_idx])
                    await ws_manager.broadcast(_build_full_payload())

            # Broadcast real-time telemetry to displays & studio
            await ws_manager.broadcast(
                {
                    "type": "telemetry",
                    "telemetry": sample,
                    "weather": weather_cache,
                    "automation": automation_state,
                    "output_status": output_manager.status(),
                    "display_clients": len(ws_manager.displays),
                    "studio_clients": len(ws_manager.studios),
                }
            )
        except Exception:
            pass
        await asyncio.sleep(1.0)


@app.on_event("startup")
async def on_startup() -> None:
    asyncio.create_task(refresh_weather(force=True))
    asyncio.create_task(_background_loops())
    asyncio.create_task(_apply_output())


@app.on_event("shutdown")
async def on_shutdown() -> None:
    output_manager.shutdown()


# Static mounts
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
app.mount("/media", StaticFiles(directory=str(store.media_dir)), name="media")


@app.get("/")
async def root_redirect():
    return RedirectResponse(url="/studio")


@app.get("/login")
async def serve_login(request: Request, next: str = "/studio"):
    if not auth.is_enabled() or _is_request_authenticated(request):
        return RedirectResponse(url=_safe_next_path(next), status_code=302)
    return FileResponse(STATIC_DIR / "login" / "index.html")


@app.get("/studio")
async def serve_studio():
    return FileResponse(STATIC_DIR / "studio" / "index.html")


@app.get("/display")
async def serve_display():
    return FileResponse(STATIC_DIR / "display" / "index.html")


# --- Authentication API ---

def _set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=SESSION_COOKIE,
        value=token,
        max_age=auth.session_days * 86400,
        httponly=True,
        samesite="lax",
        path="/",
    )


@app.get("/api/auth/status")
async def auth_status(request: Request):
    return {
        "enabled": auth.is_enabled(),
        "authenticated": _is_request_authenticated(request),
        "session_days": auth.session_days,
    }


@app.post("/api/auth/login")
async def auth_login(payload: Dict[str, Any], request: Request, response: Response):
    if not auth.is_enabled():
        return {"ok": True, "enabled": False}
    ip = _client_host(request) or "unknown"
    wait_sec = auth.check_rate_limit(ip)
    if wait_sec > 0:
        raise HTTPException(status_code=429, detail=f"Too many failed attempts. Try again in {wait_sec}s.")
    password = str(payload.get("password", ""))
    if not auth.verify_password(password):
        auth.record_failure(ip)
        raise HTTPException(status_code=401, detail="Invalid password")
    auth.clear_failures(ip)
    _set_session_cookie(response, auth.create_session_token())
    return {"ok": True, "enabled": True}


@app.post("/api/auth/logout")
async def auth_logout(response: Response):
    response.delete_cookie(key=SESSION_COOKIE, path="/")
    return {"ok": True}


@app.post("/api/auth/password")
async def auth_update_password(payload: Dict[str, Any], request: Request, response: Response):
    _require_local_network(request)
    action = str(payload.get("action", "")).strip().lower()
    current_pw = str(payload.get("current_password", ""))
    new_pw = str(payload.get("new_password", ""))

    try:
        if action in ("enable", "change", "set"):
            auth.set_password(new_pw, current_password=current_pw if auth.is_enabled() else None)
            _set_session_cookie(response, auth.create_session_token())
            msg = "Dashboard password updated" if action == "change" else "Dashboard password protection enabled"
        elif action == "disable":
            auth.disable_password(current_pw)
            response.delete_cookie(key=SESSION_COOKIE, path="/")
            msg = "Dashboard password protection disabled"
        else:
            raise HTTPException(status_code=400, detail="Unknown action (expected enable, change, or disable)")
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    await ws_manager.broadcast(_build_full_payload(), target="studio")
    return {"ok": True, "message": msg, "auth": auth.public_status()}


# --- REST API ---

@app.get("/api/state")
async def get_state():
    return _build_full_payload()


@app.post("/api/scenes/activate/{scene_id}")
async def activate_scene(scene_id: str):
    scene = store.set_active_scene(scene_id)
    if not scene:
        raise HTTPException(status_code=404, detail="Scene not found")
    # Clear manual test alert when switching manually
    await ws_manager.broadcast(_build_full_payload())
    return {"ok": True, "scene": scene}


@app.post("/api/scenes")
async def save_scene(scene: Dict[str, Any]):
    if not scene.get("id"):
        scene["id"] = f"scene-{uuid.uuid4().hex[:8]}"
    saved = store.upsert_scene(scene)
    await ws_manager.broadcast(_build_full_payload())
    return {"ok": True, "scene": saved}


@app.delete("/api/scenes/{scene_id}")
async def delete_scene(scene_id: str):
    ok = store.delete_scene(scene_id)
    if not ok:
        raise HTTPException(status_code=400, detail="Cannot delete last remaining or unknown scene")
    await ws_manager.broadcast(_build_full_payload())
    return {"ok": True}


@app.post("/api/scenes/reset-presets")
async def reset_presets():
    store.reset_presets()
    await ws_manager.broadcast(_build_full_payload())
    return {"ok": True}


@app.post("/api/display")
async def update_display(patch: Dict[str, Any]):
    prev_city = store.snapshot()["display"].get("weather_city")
    updated = store.update_display(patch)
    hw_result: Dict[str, Any] = {"message": "Saved"}
    if HARDWARE_KEYS & set(patch):
        status = await _apply_output()
        hw_result = {
            "message": ("Simulated on this host: " if status["simulated"] else "Applied: ") + status["summary"],
            "status": status,
        }
    if "brightness" in patch:
        hdmi.set_brightness(updated)
    if patch.get("weather_city") and patch.get("weather_city") != prev_city:
        await _geocode_city(patch["weather_city"])
        await refresh_weather(force=True)
    await ws_manager.broadcast(_build_full_payload())
    return {"ok": True, "display": updated, "hardware": hw_result}


@app.post("/api/output")
async def update_output(patch: Dict[str, Any], request: Request):
    _require_local_network(request)
    mode = patch.get("mode")
    if mode is not None and mode not in MODE_LABELS:
        raise HTTPException(status_code=400, detail=f"Unknown output mode: {mode}")
    store.update_output(patch)
    status = await _apply_output()
    await ws_manager.broadcast(_build_full_payload())
    return {"ok": True, "status": status}


@app.post("/api/output/release")
async def release_output(request: Request):
    """Immediately stops PiStage fullscreen/kiosk output, clears labwc rules, and restores normal desktop."""
    _require_local_network(request)
    store.update_display({"power": True, "brightness": 100, "rotation": 0})
    store.update_output({"mode": "desktop"})
    snap = store.snapshot()
    status = await asyncio.to_thread(output_manager.release_to_desktop, snap["display"])
    await ws_manager.broadcast(_build_full_payload())
    return {"ok": True, "status": status, "message": status["summary"]}


@app.get("/api/output/status")
async def get_output_status():
    return output_manager.status()


@app.get("/api/windows")
async def get_open_windows():
    return await asyncio.to_thread(list_open_windows, hdmi)


@app.post("/api/windows/return")
async def return_open_window(request: Request):
    _require_local_network(request)
    snap = store.snapshot()
    return await asyncio.to_thread(output_manager.return_window, snap["output"], snap["display"])


@app.get("/api/output/snapshot")
async def output_snapshot(request: Request):
    """Live capture of HDMI-A-2 on the Pi (grim). On a Windows dev host: the local screen, loopback only."""
    _require_local_network(request, loopback_only=not hdmi.is_linux)
    target = store.snapshot()["display"].get("output", "HDMI-A-2")
    captured = await asyncio.to_thread(hdmi.snapshot, target)
    if not captured:
        raise HTTPException(status_code=503, detail="Screen capture unavailable")
    data, media_type = captured
    return Response(content=data, media_type=media_type, headers={"Cache-Control": "no-store"})


@app.get("/api/modes/catalog")
async def modes_catalog(output: Optional[str] = None):
    target = output or store.snapshot()["display"].get("output", "HDMI-A-2")
    listing = await asyncio.to_thread(hdmi.list_outputs, target)
    out = hdmi.find_output(target, listing["outputs"])
    catalog = build_catalog(out.get("modes") if out else [])
    catalog["target"] = target
    catalog["target_port"] = physical_port_label(target)
    catalog["monitor"] = out.get("description", "") if out else ""
    return catalog


@app.post("/api/modes/analyze")
async def modes_analyze(payload: Dict[str, Any]):
    display = store.snapshot()["display"]
    try:
        return analyze_mode(
            payload.get("output", display.get("output", "HDMI-A-2")),
            int(payload.get("width", 1920)),
            int(payload.get("height", 1080)),
            float(payload.get("refresh", 60)),
            int(payload.get("rotation", 0)),
            bool(payload.get("force_enable", False)),
        )
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/hdmi/persist-boot")
async def persist_boot(request: Request):
    _require_local_network(request)
    return await asyncio.to_thread(hdmi.persist_boot, store.snapshot()["display"])


async def _geocode_city(city: str) -> None:
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            r = await client.get(
                "https://geocoding-api.open-meteo.com/v1/search",
                params={"name": city, "count": 1, "language": "en", "format": "json"},
            )
            results = r.json().get("results") if r.status_code == 200 else None
            if results:
                store.update_display(
                    {
                        "weather_city": results[0].get("name", city),
                        "weather_lat": results[0]["latitude"],
                        "weather_lon": results[0]["longitude"],
                    }
                )
    except Exception:
        pass


@app.get("/api/hdmi/outputs")
async def get_hdmi_outputs():
    target = store.snapshot()["display"].get("output", "HDMI-A-2")
    return await asyncio.to_thread(hdmi.list_outputs, target)


@app.post("/api/hdmi/restart-kiosk")
async def restart_kiosk(request: Request):
    _require_local_network(request)
    status = await asyncio.to_thread(output_manager.restart)
    return {"ok": True, "message": f"Restarted output process ({status['mode_label']})", "status": status}


@app.post("/api/rules")
async def update_rules(rules: List[Dict[str, Any]]):
    saved = store.set_rules(rules)
    await ws_manager.broadcast(_build_full_payload())
    return {"ok": True, "rules": saved}


@app.post("/api/rules/test/{rule_id}")
async def test_rule(rule_id: str):
    """Temporarily previews a rule trigger for 8 seconds."""
    snap = store.snapshot()
    rule = next((r for r in snap["rules"] if r["id"] == rule_id), None)
    if not rule:
        raise HTTPException(status_code=404, detail="Rule not found")

    action = rule.get("action_type", "switch_scene")
    automation_state["active_rule_id"] = rule["id"]
    automation_state["active_rule_name"] = f"[TEST] {rule.get('name', 'Rule')}"
    automation_state["override_scene_id"] = (
        rule.get("target_scene") if action in ("switch_scene", "dim_and_scene") else None
    )
    automation_state["override_brightness"] = (
        int(rule.get("target_brightness", 30)) if action in ("dim", "dim_and_scene") else None
    )
    automation_state["alert_banner"] = rule.get("banner_text", "")
    await ws_manager.broadcast(_build_full_payload())
    return {"ok": True}


MEDIA_TYPES = {
    ".png": "image", ".jpg": "image", ".jpeg": "image", ".webp": "image", ".avif": "image", ".bmp": "image",
    ".gif": "gif",
    ".mp4": "video", ".webm": "video", ".m4v": "video",
    ".mkv": "video-native", ".mov": "video-native", ".avi": "video-native",
}


@app.post("/api/media/upload")
async def upload_media(file: UploadFile = File(...)):
    ext = Path(file.filename or "upload.png").suffix.lower()
    if ext not in MEDIA_TYPES:
        raise HTTPException(status_code=400, detail=f"Unsupported file type: {ext}")

    media_id = uuid.uuid4().hex[:10]
    safe_name = f"{media_id}{ext}"
    dest = store.media_dir / safe_name
    content = await file.read()
    dest.write_bytes(content)

    kind = MEDIA_TYPES[ext]
    item = {
        "id": media_id,
        "name": file.filename or safe_name,
        "filename": safe_name,
        "url": f"/media/{safe_name}",
        "kind": kind,
        "size_kb": round(len(content) / 1024, 1),
        "mime": mimetypes.guess_type(safe_name)[0] or "application/octet-stream",
        "uploaded_at": time.time(),
    }
    library = store.add_media(item)
    await ws_manager.broadcast(_build_full_payload())
    return {"ok": True, "item": item, "media_library": library}


@app.delete("/api/media/{media_id}")
async def delete_media(media_id: str):
    removed = store.delete_media(media_id)
    if not removed:
        raise HTTPException(status_code=404, detail="Media not found")
    f = store.media_dir / removed["filename"]
    if f.exists():
        try:
            f.unlink()
        except Exception:
            pass
    await ws_manager.broadcast(_build_full_payload())
    return {"ok": True}


@app.post("/api/telemetry/push")
async def push_pc_telemetry(payload: Dict[str, Any]):
    telemetry.push_pc_telemetry(payload)
    return {"ok": True}


@app.post("/api/media/now-playing")
async def update_now_playing(payload: Dict[str, Any]):
    media = telemetry.update_media(payload)
    await ws_manager.broadcast({"type": "media_update", "media": media})
    return {"ok": True, "media": media}


@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "version": __version__,
        "auth_enabled": auth.is_enabled(),
        "display_clients": len(ws_manager.displays),
        "studio_clients": len(ws_manager.studios),
        "pc_agent_online": telemetry.is_pc_online(),
    }


# --- WebSockets ---

@app.websocket("/ws/{role}")
async def websocket_endpoint(ws: WebSocket, role: str):
    clean_role = role if role in ("display", "preview") else "studio"
    if auth.is_enabled():
        is_local_display = clean_role == "display" and _is_loopback_host(_client_host(ws))
        if not is_local_display and not auth.verify_session_token(ws.cookies.get(SESSION_COOKIE)):
            await ws.close(code=4401, reason="Authentication required")
            return
    await ws_manager.connect(ws, clean_role)
    try:
        # Immediately send full state + live telemetry snapshot
        await ws.send_text(json.dumps(_build_full_payload(), ensure_ascii=False))
        await ws_manager.broadcast(
            {
                "type": "clients",
                "display_clients": len(ws_manager.displays),
                "studio_clients": len(ws_manager.studios),
            }
        )
        while True:
            raw = await ws.receive_text()
            try:
                msg = json.loads(raw)
                # Allow instant live-drag preview broadcast from Studio -> Display without disk thrashing
                if msg.get("type") == "live_preview" and clean_role == "studio":
                    await ws_manager.broadcast(msg, target="display")
            except Exception:
                pass
    except WebSocketDisconnect:
        pass
    finally:
        ws_manager.disconnect(ws, clean_role)
        await ws_manager.broadcast(
            {
                "type": "clients",
                "display_clients": len(ws_manager.displays),
                "studio_clients": len(ws_manager.studios),
            }
        )


def run() -> None:
    import uvicorn

    uvicorn.run("pistage.server:app", host="0.0.0.0", port=5050, reload=False)


if __name__ == "__main__":
    run()
