/*
 * 47 · Voronoi
 * Il piano è diviso in celle di Voronoi vive: un seme per il nucleo, uno per ogni hub
 * e una trentina di semi che derivano piano, così i confini scorrono come membrane.
 * Le celle sono disegnate staccate (vetrata organica) e sfumano verso il bordo.
 * Sulla cassa si accende la cella di un hub e la luce passa alle celle vicine; il mouse è un seme.
 */
import { defineVariant, clamp, smooth, noise2, rng, groove, coreBeat, TAU, COUNT } from '../kit.js';

const BPM = 140;
const KICKS = [0, 7, 10];
const SEEDS = 56;
const BOUND = 1.32; // raggio del disco di celle (unità di raggio)

function recentKicks(time, lookback = 1.0) {
  const stepLen = 60 / BPM / 4;
  const now = Math.floor(Math.max(0, time) / stepLen);
  const out = [];
  for (let s = now; s >= 0 && (now - s) * stepLen <= lookback + stepLen; s--) {
    const k = KICKS.indexOf(s % 16);
    if (k >= 0) out.push({ t0: s * stepLen, n: Math.floor(s / 16) * 3 + k });
  }
  return out;
}

/** Ritaglia il poligono (vertici con etichetta del lato uscente) al semipiano "più vicino a s che a o". */
function clip(poly, s, o, label) {
  const nx = o.x - s.x, ny = o.y - s.y;
  const mx = (s.x + o.x) / 2, my = (s.y + o.y) / 2;
  const side = (p) => (p.x - mx) * nx + (p.y - my) * ny; // ≤ 0 dentro
  const out = [];
  for (let k = 0; k < poly.length; k++) {
    const A = poly[k], B = poly[(k + 1) % poly.length];
    const da = side(A), db = side(B);
    if (da <= 0) out.push(A);
    if ((da <= 0) !== (db <= 0)) {
      const t = da / (da - db);
      const I = { x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t, l: da <= 0 ? label : A.l };
      out.push(I);
    }
  }
  return out;
}

export default defineVariant({
  id: 'voronoi',
  name: 'Voronoi',
  description: "Celle di Voronoi vive attorno agli hub e a semi che derivano: sulla cassa la cella di un hub si accende e la luce passa alle vicine; il mouse è un seme.",
  tags: ['geometria', 'celle', 'interattivo'],
  setup(env) {
    const r = rng(47);
    const seeds = [];
    // semi distribuiti nel disco, evitando di ammassarsi (rifiuto semplice)
    while (seeds.length < SEEDS) {
      const a = r() * TAU, d = Math.sqrt(0.08 + r() * 0.92) * (BOUND + 0.05);
      const p = { x: Math.cos(a) * d * 1.08, y: Math.sin(a) * d, ph: r() * 100 };
      if (Math.hypot(p.x, p.y) < 0.3) continue;
      if (seeds.every((q) => Math.hypot(q.x - p.x, q.y - p.y) > 0.19)) seeds.push(p);
    }
    return { seeds, ptr: { x: 0, y: 0, a: 0 } };
  },
  layout(env) {
    const { center, radius, time } = env;
    return Array.from({ length: COUNT }, (_, i) => {
      const a = -Math.PI / 2 + (i * TAU) / COUNT + time * 0.025 + noise2(i * 2.3, time * 0.1) * 0.12;
      const d = radius * (0.84 + noise2(i * 1.7 + 5, time * 0.13) * 0.1);
      return { x: center.x + Math.cos(a) * d * 1.06, y: center.y + Math.sin(a) * d * 0.93 };
    });
  },
  under(env) {
    const { ctx, center, radius, pal, time, hubs, pointer, interactive, state, w, h } = env;
    const day = pal.day;
    const beat = coreBeat(time);
    // siti: 0 = nucleo, 1..10 = hub, poi i semi, poi (forse) il mouse
    const sites = [{ x: center.x, y: center.y }];
    hubs.forEach((hb) => sites.push({ x: hb.x, y: hb.y }));
    for (const s of state.seeds) {
      sites.push({
        x: center.x + (s.x + noise2(s.ph, time * 0.07) * 0.13) * radius,
        y: center.y + (s.y + noise2(s.ph + 31, time * 0.07) * 0.13) * radius,
      });
    }
    const p = state.ptr;
    p.a += ((interactive && pointer.active ? 1 : 0) - p.a) * clamp(0.08 * env.steps, 0, 1);
    if (interactive && pointer.active) { p.x = pointer.x; p.y = pointer.y; }
    const ptrIndex = p.a > 0.02 ? sites.push({ x: p.x, y: p.y }) - 1 : -1;
    // contorno del disco (poligono a 48 lati), tagliato al canvas
    const B = BOUND * radius;
    const boundary = [];
    for (let k = 0; k < 48; k++) {
      const a = (k * TAU) / 48;
      boundary.push({ x: clamp(center.x + Math.cos(a) * B * 1.08, 4, w - 4), y: clamp(center.y + Math.sin(a) * B, 4, h - 4), l: -1 });
    }
    // celle
    const cells = sites.map((s, i) => {
      let poly = boundary;
      let reach = B * 2.4;
      for (let j = 0; j < sites.length && poly.length; j++) {
        if (j === i) continue;
        const o = sites[j];
        const d = Math.hypot(o.x - s.x, o.y - s.y);
        if (d > reach * 2) continue;
        poly = clip(poly, s, o, j);
        reach = 0;
        for (const v of poly) reach = Math.max(reach, Math.hypot(v.x - s.x, v.y - s.y));
      }
      return poly;
    });
    // vicinanza fra celle (dalle etichette dei lati) per la luce che si propaga
    const neigh = cells.map((poly) => new Set(poly.map((v) => v.l).filter((l) => l >= 0)));
    const heat = new Float32Array(sites.length);
    for (const { t0, n } of recentKicks(time)) {
      const tau = time - t0;
      const src = 1 + ((n * 7 + 2) % COUNT);
      heat[src] = Math.max(heat[src], Math.exp(-tau / 0.22));
      neigh[src].forEach((j) => { heat[j] = Math.max(heat[j], 0.55 * Math.exp(-Math.abs(tau - 0.12) / 0.16) * (tau > 0.04 ? 1 : 0)); });
    }
    env.state.heat = heat;
    // disegno: celle staccate (rientro verso il seme di "gap" px)
    const gap = 2.6;
    const fadeAt = (x, y) => smooth((B - Math.hypot((x - center.x) / 1.08, y - center.y)) / (radius * 0.45));
    ctx.lineJoin = 'round';
    cells.forEach((poly, i) => {
      if (poly.length < 3) return;
      const s = sites[i];
      let cx = 0, cy = 0;
      for (const v of poly) { cx += v.x; cy += v.y; }
      cx /= poly.length; cy /= poly.length;
      const fade = fadeAt(cx, cy);
      if (fade <= 0.01) return;
      const path = new Path2D();
      poly.forEach((v, k) => {
        const dx = s.x - v.x, dy = s.y - v.y, d = Math.hypot(dx, dy) || 1;
        const g = Math.min(gap, d * 0.4);
        const x = v.x + (dx / d) * g, y = v.y + (dy / d) * g;
        if (k === 0) path.moveTo(x, y); else path.lineTo(x, y);
      });
      path.closePath();
      const isHub = i >= 1 && i <= COUNT;
      const isCore = i === 0;
      const isPtr = i === ptrIndex;
      const hot = heat[i];
      // riempimento: le celle degli hub hanno una luce che parte dal seme
      if (isHub || isCore || isPtr || hot > 0.05) {
        const R = Math.max(30, Math.sqrt(poly.reduce((m, v) => Math.max(m, (v.x - s.x) ** 2 + (v.y - s.y) ** 2), 0)));
        const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, R);
        const base = isCore ? (day ? 0.1 : 0.14) + beat.light * 0.08 : isHub ? (day ? 0.09 : 0.12) : isPtr ? 0.1 * p.a : 0;
        const a0 = (base + hot * (day ? 0.32 : 0.42)) * fade;
        g.addColorStop(0, pal.accent(a0 * 1.6));
        g.addColorStop(0.7, pal.ink(a0 * 0.35));
        g.addColorStop(1, pal.ink(a0 * 0.12));
        ctx.fillStyle = g;
        ctx.fill(path);
      } else {
        ctx.fillStyle = day ? pal.hi(0.025 * fade) : pal.deep(0.07 * fade);
        ctx.fill(path);
      }
      // bordo della cella
      const edge = (isHub ? 0.75 : isCore ? 0.55 : isPtr ? 0.5 * p.a + 0.3 : 0.3) + hot * 0.4;
      ctx.strokeStyle = (isHub || hot > 0.3) ? pal.hi(Math.min(1, edge * fade * (day ? 1.1 : 1))) : pal.ink(edge * fade * (day ? 1.1 : 1));
      ctx.lineWidth = isHub || isCore ? 1.2 : 0.8;
      ctx.stroke(path);
      // celle degli hub (e celle accese): curve di livello verso il seme, come una mappa
      if (isHub || hot > 0.2) {
        for (const k of [0.68, 0.4]) {
          ctx.beginPath();
          poly.forEach((v, n) => {
            const x = s.x + (v.x - s.x) * k, y = s.y + (v.y - s.y) * k;
            if (n === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          });
          ctx.closePath();
          ctx.strokeStyle = pal.hi((day ? 0.3 : 0.26) * (0.6 + hot) * fade * (k > 0.5 ? 1 : 0.7));
          ctx.lineWidth = 0.7;
          ctx.stroke();
        }
      }
      if (hot > 0.15) {
        ctx.save();
        ctx.globalCompositeOperation = pal.light;
        ctx.strokeStyle = pal.spark(hot * 0.6 * fade);
        ctx.lineWidth = 1.6;
        ctx.stroke(path);
        ctx.restore();
      }
      // semi: un puntino al centro delle celle libere
      if (!isHub && !isCore && !isPtr) {
        ctx.fillStyle = pal.ink((0.25 + hot * 0.5) * fade);
        ctx.fillRect(s.x - 0.9, s.y - 0.9, 1.8, 1.8);
      }
    });
    // il seme del mouse: un anello sottile
    if (ptrIndex >= 0) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, TAU);
      ctx.strokeStyle = pal.hi(0.7 * p.a);
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  },
});
