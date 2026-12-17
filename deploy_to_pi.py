#!/usr/bin/env python3
"""
PiStage Automated SSH/SFTP Deployer for Raspberry Pi 5
Uploads PiStage to your Raspberry Pi 5 on the local network and runs the HDMI1 installer.

Usage:
    python deploy_to_pi.py --host 192.168.1.50 --user pi --password raspberry
    python deploy_to_pi.py  # Auto-discovers SSH hosts on your LAN
"""

from __future__ import annotations

import argparse
import concurrent.futures
import os
import posixpath
import socket
import sys
from pathlib import Path

import paramiko

PROJECT_ROOT = Path(__file__).resolve().parent
IGNORE_DIRS = {".venv", "__pycache__", ".git", "data", ".pytest_cache"}


def discover_ssh_hosts() -> list[str]:
    """Quickly scans the local /24 subnet for devices with port 22 open."""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        local_ip = s.getsockname()[0]
        s.close()
    except Exception:
        return []

    prefix = ".".join(local_ip.split(".")[:3])
    found = []

    def probe(ip: str):
        sock = socket.socket()
        sock.settimeout(0.45)
        try:
            sock.connect((ip, 22))
            sock.close()
            return ip
        except Exception:
            sock.close()
            return None

    ips = [f"{prefix}.{i}" for i in range(1, 255) if f"{prefix}.{i}" != local_ip]
    with concurrent.futures.ThreadPoolExecutor(max_workers=80) as ex:
        for res in ex.map(probe, ips):
            if res:
                found.append(res)
    return found


def sftp_mkdir_p(sftp: paramiko.SFTPClient, remote_dir: str) -> None:
    parts = remote_dir.strip("/").split("/")
    cur = ""
    for p in parts:
        cur = f"{cur}/{p}"
        try:
            sftp.stat(cur)
        except IOError:
            sftp.mkdir(cur)


def upload_project(sftp: paramiko.SFTPClient, remote_root: str) -> int:
    sftp_mkdir_p(sftp, remote_root)
    count = 0
    for root, dirs, files in os.walk(PROJECT_ROOT):
        dirs[:] = [d for d in dirs if d not in IGNORE_DIRS]
        rel = Path(root).relative_to(PROJECT_ROOT)
        rem_dir = remote_root if str(rel) == "." else posixpath.join(remote_root, *rel.parts)
        sftp_mkdir_p(sftp, rem_dir)
        for fname in files:
            if fname.endswith(".pyc"):
                continue
            local_path = Path(root) / fname
            rem_path = posixpath.join(rem_dir, fname)
            # Normalize shell scripts to LF line endings for Linux
            if fname.endswith(".sh"):
                data = local_path.read_bytes().replace(b"\r\n", b"\n")
                with sftp.open(rem_path, "wb") as rf:
                    rf.write(data)
            else:
                sftp.put(str(local_path), rem_path)
            count += 1
    return count


def main() -> None:
    parser = argparse.ArgumentParser(description="Deploy PiDisplay to Raspberry Pi 5 via SSH.")
    parser.add_argument("--host", help="Raspberry Pi IP or hostname (e.g. raspberrypi.local)")
    parser.add_argument("--user", default="pi", help="SSH username (default: pi)")
    parser.add_argument("--password", default="raspberry", help="SSH password (default: raspberry)")
    parser.add_argument("--port", type=int, default=22, help="SSH port (default: 22)")
    args = parser.parse_args()

    host = args.host
    if not host:
        print("[PiDisplay Deploy] Scanning local network for Raspberry Pi SSH...")
        hosts = discover_ssh_hosts()
        if not hosts:
            print("❌ No SSH devices found on the current subnet.")
            print("   Make sure Raspberry Pi 5 is powered on, connected to the same Wi-Fi/LAN,")
            print("   and SSH is enabled, then re-run with: python deploy_to_pi.py --host <PI_IP>")
            sys.exit(1)
        host = hosts[0]
        print(f"[PiDisplay Deploy] Found SSH host(s): {hosts} -> using {host}")

    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    print(f"[PiDisplay Deploy] Connecting to {args.user}@{host}:{args.port}...")
    client.connect(hostname=host, port=args.port, username=args.user, password=args.password, timeout=10)

    sftp = client.open_sftp()
    remote_root = f"/home/{args.user}/PiStage"
    print(f"[PiStage Deploy] Uploading project to {remote_root}...")
    n = upload_project(sftp, remote_root)
    sftp.close()
    print(f"[PiStage Deploy] Uploaded {n} files.")

    print("[PiStage Deploy] Running pi/install_pi.sh on Raspberry Pi 5...")
    stdin, stdout, stderr = client.exec_command(f"bash {remote_root}/pi/install_pi.sh", get_pty=True)
    for line in iter(stdout.readline, ""):
        print(line, end="")
    exit_code = stdout.channel.recv_exit_status()
    client.close()

    if exit_code == 0:
        print(f"\n✅ PiStage deployed! Open Control Deck at: http://{host}:5050/studio")
    else:
        print(f"\n⚠ Installer exited with code {exit_code}.")
        sys.exit(exit_code)


if __name__ == "__main__":
    main()
