/**
 * PiDisplay fullscreen media player (Photo & Video mode, browser engine).
 * Double-buffered layers give clean crossfades; videos advance when they end,
 * photos after the configured duration. Optional slow Ken Burns pan for photos.
 */

const DEFAULTS = {
  items: [],
  image_duration: 10,
  fit: "contain",
  transition: "fade",
  shuffle: false,
  mute: true,
  ken_burns: false,
  background: "#000000",
};

const BROWSER_KINDS = new Set(["image", "gif", "video"]);

function shuffled(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export class MediaPlayer {
  constructor(root, { forceMute = false } = {}) {
    this.root = root;
    this.forceMute = forceMute;
    this.root.classList.add("mp-root");
    this.layers = [0, 1].map(() => {
      const el = document.createElement("div");
      el.className = "mp-layer";
      this.root.appendChild(el);
      return el;
    });
    this.empty = document.createElement("div");
    this.empty.className = "mp-empty";
    this.empty.innerHTML = `<strong>No media selected</strong><span>Choose photos or videos in PiStage → Output Mode.</span>`;
    this.root.appendChild(this.empty);

    this.front = 0;
    this.cfg = { ...DEFAULTS };
    this.items = [];
    this.index = -1;
    this.timer = null;
    this.sig = "";
    this.active = false;
  }

  update(cfg, library) {
    this.cfg = { ...DEFAULTS, ...(cfg || {}) };
    this.root.style.background = this.cfg.background || "#000";
    this.root.dataset.transition = this.cfg.transition;

    const byId = new Map((library || []).map((m) => [m.id, m]));
    const items = (this.cfg.items || []).map((id) => byId.get(id)).filter((m) => m && BROWSER_KINDS.has(m.kind));
    const sig = JSON.stringify([items.map((m) => m.id), this.cfg.shuffle, this.cfg.image_duration, this.cfg.ken_burns]);

    this.root.querySelectorAll(".mp-media").forEach((el) => {
      el.style.objectFit = this.cfg.fit;
      if (el.tagName === "VIDEO") el.muted = this.forceMute || this.cfg.mute;
    });

    if (sig !== this.sig) {
      this.sig = sig;
      this.items = this.cfg.shuffle ? shuffled(items) : items;
      if (this.active) this._restart();
    }
  }

  setActive(on) {
    if (on === this.active) return;
    this.active = on;
    this.root.hidden = !on;
    if (on) {
      this._restart();
    } else {
      clearTimeout(this.timer);
      this.layers.forEach((l) => this._clearLayer(l));
    }
  }

  _restart() {
    clearTimeout(this.timer);
    this.index = -1;
    this.empty.hidden = this.items.length > 0;
    if (!this.items.length) {
      this.layers.forEach((l) => this._clearLayer(l));
      return;
    }
    this._next();
  }

  _next() {
    if (!this.active || !this.items.length) return;
    this.index = (this.index + 1) % this.items.length;
    if (this.index === 0 && this.cfg.shuffle && this.items.length > 2) this.items = shuffled(this.items);
    this._show(this.items[this.index]);
  }

  _show(item) {
    clearTimeout(this.timer);
    const back = this.layers[1 - this.front];
    this._clearLayer(back);
    const single = this.items.length === 1;
    let el;

    if (item.kind === "video") {
      el = document.createElement("video");
      el.src = item.url;
      el.muted = this.forceMute || this.cfg.mute;
      el.playsInline = true;
      el.loop = single;
      el.preload = "auto";
      el.addEventListener("canplay", () => this._reveal(back, el), { once: true });
      el.addEventListener("ended", () => this._next());
      el.addEventListener("error", () => { this.timer = setTimeout(() => this._next(), 1500); }, { once: true });
    } else {
      el = document.createElement("img");
      el.decoding = "async";
      el.alt = "";
      el.addEventListener("load", () => this._reveal(back, el), { once: true });
      el.addEventListener("error", () => { this.timer = setTimeout(() => this._next(), 1500); }, { once: true });
      el.src = item.url;
    }
    el.className = "mp-media";
    el.style.objectFit = this.cfg.fit;
    back.appendChild(el);
  }

  _reveal(layer, el) {
    if (!this.active) return;
    const old = this.layers[this.front];
    layer.classList.add("is-front");
    old.classList.remove("is-front");
    this.front = this.layers.indexOf(layer);
    setTimeout(() => { if (!old.classList.contains("is-front")) this._clearLayer(old); }, 1200);

    const seconds = Math.max(2, Number(this.cfg.image_duration) || 10);
    if (el.tagName === "VIDEO") {
      el.play().catch(() => { el.muted = true; el.play().catch(() => {}); });
    } else {
      if (this.cfg.ken_burns) {
        el.classList.add("mp-kenburns");
        el.style.animationDuration = `${seconds + 1.5}s`;
        el.style.setProperty("--kb-x", `${(Math.random() * 6 - 3).toFixed(2)}%`);
        el.style.setProperty("--kb-y", `${(Math.random() * 6 - 3).toFixed(2)}%`);
      }
      if (this.items.length > 1) this.timer = setTimeout(() => this._next(), seconds * 1000);
    }
  }

  _clearLayer(layer) {
    layer.querySelectorAll("video").forEach((v) => { v.pause(); v.removeAttribute("src"); v.load(); });
    layer.innerHTML = "";
    layer.classList.remove("is-front");
  }
}
