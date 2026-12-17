#!/usr/bin/env bash
# PiDisplay — Chromium kiosk launcher for Raspberry Pi 5 (HDMI1 / HDMI0).
# Started and supervised by OutputManager for Telemetry Canvas, Photo & Video, and Web App modes.

set -euo pipefail

URL="${PIDISPLAY_URL:-http://127.0.0.1:5050/display}"
TARGET_OUTPUT="${PIDISPLAY_OUTPUT:-HDMI-A-2}"
PROFILE="${PIDISPLAY_PROFILE:-display}"
APP_CLASS="${PIDISPLAY_CLASS:-pidisplay-display}"
PROFILE_DIR="${HOME}/.cache/pidisplay-kiosk-${PROFILE}"
mkdir -p "${PROFILE_DIR}"

if [[ "${URL}" == http://127.0.0.1:5050* ]]; then
  for _ in $(seq 1 30); do
    curl -fsS "http://127.0.0.1:5050/api/health" >/dev/null 2>&1 && break
    sleep 1
  done
fi

POS_X=0; POS_Y=0; WIDTH=1920; HEIGHT=1080

# Portable geometry lookup using python3 (avoids mawk vs gawk regex differences on Debian/Pi OS)
GEOM=$(python3 - "${TARGET_OUTPUT}" <<'PY' 2>/dev/null || true
import os, re, shutil, subprocess, sys
target = sys.argv[1]
if shutil.which("wlr-randr") and os.environ.get("WAYLAND_DISPLAY"):
    raw = subprocess.check_output(["wlr-randr"], text=True, timeout=4)
    found = False
    x = y = w = h = None
    for line in raw.splitlines():
        if line and not line.startswith(" "):
            found = (line.split()[0] == target)
            continue
        if not found:
            continue
        s = line.strip()
        if "current" in s:
            m = re.match(r"(\d+)x(\d+)\s+px", s)
            if m:
                w, h = int(m.group(1)), int(m.group(2))
        elif s.startswith("Position:"):
            parts = s.split(":", 1)[1].strip().split(",")
            if len(parts) == 2:
                x, y = int(parts[0]), int(parts[1])
    if w and h:
        print(f"{x or 0} {y or 0} {w} {h}")
        sys.exit(0)
if shutil.which("xrandr"):
    x_out = target.replace("HDMI-A-", "HDMI-")
    raw = subprocess.check_output(["xrandr", "--query"], text=True, timeout=4)
    for line in raw.splitlines():
        if line.startswith(x_out + " ") and " connected" in line:
            m = re.search(r"(\d+)x(\d+)\+(\d+)\+(\d+)", line)
            if m:
                print(f"{m.group(3)} {m.group(4)} {m.group(1)} {m.group(2)}")
                sys.exit(0)
PY
)
if [ -n "${GEOM}" ]; then
  read -r POS_X POS_Y WIDTH HEIGHT <<< "${GEOM}"
fi

CHROME_BIN="chromium"
command -v chromium-browser >/dev/null 2>&1 && CHROME_BIN="chromium-browser"

echo "[PiDisplay kiosk] ${CHROME_BIN} → ${URL} on ${TARGET_OUTPUT} at ${POS_X},${POS_Y} (${WIDTH}x${HEIGHT})"

exec "${CHROME_BIN}" \
  --user-data-dir="${PROFILE_DIR}" \
  --class="${APP_CLASS}" \
  --app="${URL}" \
  --kiosk \
  --window-position="${POS_X},${POS_Y}" \
  --window-size="${WIDTH},${HEIGHT}" \
  --ozone-platform-hint=auto \
  --enable-gpu-rasterization \
  --enable-zero-copy \
  --ignore-gpu-blocklist \
  --autoplay-policy=no-user-gesture-required \
  --noerrdialogs \
  --disable-infobars \
  --no-first-run \
  --disable-session-crashed-bubble \
  --disable-features=TranslateUI \
  --password-store=basic \
  --force-device-scale-factor=1
