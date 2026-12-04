/*
 * 73 · Catena
 * Una collana di maglie cromate (viola/bianco) gira attorno al nucleo passando
 * per i dieci hub, e dieci catenine più fini li appendono al nucleo. Le maglie
 * sono sprite pre-renderizzati con luce fissa dall'alto: ruotando, il riflesso
 * cromato scorre davvero. Sulla cassa un'onda "a frusta" corre lungo le catene,
 * sul rullante un luccichio a croce attraversa la collana.
 */
import { defineVariant, TAU, COUNT, clamp, fract, quadPoint, groove, sphere, coreBeat, coreLabel } from '../kit.js';

const ANGLES = 48; // varianti di rotazione pre-renderizzate per ogni maglia

/* Colori del cromo: stessa famiglia del marchio, dal quasi nero viola al bianco. */
function chromeStops(day) {
  return day
    ? ['255,255,255', '226,214,255', '124,58,237', '46,14,92', '139,92,246', '240,234,255']
    : ['255,255,255', '236,226,255', '139,92,246', '18,7,36', '124,80,220', '232,222,255'];
}

/* Il gradiente cromo deve restare fisso nel mondo: costruisco lo sprite in coordinate mondo. */
function linkSet(doc, L, dpr, edge, day) {
  return Array.from({ length: ANGLES }, (_, k) => {
    const a = (k / ANGLES) * Math.PI; // simmetria di 180°
    const S = Math.ceil(L * 1.5 * dpr) + 2;
    const c = doc.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, S / 2, S / 2);
    const stops = chromeStops(day);
    const lg = g.createLinearGradient(-L * 0.35, -L * 0.62, L * 0.3, L * 0.62);
    [0, 0.32, 0.46, 0.52, 0.76, 1].forEach((o, j) => lg.addColorStop(o, `rgb(${stops[j]})`));
    const ca = Math.cos(a), sa = Math.sin(a);
    g.beginPath();
    const P = (x, y) => [x * ca - y * sa, x * sa + y * ca];
    if (edge) {
      // capsula: due semicerchi uniti
      const hw = L * 0.6, hh = L * 0.13;
      for (let s = 0; s <= 12; s++) {
        const t = -Math.PI / 2 + (s / 12) * Math.PI;
        const [px, py] = P(hw - hh + Math.cos(t) * hh, Math.sin(t) * hh);
        if (s === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      for (let s = 0; s <= 12; s++) {
        const t = Math.PI / 2 + (s / 12) * Math.PI;
        const [px, py] = P(-hw + hh + Math.cos(t) * hh, Math.sin(t) * hh);
        g.lineTo(px, py);
      }
      g.closePath();
    } else {
      for (const [rx, ry] of [[L * 0.55, L * 0.34], [L * 0.3, L * 0.12]]) {
        for (let s = 0; s <= 28; s++) {
          const t = (s / 28) * TAU;
          const [px, py] = P(Math.cos(t) * rx, Math.sin(t) * ry);
          if (s === 0) g.moveTo(px, py); else g.lineTo(px, py);
        }
        g.closePath();
      }
    }
    g.fillStyle = lg;
    g.fill('evenodd');
    g.lineWidth = 0.55;
    g.lineJoin = 'round';
    g.strokeStyle = day ? 'rgba(46,16,92,.6)' : 'rgba(10,4,22,.75)';
    g.stroke();
    // filo speculare: sempre sul lato in alto (luce dall'alto)
    g.beginPath();
    if (edge) {
      const [x0, y0] = P(-L * 0.42, 0), [x1, y1] = P(L * 0.42, 0);
      g.moveTo(x0, y0 - L * 0.05); g.lineTo(x1, y1 - L * 0.05);
    } else {
      for (let s = 0; s <= 14; s++) {
        // tratto di ellisse con la normale rivolta verso l'alto nel mondo
        const t = Math.PI * 1.05 + (s / 14) * Math.PI * 0.9;
        const [px, py] = P(Math.cos(t) * L * 0.44, Math.sin(t) * L * 0.235);
        const flip = py > 0 ? -2 * py : 0; // se il tratto finisce in basso lo ribalto in alto
        if (s === 0) g.moveTo(px, py + flip); else g.lineTo(px, py + flip);
      }
    }
    g.strokeStyle = 'rgba(255,255,255,.9)';
    g.lineWidth = Math.max(0.55, L * 0.065);
    g.lineCap = 'round';
    g.stroke();
    return c;
  });
}

/* Scintilla a quattro punte (bianca), per i luccichii. */
function starSprite(doc, day) {
  const S = 64;
  const c = doc.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const rgb = '255,255,255';
  const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  rg.addColorStop(0, `rgba(${rgb},.95)`); rg.addColorStop(0.12, `rgba(${rgb},.3)`); rg.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = rg;
  g.fillRect(0, 0, S, S);
  g.translate(32, 32);
  for (let k = 0; k < 2; k++) {
    g.beginPath();
    g.moveTo(-31, 0); g.quadraticCurveTo(0, -2.2, 31, 0); g.quadraticCurveTo(0, 2.2, -31, 0);
    g.fillStyle = `rgba(${rgb},.95)`;
    g.fill();
    g.rotate(Math.PI / 2);
  }
  return c;
}

/* Campiona una curva quadratica e restituisce i punti a passo costante (lunghezza d'arco). */
function along(a, c, b, pitch, offset = 0) {
  const N = 40;
  const pts = [a];
  const len = [0];
  for (let s = 1; s <= N; s++) {
    const p = quadPoint(a, c, b, s / N);
    len.push(len[s - 1] + Math.hypot(p.x - pts[s - 1].x, p.y - pts[s - 1].y));
    pts.push(p);
  }
  const total = len[N];
  const out = [];
  let k = 1;
  for (let d = offset; d <= total; d += pitch) {
    while (k < N && len[k] < d) k++;
    const f = (d - len[k - 1]) / Math.max(1e-6, len[k] - len[k - 1]);
    const p0 = pts[k - 1], p1 = pts[k];
    out.push({ x: p0.x + (p1.x - p0.x) * f, y: p0.y + (p1.y - p0.y) * f, a: Math.atan2(p1.y - p0.y, p1.x - p0.x), u: d / total });
  }
  return out;
}

function drawLink(ctx, set, x, y, a) {
  let k = Math.round(((a % Math.PI) + Math.PI) % Math.PI / Math.PI * ANGLES) % ANGLES;
  const spr = set[k];
  const S = spr.width / setDpr;
  ctx.drawImage(spr, x - S / 2, y - S / 2, S, S);
}
let setDpr = 1;

export default defineVariant({
  id: 'catena',
  name: 'Catena',
  description: 'Collana di maglie cromate viola e bianche che lega gli effetti al nucleo: il riflesso scorre sulle maglie e sulla cassa un\'onda a frusta corre lungo le catene.',
  tags: ['trap', 'cromo', 'beat'],
  setup(env) {
    const doc = env.ctx.canvas.ownerDocument;
    const dpr = Math.min(3, env.dpr);
    const big = clamp(env.hubSize * 1.95, 8, 17);
    const small = clamp(env.hubSize * 0.9, 5, 8);
    return {
      dpr, big, small,
      bigFace: linkSet(doc, big, dpr, false, env.day), bigEdge: linkSet(doc, big, dpr, true, env.day),
      smallFace: linkSet(doc, small, dpr, false, env.day), smallEdge: linkSet(doc, small, dpr, true, env.day),
      star: starSprite(doc, env.day),
    };
  },
  layout(env) {
    const { center, radius, time } = env;
    const g = groove(time);
    return Array.from({ length: COUNT }, (_, i) => {
      const a = -Math.PI / 2 + (i * TAU) / COUNT + time * 0.035;
      const bob = Math.sin(time * 1.1 + i * 1.7) * radius * 0.018;
      return {
        x: center.x + Math.cos(a) * radius * 1.1,
        y: center.y + Math.sin(a) * radius * 0.8 + bob + g.kick * radius * 0.012,
        a,
      };
    });
  },
  under(env) {
    const { ctx, center, hubs, time, state, pal, hubSize } = env;
    setDpr = state.dpr;
    const g = groove(time);
    const ring = env.coreR + 2; // bordo del medaglione a cui sono agganciate le catenine
    const bar = g.stepLen * 16;
    const kickAge = (() => {
      // tempo dall'ultima cassa (per far correre l'onda dal nucleo verso fuori)
      const s = fract(time / bar) * 16;
      let last = 0;
      for (const k of [0, 7, 10]) if (s >= k) last = k;
      return (s - last) * g.stepLen;
    })();
    const glints = [];

    // catenine nucleo → hub (sotto la collana)
    hubs.forEach((hub, i) => {
      const dx = hub.x - center.x, dy = hub.y - center.y;
      const d = Math.hypot(dx, dy);
      const ux = dx / d, uy = dy / d;
      const a = { x: center.x + ux * ring, y: center.y + uy * ring };
      const b = { x: hub.x - ux * hubSize * 1.25, y: hub.y - uy * hubSize * 1.25 };
      const sway = Math.sin(time * 0.9 + i * 2.1) * 0.07;
      const sag = 0.1 * Math.abs(ux); // le catene orizzontali "pendono" di più
      const c = { x: (a.x + b.x) / 2 - uy * sway * d, y: (a.y + b.y) / 2 + ux * sway * d + sag * d };
      const links = along(a, c, b, state.small * 0.66);
      links.forEach((p, k) => {
        // onda a frusta: parte dal nucleo sulla cassa
        const wave = Math.exp(-kickAge / 0.35) * Math.sin((p.u * 3 - kickAge * 7) * Math.PI) * clamp(1 - Math.abs(p.u - kickAge * 2.2), 0, 1);
        const nx = -Math.sin(p.a), ny = Math.cos(p.a);
        const off = wave * hubSize * 0.9;
        drawLink(ctx, k % 2 ? state.smallEdge : state.smallFace, p.x + nx * off, p.y + ny * off, p.a + wave * 0.4);
        const gl = fract(time * 0.23 + i * 0.37);
        if (Math.abs(p.u - gl) < 0.012) glints.push({ x: p.x, y: p.y, s: 0.55 });
      });
    });

    // collana hub → hub: segmenti che pendono per gravità
    hubs.forEach((hub, i) => {
      const nx = hubs[(i + 1) % COUNT];
      const dx = nx.x - hub.x, dy = nx.y - hub.y;
      const d = Math.hypot(dx, dy);
      const ux = dx / d, uy = dy / d;
      const a = { x: hub.x + ux * hubSize * 1.2, y: hub.y + uy * hubSize * 1.2 };
      const b = { x: nx.x - ux * hubSize * 1.2, y: nx.y - uy * hubSize * 1.2 };
      const swing = Math.sin(time * 1.3 + i * 0.9) * d * 0.05;
      const c = { x: (a.x + b.x) / 2 + swing, y: (a.y + b.y) / 2 + d * (0.16 + 0.03 * g.bass) };
      const links = along(a, c, b, state.big * 0.66, state.big * 0.2);
      links.forEach((p, k) => {
        drawLink(ctx, k % 2 ? state.bigEdge : state.bigFace, p.x, p.y, p.a);
        // luccichio che percorre tutta la collana (giro completo ogni ~4 s, più acceso sul rullante)
        const run = fract(time * 0.26) * COUNT;
        if (Math.abs(i + p.u - run) < 0.03) glints.push({ x: p.x, y: p.y - state.big * 0.15, s: 0.9 + g.snare * 0.8 });
        else if (k % 9 === (i * 4) % 9 && fract(time * 0.7 + seedish(i, k)) < 0.06) glints.push({ x: p.x, y: p.y - state.big * 0.15, s: 0.45 });
      });
    });
    state.glints = glints;
  },
  drawHub(env, hub) {
    const { ctx, hubSize, day, pal } = env;
    const r = hubSize * (hub.scale ?? 1);
    // anellino cromato (il gancio) dietro la sfera
    ctx.beginPath();
    ctx.arc(hub.x, hub.y, r + 2.2, 0, TAU);
    ctx.strokeStyle = day ? 'rgba(76,29,149,.7)' : 'rgba(221,200,255,.75)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(hub.x, hub.y, r + 2.2, Math.PI * 1.1, Math.PI * 1.65);
    ctx.strokeStyle = day ? 'rgba(255,255,255,.95)' : 'rgba(255,255,255,.9)';
    ctx.lineWidth = 1;
    ctx.stroke();
    sphere(ctx, hub, r, hub.index, day, hub.flash ?? 0);
    void pal;
  },
  drawCore(env) {
    // medaglione: disco scuro, bordo cromato spesso, perla in alto e scritta dentro
    const { ctx, center, coreR, day, pal } = env;
    const beat = coreBeat(env.time);
    const R = coreR;
    ctx.beginPath();
    ctx.arc(center.x, center.y, R, 0, TAU);
    const disc = ctx.createRadialGradient(center.x - R * 0.3, center.y - R * 0.4, 0, center.x, center.y, R);
    disc.addColorStop(0, day ? 'rgba(255,255,255,1)' : 'rgba(40,18,78,1)');
    disc.addColorStop(1, day ? 'rgba(236,228,255,1)' : 'rgba(10,5,20,1)');
    ctx.fillStyle = disc;
    ctx.fill();
    const rg = ctx.createLinearGradient(center.x - R * 0.5, center.y - R, center.x + R * 0.4, center.y + R);
    const st = chromeStops(day);
    [0, 0.32, 0.46, 0.52, 0.76, 1].forEach((o, k) => rg.addColorStop(o, `rgb(${st[k]})`));
    ctx.strokeStyle = rg;
    ctx.lineWidth = Math.max(3, R * 0.15);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(center.x, center.y, R - ctx.lineWidth * 0.5 - 1.5, 0, TAU);
    ctx.strokeStyle = pal.ink(0.55);
    ctx.lineWidth = 0.7;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(center.x, center.y, R, Math.PI * 1.08, Math.PI * 1.62);
    ctx.strokeStyle = 'rgba(255,255,255,.9)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    const py = center.y - R * 0.3;
    sphere(ctx, { x: center.x, y: py }, env.hubSize * 1.1 * beat.scale, -1, day, beat.light * 0.6);
    coreLabel(env, center.x, py);
  },
  over(env) {
    const { ctx, state, pal } = env;
    ctx.globalCompositeOperation = pal.light;
    for (const gl of state.glints ?? []) {
      const S = state.big * 2.6 * gl.s;
      ctx.globalAlpha = clamp(gl.s, 0, 1);
      ctx.drawImage(state.star, gl.x - S / 2, gl.y - S / 2, S, S);
    }
  },
});

function seedish(i, k) { return fract(Math.sin(i * 91.7 + k * 13.3) * 4375.85); }
