/*
 * 87 · B con onda d'urto
 * La resa B, ma invece degli impulsi in linea retta il nucleo, a ogni battito
 * (3,8 s), emette un anello di luce che si espande e si deforma come le orbite;
 * quando l'anello attraversa una sfera, la sfera si accende.
 */
import { drawPlanetOrbit, planetOrbit, planetPosition } from '../../src/components/brainGraphAppearance';
import { defineVariant, COUNT, TAU, smooth } from '../kit.js';

const CYCLE = 3.8;
const START = 0.75;   // l'onda parte all'espansione del nucleo
const TRAVEL = 1.7;   // secondi per arrivare al bordo

export default defineVariant({
  id: 'b-onda',
  name: "B · onda d'urto",
  description: "Il grafo attuale, ma a ogni battito il nucleo emette un anello di luce che si allarga e accende ogni effetto che attraversa.",
  tags: ['b evoluta', 'elegante', 'battito'],
  layout(env) {
    const { center, radius, time } = env;
    env.lanes = [0, 1, 2].map((i) => planetOrbit(radius, i));
    const phase = (time % CYCLE) - START;
    env.wave = phase / TRAVEL; // 0..1 = raggio relativo dell'onda
    const reach = radius * 1.12;
    return Array.from({ length: COUNT }, (_, i) => {
      const p = planetPosition(center, env.lanes[i % 3], time, i, COUNT);
      const d = Math.hypot(p.x - center.x, p.y - center.y) / reach;
      const gap = env.wave - d;
      const flash = gap > -0.02 && gap < 0.5 ? smooth((gap + 0.02) / 0.05) * Math.exp(-Math.max(0, gap) / 0.12) : 0;
      return { ...p, flash };
    });
  },
  under(env) {
    const { ctx, center, radius, pal, lanes, wave } = env;
    for (const o of lanes) drawPlanetOrbit(ctx, center, o, pal.ink);
    if (wave <= 0 || wave >= 1.25) return;
    const r = radius * 1.12 * wave;
    const fade = smooth(wave / 0.08) * (1 - smooth((wave - 0.85) / 0.4));
    ctx.globalCompositeOperation = pal.light;
    // tre anelli concentrici sottili, leggermente schiacciati come la scena
    for (let k = 0; k < 3; k++) {
      const rr = r - k * radius * 0.035;
      if (rr <= 0) continue;
      ctx.beginPath();
      ctx.ellipse(center.x, center.y, rr, rr * 0.86, -0.1, 0, TAU);
      ctx.strokeStyle = k ? pal.ink(0.35 * fade / k) : pal.spark(0.8 * fade);
      ctx.lineWidth = k ? 1 : 1.6;
      ctx.stroke();
    }
    const g = ctx.createRadialGradient(center.x, center.y, Math.max(0, r - radius * 0.25), center.x, center.y, r);
    g.addColorStop(0, `rgba(${pal.rgb.accent},0)`);
    g.addColorStop(1, `rgba(${pal.rgb.accent},${0.12 * fade})`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(center.x, center.y, r, r * 0.86, -0.1, 0, TAU);
    ctx.fill();
  },
});
