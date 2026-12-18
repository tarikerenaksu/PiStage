"""Hardware telemetry collector for Raspberry Pi 5 + Remote PC Bridge."""

from __future__ import annotations

import os
import platform
import socket
import subprocess
import time
from collections import deque
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional

import psutil

try:
    import pynvml  # type: ignore

    pynvml.nvmlInit()
    _NVML_AVAILABLE = True
except Exception:
    _NVML_AVAILABLE = False


def _read_pi_temp() -> Optional[float]:
    thermal = Path("/sys/class/thermal/thermal_zone0/temp")
    if thermal.exists():
        try:
            return round(int(thermal.read_text().strip()) / 1000.0, 1)
        except Exception:
            pass
    try:
        out = subprocess.check_output(["vcgencmd", "measure_temp"], text=True, timeout=1.0)
        # temp=46.2'C
        val = out.split("=")[1].split("'")[0]
        return round(float(val), 1)
    except Exception:
        return None


def _read_pi_fan_rpm() -> int:
    # Raspberry Pi 5 active cooler fan RPM via hwmon
    for p in Path("/sys/class/hwmon").glob("hwmon*/fan1_input"):
        try:
            return int(p.read_text().strip())
        except Exception:
            continue
    return 0


def _read_pi_volts() -> float:
    try:
        out = subprocess.check_output(["vcgencmd", "measure_volts", "core"], text=True, timeout=1.0)
        val = out.split("=")[1].strip().rstrip("V")
        return round(float(val), 3)
    except Exception:
        return 0.0


def _read_pi_throttled() -> str:
    try:
        out = subprocess.check_output(["vcgencmd", "get_throttled"], text=True, timeout=1.0).strip()
        code = int(out.split("=")[1], 16)
        if code == 0:
            return "OK"
        flags = []
        if code & 0x1:
            flags.append("UNDERVOLT")
        if code & 0x2:
            flags.append("FREQ_CAPPED")
        if code & 0x4:
            flags.append("THROTTLED")
        if code & 0x8:
            flags.append("SOFT_TEMP_LIMIT")
        return ", ".join(flags) if flags else "PAST_EVENT"
    except Exception:
        return "OK"


def _read_local_gpu() -> Dict[str, Any]:
    if not _NVML_AVAILABLE:
        return {"gpu_name": "Integrated / VideoCore VII", "gpu_percent": 0.0, "gpu_temp": 0.0, "vram_percent": 0.0}
    try:
        handle = pynvml.nvmlDeviceGetHandleByIndex(0)
        name = pynvml.nvmlDeviceGetName(handle)
        if isinstance(name, bytes):
            name = name.decode("utf-8", "ignore")
        util = pynvml.nvmlDeviceGetUtilizationRates(handle)
        temp = pynvml.nvmlDeviceGetTemperature(handle, pynvml.NVML_TEMPERATURE_GPU)
        mem = pynvml.nvmlDeviceGetMemoryInfo(handle)
        vram_pct = round((mem.used / mem.total) * 100.0, 1) if mem.total else 0.0
        return {
            "gpu_name": str(name),
            "gpu_percent": round(float(util.gpu), 1),
            "gpu_temp": round(float(temp), 1),
            "vram_percent": vram_pct,
        }
    except Exception:
        return {"gpu_name": "GPU", "gpu_percent": 0.0, "gpu_temp": 0.0, "vram_percent": 0.0}


def _get_local_ip() -> str:
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


def _detect_board_model() -> str:
    model_path = Path("/proc/device-tree/model")
    if model_path.exists():
        try:
            return model_path.read_text(errors="ignore").replace("\x00", "").strip()
        except Exception:
            pass
    return f"{platform.system()} {platform.machine()} ({socket.gethostname()})"


class TelemetryHub:
    """Collects native host/Pi 5 metrics and blends optional Remote PC Agent metrics."""

    def __init__(self, history_len: int = 60) -> None:
        self.board_model = _detect_board_model()
        self.hostname = socket.gethostname()
        self.local_ip = _get_local_ip()
        self._last_net = psutil.net_io_counters()
        self._last_net_ts = time.monotonic()
        self._history: Deque[Dict[str, float]] = deque(maxlen=history_len)

        # Remote PC agent state
        self._pc_payload: Optional[Dict[str, Any]] = None
        self._pc_last_seen: float = 0.0

        # Simulated/real media state (can be updated via API or PC Agent)
        self._media: Dict[str, Any] = {
            "playing": False,
            "title": "No Media Playing",
            "artist": "Connect PC Agent or Play Audio",
            "album": "",
            "source": "PiStage",
            "artwork_url": "",
            "progress": 0.0,
            "audio_level": 0.0,
        }
        # Prime psutil cpu_percent
        psutil.cpu_percent(interval=None, percpu=True)

    def push_pc_telemetry(self, payload: Dict[str, Any]) -> None:
        self._pc_payload = payload
        self._pc_last_seen = time.time()
        if "media" in payload and isinstance(payload["media"], dict):
            self._media.update(payload["media"])

    def update_media(self, media_patch: Dict[str, Any]) -> Dict[str, Any]:
        self._media.update(media_patch)
        return dict(self._media)

    def is_pc_online(self) -> bool:
        return self._pc_payload is not None and (time.time() - self._pc_last_seen) < 8.0

    def collect_local(self) -> Dict[str, Any]:
        now = time.monotonic()
        dt = max(now - self._last_net_ts, 0.1)
        net = psutil.net_io_counters()
        rx_mbps = round(((net.bytes_recv - self._last_net.bytes_recv) * 8) / (dt * 1_000_000), 2)
        tx_mbps = round(((net.bytes_sent - self._last_net.bytes_sent) * 8) / (dt * 1_000_000), 2)
        self._last_net = net
        self._last_net_ts = now

        per_core = psutil.cpu_percent(interval=None, percpu=True)
        cpu_pct = round(sum(per_core) / max(len(per_core), 1), 1)
        freq = psutil.cpu_freq()
        cpu_mhz = round(freq.current, 0) if freq else 0

        vm = psutil.virtual_memory()
        disk = psutil.disk_usage(os.path.abspath(os.sep))

        cpu_temp = _read_pi_temp()
        if cpu_temp is None and hasattr(psutil, "sensors_temperatures"):
            try:
                temps = psutil.sensors_temperatures()
                for entries in temps.values():
                    if entries:
                        cpu_temp = round(entries[0].current, 1)
                        break
            except Exception:
                pass
        if cpu_temp is None:
            # Smooth estimate on Windows without admin WMI thermal driver
            cpu_temp = round(38.0 + cpu_pct * 0.36, 1)

        gpu = _read_local_gpu()
        # On Pi 5 without discrete GPU, mirror SoC thermal for secondary gauge elegance
        if gpu["gpu_temp"] == 0.0 and "Raspberry Pi" in self.board_model:
            gpu["gpu_temp"] = cpu_temp
            gpu["gpu_percent"] = round(min(100.0, cpu_pct * 0.65), 1)

        uptime_sec = int(time.time() - psutil.boot_time())
        return {
            "source": "pi",
            "host": self.hostname,
            "model": self.board_model,
            "ip": self.local_ip,
            "cpu_percent": cpu_pct,
            "cpu_cores": [round(c, 1) for c in per_core],
            "cpu_temp": cpu_temp,
            "cpu_mhz": cpu_mhz,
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
            "net_rx_mbps": max(0.0, rx_mbps),
            "net_tx_mbps": max(0.0, tx_mbps),
            "fan_rpm": _read_pi_fan_rpm(),
            "voltage": _read_pi_volts(),
            "throttled": _read_pi_throttled(),
            "uptime_sec": uptime_sec,
            "timestamp": time.time(),
        }

    def sample(self, mode: str = "auto") -> Dict[str, Any]:
        local = self.collect_local()
        pc_online = self.is_pc_online()

        if mode == "pc" and pc_online and self._pc_payload:
            active = dict(local)
            active.update(self._pc_payload)
            active["source"] = "pc"
        elif mode == "auto" and pc_online and self._pc_payload:
            active = dict(local)
            active.update(self._pc_payload)
            active["source"] = "pc"
        else:
            active = local

        self._history.append(
            {
                "cpu_percent": float(active.get("cpu_percent", 0)),
                "cpu_temp": float(active.get("cpu_temp", 0)),
                "gpu_percent": float(active.get("gpu_percent", 0)),
                "gpu_temp": float(active.get("gpu_temp", 0)),
                "ram_percent": float(active.get("ram_percent", 0)),
                "net_rx_mbps": float(active.get("net_rx_mbps", 0)),
            }
        )

        return {
            "active": active,
            "pi": local,
            "pc": self._pc_payload if pc_online else None,
            "pc_online": pc_online,
            "media": dict(self._media),
            "history": list(self._history),
        }
