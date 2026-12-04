/*
 * 75 · Fiamme
 * Un fuoco viola sale attorno al nucleo in lingue che ondeggiano (particelle con
 * sprite morbidi pre-renderizzati, dal bianco caldo al viola profondo) e lambisce
 * gli hub, ognuno con la sua fiammella. Sulla cassa il fuoco divampa e volano
 * braci con la scia; l'aria calda fa tremolare appena gli hub.
 */
import { defineVariant, TAU, COUNT, clamp, rng, noise2, groove, coreBeat, sphere } from '../kit.js';

const KICKS = [0, 7, 10];

/* Sprite morbido radiale di un colore (r,g,b). */
function softSprite(doc, rgb, hard = 0) {
  const S = 64;
  const c = doc.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  rg.addColorStop(0, `rgba(${rgb},1)`);
  rg.addColorStop(0.25 + hard * 0.3, `rgba(${rgb},${0.55 + hard * 0.3})`);
  rg.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = rg;
  g.fillRect(0, 0, S, S);
  return c;
}

/* Scritta del nucleo con alone (il fuoco passa dietro). */
function coreText(env, x, y) {
  const { ctx, coreR, pal } = env;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = pal.halo;
  ctx.fillStyle = pal.coreText;
  ctx.font = `600 ${coreR * 0.28}px "Space Grotesk", sans-serif`;
  ctx.strokeText('VFX', x, y + coreR * 0.34); ctx.fillText('VFX', x, y + coreR * 0.34);
  ctx.font = `600 ${coreR * 0.27}px "Space Grotesk", sans-serif`;
  ctx.strokeText('Syntech', x, y + coreR * 0.65); ctx.fillText('Syntech', x, y + coreR * 0.65);
}

export default defineVariant({
  id: 'fiamme',
  name: 'Fiamme',
  description: 'Lingue di fuoco viola salgono attorno al nucleo e lambiscono gli effetti; sulla cassa il fuoco divampa e volano braci con la scia.',
  tags: ['trap', 'particelle', 'beat'],
  setup(env) {
    const doc = env.ctx.canvas.ownerDocument;
    const day = env.day;
    // stadi di colore della fiamma: giovane (caldo) → vecchia (fumo viola)
    const stages = day
      ? ['124,58,237', '139,92,246', '167,139,250', '196,181,253'].map((c, i) => softSprite(doc, c, i === 0 ? 0.3 : 0))
      : ['255,250,255', '221,200,255', '167,120,250', '91,33,182'].map((c, i) => softSprite(doc, c, i === 0 ? 0.3 : 0));
    return {
      rand: rng(7), flames: [], embers: [], stages, lastKick: -1,
      ember: softSprite(doc, day ? '109,40,217' : '255,246,255', 0.6),
    };
  },
  layout(env) {
    const { center, radius, time } = env;
    return Array.from({ length: COUNT }, (_, i) => {
      const a = -Math.PI / 2 + (i * TAU) / COUNT + time * 0.03;
      // aria calda: tremolio leggero
      const hx = noise2(i * 5.1, time * 2.2) * radius * 0.006;
      const hy = noise2(i * 3.7 + 20, time * 2.0) * radius * 0.008;
      return { x: center.x + Math.cos(a) * radius * 1.08 + hx, y: center.y + Math.sin(a) * radius * 0.82 + hy };
    });
  },
  under(env) {
    const { ctx, center, radius, coreR, hubs, time, dt, pal, state, hubSize } = env;
    const g = groove(time);
    const R = state.rand;
    const fl = state.flames;
    // ── emissione ──
    if (dt > 0) {
      const surge = 1 + g.kick * 1.6 + g.bass * 0.4;
      // attorno al nucleo: lingue modulate dal rumore lungo l'anello
      let n = 210 * dt * surge;
      while (n > 0) {
        if (n < 1 && R() > n) break;
        n--;
        const a = R() * TAU;
        const tongue = clamp(0.5 + noise2(a * 1.6, time * 0.9) * 0.9, 0.08, 1);
        if (R() > tongue) continue;
        const rr = coreR * (0.55 + R() * 0.55);
        fl.push({
          x: center.x + Math.cos(a) * rr * 1.15, y: center.y + Math.sin(a) * rr * 0.75 + coreR * 0.15,
          vx: Math.cos(a) * 14, vy: -20 - R() * 30 * tongue, life: 0, max: 0.9 + R() * 1.1 * tongue,
          size: coreR * (0.32 + R() * 0.32) * (0.7 + tongue * 0.5), hub: -1,
        });
      }
      // fiammella su ogni hub
      hubs.forEach((h, i) => {
        let m = 22 * dt * (1 + g.kick * 0.8);
        while (m > 0) {
          if (m < 1 && R() > m) break;
          m--;
          fl.push({
            x: h.x + (R() - 0.5) * hubSize * 1.4, y: h.y + hubSize * 0.2, vx: (R() - 0.5) * 8, vy: -12 - R() * 16,
            life: 0, max: 0.35 + R() * 0.45, size: hubSize * (0.9 + R() * 0.7), hub: i,
          });
        }
      });
      // braci sulla cassa
      const s16 = g.s16, step = g.step;
      if (KICKS.includes(s16) && step !== state.lastKick) {
        state.lastKick = step;
        for (let k = 0; k < 26; k++) {
          const a = -Math.PI / 2 + (R() - 0.5) * 2.6;
          const sp = 60 + R() * 150;
          state.embers.push({ x: center.x + (R() - 0.5) * coreR, y: center.y - coreR * 0.2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: 0.9 + R() * 1.3, trail: [] });
        }
      }
    }
    // ── simulazione ──
    for (let k = fl.length - 1; k >= 0; k--) {
      const p = fl[k];
      p.life += dt;
      if (p.life >= p.max) { fl[k] = fl[fl.length - 1]; fl.pop(); continue; }
      const sway = noise2(p.x * 0.012, p.y * 0.012 - time * 1.3);
      p.vx += (sway * 70 - p.vx * 1.6) * dt;
      p.vy += (-90 - p.vy * 0.6) * dt * (p.hub < 0 ? 1 : 0.8);
      // le lingue del nucleo convergono verso l'alto (forma a goccia)
      if (p.hub < 0) p.vx += (center.x - p.x) * 0.9 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    if (fl.length > 900) fl.splice(0, fl.length - 900);
    for (let k = state.embers.length - 1; k >= 0; k--) {
      const e = state.embers[k];
      e.life += dt;
      if (e.life >= e.max) { state.embers.splice(k, 1); continue; }
      if (dt > 0) { e.trail.push({ x: e.x, y: e.y }); if (e.trail.length > 7) e.trail.shift(); }
      e.vx += noise2(e.y * 0.02, time) * 120 * dt - e.vx * 0.7 * dt;
      e.vy += (-30 - e.vy * 0.5) * dt;
      e.x += e.vx * dt; e.y += e.vy * dt;
    }
    // ── bagliore di base ──
    ctx.globalCompositeOperation = pal.light;
    const gl = ctx.createRadialGradient(center.x, center.y, 0, center.x, center.y - coreR, radius * 0.75);
    gl.addColorStop(0, pal.accent(0.22 + g.kick * 0.12));
    gl.addColorStop(1, pal.accent(0));
    ctx.fillStyle = gl;
    ctx.fillRect(center.x - radius, center.y - radius * 1.2, radius * 2, radius * 2);
    // ── fiamme ──
    const alphaK = env.day ? 0.2 : 0.17;
    for (const p of fl) {
      const u = p.life / p.max;
      const stage = Math.min(3, Math.floor(u * 4.2));
      const s = p.size * (1 - u * 0.75) * (u < 0.12 ? 0.5 + u * 4 : 1);
      ctx.globalAlpha = alphaK * (1 - u) * (u < 0.1 ? u * 10 : 1) * (p.hub >= 0 ? 0.9 : 1);
      ctx.drawImage(state.stages[stage], p.x - s, p.y - s * 1.25, s * 2, s * 2.5);
    }
    ctx.globalAlpha = 1;
    void hubSize;
  },
  drawCore(env) {
    const beat = coreBeat(env.time);
    sphere(env.ctx, env.center, env.hubSize * 1.25 * beat.scale, -1, env.day, beat.light);
    coreText(env, env.center.x, env.center.y);
  },
  drawHub(env, hub) {
    sphere(env.ctx, hub, env.hubSize * (hub.scale ?? 1), hub.index, env.day, 0.25 + groove(env.time).kick * 0.5);
  },
  over(env) {
    const { ctx, state, pal } = env;
    ctx.globalCompositeOperation = pal.light;
    ctx.lineCap = 'round';
    for (const e of state.embers) {
      const u = e.life / e.max;
      const a = (1 - u) * (u < 0.08 ? u / 0.08 : 1);
      if (e.trail.length > 1) {
        ctx.beginPath();
        ctx.moveTo(e.trail[0].x, e.trail[0].y);
        for (const t of e.trail) ctx.lineTo(t.x, t.y);
        ctx.lineTo(e.x, e.y);
        ctx.strokeStyle = pal.hi(a * 0.45);
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      const s = 3.2 * (1 - u * 0.5);
      ctx.globalAlpha = a;
      ctx.drawImage(state.ember, e.x - s, e.y - s, s * 2, s * 2);
      ctx.globalAlpha = 1;
    }
  },
});
