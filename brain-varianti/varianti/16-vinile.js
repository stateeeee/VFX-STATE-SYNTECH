/*
 * 16 · Vinile
 * Un disco che gira a 33⅓ giri: solchi raggruppati in tracce, riflesso a
 * ventaglio fisso alla luce, etichetta centrale che è il nucleo. Il braccio
 * del giradischi avanza piano verso il centro e torna; sulla cassa la puntina
 * scintilla. Gli hub viaggiano su solchi a raggi diversi e si accendono quando
 * la puntina legge il loro solco.
 */
import { defineVariant, TAU, COUNT, clamp, fract, mix, smooth, seed, groove, sphere, coreLabel } from '../kit.js';

const BPM = 140;
const RPM = 100 / 3 / 60; // giri al secondo (33⅓ rpm)
const ARM_LOOP = 26; // secondi: corsa del braccio dall'esterno all'interno e ritorno
const HUB_R = [0.9, 0.46, 0.76, 0.37, 0.97, 0.56, 0.84, 0.64, 0.71, 0.51];
const TRACKS = [0.36, 0.5, 0.63, 0.76, 0.88, 0.985]; // confini delle tracce (frazioni del raggio del disco)
const LABEL_TEXT = 'SYNTECH RECORDS  ·  LATO A  ·  33⅓ GIRI  ·  140 BPM  ·  ';

/** Raggio della puntina (frazione del disco) al tempo t: avanza, poi si solleva e torna. */
function needle(t) {
  const u = fract(t / ARM_LOOP);
  const outer = 0.95, inner = 0.4;
  if (u < 0.88) return mix(outer, inner, u / 0.88);
  return mix(inner, outer, smooth((u - 0.88) / 0.12));
}

export default defineVariant({
  id: 'vinile',
  name: 'Vinile',
  description: "Disco in vinile che gira con solchi, riflesso a ventaglio ed etichetta-nucleo; il braccio avanza sui solchi e accende gli hub che legge.",
  tags: ['audio', 'oggetto', 'rotazione'],
  setup(env) {
    const { radius, coreR } = env;
    const disc = radius * 1.04;
    const label = Math.max(coreR * 1.18, disc * 0.27);
    // solchi: cerchi fitti, con un vuoto liscio fra una traccia e l'altra
    const grooves = new Path2D();
    const gap = Math.max(1.6, disc * 0.0105);
    for (let r = label + 6; r < disc - 4; r += gap) {
      const f = r / disc;
      if (TRACKS.some((b) => Math.abs(f - b) < 0.012)) continue;
      grooves.moveTo(r, 0);
      grooves.arc(0, 0, r, 0, TAU);
    }
    // graffi e riflessi corti che girano col disco (rendono visibile la rotazione)
    const marks = Array.from({ length: 22 }, (_, k) => ({
      r: label + 10 + seed(k * 3 + 1) * (disc - label - 18),
      a: seed(k * 3 + 2) * TAU,
      len: 0.15 + seed(k * 3 + 3) * 0.55,
      alpha: 0.06 + seed(k * 7) * 0.12,
    }));
    return { disc, label, grooves, marks };
  },
  layout(env) {
    const { center, time, state } = env;
    const nr = needle(time);
    const g = groove(time, BPM);
    state.nr = nr; state.g = g;
    return Array.from({ length: COUNT }, (_, i) => {
      const f = HUB_R[i];
      // i solchi interni girano un filo più veloci: l'ordine cambia piano nel tempo
      const a = -Math.PI / 2 + (i * TAU) / COUNT + time * (0.035 + (1 - f) * 0.03);
      const r = state.disc * f;
      const read = Math.exp(-(((f - nr) / 0.035) ** 2));
      return {
        x: center.x + Math.cos(a) * r, y: center.y + Math.sin(a) * r,
        flash: clamp(read * (0.55 + 0.45 * g.kick) + g.kick * 0.15, 0, 1), scale: 1 + read * 0.15,
      };
    });
  },
  under(env) {
    const { ctx, center, pal, time, day, state, radius } = env;
    const { disc, label, grooves, marks, nr, g } = state;
    const cx = center.x, cy = center.y;
    const spin = time * RPM * TAU;
    ctx.translate(cx, cy);
    // corpo del disco
    const body = ctx.createRadialGradient(0, 0, label, 0, 0, disc);
    body.addColorStop(0, pal.deep(day ? 0.1 : 0.16));
    body.addColorStop(1, pal.deep(day ? 0.16 : 0.24));
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.arc(0, 0, disc, 0, TAU); ctx.fill();
    // solchi
    ctx.lineWidth = 0.55;
    ctx.strokeStyle = pal.ink(day ? 0.16 : 0.13);
    ctx.stroke(grooves);
    // riflesso a ventaglio: fisso rispetto alla luce, respira appena col basso
    const light = -0.62 + Math.sin(time * 0.21) * 0.06;
    const fan = ctx.createConicGradient(light, 0, 0);
    const peak = (day ? 0.5 : 0.72) + g.bass * 0.15;
    for (const base of [0, 0.5]) {
      fan.addColorStop(base, pal.hi(peak));
      fan.addColorStop(base + 0.035, pal.hi(peak * 0.35));
      fan.addColorStop(base + 0.09, pal.hi(0));
      fan.addColorStop(base + 0.41, pal.hi(0));
      fan.addColorStop(base + 0.465, pal.hi(peak * 0.35));
      fan.addColorStop(base + 0.4999, pal.hi(peak));
    }
    ctx.save();
    ctx.globalCompositeOperation = pal.light;
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = fan;
    ctx.stroke(grooves);
    ctx.globalAlpha = day ? 0.16 : 0.12;
    ctx.fillStyle = fan;
    ctx.beginPath(); ctx.arc(0, 0, disc, 0, TAU); ctx.arc(0, 0, label, 0, TAU, true); ctx.fill();
    ctx.restore();
    // graffi che girano col disco
    ctx.lineCap = 'round';
    for (const m of marks) {
      ctx.beginPath();
      ctx.arc(0, 0, m.r, m.a + spin, m.a + spin + m.len);
      ctx.lineWidth = 0.9;
      ctx.strokeStyle = pal.hi(m.alpha * (day ? 1.5 : 1));
      ctx.stroke();
    }
    // solco letto dalla puntina: un anello che si accende sulla cassa
    ctx.save();
    ctx.globalCompositeOperation = pal.light;
    ctx.beginPath(); ctx.arc(0, 0, nr * disc, 0, TAU);
    ctx.lineWidth = 1.2 + g.kick * 1.5;
    ctx.strokeStyle = pal.hi(0.14 + g.kick * 0.35);
    ctx.stroke();
    ctx.restore();
    // bordo del disco
    ctx.beginPath(); ctx.arc(0, 0, disc, 0, TAU);
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = pal.ink(day ? 0.42 : 0.38);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, disc - 3, 0, TAU);
    ctx.lineWidth = 0.6;
    ctx.strokeStyle = pal.ink(0.18);
    ctx.stroke();
    // ── braccio del giradischi
    const pivot = { x: disc * 1.1, y: -disc * 0.6 };
    const armLen = Math.hypot(pivot.x - disc * 0.95 * Math.cos(-1.2), pivot.y - disc * 0.95 * Math.sin(-1.2));
    // intersezione fra il cerchio della puntina e il cerchio del braccio
    const rn = nr * disc;
    const d = Math.hypot(pivot.x, pivot.y);
    const along = (rn * rn - armLen * armLen + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, rn * rn - along * along));
    const ux = pivot.x / d, uy = pivot.y / d;
    const tip = { x: ux * along + uy * h, y: uy * along - ux * h };
    const dir = Math.atan2(tip.y - pivot.y, tip.x - pivot.x);
    // leggero sobbalzo della puntina sulla cassa
    const bounce = g.kick * 1.2;
    const shellStart = { x: tip.x - Math.cos(dir + 0.35) * radius * 0.13, y: tip.y - Math.sin(dir + 0.35) * radius * 0.13 - bounce };
    const counter = { x: pivot.x - Math.cos(dir) * radius * 0.14, y: pivot.y - Math.sin(dir) * radius * 0.14 };
    const tube = day ? pal.ink(0.72) : pal.hi(0.62);
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(pivot.x, pivot.y, radius * 0.075, 0, TAU);
    ctx.fillStyle = pal.deep(day ? 0.1 : 0.3); ctx.fill();
    ctx.lineWidth = 1; ctx.strokeStyle = pal.ink(0.45); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(counter.x, counter.y); ctx.lineTo(pivot.x, pivot.y); ctx.lineTo(shellStart.x, shellStart.y);
    ctx.lineWidth = 3.4; ctx.strokeStyle = tube; ctx.stroke();
    ctx.lineWidth = 1; ctx.strokeStyle = day ? pal.white(0.7) : pal.white(0.45); ctx.stroke();
    // contrappeso e testina
    ctx.beginPath(); ctx.arc(counter.x, counter.y, radius * 0.035, 0, TAU);
    ctx.fillStyle = tube; ctx.fill();
    ctx.beginPath();
    ctx.moveTo(shellStart.x, shellStart.y); ctx.lineTo(tip.x, tip.y - bounce);
    ctx.lineWidth = 6.5; ctx.strokeStyle = tube; ctx.stroke();
    ctx.lineWidth = 1; ctx.strokeStyle = day ? pal.white(0.6) : pal.white(0.4); ctx.stroke();
    ctx.beginPath(); ctx.arc(pivot.x, pivot.y, radius * 0.022, 0, TAU);
    ctx.fillStyle = pal.spark(0.8); ctx.fill();
    // scintilla della puntina
    ctx.globalCompositeOperation = pal.light;
    const sg = ctx.createRadialGradient(tip.x, tip.y, 0, tip.x, tip.y, 16);
    sg.addColorStop(0, pal.spark(0.35 + g.kick * 0.6));
    sg.addColorStop(1, pal.hi(0));
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.arc(tip.x, tip.y, 16, 0, TAU); ctx.fill();
  },
  drawCore(env) {
    const { ctx, center, hubSize, pal, day, time, state } = env;
    const { label, g } = state;
    const spin = time * RPM * TAU;
    ctx.save();
    ctx.translate(center.x, center.y);
    // etichetta: viola profondo di notte, perla di giorno (la scritta deve contrastare)
    const lg = ctx.createRadialGradient(-label * 0.3, -label * 0.35, 0, 0, 0, label);
    if (day) { lg.addColorStop(0, 'rgba(255,255,255,0.97)'); lg.addColorStop(1, pal.hi(0.28)); }
    else { lg.addColorStop(0, pal.accent(0.95)); lg.addColorStop(1, pal.deep(0.95)); }
    ctx.fillStyle = lg;
    ctx.beginPath(); ctx.arc(0, 0, label, 0, TAU); ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = day ? pal.ink(0.35) : pal.hi(0.45);
    ctx.stroke();
    // anello stampato e testo circolare che girano col disco
    ctx.rotate(spin);
    ctx.beginPath(); ctx.arc(0, 0, label * 0.92, 0, TAU);
    ctx.lineWidth = 0.5; ctx.strokeStyle = day ? pal.ink(0.3) : pal.white(0.3); ctx.stroke();
    const fs = label * 0.105;
    if (fs >= 3.2) {
      ctx.font = `600 ${fs}px "JetBrains Mono", monospace`;
      ctx.fillStyle = day ? pal.ink(0.7) : pal.white(0.62);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const chars = [...LABEL_TEXT];
      const step = TAU / chars.length;
      chars.forEach((ch, k) => {
        ctx.save();
        ctx.rotate(k * step);
        ctx.translate(0, -label * 0.8);
        ctx.fillText(ch, 0, 0);
        ctx.restore();
      });
    }
    // tacca che rende evidente la rotazione
    ctx.beginPath(); ctx.arc(0, 0, label * 0.62, -0.25, 0.25);
    ctx.lineWidth = 1.2; ctx.strokeStyle = day ? pal.ink(0.4) : pal.white(0.35); ctx.stroke();
    ctx.restore();
    // perno = nucleo perla
    sphere(ctx, center, hubSize * 1.05 * (1 + g.kick * 0.08), -1, day, g.kick * 0.6);
    coreLabel(env);
  },
});
