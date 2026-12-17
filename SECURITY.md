# Security Policy

## Scope

PiStage runs on a Raspberry Pi 5 and serves an HTTP/WebSocket control deck on port `5050`. It is designed strictly for **trusted local networks** and **must not** be exposed directly to the public internet.

## Supported Versions

Only the latest release on the `main` branch receives security updates.

## Sensitive Information

Never commit, share, or post in issues or pull requests:

- Raspberry Pi SSH passwords or private keys;
- Wi-Fi credentials or local router configurations;
- personal media files or `data/state.json` dumps containing private URLs or commands;
- local network topologies or public IP addresses.

## Security Design Notes

- Privileged endpoints (output process supervision, window casting, HDMI mode changes, `/boot/firmware/cmdline.txt` writes, and live screen snapshots) are guarded by `_require_local_network()`, which rejects non-loopback and non-private (non-RFC 1918 / non-link-local) client IP addresses.
- Because the Control Deck does not include a separate authentication layer, anyone on the same local network who can reach port `5050` can control `HDMI1` outputs and launch applications on the Raspberry Pi. Never port-forward port `5050` or expose it behind an unauthenticated public reverse proxy.
- If you need remote access outside your LAN, use a private VPN tunnel (such as WireGuard or Tailscale) or an SSH local port forward (`ssh -L 5050:127.0.0.1:5050 pi@<PI_IP>`).

## Reporting a Vulnerability

If you discover a security vulnerability, please do not open a public issue with exploit details. Contact the repository maintainer privately via GitHub or use GitHub Security Advisories if enabled.
