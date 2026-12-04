/*
 * 33 · Medusa
 * Il nucleo è la campana di una medusa bioluminescente: si contrae a ogni battuta
 * del groove (spinta rapida, rilascio lento) con luci che corrono sul bordo.
 * Dieci tentacoli ondeggianti scendono dal bordo e risalgono fino agli hub,
 * che fluttuano a ombrello sotto la campana; sulla cassa una perla di luce scende lungo ogni tentacolo.
 */
import { defineVariant, TAU, COUNT, clamp, fract, smooth, noise2, seed, dot, groove, coreLabel, sphere, coreBeat, rng } from '../kit.js';

const BPM = 140;
const BAR = (60 / BPM) * 4;
const ARC_FROM = (205 * Math.PI) / 180; // primo hub: a sinistra, un po' in alto
const ARC_SPAN = (230 * Math.PI) / 180; // ventaglio a ombrello sotto la campana

/** Contrazione della campana 0..1: spinta rapida a inizio battuta, rilascio lento. */
function pulse(time) {
  const p = fract(Math.max(0, time) / BAR);
  return p < 0.14 ? smooth(p / 0.14) : 1 - smooth((p - 0.14) / 0.86);
}

function makeSprite(doc, rgb, size = 64) {
  const c = doc.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, `rgba(${rgb},1)`);
  g.addColorStop(0.22, `rgba(${rgb},.5)`);
  g.addColorStop(0.55, `rgba(${rgb},.12)`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  x.fillStyle = g;
  x.fillRect(0, 0, size, size);
  return c;
}

/** Geometria della campana al tempo t. */
function bell(env) {
  const { center, coreR, time } = env;
  const k = pulse(time);
  const W = coreR * 2.25 * (1 - 0.14 * k);
  const H = coreR * 2.05 * (1 + 0.07 * k);
  const rimY = center.y + coreR * 0.92 - k * coreR * 0.08;
  return { k, W, H, rimY, top: rimY - H - coreR * 0.25, cx: center.x };
}

/** Punto sul bordo (u = 0 sinistra … 1 destra). */
function rimPoint(b, u, time) {
  const x = b.cx - b.W * 0.86 + b.W * 1.72 * u;
  const y = b.rimY + Math.sin(u * Math.PI) * b.W * 0.08 + Math.sin(u * 14 - time * 3) * 1.2;
  return { x, y };
}

/** Cubic di Bézier + ondulazione perpendicolare: campioni del tentacolo i. */
function tentacle(a, h, i, time, k, n = 30) {
  const d = Math.hypot(h.x - a.x, h.y - a.y);
  const p1 = { x: a.x + (h.x - a.x) * 0.08, y: a.y + d * 0.42 };
  const p2 = { x: h.x, y: h.y + d * 0.3 };
  const pts = [];
  for (let s = 0; s <= n; s++) {
    const t = s / n, u = 1 - t;
    const x = u * u * u * a.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * h.x;
    const y = u * u * u * a.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * h.y;
    // tangente per l'ondulazione perpendicolare
    const tx = 3 * u * u * (p1.x - a.x) + 6 * u * t * (p2.x - p1.x) + 3 * t * t * (h.x - p2.x);
    const ty = 3 * u * u * (p1.y - a.y) + 6 * u * t * (p2.y - p1.y) + 3 * t * t * (h.y - p2.y);
    const l = Math.hypot(tx, ty) || 1;
    const amp = Math.sin(t * Math.PI) * (7 + d * 0.03) * (1 + k * 0.5);
    const w = Math.sin(t * 8.5 - time * 2.1 + i * 1.7) * amp + noise2(i * 5.3 + t * 2, time * 0.4) * amp * 0.6;
    pts.push({ x: x - (ty / l) * w, y: y + (tx / l) * w });
  }
  return pts;
}

function strokePts(ctx, pts, from, to) {
  ctx.beginPath();
  ctx.moveTo(pts[from].x, pts[from].y);
  for (let s = from + 1; s <= to; s++) ctx.lineTo(pts[s].x, pts[s].y);
  ctx.stroke();
}

export default defineVariant({
  id: 'medusa',
  name: 'Medusa',
  description: 'Il nucleo è una medusa bioluminescente che pulsa a tempo: dieci tentacoli ondeggianti scendono dalla campana e risalgono fino agli effetti, con perle di luce sulla cassa.',
  tags: ['organico', 'fluido', 'beat'],
  centerY: 0.43,
  setup(env) {
    const doc = env.ctx.canvas.ownerDocument;
    const r = rng(7);
    return {
      glow: makeSprite(doc, env.pal.rgb.hi),
      glowDeep: makeSprite(doc, env.pal.rgb.accent),
      // plancton: punti che salgono piano
      motes: Array.from({ length: 80 }, () => ({ x: r(), y: r(), s: 0.4 + r() * 1.1, v: 0.004 + r() * 0.01, ph: r() * TAU })),
      // filamenti liberi che pendono dal bordo
      threads: Array.from({ length: 16 }, (_, j) => ({ u: 0.04 + (j / 15) * 0.92 + (r() - 0.5) * 0.03, len: 0.35 + r() * 0.45, ph: r() * TAU })),
    };
  },
  layout(env) {
    const { center, radius, time } = env;
    const k = pulse(time);
    return Array.from({ length: COUNT }, (_, i) => {
      const a = ARC_FROM - (i * ARC_SPAN) / (COUNT - 1) + noise2(i * 2.7, time * 0.11) * 0.09;
      const rr = radius * (1 + noise2(i + 11, time * 0.17) * 0.07);
      // galleggiano: lieve dondolio e un ritardo sulla spinta della campana
      const bob = Math.sin(time * 0.55 + i * 1.3) * radius * 0.025 - k * radius * 0.012;
      const { stepLen } = groove(time);
      const age = fract(Math.max(0, time - 0.55 - i * 0.03) / (stepLen * 16)) * stepLen * 16;
      const flash = Math.exp(-age / 0.22);
      return {
        x: center.x + Math.cos(a) * rr * 1.06,
        y: center.y + Math.sin(a) * rr * 0.98 + radius * 0.1 + bob,
        flash: flash * 0.85,
        labelAngle: a,
      };
    });
  },
  under(env) {
    const { ctx, w, h, hubs, pal, time, radius, state } = env;
    const b = bell(env);
    const { stepLen } = groove(time);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // plancton (più tenue a sinistra, dove c'è il wordmark)
    for (const m of state.motes) {
      const y = fract(m.y - time * m.v) * h;
      const x = m.x * w + Math.sin(time * 0.4 + m.ph) * 8;
      const side = clamp((x / w - 0.2) / 0.4, 0.15, 1);
      const tw = 0.5 + 0.5 * Math.sin(time * 1.3 + m.ph * 3);
      dot(ctx, x, y, m.s, pal.ink((0.08 + 0.22 * tw) * side));
    }

    ctx.globalCompositeOperation = pal.light;
    // filamenti liberi: pendono e ondeggiano, svaniscono in punta
    for (const th of state.threads) {
      const a = rimPoint(b, th.u, time);
      const len = radius * th.len * (1 + b.k * 0.06);
      const pts = [];
      for (let s = 0; s <= 14; s++) {
        const t = s / 14;
        const sway = Math.sin(t * 5 - time * 1.6 + th.ph) * t * 9 + (th.u - 0.5) * t * len * 0.35;
        pts.push({ x: a.x + sway, y: a.y + t * len * (1 - b.k * 0.08 * t) });
      }
      ctx.lineWidth = 0.6;
      ctx.strokeStyle = pal.ink(0.22); strokePts(ctx, pts, 0, 5);
      ctx.strokeStyle = pal.ink(0.12); strokePts(ctx, pts, 5, 10);
      ctx.strokeStyle = pal.ink(0.05); strokePts(ctx, pts, 10, 14);
    }

    // braccia orali: nastri increspati sotto la campana
    for (let j = 0; j < 4; j++) {
      const u = 0.32 + j * 0.12;
      const a = rimPoint(b, u, time);
      const len = env.coreR * (1.9 + seed(j) * 0.7);
      ctx.beginPath();
      for (let s = 0; s <= 18; s++) {
        const t = s / 18;
        const x = a.x + Math.sin(t * 7 - time * 1.4 + j * 2) * (3 + t * 6) + (u - 0.5) * t * 30;
        const y = a.y + t * len;
        if (s === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = pal.hi(pal.day ? 0.10 : 0.07);
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = pal.ink(0.22);
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // tentacoli verso gli hub (bagliore + filo che si assottiglia)
    hubs.forEach((hub, i) => {
      const a = rimPoint(b, i / (COUNT - 1), time);
      const pts = tentacle(a, hub, i, time, b.k);
      ctx.strokeStyle = pal.hi(pal.day ? 0.08 : 0.07);
      ctx.lineWidth = 5;
      strokePts(ctx, pts, 0, pts.length - 1);
      const n = pts.length - 1;
      const widths = [2.1, 1.5, 1.05, 0.75];
      const alphas = [0.62, 0.5, 0.42, 0.38];
      for (let c = 0; c < 4; c++) {
        ctx.strokeStyle = pal.ink(alphas[c]);
        ctx.lineWidth = widths[c];
        strokePts(ctx, pts, Math.floor((c * n) / 4), Math.floor(((c + 1) * n) / 4));
      }
      // perla di luce sulla cassa (una per battuta, sfalsata per tentacolo)
      const age = fract(Math.max(0, time - i * 0.03) / (stepLen * 16)) * stepLen * 16;
      const t = age / 0.55;
      if (t > 0 && t < 1) {
        const f = smooth(t);
        for (let tail = 0; tail < 5; tail++) {
          const ss = clamp(f - tail * 0.03, 0, 1) * n;
          const p0 = pts[Math.floor(ss)], p1 = pts[Math.min(n, Math.floor(ss) + 1)];
          const q = { x: p0.x + (p1.x - p0.x) * (ss % 1), y: p0.y + (p1.y - p0.y) * (ss % 1) };
          const al = Math.sin(t * Math.PI) * (1 - tail / 5);
          if (tail === 0) {
            ctx.globalAlpha = al * (pal.day ? 0.5 : 0.8);
            ctx.drawImage(state.glow, q.x - 12, q.y - 12, 24, 24);
            ctx.globalAlpha = 1;
          }
          dot(ctx, q.x, q.y, 1.7 - tail * 0.25, pal.spark(al));
        }
      }
    });
  },
  drawHub(env, hub) {
    const { ctx, pal, hubSize, state } = env;
    const r = hubSize * (hub.scale ?? 1);
    const f = hub.flash ?? 0;
    ctx.save();
    ctx.globalCompositeOperation = pal.light;
    ctx.globalAlpha = (pal.day ? 0.22 : 0.35) + f * 0.45;
    ctx.drawImage(state.glowDeep, hub.x - r * 3.4, hub.y - r * 3.4, r * 6.8, r * 6.8);
    ctx.restore();
    sphere(ctx, hub, r * (1 + f * 0.07), hub.index, env.day, f);
  },
  drawCore(env) {
    const { ctx, pal, time, center, coreR, hubSize, state } = env;
    const b = bell(env);
    const { cx, W, H, rimY, top } = b;
    // sagoma della campana
    const path = new Path2D();
    path.moveTo(cx - W, rimY);
    path.bezierCurveTo(cx - W * 1.06, rimY - H * 0.62, cx - W * 0.62, top, cx, top);
    path.bezierCurveTo(cx + W * 0.62, top, cx + W * 1.06, rimY - H * 0.62, cx + W, rimY);
    // bordo a festoni (il velo)
    const lobes = 14;
    for (let j = lobes - 1; j >= 0; j--) {
      const u0 = (j + 1) / lobes, u1 = j / lobes;
      const x0 = cx - W + 2 * W * u0, x1 = cx - W + 2 * W * u1;
      const sag = Math.sin(((u0 + u1) / 2) * Math.PI) * W * 0.07;
      const wob = Math.sin(j * 1.9 + time * 3) * 1.6;
      path.quadraticCurveTo((x0 + x1) / 2, rimY + sag + 4 + wob, x1, rimY + Math.sin(u1 * Math.PI) * W * 0.07);
    }
    path.closePath();

    ctx.globalCompositeOperation = pal.light;
    const g = ctx.createRadialGradient(cx, top + H * 0.3, 0, cx, top + H * 0.45, W * 1.25);
    if (pal.day) {
      g.addColorStop(0, pal.hi(0.22)); g.addColorStop(0.55, pal.accent(0.12)); g.addColorStop(1, pal.deep(0.05));
    } else {
      g.addColorStop(0, pal.hi(0.2 + b.k * 0.06)); g.addColorStop(0.5, pal.accent(0.11)); g.addColorStop(1, pal.deep(0.04));
    }
    ctx.fillStyle = g;
    ctx.fill(path);
    // alone esterno
    ctx.globalAlpha = pal.day ? 0.12 : 0.22 + b.k * 0.1;
    ctx.drawImage(state.glowDeep, cx - W * 2, top - W * 0.6, W * 4, W * 3.4);
    ctx.globalAlpha = 1;

    // canali radiali e lobi gonadici (dentro la campana)
    ctx.save();
    ctx.clip(path);
    ctx.lineWidth = 0.7;
    for (let j = 0; j < 9; j++) {
      const u = j / 8;
      const ex = cx - W * 0.95 + 1.9 * W * u;
      ctx.beginPath();
      ctx.moveTo(cx + (u - 0.5) * W * 0.25, top + H * 0.12);
      ctx.quadraticCurveTo(cx + (u - 0.5) * W * 1.3, top + H * 0.45, ex, rimY + 4);
      ctx.strokeStyle = pal.ink(0.2);
      ctx.stroke();
    }
    // quattro lobi a ferro di cavallo sopra la perla (come la medusa quadrifoglio)
    const fx = cx, fy = top + H * 0.3;
    for (let j = 0; j < 4; j++) {
      const a = (j / 4) * TAU + Math.PI / 4 + Math.sin(time * 0.3) * 0.15;
      ctx.beginPath();
      ctx.ellipse(fx + Math.cos(a) * W * 0.16, fy + Math.sin(a) * W * 0.07, W * 0.12, W * 0.05, a, 0.4, TAU - 0.4);
      ctx.strokeStyle = pal.hi(pal.day ? 0.3 : 0.24);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // riflesso lucido in alto a sinistra
    ctx.beginPath();
    ctx.ellipse(cx - W * 0.28, top + H * 0.22, W * 0.42, H * 0.16, -0.45, Math.PI * 1.05, Math.PI * 1.75);
    ctx.strokeStyle = pal.day ? 'rgba(255,255,255,.75)' : pal.white(0.32);
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();

    // contorno luminoso
    ctx.strokeStyle = pal.hi(pal.day ? 0.16 : 0.12);
    ctx.lineWidth = 4;
    ctx.stroke(path);
    ctx.strokeStyle = pal.ink(pal.day ? 0.7 : 0.62);
    ctx.lineWidth = 1.1;
    ctx.stroke(path);

    // luci che corrono sul bordo
    for (let j = 0; j <= 18; j++) {
      const u = j / 18;
      const p = rimPoint(b, u, time);
      const wave = Math.max(0, Math.sin(u * TAU * 1.5 - time * 3.2));
      const a = 0.25 + 0.75 * wave ** 3;
      if (wave > 0.6) {
        ctx.globalAlpha = (wave - 0.6) * (pal.day ? 1.1 : 1.8);
        ctx.drawImage(state.glow, p.x - 8, p.y - 8, 16, 16);
        ctx.globalAlpha = 1;
      }
      dot(ctx, p.x, p.y, 1.1 + wave * 0.6, pal.spark(a));
    }
    ctx.globalCompositeOperation = 'source-over';

    // nucleo perla e scritta
    const beat = coreBeat(time);
    sphere(ctx, { x: center.x, y: center.y - coreR * 0.12 }, hubSize * 1.25 * (beat.scale + b.k * 0.05), -1, env.day, Math.max(beat.light, b.k * 0.6));
    coreLabel(env, center.x, center.y - coreR * 0.12);
  },
});

