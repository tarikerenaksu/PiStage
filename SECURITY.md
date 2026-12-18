# Security Policy

## Scope

PiStage runs on a Raspberry Pi 5 and serves an HTTP/WebSocket control deck on port `5050`. It is designed strictly for **trusted local networks** and **must not** be exposed directly to the public internet.

## Supported Versions

Only the latest release on the `main` branch receives security updates.

## Sensitive Information

Never commit, share, or post in issues or pull requests:

- Raspberry Pi SSH passwords or private keys;
- Wi-Fi credentials or local router configurations;
- `data/auth.json` (contains your password hash and session signing key);
- personal media files or `data/state.json` dumps containing private URLs or commands;
- local network topologies or public IP addresses.

## Security Design Notes

- Privileged endpoints (output process supervision, window casting, HDMI mode changes, `/boot/firmware/cmdline.txt` writes, and live screen snapshots) are guarded by `_require_local_network()`, which rejects non-loopback and non-private (non-RFC 1918 / non-link-local) client IP addresses.
- **Optional Password Protection:** You can enable a dashboard password under **Telemetry & PC → Dashboard Security**. Passwords are stored exclusively in `data/auth.json` (`chmod 600`, excluded from git) hashed with PBKDF2-HMAC-SHA256 (200,000 iterations + per-password random salt), never returned by any API endpoint, and protected by per-IP login rate limiting and signed `HttpOnly` `SameSite=Lax` cookies.
- Even with password protection enabled, PiStage serves plaintext HTTP on port `5050` and is intended strictly for trusted LANs. Never port-forward port `5050` directly to the internet; use a VPN (WireGuard/Tailscale) or SSH tunnel (`ssh -L 5050:127.0.0.1:5050 pi@<PI_IP>`) for remote access.

## Reporting a Vulnerability

If you discover a security vulnerability, please do not open a public issue with exploit details. Contact the repository maintainer privately via GitHub or use GitHub Security Advisories if enabled.
