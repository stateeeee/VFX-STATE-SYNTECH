/*
 * 83 · B con scie di luce
 * La resa B approvata (tre orbite ellittiche, ciclo 15,2 s, impulsi dal nucleo),
 * ma ogni sfera lascia dietro di sé una scia di luce che si assottiglia lungo
 * l'orbita, come una lunga esposizione. Le orbite restano appena accennate.
 */
import {
  drawOrbitPulse, orbitArrival, planetOrbit, planetPosition,
} from '../../src/components/brainGraphAppearance';
import { defineVariant, COUNT, TAU } from '../kit.js';

const TRAIL = 34;      // campioni della scia
const SPAN = 1.9;      // secondi di scia

export default defineVariant({
  id: 'b-scie',
  name: 'B · scie di luce',
  description: "Il grafo attuale con una lunga scia luminosa dietro ogni sfera, come una foto a lunga esposizione. Orbite appena accennate.",
  tags: ['b evoluta', 'elegante', 'orbite'],
  layout(env) {
    const { center, radius, time } = env;
    const lanes = [0, 1, 2].map((i) => planetOrbit(radius, i));
    env.lanes = lanes;
    return Array.from({ length: COUNT }, (_, i) => ({
      ...planetPosition(center, lanes[i % 3], time, i, COUNT),
      flash: orbitArrival(time, i),
    }));
  },
  under(env) {
    const { ctx, center, time, pal, lanes } = env;
    for (const o of lanes) {
      ctx.beginPath();
      ctx.ellipse(center.x, center.y, o.major, o.minor, o.tilt, 0, TAU);
      ctx.strokeStyle = pal.ink(0.16);
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
    ctx.lineCap = 'round';
    ctx.globalCompositeOperation = pal.light;
    for (let i = 0; i < COUNT; i++) {
      const lane = lanes[i % 3];
      let prev = planetPosition(center, lane, time, i, COUNT);
      for (let k = 1; k <= TRAIL; k++) {
        const p = planetPosition(center, lane, time - (k / TRAIL) * SPAN, i, COUNT);
        const f = 1 - k / TRAIL;
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(p.x, p.y);
        ctx.strokeStyle = k < 4 ? pal.spark(0.55 * f) : pal.hi(0.5 * f * f);
        ctx.lineWidth = 0.6 + 2.6 * f * f;
        ctx.stroke();
        prev = p;
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < COUNT; i++) drawOrbitPulse(ctx, center, lanes[i % 3], time, i, COUNT, pal.ink);
  },
});
