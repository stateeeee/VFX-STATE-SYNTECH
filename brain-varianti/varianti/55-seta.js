/*
 * 55 · Seta
 * Dal nucleo escono dieci nastri di seta luminosi che ondeggiano come in acqua
 * e si posano sugli hub. Ogni nastro ha larghezza variabile e si avvita su se
 * stesso: la faccia in luce brilla, il rovescio si scurisce, e un riflesso
 * morbido scorre dal nucleo all'hub a ogni cassa del groove.
 */
import { defineVariant, TAU, COUNT, clamp, smooth, mix, noise2, groove, seed } from '../kit.js';

const SEG = 44;

function ribbon(env, hub, i) {
  const { center, time, coreR } = env;
  const dx = hub.x - center.x, dy = hub.y - center.y;
  const d = Math.hypot(dx, dy) || 1;
  const a = Math.atan2(dy, dx);
  // due "correnti" lente piegano il nastro a S
  const s1 = noise2(i * 2.7, time * 0.16) * 0.95 + 0.35 * (i % 2 ? 1 : -1);
  const s2 = noise2(i * 2.7 + 40, time * 0.13) * 0.9;
  const p0 = { x: center.x + Math.cos(a) * coreR * 0.5, y: center.y + Math.sin(a) * coreR * 0.5 };
  const c1 = { x: center.x + Math.cos(a + s1) * d * 0.42, y: center.y + Math.sin(a + s1) * d * 0.42 };
  const c2 = { x: hub.x - Math.cos(a + s2) * d * 0.38, y: hub.y - Math.sin(a + s2) * d * 0.38 };
  const pts = [];
  for (let k = 0; k <= SEG; k++) {
    const t = k / SEG, u = 1 - t;
    pts.push({
      x: u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * hub.x,
      y: u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * hub.y,
    });
  }
  return pts;
}

export default defineVariant({
  id: 'seta',
  name: 'Seta',
  description: 'Nastri di seta luminosi fluiscono dal nucleo agli hub: si avvitano, la faccia in luce brilla e un riflesso scorre a ogni cassa.',
  tags: ['morbido', 'elegante', 'beat'],
  layout(env) {
    const { center, radius, time } = env;
    return Array.from({ length: COUNT }, (_, i) => {
      const a = -Math.PI / 2 + (i * TAU) / COUNT + time * 0.014 + noise2(i * 5.1, time * 0.1) * 0.07;
      const r = radius * (0.93 + noise2(i + 21, time * 0.12) * 0.07);
      const g = groove(time - 0.32 - i * 0.03);
      return { x: center.x + Math.cos(a) * r * 1.1, y: center.y + Math.sin(a) * r * 0.84, flash: g.kick * 0.45 };
    });
  },
  under(env) {
    const { ctx, time, pal, hubs, hubSize } = env;
    const W = clamp(hubSize * 2.1, 8, 17);
    const lit = pal.day ? pal.rgb.hi : pal.rgb.hi;
    const shade = pal.day ? pal.rgb.deep : pal.rgb.ink;
    ctx.globalCompositeOperation = pal.light;
    ctx.lineJoin = 'round';
    hubs.forEach((hub, i) => {
      const pts = ribbon(env, hub, i);
      const g = groove(time - i * 0.03);
      // il riflesso che corre: parte su ogni cassa e arriva all'hub in ~0,32 s
      const since = (() => {
        const step = g.stepLen; let back = 0;
        for (; back < 16; back++) if ([0, 7, 10].includes((g.s16 - back + 16) % 16)) break;
        return back * step + (((Math.max(0, time - i * 0.03)) / step) % 1) * step;
      })();
      const run = since / 0.42;
      const twist0 = time * 0.55 + seed(i) * TAU;
      // campioni: bordi L/R (la larghezza firmata incrocia i bordi dove il nastro si gira)
      const S = pts.map((p, k) => {
        const q = pts[Math.min(SEG, k + 1)], o = pts[Math.max(0, k - 1)];
        let nx = -(q.y - o.y), ny = q.x - o.x;
        const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
        const s = k / SEG;
        const theta = twist0 + s * 4.6;
        const c = Math.cos(theta);
        const width = W * Math.pow(Math.sin(Math.PI * clamp(s * 1.04, 0, 1)), 0.75) * (0.3 + 0.7 * smooth(s * 3)) * c;
        const sheen = Math.pow(0.5 + 0.5 * Math.sin(theta + 0.9), 5);
        const band = run < 1.3 ? Math.exp(-(((s - run) / 0.07) ** 2)) * (1 - smooth(run - 0.3)) : 0;
        const fade = smooth(s * 5) * (0.75 + 0.25 * smooth((1 - s) * 6));
        return {
          p, s, c, sheen, band, fade,
          L: { x: p.x + nx * width / 2, y: p.y + ny * width / 2 },
          R: { x: p.x - nx * width / 2, y: p.y - ny * width / 2 },
        };
      });
      // una "pezza" per ogni tratto con la stessa faccia: un solo poligono con un
      // gradiente lungo la corda (niente cuciture fra i segmenti)
      let k0 = 0;
      while (k0 < SEG) {
        const face = S[k0 + 1].c >= 0;
        let k1 = k0 + 1;
        while (k1 < SEG && (S[k1 + 1].c >= 0) === face) k1++;
        const a = S[k0].p, b = S[k1].p;
        const vx = b.x - a.x, vy = b.y - a.y, vv = vx * vx + vy * vy || 1;
        const fill = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
        const edge = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
        const base = face ? (pal.day ? 0.14 : 0.15) : (pal.day ? 0.09 : 0.08);
        let last = -1;
        const stride = Math.max(1, Math.floor((k1 - k0) / 7));
        for (let k = k0; k <= k1; k += (k + stride > k1 && k !== k1) ? k1 - k : stride) {
          const m = S[k];
          const off = clamp(((m.p.x - a.x) * vx + (m.p.y - a.y) * vy) / vv, 0, 1);
          if (off <= last) { if (k === k1) break; continue; }
          last = off;
          const alpha = (base + (face ? m.sheen * (pal.day ? 0.28 : 0.5) : 0) + m.band * 0.5) * m.fade;
          fill.addColorStop(off, `rgba(${face ? lit : shade},${alpha})`);
          edge.addColorStop(off, face ? pal.spark((0.12 + m.sheen * 0.45 + m.band * 0.45) * m.fade) : pal.ink(0.12 * m.fade));
          if (k === k1) break;
        }
        ctx.beginPath();
        ctx.moveTo(S[k0].L.x, S[k0].L.y);
        for (let k = k0 + 1; k <= k1; k++) ctx.lineTo(S[k].L.x, S[k].L.y);
        for (let k = k1; k >= k0; k--) ctx.lineTo(S[k].R.x, S[k].R.y);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        // il bordo della seta: un filo più chiaro sul lato in luce
        ctx.beginPath();
        ctx.moveTo(S[k0].L.x, S[k0].L.y);
        for (let k = k0 + 1; k <= k1; k++) ctx.lineTo(S[k].L.x, S[k].L.y);
        ctx.strokeStyle = edge;
        ctx.lineWidth = 0.6;
        ctx.stroke();
        k0 = k1;
      }
      // anima del nastro: un capello sottile dal nucleo all'hub
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let k = 2; k <= SEG; k += 2) ctx.lineTo(pts[k].x, pts[k].y);
      ctx.strokeStyle = pal.ink(pal.day ? 0.16 : 0.12);
      ctx.lineWidth = 0.4;
      ctx.stroke();
    });
    ctx.globalCompositeOperation = 'source-over';
  },
});
