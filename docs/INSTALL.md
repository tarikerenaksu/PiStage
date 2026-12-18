# Installation Guide

This guide walks you through installing **PiStage** on a **Raspberry Pi 5** from scratch, wiring `HDMI0` and `HDMI1`, deploying remotely via SSH, setting up the optional PC telemetry bridge, managing the systemd service, and troubleshooting common issues.

---

## Prerequisites

- **Hardware:** Raspberry Pi 5 (2 GB / 4 GB / 8 GB) with a 27W (5V / 5A) USB-C power supply recommended
- **HDMI port wiring:**
  - **`HDMI0`** (closest to the USB-C power port, Linux KMS: `HDMI-A-1`) → Your primary desktop monitor (optional; single-monitor setups on `HDMI1` also work)
  - **`HDMI1`** (second micro-HDMI port, Linux KMS: `HDMI-A-2`) → The secondary screen managed by PiStage
- **Operating System:** Raspberry Pi OS 64-bit Desktop — **Debian 12 (Bookworm)** or **Debian 13 (Trixie)** (Wayland `labwc` or X11)
- **Network:** Your Raspberry Pi 5 and the device you use to open the web Control Deck must be on the same local network (Wi-Fi or Ethernet).

---

## 1. Direct Installation on Raspberry Pi 5 (Recommended)

Open a terminal directly on your Raspberry Pi 5 (or connect over SSH) and run:

```bash
git clone https://github.com/tarikerenaksu/PiStage.git
cd PiStage
bash pi/install_pi.sh
```

### What `pi/install_pi.sh` Does

1. Installs required Wayland/X11 and media system packages via `apt-get`:
   - `python3-venv`, `python3-pip`, `curl`
   - `wlr-randr`, `wlopm`, `wlrctl`, `wtype`, `wl-mirror`, `grim` (Wayland display mode, power, window control, mirroring, and PNG snapshots)
   - `mpv` (hardware-accelerated video playback)
   - `unclutter`, `wmctrl`, `ddcutil` (X11 support and optional DDC/CI hardware brightness)
2. Creates a `.venv` Python virtual environment inside the project directory and installs `requirements.txt`.
3. Marks `pi/launch_hdmi1_kiosk.sh` as executable.
4. Installs, enables, and starts `/etc/systemd/system/pistage-server.service`.

When installation completes, your terminal displays the Control Deck URLs:

```text
✅ PiStage installed and running!
   Control Deck : http://192.168.1.50:5050/studio
   HDMI1 View   : http://192.168.1.50:5050/display
```

---

## 2. Alternative: Automated Remote SSH Deploy from Your PC

If SSH is enabled on your Raspberry Pi 5 (via Raspberry Pi Imager or `raspi-config`), you can upload and install PiStage directly from Windows, Linux, or macOS:

```bash
git clone https://github.com/tarikerenaksu/PiStage.git
cd PiStage
pip install paramiko
python deploy_to_pi.py --host 192.168.1.50 --user pi --password <YOUR_SSH_PASSWORD>
```

- If you omit `--host`, `deploy_to_pi.py` automatically scans your local `/24` subnet for devices with port `22` open.
- All project files are transferred to `/home/<user>/PiStage` over SFTP (with `.sh` line endings automatically normalized to LF), and `bash pi/install_pi.sh` is executed remotely.

---

## 3. Connect to the Control Deck

From any browser on the same local network, open:

```text
http://<PI_IP_ADDRESS>:5050/studio
```

- Use **Output Mode** to switch `HDMI1` between **Telemetry Canvas**, **Photo & Video**, **Application**, **Extended Desktop**, and **Mirror HDMI0**, then click **Apply to HDMI1**.
- Use **Canvas Studio** to customize widgets, shaders, and scenes with live drag-and-drop editing.
- Use **HDMI1 Display** to pick live EDID modes, browse 70+ global display presets, or apply a custom VESA CVT-RB resolution.
- **Dashboard Security (Optional Password):** Open **Telemetry & PC → Dashboard Security** to set, update, or remove a dashboard password at any time. Your local Raspberry Pi `HDMI1` renderer and `Ctrl + Alt + Shift + BackSpace` recovery hotkey keep working without interruption.
  - If you enable a password and also use `agents/pc_agent.py`, pass `--password <YOUR_PASSWORD>` (or set the `PISTAGE_PASSWORD` environment variable).
  - **Password recovery:** If you forget the password, connect to your Raspberry Pi via SSH or terminal and run:
    ```bash
    rm -f ~/PiStage/data/auth.json
    sudo systemctl restart pistage-server.service
    ```

---

## 4. Optional: Main PC Telemetry & Media Bridge

To stream live CPU, NVIDIA GPU, VRAM, RAM, disk, network throughput, and currently playing media (Spotify, YouTube, Chrome, etc.) from your main Windows or Linux PC to your Raspberry Pi 5:

### Windows (PowerShell)

```powershell
pip install psutil requests
# Optional — NVIDIA GPU sensors:
pip install nvidia-ml-py
# Optional — Windows Now Playing (SMTC) metadata:
pip install winsdk

python agents/pc_agent.py --host http://192.168.1.50:5050 --interval 1.0
```

### Linux

```bash
pip install psutil requests
# Optional — NVIDIA GPU sensors:
pip install nvidia-ml-py

python3 agents/pc_agent.py --host http://192.168.1.50:5050 --interval 1.0
```

Once connected, the sidebar indicator switches to **PC Bridge Online**, and you can select **PC Bridge** as your telemetry source in **Telemetry & PC**.

---

## 5. Persisting Custom Resolutions Across Reboots (`cmdline.txt`)

If you use a non-standard HDMI panel (such as a `1920×480` stretched bar screen or `1080×1080` round LCD):

1. Select or enter your resolution in **HDMI1 Display** and click **Apply Mode Now** first to verify the monitor displays it cleanly.
2. Click **Save Mode for Boot (`cmdline.txt`)**.
3. PiStage automatically backs up `/boot/firmware/cmdline.txt` and appends `video=HDMI-A-2:<W>x<H>M@<Hz>`.

---

## 6. Returning to Normal Desktop & Service Management

To return your Raspberry Pi 5 to normal desktop use at any time:

- **Web UI:** Click **Normal Desktop** in the top bar.
- **Pi Keyboard Hotkey:** Press **`Ctrl + Alt + Shift + BackSpace`**.
- **Terminal (`systemd`):**

```bash
# Check service status and recent logs
sudo systemctl status pistage-server.service
journalctl -u pistage-server.service -n 50 --no-pager

# Restart service
sudo systemctl restart pistage-server.service

# Stop service temporarily
sudo systemctl stop pistage-server.service

# Disable auto-start on boot
sudo systemctl disable pistage-server.service
```

### Uninstalling Completely

```bash
sudo systemctl disable --now pistage-server.service
sudo rm -f /etc/systemd/system/pistage-server.service
sudo systemctl daemon-reload
rm -rf ~/PiStage
```

*(Optionally remove the `<!-- PISTAGE:BEGIN -->` … `<!-- PISTAGE:END -->` section from `~/.config/labwc/rc.xml` and run `labwc --reconfigure`.)*

---

## 7. Local Development Mode (Without a Raspberry Pi)

You can run and test the PiStage web UI and API locally on Windows, Linux, or macOS in hardware-simulation mode:

```bash
git clone https://github.com/tarikerenaksu/PiStage.git
cd PiStage
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# Linux / macOS:      source .venv/bin/activate
pip install -r requirements.txt
python -m uvicorn pistage.server:app --reload --host 0.0.0.0 --port 5050
```

Then visit `http://127.0.0.1:5050/studio` and `http://127.0.0.1:5050/display`.

---

## Troubleshooting

| Symptom | Likely Cause & Solution |
| --- | --- |
| `http://<PI_IP>:5050/studio` does not load | Check `sudo systemctl status pistage-server.service`. Verify both devices are on the same LAN and that you are using **`http://`** (not `https://`). |
| `HDMI1` is not detected or shows no signal | Confirm your display cable is plugged into the second micro-HDMI port (`HDMI1`, farther from USB-C power), then click **HDMI1 Display → Rescan Ports**. |
| Screen turns off and gets stuck at `0×0` or `NOOP-1` | On Wayland, PiStage uses **`wlopm`** instead of `wlr-randr --off` to prevent `labwc` from spawning a virtual `NOOP-1` output. Ensure `wlopm` is installed (`sudo apt-get install -y wlopm`) and restart the service. |
| Open windows do not appear under **Application → Open HDMI0 Window** | Install `wlrctl` on Wayland (or `wmctrl` on X11): `sudo apt-get install -y wlrctl wmctrl`. |
| Live output snapshot preview is blank | Wayland screen snapshots require `grim`: `sudo apt-get install -y grim`. |
| Mouse cursor still appears in `vlc` or native apps | Ensure **Hide mouse cursor** is checked under **Output Mode** and `wlrctl` is installed, then click **Apply to HDMI1** again. |
| **Mirror HDMI0** fails with mismatched monitor resolutions | GPU-scaled mirroring on Wayland requires `wl-mirror`: `sudo apt-get install -y wl-mirror`. |
| **PC Bridge Offline** | Make sure `agents/pc_agent.py` is running on your PC with the correct `--host http://<PI_IP>:5050` URL and local firewall permits outbound port `5050`. |
| No video after saving a custom mode to `cmdline.txt` | Insert the microSD card into another computer and remove the `video=HDMI-A-2:...` token from `/boot/firmware/cmdline.txt` (or restore the `.bak` backup file in the same directory). |

---

## Important Notes

- PiStage is designed strictly for trusted local networks; never port-forward port `5050` to the public internet.
- Review [`SECURITY.md`](../SECURITY.md) and [`DISCLAIMER.md`](../DISCLAIMER.md) before deploying.
