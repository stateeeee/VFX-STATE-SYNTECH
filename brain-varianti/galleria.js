/*
 * Galleria delle varianti del brain graph.
 * - griglia: ogni tessera ridisegna la sua variante (un solo requestAnimationFrame
 *   per tutte, e solo per le tessere visibili sullo schermo)
 * - vista grande: la variante montata come nell'app (wordmark come ostacolo,
 *   clic su un hub, trascinamento hub→hub che costruisce la catena)
 */
import { VARIANTS } from './varianti/index.js';

const $ = (id) => document.getElementById(id);
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(`brain-varianti:${k}`)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(`brain-varianti:${k}`, JSON.stringify(v)); } catch { /* privato */ } },
};
const DEMO_CHAIN = ['analog', 'bokeh', 'pointcloud', 'time_machine'];
const LABEL = {
  analog: 'ANALOG', anamorphic_lab: 'ANAMORPHIC', blob_reveal: 'BLOB REVEAL', blob_tracker: 'BLOB TRACKER', bokeh: 'BOKEH',
  invisible: 'INVISIBLE', painting: 'PAINTING', pointcloud: 'POINTCLOUD', quadtree: 'QUADTREE', time_machine: 'TIME MACHINE',
};

let day = store.get('giorno', false);
let favs = new Set(store.get('preferiti', []));
let onlyFav = false;
let demo = false;
let query = '';

/* Lo sfondo dell'hero, come lo dipinge VfxCanvas.tsx: crema / nero + griglia 40px. */
function paintBackdrop(canvas) {
  const { width, height } = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.fillStyle = day ? '#fbfaf7' : '#050505';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = day ? '#f0ede6' : '#0d0d0d';
  ctx.lineWidth = 0.5;
  for (let x = 0; x < width; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, height); ctx.stroke(); }
  for (let y = 0; y < height; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke(); }
}

/* ───────────────────────────── griglia ───────────────────────────── */
const tiles = [];
const visible = new Set();
const io = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const tile = tiles.find((t) => t.el === e.target);
    if (!tile) continue;
    if (e.isIntersecting) { visible.add(tile); if (!tile.model) mountTile(tile); } else visible.delete(tile);
  }
}, { rootMargin: '200px' });

function mountTile(tile) {
  tile.model?.destroy();
  tile.model = null;
  tile.el.querySelector('.error')?.remove();
  paintBackdrop(tile.backdrop);
  try {
    tile.model = tile.variant.mount(tile.canvas, {
      day, animate: false,
      getWiring: () => (demo ? { chain: DEMO_CHAIN, activeModule: 'bokeh' } : { chain: [], activeModule: null }),
      getObstacles: () => [],
    });
  } catch (err) { fail(tile, err); }
}
function fail(tile, err) {
  console.error(`[${tile.variant.id}]`, err);
  tile.model = null;
  if (!tile.el.querySelector('.error')) {
    const box = document.createElement('div');
    box.className = 'error';
    box.textContent = `Errore: ${err?.message ?? err}`;
    tile.el.querySelector('.view').append(box);
  }
}

function buildGrid() {
  const grid = $('grid');
  VARIANTS.forEach((variant) => {
    const el = document.createElement('article');
    el.className = 'tile';
    el.dataset.id = variant.id;
    el.innerHTML = `
      <div class="view"><canvas class="bd" aria-hidden="true"></canvas><canvas class="gr"></canvas></div>
      <div class="meta">
        <div class="text">
          <div class="name"><span class="num">${variant.number}</span>${escapeHtml(variant.name)}</div>
          <div class="desc">${escapeHtml(variant.description)}</div>
          <span class="tags">${variant.tags.map(escapeHtml).join(' · ')}</span>
        </div>
        <button class="pill star" title="Preferito">☆</button>
      </div>`;
    const tile = { el, variant, canvas: el.querySelector('.gr'), backdrop: el.querySelector('.bd'), model: null, last: 0 };
    el.querySelector('.star').addEventListener('click', (e) => { e.stopPropagation(); toggleFav(variant.id); });
    el.addEventListener('click', () => openViewer(VARIANTS.indexOf(variant)));
    grid.append(el);
    tiles.push(tile);
    io.observe(el);
  });
  $('count').textContent = VARIANTS.length;
  new ResizeObserver(() => tiles.forEach((t) => t.model && paintBackdrop(t.backdrop))).observe(grid);
}
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const t0 = performance.now();
let lastFrame = t0;
function loop(now) {
  const t = (now - t0) / 1000;
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  if ($('viewer').hidden) {
    for (const tile of visible) {
      if (!tile.model || tile.el.hidden) continue;
      try { tile.model.draw(t, dt); } catch (err) { fail(tile, err); }
    }
  }
  requestAnimationFrame(loop);
}

function applyFilter() {
  const q = query.trim().toLowerCase();
  tiles.forEach((t) => {
    const hay = `${t.variant.number} ${t.variant.name} ${t.variant.description} ${t.variant.tags.join(' ')}`.toLowerCase();
    t.el.hidden = (onlyFav && !favs.has(t.variant.id)) || (q && !hay.includes(q));
    t.el.classList.toggle('fav', favs.has(t.variant.id));
    const star = t.el.querySelector('.star');
    star.textContent = favs.has(t.variant.id) ? '★' : '☆';
    star.classList.toggle('on', favs.has(t.variant.id));
  });
  $('fav-count').textContent = favs.size;
}
function toggleFav(id) {
  if (favs.has(id)) favs.delete(id); else favs.add(id);
  store.set('preferiti', [...favs]);
  applyFilter();
  if (!$('viewer').hidden) syncViewerInfo();
}
function setDay(next) {
  day = next;
  store.set('giorno', day);
  document.documentElement.classList.toggle('day', day);
  $('theme').textContent = day ? '☀ Giorno' : '☾ Notte';
  $('v-theme').textContent = day ? '☀' : '☾';
  tiles.forEach((t) => { if (t.model) mountTile(t); });
  if (!$('viewer').hidden) mountViewer();
}
function setDemo(next) {
  demo = next;
  $('chain').setAttribute('aria-pressed', String(demo));
  viewer.chain = demo ? [...DEMO_CHAIN] : [];
  viewer.active = demo ? 'bokeh' : null;
}

/* ───────────────────────────── vista grande ───────────────────────────── */
const viewer = { index: -1, model: null, chain: [], active: null, drag: null, fps: 0, frames: 0, since: 0, raf: 0 };

function obstacles() {
  const surface = $('viewer-canvas').getBoundingClientRect();
  return [...$('wordmark').querySelectorAll('h1')].map((h) => {
    const range = document.createRange();
    range.selectNodeContents(h);
    const b = range.getBoundingClientRect();
    return { x: b.left - surface.left - 2, y: b.top - surface.top - 2, w: b.width + 4, h: b.height + 4 };
  });
}
function mountViewer() {
  viewer.model?.destroy();
  viewer.model = null;
  paintBackdrop($('viewer-backdrop'));
  const variant = VARIANTS[viewer.index];
  try {
    viewer.model = variant.mount($('viewer-canvas'), {
      day, animate: true,
      getObstacles: obstacles,
      getWiring: () => ({ chain: viewer.chain, activeModule: viewer.active, drag: viewer.drag?.wire ?? null }),
    });
    $('v-status').textContent = '';
  } catch (err) {
    console.error(err);
    $('v-status').textContent = `Errore: ${err.message}`;
  }
}
function syncViewerInfo() {
  const v = VARIANTS[viewer.index];
  $('v-num').textContent = v.number;
  $('v-name').textContent = v.name;
  $('v-tags').textContent = v.tags.join(' · ');
  $('v-desc').textContent = v.description;
  const on = favs.has(v.id);
  $('v-fav').textContent = on ? '★' : '☆';
  $('v-fav').classList.toggle('on', on);
  $('v-app').href = `/?brain=${encodeURIComponent(v.id)}`;
  $('v-chain').setAttribute('aria-pressed', String(viewer.chain.length > 1));
}
function openViewer(index) {
  viewer.index = (index + VARIANTS.length) % VARIANTS.length;
  $('viewer').hidden = false;
  history.replaceState(null, '', `#${VARIANTS[viewer.index].id}`);
  syncViewerInfo();
  mountViewer();
  cancelAnimationFrame(viewer.raf);
  viewer.frames = 0; viewer.since = performance.now();
  const count = (now) => {
    viewer.frames++;
    if (now - viewer.since > 1000) {
      viewer.fps = Math.round((viewer.frames * 1000) / (now - viewer.since));
      viewer.frames = 0; viewer.since = now;
      if (!$('v-status').textContent.startsWith('Errore')) $('v-status').textContent = `${viewer.fps} fps · ${viewer.hint ?? 'trascina da un hub a un altro per collegarli'}`;
    }
    if (!$('viewer').hidden) viewer.raf = requestAnimationFrame(count);
  };
  viewer.raf = requestAnimationFrame(count);
}
function closeViewer() {
  $('viewer').hidden = true;
  viewer.model?.destroy();
  viewer.model = null;
  history.replaceState(null, '', location.pathname + location.search);
}
function step(delta) {
  // salta le varianti nascoste dal filtro
  for (let k = 1; k <= VARIANTS.length; k++) {
    const i = (viewer.index + delta * k + VARIANTS.length * 2) % VARIANTS.length;
    if (!tiles[i]?.el.hidden) return openViewer(i);
  }
}
function link(from, to) {
  const c = viewer.chain;
  if (!c.length) viewer.chain = [from, to];
  else if (c[c.length - 1] === from && !c.includes(to)) viewer.chain = [...c, to];
  else viewer.chain = [from, to];
  viewer.hint = `catena: ${viewer.chain.map((id) => LABEL[id]).join(' → ')}`;
  syncViewerInfo();
}
function wireViewerPointer() {
  const canvas = $('viewer-canvas');
  const at = (e) => {
    const r = canvas.getBoundingClientRect();
    return viewer.model?.hitTest?.(e.clientX - r.left, e.clientY - r.top) ?? null;
  };
  const still = () => { if (matchMedia('(prefers-reduced-motion: reduce)').matches) viewer.model?.draw(0); };
  canvas.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    const id = at(e);
    if (!id) return;
    const r = canvas.getBoundingClientRect();
    viewer.drag = { id, x: e.clientX, y: e.clientY, wire: { from: id, x: e.clientX - r.left, y: e.clientY - r.top, to: null } };
    canvas.setPointerCapture(e.pointerId);
    still();
  });
  canvas.addEventListener('pointermove', (e) => {
    const to = at(e);
    if (viewer.drag) {
      const r = canvas.getBoundingClientRect();
      Object.assign(viewer.drag.wire, { x: e.clientX - r.left, y: e.clientY - r.top, to });
      still();
    }
    canvas.style.cursor = viewer.drag ? 'crosshair' : to ? 'pointer' : '';
  });
  canvas.addEventListener('pointerup', (e) => {
    const from = viewer.drag;
    viewer.drag = null;
    if (!from) return;
    const to = at(e);
    if (to && to !== from.id) link(from.id, to);
    else if (to && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 6) {
      viewer.active = to;
      viewer.hint = `clic su ${LABEL[to]} → nell'app aprirebbe l'effetto`;
    }
    still();
  });
  canvas.addEventListener('pointercancel', () => { viewer.drag = null; });
}

/* ───────────────────────────── avvio ───────────────────────────── */
buildGrid();
document.documentElement.classList.toggle('day', day);
$('theme').textContent = day ? '☀ Giorno' : '☾ Notte';
$('v-theme').textContent = day ? '☀' : '☾';
applyFilter();
wireViewerPointer();
requestAnimationFrame(loop);

$('theme').addEventListener('click', () => setDay(!day));
$('v-theme').addEventListener('click', () => setDay(!day));
$('only-fav').addEventListener('click', () => {
  onlyFav = !onlyFav;
  $('only-fav').setAttribute('aria-pressed', String(onlyFav));
  applyFilter();
});
$('chain').addEventListener('click', () => { setDemo(!demo); syncIfOpen(); });
$('v-chain').addEventListener('click', () => { setDemo(viewer.chain.length <= 1); syncIfOpen(); });
const syncIfOpen = () => { if (!$('viewer').hidden) syncViewerInfo(); };
$('search').addEventListener('input', (e) => { query = e.target.value; applyFilter(); });
$('size').addEventListener('input', (e) => document.documentElement.style.setProperty('--tile', `${e.target.value}px`));
$('prev').addEventListener('click', () => step(-1));
$('next').addEventListener('click', () => step(1));
$('close').addEventListener('click', closeViewer);
$('v-fav').addEventListener('click', () => toggleFav(VARIANTS[viewer.index].id));
new ResizeObserver(() => { if (!$('viewer').hidden) paintBackdrop($('viewer-backdrop')); }).observe($('stage'));
document.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
  if (e.key === 'd' || e.key === 'D') setDay(!day);
  if ($('viewer').hidden) return;
  if (e.key === 'Escape') closeViewer();
  if (e.key === 'ArrowRight') step(1);
  if (e.key === 'ArrowLeft') step(-1);
  if (e.key === 'f' || e.key === 'F') toggleFav(VARIANTS[viewer.index].id);
  if (e.key === 'c' || e.key === 'C') { setDemo(viewer.chain.length <= 1); syncViewerInfo(); }
});
const fromHash = VARIANTS.findIndex((v) => `#${v.id}` === location.hash);
if (fromHash >= 0) openViewer(fromHash);

// Per gli script di verifica (cattura dei fotogrammi): window.__brainVarianti
window.__brainVarianti = { VARIANTS, openViewer, closeViewer, setDay, setDemo };
