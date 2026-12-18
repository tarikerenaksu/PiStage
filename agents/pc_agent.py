#!/usr/bin/env python3
"""
PiStage PC Telemetry & Media Bridge Agent
Run on your Windows or Linux PC to stream live CPU, NVIDIA GPU, RAM, Disk,
Network, and Media (Now Playing) telemetry to your Raspberry Pi 5 HDMI-A-2 screen.

Usage:
    python agents/pc_agent.py --host http://192.168.1.50:5050
"""

from __future__ import annotations

import argparse
import os
import platform
import socket
import time
from typing import Any, Dict

import psutil
import requests

try:
    import pynvml  # type: ignore

    pynvml.nvmlInit()
    NVML_OK = True
except Exception:
    NVML_OK = False


def read_gpu() -> Dict[str, Any]:
    if not NVML_OK:
        return {"gpu_name": "PC GPU", "gpu_percent": 0.0, "gpu_temp": 0.0, "vram_percent": 0.0}
    try:
        h = pynvml.nvmlDeviceGetHandleByIndex(0)
        name = pynvml.nvmlDeviceGetName(h)
        if isinstance(name, bytes):
            name = name.decode("utf-8", "ignore")
        util = pynvml.nvmlDeviceGetUtilizationRates(h)
        temp = pynvml.nvmlDeviceGetTemperature(h, pynvml.NVML_TEMPERATURE_GPU)
        mem = pynvml.nvmlDeviceGetMemoryInfo(h)
        return {
            "gpu_name": str(name),
            "gpu_percent": round(float(util.gpu), 1),
            "gpu_temp": round(float(temp), 1),
            "vram_percent": round((mem.used / mem.total) * 100.0, 1) if mem.total else 0.0,
        }
    except Exception:
        return {"gpu_name": "PC GPU", "gpu_percent": 0.0, "gpu_temp": 0.0, "vram_percent": 0.0}


def read_windows_media() -> Dict[str, Any] | None:
    """Optionally reads active Windows SMTC media (Spotify, Chrome, YouTube) if winsdk is installed."""
    try:
        import asyncio
        from winsdk.windows.media.control import (  # type: ignore
            GlobalSystemMediaTransportControlsSessionManager as MediaManager,
        )

        async def _get():
            mgr = await MediaManager.request_async()
            session = mgr.get_current_session()
            if not session:
                return None
            info = await session.try_get_media_properties_async()
            pb = session.get_playback_info()
            playing = int(pb.playback_status) == 4  # Playing
            return {
                "playing": playing,
                "title": info.title or "Unknown Track",
                "artist": info.artist or "Unknown Artist",
                "album": info.album_title or "",
                "source": session.source_app_user_model_id.split("!")[0] or "Windows Media",
            }

        return asyncio.run(_get())
    except Exception:
        return None


def main() -> None:
    parser = argparse.ArgumentParser(description="Stream PC telemetry to PiStage on Raspberry Pi 5.")
    parser.add_argument("--host", default="http://raspberrypi.local:5050", help="PiStage server URL")
    parser.add_argument("--interval", type=float, default=1.0, help="Push interval in seconds (default: 1.0)")
    parser.add_argument("--password", default=os.environ.get("PISTAGE_PASSWORD", ""), help="Optional PiStage dashboard password (or PISTAGE_PASSWORD env var)")
    args = parser.parse_args()

    endpoint = args.host.rstrip("/") + "/api/telemetry/push"
    hostname = socket.gethostname()
    model = f"{hostname} ({platform.system()} {platform.release()})"
    last_net = psutil.net_io_counters()
    last_ts = time.monotonic()
    psutil.cpu_percent(interval=None, percpu=True)

    print(f"[PiStage PC Agent] Streaming telemetry from {model} -> {endpoint}")
    print(f"[PiStage PC Agent] NVIDIA NVML: {'Enabled' if NVML_OK else 'Unavailable'}")

    session = requests.Session()
    if args.password:
        session.headers["X-PiStage-Password"] = args.password
    while True:
        try:
            now = time.monotonic()
            dt = max(now - last_ts, 0.1)
            net = psutil.net_io_counters()
            rx = round(((net.bytes_recv - last_net.bytes_recv) * 8) / (dt * 1_000_000), 2)
            tx = round(((net.bytes_sent - last_net.bytes_sent) * 8) / (dt * 1_000_000), 2)
            last_net = net
            last_ts = now

            cores = psutil.cpu_percent(interval=None, percpu=True)
            cpu_pct = round(sum(cores) / max(len(cores), 1), 1)
            vm = psutil.virtual_memory()
            disk = psutil.disk_usage(os.path.abspath(os.sep))
            gpu = read_gpu()

            cpu_temp = None
            if hasattr(psutil, "sensors_temperatures"):
                try:
                    for entries in psutil.sensors_temperatures().values():
                        if entries:
                            cpu_temp = round(entries[0].current, 1)
                            break
                except Exception:
                    pass
            if cpu_temp is None:
                cpu_temp = round(40.0 + cpu_pct * 0.42, 1)

            payload: Dict[str, Any] = {
                "source": "pc",
                "host": hostname,
                "model": model,
                "cpu_percent": cpu_pct,
                "cpu_cores": [round(c, 1) for c in cores],
                "cpu_temp": cpu_temp,
                "gpu_name": gpu["gpu_name"],
                "gpu_percent": gpu["gpu_percent"],
                "gpu_temp": gpu["gpu_temp"],
                "vram_percent": gpu["vram_percent"],
                "ram_percent": round(vm.percent, 1),
                "ram_used_gb": round(vm.used / (1024**3), 2),
                "ram_total_gb": round(vm.total / (1024**3), 2),
                "disk_percent": round(disk.percent, 1),
                "disk_used_gb": round(disk.used / (1024**3), 1),
                "disk_total_gb": round(disk.total / (1024**3), 1),
                "net_rx_mbps": max(0.0, rx),
                "net_tx_mbps": max(0.0, tx),
                "uptime_sec": int(time.time() - psutil.boot_time()),
                "timestamp": time.time(),
            }

            media = read_windows_media()
            if media:
                payload["media"] = media

            resp = session.post(endpoint, json=payload, timeout=2.5)
            if resp.status_code == 401:
                print("[PiStage PC Agent] Authentication required (401). Pass --password <PASSWORD> or set PISTAGE_PASSWORD.")
        except KeyboardInterrupt:
            print("\n[PiStage PC Agent] Stopped.")
            break
        except Exception as exc:
            print(f"[PiStage PC Agent] Waiting for server ({exc})...")
        time.sleep(max(0.25, args.interval))


if __name__ == "__main__":
    main()
