---
name: Bug report
about: Report a bug or unexpected behavior in PiStage
title: "[Bug]: "
labels: bug
assignees: ""
---

## Description

A clear and concise description of what happened.

## Steps to Reproduce

1. Go to '...'
2. Select output mode / display setting '...'
3. Click '...'
4. See error

## Expected Behavior

What you expected to happen instead.

## Environment

- **Hardware:** Raspberry Pi 5 (2 GB / 4 GB / 8 GB)
- **OS:** Raspberry Pi OS 64-bit (Bookworm / Trixie)
- **Display Server:** Wayland (`labwc`) / X11
- **Connected Displays:** e.g. `HDMI0`: 1920×1080, `HDMI1`: 1280×1024
- **PiStage Version / Commit:**

## Logs / Screenshots

Paste relevant `journalctl -u pistage-server.service -n 50 --no-pager` output or screenshots (redact any personal IPs or credentials).
