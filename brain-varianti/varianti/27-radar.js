/*
 * 27 · Radar
 * Uno schermo radar centrato sul nucleo: anelli di distanza, tacche di rotta e un
 * braccio che spazza con una scia conica (un giro ogni due battute del groove).
 * Quando il braccio colpisce un hub nasce un blip: lampo, eco che si allarga e
 * traccia che sfuma fino al giro dopo. Sulla cassa parte un "ping" sonar.
 */
import { defineVariant, TAU, COUNT, seed, noise2, dot, glow, groove } from '../kit.js';

const BPM = 140;
const PERIOD = (60 / BPM) * 8; // un giro = 2 battute
const TRAIL = 1.15; // ampiezza della scia (rad)

// posizioni polari degli hub (frazioni del raggio radar), lontane dal nucleo
const POLAR = Array.from({ length: COUNT }, (_, i) => ({
  a: -Math.PI / 2 + (i * TAU) / COUNT + (seed(i + 3) - 0.5) * 0.35,
  d: 0.55 + seed(i + 17) * 0.38,
}));
// rumore di fondo (clutter): piccoli echi fissi
const CLUTTER = Array.from({ length: 70 }, (_, k) => ({
  a: seed(k * 3.3) * TAU, d: 0.2 + seed(k * 7.1) * 0.85, s: 0.5 + seed(k * 1.7) * 1.1,
}));

const sweepAngle = (t) => (t / PERIOD) * TAU - Math.PI / 2;
/** Secondi trascorsi da quando il braccio è passato sull'angolo a. */
function since(t, a) {
  const d = ((sweepAngle(t) - a) % TAU + TAU) % TAU;
  return (d / TAU) * PERIOD;
}

export default defineVariant({
  id: 'radar',
  name: 'Radar',
  description: 'Schermo radar sul nucleo: il braccio spazza a tempo con una scia conica e ogni effetto colpito risponde con un blip e un\'eco.',
  tags: ['tech', 'hud', 'beat'],
  layout(env) {
    const { center, radius, time } = env;
    const R = radius * 1.06;
    return POLAR.map((p, i) => {
      const a = p.a + noise2(i * 2.1, time * 0.05) * 0.06;
      const d = p.d + noise2(i + 11, time * 0.08) * 0.03;
      const age = since(time, a);
      return {
        x: center.x + Math.cos(a) * R * d, y: center.y + Math.sin(a) * R * d,
        flash: Math.exp(-age / 0.22), age, polarA: a,
        alpha: 0.72 + 0.28 * Math.exp(-age / 1.4),
        labelAlpha: 0.75 + 0.25 * Math.exp(-age / 1.4),
      };
    });
  },
  under(env) {
    const { ctx, center, radius, coreR, hubs, pal, time, day } = env;
    const R = radius * 1.06;
    const g = groove(time, BPM);
    const sw = sweepAngle(time);
    // disco di fondo appena velato
    const bg = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, R);
    bg.addColorStop(0, pal.deep(day ? 0.05 : 0.12)); bg.addColorStop(1, pal.deep(day ? 0.015 : 0.03));
    dot(ctx, center.x, center.y, R, bg);
    // anelli di distanza
    for (let k = 1; k <= 4; k++) {
      ctx.beginPath(); ctx.arc(center.x, center.y, (R * k) / 4, 0, TAU);
      ctx.strokeStyle = pal.ink(k === 4 ? 0.5 + g.kick * 0.2 : 0.17); ctx.lineWidth = k === 4 ? 1.1 : 0.7; ctx.stroke();
    }
    // croce e diagonali tratteggiate
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      ctx.moveTo(center.x + Math.cos(a) * coreR * 0.9, center.y + Math.sin(a) * coreR * 0.9);
      ctx.lineTo(center.x + Math.cos(a) * R, center.y + Math.sin(a) * R);
    }
    ctx.strokeStyle = pal.ink(0.14); ctx.lineWidth = 0.7; ctx.stroke();
    ctx.setLineDash([2, 5]);
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + (k * Math.PI) / 2;
      ctx.moveTo(center.x + Math.cos(a) * coreR * 0.9, center.y + Math.sin(a) * coreR * 0.9);
      ctx.lineTo(center.x + Math.cos(a) * R, center.y + Math.sin(a) * R);
    }
    ctx.strokeStyle = pal.ink(0.1); ctx.stroke();
    ctx.setLineDash([]);
    // tacche di rotta sul bordo (ogni 5°, lunghe ogni 30°)
    ctx.beginPath();
    for (let k = 0; k < 72; k++) {
      const a = (k * TAU) / 72 - Math.PI / 2;
      const l = k % 6 === 0 ? 9 : k % 2 === 0 ? 5 : 3;
      ctx.moveTo(center.x + Math.cos(a) * R, center.y + Math.sin(a) * R);
      ctx.lineTo(center.x + Math.cos(a) * (R + l), center.y + Math.sin(a) * (R + l));
    }
    ctx.strokeStyle = pal.ink(0.42); ctx.lineWidth = 0.8; ctx.stroke();
    ctx.font = '500 8px "JetBrains Mono", monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = pal.ink(0.55);
    for (const [deg, a] of [['000', -Math.PI / 2], ['090', 0], ['180', Math.PI / 2], ['270', Math.PI]]) {
      ctx.fillText(deg, center.x + Math.cos(a) * (R + 18), center.y + Math.sin(a) * (R + 18));
    }
    // ping sonar sulla cassa
    const stepLen = g.stepLen;
    const kickAge = -Math.log(Math.max(g.kick, 1e-4)) * 0.11; // inverso dell'inviluppo (decay 0,11 s)
    if (g.kick > 0.005) {
      const pr = coreR + (kickAge / (stepLen * 6)) * (R - coreR);
      if (pr < R) {
        ctx.beginPath(); ctx.arc(center.x, center.y, pr, 0, TAU);
        ctx.strokeStyle = pal.hi((day ? 0.35 : 0.25) * (1 - pr / R)); ctx.lineWidth = 1.2; ctx.stroke();
      }
    }
    // scia conica del braccio
    ctx.globalCompositeOperation = pal.light;
    const cone = ctx.createConicGradient(sw - TRAIL, center.x, center.y);
    const f = TRAIL / TAU;
    cone.addColorStop(0, pal.accent(0));
    cone.addColorStop(f * 0.6, pal.accent(day ? 0.05 : 0.06));
    cone.addColorStop(f * 0.97, pal.hi(day ? 0.2 : 0.22));
    cone.addColorStop(f, pal.hi(day ? 0.26 : 0.3));
    cone.addColorStop(Math.min(1, f + 0.001), pal.accent(0));
    cone.addColorStop(1, pal.accent(0));
    dot(ctx, center.x, center.y, R, cone);
    // echi di fondo: si accendono quando il braccio passa e sfumano
    for (const c of CLUTTER) {
      const age = since(time, c.a);
      const a = Math.exp(-age / 0.9) * (0.25 + 0.5 * seed(c.a * 10));
      if (a < 0.02) continue;
      dot(ctx, center.x + Math.cos(c.a) * R * c.d, center.y + Math.sin(c.a) * R * c.d, c.s, pal.hi(a));
    }
    // braccio
    const tip = { x: center.x + Math.cos(sw) * R, y: center.y + Math.sin(sw) * R };
    const arm = ctx.createLinearGradient(center.x, center.y, tip.x, tip.y);
    arm.addColorStop(0, pal.spark(0.15)); arm.addColorStop(1, pal.spark(0.95));
    ctx.beginPath(); ctx.moveTo(center.x + Math.cos(sw) * coreR * 0.6, center.y + Math.sin(sw) * coreR * 0.6); ctx.lineTo(tip.x, tip.y);
    ctx.strokeStyle = arm; ctx.lineWidth = 1.4; ctx.stroke();
    glow(ctx, tip.x, tip.y, 10, pal.rgb.hi, 0.6);
    // blip degli hub: eco che si allarga e anello di traccia
    hubs.forEach((hb) => {
      const age = hb.age;
      if (age < 1.1) {
        const rr = env.hubSize + age * 34;
        ctx.beginPath(); ctx.arc(hb.x, hb.y, rr, 0, TAU);
        ctx.strokeStyle = pal.hi((day ? 0.6 : 0.55) * (1 - age / 1.1)); ctx.lineWidth = 1; ctx.stroke();
      }
      glow(ctx, hb.x, hb.y, env.hubSize * 5, pal.rgb.hi, 0.12 + 0.45 * Math.exp(-age / 0.5));
    });
    ctx.globalCompositeOperation = 'source-over';
    // tacca di bersaglio fissa attorno agli hub (quadratino d'angolo)
    hubs.forEach((hb) => {
      const s = env.hubSize + 5, c = 3.5;
      const a = 0.3 + 0.5 * Math.exp(-hb.age / 1.2);
      ctx.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        ctx.moveTo(hb.x + sx * s, hb.y + sy * (s - c)); ctx.lineTo(hb.x + sx * s, hb.y + sy * s); ctx.lineTo(hb.x + sx * (s - c), hb.y + sy * s);
      }
      ctx.strokeStyle = pal.ink(a); ctx.lineWidth = 0.9; ctx.stroke();
    });
  },
});
