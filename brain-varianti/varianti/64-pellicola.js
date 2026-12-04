/*
 * 64 · Pellicola
 * Un anello di pellicola 35 mm gira attorno al nucleo in prospettiva: dietro se
 * ne vede l'interno, davanti l'esterno. Perforazioni vere (bucate), fotogrammi
 * con il numero di bordo, grana a 24 fps, ondeggiamento del quadro e light leak
 * viola che bruciano i bordi sul basso. Gli effetti abitano un fotogramma ogni due.
 */
import { defineVariant, TAU, COUNT, clamp, rotate, project, groove, coreBeat, seed, sphere, coreLabel } from '../kit.js';

const FRAMES = 20;                 // fotogrammi nell'anello (un hub ogni due)
const ARC = TAU / FRAMES;
const RING = 1.13;                 // raggio dell'anello (unità di raggio)
const HALF = 0.17;                 // mezza altezza della striscia
const TILT = -0.62, ROLL = -0.1, FOV = 5;

/** Pellicola che scorre: lenta e continua, con una piccola spinta sulla cassa. */
function runPhase(time) {
  return time * 0.075;
}
/** Punto della striscia: th = angolo sull'anello, y = altezza (unità di raggio). */
function P(env, th, y, weave = 0) {
  return project(rotate([RING * Math.cos(th), y + weave, RING * Math.sin(th)], TILT, 0, ROLL), env.center, env.radius, FOV);
}
/** Ondeggiamento del quadro (gate weave) a 24 fps: minuscolo, ma "vero". */
function weaveAt(time) {
  const f = Math.floor(time * 24);
  return (seed(f) - 0.5) * 0.004;
}

function makeGrain(doc, day) {
  const c = doc.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const img = g.createImageData(128, 128);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random();
    const on = v > 0.55;
    img.data[i] = img.data[i + 1] = 255;
    img.data[i + 2] = 255;
    img.data[i + 3] = on ? Math.floor((v - 0.55) * (day ? 330 : 420)) : 0;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Contorno di metà striscia (da th0 a th1) come Path2D. */
function bandPath(env, th0, th1, weave) {
  const path = new Path2D();
  const n = 40;
  for (let k = 0; k <= n; k++) {
    const p = P(env, th0 + (th1 - th0) * (k / n), -HALF, weave);
    if (k) path.lineTo(p.x, p.y); else path.moveTo(p.x, p.y);
  }
  for (let k = n; k >= 0; k--) {
    const p = P(env, th0 + (th1 - th0) * (k / n), HALF, weave);
    path.lineTo(p.x, p.y);
  }
  path.closePath();
  return path;
}

function drawHalf(env, front) {
  const { ctx, time, pal, day, state, radius } = env;
  const weave = weaveAt(time);
  const th0 = front ? 0 : Math.PI, th1 = front ? Math.PI : TAU;
  const path = bandPath(env, th0, th1, weave);
  const g = groove(time, 140);
  const flick = 0.92 + 0.08 * seed(Math.floor(time * 24) + 7);

  // base della pellicola: più scura ai lati (luce radente), il lato interno (dietro) più scuro
  const L = P(env, th0, 0, weave), Rt = P(env, th1, 0, weave);
  const lg = ctx.createLinearGradient(L.x, L.y, Rt.x, Rt.y);
  const base = day ? '34,16,58' : '30,19,46';
  const mid = front ? (day ? 0.92 : 0.94) : (day ? 0.8 : 0.9);
  lg.addColorStop(0, `rgba(${base},${mid * 0.55})`);
  lg.addColorStop(0.5, `rgba(${base},${mid})`);
  lg.addColorStop(1, `rgba(${base},${mid * 0.55})`);
  ctx.fillStyle = lg;
  ctx.fill(path);

  // fotogrammi, perforazioni e numeri di bordo, ciascuno nel suo sistema locale (affine)
  const phase = runPhase(time);
  const FW = ARC * RING * radius, BH = HALF * 2 * radius;
  for (let j = 0; j < FRAMES; j++) {
    let th = ((j * ARC + phase) % TAU + TAU) % TAU;
    if ((th < Math.PI) !== front) continue;
    const o = P(env, th, 0, weave);
    const e = 0.002;
    const px = P(env, th + e, 0, weave), py = P(env, th, e, weave);
    const ux = { x: (px.x - o.x) / (e * RING * radius), y: (px.y - o.y) / (e * RING * radius) };
    const uy = { x: (py.x - o.x) / (e * radius), y: (py.y - o.y) / (e * radius) };
    // visto di taglio ai lati: sfuma
    const facing = Math.abs(ux.x * uy.y - ux.y * uy.x);
    const vis = clamp((facing - 0.08) / 0.5, 0, 1);
    if (vis <= 0.01) continue;
    ctx.save();
    ctx.transform(ux.x, ux.y, uy.x, uy.y, o.x, o.y);
    const fw = FW * 0.84, fh = BH * 0.56;
    const hubFrame = j % 2 === 0;
    // immagine impressionata: gradiente verticale, più chiaro dove c'è un effetto
    const ig = ctx.createLinearGradient(0, -fh / 2, 0, fh / 2);
    const k = (hubFrame ? 1 : 0.6) * flick * vis;
    if (day) {
      ig.addColorStop(0, `rgba(${pal.rgb.deep},${0.55 * k})`);
      ig.addColorStop(0.55, `rgba(${pal.rgb.hi},${0.42 * k})`);
      ig.addColorStop(1, `rgba(${pal.rgb.deep},${0.6 * k})`);
    } else {
      ig.addColorStop(0, `rgba(${pal.rgb.deep},${0.32 * k})`);
      ig.addColorStop(0.6, `rgba(${pal.rgb.ink},${0.2 * k})`);
      ig.addColorStop(1, `rgba(${pal.rgb.deep},${0.42 * k})`);
    }
    ctx.fillStyle = ig;
    ctx.fillRect(-fw / 2, -fh / 2, fw, fh);
    // nei fotogrammi senza effetto: una piccola "scena" (orizzonte + luna) appena accennata
    if (!hubFrame) {
      const s = seed(j);
      ctx.fillStyle = pal.hi(0.18 * vis);
      ctx.fillRect(-fw / 2, fh * (0.08 + s * 0.12), fw, fh * 0.012 + 0.6);
      ctx.beginPath();
      ctx.arc(-fw * 0.25 + s * fw * 0.5, -fh * 0.15, fh * 0.09, 0, TAU);
      ctx.fillStyle = pal.hi(0.22 * vis * flick);
      ctx.fill();
    }
    // numero di bordo (edge code) fra perforazioni e quadro
    ctx.font = `500 ${Math.max(5, BH * 0.075)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = pal.hi((day ? 0.62 : 0.5) * vis);
    ctx.fillText(`${String(j + 1).padStart(2, '0')}`, -fw / 2, -fh / 2 - BH * 0.06);
    if (j % 4 === 1) ctx.fillText('SYN 5219', -fw * 0.15, fh / 2 + BH * 0.06);
    // perforazioni: buchi veri nella striscia
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000';
    const pw = FW / 4 * 0.46, ph = BH * 0.085;
    for (let q = 0; q < 4; q++) {
      const x = -FW / 2 + (q + 0.5) * (FW / 4) - pw / 2;
      for (const yy of [-BH * 0.405, BH * 0.405]) {
        ctx.beginPath();
        ctx.roundRect(x, yy - ph / 2, pw, ph, ph * 0.3);
        ctx.fill();
      }
    }
    // bordo dei buchi: si vedono anche sul nero della notte
    ctx.globalCompositeOperation = 'source-over';
    ctx.beginPath();
    for (let q = 0; q < 4; q++) {
      const x = -FW / 2 + (q + 0.5) * (FW / 4) - pw / 2;
      for (const yy of [-BH * 0.405, BH * 0.405]) ctx.roundRect(x, yy - ph / 2, pw, ph, ph * 0.3);
    }
    ctx.strokeStyle = pal.ink((day ? 0.3 : 0.55) * vis);
    ctx.lineWidth = 0.9 / Math.max(0.3, Math.hypot(ux.x, ux.y));
    ctx.stroke();
    // filo del quadro
    ctx.strokeStyle = pal.ink((day ? 0.25 : 0.34) * vis);
    ctx.strokeRect(-fw / 2, -fh / 2, fw, fh);
    ctx.restore();
  }

  // grana a 24 fps, solo sulla pellicola
  ctx.save();
  ctx.clip(path);
  if (state.grainPattern) {
    const f = Math.floor(time * 24);
    ctx.translate((seed(f) * 128) | 0, (seed(f + 3) * 128) | 0);
    ctx.globalAlpha = day ? 0.14 : 0.1;
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = state.grainPattern;
    ctx.fillRect(-140, -140, env.w + 280, env.h + 280);
  }
  ctx.restore();

  // light leak viola: due bruciature che scivolano lungo l'anello e pulsano col basso
  ctx.save();
  ctx.clip(path);
  ctx.globalCompositeOperation = pal.light;
  for (let k = 0; k < 2; k++) {
    const th = (time * (0.05 + k * 0.03) + k * 2.6) % TAU;
    if ((th % TAU < Math.PI) !== front) continue;
    const p = P(env, th, HALF * (k ? -0.7 : 0.8), weave);
    const r = radius * (0.35 + 0.08 * Math.sin(time * 0.7 + k));
    const amp = (day ? 0.32 : 0.62) * (0.55 + 0.45 * g.bass) * (0.6 + 0.4 * Math.sin(time * 0.5 + k * 2));
    const rg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    rg.addColorStop(0, `rgba(${pal.rgb.hi},${amp})`);
    rg.addColorStop(0.35, `rgba(${pal.rgb.accent},${amp * 0.5})`);
    rg.addColorStop(1, `rgba(${pal.rgb.accent},0)`);
    ctx.fillStyle = rg;
    ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
  }
  ctx.restore();

  // bordi della striscia: filo di luce
  ctx.beginPath();
  for (const yy of [-HALF, HALF]) {
    for (let k = 0; k <= 40; k++) {
      const p = P(env, th0 + (th1 - th0) * (k / 40), yy, weave);
      if (k) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y);
    }
  }
  ctx.strokeStyle = pal.ink(front ? 0.6 : 0.32);
  ctx.lineWidth = 0.7;
  ctx.stroke();
}

export default defineVariant({
  id: 'pellicola',
  name: 'Pellicola',
  description: "Un anello di pellicola 35 mm gira attorno al nucleo in prospettiva, con perforazioni vere, grana a 24 fps e light leak viola: ogni effetto vive in un fotogramma.",
  tags: ['cinema', '3d', 'grana'],
  setup(env, old) {
    const doc = env.ctx.canvas.ownerDocument;
    const grain = old?.grain ?? makeGrain(doc, env.day);
    return { grain, grainPattern: env.ctx.createPattern(grain, 'repeat') };
  },
  layout(env) {
    const { time } = env;
    const weave = weaveAt(time);
    const phase = runPhase(time);
    return Array.from({ length: COUNT }, (_, i) => {
      const th = ((i * 2 * ARC + phase) % TAU + TAU) % TAU;
      const p = P(env, th, 0, weave);
      const depth = Math.sin(th);
      const g = groove(time - i * 0.04, 140);
      return {
        x: p.x, y: p.y, depth,
        scale: 0.82 + 0.3 * (depth + 1) / 2,
        alpha: 0.6 + 0.4 * clamp((depth + 1) / 1.2, 0, 1),
        labelAlpha: 0.8 + 0.2 * clamp((depth + 0.8) / 1.2, 0, 1),
        flash: g.snare * 0.5 * (depth > 0),
      };
    });
  },
  under(env) {
    const { ctx, center, radius, pal, time } = env;
    // fascio tenue che illumina l'anello dal nucleo (come una lampada nel gate)
    const beat = coreBeat(time);
    ctx.globalCompositeOperation = pal.light;
    const rg = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, radius * 0.9);
    rg.addColorStop(0, pal.accent(env.day ? 0.025 : 0.12 + beat.light * 0.06));
    rg.addColorStop(1, pal.accent(0));
    ctx.fillStyle = rg;
    ctx.fillRect(center.x - radius, center.y - radius, radius * 2, radius * 2);
    ctx.globalCompositeOperation = 'source-over';
    drawHalf(env, false);
  },
  drawCore(env) {
    // nucleo perla di default, poi la metà anteriore dell'anello che gli passa davanti (in basso)
    const beat = coreBeat(env.time);
    sphere(env.ctx, env.center, env.hubSize * 1.25 * beat.scale, -1, env.day, beat.light);
    coreLabel(env);
    drawHalf(env, true);
  },
});
