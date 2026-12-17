# DESIGN.md — PiStage Visual System (Impeccable Redesign)

## Visual World: Broadcast Reference Deck
Inspired by precision hardware control instruments (Sony BVM reference monitors, Braun Dieter Rams audio decks, Teenage Engineering studio gear). Replaces generic AI-slop cyan/purple neon gradients, emoji icons, and card-in-card nesting with disciplined industrial precision.

## Color System (OKLCH Perceptual Dark Elevation)
Explicit matte anodized elevation steps — never inverted light themes or zero-offset colored halos:

| Token | Value | Role |
| :--- | :--- | :--- |
| `--surface-0` | `oklch(0.13 0.008 260)` | Deep matte workspace ground |
| `--surface-1` | `oklch(0.165 0.009 258)` | Navigation rail & inspector shell |
| `--surface-2` | `oklch(0.205 0.010 256)` | Elevated panels, inputs, scene cards |
| `--surface-3` | `oklch(0.25 0.011 255)` | Hover wells & active control tracks |
| `--line` | `oklch(0.29 0.010 256)` | Structural 1px architectural hairlines |
| `--line-subtle` | `oklch(0.23 0.009 256)` | Internal separators |
| `--ink-1` | `oklch(0.95 0.006 85)` | Primary warm-white ink (≥13:1 contrast) |
| `--ink-2` | `oklch(0.76 0.008 256)` | Secondary UI ink (≥6.5:1 contrast) |
| `--ink-3` | `oklch(0.62 0.008 256)` | Metadata & labels (≥4.6:1 WCAG AA) |
| `--accent` | `oklch(0.68 0.20 34)` | Signal Vermilion primary hardware accent |
| `--accent-soft` | `oklch(0.68 0.20 34 / 0.14)` | Selected state fill |
| `--ok` | `oklch(0.73 0.16 155)` | Tally Live / nominal state |
| `--warn` | `oklch(0.79 0.16 78)` | Thermal warning / active automation |
| `--danger` | `oklch(0.63 0.22 24)` | Thermal critical / destructive actions |

## Typography
- **Display & Headings:** `Space Grotesk` (weights 600–700, `-0.025em` tracking, `text-wrap: balance`)
- **UI Body & Controls:** `IBM Plex Sans` (weights 400–600, crisp legibility at 12–14px)
- **Measurements & Telemetry:** `IBM Plex Mono` (`font-variant-numeric: tabular-nums` strictly for live sensor readings, pixel coordinates, Hz, and timestamps — never as ornament)

## Iconography
- **Zero emojis or Unicode symbols as UI icons.**
- Unified 16–20px inline SVG icon set (`pidisplay/static/shared/icons.js`) drawn on a 24×24 grid with consistent `1.75px` round-cap stroke.

## Signature Move
**Calibrated Reference Viewport:** The HDMI-A-2 canvas preview sits inside an optical reference frame with precision corner registration ticks, live pixel-geometry telemetry, and a physical tally indicator reflecting real WebSocket display lock.

## Anti-Patterns Refused
- No purple-to-cyan gradients or gradient text.
- No zero-offset neon glow halos (`box-shadow: 0 0 24px`).
- No nested cards inside cards — flat hairline-separated sections in the inspector and workspace.
- No decorative eyebrow/kicker labels above headings.
- No status-chip soup.
