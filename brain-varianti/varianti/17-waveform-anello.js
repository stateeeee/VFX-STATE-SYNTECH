/*
 * 17 · Waveform ad anello
 * La forma d'onda del "brano" (8 battute del groove trap) avvolta attorno al
 * nucleo come nei player dei DJ: scorre sotto la testina fissa in alto, la
 * parte già suonata è accesa, quella in arrivo è tenue; vicino alla testina
 * l'onda si ingrandisce e l'anello pompa sulla cassa. Gli hub stanno sull'anello
 * e si accendono quando passano sotto la testina.
 */
import { defineVariant, TAU, COUNT, clamp, fract, noise2, groove } from '../kit.js';

const BPM = 140;
const STEP = 60 / BPM / 4;
const BARS = 8;
const WINDOW = STEP * 16 * BARS; // secondi di brano su un giro intero
const SAMPLES = 300;

/** Ampiezza (0..~1.6) del brano all'istante tau: colpi del groove + grana "audio". */
function amplitude(tau) {
  const g = groove(Math.max(0, tau), BPM);
  const grain = 0.62 + 0.38 * Math.abs(noise2(tau * 47, 3.7)) + 0.12 * noise2(tau * 160, 1.1);
  return (0.16 + 0.8 * g.kick + 0.6 * g.snare + 0.2 * g.hat + 0.32 * g.bass) * grain;
}

/** Angolo (0 = testina in alto, positivo in senso orario) di un istante del brano. */
const angleOf = (tau, t) => (fract((tau - t) / WINDOW + 0.5) - 0.5) * TAU;

export default defineVariant({
  id: 'waveform-anello',
  name: 'Waveform ad anello',
  description: 'La forma d\'onda del brano avvolta in un anello che scorre sotto la testina come in un player da DJ, pompa sulla cassa e accende gli hub che passano sotto la testina.',
  tags: ['audio', 'player', 'beat'],
  layout(env) {
    const { center, radius, time } = env;
    const g = groove(time, BPM);
    const ring = radius * 0.74 * (1 + g.kick * 0.035);
    env.wf = { g, ring };
    return Array.from({ length: COUNT }, (_, i) => {
      // ogni hub è "ancorato" a un istante del brano: gira con la forma d'onda
      const phi = angleOf((i * WINDOW) / COUNT, time);
      const a = phi - Math.PI / 2;
      const hit = Math.exp(-((phi / 0.11) ** 2));
      return {
        x: center.x + Math.cos(a) * ring, y: center.y + Math.sin(a) * ring,
        flash: clamp(hit + g.kick * 0.12, 0, 1), scale: 1 + hit * 0.22,
      };
    });
  },
  under(env) {
    const { ctx, center, radius, pal, time, day } = env;
    const { g, ring } = env.wf;
    const cx = center.x, cy = center.y;
    const outerLen = radius * 0.1, innerLen = radius * 0.23;
    const played = new Path2D(), coming = new Path2D();
    const width = ((TAU * ring) / SAMPLES) * 0.55;
    // campioni fissi nel tempo del brano: la forma non "trema", ruota e basta
    const first = Math.floor((time - WINDOW / 2) / (WINDOW / SAMPLES));
    for (let k = 0; k < SAMPLES; k++) {
      const tau = (first + k) * (WINDOW / SAMPLES);
      const phi = angleOf(tau, time);
      const lens = 1 + 0.55 * Math.exp(-((phi / 0.38) ** 2)); // ingrandimento vicino alla testina
      const seam = 0.3 + 0.7 * Math.cos(phi / 2) ** 2; // in basso l'onda si quieta (giuntura del giro)
      const amp = amplitude(tau) * lens * seam;
      const a = phi - Math.PI / 2;
      const c = Math.cos(a), s = Math.sin(a);
      const path = phi < 0 ? played : coming;
      path.moveTo(cx + c * (ring - innerLen * amp), cy + s * (ring - innerLen * amp));
      path.lineTo(cx + c * (ring + outerLen * amp), cy + s * (ring + outerLen * amp));
    }
    ctx.lineCap = 'round';
    ctx.globalCompositeOperation = pal.light;
    if (!day) { ctx.lineWidth = width * 2.6; ctx.strokeStyle = pal.accent(0.08); ctx.stroke(played); }
    ctx.lineWidth = width;
    ctx.strokeStyle = pal.ink(day ? 0.3 : 0.26);
    ctx.stroke(coming);
    const grad = ctx.createRadialGradient(cx, cy, ring - innerLen * 1.4, cx, cy, ring + outerLen * 1.4);
    grad.addColorStop(0, pal.deep(day ? 0.7 : 0.8));
    grad.addColorStop(0.6, pal.ink(0.9));
    grad.addColorStop(1, pal.spark(1));
    ctx.strokeStyle = grad;
    ctx.stroke(played);
    // linea di mezzeria dell'anello
    ctx.beginPath(); ctx.arc(cx, cy, ring, 0, TAU);
    ctx.lineWidth = 0.7; ctx.strokeStyle = pal.hi(day ? 0.35 : 0.25); ctx.stroke();
    // tacche di battuta e di beat che girano col brano
    const ticks = new Path2D(), bars = new Path2D();
    const beatLen = STEP * 4;
    const b0 = Math.ceil((time - WINDOW / 2) / beatLen);
    for (let b = b0; b < b0 + BARS * 4; b++) {
      const a = angleOf(b * beatLen, time) - Math.PI / 2;
      const isBar = b % 4 === 0;
      const r0 = ring + outerLen * 1.75, r1 = r0 + (isBar ? radius * 0.05 : radius * 0.02);
      (isBar ? bars : ticks).moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      (isBar ? bars : ticks).lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineWidth = 0.8; ctx.strokeStyle = pal.ink(0.22); ctx.stroke(ticks);
    ctx.lineWidth = 1.2; ctx.strokeStyle = pal.ink(0.45); ctx.stroke(bars);
    ctx.beginPath(); ctx.arc(cx, cy, ring + outerLen * 1.75, 0, TAU);
    ctx.lineWidth = 0.5; ctx.strokeStyle = pal.ink(0.12); ctx.stroke();
    // anello interno di avanzamento del giro (8 battute)
    const prog = fract(time / WINDOW);
    const pr = ring - innerLen * 1.75;
    ctx.beginPath(); ctx.arc(cx, cy, pr, 0, TAU);
    ctx.lineWidth = 0.6; ctx.strokeStyle = pal.ink(0.12); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, cy, pr, -Math.PI / 2, -Math.PI / 2 + prog * TAU);
    ctx.lineWidth = 1.4; ctx.strokeStyle = pal.hi(day ? 0.6 : 0.5); ctx.stroke();
    // testina fissa in alto: filo luminoso + triangolino
    ctx.globalCompositeOperation = pal.light;
    const top = ring + outerLen * 1.75 + radius * 0.07, bottom = ring - innerLen * 1.7;
    const head = ctx.createLinearGradient(cx, cy - top, cx, cy - bottom);
    head.addColorStop(0, pal.spark(0));
    head.addColorStop(0.3, pal.spark(0.95));
    head.addColorStop(1, pal.spark(0));
    ctx.fillStyle = head;
    ctx.fillRect(cx - 0.8, cy - top, 1.6, top - bottom);
    const hg = ctx.createRadialGradient(cx, cy - ring, 0, cx, cy - ring, radius * 0.12);
    hg.addColorStop(0, pal.hi(0.3 + g.kick * 0.35));
    hg.addColorStop(1, pal.hi(0));
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.arc(cx, cy - ring, radius * 0.12, 0, TAU); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy - top - 6); ctx.lineTo(cx + 5, cy - top - 6); ctx.lineTo(cx, cy - top + 1); ctx.closePath();
    ctx.fillStyle = pal.spark(0.9); ctx.fill();
  },
});
