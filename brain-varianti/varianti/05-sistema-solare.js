/*
 * 05 · Sistema solare
 * Un planetario visto di tre quarti: il nucleo è il sole (corona che respira sul
 * groove), gli hub sono pianeti su dieci orbite concentriche con velocità
 * kepleriane vere (i vicini corrono, i lontani passeggiano). Tre pianeti hanno
 * l'anello alla Saturno, due comete ellittiche passano con la coda opposta al sole.
 */
import { defineVariant, TAU, COUNT, clamp, rng, groove, coreBeat, sphere, coreLabel } from '../kit.js';

const SQUASH = 0.56;       // inclinazione del piano orbitale
const ROLL = -0.12;        // rotazione del piano nello schermo
const ORBITS = [0.38, 0.45, 0.52, 0.59, 0.66, 0.73, 0.8, 0.87, 0.94, 1.0];
const PHASE = [0.4, 2.9, 5.1, 1.3, 3.8, 0.2, 4.6, 2.2, 5.6, 3.3];
const SIZE = [0.78, 0.9, 1.0, 0.86, 1.28, 1.12, 0.95, 0.88, 1.02, 0.84];
const RINGED = new Set([4, 6, 9]);
const BASE_PERIOD = 12;    // secondi dell'orbita più interna
const period = (a) => BASE_PERIOD * Math.pow(a / ORBITS[0], 1.5);
const COMETS = [
  { a: 0.78, e: 0.72, w: 2.3, T: 15, ph: 0.15 },
  { a: 0.92, e: 0.78, w: -0.9, T: 21, ph: 0.62 },
];
const BELT = (() => {
  const rand = rng(505);
  return Array.from({ length: 260 }, () => ({ a: 1.08 + rand() * 0.1 + (rand() - 0.5) * 0.04, ph: rand() * TAU, s: 0.4 + rand() * 0.8, l: 0.25 + rand() * 0.6 }));
})();

function sprite(doc, rgb, size, inner = 0.2) {
  const c = doc.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, `rgba(${rgb},1)`);
  gr.addColorStop(inner, `rgba(${rgb},0.45)`);
  gr.addColorStop(0.6, `rgba(${rgb},0.1)`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return c;
}
/* Punto del piano orbitale (in unità di raggio) → schermo. */
function toScreen(env, x, y) {
  const { center, radius } = env;
  const c = Math.cos(ROLL), s = Math.sin(ROLL);
  const yy = y * SQUASH;
  return { x: center.x + (x * c - yy * s) * radius, y: center.y + (x * s + yy * c) * radius };
}
const planetAngle = (i, t) => PHASE[i] + (TAU * t) / period(ORBITS[i]);
/* Equazione di Keplero: posizione della cometa (fuoco nel sole). */
function cometPos(cm, t) {
  const M = TAU * (((t / cm.T + cm.ph) % 1 + 1) % 1);
  let E = M;
  for (let k = 0; k < 6; k++) E -= (E - cm.e * Math.sin(E) - M) / (1 - cm.e * Math.cos(E));
  const x = cm.a * (Math.cos(E) - cm.e), y = cm.a * Math.sqrt(1 - cm.e * cm.e) * Math.sin(E);
  const c = Math.cos(cm.w), s = Math.sin(cm.w);
  return [x * c - y * s, x * s + y * c];
}

export default defineVariant({
  id: 'sistema-solare',
  name: 'Sistema solare',
  description: 'Planetario di tre quarti: dieci pianeti con velocità kepleriane vere, tre con anelli alla Saturno, comete con la coda opposta al sole che respira sul groove.',
  tags: ['cosmo', 'orbite', 'beat'],
  setup(env) {
    const doc = env.ctx.canvas.ownerDocument;
    return { glow: sprite(doc, env.pal.rgb.accent, 128, 0.14), hot: sprite(doc, env.pal.rgb.hi, 64, 0.25) };
  },
  layout(env) {
    const { time } = env;
    const g = groove(time);
    return ORBITS.map((a, i) => {
      const ang = planetAngle(i, time);
      const p = toScreen(env, Math.cos(ang) * a, Math.sin(ang) * a);
      const depth = Math.sin(ang);
      return {
        ...p, depth, ang,
        scale: SIZE[i] * (0.9 + 0.14 * (depth + 1) / 2),
        flash: i < 4 ? g.kick * 0.35 * (1 - i * 0.2) : 0,
        ringed: RINGED.has(i),
      };
    });
  },
  under(env) {
    const { ctx, center, radius, time, pal, state, day, hubs } = env;
    const g = groove(time);
    const beat = coreBeat(time);
    const steps = 72;

    // 1) corona del sole (sprite) + raggi sottili che ruotano
    ctx.globalCompositeOperation = pal.light;
    const cr = radius * (0.36 + 0.03 * g.bass + 0.02 * beat.light);
    ctx.globalAlpha = (day ? 0.26 : 0.5) * (0.85 + 0.3 * g.kick);
    ctx.drawImage(state.glow, center.x - cr, center.y - cr, cr * 2, cr * 2);
    ctx.globalAlpha = day ? 0.22 : 0.4;
    const hr = radius * 0.12 * (1 + 0.25 * g.kick);
    ctx.drawImage(state.hot, center.x - hr, center.y - hr, hr * 2, hr * 2);
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
    for (let k = 0; k < 16; k++) {
      const a = (k * TAU) / 16 + time * 0.05 + (k % 2) * 0.1;
      const r0 = env.hubSize * 1.7, r1 = r0 + radius * (0.07 + 0.05 * Math.sin(time * 0.9 + k * 1.7) + 0.04 * g.kick);
      ctx.beginPath();
      ctx.moveTo(center.x + Math.cos(a) * r0, center.y + Math.sin(a) * r0);
      ctx.lineTo(center.x + Math.cos(a) * r1, center.y + Math.sin(a) * r1);
      ctx.strokeStyle = pal.hi(day ? 0.22 : 0.18);
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }

    // 2) orbite: ellissi sottili + scia luminosa dietro ogni pianeta
    ctx.globalCompositeOperation = 'source-over';
    ORBITS.forEach((a, i) => {
      ctx.beginPath();
      for (let k = 0; k <= steps; k++) {
        const t = (k / steps) * TAU;
        const p = toScreen(env, Math.cos(t) * a, Math.sin(t) * a);
        if (k === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = pal.ink(day ? 0.13 : 0.12);
      ctx.lineWidth = 0.6;
      ctx.stroke();
    });
    ctx.globalCompositeOperation = pal.light;
    hubs.forEach((h, i) => {
      const a = ORBITS[i];
      const span = 1.1 * Math.pow(ORBITS[0] / a, 0.9);
      const segs = 12;
      let prev = toScreen(env, Math.cos(h.ang) * a, Math.sin(h.ang) * a);
      for (let k = 1; k <= segs; k++) {
        const t = h.ang - (span * k) / segs;
        const p = toScreen(env, Math.cos(t) * a, Math.sin(t) * a);
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(p.x, p.y);
        ctx.strokeStyle = pal.ink((day ? 0.6 : 0.7) * (1 - k / segs) ** 1.6);
        ctx.lineWidth = 1.5 * (1 - k / (segs + 2));
        ctx.stroke();
        prev = p;
      }
    });

    // 3) fascia esterna di asteroidi (kepleriana anche lei)
    const belt = new Path2D();
    const beltBright = new Path2D();
    for (const b of BELT) {
      const t = b.ph + (TAU * time) / period(b.a);
      const p = toScreen(env, Math.cos(t) * b.a, Math.sin(t) * b.a);
      const target = b.l > 0.6 ? beltBright : belt;
      target.moveTo(p.x + b.s, p.y);
      target.arc(p.x, p.y, b.s, 0, TAU);
    }
    ctx.fillStyle = pal.ink(day ? 0.35 : 0.32);
    ctx.fill(belt);
    ctx.fillStyle = pal.ink(day ? 0.6 : 0.6);
    ctx.fill(beltBright);

    // 4) comete: chioma + coda di ioni (dritta) e di polvere (curva), opposte al sole
    for (const cm of COMETS) {
      const [x, y] = cometPos(cm, time);
      const [x2, y2] = cometPos(cm, time - 0.12);
      const head = toScreen(env, x, y);
      const back = toScreen(env, x2, y2);
      const dx = head.x - center.x, dy = head.y - center.y;
      const d = Math.hypot(dx, dy) || 1;
      const len = clamp(radius * 0.11 / (d / radius + 0.08), radius * 0.06, radius * 0.6);
      const ux = dx / d, uy = dy / d;
      const tail = { x: head.x + ux * len, y: head.y + uy * len };
      const vx = back.x - head.x, vy = back.y - head.y, vl = Math.hypot(vx, vy) || 1;
      const ctrl = { x: head.x + ux * len * 0.5 + (vx / vl) * len * 0.28, y: head.y + uy * len * 0.5 + (vy / vl) * len * 0.28 };
      const dust = { x: tail.x + (vx / vl) * len * 0.42, y: tail.y + (vy / vl) * len * 0.42 };
      const near = clamp(1.4 - d / radius, 0.35, 1);
      for (const [end, width, alpha, bend] of [[tail, 1.4, 0.75, false], [dust, 3.2, 0.32, true]]) {
        const lg = ctx.createLinearGradient(head.x, head.y, end.x, end.y);
        lg.addColorStop(0, pal.spark(alpha * near));
        lg.addColorStop(1, pal.hi(0));
        ctx.beginPath();
        ctx.moveTo(head.x, head.y);
        if (bend) ctx.quadraticCurveTo(ctrl.x, ctrl.y, end.x, end.y); else ctx.lineTo(end.x, end.y);
        ctx.strokeStyle = lg;
        ctx.lineWidth = width;
        ctx.stroke();
      }
      const gs = radius * 0.05;
      ctx.globalAlpha = (day ? 0.5 : 0.8) * near;
      ctx.drawImage(state.hot, head.x - gs, head.y - gs, gs * 2, gs * 2);
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(head.x, head.y, 1.3, 0, TAU);
      ctx.fillStyle = pal.spark(0.95);
      ctx.fill();
    }
  },
  drawHub(env, hub) {
    const { ctx, hubSize, day, pal } = env;
    const size = hubSize * hub.scale * (1 + (hub.flash ?? 0) * 0.06);
    if (!hub.ringed) { sphere(ctx, hub, size, hub.index, day, hub.flash ?? 0); return; }
    // anello alla Saturno: metà dietro, pianeta, metà davanti
    const ring = (from, to, alpha) => {
      ctx.save();
      ctx.translate(hub.x, hub.y);
      ctx.rotate(-0.38);
      ctx.scale(1, 0.32);
      for (const [r, w, a] of [[size * 2.15, size * 0.5, 0.35], [size * 1.7, size * 0.3, 0.6]]) {
        ctx.beginPath();
        ctx.arc(0, 0, r, from, to);
        ctx.strokeStyle = pal.hi(a * alpha);
        ctx.lineWidth = w / 0.32 * 0.55;
        ctx.stroke();
      }
      ctx.restore();
    };
    ring(Math.PI, TAU, day ? 1.1 : 0.9);
    sphere(ctx, hub, size, hub.index, day, hub.flash ?? 0);
    ring(0, Math.PI, day ? 1.3 : 1);
  },
  drawCore(env) {
    const { ctx, center, hubSize, time } = env;
    const beat = coreBeat(time);
    const g = groove(time);
    sphere(ctx, center, hubSize * 1.35 * beat.scale * (1 + 0.04 * g.kick), -1, env.day, Math.max(beat.light, g.kick * 0.6));
    // il sole è un po' più grande: la scritta scende di poco
    coreLabel(env, center.x, center.y + env.coreR * 0.08);
  },
});
