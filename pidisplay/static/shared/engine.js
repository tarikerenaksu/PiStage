/**
 * PiDisplay Unified Scene Compositor
 * Renders identical scenes on both HDMI-A-2 (/display) and Studio WYSIWYG preview (/studio).
 */

import { EffectsRenderer } from "./effects.js";
import { renderWidgetInner } from "./widgets.js";

export class SceneCompositor {
  constructor(rootEl, options = {}) {
    this.root = rootEl;
    this.interactive = Boolean(options.interactive);
    this.onSelectWidget = options.onSelectWidget || (() => {});
    this.onWidgetGeometryChange = options.onWidgetGeometryChange || (() => {});
    this.selectedWidgetId = null;

    this.scene = null;
    this.display = { brightness: 100, power: true, fps_cap: 60, transition: "fade", clock_24h: true };
    this.telemetry = null;
    this.weather = null;
    this.automation = null;

    this._buildDOM();
    this.fx = new EffectsRenderer(this.canvas);
    this._running = true;
    this._lastFrame = performance.now();
    this._lastWidgetTick = 0;
    this._activeMediaUrl = "";

    this._resizeObserver = new ResizeObserver(() => this._syncCanvasSize());
    this._resizeObserver.observe(this.stageEl);
    this._syncCanvasSize();

    requestAnimationFrame((ts) => this._loop(ts));
  }

  _buildDOM() {
    this.root.innerHTML = `
      <div class="pd-stage">
        <canvas class="pd-fx-canvas"></canvas>
        <div class="pd-media-layer"></div>
        <div class="pd-widgets-layer"></div>
        <div class="pd-alert-overlay" hidden></div>
        <div class="pd-dimmer"></div>
        <div class="pd-power-curtain" hidden>
          <div class="pd-standby-dot"></div>
          <span>HDMI1 STANDBY</span>
        </div>
      </div>
    `;
    this.stageEl = this.root.querySelector(".pd-stage");
    this.canvas = this.root.querySelector(".pd-fx-canvas");
    this.mediaLayer = this.root.querySelector(".pd-media-layer");
    this.widgetsLayer = this.root.querySelector(".pd-widgets-layer");
    this.alertOverlay = this.root.querySelector(".pd-alert-overlay");
    this.dimmerEl = this.root.querySelector(".pd-dimmer");
    this.powerCurtain = this.root.querySelector(".pd-power-curtain");

    if (this.interactive) {
      this.stageEl.addEventListener("pointerdown", (e) => {
        if (e.target === this.stageEl || e.target === this.widgetsLayer || e.target === this.canvas) {
          this.setSelectedWidget(null);
          this.onSelectWidget(null);
        }
      });
    }
  }

  _syncCanvasSize() {
    const rect = this.stageEl.getBoundingClientRect();
    if (rect.width > 10 && rect.height > 10) {
      this.fx.resize(rect.width, rect.height);
      // Scale base typography relative to stage width so preview & 1080p match proportionally
      const scale = Math.max(0.35, Math.min(1.6, rect.width / 1280));
      this.stageEl.style.setProperty("--pd-scale", scale.toFixed(3));
    }
  }

  setSelectedWidget(widgetId) {
    this.selectedWidgetId = widgetId;
    this.widgetsLayer.querySelectorAll(".pd-widget").forEach((el) => {
      el.classList.toggle("is-selected", el.dataset.wid === widgetId);
    });
  }

  setScene(scene, animate = true) {
    if (!scene) return;
    const changed = this.scene && this.scene.id !== scene.id;
    this.scene = scene;

    if (changed && animate && this.display?.transition && this.display.transition !== "none") {
      const cls = `pd-trans-${this.display.transition}`;
      this.stageEl.classList.remove("pd-trans-fade", "pd-trans-slide", "pd-trans-zoom", "pd-trans-glitch");
      void this.stageEl.offsetWidth;
      this.stageEl.classList.add(cls);
    }

    this._syncMediaLayer();
    this._rebuildWidgets();
  }

  setDisplay(display, automation = null) {
    if (display) this.display = { ...this.display, ...display };
    if (automation !== null) this.automation = automation;

    const effBrightness =
      this.automation?.override_brightness !== null && this.automation?.override_brightness !== undefined
        ? Number(this.automation.override_brightness)
        : Number(this.display.brightness ?? 100);

    const darkness = Math.max(0, Math.min(0.92, (100 - effBrightness) / 100));
    this.dimmerEl.style.background = `rgba(0, 0, 0, ${darkness.toFixed(3)})`;

    const isOff = this.display.power === false;
    this.powerCurtain.hidden = !isOff;

    const banner = this.automation?.alert_banner;
    if (banner) {
      this.alertOverlay.hidden = false;
      this.alertOverlay.textContent = banner;
    } else {
      this.alertOverlay.hidden = true;
    }
  }

  setTelemetry(telemetry, weather) {
    if (telemetry) this.telemetry = telemetry;
    if (weather) this.weather = weather;
    this._updateWidgetsContent();
  }

  _syncMediaLayer() {
    const bg = this.scene?.background || {};
    const url = bg.type === "media" ? bg.media_url || "" : "";
    const fit = bg.media_fit || "cover";
    const opacity = bg.media_opacity ?? 0.9;
    const blur = bg.media_blur ?? 0;

    if (!url) {
      if (this._activeMediaUrl) {
        this.mediaLayer.innerHTML = "";
        this._activeMediaUrl = "";
      }
      return;
    }

    if (this._activeMediaUrl !== url) {
      this._activeMediaUrl = url;
      const isVid = url.endsWith(".mp4") || url.endsWith(".webm");
      this.mediaLayer.innerHTML = isVid
        ? `<video class="pd-bg-media" src="${url}" autoplay loop muted playsinline></video>`
        : `<img class="pd-bg-media" src="${url}" alt="bg"/>`;
    }

    const mediaEl = this.mediaLayer.querySelector(".pd-bg-media");
    if (mediaEl) {
      mediaEl.style.objectFit = fit;
      mediaEl.style.opacity = String(opacity);
      mediaEl.style.filter = blur > 0 ? `blur(${blur}px)` : "none";
    }
  }

  _rebuildWidgets() {
    const widgets = this.scene?.widgets || [];
    this.widgetsLayer.innerHTML = "";

    widgets.forEach((w) => {
      const el = document.createElement("div");
      el.className = "pd-widget";
      if (this.interactive) el.classList.add("is-interactive");
      if (w.id === this.selectedWidgetId) el.classList.add("is-selected");
      el.dataset.wid = w.id;
      this._applyWidgetBoxStyle(el, w);

      const content = document.createElement("div");
      content.className = "pd-widget-content";
      el.appendChild(content);

      if (this.interactive) {
        const handle = document.createElement("div");
        handle.className = "pd-resize-handle";
        handle.title = "Drag to resize";
        el.appendChild(handle);
        this._bindInteractiveDrag(el, handle, w.id);
      }

      this.widgetsLayer.appendChild(el);
    });

    this._updateWidgetsContent();
  }

  _applyWidgetBoxStyle(el, w) {
    const st = w.style || {};
    el.style.left = `${w.x}%`;
    el.style.top = `${w.y}%`;
    el.style.width = `${w.w}%`;
    el.style.height = `${w.h}%`;
    el.style.zIndex = String(w.z ?? 2);
    el.style.background = st.bg || "rgba(10, 14, 28, 0.6)";
    el.style.borderColor = st.border || "rgba(255, 255, 255, 0.14)";
    el.style.borderRadius = `${st.radius ?? 10}px`;
    el.style.opacity = String(st.opacity ?? 1);
    el.style.setProperty("--w-font-scale", String(st.fontScale ?? 1));
    el.style.boxShadow = "0 10px 26px rgba(0, 0, 0, 0.42)";
  }

  _bindInteractiveDrag(el, handle, widgetId) {
    const startAction = (mode, e) => {
      e.stopPropagation();
      e.preventDefault();
      this.setSelectedWidget(widgetId);
      this.onSelectWidget(widgetId);

      const widget = this.scene?.widgets?.find((x) => x.id === widgetId);
      if (!widget) return;

      const stageRect = this.stageEl.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      const orig = { x: widget.x, y: widget.y, w: widget.w, h: widget.h };
      const snap = (v) => Math.round(v); // 1% clean snap grid

      const onMove = (ev) => {
        const dxPct = ((ev.clientX - startX) / stageRect.width) * 100;
        const dyPct = ((ev.clientY - startY) / stageRect.height) * 100;

        if (mode === "drag") {
          widget.x = Math.max(0, Math.min(100 - widget.w, snap(orig.x + dxPct)));
          widget.y = Math.max(0, Math.min(100 - widget.h, snap(orig.y + dyPct)));
        } else {
          widget.w = Math.max(10, Math.min(100 - widget.x, snap(orig.w + dxPct)));
          widget.h = Math.max(8, Math.min(100 - widget.y, snap(orig.h + dyPct)));
        }
        this._applyWidgetBoxStyle(el, widget);
        this.onWidgetGeometryChange(widget, false);
      };

      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        this.onWidgetGeometryChange(widget, true);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    };

    el.addEventListener("pointerdown", (e) => {
      if (e.target === handle) return;
      startAction("drag", e);
    });
    handle.addEventListener("pointerdown", (e) => startAction("resize", e));
  }

  _updateWidgetsContent() {
    if (!this.scene) return;
    const ctxData = {
      telemetry: this.telemetry,
      weather: this.weather,
      display: this.display,
      timeNow: new Date(),
    };
    const widgets = this.scene.widgets || [];
    widgets.forEach((w) => {
      const el = this.widgetsLayer.querySelector(`.pd-widget[data-wid="${CSS.escape(w.id)}"]`);
      if (!el) return;
      const content = el.querySelector(".pd-widget-content");
      if (content) {
        content.innerHTML = renderWidgetInner(w, ctxData);
      }
    });
  }

  _loop(ts) {
    if (!this._running) return;
    if (this._paused) {
      requestAnimationFrame((nextTs) => this._loop(nextTs));
      return;
    }
    const fpsCap = Number(this.display?.fps_cap || 60);
    const minFrameMs = 1000 / Math.max(10, Math.min(60, fpsCap));
    const elapsed = ts - this._lastFrame;

    if (elapsed >= minFrameMs - 1) {
      const dt = Math.min(0.1, elapsed / 1000);
      this._lastFrame = ts;

      if (this.scene && this.display?.power !== false) {
        const active = this.telemetry?.active || {};
        const playing = this.telemetry?.media?.playing;
        const energy = playing ? 0.85 : Math.min(1, Number(active.cpu_percent || 20) / 100);
        this.fx.render(dt, this.scene.background, energy);
      }
    }

    // Update animated widgets (clock seconds, visualizer bars, media eq) at ~5 Hz
    if (ts - this._lastWidgetTick > 220) {
      this._lastWidgetTick = ts;
      this._updateWidgetsContent();
    }

    requestAnimationFrame((nextTs) => this._loop(nextTs));
  }

  destroy() {
    this._running = false;
    this._resizeObserver.disconnect();
  }

  setPaused(paused) {
    this._paused = Boolean(paused);
  }
}
