/*
 * 74 · Diamante
 * Il nucleo è un diamante taglio brillante in 3D vero (tavola, corona, padiglione)
 * che ruota: ogni faccetta ha la sua luce e il suo "fuoco", con scintille a croce
 * dove il riflesso colpisce. Gli hub sono gemme più piccole dello stesso taglio;
 * fasci di luce rifratta li legano al nucleo. Cassa = lampo sulle faccette.
 */
import { defineVariant, TAU, COUNT, clamp, fract, seed, groove, rotate, coreLabel, noise2 } from '../kit.js';

/* Gemma a taglio brillante con n punti di cintura (n pari). Vertici in unità di raggio, y verso il basso. */
function buildGem(n) {
  const m = n / 2;
  const V = [];
  const T = [], G = [], P = [];
  for (let k = 0; k < m; k++) { const a = (k / m) * TAU; T.push(V.length); V.push([Math.cos(a) * 0.56, -0.4, Math.sin(a) * 0.56]); }
  for (let j = 0; j < n; j++) { const a = (j / n) * TAU; G.push(V.length); V.push([Math.cos(a), 0, Math.sin(a)]); }
  for (let k = 0; k < m; k++) { const a = (k / m) * TAU + Math.PI / m; P.push(V.length); V.push([Math.cos(a) * 0.42, 0.5, Math.sin(a) * 0.42]); }
  const C = V.length; V.push([0, 0.95, 0]);
  const F = [T.slice()];
  for (let k = 0; k < m; k++) {
    const t0 = T[k], t1 = T[(k + 1) % m];
    const g0 = G[2 * k], g1 = G[2 * k + 1], g2 = G[(2 * k + 2) % n];
    const p0 = P[k], pm = P[(k - 1 + m) % m];
    F.push([t0, t1, g1], [t0, g1, g0], [t1, g2, g1]);
    F.push([g0, g1, p0], [g1, g2, p0], [g0, p0, pm], [p0, P[(k + 1) % m], C]);
  }
  // orienta ogni faccia verso l'esterno (punto interno ≈ (0, .15, 0))
  return { V, F: F.map((f) => {
    const [a, b, c] = f.map((i) => V[i]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0];
    const cx = f.reduce((s, i) => s + V[i][0], 0) / f.length, cy = f.reduce((s, i) => s + V[i][1], 0) / f.length - 0.15, cz = f.reduce((s, i) => s + V[i][2], 0) / f.length;
    return nx * cx + ny * cy + nz * cz < 0 ? f.slice().reverse() : f;
  }) };
}
const BIG = buildGem(16);
const SMALL = buildGem(8);
const LIGHT = (() => { const l = [-0.45, -0.75, 0.55]; const d = Math.hypot(...l); return l.map((v) => v / d); })();

/* Rampa di colore delle faccette: dal viola notte al bianco. */
function ramp(day) {
  return day
    ? [[46, 14, 92], [97, 48, 156], [150, 112, 246], [226, 216, 255], [255, 255, 255]]
    : [[20, 8, 40], [91, 33, 182], [176, 140, 250], [234, 224, 255], [255, 255, 255]];
}
function shadeColor(stops, b, a = 1) {
  const x = clamp(b, 0, 0.999) * (stops.length - 1);
  const i = Math.floor(x), f = x - i;
  const p = stops[i], q = stops[i + 1];
  return `rgba(${Math.round(p[0] + (q[0] - p[0]) * f)},${Math.round(p[1] + (q[1] - p[1]) * f)},${Math.round(p[2] + (q[2] - p[2]) * f)},${a})`;
}

/* Disegna una gemma; restituisce i punti in cui far scoccare una scintilla. */
function drawGem(ctx, gem, cx, cy, R, ax, ay, stops, day, boost, phase) {
  const P = gem.V.map((v) => { const r = rotate(v, 0, ay, 0); return rotate(r, ax, 0, 0); });
  const faces = gem.F.map((f, idx) => {
    const a = P[f[0]], b = P[f[1]], c = P[f[2]];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0];
    const d = Math.hypot(nx, ny, nz) || 1; nx /= d; ny /= d; nz /= d;
    const z = f.reduce((s, i) => s + P[i][2], 0) / f.length;
    return { f, idx, nx, ny, nz, z };
  }).sort((p, q) => p.z - q.z);
  const sparks = [];
  ctx.lineJoin = 'round';
  // facce posteriori: solo spigoli tenui (trasparenza del cristallo)
  for (const fc of faces) {
    if (fc.nz >= 0) continue;
    ctx.beginPath();
    fc.f.forEach((i, k) => { const p = P[i]; if (k) ctx.lineTo(cx + p[0] * R, cy + p[1] * R); else ctx.moveTo(cx + p[0] * R, cy + p[1] * R); });
    ctx.closePath();
    ctx.fillStyle = day ? 'rgba(124,58,237,.10)' : 'rgba(91,33,182,.22)';
    ctx.fill();
  }
  for (const fc of faces) {
    if (fc.nz < 0) continue;
    const diff = Math.max(0, fc.nx * LIGHT[0] + fc.ny * LIGHT[1] + fc.nz * LIGHT[2]);
    const hx = LIGHT[0], hy = LIGHT[1], hz = LIGHT[2] + 1, hd = Math.hypot(hx, hy, hz);
    const spec = Math.max(0, (fc.nx * hx + fc.ny * hy + fc.nz * hz) / hd) ** 24;
    const fire = 0.5 + 0.5 * Math.sin(ay * 5 + fc.idx * 2.39 + phase);
    const b = 0.14 + 0.5 * diff + 0.42 * fire ** 3 + 0.9 * spec + boost * 0.3;
    ctx.beginPath();
    let sx = 0, sy = 0;
    fc.f.forEach((i, k) => {
      const p = P[i];
      const x = cx + p[0] * R, y = cy + p[1] * R;
      sx += x; sy += y;
      if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    });
    ctx.closePath();
    ctx.fillStyle = shadeColor(stops, b, 0.96);
    ctx.fill();
    ctx.strokeStyle = day ? `rgba(46,14,92,${0.35 + 0.2 * (1 - b)})` : `rgba(246,240,255,${0.16 + 0.3 * b})`;
    ctx.lineWidth = Math.max(0.4, R * 0.018);
    ctx.stroke();
    if (spec + fire ** 8 * 0.6 + boost * fire ** 6 > 0.5) sparks.push({ x: sx / fc.f.length, y: sy / fc.f.length, s: clamp(spec + fire ** 8 * 0.6 + boost * fire ** 6, 0, 1.3) });
  }
  return sparks;
}

/* Scintilla a croce: quattro raggi sottili e alone (sprite). */
function crossSprite(doc, day) {
  const S = 128;
  const c = doc.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const rgb = day ? '124,58,237' : '255,255,255';
  const rg = g.createRadialGradient(64, 64, 0, 64, 64, 30);
  rg.addColorStop(0, `rgba(${rgb},.9)`); rg.addColorStop(0.25, `rgba(${rgb},.25)`); rg.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = rg;
  g.fillRect(0, 0, S, S);
  g.translate(64, 64);
  for (let k = 0; k < 4; k++) {
    const lg = g.createLinearGradient(0, 0, 63, 0);
    lg.addColorStop(0, `rgba(${rgb},1)`); lg.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = lg;
    g.beginPath(); g.moveTo(0, -2.2); g.lineTo(63, 0); g.lineTo(0, 2.2); g.closePath(); g.fill();
    g.rotate(Math.PI / 2);
  }
  if (day) { // di giorno un cuore bianco per farla "brillare" sul viola
    g.fillStyle = 'rgba(255,255,255,.95)';
    g.beginPath(); g.arc(0, 0, 3, 0, TAU); g.fill();
  }
  return c;
}

export default defineVariant({
  id: 'diamante',
  name: 'Diamante',
  description: 'Il nucleo è un diamante taglio brillante in 3D che ruota e lampeggia sulle faccette; gli effetti sono gemme più piccole legate da fasci di luce rifratta.',
  tags: ['trap', '3d', 'bling'],
  setup(env) {
    const doc = env.ctx.canvas.ownerDocument;
    const dust = Array.from({ length: 70 }, (_, k) => ({ a: seed(k) * TAU, r: 0.25 + seed(k + 40) * 1.35, p: seed(k + 90), s: 0.4 + seed(k + 130) }));
    return { cross: crossSprite(doc, env.day), stops: ramp(env.day), dust, sparks: [] };
  },
  layout(env) {
    const { center, radius, time } = env;
    return Array.from({ length: COUNT }, (_, i) => {
      const a = -Math.PI / 2 + (i * TAU) / COUNT + time * 0.04;
      const r = radius * (1 + noise2(i * 2.3, time * 0.25) * 0.04);
      const g = groove(time - i * 0.03);
      return {
        x: center.x + Math.cos(a) * r * 1.1,
        y: center.y + Math.sin(a) * r * 0.82 + Math.sin(time * 0.9 + i) * radius * 0.02,
        scale: 1.45, flash: g.kick * 0.8, spin: time * (0.7 + seed(i) * 0.5) + i * 1.3,
      };
    });
  },
  under(env) {
    const { ctx, center, radius, hubs, time, pal, state, coreR } = env;
    const g = groove(time);
    ctx.globalCompositeOperation = pal.light;
    // fasci di luce rifratta nucleo → gemme (cunei sottili che respirano)
    hubs.forEach((h, i) => {
      const dx = h.x - center.x, dy = h.y - center.y;
      const d = Math.hypot(dx, dy);
      const nx = -dy / d, ny = dx / d;
      const breathe = 0.5 + 0.5 * Math.sin(time * 1.4 + i * 0.8);
      const w = coreR * (0.22 + 0.1 * breathe + g.kick * 0.12);
      const lg = ctx.createLinearGradient(center.x, center.y, h.x, h.y);
      const a = (env.day ? 0.13 : 0.16) + 0.1 * breathe + g.kick * 0.12;
      lg.addColorStop(0, pal.hi(a)); lg.addColorStop(0.75, pal.ink(a * 0.35)); lg.addColorStop(1, pal.ink(0));
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(center.x + nx * w, center.y + ny * w);
      ctx.lineTo(h.x + nx * 1.2, h.y + ny * 1.2);
      ctx.lineTo(h.x - nx * 1.2, h.y - ny * 1.2);
      ctx.lineTo(center.x - nx * w, center.y - ny * w);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(center.x, center.y); ctx.lineTo(h.x, h.y);
      ctx.strokeStyle = pal.ink(0.22 + 0.15 * breathe);
      ctx.lineWidth = 0.6;
      ctx.stroke();
    });
    // pulviscolo che scintilla
    state.dust.forEach((p, k) => {
      const tw = fract(time * (0.25 + p.s * 0.2) + p.p);
      const on = Math.max(0, 1 - Math.abs(tw - 0.5) * 6);
      const x = center.x + Math.cos(p.a + time * 0.01) * radius * p.r * 1.15;
      const y = center.y + Math.sin(p.a + time * 0.01) * radius * p.r * 0.8;
      if (on > 0.02) {
        const S = 10 * p.s * on;
        ctx.globalAlpha = on * 0.8;
        ctx.drawImage(state.cross, x - S / 2, y - S / 2, S, S);
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = pal.ink(0.18 + 0.2 * (k % 3) / 2);
      ctx.fillRect(x - 0.5, y - 0.5, 1, 1);
    });
    // grande bagliore a croce dietro al diamante sul rullante
    const S = coreR * (3.2 + g.snare * 5);
    ctx.globalAlpha = 0.35 + g.snare * 0.55;
    ctx.save();
    ctx.translate(center.x, center.y - coreR * 0.25);
    ctx.rotate(time * 0.15);
    ctx.drawImage(state.cross, -S / 2, -S / 2, S, S);
    ctx.restore();
    state.sparks = [];
  },
  drawHub(env, hub) {
    const { ctx, hubSize, state, day } = env;
    const R = hubSize * (hub.scale ?? 1);
    // ombra / alone morbido sotto la gemma
    const sh = ctx.createRadialGradient(hub.x, hub.y + R * 0.2, 0, hub.x, hub.y + R * 0.2, R * 1.6);
    sh.addColorStop(0, day ? 'rgba(76,29,149,.22)' : 'rgba(139,92,246,.28)');
    sh.addColorStop(1, 'rgba(76,29,149,0)');
    ctx.fillStyle = sh;
    ctx.beginPath(); ctx.arc(hub.x, hub.y + R * 0.2, R * 1.6, 0, TAU); ctx.fill();
    const sp = drawGem(ctx, SMALL, hub.x, hub.y - R * 0.18, R, 0.42, hub.spin, state.stops, day, hub.flash ?? 0, hub.index);
    sp.slice(0, 1).forEach((s) => state.sparks.push({ ...s, s: s.s * 0.55 }));
  },
  drawCore(env) {
    const { ctx, center, coreR, time, state, day } = env;
    const g = groove(time);
    const R = coreR * 1.3;
    const cy = center.y - coreR * 0.42;
    const spin = time * 0.55 + g.kick * 0.06;
    const sp = drawGem(ctx, BIG, center.x, cy, R, 0.3, spin, state.stops, day, g.kick * 0.9, 0);
    sp.sort((a, b) => b.s - a.s).slice(0, 3).forEach((s, k) => state.sparks.push(k ? s : { ...s, s: Math.max(0.75, s.s) }));
    // scintilla fissa sulla tavola, accesa dal kick
    state.sparks.push({ x: center.x - R * 0.36, y: cy - R * 0.38, s: 0.35 + g.kick * 0.9 });
    coreLabel(env, center.x, cy + R * 0.86);
  },
  over(env) {
    const { ctx, state, pal, hubSize, time } = env;
    ctx.globalCompositeOperation = pal.light;
    for (const s of state.sparks) {
      const S = hubSize * 5.5 * s.s;
      ctx.globalAlpha = clamp(s.s, 0, 1);
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(Math.sin(time * 0.5) * 0.15);
      ctx.drawImage(state.cross, -S / 2, -S / 2, S, S);
      ctx.restore();
    }
  },
});
