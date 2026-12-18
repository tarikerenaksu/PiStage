# Changelog

All notable changes to **PiStage** are documented in this file.

## v1.0.0 — Initial Public Release

### Added
- **5-Mode `HDMI1` Output Supervisor (`pistage/output_manager.py`):** Full support for **Telemetry Canvas**, **Photo & Video Player** (browser slideshow + hardware-accelerated `mpv`), **Application** (cast open `HDMI0` windows fullscreen + Return to `HDMI0`, or launch web/native Linux apps cursor-free), **Extended Desktop**, and **Mirror (`HDMI0` → `HDMI1`)** via zero-overhead overlap or `wl-mirror`.
- **Global Display Mode Picker (`pistage/modes.py`):** 70+ searchable display geometries combining live monitor EDID modes, stretched bar/round/small HDMI panels, VESA DMT, CTA-861 (PAL/NTSC/4K), ultrawides, and a custom **VESA CVT-RB** timing generator with Raspberry Pi 5 600 MHz pixel-clock validation and `/boot/firmware/cmdline.txt` boot persistence.
- **Broadcast Reference Deck UI (`pistage/static/studio/` & `display/`):** Redesigned OKLCH dark-mode Control Deck with WYSIWYG drag-and-drop Canvas Studio, 10 live procedural shaders, 8 built-in presets led by `Studio Reference Deck`, conditional `IF → THEN` automation rules, Open-Meteo weather widget, and unified SVG iconography.
- **One-Click & Hotkey Desktop Recovery:** Added top-bar **Normal Desktop** release button (`POST /api/output/release`) and Raspberry Pi keyboard shortcut **`Ctrl + Alt + Shift + BackSpace`**.
- **Native Raspberry Pi 5 Wayland (`labwc`) & X11 Hardware Integration:** Verified end-to-end on Raspberry Pi 5 (Debian 13 Trixie, `labwc 0.9.8`), including `wlopm` display power control, `grim -t png` snapshots, `wlrctl` window & cursor-guard management, `pistage-server.service` systemd installer (`pi/install_pi.sh`), and automated SSH deployer (`deploy_to_pi.py`).
- **Optional Dashboard Password Protection (`pistage/auth.py`):** Opt-in PBKDF2-HMAC-SHA256 password protection with `/login` unlock screen, signed `HttpOnly` session cookies, brute-force rate limiting, Studio enable/change/disable controls, `agents/pc_agent.py --password` support, and loopback exemption for the local Raspberry Pi `HDMI1` kiosk and emergency recovery hotkey.
- **Optional PC Telemetry & Media Bridge (`agents/pc_agent.py`):** Streams live Windows/Linux PC CPU, NVIDIA GPU, VRAM, RAM, network, and Windows SMTC Now Playing metadata to Raspberry Pi 5.
- **Documentation & Screenshots:** Comprehensive English `README.md`, `docs/INSTALL.md`, `docs/API.md`, real Raspberry Pi 5 screenshots in `docs/screenshots/`, and GitHub community templates.
