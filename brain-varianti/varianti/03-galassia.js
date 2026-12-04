/*
 * 03 · Galassia
 * Una galassia a spirale vista inclinata: ~1200 stelle in rotazione differenziale
 * (dentro più veloci, fuori più lente) attorno al nucleo. I bracci sono un'onda di
 * densità: le stelle giovani nascono sul braccio, ne derivano e si spengono; la
 * polvere scura segue il bordo interno. I dieci hub cavalcano i bracci; sulla cassa
 * un'onda di luce corre dal centro verso l'esterno.
 */
import { defineVariant, TAU, COUNT, clamp, rng, groove, coreBeat } from '../kit.js';

const PITCH = 3.6;          // avvolgimento dei bracci (1 / tan dell'angolo di passo)
const R0 = 0.11;            // raggio in cui nascono i bracci
const OMEGA_P = 0.075;      // velocità di rotazione del disegno dei bracci (rad/s)
const ROLL = -0.34;         // rotazione del disco nel piano dello schermo
const SQUASH = 0.6;         // inclinazione del disco (1 = di faccia)
const SPREAD = 1.1;         // allargamento orizzontale rispetto al raggio del grafo
const armAngle = (r, arm) => arm * Math.PI + PITCH * Math.log(Math.max(r, 0.02) / R0);
const omega = (r) => OMEGA_P * Math.pow(0.5 / Math.max(r, 0.09), 0.85);

/* Stelle generate una volta sola (seme fisso): bracci, disco, bulbo. */
const STARS = (() => {
  const rand = rng(303);
  const gauss = () => (rand() + rand() + rand() - 1.5) / 1.5;
  const out = [];
  for (let k = 0; k < 780; k++) {                // stelle giovani dei bracci
    const r = R0 + 0.04 + 0.9 * Math.pow(rand(), 0.8);
    out.push({
      kind: 0, r, arm: k % 2, off: gauss() * (0.34 + 0.3 * (1 - r)), life: 5 + rand() * 5, ph: rand(),
      size: 0.45 + rand() * rand() * 1.5, lum: 0.45 + rand() * 0.55, bright: rand() < 0.055,
    });
  }
  for (let k = 0; k < 270; k++) {                // disco vecchio, uniforme e fioco
    const r = 0.08 + 1.08 * Math.sqrt(rand());
    out.push({ kind: 1, r, a: rand() * TAU, size: 0.35 + rand() * 0.65, lum: 0.25 + rand() * 0.4, tw: rand() * TAU });
  }
  for (let k = 0; k < 150; k++) {                // bulbo centrale
    const r = 0.025 + Math.abs(gauss()) * 0.17;
    out.push({ kind: 2, r, a: rand() * TAU, size: 0.4 + rand() * 0.8, lum: 0.45 + rand() * 0.5, tw: rand() * TAU });
  }
  return out;
})();
const HUB_R = [0.4, 0.46, 0.53, 0.6, 0.66, 0.72, 0.79, 0.85, 0.91, 0.97];

/* Alone morbido pre-renderizzato (uno per tinta) e polvere del colore dello sfondo. */
function sprite(doc, rgb, size, inner = 0.22) {
  const c = doc.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gr.addColorStop(0, `rgba(${rgb},1)`);
  gr.addColorStop(inner, `rgba(${rgb},0.42)`);
  gr.addColorStop(0.6, `rgba(${rgb},0.1)`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.fillRect(0, 0, size, size);
  return c;
}
/* Stelle raggruppate per opacità: un solo fill per livello invece di uno per stella. */
function batch(levels) { return { levels, paths: new Array(levels + 1).fill(null) }; }
function addDot(b, x, y, r, a) {
  const l = Math.round(clamp(a, 0, 1) * b.levels);
  if (l <= 0 || !(r > 0)) return;
  const p = b.paths[l] ?? (b.paths[l] = new Path2D());
  p.moveTo(x + r, y);
  p.arc(x, y, r, 0, TAU);
}
function flush(ctx, b, color) {
  b.paths.forEach((p, l) => { if (p) { ctx.fillStyle = color(l / b.levels); ctx.fill(p); } });
}

export default defineVariant({
  id: 'galassia',
  name: 'Galassia',
  description: 'Spirale di 1200 stelle in rotazione differenziale con polvere scura nei bracci; gli effetti cavalcano i bracci e sulla cassa un\'onda di luce corre verso l\'esterno.',
  tags: ['cosmo', 'particelle', 'beat'],
  setup(env) {
    const doc = env.ctx.canvas.ownerDocument;
    const { pal } = env;
    return {
      glowHi: sprite(doc, pal.rgb.hi, 64),
      glowAccent: sprite(doc, pal.rgb.accent, 96, 0.12),
      dust: sprite(doc, pal.bg, 64, 0.35),
    };
  },
  layout(env) {
    const { center, radius, time } = env;
    const c = Math.cos(ROLL), s = Math.sin(ROLL);
    const spin = OMEGA_P * time;
    return HUB_R.map((r, i) => {
      // ogni hub scivola piano avanti e indietro lungo il suo braccio
      const rr = r + 0.025 * Math.sin(time * 0.23 + i * 1.7);
      const a = armAngle(rr, i % 2) + spin + 0.06;
      const x = Math.cos(a) * rr * SPREAD, y = Math.sin(a) * rr * SQUASH * SPREAD;
      const fire = groove(time - rr * 0.75).kick;
      return { x: center.x + (x * c - y * s) * radius, y: center.y + (x * s + y * c) * radius, flash: fire * 0.55 };
    });
  },
  under(env) {
    const { ctx, center, radius, time, pal, state, day } = env;
    const c = Math.cos(ROLL), s = Math.sin(ROLL);
    const R = radius * SPREAD;
    const toScreen = (a, r) => {
      const x = Math.cos(a) * r, y = Math.sin(a) * r * SQUASH;
      return [center.x + (x * c - y * s) * R, center.y + (x * s + y * c) * R];
    };
    const spin = OMEGA_P * time;
    const g = groove(time);
    // onda della cassa: età dall'ultimo colpo, ricavata dall'inviluppo del basso
    const waveAge = g.bass > 1e-4 ? -Math.log(g.bass) * 0.42 : 9;
    const waveR = 0.06 + waveAge * 1.25;
    const waveAmp = clamp(1 - waveAge / 0.9, 0, 1);
    const beat = coreBeat(time);

    // 1) nebulosità dei bracci e del bulbo (sprite morbidi)
    ctx.globalCompositeOperation = pal.light;
    for (let arm = 0; arm < 2; arm++) {
      for (let k = 0; k < 34; k++) {
        const r = R0 + 0.05 + k * 0.026;
        const [x, y] = toScreen(armAngle(r, arm) + spin + 0.04 * Math.sin(k * 2.3), r);
        const sz = R * (0.14 + r * 0.14);
        ctx.globalAlpha = (day ? 0.07 : 0.15) * (1 - r * 0.6);
        ctx.drawImage(state.glowAccent, x - sz, y - sz * 0.8, sz * 2, sz * 1.6);
      }
    }
    ctx.globalAlpha = (day ? 0.2 : 0.42) * (0.85 + beat.light * 0.3);
    const bw = R * 0.55;
    ctx.save();
    ctx.translate(center.x, center.y);
    ctx.rotate(ROLL);
    ctx.drawImage(state.glowAccent, -bw, -bw * SQUASH, bw * 2, bw * 2 * SQUASH);
    ctx.globalAlpha = day ? 0.14 : 0.4;
    ctx.drawImage(state.glowHi, -bw * 0.45, -bw * 0.45 * SQUASH, bw * 0.9, bw * 0.9 * SQUASH);
    ctx.restore();

    // 2) stelle (raggruppate per opacità)
    const main = batch(14), hot = batch(10);
    const knots = [];
    for (const st of STARS) {
      let a, lum = st.lum, r = st.r;
      if (st.kind === 0) {
        const age = ((time / st.life + st.ph) % 1) * st.life;
        const drift = clamp((omega(r) - OMEGA_P) * (age - st.life / 2), -0.55, 0.55);
        a = armAngle(r, st.arm) + st.off + spin + drift;
        lum *= Math.pow(Math.sin(Math.PI * age / st.life), 0.6);
      } else {
        a = st.a + omega(r) * time;
        lum *= 0.75 + 0.25 * Math.sin(time * 1.3 + st.tw);
      }
      const boost = 1 + 0.9 * waveAmp * Math.exp(-(((r - waveR) / 0.055) ** 2));
      const [x, y] = toScreen(a, r);
      const alpha = lum * boost * (day ? 0.85 : 1);
      if (st.kind === 2 || boost > 1.3) addDot(hot, x, y, st.size * 0.9, alpha);
      else addDot(main, x, y, st.size, alpha * (st.kind === 1 ? 0.8 : 1));
      if (st.kind === 0 && st.bright && lum > 0.25) knots.push([x, y, lum * boost]);
    }
    ctx.globalAlpha = 1;
    flush(ctx, main, (a) => pal.ink(a));
    flush(ctx, hot, (a) => pal.spark(a));
    // nodi di stelle giovani: piccoli aloni lilla
    for (const [x, y, l] of knots) {
      const sz = radius * 0.05;
      ctx.globalAlpha = clamp(l, 0, 1) * (day ? 0.35 : 0.55);
      ctx.drawImage(state.glowHi, x - sz, y - sz, sz * 2, sz * 2);
    }

    // 3) polvere scura sul bordo interno dei bracci (colore dello sfondo: scava la luce)
    ctx.globalCompositeOperation = 'source-over';
    for (let arm = 0; arm < 2; arm++) {
      for (let k = 0; k < 30; k++) {
        const r = R0 + 0.07 + k * 0.026;
        const a = armAngle(r, arm) + spin - 0.15 - 0.04 * Math.sin(k * 1.9);
        const [x, y] = toScreen(a, r);
        const sz = R * (0.035 + r * 0.05);
        ctx.globalAlpha = (day ? 0.55 : 0.8) * clamp(1.25 - r, 0, 1);
        ctx.drawImage(state.dust, x - sz * 1.4, y - sz * 0.8, sz * 2.8, sz * 1.6);
      }
    }
    ctx.globalAlpha = 1;
  },
});
