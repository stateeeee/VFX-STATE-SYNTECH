/*
 * 15 · Lissajous
 * Un oscilloscopio a fosfori in modalità X/Y: una curva di Lissajous che ogni
 * 4 battute si trasforma nella successiva (3:2 → 4:3 → 5:4 → 2:1…), con la
 * persistenza del fosforo (copie che svaniscono) e il pennello luminoso che la
 * ripercorre. Gli hub corrono sulla curva; il centro resta libero per il nucleo.
 */
import { defineVariant, TAU, COUNT, clamp, fract, mix, smooth, groove } from '../kit.js';

const BPM = 140;
const STEP = 60 / BPM / 4;
const PERIOD = STEP * 16 * 4; // una figura ogni 4 battute
const RATIOS = [[3, 2], [4, 3], [5, 4], [2, 1], [3, 4], [5, 2]];
const SAMPLES = 520;
const HOLE = 0.2; // frazione di raggio lasciata libera attorno al nucleo
const GHOSTS = 4;

/** Parametri della figura al tempo t: due rapporti e il peso del morph. */
function figure(t) {
  const n = Math.floor(t / PERIOD);
  const local = t / PERIOD - n;
  const a = RATIOS[((n % RATIOS.length) + RATIOS.length) % RATIOS.length];
  const b = RATIOS[(((n + 1) % RATIOS.length) + RATIOS.length) % RATIOS.length];
  // fase lontana dai casi degeneri (curva che si richiude su sé stessa)
  const wob = Math.sin(t * 0.37) * 0.45;
  return { a, b, k: smooth((local - 0.78) / 0.22), da: (Math.PI / (2 * a[1])) * (1 + wob), db: (Math.PI / (2 * b[1])) * (1 + wob) };
}

/** Punto della curva (unità di raggio, centro libero) per s in [0,1). */
function point(s, f, g, t) {
  const th = s * TAU;
  let x = mix(Math.sin(f.a[0] * th + f.da), Math.sin(f.b[0] * th + f.db), f.k);
  let y = mix(Math.sin(f.a[1] * th), Math.sin(f.b[1] * th), f.k);
  // il rullante fa "suonare" il fascio (piccola oscillazione ad alta frequenza)
  x += g.snare * 0.035 * Math.sin(th * 31 + t * 50);
  y += g.snare * 0.035 * Math.cos(th * 27 + t * 43);
  // spinge la curva fuori da un foro centrale: il nucleo resta sempre libero
  const r = Math.hypot(x, y);
  const w = r > 1e-6 ? (HOLE + (1 - HOLE * 0.7) * r) / r : 0;
  return { x: x * w, y: y * w };
}

export default defineVariant({
  id: 'lissajous',
  name: 'Lissajous',
  description: 'Oscilloscopio a fosfori in X/Y: una curva di Lissajous che cambia figura ogni 4 battute, con scia di persistenza e pennello luminoso; gli hub corrono sulla curva.',
  tags: ['audio', 'oscilloscopio', 'linee'],
  layout(env) {
    const { center, radius, time } = env;
    const g = groove(time, BPM);
    const f = figure(time);
    const sx = radius * 0.78 * (1 + g.kick * 0.05), sy = radius * 0.62 * (1 + g.kick * 0.05);
    const beam = fract(time / (STEP * 32));
    Object.assign(env, { lj: { g, f, sx, sy, beam } });
    return Array.from({ length: COUNT }, (_, i) => {
      const s = fract(i / COUNT + time * 0.018);
      const p = point(s, f, { snare: 0 }, time);
      let gap = Math.abs(beam - s); gap = Math.min(gap, 1 - gap);
      return { x: center.x + p.x * sx, y: center.y + p.y * sy, flash: Math.exp(-((gap / 0.025) ** 2)), s };
    });
  },
  under(env) {
    const { ctx, center, radius, pal, time, day } = env;
    const { g, sx, sy, beam } = env.lj;
    const cx = center.x, cy = center.y;
    // ── vetro del tubo: un chiarore appena percettibile dietro al reticolo
    const gw = radius * 1.12, gh = radius * 0.9;
    const glass = ctx.createRadialGradient(cx, cy, 0, cx, cy, gw * 1.05);
    glass.addColorStop(0, pal.accent(day ? 0.05 : 0.07));
    glass.addColorStop(1, pal.accent(0));
    ctx.fillStyle = glass;
    ctx.fillRect(cx - gw, cy - gh, gw * 2, gh * 2);
    // ── reticolo dell'oscilloscopio (10 × 8 divisioni)
    const div = gw / 5;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (let i = -5; i <= 5; i++) { ctx.moveTo(cx + i * div, cy - gh); ctx.lineTo(cx + i * div, cy + gh); }
    for (let j = -4; j <= 4; j++) { const y = cy + (j * gh) / 4; ctx.moveTo(cx - gw, y); ctx.lineTo(cx + gw, y); }
    ctx.strokeStyle = pal.ink(day ? 0.08 : 0.07);
    ctx.stroke();
    ctx.beginPath(); // assi centrali con tacche fini
    ctx.moveTo(cx - gw, cy); ctx.lineTo(cx + gw, cy); ctx.moveTo(cx, cy - gh); ctx.lineTo(cx, cy + gh);
    for (let i = -25; i <= 25; i++) { const x = cx + (i * div) / 5; ctx.moveTo(x, cy - 3); ctx.lineTo(x, cy + 3); }
    for (let j = -20; j <= 20; j++) { const y = cy + (j * gh) / 20; ctx.moveTo(cx - 3, y); ctx.lineTo(cx + 3, y); }
    ctx.strokeStyle = pal.ink(day ? 0.16 : 0.14);
    ctx.stroke();
    // angoli a "staffa" della cornice
    ctx.beginPath();
    for (const [ex, ey] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const x = cx + ex * (gw + 6), y = cy + ey * (gh + 6);
      ctx.moveTo(x, y - ey * 14); ctx.lineTo(x, y); ctx.lineTo(x - ex * 14, y);
    }
    ctx.lineWidth = 1;
    ctx.strokeStyle = pal.ink(0.32);
    ctx.stroke();
    // letture dello strumento
    const fs = clamp(radius * 0.03, 7, 9);
    ctx.font = `500 ${fs}px "JetBrains Mono", monospace`;
    ctx.fillStyle = pal.ink(day ? 0.55 : 0.5);
    ctx.textBaseline = 'top';
    const f = figure(time);
    const ratio = f.k > 0.5 ? f.b : f.a;
    ctx.textAlign = 'left';
    ctx.fillText(`X/Y  ${ratio[0]}:${ratio[1]}`, cx - gw, cy + gh + 10);
    ctx.textAlign = 'right';
    ctx.fillText(`${BPM} BPM  CH1·CH2`, cx + gw, cy + gh + 10);
    // ── traccia: copie fantasma (persistenza) + figura attuale
    const trace = (t, gg) => {
      const ff = figure(t);
      const path = new Path2D();
      let prev = null;
      for (let k = 0; k <= SAMPLES; k++) {
        const p = point(k / SAMPLES, ff, gg, t);
        const x = cx + p.x * sx, y = cy + p.y * sy;
        // salto attraverso il foro centrale: stacca il tratto
        const jump = prev && Math.hypot(p.x - prev.x, p.y - prev.y) > HOLE * 1.5;
        if (k === 0 || jump) path.moveTo(x, y); else path.lineTo(x, y);
        prev = p;
      }
      return path;
    };
    ctx.globalCompositeOperation = pal.light;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (let k = GHOSTS; k >= 1; k--) {
      const path = trace(time - k * 0.07, { snare: g.snare * 0.6 });
      ctx.lineWidth = 1 + k * 0.5;
      ctx.strokeStyle = pal.ink((day ? 0.13 : 0.11) * (1 - k / (GHOSTS + 1)));
      ctx.stroke(path);
    }
    const now = trace(time, g);
    if (!day) { ctx.lineWidth = 7; ctx.strokeStyle = pal.accent(0.07 + g.bass * 0.05); ctx.stroke(now); }
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = pal.ink(day ? 0.35 : 0.3);
    ctx.stroke(now);
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = pal.hi(day ? 0.75 : 0.7 + g.hat * 0.15);
    ctx.stroke(now);
    // ── pennello: scia luminosa che decade dietro la testina
    const f0 = figure(time);
    const TRAIL = 0.11, CH = 14;
    for (let c = 0; c < CH; c++) {
      const a0 = beam - TRAIL * (1 - c / CH), a1 = beam - TRAIL * (1 - (c + 1) / CH);
      ctx.beginPath();
      for (let k = 0; k <= 6; k++) {
        const s = fract(mix(a0, a1, k / 6) + 1);
        const p = point(s, f0, g, time);
        const x = cx + p.x * sx, y = cy + p.y * sy;
        if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      const q = (c + 1) / CH;
      ctx.lineWidth = 1 + q * 1.6;
      ctx.strokeStyle = pal.spark(q * q * (day ? 0.9 : 0.95));
      ctx.stroke();
    }
    const head = point(beam, f0, g, time);
    const hx = cx + head.x * sx, hy = cy + head.y * sy;
    const hg = ctx.createRadialGradient(hx, hy, 0, hx, hy, 14);
    hg.addColorStop(0, pal.spark(day ? 0.7 : 0.9));
    hg.addColorStop(0.3, pal.hi(day ? 0.3 : 0.35));
    hg.addColorStop(1, pal.hi(0));
    ctx.fillStyle = hg;
    ctx.beginPath(); ctx.arc(hx, hy, 14, 0, TAU); ctx.fill();
    // foro centrale: un anellino fine, il nucleo sta dentro
    ctx.beginPath();
    ctx.ellipse(cx, cy, sx * HOLE * 0.9, sy * HOLE * 0.9, 0, 0, TAU);
    ctx.lineWidth = 0.7;
    ctx.strokeStyle = pal.ink(0.22);
    ctx.stroke();
  },
});
