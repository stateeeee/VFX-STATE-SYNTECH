/*
 * 34 · Micelio
 * Una rete di ife sottilissime cresce dal nucleo verso gli hub e fra hub vicini
 * (fasci di 2-3 filamenti che si separano e si ricongiungono, con ramificazioni
 * che respirano). Sul groove scorrono impulsi di nutrienti: sulla cassa dal nucleo
 * agli hub, sul rullante da hub a hub. Sotto, un feltro statico di ife pre-renderizzato.
 */
import { defineVariant, TAU, COUNT, clamp, fract, smooth, noise2, seed, rng, dot, groove, sphere } from '../kit.js';

const KICKS = [0, 7, 10];
const INTRO = 2.6; // secondi di crescita iniziale

/* Struttura fissa della rete (coordinate locali al lato: s lungo, offset perpendicolare). */
function buildBranch(r, len, depth) {
  const n = 7 + Math.floor(r() * 5);
  const turns = Array.from({ length: n }, () => (r() - 0.5) * 0.55);
  const subs = depth > 0 ? Array.from({ length: 1 + Math.floor(r() * 2) }, () => ({
    at: 2 + Math.floor(r() * (n - 3)), side: r() < 0.5 ? -1 : 1, ang: 0.5 + r() * 0.7,
    ...buildBranch(r, len * (0.35 + r() * 0.3), depth - 1),
  })) : [];
  return { len, turns, subs, ph: r() * TAU };
}
function buildEdge(r, a, b, strands, ampScale, branchCount) {
  return {
    a, b,
    strands: Array.from({ length: strands }, (_, j) => ({
      amp: (j === 0 ? 0.03 : 0.06 + r() * 0.05) * ampScale * (r() < 0.5 ? -1 : 1),
      f1: 4 + r() * 5, f2: 9 + r() * 7, p1: r() * TAU, p2: r() * TAU,
      branches: Array.from({ length: branchCount }, () => ({
        s0: 0.12 + r() * 0.8, side: r() < 0.5 ? -1 : 1, ang: 0.45 + r() * 0.9,
        ...buildBranch(r, 0.06 + r() * 0.11, 1),
      })),
    })),
  };
}
const R = rng(34);
const EDGES = [
  ...Array.from({ length: COUNT }, (_, i) => buildEdge(R, -1, i, 3, 1, 7)),
  ...Array.from({ length: COUNT }, (_, i) => buildEdge(R, i, (i + 1) % COUNT, 2, 1.6, 4)),
];
// ciuffi radiali attorno a ogni hub e al nucleo
const TUFTS = Array.from({ length: COUNT + 1 }, () => Array.from({ length: 12 }, (_, j) => ({
  ang: (j / 12) * TAU + (R() - 0.5) * 0.5, ...buildBranch(R, 0.035 + R() * 0.05, 1),
})));
// spostamento irregolare del raggio di ciascun hub (la colonia non è un cerchio)
const SPREAD = Array.from({ length: COUNT }, (_, i) => 0.84 + seed(i * 9 + 4) * 0.26);

function strandPoint(A, B, st, s, time, e) {
  const dx = B.x - A.x, dy = B.y - A.y;
  const L = Math.hypot(dx, dy) || 1;
  const nx = -dy / L, ny = dx / L;
  const env = Math.sin(Math.PI * s);
  const off = L * env * (st.amp * (Math.sin(s * st.f1 + st.p1) * 0.65 + Math.sin(s * st.f2 + st.p2) * 0.35)
    + noise2(e * 7.1 + st.p1, time * 0.13 + s * 1.5) * 0.025);
  return { x: A.x + dx * s + nx * off, y: A.y + dy * s + ny * off };
}

/** Accoda al path un ramo (polilinea che curva), crescita g 0..1. */
function addBranch(ctx, sub, x, y, theta, g, radius, time, out) {
  const segs = sub.turns.length;
  const shown = g * segs;
  const step = (sub.len * radius) / segs;
  let a = theta + Math.sin(time * 0.45 + sub.ph) * 0.12;
  ctx.moveTo(x, y);
  const pts = [{ x, y }];
  for (let k = 0; k < segs && k < shown; k++) {
    a += sub.turns[k];
    const f = Math.min(1, shown - k);
    x += Math.cos(a) * step * f; y += Math.sin(a) * step * f;
    ctx.lineTo(x, y);
    pts.push({ x, y, a });
  }
  if (out && shown > 0.3) out.push({ x, y, g });
  return pts;
}

export default defineVariant({
  id: 'micelio',
  name: 'Micelio',
  description: 'Una rete di ife sottili cresce fra nucleo ed effetti e fra effetti vicini; sul groove scorrono impulsi di nutrienti lungo i filamenti.',
  tags: ['organico', 'rete', 'beat'],
  setup(env) {
    const { w, h, dpr, center, radius, pal, ctx } = env;
    const doc = ctx.canvas.ownerDocument;
    // feltro statico: centinaia di ife arricciate attorno al grafo
    const felt = doc.createElement('canvas');
    felt.width = Math.round(w * dpr); felt.height = Math.round(h * dpr);
    const f = felt.getContext('2d');
    f.scale(dpr, dpr);
    f.lineCap = 'round';
    const r = rng(99);
    for (let k = 0; k < 520; k++) {
      const a = r() * TAU, d = radius * 1.45 * Math.sqrt(r());
      let x = center.x + Math.cos(a) * d * 1.15, y = center.y + Math.sin(a) * d * 0.9;
      let th = r() * TAU;
      const fade = 1 - d / (radius * 1.5);
      f.beginPath(); f.moveTo(x, y);
      for (let s = 0; s < 9; s++) {
        th += (r() - 0.5) * 0.9;
        x += Math.cos(th) * 4.5; y += Math.sin(th) * 4.5;
        f.lineTo(x, y);
      }
      f.strokeStyle = pal.day ? pal.ink(0.05 + fade * 0.07) : pal.hi(0.04 + fade * 0.08);
      f.lineWidth = 0.5;
      f.stroke();
    }
    const glow = doc.createElement('canvas');
    glow.width = glow.height = 48;
    const gx = glow.getContext('2d');
    const g = gx.createRadialGradient(24, 24, 0, 24, 24, 24);
    g.addColorStop(0, `rgba(${pal.rgb.hi},1)`); g.addColorStop(0.3, `rgba(${pal.rgb.hi},.35)`); g.addColorStop(1, `rgba(${pal.rgb.hi},0)`);
    gx.fillStyle = g; gx.fillRect(0, 0, 48, 48);
    return { felt, glow };
  },
  layout(env) {
    const { center, radius, time } = env;
    return Array.from({ length: COUNT }, (_, i) => {
      const a = -Math.PI / 2 + 0.2 + (i * TAU) / COUNT + (seed(i * 3) - 0.5) * 0.32 + noise2(i * 1.7, time * 0.07) * 0.1;
      const rr = radius * SPREAD[i] * (1 + noise2(i + 20, time * 0.11) * 0.05);
      return { x: center.x + Math.cos(a) * rr * 1.12, y: center.y + Math.sin(a) * rr * 0.86, flash: 0 };
    });
  },
  under(env) {
    const { ctx, hubs, pal, time, radius, center, state, w, h } = env;
    const gr = groove(time);
    const intro = (d, len) => smooth((time - d) / len);
    // feltro (entra in dissolvenza con la crescita)
    ctx.globalAlpha = intro(0.4, 2.2);
    ctx.drawImage(state.felt, 0, 0, w, h);
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalCompositeOperation = pal.light;
    const at = (k) => (k < 0 ? center : hubs[k]);
    const tips = [];
    const main = new Path2D(), side = new Path2D(), fine = new Path2D(), ring = new Path2D();
    EDGES.forEach((e, ei) => {
      const A = at(e.a), B = at(e.b);
      const isRing = e.a >= 0;
      const grow = isRing ? intro(1.2 + (e.a % 5) * 0.12, 1.5) : intro(e.b * 0.05, 1.6);
      if (grow <= 0) return;
      const theta = Math.atan2(B.y - A.y, B.x - A.x);
      e.strands.forEach((st, j) => {
        const path = isRing ? ring : j === 0 ? main : side;
        const N = 34;
        const end = Math.max(1, Math.round(N * grow));
        for (let k = 0; k <= end; k++) {
          const p = strandPoint(A, B, st, Math.min(grow, k / N), time, ei);
          if (k === 0) path.moveTo(p.x, p.y); else path.lineTo(p.x, p.y);
        }
        if (grow < 1) { const p = strandPoint(A, B, st, grow, time, ei); tips.push({ x: p.x, y: p.y, g: 1 }); }
        // ramificazioni che respirano
        st.branches.forEach((br) => {
          const gb = clamp((grow - br.s0) / 0.25, 0, 1) * (0.62 + 0.38 * (0.5 + 0.5 * Math.sin(time * 0.35 + br.ph)));
          if (gb <= 0.02) return;
          const p = strandPoint(A, B, st, br.s0, time, ei);
          const pts = addBranch(fine, br, p.x, p.y, theta + br.side * br.ang, gb, radius, time, tips);
          br.subs.forEach((sb) => {
            const q = pts[Math.min(pts.length - 1, sb.at)];
            if (!q || q.a === undefined) return;
            addBranch(fine, sb, q.x, q.y, q.a + sb.side * sb.ang, gb, radius, time, null);
          });
        });
      });
    });
    // ciuffi radiali (hub e nucleo)
    TUFTS.forEach((tuft, k) => {
      const o = k === COUNT ? center : hubs[k];
      const g = intro(k === COUNT ? 0 : 1 + k * 0.08, 1.2);
      if (g <= 0) return;
      const scale = k === COUNT ? 1.5 : 1;
      tuft.forEach((tb) => addBranch(fine, { ...tb, len: tb.len * scale }, o.x, o.y, tb.ang, g, radius, time, null));
    });
    const day = pal.day;
    ctx.lineWidth = 3; ctx.strokeStyle = pal.hi(day ? 0.05 : 0.035); ctx.stroke(main);
    ctx.lineWidth = 1; ctx.strokeStyle = day ? pal.ink(0.6) : pal.hi(0.55); ctx.stroke(main);
    ctx.lineWidth = 0.65; ctx.strokeStyle = day ? pal.ink(0.38) : pal.hi(0.32); ctx.stroke(side);
    ctx.lineWidth = 0.6; ctx.strokeStyle = day ? pal.ink(0.36) : pal.hi(0.3); ctx.stroke(ring);
    ctx.lineWidth = 0.5; ctx.strokeStyle = day ? pal.ink(0.3) : pal.hi(0.26); ctx.stroke(fine);
    // punte in crescita: puntini chiari
    for (const t of tips) dot(ctx, t.x, t.y, 0.75, pal.spark(day ? 0.45 : 0.5));

    // impulsi di nutrienti
    const bar = gr.stepLen * 16;
    const pulse = (A, B, st, ei, t, size) => {
      for (let tail = 0; tail < 6; tail++) {
        const s = clamp(t - tail * 0.025, 0, 1);
        const p = strandPoint(A, B, st, s, time, ei);
        const a = Math.sin(clamp(t, 0, 1) * Math.PI) * (1 - tail / 6);
        if (tail === 0) {
          ctx.globalAlpha = a * (day ? 0.55 : 0.9);
          ctx.drawImage(state.glow, p.x - size * 5, p.y - size * 5, size * 10, size * 10);
          ctx.globalAlpha = 1;
        }
        dot(ctx, p.x, p.y, size * (1 - tail * 0.12), pal.spark(a));
      }
    };
    if (time > INTRO * 0.6) {
      const barNo = Math.floor(time / bar), inBar = time - barNo * bar;
      // cassa: dal nucleo a 3-4 hub (sottoinsieme che ruota a ogni colpo)
      KICKS.forEach((s, ki) => {
        for (const back of [0, 1]) {
          const t = (inBar - s * gr.stepLen + back * bar) / 0.95;
          if (t <= 0 || t >= 1) continue;
          const n = barNo - back;
          for (let i = 0; i < COUNT; i++) {
            if ((i + n * 3 + ki) % 3 !== 0) continue;
            const e = EDGES[i];
            pulse(center, hubs[i], e.strands[0], i, smooth(t), 1.6);
          }
        }
      });
      // rullante: da hub a hub lungo l'anello
      for (const back of [0, 1]) {
        const t = (inBar - 8 * gr.stepLen + back * bar) / 0.8;
        if (t <= 0 || t >= 1) continue;
        for (let i = (barNo - back) % 2; i < COUNT; i += 2) {
          const e = EDGES[COUNT + i];
          pulse(hubs[e.a], hubs[e.b], e.strands[0], COUNT + i, smooth(t), 1.2);
        }
      }
    }
  },
  drawHub(env, hub) {
    const { ctx, pal, hubSize, time, state } = env;
    const r = hubSize * (hub.scale ?? 1);
    // l'hub si accende quando arriva un impulso della cassa
    const gr = groove(time);
    const bar = gr.stepLen * 16;
    const barNo = Math.floor(time / bar);
    let f = 0;
    KICKS.forEach((s, ki) => {
      for (const back of [0, 1]) {
        const age = time - (barNo - back) * bar - s * gr.stepLen - 0.95;
        if (age > 0 && age < 0.6 && (hub.index + (barNo - back) * 3 + ki) % 3 === 0) f = Math.max(f, Math.exp(-age / 0.18));
      }
    });
    if (time < INTRO * 0.6) f = 0;
    if (f > 0.02) {
      ctx.save();
      ctx.globalCompositeOperation = pal.light;
      ctx.globalAlpha = f * (pal.day ? 0.5 : 0.8);
      ctx.drawImage(state.glow, hub.x - r * 3.5, hub.y - r * 3.5, r * 7, r * 7);
      ctx.restore();
    }
    const g = smooth((time - 1 - hub.index * 0.08) / 1.2);
    sphere(ctx, hub, r * (0.4 + 0.6 * g) * (1 + f * 0.08), hub.index, env.day, f);
  },
});
