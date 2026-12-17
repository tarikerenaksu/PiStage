/**
 * PiDisplay SignalRGB-style Canvas Effects Engine
 * 10 hardware-accelerated real-time generative shaders/effects.
 */

export const EFFECT_CATALOG = [
  {
    id: "cyberpunk_grid",
    name: "Cyberpunk Grid",
    tag: "Popular",
    description: "3D perspective neon wireframe horizon with glowing energy particles.",
    defaults: { color1: "#00f0ff", color2: "#ff00aa", color3: "#090b16", speed: 1.0, intensity: 0.85, scale: 1.0 },
  },
  {
    id: "synthwave_sunset",
    name: "Synthwave Sunset",
    tag: "Retro",
    description: "Outrun sliced solar disc over a reflective laser grid horizon.",
    defaults: { color1: "#ff0080", color2: "#ff8c00", color3: "#140726", speed: 0.9, intensity: 0.95, scale: 1.0 },
  },
  {
    id: "aurora",
    name: "Aurora Borealis",
    tag: "Ambient",
    description: "Silky flowing Northern Lights ribbons across a deep midnight sky.",
    defaults: { color1: "#00ffa3", color2: "#3b82f6", color3: "#050914", speed: 0.7, intensity: 0.9, scale: 1.0 },
  },
  {
    id: "plasma_wave",
    name: "RGB Plasma Wave",
    tag: "SignalRGB",
    description: "Harmonic neon wave bands undulating with smooth color interference.",
    defaults: { color1: "#00f0ff", color2: "#a855f7", color3: "#080b14", speed: 1.0, intensity: 0.8, scale: 1.0 },
  },
  {
    id: "matrix_rain",
    name: "Matrix Digital Rain",
    tag: "Classic",
    description: "Cascading luminous glyphs with dynamic trails and phosphor glow.",
    defaults: { color1: "#00ff66", color2: "#008f39", color3: "#020a04", speed: 1.15, intensity: 0.9, scale: 1.0 },
  },
  {
    id: "starfield",
    name: "Starfield Warp",
    tag: "Minimal",
    description: "Deep-space 3D starfield with smooth warp trails and subtle tint.",
    defaults: { color1: "#60a5fa", color2: "#c084fc", color3: "#020308", speed: 0.8, intensity: 0.75, scale: 1.0 },
  },
  {
    id: "neon_rings",
    name: "Neon Pulse Rings",
    tag: "Reactive",
    description: "Concentric luminous portal waves pulsing from the center.",
    defaults: { color1: "#ff1e38", color2: "#ff8800", color3: "#120306", speed: 1.3, intensity: 0.95, scale: 1.0 },
  },
  {
    id: "lava_orbs",
    name: "Ambient Lava Orbs",
    tag: "Cozy",
    description: "Soft floating bokeh gradient spheres for clean desk ambiance.",
    defaults: { color1: "#ff4ecd", color2: "#38bdf8", color3: "#080914", speed: 0.7, intensity: 0.85, scale: 1.1 },
  },
  {
    id: "spectrum_wave",
    name: "Spectrum Ribbons",
    tag: "Audio",
    description: "Multi-layer reactive frequency ribbons pulsing with audio & load.",
    defaults: { color1: "#00f0ff", color2: "#f43f5e", color3: "#060812", speed: 1.1, intensity: 0.9, scale: 1.0 },
  },
  {
    id: "ambient_solid",
    name: "Ambient Gradient",
    tag: "Clean",
    description: "Ultra-low-CPU radial studio gradient for maximum widget legibility.",
    defaults: { color1: "#1e1b4b", color2: "#0f172a", color3: "#030712", speed: 0.5, intensity: 0.8, scale: 1.0 },
  },
];

function hexToRgba(hex, alpha = 1) {
  if (!hex || !hex.startsWith("#")) return `rgba(0, 240, 255, ${alpha})`;
  let c = hex.slice(1);
  if (c.length === 3) c = c.split("").map((x) => x + x).join("");
  const num = parseInt(c, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export class EffectsRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.t = 0;
    this.stars = [];
    this.drops = [];
    this.orbs = [];
    this.lastW = 0;
    this.lastH = 0;
    this._initParticles();
  }

  _initParticles() {
    this.stars = Array.from({ length: 160 }, () => ({
      x: (Math.random() - 0.5) * 2,
      y: (Math.random() - 0.5) * 2,
      z: Math.random(),
      tint: Math.random(),
    }));
    this.orbs = Array.from({ length: 7 }, (_, i) => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.22 + Math.random() * 0.22,
      vx: (Math.random() - 0.5) * 0.08,
      vy: (Math.random() - 0.5) * 0.08,
      phase: i * 1.1,
    }));
  }

  resize(width, height) {
    const w = Math.max(120, Math.floor(width));
    const h = Math.max(80, Math.floor(height));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.lastW = w;
      this.lastH = h;
      const cols = Math.ceil(w / 20);
      this.drops = Array.from({ length: cols }, () => Math.random() * -40);
    }
  }

  render(dt, bgConfig, energy = 0.25) {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    if (!w || !h) return;

    const cfg = {
      effect: "cyberpunk_grid",
      color1: "#00f0ff",
      color2: "#ff00aa",
      color3: "#090b16",
      speed: 1.0,
      intensity: 0.85,
      scale: 1.0,
      audio_reactive: false,
      ...(bgConfig || {}),
    };

    const boost = cfg.audio_reactive ? 1 + energy * 0.9 : 1;
    this.t += dt * (cfg.speed || 1) * (0.85 + (boost - 1) * 0.35);

    switch (cfg.effect) {
      case "cyberpunk_grid":
        this._drawCyberpunkGrid(ctx, w, h, cfg, boost);
        break;
      case "synthwave_sunset":
        this._drawSynthwave(ctx, w, h, cfg, boost);
        break;
      case "aurora":
        this._drawAurora(ctx, w, h, cfg, boost);
        break;
      case "plasma_wave":
        this._drawPlasmaWave(ctx, w, h, cfg, boost);
        break;
      case "matrix_rain":
        this._drawMatrixRain(ctx, w, h, cfg, dt);
        break;
      case "starfield":
        this._drawStarfield(ctx, w, h, cfg, dt, boost);
        break;
      case "neon_rings":
        this._drawNeonRings(ctx, w, h, cfg, boost);
        break;
      case "lava_orbs":
        this._drawLavaOrbs(ctx, w, h, cfg, dt);
        break;
      case "spectrum_wave":
        this._drawSpectrumWave(ctx, w, h, cfg, boost);
        break;
      default:
        this._drawAmbientSolid(ctx, w, h, cfg);
        break;
    }
  }

  _drawCyberpunkGrid(ctx, w, h, cfg, boost) {
    const horizon = h * 0.46;
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, cfg.color3);
    sky.addColorStop(0.45, hexToRgba(cfg.color2, 0.25 * cfg.intensity));
    sky.addColorStop(0.48, hexToRgba(cfg.color1, 0.35 * cfg.intensity));
    sky.addColorStop(1, cfg.color3);
    ctx.fillStyle = cfg.color3;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Horizon bloom
    const glow = ctx.createRadialGradient(w * 0.5, horizon, 10, w * 0.5, horizon, w * 0.55);
    glow.addColorStop(0, hexToRgba(cfg.color2, 0.45 * cfg.intensity * Math.min(boost, 1.4)));
    glow.addColorStop(0.5, hexToRgba(cfg.color1, 0.16 * cfg.intensity));
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // Perspective vertical grid lines
    ctx.save();
    ctx.strokeStyle = hexToRgba(cfg.color1, 0.55 * cfg.intensity);
    ctx.lineWidth = Math.max(1, w / 900);
    const numCols = Math.round(16 * (cfg.scale || 1));
    for (let i = -numCols; i <= numCols; i++) {
      const topX = w * 0.5 + i * (w * 0.045);
      const botX = w * 0.5 + i * (w * 0.22);
      ctx.beginPath();
      ctx.moveTo(topX, horizon);
      ctx.lineTo(botX, h);
      ctx.stroke();
    }

    // Moving horizontal lines
    const rows = 14;
    const phase = (this.t * 0.6) % 1;
    ctx.strokeStyle = hexToRgba(cfg.color2, 0.65 * cfg.intensity);
    for (let r = 0; r < rows; r++) {
      const p = (r + phase) / rows;
      const y = horizon + Math.pow(p, 2.2) * (h - horizon);
      ctx.globalAlpha = Math.min(1, p * 1.4) * cfg.intensity;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Horizon laser bar
    ctx.globalAlpha = 0.9 * cfg.intensity;
    ctx.strokeStyle = cfg.color1;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, horizon);
    ctx.lineTo(w, horizon);
    ctx.stroke();

    // Floating cyber particles in upper sky
    for (let i = 0; i < 28; i++) {
      const px = ((i * 197.3 + this.t * (14 + (i % 5) * 6)) % (w + 40)) - 20;
      const py = ((i * 83.7) % (horizon * 0.92));
      const r = (1.2 + (i % 3)) * Math.min(boost, 1.5);
      ctx.fillStyle = i % 2 === 0 ? hexToRgba(cfg.color1, 0.75) : hexToRgba(cfg.color2, 0.75);
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawSynthwave(ctx, w, h, cfg, boost) {
    const horizon = h * 0.56;
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, cfg.color3);
    bg.addColorStop(0.55, hexToRgba(cfg.color1, 0.35 * cfg.intensity));
    bg.addColorStop(0.58, cfg.color3);
    bg.addColorStop(1, "#05020b");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle stars
    ctx.fillStyle = "rgba(255,255,255,0.65)";
    for (let i = 0; i < 45; i++) {
      const sx = ((i * 137.5) % 100) / 100 * w;
      const sy = ((i * 53.1) % 100) / 100 * horizon * 0.85;
      const tw = 0.5 + 0.5 * Math.sin(this.t * 2 + i);
      ctx.globalAlpha = tw * 0.7;
      ctx.fillRect(sx, sy, 2, 2);
    }
    ctx.globalAlpha = 1;

    // Outrun striped Sun
    const sunR = Math.min(w, h) * 0.22 * (cfg.scale || 1) * (1 + (boost - 1) * 0.12);
    const sunX = w * 0.5;
    const sunY = horizon - sunR * 0.35;
    ctx.save();
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.clip();
    const sunGrad = ctx.createLinearGradient(sunX, sunY - sunR, sunX, sunY + sunR);
    sunGrad.addColorStop(0, "#fff066");
    sunGrad.addColorStop(0.45, cfg.color2);
    sunGrad.addColorStop(1, cfg.color1);
    ctx.fillStyle = sunGrad;
    ctx.fillRect(sunX - sunR, sunY - sunR, sunR * 2, sunR * 2);

    // Horizontal scan slices in lower half of sun
    ctx.fillStyle = cfg.color3;
    for (let i = 0; i < 7; i++) {
      const sliceY = sunY + sunR * (0.1 + i * 0.13);
      const sliceH = Math.max(2, (i + 1) * (sunR * 0.015));
      ctx.fillRect(sunX - sunR, sliceY, sunR * 2, sliceH);
    }
    ctx.restore();

    // Mountain silhouette
    ctx.fillStyle = "#0a0418";
    ctx.beginPath();
    ctx.moveTo(0, horizon);
    const peaks = [0.08, 0.18, 0.29, 0.38, 0.5, 0.63, 0.74, 0.86, 0.94, 1.0];
    const heights = [0.11, 0.05, 0.14, 0.06, 0.02, 0.07, 0.15, 0.06, 0.12, 0.0];
    peaks.forEach((px, idx) => {
      ctx.lineTo(px * w, horizon - heights[idx] * h * 0.75);
    });
    ctx.lineTo(w, horizon);
    ctx.closePath();
    ctx.fill();

    // Neon floor grid
    ctx.strokeStyle = hexToRgba(cfg.color1, 0.7 * cfg.intensity);
    ctx.lineWidth = Math.max(1, w / 950);
    for (let i = -14; i <= 14; i++) {
      ctx.beginPath();
      ctx.moveTo(w * 0.5 + i * w * 0.04, horizon);
      ctx.lineTo(w * 0.5 + i * w * 0.23, h);
      ctx.stroke();
    }
    const phase = (this.t * 0.75) % 1;
    for (let r = 0; r < 12; r++) {
      const p = (r + phase) / 12;
      const y = horizon + Math.pow(p, 2.15) * (h - horizon);
      ctx.strokeStyle = hexToRgba(cfg.color2, p * 0.8 * cfg.intensity);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  }

  _drawAurora(ctx, w, h, cfg, boost) {
    ctx.fillStyle = cfg.color3;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const ribbons = 4;
    for (let r = 0; r < ribbons; r++) {
      const baseY = h * (0.28 + r * 0.14);
      const grad = ctx.createLinearGradient(0, baseY - h * 0.28, 0, baseY + h * 0.25);
      const col = r % 2 === 0 ? cfg.color1 : cfg.color2;
      grad.addColorStop(0, "rgba(0,0,0,0)");
      grad.addColorStop(0.45, hexToRgba(col, 0.32 * cfg.intensity * Math.min(boost, 1.35)));
      grad.addColorStop(1, "rgba(0,0,0,0)");

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, h);
      const steps = 32;
      for (let i = 0; i <= steps; i++) {
        const x = (i / steps) * w;
        const n = i * 0.22 * (cfg.scale || 1);
        const y =
          baseY +
          Math.sin(n + this.t * (0.55 + r * 0.14) + r * 1.7) * h * 0.09 +
          Math.cos(n * 1.7 - this.t * 0.35) * h * 0.045;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  _drawPlasmaWave(ctx, w, h, cfg, boost) {
    ctx.fillStyle = cfg.color3;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const bands = 6;
    for (let b = 0; b < bands; b++) {
      const col = b % 2 === 0 ? cfg.color1 : cfg.color2;
      ctx.strokeStyle = hexToRgba(col, (0.28 + 0.08 * (b % 3)) * cfg.intensity);
      ctx.lineWidth = Math.max(18, (h / 9) * (cfg.scale || 1));
      ctx.lineCap = "round";
      ctx.beginPath();
      for (let x = 0; x <= w; x += Math.max(20, w / 36)) {
        const nx = (x / w) * Math.PI * 2.2 * (cfg.scale || 1);
        const y =
          h * (0.15 + (b / bands) * 0.72) +
          Math.sin(nx + this.t * (0.8 + b * 0.12) + b) * h * 0.11 * Math.min(boost, 1.35) +
          Math.cos(nx * 0.6 - this.t * 0.5) * h * 0.06;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawMatrixRain(ctx, w, h, cfg, dt) {
    ctx.fillStyle = hexToRgba(cfg.color3, Math.min(0.28, Math.max(0.08, dt * 4.5)));
    ctx.fillRect(0, 0, w, h);

    const fontSize = Math.max(12, Math.round(18 * (cfg.scale || 1)));
    const cols = Math.ceil(w / fontSize);
    if (this.drops.length !== cols) {
      this.drops = Array.from({ length: cols }, () => Math.random() * -40);
    }

    const chars = "ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄ0123456789ABCDEF";
    ctx.font = `700 ${fontSize}px monospace`;
    const step = dt * 18 * (cfg.speed || 1);

    for (let i = 0; i < cols; i++) {
      const ch = chars[Math.floor(Math.random() * chars.length)];
      const x = i * fontSize;
      const y = this.drops[i] * fontSize;

      ctx.fillStyle = i % 5 === 0 ? "#ffffff" : cfg.color1;
      ctx.globalAlpha = 0.85 * cfg.intensity;
      ctx.fillText(ch, x, y);

      if (y > h && Math.random() > 0.965) {
        this.drops[i] = 0;
      } else {
        this.drops[i] += step * (0.65 + (i % 4) * 0.22);
      }
    }
    ctx.globalAlpha = 1;
  }

  _drawStarfield(ctx, w, h, cfg, dt, boost) {
    ctx.fillStyle = hexToRgba(cfg.color3, 0.35);
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.5;
    const vel = dt * 0.42 * (cfg.speed || 1) * Math.min(boost, 1.8);

    for (const s of this.stars) {
      const prevZ = s.z;
      s.z -= vel;
      if (s.z <= 0.02) {
        s.x = (Math.random() - 0.5) * 2;
        s.y = (Math.random() - 0.5) * 2;
        s.z = 1;
        continue;
      }
      const x1 = cx + (s.x / prevZ) * cx;
      const y1 = cy + (s.y / prevZ) * cy;
      const x2 = cx + (s.x / s.z) * cx;
      const y2 = cy + (s.y / s.z) * cy;

      const alpha = (1 - s.z) * cfg.intensity;
      ctx.strokeStyle = s.tint > 0.5 ? hexToRgba(cfg.color1, alpha) : hexToRgba(cfg.color2, alpha);
      ctx.lineWidth = Math.max(1, (1 - s.z) * 3.2 * (cfg.scale || 1));
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  }

  _drawNeonRings(ctx, w, h, cfg, boost) {
    ctx.fillStyle = cfg.color3;
    ctx.fillRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxR = Math.hypot(cx, cy) * 1.1;
    const count = 9;

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < count; i++) {
      const p = ((this.t * 0.35 + i / count) % 1);
      const r = p * maxR * (cfg.scale || 1);
      const alpha = (1 - p) * 0.78 * cfg.intensity * Math.min(boost, 1.4);
      ctx.strokeStyle = i % 2 === 0 ? hexToRgba(cfg.color1, alpha) : hexToRgba(cfg.color2, alpha);
      ctx.lineWidth = Math.max(2, (1 - p) * 12);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawLavaOrbs(ctx, w, h, cfg, dt) {
    ctx.fillStyle = cfg.color3;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    this.orbs.forEach((orb, idx) => {
      orb.x += orb.vx * dt * (cfg.speed || 1);
      orb.y += orb.vy * dt * (cfg.speed || 1);
      if (orb.x < 0 || orb.x > 1) orb.vx *= -1;
      if (orb.y < 0 || orb.y > 1) orb.vy *= -1;

      const x = orb.x * w;
      const y = orb.y * h;
      const r = orb.r * Math.min(w, h) * (cfg.scale || 1);
      const col = idx % 2 === 0 ? cfg.color1 : cfg.color2;
      const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, hexToRgba(col, 0.55 * cfg.intensity));
      grad.addColorStop(0.55, hexToRgba(col, 0.18 * cfg.intensity));
      grad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  _drawSpectrumWave(ctx, w, h, cfg, boost) {
    ctx.fillStyle = cfg.color3;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const layers = 4;
    for (let l = 0; l < layers; l++) {
      const col = l % 2 === 0 ? cfg.color1 : cfg.color2;
      ctx.strokeStyle = hexToRgba(col, (0.7 - l * 0.12) * cfg.intensity);
      ctx.lineWidth = Math.max(2, 5 - l);
      ctx.beginPath();
      for (let x = 0; x <= w; x += 12) {
        const u = x / w;
        const env = Math.sin(u * Math.PI);
        const amp = h * (0.14 + l * 0.035) * env * Math.min(boost, 1.65);
        const y =
          h * 0.5 +
          Math.sin(u * 14 * (cfg.scale || 1) + this.t * (2.2 + l * 0.5)) * amp * 0.65 +
          Math.cos(u * 23 - this.t * 3.1 + l) * amp * 0.35;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawAmbientSolid(ctx, w, h, cfg) {
    const grad = ctx.createRadialGradient(w * 0.25, h * 0.2, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.9);
    grad.addColorStop(0, cfg.color1);
    grad.addColorStop(0.55, cfg.color2);
    grad.addColorStop(1, cfg.color3);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
}
