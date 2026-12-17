# PiStage — General-Purpose HDMI1 Display Control Deck for Raspberry Pi 5

**PiStage** is an open-source, lightweight secondary display controller engineered for **Raspberry Pi 5's second micro-HDMI port (`HDMI1`, Linux KMS `HDMI-A-2`)**, while keeping your primary desktop on **`HDMI0` (`HDMI-A-1`)**.

## 5 Output Modes for `HDMI1`

1. **Telemetry Canvas**: GPU-accelerated procedural shaders (10 live effects), drag-and-drop WYSIWYG widgets (clocks, circular gauges, live sparklines, per-core bars, Open-Meteo weather, Now Playing media card, audio spectrum), scene playlists, and conditional IF → THEN thermal/night/media triggers.
2. **Photo & Video Player**: Project a single looping photo/GIF/video or a multi-item slideshow with crossfade/slide transitions, fit modes (`contain`, `cover`, `fill`), Ken Burns pan, and optional **`mpv` hardware-accelerated decoding** for MKV/MOV/HEVC video files.
3. **Application (Cursor-Free Kiosk)**: Cast any currently open desktop window from **`HDMI0`** straight onto **`HDMI1`** fullscreen (with one-click **Return to HDMI0**), OR launch a dedicated web dashboard / native Linux program (`htop`, `vlc`, `kodi`, `obs`, etc.) fullscreen with mouse cursor automatically hidden.
4. **Extended Desktop**: Releases `HDMI1` as a standard second desktop monitor with configurable placement relative to `HDMI0` (`right-of`, `left-of`, `above`, `below`) and UI scale (`1×`–`2×`).
5. **Mirror (`HDMI0` → `HDMI1`)**: Exact 1:1 copy of `HDMI0` using zero-overhead compositor overlap when both monitors share a resolution, or GPU-scaled **`wl-mirror`** / `xrandr --same-as` when resolutions differ.

## Returning to Your Normal Raspberry Pi Desktop Anytime

- **One-Click in Studio:** Click **Normal Desktop** in the top bar — stops any kiosk/player/app, clears PiStage `labwc` window rules, keeps the monitor powered on at 100% brightness and 0° rotation, and gives your screen back immediately.
- **Pi Keyboard Hotkey:** Press **`Ctrl + Alt + Shift + BackSpace`** directly on the Raspberry Pi keyboard anytime.
- **Pause or Disable Service:**
  - Stop now: `sudo systemctl stop pistage-server.service`
  - Disable on boot: `sudo systemctl disable pistage-server.service`

## Global Display Mode Support (Any HDMI Screen)

Built-in searchable mode picker covering **70+ display geometries**:
- **Monitor (EDID)**: Live modes advertised by your connected display (`wlr-randr` / `xrandr`).
- **Panel Catalog**: Stretched bar panels (`1280×400`, `1920×480`, `1920×720`, `2560×720`, `3840×1100`), square/round LCDs (`480×480`–`1080×1080`), 5″–10.1″ HDMI LCDs, portable monitors, vertical portrait signage, and projectors/TVs.
- **Global Standards**: **VESA DMT**, **CTA-861** (`50 Hz PAL` & `60 Hz NTSC`, 720p/1080p/4K UHD/DCI 4K), high-refresh monitors, and `21:9` / `32:9` ultrawides.
- **Custom Resolution + VESA CVT-RB Generator**: Enter any width, height, refresh rate, and orientation (`0°/90°/180°/270°`) with Pi 5 pixel-clock validation and optional boot persistence to `/boot/firmware/cmdline.txt`.

---

## Quick Start & Deploy to Raspberry Pi 5

```bash
python deploy_to_pi.py --host <PI_IP> --user pi --password raspberry
```

Open:
- **PiStage Control Deck:** `http://<PI_IP>:5050/studio`
- **HDMI1 Renderer:** `http://<PI_IP>:5050/display`

## Optional: Stream Main PC Stats & Now Playing to Pi 5

```bash
python agents/pc_agent.py --host http://<PI_IP>:5050
```
