/*
 * TEMPORARY DIAGNOSIS — removed before main (docs/workflow/STATE.md, session 2026-12-23).
 * Why does the app's FIRST launch freeze for ~10 s on GitHub's Mac since 9028c72 (Liquid Glass)?
 * A run's artifacts cannot be downloaded from the sandbox, so everything is analysed here and printed.
 *
 *   node tools/diag/launch.cjs <app dir> <launch> [<launch> ...]
 *
 * <app dir>  a built tree (dist/ + dist-desktop/), run unpackaged with node_modules/electron
 * <launch>   variant[:option[+option...]]
 *     trace   Chromium's trace: long tasks of the page, what the GPU process did meanwhile
 *     sample  (Mac) native stacks of the page and GPU processes during the freeze
 *     keep    reuse the previous launch's profile (default: a new one, like the desktop test)
 *     clear   first drop the caches macOS keeps for this app outside the profile
 *     purge   (Mac) first drop the disk cache
 */
const { _electron: electron } = (() => {
  try { return require('playwright-core'); } catch { return require('playwright'); }
})();
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '../..');
// SYNTECH_EXE: the packaged app, built with asar off so that <app dir> is its Resources/app
const PACKED = process.env.SYNTECH_EXE;
const EXE = PACKED || require(path.join(ROOT, 'node_modules/electron'));
const APP = path.resolve(process.argv[2]);
const PLAN = process.argv.slice(3);
const INDEX = path.join(APP, 'dist/index.html');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'syn-diag-'));
const MAC = process.platform === 'darwin';
const WATCH_UNTIL_MS = Number(process.env.DIAG_WATCH_MS) || 20000; // page time, the same for every variant
const TRACE_S = Number(process.env.DIAG_TRACE_S) || 26;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const s1 = (ms) => (ms / 1000).toFixed(1);

/* One piece of the glass removed at a time, from outside: the app's code is the same in all of them. */
const js = (s) => `<script>${s}</script>`;
const css = (s) => `<style>${s}</style>`;
const FLAT = '{-webkit-backdrop-filter:none!important;backdrop-filter:none!important}';
const VARIANTS = {
  base: '',
  // installGlass() finds no surface: no lens, no normal map, no refraction filter
  noglass: js(`(() => { const q = Document.prototype.querySelectorAll; Document.prototype.querySelectorAll = function (s) { return /effect-card-|nodal-input/.test(s) ? [] : q.call(this, s); }; })()`),
  // lenses and maps are made, nothing is refracted
  nofilter: css(`.syn-glass-lens${FLAT}`),
  // no refraction on the ten effect cards · on anything but the Add Node pill
  nocards: css(`.syn-glass-lens:has(+ [data-testid^="effect-card-"])${FLAT}`),
  onelens: css(`.syn-glass-lens:not(:has(+ [data-testid="nodal-add"]))${FLAT}`),
  // refraction without the ring mask
  nomask: css('.syn-glass-lens{mask:none!important}'),
  // the normal maps (the only canvases that putImageData, then toDataURL) are read back from a CPU canvas, not from the GPU
  cpucanvas: js(`(() => { const P = CanvasRenderingContext2D.prototype, H = HTMLCanvasElement.prototype, put = P.putImageData, url = H.toDataURL, get = H.getContext;
    P.putImageData = function (i, ...a) { if (!this.canvas.isConnected) this.canvas.__img = i; return put.call(this, i, ...a); };
    H.toDataURL = function (...a) { if (!this.__img) return url.apply(this, a);
      window.__diag.cpuMaps = (window.__diag.cpuMaps || 0) + 1;
      const c = document.createElement('canvas'); c.width = this.width; c.height = this.height;
      put.call(get.call(c, '2d', { willReadFrequently: true }), this.__img, 0, 0); return url.apply(c, a); }; })()`),
  // the code before the fix: the maps read back from a GPU canvas
  gpumaps: js(`(() => { const P = CanvasRenderingContext2D.prototype, H = HTMLCanvasElement.prototype, put = P.putImageData, url = H.toDataURL, get = H.getContext;
    P.putImageData = function (i, ...a) { if (!this.canvas.isConnected) this.canvas.__img = i; return put.call(this, i, ...a); };
    H.toDataURL = function (...a) { if (!this.__img) return url.apply(this, a);
      window.__diag.gpuMaps = (window.__diag.gpuMaps || 0) + 1;
      const c = document.createElement('canvas'); c.width = this.width; c.height = this.height;
      put.call(get.call(c, '2d', undefined), this.__img, 0, 0); return url.apply(c, a); }; })()`),
  // the rest of the glass: rim of the cards · bevel of the nodes · blur of the pills and cards
  norim: css('.syn-cage [data-testid^="effect-card-"]::after{display:none!important}'),
  nobevel: css('.syn-cage [data-testid="nodal-svg"] rect{filter:none!important}'),
  noblur: css(`:is([data-testid="nodal-add"],[data-testid="nodal-status"],[data-testid="ai-status"],.syn-glass-card)${FLAT}`),
};

if (!fs.existsSync(INDEX + '.orig')) fs.copyFileSync(INDEX, INDEX + '.orig');
const orig = fs.readFileSync(INDEX + '.orig', 'utf8');
const probe = fs.readFileSync(path.join(__dirname, 'probe.js'), 'utf8');
const dress = (variant) => fs.writeFileSync(INDEX, orig.replace('<head>', () => `<head>${js(probe)}${VARIANTS[variant]}`));

/* The caches macOS keeps per app outside our profile (compiled Metal shaders live there). */
function macCaches() {
  if (!MAC) return [];
  const dir = execFileSync('getconf', ['DARWIN_USER_CACHE_DIR']).toString().trim();
  return fs.readdirSync(dir).filter((n) => /electron|metal|syntech/i.test(n)).map((n) => path.join(dir, n));
}
const du = (p) => { try { return `${execFileSync('du', ['-sk', p]).toString().split('\t')[0]} KB`; } catch { return '?'; } };

/* CPU seconds used so far by every process of the machine, by program name. */
function cpuTimes() {
  const m = new Map();
  try {
    for (const l of execFileSync('ps', ['-A', '-o', 'time=', '-o', 'comm=']).toString().split('\n')) {
      const x = l.trim().match(/^([\d:.]+)\s+(.*)$/);
      if (!x) continue;
      const n = path.basename(x[2]);
      m.set(n, (m.get(n) || 0) + x[1].split(':').reduce((a, v) => a * 60 + Number(v), 0));
    }
  } catch { /* only a detail of the report */ }
  return m;
}
const cpuDiff = (a, b) => !a.size || !b.size ? 'not available' : [...b].map(([n, s]) => [n, s - (a.get(n) || 0)]).filter((x) => x[1] >= 0.3)
  .sort((x, y) => y[1] - x[1]).slice(0, 9).map(([n, s]) => `${n} ${s.toFixed(1)}s`).join(' · ') || 'nothing over 0.3 s';

// ── Chromium's trace ───────────────────────────────────────────────────────
const CATS = ['toplevel', 'blink', 'blink.user_timing', 'devtools.timeline', 'cc', 'gpu', 'viz', 'skia', 'skia.gpu', 'skia.shaders', 'skia.gpu.cache',
  'gpu.angle', 'loading', 'v8.execute', 'media', 'base',
  'disabled-by-default-skia.gpu', 'disabled-by-default-skia.shaders', 'disabled-by-default-skia.gpu.cache', 'disabled-by-default-gpu.service', 'disabled-by-default-gpu.angle'];

function analyse(file, page) {
  const events = JSON.parse(fs.readFileSync(file, 'utf8')).traceEvents;
  const proc = {}, thr = {}, by = new Map();
  let start = null;
  for (const e of events) {
    if (e.name === 'process_name') proc[e.pid] = e.args.name;
    else if (e.name === 'thread_name') thr[`${e.pid}/${e.tid}`] = e.args.name;
    else if (e.name === 'diag:start') start = e;
    if (e.ph === 'X' || e.ph === 'B' || e.ph === 'E') { const k = `${e.pid}/${e.tid}`; if (!by.has(k)) by.set(k, []); by.get(k).push(e); }
  }
  console.log(`  trace: ${events.length} events, ${(fs.statSync(file).size / 1e6).toFixed(0)} MB`);
  if (!start) return console.log('  the page start is not in the trace');
  const zero = start.ts - page.mark * 1000;
  const at = (ts) => s1((ts - zero) / 1000);
  // a thread's slices → a tree
  const tree = (k) => {
    const list = by.get(k).sort((a, b) => a.ts - b.ts || (b.dur || 0) - (a.dur || 0));
    const flat = [], open = [];
    for (const e of list) {
      if (e.ph === 'X') flat.push({ n: e.name, t: e.ts, d: e.dur || 0, a: e.args, c: [] });
      else if (e.ph === 'B') open.push(e);
      else if (open.length) { const b = open.pop(); flat.push({ n: b.name, t: b.ts, d: e.ts - b.ts, a: { ...b.args, ...e.args }, c: [] }); }
    }
    flat.sort((a, b) => a.t - b.t || b.d - a.d);
    const roots = [], st = [];
    for (const s of flat) {
      while (st.length && s.t >= st[st.length - 1].t + st[st.length - 1].d) st.pop();
      (st.length ? st[st.length - 1].c : roots).push(s);
      st.push(s);
    }
    return roots;
  };
  const detail = (s) => {
    const a = s.a || {}, d = a.data || a;
    const v = a.src_func || (a.task && a.task.posted_from && a.task.posted_from.function_name) || d.functionName || d.url || d.type || d.label || '';
    return v ? ` [${String(v).slice(0, 70)}]` : '';
  };
  const show = (s, depth, min) => {
    console.log(`    ${'  '.repeat(depth)}${at(s.t)}s ${(s.d / 1000).toFixed(0)} ms  ${s.n}${detail(s)}`);
    if (depth > 13) return;
    const sum = new Map(); // many small children of the same kind are told as one line
    for (const c of s.c) { const m = sum.get(c.n) || { n: 0, d: 0 }; m.n++; m.d += c.d; sum.set(c.n, m); }
    for (const c of s.c.filter((x) => x.d > min).slice(0, 8)) show(c, depth + 1, min);
    for (const [n, m] of sum) if (m.d > min && !s.c.some((x) => x.n === n && x.d > min)) console.log(`    ${'  '.repeat(depth + 1)}(${m.n} × ${n}: ${(m.d / 1000).toFixed(0)} ms in all)`);
  };
  const T = {};
  const pick = (label, test) => { const k = [...by.keys()].find((x) => test(Number(x.split('/')[0]), thr[x])); if (k) T[label] = tree(k); else console.log(`  ${label}: not in the trace`); return k; };
  const kPage = pick('PAGE main', (p, t) => p === start.pid && t === 'CrRendererMain');
  const kComp = pick('PAGE compositor', (p, t) => p === start.pid && t === 'Compositor');
  const kGpu = pick('GPU main', (p, t) => proc[p] === 'GPU Process' && t === 'CrGpuMain');
  const kViz = pick('GPU display', (p, t) => proc[p] === 'GPU Process' && t === 'VizCompositorThread');
  for (const [name, roots] of Object.entries(T)) {
    const big = roots.filter((s) => s.d > 200e3);
    console.log(`  ${name}: ${big.length} tasks over 200 ms`);
    for (const s of big.sort((a, b) => b.d - a.d).slice(0, 7).sort((a, b) => a.t - b.t)) show(s, 0, Math.max(40e3, s.d * 0.12));
  }
  // what a thread spent its time on, by name (the outermost of nested calls with the same name)
  const byName = (roots, title, rows) => {
    const tot = new Map();
    const walk = (s, seen) => {
      if (!seen.has(s.n)) { const m = tot.get(s.n) || { n: 0, d: 0, x: 0 }; m.n++; m.d += s.d; m.x = Math.max(m.x, s.d); tot.set(s.n, m); seen = new Set(seen).add(s.n); }
      for (const c of s.c) walk(c, seen);
    };
    for (const s of roots) walk(s, new Set());
    console.log(`  ${title}, time by name:`);
    for (const [n, m] of [...tot].sort((a, b) => b[1].d - a[1].d).slice(0, rows)) if (m.d > 50e3) console.log(`    ${(m.d / 1000).toFixed(0).padStart(6)} ms  ${String(m.n).padStart(5)} ×  max ${(m.x / 1000).toFixed(0)} ms  ${n}`);
  };
  if (T['GPU main']) byName(T['GPU main'], 'GPU main', 32);
  if (T['GPU display']) byName(T['GPU display'], 'GPU display', 14);
  // every other thread that worked for more than half a second
  const others = [...by.keys()].filter((k) => ![kPage, kComp, kGpu, kViz].includes(k)).map((k) => ({ k, roots: tree(k) }))
    .map((o) => ({ ...o, ms: o.roots.reduce((a, s) => a + s.d, 0) / 1000 })).filter((o) => o.ms > 500).sort((a, b) => b.ms - a.ms).slice(0, 8);
  for (const o of others) {
    const top = o.roots.reduce((a, s) => (s.d > a.d ? s : a));
    console.log(`  other thread: ${proc[o.k.split('/')[0]]} / ${thr[o.k]}: ${o.ms.toFixed(0)} ms, longest ${top.n} ${(top.d / 1000).toFixed(0)} ms at ${at(top.t)}s`);
  }
  // who was busy when, half a second at a time
  const names = Object.keys(T), rows = [];
  for (let b = 0; b < 44; b++) {
    const a = zero + b * 500e3, z = a + 500e3;
    rows.push(names.map((n) => Math.round(100 * T[n].reduce((x, s) => x + Math.max(0, Math.min(z, s.t + s.d) - Math.max(a, s.t)), 0) / 500e3)));
  }
  while (rows.length && rows[rows.length - 1].every((x) => x < 3)) rows.pop();
  console.log(`  busy %, every 0.5 s of page time — ${names.join(' | ')}`);
  rows.forEach((r, i) => console.log(`    ${(i / 2).toFixed(1).padStart(5)}s  ${r.map((x) => String(x).padStart(4)).join('  ')}`));
}

// ── macOS `sample`: keep the branches holding the time ─────────────────────
function printSample(file, who) {
  const text = fs.readFileSync(file, 'utf8');
  const graph = text.split('Call graph:')[1]?.split('Total number in stack')[0] || '';
  const threads = graph.split(/\n(?=    \d+ Thread_)/).filter((t) => /Thread_/.test(t));
  console.log(`  sample of the ${who}: ${threads.length} threads`);
  for (const t of threads) {
    const lines = t.split('\n').filter((l) => /\d/.test(l));
    const total = Number(lines[0]?.match(/(\d+) Thread_/)?.[1] || 0);
    const main = /main-thread|CrGpuMain|CrRendererMain/i.test(lines[0] || '');
    if (!total || (!main && !/Metal|MTL|IOGPU|IOAccel|compile/i.test(t))) continue;
    console.log(`   ${lines[0].trim().slice(0, 110)}`);
    let n = 0;
    for (const l of lines.slice(1)) {
      const m = l.match(/^([\s+!:|]*)(\d+) (.*)$/);
      if (!m || Number(m[2]) < total * (main ? 0.06 : 0.2)) continue;
      console.log(`   ${m[1].replace(/[+!:|]/g, ' ').slice(4)}${m[2]} ${m[3].replace(/\s+\[0x[0-9a-f,x.]+\]/g, '').replace(/load address (0x[0-9a-f]+)/, '').slice(0, 130)}`);
      if (++n >= (main ? 90 : 25)) { console.log('   ...'); break; }
    }
  }
}

let profile = null, count = 0;
async function launch(spec) {
  const [variant, o = ''] = spec.split(':');
  const opt = new Set(o.split('+').filter(Boolean));
  if (!(variant in VARIANTS)) throw new Error(`unknown variant ${variant}`);
  dress(variant);
  // said in the report: a launch is only cold if this really worked
  const prep = [];
  const attempt = (what, f) => { try { f(); prep.push(`${what} ok`); } catch (e) { prep.push(`${what} FAILED ${e.code || e.message.slice(0, 60)}`); } };
  if (opt.has('clear')) for (const p of macCaches()) attempt(`drop ${path.basename(p)}`, () => fs.rmSync(p, { recursive: true, force: true }));
  if (opt.has('purge') && MAC) attempt('purge', () => execFileSync('sudo', ['purge']));
  if (!opt.has('keep') || !profile) profile = fs.mkdtempSync(path.join(TMP, 'p-'));
  const traceFile = path.join(TMP, `trace-${++count}.json`);
  const t0 = Date.now();
  const app = await electron.launch({
    executablePath: EXE, timeout: 120000, env: { ...process.env, SYNTECH_NO_UPDATE: '1' },
    args: [...(PACKED ? [] : [APP]), ...(process.platform === 'linux' ? ['--no-sandbox'] : []), `--user-data-dir=${profile}`,
      // from the command line, so that it is already recording when the page starts
      ...(opt.has('trace') ? [`--trace-startup=-*,${CATS.join(',')}`, `--trace-startup-file=${traceFile}`, `--trace-startup-duration=${TRACE_S}`, '--trace-startup-record-mode=record-until-full', '--trace-startup-format=json'] : [])],
  });
  try {
    app.context().setDefaultTimeout(120000);
    const page = await app.firstWindow({ timeout: 120000 });
    await page.waitForLoadState('load', { timeout: 120000 });
    const tLoad = Date.now(), cpu0 = cpuTimes();
    const samples = [];
    if (opt.has('sample') && MAC) {
      const m = await app.evaluate(({ app: a }) => a.getAppMetrics().map((x) => [x.pid, x.type]));
      for (const [pid, type] of m) if (type === 'Tab' || type === 'GPU') {
        const f = path.join(TMP, `sample-${type}-${count}.txt`);
        samples.push({ f, type, done: new Promise((r) => { spawn('sudo', ['sample', String(pid), '20', '4', '-file', f], { stdio: 'ignore' }).on('exit', r).on('error', r); }) });
      }
    }
    // the same question as verify-desktop.cjs asks at this point
    await page.waitForSelector('[data-testid="intro-video"]', { timeout: 120000 }).catch(() => {});
    const video = await page.evaluate(() => document.querySelector('[data-testid="intro-video"]')?.currentTime.toFixed(2) ?? 'gone');
    const answered = Date.now() - tLoad, cpu1 = cpuTimes();
    // the same page time for every variant, then until 3 s without a freeze
    let quiet = false;
    for (let i = 0; i < 60 && !quiet; i++) {
      await sleep(1000);
      quiet = await page.evaluate((min) => {
        const D = window.__diag, t = performance.now();
        D.flush();
        const end = Math.max(0, ...D.gaps.filter((g) => g[1] > 500).map((g) => g[0] + g[1]));
        return t >= min && t - end >= 3000;
      }, WATCH_UNTIL_MS);
    }
    const d = await page.evaluate(() => {
      window.__diag.flush();
      const lenses = [...document.querySelectorAll('.syn-glass-lens')];
      return {
        ...window.__diag, flush: undefined, mark: performance.getEntriesByName('diag:start')[0].startTime, now: performance.now(),
        end: document.documentElement.dataset.introEnd || '', lenses: lenses.length,
        refracting: lenses.filter((l) => getComputedStyle(l).backdropFilter !== 'none').length,
        maps: document.querySelectorAll('filter[id^="syn-glass-refraction"]').length,
      };
    });
    // when the last freeze over half a second was over: the app is really usable from here on
    const ready = Math.max(0, ...d.gaps.filter((g) => g[1] > 500).map((g) => g[0] + g[1]));
    const frozen = d.gaps.reduce((a, g) => a + g[1], 0);
    console.log(`\nRESULT ${spec.padEnd(18)} page answers after ${s1(answered).padStart(5)} s (video at ${video}) · READY ${quiet ? `at ${s1(ready).padStart(5)} s` : 'not reached'} · frozen ${s1(frozen).padStart(5)} s of ${s1(d.now)}, worst ${s1(Math.max(0, ...d.gaps.map((g) => g[1])))} s · launch→load ${s1(tLoad - t0)} s · ${d.lenses} lenses, ${d.refracting} refracting, ${d.maps} maps${d.cpuMaps ? ` (${d.cpuMaps} read on the CPU)` : ''}${d.gpuMaps ? ` (${d.gpuMaps} read from the GPU)` : ''}${d.end ? ` · intro ${d.end}` : ''}`);
    if (prep.length) console.log(`  before it: ${prep.join(' · ')}`);
    console.log(`  freezes (start s + length s): ${d.gaps.map((g) => `${s1(g[0])}+${s1(g[1])}`).join('  ') || 'none'}`);
    console.log(`  video: ${d.media.map((m) => `${m[0]} ${s1(m[1])}`).join(' · ')} — ${d.paint.map((m) => `${m[0]} ${s1(m[1])}`).join(' · ')}`);
    const calls = Object.entries(d.calls).filter(([, c]) => c.ms > 15).sort((a, b) => b[1].ms - a[1].ms).slice(0, 10);
    console.log(`  the page's synchronous calls: ${calls.map(([n, c]) => `${n} ${c.n}× ${c.ms.toFixed(0)} ms (max ${c.max.toFixed(0)})`).join(' · ') || 'nothing over 15 ms'}`);
    for (const s of d.slow.sort((a, b) => b[2] - a[2]).slice(0, 6)) console.log(`    slow call ${s[0]} at ${s1(s[1])}s: ${s[2]} ms — ${s[3].slice(0, 190)}`);
    for (const f of d.frames) console.log(`    long frame at ${s1(f.at)}s: ${f.ms} ms (render starts +${f.render}, style/layout +${f.layout}) ${f.scripts.join(' | ').slice(0, 220)}`);
    console.log(`  CPU of the whole machine while the page did not answer: ${cpuDiff(cpu0, cpu1)}`);
    if (count === 1) {
      const g = await app.evaluate(async ({ app: a }) => { const i = await a.getGPUInfo('complete').catch((e) => ({ err: String(e) })); return { f: a.getGPUFeatureStatus(), x: i.auxAttributes || i }; });
      console.log(`  gpu: ${g.x.glRenderer || g.x.err || '?'} · compositing ${g.f.gpu_compositing} · raster ${g.f.rasterization} · 2d canvas ${g.f['2d_canvas']} · video ${g.f.video_decode} · webgl ${g.f.webgl}`);
    }
    if (opt.has('trace')) {
      // written by itself when its time is up: complete when it ends with } and has stopped growing
      const tail = () => { const n = fs.statSync(traceFile).size, b = Buffer.alloc(Math.min(n, 16)), h = fs.openSync(traceFile, 'r'); fs.readSync(h, b, 0, b.length, n - b.length); fs.closeSync(h); return b.toString().trim().endsWith('}'); };
      for (let last = -1, i = 0; i < 90; i++) { const n = fs.existsSync(traceFile) ? fs.statSync(traceFile).size : 0; if (n && n === last && tail()) break; last = n; await sleep(1000); }
      try { analyse(traceFile, d); } catch (e) { console.log('  trace analysis failed:', e.stack.split('\n').slice(0, 3).join(' ')); }
      fs.rmSync(traceFile, { force: true });
    }
    for (const s of samples) {
      await s.done; // it reads the symbols from the live process
      try { execFileSync('sudo', ['chmod', '644', s.f]); printSample(s.f, s.type === 'GPU' ? 'GPU process' : 'page process'); } catch (e) { console.log('  no sample:', e.message.slice(0, 160)); }
    }
  } finally {
    await app.close().catch(() => {});
  }
  if (MAC) console.log(`  caches after it, outside the profile: ${macCaches().map((p) => `${path.basename(p)} ${du(p)}`).join(' · ') || 'none'} — inside: ${fs.readdirSync(profile).filter((n) => /cache/i.test(n)).map((n) => `${n} ${du(path.join(profile, n))}`).join(' · ')}`);
}

(async () => {
  console.log(`${path.basename(APP)} on ${os.platform()} ${os.release()} ${os.arch()}, ${os.cpus().length} × ${os.cpus()[0]?.model}, ${(os.totalmem() / 1e9).toFixed(0)} GB`);
  let failed = 0;
  for (const spec of PLAN) await launch(spec).catch((e) => { failed++; console.log(`\nFAILED ${spec}: ${e.stack.split('\n').slice(0, 4).join(' ')}`); });
  fs.copyFileSync(INDEX + '.orig', INDEX);
  fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
})();
