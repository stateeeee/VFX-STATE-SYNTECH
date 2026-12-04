/*
 * 43 · Geodesica
 * Una cupola geodetica (icosaedro suddiviso in frequenza 3) ruota in prospettiva vera:
 * gli spigoli davanti sono più luminosi e spessi, quelli dietro quasi spariscono.
 * I dieci hub sono i vertici "a cinque" dell'icosaedro; sulla cassa del groove trap
 * un'onda di luce parte da un hub e corre lungo gli spigoli, vertice dopo vertice.
 */
import { defineVariant, rotate, project, clamp, mix, glow, groove, coreBeat, TAU } from '../kit.js';

const FREQ = 3;
const BPM = 140;
const KICKS = [0, 7, 10];
const HOPS = 4; // quanti salti fa l'onda prima di spegnersi
const HOP_RATE = 7.5; // salti al secondo

/* ── costruzione dell'icosfera: icosaedro con i poli sull'asse Y ── */
function icosahedron() {
  const v = [[0, -1, 0]];
  const lat = Math.atan(0.5);
  for (let i = 0; i < 5; i++) {
    const a = (i * TAU) / 5;
    v.push([Math.cos(a) * Math.cos(lat), -Math.sin(lat), Math.sin(a) * Math.cos(lat)]);
  }
  for (let i = 0; i < 5; i++) {
    const a = (i * TAU) / 5 + TAU / 10;
    v.push([Math.cos(a) * Math.cos(lat), Math.sin(lat), Math.sin(a) * Math.cos(lat)]);
  }
  v.push([0, 1, 0]);
  const f = [];
  for (let i = 0; i < 5; i++) {
    const u = 1 + i, un = 1 + ((i + 1) % 5), l = 6 + i, ln = 6 + ((i + 1) % 5);
    f.push([0, u, un], [u, l, un], [un, l, ln], [11, ln, l]);
  }
  return { v, f };
}
function geodesic() {
  const ico = icosahedron();
  const verts = [];
  const index = new Map();
  const add = (p) => {
    const n = Math.hypot(...p);
    const q = p.map((c) => c / n);
    const key = q.map((c) => Math.round(c * 1e4)).join(',');
    if (!index.has(key)) { index.set(key, verts.length); verts.push(q); }
    return index.get(key);
  };
  const edges = new Map();
  const edge = (a, b) => { const k = a < b ? `${a}_${b}` : `${b}_${a}`; if (!edges.has(k)) edges.set(k, [Math.min(a, b), Math.max(a, b)]); };
  for (const [A, B, C] of ico.f) {
    const [a, b, c] = [ico.v[A], ico.v[B], ico.v[C]];
    const grid = [];
    for (let i = 0; i <= FREQ; i++) {
      grid[i] = [];
      for (let j = 0; j <= FREQ - i; j++) {
        const k = FREQ - i - j;
        grid[i][j] = add([0, 1, 2].map((d) => (a[d] * k + b[d] * i + c[d] * j) / FREQ));
      }
    }
    for (let i = 0; i <= FREQ; i++) {
      for (let j = 0; j <= FREQ - i; j++) {
        if (i + j < FREQ) { edge(grid[i][j], grid[i + 1][j]); edge(grid[i][j], grid[i][j + 1]); edge(grid[i + 1][j], grid[i][j + 1]); }
      }
    }
  }
  // i 10 vertici degli anelli dell'icosaedro (non i poli) sono gli hub
  const hubs = ico.v.slice(1, 11).map((p) => add(p));
  return { verts, edges: [...edges.values()], hubs };
}
const GEO = geodesic();
const ICO = icosahedron();
const ICO_EDGES = (() => {
  const m = new Map();
  for (const [a, b, c] of ICO.f) for (const [u, v] of [[a, b], [b, c], [c, a]]) m.set(`${Math.min(u, v)}_${Math.max(u, v)}`, [u, v]);
  return [...m.values()];
})();
const NEIGH = GEO.verts.map(() => []);
GEO.edges.forEach(([a, b]) => { NEIGH[a].push(b); NEIGH[b].push(a); });
// distanza in salti da ogni hub a ogni vertice (onda lungo gli spigoli)
const HOP = GEO.hubs.map((src) => {
  const d = new Array(GEO.verts.length).fill(99);
  d[src] = 0;
  const queue = [src];
  while (queue.length) {
    const u = queue.shift();
    for (const n of NEIGH[u]) if (d[n] > d[u] + 1) { d[n] = d[u] + 1; queue.push(n); }
  }
  return d;
});
// ordine degli hub nel layout: alternati fra i due anelli, così il giro è regolare
const HUB_ORDER = [0, 5, 1, 6, 2, 7, 3, 8, 4, 9];

/** Le casse recenti del groove: [{ t0, n }] (n = contatore globale delle casse). */
function recentKicks(time, lookback = 1.4) {
  const stepLen = 60 / BPM / 4;
  const now = Math.floor(Math.max(0, time) / stepLen);
  const out = [];
  for (let s = now; s >= 0 && (now - s) * stepLen <= lookback + stepLen; s--) {
    const k = KICKS.indexOf(s % 16);
    if (k >= 0) out.push({ t0: s * stepLen, n: Math.floor(s / 16) * 3 + k });
  }
  return out;
}
const sourceHub = (n) => (n * 7 + 3) % 10;

export default defineVariant({
  id: 'geodesica',
  name: 'Geodesica',
  description: "Cupola geodetica wireframe in prospettiva vera: sulla cassa un'onda di luce parte da un hub e corre di vertice in vertice lungo gli spigoli.",
  tags: ['3d', 'wireframe', 'beat'],
  setup(env) {
    const size = 64;
    const sprite = env.ctx.canvas.ownerDocument.createElement('canvas');
    sprite.width = sprite.height = size;
    const g = sprite.getContext('2d');
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, env.pal.spark(1));
    grad.addColorStop(0.18, env.pal.hi(0.75));
    grad.addColorStop(0.5, env.pal.hi(0.16));
    grad.addColorStop(1, env.pal.hi(0));
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return { sprite, proj: [] };
  },
  layout(env) {
    const { center, radius, time, state } = env;
    const tilt = 0.16 + 0.06 * Math.sin(time * 0.21);
    state.rot = [tilt, time * 0.13, -0.1 + 0.05 * Math.sin(time * 0.17)];
    const R = radius * 0.98;
    state.proj = GEO.verts.map((p) => project(rotate(p, ...state.rot), center, R, 3.6));
    // lampi degli hub: sorgente dell'onda (forte) o raggiunti dall'onda (lievi)
    const flash = new Array(10).fill(0);
    for (const { t0, n } of recentKicks(time)) {
      const tau = time - t0;
      const src = sourceHub(n);
      flash[src] = Math.max(flash[src], Math.exp(-tau / 0.16));
      const front = tau * HOP_RATE;
      GEO.hubs.forEach((v, h) => {
        const d = HOP[src][v];
        if (h !== src && d <= HOPS) flash[h] = Math.max(flash[h], 0.55 * Math.exp(-Math.abs(front - d) * 2.2) * (1 - d / (HOPS + 1)));
      });
    }
    state.flash = flash;
    return HUB_ORDER.map((h, i) => {
      const q = state.proj[GEO.hubs[h]];
      const f = clamp((q.depth + 1) / 2, 0, 1);
      return {
        x: q.x, y: q.y, depth: q.depth, hubIndex: h,
        scale: 0.74 + 0.4 * f,
        alpha: 0.42 + 0.58 * f,
        flash: flash[h] * (0.4 + 0.6 * f),
        labelAlpha: 0.38 + 0.62 * clamp((q.depth + 0.5) / 1.1, 0, 1),
        i,
      };
    });
  },
  under(env) {
    const { ctx, center, radius, pal, time, state } = env;
    const P = state.proj;
    const beat = coreBeat(time);
    const gv = groove(time, BPM);
    // alone interno della cupola (un solo gradiente)
    ctx.globalCompositeOperation = pal.light;
    glow(ctx, center.x, center.y, radius * 0.9, pal.rgb.accent, pal.day ? 0.03 + beat.light * 0.02 : 0.09 + beat.light * 0.06);
    ctx.globalCompositeOperation = 'source-over';
    // nucleo cristallino: icosaedro piccolo che gira al contrario, respira col basso
    const inner = radius * (0.34 + 0.025 * gv.bass);
    const rotIn = [0.5 + time * 0.07, -time * 0.21, 0.3];
    const IP = ICO.v.map((p) => project(rotate(p, ...rotIn), center, inner, 3.6));
    ctx.beginPath();
    for (const [a, b] of ICO_EDGES) { ctx.moveTo(IP[a].x, IP[a].y); ctx.lineTo(IP[b].x, IP[b].y); }
    ctx.strokeStyle = pal.hi(pal.day ? 0.22 : 0.2);
    ctx.lineWidth = 0.7;
    ctx.stroke();
    // raggi dal centro ai vertici del piccolo icosaedro
    ctx.beginPath();
    for (const q of IP) { ctx.moveTo(center.x, center.y); ctx.lineTo(q.x, q.y); }
    ctx.strokeStyle = pal.ink(0.06);
    ctx.stroke();
    // spigoli: 8 fasce di profondità, ciascuna un solo tracciato
    const BANDS = 8;
    const paths = Array.from({ length: BANDS }, () => new Path2D());
    for (const [a, b] of GEO.edges) {
      const z = (P[a].depth + P[b].depth) / 2;
      const k = clamp(Math.floor(((z + 1) / 2) * BANDS), 0, BANDS - 1);
      paths[k].moveTo(P[a].x, P[a].y);
      paths[k].lineTo(P[b].x, P[b].y);
    }
    ctx.lineCap = 'round';
    const lift = gv.snare * 0.12;
    for (let k = 0; k < BANDS; k++) {
      const f = (k + 0.5) / BANDS;
      const a = (pal.day ? mix(0.05, 0.62, f ** 1.6) : mix(0.035, 0.66, f ** 1.7)) + lift * f;
      ctx.strokeStyle = f > 0.6 ? pal.hi(a) : pal.ink(a);
      ctx.lineWidth = mix(0.45, 1.25, f);
      ctx.stroke(paths[k]);
    }
    // vertici: puntini, più grandi davanti
    for (let v = 0; v < P.length; v++) {
      const q = P[v];
      const f = clamp((q.depth + 1) / 2, 0, 1);
      if (f < 0.25) continue;
      ctx.fillStyle = pal.ink(0.15 + 0.6 * f * f);
      const r = 0.5 + 1.1 * f * f;
      ctx.fillRect(q.x - r, q.y - r, r * 2, r * 2);
    }
    // onde lungo gli spigoli (una per cassa recente)
    ctx.globalCompositeOperation = pal.light;
    const S = state.sprite;
    for (const { t0, n } of recentKicks(time)) {
      const tau = time - t0;
      const front = tau * HOP_RATE;
      if (front > HOPS + 1.5) continue;
      const hop = HOP[sourceHub(n)];
      for (const [a0, b0] of GEO.edges) {
        let a = a0, b = b0;
        if (hop[a] > hop[b]) [a, b] = [b, a];
        const d = hop[a];
        if (d >= HOPS || hop[b] !== d + 1) continue;
        const p = front - d;
        const fade = 1 - d / HOPS;
        const qa = P[a], qb = P[b];
        const z = clamp(((qa.depth + qb.depth) / 2 + 1) / 2, 0, 1);
        const vis = fade * (0.25 + 0.75 * z);
        // spigolo appena percorso: resta acceso un attimo
        if (p > 0) {
          const tail = p >= 1 ? Math.exp(-(p - 1) * 1.6) : 1;
          const e = Math.min(1, p);
          ctx.beginPath();
          ctx.moveTo(qa.x, qa.y);
          ctx.lineTo(mix(qa.x, qb.x, e), mix(qa.y, qb.y, e));
          ctx.strokeStyle = pal.spark(0.55 * vis * tail);
          ctx.lineWidth = 1.1 + z * 0.6;
          ctx.stroke();
        }
        // la testa dell'impulso
        if (p > 0 && p < 1) {
          const x = mix(qa.x, qb.x, p), y = mix(qa.y, qb.y, p);
          const s = (7 + 9 * z) * (0.6 + 0.4 * fade);
          ctx.globalAlpha = Math.min(1, vis * 1.1);
          ctx.drawImage(S, x - s, y - s, s * 2, s * 2);
          ctx.globalAlpha = 1;
        }
      }
    }
  },
});
