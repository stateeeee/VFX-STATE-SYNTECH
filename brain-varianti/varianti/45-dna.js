/*
 * 45 · DNA
 * Una doppia elica 3D (con solco maggiore e minore, come quella vera) attraversa il
 * nucleo in diagonale e ruota sul proprio asse; i pioli sono coppie di basi bicolori.
 * I dieci hub stanno all'estremità di dieci pioli e girano davanti e dietro all'asse.
 * Sulla cassa parte una "replicazione": la luce corre dal nucleo verso le due punte.
 */
import { defineVariant, rotate, clamp, mix, glow, groove, coreBeat, seed, TAU, COUNT } from '../kit.js';

const BPM = 140;
const KICKS = [0, 7, 10];
const HALF = 1.22; // mezza lunghezza dell'elica (unità di raggio)
const AMP = 0.29; // raggio dell'elica
const TWIST = 5.6; // radianti per unità di lunghezza
const GROOVE = 0.78 * Math.PI; // sfasamento fra i due filamenti (solco maggiore/minore)
const RUNGS = 46;
const ROLL = 0.5; // inclinazione dell'asse sullo schermo
// pioli che portano gli hub: 5 sopra e 5 sotto il nucleo, mai sul nucleo
const HUB_Y = [-1.12, -0.89, -0.66, -0.44, -0.24, 0.24, 0.44, 0.66, 0.89, 1.12];
const ORDER = [0, 2, 4, 6, 8, 9, 7, 5, 3, 1]; // assegnazione hub → piolo (alterna sopra/sotto)

function recentKicks(time, lookback = 1.2) {
  const stepLen = 60 / BPM / 4;
  const now = Math.floor(Math.max(0, time) / stepLen);
  const out = [];
  for (let s = now; s >= 0 && (now - s) * stepLen <= lookback + stepLen; s--) {
    const k = KICKS.indexOf(s % 16);
    if (k >= 0) out.push({ t0: s * stepLen, n: Math.floor(s / 16) * 3 + k });
  }
  return out;
}

/** Punto del filamento (0 o 1) all'ascissa y lungo l'asse. */
function strand(y, which, spin) {
  const a = y * TWIST + spin + which * GROOVE;
  return [Math.cos(a) * AMP, y, Math.sin(a) * AMP];
}

export default defineVariant({
  id: 'dna',
  name: 'DNA',
  description: "Doppia elica 3D che attraversa il nucleo e ruota: gli hub sono sui pioli, e sulla cassa la luce corre dal centro alle punte come una replicazione.",
  tags: ['3d', 'elica', 'beat'],
  setup(env) {
    const size = 48;
    const sprite = env.ctx.canvas.ownerDocument.createElement('canvas');
    sprite.width = sprite.height = size;
    const g = sprite.getContext('2d');
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, env.pal.spark(1));
    grad.addColorStop(0.22, env.pal.hi(0.55));
    grad.addColorStop(0.6, env.pal.hi(0.1));
    grad.addColorStop(1, env.pal.hi(0));
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    // pulviscolo di nucleotidi attorno all'elica
    const dust = Array.from({ length: 70 }, (_, k) => ({
      y: (seed(k) * 2 - 1) * HALF * 1.1, a: seed(k + 40) * TAU, r: AMP * (1.4 + seed(k + 80) * 1.6),
      sp: 0.03 + seed(k + 120) * 0.06, s: 0.5 + seed(k + 160),
    }));
    return { sprite, dust };
  },
  layout(env) {
    const { center, radius, time, state } = env;
    state.spin = time * 0.62;
    state.rot = [0.22 + 0.05 * Math.sin(time * 0.23), 0, ROLL + 0.05 * Math.sin(time * 0.17)];
    state.P = (p) => {
      const q = rotate(p, ...state.rot);
      const s = 3.6 / (3.6 - q[2]);
      // profondità misurata rispetto all'asse (z locale), non rispetto allo schermo
      return { x: center.x + q[0] * radius * s, y: center.y + q[1] * radius * s, depth: p[2] / AMP, s };
    };
    // fronti di replicazione: distanza dal nucleo raggiunta da ogni cassa
    state.fronts = recentKicks(time).map(({ t0 }) => {
      const tau = time - t0;
      return { reach: tau * 2.6, life: Math.exp(-tau / 0.45) };
    });
    const perp = ROLL; // direzione perpendicolare all'asse sullo schermo (verso destra)
    return ORDER.map((slot, i) => {
      const y = HUB_Y[slot];
      const which = i % 2;
      const q = state.P(strand(y, which, state.spin));
      const f = clamp((q.depth + 1) / 2, 0, 1);
      let flash = 0;
      for (const fr of state.fronts) flash = Math.max(flash, fr.life * Math.exp(-Math.abs(Math.abs(y) - fr.reach) * 6));
      // etichetta dal lato in cui sta il filamento rispetto all'asse
      const side = Math.cos(y * TWIST + state.spin + which * GROOVE) >= 0 ? 0 : Math.PI;
      return {
        x: q.x, y: q.y, depth: clamp(q.depth, -1, 1),
        scale: 0.78 + 0.34 * f, alpha: 0.5 + 0.5 * f, flash,
        labelAlpha: 0.45 + 0.55 * f,
        labelAngle: perp + side,
      };
    });
  },
  under(env) {
    const { ctx, center, radius, pal, time, state } = env;
    const beat = coreBeat(time);
    const gv = groove(time, BPM);
    const { P, spin, fronts } = state;
    ctx.globalCompositeOperation = pal.light;
    glow(ctx, center.x, center.y, radius * 0.5, pal.rgb.accent, pal.day ? 0.03 + beat.light * 0.02 : 0.08 + beat.light * 0.05);
    ctx.globalCompositeOperation = 'source-over';
    const heatAt = (y) => {
      let h = 0;
      for (const fr of fronts) h = Math.max(h, fr.life * Math.exp(-Math.abs(Math.abs(y) - fr.reach) * 7));
      return h;
    };
    // primitive ordinate per profondità: segmenti di filamento e pioli
    const items = [];
    const N = 220;
    for (const which of [0, 1]) {
      let prev = P(strand(-HALF, which, spin));
      for (let s = 1; s <= N; s++) {
        const y = -HALF + (2 * HALF * s) / N;
        const q = P(strand(y, which, spin));
        items.push({ kind: 0, a: prev, b: q, z: (prev.depth + q.depth) / 2, y, which });
        prev = q;
      }
    }
    for (let k = 0; k < RUNGS; k++) {
      const y = -HALF + (2 * HALF * (k + 0.5)) / RUNGS;
      const a = P(strand(y, 0, spin)), b = P(strand(y, 1, spin));
      items.push({ kind: 1, a, b, z: (a.depth + b.depth) / 2 - 0.05, y, k });
    }
    items.sort((p, q) => p.z - q.z);
    const fade = (y) => clamp((HALF - Math.abs(y)) / 0.22, 0, 1); // le punte svaniscono
    ctx.lineCap = 'round';
    for (const it of items) {
      const f = clamp((it.z + 1) / 2, 0, 1);
      const end = fade(it.y);
      const heat = heatAt(it.y);
      if (it.kind === 0) {
        // filamento: nastro più largo davanti
        ctx.beginPath();
        ctx.moveTo(it.a.x, it.a.y);
        ctx.lineTo(it.b.x, it.b.y);
        const a = (pal.day ? mix(0.12, 0.85, f) : mix(0.1, 0.9, f)) * end;
        ctx.strokeStyle = it.which ? pal.hi(a) : pal.ink(a);
        ctx.lineWidth = mix(0.8, 3.4, f * f) * it.a.s;
        ctx.stroke();
        if (heat > 0.05) {
          ctx.globalCompositeOperation = pal.light;
          ctx.strokeStyle = pal.spark(heat * 0.8 * end * (0.4 + 0.6 * f));
          ctx.lineWidth = mix(1, 2.2, f);
          ctx.stroke();
          ctx.globalCompositeOperation = 'source-over';
        }
      } else {
        // piolo: due mezze basi di tono diverso, con un piccolo stacco al centro
        const m1 = { x: mix(it.a.x, it.b.x, 0.47), y: mix(it.a.y, it.b.y, 0.47) };
        const m2 = { x: mix(it.a.x, it.b.x, 0.53), y: mix(it.a.y, it.b.y, 0.53) };
        const a = (pal.day ? mix(0.1, 0.55, f) : mix(0.07, 0.6, f)) * end;
        const pair = it.k % 4 < 2;
        ctx.lineWidth = mix(0.6, 1.8, f);
        ctx.beginPath(); ctx.moveTo(it.a.x, it.a.y); ctx.lineTo(m1.x, m1.y);
        ctx.strokeStyle = pair ? pal.ink(a) : pal.deep(a * 1.2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(m2.x, m2.y); ctx.lineTo(it.b.x, it.b.y);
        ctx.strokeStyle = pair ? pal.deep(a * 1.2) : pal.ink(a); ctx.stroke();
        if (heat > 0.05) {
          ctx.globalCompositeOperation = pal.light;
          ctx.beginPath(); ctx.moveTo(it.a.x, it.a.y); ctx.lineTo(it.b.x, it.b.y);
          ctx.strokeStyle = pal.spark(heat * 0.6 * end * (0.3 + 0.7 * f));
          ctx.lineWidth = mix(0.8, 1.6, f);
          ctx.stroke();
          ctx.globalCompositeOperation = 'source-over';
        }
        // fosfati alle estremità
        ctx.fillStyle = pal.hi((0.2 + 0.6 * f) * end);
        const r = mix(0.7, 1.9, f);
        ctx.beginPath(); ctx.arc(it.a.x, it.a.y, r, 0, TAU); ctx.arc(it.b.x, it.b.y, r, 0, TAU); ctx.fill();
      }
    }
    // pulviscolo che sale lentamente lungo l'asse
    ctx.globalCompositeOperation = pal.light;
    for (const d of state.dust) {
      const y = ((d.y + time * d.sp + HALF * 1.1) % (HALF * 2.2)) - HALF * 1.1;
      const a = d.a + time * 0.2;
      const q = P([Math.cos(a) * d.r, y, Math.sin(a) * d.r]);
      const f = clamp((q.depth / 6 + 1) / 2, 0, 1);
      const tw = 0.5 + 0.5 * Math.sin(time * 1.7 + d.a * 5);
      ctx.fillStyle = pal.hi((0.08 + 0.32 * f * tw + gv.hat * 0.06) * fade(y));
      const r = d.s * (0.5 + f * 0.7);
      ctx.fillRect(q.x - r, q.y - r, r * 2, r * 2);
    }
    // teste dei fronti di replicazione
    const S = state.sprite;
    for (const fr of fronts) {
      if (fr.reach > HALF) continue;
      for (const sign of [-1, 1]) {
        const y = sign * fr.reach;
        for (const which of [0, 1]) {
          const q = P(strand(y, which, spin));
          const f = clamp((q.depth + 1) / 2, 0, 1);
          const s = (6 + 8 * f) * fr.life;
          ctx.globalAlpha = clamp(fr.life * (0.4 + 0.6 * f) * fade(y), 0, 1);
          ctx.drawImage(S, q.x - s, q.y - s, s * 2, s * 2);
        }
      }
    }
    ctx.globalAlpha = 1;
  },
});
