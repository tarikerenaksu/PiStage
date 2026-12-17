/**
 * PiDisplay Modular Widget Renderer (Impeccable Craft Edition)
 * Crisp vector iconography, tabular numeric precision, clean architectural hierarchy.
 */

import { icon, weatherIconForCode } from "./icons.js";

export const WIDGET_CATALOG = [
  { type: "clock", name: "Clock", iconName: "clock", defaultSize: { w: 36, h: 26 } },
  { type: "gauge", name: "Sensor Gauge", iconName: "gauge", defaultSize: { w: 22, h: 38 } },
  { type: "sparkline", name: "Live Graph", iconName: "sparkline", defaultSize: { w: 34, h: 32 } },
  { type: "cores", name: "CPU Cores", iconName: "cores", defaultSize: { w: 24, h: 38 } },
  { type: "media", name: "Now Playing", iconName: "music", defaultSize: { w: 54, h: 20 } },
  { type: "weather", name: "Weather", iconName: "cloudSun", defaultSize: { w: 30, h: 24 } },
  { type: "visualizer", name: "Spectrum", iconName: "visualizer", defaultSize: { w: 68, h: 24 } },
  { type: "sys_stats", name: "System Vitals", iconName: "display", defaultSize: { w: 34, h: 22 } },
  { type: "banner", name: "Header / Ticker", iconName: "banner", defaultSize: { w: 72, h: 14 } },
  { type: "image", name: "Image / GIF", iconName: "image", defaultSize: { w: 28, h: 36 } },
];

export const SENSOR_METRICS = [
  { key: "cpu_percent", label: "CPU Load (%)", unit: "%", max: 100 },
  { key: "cpu_temp", label: "CPU Temp (°C)", unit: "°C", max: 95 },
  { key: "gpu_percent", label: "GPU Load (%)", unit: "%", max: 100 },
  { key: "gpu_temp", label: "GPU Temp (°C)", unit: "°C", max: 95 },
  { key: "vram_percent", label: "GPU VRAM (%)", unit: "%", max: 100 },
  { key: "ram_percent", label: "RAM Usage (%)", unit: "%", max: 100 },
  { key: "ram_used_gb", label: "RAM Used (GB)", unit: "GB", max: 64 },
  { key: "disk_percent", label: "Disk Usage (%)", unit: "%", max: 100 },
  { key: "net_rx_mbps", label: "Network Down (Mbps)", unit: "Mbps", max: 500 },
  { key: "net_tx_mbps", label: "Network Up (Mbps)", unit: "Mbps", max: 500 },
  { key: "fan_rpm", label: "Pi 5 Fan (RPM)", unit: "RPM", max: 8000 },
];

function fmtUptime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  return `${h}h ${m}m`;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function getMetricValue(active, key) {
  const val = active?.[key];
  if (val === undefined || val === null || Number.isNaN(Number(val))) return 0;
  return Number(val);
}

export function renderWidgetInner(widget, ctxData) {
  const { telemetry, weather, display, timeNow } = ctxData;
  const active = telemetry?.active || {};
  const media = telemetry?.media || {};
  const history = telemetry?.history || [];
  const style = widget.style || {};
  const c1 = style.color || "#f05a28";
  const c2 = style.secondaryColor || "#e6e2da";
  const glow = Number(style.glow ?? 0);

  switch (widget.type) {
    case "clock":
      return _renderClock(widget, display, timeNow, c1, c2, glow);
    case "gauge":
      return _renderGauge(widget, active, c1, c2);
    case "sparkline":
      return _renderSparkline(widget, active, history, c1, c2);
    case "cores":
      return _renderCores(widget, active, c1, c2);
    case "media":
      return _renderMedia(widget, media, c1, c2, timeNow);
    case "weather":
      return _renderWeather(widget, weather, display, c1, c2);
    case "visualizer":
      return _renderVisualizer(widget, active, media, c1, c2, timeNow);
    case "sys_stats":
      return _renderSysStats(widget, active, c1, c2);
    case "banner":
      return _renderBanner(widget, c1, c2);
    case "image":
      return _renderImage(widget);
    default:
      return `<div class="w-center">${escapeHtml(widget.label || widget.type)}</div>`;
  }
}

function _renderClock(widget, display, now, c1, c2, glow) {
  const cfg = widget.config || {};
  const variant = widget.style?.variant || "hud";
  const is24 = display?.clock_24h !== false;
  let hh = now.getHours();
  const ampm = hh >= 12 ? "PM" : "AM";
  if (!is24) hh = hh % 12 || 12;
  const hStr = String(hh).padStart(2, "0");
  const mStr = String(now.getMinutes()).padStart(2, "0");
  const sStr = String(now.getSeconds()).padStart(2, "0");
  const dateStr = now.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  if (variant === "flip") {
    return `
      <div class="w-clock w-clock-flip">
        <div class="flip-row">
          <div class="flip-card" style="color:${c1}">${hStr}</div>
          <span class="flip-sep" style="color:${c2}">:</span>
          <div class="flip-card" style="color:${c1}">${mStr}</div>
          ${cfg.showSeconds ? `<span class="flip-sep" style="color:${c2}">:</span><div class="flip-card flip-sec" style="color:${c2}">${sStr}</div>` : ""}
        </div>
        ${cfg.showDate !== false ? `<div class="clock-date" style="color:${c1}">${dateStr}${!is24 ? ` · ${ampm}` : ""}</div>` : ""}
      </div>
    `;
  }

  const shadow = glow > 4 ? `text-shadow: 0 2px ${Math.min(14, glow)}px ${c1}55` : "";
  return `
    <div class="w-clock w-clock-${variant}">
      <div class="clock-time" style="color:${c1}; ${shadow}">
        <span>${hStr}:${mStr}</span>
        ${cfg.showSeconds ? `<span class="clock-sec" style="color:${c2}">:${sStr}</span>` : ""}
        ${!is24 ? `<span class="clock-ampm">${ampm}</span>` : ""}
      </div>
      ${cfg.showDate !== false ? `<div class="clock-date" style="color:${c2}">${dateStr}</div>` : ""}
    </div>
  `;
}

function _renderGauge(widget, active, c1, c2) {
  const cfg = widget.config || {};
  const metric = cfg.metric || "cpu_percent";
  const subMetric = cfg.subMetric || "";
  const val = getMetricValue(active, metric);
  const max = Number(cfg.max || 100);
  const pct = Math.max(0, Math.min(1, val / Math.max(max, 1)));
  const subVal = subMetric ? getMetricValue(active, subMetric) : null;

  const isHot = metric.includes("temp") && val >= 78;
  const stroke1 = isHot ? "#e5484d" : c1;
  const stroke2 = isHot ? "#f59e0b" : c2;

  const r = 42;
  const circ = 2 * Math.PI * r;
  const arcLen = circ * 0.78;
  const dashOffset = arcLen * (1 - pct);
  const gradId = `g-${widget.id.replace(/[^a-zA-Z0-9]/g, "")}`;

  return `
    <div class="w-gauge">
      <div class="w-title">${escapeHtml(widget.label || metric.toUpperCase())}</div>
      <div class="gauge-svg-wrap">
        <svg viewBox="0 0 110 110" class="gauge-svg">
          <defs>
            <linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stop-color="${stroke1}"/>
              <stop offset="100%" stop-color="${stroke2}"/>
            </linearGradient>
          </defs>
          <circle cx="55" cy="55" r="${r}" fill="none" stroke="rgba(255,255,255,0.1)" stroke-width="7.5"
            stroke-dasharray="${arcLen} ${circ}" stroke-linecap="round"
            transform="rotate(130 55 55)"/>
          <circle cx="55" cy="55" r="${r}" fill="none" stroke="url(#${gradId})" stroke-width="7.5"
            stroke-dasharray="${arcLen} ${circ}" stroke-dashoffset="${dashOffset}" stroke-linecap="round"
            transform="rotate(130 55 55)"
            style="transition: stroke-dashoffset 0.55s cubic-bezier(0.22, 1, 0.36, 1)"/>
        </svg>
        <div class="gauge-center">
          <div class="gauge-val" style="color:${stroke1}">${val.toFixed(val >= 100 ? 0 : 1)}<span class="gauge-unit">${escapeHtml(cfg.unit || "")}</span></div>
          ${subVal !== null ? `<div class="gauge-sub" style="color:${stroke2}">${subVal.toFixed(1)}${escapeHtml(cfg.subUnit || "")}</div>` : ""}
        </div>
      </div>
    </div>
  `;
}

function _renderSparkline(widget, active, history, c1, c2) {
  const cfg = widget.config || {};
  const m1 = cfg.metric || "cpu_percent";
  const m2 = cfg.metric2 || "cpu_temp";
  const pts = history.length ? history : [{ [m1]: 20, [m2]: 42 }, { [m1]: 24, [m2]: 43 }];

  const buildPath = (key, maxV = 100) => {
    const w = 220;
    const h = 84;
    return pts
      .map((p, i) => {
        const x = pts.length > 1 ? (i / (pts.length - 1)) * w : w;
        const y = h - (Math.max(0, Math.min(maxV, Number(p[key] || 0))) / maxV) * (h - 8) - 4;
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  };

  const p1 = buildPath(m1, 100);
  const p2 = m2 ? buildPath(m2, 100) : "";
  const v1 = getMetricValue(active, m1).toFixed(1);
  const v2 = m2 ? getMetricValue(active, m2).toFixed(1) : "";
  const gid = `sp-${widget.id.replace(/[^a-zA-Z0-9]/g, "")}`;

  return `
    <div class="w-spark">
      <div class="w-spark-head">
        <span class="w-title">${escapeHtml(widget.label || "TELEMETRY")}</span>
        <div class="spark-badges">
          <span style="color:${c1}">${v1}${m1.includes("temp") ? "°C" : "%"}</span>
          ${m2 ? `<span style="color:${c2}">${v2}${m2.includes("temp") ? "°C" : "%"}</span>` : ""}
        </div>
      </div>
      <svg viewBox="0 0 220 86" preserveAspectRatio="none" class="spark-svg">
        <defs>
          <linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${c1}" stop-opacity="0.32"/>
            <stop offset="100%" stop-color="${c1}" stop-opacity="0.0"/>
          </linearGradient>
        </defs>
        <line x1="0" y1="22" x2="220" y2="22" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>
        <line x1="0" y1="54" x2="220" y2="54" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>
        <path d="${p1} L220,86 L0,86 Z" fill="url(#${gid})"/>
        <path d="${p1}" fill="none" stroke="${c1}" stroke-width="2.2" stroke-linejoin="round"/>
        ${p2 ? `<path d="${p2}" fill="none" stroke="${c2}" stroke-width="1.8" stroke-dasharray="4 3" stroke-linejoin="round"/>` : ""}
      </svg>
    </div>
  `;
}

function _renderCores(widget, active, c1, c2) {
  const cores = (active.cpu_cores && active.cpu_cores.length ? active.cpu_cores : [18, 34, 22, 41]).slice(0, 12);
  const bars = cores
    .map((pct, i) => {
      const h = Math.max(6, Math.min(100, Number(pct)));
      return `
        <div class="core-col">
          <div class="core-track">
            <div class="core-fill" style="height:${h}%; background: linear-gradient(180deg, ${c2}, ${c1})"></div>
          </div>
          <span class="core-lbl">C${i}</span>
        </div>
      `;
    })
    .join("");
  return `
    <div class="w-cores">
      <div class="w-title">${escapeHtml(widget.label || "CPU CORES")}</div>
      <div class="cores-grid">${bars}</div>
    </div>
  `;
}

function _renderMedia(widget, media, c1, c2, now) {
  const playing = Boolean(media.playing);
  const title = media.title || "No Active Media";
  const artist = media.artist || "Ready for Spotify / PC Agent";
  const source = media.source || "PiStage";
  const t = now.getTime() / 220;

  const eqBars = Array.from({ length: 10 }, (_, i) => {
    const h = playing ? 20 + Math.abs(Math.sin(t + i * 0.7)) * 78 : 16;
    return `<span class="eq-bar" style="height:${h.toFixed(0)}%; background:${i % 2 ? c2 : c1}"></span>`;
  }).join("");

  const art = media.artwork_url
    ? `<img src="${escapeHtml(media.artwork_url)}" class="media-art" alt="art"/>`
    : `<div class="media-disc ${playing ? "spinning" : ""}" style="border-color:${c2}; color:${c1}">${icon("music", 22)}</div>`;

  return `
    <div class="w-media">
      ${art}
      <div class="media-meta">
        <div class="media-source" style="color:${c2}">
          <span class="media-dot ${playing ? "live" : ""}"></span>
          <span>${playing ? "PLAYING" : "STANDBY"} · ${escapeHtml(source)}</span>
        </div>
        <div class="media-title" style="color:${c1}">${escapeHtml(title)}</div>
        <div class="media-artist">${escapeHtml(artist)}</div>
      </div>
      ${widget.config?.showBars !== false ? `<div class="media-eq">${eqBars}</div>` : ""}
    </div>
  `;
}

function _renderWeather(widget, weather, display, c1, c2) {
  const w = weather || {};
  const temp = Number(w.temp ?? 20);
  const unit = display?.temperature_unit === "F" ? "°F" : "°C";
  const shown = display?.temperature_unit === "F" ? (temp * 9) / 5 + 32 : temp;

  return `
    <div class="w-weather">
      <div class="weather-left">
        <div class="weather-icon" style="color:${c2}">${weatherIconForCode(w.code, 34)}</div>
        <div>
          <div class="weather-temp" style="color:${c1}">${shown.toFixed(0)}<span>${unit}</span></div>
          <div class="weather-cond">${escapeHtml(w.condition || "Clear")}</div>
        </div>
      </div>
      <div class="weather-right">
        <div class="weather-city" style="color:${c2}">${escapeHtml(w.city || display?.weather_city || "Istanbul")}</div>
        <div class="weather-meta">
          <span>${icon("droplet", 12)} ${w.humidity ?? 55}%</span>
          <span>${icon("wind", 12)} ${w.wind_kmh ?? 10} km/h</span>
        </div>
      </div>
    </div>
  `;
}

function _renderVisualizer(widget, active, media, c1, c2, now) {
  const barsCount = Math.min(48, Math.max(12, Number(widget.config?.bars || 28)));
  const t = now.getTime() / 160;
  const energy = media?.playing ? 0.92 : Math.max(0.22, (Number(active.cpu_percent || 20) / 100) * 0.85);
  const mirror = widget.config?.style === "mirror";

  const bars = Array.from({ length: barsCount }, (_, i) => {
    const u = i / barsCount;
    const wave =
      Math.abs(Math.sin(t + i * 0.45)) * 0.55 +
      Math.abs(Math.cos(t * 1.4 - i * 0.28)) * 0.45;
    const shape = Math.sin(u * Math.PI);
    const pct = Math.max(8, Math.min(100, wave * shape * 125 * energy + 10));
    return `<div class="viz-bar" style="height:${pct.toFixed(0)}%; background:linear-gradient(180deg, ${c2}, ${c1})"></div>`;
  }).join("");

  return `<div class="w-viz ${mirror ? "viz-mirror" : ""}">${bars}</div>`;
}

function _renderSysStats(widget, active, c1, c2) {
  const srcLabel = active.source === "pc" ? "PC BRIDGE" : "PI 5 NATIVE";
  const rx = Number(active.net_rx_mbps || 0).toFixed(1);
  const tx = Number(active.net_tx_mbps || 0).toFixed(1);
  const fan = Number(active.fan_rpm || 0);
  const uptime = fmtUptime(active.uptime_sec);
  return `
    <div class="w-sys">
      <div class="sys-head">
        <span class="w-title">${escapeHtml(widget.label || "SYSTEM")}</span>
        <span class="sys-tag" style="color:${c1}">${srcLabel}</span>
      </div>
      <div class="sys-grid">
        <div class="sys-cell"><span>NET RX/TX</span><strong style="color:${c1}">${rx} / ${tx} Mb</strong></div>
        <div class="sys-cell"><span>MEMORY</span><strong style="color:${c2}">${Number(active.ram_used_gb || 0).toFixed(1)} / ${Number(active.ram_total_gb || 0).toFixed(0)} GB</strong></div>
        <div class="sys-cell"><span>UPTIME</span><strong>${uptime}</strong></div>
        <div class="sys-cell"><span>${fan > 0 ? "FAN" : "HOST IP"}</span><strong>${fan > 0 ? `${fan} RPM` : escapeHtml(active.ip || "LAN")}</strong></div>
      </div>
    </div>
  `;
}

function _renderBanner(widget, c1, c2) {
  const text = widget.config?.text || "PISTAGE · HDMI1 STUDIO";
  const marquee = Boolean(widget.config?.marquee);
  return `
    <div class="w-banner ${marquee ? "banner-marquee" : ""}" style="color:${c1}">
      <span style="border-color:${c2}">${escapeHtml(text)}</span>
    </div>
  `;
}

function _renderImage(widget) {
  const url = widget.config?.url || "";
  if (!url) {
    return `<div class="w-center w-muted">${icon("image", 18)}<span>Assign image or GIF URL</span></div>`;
  }
  const fit = widget.config?.fit || "cover";
  if (url.endsWith(".mp4") || url.endsWith(".webm")) {
    return `<video class="w-img" style="object-fit:${fit}" src="${escapeHtml(url)}" autoplay loop muted playsinline></video>`;
  }
  return `<img class="w-img" style="object-fit:${fit}" src="${escapeHtml(url)}" alt="media"/>`;
}
