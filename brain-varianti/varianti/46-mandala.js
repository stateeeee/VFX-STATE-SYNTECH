/*
 * 46 · Mandala
 * Un mandala inciso a linee sottili: corona graduata, dieci petali a lancia che puntano
 * agli hub, fiore della vita, stella {10/3}, loto interno. Ogni strato gira a una velocità
 * e in un verso diversi, così la simmetria si ricompone di continuo. Respira col groove:
 * la cassa fa sbocciare i petali, il rullante manda un'onda d'anello, l'hi-hat fa correre una luce.
 */
import { defineVariant, clamp, groove, coreBeat, glow, TAU, COUNT } from '../kit.js';

const BPM = 140;
const KICKS = [0, 7, 10];
/** Contatore dell'ultima cassa suonata (per accendere un petalo alla volta). */
function lastKick(time) {
  const stepLen = 60 / BPM / 4;
  for (let s = Math.floor(Math.max(0, time) / stepLen); s >= 0; s--) {
    const k = KICKS.indexOf(s % 16);
    if (k >= 0) return Math.floor(s / 16) * 3 + k;
  }
  return 0;
}

/* tracciati in unità di raggio (costruiti una volta) */
function lancet(r0, r1, w) {
  // petalo a mandorla lungo l'asse X, da r0 a r1, larghezza w
  const p = new Path2D();
  const m = (r0 + r1) / 2;
  p.moveTo(r0, 0);
  p.bezierCurveTo(m - (r1 - r0) * 0.1, -w, m + (r1 - r0) * 0.2, -w * 0.8, r1, 0);
  p.bezierCurveTo(m + (r1 - r0) * 0.2, w * 0.8, m - (r1 - r0) * 0.1, w, r0, 0);
  p.closePath();
  return p;
}
function buildPaths() {
  const ring = (r) => { const p = new Path2D(); p.arc(0, 0, r, 0, TAU); return p; };
  // corona graduata
  const ticks = new Path2D();
  for (let k = 0; k < 120; k++) {
    const a = (k * TAU) / 120;
    const l = k % 12 === 0 ? 0.06 : k % 4 === 0 ? 0.035 : 0.018;
    ticks.moveTo(Math.cos(a) * 1.1, Math.sin(a) * 1.1);
    ticks.lineTo(Math.cos(a) * (1.1 - l), Math.sin(a) * (1.1 - l));
  }
  const crown = new Path2D();
  crown.addPath(ring(1.1)); crown.addPath(ring(1.135));
  // petali a lancia (doppio contorno + nervatura)
  const petals = new Path2D(), petalsIn = new Path2D(), veins = new Path2D();
  const outer = lancet(0.34, 0.9, 0.068), inner = lancet(0.4, 0.83, 0.04);
  for (let i = 0; i < COUNT; i++) {
    const m = new DOMMatrix().rotateSelf((i * 360) / COUNT);
    petals.addPath(outer, m); petalsIn.addPath(inner, m);
    const a = (i * TAU) / COUNT;
    veins.moveTo(Math.cos(a) * 0.42, Math.sin(a) * 0.42);
    veins.lineTo(Math.cos(a) * 0.86, Math.sin(a) * 0.86);
  }
  // petali secondari fra quelli principali (più corti)
  const petals2 = new Path2D();
  const short = lancet(0.46, 0.74, 0.055);
  for (let i = 0; i < COUNT; i++) petals2.addPath(short, new DOMMatrix().rotateSelf(((i + 0.5) * 360) / COUNT));
  // fiore della vita: 20 cerchi sovrapposti
  const flower = new Path2D();
  for (let i = 0; i < 20; i++) {
    const a = (i * TAU) / 20;
    flower.moveTo(Math.cos(a) * 0.58 + 0.23, Math.sin(a) * 0.58);
    flower.arc(Math.cos(a) * 0.58, Math.sin(a) * 0.58, 0.23, 0, TAU);
  }
  // stella {10/3}
  const star = new Path2D();
  for (let k = 0; k <= 10; k++) {
    const a = (((k * 3) % 10) * TAU) / 10;
    if (k === 0) star.moveTo(Math.cos(a) * 0.5, Math.sin(a) * 0.5); else star.lineTo(Math.cos(a) * 0.5, Math.sin(a) * 0.5);
  }
  star.addPath(ring(0.5));
  // loto interno: 16 petali
  const lotus = new Path2D();
  const lp = lancet(0.15, 0.31, 0.045);
  for (let i = 0; i < 16; i++) lotus.addPath(lp, new DOMMatrix().rotateSelf((i * 360) / 16));
  lotus.addPath(ring(0.15));
  // archi spezzati
  const arcs = new Path2D();
  for (let i = 0; i < 5; i++) {
    const a = (i * TAU) / 5;
    arcs.moveTo(Math.cos(a) * 0.68, Math.sin(a) * 0.68);
    arcs.arc(0, 0, 0.68, a, a + 0.62);
  }
  return { ticks, crown, petals, petalsIn, veins, petals2, flower, star, lotus, arcs, guide: ring(0.95) };
}

export default defineVariant({
  id: 'mandala',
  name: 'Mandala',
  description: 'Mandala inciso a strati che girano a velocità diverse e si ricompongono di continuo; i petali sbocciano sulla cassa, il rullante manda un anello.',
  tags: ['geometria', 'simmetria', 'beat'],
  setup: () => ({ P: buildPaths() }),
  layout(env) {
    const { center, radius, time } = env;
    const gv = groove(time, BPM);
    const spin = -Math.PI / 2 + time * 0.045;
    const r = radius * (0.97 + gv.kick * 0.015);
    // la cassa accende un petalo alla volta, in senso orario
    const lit = lastKick(time) % COUNT;
    return Array.from({ length: COUNT }, (_, i) => {
      const a = spin + (i * TAU) / COUNT;
      return { x: center.x + Math.cos(a) * r, y: center.y + Math.sin(a) * r, flash: i === lit ? gv.kick : gv.kick * 0.15 };
    });
  },
  under(env) {
    const { ctx, center, radius, pal, time, hubs } = env;
    const P = env.state.P;
    const gv = groove(time, BPM);
    const beat = coreBeat(time);
    const day = pal.day;
    const spin = -Math.PI / 2 + time * 0.045;
    ctx.translate(center.x, center.y);
    const layer = (rot, scale, draw) => {
      ctx.save();
      ctx.rotate(rot);
      ctx.scale(radius * scale, radius * scale);
      ctx.lineWidth = 1 / (radius * scale);
      draw(radius * scale);
      ctx.restore();
    };
    ctx.globalCompositeOperation = pal.light;
    glow(ctx, 0, 0, radius * 0.62, pal.rgb.accent, day ? 0.03 + beat.light * 0.02 : 0.07 + beat.light * 0.05);
    ctx.globalCompositeOperation = 'source-over';
    // corona graduata (gira lenta al contrario)
    layer(-time * 0.02, 1, (s) => {
      ctx.strokeStyle = pal.ink(day ? 0.22 : 0.2);
      ctx.lineWidth = 0.7 / s; ctx.stroke(P.ticks);
      ctx.strokeStyle = pal.ink(day ? 0.16 : 0.14); ctx.stroke(P.crown);
    });
    // fiore della vita
    layer(-time * 0.07, 1 + gv.bass * 0.012, (s) => {
      ctx.strokeStyle = pal.ink(day ? 0.2 : 0.17);
      ctx.lineWidth = 0.7 / s; ctx.stroke(P.flower);
    });
    // archi spezzati che respirano col basso
    layer(time * 0.16, 1 + gv.bass * 0.03, (s) => {
      ctx.strokeStyle = pal.hi(day ? 0.34 : 0.3);
      ctx.lineWidth = 1.2 / s; ctx.lineCap = 'round'; ctx.stroke(P.arcs);
    });
    // petali secondari
    layer(spin + Math.sin(time * 0.3) * 0.05, 1 + gv.kick * 0.03, (s) => {
      ctx.fillStyle = day ? pal.hi(0.035) : pal.deep(0.1);
      ctx.fill(P.petals2);
      ctx.strokeStyle = pal.ink(day ? 0.24 : 0.2);
      ctx.lineWidth = 0.7 / s; ctx.stroke(P.petals2);
    });
    // petali principali, allineati agli hub, sbocciano sulla cassa
    layer(spin, 1 + gv.kick * 0.045, (s) => {
      // riempimento che si accende verso la punta (vicino all'hub)
      const g = ctx.createRadialGradient(0, 0, 0.3, 0, 0, 0.92);
      g.addColorStop(0, pal.deep(0));
      g.addColorStop(0.55, day ? pal.hi(0.05) : pal.deep(0.2));
      g.addColorStop(1, day ? pal.hi(0.16 + gv.kick * 0.08) : pal.hi(0.16 + gv.kick * 0.1));
      ctx.fillStyle = g;
      ctx.fill(P.petals);
      ctx.strokeStyle = pal.ink(day ? 0.62 : 0.55);
      ctx.lineWidth = 1 / s; ctx.stroke(P.petals);
      ctx.strokeStyle = pal.ink(day ? 0.3 : 0.28);
      ctx.lineWidth = 0.7 / s; ctx.stroke(P.petalsIn); ctx.stroke(P.veins);
    });
    // il petalo appena acceso dalla cassa
    hubs.forEach((h, i) => {
      if ((h.flash ?? 0) < 0.2) return;
      layer(spin + (i * TAU) / COUNT, 1 + gv.kick * 0.045, (s) => {
        ctx.globalCompositeOperation = pal.light;
        ctx.strokeStyle = pal.spark(h.flash * 0.8);
        ctx.lineWidth = 1.6 / s;
        ctx.stroke(lancet(0.34, 0.9, 0.068));
      });
    });
    // stella {10/3}
    layer(time * 0.1, 1, (s) => {
      ctx.strokeStyle = pal.hi(day ? 0.36 : 0.36);
      ctx.lineWidth = 0.8 / s; ctx.stroke(P.star);
    });
    // loto interno
    layer(-time * 0.15, 1 + gv.kick * 0.02, (s) => {
      ctx.fillStyle = day ? pal.hi(0.06) : pal.deep(0.2);
      ctx.fill(P.lotus);
      ctx.strokeStyle = pal.ink(day ? 0.4 : 0.38);
      ctx.lineWidth = 0.75 / s; ctx.stroke(P.lotus);
    });
    // anello di perle: una luce lo percorre a ritmo di hi-hat
    ctx.globalCompositeOperation = pal.light;
    const head = (gv.step % 60);
    for (let k = 0; k < 60; k++) {
      const a = (k * TAU) / 60 + time * 0.03;
      const behind = (head - k + 60) % 60;
      const chase = behind < 8 ? (1 - behind / 8) : 0;
      const r = 0.765 * radius;
      const alpha = (day ? 0.25 : 0.22) + chase * 0.6 * (0.6 + 0.4 * gv.hat);
      ctx.fillStyle = chase > 0.5 ? pal.spark(alpha) : pal.ink(alpha);
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r, Math.sin(a) * r, 1 + chase * 1.2, 0, TAU);
      ctx.fill();
    }
    // onda d'anello sul rullante
    const snareAge = gv.snare > 0.001 ? -Math.log(gv.snare) * 0.16 : 9;
    if (snareAge < 0.7) {
      const k = snareAge / 0.7;
      ctx.beginPath();
      ctx.arc(0, 0, radius * (0.2 + k * 0.95), 0, TAU);
      ctx.strokeStyle = pal.spark((1 - k) ** 2 * (day ? 0.45 : 0.5));
      ctx.lineWidth = 1 + (1 - k) * 2.5;
      ctx.stroke();
    }
  },
});
