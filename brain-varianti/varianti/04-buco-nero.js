/*
 * 04 · Buco nero
 * Il nucleo diventa una singolarità: ombra dell'orizzonte, anello fotonico e disco
 * di accrescimento quasi di taglio, piegato dalla lente gravitazionale (la parte
 * lontana del disco si vede sopra l'ombra, quella vicina sotto). Il lato che viene
 * verso di noi è più luminoso (doppler). Le stelle di fondo si stirano in archi;
 * gli hub orbitano fuori dal disco e passano dietro l'ombra.
 */
import { defineVariant, TAU, COUNT, clamp, rng, groove, coreBeat, sphere, coreLabel } from '../kit.js';

const ROLL = -0.16;      // inclinazione del disco nel piano dello schermo
const SQUASH = 0.16;     // disco quasi di taglio
const HUB_SQUASH = 0.52; // le orbite degli hub sono più aperte
const DISK = (() => {
  const rand = rng(404);
  return Array.from({ length: 980 }, () => {
    const u = rand();
    return { u: u * u, a: rand() * TAU, len: 0.5 + rand() * 0.9, lum: 0.35 + rand() * 0.65, h: (rand() + rand() - 1) * 0.035 };
  });
})();
// immagini secondarie: l'alone di luce piegata che abbraccia l'ombra
const HALO = (() => {
  const rand = rng(4041);
  return Array.from({ length: 300 }, () => ({ u: rand(), a: rand() * TAU, len: 0.25 + rand() * 0.5, lum: 0.3 + rand() * 0.7 }));
})();
const SKY = (() => {
  const rand = rng(4040);
  return Array.from({ length: 170 }, () => ({ x: rand(), y: rand(), s: 0.4 + rand() * rand() * 1.6, lum: 0.25 + rand() * 0.75 }));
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
function batch(levels) { return { levels, paths: new Array(levels + 1).fill(null) }; }
function pathFor(b, a) {
  const l = Math.round(clamp(a, 0, 1) * b.levels);
  if (l <= 0) return null;
  return b.paths[l] ?? (b.paths[l] = new Path2D());
}
function flushStroke(ctx, b, color, width) {
  ctx.lineWidth = width;
  b.paths.forEach((p, l) => { if (p) { ctx.strokeStyle = color(l / b.levels); ctx.stroke(p); } });
}

/* Geometria condivisa del fotogramma: ombra, lente, disco. */
function geometry(env) {
  const { center, radius, coreR } = env;
  const rs = coreR * 1.02;                // raggio dell'ombra
  return {
    rs, E: rs * 1.32, Ef: rs * 1.6, En: rs * 0.98, rin: rs * 1.45, rout: radius * 0.8,
    cr: Math.cos(ROLL), sr: Math.sin(ROLL), c: center,
  };
}
/* Lente: sposta un punto (offset dal centro) fuori dall'anello di Einstein E. */
function lens(G, dx, dy, E = G.E) {
  const d = Math.hypot(dx, dy) || 1e-6;
  const f = Math.sqrt(d * d + E * E) / d;
  return [G.c.x + dx * f, G.c.y + dy * f];
}
/* Punto del disco (raggio r, angolo phi) → schermo, prima della lente. */
function diskOffset(G, r, phi, h = 0) {
  const x = Math.cos(phi) * r, y = (Math.sin(phi) * SQUASH + h) * r;
  return [x * G.cr - y * G.sr, x * G.sr + y * G.cr];
}

export default defineVariant({
  id: 'buco-nero',
  name: 'Buco nero',
  description: "Singolarità con anello fotonico e disco di accrescimento piegato dalla lente gravitazionale, più luminoso dal lato che si avvicina; gli effetti orbitano fuori dal disco.",
  tags: ['cosmo', '3d', 'lente'],
  setup(env) {
    const doc = env.ctx.canvas.ownerDocument;
    return { glow: sprite(doc, env.pal.rgb.accent, 128, 0.15), hot: sprite(doc, env.pal.rgb.hi, 64) };
  },
  layout(env) {
    const { radius, time } = env;
    const G = geometry(env);
    return Array.from({ length: COUNT }, (_, i) => {
      const outer = i % 2;
      const a = radius * (outer ? 1.0 : 0.86);
      const phi = (i * TAU) / COUNT + time * 0.07 + 0.08 * Math.sin(time * 0.21 + i);
      const tilt = -0.12;
      const x = Math.cos(phi) * a, y = Math.sin(phi) * a * HUB_SQUASH;
      const ct = Math.cos(tilt), st = Math.sin(tilt);
      const [px, py] = lens(G, x * ct - y * st, x * st + y * ct);
      const depth = Math.sin(phi);
      return {
        x: px, y: py, depth,
        scale: 0.86 + 0.2 * (depth + 1) / 2,
        alpha: 0.72 + 0.28 * (depth + 1) / 2,
        labelAlpha: 0.7 + 0.3 * (depth + 1) / 2,
      };
    });
  },
  under(env) {
    const { ctx, radius, time, pal, state, day, w: W, h: H } = env;
    const G = geometry(env);
    const g = groove(time);
    const beat = coreBeat(time);

    // 1) stelle di fondo stirate dalla lente (immagine primaria + secondaria, archi tangenziali)
    const E2 = G.rs * 2.3;
    const sky = batch(8), skyDots = batch(8);
    const drift = time * 0.006;
    for (const st of SKY) {
      const sx = (((st.x + drift) % 1) * 1.3 - 0.15) * W;
      const sy = st.y * H;
      const dx = sx - G.c.x, dy = sy - G.c.y;
      const d = Math.hypot(dx, dy) || 1e-6;
      const ang = Math.atan2(dy, dx);
      const root = Math.sqrt(d * d + 4 * E2 * E2);
      const images = [[(d + root) / 2, 1], [(root - d) / 2, -1]];
      for (const [di, side] of images) {
        const mu = di / d;                       // ingrandimento tangenziale
        if (side < 0 && di < G.rs * 1.08) continue;
        const span = clamp((st.s * 1.4 * Math.min(mu, 14)) / di, 0.002, 0.9);
        const a0 = side > 0 ? ang : ang + Math.PI;
        const alpha = st.lum * (side > 0 ? 0.75 : 0.42) * clamp(mu, 0.2, 1.6) * (d < E2 * 6 ? 1 : 0.8);
        const p = pathFor(mu < 1.6 ? skyDots : sky, alpha);
        if (!p) continue;
        const px = G.c.x + Math.cos(a0) * di, py = G.c.y + Math.sin(a0) * di;
        if (mu < 1.6) { p.moveTo(px + st.s * 0.8, py); p.arc(px, py, st.s * 0.8, 0, TAU); }
        else { p.moveTo(G.c.x + Math.cos(a0 - span / 2) * di, G.c.y + Math.sin(a0 - span / 2) * di); p.arc(G.c.x, G.c.y, di, a0 - span / 2, a0 + span / 2); }
      }
    }
    ctx.globalCompositeOperation = pal.light;
    flushStroke(ctx, sky, (a) => pal.ink(a * 0.9), 0.9);
    skyDots.paths.forEach((p, l) => { if (p) { ctx.fillStyle = pal.ink(l / skyDots.levels * 0.8); ctx.fill(p); } });

    // 2) bagliore del disco (sprite schiacciato lungo il disco, più forte dal lato doppler)
    ctx.save();
    ctx.translate(G.c.x, G.c.y);
    ctx.rotate(ROLL);
    const gw = G.rout * 1.25;
    ctx.globalAlpha = (day ? 0.22 : 0.42) * (0.9 + 0.25 * g.bass);
    ctx.drawImage(state.glow, -gw, -gw * 0.34, gw * 2, gw * 0.68);
    ctx.globalAlpha = (day ? 0.18 : 0.38) * (0.85 + 0.3 * g.kick);
    ctx.drawImage(state.glow, gw * 0.05, -gw * 0.22, gw * 0.95, gw * 0.44);
    ctx.restore();
    // alone che abbraccia l'ombra (la luce piegata tutto attorno)
    ctx.globalAlpha = day ? 0.16 : 0.5;
    const hw = G.E * 1.9;
    ctx.drawImage(state.glow, G.c.x - hw, G.c.y - hw, hw * 2, hw * 2);
    ctx.globalAlpha = 1;

    // 3) disco di accrescimento: scie kepleriane, piegate dalla lente
    const flare = 0.55 * g.kick;
    const cool = batch(12), hot = batch(10), coolF = batch(12), hotF = batch(10);
    for (const p of DISK) {
      const r = G.rin + (G.rout - G.rin) * p.u;
      const k = Math.pow(G.rin / r, 1.5);
      const om = 1.25 * k;                       // rad/s
      const phi = p.a + time * om;
      const beta = 0.55 * Math.sqrt(G.rin / r);
      const dop = 1 / (1 - beta * Math.cos(phi + ROLL * 0));
      const inner = 1 - p.u;
      let lum = p.lum * clamp(Math.pow(dop, 2.6) * 0.42, 0.06, 1.6) * (0.35 + 0.65 * inner) * (1 + flare * inner * inner);
      const tail = p.len * (0.12 + 0.2 * k);     // lunghezza della scia (radianti)
      // la metà lontana passa sopra l'ombra (lente forte), quella vicina la sfiora davanti (lente debole)
      const lensAt = (ph) => {
        const t = clamp((0.35 - Math.sin(ph)) / 0.7, 0, 1);
        return G.En + (G.Ef - G.En) * t * t * (3 - 2 * t);
      };
      const [x0, y0] = diskOffset(G, r, phi - tail, p.h);
      const [x1, y1] = diskOffset(G, r, phi, p.h);
      const [ax, ay] = lens(G, x0, y0, lensAt(phi - tail));
      const [bx, by] = lens(G, x1, y1, lensAt(phi));
      const front = Math.sin(phi) > 0.05;
      lum *= front ? 1 : 0.85;
      const isHot = lum > 0.95 && inner > 0.45;
      const path = pathFor(front ? (isHot ? hotF : coolF) : (isHot ? hot : cool), isHot ? lum - 0.5 : lum);
      if (!path) continue;
      path.moveTo(ax, ay);
      path.lineTo(bx, by);
    }
    ctx.lineCap = 'round';
    ctx.globalCompositeOperation = pal.light;
    flushStroke(ctx, cool, (a) => pal.ink(a * (day ? 0.85 : 0.75)), 1.15);
    flushStroke(ctx, hot, (a) => pal.spark(0.35 + a * 0.6), 1.3);

    // 4) l'ombra: colore dello sfondo, bordo morbido (scava il bagliore)
    ctx.globalCompositeOperation = 'source-over';
    const vg = ctx.createRadialGradient(G.c.x, G.c.y, G.rs * 0.6, G.c.x, G.c.y, G.rs * 1.12);
    vg.addColorStop(0, `rgba(${pal.bg},1)`);
    vg.addColorStop(0.72, `rgba(${pal.bg},1)`);
    vg.addColorStop(1, `rgba(${pal.bg},0)`);
    ctx.fillStyle = vg;
    ctx.beginPath();
    ctx.arc(G.c.x, G.c.y, G.rs * 1.12, 0, TAU);
    ctx.fill();

    // 5) anello fotonico: sottile, più acceso dal lato che si avvicina, tremola sulla cassa
    ctx.globalCompositeOperation = pal.light;
    const pr = G.rs * 1.03;
    const lg = ctx.createLinearGradient(G.c.x - pr, 0, G.c.x + pr, 0);
    const k = 0.8 + 0.4 * g.kick + 0.15 * beat.light;
    lg.addColorStop(0, pal.hi(0.25 * k));
    lg.addColorStop(0.5, pal.hi(0.5 * k));
    lg.addColorStop(1, pal.spark(Math.min(1, 0.95 * k)));
    ctx.beginPath();
    ctx.arc(G.c.x, G.c.y, pr, 0, TAU);
    ctx.strokeStyle = pal.ink(0.12 * k);
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = lg;
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(G.c.x, G.c.y, pr * 1.09, 0, TAU);
    ctx.strokeStyle = pal.ink(0.16 * k);
    ctx.lineWidth = 0.6;
    ctx.stroke();
    // 6) alone di immagini secondarie attorno all'ombra (sopra più spesso, a destra più acceso)
    const halo = batch(10);
    for (const q of HALO) {
      const rr = G.rs * (1.1 + 0.5 * q.u * q.u);
      const a = q.a - time * 0.9 * (1.3 - q.u * 0.5);
      const top = -Math.sin(a);                  // 1 in alto, -1 in basso
      const thick = top > 0 ? 1 : 0.35 + 0.65 * (1 - q.u);
      if (top < 0 && q.u > 0.55) continue;
      const lum = q.lum * thick * clamp(0.55 + 0.45 * Math.cos(a) + 0.25 * top, 0.12, 1.3) * (1 - q.u * 0.6) * (1 + 0.5 * g.kick);
      const path = pathFor(halo, lum * 0.85);
      if (!path) continue;
      path.moveTo(G.c.x + Math.cos(a) * rr, G.c.y + Math.sin(a) * rr);
      path.arc(G.c.x, G.c.y, rr, a, a + q.len);
    }
    flushStroke(ctx, halo, (a) => pal.hi(a), 1.05);
    // 7) metà vicina del disco: passa DAVANTI all'ombra, sotto la scritta
    ctx.lineCap = 'round';
    flushStroke(ctx, coolF, (a) => pal.ink(a * (day ? 0.85 : 0.75)), 1.15);
    flushStroke(ctx, hotF, (a) => pal.spark(0.35 + a * 0.6), 1.3);
    void radius;
  },
  drawCore(env) {
    const { ctx, center, hubSize, time } = env;
    const beat = coreBeat(time);
    sphere(ctx, center, hubSize * 1.05 * beat.scale, -1, env.day, beat.light);
    coreLabel(env);
  },
});
