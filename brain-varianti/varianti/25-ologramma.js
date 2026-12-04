/*
 * 25 · Ologramma
 * Un proiettore sul fondo alza un cono di luce; dentro, il grafo è un cristallo
 * olografico in wireframe (due anelli di cinque hub, antiprisma) che ruota in 3D.
 * Scanline che salgono, una barra di scansione, flicker leggero e un calo di
 * segnale sul rullante, come una proiezione vera.
 */
import { defineVariant, TAU, COUNT, clamp, fract, seed, noise2, rotate, project, dot, glow, groove } from '../kit.js';

const BPM = 140;
const LAT = 0.5;
// 3D: cinque hub in alto, cinque in basso sfalsati di 36° (antiprisma)
const DIRS = Array.from({ length: COUNT }, (_, i) => {
  const up = i % 2 === 0;
  const a = (i * TAU) / COUNT;
  const lat = up ? LAT : -LAT;
  return [Math.cos(a) * Math.cos(lat), -Math.sin(lat), Math.sin(a) * Math.cos(lat)];
});
// spigoli: anello alto, anello basso, zig-zag fra i due
const EDGES = [];
for (let i = 0; i < COUNT; i++) {
  EDGES.push([i, (i + 1) % COUNT]); // zig-zag (alterna alto/basso)
  EDGES.push([i, (i + 2) % COUNT]); // stesso anello
}

const TILT = 0.2; // la camera guarda leggermente dall'alto

function flicker(time) {
  const g = groove(time, BPM);
  const n = noise2(time * 7.3, 0.5) * 0.06 + noise2(time * 31, 2.1) * 0.03;
  return clamp(0.9 + n - g.snare * 0.28, 0.5, 1);
}

export default defineVariant({
  id: 'ologramma',
  name: 'Ologramma',
  description: 'Un proiettore alza un cono di luce e il grafo diventa un cristallo olografico in wireframe che ruota, con scanline e flicker.',
  tags: ['tech', '3d', 'luce'],
  setup: () => ({}),
  layout(env) {
    const { center, radius, time } = env;
    const rot = [TILT, time * 0.22, 0];
    env.state.rot = rot;
    const fl = flicker(time);
    return DIRS.map((d) => {
      const p = project(rotate(d, ...rot), center, radius * 0.98);
      const f = clamp((p.depth + 1) / 2, 0, 1);
      return {
        x: p.x, y: p.y, depth: p.depth,
        scale: 0.78 + 0.34 * f,
        alpha: (0.55 + 0.45 * f) * (0.6 + 0.4 * fl),
        labelAlpha: 0.5 + 0.5 * clamp((p.depth + 0.5) / 1.1, 0, 1),
      };
    });
  },
  under(env) {
    const { ctx, center, radius, pal, time, hubs, state, day, h } = env;
    const g = groove(time, BPM);
    const fl = flicker(time);
    const baseY = Math.min(h - 18, center.y + radius * 1.16);
    const baseW = radius * 0.42;
    ctx.globalCompositeOperation = pal.light;
    // cono di luce: dal disco del proiettore fino sopra il cristallo
    const topY = center.y - radius * 1.05, topW = radius * 1.25;
    const cone = ctx.createLinearGradient(0, baseY, 0, topY);
    cone.addColorStop(0, pal.accent((day ? 0.16 : 0.2) * fl));
    cone.addColorStop(0.45, pal.accent((day ? 0.06 : 0.07) * fl));
    cone.addColorStop(1, pal.accent(0));
    ctx.fillStyle = cone;
    ctx.beginPath();
    ctx.moveTo(center.x - baseW, baseY); ctx.lineTo(center.x - topW, topY);
    ctx.lineTo(center.x + topW, topY); ctx.lineTo(center.x + baseW, baseY);
    ctx.closePath(); ctx.fill();
    // raggi volumetrici che respirano
    for (let k = 0; k < 14; k++) {
      const u = (k + 0.5) / 14 * 2 - 1;
      const a = (0.04 + 0.05 * (0.5 + 0.5 * noise2(k * 1.7, time * 0.6))) * fl;
      const grad = ctx.createLinearGradient(0, baseY, 0, topY);
      grad.addColorStop(0, pal.hi(a * (day ? 1.4 : 1))); grad.addColorStop(1, pal.hi(0));
      ctx.beginPath();
      ctx.moveTo(center.x + u * baseW * 0.8, baseY);
      ctx.lineTo(center.x + u * topW, topY);
      ctx.strokeStyle = grad; ctx.lineWidth = 1 + (k % 3); ctx.stroke();
    }
    // sfera guida (meridiani + paralleli), pallida, ruota col cristallo
    ctx.globalAlpha = fl;
    const R = radius * 0.98;
    const P = (v) => project(rotate(v, ...state.rot), center, R);
    ctx.lineWidth = 0.6;
    for (let m = 0; m < 8; m++) {
      const a = (m * TAU) / 16;
      ctx.beginPath();
      for (let s = 0; s <= 32; s++) {
        const b = (s / 32) * TAU;
        const q = P([Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)]);
        if (s) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y);
      }
      ctx.strokeStyle = pal.ink(day ? 0.07 : 0.06); ctx.stroke();
    }
    for (const lat of [-LAT, 0, LAT]) {
      ctx.beginPath();
      for (let s = 0; s <= 48; s++) {
        const b = (s / 48) * TAU;
        const q = P([Math.cos(b) * Math.cos(lat), -Math.sin(lat), Math.sin(b) * Math.cos(lat)]);
        if (s) ctx.lineTo(q.x, q.y); else ctx.moveTo(q.x, q.y);
      }
      ctx.strokeStyle = pal.ink(lat === 0 ? 0.05 : day ? 0.16 : 0.14); ctx.stroke();
    }
    // spigoli dietro (profondità media < 0) e raggi nucleo → hub dietro
    state.front = [];
    for (const [a, b] of EDGES) {
      const A = hubs[a], B = hubs[b];
      const dep = (A.depth + B.depth) / 2;
      if (dep > 0) { state.front.push([A, B, dep]); continue; }
      const f = clamp((dep + 1) / 2, 0, 1);
      ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y);
      ctx.strokeStyle = pal.hi((day ? 0.3 : 0.18) + f * 0.25); ctx.lineWidth = 0.8; ctx.stroke();
    }
    hubs.forEach((hb, i) => {
      if (hb.depth > 0) return;
      const q = P(DIRS[i].map((v) => v * 0.2));
      ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(hb.x, hb.y);
      ctx.strokeStyle = pal.ink(day ? 0.18 : 0.15); ctx.lineWidth = 0.7; ctx.stroke();
    });
    ctx.globalAlpha = 1;
    // il proiettore: disco a ellisse, anelli tratteggiati che girano, emettitore che batte sulla cassa
    const ry = radius * 0.07;
    ctx.globalCompositeOperation = 'source-over';
    for (let k = 0; k < 3; k++) {
      ctx.beginPath(); ctx.ellipse(center.x, baseY, baseW * (1 - k * 0.24), ry * (1 - k * 0.24), 0, 0, TAU);
      ctx.setLineDash(k === 1 ? [3, 5] : k === 2 ? [10, 4, 2, 4] : []);
      ctx.lineDashOffset = (k === 1 ? -1 : 1) * time * 14;
      ctx.strokeStyle = pal.ink(0.55 - k * 0.1); ctx.lineWidth = k === 0 ? 1.1 : 0.8; ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.globalCompositeOperation = pal.light;
    glow(ctx, center.x, baseY, baseW * 0.9, pal.rgb.accent, 0.25 + g.kick * 0.25);
    dot(ctx, center.x, baseY, 2.2 + g.kick * 1.5, pal.spark(0.9));
  },
  over(env) {
    const { ctx, center, radius, pal, time, hubs, state, day } = env;
    const fl = flicker(time);
    ctx.globalCompositeOperation = pal.light;
    ctx.globalAlpha = fl;
    // spigoli davanti
    for (const [A, B, dep] of state.front ?? []) {
      ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y);
      ctx.strokeStyle = pal.accent((day ? 0.08 : 0.12) * (0.5 + dep)); ctx.lineWidth = 4; ctx.stroke();
      ctx.strokeStyle = pal.hi((day ? 0.5 : 0.38) + dep * 0.3); ctx.lineWidth = 1; ctx.stroke();
      // un punto di luce corre lungo lo spigolo
      const u = fract(time * 0.35 + (A.index * 7 + B.index) * 0.137);
      dot(ctx, A.x + (B.x - A.x) * u, A.y + (B.y - A.y) * u, 1.3, pal.spark(0.8 * Math.sin(u * Math.PI) * (0.4 + dep)));
    }
    // pulviscolo che sale nel cono
    const baseY = Math.min(env.h - 18, center.y + radius * 1.16);
    for (let k = 0; k < 46; k++) {
      const u = fract(time * (0.05 + seed(k) * 0.06) + seed(k + 50));
      const y = baseY - u * (baseY - (center.y - radius));
      const half = radius * (0.42 + (1.25 - 0.42) * u) * 0.9;
      const x = center.x + (seed(k + 9) * 2 - 1) * half + Math.sin(time * 0.7 + k) * 4;
      dot(ctx, x, y, 0.6 + seed(k + 3) * 0.8, pal.hi((day ? 0.5 : 0.45) * Math.sin(u * Math.PI)));
    }
    const P = (v) => project(rotate(v, ...state.rot), center, radius * 0.98);
    hubs.forEach((hb, i) => {
      if (hb.depth <= 0) return;
      const q = P(DIRS[i].map((v) => v * 0.2));
      ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(hb.x, hb.y);
      ctx.strokeStyle = pal.ink(day ? 0.3 : 0.25); ctx.lineWidth = 0.8; ctx.stroke();
      // anello olografico attorno all'hub davanti
      ctx.beginPath(); ctx.arc(hb.x, hb.y, env.hubSize * hb.scale + 4, 0, TAU);
      ctx.strokeStyle = pal.hi((day ? 0.45 : 0.35) * hb.depth); ctx.lineWidth = 0.8; ctx.stroke();
    });
    // scanline che salgono, solo dentro l'area dell'ologramma (ellisse)
    const rx = radius * 1.2, ryy = radius * 1.08;
    ctx.save();
    ctx.beginPath(); ctx.ellipse(center.x, center.y, rx, ryy, 0, 0, TAU); ctx.clip();
    const off = (time * 9) % 3;
    ctx.beginPath();
    for (let y = center.y - ryy + off; y < center.y + ryy; y += 3) { ctx.moveTo(center.x - rx, y); ctx.lineTo(center.x + rx, y); }
    ctx.strokeStyle = pal.hi(day ? 0.045 : 0.035); ctx.lineWidth = 1; ctx.stroke();
    // barra di scansione: sale in 2,4 s e sfuma ai bordi
    const u = fract(time / 2.4);
    const by = center.y + ryy - u * ryy * 2;
    const bar = ctx.createLinearGradient(0, by - 16, 0, by + 3);
    bar.addColorStop(0, pal.hi(0)); bar.addColorStop(0.85, pal.hi((day ? 0.14 : 0.1) * Math.sin(u * Math.PI))); bar.addColorStop(1, pal.hi(0));
    ctx.fillStyle = bar;
    ctx.fillRect(center.x - rx, by - 16, rx * 2, 19);
    ctx.restore();
    ctx.globalAlpha = 1;
  },
});
