/*
 * BRAIN-VARIANTI · kit condiviso
 * ---------------------------------------------------------------------------
 * Ogni variante del brain graph è un file in ./varianti/ che chiama
 * defineVariant({...}). Il kit fa tutto il lavoro comune, identico al
 * renderer approvato (src/components/brainGraph.js, resa B):
 *   - canvas a piena risoluzione (devicePixelRatio), sfondo TRASPARENTE
 *   - ciclo requestAnimationFrame, prefers-reduced-motion (fotogramma fermo)
 *   - puntatore (env.pointer) per le varianti che reagiscono al mouse
 *   - catena di effetti (frecce hub→hub) e filo del trascinamento
 *   - hub (sfere viola del materiale B), alone + anello dell'effetto attivo
 *   - nucleo bianco con battito + scritta "VFX / Syntech"
 *   - etichette solo testo (JetBrains Mono 600 con alone), senza sovrapposizioni,
 *     che evitano il wordmark (getObstacles) e scorrono morbide
 *   - hitTest(x, y) → ModuleId (clic apre l'effetto, trascinamento collega)
 *
 * Il valore restituito da variant.mount(canvas, options) ha la STESSA forma di
 * mountBrain(canvas, 'orbite', options): { draw(t, dt), hitTest(x, y), destroy() }.
 * Quindi adottare una variante nell'app = cambiare UNA riga in VfxCanvas.tsx.
 */
import { coreBeat, drawGraphSphere, GRAPH_MATERIAL } from '../src/components/brainGraphAppearance';

export const TAU = Math.PI * 2;
export const LABELS = [
  'ANALOG', 'ANAMORPHIC', 'BLOB REVEAL', 'BLOB TRACKER', 'BOKEH',
  'INVISIBLE', 'PAINTING', 'POINTCLOUD', 'QUADTREE', 'TIME MACHINE',
];
export const IDS = [
  'analog', 'anamorphic_lab', 'blob_reveal', 'blob_tracker', 'bokeh',
  'invisible', 'painting', 'pointcloud', 'quadtree', 'time_machine',
];
export const COUNT = LABELS.length;

/* ───────────────────────── matematica ───────────────────────── */
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const fract = (v) => v - Math.floor(v);
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (v) => { const t = clamp(v, 0, 1); return t * t * (3 - 2 * t); };
export const ease = {
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  out: (t) => 1 - (1 - clamp(t, 0, 1)) ** 3,
  in: (t) => clamp(t, 0, 1) ** 3,
  elastic: (t) => (t <= 0 ? 0 : t >= 1 ? 1 : 2 ** (-10 * t) * Math.sin((t * 10 - 0.75) * (TAU / 3)) + 1),
  back: (t) => { const c = 1.70158; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; },
};
/** Numero pseudo-casuale stabile in [0,1) per un intero. */
export const seed = (i) => fract(Math.sin(i * 127.1 + 311.7) * 43758.5453);
/** Generatore deterministico (mulberry32). */
export function rng(s = 1) {
  let a = s >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Value noise 2D liscio in [-1,1]. */
export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const h = (i, j) => fract(Math.sin(i * 127.1 + j * 311.7) * 43758.5453) * 2 - 1;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return mix(mix(h(xi, yi), h(xi + 1, yi), u), mix(h(xi, yi + 1), h(xi + 1, yi + 1), u), v);
}
/** fBm (rumore frattale) in circa [-1,1]. */
export function fbm(x, y, octaves = 4) {
  let sum = 0, amp = 0.5, f = 1, norm = 0;
  for (let o = 0; o < octaves; o++) { sum += amp * noise2(x * f, y * f); norm += amp; amp *= 0.5; f *= 2; }
  return sum / norm;
}
/** Vettore di un campo di flusso "curl" a partire dal rumore (per particelle fluide). */
export function curl(x, y, t = 0) {
  const e = 0.01;
  const n1 = noise2(x, y + e + t), n2 = noise2(x, y - e + t);
  const n3 = noise2(x + e, y + t), n4 = noise2(x - e, y + t);
  return { x: (n1 - n2) / (2 * e), y: -(n3 - n4) / (2 * e) };
}
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const lerpPt = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/* ─────────────────────────── 3D ─────────────────────────── */
/** Ruota [x,y,z] attorno a X, poi Y, poi Z. */
export function rotate([x, y, z], ax = 0, ay = 0, az = 0) {
  let c = Math.cos(ax), s = Math.sin(ax);
  [y, z] = [y * c - z * s, y * s + z * c];
  c = Math.cos(ay); s = Math.sin(ay);
  [x, z] = [x * c + z * s, -x * s + z * c];
  c = Math.cos(az); s = Math.sin(az);
  [x, y] = [x * c - y * s, x * s + y * c];
  return [x, y, z];
}
/**
 * Prospettiva: p = [x,y,z] in unità di raggio (z verso lo spettatore positivo).
 * Restituisce { x, y, depth (= z, -1 dietro … +1 davanti), s (scala) }.
 */
export function project([x, y, z], center, radius, fov = 3.2) {
  const s = fov / (fov - z);
  return { x: center.x + x * radius * s, y: center.y + y * radius * s, depth: z, s };
}
/** Punti distribuiti uniformemente su una sfera (spirale di Fibonacci). */
export function fibonacciSphere(n) {
  return Array.from({ length: n }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / n;
    const r = Math.sqrt(1 - y * y);
    const a = i * 2.399963229728653;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  });
}

/* ───────────────────────── disegno ───────────────────────── */
export function dot(ctx, x, y, r, fill) {
  if (!(r > 0)) return;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}
export function line(ctx, a, b, stroke, width = 0.65) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.stroke();
}
/** Alone morbido radiale (additivo se ctx.globalCompositeOperation = 'lighter'). */
export function glow(ctx, x, y, r, rgb, alpha) {
  if (!(r > 0) || !(alpha > 0)) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(${rgb},${alpha})`);
  g.addColorStop(0.4, `rgba(${rgb},${alpha * 0.35})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}
/** Punto di controllo di una curva quadratica a→b piegata di "bend" (frazione della lunghezza). */
export function bendControl(a, b, bend) {
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const dx = b.x - a.x, dy = b.y - a.y;
  return { x: mx - dy * bend, y: my + dx * bend };
}
export function quadPoint(a, c, b, t) {
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * c.x + t * t * b.x, y: u * u * a.y + 2 * u * t * c.y + t * t * b.y };
}
export function curve(ctx, a, c, b, stroke, width = 0.65) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.stroke();
}

/**
 * Tavolozza (SOLO famiglia viola del marchio + bianco perla; accento #8b5cf6).
 *   ink(a)   : viola delle linee (come B: notte 180,136,248 · giorno 97,48,156)
 *   hi(a)    : viola chiaro / lilla per luci e punte
 *   deep(a)  : viola profondo per masse e ombre
 *   spark(a) : "luce pura": quasi bianco di notte, viola acceso di giorno (il bianco sparisce sul crema)
 *   white(a) : bianco vero (usalo solo sopra masse scure)
 *   accent(a): #8b5cf6
 *   rgb.*    : le stesse terne "r,g,b" per glow() e gradienti
 *   label / halo / coreText : colori del testo
 *   bg       : terna dello sfondo del tema
 */
export function palette(day) {
  const rgb = day
    ? { ink: '97,48,156', hi: '139,92,246', deep: '76,29,149', white: '255,255,255', spark: '124,58,237', accent: '139,92,246' }
    : { ink: '180,136,248', hi: '221,200,255', deep: '91,33,182', white: '255,255,255', spark: '246,240,255', accent: '139,92,246' };
  const f = (key) => (a) => `rgba(${rgb[key]},${a})`;
  return {
    day, rgb,
    ink: f('ink'), hi: f('hi'), deep: f('deep'), white: f('white'), spark: f('spark'), accent: f('accent'),
    label: day ? '#482961' : '#dfd3eb',
    halo: day ? 'rgba(251,250,247,.91)' : 'rgba(15,10,21,.90)',
    coreText: day ? '#49276b' : '#f5edff',
    bg: day ? '251,250,247' : '5,5,5',
    /** Modalità di fusione per le luci: 'lighter' di notte, normale di giorno (sul crema 'lighter' sbianca). */
    light: day ? 'source-over' : 'lighter',
  };
}
/** Sfera illuminata del materiale B. shade: 0..9 = viola dell'hub, -1 = perla del nucleo. light: 0..1 lampo. */
export function sphere(ctx, p, r, shade, day, light = 0) {
  if (!(r > 0)) return;
  drawGraphSphere(ctx, p, r, shade, GRAPH_MATERIAL, day, light);
}

/* ─────────────────────────── ritmo ─────────────────────────── */
/** Il battito del nucleo della resa B (ciclo 3,8 s): { scale, light }. */
export { coreBeat };
/**
 * Groove trap sintetico (l'hero non riceve audio: è un "finto" brano a bpm fissi).
 * 16 step per battuta: cassa su 1, "e" del 2 e "e" del 3; rullante half-time sul 3;
 * hi-hat a 1/8 con rullata a 1/32 nell'ultimo quarto di ogni quarta battuta; 808 che sostiene.
 * Ogni inviluppo è 0..1 (1 = colpo appena avvenuto).
 */
export function groove(time, bpm = 140) {
  const stepLen = 60 / bpm / 4; // 1/16
  const pos = Math.max(0, time) / stepLen;
  const step = Math.floor(pos);
  const inStep = pos - step;
  const s16 = step % 16;
  const bar = Math.floor(step / 16);
  const kicks = [0, 7, 10];
  const env = (hits, decay) => {
    let back = 0;
    for (; back < 16; back++) if (hits.includes((s16 - back + 16) % 16)) break;
    if (back >= 16 || back > step) return 0;
    return Math.exp(-((back + inStep) * stepLen) / decay);
  };
  const roll = bar % 4 === 3 && s16 >= 12;
  const hatLen = roll ? stepLen / 2 : stepLen * 2;
  const hat = Math.exp(-(fract(Math.max(0, time) / hatLen) * hatLen) / 0.035);
  return {
    kick: env(kicks, 0.11), snare: env([8], 0.16), hat, bass: env(kicks, 0.42),
    step, s16, bar, beat: Math.floor(step / 4), stepLen, roll,
  };
}

/* ─────────────────────────── etichette ─────────────────────────── */
function drawLabels(ctx, env, previous, blend) {
  const { center, radius, coreR, w: width, h: height, hubs, pal } = env;
  const obstacles = env.obstacles;
  const fontSize = clamp(radius * 0.074, 8.5, 11.5);
  ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const taken = [];
  const boxes = [];
  hubs.forEach((hub) => {
    const halfWidth = ctx.measureText(hub.label).width / 2 + 3;
    const halfHeight = fontSize * 0.64 + 1.5;
    const direction = hub.labelAngle ?? Math.atan2(hub.y - center.y, hub.x - center.x);
    const offsets = [0, 0.34, -0.34, 0.65, -0.65, 1.04, -1.04, 1.57, -1.57, Math.PI];
    const fits = (x, y) => {
      if (x - halfWidth < 0 || x + halfWidth > width || y - halfHeight < 0 || y + halfHeight > height) return false;
      if (obstacles.some(({ x: l, y: t, w, h }) => x + halfWidth > l && x - halfWidth < l + w && y + halfHeight > t && y - halfHeight < t + h)) return false;
      const nx = Math.max(0, Math.abs(x - center.x) - halfWidth);
      const ny = Math.max(0, Math.abs(y - center.y) - halfHeight);
      if (Math.hypot(nx, ny) < coreR + 5) return false;
      if (taken.some((b) => b && Math.abs(x - b.x) < halfWidth + b.halfWidth && Math.abs(y - b.y) < halfHeight + b.halfHeight)) return false;
      return !hubs.some((n) => n !== hub && Math.abs(x - n.x) < halfWidth + 6 && Math.abs(y - n.y) < halfHeight + 6);
    };
    const prior = previous[hub.index];
    let position = prior && fits(hub.x + prior.dx, hub.y + prior.dy)
      ? { x: hub.x + prior.dx, y: hub.y + prior.dy } : undefined;
    for (const d of [12, 22, 34, 49, 65, 84]) {
      if (position) break;
      for (const o of offsets) {
        const dx = Math.cos(direction + o), dy = Math.sin(direction + o);
        const x = clamp(hub.x + dx * (d + halfWidth * Math.abs(dx)), halfWidth + 3, width - halfWidth - 3);
        const y = clamp(hub.y + dy * (d + halfHeight * Math.abs(dy)), halfHeight + 3, height - halfHeight - 3);
        if (fits(x, y)) { position = { x, y }; break; }
      }
    }
    if (!position) {
      let best = Infinity;
      for (let y = halfHeight + 3; y <= height - halfHeight - 3; y += 12) {
        for (let x = halfWidth + 3; x <= width - halfWidth - 3; x += 12) {
          const d = Math.hypot(x - hub.x, y - hub.y);
          if (d < best && fits(x, y)) { position = { x, y }; best = d; }
        }
      }
    }
    taken.push(position ? { ...position, halfWidth, halfHeight } : null);
    if (!position) { previous[hub.index] = null; boxes.push(null); return; }
    const dx = position.x - hub.x, dy = position.y - hub.y;
    const shownX = prior ? prior.shownX + (dx - prior.shownX) * blend : dx;
    const shownY = prior ? prior.shownY + (dy - prior.shownY) * blend : dy;
    previous[hub.index] = { dx, dy, shownX, shownY };
    const x = hub.x + shownX, y = hub.y + shownY;
    boxes.push({ x, y, halfWidth, halfHeight });
    const alpha = hub.labelAlpha ?? 1;
    if (alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    const anchor = { x: clamp(hub.x, x - halfWidth, x + halfWidth), y: clamp(hub.y, y - halfHeight, y + halfHeight) };
    const gap = Math.hypot(anchor.x - hub.x, anchor.y - hub.y);
    const shade = 0.32 * clamp((gap - 12) / 16, 0, 1);
    if (shade > 0) line(ctx, hub, anchor, pal.ink(shade), 0.6);
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = pal.halo;
    ctx.fillStyle = pal.label;
    ctx.strokeText(hub.label, x, y);
    ctx.fillText(hub.label, x, y);
    ctx.restore();
  });
  return boxes;
}

/* ─────────────────────────── catena ─────────────────────────── */
function drawWiring(ctx, env) {
  const { hubs, wiring, time, pal, hubSize } = env;
  const byId = new Map(hubs.map((h) => [h.id, h]));
  const { chain = [], drag } = wiring;
  ctx.save();
  for (let i = 1; i < chain.length; i++) {
    const from = byId.get(chain[i - 1]);
    const to = byId.get(chain[i]);
    if (!from || !to || from === to) continue;
    const dx = to.x - from.x, dy = to.y - from.y;
    const heading = Math.atan2(dy, dx);
    ctx.shadowColor = pal.ink(0.58);
    ctx.shadowBlur = 5;
    line(ctx, from, to, pal.ink(0.86), 1.55);
    ctx.shadowBlur = 0;
    const arrow = { x: from.x + dx * 0.63, y: from.y + dy * 0.63 };
    for (const side of [-1, 1]) {
      const a = heading + side * 0.64;
      line(ctx, { x: arrow.x - Math.cos(a) * 6, y: arrow.y - Math.sin(a) * 6 }, arrow, pal.ink(0.92), 1.25);
    }
    const p = fract(time * 0.77 + i * 0.34);
    dot(ctx, from.x + dx * p, from.y + dy * p, 1.8, pal.ink(Math.sin(p * Math.PI)));
  }
  const source = drag && byId.get(drag.from);
  if (source) {
    const cand = byId.get(drag.to);
    const snap = cand && cand !== source ? cand : null;
    if (snap || (Number.isFinite(drag.x) && Number.isFinite(drag.y))) {
      ctx.setLineDash([6, 5]);
      line(ctx, source, snap ?? drag, pal.ink(0.91), 1.3);
      ctx.setLineDash([]);
    }
    if (snap) {
      ctx.beginPath();
      ctx.arc(snap.x, snap.y, hubSize + 6, 0, TAU);
      ctx.strokeStyle = pal.ink(0.87);
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  }
  ctx.restore();
}

/* ─────────────────────── hub e nucleo di default ─────────────────────── */
export function defaultHub(env, hub) {
  const flash = hub.flash ?? 0;
  sphere(env.ctx, hub, env.hubSize * (hub.scale ?? 1) * (1 + flash * 0.06), hub.index, env.day, flash);
}
/** La scritta "VFX / Syntech" sotto un punto (di default il centro). */
export function coreLabel(env, x = env.center.x, y = env.center.y) {
  const { ctx, coreR, pal } = env;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = pal.coreText;
  ctx.font = `600 ${coreR * 0.28}px "Space Grotesk", sans-serif`;
  ctx.fillText('VFX', x, y + coreR * 0.34);
  ctx.font = `600 ${coreR * 0.27}px "Space Grotesk", sans-serif`;
  ctx.fillText('Syntech', x, y + coreR * 0.65);
}
export function defaultCore(env) {
  const beat = coreBeat(env.time);
  sphere(env.ctx, env.center, env.hubSize * 1.25 * beat.scale, -1, env.day, beat.light);
  coreLabel(env);
}

/* ─────────────────────────── molla al puntatore ─────────────────────────── */
function spring(point, offset, pointer, reach, strength, steps) {
  const dx = point.x - pointer.x, dy = point.y - pointer.y;
  const d = Math.max(1, Math.hypot(dx, dy));
  const repel = pointer.active ? Math.max(0, 1 - d / reach) * reach * strength : 0;
  const n = Math.ceil(steps);
  const dt = steps / n;
  const friction = Math.pow(0.79, dt);
  for (let i = 0; i < n; i++) {
    offset.vx = (offset.vx + ((dx / d) * repel - offset.x) * 0.12 * dt) * friction;
    offset.vy = (offset.vy + ((dy / d) * repel - offset.y) * 0.12 * dt) * friction;
    offset.x += offset.vx * dt;
    offset.y += offset.vy * dt;
  }
  return { x: point.x + offset.x, y: point.y + offset.y };
}

/* ─────────────────────────── defineVariant ─────────────────────────── */
/**
 * spec = {
 *   id, name, description, tags?: string[],
 *   centerX?: 0.655, centerY?: 0.5,  // frazioni del canvas (B = .655 / .5)
 *   radiusScale?: 1,           // moltiplica il raggio di B: max(36, min(h*.40, w*.32))
 *   spring?: 0,                // 0..0.5: gli hub si scostano dal mouse (B: 0)
 *   setup?(env, oldState) → state, // all'avvio e a ogni cambio di dimensione; diventa env.state
 *   layout(env) → [{x,y,depth?,scale?,alpha?,flash?,labelAlpha?,labelAngle?, ...extra}] ×10 (OBBLIGATORIO)
 *   under?(env)                // sotto hub e nucleo (sfondo, linee, particelle)
 *   over?(env)                 // sopra hub e nucleo, sotto le etichette
 *   post?(env)                 // dopo le etichette (usalo con parsimonia: le etichette devono restare leggibili)
 *   drawHub?(env, hub)         // sostituisce la sfera di default; null = non disegnare
 *   drawCore?(env)             // sostituisce il nucleo di default; null = non disegnare
 *   labels?: true,             // false = nessuna etichetta (sconsigliato)
 * }
 * env = { ctx, w, h, dpr, center, radius, coreR, hubSize, time, dt, steps, day, pal, pointer,
 *         state, hubs, wiring:{chain, activeModule, drag}, obstacles, frame, interactive }
 * Ogni hook è chiamato dentro ctx.save()/restore(): stato del contesto libero.
 * hub (dopo layout) = { x, y, depth, scale, alpha, index, id, label, angle, ...extra }
 */
export function defineVariant(spec) {
  if (!spec.id || !spec.layout) throw new Error('defineVariant: id e layout sono obbligatori');
  const mount = (canvas, { day = false, animate = true, getWiring, getObstacles } = {}) => {
    const ctx = canvas.getContext('2d');
    const view = canvas.ownerDocument.defaultView;
    const motion = view.matchMedia('(prefers-reduced-motion: reduce)');
    const pointer = { x: -9999, y: -9999, active: false, down: false };
    const offsets = LABELS.map(() => ({ x: 0, y: 0, vx: 0, vy: 0 }));
    const labelPositions = [];
    const pal = palette(day);
    const start = view.performance.now();
    let frame = null, previous = start, destroyed = false, targets = [];
    let state = null, stateKey = '', frameNo = 0;

    function paint(time, steps, interactive, smoothLabels) {
      const { width, height } = canvas.getBoundingClientRect();
      if (width <= 0 || height <= 0) return;
      const dpr = view.devicePixelRatio || 1;
      const rw = Math.max(1, Math.round(width * dpr)), rh = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== rw) canvas.width = rw;
      if (canvas.height !== rh) canvas.height = rh;
      ctx.setTransform(rw / width, 0, 0, rh / height, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      const center = { x: width * (spec.centerX ?? 0.655), y: height * (spec.centerY ?? 0.5) };
      const radius = Math.max(36, Math.min(height * 0.40, width * 0.32)) * (spec.radiusScale ?? 1);
      const env = {
        ctx, w: width, h: height, dpr, center, radius,
        coreR: clamp(radius * 0.22, 19, 37),
        hubSize: clamp(radius * 0.047, 3.5, 8.5),
        time, steps, dt: steps / 60, day, pal, pointer, interactive,
        frame: frameNo++, obstacles: getObstacles?.() ?? [],
        wiring: getWiring?.() ?? {}, hubs: [], state: null,
      };
      const key = `${Math.round(width)}x${Math.round(height)}`;
      if (spec.setup && key !== stateKey) { state = spec.setup(env, state) ?? {}; stateKey = key; }
      env.state = state;
      const placed = spec.layout(env);
      env.hubs = placed.map((p, i) => {
        let { x, y } = p;
        if (interactive && spec.spring) ({ x, y } = spring(p, offsets[i], pointer, clamp(radius * 0.59, 47, 97), spec.spring, steps));
        return {
          depth: 0, scale: 1, alpha: 1, ...p, x, y, index: i, id: IDS[i], label: LABELS[i],
          angle: Math.atan2(y - center.y, x - center.x),
        };
      });
      ctx.save(); spec.under?.(env); ctx.restore();
      const w = env.wiring;
      if (w.chain?.length > 1 || w.drag) drawWiring(ctx, env);
      const drawHub = spec.drawHub === undefined ? defaultHub : spec.drawHub;
      const sorted = [...env.hubs].sort((a, b) => a.depth - b.depth);
      const paintHub = (hub) => {
        ctx.save();
        ctx.globalAlpha = hub.alpha;
        const selected = hub.id === w.activeModule;
        const size = env.hubSize * (hub.scale ?? 1);
        if (selected) {
          const g = ctx.createRadialGradient(hub.x, hub.y, size * 0.45, hub.x, hub.y, size + 8);
          g.addColorStop(0, pal.ink(0.63)); g.addColorStop(1, pal.ink(0));
          dot(ctx, hub.x, hub.y, size + 8, g);
        }
        drawHub?.(env, hub);
        if (selected) {
          ctx.beginPath(); ctx.arc(hub.x, hub.y, size + 2.8, 0, TAU);
          ctx.strokeStyle = pal.ink(0.91); ctx.lineWidth = 1.1; ctx.stroke();
        }
        ctx.restore();
      };
      sorted.filter((h) => h.depth <= 0).forEach(paintHub);
      ctx.save();
      if (spec.drawCore === undefined) defaultCore(env); else spec.drawCore?.(env);
      ctx.restore();
      sorted.filter((h) => h.depth > 0).forEach(paintHub);
      ctx.save(); spec.over?.(env); ctx.restore();
      const boxes = spec.labels === false ? env.hubs.map(() => null)
        : drawLabels(ctx, env, labelPositions, smoothLabels ? 1 - Math.exp(-steps * 0.2) : 1);
      ctx.save(); spec.post?.(env); ctx.restore();
      targets = env.hubs.map((hub, i) => ({
        id: hub.id, x: hub.x, y: hub.y, depth: hub.depth, label: boxes[i],
        occluded: (hub.alpha ?? 1) < 0.15 || (hub.depth < -0.2 && Math.hypot(hub.x - center.x, hub.y - center.y) < env.coreR),
      }));
    }

    function draw(t = 0, elapsed = 0) {
      if (!destroyed) paint(t, elapsed * 60, false, elapsed > 0);
    }
    function tick(now) {
      frame = null;
      if (destroyed || motion.matches) return;
      paint((now - start) / 1000, clamp((now - previous) / (1000 / 60), 0.5, 1.8), true, true);
      previous = now;
      frame = view.requestAnimationFrame(tick);
    }
    function onMotion() {
      if (frame !== null) view.cancelAnimationFrame(frame);
      frame = null;
      if (motion.matches) draw(0);
      else { previous = view.performance.now(); frame = view.requestAnimationFrame(tick); }
    }
    const onMove = (e) => {
      const b = canvas.getBoundingClientRect();
      pointer.x = e.clientX - b.left; pointer.y = e.clientY - b.top; pointer.active = true;
    };
    const onLeave = () => { pointer.active = false; pointer.down = false; };
    const onDown = () => { pointer.down = true; };
    const onUp = () => { pointer.down = false; };
    let observer;
    if (animate) {
      observer = new view.ResizeObserver(() => { if (motion.matches) draw(0); });
      observer.observe(canvas);
      motion.addEventListener('change', onMotion);
      canvas.addEventListener('pointermove', onMove);
      canvas.addEventListener('pointerleave', onLeave);
      canvas.addEventListener('pointercancel', onLeave);
      canvas.addEventListener('pointerdown', onDown);
      canvas.addEventListener('pointerup', onUp);
      onMotion();
    }
    draw();
    return {
      draw,
      hitTest(x, y) {
        if (destroyed) return null;
        const near = targets.filter((t) => !t.occluded && Math.hypot(x - t.x, y - t.y) <= 26)
          .sort((a, b) => Math.hypot(x - a.x, y - a.y) - Math.hypot(x - b.x, y - b.y) || b.depth - a.depth);
        if (near[0]) return near[0].id;
        const labelled = targets.find(({ label }) => label && Math.abs(x - label.x) <= label.halfWidth && Math.abs(y - label.y) <= label.halfHeight);
        return labelled?.id ?? null;
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        if (!animate) return;
        if (frame !== null) view.cancelAnimationFrame(frame);
        observer.disconnect();
        motion.removeEventListener('change', onMotion);
        canvas.removeEventListener('pointermove', onMove);
        canvas.removeEventListener('pointerleave', onLeave);
        canvas.removeEventListener('pointercancel', onLeave);
        canvas.removeEventListener('pointerdown', onDown);
        canvas.removeEventListener('pointerup', onUp);
      },
    };
  };
  return { id: spec.id, name: spec.name ?? spec.id, description: spec.description ?? '', tags: spec.tags ?? [], mount };
}

/* ─────────────────────── layout pronti all'uso ─────────────────────── */
/** 10 hub su un cerchio (o ellisse) che ruota: base per molte varianti. a = angolo di ciascuno. */
export function ringLayout(env, { r = 1, squash = 1, speed = 0.05, phase = -Math.PI / 2 } = {}) {
  const { center, radius, time } = env;
  return LABELS.map((_, i) => {
    const a = phase + (i * TAU) / COUNT + time * speed;
    return { x: center.x + Math.cos(a) * radius * r, y: center.y + Math.sin(a) * radius * r * squash, a };
  });
}
