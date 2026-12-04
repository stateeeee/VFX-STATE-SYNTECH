/*
 * 89 · Formazioni
 * Coreografia: ogni 4 battute (140 BPM) i dieci effetti cambiano formazione
 * come ballerini — cerchio, doppia elica, griglia, spirale, stella, onda —
 * con un passaggio "a scatto" sulla cassa e scie che disegnano il percorso.
 */
import { defineVariant, COUNT, TAU, ease, clamp, groove, mix, dot, glow } from '../kit.js';

const BPM = 140;
const BAR = (60 / BPM) * 4;
const HOLD = BAR * 4;        // durata di una formazione
const MOVE = 0.9;            // secondi di transizione

// Ogni formazione: i → [x, y] in unità di raggio attorno al centro.
const FORMATIONS = [
  (i) => { const a = -Math.PI / 2 + (i * TAU) / COUNT; return [Math.cos(a) * 1.05, Math.sin(a) * 0.85]; },          // cerchio
  (i) => { const k = i % 5, s = i < 5 ? 1 : -1; return [(k - 2) * 0.5, s * 0.45 + Math.sin(k * 1.3) * 0.12 * s]; },    // due file
  (i) => { const c = i % 5, r = Math.floor(i / 5); return [(c - 2) * 0.52, (r - 0.5) * 0.9]; },                        // griglia 5×2
  (i) => { const a = i * 0.95; const r = 0.38 + i * 0.075; return [Math.cos(a) * r * 1.15, Math.sin(a) * r]; },          // spirale
  (i) => { const a = -Math.PI / 2 + (i * TAU) / COUNT; const r = i % 2 ? 0.55 : 1.05; return [Math.cos(a) * r, Math.sin(a) * r * 0.9]; }, // stella
  (i) => { const x = (i - 4.5) * 0.24; return [x, Math.sin(i * 0.9) * 0.55]; },                                        // onda
];
const NAMES = ['CERCHIO', 'FILE', 'GRIGLIA', 'SPIRALE', 'STELLA', 'ONDA'];

const wrap = (k) => ((k % FORMATIONS.length) + FORMATIONS.length) % FORMATIONS.length;

function pose(time, i) {
  const n = Math.floor(time / HOLD);
  const into = time - n * HOLD;
  const from = FORMATIONS[wrap(n - 1)](i);
  const to = FORMATIONS[wrap(n)](i);
  // ritardo a cascata: ogni hub parte un sedicesimo dopo il precedente
  const t = clamp((into - i * 0.045) / MOVE, 0, 1);
  const e = ease.back(t);
  // arco: durante il passaggio l'hub esce leggermente verso l'esterno
  const lift = Math.sin(t * Math.PI) * 0.18;
  const x = mix(from[0], to[0], e), y = mix(from[1], to[1], e);
  const len = Math.hypot(x, y) || 1;
  return { x: x + (x / len) * lift, y: y + (y / len) * lift, moving: t > 0 && t < 1, n };
}

export default defineVariant({
  id: 'formazioni',
  name: 'Formazioni',
  description: 'Gli effetti ballano: ogni 4 battute cambiano formazione (cerchio, file, griglia, spirale, stella, onda) con un passaggio a cascata a tempo.',
  tags: ['coreografia', 'beat', 'movimento'],
  layout(env) {
    const { center, radius, time } = env;
    const g = groove(time, BPM);
    env.g = g;
    return Array.from({ length: COUNT }, (_, i) => {
      const p = pose(time, i);
      const bob = Math.sin(time * 2.2 + i) * 0.015;
      return {
        x: center.x + p.x * radius * 1.12, y: center.y + (p.y + bob) * radius,
        flash: g.kick * 0.5 + (p.moving ? 0.35 : 0),
      };
    });
  },
  under(env) {
    const { ctx, center, radius, time, pal, hubs, g } = env;
    // scie dei percorsi
    ctx.lineCap = 'round';
    hubs.forEach((h, i) => {
      let prev = null;
      for (let k = 0; k <= 14; k++) {
        const p = pose(time - k * 0.04, i);
        const q = { x: center.x + p.x * radius * 1.12, y: center.y + p.y * radius };
        if (prev) {
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(q.x, q.y);
          ctx.strokeStyle = pal.hi(0.4 * (1 - k / 14));
          ctx.lineWidth = 2.2 * (1 - k / 14);
          ctx.stroke();
        }
        prev = q;
      }
    });
    // fili dal nucleo che si tendono
    hubs.forEach((h) => {
      ctx.beginPath();
      ctx.moveTo(center.x, center.y);
      ctx.lineTo(h.x, h.y);
      ctx.strokeStyle = pal.ink(0.14 + g.kick * 0.18);
      ctx.lineWidth = 0.6;
      ctx.stroke();
    });
    // collegamenti fra vicini di formazione
    for (let i = 0; i < COUNT - 1; i++) {
      const a = hubs[i], b = hubs[i + 1];
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = pal.ink(0.22);
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
    // pavimento: punti a tempo (step 1/16)
    for (let s = 0; s < 16; s++) {
      const a = -Math.PI / 2 + (s / 16) * TAU;
      const on = s === g.s16;
      const p = { x: center.x + Math.cos(a) * radius * 1.32, y: center.y + Math.sin(a) * radius * 1.06 };
      if (on) { ctx.save(); ctx.globalCompositeOperation = pal.light; glow(ctx, p.x, p.y, 8, pal.rgb.hi, 0.6); ctx.restore(); }
      dot(ctx, p.x, p.y, on ? 1.9 : 1, pal.ink(on ? 0.95 : 0.3));
    }
    // nome della formazione, discreto, sotto il grafo
    const n = wrap(Math.floor(time / HOLD));
    ctx.font = '600 9px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = pal.ink(0.55);
    ctx.fillText(`${NAMES[n]} · ${(Math.floor(time / BAR) % 4) + 1}/4`, center.x, Math.min(env.h - 10, center.y + radius * 1.2));
  },
});
