/*
 * 14 · Onda 808
 * Ogni cassa del groove trap fa partire dal nucleo un'onda di pressione di
 * sub-bass che si propaga su un reticolo polare di punti, come la superficie di
 * un liquido sopra una cassa. Quando il fronte attraversa un hub, l'hub viene
 * spinto fuori, ondeggia e si accende; il nucleo pompa a ogni colpo.
 */
import { defineVariant, TAU, COUNT, clamp, smooth, seed, groove, sphere, coreLabel } from '../kit.js';

const BPM = 140;
const STEP = 60 / BPM / 4;
const KICKS = [0, 7, 10];
const LIFE = 2.6; // secondi di vita di un'onda
const LEVELS = 7; // livelli di luce del reticolo (un path per livello)

/** Onde vive: età (s) e forza di ogni cassa recente. */
function waves(time) {
  const out = [];
  const step = Math.floor(Math.max(0, time) / STEP);
  for (let k = step; k >= 0 && k > step - Math.ceil(LIFE / STEP); k--) {
    const s = k % 16;
    if (!KICKS.includes(s)) continue;
    const age = time - k * STEP;
    if (age < 0 || age > LIFE) continue;
    out.push({ age, force: s === 0 ? 1 : 0.72 });
  }
  return out;
}

/** Spostamento radiale (in unità di raggio) e luce in un punto a distanza r dal centro. */
function field(r, list, radius, coreR) {
  let d = 0, light = 0;
  const width = radius * 0.085;
  for (const w of list) {
    const front = coreR * 0.5 + w.age * radius * 0.82;
    const x = (r - front) / width;
    if (x < -4 || x > 3) continue;
    const a = w.force * Math.exp(-w.age / 1.7) * smooth(w.age / 0.06);
    // ondina: cresta davanti, ventre dietro, e una seconda increspatura più debole
    const ex = Math.exp(-x * x);
    d += a * (-2 * x * ex + 0.35 * Math.sin(x * 2.4) * Math.exp(-((x + 2.2) ** 2) * 0.5));
    light += a * (ex + 0.25 * Math.exp(-((x + 2.4) ** 2)));
  }
  return { d, light };
}

export default defineVariant({
  id: 'onda-808',
  name: 'Onda 808',
  description: "A ogni cassa un'onda di sub-bass parte dal nucleo e increspa un reticolo di punti come un liquido su un woofer; gli hub ondeggiano quando il fronte li attraversa.",
  tags: ['audio', 'onde', 'beat'],
  setup(env) {
    const { radius, coreR } = env;
    // reticolo polare: anelli ogni ~17 px, punti distribuiti in proporzione alla circonferenza
    const pts = [];
    const gap = Math.max(7, radius * 0.056);
    for (let r = coreR * 1.05, ring = 0; r < radius * 1.5; r += gap, ring++) {
      const n = Math.max(8, Math.round((TAU * r) / gap));
      for (let j = 0; j < n; j++) pts.push({ r, a: (j + (ring % 2) * 0.5) * (TAU / n), ring, h: seed(pts.length * 1.37 + 5) });
    }
    return { pts, paths: [] };
  },
  layout(env) {
    const { center, radius, coreR, time, state } = env;
    const list = waves(time);
    state.list = list;
    state.g = groove(time, BPM);
    return Array.from({ length: COUNT }, (_, i) => {
      const a = -Math.PI / 2 + (i * TAU) / COUNT + time * 0.03 + (seed(i) - 0.5) * 0.18;
      const base = radius * (0.74 + 0.22 * seed(i + 20));
      const f = field(base, list, radius, coreR);
      const r = base + f.d * radius * 0.09;
      return {
        x: center.x + Math.cos(a) * r, y: center.y + Math.sin(a) * r * 0.9,
        flash: clamp(f.light * 1.1, 0, 1), scale: 1 + clamp(f.light, 0, 1) * 0.18, hit: clamp(f.light, 0, 1),
      };
    });
  },
  under(env) {
    const { ctx, center, radius, coreR, pal, state, time, day } = env;
    const { list } = state;
    const cx = center.x, cy = center.y;
    const spin = -time * 0.012;
    const paths = Array.from({ length: LEVELS }, () => new Path2D());
    const sizes = [];
    // reticolo spostato dalle onde (un arco per punto, raggruppati per livello di luce)
    let lastRing = -1, f = null;
    for (const p of state.pts) {
      if (p.ring !== lastRing) { f = field(p.r, list, radius, coreR); lastRing = p.ring; }
      const r = p.r + f.d * radius * 0.05;
      const fade = 1 - smooth((p.r - radius * 0.8) / (radius * 0.66));
      if (p.h > fade * 1.15) continue; // diradamento morbido verso il bordo (niente cerchio netto)
      const lvl = clamp(Math.floor((0.12 + f.light * 1.5) * fade * LEVELS), 0, LEVELS - 1);
      const a = p.a + spin * (1 + p.ring * 0.02);
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r * 0.9;
      const size = 0.5 + lvl * 0.26;
      paths[lvl].moveTo(x + size, y);
      paths[lvl].arc(x, y, size, 0, TAU);
      sizes[lvl] = size;
    }
    ctx.globalCompositeOperation = pal.light;
    for (let l = 0; l < LEVELS; l++) {
      const k = l / (LEVELS - 1);
      ctx.fillStyle = l >= LEVELS - 2 ? pal.spark(0.6 + k * 0.4) : l >= LEVELS - 4 ? pal.hi(0.35 + k * 0.5) : pal.ink(0.14 + k * (day ? 0.8 : 0.75));
      ctx.fill(paths[l]);
    }
    // fronti d'onda: banda morbida + filo luminoso
    for (const w of list) {
      const front = coreR * 0.5 + w.age * radius * 0.82;
      const a = w.force * Math.exp(-w.age / 1.7) * smooth(w.age / 0.06);
      if (a < 0.02 || front > radius * 1.6) continue;
      const fade = 1 - smooth((front - radius * 0.85) / (radius * 0.5));
      const inner = Math.max(0, front - radius * 0.2);
      const band = ctx.createRadialGradient(cx, cy, inner, cx, cy, front + 2);
      band.addColorStop(0, pal.accent(0));
      band.addColorStop(0.85, pal.accent(a * fade * (day ? 0.16 : 0.24)));
      band.addColorStop(1, pal.accent(0));
      ctx.save();
      ctx.translate(cx, cy); ctx.scale(1, 0.9); ctx.translate(-cx, -cy);
      ctx.fillStyle = band;
      ctx.beginPath();
      ctx.arc(cx, cy, front + 2, 0, TAU);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx, cy, front, 0, TAU);
      ctx.lineWidth = 0.7 + a * 2.2;
      ctx.strokeStyle = pal.hi(a * fade * (day ? 0.85 : 0.75));
      ctx.stroke();
      ctx.restore();
    }
    // sub che "respira" sotto il nucleo
    const g = state.g;
    const sub = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 2.4);
    sub.addColorStop(0, pal.accent(0.12 + g.bass * 0.3));
    sub.addColorStop(1, pal.accent(0));
    ctx.fillStyle = sub;
    ctx.beginPath();
    ctx.arc(cx, cy, coreR * 2.4, 0, TAU);
    ctx.fill();
  },
  over(env) {
    const { ctx, pal, hubSize, day } = env;
    // anellino che si allarga attorno all'hub mentre il fronte lo attraversa
    ctx.globalCompositeOperation = pal.light;
    env.hubs.forEach((hub) => {
      if (hub.hit < 0.05) return;
      ctx.beginPath();
      ctx.arc(hub.x, hub.y, hubSize * hub.scale * (1.5 + (1 - hub.hit) * 1.6), 0, TAU);
      ctx.lineWidth = 1;
      ctx.strokeStyle = pal.hi(hub.hit * (day ? 0.7 : 0.55));
      ctx.stroke();
    });
  },
  drawCore(env) {
    const { ctx, center, hubSize, state, day } = env;
    const g = state.g;
    // il nucleo pompa sulla cassa (scala + luce), ritorno morbido sull'808
    sphere(ctx, center, hubSize * 1.25 * (1 + g.kick * 0.16 + g.bass * 0.04), -1, day, g.kick);
    coreLabel(env);
  },
});
