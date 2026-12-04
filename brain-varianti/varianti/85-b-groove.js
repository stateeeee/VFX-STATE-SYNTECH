/*
 * 85 · B a tempo (140 BPM)
 * La resa B sincronizzata a un beat trap: sulla cassa le orbite si increspano
 * con un'onda che corre lungo l'ellisse, il nucleo pompa, e gli impulsi verso
 * le sfere partono a tempo (uno per hub, a turno, sugli ottavi).
 */
import { planetOrbit, planetPosition } from '../../src/components/brainGraphAppearance';
import {
  defineVariant, COUNT, TAU, clamp, groove, smooth, sphere, coreLabel, dot, glow,
} from '../kit.js';

const BPM = 140;

function ripplePath(ctx, center, o, kick, time, lane) {
  ctx.beginPath();
  const cos = Math.cos(o.tilt), sin = Math.sin(o.tilt);
  for (let s = 0; s <= 160; s++) {
    const a = (s / 160) * TAU;
    const wave = 1 + kick * 0.05 * Math.sin(a * 9 - time * 10 + lane * 2);
    const x = o.major * Math.cos(a) * wave, y = o.minor * Math.sin(a) * wave;
    const px = center.x + x * cos - y * sin, py = center.y + x * sin + y * cos;
    if (s) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
}

export default defineVariant({
  id: 'b-groove',
  name: 'B · a tempo',
  description: 'Il grafo attuale che suona: a 140 BPM le orbite si increspano sulla cassa, il nucleo pompa e gli impulsi partono a tempo verso gli effetti.',
  tags: ['b evoluta', 'beat', 'orbite'],
  layout(env) {
    const { center, radius, time } = env;
    env.lanes = [0, 1, 2].map((i) => planetOrbit(radius, i));
    env.g = groove(time, BPM);
    const stepLen = env.g.stepLen;
    return Array.from({ length: COUNT }, (_, i) => {
      // ogni hub riceve il suo impulso sull'ottavo (2 step) a lui assegnato, ciclo di 20 ottavi
      const cycle = stepLen * 2 * COUNT;
      const age = ((time - i * stepLen * 2) % cycle + cycle) % cycle;
      const arrive = 0.32;
      const flash = age > arrive ? Math.exp(-(age - arrive) / 0.18) : 0;
      return { ...planetPosition(center, env.lanes[i % 3], time, i, COUNT), flash, pulseAge: age };
    });
  },
  under(env) {
    const { ctx, center, time, pal, lanes, g, hubs } = env;
    lanes.forEach((o, lane) => {
      ripplePath(ctx, center, o, g.kick, time, lane);
      ctx.strokeStyle = pal.ink(0.32 + g.kick * 0.3);
      ctx.lineWidth = 0.9 + g.kick * 0.6;
      ctx.stroke();
    });
    ctx.globalCompositeOperation = pal.light;
    hubs.forEach((h) => {
      const t = h.pulseAge / 0.32;
      if (t >= 1.15) return;
      const u = smooth(Math.min(t, 1));
      const x = center.x + (h.x - center.x) * u, y = center.y + (h.y - center.y) * u;
      const a = 0.9 * smooth(t / 0.12) * (1 - smooth((t - 0.95) / 0.2));
      glow(ctx, x, y, 6, pal.rgb.hi, a * 0.6);
      dot(ctx, x, y, 1.7, pal.spark(a));
    });
  },
  drawCore(env) {
    const { g, hubSize, center, day, ctx, pal } = env;
    const pump = 1 + g.kick * 0.22 - g.snare * 0.05;
    ctx.globalCompositeOperation = pal.light;
    glow(ctx, center.x, center.y, hubSize * 5 * (1 + g.bass * 0.4), pal.rgb.accent, 0.18 + g.kick * 0.3);
    ctx.globalCompositeOperation = 'source-over';
    sphere(ctx, center, hubSize * 1.25 * pump, -1, day, clamp(g.kick, 0, 1));
    coreLabel(env);
  },
});
