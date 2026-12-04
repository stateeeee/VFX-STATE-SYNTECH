/*
 * 86 · B con lune
 * La resa B, ma ogni sfera ha una sua piccola luna che le gira attorno su
 * un'orbita inclinata (passa davanti e dietro), con una micro-scia.
 * Le mini-sfere di B diventano un sistema solare in miniatura per ogni effetto.
 */
import {
  drawOrbitPulse, drawPlanetOrbit, orbitArrival, planetOrbit, planetPosition,
} from '../../src/components/brainGraphAppearance';
import { defineVariant, defaultHub, COUNT, TAU, seed, dot, sphere } from '../kit.js';

function moon(env, hub, t) {
  const i = hub.index;
  const r = env.hubSize * (1.9 + seed(i) * 0.5);
  const speed = 1.1 + seed(i + 5) * 0.8;
  const a = t * speed * (i % 2 ? 1 : -1) + seed(i + 9) * TAU;
  const tilt = (seed(i + 3) - 0.5) * 1.4;
  const x = Math.cos(a) * r, y = Math.sin(a) * r * 0.36;
  return {
    x: hub.x + x * Math.cos(tilt) - y * Math.sin(tilt),
    y: hub.y + x * Math.sin(tilt) + y * Math.cos(tilt),
    front: Math.sin(a) > 0,
    r, tilt,
  };
}

function drawMoon(env, hub, front) {
  const { ctx, time, pal } = env;
  const m = moon(env, hub, time);
  if (!front) {
    // orbita della luna: ellisse sottilissima attorno all'hub
    ctx.beginPath();
    ctx.ellipse(hub.x, hub.y, m.r, m.r * 0.36, m.tilt, 0, TAU);
    ctx.strokeStyle = pal.ink(0.22);
    ctx.lineWidth = 0.5;
    ctx.stroke();
  }
  if (m.front !== front) return;
  for (let k = 10; k >= 1; k--) {
    const p = moon(env, hub, time - k * 0.03);
    dot(ctx, p.x, p.y, 1.7 - k * 0.13, pal.hi(0.6 - k * 0.055));
  }
  sphere(ctx, m, front ? 2.4 : 1.9, (hub.index + 5) % 10, env.day, 0);
}

export default defineVariant({
  id: 'b-lune',
  name: 'B · lune',
  description: 'Il grafo attuale dove ogni effetto ha una piccola luna che gli gira attorno passando davanti e dietro: dieci sistemi solari in miniatura.',
  tags: ['b evoluta', 'elegante', 'orbite'],
  layout(env) {
    const { center, radius, time } = env;
    env.lanes = [0, 1, 2].map((i) => planetOrbit(radius, i));
    return Array.from({ length: COUNT }, (_, i) => ({
      ...planetPosition(center, env.lanes[i % 3], time, i, COUNT),
      flash: orbitArrival(time, i),
    }));
  },
  under(env) {
    const { ctx, center, time, pal, lanes } = env;
    for (const o of lanes) drawPlanetOrbit(ctx, center, o, pal.ink);
    for (let i = 0; i < COUNT; i++) drawOrbitPulse(ctx, center, lanes[i % 3], time, i, COUNT, pal.ink);
  },
  drawHub(env, hub) {
    drawMoon(env, hub, false);
    defaultHub(env, hub);
    drawMoon(env, hub, true);
  },
});
