/*
 * 88 · B con raggi
 * La resa B più "connessa": dal nucleo parte un raggio sottilissimo verso ogni
 * sfera (il collegamento è sempre visibile), che si ispessisce e si illumina
 * quando l'impulso arriva. Le orbite diventano tratteggi lenti che scorrono.
 */
import {
  drawOrbitPulse, orbitArrival, planetOrbit, planetPosition,
} from '../../src/components/brainGraphAppearance';
import { defineVariant, COUNT, TAU } from '../kit.js';

export default defineVariant({
  id: 'b-raggi',
  name: 'B · raggi',
  description: 'Il grafo attuale con un raggio sempre acceso dal nucleo a ogni effetto, che si illumina quando arriva l’impulso; orbite tratteggiate che scorrono.',
  tags: ['b evoluta', 'minimale', 'connessioni'],
  layout(env) {
    const { center, radius, time } = env;
    env.lanes = [0, 1, 2].map((i) => planetOrbit(radius, i));
    return Array.from({ length: COUNT }, (_, i) => ({
      ...planetPosition(center, env.lanes[i % 3], time, i, COUNT),
      flash: orbitArrival(time, i),
    }));
  },
  under(env) {
    const { ctx, center, time, pal, lanes, hubs } = env;
    lanes.forEach((o, k) => {
      ctx.setLineDash([2, 6]);
      ctx.lineDashOffset = -time * (8 + k * 3);
      ctx.beginPath();
      ctx.ellipse(center.x, center.y, o.major, o.minor, o.tilt, 0, TAU);
      ctx.strokeStyle = pal.ink(0.45);
      ctx.lineWidth = 1;
      ctx.stroke();
    });
    ctx.setLineDash([]);
    hubs.forEach((h) => {
      const f = h.flash;
      const g = ctx.createLinearGradient(center.x, center.y, h.x, h.y);
      g.addColorStop(0, pal.ink(0.05));
      g.addColorStop(1, pal.ink(0.22 + f * 0.6));
      ctx.beginPath();
      ctx.moveTo(center.x, center.y);
      ctx.lineTo(h.x, h.y);
      ctx.strokeStyle = g;
      ctx.lineWidth = 0.6 + f * 1.4;
      ctx.stroke();
    });
    for (let i = 0; i < COUNT; i++) drawOrbitPulse(ctx, center, lanes[i % 3], time, i, COUNT, pal.ink);
  },
});
