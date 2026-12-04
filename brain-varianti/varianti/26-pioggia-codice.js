/*
 * 26 · Pioggia di codice
 * Una pioggia di caratteri viola (esadecimale e simboli, monospazio) cade sulla
 * metà destra: più fitta e luminosa vicino agli hub, rada lontano. Ogni hub è
 * una colonna di luce verticale; sulla cassa le teste delle gocce si accendono.
 * Glifi prerenderizzati in un atlante: migliaia di caratteri senza fillText.
 */
import { defineVariant, TAU, COUNT, clamp, seed, rng, noise2, glow, groove } from '../kit.js';

const BPM = 140;
const GLYPHS = '0123456789ABCDEF<>/*+=-:;$#%&|{}[]01';
const CW = 11, CH = 14;

const fontReady = () => { try { return document.fonts.check('500 11px "JetBrains Mono"'); } catch { return true; } };

function bakeAtlas(color, dpr, bold) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(GLYPHS.length * CW * dpr); c.height = Math.ceil(CH * dpr);
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  g.font = `${bold ? 700 : 500} 11px "JetBrains Mono", monospace`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = color;
  [...GLYPHS].forEach((ch, i) => g.fillText(ch, i * CW + CW / 2, CH / 2 + 0.5));
  return c;
}

export default defineVariant({
  id: 'pioggia-codice',
  name: 'Pioggia di codice',
  description: 'Una pioggia di caratteri viola cade più fitta attorno agli effetti; ogni hub è una colonna di luce e sulla cassa le gocce si accendono.',
  tags: ['tech', 'tipografico', 'beat'],
  setup(env) {
    const { w, h, dpr, pal, center, radius } = env;
    const x0 = Math.max(0, center.x - radius * 1.75);
    const cols = Math.ceil((w - x0) / CW), rows = Math.ceil(h / CH) + 1;
    const r = rng(26);
    const columns = Array.from({ length: cols }, () => ({
      drops: Array.from({ length: 3 }, () => ({ speed: 3 + r() * 9, off: r() * 200, len: 5 + Math.floor(r() * 16) })),
      phase: r() * 100,
    }));
    // colonna di luce: sprite verticale (gradiente) riusato per ogni hub
    const beam = document.createElement('canvas');
    beam.width = Math.ceil(24 * dpr); beam.height = Math.ceil(256 * dpr);
    const b = beam.getContext('2d');
    const gy = b.createLinearGradient(0, 0, 0, beam.height);
    gy.addColorStop(0, pal.hi(0)); gy.addColorStop(0.5, pal.hi(1)); gy.addColorStop(1, pal.hi(0));
    b.fillStyle = gy; b.fillRect(0, 0, beam.width, beam.height);
    b.globalCompositeOperation = 'destination-in';
    const gx = b.createLinearGradient(0, 0, beam.width, 0);
    gx.addColorStop(0, 'rgba(0,0,0,0)'); gx.addColorStop(0.5, 'rgba(0,0,0,1)'); gx.addColorStop(1, 'rgba(0,0,0,0)');
    b.fillStyle = gx; b.fillRect(0, 0, beam.width, beam.height);
    return {
      x0, cols, rows, columns, beam, fontReady: fontReady(),
      body: bakeAtlas(pal.day ? 'rgb(97,48,156)' : 'rgb(180,136,248)', dpr, false),
      head: bakeAtlas(pal.day ? 'rgb(124,58,237)' : 'rgb(246,240,255)', dpr, true),
    };
  },
  layout(env) {
    const { center, radius, time } = env;
    const g = groove(time, BPM);
    return Array.from({ length: COUNT }, (_, i) => {
      const a = -Math.PI / 2 + (i * TAU) / COUNT + time * 0.03 + noise2(i * 1.9, time * 0.1) * 0.08;
      const r = radius * (0.92 + 0.06 * Math.sin(time * 0.4 + i));
      return {
        x: center.x + Math.cos(a) * r * 1.12, y: center.y + Math.sin(a) * r * 0.84,
        flash: g.snare * (i % 2 ? 0.5 : 0.9),
      };
    });
  },
  under(env) {
    const { ctx, h, dpr, center, radius, coreR, hubs, pal, time, state, day } = env;
    // se il font monospazio arriva dopo il primo disegno, rifai l'atlante una volta
    if (!state.fontReady && fontReady()) {
      state.fontReady = true;
      state.body = bakeAtlas(day ? 'rgb(97,48,156)' : 'rgb(180,136,248)', dpr, false);
      state.head = bakeAtlas(day ? 'rgb(124,58,237)' : 'rgb(246,240,255)', dpr, true);
    }
    const { x0, cols, rows, columns, body, head, beam } = state;
    const g = groove(time, BPM);
    const sigma2 = (radius * 0.3) ** 2;
    const near = (x, y) => {
      let m = 0;
      for (const hb of hubs) { const dx = x - hb.x, dy = (y - hb.y) * 0.7; m = Math.max(m, Math.exp(-(dx * dx + dy * dy) / sigma2)); }
      return m;
    };
    const gw = CW * dpr, gh = CH * dpr;
    // colonne di luce degli hub (sotto la pioggia)
    ctx.globalCompositeOperation = pal.light;
    hubs.forEach((hb) => {
      const a = (day ? 0.16 : 0.2) + (hb.flash ?? 0) * 0.2;
      ctx.globalAlpha = a;
      ctx.drawImage(beam, hb.x - 12, hb.y - radius * 1.1, 24, radius * 2.2);
      ctx.globalAlpha = a * 0.5;
      ctx.drawImage(beam, hb.x - 3, hb.y - h, 6, h * 2); // filo sottile a tutta altezza
    });
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    // pioggia
    for (let c = 0; c < cols; c++) {
      const x = x0 + c * CW;
      const cx = x + CW / 2;
      const col = columns[c];
      // densità della colonna: vicinanza orizzontale a un hub
      let colW = 0;
      for (const hb of hubs) colW = Math.max(colW, Math.exp(-((cx - hb.x) ** 2) / (radius * radius * 0.05)));
      const left = clamp((cx - x0) / (radius * 0.9), 0, 1);
      const active = 1 + Math.round(colW * 2);
      for (let k = 0; k < active; k++) {
        const d = col.drops[k];
        const speed = d.speed * (1 + colW * 0.6);
        const total = rows + d.len;
        const headRow = ((time * speed + d.off) % total + total) % total;
        const hr = Math.floor(headRow);
        for (let j = 0; j < d.len; j++) {
          const row = hr - j;
          if (row < 0 || row >= rows) continue;
          const y = row * CH;
          const cy = y + CH / 2;
          const dc = Math.hypot(cx - center.x, cy - center.y);
          if (dc < coreR * 1.25) continue;
          const m = (0.16 + 0.84 * near(cx, cy)) * left * clamp((dc - coreR * 1.25) / (coreR * 0.8), 0, 1);
          if (m < 0.03) continue;
          const tail = 1 - j / d.len;
          const gi = Math.floor(seed(c * 131 + row * 17 + Math.floor(time * (2 + seed(c + row) * 6) + col.phase)) * GLYPHS.length);
          if (j === 0) {
            ctx.globalAlpha = clamp(m * (0.75 + g.kick * 0.5), 0, 1);
            ctx.drawImage(head, gi * gw, 0, gw, gh, x, y, CW, CH);
          } else {
            ctx.globalAlpha = Math.min(1, m * tail * tail * (day ? 0.62 : 0.72));
            ctx.drawImage(body, gi * gw, 0, gw, gh, x, y, CW, CH);
          }
        }
      }
    }
    ctx.globalAlpha = 1;
    // fili sottili nucleo → hub (i canali di dati)
    ctx.beginPath();
    hubs.forEach((hb) => { ctx.moveTo(center.x, center.y); ctx.lineTo(hb.x, hb.y); });
    ctx.strokeStyle = pal.ink(day ? 0.2 : 0.16); ctx.lineWidth = 0.6; ctx.stroke();
    // alone dell'hub (sotto la sfera)
    ctx.globalCompositeOperation = pal.light;
    hubs.forEach((hb) => glow(ctx, hb.x, hb.y, env.hubSize * 4.5, pal.rgb.accent, (day ? 0.14 : 0.22) + (hb.flash ?? 0) * 0.2));
  },
});
