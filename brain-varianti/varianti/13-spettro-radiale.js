/*
 * 13 · Spettro radiale
 * Un analizzatore di spettro circolare attorno al nucleo, specchiato L/R:
 * in basso i bassi (808 e cassa), ai lati i medi (rullante), in alto gli alti
 * (hi-hat). Ogni hub sta sulla punta della sua banda e ne segue l'energia;
 * i "peak hold" ricadono piano come sui mixer veri.
 */
import { defineVariant, TAU, COUNT, clamp, mix, smooth, noise2, fbm, groove } from '../kit.js';

const BARS = 55; // per lato: le bande degli hub cadono al centro esatto di una barra
const HUB_BARS = [49, 38, 27, 16, 5]; // u = 0.9, 0.7, 0.5, 0.3, 0.1
const gauss = (x, c, w) => Math.exp(-(((x - c) / w) ** 2));

/** Energia (0..~1.1) della banda u (0 = sub, 1 = alti) per il canale ch (0 = L, 1 = R). */
function spectrum(u, g, t, ch) {
  const sub = g.bass * gauss(u, 0.03, 0.12) * 0.92;
  const kick = g.kick * gauss(u, 0.15, 0.1) * 0.85;
  const snare = g.snare * gauss(u, 0.47, 0.17) * (0.62 + 0.25 * noise2(u * 26, t * 14 + ch * 7));
  const hat = g.hat * smooth((u - 0.6) / 0.32) * (0.42 + 0.22 * noise2(u * 38 + ch * 5, t * 24));
  const floor = 0.1 + 0.08 * (1 - u) + 0.07 * fbm(u * 6 + ch * 3.3, t * 0.8, 3);
  // grana per barra: uno spettro vero è frastagliato, mai una curva liscia
  const grain = 0.72 + 0.28 * noise2(u * 61 + ch * 17, t * 3.1) + 0.12 * noise2(u * 140, t * 9 + ch);
  return clamp((floor + sub + kick + snare + hat) * grain, 0, 1.12);
}

/** Angolo della barra: in basso u = 0, sale dai due lati fino in alto u = 1. */
const barAngle = (u, side) => Math.PI / 2 + side * u * Math.PI;

export default defineVariant({
  id: 'spettro-radiale',
  name: 'Spettro radiale',
  description: 'Analizzatore di spettro circolare specchiato L/R: 808 e cassa in basso, rullante ai lati, hi-hat in alto; ogni hub cavalca la punta della sua banda.',
  tags: ['audio', 'spettro', 'beat'],
  setup(env, old) {
    if (old?.level) return old;
    return {
      level: [new Float32Array(BARS), new Float32Array(BARS)],
      peak: [new Float32Array(BARS), new Float32Array(BARS)],
      fall: [new Float32Array(BARS), new Float32Array(BARS)],
    };
  },
  layout(env) {
    const { center, radius, time, dt, state } = env;
    const g = groove(time);
    // aggiorna lo spettro (attacco veloce, rilascio morbido); a fotogramma fermo: valore pieno
    const att = 1 - Math.exp(-dt / 0.03), rel = 1 - Math.exp(-dt / 0.2);
    for (let ch = 0; ch < 2; ch++) {
      const L = state.level[ch], P = state.peak[ch], F = state.fall[ch];
      for (let k = 0; k < BARS; k++) {
        const target = spectrum((k + 0.5) / BARS, g, time, ch);
        if (dt <= 0) { L[k] = target; P[k] = Math.max(P[k], target); continue; }
        L[k] = mix(L[k], target, target > L[k] ? att : rel);
        if (L[k] >= P[k]) { P[k] = L[k]; F[k] = -0.25; } // -0.25 s di "hold"
        else { F[k] += dt; if (F[k] > 0) P[k] = Math.max(L[k], P[k] - F[k] * 1.5 * dt); }
      }
    }
    const r0 = radius * 0.36 * (1 + g.bass * 0.05);
    const len = radius * 0.6;
    state.r0 = r0; state.len = len; state.g = g;
    return Array.from({ length: COUNT }, (_, i) => {
      const side = i < 5 ? -1 : 1; // 0..4 a destra dall'alto in giù, 5..9 a sinistra dal basso in su
      const k = i < 5 ? HUB_BARS[i] : HUB_BARS[9 - i];
      const ch = i < 5 ? 1 : 0;
      const u = (k + 0.5) / BARS;
      const a = barAngle(u, side);
      const v = state.level[ch][k];
      const r = r0 + v * len + env.hubSize * 1.5;
      return {
        x: center.x + Math.cos(a) * r, y: center.y + Math.sin(a) * r,
        flash: clamp((v - 0.32) * 1.6, 0, 1), labelAngle: a,
      };
    });
  },
  under(env) {
    const { ctx, center, radius, pal, state, day } = env;
    const { r0, len, g } = state;
    const cx = center.x, cy = center.y;
    const spacing = (Math.PI * r0) / BARS;
    // anelli di scala (dB) molto leggeri
    ctx.lineWidth = 0.6;
    for (const f of [0.33, 0.66, 1]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r0 + len * f, 0, TAU);
      ctx.strokeStyle = pal.ink(f === 1 ? 0.1 : 0.06);
      ctx.setLineDash(f === 1 ? [] : [2, 5]);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    // percorso unico con tutte le barre (un solo stroke = economico)
    const bars = new Path2D();
    const mirror = new Path2D();
    const caps = new Path2D();
    for (let ch = 0; ch < 2; ch++) {
      const side = ch === 1 ? -1 : 1;
      for (let k = 0; k < BARS; k++) {
        const u = (k + 0.5) / BARS;
        const a = barAngle(u, side);
        const c = Math.cos(a), s = Math.sin(a);
        const v = state.level[ch][k];
        const end = r0 + 2 + v * len;
        bars.moveTo(cx + c * (r0 + 2), cy + s * (r0 + 2));
        bars.lineTo(cx + c * end, cy + s * end);
        const inner = r0 - 4 - v * radius * 0.11;
        mirror.moveTo(cx + c * (r0 - 4), cy + s * (r0 - 4));
        mirror.lineTo(cx + c * inner, cy + s * inner);
        const pr = r0 + 6 + state.peak[ch][k] * len;
        const tx = -s * spacing * 0.32, ty = c * spacing * 0.32;
        caps.moveTo(cx + c * pr - tx, cy + s * pr - ty);
        caps.lineTo(cx + c * pr + tx, cy + s * pr + ty);
      }
    }
    const grad = ctx.createRadialGradient(cx, cy, r0, cx, cy, r0 + len * 1.05);
    grad.addColorStop(0, pal.deep(day ? 0.55 : 0.75));
    grad.addColorStop(0.45, pal.ink(day ? 0.8 : 0.85));
    grad.addColorStop(1, pal.spark(1));
    ctx.lineCap = 'round';
    ctx.globalCompositeOperation = pal.light;
    // bagliore (solo di notte: di giorno sporcherebbe il crema)
    if (!day) {
      ctx.lineWidth = spacing * 1.9;
      ctx.strokeStyle = pal.accent(0.07 + g.kick * 0.05);
      ctx.stroke(bars);
    }
    ctx.lineWidth = spacing * 0.56;
    ctx.strokeStyle = grad;
    ctx.stroke(bars);
    ctx.lineWidth = spacing * 0.42;
    ctx.strokeStyle = pal.ink(day ? 0.28 : 0.22);
    ctx.stroke(mirror);
    ctx.lineWidth = 1;
    ctx.strokeStyle = pal.hi(day ? 0.55 : 0.6);
    ctx.stroke(caps);
    // la barra di ogni hub è più accesa: lega l'effetto alla sua banda
    const stems = new Path2D();
    env.hubs.forEach((hub) => {
      const c = Math.cos(hub.labelAngle), s = Math.sin(hub.labelAngle);
      const d = Math.hypot(hub.x - cx, hub.y - cy) - env.hubSize * 1.5;
      stems.moveTo(cx + c * (r0 + 2), cy + s * (r0 + 2));
      stems.lineTo(cx + c * d, cy + s * d);
    });
    ctx.lineWidth = spacing * 0.8;
    ctx.strokeStyle = day ? pal.spark(0.85) : grad;
    ctx.stroke(stems);
    if (!day) { ctx.lineWidth = spacing * 0.35; ctx.strokeStyle = pal.hi(0.55); ctx.stroke(stems); }
    // anello base che pompa sul basso
    ctx.beginPath();
    ctx.arc(cx, cy, r0 - 1, 0, TAU);
    ctx.lineWidth = 1 + g.bass * 1.2;
    ctx.strokeStyle = pal.hi(0.3 + g.kick * 0.4);
    ctx.stroke();
    // alone del nucleo sul sub
    const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, r0 * 0.95);
    halo.addColorStop(0, pal.accent(0.16 + g.bass * 0.2));
    halo.addColorStop(1, pal.accent(0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, r0 * 0.95, 0, TAU);
    ctx.fill();
  },
});
