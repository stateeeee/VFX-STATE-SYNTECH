/*
 * 23 · Circuito
 * Il nucleo è un chip (die perla al centro, "VFX Syntech" stampato sopra); dieci
 * piste di circuito stampato a 45°/90° lo collegano ai pad degli effetti, con via
 * sulle curve. Sul groove trap partono pacchetti di dati luminosi verso gli hub
 * (cassa) e di ritorno verso il chip (rullante). Sotto, un PCB tenue di piste.
 */
import { defineVariant, TAU, COUNT, clamp, seed, rng, dot, glow, groove } from '../kit.js';

const BPM = 140;
const KICKS = [0, 7, 10];
const OUT_TIME = 0.52; // secondi di viaggio chip → hub
const BACK_TIME = 0.7; // secondi di viaggio hub → chip

/* ── polilinee ── */
function lengths(pts) {
  const L = [0];
  for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  return L;
}
function pointAt(pts, L, s) {
  s = clamp(s, 0, L[L.length - 1]);
  let i = 1;
  while (i < L.length - 1 && L[i] < s) i++;
  const seg = L[i] - L[i - 1] || 1;
  const k = (s - L[i - 1]) / seg;
  return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * k, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * k };
}
function subPath(ctx, pts, L, s0, s1) {
  const a = pointAt(pts, L, s0);
  ctx.moveTo(a.x, a.y);
  for (let i = 1; i < pts.length - 1; i++) if (L[i] > s0 && L[i] < s1) ctx.lineTo(pts[i].x, pts[i].y);
  const b = pointAt(pts, L, s1);
  ctx.lineTo(b.x, b.y);
}
/** Percorso ottilineare a→b: prima la diagonale poi il tratto dritto (o viceversa). */
function octi(a, b, diagFirst) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d = Math.min(Math.abs(dx), Math.abs(dy));
  const diag = { x: Math.sign(dx) * d, y: Math.sign(dy) * d };
  const mid = diagFirst ? { x: a.x + diag.x, y: a.y + diag.y } : { x: b.x - diag.x, y: b.y - diag.y };
  return [a, mid, b];
}

/** Polilinea spostata di d px a lato (giunti a mitra: le piste restano parallele a 45°/90°). */
function offsetPath(pts, d) {
  const n = (a, b) => { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1; return { x: -(b.y - a.y) / l, y: (b.x - a.x) / l }; };
  return pts.map((p, i) => {
    const n1 = i > 0 ? n(pts[i - 1], p) : n(p, pts[i + 1]);
    const n2 = i < pts.length - 1 ? n(p, pts[i + 1]) : n1;
    const k = 1 + n1.x * n2.x + n1.y * n2.y;
    return { x: p.x + ((n1.x + n2.x) / k) * d, y: p.y + ((n1.y + n2.y) / k) * d };
  });
}

/** Eventi del groove (cassa / rullante) negli ultimi `span` secondi. */
function recentHits(time, which, span) {
  const stepLen = 60 / BPM / 4;
  const out = [];
  const last = Math.floor(time / stepLen);
  for (let s = Math.max(0, Math.floor((time - span) / stepLen)); s <= last; s++) {
    const s16 = s % 16;
    if (which === 'kick' ? KICKS.includes(s16) : s16 === 8) out.push({ step: s, t: s * stepLen });
  }
  return out;
}
const chosen = (step, i) => seed(step * 13.7 + i * 3.1) < 0.42;

/** Piste dal chip agli hub: uscita dal lato del chip rivolto all'hub, pin distribuiti per lato. */
function routes(env) {
  const { center, coreR, hubs } = env;
  const half = coreR * 1.02;
  const sides = { r: [], l: [], t: [], b: [] };
  hubs.forEach((h, i) => {
    const dx = h.x - center.x, dy = h.y - center.y;
    const side = Math.abs(dx) * 0.8 > Math.abs(dy) ? (dx > 0 ? 'r' : 'l') : (dy > 0 ? 'b' : 't');
    sides[side].push(i);
  });
  const out = [];
  for (const [side, list] of Object.entries(sides)) {
    const horiz = side === 'r' || side === 'l';
    list.sort((a, b) => (horiz ? hubs[a].y - hubs[b].y : hubs[a].x - hubs[b].x));
    list.forEach((i, k) => {
      const off = (k - (list.length - 1) / 2) * half * 0.42;
      const n = { r: [1, 0], l: [-1, 0], t: [0, -1], b: [0, 1] }[side];
      const pin = horiz ? { x: center.x + n[0] * half, y: center.y + off } : { x: center.x + off, y: center.y + n[1] * half };
      const stub = { x: pin.x + n[0] * (10 + k * 7), y: pin.y + n[1] * (10 + k * 7) };
      const h = hubs[i];
      const pts = [pin, ...octi(stub, h, i % 2 === 0)];
      // togli i vertici doppi (tratti di lunghezza zero)
      const clean = pts.filter((p, j) => j === 0 || Math.hypot(p.x - pts[j - 1].x, p.y - pts[j - 1].y) > 0.5);
      out[i] = { pts: clean, L: lengths(clean), side };
    });
  }
  return out;
}

/** PCB di fondo: piste casuali a 45°/90° con via, prerenderizzate una volta. */
function bakeBoard(env) {
  const { w, h, dpr, pal, center, radius } = env;
  const c = document.createElement('canvas');
  c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  const r = rng(23);
  const grid = 8;
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (let n = 0; n < 70; n++) {
    let x = Math.round((center.x + (r() * 2 - 1) * radius * 1.6) / grid) * grid;
    let y = Math.round((r() * h) / grid) * grid;
    if (Math.hypot(x - center.x, y - center.y) < radius * 0.32) continue;
    let dir = Math.floor(r() * 8);
    const fade = clamp(1 - Math.max(0, center.x - radius * 1.25 - x) / (radius * 0.9), 0, 1);
    if (fade <= 0) continue;
    const alpha = (0.05 + r() * 0.07) * fade;
    g.beginPath(); g.moveTo(x, y);
    const start = { x, y };
    const segs = 2 + Math.floor(r() * 4);
    for (let s = 0; s < segs; s++) {
      dir = (dir + [0, 1, 7, 0, 1, 7][Math.floor(r() * 6)]) % 8;
      const a = (dir * TAU) / 8;
      const len = grid * (2 + Math.floor(r() * 7));
      x += Math.round(Math.cos(a)) * len; y += Math.round(Math.sin(a)) * len;
      g.lineTo(x, y);
    }
    g.strokeStyle = pal.ink(alpha); g.lineWidth = r() < 0.2 ? 1.6 : 0.8; g.stroke();
    for (const p of [start, { x, y }]) {
      g.beginPath(); g.arc(p.x, p.y, 2, 0, TAU);
      g.strokeStyle = pal.ink(alpha * 1.4); g.lineWidth = 0.8; g.stroke();
    }
  }
  // piccoli componenti SMD (rettangoli con due pad)
  for (let n = 0; n < 16; n++) {
    const x = center.x + (r() * 2 - 1) * radius * 1.4, y = r() * h;
    if (Math.hypot(x - center.x, y - center.y) < radius * 0.4 || x < center.x - radius * 1.3) continue;
    const vert = r() < 0.5, a = 0.08 + r() * 0.06;
    g.save(); g.translate(Math.round(x), Math.round(y)); if (vert) g.rotate(Math.PI / 2);
    g.strokeStyle = pal.ink(a); g.lineWidth = 0.8; g.strokeRect(-6, -3, 12, 6);
    g.fillStyle = pal.ink(a * 1.2); g.fillRect(-6, -3, 3, 6); g.fillRect(3, -3, 3, 6);
    g.restore();
  }
  return c;
}

export default defineVariant({
  id: 'circuito',
  name: 'Circuito',
  description: 'Il nucleo è un chip: piste di circuito stampato a 45°/90° portano agli effetti e sul groove trap corrono pacchetti di dati luminosi.',
  tags: ['tech', 'beat', 'geometrico'],
  setup(env) {
    return { board: bakeBoard(env) };
  },
  layout(env) {
    const { center, radius, time } = env;
    const kicks = recentHits(time, 'kick', 1.6);
    return Array.from({ length: COUNT }, (_, i) => {
      const a = -Math.PI / 2 + (i * TAU) / COUNT + (seed(i + 4) - 0.5) * 0.22;
      const r = radius * (0.9 + seed(i + 40) * 0.14);
      // sulla griglia di 4 px: le piste restano nitide
      const x = Math.round((center.x + Math.cos(a) * r * 1.1) / 4) * 4;
      const y = Math.round((center.y + Math.sin(a) * r * 0.84) / 4) * 4;
      let flash = 0;
      for (const k of kicks) {
        if (!chosen(k.step, i)) continue;
        const age = time - (k.t + i * 0.012 + OUT_TIME);
        if (age >= 0) flash = Math.max(flash, Math.exp(-age / 0.16));
      }
      return { x, y, flash: flash * 0.95 };
    });
  },
  under(env) {
    const { ctx, w, h, center, coreR, hubs, pal, time, state, day } = env;
    ctx.drawImage(state.board, 0, 0, w, h);
    const R = routes(env);
    state.routes = R;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // piste: alone largo + rame + filo centrale
    R.forEach((r, i) => {
      const f = hubs[i].flash ?? 0;
      // bus: due piste gemelle sottili che si fermano prima del pad su una via
      for (const side of [-1, 1]) {
        if (seed(i * 5 + side) < 0.35) continue;
        const twin = offsetPath(r.pts.slice(1), side * 4.5);
        const TL = lengths(twin), stop = TL[TL.length - 1] * (0.45 + seed(i * 9 + side) * 0.3);
        ctx.beginPath(); subPath(ctx, twin, TL, 0, stop);
        ctx.strokeStyle = pal.ink(0.2); ctx.lineWidth = 0.7; ctx.stroke();
        const e = pointAt(twin, TL, stop);
        ctx.beginPath(); ctx.arc(e.x, e.y, 1.8, 0, TAU); ctx.strokeStyle = pal.ink(0.4); ctx.lineWidth = 0.8; ctx.stroke();
      }
      ctx.beginPath(); r.pts.forEach((p, j) => (j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.strokeStyle = pal.ink(0.07 + f * 0.1); ctx.lineWidth = 5; ctx.stroke();
      ctx.strokeStyle = pal.ink(0.42 + f * 0.3); ctx.lineWidth = 1.3; ctx.stroke();
      // via sulle curve
      for (let j = 1; j < r.pts.length - 1; j++) {
        const p = r.pts[j];
        dot(ctx, p.x, p.y, 2.6, day ? `rgba(${pal.bg},1)` : 'rgba(10,7,16,1)');
        ctx.beginPath(); ctx.arc(p.x, p.y, 2.6, 0, TAU);
        ctx.strokeStyle = pal.ink(0.7); ctx.lineWidth = 1; ctx.stroke();
      }
      // pad quadrato attorno all'hub
      const hub = hubs[i], s = env.hubSize * 1.9;
      ctx.strokeStyle = pal.ink(0.35 + f * 0.5); ctx.lineWidth = 1;
      ctx.strokeRect(hub.x - s, hub.y - s, s * 2, s * 2);
      const c = s * 0.45;
      ctx.beginPath();
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        ctx.moveTo(hub.x + sx * (s + 3), hub.y + sy * (s + 3 - c));
        ctx.lineTo(hub.x + sx * (s + 3), hub.y + sy * (s + 3));
        ctx.lineTo(hub.x + sx * (s + 3 - c), hub.y + sy * (s + 3));
      }
      ctx.strokeStyle = pal.ink(0.22 + f * 0.6); ctx.stroke();
    });
    // chip: corpo, pin sui quattro lati, tacca di orientamento
    const half = coreR * 1.02;
    ctx.fillStyle = day ? `rgba(${pal.bg},0.94)` : 'rgba(12,8,19,0.94)';
    ctx.beginPath(); ctx.roundRect(center.x - half, center.y - half, half * 2, half * 2, 4); ctx.fill();
    ctx.strokeStyle = pal.ink(0.75); ctx.lineWidth = 1.1; ctx.stroke();
    ctx.fillStyle = pal.ink(0.55);
    for (let k = 0; k < 7; k++) {
      const o = (k - 3) * half * 0.27;
      ctx.fillRect(center.x + o - 1.2, center.y - half - 5, 2.4, 4);
      ctx.fillRect(center.x + o - 1.2, center.y + half + 1, 2.4, 4);
      ctx.fillRect(center.x - half - 5, center.y + o - 1.2, 4, 2.4);
      ctx.fillRect(center.x + half + 1, center.y + o - 1.2, 4, 2.4);
    }
    dot(ctx, center.x - half + 6, center.y - half + 6, 1.6, pal.ink(0.6));
    ctx.strokeStyle = pal.ink(0.18); ctx.lineWidth = 0.7;
    ctx.strokeRect(center.x - half + 3.5, center.y - half + 3.5, half * 2 - 7, half * 2 - 7);
    // il die si accende sul basso
    const g = groove(time, BPM);
    ctx.globalCompositeOperation = pal.light;
    glow(ctx, center.x, center.y - coreR * 0.05, coreR * 0.9, pal.rgb.accent, (day ? 0.12 : 0.16) + g.bass * 0.18);
  },
  over(env) {
    const { ctx, center, pal, time, state, hubs } = env;
    const R = state.routes;
    if (!R) return;
    ctx.globalCompositeOperation = pal.light;
    ctx.lineCap = 'round';
    const packet = (r, s, trail, strong) => {
      const total = r.L[r.L.length - 1];
      const s1 = clamp(s, 0, total), s0 = clamp(s - trail, 0, total);
      if (s1 - s0 < 0.5) return;
      ctx.beginPath(); subPath(ctx, r.pts, r.L, s0, s1);
      ctx.strokeStyle = pal.hi(0.35 * strong); ctx.lineWidth = 3.4; ctx.stroke();
      ctx.strokeStyle = pal.spark(0.95 * strong); ctx.lineWidth = 1.5; ctx.stroke();
      const p = pointAt(r.pts, r.L, s1);
      glow(ctx, p.x, p.y, 10, pal.rgb.hi, 0.55 * strong);
      dot(ctx, p.x, p.y, 1.9, pal.spark(strong));
    };
    // cassa: pacchetti chip → hub
    for (const k of recentHits(time, 'kick', OUT_TIME + 0.2)) {
      R.forEach((r, i) => {
        if (!chosen(k.step, i)) return;
        const u = (time - k.t - i * 0.012) / OUT_TIME;
        if (u < 0 || u > 1.15) return;
        const total = r.L[r.L.length - 1];
        const e = 1 - (1 - Math.min(u, 1)) ** 2;
        packet(r, e * total, 38 * (1 - Math.max(0, u - 1) / 0.15), 1 - Math.max(0, u - 1) / 0.15);
      });
    }
    // rullante: risposta hub → chip, più tenue (percorso al contrario)
    for (const k of recentHits(time, 'snare', BACK_TIME + 0.1)) {
      R.forEach((r, i) => {
        if (chosen(k.step, i) || seed(k.step + i * 7.3) > 0.5) return;
        const u = (time - k.t) / BACK_TIME;
        if (u < 0 || u > 1) return;
        const total = r.L[r.L.length - 1];
        const s = total * (1 - u * u);
        const rev = { pts: [...r.pts].reverse(), L: lengths([...r.pts].reverse()) };
        packet(rev, total - s, 22, 0.55 * Math.sin(u * Math.PI));
      });
    }
    // pad degli hub che hanno appena ricevuto
    hubs.forEach((hub) => {
      const f = hub.flash ?? 0;
      if (f > 0.02) glow(ctx, hub.x, hub.y, env.hubSize * 4, pal.rgb.hi, f * 0.35);
    });
    // scintilla lenta e costante sul perimetro del chip (il clock)
    const half = env.coreR * 1.02, per = half * 8;
    const s = ((time * 60) % per + per) % per;
    const side = Math.floor(s / (half * 2)), o = (s % (half * 2)) - half;
    const p = [{ x: center.x + o, y: center.y - half }, { x: center.x + half, y: center.y + o },
      { x: center.x - o, y: center.y + half }, { x: center.x - half, y: center.y - o }][side];
    dot(ctx, p.x, p.y, 1.4, pal.spark(0.8));
    glow(ctx, p.x, p.y, 7, pal.rgb.hi, 0.4);
    // LED di stato sotto il chip: lampeggiano sugli hi-hat
    const g = groove(time, BPM);
    for (let k = 0; k < 4; k++) {
      const on = k === g.step % 4 ? g.hat : 0.12;
      const x = center.x - half + 8 + k * 6, y = center.y + half + 12;
      dot(ctx, x, y, 1.3, pal.spark(0.25 + on * 0.7));
    }
  },
});
