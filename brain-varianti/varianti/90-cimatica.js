/*
 * 90 · Cimatica
 * Figure di Chladni: granelli di sabbia su una piastra che vibra si radunano
 * sulle linee nodali. La frequenza cambia a ogni battuta e la sabbia scivola
 * verso la nuova figura; gli hub girano sul bordo della piastra.
 */
import { defineVariant, COUNT, TAU, rng, groove, smooth } from '../kit.js';

const MODES = [[1, 4], [3, 5], [2, 5], [1, 6], [3, 7], [4, 5]];
const GRAINS = 2600;

// Ampiezza di Chladni della piastra quadrata classica (coordinate in [-1,1]),
// ritagliata nel cerchio: cos(nπx)cos(mπy) − cos(mπx)cos(nπy).
function chladni(x, y, [n, m]) {
  const P = Math.PI * 0.5;
  return Math.cos(n * P * x) * Math.cos(m * P * y) - Math.cos(m * P * x) * Math.cos(n * P * y);
}

export default defineVariant({
  id: 'cimatica',
  name: 'Cimatica',
  description: 'Sabbia su una piastra che vibra: i granelli disegnano figure di Chladni che cambiano a ogni battuta, come il suono reso visibile.',
  tags: ['suono', 'particelle', 'geometria'],
  setup(env, old) {
    if (old?.grains) return old;
    const r = rng(7);
    const grains = Array.from({ length: GRAINS }, () => {
      const a = r() * TAU, d = Math.sqrt(r());
      return { x: Math.cos(a) * d, y: Math.sin(a) * d };
    });
    return { grains };
  },
  layout(env) {
    const { center, radius, time } = env;
    const g = groove(time, 140);
    env.g = g;
    return Array.from({ length: COUNT }, (_, i) => {
      const a = -Math.PI / 2 + (i * TAU) / COUNT + time * 0.03;
      return { x: center.x + Math.cos(a) * radius * 1.06, y: center.y + Math.sin(a) * radius * 0.92, flash: g.kick * 0.6 };
    });
  },
  under(env) {
    const { ctx, center, radius, time, pal, state, g } = env;
    const bar = Math.floor(time / ((60 / 140) * 4));
    const mode = MODES[bar % MODES.length];
    const R = radius * 0.98;
    // la piastra
    ctx.beginPath();
    ctx.ellipse(center.x, center.y, R, R * 0.86, 0, 0, TAU);
    ctx.strokeStyle = pal.ink(0.25);
    ctx.lineWidth = 0.8;
    ctx.stroke();
    // i granelli scendono il gradiente di |ampiezza| (verso le linee nodali)
    const dt = Math.min(env.dt, 0.05);
    const shake = 0.012 + g.kick * 0.05;
    const e = 0.01;
    ctx.fillStyle = pal.hi(env.day ? 0.85 : 0.7);
    for (const p of state.grains) {
      if (dt > 0) {
        const v = chladni(p.x, p.y, mode);
        const gx = (Math.abs(chladni(p.x + e, p.y, mode)) - Math.abs(v)) / e;
        const gy = (Math.abs(chladni(p.x, p.y + e, mode)) - Math.abs(v)) / e;
        const step = dt * 0.035;
        p.x += -gx * step + (Math.random() - 0.5) * shake * Math.abs(v);
        p.y += -gy * step + (Math.random() - 0.5) * shake * Math.abs(v);
        const d = Math.hypot(p.x, p.y);
        if (d > 0.98) { p.x *= 0.98 / d; p.y *= 0.98 / d; }
      }
      ctx.fillRect(center.x + p.x * R - 0.7, center.y + p.y * R * 0.86 - 0.7, 1.4, 1.4);
    }
    // luce della vibrazione sulla cassa
    const k = smooth(g.kick);
    if (k > 0.02) {
      ctx.globalCompositeOperation = pal.light;
      ctx.beginPath();
      ctx.ellipse(center.x, center.y, R * (1 + k * 0.02), R * 0.86 * (1 + k * 0.02), 0, 0, TAU);
      ctx.strokeStyle = pal.hi(0.5 * k);
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  },
});
