/*
 * 01 · Neuroni
 * Dal nucleo partono dieci dendriti organici che ondeggiano piano; ogni hub ha
 * il suo ciuffo di ramificazioni. Sul groove trap (140 BPM) partono potenziali
 * d'azione: un lampo bianco corre lungo il dendrite e fa accendere l'hub.
 */
import {
  defineVariant, TAU, COUNT, clamp, fract, smooth, noise2, seed, dot, glow, quadPoint, groove,
} from '../kit.js';

// Per ogni hub: ramificazioni secondarie (seme fisso).
const BRANCHES = Array.from({ length: COUNT }, (_, i) => Array.from({ length: 7 }, (_, j) => ({
  angle: (seed(i * 31 + j) - 0.5) * 2.4,
  length: 0.16 + seed(i * 31 + j + 7) * 0.22,
  fork: seed(i * 31 + j + 13) > 0.45,
  bend: (seed(i * 31 + j + 21) - 0.5) * 0.9,
})));
const KICKS = [0, 7, 10];

function control(env, hub, i) {
  const { center, time } = env;
  const dx = hub.x - center.x, dy = hub.y - center.y;
  const wobble = noise2(i * 3.1, time * 0.35) * 0.32;
  // Punto di controllo che "respira": il dendrite non è mai una retta.
  return { x: center.x + dx * 0.5 - dy * wobble, y: center.y + dy * 0.5 + dx * wobble };
}

export default defineVariant({
  id: 'neuroni',
  name: 'Neuroni',
  description: 'Dendriti organici dal nucleo agli effetti. Sul groove trap partono impulsi elettrici che accendono gli hub.',
  tags: ['organico', 'beat'],
  layout(env) {
    const { center, radius, time } = env;
    return Array.from({ length: COUNT }, (_, i) => {
      const a = -Math.PI / 2 + (i * TAU) / COUNT + noise2(i, time * 0.12) * 0.18;
      const r = radius * (0.92 + noise2(i + 9, time * 0.2) * 0.1);
      const fire = groove(time - i * 0.045 - 0.3).kick;
      return { x: center.x + Math.cos(a) * r * 1.08, y: center.y + Math.sin(a) * r * 0.82, flash: fire * 0.9 };
    });
  },
  under(env) {
    const { ctx, hubs, pal, time, radius, center } = env;
    const { stepLen } = groove(time);
    ctx.lineCap = 'round';
    hubs.forEach((hub, i) => {
      const c = control(env, hub, i);
      // tronco: più spesso vicino al nucleo, sottile verso l'hub (tre passate)
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.moveTo(center.x, center.y);
        ctx.quadraticCurveTo(c.x, c.y, hub.x, hub.y);
        ctx.strokeStyle = pal.ink([0.08, 0.18, 0.46][k]);
        ctx.lineWidth = [4.2, 2.1, 0.8][k];
        ctx.stroke();
      }
      // ramificazioni attorno all'hub
      BRANCHES[i].forEach((b, j) => {
        const base = Math.atan2(hub.y - c.y, hub.x - c.x) + b.angle;
        const len = radius * b.length * (0.92 + 0.08 * Math.sin(time * 0.8 + j));
        const end = { x: hub.x + Math.cos(base) * len, y: hub.y + Math.sin(base) * len };
        const ctrl = { x: hub.x + Math.cos(base + b.bend) * len * 0.55, y: hub.y + Math.sin(base + b.bend) * len * 0.55 };
        ctx.beginPath();
        ctx.moveTo(hub.x, hub.y);
        ctx.quadraticCurveTo(ctrl.x, ctrl.y, end.x, end.y);
        ctx.strokeStyle = pal.ink(0.26);
        ctx.lineWidth = 0.7;
        ctx.stroke();
        if (b.fork) {
          const fa = base + b.bend * 1.6;
          const fe = { x: end.x + Math.cos(fa) * len * 0.45, y: end.y + Math.sin(fa) * len * 0.45 };
          ctx.beginPath();
          ctx.moveTo(end.x, end.y);
          ctx.lineTo(fe.x, fe.y);
          ctx.strokeStyle = pal.ink(0.17);
          ctx.lineWidth = 0.5;
          ctx.stroke();
          dot(ctx, fe.x, fe.y, 0.9, pal.ink(0.5));
        }
        dot(ctx, end.x, end.y, 1.15, pal.ink(0.62));
      });
      // potenziale d'azione: parte su ogni cassa, sfalsato per hub, arriva ~0,3 s dopo
      const age = (((time - i * 0.045) % (stepLen * 16)) + stepLen * 16) % (stepLen * 16);
      for (const s of KICKS) {
        const t = (age - s * stepLen) / 0.3;
        if (t <= 0 || t >= 1) continue;
        ctx.save();
        ctx.globalCompositeOperation = pal.light;
        for (let tail = 0; tail < 6; tail++) {
          const tt = clamp(t - tail * 0.035, 0, 1);
          const p = quadPoint(center, c, hub, smooth(tt));
          const a = (1 - tail / 6) * Math.sin(t * Math.PI);
          if (tail === 0) glow(ctx, p.x, p.y, 9, pal.rgb.hi, a * 0.6);
          dot(ctx, p.x, p.y, 1.9 - tail * 0.22, pal.spark(a));
        }
        ctx.restore();
      }
    });
    // pulviscolo sinaptico
    for (let k = 0; k < 60; k++) {
      const a = seed(k) * TAU + time * 0.02 * (seed(k + 3) - 0.5);
      const r = radius * (0.3 + seed(k + 5) * 1.25);
      const tw = 0.5 + 0.5 * Math.sin(time * (0.6 + seed(k + 8)) + k);
      dot(ctx, center.x + Math.cos(a) * r * 1.1, center.y + Math.sin(a) * r * 0.85, 0.6 + seed(k + 2) * 0.7,
        pal.ink(0.12 + 0.3 * tw * fract(seed(k + 11) + 0.3)));
    }
  },
});
