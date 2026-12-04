/*
 * 56 · Prisma
 * Il nucleo perla è chiuso in un cristallo sfaccettato che ruota piano. Un
 * raggio di luce entra dall'alto a sinistra e il prisma lo apre in un ventaglio
 * di raggi (dal bianco al viola profondo) che illumina gli hub uno alla volta,
 * con una pausa su ciascuno e uno scorrimento morbido al successivo.
 */
import {
  defineVariant, TAU, COUNT, clamp, smooth, mix, ease, rotate, coreBeat, groove, sphere, coreLabel, dot,
} from '../kit.js';

const DWELL = 1.9; // mezzo respiro del nucleo per hub
const SIDES = 6;
const RAYS = 7;
const IN_ANGLE = -2.45; // da dove arriva la luce bianca

/** Angolo e distanza del ventaglio al tempo t, con l'indice dell'hub illuminato. */
function beam(env) {
  const { hubs, center, time } = env;
  const phase = time / DWELL;
  const idx = Math.floor(phase) % COUNT;
  const u = ease.inOut(clamp((phase - Math.floor(phase) - 0.62) / 0.38, 0, 1));
  const a = hubs[idx], b = hubs[(idx + 1) % COUNT];
  const aa = Math.atan2(a.y - center.y, a.x - center.x);
  let ab = Math.atan2(b.y - center.y, b.x - center.x);
  while (ab - aa > Math.PI) ab -= TAU;
  while (ab - aa < -Math.PI) ab += TAU;
  const da = Math.hypot(a.x - center.x, a.y - center.y), db = Math.hypot(b.x - center.x, b.y - center.y);
  return { angle: mix(aa, ab, u), len: mix(da, db, u), idx, u };
}

/** Vertici del cristallo (bipiramide esagonale) ruotati. */
function crystal(env) {
  const { center, time, coreR } = env;
  const r = coreR * 0.5, h = coreR * 0.72;
  const spin = time * 0.35, tilt = 0.32 + 0.06 * Math.sin(time * 0.21);
  const raw = [[0, -h, 0], [0, h * 0.8, 0]];
  for (let k = 0; k < SIDES; k++) {
    const a = (k / SIDES) * TAU;
    raw.push([Math.cos(a) * r, -h * 0.08, Math.sin(a) * r]);
  }
  return raw.map((p) => {
    const q = rotate(p, tilt, spin, 0.12);
    return { x: center.x + q[0], y: center.y - coreR * 0.12 + q[1], z: q[2] };
  });
}

export default defineVariant({
  id: 'prisma',
  name: 'Prisma',
  description: 'Il nucleo è un cristallo sfaccettato: rifrange un raggio bianco in un ventaglio viola che accende gli hub uno alla volta.',
  tags: ['luce', 'cristallo', 'elegante'],
  setup: () => ({ heat: new Float32Array(COUNT) }),
  layout(env) {
    const { center, radius, time, state } = env;
    const hubs = Array.from({ length: COUNT }, (_, i) => {
      const a = -Math.PI / 2 + (i * TAU) / COUNT + time * 0.01;
      return { x: center.x + Math.cos(a) * radius * 1.06, y: center.y + Math.sin(a) * radius * 0.84 };
    });
    // calore residuo: l'hub illuminato si accende, poi si spegne lento
    const b = beam({ hubs, center, time });
    for (let i = 0; i < COUNT; i++) {
      const on = i === b.idx ? 1 - b.u : i === (b.idx + 1) % COUNT ? b.u : 0;
      state.heat[i] = env.dt > 0 ? Math.max(on, state.heat[i] * Math.exp(-env.dt * 1.6)) : Math.max(on, state.heat[i]);
    }
    return hubs.map((h, i) => ({ ...h, flash: state.heat[i] * 0.85, scale: 1 + state.heat[i] * 0.12 }));
  },
  under(env) {
    const { ctx, center, pal, hubs, radius, time, coreR } = env;
    const b = beam(env);
    const kick = groove(time).kick;
    ctx.lineCap = 'round';
    // fili di riposo verso tutti gli hub
    hubs.forEach((h, i) => {
      ctx.beginPath();
      ctx.moveTo(center.x, center.y);
      ctx.lineTo(h.x, h.y);
      ctx.strokeStyle = pal.ink(0.07 + 0.25 * env.state.heat[i]);
      ctx.lineWidth = 0.5;
      ctx.stroke();
    });
    ctx.globalCompositeOperation = pal.light;
    // raggio bianco in arrivo: sottile, sfuma verso l'esterno
    const far = { x: center.x + Math.cos(IN_ANGLE) * radius * 0.95, y: center.y + Math.sin(IN_ANGLE) * radius * 0.95 };
    const near = { x: center.x + Math.cos(IN_ANGLE) * coreR * 0.45, y: center.y + Math.sin(IN_ANGLE) * coreR * 0.45 };
    const gin = ctx.createLinearGradient(far.x, far.y, near.x, near.y);
    gin.addColorStop(0, pal.spark(0));
    gin.addColorStop(1, pal.spark(pal.day ? 0.55 : 0.8));
    ctx.beginPath(); ctx.moveTo(far.x, far.y); ctx.lineTo(near.x, near.y);
    ctx.strokeStyle = gin; ctx.lineWidth = 1.1; ctx.stroke();
    // il ventaglio: un velo triangolare + sette raggi dal bianco al viola profondo
    const len = b.len * 1.06;
    const spread = clamp(22 / len, 0.04, 0.12) * (1 + kick * 0.25);
    const o = { x: center.x + Math.cos(b.angle) * coreR * 0.38, y: center.y + Math.sin(b.angle) * coreR * 0.38 };
    const tip = (k) => ({ x: center.x + Math.cos(b.angle + k) * len, y: center.y + Math.sin(b.angle + k) * len });
    const veil = ctx.createLinearGradient(o.x, o.y, tip(0).x, tip(0).y);
    veil.addColorStop(0, pal.hi(pal.day ? 0.22 : 0.26));
    veil.addColorStop(0.8, pal.hi(pal.day ? 0.08 : 0.08));
    veil.addColorStop(1, pal.hi(0));
    const l = tip(-spread * 1.25), r = tip(spread * 1.25);
    ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(l.x, l.y); ctx.lineTo(r.x, r.y); ctx.closePath();
    ctx.fillStyle = veil; ctx.fill();
    const tones = [pal.rgb.spark, pal.rgb.white, pal.rgb.hi, pal.rgb.hi, pal.rgb.ink, pal.rgb.accent, pal.rgb.deep];
    for (let k = 0; k < RAYS; k++) {
      const off = ((k / (RAYS - 1)) * 2 - 1) * spread;
      const e = tip(off);
      const rgb = pal.day && k === 1 ? pal.rgb.hi : tones[k];
      const g = ctx.createLinearGradient(o.x, o.y, e.x, e.y);
      const a = (pal.day ? 0.5 : 0.62) * (k === 0 || k === RAYS - 1 ? 0.7 : 1) * (0.85 + kick * 0.3);
      g.addColorStop(0, `rgba(${rgb},${a})`);
      g.addColorStop(0.75, `rgba(${rgb},${a * 0.55})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(e.x, e.y);
      ctx.strokeStyle = g; ctx.lineWidth = k === 1 ? 1.2 : 0.8; ctx.stroke();
    }
    // bagliore sull'hub colpito
    const target = hubs[b.u < 0.5 ? b.idx : (b.idx + 1) % COUNT];
    const hit = 1 - Math.sin(b.u * Math.PI);
    const gl = ctx.createRadialGradient(target.x, target.y, 0, target.x, target.y, env.hubSize * 4.5);
    gl.addColorStop(0, pal.hi((pal.day ? 0.28 : 0.35) * hit));
    gl.addColorStop(1, pal.hi(0));
    dot(ctx, target.x, target.y, env.hubSize * 4.5, gl);
    // pulviscolo nel raggio: granelli che scintillano dentro il ventaglio
    for (let k = 0; k < 26; k++) {
      const s = ((k * 0.618 + time * 0.12) % 1);
      const off = (Math.sin(k * 12.9898) * 0.5) * spread * 2 * s;
      const p = { x: center.x + Math.cos(b.angle + off) * mix(coreR, len, s), y: center.y + Math.sin(b.angle + off) * mix(coreR, len, s) };
      dot(ctx, p.x, p.y, 0.8, pal.spark(0.55 * Math.sin(s * Math.PI) * (0.5 + 0.5 * Math.sin(time * 5 + k))));
    }
  },
  drawCore(env) {
    const { ctx, center, pal, time, coreR, hubSize } = env;
    const beat = coreBeat(time);
    const V = crystal(env);
    // la perla dentro al cristallo
    sphere(ctx, { x: center.x, y: center.y - coreR * 0.12 }, hubSize * 1.05 * beat.scale, -1, env.day, beat.light);
    // facce: 12 triangoli, ordinati per profondità, illuminati dalla luce in arrivo
    const faces = [];
    for (let k = 0; k < SIDES; k++) {
      const a = 2 + k, b = 2 + ((k + 1) % SIDES);
      faces.push([0, a, b], [1, b, a]);
    }
    const light = [Math.cos(IN_ANGLE), Math.sin(IN_ANGLE), 0.6];
    faces.map((f) => {
      const [p, q, r] = f.map((i) => V[i]);
      const ux = q.x - p.x, uy = q.y - p.y, uz = q.z - p.z, vx = r.x - p.x, vy = r.y - p.y, vz = r.z - p.z;
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      return { f, z: (p.z + q.z + r.z) / 3, nz, lit: Math.max(0, -(nx * light[0] + ny * light[1]) * 0.6 + nz * 0.5) };
    }).sort((A, B) => A.z - B.z).forEach(({ f, nz, lit }) => {
      const [p, q, r] = f.map((i) => V[i]);
      const front = nz < 0 ? 1 : 0.35;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.lineTo(r.x, r.y); ctx.closePath();
      ctx.globalCompositeOperation = pal.light;
      ctx.fillStyle = pal.day ? pal.hi((0.05 + lit * 0.22) * front) : pal.hi((0.04 + lit * 0.3) * front);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = pal.day ? pal.ink(0.25 + 0.4 * front) : pal.spark(0.18 + 0.5 * front * (0.4 + lit));
      ctx.lineWidth = 0.6;
      ctx.lineJoin = 'round';
      ctx.stroke();
    });
    // scintilla sullo spigolo in luce, a tempo col battito
    const top = V[0];
    ctx.globalCompositeOperation = pal.light;
    dot(ctx, top.x, top.y, 2.2 + beat.light * 1.5, pal.hi(0.25 + beat.light * 0.3));
    dot(ctx, top.x, top.y, 0.9, pal.spark(0.9));
    ctx.globalCompositeOperation = 'source-over';
    coreLabel(env, center.x, center.y + coreR * 0.36);
  },
});
