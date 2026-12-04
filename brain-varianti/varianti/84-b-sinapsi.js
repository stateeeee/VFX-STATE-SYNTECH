/*
 * 84 · B con sinapsi
 * La resa B, ma quando due sfere si incrociano (sono vicine sullo schermo) fra
 * loro nasce una sinapsi: un arco sottile che si accende con scintille che
 * corrono avanti e indietro, e si spegne quando si allontanano.
 */
import {
  drawOrbitPulse, drawPlanetOrbit, orbitArrival, planetOrbit, planetPosition,
} from '../../src/components/brainGraphAppearance';
import { defineVariant, COUNT, smooth, fract, dot, glow, bendControl, quadPoint } from '../kit.js';

export default defineVariant({
  id: 'b-sinapsi',
  name: 'B · sinapsi',
  description: "Il grafo attuale, ma quando due effetti si incrociano nasce fra loro un arco elettrico con scintille: il cervello che collega le idee.",
  tags: ['b evoluta', 'elegante', 'connessioni'],
  layout(env) {
    const { center, radius, time } = env;
    env.lanes = [0, 1, 2].map((i) => planetOrbit(radius, i));
    return Array.from({ length: COUNT }, (_, i) => ({
      ...planetPosition(center, env.lanes[i % 3], time, i, COUNT),
      flash: orbitArrival(time, i),
    }));
  },
  under(env) {
    const { ctx, center, time, pal, lanes, hubs, radius } = env;
    for (const o of lanes) drawPlanetOrbit(ctx, center, o, pal.ink);
    const reach = radius * 0.62;
    ctx.lineCap = 'round';
    for (let a = 0; a < COUNT; a++) {
      for (let b = a + 1; b < COUNT; b++) {
        const A = hubs[a], B = hubs[b];
        const d = Math.hypot(A.x - B.x, A.y - B.y);
        const k = smooth(1 - d / reach);
        if (k <= 0.01) continue;
        const c = bendControl(A, B, 0.22 * Math.sin(time * 0.7 + a + b));
        ctx.beginPath();
        ctx.moveTo(A.x, A.y);
        ctx.quadraticCurveTo(c.x, c.y, B.x, B.y);
        ctx.strokeStyle = pal.hi(0.55 * k);
        ctx.lineWidth = 0.5 + 1.1 * k;
        ctx.stroke();
        ctx.save();
        ctx.globalCompositeOperation = pal.light;
        for (let s = 0; s < 3; s++) {
          const t = fract(time * (0.5 + s * 0.17) + s * 0.33 + a * 0.1);
          const u = s % 2 ? 1 - t : t;
          const p = quadPoint(A, c, B, u);
          const alpha = k * Math.sin(t * Math.PI);
          glow(ctx, p.x, p.y, 6, pal.rgb.hi, alpha * 0.5);
          dot(ctx, p.x, p.y, 1.3, pal.spark(alpha));
        }
        ctx.restore();
      }
    }
    for (let i = 0; i < COUNT; i++) drawOrbitPulse(ctx, center, lanes[i % 3], time, i, COUNT, pal.ink);
  },
});
