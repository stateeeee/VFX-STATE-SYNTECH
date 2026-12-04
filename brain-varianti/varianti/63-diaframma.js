/*
 * 63 · Diaframma
 * Il nucleo sta dentro il diaframma di un obiettivo: nove lamelle curve che si
 * chiudono di scatto sulla cassa trap e si riaprono morbide. Attorno, la ghiera
 * della messa a fuoco con le tacche: gli hub viaggiano sulla ghiera, che fa
 * dei "pull focus" ogni due battute; passando sotto l'indice si accendono.
 */
import { defineVariant, TAU, COUNT, clamp, fract, ease, groove, coreBeat } from '../kit.js';

const BLADES = 9;
const FSTOPS = ['1.4', '2', '2.8', '4', '5.6', '8', '11', '16'];
const DISTANCES = ['∞', '10', '5', '3', '2', '1.5', '1.2', '1', '.8', '.6'];
// Posizioni della ghiera nei pull focus (radianti), una ogni due battute.
const PULLS = [0, 0.42, 0.18, 0.66, 0.3, -0.12, 0.5, 0.08];

/** Rotazione della ghiera: tiene la posizione, poi la cambia con un'easing da fuochista. */
function focusTurn(time) {
  const bar = (60 / 140) * 4;
  const span = bar * 2;
  const k = Math.floor(time / span);
  const local = (time - k * span) / span;
  const from = PULLS[((k % PULLS.length) + PULLS.length) % PULLS.length];
  const to = PULLS[(((k + 1) % PULLS.length) + PULLS.length) % PULLS.length];
  const move = ease.inOut(clamp((local - 0.62) / 0.38, 0, 1));
  return from + (to - from) * move + time * 0.018;
}

/** Punto d'uscita dal cerchio di raggio ro partendo da p nella direzione d (p dentro il cerchio). */
function exitCircle(c, p, d, ro) {
  const ox = p.x - c.x, oy = p.y - c.y;
  const b = ox * d.x + oy * d.y;
  const q = ox * ox + oy * oy - ro * ro;
  const s = -b + Math.sqrt(Math.max(0, b * b - q));
  return { x: p.x + d.x * s, y: p.y + d.y * s };
}

export default defineVariant({
  id: 'diaframma',
  name: 'Diaframma',
  description: "Il nucleo dentro il diaframma di un obiettivo: nove lamelle che si chiudono sulla cassa e si riaprono morbide, con gli effetti che girano sulla ghiera del fuoco.",
  tags: ['cinema', 'obiettivo', 'beat'],
  layout(env) {
    const { center, radius, time } = env;
    const turn = focusTurn(time);
    const ring = radius * 0.94;
    return Array.from({ length: COUNT }, (_, i) => {
      const a = -Math.PI / 2 + (i + 0.5) * TAU / COUNT + turn;
      // vicinanza all'indice (in alto, -90°): l'hub si accende quando ci passa sotto
      const off = Math.atan2(Math.sin(a + Math.PI / 2), Math.cos(a + Math.PI / 2));
      const mark = Math.exp(-(off * off) / 0.012);
      return {
        x: center.x + Math.cos(a) * ring * 1.08,
        y: center.y + Math.sin(a) * ring,
        a, flash: mark * 0.9, scale: 1 + mark * 0.12,
      };
    });
  },
  under(env) {
    const { ctx, center: c, radius: R, time, pal, coreR, day } = env;
    const g = groove(time, 140);
    const turn = focusTurn(time);
    const ring = R * 0.94;

    /* ── ghiera del fuoco: ellisse leggermente allargata come la traiettoria degli hub ── */
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(1.08, 1);
    ctx.beginPath();
    ctx.arc(0, 0, ring, 0, TAU);
    ctx.strokeStyle = pal.ink(day ? 0.34 : 0.3);
    ctx.lineWidth = 0.8 / 1.08;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, ring * 1.045, 0, TAU);
    ctx.strokeStyle = pal.ink(0.12);
    ctx.lineWidth = 0.6;
    ctx.stroke();
    // tacche di messa a fuoco (girano con la ghiera), una lunga ogni cinque
    ctx.beginPath();
    for (let k = 0; k < 120; k++) {
      const a = (k / 120) * TAU + turn;
      const long = k % 5 === 0;
      const r0 = ring * (long ? 0.905 : 0.93), r1 = ring * 0.965;
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
    }
    ctx.strokeStyle = pal.ink(day ? 0.3 : 0.26);
    ctx.lineWidth = 0.6;
    ctx.stroke();
    ctx.restore();

    // scala delle distanze (metri) incisa sulla ghiera, nell'arco in basso a sinistra
    const tiny = clamp(R * 0.034, 6.5, 8.5);
    ctx.font = `500 ${tiny}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    DISTANCES.forEach((txt, k) => {
      const a = Math.PI * 0.58 + k * 0.105 + turn;
      const r = ring * 0.85;
      ctx.save();
      ctx.translate(c.x + Math.cos(a) * r * 1.08, c.y + Math.sin(a) * r);
      ctx.rotate(a - Math.PI / 2);
      ctx.fillStyle = pal.ink(day ? 0.5 : 0.42);
      ctx.fillText(txt, 0, 0);
      ctx.restore();
    });
    // indice fisso (triangolino in alto) + lineetta di riferimento
    const ix = c.x, iy = c.y - ring * 1.075;
    ctx.beginPath();
    ctx.moveTo(ix, iy + 5);
    ctx.lineTo(ix - 3.6, iy - 1.5);
    ctx.lineTo(ix + 3.6, iy - 1.5);
    ctx.closePath();
    ctx.fillStyle = pal.ink(0.85);
    ctx.fill();

    /* ── diaframma ── */
    const ro = R * 0.47; // bordo interno del barilotto
    const beat = coreBeat(time);
    const openA = R * 0.33, minA = Math.max(coreR * 1.22, R * 0.2);
    const breath = 0.5 + 0.5 * Math.sin(time * TAU / ((60 / 140) * 16));
    const closeBy = clamp(g.kick * 0.85 + g.snare * 0.35, 0, 1);
    const a = Math.max(minA, openA - (openA - minA) * (closeBy * 0.85 + breath * 0.25));
    const closed = (openA - a) / (openA - minA);
    const rot = time * 0.06 + closed * 0.55;
    const v = Array.from({ length: BLADES }, (_, i) => {
      const t = rot + (i * TAU) / BLADES;
      return { x: c.x + Math.cos(t) * a, y: c.y + Math.sin(t) * a };
    });
    // estensioni curve dei lati dell'apertura fino al barilotto = bordi delle lamelle
    const edges = v.map((p, i) => {
      const q = v[(i + 1) % BLADES];
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      const d = { x: (q.x - p.x) / len, y: (q.y - p.y) / len };
      const end = exitCircle(c, q, d, ro);
      const mx = (q.x + end.x) / 2, my = (q.y + end.y) / 2;
      const bow = Math.hypot(end.x - q.x, end.y - q.y) * 0.16;
      // il bordo si incurva verso l'esterno: la "girandola" tipica delle lamelle
      const ctrl = { x: mx + d.y * bow, y: my - d.x * bow };
      return { from: q, to: end, ctrl, ang: Math.atan2(end.y - c.y, end.x - c.x) };
    });
    const lightDir = -0.9 + Math.sin(time * 0.3) * 0.25;
    // barilotto scuro dietro le lamelle
    ctx.beginPath();
    ctx.arc(c.x, c.y, ro * 1.09, 0, TAU);
    ctx.fillStyle = day ? 'rgba(52,22,92,0.10)' : 'rgba(10,6,18,0.82)';
    ctx.fill();
    for (let i = 0; i < BLADES; i++) {
      const e0 = edges[i], e1 = edges[(i + 1) % BLADES];
      ctx.beginPath();
      ctx.moveTo(e0.from.x, e0.from.y);
      ctx.quadraticCurveTo(e0.ctrl.x, e0.ctrl.y, e0.to.x, e0.to.y);
      ctx.arc(c.x, c.y, ro, e0.ang, e1.ang, false);
      ctx.quadraticCurveTo(e1.ctrl.x, e1.ctrl.y, e1.from.x, e1.from.y);
      ctx.closePath();
      // ogni lamella prende luce secondo il suo orientamento: metallo che gira
      const mid = Math.atan2(e0.to.y + e1.to.y - 2 * c.y, e0.to.x + e1.to.x - 2 * c.x);
      const sheen = 0.5 + 0.5 * Math.cos(mid - lightDir);
      const gx0 = c.x + Math.cos(mid) * a, gy0 = c.y + Math.sin(mid) * a;
      const gx1 = c.x + Math.cos(mid) * ro, gy1 = c.y + Math.sin(mid) * ro;
      const lg = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
      if (day) {
        lg.addColorStop(0, `rgba(${pal.rgb.deep},${0.6 + sheen * 0.25})`);
        lg.addColorStop(1, `rgba(${pal.rgb.deep},${0.32 + sheen * 0.16})`);
      } else {
        lg.addColorStop(0, `rgba(${pal.rgb.deep},${0.30 + sheen * 0.32})`);
        lg.addColorStop(0.55, `rgba(${pal.rgb.deep},${0.16 + sheen * 0.2})`);
        lg.addColorStop(1, `rgba(${pal.rgb.ink},${0.06 + sheen * 0.1})`);
      }
      ctx.fillStyle = lg;
      ctx.fill();
    }
    // bordi delle lamelle: filo di luce, più acceso sul rullante
    ctx.lineCap = 'round';
    edges.forEach((e, i) => {
      const sheen = 0.5 + 0.5 * Math.cos(e.ang - lightDir);
      ctx.beginPath();
      ctx.moveTo(e.from.x, e.from.y);
      ctx.quadraticCurveTo(e.ctrl.x, e.ctrl.y, e.to.x, e.to.y);
      ctx.strokeStyle = pal.hi((day ? 0.5 : 0.28) + sheen * 0.3 + g.snare * 0.25 * ((i % 3) === 0));
      ctx.lineWidth = 0.75;
      ctx.stroke();
    });
    // bordo dell'apertura
    ctx.beginPath();
    v.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.strokeStyle = pal.spark(day ? 0.7 : 0.55 + closed * 0.35);
    ctx.lineWidth = 0.9;
    ctx.stroke();
    // anello del barilotto con una zigrinatura fine (ghiera dei diaframmi)
    ctx.beginPath();
    ctx.arc(c.x, c.y, ro, 0, TAU);
    ctx.strokeStyle = pal.ink(day ? 0.55 : 0.5);
    ctx.lineWidth = 1.1;
    ctx.stroke();
    const knurlR0 = ro * 1.1, knurlR1 = ro * 1.2;
    const fRot = -closed * 0.5;
    ctx.beginPath();
    for (let k = 0; k < 96; k++) {
      const t = (k / 96) * TAU + fRot;
      ctx.moveTo(c.x + Math.cos(t) * knurlR0, c.y + Math.sin(t) * knurlR0);
      ctx.lineTo(c.x + Math.cos(t) * knurlR1, c.y + Math.sin(t) * knurlR1);
    }
    ctx.strokeStyle = pal.ink(day ? 0.24 : 0.2);
    ctx.lineWidth = 0.7;
    ctx.stroke();
    // scala dei diaframmi (f/) sopra la zigrinatura, ruota col diaframma
    ctx.font = `500 ${tiny}px "JetBrains Mono", monospace`;
    FSTOPS.forEach((txt, k) => {
      const t = -Math.PI * 0.78 + k * 0.2 + fRot;
      const r = ro * 1.32;
      const lit = Math.exp(-((k / (FSTOPS.length - 1) - closed) ** 2) / 0.012);
      ctx.save();
      ctx.translate(c.x + Math.cos(t) * r, c.y + Math.sin(t) * r);
      ctx.rotate(t + Math.PI / 2);
      ctx.fillStyle = lit > 0.3 ? pal.spark(0.55 + lit * 0.4) : pal.ink(day ? 0.42 : 0.34);
      ctx.fillText(txt, 0, 0);
      ctx.restore();
    });
    // luce che passa dall'apertura (calda sul nucleo, più forte quando è aperto)
    ctx.globalCompositeOperation = pal.light;
    const open = 1 - closed;
    const rg = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, a * 1.05);
    rg.addColorStop(0, `rgba(${pal.rgb.hi},${(day ? 0.07 : 0.2) * (0.5 + open * 0.5) + beat.light * (day ? 0.03 : 0.08)})`);
    rg.addColorStop(1, `rgba(${pal.rgb.hi},0)`);
    ctx.fillStyle = rg;
    ctx.beginPath();
    v.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    // incisione dell'obiettivo sull'arco in basso (si legge dritta, da sinistra a destra)
    const engr = 'SYNTECH CINE  50mm  T1.4  ∖77';
    ctx.font = `500 ${tiny}px "JetBrains Mono", monospace`;
    const er = ro * 1.33, step = (tiny * 0.66) / er;
    const start = Math.PI / 2 + (engr.length - 1) * step / 2 + fRot * 0.3;
    ctx.fillStyle = pal.ink(day ? 0.5 : 0.4);
    for (let k = 0; k < engr.length; k++) {
      const t = start - k * step;
      ctx.save();
      ctx.translate(c.x + Math.cos(t) * er, c.y + Math.sin(t) * er);
      ctx.rotate(t - Math.PI / 2);
      ctx.fillText(engr[k], 0, 0);
      ctx.restore();
    }
    ctx.globalCompositeOperation = pal.light;
    // riflesso sul vetro: un arco sottile che scivola
    const glint = fract(time / ((60 / 140) * 8));
    ctx.beginPath();
    ctx.arc(c.x, c.y, ro * 1.02, -2.4 + glint * 0.8, -2.0 + glint * 0.8);
    ctx.strokeStyle = pal.spark(0.35 * Math.sin(glint * Math.PI));
    ctx.lineWidth = 1.6;
    ctx.stroke();
  },
});
