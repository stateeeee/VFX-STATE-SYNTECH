/*
 * 35 · Radici
 * Un albero frattale radiale cresce dal nucleo: dieci rami maestri, rastremati come
 * legno vero, portano ciascuno un frutto (l'hub) e si suddividono in rametti e foglie.
 * Un vento leggero piega di più le punte; sulla cassa la linfa sale dal nucleo ai frutti
 * e qualche petalo si stacca e vola via.
 */
import { defineVariant, TAU, COUNT, clamp, fract, smooth, noise2, seed, rng, dot, groove, sphere, defaultCore } from '../kit.js';

const KICKS = [0, 7, 10];
const MAX_DEPTH = 3;
const R = rng(35);
function twig(depth) {
  return {
    curv: (R() - 0.5) * 0.35, ph: R() * TAU,
    kids: depth >= MAX_DEPTH ? [] : [
      { ang: -(0.3 + R() * 0.35), k: 0.62 + R() * 0.14, ...twig(depth + 1) },
      { ang: 0.3 + R() * 0.35, k: 0.6 + R() * 0.14, ...twig(depth + 1) },
    ],
  };
}
// per ogni ramo maestro: curvatura e quattro rami laterali
const LIMBS = Array.from({ length: COUNT }, (_, i) => ({
  bend: (seed(i * 5 + 1) - 0.5) * 0.32,
  sides: [0.3, 0.46, 0.62, 0.8].map((s, j) => ({
    s: s + (R() - 0.5) * 0.06, side: j % 2 === (i % 2) ? 1 : -1,
    ang: 0.55 + R() * 0.35, len: 0.13 + R() * 0.07 - j * 0.012, ...twig(1),
  })),
}));

/** Vento: intensità coerente nel tempo (raffiche lente), direzione verso destra. */
const windAt = (time) => 0.55 + 0.45 * Math.sin(time * 0.5) + noise2(3.3, time * 0.35) * 0.55;

function limbPoints(c, hub, limb, wind, n = 18) {
  const dx = hub.x - c.x, dy = hub.y - c.y;
  const L = Math.hypot(dx, dy) || 1;
  const nx = -dy / L, ny = dx / L;
  const pts = [];
  for (let k = 0; k <= n; k++) {
    const s = k / n;
    const off = Math.sin(Math.PI * s) * limb.bend * L + Math.sin(Math.PI * s * 2) * limb.bend * L * 0.25;
    // il vento spinge la parte centrale del ramo (gli estremi sono fermi)
    const wv = Math.sin(Math.PI * s) * wind * L * 0.025;
    pts.push({ x: c.x + dx * s + nx * off + wv, y: c.y + dy * s + ny * off });
  }
  return pts;
}
const at = (pts, s) => {
  const f = s * (pts.length - 1), k = Math.min(pts.length - 2, Math.floor(f)), u = f - k;
  const a = pts[k], b = pts[k + 1];
  return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, th: Math.atan2(b.y - a.y, b.x - a.x) };
};

function growTwig(paths, leaves, x, y, th, len, depth, br, wind, time) {
  // piega verso il vento (più forte sulle punte) + fremito
  th += -wind * 0.07 * (depth + 1) * Math.sin(th) + Math.sin(time * 2.1 + br.ph) * 0.025 * depth;
  const ex = x + Math.cos(th) * len, ey = y + Math.sin(th) * len;
  const cx = (x + ex) / 2 - Math.sin(th) * br.curv * len, cy = (y + ey) / 2 + Math.cos(th) * br.curv * len;
  const p = paths[depth];
  p.moveTo(x, y);
  p.quadraticCurveTo(cx, cy, ex, ey);
  if (!br.kids.length) { leaves.push({ x: ex, y: ey, th, ph: br.ph }); return; }
  for (const kid of br.kids) growTwig(paths, leaves, ex, ey, th + kid.ang, len * kid.k, depth + 1, kid, wind, time);
}

export default defineVariant({
  id: 'radici',
  name: 'Radici',
  description: "Un albero frattale radiale cresce dal nucleo: dieci rami di legno rastremato portano gli effetti come frutti, il vento piega le punte e sulla cassa la linfa sale fino ai frutti.",
  tags: ['organico', 'frattale', 'vento'],
  setup(env) {
    const doc = env.ctx.canvas.ownerDocument;
    const glow = doc.createElement('canvas');
    glow.width = glow.height = 48;
    const g = glow.getContext('2d');
    const gr = g.createRadialGradient(24, 24, 0, 24, 24, 24);
    gr.addColorStop(0, `rgba(${env.pal.rgb.hi},1)`); gr.addColorStop(0.3, `rgba(${env.pal.rgb.hi},.35)`); gr.addColorStop(1, `rgba(${env.pal.rgb.hi},0)`);
    g.fillStyle = gr; g.fillRect(0, 0, 48, 48);
    const r = rng(5);
    // petali in volo (posizione in frazioni del canvas, attorno al grafo)
    const petals = Array.from({ length: 22 }, () => ({ x: r(), y: r(), v: 0.02 + r() * 0.03, ph: r() * TAU, s: 1.6 + r() * 1.6 }));
    return { glow, petals };
  },
  layout(env) {
    const { center, radius, time } = env;
    const wind = windAt(time);
    return Array.from({ length: COUNT }, (_, i) => {
      const a = -Math.PI / 2 + 0.31 + (i * TAU) / COUNT + (seed(i * 7) - 0.5) * 0.22;
      const rr = radius * (0.9 + seed(i * 13) * 0.16);
      // i frutti dondolano col vento (più gli esterni in verticale)
      const sway = wind * radius * 0.022 + Math.sin(time * 1.3 + i * 2.1) * radius * 0.006;
      return { x: center.x + Math.cos(a) * rr * 1.1 + sway, y: center.y + Math.sin(a) * rr * 0.88 + Math.sin(time * 0.9 + i) * 1.5, labelAngle: a };
    });
  },
  under(env) {
    const { ctx, hubs, pal, time, radius, center, state, w, h } = env;
    const wind = windAt(time);
    const day = pal.day;
    const gr = groove(time);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const paths = Array.from({ length: MAX_DEPTH + 1 }, () => new Path2D());
    const leaves = [];
    const limbs = hubs.map((hub, i) => limbPoints(center, hub, LIMBS[i], wind));
    limbs.forEach((pts, i) => {
      for (const sd of LIMBS[i].sides) {
        const p = at(pts, sd.s);
        growTwig(paths, leaves, p.x, p.y, p.th + sd.side * sd.ang, radius * sd.len, 1, sd, wind, time);
      }
    });
    // rami maestri rastremati: quattro tratti a spessore decrescente + bagliore
    const wood = day ? pal.deep : pal.ink;
    ctx.globalCompositeOperation = pal.light;
    for (const pts of limbs) {
      ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y);
      for (const p of pts) ctx.lineTo(p.x, p.y);
      ctx.strokeStyle = pal.hi(day ? 0.07 : 0.06); ctx.lineWidth = 9; ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
    const widths = [4.6, 3.3, 2.3, 1.5];
    for (const pts of limbs) {
      const n = pts.length - 1;
      for (let c = 0; c < 4; c++) {
        ctx.beginPath();
        const from = Math.floor((c * n) / 4), to = Math.floor(((c + 1) * n) / 4);
        ctx.moveTo(pts[from].x, pts[from].y);
        for (let k = from + 1; k <= to; k++) ctx.lineTo(pts[k].x, pts[k].y);
        ctx.strokeStyle = wood(day ? 0.82 - c * 0.08 : 0.78 - c * 0.1);
        ctx.lineWidth = widths[c];
        ctx.stroke();
      }
    }
    // rametti per profondità
    const tw = [0, 1.45, 0.95, 0.6];
    const ta = day ? [0, 0.62, 0.5, 0.4] : [0, 0.6, 0.48, 0.38];
    for (let d = 1; d <= MAX_DEPTH; d++) { ctx.lineWidth = tw[d]; ctx.strokeStyle = wood(ta[d]); ctx.stroke(paths[d]); }
    // filo di luce sul legno (il lato in luce)
    if (!day) {
      ctx.globalCompositeOperation = 'lighter';
      for (const pts of limbs) {
        ctx.beginPath(); ctx.moveTo(pts[0].x - 0.8, pts[0].y - 0.8);
        for (const p of pts) ctx.lineTo(p.x - 0.8, p.y - 0.8);
        ctx.strokeStyle = pal.hi(0.22); ctx.lineWidth = 0.7; ctx.stroke();
      }
    }
    // foglie: ellissi orientate che fremono
    const leafPath = new Path2D();
    for (const lf of leaves) {
      const a = lf.th + Math.sin(time * 3 + lf.ph) * 0.25;
      const L = radius * 0.026;
      leafPath.moveTo(lf.x + Math.cos(a) * L * 2, lf.y + Math.sin(a) * L * 2);
      leafPath.ellipse(lf.x + Math.cos(a) * L, lf.y + Math.sin(a) * L, L, L * 0.42, a, 0, TAU);
    }
    ctx.globalCompositeOperation = pal.light;
    ctx.fillStyle = day ? pal.hi(0.38) : pal.accent(0.5);
    ctx.fill(leafPath);
    // boccioli che brillano sull'hi-hat (un sottoinsieme che cambia a ogni battito)
    ctx.globalCompositeOperation = pal.light;
    leaves.forEach((lf, k) => {
      if ((k * 7 + gr.beat) % 9 !== 0) return;
      const a = gr.hat * 0.7 + 0.15;
      dot(ctx, lf.x, lf.y, 1.2, pal.spark(a * (day ? 0.7 : 0.9)));
    });
    // linfa: sulla cassa sale dal nucleo ai frutti (metà dei rami per colpo)
    const bar = gr.stepLen * 16;
    const barNo = Math.floor(time / bar), inBar = time - barNo * bar;
    KICKS.forEach((s, ki) => {
      for (const back of [0, 1]) {
        const t = (inBar - s * gr.stepLen + back * bar) / 0.7;
        if (t <= 0 || t >= 1) continue;
        limbs.forEach((pts, i) => {
          if ((i + ki + (barNo - back)) % 2) return;
          for (let tail = 0; tail < 6; tail++) {
            const p = at(pts, clamp(smooth(t) - tail * 0.03, 0, 1));
            const a = Math.sin(t * Math.PI) * (1 - tail / 6);
            if (tail === 0) { ctx.globalAlpha = a * (day ? 0.5 : 0.85); ctx.drawImage(state.glow, p.x - 9, p.y - 9, 18, 18); ctx.globalAlpha = 1; }
            dot(ctx, p.x, p.y, 1.8 - tail * 0.22, pal.spark(a));
          }
        });
      }
    });
    // petali portati dal vento (solo nella metà destra, piano)
    ctx.globalCompositeOperation = 'source-over';
    for (const pt of state.petals) {
      const x = (0.42 + fract(pt.x + time * pt.v * (0.6 + wind * 0.5)) * 0.62) * w;
      const y = (fract(pt.y + time * pt.v * 0.25) * 0.9 + 0.05) * h + Math.sin(time * 1.4 + pt.ph) * 10;
      const fade = Math.sin(fract(pt.x + time * pt.v * (0.6 + wind * 0.5)) * Math.PI);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(time * 1.7 + pt.ph);
      ctx.scale(1, Math.abs(Math.sin(time * 2.3 + pt.ph)) * 0.8 + 0.2);
      ctx.beginPath(); ctx.ellipse(0, 0, pt.s, pt.s * 0.55, 0, 0, TAU);
      ctx.fillStyle = day ? pal.hi(0.35 * fade) : pal.hi(0.4 * fade);
      ctx.fill();
      ctx.restore();
    }
  },
  drawHub(env, hub) {
    const { ctx, pal, hubSize, time, state } = env;
    const r = hubSize * (hub.scale ?? 1);
    const gr = groove(time);
    const bar = gr.stepLen * 16;
    const barNo = Math.floor(time / bar);
    let f = 0;
    KICKS.forEach((s, ki) => {
      for (const back of [0, 1]) {
        const age = time - (barNo - back) * bar - s * gr.stepLen - 0.7;
        if (age > 0 && age < 0.6 && (hub.index + ki + barNo - back) % 2 === 0) f = Math.max(f, Math.exp(-age / 0.2));
      }
    });
    // calice: un anello sottile attorno al frutto
    ctx.beginPath();
    ctx.arc(hub.x, hub.y, r * 1.75, 0, TAU);
    ctx.strokeStyle = pal.ink(0.28 + f * 0.4);
    ctx.lineWidth = 0.8;
    ctx.stroke();
    if (f > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = pal.light;
      ctx.globalAlpha = f * (pal.day ? 0.5 : 0.85);
      ctx.drawImage(state.glow, hub.x - r * 3.4, hub.y - r * 3.4, r * 6.8, r * 6.8);
      ctx.restore();
    }
    sphere(ctx, hub, r * 1.12 * (1 + f * 0.08), hub.index, env.day, f);
  },
  drawCore(env) {
    // radura sotto la scritta: i rami maestri non coprono "VFX Syntech"
    const { ctx, center, coreR, pal } = env;
    const y = center.y + coreR * 0.45;
    const g = ctx.createRadialGradient(center.x, y, 0, center.x, y, coreR * 1.15);
    g.addColorStop(0, `rgba(${pal.bg},.92)`); g.addColorStop(0.55, `rgba(${pal.bg},.7)`); g.addColorStop(1, `rgba(${pal.bg},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(center.x - coreR * 1.2, y - coreR * 1.2, coreR * 2.4, coreR * 2.4);
    defaultCore(env);
  },
});
