/**
 * PiStage Studio Controller (Impeccable Broadcast Reference Deck Edition)
 */

import { EFFECT_CATALOG, EffectsRenderer } from "/static/shared/effects.js";
import { WIDGET_CATALOG, SENSOR_METRICS } from "/static/shared/widgets.js";
import { icon } from "/static/shared/icons.js";
import { SceneCompositor } from "/static/shared/engine.js";

// Inject unified SVG icons into static HTML placeholders
document.querySelectorAll("[data-icon]").forEach((el) => {
  const size = el.classList.contains("drop-icon") ? 28 : 16;
  el.innerHTML = icon(el.dataset.icon, size);
});

const appState = {
  state: null,
  telemetry: null,
  weather: null,
  automation: null,
  outputStatus: null,
  appPresets: [],
  modeLabels: {},
  outputDraft: null,
  outputDirty: false,
  displayDirty: false,
  modeCatalog: null,
  modeFilter: "all",
  modeSearch: "",
  hdmiOutputs: [],
  openWindows: [],
  windowsBackend: "",
  windowsWarning: "",
  selectedWidgetId: null,
  ws: null,
  galleryRenderers: [],
  activeTab: "output",
  snapshotTimer: null,
  previewKind: null,
  auth: { enabled: false, session_days: 7 },
};

const stageViewport = document.getElementById("studio-stage-viewport");
const coordReadout = document.getElementById("frame-coord-readout");

const compositor = new SceneCompositor(stageViewport, {
  interactive: true,
  onSelectWidget: (wid) => {
    appState.selectedWidgetId = wid;
    updateCoordReadout();
    renderInspector();
  },
  onWidgetGeometryChange: (widget, committed) => {
    const scene = getActiveScene();
    if (!scene) return;
    updateCoordReadout(widget);
    if (!committed) {
      sendLivePreview(scene);
    } else {
      saveScene(scene, false);
    }
    renderInspector();
  },
});

function updateCoordReadout(widgetOverride = null) {
  const scene = getActiveScene();
  const w = widgetOverride || scene?.widgets?.find((x) => x.id === appState.selectedWidgetId);
  if (w) {
    coordReadout.textContent = `${w.label || w.type} · X:${w.x}% Y:${w.y}% · ${w.w}×${w.h}%`;
  } else {
    coordReadout.textContent = "Drag to move · Corner to resize";
  }
}

function portLabel(connector) {
  if (connector === "HDMI-A-1" || connector === "HDMI-1" || connector === "HDMI0") return "HDMI0";
  if (connector === "HDMI-A-2" || connector === "HDMI-2" || connector === "HDMI1") return "HDMI1";
  return connector || "HDMI1";
}

function toast(msg) {
  const stack = document.getElementById("toast-stack");
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: options.body instanceof FormData ? undefined : { "Content-Type": "application/json" },
    ...options,
  });
  if (res.status === 401 && !path.startsWith("/api/auth/")) {
    window.location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
    throw new Error("Authentication required");
  }
  if (!res.ok) {
    const txt = await res.text();
    let msg = txt || `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(txt);
      if (parsed?.detail) msg = parsed.detail;
    } catch {}
    throw new Error(msg);
  }
  return res.json();
}

function getActiveScene() {
  if (!appState.state?.scenes?.length) return null;
  return (
    appState.state.scenes.find((s) => s.id === appState.state.active_scene_id) ||
    appState.state.scenes[0]
  );
}

function sendLivePreview(scene) {
  if (appState.ws && appState.ws.readyState === WebSocket.OPEN) {
    appState.ws.send(JSON.stringify({ type: "live_preview", scene }));
  }
}

async function saveScene(scene, notify = true) {
  try {
    await api("/api/scenes", { method: "POST", body: JSON.stringify(scene) });
    if (notify) toast(`Synced "${scene.name}" to HDMI1`);
  } catch (err) {
    toast(`Save failed: ${err.message}`);
  }
}

async function activateScene(sceneId) {
  try {
    await api(`/api/scenes/activate/${encodeURIComponent(sceneId)}`, { method: "POST" });
    appState.selectedWidgetId = null;
    compositor.setSelectedWidget(null);
    updateCoordReadout();
  } catch (err) {
    toast(`Switch failed: ${err.message}`);
  }
}

async function patchDisplay(patch, notify = false) {
  try {
    const res = await api("/api/display", { method: "POST", body: JSON.stringify(patch) });
    if (notify) toast(res.hardware?.message || "HDMI1 settings applied");
  } catch (err) {
    toast(`Display update error: ${err.message}`);
  }
}

// --- WebSocket Sync ---
function connectStudioWS() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const ws = new WebSocket(`${proto}://${location.host}/ws/studio`);
  appState.ws = ws;

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === "state") {
      appState.state = msg.state;
      appState.weather = msg.weather;
      appState.automation = msg.automation;
      if (msg.output_status) appState.outputStatus = msg.output_status;
      if (msg.app_presets) appState.appPresets = msg.app_presets;
      if (msg.mode_labels) appState.modeLabels = msg.mode_labels;
      if (msg.auth) {
        appState.auth = msg.auth;
        renderAuthSection();
      }
      if (!appState.outputDirty && msg.state?.output) {
        appState.outputDraft = structuredClone(msg.state.output);
      }
      updateClientIndicators(msg.display_clients, appState.telemetry?.pc_online);
      syncAllUI();
    } else if (msg.type === "telemetry") {
      appState.telemetry = msg.telemetry;
      appState.weather = msg.weather;
      appState.automation = msg.automation;
      if (msg.output_status) {
        appState.outputStatus = msg.output_status;
        if (appState.activeTab === "output") renderOutputMonitor();
      }
      compositor.setTelemetry(msg.telemetry, msg.weather);
      if (appState.state?.display) {
        compositor.setDisplay(appState.state.display, msg.automation);
      }
      updateClientIndicators(msg.display_clients, msg.telemetry?.pc_online);
      updateRuleBadge();
      if (appState.activeTab === "telemetry") renderTelemetryTable();
    } else if (msg.type === "clients") {
      updateClientIndicators(msg.display_clients, appState.telemetry?.pc_online);
    }
  };

  ws.onclose = (ev) => {
    if (ev.code === 4401) {
      window.location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
      return;
    }
    setTimeout(connectStudioWS, 2000);
  };
}

function updateClientIndicators(displayCount = 0, pcOnline = false) {
  const isLive = displayCount > 0;
  document.getElementById("dot-hdmi").classList.toggle("online", isLive);
  document.getElementById("frame-tally-light").classList.toggle("live", isLive);
  document.getElementById("lbl-hdmi-clients").textContent = isLive
    ? `HDMI1 Live (${displayCount})`
    : "HDMI1 Standby";

  document.getElementById("dot-pc").classList.toggle("online", Boolean(pcOnline));
  document.getElementById("lbl-pc-bridge").textContent = pcOnline ? "PC Bridge Live" : "PC Bridge Offline";
}

function updateRuleBadge() {
  const pill = document.getElementById("rule-active-pill");
  if (appState.automation?.active_rule_name) {
    pill.hidden = false;
    pill.textContent = `Override: ${appState.automation.active_rule_name}`;
  } else {
    pill.hidden = true;
  }
}

function syncAllUI() {
  const scene = getActiveScene();
  const display = appState.state?.display;
  if (!scene || !display) return;

  const w = Number(display.width || 1920);
  const h = Number(display.height || 1080);
  const hz = Number(display.refresh || 60);
  const rot = Number(display.rotation || 0);
  const effW = rot === 90 || rot === 270 ? h : w;
  const effH = rot === 90 || rot === 270 ? w : h;
  stageViewport.style.aspectRatio = `${effW} / ${effH}`;

  const targetPort = portLabel(display.output || "HDMI-A-2");
  document.getElementById("bezel-res-label").textContent =
    `${targetPort} · ${w} × ${h} · ${rot}° · ${hz} Hz`;

  const outMode = appState.state?.output?.mode || "canvas";
  const modeLabel = appState.modeLabels[outMode] || outMode;
  document.getElementById("active-scene-pill").textContent =
    outMode === "canvas" ? `${modeLabel} · ${scene.name}` : modeLabel;

  const canvasNotice = document.getElementById("canvas-mode-notice");
  if (canvasNotice) {
    canvasNotice.hidden = outMode === "canvas";
    document.getElementById("canvas-mode-notice-text").textContent =
      `${targetPort} is currently in ${modeLabel} mode. Edits below are saved, but won't appear until you switch back to Telemetry Canvas.`;
  }

  const qBright = document.getElementById("quick-brightness");
  qBright.value = display.brightness ?? 100;
  document.getElementById("quick-brightness-val").textContent = `${display.brightness ?? 100}%`;

  const pwrBtn = document.getElementById("btn-power-toggle");
  const pwrLbl = document.getElementById("btn-power-label");
  const isOn = display.power !== false;
  pwrBtn.classList.toggle("on", isOn);
  pwrBtn.classList.toggle("off", !isOn);
  pwrLbl.textContent = isOn ? "Output On" : "Output Off";

  compositor.setScene(scene, false);
  compositor.setDisplay(display, appState.automation);
  updateRuleBadge();
  updateCoordReadout();

  renderOutputTab();
  renderSceneStrip();
  renderInspector();
  renderEffectsGallery();
  renderMediaLibrary();
  renderScenesTab();
  renderRulesTab();
  renderDisplayForm();
  document.getElementById("pc-agent-cmd").textContent =
    `python agents/pc_agent.py --host ${location.origin}`;
}

// --- Navigation Tabs ---
const TAB_TITLES = {
  output: "Output Mode",
  canvas: "Canvas Studio",
  effects: "Canvas Shaders",
  media: "Media & GIFs",
  scenes: "Scenes & Playlist",
  rules: "Automation",
  display: "HDMI1 Display",
  telemetry: "Telemetry & PC",
};

function switchTab(tab) {
  appState.activeTab = tab;
  document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tab}`));
  document.getElementById("page-title").textContent = TAB_TITLES[tab] || "PiStage";
  if (tab === "display") {
    fetchHdmiOutputs();
    fetchModeCatalog();
  }
  if (tab === "output") renderOutputMonitor();
  else stopSnapshotPolling();
  if (tab === "telemetry") renderTelemetryTable();
}

document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

document.getElementById("btn-switch-canvas")?.addEventListener("click", async () => {
  await applyOutputPatch({ mode: "canvas" }, "Switched HDMI1 to Telemetry Canvas");
});

// --- Topbar Actions ---
let brightTimer = null;
document.getElementById("quick-brightness").addEventListener("input", (e) => {
  const val = Number(e.target.value);
  document.getElementById("quick-brightness-val").textContent = `${val}%`;
  compositor.setDisplay({ brightness: val });
  clearTimeout(brightTimer);
  brightTimer = setTimeout(() => patchDisplay({ brightness: val }), 180);
});

document.getElementById("btn-release-desktop")?.addEventListener("click", async () => {
  try {
    const res = await api("/api/output/release", { method: "POST" });
    appState.outputStatus = res.status;
    appState.outputDirty = false;
    appState.displayDirty = false;
    toast(res.message || "Released screen to normal Raspberry Pi desktop");
  } catch (err) {
    toast(`Release failed: ${err.message}`);
  }
});

document.getElementById("btn-power-toggle").addEventListener("click", () => {
  const cur = appState.state?.display?.power !== false;
  patchDisplay({ power: !cur }, true);
});

document.getElementById("btn-save-scene").addEventListener("click", async () => {
  if (appState.activeTab === "display") {
    await saveDisplaySettings();
    return;
  }
  if (appState.activeTab === "output" && appState.outputDraft) {
    await applyOutputPatch(appState.outputDraft);
    return;
  }
  const scene = getActiveScene();
  if (scene) saveScene(scene, true);
});

// --- Scene Strip & Widget Dock ---
function renderSceneStrip() {
  const strip = document.getElementById("studio-scene-strip");
  const activeId = appState.state.active_scene_id;
  strip.innerHTML = appState.state.scenes
    .map(
      (s) => `
      <button class="scene-chip ${s.id === activeId ? "active" : ""}" data-sid="${s.id}" role="tab" aria-selected="${s.id === activeId}">
        ${s.name}
      </button>
    `
    )
    .join("");
  strip.querySelectorAll(".scene-chip").forEach((btn) => {
    btn.addEventListener("click", () => activateScene(btn.dataset.sid));
  });
}

function initWidgetDock() {
  const dock = document.getElementById("widget-dock-buttons");
  dock.innerHTML = WIDGET_CATALOG.map(
    (w) => `
      <button class="dock-btn" data-wtype="${w.type}">
        ${icon(w.iconName, 14)}
        <span>${w.name}</span>
      </button>
    `
  ).join("");
  dock.querySelectorAll(".dock-btn").forEach((btn) => {
    btn.addEventListener("click", () => addWidgetToActiveScene(btn.dataset.wtype));
  });
}

function addWidgetToActiveScene(type) {
  const scene = getActiveScene();
  if (!scene) return;
  const meta = WIDGET_CATALOG.find((x) => x.type === type) || WIDGET_CATALOG[0];
  const wid = `w-${type}-${Math.random().toString(36).slice(2, 7)}`;
  const newWidget = {
    id: wid,
    type,
    label: meta.name.toUpperCase(),
    x: 8 + Math.floor(Math.random() * 14),
    y: 12 + Math.floor(Math.random() * 14),
    w: meta.defaultSize.w,
    h: meta.defaultSize.h,
    z: (scene.widgets?.length || 1) + 2,
    style: {
      variant: "hud",
      color: "#f05a28",
      secondaryColor: "#e6e2da",
      bg: "rgba(18, 20, 26, 0.78)",
      border: "rgba(255, 255, 255, 0.14)",
      radius: 10,
      opacity: 1,
      glow: 0,
      fontScale: 1.0,
    },
    config:
      type === "gauge"
        ? { metric: "cpu_percent", subMetric: "cpu_temp", unit: "%", subUnit: "°C", max: 100 }
        : type === "sparkline"
        ? { metric: "cpu_percent", metric2: "cpu_temp" }
        : type === "clock"
        ? { showSeconds: true, showDate: true }
        : type === "visualizer"
        ? { bars: 28, style: "bars" }
        : type === "banner"
        ? { text: "PISTAGE · HDMI1 LIVE", marquee: false }
        : type === "image"
        ? { url: appState.state?.media_library?.[0]?.url || "", fit: "cover" }
        : {},
  };

  scene.widgets.push(newWidget);
  appState.selectedWidgetId = wid;
  compositor.setSelectedWidget(wid);
  compositor.setScene(scene, false);
  updateCoordReadout(newWidget);
  renderInspector();
  saveScene(scene, false);
  toast(`Added ${meta.name}`);
}

// --- Flat Hairline-Divided Right Inspector ---
function renderInspector() {
  const panel = document.getElementById("inspector-panel");
  const scene = getActiveScene();
  if (!scene) return;

  const widget = scene.widgets?.find((w) => w.id === appState.selectedWidgetId);
  if (widget) {
    renderWidgetInspector(panel, scene, widget);
  } else {
    renderBackgroundInspector(panel, scene);
  }
}

function renderBackgroundInspector(panel, scene) {
  const bg = scene.background || {};
  const mediaOptions = (appState.state?.media_library || [])
    .map((m) => `<option value="${m.url}" ${bg.media_url === m.url ? "selected" : ""}>${m.name}</option>`)
    .join("");

  panel.innerHTML = `
    <div class="insp-head">
      <h3>Scene Properties</h3>
      <span class="fx-tag">Background</span>
    </div>

    <div class="insp-section">
      <div class="insp-section-title">Scene</div>
      <div class="field">
        <label for="bg-scene-name">Name</label>
        <input type="text" id="bg-scene-name" value="${scene.name || ""}" />
      </div>
      <div class="field">
        <label for="bg-type">Background Source</label>
        <select id="bg-type">
          <option value="effect" ${bg.type !== "media" ? "selected" : ""}>Procedural Canvas Shader</option>
          <option value="media" ${bg.type === "media" ? "selected" : ""}>GIF / Video / Still</option>
        </select>
      </div>
    </div>

    ${
      bg.type === "media"
        ? `
      <div class="insp-section">
        <div class="insp-section-title">Media Layer</div>
        <div class="field">
          <label for="bg-media-select">Library Asset</label>
          <select id="bg-media-select">
            <option value="">Select uploaded media...</option>
            ${mediaOptions}
          </select>
        </div>
        <div class="field">
          <label for="bg-media-url">Media URL</label>
          <input type="text" id="bg-media-url" value="${bg.media_url || ""}" placeholder="/media/..." />
        </div>
        <div class="field">
          <label for="bg-media-fit">Fit Mode</label>
          <select id="bg-media-fit">
            <option value="cover" ${bg.media_fit === "cover" ? "selected" : ""}>Cover</option>
            <option value="contain" ${bg.media_fit === "contain" ? "selected" : ""}>Contain</option>
            <option value="fill" ${bg.media_fit === "fill" ? "selected" : ""}>Stretch</option>
          </select>
        </div>
        <div class="field">
          <label>Opacity <span>${Math.round((bg.media_opacity ?? 0.9) * 100)}%</span></label>
          <input type="range" id="bg-media-opacity" min="0.1" max="1" step="0.05" value="${bg.media_opacity ?? 0.9}" />
        </div>
        <div class="field">
          <label>Blur <span>${bg.media_blur ?? 0}px</span></label>
          <input type="range" id="bg-media-blur" min="0" max="24" step="1" value="${bg.media_blur ?? 0}" />
        </div>
      </div>
    `
        : `
      <div class="insp-section">
        <div class="insp-section-title">Shader Parameters</div>
        <div class="field">
          <label for="bg-effect">Shader</label>
          <select id="bg-effect">
            ${EFFECT_CATALOG.map((e) => `<option value="${e.id}" ${bg.effect === e.id ? "selected" : ""}>${e.name}</option>`).join("")}
          </select>
        </div>
        <div class="color-row">
          <div class="color-box"><span>Primary</span><input type="color" id="bg-c1" value="${bg.color1 || "#f05a28"}" /></div>
          <div class="color-box"><span>Secondary</span><input type="color" id="bg-c2" value="${bg.color2 || "#38bdf8"}" /></div>
          <div class="color-box"><span>Ground</span><input type="color" id="bg-c3" value="${bg.color3 || "#0c0e14"}" /></div>
        </div>
        <div class="field">
          <label>Speed <span>${Number(bg.speed ?? 1).toFixed(2)}×</span></label>
          <input type="range" id="bg-speed" min="0.1" max="3" step="0.05" value="${bg.speed ?? 1}" />
        </div>
        <div class="field">
          <label>Intensity <span>${Math.round((bg.intensity ?? 0.85) * 100)}%</span></label>
          <input type="range" id="bg-intensity" min="0.1" max="1.2" step="0.05" value="${bg.intensity ?? 0.85}" />
        </div>
        <div class="field">
          <label>Scale <span>${Number(bg.scale ?? 1).toFixed(2)}×</span></label>
          <input type="range" id="bg-scale" min="0.5" max="2" step="0.05" value="${bg.scale ?? 1}" />
        </div>
        <label class="toggle-control">
          <input type="checkbox" id="bg-reactive" ${bg.audio_reactive ? "checked" : ""} />
          <span>Audio / Load Reactive</span>
        </label>
      </div>
    `
    }

    <div class="insp-section">
      <div class="insp-section-title">Layers (${scene.widgets?.length || 0})</div>
      <div class="insp-widget-list">
        ${(scene.widgets || [])
          .map(
            (w) => `
          <button class="insp-widget-row" data-pick-wid="${w.id}">
            <span>${w.label || w.type}</span>
            <span class="insp-widget-type">${w.type}</span>
          </button>
        `
          )
          .join("")}
      </div>
    </div>
  `;

  const commit = (rebuildInspector = false) => {
    compositor.setScene(scene, false);
    sendLivePreview(scene);
    saveScene(scene, false);
    if (rebuildInspector) renderInspector();
  };

  panel.querySelector("#bg-scene-name")?.addEventListener("change", (e) => {
    scene.name = e.target.value.trim() || "Untitled Scene";
    commit(false);
  });
  panel.querySelector("#bg-type")?.addEventListener("change", (e) => {
    scene.background.type = e.target.value;
    commit(true);
  });
  panel.querySelector("#bg-effect")?.addEventListener("change", (e) => {
    scene.background.effect = e.target.value;
    const fx = EFFECT_CATALOG.find((x) => x.id === e.target.value);
    if (fx) Object.assign(scene.background, fx.defaults);
    commit(true);
  });
  ["c1", "c2", "c3"].forEach((k, idx) => {
    const key = `color${idx + 1}`;
    panel.querySelector(`#bg-${k}`)?.addEventListener("input", (e) => {
      scene.background[key] = e.target.value;
      sendLivePreview(scene);
    });
    panel.querySelector(`#bg-${k}`)?.addEventListener("change", () => saveScene(scene, false));
  });
  ["speed", "intensity", "scale"].forEach((prop) => {
    const inp = panel.querySelector(`#bg-${prop}`);
    inp?.addEventListener("input", (e) => {
      scene.background[prop] = Number(e.target.value);
      sendLivePreview(scene);
    });
    inp?.addEventListener("change", () => commit(true));
  });
  panel.querySelector("#bg-reactive")?.addEventListener("change", (e) => {
    scene.background.audio_reactive = e.target.checked;
    commit(false);
  });
  panel.querySelector("#bg-media-select")?.addEventListener("change", (e) => {
    scene.background.media_url = e.target.value;
    commit(true);
  });
  panel.querySelector("#bg-media-url")?.addEventListener("change", (e) => {
    scene.background.media_url = e.target.value.trim();
    commit(false);
  });
  panel.querySelector("#bg-media-fit")?.addEventListener("change", (e) => {
    scene.background.media_fit = e.target.value;
    commit(false);
  });
  panel.querySelector("#bg-media-opacity")?.addEventListener("input", (e) => {
    scene.background.media_opacity = Number(e.target.value);
    compositor.setScene(scene, false);
    sendLivePreview(scene);
  });
  panel.querySelector("#bg-media-opacity")?.addEventListener("change", () => saveScene(scene, false));
  panel.querySelector("#bg-media-blur")?.addEventListener("input", (e) => {
    scene.background.media_blur = Number(e.target.value);
    compositor.setScene(scene, false);
    sendLivePreview(scene);
  });
  panel.querySelector("#bg-media-blur")?.addEventListener("change", () => saveScene(scene, false));

  panel.querySelectorAll("[data-pick-wid]").forEach((btn) => {
    btn.addEventListener("click", () => {
      appState.selectedWidgetId = btn.dataset.pickWid;
      compositor.setSelectedWidget(btn.dataset.pickWid);
      updateCoordReadout();
      renderInspector();
    });
  });
}

function renderWidgetInspector(panel, scene, w) {
  const st = w.style || (w.style = {});
  const cfg = w.config || (w.config = {});

  let typeSpecificHtml = "";
  if (w.type === "clock") {
    typeSpecificHtml = `
      <div class="field">
        <label>Clock Variant</label>
        <select id="w-cfg-variant">
          <option value="hud" ${st.variant === "hud" ? "selected" : ""}>Precision Digital</option>
          <option value="flip" ${st.variant === "flip" ? "selected" : ""}>Split-Flap Cards</option>
          <option value="minimal" ${st.variant === "minimal" ? "selected" : ""}>OLED Minimal</option>
        </select>
      </div>
      <label class="toggle-control"><input type="checkbox" id="w-cfg-sec" ${cfg.showSeconds ? "checked" : ""}/><span>Show Seconds</span></label>
      <label class="toggle-control"><input type="checkbox" id="w-cfg-date" ${cfg.showDate !== false ? "checked" : ""}/><span>Show Date</span></label>
    `;
  } else if (w.type === "gauge") {
    const opts = (selected) =>
      SENSOR_METRICS.map((m) => `<option value="${m.key}" ${selected === m.key ? "selected" : ""}>${m.label}</option>`).join("");
    typeSpecificHtml = `
      <div class="field"><label>Primary Metric</label><select id="w-cfg-metric">${opts(cfg.metric)}</select></div>
      <div class="field"><label>Secondary Metric</label><select id="w-cfg-submetric"><option value="">None</option>${opts(cfg.subMetric)}</select></div>
    `;
  } else if (w.type === "sparkline") {
    const opts = (selected) =>
      SENSOR_METRICS.map((m) => `<option value="${m.key}" ${selected === m.key ? "selected" : ""}>${m.label}</option>`).join("");
    typeSpecificHtml = `
      <div class="field"><label>Series 1</label><select id="w-cfg-metric">${opts(cfg.metric)}</select></div>
      <div class="field"><label>Series 2</label><select id="w-cfg-metric2"><option value="">None</option>${opts(cfg.metric2)}</select></div>
    `;
  } else if (w.type === "visualizer") {
    typeSpecificHtml = `
      <div class="field"><label>Bars <span>${cfg.bars || 28}</span></label><input type="range" id="w-cfg-bars" min="12" max="48" value="${cfg.bars || 28}"/></div>
      <div class="field"><label>Layout</label>
        <select id="w-cfg-vstyle">
          <option value="bars" ${cfg.style !== "mirror" ? "selected" : ""}>Bottom Aligned</option>
          <option value="mirror" ${cfg.style === "mirror" ? "selected" : ""}>Mirrored Center</option>
        </select>
      </div>
    `;
  } else if (w.type === "banner") {
    typeSpecificHtml = `
      <div class="field"><label>Text</label><input type="text" id="w-cfg-text" value="${cfg.text || ""}"/></div>
      <label class="toggle-control"><input type="checkbox" id="w-cfg-marquee" ${cfg.marquee ? "checked" : ""}/><span>Scrolling Ticker</span></label>
    `;
  } else if (w.type === "image") {
    typeSpecificHtml = `
      <div class="field"><label>Image / GIF / Video URL</label><input type="text" id="w-cfg-url" value="${cfg.url || ""}" placeholder="/media/..."/></div>
      <div class="field"><label>Fit</label>
        <select id="w-cfg-fit">
          <option value="cover" ${cfg.fit === "cover" ? "selected" : ""}>Cover</option>
          <option value="contain" ${cfg.fit === "contain" ? "selected" : ""}>Contain</option>
        </select>
      </div>
    `;
  }

  panel.innerHTML = `
    <div class="insp-head">
      <h3>Widget Inspector</h3>
      <button class="btn-secondary" id="btn-back-bg" style="padding:5px 9px; font-size:12px">
        ${icon("arrowLeft", 13)}<span>Scene</span>
      </button>
    </div>

    <div class="insp-section">
      <div class="insp-section-title">Identity &amp; Geometry (%)</div>
      <div class="field">
        <label>Label</label>
        <input type="text" id="w-label" value="${w.label || ""}" />
      </div>
      <div class="geom-grid">
        <div class="field"><label>X</label><input type="number" id="w-x" value="${w.x}"/></div>
        <div class="field"><label>Y</label><input type="number" id="w-y" value="${w.y}"/></div>
        <div class="field"><label>W</label><input type="number" id="w-w" value="${w.w}"/></div>
        <div class="field"><label>H</label><input type="number" id="w-h" value="${w.h}"/></div>
      </div>
    </div>

    ${typeSpecificHtml ? `<div class="insp-section"><div class="insp-section-title">${w.type.toUpperCase()}</div>${typeSpecificHtml}</div>` : ""}

    <div class="insp-section">
      <div class="insp-section-title">Appearance</div>
      <div class="color-row">
        <div class="color-box"><span>Primary</span><input type="color" id="w-c1" value="${st.color || "#f05a28"}"/></div>
        <div class="color-box"><span>Secondary</span><input type="color" id="w-c2" value="${st.secondaryColor || "#e6e2da"}"/></div>
        <div class="color-box"><span>Radius</span><input type="number" id="w-radius" value="${st.radius ?? 10}" min="0" max="48"/></div>
      </div>
      <div class="field">
        <label>Font Scale <span>${Number(st.fontScale ?? 1).toFixed(2)}×</span></label>
        <input type="range" id="w-fscale" min="0.6" max="1.8" step="0.05" value="${st.fontScale ?? 1}"/>
      </div>
      <div class="field">
        <label>Opacity <span>${Math.round((st.opacity ?? 1) * 100)}%</span></label>
        <input type="range" id="w-opacity" min="0.15" max="1" step="0.05" value="${st.opacity ?? 1}"/>
      </div>
    </div>

    <div class="insp-section">
      <div class="inline-actions">
        <button class="btn-secondary" id="btn-dup-widget" style="flex:1">${icon("copy", 14)}<span>Duplicate</span></button>
        <button class="btn-danger" id="btn-del-widget" style="flex:1">${icon("trash", 14)}<span>Remove</span></button>
      </div>
    </div>
  `;

  const applyAndSync = (persist = true) => {
    compositor.setScene(scene, false);
    compositor.setSelectedWidget(w.id);
    updateCoordReadout(w);
    sendLivePreview(scene);
    if (persist) saveScene(scene, false);
  };

  panel.querySelector("#btn-back-bg").addEventListener("click", () => {
    appState.selectedWidgetId = null;
    compositor.setSelectedWidget(null);
    updateCoordReadout();
    renderInspector();
  });

  panel.querySelector("#w-label").addEventListener("input", (e) => { w.label = e.target.value; applyAndSync(false); });
  panel.querySelector("#w-label").addEventListener("change", () => saveScene(scene, false));

  ["x", "y", "w", "h"].forEach((k) => {
    panel.querySelector(`#w-${k}`).addEventListener("change", (e) => {
      w[k] = Number(e.target.value);
      applyAndSync(true);
    });
  });

  panel.querySelector("#w-c1").addEventListener("input", (e) => { st.color = e.target.value; applyAndSync(false); });
  panel.querySelector("#w-c1").addEventListener("change", () => saveScene(scene, false));
  panel.querySelector("#w-c2").addEventListener("input", (e) => { st.secondaryColor = e.target.value; applyAndSync(false); });
  panel.querySelector("#w-c2").addEventListener("change", () => saveScene(scene, false));
  panel.querySelector("#w-radius").addEventListener("change", (e) => { st.radius = Number(e.target.value); applyAndSync(true); });
  panel.querySelector("#w-fscale").addEventListener("input", (e) => { st.fontScale = Number(e.target.value); applyAndSync(false); });
  panel.querySelector("#w-fscale").addEventListener("change", () => saveScene(scene, false));
  panel.querySelector("#w-opacity").addEventListener("input", (e) => { st.opacity = Number(e.target.value); applyAndSync(false); });
  panel.querySelector("#w-opacity").addEventListener("change", () => saveScene(scene, false));

  panel.querySelector("#w-cfg-variant")?.addEventListener("change", (e) => { st.variant = e.target.value; applyAndSync(true); });
  panel.querySelector("#w-cfg-sec")?.addEventListener("change", (e) => { cfg.showSeconds = e.target.checked; applyAndSync(true); });
  panel.querySelector("#w-cfg-date")?.addEventListener("change", (e) => { cfg.showDate = e.target.checked; applyAndSync(true); });
  panel.querySelector("#w-cfg-metric")?.addEventListener("change", (e) => {
    const m = SENSOR_METRICS.find((x) => x.key === e.target.value);
    cfg.metric = e.target.value;
    if (m) { cfg.unit = m.unit; cfg.max = m.max; }
    applyAndSync(true);
  });
  panel.querySelector("#w-cfg-submetric")?.addEventListener("change", (e) => {
    const m = SENSOR_METRICS.find((x) => x.key === e.target.value);
    cfg.subMetric = e.target.value;
    cfg.subUnit = m ? m.unit : "";
    applyAndSync(true);
  });
  panel.querySelector("#w-cfg-metric2")?.addEventListener("change", (e) => { cfg.metric2 = e.target.value; applyAndSync(true); });
  panel.querySelector("#w-cfg-bars")?.addEventListener("input", (e) => { cfg.bars = Number(e.target.value); applyAndSync(false); });
  panel.querySelector("#w-cfg-bars")?.addEventListener("change", () => saveScene(scene, false));
  panel.querySelector("#w-cfg-vstyle")?.addEventListener("change", (e) => { cfg.style = e.target.value; applyAndSync(true); });
  panel.querySelector("#w-cfg-text")?.addEventListener("input", (e) => { cfg.text = e.target.value; applyAndSync(false); });
  panel.querySelector("#w-cfg-text")?.addEventListener("change", () => saveScene(scene, false));
  panel.querySelector("#w-cfg-marquee")?.addEventListener("change", (e) => { cfg.marquee = e.target.checked; applyAndSync(true); });
  panel.querySelector("#w-cfg-url")?.addEventListener("change", (e) => { cfg.url = e.target.value.trim(); applyAndSync(true); });
  panel.querySelector("#w-cfg-fit")?.addEventListener("change", (e) => { cfg.fit = e.target.value; applyAndSync(true); });

  panel.querySelector("#btn-dup-widget").addEventListener("click", () => {
    const copy = structuredClone(w);
    copy.id = `w-${w.type}-${Math.random().toString(36).slice(2, 7)}`;
    copy.x = Math.min(85, w.x + 4);
    copy.y = Math.min(85, w.y + 4);
    scene.widgets.push(copy);
    appState.selectedWidgetId = copy.id;
    applyAndSync(true);
    renderInspector();
  });

  panel.querySelector("#btn-del-widget").addEventListener("click", () => {
    scene.widgets = scene.widgets.filter((x) => x.id !== w.id);
    appState.selectedWidgetId = null;
    compositor.setSelectedWidget(null);
    updateCoordReadout();
    applyAndSync(true);
    renderInspector();
    toast("Widget removed");
  });
}

// --- Effects Gallery ---
let galleryLoopStarted = false;
function renderEffectsGallery() {
  const grid = document.getElementById("effects-grid");
  const scene = getActiveScene();
  if (!scene) return;

  const reactiveBox = document.getElementById("fx-audio-reactive");
  reactiveBox.checked = Boolean(scene.background?.audio_reactive);
  reactiveBox.onchange = () => {
    scene.background.audio_reactive = reactiveBox.checked;
    saveScene(scene, true);
  };

  if (grid.childElementCount === 0) {
    appState.galleryRenderers = [];
    EFFECT_CATALOG.forEach((fx) => {
      const card = document.createElement("div");
      card.className = "fx-card";
      card.dataset.fxid = fx.id;
      card.innerHTML = `
        <canvas class="fx-preview" width="320" height="160"></canvas>
        <div class="fx-info">
          <div class="fx-top">
            <span class="fx-name">${fx.name}</span>
            <span class="fx-tag">${fx.tag}</span>
          </div>
          <p class="muted" style="font-size:12.5px">${fx.description}</p>
        </div>
      `;
      card.addEventListener("click", () => {
        const cur = getActiveScene();
        if (!cur) return;
        cur.background = {
          ...cur.background,
          type: "effect",
          effect: fx.id,
          ...fx.defaults,
        };
        saveScene(cur, true);
      });
      grid.appendChild(card);

      const canvas = card.querySelector("canvas");
      const r = new EffectsRenderer(canvas);
      r.resize(320, 160);
      appState.galleryRenderers.push({ renderer: r, cfg: { effect: fx.id, ...fx.defaults } });
    });

    if (!galleryLoopStarted) {
      galleryLoopStarted = true;
      let last = performance.now();
      const tick = (ts) => {
        const dt = Math.min(0.08, (ts - last) / 1000);
        last = ts;
        if (appState.activeTab === "effects") {
          appState.galleryRenderers.forEach((item) => item.renderer.render(dt, item.cfg, 0.35));
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
  }

  grid.querySelectorAll(".fx-card").forEach((c) => {
    c.classList.toggle("active", scene.background?.type !== "media" && scene.background?.effect === c.dataset.fxid);
  });
}

// --- Media & GIFs Library ---
function initMediaUpload() {
  const dz = document.getElementById("upload-dropzone");
  const inp = document.getElementById("media-file-input");

  dz.addEventListener("click", () => inp.click());
  dz.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); inp.click(); } });
  dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
  dz.addEventListener("drop", (e) => {
    e.preventDefault();
    dz.classList.remove("dragover");
    if (e.dataTransfer.files?.length) uploadFiles(e.dataTransfer.files);
  });
  inp.addEventListener("change", () => {
    if (inp.files?.length) uploadFiles(inp.files);
    inp.value = "";
  });
}

async function uploadFiles(fileList) {
  for (const file of fileList) {
    const fd = new FormData();
    fd.append("file", file);
    try {
      await api("/api/media/upload", { method: "POST", body: fd });
      toast(`Uploaded ${file.name}`);
    } catch (err) {
      toast(`Upload error: ${err.message}`);
    }
  }
}

function renderMediaLibrary() {
  const grid = document.getElementById("media-grid");
  const items = appState.state?.media_library || [];
  if (!items.length) {
    grid.innerHTML = `<div class="surface-block muted" style="grid-column:1/-1">No uploaded media yet. Drop a GIF, MP4, WebM, or still image above to loop it on HDMI1.</div>`;
    return;
  }

  grid.innerHTML = items
    .map(
      (m) => `
      <div class="media-card">
        ${
          m.kind === "video"
            ? `<video class="media-thumb" src="${m.url}" autoplay loop muted playsinline></video>`
            : m.kind === "video-native"
            ? `<div class="media-thumb" style="display:flex;align-items:center;justify-content:center;color:var(--ink-3);font-family:var(--font-mono);font-size:12px">MPV VIDEO</div>`
            : `<img class="media-thumb" src="${m.url}" alt="${m.name}"/>`
        }
        <div class="media-body">
          <div class="media-name" title="${m.name}">${m.name}</div>
          <div class="fx-tag">${m.kind.toUpperCase()} · ${m.size_kb} KB</div>
          <div class="media-actions">
            <button class="btn-primary" data-play-hdmi="${m.id}">Play on HDMI1</button>
            <button class="btn-secondary" data-set-bg="${m.url}">Canvas BG</button>
            <button class="btn-secondary" data-add-img="${m.url}">+ Widget</button>
            <button class="btn-danger" data-del-media="${m.id}" title="Delete">${icon("trash", 13)}</button>
          </div>
        </div>
      </div>
    `
    )
    .join("");

  grid.querySelectorAll("[data-play-hdmi]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const mediaId = btn.dataset.playHdmi;
      const item = items.find((x) => x.id === mediaId);
      const engine = item?.kind === "video-native" ? "mpv" : (appState.state?.output?.media?.engine || "browser");
      await applyOutputPatch(
        { mode: "media", media: { items: [mediaId], engine } },
        `Playing "${item?.name || "media"}" fullscreen on HDMI1`
      );
      switchTab("output");
    });
  });

  grid.querySelectorAll("[data-set-bg]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const scene = getActiveScene();
      if (!scene) return;
      scene.background.type = "media";
      scene.background.media_url = btn.dataset.setBg;
      saveScene(scene, true);
    });
  });

  grid.querySelectorAll("[data-add-img]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const scene = getActiveScene();
      if (!scene) return;
      scene.widgets.push({
        id: `w-img-${Math.random().toString(36).slice(2, 7)}`,
        type: "image",
        label: "MEDIA",
        x: 64,
        y: 8,
        w: 30,
        h: 42,
        z: 5,
        style: { bg: "rgba(18, 20, 26, 0.5)", border: "rgba(255,255,255,0.16)", radius: 10, opacity: 1, glow: 0 },
        config: { url: btn.dataset.addImg, fit: "cover" },
      });
      saveScene(scene, true);
    });
  });

  grid.querySelectorAll("[data-del-media]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api(`/api/media/${btn.dataset.delMedia}`, { method: "DELETE" });
      toast("Media deleted");
    });
  });
}

// --- Scenes & Playlist Tab ---
function renderScenesTab() {
  const display = appState.state.display;
  const scenes = appState.state.scenes;

  document.getElementById("playlist-enabled").checked = Boolean(display.playlist_enabled);
  document.getElementById("playlist-interval").value = display.playlist_interval || 30;
  document.getElementById("display-transition").value = display.transition || "fade";

  const selectedSet = new Set(display.playlist_scenes || []);
  const chipsEl = document.getElementById("playlist-scene-chips");
  chipsEl.innerHTML = scenes
    .map(
      (s) => `
      <label class="toggle-control">
        <input type="checkbox" class="pl-scene-cb" value="${s.id}" ${selectedSet.has(s.id) ? "checked" : ""}/>
        <span>${s.name}</span>
      </label>
    `
    )
    .join("");

  const grid = document.getElementById("scenes-grid");
  grid.innerHTML = scenes
    .map(
      (s) => `
      <div class="scene-card ${s.id === appState.state.active_scene_id ? "active" : ""}">
        <div class="scene-card-head">
          <strong>${s.name}</strong>
          <span class="fx-tag">${s.category || "Custom"}</span>
        </div>
        <p class="muted" style="font-size:12.5px">${s.description || `${s.widgets?.length || 0} widgets`}</p>
        <div class="scene-card-actions">
          <button class="btn-primary" data-act-scene="${s.id}">${s.id === appState.state.active_scene_id ? "Active" : "Activate"}</button>
          <button class="btn-secondary" data-dup-scene="${s.id}">Duplicate</button>
          <button class="btn-secondary" data-exp-scene="${s.id}">Export</button>
          <button class="btn-danger" data-del-scene="${s.id}">Delete</button>
        </div>
      </div>
    `
    )
    .join("");

  grid.querySelectorAll("[data-act-scene]").forEach((b) => b.addEventListener("click", () => activateScene(b.dataset.actScene)));
  grid.querySelectorAll("[data-dup-scene]").forEach((b) => {
    b.addEventListener("click", async () => {
      const orig = scenes.find((x) => x.id === b.dataset.dupScene);
      if (!orig) return;
      const copy = structuredClone(orig);
      copy.id = `scene-${Math.random().toString(36).slice(2, 8)}`;
      copy.name = `${orig.name} (Copy)`;
      await saveScene(copy, true);
      await activateScene(copy.id);
    });
  });
  grid.querySelectorAll("[data-exp-scene]").forEach((b) => {
    b.addEventListener("click", () => {
      const orig = scenes.find((x) => x.id === b.dataset.expScene);
      if (!orig) return;
      const blob = new Blob([JSON.stringify(orig, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${orig.id}.pistage.json`;
      a.click();
    });
  });
  grid.querySelectorAll("[data-del-scene]").forEach((b) => {
    b.addEventListener("click", async () => {
      try {
        await api(`/api/scenes/${b.dataset.delScene}`, { method: "DELETE" });
        toast("Scene deleted");
      } catch (err) {
        toast("Cannot delete the last remaining scene");
      }
    });
  });
}

document.getElementById("btn-save-playlist").addEventListener("click", () => {
  const chosen = Array.from(document.querySelectorAll(".pl-scene-cb:checked")).map((el) => el.value);
  patchDisplay(
    {
      playlist_enabled: document.getElementById("playlist-enabled").checked,
      playlist_interval: Number(document.getElementById("playlist-interval").value || 30),
      transition: document.getElementById("display-transition").value,
      playlist_scenes: chosen,
    },
    true
  );
});

document.getElementById("btn-new-scene").addEventListener("click", async () => {
  const newScene = {
    id: `scene-${Math.random().toString(36).slice(2, 8)}`,
    name: "Untitled Deck",
    category: "Custom",
    description: "Custom HDMI1 canvas.",
    background: {
      type: "effect",
      effect: "ambient_solid",
      color1: "#1c202a",
      color2: "#12151d",
      color3: "#0a0c10",
      speed: 0.6,
      intensity: 0.85,
      scale: 1.0,
      audio_reactive: false,
    },
    widgets: [],
  };
  await saveScene(newScene, true);
  await activateScene(newScene.id);
});

document.getElementById("btn-reset-presets").addEventListener("click", async () => {
  await api("/api/scenes/reset-presets", { method: "POST" });
  toast("Built-in scenes restored");
});

document.getElementById("btn-import-scene").addEventListener("click", () => {
  document.getElementById("import-scene-input").click();
});
document.getElementById("import-scene-input").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    parsed.id = `imported-${Math.random().toString(36).slice(2, 8)}`;
    await saveScene(parsed, true);
    await activateScene(parsed.id);
  } catch (err) {
    toast("Invalid JSON scene file");
  }
  e.target.value = "";
});

// --- Automation Rules Tab ---
function renderRulesTab() {
  const list = document.getElementById("rules-list");
  const rules = appState.state.rules || [];
  const scenes = appState.state.scenes || [];

  list.innerHTML = rules
    .map(
      (r, idx) => `
      <div class="rule-card" data-ridx="${idx}">
        <div class="rule-top">
          <div class="rule-title-group">
            <label class="switch">
              <input type="checkbox" class="r-enabled" ${r.enabled ? "checked" : ""}/>
              <span class="slider"></span>
            </label>
            <input type="text" class="r-name" value="${r.name || ""}" aria-label="Rule name"/>
          </div>
          <div class="inline-actions">
            <button class="btn-secondary r-test" data-rid="${r.id}">${icon("rules", 14)}<span>Test Trigger</span></button>
            <button class="btn-danger r-del">${icon("trash", 14)}<span>Delete</span></button>
          </div>
        </div>
        <div class="rule-grid">
          <div class="field">
            <label>If Metric</label>
            <select class="r-metric">
              <option value="cpu_temp" ${r.metric === "cpu_temp" ? "selected" : ""}>CPU Temp (°C)</option>
              <option value="gpu_temp" ${r.metric === "gpu_temp" ? "selected" : ""}>GPU Temp (°C)</option>
              <option value="cpu_percent" ${r.metric === "cpu_percent" ? "selected" : ""}>CPU Load (%)</option>
              <option value="gpu_percent" ${r.metric === "gpu_percent" ? "selected" : ""}>GPU Load (%)</option>
              <option value="hour" ${r.metric === "hour" ? "selected" : ""}>Time Hour (0-23)</option>
              <option value="media_playing" ${r.metric === "media_playing" ? "selected" : ""}>Media Playing (1=Yes)</option>
            </select>
          </div>
          <div class="field">
            <label>Condition</label>
            <select class="r-op">
              <option value=">=" ${r.operator === ">=" ? "selected" : ""}>≥ Greater / Equal</option>
              <option value="<=" ${r.operator === "<=" ? "selected" : ""}>≤ Less / Equal</option>
              <option value="==" ${r.operator === "==" ? "selected" : ""}>= Equals</option>
              <option value="between" ${r.operator === "between" ? "selected" : ""}>Between (Hours)</option>
            </select>
          </div>
          <div class="field">
            <label>Threshold</label>
            <input type="number" class="r-thr" value="${r.threshold ?? 75}"/>
          </div>
          <div class="field">
            <label>Then Action</label>
            <select class="r-action">
              <option value="switch_scene" ${r.action_type === "switch_scene" ? "selected" : ""}>Switch Scene</option>
              <option value="dim_and_scene" ${r.action_type === "dim_and_scene" ? "selected" : ""}>Dim + Switch Scene</option>
              <option value="dim" ${r.action_type === "dim" ? "selected" : ""}>Dim Brightness Only</option>
            </select>
          </div>
          <div class="field">
            <label>Target Scene</label>
            <select class="r-scene">
              ${scenes.map((s) => `<option value="${s.id}" ${r.target_scene === s.id ? "selected" : ""}>${s.name}</option>`).join("")}
            </select>
          </div>
          <div class="field">
            <label>Brightness (%)</label>
            <input type="number" class="r-bright" min="5" max="100" value="${r.target_brightness ?? 100}"/>
          </div>
          <div class="field">
            <label>Alert Banner</label>
            <input type="text" class="r-banner" value="${r.banner_text || ""}" placeholder="Optional alert text"/>
          </div>
        </div>
      </div>
    `
    )
    .join("");

  list.querySelectorAll(".r-test").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api(`/api/rules/test/${btn.dataset.rid}`, { method: "POST" });
      toast("Rule trigger preview activated");
    });
  });

  list.querySelectorAll(".r-del").forEach((btn, idx) => {
    btn.addEventListener("click", () => {
      appState.state.rules.splice(idx, 1);
      renderRulesTab();
    });
  });
}

function collectRulesFromDOM() {
  return Array.from(document.querySelectorAll(".rule-card")).map((card, i) => {
    const prev = appState.state.rules[i] || {};
    return {
      id: prev.id || `rule-${Math.random().toString(36).slice(2, 8)}`,
      name: card.querySelector(".r-name").value.trim() || "Rule",
      enabled: card.querySelector(".r-enabled").checked,
      metric: card.querySelector(".r-metric").value,
      operator: card.querySelector(".r-op").value,
      threshold: Number(card.querySelector(".r-thr").value || 0),
      threshold_end: prev.threshold_end ?? 7,
      action_type: card.querySelector(".r-action").value,
      target_scene: card.querySelector(".r-scene").value,
      target_brightness: Number(card.querySelector(".r-bright").value || 100),
      banner_text: card.querySelector(".r-banner").value.trim(),
    };
  });
}

document.getElementById("btn-add-rule").addEventListener("click", () => {
  appState.state.rules.push({
    id: `rule-${Math.random().toString(36).slice(2, 8)}`,
    name: "New Thermal Rule",
    enabled: true,
    metric: "gpu_temp",
    operator: ">=",
    threshold: 78,
    action_type: "switch_scene",
    target_scene: appState.state.scenes[0]?.id || "studio-reference",
    target_brightness: 100,
    banner_text: "",
  });
  renderRulesTab();
});

document.getElementById("btn-save-rules").addEventListener("click", async () => {
  const rules = collectRulesFromDOM();
  await api("/api/rules", { method: "POST", body: JSON.stringify(rules) });
  toast("Automation rules saved");
});

// --- Output Mode Workspace ---
const OUTPUT_MODES = [
  { id: "canvas", title: "Telemetry Canvas", iconName: "canvas", desc: "Widgets, live shaders, clocks, weather, and thermal triggers." },
  { id: "media", title: "Photo & Video", iconName: "photo", desc: "Fullscreen photo, GIF, video loop, or slideshow (browser or mpv)." },
  { id: "app", title: "Application", iconName: "app", desc: "Send an open HDMI0 window fullscreen or launch a new app without cursor." },
  { id: "desktop", title: "Extended Desktop", iconName: "desktopExtend", desc: "Release HDMI1 as a normal second desktop monitor." },
  { id: "mirror", title: "Mirror HDMI0", iconName: "mirror", desc: "1:1 copy of HDMI0 (zero-overhead overlap or wl-mirror)." },
];

function escHtml(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

function markOutputDirty(dirty = true) {
  const actuallyDirty =
    dirty &&
    Boolean(appState.outputDraft) &&
    JSON.stringify(appState.outputDraft) !== JSON.stringify(appState.state?.output);
  appState.outputDirty = actuallyDirty;
  const note = document.getElementById("output-dirty-note");
  if (note) note.hidden = !actuallyDirty;
}

async function applyOutputPatch(patch, successMsg = null) {
  try {
    const res = await api("/api/output", { method: "POST", body: JSON.stringify(patch) });
    appState.outputStatus = res.status;
    markOutputDirty(false);
    toast(successMsg || `Applied: ${res.status?.summary || res.status?.mode_label}`);
  } catch (err) {
    toast(`Output error: ${err.message}`);
  }
}

document.getElementById("btn-apply-output")?.addEventListener("click", async () => {
  if (!appState.outputDraft) return;
  await applyOutputPatch(appState.outputDraft);
});

function renderOutputTab() {
  if (!appState.state?.output) return;
  if (!appState.outputDraft) appState.outputDraft = structuredClone(appState.state.output);

  const liveMode = appState.state.output.mode;
  const draft = appState.outputDraft;
  const listEl = document.getElementById("output-mode-list");

  listEl.innerHTML = OUTPUT_MODES.map(
    (m) => `
    <button class="mode-option ${draft.mode === m.id ? "selected" : ""}" data-omode="${m.id}" role="radio" aria-checked="${draft.mode === m.id}">
      <span class="mode-option-ico">${icon(m.iconName, 16)}</span>
      <span class="mode-option-body">
        <span class="mode-option-top">
          <span class="mode-option-title">${m.title}</span>
          ${liveMode === m.id ? `<span class="mode-live-dot" title="Active on HDMI1"></span>` : ""}
        </span>
        <div class="mode-option-desc">${m.desc}</div>
      </span>
    </button>`
  ).join("");

  listEl.querySelectorAll("[data-omode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      draft.mode = btn.dataset.omode;
      markOutputDirty(true);
      if (draft.mode === "app" && (draft.app?.kind || "existing") === "existing") {
        fetchOpenWindows(false);
      }
      renderOutputTab();
    });
  });

  renderOutputConfig(draft);
  renderOutputMonitor();
}

function renderOutputConfig(draft) {
  const el = document.getElementById("output-config");
  const mode = draft.mode || "canvas";
  const library = appState.state?.media_library || [];
  const scenes = appState.state?.scenes || [];

  const cursorBlock =
    mode === "canvas" || mode === "media" || mode === "app"
      ? `
      <hr class="config-divider" />
      <label class="toggle-control">
        <input type="checkbox" id="out-hide-cursor" ${draft.hide_cursor !== false ? "checked" : ""} />
        <span>Hide mouse cursor on HDMI1 (compositor HideCursor on Wayland / unclutter on X11)</span>
      </label>`
      : "";

  if (mode === "canvas") {
    const activeSceneId = appState.state?.active_scene_id;
    el.innerHTML = `
      <h3>Telemetry Canvas</h3>
      <p class="muted">Renders PiStage's GPU-accelerated shaders, telemetry widgets, clocks, media card, and conditional thermal rules on HDMI1.</p>
      <div class="field">
        <label for="out-canvas-scene">Active Scene</label>
        <select id="out-canvas-scene">
          ${scenes.map((s) => `<option value="${s.id}" ${s.id === activeSceneId ? "selected" : ""}>${escHtml(s.name)}</option>`).join("")}
        </select>
      </div>
      <div class="inline-actions">
        <button class="btn-secondary" id="out-open-canvas">Open Canvas Studio to Edit Layout</button>
      </div>
      ${cursorBlock}
    `;
    el.querySelector("#out-canvas-scene").addEventListener("change", (e) => activateScene(e.target.value));
    el.querySelector("#out-open-canvas").addEventListener("click", () => switchTab("canvas"));
  } else if (mode === "media") {
    const mc = draft.media || (draft.media = { items: [] });
    const picked = mc.items || [];
    el.innerHTML = `
      <div class="block-header" style="margin-bottom:0">
        <div>
          <h3>Photo &amp; Video Player</h3>
          <p class="muted">Select one file to loop continuously, or pick multiple photos and videos for an automatic slideshow.</p>
        </div>
        <button class="btn-secondary" id="out-goto-upload">${icon("upload", 14)}<span>Upload Media</span></button>
      </div>

      ${
        library.length
          ? `<div class="media-pick-grid" id="out-media-picks">
              ${library
                .map((m) => {
                  const idx = picked.indexOf(m.id);
                  const thumb =
                    m.kind === "video"
                      ? `<video class="media-pick-thumb" src="${m.url}" muted playsinline></video>`
                      : m.kind === "video-native"
                      ? `<div class="media-pick-thumb" style="display:flex;align-items:center;justify-content:center;color:var(--ink-3);font-family:var(--font-mono);font-size:11px">MPV VIDEO</div>`
                      : `<img class="media-pick-thumb" src="${m.url}" alt=""/>`;
                  return `
                  <div class="media-pick-item ${idx >= 0 ? "picked" : ""}" data-mid="${m.id}" title="${escHtml(m.name)}">
                    ${thumb}
                    ${idx >= 0 ? `<span class="media-pick-badge">${idx + 1}</span>` : ""}
                    <div class="media-pick-name">${escHtml(m.name)}</div>
                  </div>`;
                })
                .join("")}
            </div>`
          : `<div class="muted">No files in your Media Library yet. Click <strong>Upload Media</strong> to add photos, GIFs, MP4, WebM, MKV, or MOV files.</div>`
      }

      <div class="form-grid">
        <div class="field">
          <label for="out-m-engine">Playback Engine</label>
          <select id="out-m-engine">
            <option value="browser" ${mc.engine !== "mpv" ? "selected" : ""}>Browser Player (PNG/GIF/MP4)</option>
            <option value="mpv" ${mc.engine === "mpv" ? "selected" : ""}>mpv Hardware (MKV/MOV/HEVC)</option>
          </select>
        </div>
        <div class="field">
          <label for="out-m-fit">Scale / Fit</label>
          <select id="out-m-fit">
            <option value="contain" ${mc.fit === "contain" ? "selected" : ""}>Contain (No Crop)</option>
            <option value="cover" ${mc.fit === "cover" ? "selected" : ""}>Cover (Fill Screen)</option>
            <option value="fill" ${mc.fit === "fill" ? "selected" : ""}>Stretch to Fill</option>
          </select>
        </div>
        <div class="field">
          <label for="out-m-dur">Photo Duration (sec)</label>
          <input type="number" id="out-m-dur" min="2" max="3600" value="${mc.image_duration ?? 10}" />
        </div>
        <div class="field">
          <label for="out-m-trans">Slideshow Transition</label>
          <select id="out-m-trans">
            <option value="fade" ${mc.transition === "fade" ? "selected" : ""}>Crossfade</option>
            <option value="slide" ${mc.transition === "slide" ? "selected" : ""}>Slide</option>
            <option value="cut" ${mc.transition === "cut" ? "selected" : ""}>Hard Cut</option>
          </select>
        </div>
      </div>

      <div class="inline-actions">
        <label class="toggle-control"><input type="checkbox" id="out-m-mute" ${mc.mute !== false ? "checked" : ""}/><span>Mute Video Audio</span></label>
        <label class="toggle-control"><input type="checkbox" id="out-m-shuffle" ${mc.shuffle ? "checked" : ""}/><span>Shuffle Order</span></label>
        <label class="toggle-control"><input type="checkbox" id="out-m-kb" ${mc.ken_burns ? "checked" : ""}/><span>Slow Ken Burns Pan</span></label>
      </div>
      ${cursorBlock}
    `;

    el.querySelector("#out-goto-upload").addEventListener("click", () => switchTab("media"));
    el.querySelectorAll("[data-mid]").forEach((card) => {
      card.addEventListener("click", () => {
        const id = card.dataset.mid;
        const pos = mc.items.indexOf(id);
        if (pos >= 0) mc.items.splice(pos, 1);
        else mc.items.push(id);
        markOutputDirty(true);
        renderOutputConfig(draft);
      });
    });
    el.querySelector("#out-m-engine").addEventListener("change", (e) => { mc.engine = e.target.value; markOutputDirty(true); });
    el.querySelector("#out-m-fit").addEventListener("change", (e) => { mc.fit = e.target.value; markOutputDirty(true); });
    el.querySelector("#out-m-dur").addEventListener("change", (e) => { mc.image_duration = Number(e.target.value || 10); markOutputDirty(true); });
    el.querySelector("#out-m-trans").addEventListener("change", (e) => { mc.transition = e.target.value; markOutputDirty(true); });
    el.querySelector("#out-m-mute").addEventListener("change", (e) => { mc.mute = e.target.checked; markOutputDirty(true); });
    el.querySelector("#out-m-shuffle").addEventListener("change", (e) => { mc.shuffle = e.target.checked; markOutputDirty(true); });
    el.querySelector("#out-m-kb").addEventListener("change", (e) => { mc.ken_burns = e.target.checked; markOutputDirty(true); });
  } else if (mode === "app") {
    const ac = draft.app || (draft.app = { kind: "existing" });
    const kind = ac.kind || "existing";
    const presets = appState.appPresets || [];
    const filteredPresets = presets.filter((p) => p.kind === kind);

    let bodyHtml = "";
    if (kind === "existing") {
      const wins = appState.openWindows || [];
      const winListHtml = wins.length
        ? `<div class="window-list" id="out-window-list">
            ${wins
              .map((win) => {
                const isSel =
                  (ac.window_id && ac.window_id === win.id) ||
                  (ac.window_title && ac.window_title === win.title && ac.window_app_id === win.app_id);
                return `
                <button type="button" class="window-row ${isSel ? "selected" : ""}" data-wid="${escHtml(win.id)}" data-wapp="${escHtml(win.app_id)}" data-wtitle="${escHtml(win.title)}">
                  <span class="window-row-main">
                    <span class="window-app-tag">${escHtml(win.app_id)}</span>
                    <span class="window-title-text">${escHtml(win.title)}</span>
                  </span>
                  ${isSel ? `<span class="window-check">${icon("check", 15)}</span>` : ""}
                </button>`;
              })
              .join("")}
          </div>`
        : `<div class="muted" style="padding:10px 0">${escHtml(appState.windowsWarning || "No open windows detected on HDMI0 yet. Open an app on the main desktop and click Refresh.")}</div>`;

      bodyHtml = `
        <div class="window-list-bar">
          <span class="fx-tag">${escHtml(appState.windowsBackend || "Main desktop windows (HDMI0)")} · ${wins.length} open</span>
          <div class="inline-actions">
            <button type="button" class="btn-secondary" id="btn-refresh-windows" style="padding:5px 10px; font-size:12px">
              ${icon("refresh", 13)}<span>Refresh Windows</span>
            </button>
            <button type="button" class="btn-secondary" id="btn-return-window" style="padding:5px 10px; font-size:12px">
              ${icon("arrowLeft", 13)}<span>Return to HDMI0</span>
            </button>
          </div>
        </div>
        ${winListHtml}
        <label class="toggle-control">
          <input type="checkbox" id="out-a-fs" ${ac.force_fullscreen !== false ? "checked" : ""}/>
          <span>Make window fullscreen on HDMI1</span>
        </label>
      `;
    } else if (kind === "web") {
      const matchedWeb =
        filteredPresets.find((p) => p.id === ac.preset) ||
        filteredPresets.find((p) => p.url && p.url === (ac.url || "").trim()) ||
        filteredPresets.find((p) => p.id === "custom-web");
      const selWebId = matchedWeb ? matchedWeb.id : "";
      ac.preset = selWebId;
      bodyHtml = `
        <div class="field">
          <label for="out-a-preset">Web Preset</label>
          <select id="out-a-preset">
            <option value="" ${!selWebId ? "selected" : ""}>-- Choose a web preset --</option>
            ${filteredPresets.map((p) => `<option value="${p.id}" ${selWebId === p.id ? "selected" : ""}>${escHtml(p.name)}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label for="out-a-url">Web Address (URL)</label>
          <input type="text" id="out-a-url" value="${escHtml(ac.url || "")}" placeholder="https://..." />
        </div>
        <label class="toggle-control">
          <input type="checkbox" id="out-a-restart" ${ac.restart_on_exit !== false ? "checked" : ""} />
          <span>Automatically restart if the browser exits</span>
        </label>
      `;
    } else {
      const curCmd = (ac.command || "").trim();
      const matchedNative =
        filteredPresets.find((p) => p.command && p.command === curCmd) ||
        (curCmd ? filteredPresets.find((p) => p.id === "custom-native") : null);
      const selNativeId = matchedNative ? matchedNative.id : "";
      ac.preset = selNativeId;
      bodyHtml = `
        <div class="field">
          <label for="out-a-preset">Program Preset</label>
          <select id="out-a-preset">
            <option value="" ${!selNativeId ? "selected" : ""}>-- Choose a program preset --</option>
            ${filteredPresets.map((p) => `<option value="${p.id}" ${selNativeId === p.id ? "selected" : ""}>${escHtml(p.name)}</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label for="out-a-cmd">Command to Launch</label>
          <input type="text" id="out-a-cmd" value="${escHtml(ac.command || "")}" placeholder="e.g. vlc --fullscreen /path/to/video.mp4" />
        </div>
        <div class="form-grid">
          <div class="field">
            <label for="out-a-ident">Window App-ID / Class (for labwc pinning)</label>
            <input type="text" id="out-a-ident" value="${escHtml(ac.identifier || "")}" placeholder="e.g. vlc, kodi, obs" />
          </div>
          <div class="field" style="justify-content:flex-end">
            <label class="toggle-control"><input type="checkbox" id="out-a-fs" ${ac.force_fullscreen !== false ? "checked" : ""}/><span>Force Fullscreen</span></label>
          </div>
        </div>
        <label class="toggle-control">
          <input type="checkbox" id="out-a-restart" ${ac.restart_on_exit !== false ? "checked" : ""} />
          <span>Automatically restart if the program exits</span>
        </label>
      `;
    }

    el.innerHTML = `
      <h3>Application on HDMI1</h3>
      <p class="muted">Pick an already-open application from your main desktop (HDMI0) to cast fullscreen, or launch a brand new web page / program dedicated to HDMI1.</p>

      <div class="segmented" id="out-a-kind-seg" role="tablist" aria-label="Application source">
        <button type="button" class="${kind === "existing" ? "active" : ""}" data-akind="existing" role="tab">Open Window (HDMI0)</button>
        <button type="button" class="${kind === "web" ? "active" : ""}" data-akind="web" role="tab">New Web Page</button>
        <button type="button" class="${kind === "native" ? "active" : ""}" data-akind="native" role="tab">New Program</button>
      </div>

      ${bodyHtml}
      ${cursorBlock}
    `;

    el.querySelectorAll("#out-a-kind-seg button").forEach((btn) => {
      btn.addEventListener("click", () => {
        ac.kind = btn.dataset.akind;
        markOutputDirty(true);
        if (ac.kind === "existing") fetchOpenWindows(true);
        else renderOutputConfig(draft);
      });
    });

    el.querySelector("#btn-refresh-windows")?.addEventListener("click", () => fetchOpenWindows(true));
    el.querySelector("#btn-return-window")?.addEventListener("click", async () => {
      try {
        const res = await api("/api/windows/return", { method: "POST" });
        toast(res.message || "Window returned to HDMI0");
      } catch (err) {
        toast(`Return failed: ${err.message}`);
      }
    });

    el.querySelectorAll("#out-window-list .window-row").forEach((row) => {
      row.addEventListener("click", () => {
        ac.window_id = row.dataset.wid;
        ac.window_app_id = row.dataset.wapp;
        ac.window_title = row.dataset.wtitle;
        markOutputDirty(true);
        renderOutputConfig(draft);
      });
    });

    el.querySelector("#out-a-preset")?.addEventListener("change", (e) => {
      const p = presets.find((x) => x.id === e.target.value);
      if (!p) return;
      ac.preset = p.id;
      ac.kind = p.kind;
      if (p.url !== undefined) ac.url = p.url;
      if (p.command !== undefined) ac.command = p.command;
      if (p.identifier !== undefined) ac.identifier = p.identifier;
      if (p.force_fullscreen !== undefined) ac.force_fullscreen = p.force_fullscreen;
      markOutputDirty(true);
      renderOutputConfig(draft);
    });
    el.querySelector("#out-a-url")?.addEventListener("input", (e) => {
      ac.url = e.target.value;
      ac.preset = "custom-web";
      const sel = el.querySelector("#out-a-preset");
      if (sel) sel.value = "custom-web";
      markOutputDirty(true);
    });
    el.querySelector("#out-a-cmd")?.addEventListener("input", (e) => {
      ac.command = e.target.value;
      ac.preset = "custom-native";
      const sel = el.querySelector("#out-a-preset");
      if (sel) sel.value = "custom-native";
      markOutputDirty(true);
    });
    el.querySelector("#out-a-ident")?.addEventListener("input", (e) => { ac.identifier = e.target.value; markOutputDirty(true); });
    el.querySelector("#out-a-fs")?.addEventListener("change", (e) => { ac.force_fullscreen = e.target.checked; markOutputDirty(true); });
    el.querySelector("#out-a-restart")?.addEventListener("change", (e) => { ac.restart_on_exit = e.target.checked; markOutputDirty(true); });
  } else if (mode === "desktop") {
    const dc = draft.desktop || (draft.desktop = { position: "right-of", scale: 1.0 });
    el.innerHTML = `
      <h3>Extended Desktop</h3>
      <p class="muted">PiStage stops any kiosk window, clears PiStage window rules, and releases HDMI1 as a normal second monitor so you can drag windows and work freely. You can also press <code>Ctrl+Alt+Shift+BackSpace</code> on the Pi keyboard anytime to return to the normal desktop.</p>
      <div class="form-grid">
        <div class="field">
          <label for="out-d-pos">Position Relative to HDMI0</label>
          <select id="out-d-pos">
            <option value="right-of" ${dc.position === "right-of" ? "selected" : ""}>Right of HDMI0</option>
            <option value="left-of" ${dc.position === "left-of" ? "selected" : ""}>Left of HDMI0</option>
            <option value="above" ${dc.position === "above" ? "selected" : ""}>Above HDMI0</option>
            <option value="below" ${dc.position === "below" ? "selected" : ""}>Below HDMI0</option>
          </select>
        </div>
        <div class="field">
          <label for="out-d-scale">UI Display Scale</label>
          <select id="out-d-scale">
            ${[1, 1.25, 1.5, 1.75, 2].map((s) => `<option value="${s}" ${Number(dc.scale || 1) === s ? "selected" : ""}>${s}×</option>`).join("")}
          </select>
        </div>
      </div>
    `;
    el.querySelector("#out-d-pos").addEventListener("change", (e) => { dc.position = e.target.value; markOutputDirty(true); });
    el.querySelector("#out-d-scale").addEventListener("change", (e) => { dc.scale = Number(e.target.value); markOutputDirty(true); });
  } else if (mode === "mirror") {
    const mc = draft.mirror || (draft.mirror = { source: "HDMI-A-1", method: "auto", scaling: "fit", show_cursor: true });
    const sources = appState.hdmiOutputs.filter((o) => o.name !== (appState.state?.display?.output || "HDMI-A-2"));
    const sourceOpts = sources.length ? sources.map((o) => o.name) : ["HDMI-A-1"];
    el.innerHTML = `
      <h3>Mirror HDMI0 → HDMI1</h3>
      <p class="muted">Duplicates everything on HDMI0 onto HDMI1. Uses zero-overhead compositor overlap when both monitors share a resolution, or GPU-scaled <code>wl-mirror</code> when resolutions differ.</p>
      <div class="form-grid">
        <div class="field">
          <label for="out-mir-src">Source Output</label>
          <select id="out-mir-src">
            ${sourceOpts.map((n) => `<option value="${n}" ${mc.source === n ? "selected" : ""}>${portLabel(n)} (KMS ${n})</option>`).join("")}
          </select>
        </div>
        <div class="field">
          <label for="out-mir-method">Wayland Method</label>
          <select id="out-mir-method">
            <option value="auto" ${mc.method === "auto" ? "selected" : ""}>Auto (Overlap or wl-mirror)</option>
            <option value="overlap" ${mc.method === "overlap" ? "selected" : ""}>Overlap Outputs (0% CPU)</option>
            <option value="wl-mirror" ${mc.method === "wl-mirror" ? "selected" : ""}>wl-mirror (Hardware scaled)</option>
          </select>
        </div>
        <div class="field">
          <label for="out-mir-scale">Scaling (wl-mirror / X11)</label>
          <select id="out-mir-scale">
            <option value="fit" ${mc.scaling === "fit" ? "selected" : ""}>Fit (Preserve Aspect)</option>
            <option value="cover" ${mc.scaling === "cover" ? "selected" : ""}>Cover (Fill Screen)</option>
            <option value="exact" ${mc.scaling === "exact" ? "selected" : ""}>Exact (1:1 Pixels)</option>
          </select>
        </div>
      </div>
      <label class="toggle-control">
        <input type="checkbox" id="out-mir-cursor" ${mc.show_cursor !== false ? "checked" : ""} />
        <span>Show mouse cursor on mirrored screen</span>
      </label>
    `;
    el.querySelector("#out-mir-src").addEventListener("change", (e) => { mc.source = e.target.value; markOutputDirty(true); });
    el.querySelector("#out-mir-method").addEventListener("change", (e) => { mc.method = e.target.value; markOutputDirty(true); });
    el.querySelector("#out-mir-scale").addEventListener("change", (e) => { mc.scaling = e.target.value; markOutputDirty(true); });
    el.querySelector("#out-mir-cursor").addEventListener("change", (e) => { mc.show_cursor = e.target.checked; markOutputDirty(true); });
  }

  el.querySelector("#out-hide-cursor")?.addEventListener("change", (e) => {
    draft.hide_cursor = e.target.checked;
    markOutputDirty(true);
  });
}

function stopSnapshotPolling() {
  if (appState.snapshotTimer) {
    clearInterval(appState.snapshotTimer);
    appState.snapshotTimer = null;
  }
}

function renderOutputMonitor() {
  const st = appState.outputStatus;
  if (!st) return;

  const display = appState.state?.display || {};
  const w = Number(display.width || 1920);
  const h = Number(display.height || 1080);
  const rot = Number(display.rotation || 0);
  const effW = rot === 90 || rot === 270 ? h : w;
  const effH = rot === 90 || rot === 270 ? w : h;

  const screenEl = document.getElementById("monitor-screen");
  screenEl.style.aspectRatio = `${effW} / ${effH}`;
  document.getElementById("monitor-status").textContent = st.simulated ? `sim · ${st.state}` : st.state;

  if (appState.activeTab === "output") {
    if (st.preview === "snapshot") {
      if (appState.previewKind !== "snapshot") {
        appState.previewKind = "snapshot";
        screenEl.innerHTML = `<img id="monitor-snap-img" src="/api/output/snapshot?t=${Date.now()}" alt="Live output capture" />`;
        stopSnapshotPolling();
        appState.snapshotTimer = setInterval(() => {
          const img = document.getElementById("monitor-snap-img");
          if (img) img.src = `/api/output/snapshot?t=${Date.now()}`;
        }, 2500);
      }
    } else {
      stopSnapshotPolling();
      if (appState.previewKind !== "iframe") {
        appState.previewKind = "iframe";
        screenEl.innerHTML = `<iframe src="/display?preview=1" title="Live HDMI1 Preview"></iframe>`;
      }
    }
  }

  const procEl = document.getElementById("monitor-process");
  const errs = (st.errors || []).map((e) => `<div class="monitor-err">${escHtml(e)}</div>`).join("");
  const meta = st.pid ? `PID ${st.pid} · up ${st.uptime_sec}s` : st.simulated ? "Dev host simulation" : st.session;
  const fallbackOut =
    (st.errors || []).some((e) => e.includes("is not connected")) && appState.hdmiOutputs.length
      ? appState.hdmiOutputs[0]
      : null;
  const quickSwitchBtn = fallbackOut
    ? `<button type="button" class="btn-secondary" id="btn-quick-switch-port" style="margin-top:4px; align-self:flex-start; font-size:12px; padding:5px 10px">Switch target to ${escHtml(fallbackOut.port || portLabel(fallbackOut.name))} (${escHtml(fallbackOut.name)})</button>`
    : "";
  procEl.innerHTML = `
    <div><strong>${escHtml(st.mode_label)}</strong> — ${escHtml(st.summary || "")}</div>
    <div class="fx-tag">${escHtml(meta)}</div>
    ${errs}
    ${quickSwitchBtn}
  `;
  procEl.querySelector("#btn-quick-switch-port")?.addEventListener("click", () => {
    switchPhysicalPort(fallbackOut.name);
  });

  const cmdEl = document.getElementById("monitor-commands");
  cmdEl.textContent = (st.commands && st.commands.length ? st.commands : ["# No hardware commands required"]).join("\n");
}

// --- Global Display Mode Picker & HDMI-2 Display Settings ---
async function switchPhysicalPort(connectorName) {
  appState.displayDirty = false;
  const match = appState.hdmiOutputs.find((o) => o.name === connectorName);
  const patch = { output: connectorName };
  if (match && match.width && match.height) {
    patch.width = match.width;
    patch.height = match.height;
    patch.refresh = match.refresh || 60;
  }
  await patchDisplay(patch, true);
  await fetchHdmiOutputs();
  await fetchModeCatalog(connectorName);
}

async function fetchModeCatalog(outputOverride = null) {
  try {
    const q = outputOverride ? `?output=${encodeURIComponent(outputOverride)}` : "";
    const data = await api(`/api/modes/catalog${q}`);
    appState.modeCatalog = data;
    const dl = document.getElementById("refresh-options");
    if (dl && data.refresh_rates) {
      dl.innerHTML = data.refresh_rates.map((r) => `<option value="${r}"></option>`).join("");
    }
    const monLine = document.getElementById("mode-monitor-line");
    if (monLine) {
      const pLbl = data.target_port || portLabel(data.target);
      monLine.textContent = data.monitor
        ? `${pLbl} (KMS ${data.target}) · ${data.monitor} (${data.entries.length} modes available)`
        : `${pLbl} (KMS ${data.target}) · ${data.entries.length} global panel & standard modes`;
    }
    renderModeTable();
    analyzeCurrentMode();
  } catch (err) {
    console.error("mode catalog error:", err);
  }
}

function renderModeTable() {
  const tbody = document.getElementById("mode-table-body");
  if (!tbody || !appState.modeCatalog) return;

  const curW = Number(document.getElementById("cfg-width")?.value || 1920);
  const curH = Number(document.getElementById("cfg-height")?.value || 1080);
  const curHz = Number(document.getElementById("cfg-refresh")?.value || 60);
  const curRot = Number(document.getElementById("cfg-rotation")?.value || 0);
  const q = (appState.modeSearch || "").trim().toLowerCase();

  const rows = appState.modeCatalog.entries.filter((e) => {
    if (appState.modeFilter !== "all" && e.group !== appState.modeFilter) return false;
    if (!q) return true;
    const hay = `${e.name} ${e.width}x${e.height} ${e.aspect} ${e.source} ${e.tags || ""} ${(e.rates || []).join(" ")}`.toLowerCase();
    return hay.includes(q);
  });

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="muted" style="padding:16px">No catalog modes match "${escHtml(q)}". Enter any custom width, height, and refresh below.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows
    .map((e) => {
      const active = e.width === curW && e.height === curH && (e.rotation || 0) === curRot;
      const ratesHtml = (e.rates || [60])
        .map((r) => {
          const rAct = active && Math.abs(r - curHz) < 0.2;
          return `<button type="button" class="rate-chip ${rAct ? "active" : ""}" data-mw="${e.width}" data-mh="${e.height}" data-mr="${r}" data-mrot="${e.rotation || 0}">${r}</button>`;
        })
        .join("");
      return `
        <tr class="${active ? "is-active" : ""}" data-mw="${e.width}" data-mh="${e.height}" data-mr="${(e.rates || [60])[0]}" data-mrot="${e.rotation || 0}">
          <td><strong>${escHtml(e.name)}</strong>${e.rotation ? ` <span class="fx-tag">${e.rotation}°</span>` : ""}</td>
          <td class="mono-col">${e.width} × ${e.height}</td>
          <td class="mono-col">${escHtml(e.aspect)}</td>
          <td><div class="rate-chips">${ratesHtml}</div></td>
          <td><span class="fx-tag">${escHtml(e.source)}</span></td>
        </tr>`;
    })
    .join("");

  const selectMode = async (w, h, r, rot, applyImmediately = false) => {
    document.getElementById("cfg-width").value = w;
    document.getElementById("cfg-height").value = h;
    document.getElementById("cfg-refresh").value = r;
    document.getElementById("cfg-rotation").value = String(rot || 0);
    appState.displayDirty = !applyImmediately;
    renderModeTable();
    analyzeCurrentMode();
    if (applyImmediately) {
      await saveDisplaySettings();
    }
  };

  tbody.querySelectorAll("tr[data-mw]").forEach((tr) => {
    tr.addEventListener("click", (ev) => {
      if (ev.target.closest(".rate-chip")) return;
      selectMode(Number(tr.dataset.mw), Number(tr.dataset.mh), Number(tr.dataset.mr), Number(tr.dataset.mrot), false);
    });
  });
  tbody.querySelectorAll(".rate-chip").forEach((btn) => {
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      selectMode(Number(btn.dataset.mw), Number(btn.dataset.mh), Number(btn.dataset.mr), Number(btn.dataset.mrot), true);
    });
  });
}

let analyzeTimer = null;
function scheduleAnalyze() {
  clearTimeout(analyzeTimer);
  analyzeTimer = setTimeout(() => {
    renderModeTable();
    analyzeCurrentMode();
  }, 150);
}

async function analyzeCurrentMode() {
  const el = document.getElementById("timing-readout");
  if (!el) return;
  const output = document.getElementById("cfg-output")?.value || "HDMI-A-2";
  const width = Number(document.getElementById("cfg-width")?.value || 1920);
  const height = Number(document.getElementById("cfg-height")?.value || 1080);
  const refresh = Number(document.getElementById("cfg-refresh")?.value || 60);
  const rotation = Number(document.getElementById("cfg-rotation")?.value || 0);
  const force_enable = Boolean(document.getElementById("cfg-force-enable")?.checked);

  const curOut = document.getElementById("mode-current-readout");
  if (curOut) curOut.textContent = `${width} × ${height} @ ${refresh} Hz · ${rotation}°`;

  try {
    const info = await api("/api/modes/analyze", {
      method: "POST",
      body: JSON.stringify({ output, width, height, refresh, rotation, force_enable }),
    });
    const warns = (info.warnings || []).map((w) => `<div class="timing-warn">${escHtml(w)}</div>`).join("");
    el.innerHTML = `
      <div class="timing-grid">
        <span>Effective: <strong>${info.effective_width} × ${info.effective_height}</strong> (${escHtml(info.aspect)})</span>
        <span>Pixel Clock: <strong>${info.timing.pixel_clock_mhz} MHz</strong></span>
        <span>H-Freq: <strong>${info.timing.h_freq_khz} kHz</strong></span>
        <span>Actual Refresh: <strong>${info.timing.actual_refresh} Hz</strong></span>
        <span>CVT-RB Modeline: <strong>${escHtml(info.timing.name)}</strong></span>
      </div>
      ${warns}
      <div class="timing-boot-row">
        <code class="mono-meta" style="color:var(--ink-1)">${escHtml(info.kernel_arg)}</code>
        <div class="inline-actions">
          <button type="button" class="btn-primary" id="btn-apply-mode-now">Apply Mode Now</button>
          <button type="button" class="btn-secondary" id="btn-persist-boot">Save Mode for Boot (cmdline.txt)</button>
        </div>
      </div>
    `;
    el.querySelector("#btn-apply-mode-now").addEventListener("click", () => saveDisplaySettings());
    el.querySelector("#btn-persist-boot").addEventListener("click", async () => {
      await saveDisplaySettings(false);
      const res = await api("/api/hdmi/persist-boot", { method: "POST" });
      toast(res.message || "Boot mode saved");
    });
  } catch (err) {
    el.innerHTML = `<div class="timing-warn">${escHtml(err.message)}</div>`;
  }
}

document.querySelectorAll("#mode-filter button").forEach((btn) => {
  btn.addEventListener("click", () => {
    appState.modeFilter = btn.dataset.filter;
    document.querySelectorAll("#mode-filter button").forEach((b) => b.classList.toggle("active", b === btn));
    renderModeTable();
  });
});

document.getElementById("mode-search")?.addEventListener("input", (e) => {
  appState.modeSearch = e.target.value;
  renderModeTable();
});

["cfg-width", "cfg-height", "cfg-refresh", "cfg-rotation", "cfg-force-enable"].forEach((id) => {
  document.getElementById(id)?.addEventListener("input", () => { appState.displayDirty = true; scheduleAnalyze(); });
  document.getElementById(id)?.addEventListener("change", () => { appState.displayDirty = true; scheduleAnalyze(); });
});

document.getElementById("cfg-output")?.addEventListener("change", (e) => {
  switchPhysicalPort(e.target.value);
});

function renderDisplayForm(force = false) {
  if (appState.displayDirty && !force) return;
  const d = appState.state.display;
  document.getElementById("cfg-output").value = d.output || "HDMI-A-2";
  document.getElementById("cfg-width").value = d.width || 1920;
  document.getElementById("cfg-height").value = d.height || 1080;
  document.getElementById("cfg-refresh").value = d.refresh ?? 60;
  document.getElementById("cfg-rotation").value = String(d.rotation ?? 0);
  document.getElementById("cfg-fps").value = String(d.fps_cap ?? 60);
  document.getElementById("cfg-force-enable").checked = Boolean(d.force_enable);
  document.getElementById("cfg-telemetry-source").value = d.telemetry_source || "auto";
  document.getElementById("cfg-weather-city").value = d.weather_city || "Istanbul";
  document.getElementById("cfg-temp-unit").value = d.temperature_unit || "C";
  document.getElementById("cfg-clock-24h").value = String(d.clock_24h !== false);
  if (appState.activeTab === "display") {
    renderModeTable();
    analyzeCurrentMode();
  }
}

async function saveDisplaySettings(notify = true) {
  appState.displayDirty = false;
  await patchDisplay(
    {
      output: document.getElementById("cfg-output").value,
      width: Number(document.getElementById("cfg-width").value || 1920),
      height: Number(document.getElementById("cfg-height").value || 1080),
      refresh: Number(document.getElementById("cfg-refresh").value || 60),
      rotation: Number(document.getElementById("cfg-rotation").value || 0),
      fps_cap: Number(document.getElementById("cfg-fps").value || 60),
      force_enable: document.getElementById("cfg-force-enable").checked,
      telemetry_source: document.getElementById("cfg-telemetry-source").value,
      weather_city: document.getElementById("cfg-weather-city").value.trim() || "Istanbul",
      temperature_unit: document.getElementById("cfg-temp-unit").value,
      clock_24h: document.getElementById("cfg-clock-24h").value === "true",
    },
    notify
  );
  await fetchHdmiOutputs();
}

document.getElementById("btn-save-display").addEventListener("click", () => saveDisplaySettings(true));

async function fetchHdmiOutputs() {
  const el = document.getElementById("hdmi-outputs-list");
  try {
    const data = await api("/api/hdmi/outputs");
    appState.hdmiOutputs = data.outputs || [];
    el.innerHTML = data.outputs
      .map(
        (o) => `
        <button type="button" class="output-card ${o.name === appState.state?.display?.output ? "target" : ""}" data-select-port="${escHtml(o.name)}" style="text-align:left; cursor:pointer">
          <div class="output-head">
            <strong>${escHtml(o.port || portLabel(o.name))} <span class="fx-tag" style="font-weight:500">(${escHtml(o.name)})</span></strong>
            <span class="fx-tag">${escHtml(o.role || "HDMI")}</span>
          </div>
          <div class="mono-meta">${o.width} × ${o.height} @ ${o.refresh} Hz</div>
          <div class="fx-tag">${escHtml(o.description || "")} · Offset +${o.x}, +${o.y} · ${escHtml(data.backend)}</div>
        </button>
      `
      )
      .join("");
    el.querySelectorAll("[data-select-port]").forEach((card) => {
      card.addEventListener("click", () => switchPhysicalPort(card.dataset.selectPort));
    });
    if (appState.activeTab === "output") renderOutputMonitor();
  } catch (err) {
    el.innerHTML = `<div class="muted">Could not query HDMI outputs: ${err.message}</div>`;
  }
}

document.getElementById("btn-refresh-hdmi").addEventListener("click", () => {
  fetchHdmiOutputs();
  fetchModeCatalog();
});
document.getElementById("btn-restart-kiosk").addEventListener("click", async () => {
  const res = await api("/api/hdmi/restart-kiosk", { method: "POST" });
  toast(res.message || "Output process restarted");
});

// --- Telemetry & PC Bridge Tab ---
function renderTelemetryTable() {
  const el = document.getElementById("live-telemetry-table");
  const a = appState.telemetry?.active;
  if (!a) {
    el.innerHTML = `<div class="muted">Waiting for live telemetry...</div>`;
    return;
  }
  const rows = [
    ["Active Source", a.source === "pc" ? "Remote PC Agent" : "Raspberry Pi 5 / Local"],
    ["Host / Model", a.model || a.host || "—"],
    ["CPU Load / Temp", `${a.cpu_percent}% · ${a.cpu_temp}°C`],
    ["GPU Load / Temp", `${a.gpu_percent}% · ${a.gpu_temp}°C`],
    ["RAM Usage", `${a.ram_used_gb} / ${a.ram_total_gb} GB (${a.ram_percent}%)`],
    ["Disk Usage", `${a.disk_used_gb} / ${a.disk_total_gb} GB (${a.disk_percent}%)`],
    ["Network Down / Up", `${a.net_rx_mbps} / ${a.net_tx_mbps} Mbps`],
    ["Pi 5 Fan / Volts", `${a.fan_rpm || 0} RPM · ${a.voltage || 0}V (${a.throttled || "OK"})`],
  ];
  el.innerHTML = rows
    .map(([k, v]) => `<div class="tel-cell"><span>${k}</span><strong>${v}</strong></div>`)
    .join("");
}

document.getElementById("btn-sim-media-play").addEventListener("click", async () => {
  await api("/api/media/now-playing", {
    method: "POST",
    body: JSON.stringify({
      playing: true,
      title: document.getElementById("sim-media-title").value || "Nightcall",
      artist: document.getElementById("sim-media-artist").value || "Kavinsky",
      source: "Spotify",
    }),
  });
  toast("Now Playing broadcast to HDMI1");
});

document.getElementById("btn-sim-media-stop").addEventListener("click", async () => {
  await api("/api/media/now-playing", {
    method: "POST",
    body: JSON.stringify({ playing: false, title: "No Active Media", artist: "Standby", source: "PiStage" }),
  });
  toast("Media stopped");
});

// --- Dashboard Password Protection ---
function renderAuthSection() {
  const enabled = Boolean(appState.auth?.enabled);
  const badge = document.getElementById("auth-status-badge");
  const enablePanel = document.getElementById("auth-enable-panel");
  const managePanel = document.getElementById("auth-manage-panel");
  const logoutBtn = document.getElementById("btn-auth-logout");
  const pcCmd = document.getElementById("pc-agent-cmd");

  if (badge) {
    badge.textContent = enabled ? "Password Protected" : "Open Access (LAN)";
    badge.classList.toggle("protected", enabled);
  }
  if (enablePanel) enablePanel.hidden = enabled;
  if (managePanel) managePanel.hidden = !enabled;
  if (logoutBtn) logoutBtn.hidden = !enabled;
  if (pcCmd) {
    const base = `python agents/pc_agent.py --host ${location.origin}`;
    pcCmd.textContent = enabled ? `${base} --password <YOUR_PASSWORD>` : base;
  }
}

async function signOutNow() {
  try {
    await api("/api/auth/logout", { method: "POST" });
  } catch {}
  window.location.href = "/login";
}

document.getElementById("btn-auth-logout")?.addEventListener("click", signOutNow);
document.getElementById("btn-auth-lock-now")?.addEventListener("click", signOutNow);

document.getElementById("btn-auth-enable")?.addEventListener("click", async () => {
  const pw = document.getElementById("auth-new-pw").value;
  const confirmPw = document.getElementById("auth-confirm-pw").value;
  if (pw.length < 4) return toast("Password must be at least 4 characters");
  if (pw !== confirmPw) return toast("Passwords do not match");
  try {
    const res = await api("/api/auth/password", {
      method: "POST",
      body: JSON.stringify({ action: "enable", new_password: pw }),
    });
    appState.auth = res.auth || { enabled: true };
    document.getElementById("auth-new-pw").value = "";
    document.getElementById("auth-confirm-pw").value = "";
    renderAuthSection();
    toast(res.message || "Password protection enabled");
  } catch (err) {
    toast(`Security error: ${err.message}`);
  }
});

document.getElementById("btn-auth-change")?.addEventListener("click", async () => {
  const cur = document.getElementById("auth-cur-pw").value;
  const pw = document.getElementById("auth-change-pw").value;
  const confirmPw = document.getElementById("auth-change-confirm").value;
  if (!cur) return toast("Enter your current password");
  if (pw.length < 4) return toast("New password must be at least 4 characters");
  if (pw !== confirmPw) return toast("New passwords do not match");
  try {
    const res = await api("/api/auth/password", {
      method: "POST",
      body: JSON.stringify({ action: "change", current_password: cur, new_password: pw }),
    });
    appState.auth = res.auth || { enabled: true };
    document.getElementById("auth-cur-pw").value = "";
    document.getElementById("auth-change-pw").value = "";
    document.getElementById("auth-change-confirm").value = "";
    renderAuthSection();
    toast(res.message || "Password updated");
  } catch (err) {
    toast(`Security error: ${err.message}`);
  }
});

document.getElementById("btn-auth-disable")?.addEventListener("click", async () => {
  const cur = document.getElementById("auth-cur-pw").value;
  if (!cur) return toast("Enter your current password to remove protection");
  try {
    const res = await api("/api/auth/password", {
      method: "POST",
      body: JSON.stringify({ action: "disable", current_password: cur }),
    });
    appState.auth = res.auth || { enabled: false };
    document.getElementById("auth-cur-pw").value = "";
    document.getElementById("auth-change-pw").value = "";
    document.getElementById("auth-change-confirm").value = "";
    renderAuthSection();
    toast(res.message || "Password protection disabled");
  } catch (err) {
    toast(`Security error: ${err.message}`);
  }
});

async function fetchOpenWindows(rerender = false) {
  try {
    const data = await api("/api/windows");
    appState.openWindows = data.windows || [];
    appState.windowsBackend = data.backend || "";
    appState.windowsWarning = data.warning || "";
    if (rerender && appState.outputDraft?.mode === "app") {
      renderOutputConfig(appState.outputDraft);
    }
  } catch (err) {
    appState.windowsWarning = err.message;
  }
}

// Boot
initWidgetDock();
initMediaUpload();
connectStudioWS();
fetchHdmiOutputs();
fetchModeCatalog();
fetchOpenWindows(false);
