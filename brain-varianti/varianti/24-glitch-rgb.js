/*
 * 24 · Glitch
 * Il grafo è un segnale digitale che si rompe a tempo: ogni linea è sdoppiata in
 * tre canali (viola profondo, lilla, bianco) che si separano sul rullante; nello
 * stesso istante fette orizzontali scivolano di lato e compaiono blocchi di
 * datamosh. Scanline leggere scavate nel disegno. Le etichette restano intatte.
 */
import { defineVariant, TAU, COUNT, fract, seed, rng, noise2, glow, groove, sphere } from '../kit.js';

const BPM = 140;
const BURST = 0.2; // durata di un glitch (s)

/** Intensità del glitch: rullante (forte), più un colpetto sull'ultimo 1/16 di ogni seconda battuta. */
function glitchAt(time) {
  const stepLen = 60 / BPM / 4;
  const step = Math.floor(time / stepLen);
  let best = { k: 0, id: -1, age: 9 };
  for (let s = step; s >= Math.max(0, step - 8); s--) {
    const s16 = s % 16, bar = Math.floor(s / 16);
    const strong = s16 === 8 ? 1 : s16 === 15 && bar % 2 === 1 ? 0.55 : bar % 4 === 3 && s16 === 13 ? 0.7 : 0;
    if (!strong) continue;
    const age = time - s * stepLen;
    if (age < BURST) { const k = strong * (1 - age / BURST) ** 0.6; if (k > best.k) best = { k, id: s, age }; }
  }
  return best;
}

/** Disegna una forma tre volte (canali) spostata di ±d in orizzontale. */
function chroma(ctx, pal, d, draw, alpha = 1) {
  const day = pal.day;
  ctx.save();
  ctx.globalCompositeOperation = pal.light;
  ctx.translate(-d, 0); draw(pal.deep(alpha * (day ? 0.5 : 0.9)));
  ctx.translate(2 * d, 0); draw(pal.hi(alpha * (day ? 0.55 : 0.75)));
  ctx.restore();
  draw(day ? pal.ink(alpha * 0.85) : pal.spark(alpha * 0.85));
}

export default defineVariant({
  id: 'glitch-rgb',
  name: 'Glitch',
  description: 'Segnale digitale che si rompe a tempo: canali viola e lilla che si separano, fette che scivolano e blocchi datamosh sul rullante.',
  tags: ['tech', 'glitch', 'beat'],
  setup(env) {
    const scratch = document.createElement('canvas');
    // scanline: 1 riga su 3, usata in 'destination-out' (scava solo dove c'è disegno)
    const tile = document.createElement('canvas');
    tile.width = 4; tile.height = 3;
    const t = tile.getContext('2d');
    t.fillStyle = 'rgba(0,0,0,1)'; t.fillRect(0, 2, 4, 1);
    return { scratch, tile, pattern: null };
  },
  layout(env) {
    const { center, radius, time } = env;
    const g = glitchAt(time);
    return Array.from({ length: COUNT }, (_, i) => {
      const a = -Math.PI / 2 + (i * TAU) / COUNT + time * 0.035 + noise2(i * 2.3, time * 0.15) * 0.1;
      const r = radius * (0.93 + 0.08 * noise2(i + 7, time * 0.2));
      const hit = g.k > 0.3 && seed(g.id * 3 + i) < 0.3 ? g.k : 0;
      return { x: center.x + Math.cos(a) * r * 1.1, y: center.y + Math.sin(a) * r * 0.83, flash: hit, glitch: hit };
    });
  },
  under(env) {
    const { ctx, center, radius, hubs, pal, time } = env;
    const gr = groove(time, BPM);
    const g = glitchAt(time);
    const d = 1.8 + gr.snare * 4 + g.k * 5;
    env.state.d = d;
    ctx.lineCap = 'round';
    // ellissi guida tratteggiate
    ctx.setLineDash([2, 6]);
    for (const k of [0.55, 1.28]) {
      ctx.beginPath(); ctx.ellipse(center.x, center.y, radius * k * 1.1, radius * k * 0.83, 0, 0, TAU);
      ctx.strokeStyle = pal.ink(0.13); ctx.lineWidth = 0.7; ctx.stroke();
    }
    ctx.setLineDash([]);
    // raggi nucleo → hub e anello fra gli hub, in tre canali
    chroma(ctx, pal, d, (stroke) => {
      ctx.beginPath();
      // i raggi partono dal bordo del nucleo: in 'lighter' non si sommano in un alone al centro
      hubs.forEach((h) => {
        const dx = h.x - center.x, dy = h.y - center.y, l = Math.hypot(dx, dy) || 1, s0 = env.coreR * 0.62 / l;
        ctx.moveTo(center.x + dx * s0, center.y + dy * s0); ctx.lineTo(h.x, h.y);
      });
      ctx.strokeStyle = stroke; ctx.lineWidth = 0.75; ctx.stroke();
    }, 0.55);
    chroma(ctx, pal, d * 0.7, (stroke) => {
      ctx.beginPath();
      hubs.forEach((h, i) => { const n = hubs[(i + 1) % COUNT]; ctx.moveTo(h.x, h.y); ctx.lineTo(n.x, n.y); });
      ctx.strokeStyle = stroke; ctx.lineWidth = 0.7; ctx.stroke();
    }, 0.32);
    // pacchetti a scatti sui raggi (si muovono a passi di 1/16: niente moto continuo, è digitale)
    const q = Math.floor(time / gr.stepLen);
    hubs.forEach((h, i) => {
      const p = fract(q / 8 + seed(i) );
      const x = center.x + (h.x - center.x) * p, y = center.y + (h.y - center.y) * p;
      ctx.fillStyle = pal.spark(0.75 * Math.sin(p * Math.PI));
      ctx.fillRect(Math.round(x) - 1.5, Math.round(y) - 1.5, 3, 3);
    });
    // rumore digitale: pixel che sfarfallano attorno agli hub sugli hi-hat
    const r = rng(q * 7 + 1);
    ctx.globalCompositeOperation = pal.light;
    for (let k = 0; k < 26; k++) {
      const h = hubs[Math.floor(r() * COUNT)];
      const a = r() * TAU, rr = env.hubSize * (2 + r() * 5);
      const s = r() < 0.2 ? 4 : 2;
      ctx.fillStyle = (r() < 0.5 ? pal.hi : pal.accent)((0.15 + 0.45 * gr.hat) * r());
      ctx.fillRect(Math.round(h.x + Math.cos(a) * rr), Math.round(h.y + Math.sin(a) * rr * 0.7), s, s);
    }
  },
  drawHub(env, hub) {
    const { ctx, pal, hubSize, day } = env;
    const d = (env.state.d ?? 1) + (hub.glitch ?? 0) * 6;
    const r = hubSize * hub.scale;
    ctx.save();
    ctx.globalCompositeOperation = pal.light;
    for (const [dx, col] of [[-d, pal.deep], [d, pal.hi]]) {
      ctx.beginPath(); ctx.arc(hub.x + dx, hub.y, r * 1.02, 0, TAU);
      ctx.fillStyle = col(day ? 0.35 : 0.55); ctx.fill();
    }
    ctx.restore();
    sphere(ctx, hub, r, hub.index, day, hub.flash ?? 0);
  },
  over(env) {
    const { ctx, w, h, dpr, pal, time, center, radius, state, hubs } = env;
    const canvas = ctx.canvas;
    const W = canvas.width, H = canvas.height;
    const g = glitchAt(time);
    const { scratch } = state;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // copia (solo la regione che serve) del disegno attuale nel canvas di appoggio
    const copy = (y = 0, hh = H) => {
      if (scratch.width !== W || scratch.height !== H) { scratch.width = W; scratch.height = H; }
      const s = scratch.getContext('2d');
      y = Math.max(0, Math.min(H, y)); hh = Math.max(0, Math.min(H - y, hh));
      if (hh <= 0) return;
      s.clearRect(0, y, W, hh);
      s.drawImage(canvas, 0, y, W, hh, 0, y, W, hh);
    };
    // banda di "tracking" lenta: una riga sottile che scorre e sposta di poco ciò che attraversa
    const band = fract(time / 7.3);
    const by = Math.round((center.y - radius * 1.2 + band * radius * 2.4) * dpr);
    const bh = Math.round(7 * dpr);
    copy(by, bh);
    const shift = Math.round(noise2(time * 9, 1) * 4 * dpr);
    ctx.clearRect(0, by, W, bh);
    ctx.drawImage(scratch, 0, by, W, bh, shift, by, W, bh);
    ctx.fillStyle = pal.hi(pal.day ? 0.08 : 0.06);
    ctx.fillRect(Math.round((center.x - radius * 1.5) * dpr), by, Math.round(radius * 3 * dpr), Math.max(1, Math.round(dpr)));
    // micro-glitch sugli hi-hat: una fetta sottile accanto a un hub scivola per un attimo
    const gr = groove(time, BPM);
    const eighth = Math.floor(time / (gr.stepLen * 2));
    if (g.k === 0 && seed(eighth * 1.7) < 0.45 && fract(time / (gr.stepLen * 2)) < 0.4) {
      const r = rng(eighth * 31 + 5);
      const hub = hubs[Math.floor(r() * COUNT)];
      const y = Math.round((hub.y + (r() * 2 - 1) * 10) * dpr), hh = Math.round((2 + r() * 5) * dpr);
      copy(y, hh);
      const dx = Math.round((r() < 0.5 ? -1 : 1) * (5 + r() * 10) * dpr);
      const xa = Math.round((hub.x - 70) * dpr), xw = Math.round(140 * dpr);
      ctx.clearRect(xa, y, xw, hh);
      ctx.drawImage(scratch, xa, y, xw, hh, xa + dx, y, xw, hh);
    }
    if (g.k > 0) {
      // a scatti di ~45 ms: il glitch cambia forma tre o quattro volte per colpo
      const r = rng(g.id * 97 + Math.floor(g.age / 0.045));
      copy();
      const x0 = (center.x - radius * 1.45) * dpr, x1 = (center.x + radius * 1.45) * dpr;
      // fette orizzontali
      const n = 3 + Math.floor(r() * 4 * g.k);
      for (let k = 0; k < n; k++) {
        const y = Math.round((center.y + (r() * 2 - 1) * radius * 1.05) * dpr);
        const hh = Math.round((3 + r() * 22 * g.k) * dpr);
        const dx = Math.round((r() * 2 - 1) * 34 * g.k * dpr);
        ctx.clearRect(0, y, W, hh);
        ctx.drawImage(scratch, 0, y, W, hh, dx, y, W, hh);
        // filo di luce sul taglio, solo dove la fetta è spostata
        if (r() < 0.6) {
          ctx.fillStyle = pal.hi(0.5 * g.k);
          const lx = x0 + r() * (x1 - x0) * 0.6;
          ctx.fillRect(lx, y, (x1 - x0) * (0.1 + r() * 0.3), Math.max(1, Math.round(dpr)));
        }
      }
      // blocchi di datamosh: quadrati copiati da un punto vicino, a volte strisciati
      ctx.globalCompositeOperation = 'source-over';
      const blocks = Math.floor(4 + 8 * g.k);
      const bs = Math.round(14 * dpr);
      for (let k = 0; k < blocks; k++) {
        const hub = hubs[Math.floor(r() * COUNT)];
        const bx = Math.round(((hub.x + (r() * 2 - 1) * 40) * dpr) / bs) * bs;
        const byy = Math.round(((hub.y + (r() * 2 - 1) * 30) * dpr) / bs) * bs;
        const cw = bs * (1 + Math.floor(r() * 3)), ch = bs * (1 + Math.floor(r() * 2));
        if (r() < 0.45) {
          // striscia: una colonna di 2 px allungata (pixel sorting)
          ctx.drawImage(scratch, bx, byy, 2, ch, bx, byy, cw * 1.6, ch);
        } else {
          ctx.clearRect(bx, byy, cw, ch);
          ctx.drawImage(scratch, bx + Math.round((r() * 2 - 1) * bs * 2), byy - bs, cw, ch, bx, byy, cw, ch);
        }
        if (r() < 0.5) { ctx.fillStyle = (r() < 0.5 ? pal.accent : pal.hi)((pal.day ? 0.12 : 0.16) * g.k); ctx.fillRect(bx, byy, cw, ch); }
      }
    }
    // scanline leggere, scavate nel disegno (non sporcano lo sfondo, di giorno né di notte)
    if (!state.pattern) state.pattern = ctx.createPattern(state.tile, 'repeat');
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = state.pattern;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.setTransform(W / w, 0, 0, H / h, 0, 0);
    // lampo localizzato sul nucleo al colpo
    ctx.globalCompositeOperation = pal.light;
    glow(ctx, center.x, center.y, env.coreR * 0.8, pal.rgb.accent, g.k * 0.3);
  },
});
