/*
 * 36 · Lava
 * Lampada di lava: masse morbide di cera viola salgono, scendono e si fondono fra loro.
 * È un vero campo metaball (nucleo a supporto finito) calcolato su una griglia a 1/4
 * di risoluzione, ombreggiato con normali dal gradiente (luce + riflesso speculare) e
 * ingrandito liscio. Gli hub e il nucleo sono gocce dentro la materia; il basso le gonfia.
 */
import { defineVariant, TAU, COUNT, clamp, noise2, seed, groove, coreBeat, sphere, coreLabel } from '../kit.js';

const CELL = 3; // px CSS per cella della griglia
const T = 0.34; // soglia della superficie
// masse di cera: colonna, ampiezza della corsa, velocità, fase, dimensione
const BLOBS = Array.from({ length: 8 }, (_, i) => ({
  col: (seed(i * 3 + 1) - 0.5) * 1.55,
  amp: 0.5 + seed(i * 3 + 2) * 0.38,
  speed: 0.11 + seed(i * 5 + 7) * 0.09,
  ph: seed(i * 11 + 3) * TAU,
  size: 0.12 + seed(i * 7 + 5) * 0.11,
}));
const L = (() => { const v = [-0.45, -0.65, 0.62]; const l = Math.hypot(...v); return v.map((c) => c / l); })();
const H = (() => { const v = [L[0], L[1], L[2] + 1]; const l = Math.hypot(...v); return v.map((c) => c / l); })();

function addBlob(st, bx, by, sx, sy, amp) {
  const { field, gw, gh, x0 } = st;
  const i0 = Math.max(0, Math.floor((bx - sx - x0) / CELL)), i1 = Math.min(gw - 1, Math.ceil((bx + sx - x0) / CELL));
  const j0 = Math.max(0, Math.floor((by - sy) / CELL)), j1 = Math.min(gh - 1, Math.ceil((by + sy) / CELL));
  const isx = 1 / sx, isy = 1 / sy;
  for (let j = j0; j <= j1; j++) {
    const dy = (j * CELL - by) * isy, dy2 = dy * dy;
    if (dy2 >= 1) continue;
    const row = j * gw;
    for (let i = i0; i <= i1; i++) {
      const dx = (x0 + i * CELL - bx) * isx;
      const q = dx * dx + dy2;
      if (q < 1) { const k = 1 - q; field[row + i] += amp * k * k; }
    }
  }
}

export default defineVariant({
  id: 'lava',
  name: 'Lava',
  description: 'Lampada di lava: masse di cera viola salgono, scendono e si fondono (veri metaball ombreggiati); gli effetti sono gocce dentro la materia e il basso le gonfia.',
  tags: ['fluido', 'metaball', 'morbido'],
  setup(env) {
    const { w, h, center, radius, ctx } = env;
    const x0 = Math.max(0, center.x - radius * 1.45);
    const x1 = Math.min(w, center.x + radius * 1.45);
    const gw = Math.ceil((x1 - x0) / CELL) + 1, gh = Math.ceil(h / CELL) + 1;
    const doc = ctx.canvas.ownerDocument;
    const small = doc.createElement('canvas');
    small.width = gw; small.height = gh;
    const sctx = small.getContext('2d');
    return { x0, gw, gh, field: new Float32Array(gw * gh), small, sctx, img: sctx.createImageData(gw, gh) };
  },
  layout(env) {
    const { center, radius, time } = env;
    return Array.from({ length: COUNT }, (_, i) => {
      const a = -Math.PI / 2 + (i * TAU) / COUNT + noise2(i * 2.3, time * 0.08) * 0.12;
      const rr = radius * (0.95 + noise2(i + 30, time * 0.1) * 0.06);
      // sospesi nella cera: salgono e scendono piano
      const lift = Math.sin(time * 0.31 + i * 1.9) * radius * 0.05;
      return { x: center.x + Math.cos(a) * rr * 1.1, y: center.y + Math.sin(a) * rr * 0.88 + lift };
    });
  },
  under(env) {
    const { ctx, hubs, pal, time, radius, center, state, h, hubSize, coreR } = env;
    const { field, gw, gh, x0, img, sctx, small } = state;
    const gr = groove(time);
    const swell = 1 + gr.bass * 0.07;
    field.fill(0);
    // masse che salgono e scendono (si allungano in verticale quando corrono)
    for (const b of BLOBS) {
      const ph = time * b.speed + b.ph;
      const bx = center.x + b.col * radius + Math.sin(time * 0.13 + b.ph * 2) * radius * 0.18;
      const by = center.y + Math.sin(ph) * radius * b.amp;
      const v = Math.abs(Math.cos(ph));
      const r = radius * b.size * swell * 1.55;
      addBlob(state, bx, by, r * (1 - v * 0.14), r * (1 + v * 0.22), 1);
    }
    // goccia del nucleo (respira col battito) e gocce degli hub (si gonfiano sulla cassa)
    const beat = coreBeat(time);
    addBlob(state, center.x, center.y + coreR * 0.2, coreR * 1.85 * beat.scale, coreR * 1.8 * beat.scale, 1.05);
    hubs.forEach((hub, i) => {
      const kick = groove(time - i * 0.04).kick;
      const r = hubSize * (3.5 + kick * 0.8);
      addBlob(state, hub.x, hub.y, r, r, 0.95);
    });
    // ombreggiatura: alfa dalla soglia, normale dal gradiente, diffusa + speculare + bordo traslucido
    const data = img.data;
    data.fill(0);
    const day = pal.day;
    const base = day ? [212, 198, 252] : [46, 14, 108];
    const mid = day ? [146, 102, 246] : [126, 76, 232];
    const rim = day ? [221, 205, 255] : [221, 200, 255];
    const maxA = day ? 0.88 : 0.9;
    for (let j = 1; j < gh - 1; j++) {
      const row = j * gw;
      for (let i = 1; i < gw - 1; i++) {
        const f = field[row + i];
        if (f < T - 0.12) continue;
        const gx = field[row + i + 1] - field[row + i - 1];
        const gy = field[row + gw + i] - field[row - gw + i];
        // distanza dal bordo in celle (campo / gradiente): bordo antialias largo ~1 cella
        const a = clamp(((f - T) / Math.max(Math.hypot(gx, gy) * 0.5, 1e-4)) * 0.85 + 0.5, 0, 1);
        if (a <= 0) continue;
        let nx = -gx * 2.4, ny = -gy * 2.4, nz = 1;
        const nl = 1 / Math.hypot(nx, ny, nz); nx *= nl; ny *= nl; nz *= nl;
        const diff = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
        const sp = Math.max(0, nx * H[0] + ny * H[1] + nz * H[2]);
        const spec = sp ** 36;
        const inner = clamp((f - T) / 0.9, 0, 1);
        const edge = 1 - clamp((f - T) / 0.22, 0, 1);
        const m = clamp(inner * 0.75 + diff * 0.25, 0, 1);
        const shade = day ? 0.62 + 0.46 * diff : 0.42 + 0.72 * diff;
        const o = (row + i) * 4;
        for (let c = 0; c < 3; c++) {
          let v = (base[c] + (mid[c] - base[c]) * m) * shade;
          v += (rim[c] - v) * edge * (day ? 0.3 : 0.5);
          v += (255 - v) * spec * 0.92;
          data[o + c] = v;
        }
        data[o + 3] = a * maxA * 255;
      }
    }
    sctx.putImageData(img, 0, 0);
    // bagliore caldo dietro la cera (solo di notte)
    if (!day) {
      ctx.globalCompositeOperation = 'lighter';
      const g = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, radius * 1.4);
      g.addColorStop(0, pal.accent(0.1)); g.addColorStop(1, pal.accent(0));
      ctx.fillStyle = g;
      ctx.fillRect(center.x - radius * 1.4, center.y - radius * 1.4, radius * 2.8, radius * 2.8);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, x0, 0, gw * CELL, gh * CELL);
    void h;
  },
  drawHub(env, hub) {
    const kick = groove(env.time - hub.index * 0.04).kick;
    sphere(env.ctx, hub, env.hubSize * (hub.scale ?? 1) * (1 + kick * 0.05), hub.index, env.day, kick * 0.6);
  },
  drawCore(env) {
    const beat = coreBeat(env.time);
    sphere(env.ctx, env.center, env.hubSize * 1.25 * beat.scale, -1, env.day, beat.light);
    // la scritta sta sempre dentro la goccia del nucleo: chiara su cera
    coreLabel({ ...env, pal: { ...env.pal, coreText: env.day ? '#3b1d66' : '#fbf7ff' } });
  },
});
