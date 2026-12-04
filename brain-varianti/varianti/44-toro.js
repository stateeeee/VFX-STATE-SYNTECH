/*
 * 44 · Toro
 * Un anello a ciambella in 3D, fatto di sedici fili elicoidali che si avvolgono
 * attorno al tubo e scorrono come un vortice (il toro "si torce" su se stesso).
 * Il nucleo sta nel buco della ciambella; gli hub cavalcano la superficie esterna.
 * Sulla cassa un'onda di luce fa il giro dell'anello partendo da un hub; il basso gonfia il tubo.
 */
import { defineVariant, rotate, project, clamp, mix, glow, groove, coreBeat, TAU, COUNT } from '../kit.js';

const BPM = 140;
const KICKS = [0, 7, 10];
const STRANDS = 16;
const WRAPS = 3; // giri attorno al tubo per ogni giro dell'anello
const SAMPLES = 150;
const R_MAJOR = 0.74;
const R_MINOR = 0.25;

function recentKicks(time, lookback = 1.6) {
  const stepLen = 60 / BPM / 4;
  const now = Math.floor(Math.max(0, time) / stepLen);
  const out = [];
  for (let s = now; s >= 0 && (now - s) * stepLen <= lookback + stepLen; s--) {
    const k = KICKS.indexOf(s % 16);
    if (k >= 0) out.push({ t0: s * stepLen, n: Math.floor(s / 16) * 3 + k });
  }
  return out;
}
const angDiff = (a, b) => { const d = ((a - b) % TAU + TAU + Math.PI) % TAU - Math.PI; return d; };

/** Punto sul toro: u = giro dell'anello, v = giro del tubo (0 = equatore esterno). */
function torus(u, v, r) {
  const ring = R_MAJOR + r * Math.cos(v);
  return [Math.cos(u) * ring, r * Math.sin(v), Math.sin(u) * ring];
}

export default defineVariant({
  id: 'toro',
  name: 'Toro',
  description: "Ciambella 3D di fili elicoidali che si torce come un vortice attorno al nucleo; sulla cassa un'onda di luce fa il giro dell'anello.",
  tags: ['3d', 'vortice', 'beat'],
  setup(env) {
    const size = 48;
    const sprite = env.ctx.canvas.ownerDocument.createElement('canvas');
    sprite.width = sprite.height = size;
    const g = sprite.getContext('2d');
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, env.pal.spark(1));
    grad.addColorStop(0.2, env.pal.hi(0.6));
    grad.addColorStop(0.55, env.pal.hi(0.12));
    grad.addColorStop(1, env.pal.hi(0));
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return { sprite };
  },
  layout(env) {
    const { center, radius, time, state } = env;
    const gv = groove(time, BPM);
    state.gv = gv;
    state.rot = [1.08 + 0.07 * Math.sin(time * 0.19), 0, -0.2 + 0.08 * Math.sin(time * 0.13)];
    state.spin = time * 0.09; // rotazione dell'anello attorno al proprio asse
    state.twist = time * 0.55; // scorrimento dei fili attorno al tubo
    state.r = R_MINOR * (1 + 0.07 * gv.bass);
    // onde: per ogni cassa recente, angolo di partenza (hub sorgente) e distanza percorsa
    state.waves = recentKicks(time).map(({ t0, n }) => {
      const src = (n * 3 + 1) % COUNT;
      const tau = time - t0;
      return { u0: (src * TAU) / COUNT, reach: tau * 4.2, life: Math.exp(-tau / 0.55), src };
    });
    const R = radius * 0.93;
    return Array.from({ length: COUNT }, (_, i) => {
      const u = (i * TAU) / COUNT + state.spin;
      const v = 0.95 * Math.sin(time * 0.31 + i * 1.37); // il hub scivola sul lato esterno del tubo
      const q = project(rotate(torus(u, v, state.r * 1.12), ...state.rot), center, R, 3.4);
      let flash = 0;
      for (const w of state.waves) {
        const d = Math.abs(angDiff(u - state.spin, w.u0));
        flash = Math.max(flash, w.life * Math.exp(-Math.abs(d - w.reach) * 3) * (i === w.src ? 1 : 0.6));
      }
      const f = clamp((q.depth + 1) / 2, 0, 1);
      return {
        x: q.x, y: q.y, depth: q.depth,
        scale: 0.76 + 0.38 * f, alpha: 0.5 + 0.5 * f, flash,
        labelAlpha: 0.42 + 0.58 * clamp((q.depth + 0.4) / 1, 0, 1),
      };
    });
  },
  under(env) {
    const { ctx, center, radius, pal, time, state } = env;
    const beat = coreBeat(time);
    const { rot, twist, spin, r, waves, gv } = state;
    const R = radius * 0.93;
    ctx.globalCompositeOperation = pal.light;
    glow(ctx, center.x, center.y, R * 0.55, pal.rgb.accent, pal.day ? 0.03 + beat.light * 0.02 : 0.08 + beat.light * 0.05);
    ctx.globalCompositeOperation = 'source-over';
    // campiona i fili e smistali in fasce di profondità; il "calore" delle onde va in fasce a parte
    const BANDS = 8;
    const paths = Array.from({ length: BANDS }, () => new Path2D());
    const hot = Array.from({ length: 4 }, () => new Path2D());
    const pts = new Array(SAMPLES + 1);
    for (let k = 0; k < STRANDS; k++) {
      const v0 = (k * TAU) / STRANDS + twist;
      for (let s = 0; s <= SAMPLES; s++) {
        const u = (s / SAMPLES) * TAU;
        pts[s] = project(rotate(torus(u + spin, v0 + u * WRAPS, r), ...rot), center, R, 3.4);
        pts[s].u = u;
      }
      for (let s = 0; s < SAMPLES; s++) {
        const a = pts[s], b = pts[s + 1];
        const z = (a.depth + b.depth) / 2;
        const band = clamp(Math.floor(((z + 1) / 2) * BANDS), 0, BANDS - 1);
        paths[band].moveTo(a.x, a.y);
        paths[band].lineTo(b.x, b.y);
        let heat = 0;
        for (const w of waves) {
          const d = Math.abs(angDiff(a.u, w.u0));
          heat = Math.max(heat, w.life * Math.exp(-Math.abs(d - w.reach) * 5));
        }
        heat *= 0.35 + 0.65 * clamp((z + 1) / 2, 0, 1);
        if (heat > 0.08) {
          const hb = clamp(Math.floor(heat * 4), 0, 3);
          hot[hb].moveTo(a.x, a.y);
          hot[hb].lineTo(b.x, b.y);
        }
      }
    }
    ctx.lineCap = 'round';
    for (let b = 0; b < BANDS; b++) {
      const f = (b + 0.5) / BANDS;
      const a = pal.day ? mix(0.05, 0.6, f ** 1.5) : mix(0.04, 0.62, f ** 1.6);
      ctx.strokeStyle = f > 0.62 ? pal.hi(a) : pal.ink(a);
      ctx.lineWidth = mix(0.45, 1.3, f);
      ctx.stroke(paths[b]);
    }
    ctx.globalCompositeOperation = pal.light;
    for (let b = 0; b < 4; b++) {
      ctx.strokeStyle = pal.spark(0.18 + b * 0.2);
      ctx.lineWidth = 1.2 + b * 0.35;
      ctx.stroke(hot[b]);
    }
    // corpuscoli che scorrono lungo i fili (testa luminosa + scia)
    const S = state.sprite;
    for (let k = 0; k < STRANDS; k++) {
      const v0 = (k * TAU) / STRANDS + twist;
      for (let j = 0; j < 3; j++) {
        const head = ((time * 0.11 + j / 3 + k * 0.137) % 1) * TAU;
        let prev = null;
        for (let tail = 0; tail < 7; tail++) {
          const u = head - tail * 0.028;
          const q = project(rotate(torus(u + spin, v0 + u * WRAPS, r), ...rot), center, R, 3.4);
          const f = clamp((q.depth + 1) / 2, 0, 1);
          if (prev) {
            ctx.beginPath();
            ctx.moveTo(prev.x, prev.y);
            ctx.lineTo(q.x, q.y);
            ctx.strokeStyle = pal.spark((1 - tail / 7) * 0.55 * f * f);
            ctx.lineWidth = 1.3;
            ctx.stroke();
          } else if (f > 0.35) {
            const s = (3 + 5 * f) * (1 + gv.hat * 0.25);
            ctx.globalAlpha = f * f;
            ctx.drawImage(S, q.x - s, q.y - s, s * 2, s * 2);
            ctx.globalAlpha = 1;
          }
          prev = q;
        }
      }
    }
  },
});
