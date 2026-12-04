/*
 * 54 · Respiro
 * Minimale. Un anello sottile con una ghiera di tacche respira col nucleo
 * (lo stesso ciclo di 3,8 s della resa B); un'onda gira attorno e avvicina e
 * allontana gli hub uno dopo l'altro. Dall'anello agli hub salgono ventagli di
 * linee capillari finissime; a ogni respiro un'eco sottile si allarga e svanisce.
 */
import { defineVariant, TAU, COUNT, clamp, smooth, mix, coreBeat, seed, dot } from '../kit.js';

const CYCLE = 3.8;
const TICKS = 144;
const THREADS = 9; // capillari per hub
const SPREAD = Array.from({ length: COUNT }, (_, i) => Array.from({ length: THREADS }, (_, j) => ({
  off: ((j - (THREADS - 1) / 2) / ((THREADS - 1) / 2)) * (0.26 + seed(i * 13 + j) * 0.05),
  bend: (seed(i * 17 + j + 3) - 0.5) * 0.35,
})));

/** Onda che gira attorno al nucleo in un respiro: 0..1 per l'hub (o l'angolo) dato. */
const wave = (time, a) => 0.5 + 0.5 * Math.sin((time / CYCLE) * TAU - a * 2);
/** Raggio dell'anello che respira. */
function ringRadius(env) {
  const beat = coreBeat(env.time);
  return env.radius * 0.34 * (1 + (beat.scale - 1) * 0.6);
}

export default defineVariant({
  id: 'respiro',
  name: 'Respiro',
  description: "Minimale: un anello con ghiera di tacche respira col nucleo, un'onda avvicina e allontana gli hub, capillari finissimi li legano.",
  tags: ['minimale', 'elegante', 'respiro'],
  layout(env) {
    const { center, radius, time } = env;
    return Array.from({ length: COUNT }, (_, i) => {
      const a = -Math.PI / 2 + (i * TAU) / COUNT + time * 0.018;
      const w = wave(time, a);
      const r = radius * (0.9 + 0.13 * smooth(w));
      return {
        x: center.x + Math.cos(a) * r * 1.12, y: center.y + Math.sin(a) * r * 0.86,
        a, w, flash: Math.pow(w, 6) * 0.45,
      };
    });
  },
  under(env) {
    const { ctx, center, time, pal, hubs, radius } = env;
    const rr = ringRadius(env);
    const beat = coreBeat(time);
    ctx.lineCap = 'round';
    // linea d'orbita degli hub: una curva chiusa sottilissima che passa per tutti
    ctx.beginPath();
    hubs.forEach((h, i) => {
      const n = hubs[(i + 1) % COUNT];
      const m = { x: (h.x + n.x) / 2, y: (h.y + n.y) / 2 };
      if (i === 0) ctx.moveTo((hubs[COUNT - 1].x + h.x) / 2, (hubs[COUNT - 1].y + h.y) / 2);
      ctx.quadraticCurveTo(h.x, h.y, m.x, m.y);
    });
    ctx.strokeStyle = pal.ink(0.13);
    ctx.lineWidth = 0.6;
    ctx.stroke();
    // capillari: da un arco dell'anello all'hub, a ventaglio che converge sull'hub
    hubs.forEach((h, i) => {
      const k = 0.6 + 0.4 * h.w;
      const reach = Math.hypot(h.x - center.x, h.y - center.y) - rr;
      SPREAD[i].forEach((s, j) => {
        const a = h.a + s.off;
        const p0 = { x: center.x + Math.cos(a) * rr, y: center.y + Math.sin(a) * rr };
        // esce radiale dall'anello, entra nell'hub lungo la direzione del nucleo
        const c1 = { x: p0.x + Math.cos(a + s.bend) * reach * 0.45, y: p0.y + Math.sin(a + s.bend) * reach * 0.45 };
        const c2 = { x: h.x - Math.cos(h.a) * reach * 0.4, y: h.y - Math.sin(h.a) * reach * 0.4 };
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y);
        ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, h.x, h.y);
        const edge = 1 - Math.abs(j - (THREADS - 1) / 2) / ((THREADS - 1) / 2);
        ctx.strokeStyle = pal.ink((pal.day ? 0.08 : 0.11) + (pal.day ? 0.16 : 0.22) * edge * k);
        ctx.lineWidth = 0.42;
        ctx.stroke();
        dot(ctx, p0.x, p0.y, 0.75, pal.ink(0.4 * k));
      });
      // filo centrale nucleo → anello, appena accennato
      ctx.beginPath();
      ctx.moveTo(center.x + Math.cos(h.a) * env.coreR * 0.9, center.y + Math.sin(h.a) * env.coreR * 0.9);
      ctx.lineTo(center.x + Math.cos(h.a) * rr, center.y + Math.sin(h.a) * rr);
      ctx.strokeStyle = pal.ink(0.14);
      ctx.lineWidth = 0.5;
      ctx.stroke();
    });
    // l'anello: linea sottile + ghiera di tacche che si allungano sull'onda
    ctx.beginPath();
    ctx.arc(center.x, center.y, rr, 0, TAU);
    ctx.strokeStyle = pal.ink(0.5 + beat.light * 0.2);
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.beginPath();
    for (let k = 0; k < TICKS; k++) {
      const a = (k / TICKS) * TAU - time * 0.018;
      const w = Math.pow(wave(time, a), 3);
      const len = (k % 4 === 0 ? 3.4 : 1.7) + w * 6;
      ctx.moveTo(center.x + Math.cos(a) * (rr + 2.2), center.y + Math.sin(a) * (rr + 2.2));
      ctx.lineTo(center.x + Math.cos(a) * (rr + 2.2 + len), center.y + Math.sin(a) * (rr + 2.2 + len));
    }
    ctx.strokeStyle = pal.ink(pal.day ? 0.42 : 0.5);
    ctx.lineWidth = 0.55;
    ctx.stroke();
    // controanello tratteggiato, fermo, a dare la misura
    ctx.setLineDash([1, 5]);
    ctx.beginPath();
    ctx.arc(center.x, center.y, radius * 0.34 * 0.74, 0, TAU);
    ctx.strokeStyle = pal.ink(0.28);
    ctx.lineWidth = 0.6;
    ctx.stroke();
    ctx.setLineDash([]);
    // eco del respiro: un cerchio sottilissimo che si allarga dopo il picco
    const age = ((time - 0.88) % CYCLE + CYCLE) % CYCLE;
    const p = age / 2.6;
    if (p < 1) {
      ctx.beginPath();
      ctx.ellipse(center.x, center.y, mix(rr, radius * 1.32, smooth(p)) * mix(1, 1.12, p),
        mix(rr, radius * 1.32, smooth(p)) * mix(1, 0.86, p), 0, 0, TAU);
      ctx.strokeStyle = pal.ink(0.3 * (1 - smooth(p)) * smooth(p * 8));
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
    ctx.globalCompositeOperation = pal.light;
    // quando l'onda raggiunge un hub, una goccia di luce sale dal suo capillare centrale
    hubs.forEach((h) => {
      const ph = ((time / CYCLE) * TAU - h.a * 2 - Math.PI / 2) / TAU;
      const p = (ph - Math.floor(ph)) * 2; // due creste per giro
      const u = p - Math.floor(p);
      if (u > 0.42) return;
      const e = smooth(u / 0.42);
      const reach = Math.hypot(h.x - center.x, h.y - center.y) - rr;
      const p0 = { x: center.x + Math.cos(h.a) * rr, y: center.y + Math.sin(h.a) * rr };
      const c1 = { x: p0.x + Math.cos(h.a) * reach * 0.45, y: p0.y + Math.sin(h.a) * reach * 0.45 };
      const c2 = { x: h.x - Math.cos(h.a) * reach * 0.4, y: h.y - Math.sin(h.a) * reach * 0.4 };
      const v = 1 - e, x = v * v * v * p0.x + 3 * v * v * e * c1.x + 3 * v * e * e * c2.x + e * e * e * h.x;
      const y = v * v * v * p0.y + 3 * v * v * e * c1.y + 3 * v * e * e * c2.y + e * e * e * h.y;
      const a = Math.sin(e * Math.PI);
      dot(ctx, x, y, 3.6, pal.hi(0.16 * a));
      dot(ctx, x, y, 1.4, pal.spark(0.85 * a));
    });
    // la cresta dell'onda: un punto di luce che scorre sull'anello
    const crest = (time / CYCLE) * TAU / 2 - Math.PI / 4;
    for (let k = 0; k < 2; k++) {
      const a = crest + k * Math.PI;
      for (let tail = 0; tail < 14; tail++) {
        const b = a - tail * 0.02;
        dot(ctx, center.x + Math.cos(b) * rr, center.y + Math.sin(b) * rr, 1.5 - tail * 0.08,
          pal.spark((1 - tail / 14) * 0.75));
      }
    }
  },
});
