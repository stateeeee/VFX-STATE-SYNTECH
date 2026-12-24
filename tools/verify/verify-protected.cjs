/*
 * The protected code draws exactly what the original draws (tools/build/protect.mjs, docs/workflow/16-SECURITY.md §5).
 *
 *   NODE_PATH=/opt/node22/lib/node_modules node tools/verify/verify-protected.cjs [--only=bokeh,analog] [--protected=DIR]
 *
 * A copy of public/effects is protected in a temporary folder (or --protected = a folder that holds a protected
 * effects/, such as dist). Every effect is opened from both copies and, with the same seeded random numbers and the
 * same clock, draws the same moving picture for some frames: first with its default controls, then with two sets of
 * controls chosen at random (the same on both sides). The pictures must be identical, byte for byte. Also checked: no
 * page errors, the same controls with the same values, no comments left in the protected files, the sources untouched.
 * About a minute; the effects run three at a time. PLAYWRIGHT_CHANNEL=chrome uses the Chrome installed on the machine.
 */
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { chromium } = (() => {
  try { return require('playwright-core'); } catch { return require('playwright'); }
})();

const ROOT = path.join(__dirname, '../..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split(/=(.*)/s).slice(0, 2)));
const ALL = ['blob_tracker', 'analog', 'blob_reveal', 'bokeh', 'anamorphic_lab', 'invisible', 'time_machine', 'quadtree', 'pointcloud', 'painting'];
const IDS = args.only ? args.only.split(',') : ALL;
const [W, H, FRAMES] = [320, 180, 4];
const MORE = 8; // how many more times an effect is drawn when the two sides differ
/* left at its default: its simulation goes on from where the live view was, so not even the original repeats itself */
const SKIP = ['fx-liquid'];

let bad = 0;
const check = (ok, what, detail = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${!ok && detail ? '  — ' + detail : ''}`);
};
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png' };

function serve(folders) {
  const server = http.createServer((req, res) => {
    const [, side, ...rest] = decodeURIComponent(new URL(req.url, 'http://x').pathname).split('/');
    const file = folders[side] && path.join(folders[side], ...rest);
    if (!file || !file.startsWith(folders[side]) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)));
}

/* in the page, before its own code: the same random numbers and the same clock on both sides */
function fixedWorld() {
  let s = 1234567;
  window.__seed = (n) => (s = n);
  Math.random = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let clock = null;
  const real = performance.now.bind(performance);
  window.__clock = (ms) => (clock = ms);
  performance.now = () => (clock === null ? real() : (clock += 0.01)); // a hair forward each time: the person detector refuses two pictures at the same instant
  const D = Date.now;
  Date.now = () => (clock === null ? D() : 1.7e12 + clock);
}

/* in the page: draws the test clip through the effect and returns one hash per frame */
async function draw({ W, H, FRAMES, SKIP, variant }) {
  const lab = window.SynLab;
  const fx = window.SynFx;
  window.__seed(99 + variant);
  let pick = 7 + variant * 101;
  const next = () => ((pick = (pick * 48271) % 2147483647) / 2147483647);
  if (variant > 0)
    for (const p of lab.params()) {
      if (SKIP.includes(p.key)) continue;
      if (p.type === 'boolean') lab.setParam(p.key, next() < 0.35 ? 1 : 0);
      else if (p.type === 'enum') lab.setParam(p.key, Math.floor(next() * Math.max(1, (p.options || []).length)));
      else lab.setParam(p.key, p.min + (p.max - p.min) * (0.15 + 0.7 * next()));
    }
  const controls = JSON.stringify(lab.params().map((p) => [p.key, p.type, p.value]));
  const src = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const g = src.getContext('2d', { willReadFrequently: true });
  const out = document.createElement('canvas');
  const hashes = [];
  let spread = 0;
  const start = 1000 + variant * 5000; // always forward: the person detector refuses a clock that goes back
  window.__seed(4242);
  window.__clock(start);
  await fx.begin({ mode: 'lab', width: W, height: H, fps: 25, audioFile: null });
  try {
    for (let i = 0; i < FRAMES; i++) {
      const sky = g.createLinearGradient(0, 0, W, H);
      sky.addColorStop(0, '#123a7a');
      sky.addColorStop(0.5, '#d9772b');
      sky.addColorStop(1, '#0a0a12');
      g.fillStyle = sky;
      g.fillRect(0, 0, W, H);
      for (let k = 0; k < 9; k++) {
        g.fillStyle = `hsl(${k * 40} 80% ${30 + k * 6}%)`;
        g.beginPath();
        g.arc(((k * 41 + i * 7) % W) | 0, 30 + ((k * 53) % (H - 50)), 6 + k * 2, 0, 7);
        g.fill();
      }
      g.fillStyle = '#fff';
      g.fillRect(150 + i * 5, 60, 26, 80);
      window.__clock(start + i * 40);
      const r = await fx.frame(src, i, i / 25);
      const w = r.sw ?? r.canvas.width;
      const h = r.sh ?? r.canvas.height;
      out.width = w;
      out.height = h;
      const o = out.getContext('2d', { willReadFrequently: true });
      o.drawImage(r.canvas, r.sx ?? 0, r.sy ?? 0, w, h, 0, 0, w, h);
      const px = o.getImageData(0, 0, w, h).data;
      let lo = 255;
      let hi = 0;
      for (let p = 0; p < px.length; p += 4) {
        lo = Math.min(lo, px[p + 1]);
        hi = Math.max(hi, px[p + 1]);
      }
      spread = Math.max(spread, hi - lo);
      const d = new Uint8Array(await crypto.subtle.digest('SHA-256', px));
      hashes.push(`${w}x${h}:` + [...d.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join(''));
    }
  } finally {
    await fx.end();
    window.__clock(null);
  }
  return { hashes, controls, spread };
}

async function one(browser, base, side, id) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/favicon/.test(m.location().url) && !/^(INFO|W\d{4}|I\d{4})/.test(m.text()) && errors.push(m.text())); // MediaPipe writes its notes there
  try {
    await page.addInitScript(fixedWorld);
    /* A page opens in a second on its own. Here three effects share one software graphics card, and on a slow GitHub machine
       (twice as slow on 24 December 2026) it waits its turn for longer than Playwright's thirty. */
    await page.goto(`${base}/${side}/effects/${id}/index.html`, { timeout: 120000 });
    await page.waitForFunction(() => window.SynLab && window.SynLab.ready && window.SynFx && window.SynExport, null, { timeout: 120000 });
    await page.waitForTimeout(400);
    const runs = [];
    for (const variant of [0, 1, 2]) runs.push(await page.evaluate(draw, { W, H, FRAMES, SKIP, variant }));
    return { runs, errors };
  } finally {
    await page.close();
  }
}

(async () => {
  const digest = () => {
    const h = crypto.createHash('sha256');
    for (const f of fs.readdirSync(path.join(ROOT, 'public/effects'), { recursive: true }).sort())
      if (/\.(html|js|css)$/.test(f) && !/(^|[\\/])vendor[\\/]/.test(f)) h.update(f).update(fs.readFileSync(path.join(ROOT, 'public/effects', f)));
    return h.digest('hex');
  };
  const before = digest();
  let made = path.resolve(args.protected || '');
  if (!args.protected) {
    made = fs.mkdtempSync(path.join(os.tmpdir(), 'syn-protected-'));
    fs.cpSync(path.join(ROOT, 'public/effects'), path.join(made, 'effects'), { recursive: true });
    const { protectTree } = await import(pathToFileURL(path.join(ROOT, 'tools/build/protect.mjs')).href);
    const r = await protectTree(made);
    check(r.files >= 20 && r.shaders > 0 && r.after < r.before * 0.75, `the copy is protected (${r.files} files, ${Math.round(r.before / 1024)} -> ${Math.round(r.after / 1024)} kB)`);
    check(digest() === before, 'the sources in public/effects were not touched');
  }
  const left = [];
  for (const f of fs.readdirSync(path.join(made, 'effects'), { recursive: true })) {
    if (!/\.(html|js|css)$/.test(f) || /(^|[\\/])vendor[\\/]/.test(f)) continue;
    const text = fs.readFileSync(path.join(made, 'effects', f), 'utf8');
    if (!text.slice(0, 200).includes('All rights reserved')) left.push(`${f}: no copyright line`);
    if (/SYNTECH-(FIX|LAB|EXPORT|PREVIEW|UNIFORM)\b/.test(text)) left.push(`${f}: a note of ours is still there`);
    if ((text.match(/<!--/g) || []).length > 1) left.push(`${f}: HTML comments`);
  }
  check(!left.length, 'no notes left in the protected files', left.join('; '));

  const server = await serve({ a: path.join(ROOT, 'public'), b: made });
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const queue = [...IDS];
  const worker = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      const t0 = Date.now();
      try {
        const a = await one(browser, base, 'a', id);
        const b = await one(browser, base, 'b', id);
        /* The person detector (MediaPipe) does not always give the same answer twice: some controls have three or four
           possible pictures, original included. So where the two sides differ both are drawn again, and one picture that
           is the same on both sides, byte for byte, is still required: broken code never gives one. */
        const key = (r) => `${r.hashes} ${r.controls}`;
        const seen = a.runs.map((r, v) => [new Set([key(r)]), new Set([key(b.runs[v])])]);
        const open = () => seen.some(([x, y]) => ![...x].some((k) => y.has(k)));
        let more = 0;
        const detector = /vision_bundle/.test(fs.readFileSync(path.join(ROOT, 'public/effects', id, 'index.html'), 'utf8'));
        for (; detector && open() && more < MORE; more++) {
          const again = await Promise.all(['a', 'b'].map((side) => one(browser, base, side, id)));
          b.errors.push(...again[1].errors);
          again.forEach((o, n) => o.runs.forEach((r, v) => seen[v][n].add(key(r))));
        }
        a.runs.forEach((r, v) => {
          const [x, y] = seen[v];
          const twice = x.size + y.size > 2 ? `, ${x.size} different ones in ${more + 1} draws of the original` : '';
          check([...x].some((k) => y.has(k)), `${id}: ${v ? `random controls ${v}` : 'default controls'}: ${FRAMES} identical pictures (contrast ${r.spread}${twice})`, `${r.hashes} | ${b.runs[v].hashes}`);
        });
        check(!b.errors.length, `${id}: no page errors`, b.errors.join(' | ').slice(0, 300));
        check(a.runs.some((r) => r.spread > 40), `${id}: the pictures are not empty`);
        if (args.times) console.log(`      ${id} ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      } catch (e) {
        check(false, id, e.message.split('\n')[0]);
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  await browser.close();
  server.close();
  if (!args.protected) fs.rmSync(made, { recursive: true, force: true });
  console.log(bad ? `\n${bad} FAILED` : '\nALL PASS');
  process.exit(bad ? 1 : 0);
})();
