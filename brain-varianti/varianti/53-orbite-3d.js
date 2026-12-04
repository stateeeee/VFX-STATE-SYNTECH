/*
 * 53 · Orbite 3D
 * La resa B portata nello spazio vero: tre orbite circolari inclinate che
 * precessano piano attorno al nucleo. Gli hub corrono sulle orbite, passano
 * dietro al nucleo rimpicciolendo e velandosi; la parte posteriore degli anelli
 * è più tenue, quella anteriore più netta. Sul battito del nucleo un impulso di luce raggiunge ogni hub.
 */
import {
  defineVariant, TAU, COUNT, clamp, smooth, mix, rotate, coreBeat, seed, dot, sphere, coreLabel,
} from '../kit.js';

const FOV = 4.4;
const LOOP = 15.2; // il giro della resa B
// Come la resa B: tre orbite quasi di taglio, ruotate di 0 e ±56° sullo schermo.
// In più la loro inclinazione "respira" (si aprono e si chiudono) e il piano ruota
// piano: è la precessione che rivela la terza dimensione.
const ORBITS = [
  { tilt: 0, r: 1.06, dir: 1, hubs: [0, 3, 6, 9] },
  { tilt: -0.97, r: 1.0, dir: 1, hubs: [1, 4, 7] },
  { tilt: 0.97, r: 0.94, dir: 1, hubs: [2, 5, 8] },
];
const HUB_ORBIT = Array.from({ length: COUNT }, (_, i) => {
  const k = ORBITS.findIndex((o) => o.hubs.includes(i));
  const o = ORBITS[k];
  return { k, slot: o.hubs.indexOf(i) / o.hubs.length + k * 0.137 };
});
// Pulviscolo in una sfera larga che ruota col sistema (dà profondità).
const DUST = Array.from({ length: 110 }, (_, i) => {
  const y = 1 - 2 * seed(i * 3 + 1), a = seed(i * 3 + 2) * TAU, r = Math.sqrt(1 - y * y);
  const d = 0.55 + seed(i * 3 + 3) * 0.75;
  return [Math.cos(a) * r * d, y * d * 0.7, Math.sin(a) * r * d];
});
const RELEASE = 0.75, CYCLE = 3.8;

/** Punto 3D (vista) su un'orbita all'angolo a, al tempo t. */
function orbitPoint(o, a, t) {
  const k = ORBITS.indexOf(o);
  const open = 0.34 + 0.24 * Math.sin((t / (LOOP * 2)) * TAU + k * 2.1); // 0,10 … 0,58 rad
  const roll = o.tilt + 0.12 * Math.sin((t / (LOOP * 4)) * TAU + k * 1.7);
  return rotate([Math.cos(a) * o.r, 0, Math.sin(a) * o.r], open, 0, roll);
}
function proj(p, env) {
  const s = FOV / (FOV - p[2]);
  const R = env.radius * 0.96;
  return { x: env.center.x + p[0] * R * s, y: env.center.y + p[1] * R * s, depth: p[2], s };
}
const hubAngle = (i, t) => {
  const { k, slot } = HUB_ORBIT[i];
  return ORBITS[k].dir * (t / LOOP) * TAU + slot * TAU;
};
/** Velo del nucleo: quanto un punto dietro al nucleo resta visibile. */
function veil(env, q) {
  if (q.depth >= 0) return 1;
  const d = Math.hypot(q.x - env.center.x, q.y - env.center.y);
  return mix(1, smooth((d - env.coreR * 0.35) / (env.coreR * 1.2)), clamp(-q.depth * 2.5, 0, 1));
}

function drawRings(env, front) {
  const { ctx, time, pal, center, coreR } = env;
  const N = front ? 120 : 200;
  ctx.lineCap = 'round';
  const LEVELS = 6;
  const back = Array.from({ length: LEVELS }, () => new Path2D()); // puntini raggruppati per opacità
  ORBITS.forEach((o) => {
    let prev = proj(orbitPoint(o, 0, time), env);
    for (let s = 1; s <= N; s++) {
      const q = proj(orbitPoint(o, (s / N) * TAU, time), env);
      const z = (q.depth + prev.depth) / 2;
      const f = clamp((z / o.r + 1) / 2, 0, 1);
      if (!front && z < 0) {
        // metà posteriore: puntinata e velata, come un'orbita che passa dietro
        const level = Math.round(clamp(f * veil(env, q), 0, 1) * (LEVELS - 1));
        const r = mix(0.45, 0.7, f);
        back[level].moveTo(q.x + r, q.y);
        back[level].arc(q.x, q.y, r, 0, TAU);
      } else if (front && z >= 0) {
        // metà anteriore: linea netta, più spessa verso lo spettatore; davanti al
        // nucleo si dirada per lasciare leggere la scritta
        const a = mix(0.22, 0.58, f * f)
          * mix(0.25, 1, smooth((Math.hypot(q.x - center.x, q.y - center.y) - coreR * 0.5) / coreR));
        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(q.x, q.y);
        ctx.strokeStyle = pal.ink(a);
        ctx.lineWidth = mix(0.6, 1.2, f);
        ctx.stroke();
      }
      prev = q;
    }
  });
  if (!front) back.forEach((path, level) => {
    if (!level) return;
    ctx.fillStyle = pal.ink(mix(0.12, 0.34, level / (LEVELS - 1)));
    ctx.fill(path);
  });
}

export default defineVariant({
  id: 'orbite-3d',
  name: 'Orbite 3D',
  description: "La resa B in prospettiva vera: tre orbite che precessano piano, gli hub passano dietro al nucleo rimpicciolendo e velandosi.",
  tags: ['3d', 'orbite', 'elegante'],
  layout(env) {
    const { time } = env;
    return Array.from({ length: COUNT }, (_, i) => {
      const o = ORBITS[HUB_ORBIT[i].k];
      const q = proj(orbitPoint(o, hubAngle(i, time), time), env);
      const f = clamp((q.depth / o.r + 1) / 2, 0, 1);
      // impulso del nucleo che arriva sull'hub (come la resa B)
      const start = RELEASE + (i % 5) * 0.025, dur = 1.35 + (i % 3) * 0.13;
      const age = (time % CYCLE) - start - dur;
      const flash = smooth((age + 0.04) / 0.14) * (1 - smooth((age - 0.06) / 0.54));
      return {
        x: q.x, y: q.y, depth: q.depth / o.r,
        scale: mix(0.62, 1.18, f),
        alpha: mix(0.38, 1, f) * veil(env, q),
        labelAlpha: mix(0.38, 1, smooth(f * 1.4)),
        flash: flash * mix(0.4, 1, f),
        f,
      };
    });
  },
  under(env) {
    const { ctx, time, pal, center, radius, hubs } = env;
    // pulviscolo che ruota lento col sistema
    const spin = time * 0.045;
    for (let k = 0; k < DUST.length; k++) {
      const q = proj(rotate(DUST[k], 0.3, spin, 0), env);
      const f = clamp((q.depth + 1) / 2, 0, 1);
      const tw = 0.6 + 0.4 * Math.sin(time * (0.5 + seed(k) * 0.8) + k);
      dot(ctx, q.x, q.y, 0.45 + 0.6 * f, pal.ink((0.06 + 0.22 * f) * tw * veil(env, q)));
    }
    // raggi nucleo → hub, finissimi, più presenti davanti
    hubs.forEach((h) => {
      ctx.beginPath();
      ctx.moveTo(center.x, center.y);
      ctx.lineTo(h.x, h.y);
      ctx.strokeStyle = pal.ink(mix(0.03, 0.16, h.f) * h.alpha);
      ctx.lineWidth = 0.55;
      ctx.stroke();
    });
    drawRings(env, false);
    // scie degli hub lungo l'orbita (stile B)
    hubs.forEach((h, i) => {
      const o = ORBITS[HUB_ORBIT[i].k];
      const a0 = hubAngle(i, time);
      for (let tail = 9; tail >= 1; tail--) {
        const q = proj(orbitPoint(o, a0 - o.dir * tail * 0.034, time), env);
        const f = clamp((q.depth / o.r + 1) / 2, 0, 1);
        dot(ctx, q.x, q.y, (1.3 - tail * 0.11) * mix(0.7, 1.1, f), pal.ink((0.5 - tail * 0.05) * mix(0.35, 1, f) * veil(env, q)));
      }
    });
    // alone del nucleo
    ctx.globalCompositeOperation = pal.light;
    const beat = coreBeat(time);
    const g = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, radius * 0.42);
    g.addColorStop(0, pal.accent(pal.day ? 0.07 : 0.11 + beat.light * 0.08));
    g.addColorStop(1, pal.accent(0));
    dot(ctx, center.x, center.y, radius * 0.42, g);
  },
  drawCore(env) {
    const { ctx, center, coreR, pal, time, hubSize, hubs } = env;
    // velo: ciò che passa dietro al nucleo affonda nella sua luce
    const v = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y, coreR * 1.25);
    v.addColorStop(0, `rgba(${pal.bg},0.85)`);
    v.addColorStop(0.55, `rgba(${pal.bg},0.5)`);
    v.addColorStop(1, `rgba(${pal.bg},0)`);
    dot(ctx, center.x, center.y, coreR * 1.25, v);
    // la sfera perla del nucleo, col battito della resa B
    const beat = coreBeat(time);
    sphere(ctx, center, hubSize * 1.25 * beat.scale, -1, env.day, beat.light);
    drawRings(env, true);
    // impulsi di luce nucleo → hub, sul battito
    ctx.globalCompositeOperation = pal.light;
    hubs.forEach((h, i) => {
      const start = RELEASE + (i % 5) * 0.025, dur = 1.35 + (i % 3) * 0.13;
      const p = ((time % CYCLE) - start) / dur;
      if (p <= 0 || p >= 1) return;
      const a = 0.85 * smooth(p / 0.16) * (1 - smooth((p - 0.85) / 0.15)) * h.alpha;
      const e = smooth(p);
      const x = center.x + (h.x - center.x) * e, y = center.y + (h.y - center.y) * e;
      const gl = ctx.createRadialGradient(x, y, 0, x, y, 5.5);
      gl.addColorStop(0, pal.hi(a * 0.6));
      gl.addColorStop(1, pal.hi(0));
      dot(ctx, x, y, 5.5, gl);
      dot(ctx, x, y, 1.5, pal.spark(a));
    });
    ctx.globalCompositeOperation = 'source-over';
    coreLabel(env);
  },
});
