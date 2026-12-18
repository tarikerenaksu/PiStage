# Architecture & API Reference

This document describes **PiStage**'s internal architecture, Wayland (`labwc`) / X11 display integration, and the complete HTTP REST and WebSocket API surface.

---

## System Architecture

PiStage runs on Raspberry Pi 5 as a single FastAPI + Uvicorn service (`pistage-server.service`, port `5050`) composed of three core layers:

1. **Web Control Deck (`/studio`) & Fullscreen Renderer (`/display`):**
   - Zero frontend build step (no Node.js/npm required); vanilla ES modules in `pistage/static/` are served directly by FastAPI.
   - Real-time synchronization between `/studio` and `/display` runs over WebSockets (`/ws/studio`, `/ws/display`, `/ws/preview`).
2. **Output Supervisor (`pistage/output_manager.py`):**
   - Manages the process lifecycle of all 5 output modes (`canvas`, `media`, `app`, `desktop`, `mirror`).
   - On Wayland (`labwc`), injects only a delimited `<!-- PISTAGE:BEGIN -->` … `<!-- PISTAGE:END -->` block into `~/.config/labwc/rc.xml` (supporting both `<openbox_config>` and `<labwc_config>` roots) and reloads via `labwc --reconfigure`.
   - Registers the emergency desktop recovery hotkey (`Ctrl + Alt + Shift + BackSpace`) in `labwc`.
   - When `hide_cursor` is enabled, runs a Wayland cursor-guard loop (`_sync_cursor_guard` using `wlrctl pointer move`) or `unclutter` on X11, plus deterministic post-map fullscreen enforcement for native apps.
3. **Display & Mode Controller (`pistage/hdmi_control.py`, `pistage/modes.py`, `pistage/window_control.py`):**
   - Maps Raspberry Pi 5 physical port labels (`HDMI0`, `HDMI1`) to Linux KMS connectors (`HDMI-A-1`, `HDMI-A-2`; X11: `HDMI-1`, `HDMI-2`) and filters virtual `NOOP-*`/`HEADLESS-*` outputs.
   - Uses `wlopm --on/--off` for Wayland display power (avoiding `labwc`/`wayvnc` `NOOP-1` CRTC lockouts), `wlr-randr` for modes/transforms/positioning, and `grim -t png` for live output snapshots.
   - `modes.py` merges live monitor EDID modes with a 70+ global mode catalog (bar/round/small HDMI panels, VESA DMT, CTA-861 PAL/NTSC/4K, ultrawides) and computes **VESA CVT-RB v1** timings validated against Raspberry Pi 5's 600 MHz pixel-clock ceiling.

---

## Security Model

- All privileged endpoints (launching processes, casting/returning desktop windows, changing HDMI modes, writing `/boot/firmware/cmdline.txt`, and capturing screenshots) enforce `_require_local_network()`, allowing only **loopback and private/link-local LAN clients (RFC 1918)**.
- **Optional Dashboard Password (`pistage/auth.py`):** When enabled, passwords are stored in `data/auth.json` (`chmod 600`) using PBKDF2-HMAC-SHA256 (200,000 iterations + 16-byte random salt). Browser sessions use signed `HttpOnly` `SameSite=Lax` cookies (`pistage_session`), while `/display`, `/ws/display`, and `POST /api/output/release` remain loopback-exempt so the local Raspberry Pi kiosk and recovery hotkey never break. `POST /api/telemetry/push` and `POST /api/media/now-playing` also accept an `X-PiStage-Password` header for `agents/pc_agent.py`.

---

## Web Routes

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/` | Redirects to `/studio` |
| `GET` | `/login` | Password unlock screen (redirects to `/studio` when auth is disabled or already authenticated) |
| `GET` | `/studio` | PiStage Web Control Deck |
| `GET` | `/display` | Fullscreen `HDMI1` renderer (`?preview=1` enables muted preview mode) |

---

## REST API Endpoints

### Authentication

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/auth/status` | Returns `{enabled, authenticated, session_days}` (never returns password hashes or secrets) |
| `POST` | `/api/auth/login` | Verifies `{password}`, applies per-IP rate limiting, and sets the signed `HttpOnly` `pistage_session` cookie |
| `POST` | `/api/auth/logout` | Clears the `pistage_session` cookie |
| `POST` | `/api/auth/password` | Enables, changes, or disables dashboard password protection (`action`: `enable` / `change` / `disable`) *(LAN-restricted)* |

### Health & State

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Server version, connected WebSocket client counts, active output mode, and telemetry summary |
| `GET` | `/api/state` | Full application state (`display`, `output`, `scenes`, `rules`, `media_library`, `weather`, `automation`, `app_presets`, `mode_labels`, `output_status`) |

### Output Mode & Window Control

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/output` | Updates and applies the active output mode (`canvas`, `media`, `app`, `desktop`, `mirror`) and its options *(LAN-restricted)* |
| `POST` | `/api/output/release` | Stops any active kiosk/player/app, clears PiStage `labwc` rules, and restores normal Raspberry Pi desktop *(LAN-restricted)* |
| `GET` | `/api/output/status` | Returns active output supervisor status, PID, uptime, executed commands, and recent log lines |
| `GET` | `/api/output/snapshot` | Captures and returns a live `image/png` snapshot of the target HDMI output via `grim -t png` *(LAN-restricted)* |
| `GET` | `/api/windows` | Lists currently open desktop windows on `HDMI0` (`wlrctl` / `wmctrl` / Win32) |
| `POST` | `/api/windows/return` | Returns a window previously cast to `HDMI1` back to `HDMI0` *(LAN-restricted)* |

### HDMI Display, Modes & Boot Persistence

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/hdmi/outputs` | Scans connected physical HDMI ports (`HDMI0`/`HDMI1`), active modes, and EDID mode lists |
| `POST` | `/api/display` | Applies target output port, resolution, refresh rate, rotation, brightness, power (`wlopm`), and scale *(LAN-restricted)* |
| `GET` | `/api/modes/catalog` | Returns merged live EDID + 70+ global panel/VESA/CTA-861 mode catalog (`?output=HDMI-A-2`) |
| `POST` | `/api/modes/analyze` | Computes VESA CVT-RB timing parameters and Raspberry Pi 5 pixel-clock compatibility for custom `width`/`height`/`refresh`/`rotation` |
| `POST` | `/api/hdmi/persist-boot` | Saves a verified display mode to `/boot/firmware/cmdline.txt` as `video=HDMI-A-2:...` (with automatic `.bak` backup) *(LAN-restricted)* |
| `POST` | `/api/hdmi/restart-kiosk` | Restarts the currently supervised kiosk/output process *(LAN-restricted)* |

### Scenes, Automation & Media Library

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/scenes` | Creates or updates a telemetry canvas scene |
| `POST` | `/api/scenes/activate/{scene_id}` | Activates a scene and broadcasts the change to all displays and studios |
| `DELETE` | `/api/scenes/{scene_id}` | Deletes a scene by ID |
| `POST` | `/api/scenes/reset-presets` | Resets the 8 built-in scene presets to defaults |
| `POST` | `/api/rules` | Saves conditional `IF → THEN` automation rules |
| `POST` | `/api/rules/test/{rule_id}` | Triggers a rule immediately for testing |
| `POST` | `/api/media/upload` | Uploads a photo, GIF, or video into `data/media/` |
| `DELETE` | `/api/media/{media_id}` | Removes a media item from the library and disk |

### Telemetry & PC Bridge

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/telemetry/push` | Receives remote PC CPU/GPU/RAM/network/media snapshots from `agents/pc_agent.py` |
| `POST` | `/api/media/now-playing` | Updates Now Playing metadata (`title`, `artist`, `playing`, `source`) directly |

---

## WebSocket Protocol (`/ws/{role}`)

Valid `role` values are `studio`, `display`, and `preview`. Upon connection, the server sends an `init` payload followed by real-time JSON broadcasts:

| Message `type` | Description |
| --- | --- |
| `init` | Complete initial snapshot (`state`, `telemetry`, `weather`, `automation`, `output_status`) |
| `telemetry` | 1 Hz Raspberry Pi 5 native + PC bridge telemetry updates |
| `state` | Scene, display, media library, or rule updates |
| `output_status` | Output mode or supervised process state changes |
| `automation` | Active automation overrides (scene override, brightness override, alert banner) |
| `weather` | Periodic Open-Meteo weather updates |
