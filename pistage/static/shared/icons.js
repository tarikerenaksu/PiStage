/**
 * PiStage Unified Vector Icon Library
 * Consistent 24x24 geometric grid, 1.75px stroke, round joins/caps.
 * Replaces all Unicode/emoji UI glyphs per Impeccable craft standards.
 */

const PATHS = {
  // Navigation & Studio controls
  canvas: `<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8M12 18v3M7 9h4v4H7zM14 9h3M14 13h3"/>`,
  effects: `<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/><circle cx="12" cy="12" r="3"/>`,
  media: `<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.5l5 2.5-5 2.5v-5z"/>`,
  scenes: `<rect x="3" y="4" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="4" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="14" width="7.5" height="6" rx="1.5"/><rect x="13.5" y="14" width="7.5" height="6" rx="1.5"/>`,
  rules: `<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>`,
  display: `<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>`,
  telemetry: `<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>`,
  sun: `<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>`,
  power: `<path d="M12 2v9M6.3 5.3a8 8 0 1 0 11.4 0"/>`,
  external: `<path d="M15 3h6v6M10 14L21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>`,
  upload: `<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>`,
  refresh: `<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/>`,
  plus: `<path d="M12 5v14M5 12h14"/>`,
  trash: `<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>`,
  copy: `<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>`,
  play: `<polygon points="6,4 20,12 6,20"/>`,
  stop: `<rect x="6" y="6" width="12" height="12" rx="1.5"/>`,
  arrowLeft: `<path d="M19 12H5M11 6l-6 6 6 6"/>`,
  alert: `<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4M12 17h.01"/>`,
  output: `<rect x="2" y="5" width="13" height="10" rx="1.5"/><path d="M6 19h5M8.5 15v4"/><path d="M18 8h4M20 6l2 2-2 2"/>`,
  app: `<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01"/>`,
  desktopExtend: `<rect x="1.5" y="5" width="10" height="9" rx="1.5"/><rect x="12.5" y="5" width="10" height="9" rx="1.5"/><path d="M4 18h5M15 18h5M6.5 14v4M17.5 14v4"/>`,
  mirror: `<rect x="1.5" y="5" width="9" height="8" rx="1.5"/><rect x="13.5" y="5" width="9" height="8" rx="1.5"/><path d="M10.5 9h3M12 7.5l1.5 1.5-1.5 1.5"/><path d="M4 17h4M16 17h4"/>`,
  photo: `<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/>`,
  check: `<path d="M5 12.5l4.5 4.5L19 7.5"/>`,
  search: `<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>`,
  lock: `<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>`,
  unlock: `<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.4-2"/>`,
  logout: `<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>`,

  // Widget & Weather icons
  clock: `<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>`,
  gauge: `<path d="M4.5 16.5a9 9 0 1 1 15 0"/><path d="M12 13l4-4"/><circle cx="12" cy="13" r="1.5"/>`,
  sparkline: `<path d="M3 17l5-5 4 3 6-8 3 3"/><path d="M3 20h18"/>`,
  cores: `<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v2M15 2v2M9 20v2M15 20v2M2 9h2M2 15h2M20 9h2M20 15h2"/>`,
  music: `<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>`,
  cloud: `<path d="M17.5 19H7a4.5 4.5 0 0 1-.5-8.97A6 6 0 0 1 18 11a4 4 0 0 1-.5 8z"/>`,
  cloudSun: `<path d="M12 2v2M4.9 4.9l1.4 1.4M20 12h2M17.7 6.3l1.4-1.4"/><path d="M15.9 11.2A4 4 0 0 0 9.5 8.1"/><path d="M17 19H7a4 4 0 0 1-.4-7.98A5.5 5.5 0 0 1 17.5 12a3.5 3.5 0 0 1-.5 7z"/>`,
  rain: `<path d="M17.5 15H7a4 4 0 0 1-.4-7.98A5.5 5.5 0 0 1 17.5 8a3.5 3.5 0 0 1 0 7z"/><path d="M8 19l-1 2M12 19l-1 2M16 19l-1 2"/>`,
  snow: `<path d="M17.5 15H7a4 4 0 0 1-.4-7.98A5.5 5.5 0 0 1 17.5 8a3.5 3.5 0 0 1 0 7z"/><path d="M8 19h.01M12 20h.01M16 19h.01"/>`,
  storm: `<path d="M17.5 14H7a4 4 0 0 1-.4-7.98A5.5 5.5 0 0 1 17.5 7a3.5 3.5 0 0 1 0 7z"/><path d="M13 14l-2 4h3l-2 4"/>`,
  droplet: `<path d="M12 3.5l5.5 6.8a7 7 0 1 1-11 0L12 3.5z"/>`,
  wind: `<path d="M9.6 4.6A2 2 0 1 1 11 8H2M12.6 19.4A2 2 0 1 0 14 16H2M17.7 7.7A2.5 2.5 0 1 1 19.5 12H2"/>`,
  visualizer: `<path d="M4 15v-6M8 19V5M12 16V8M16 20V4M20 14v-4"/>`,
  banner: `<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 12h10"/>`,
  image: `<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-5-5L5 20"/>`,
};

export function icon(name, size = 16, cls = "") {
  const inner = PATHS[name] || PATHS.canvas;
  return `<svg class="pd-icon ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}

export function weatherIconForCode(code, size = 34) {
  const c = Number(code ?? 0);
  if (c === 0) return icon("sun", size, "weather-svg");
  if (c === 1 || c === 2) return icon("cloudSun", size, "weather-svg");
  if (c >= 95) return icon("storm", size, "weather-svg");
  if (c >= 71 && c <= 77) return icon("snow", size, "weather-svg");
  if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82)) return icon("rain", size, "weather-svg");
  return icon("cloud", size, "weather-svg");
}
