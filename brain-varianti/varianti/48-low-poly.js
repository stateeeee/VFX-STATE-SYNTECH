/*
 * 48 · Low-poly
 * Una lastra di cristallo sfaccettato: triangolazione di Delaunay attorno al nucleo, con gli
 * hub sui vertici. Ogni faccetta ha la sua inclinazione e riflette una luce che gira piano,
 * così la superficie luccica faccetta per faccetta. Sulla cassa un'onda di riflessi parte
 * da un hub; sull'hi-hat qualche faccetta scintilla.
 */
import { defineVariant, clamp, smooth, mix, noise2, fbm, rng, groove, seed, TAU, COUNT } from '../kit.js';

const BPM = 140;
const KICKS = [0, 7, 10];
const DISC = 1.36;
const ASPECT = 1.14;

function recentKicks(time, lookback = 1.2) {
  const stepLen = 60 / BPM / 4;
  const now = Math.floor(Math.max(0, time) / stepLen);
  const out = [];
  for (let s = now; s >= 0 && (now - s) * stepLen <= lookback + stepLen; s--) {
    const k = KICKS.indexOf(s % 16);
    if (k >= 0) out.push({ t0: s * stepLen, n: Math.floor(s / 16) * 3 + k });
  }
  return out;
}

/** Triangolazione di Delaunay (Bowyer-Watson). pts = [{x,y}] → [[i,j,k]]. */
function delaunay(pts) {
  const big = 50;
  const all = [...pts, { x: -big, y: -big }, { x: big, y: -big }, { x: 0, y: big }];
  const n = pts.length;
  const circum = (a, b, c) => {
    const A = all[a], B = all[b], C = all[c];
    const d = 2 * (A.x * (B.y - C.y) + B.x * (C.y - A.y) + C.x * (A.y - B.y));
    const ux = ((A.x ** 2 + A.y ** 2) * (B.y - C.y) + (B.x ** 2 + B.y ** 2) * (C.y - A.y) + (C.x ** 2 + C.y ** 2) * (A.y - B.y)) / d;
    const uy = ((A.x ** 2 + A.y ** 2) * (C.x - B.x) + (B.x ** 2 + B.y ** 2) * (A.x - C.x) + (C.x ** 2 + C.y ** 2) * (B.x - A.x)) / d;
    return { x: ux, y: uy, r2: (A.x - ux) ** 2 + (A.y - uy) ** 2 };
  };
  let tris = [{ v: [n, n + 1, n + 2], c: circum(n, n + 1, n + 2) }];
  for (let i = 0; i < n; i++) {
    const p = all[i];
    const bad = [], keep = [];
    for (const t of tris) ((p.x - t.c.x) ** 2 + (p.y - t.c.y) ** 2 < t.c.r2 ? bad : keep).push(t);
    const edges = new Map();
    for (const t of bad) {
      for (let e = 0; e < 3; e++) {
        const a = t.v[e], b = t.v[(e + 1) % 3];
        const k = a < b ? `${a}_${b}` : `${b}_${a}`;
        edges.set(k, edges.has(k) ? null : [a, b]);
      }
    }
    for (const e of edges.values()) if (e) keep.push({ v: [e[0], e[1], i], c: circum(e[0], e[1], i) });
    tris = keep;
  }
  return tris.filter((t) => t.v.every((i) => i < n)).map((t) => t.v);
}

export default defineVariant({
  id: 'low-poly',
  name: 'Low-poly',
  description: "Cristallo sfaccettato (Delaunay) con gli hub sui vertici: ogni faccetta riflette una luce che gira, e sulla cassa un'onda di riflessi parte da un hub.",
  tags: ['geometria', 'cristallo', 'beat'],
  setup() {
    const r = rng(48);
    const pts = [{ x: 0, y: 0, kind: 'core' }];
    for (let i = 0; i < COUNT; i++) {
      const a = -Math.PI / 2 + (i * TAU) / COUNT + (seed(i + 4) - 0.5) * 0.12;
      const d = 0.84 + (seed(i + 9) - 0.5) * 0.12;
      pts.push({ x: Math.cos(a) * d * 1.06, y: Math.sin(a) * d * 0.94, kind: 'hub' });
    }
    // bordo: un anello irregolare di vertici
    for (let k = 0; k < 30; k++) {
      const a = (k * TAU) / 30 + (r() - 0.5) * 0.1;
      const d = DISC * (0.96 + r() * 0.08);
      pts.push({ x: Math.cos(a) * d * ASPECT, y: Math.sin(a) * d, kind: 'edge' });
    }
    // interno: punti a distanza minima, più fitti verso il centro
    let tries = 0;
    while (pts.length < 175 && tries++ < 8000) {
      const a = r() * TAU, d = Math.pow(r(), 0.62) * DISC * 0.93;
      const p = { x: Math.cos(a) * d * ASPECT, y: Math.sin(a) * d, kind: 'free' };
      const min = 0.09 + 0.09 * (d / DISC);
      if (Math.hypot(p.x, p.y) < 0.2) continue;
      if (pts.every((q) => Math.hypot(q.x - p.x, q.y - p.y) > (q.kind === 'hub' ? 0.14 : min))) pts.push(p);
    }
    pts.forEach((p, i) => { p.h = fbm(p.x * 1.8 + 3, p.y * 1.8 - 2, 3) * 0.55 + (seed(i * 3 + 1) - 0.5) * 0.35; p.ph = seed(i + 77) * 50; });
    const tris = delaunay(pts);
    return { pts, tris, cur: pts.map(() => ({ x: 0, y: 0, z: 0 })) };
  },
  layout(env) {
    const { center, radius, time, state } = env;
    const rot = time * 0.018;
    const c = Math.cos(rot), s = Math.sin(rot);
    // posizioni correnti: rotazione lentissima + piccolo respiro di ogni vertice
    state.pts.forEach((p, i) => {
      const j = p.kind === 'core' ? 0 : p.kind === 'edge' ? 0.012 : 0.022;
      const x = p.x + noise2(p.ph, time * 0.25) * j;
      const y = p.y + noise2(p.ph + 13, time * 0.25) * j;
      const q = state.cur[i];
      q.x = center.x + (x * c - y * s) * radius;
      q.y = center.y + (x * s + y * c) * radius;
      q.z = p.h + noise2(p.ph + 40, time * 0.18) * 0.18;
    });
    return Array.from({ length: COUNT }, (_, i) => ({ x: state.cur[i + 1].x, y: state.cur[i + 1].y }));
  },
  under(env) {
    const { ctx, center, radius, pal, time, state } = env;
    const day = pal.day;
    const gv = groove(time, BPM);
    const P = state.cur;
    // luce che gira (azimut) e oscilla (altezza)
    const az = time * 0.35, el = 0.75 + 0.15 * Math.sin(time * 0.23);
    const L = [Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el)];
    const H = (() => { const v = [L[0], L[1], L[2] + 1]; const n = Math.hypot(...v); return v.map((c) => c / n); })();
    const waves = recentKicks(time).map(({ t0, n }) => {
      const src = P[1 + ((n * 3 + 7) % COUNT)];
      const tau = time - t0;
      return { x: src.x, y: src.y, r: tau * radius * 1.9, life: Math.exp(-tau / 0.5) };
    });
    const lo = day ? [139, 92, 246] : [76, 29, 149];
    const hi = day ? [97, 48, 156] : [221, 200, 255];
    const edges = new Path2D();
    const glints = [];
    const hatStep = Math.floor(time / (60 / BPM / 2));
    state.tris.forEach((t, k) => {
      const A = P[t[0]], B = P[t[1]], C = P[t[2]];
      const cx = (A.x + B.x + C.x) / 3, cy = (A.y + B.y + C.y) / 3;
      const dc = Math.hypot((cx - center.x) / ASPECT, cy - center.y) / radius;
      const fade = smooth((DISC - dc) / 0.5);
      if (fade <= 0.01) return;
      // normale della faccetta (z amplificata per inclinazioni marcate)
      const ux = (B.x - A.x) / radius, uy = (B.y - A.y) / radius, uz = (B.z - A.z) * 0.45;
      const vx = (C.x - A.x) / radius, vy = (C.y - A.y) / radius, vz = (C.z - A.z) * 0.45;
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      const diff = clamp(nx * L[0] + ny * L[1] + nz * L[2], 0, 1);
      const spec = Math.pow(clamp(nx * H[0] + ny * H[1] + nz * H[2], 0, 1), 28);
      let wave = 0;
      for (const w of waves) wave = Math.max(wave, w.life * Math.exp(-Math.abs(Math.hypot(cx - w.x, cy - w.y) - w.r) / 14));
      const tw = seed(k * 13 + hatStep) > 0.965 ? gv.hat : 0; // scintilla sull'hi-hat
      const shade = clamp(diff * diff * 0.85 + spec * 0.9 + wave * 0.5 + tw * 0.6, 0, 1);
      const m = (i) => Math.round(mix(lo[i], hi[i], shade));
      const a = (day ? 0.04 + shade * 0.32 : 0.06 + shade * 0.5) * fade;
      ctx.beginPath();
      ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.lineTo(C.x, C.y); ctx.closePath();
      ctx.fillStyle = `rgba(${m(0)},${m(1)},${m(2)},${a})`;
      ctx.fill();
      edges.moveTo(A.x, A.y); edges.lineTo(B.x, B.y); edges.lineTo(C.x, C.y); edges.lineTo(A.x, A.y);
      if (spec + wave * 0.7 + tw > 0.55) glints.push({ A, B, C, s: clamp(spec + wave * 0.7 + tw, 0, 1.4) * fade });
    });
    ctx.lineJoin = 'round';
    ctx.strokeStyle = pal.ink(day ? 0.2 : 0.2);
    ctx.lineWidth = 0.6;
    ctx.stroke(edges);
    // riflessi: lo spigolo della faccetta più illuminata si accende
    ctx.globalCompositeOperation = pal.light;
    for (const g of glints) {
      ctx.beginPath();
      ctx.moveTo(g.A.x, g.A.y); ctx.lineTo(g.B.x, g.B.y); ctx.lineTo(g.C.x, g.C.y); ctx.closePath();
      ctx.strokeStyle = pal.spark(clamp(g.s - 0.4, 0, 1) * (day ? 0.7 : 0.75));
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // vertici liberi: piccoli punti luce
    for (let i = 11; i < P.length; i++) {
      const p = P[i];
      const dc = Math.hypot((p.x - center.x) / ASPECT, p.y - center.y) / radius;
      const f = smooth((DISC - dc) / 0.45);
      if (f < 0.05) continue;
      ctx.fillStyle = pal.hi((day ? 0.35 : 0.3) * f);
      ctx.fillRect(p.x - 0.8, p.y - 0.8, 1.6, 1.6);
    }
  },
});
