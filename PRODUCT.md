# PRODUCT.md — PiStage

## Purpose & Mode
- **Surface Mode:** **Operate** (HDMI-A-2 Output Controller & Studio Deck) paired with **Ambient / Media Display** (`/display`).
- **Unique Mechanism:** Acts as a universal output manager for a physical secondary display connected to a Raspberry Pi 5's second micro-HDMI port (`HDMI-A-2`), supporting five distinct hardware modes — **Telemetry Canvas**, **Photo & Video Player**, **Cursor-Free Application Kiosk**, **Extended Desktop**, and **1:1 Mirror** — plus a global **EDID + Panel + VESA DMT / CTA-861 + Custom CVT-RB** display mode engine so virtually any HDMI monitor, bar LCD, round panel, TV, or projector works cleanly.
- **Physical Use Scene:** Operated from a desktop or tablet next to a dim/dark desk setup with a glowing secondary display. Matte OKLCH dark surfaces prevent glare while keeping controls immediately scannable.

## Primary User Tasks
1. Switch `HDMI-A-2` between Telemetry Canvas, Photo & Video, Dedicated Application (no cursor), Extended Desktop, and Mirror of `HDMI-A-1`.
2. Configure any global display resolution, refresh rate (`24–240 Hz`, PAL 50 Hz / NTSC 60 Hz), rotation, or custom CVT-RB timing and persist to boot (`cmdline.txt`).
3. Compose telemetry canvases with WYSIWYG drag/resize widgets, live shaders, and conditional thermal/night/media triggers.
4. Upload photos, GIFs, or videos for looping fullscreen playback or slideshows.
