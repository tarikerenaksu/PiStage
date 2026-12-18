# PiStage

Open-source, lightweight, multi-mode secondary display control deck built for **Raspberry Pi 5's second micro-HDMI port (`HDMI1`, Linux KMS `HDMI-A-2`)**. Keep using your primary desktop on **`HDMI0` (`HDMI-A-1`)** normally while controlling your secondary display from any browser on your local network.

---

## Features

- **5 dedicated output modes for `HDMI1`:** Switch your secondary display with one click depending on what you need:
  - **Telemetry Canvas:** 10 live GPU-accelerated procedural shaders, drag-and-drop WYSIWYG widget studio (clocks, circular gauges, live sparklines, per-core CPU bars, Open-Meteo weather, Now Playing media card, system link), scene playlists, and conditional `IF → THEN` thermal/night/media automation rules.
  - **Photo & Video Player:** Loop a single image/GIF/video or run a multi-item slideshow with fade, slide, cut, or Ken Burns transitions; optional hardware-accelerated **`mpv`** playback for MKV/MOV/HEVC files.
  - **Application (Cursor-Free Kiosk):** Cast any currently open window from your **`HDMI0`** desktop straight to **`HDMI1`** fullscreen (with one-click **Return to HDMI0**), or launch a dedicated web page or native Linux application (`htop`, `vlc`, `pcmanfm`, `kodi`, `obs`, etc.) fullscreen without a visible cursor.
  - **Extended Desktop:** Release `HDMI1` as a standard second desktop monitor with configurable placement relative to `HDMI0` (`right-of`, `left-of`, `above`, `below`) and scale (`1×–2×`).
  - **Mirror (`HDMI0` → `HDMI1`):** Exact 1:1 mirror using zero-overhead compositor overlap when both monitors share a resolution, or GPU-scaled **`wl-mirror`** / `xrandr --same-as` when resolutions differ.
- **Global display mode support (70+ geometries):** Combines live monitor **EDID** modes with a searchable catalog of stretched bar panels (`1280×400`, `1920×480`, `2560×720`, `3840×1100`), square/round LCDs, 5″–10.1″ HDMI panels, portable monitors, vertical portrait signage, **VESA DMT**, **CTA-861** (`50 Hz PAL` / `60 Hz NTSC`, 720p/1080p/4K), ultrawides (`21:9` / `32:9`), and a custom **VESA CVT-RB** timing calculator with Raspberry Pi 5 pixel-clock validation.
- **Native Wayland (`labwc`) and X11 support:** Built and verified on Raspberry Pi OS Bookworm and Trixie (Debian 13) with `labwc` (`wlr-randr`, `wlopm`, `wlrctl`, `wl-mirror`, `grim`) as well as X11 (`xrandr`, `wmctrl`, `unclutter`).
- **Smart cursor-hiding guard:** Automatically hides and parks the pointer across browser kiosks and native Linux apps (`htop`, `vlc`, `pcmanfm`) whenever **Hide mouse cursor** is enabled, preventing stuck cursors during output transitions.
- **Instant return to normal desktop:** Click **Normal Desktop** in the top bar or press **`Ctrl + Alt + Shift + BackSpace`** on the Raspberry Pi keyboard anytime to stop all kiosks/players, clear PiStage window rules, and immediately return to your normal desktop.
- **Optional dashboard password protection:** Disabled by default for zero-friction LAN setup; enable a password anytime under **Telemetry & PC → Dashboard Security** (PBKDF2-HMAC-SHA256 hashed, signed `HttpOnly` cookies, brute-force rate limiting) while keeping the local Raspberry Pi `HDMI1` kiosk and `Ctrl + Alt + Shift + BackSpace` recovery hotkey always working.
- **Optional PC Telemetry & Media Bridge:** Run `agents/pc_agent.py` on your Windows or Linux PC to stream live CPU, NVIDIA GPU, VRAM, RAM, disk, network, and Now Playing media stats directly to your Raspberry Pi 5 display.

---

## Screenshots

### Output Mode — 5-Mode Control Deck

![PiStage Output Mode control deck](docs/screenshots/output-mode.png)

### Canvas Studio — WYSIWYG Telemetry & Scene Editor

![PiStage Canvas Studio editor](docs/screenshots/canvas-studio.png)

### HDMI1 Display — Global Resolution & Mode Picker

![PiStage HDMI1 Display mode picker](docs/screenshots/display-modes.png)

### Fullscreen HDMI1 Renderer (`Studio Reference Deck`)

![PiStage fullscreen HDMI1 telemetry display](docs/screenshots/hdmi1-display.png)

---

## Hardware & Software

| Component | Details |
| --- | --- |
| **Target hardware** | Raspberry Pi 5 (2 GB / 4 GB / 8 GB) |
| **Physical port mapping** | **`HDMI0`** (next to USB-C power) = `HDMI-A-1` · **`HDMI1`** (secondary port) = `HDMI-A-2` |
| **Operating system** | Raspberry Pi OS 64-bit Desktop (Debian 12 Bookworm or Debian 13 Trixie) |
| **Display server** | Wayland (`labwc` — default) or X11 |
| **Runtime** | Python 3.11+, FastAPI, Uvicorn, WebSockets |
| **System tools** | `wlr-randr`, `wlopm`, `mpv`, `wl-mirror`, `wlrctl`, `wtype`, `grim`, `unclutter`, `wmctrl`, `ddcutil`, `chromium` *(installed automatically by the setup script)* |
| **System service** | `pistage-server.service` (systemd, port `5050`) |

---

## Quick Start

For detailed step-by-step setup, boot persistence (`cmdline.txt`), service management, and troubleshooting, see [`docs/INSTALL.md`](docs/INSTALL.md).

### Method 1 — Install Directly on Raspberry Pi 5 (Recommended)

Open a terminal on your Raspberry Pi 5 (or connect via SSH) and run:

```bash
git clone https://github.com/tarikerenaksu/PiStage.git
cd PiStage
bash pi/install_pi.sh
```

The installer installs required Wayland/X11 packages, creates a local `.venv` Python environment, and enables/starts `pistage-server.service`.

### Method 2 — Remote SSH Deploy from Your PC

Clone the repository on Windows, Linux, or macOS and deploy over SSH/SFTP with `deploy_to_pi.py`:

```bash
git clone https://github.com/tarikerenaksu/PiStage.git
cd PiStage
pip install paramiko
python deploy_to_pi.py --host 192.168.1.50 --user pi --password <YOUR_SSH_PASSWORD>
```

> **Tip:** Omit `--host` to automatically scan your local `/24` subnet for devices with SSH (port 22) open.

### Open the Control Deck

Once installed, open these URLs from any browser on the same local network:

```text
Control Deck (Studio) : http://<PI_IP_ADDRESS>:5050/studio
HDMI1 Renderer        : http://<PI_IP_ADDRESS>:5050/display
```

### Optional — Stream Main PC Telemetry & Now Playing

Stream live CPU, NVIDIA GPU, RAM, network, and active media track info from your Windows or Linux PC to your Raspberry Pi 5:

```bash
pip install psutil requests
# Optional: `pip install nvidia-ml-py` for NVIDIA GPU metrics, `pip install winsdk` for Windows media info
python agents/pc_agent.py --host http://<PI_IP_ADDRESS>:5050
```

---

## Returning to Your Normal Desktop Anytime

You can always reclaim your Raspberry Pi 5 as a regular desktop computer:

1. **One-click in the web UI:** Click **Normal Desktop** in the top bar (stops any kiosk/player/app, removes PiStage's `labwc` window rules, and leaves your monitor powered on at 100% brightness).
2. **Pi keyboard hotkey:** Press **`Ctrl + Alt + Shift + BackSpace`** directly on your Raspberry Pi keyboard.
3. **Stop or disable the background service:**
   ```bash
   sudo systemctl stop pistage-server.service      # Stop immediately
   sudo systemctl disable pistage-server.service   # Disable auto-start on boot
   ```

---

## Runtime Files Created on Device

The following files are generated at runtime and excluded from git:

```text
data/state.json                             # Active output mode, scenes, display config, and automation rules
data/auth.json                              # Optional dashboard password hash & session signing key (chmod 600)
data/media/                                 # Uploaded photos, GIFs, and video files
~/.config/labwc/rc.xml                      # Managed PISTAGE:BEGIN / END window rule block on Wayland
/etc/systemd/system/pistage-server.service  # Systemd service unit
```

---

## Local Development (Windows / Linux / macOS)

You can run PiStage locally on any computer in simulation mode without a Raspberry Pi attached:

```bash
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# Linux / macOS:      source .venv/bin/activate
pip install -r requirements.txt
python -m uvicorn pistage.server:app --reload --host 0.0.0.0 --port 5050
```

Open `http://127.0.0.1:5050/studio` and `http://127.0.0.1:5050/display`. For architecture details and the full REST/WebSocket specification, see [`docs/API.md`](docs/API.md).

---

## Project Structure

```text
.
├── pistage/
│   ├── server.py                # FastAPI server, WebSocket hub, automation engine, and weather proxy
│   ├── auth.py                  # Optional password hashing (PBKDF2) and signed HttpOnly session cookies
│   ├── output_manager.py        # 5-mode output supervisor, Wayland cursor guard, and labwc rules
│   ├── hdmi_control.py          # Wayland (wlr-randr/wlopm/grim), X11 (xrandr), and ddcutil controller
│   ├── modes.py                 # 70+ global display mode catalog and VESA CVT-RB timing calculator
│   ├── window_control.py        # Open HDMI0 window discovery (wlrctl / wmctrl / Win32)
│   ├── telemetry.py             # Native Pi 5 telemetry (temp, fan RPM, volts, cores) + PC bridge
│   ├── presets.py               # 8 built-in scene presets (including Studio Reference Deck)
│   ├── store.py                 # Persistent JSON state store and media library manager
│   └── static/
│       ├── studio/              # Control Deck UI (index.html, studio.css, studio.js)
│       ├── display/             # Fullscreen HDMI1 renderer (index.html, display.css)
│       └── shared/              # Compositor engine, widgets, 10 shaders, media player, and SVG icons
├── pi/
│   ├── install_pi.sh            # One-command Raspberry Pi 5 installer and systemd service setup
│   └── launch_hdmi1_kiosk.sh    # HDMI1 geometry resolver and Chromium kiosk launcher
├── agents/
│   └── pc_agent.py              # Windows / Linux PC telemetry and Now Playing bridge agent
├── deploy_to_pi.py              # Automated LAN SSH/SFTP deployer
├── docs/
│   ├── INSTALL.md               # Detailed installation, service management, and troubleshooting guide
│   ├── API.md                   # Technical architecture, REST API, and WebSocket reference
│   └── screenshots/             # Control Deck and HDMI1 renderer screenshots
├── .github/                     # Issue and Pull Request templates
├── PRODUCT.md                   # Product design and feature notes
├── DESIGN.md                    # Visual design system documentation
├── CHANGELOG.md                 # Release history
├── CONTRIBUTING.md              # Contribution guidelines
├── CODE_OF_CONDUCT.md           # Community code of conduct
├── SECURITY.md                  # Security policy and LAN safety guidance
├── DISCLAIMER.md                # Disclaimer of warranty
├── LICENSE                      # MIT License
└── requirements.txt             # Python dependencies
```

---

## Hardware, Display & Security Notices

- **Local network security:** PiStage serves HTTP on port `5050` with optional password protection (enable under **Telemetry & PC → Dashboard Security**). Process-launching and screen-capture endpoints are restricted to loopback and private LAN addresses (RFC 1918 / link-local), and you should still **never** expose or port-forward port `5050` directly to the public internet. See [`SECURITY.md`](SECURITY.md) for details.
- **Custom resolutions & `cmdline.txt`:** Always test custom VESA CVT-RB resolutions with **Apply Mode Now** before clicking **Save Mode for Boot (`cmdline.txt`)** to ensure your display accepts the signal.
- **Power & cables:** When driving dual HDMI outputs on Raspberry Pi 5, use the official 27W (5V / 5A) USB-C power supply and quality micro-HDMI cables.

---

## Contributing, License & Disclaimer

- For bug reports, feature requests, and pull requests, see [`CONTRIBUTING.md`](CONTRIBUTING.md).
- Licensed under the **MIT License** ([`LICENSE`](LICENSE)).
- Provided **"AS IS"**, without warranty of any kind ([`DISCLAIMER.md`](DISCLAIMER.md)).
