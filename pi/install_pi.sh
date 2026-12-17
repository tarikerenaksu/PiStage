#!/usr/bin/env bash
# PiStage — One-Command Raspberry Pi 5 Installer
# Installs Python venv, Wayland/X11 output tools (wlr-randr, wlopm, mpv, wl-mirror, wlrctl, wtype, grim, unclutter, wmctrl),
# and the pistage-server.service systemd output supervisor.

set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
USER_NAME="${USER:-pi}"
USER_UID="$(id -u)"

echo "=================================================="
echo "    PiStage Installer for Raspberry Pi 5 HDMI1    "
echo "=================================================="
echo "Install directory: ${APP_DIR}"
echo "User: ${USER_NAME} (UID ${USER_UID})"

# 1. System packages (install optional tools individually so one missing package never blocks others)
sudo apt-get update -y || true
sudo apt-get install -y python3-venv python3-pip wlr-randr wlopm curl mpv grim || true
for pkg in wl-mirror wlrctl wtype unclutter wmctrl ddcutil; do
  sudo apt-get install -y "$pkg" || true
done

# 2. Python Virtual Environment
if [ ! -d "${APP_DIR}/.venv" ]; then
  python3 -m venv "${APP_DIR}/.venv"
fi
"${APP_DIR}/.venv/bin/pip" install --upgrade pip
"${APP_DIR}/.venv/bin/pip" install -r "${APP_DIR}/requirements.txt"

chmod +x "${APP_DIR}/pi/launch_hdmi2_kiosk.sh"

# 3. Clean up legacy PiDisplay systemd services (migrate seamlessly to pistage-server.service)
systemctl --user disable --now pidisplay-kiosk.service 2>/dev/null || true
rm -f "${HOME}/.config/systemd/user/pidisplay-kiosk.service" "${HOME}/.config/autostart/pidisplay-kiosk.desktop"
sudo systemctl disable --now pidisplay-server.service 2>/dev/null || true
sudo rm -f /etc/systemd/system/pidisplay-server.service

# 4. Install systemd server + output supervisor service
sudo tee /etc/systemd/system/pistage-server.service >/dev/null <<EOF
[Unit]
Description=PiStage — Raspberry Pi 5 HDMI1 Studio & Output Supervisor
After=network-online.target graphical.target
Wants=network-online.target

[Service]
Type=simple
User=${USER_NAME}
WorkingDirectory=${APP_DIR}
Environment=XDG_RUNTIME_DIR=/run/user/${USER_UID}
Environment=DISPLAY=:0
ExecStart=${APP_DIR}/.venv/bin/python -m uvicorn pidisplay.server:app --host 0.0.0.0 --port 5050
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now pistage-server.service

IP_ADDR=$(hostname -I | awk '{print $1}')
echo ""
echo "✅ PiStage installed and running!"
echo "   Control Deck : http://${IP_ADDR}:5050/studio"
echo "   HDMI1 View   : http://${IP_ADDR}:5050/display"
echo ""
echo "Return to Normal Desktop anytime:"
echo "  • Click 'Normal Desktop' in the top bar of PiStage"
echo "  • Press Ctrl+Alt+Shift+BackSpace on the Raspberry Pi keyboard"
echo "  • Or run: sudo systemctl stop pistage-server.service"
echo ""
