/*
 * 02 · Nuvola 3D
 * Una sfera di ~1000 particelle (spirale di Fibonacci) ruota in prospettiva vera.
 * I dieci hub stanno sulla superficie, passano davanti e dietro al nucleo
 * (profondità ordinata), e ognuno accende la nuvola attorno a sé.
 * Il mouse inclina la sfera.
 */
import { defineVariant, fibonacciSphere, rotate, project, clamp, dot, glow, coreBeat, groove, noise2, TAU, COUNT } from '../kit.js';

const CLOUD = fibonacciSphere(1000);
// Direzioni degli hub: anello inclinato che sale e scende (come la "sfera" dello Studio).
const HUB_DIRS = Array.from({ length: COUNT }, (_, i) => {
  const a = (i * TAU) / COUNT;
  const lat = 0.5 * Math.sin(a * 3 + 0.62);
  return [Math.cos(a) * Math.cos(lat), Math.sin(lat), Math.sin(a) * Math.cos(lat)];
});
const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
// Per ogni particella: hub più vicino e distanza (per l'alone di prossimità).
const AFFINITY = CLOUD.map((p) => {
  let best = 0, d = 9;
  HUB_DIRS.forEach((h, i) => { const k = near(p, h); if (k < d) { d = k; best = i; } });
  return { hub: best, d };
});
// Le 9 particelle più vicine a ogni hub: il suo "ciuffo" di sinapsi.
const NEIGHBOURS = HUB_DIRS.map((h) => CLOUD.map((p, k) => ({ k, d: near(p, h) }))
  .sort((a, b) => a.d - b.d).slice(1, 10).map((n) => n.k));

export default defineVariant({
  id: 'nuvola-3d',
  name: 'Nuvola 3D',
  description: 'Sfera di 1000 particelle viva (la superficie ondeggia col groove) in prospettiva reale. Gli effetti girano davanti e dietro al nucleo; il mouse inclina la sfera.',
  tags: ['3d', 'particelle', 'interattivo'],
  setup: () => ({ tiltX: 0, tiltY: 0 }),
  layout(env) {
    const { center, radius, time, pointer, state, interactive } = env;
    const tx = interactive && pointer.active ? clamp((pointer.y - center.y) / radius, -1, 1) * 0.5 : 0;
    const ty = interactive && pointer.active ? clamp((pointer.x - center.x) / radius, -1, 1) * 0.5 : 0;
    state.tiltX += (tx - state.tiltX) * 0.06 * env.steps;
    state.tiltY += (ty - state.tiltY) * 0.06 * env.steps;
    state.rot = [0.32 + state.tiltX, time * 0.16 + state.tiltY, -0.12];
    return HUB_DIRS.map((d) => {
      const p = project(rotate(d, ...state.rot), center, radius * 0.94);
      return {
        x: p.x, y: p.y, depth: p.depth,
        scale: 0.78 + 0.32 * (p.depth + 1) / 2,
        alpha: 0.5 + 0.5 * clamp((p.depth + 1) / 1.4, 0, 1),
        labelAlpha: 0.45 + 0.55 * clamp((p.depth + 0.6) / 1.2, 0, 1),
      };
    });
  },
  under(env) {
    const { ctx, center, radius, state, pal, time, hubs } = env;
    const beat = coreBeat(time);
    const g = groove(time, 140);
    const pts = CLOUD.map((p, k) => {
      const heatNear = clamp(1 - AFFINITY[k].d / 0.42, 0, 1);
      const swell = 1 + 0.045 * noise2(p[0] * 2.3 + time * 0.4, p[1] * 2.3 + p[2] * 1.7) + g.bass * 0.05 * heatNear;
      const q = project(rotate([p[0] * swell, p[1] * swell, p[2] * swell], ...state.rot), center, radius * 0.94);
      return { ...q, k };
    });
    const screen = pts.slice();
    pts.sort((a, b) => a.depth - b.depth);
    ctx.globalCompositeOperation = pal.light;
    // anelli di "latitudine" leggerissimi per dare volume
    for (const lat of [-0.6, 0, 0.6]) {
      ctx.beginPath();
      for (let s = 0; s <= 64; s++) {
        const a = (s / 64) * TAU;
        const r = Math.cos(lat);
        const q = project(rotate([Math.cos(a) * r, Math.sin(lat), Math.sin(a) * r], ...state.rot), center, radius * 0.94);
        if (s === 0) ctx.moveTo(q.x, q.y); else ctx.lineTo(q.x, q.y);
      }
      ctx.strokeStyle = pal.ink(0.08);
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
    for (const q of pts) {
      const aff = AFFINITY[q.k];
      const front = clamp((q.depth + 1) / 2, 0, 1);
      const heat = clamp(1 - aff.d / 0.42, 0, 1) * (0.6 + 0.4 * (hubs[aff.hub].flash ?? 0));
      const shimmer = 0.75 + 0.25 * Math.sin(time * 2 + q.k * 0.7);
      const a = (0.10 + 0.55 * front) * shimmer + heat * 0.35;
      dot(ctx, q.x, q.y, (0.55 + 0.9 * front + heat * 0.6) * (1 + (beat.scale - 1) * 0.6), heat > 0.4 ? pal.hi(a) : pal.ink(a));
    }
    // ciuffi di sinapsi: ogni hub si collega alle sue particelle più vicine
    hubs.forEach((h, i) => {
      const f = clamp((h.depth + 1) / 2, 0, 1);
      for (const k of NEIGHBOURS[i]) {
        const q = screen[k];
        ctx.beginPath();
        ctx.moveTo(h.x, h.y);
        ctx.lineTo(q.x, q.y);
        ctx.strokeStyle = pal.hi(0.10 + 0.32 * f);
        ctx.lineWidth = 0.5;
        ctx.stroke();
      }
    });
    // raggi nucleo → hub, più accesi davanti
    hubs.forEach((h) => {
      const f = clamp((h.depth + 1) / 2, 0, 1);
      ctx.beginPath();
      ctx.moveTo(center.x, center.y);
      ctx.lineTo(h.x, h.y);
      ctx.strokeStyle = pal.ink(0.06 + 0.22 * f);
      ctx.lineWidth = 0.6 + f * 0.5;
      ctx.stroke();
    });
    glow(ctx, center.x, center.y, radius * 0.5, pal.rgb.accent, 0.10 + beat.light * 0.12);
  },
});
