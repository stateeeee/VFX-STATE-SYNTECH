/*
 * 65 · Timeline
 * Una timeline di montaggio arrotolata attorno al nucleo: cinque tracce
 * concentriche (V3·V2·V1 fuori, A1·A2 dentro) con clip, miniature e forme d'onda.
 * La testina gira una volta ogni quattro battute (le tacche del righello sono i
 * quarti); gli hub sono i clip attivi e si accendono quando la testina li legge.
 */
import { defineVariant, TAU, COUNT, clamp, rng, noise2, groove, fract } from '../kit.js';

const BPM = 140;
const LOOP = (60 / BPM) * 16;          // 4 battute = un giro di testina
const TRACKS = [
  { name: 'A2', r: 0.42, audio: true },
  { name: 'A1', r: 0.555, audio: true },
  { name: 'V1', r: 0.69, audio: false },
  { name: 'V2', r: 0.825, audio: false },
  { name: 'V3', r: 0.96, audio: false },
];
const HEADER = -Math.PI / 2;            // colonna delle intestazioni di traccia (fissa, in alto)
const HEADER_HALF = 0.13;
// traccia di ogni hub: vicini su tracce diverse, come strati di un montaggio
const HUB_TRACK = [4, 2, 0, 3, 1, 4, 2, 0, 3, 1];
const HUB_SPAN = 0.2;                   // mezza ampiezza del clip attivo (radianti)
const hubLocal = (i) => (i + 0.5) * TAU / COUNT;

// Clip di contorno per traccia (angoli locali della timeline), senza sovrapporsi ai clip attivi.
const CLIPS = TRACKS.map((tr, k) => {
  const rand = rng(17 + k * 31);
  const busy = [];
  HUB_TRACK.forEach((t, i) => { if (t === k) busy.push([hubLocal(i) - HUB_SPAN - 0.03, hubLocal(i) + HUB_SPAN + 0.03]); });
  const out = [];
  let a = rand() * 0.4;
  while (a < TAU - 0.1) {
    const len = 0.22 + rand() * 0.6;
    let a0 = a, a1 = Math.min(a + len, TAU - 0.02);
    // ritaglia attorno ai clip attivi
    for (const [b0, b1] of busy) {
      if (a1 > b0 && a0 < b1) { if (a0 < b0) a1 = b0; else a0 = b1; }
    }
    if (a1 - a0 > 0.08) out.push({ a0, a1, tone: rand(), seed: rand() * 100 });
    a += len + 0.03 + rand() * (tr.audio ? 0.08 : 0.2);
  }
  return out;
});

const scroll = (time) => time * 0.028; // la timeline scorre piano sotto la testina
const headAngle = (time) => HEADER + fract(time / LOOP) * TAU;
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Settore anulare di un clip (angoli assoluti). */
function clipPath(ctx, c, r, h, a0, a1) {
  ctx.beginPath();
  ctx.arc(c.x, c.y, r + h / 2, a0, a1);
  ctx.arc(c.x, c.y, r - h / 2, a1, a0, true);
  ctx.closePath();
}
/** Quanto un angolo è dentro la colonna delle intestazioni (0 fuori, 1 dentro). */
const inHeader = (a) => clamp(1 - (Math.abs(wrapPi(a - HEADER)) - HEADER_HALF) / 0.12, 0, 1);

export default defineVariant({
  id: 'timeline',
  name: 'Timeline',
  description: "Una timeline di montaggio arrotolata attorno al nucleo: tracce video e audio concentriche, clip con miniature e forme d'onda, e una testina che legge i clip-effetto a tempo.",
  tags: ['cinema', 'montaggio', 'beat'],
  layout(env) {
    const { center, radius, time } = env;
    const head = headAngle(time);
    return Array.from({ length: COUNT }, (_, i) => {
      const a = hubLocal(i) + scroll(time);
      const r = radius * TRACKS[HUB_TRACK[i]].r;
      // da quanto la testina ha superato il clip (0..TAU)
      const since = ((head - a) % TAU + TAU) % TAU;
      const read = since < HUB_SPAN * 2 ? 1 : Math.exp(-(since - HUB_SPAN * 2) / 0.5);
      return { x: center.x + Math.cos(a) * r, y: center.y + Math.sin(a) * r, a, flash: read * 0.85, read };
    });
  },
  under(env) {
    const { ctx, center: c, radius: R, time, pal, day, hubs, coreR } = env;
    const g = groove(time, BPM);
    const off = scroll(time);
    const head = headAngle(time);
    const H = R * 0.105; // spessore della traccia

    // scia della testina: settore conico che sfuma dietro di lei
    const cg = ctx.createConicGradient(head - 1.2, c.x, c.y);
    cg.addColorStop(0, pal.accent(0));
    cg.addColorStop(1.2 / TAU, pal.accent(day ? 0.08 : 0.11));
    cg.addColorStop(1.2 / TAU + 0.0001, pal.accent(0));
    cg.addColorStop(1, pal.accent(0));
    ctx.globalCompositeOperation = pal.light;
    ctx.beginPath();
    ctx.arc(c.x, c.y, R * 1.03, 0, TAU);
    ctx.arc(c.x, c.y, coreR * 1.05, 0, TAU, true);
    ctx.fillStyle = cg;
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';

    TRACKS.forEach((tr, k) => {
      const r = R * tr.r;
      // binario della traccia
      ctx.beginPath();
      ctx.arc(c.x, c.y, r, HEADER + HEADER_HALF, HEADER - HEADER_HALF + TAU);
      ctx.strokeStyle = pal.ink(day ? 0.12 : 0.1);
      ctx.lineWidth = H;
      ctx.stroke();
      // clip di contorno
      for (const clip of CLIPS[k]) {
        const a0 = clip.a0 + off, a1 = clip.a1 + off;
        const mid = (a0 + a1) / 2;
        const hide = Math.max(inHeader(a0), inHeader(a1), inHeader(mid));
        const vis = 1 - hide;
        if (vis <= 0.02) continue;
        const sinceHead = ((head - a0) % TAU + TAU) % TAU;
        const playing = sinceHead < a1 - a0 ? 1 : 0;
        ctx.globalAlpha = vis;
        clipPath(ctx, c, r, H * 0.86, a0, a1);
        const base = tr.audio ? 0.16 + clip.tone * 0.1 : 0.22 + clip.tone * 0.16;
        ctx.fillStyle = pal.deep((day ? base * 1.2 : base) + playing * 0.1);
        ctx.fill();
        ctx.strokeStyle = pal.ink(day ? 0.45 : 0.4);
        ctx.lineWidth = 0.6;
        ctx.stroke();
        if (!tr.audio) {
          // barra del nome del clip (bordo esterno) e tagli delle miniature
          ctx.beginPath();
          ctx.arc(c.x, c.y, r + H * 0.32, a0 + 0.01, a1 - 0.01);
          ctx.strokeStyle = pal.ink(day ? 0.38 : 0.3);
          ctx.lineWidth = H * 0.12;
          ctx.stroke();
          ctx.beginPath();
          const step = 0.075;
          for (let a = a0 + step; a < a1 - 0.02; a += step) {
            ctx.moveTo(c.x + Math.cos(a) * (r - H * 0.43), c.y + Math.sin(a) * (r - H * 0.43));
            ctx.lineTo(c.x + Math.cos(a) * (r + H * 0.25), c.y + Math.sin(a) * (r + H * 0.25));
          }
          ctx.strokeStyle = pal.ink(day ? 0.18 : 0.16);
          ctx.lineWidth = 0.5;
          ctx.stroke();
        } else {
          // forma d'onda radiale: statica, ma respira col basso dove la testina sta leggendo
          ctx.beginPath();
          const step = 0.014;
          for (let a = a0 + 0.01; a < a1 - 0.01; a += step) {
            const local = a - off;
            let amp = 0.25 + 0.75 * Math.abs(noise2(local * 9 + clip.seed, k)) ** 0.8;
            const near = Math.exp(-(wrapPi(a - head) ** 2) / 0.02);
            amp *= 1 + near * g.bass * 0.5;
            const hh = H * 0.36 * clamp(amp, 0, 1.3);
            ctx.moveTo(c.x + Math.cos(a) * (r - hh), c.y + Math.sin(a) * (r - hh));
            ctx.lineTo(c.x + Math.cos(a) * (r + hh), c.y + Math.sin(a) * (r + hh));
          }
          ctx.strokeStyle = pal.hi(day ? 0.55 : 0.45);
          ctx.lineWidth = 0.7;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    });
    // separatore video | audio
    ctx.beginPath();
    ctx.arc(c.x, c.y, R * (TRACKS[1].r + TRACKS[2].r) / 2, HEADER + HEADER_HALF, HEADER - HEADER_HALF + TAU);
    ctx.strokeStyle = pal.ink(day ? 0.3 : 0.26);
    ctx.lineWidth = 0.7;
    ctx.stroke();

    // clip attivi = gli hub: più accesi, bordo pieno, si illuminano quando la testina li legge
    hubs.forEach((hub, i) => {
      const tr = TRACKS[HUB_TRACK[i]];
      const r = R * tr.r;
      const a0 = hub.a - HUB_SPAN, a1 = hub.a + HUB_SPAN;
      clipPath(ctx, c, r, H * 0.9, a0, a1);
      ctx.fillStyle = pal.accent((day ? 0.36 : 0.34) + hub.read * 0.3);
      ctx.fill();
      ctx.strokeStyle = pal.hi((day ? 0.75 : 0.6) + hub.read * 0.3);
      ctx.lineWidth = 0.9;
      ctx.stroke();
      // maniglie di trim alle estremità
      for (const [a, s] of [[a0, 1], [a1, -1]]) {
        ctx.beginPath();
        ctx.arc(c.x, c.y, r, a, a + s * 0.03, s < 0);
        ctx.strokeStyle = pal.spark(day ? 0.85 : 0.8);
        ctx.lineWidth = H * 0.9;
        ctx.stroke();
      }
    });

    // righello esterno: una tacca per quarto, numeri di battuta
    const rr = R * 1.06;
    ctx.beginPath();
    ctx.arc(c.x, c.y, rr, 0, TAU);
    ctx.strokeStyle = pal.ink(day ? 0.3 : 0.24);
    ctx.lineWidth = 0.6;
    ctx.stroke();
    ctx.beginPath();
    for (let q = 0; q < 64; q++) {
      const a = HEADER + (q / 64) * TAU;
      const len = q % 16 === 0 ? 9 : q % 4 === 0 ? 5 : 2.5;
      ctx.moveTo(c.x + Math.cos(a) * rr, c.y + Math.sin(a) * rr);
      ctx.lineTo(c.x + Math.cos(a) * (rr - len), c.y + Math.sin(a) * (rr - len));
    }
    ctx.strokeStyle = pal.ink(day ? 0.45 : 0.38);
    ctx.lineWidth = 0.6;
    ctx.stroke();

    // intestazioni di traccia nella colonna fissa
    const fs = clamp(R * 0.036, 6.5, 8.5);
    ctx.font = `600 ${fs}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    TRACKS.forEach((tr) => {
      ctx.fillStyle = pal.ink(day ? 0.62 : 0.55);
      ctx.fillText(tr.name, c.x, c.y - R * tr.r);
    });
  },
  over(env) {
    const { ctx, center: c, radius: R, time, pal, day, coreR } = env;
    const g = groove(time, BPM);
    const head = headAngle(time);
    // testina: linea accento con la "bandierina" sul righello
    const x0 = c.x + Math.cos(head) * coreR * 0.95, y0 = c.y + Math.sin(head) * coreR * 0.95;
    const x1 = c.x + Math.cos(head) * R * 1.1, y1 = c.y + Math.sin(head) * R * 1.1;
    ctx.globalCompositeOperation = pal.light;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.strokeStyle = pal.accent(0.25 + g.kick * 0.25);
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.strokeStyle = pal.spark(0.95);
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.save();
    ctx.translate(x1, y1);
    ctx.rotate(head + Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(-4.5, -6);
    ctx.lineTo(4.5, -6);
    ctx.lineTo(4.5, -1);
    ctx.lineTo(0, 4);
    ctx.lineTo(-4.5, -1);
    ctx.closePath();
    ctx.fillStyle = pal.spark(day ? 0.95 : 0.9);
    ctx.fill();
    ctx.restore();
    // timecode a 24 fps sopra il nucleo
    const f = Math.floor(time * 24);
    const tc = `${String(Math.floor(f / 86400) % 100).padStart(2, '0')}:${String(Math.floor(f / 1440) % 60).padStart(2, '0')}:${String(Math.floor(f / 24) % 60).padStart(2, '0')}:${String(f % 24).padStart(2, '0')}`;
    ctx.font = `600 ${clamp(R * 0.04, 7, 9)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = pal.halo;
    ctx.strokeText(tc, c.x, c.y - coreR * 0.62);
    ctx.fillStyle = pal.ink(0.9);
    ctx.fillText(tc, c.x, c.y - coreR * 0.62);
  },
});
