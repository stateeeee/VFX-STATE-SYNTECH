#!/usr/bin/env node
/* The Lab and the Gemini panel never lose work and never report a success that did not happen: one check (or a
 * few) per finding LAB-01 … LAB-12 of the audit, plus Save with the Lab open (UI-03). Every "FIX" line fails on
 * the code before the fixes.
 *
 * Two halves, which can run at the same time (each has its own browser and its own files):
 *   PART=lab      exports and the source / chain lock (01, 07, 08), a photo's MP4 on a slow chain (photo), saved chains (03), Save, panels kept (02),
 *                 camera / microphone lost (06), bad files (09, 10), a video without a duration (11)
 *   PART=gemini   the panel, with /api/gemini/* answered here (no key, no quota): the Agent and the lock (01), its
 *                 undo (02, 05), a source changed during a run (04), Forget key (12)
 * Neither = both, one after the other.
 *
 *   BASE=http://localhost:3000 NODE_PATH=/opt/node22/lib/node_modules node tools/verify/verify-fixes-lab.cjs [scratch-dir]
 *
 * BASE must be the dev server (`npm run dev`; DISABLE_HMR=true if files change meanwhile). ONLY=03,06 runs those.
 */
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = process.env.BASE || 'http://localhost:3000';
const PART = process.env.PART || '';
const ONLY = (process.env.ONLY || '').split(',').map((s) => s.trim()).filter(Boolean);
const DIR = process.argv[2] ? path.resolve(process.argv[2]) : fs.mkdtempSync(path.join(os.tmpdir(), 'syn-fixes-lab-'));
fs.mkdirSync(DIR, { recursive: true });
const ARGS = [
  '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
];

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (ok) pass++; else fail++;
  return ok;
};
const T0 = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const step = async (id, title, fn) => {
  if (ONLY.length && !ONLY.includes(id)) return;
  console.log(`\n── ${id}: ${title}  (t+${Math.round((Date.now() - T0) / 1000)}s)`);
  try { await fn(); } catch (e) { check(`${id} ran to its end`, false, String(e.message).split('\n')[0]); }
};

/* ── files ── */
const file = (n) => path.join(DIR, n);
const ff = (args) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args], { maxBuffer: 1 << 28 });
const video = (name, color, sec) => {
  if (!fs.existsSync(file(name))) ff(['-f', 'lavfi', '-i', `testsrc2=s=320x180:r=5:d=${sec}`, '-f', 'lavfi', '-i', `sine=f=330:d=${sec}`,
    '-vf', `drawbox=x=0:y=0:w=80:h=180:color=${color}:t=fill`, '-c:v', 'libvpx', '-b:v', '600k', '-c:a', 'libopus', '-shortest', file(name)]);
  return file(name);
};
function fixtures() {
  const A = video('clip-a.webm', 'red', 2), B = video('clip-b.webm', 'blue', 1);
  const live = file('no-duration.webm'); // written to a pipe, as a browser recording is: no duration in the header (and too long for the browser to read ahead to its end)
  if (!fs.existsSync(live)) fs.writeFileSync(live, execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=2', '-f', 'lavfi', '-i', 'sine=f=330', '-t', '40', '-c:v', 'libvpx', '-b:v', '600k', '-c:a', 'libopus', '-f', 'webm', '-live', '1', 'pipe:1'], { maxBuffer: 1 << 28 }));
  fs.writeFileSync(file('broken.mp4'), Buffer.alloc(4000, 7));
  fs.writeFileSync(file('broken.mp3'), Buffer.alloc(4000, 7));
  return { A, B, live, broken: file('broken.mp4'), brokenAudio: file('broken.mp3') };
}
const probe = (f) => {
  try {
    const o = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,nb_read_frames:format=duration', '-of', 'json', f]).toString());
    return { sec: Number(o.format.duration), frames: Number((o.streams.find((s) => s.codec_type === 'video') || {}).nb_read_frames) };
  } catch (e) { return { sec: 0, frames: 0, error: String(e.message).slice(0, 80) }; }
};

/* ── page ── */
const q = (id) => `[data-testid="${id}"]`;
const click = (page, id) => page.evaluate((s) => { const el = document.querySelector(s); if (!el) throw new Error(`missing ${s}`); el.click(); }, q(id));
const has = (page, id) => page.evaluate((s) => !!document.querySelector(s), q(id));
const text = (page, id) => page.evaluate((s) => (document.querySelector(s)?.textContent || '').trim(), q(id));
const until = async (page, fn, arg, ms = 20000) => {
  for (const t = Date.now(); Date.now() - t < ms; await sleep(150)) { if (await page.evaluate(fn, arg).catch(() => false)) return true; }
  return false;
};
const type = (page, id, value) => page.evaluate(([s, v]) => {
  const el = document.querySelector(s);
  if (!el) throw new Error(`missing ${s}`);
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, [q(id), value]);
/** every message the Lab shows now, wherever it is */
const said = (page) => page.evaluate(() => ['chain-note', 'chain-error', 'lab-away-note'].map((t) => document.querySelector(`[data-testid="${t}"]`)?.textContent || '').join(' · '));
/** waits for a message: a toast may be short, so it is polled */
const saw = async (page, re, ms = 6000) => {
  let last = '';
  for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) { const s = await said(page); if (s.replace(/[ ·]/g, '')) last = s; if (re.test(s)) return { ok: true, last: s }; }
  return { ok: false, last };
};
const chainNow = (page) => page.evaluate(() => window.__synLabDebug.chain().join(','));
const linked = (page, ids) => until(page, (ids) => { const l = window.__synLabDebug.links(); return window.__synLabDebug.chain().join() === ids.join() && ids.every((i) => l[i] === 'ready'); }, ids, 90000);
const removeNode = (page, id) => page.evaluate((s) => {
  const x = [...document.querySelectorAll(`${s} text`)].find((t) => t.textContent.trim() === '✕');
  if (!x) throw new Error(`no ✕ on ${s}`);
  x.parentNode.dispatchEvent(new MouseEvent('click', { bubbles: true }));
}, q(`nodal-node-${id}`));
const addNode = async (page, id) => {
  if (await has(page, `nodal-node-${id}`)) { await removeNode(page, id); await sleep(300); } // left in the graph without a wire
  await click(page, 'nodal-add'); await page.waitForSelector(q(`nodal-add-${id}`), { state: 'attached' }); await click(page, `nodal-add-${id}`);
};
const getParam = (page, id, key) => page.evaluate(([id, key]) => window.__synLabDebug.api(id).params().find((p) => p.key === key)?.value, [id, key]);
/** moves one plain number of the effect's panel away from its value; returns its key and the new value */
const moveParam = (page, id, skip = []) => page.evaluate(([id, skip]) => {
  const api = window.__synLabDebug.api(id);
  for (const p of window.__synLabDebug.lab.chainState().params.filter((x) => x.key.startsWith(`${id}.`) && x.type === 'number' && !x.locked)) {
    const key = p.key.slice(id.length + 1);
    if (skip.includes(key)) continue;
    const want = p.value > (p.min + p.max) / 2 ? p.min : p.max;
    if (!api.setParam(key, want)) continue;
    const got = api.params().find((x) => x.key === key)?.value;
    if (got !== p.value) return { key, was: p.value, now: got };
  }
  throw new Error(`no parameter to move on ${id}`);
}, [id, skip]);

async function open(browser, chain, seed, before) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true, permissions: ['camera', 'microphone'] });
  if (before) await before(ctx); // before the first request: the app checks a stored key as it opens
  const page = await ctx.newPage();
  page.errors = [];
  page.saved = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('crash', () => check('the browser page stayed up (headless Chrome can crash with two effects on software GL: run again)', false));
  page.on('download', (d) => { const p = file(`${PART || 'all'}-${page.saved.length}-${d.suggestedFilename()}`); page.saved.push(d.saveAs(p).then(() => p)); });
  await page.addInitScript(([chain, seed]) => {
    window.__synExportNoPicker = true;
    // every camera / microphone stream handed out, so that a test can unplug it
    const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.__streams = [];
    navigator.mediaDevices.getUserMedia = async (c) => { const s = await gum(c); window.__streams.push(s); return s; };
    window.__unplug = (kind) => window.__streams.forEach((s) => s.getTracks().filter((t) => t.kind === kind && t.readyState === 'live').forEach((t) => { t.stop(); t.dispatchEvent(new Event('ended')); }));
    if (window.top !== window || sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    const wires = { IN: chain[0] };
    chain.forEach((id, i) => { wires[id] = chain[i + 1] || 'OUT'; });
    localStorage.setItem('syntech.composition.v3', JSON.stringify({ nodes: chain, wires }));
    for (const [k, v] of Object.entries(seed || {})) localStorage.setItem(k, v);
  }, [chain, seed]);
  await page.goto(`${BASE}/?labdebug`);
  await page.waitForSelector(q('effect-card-bokeh'), { timeout: 60000 });
  return page;
}
async function openLab(page, clip, chain) {
  await page.setInputFiles(q('source-file'), clip);
  await page.waitForSelector(q('hero-video'), { timeout: 15000 });
  await click(page, 'nav-ailab');
  await page.waitForSelector(q('chain-lab'), { timeout: 30000 });
  if (!(await linked(page, chain))) throw new Error(`the chain ${chain} did not link`);
  await until(page, () => window.__synLabDebug.inputVideo().readyState >= 2, null);
}
const idle = (page, ms) => until(page, () => !/STOP|WRITING|RENDER|PREPAR|\d ?%/i.test(document.querySelector('[data-testid="lab-export-mp4"]')?.textContent || ''), null, ms);
const setSource = async (page, clip) => {
  const was = await page.evaluate(() => window.__synLabDebug.inputVideo().src);
  await page.setInputFiles(q('source-file'), clip);
  return until(page, (was) => { const v = window.__synLabDebug.inputVideo(); return v.src !== was && v.readyState >= 2; }, was, 20000);
};
/** ANALOG's page stops answering in the middle of a frame (so an export waits there) until `on` is false */
const hold = (page, on) => page.evaluate((on) => {
  const w = document.querySelector('[data-testid="lab-frame-analog"]').contentWindow;
  const fx = w.SynFx;
  if (!fx.__held) {
    const frame = fx.frame;
    fx.__held = true;
    fx.frame = async (...a) => { while (w.__hold) await new Promise((r) => setTimeout(r, 50)); return frame.apply(fx, a); };
  }
  w.__hold = on;
}, on);
/** starts EXPORT MP4 and stops it from advancing once it renders */
const exportHeld = async (page) => {
  await hold(page, false);
  await startExport(page);
  if (!(await rendering(page))) throw new Error('the export did not render');
  await hold(page, true);
};
const rendering = (page) => until(page, () => /[1-9]\d* ?%/.test(document.querySelector('[data-testid="lab-export-mp4"]')?.textContent || ''), null, 120000);
/** a node still busy with the frame of a stopped export refuses the next one for a moment ("try again"): so does this */
const startExport = async (page) => {
  for (let i = 0; i < 8; i++) {
    await click(page, 'lab-export-mp4');
    if (await until(page, () => /%/.test(document.querySelector('[data-testid="lab-export-mp4"]')?.textContent || ''), null, 2500)) return;
  }
  throw new Error(`the export did not start: ${await said(page)}`);
};

async function partLab(browser, F) {
  const CHAIN = ['analog', 'bokeh'];
  const other = { v: 2, name: 'other', chain: ['bokeh'], settings: {}, savedAt: 5 };
  const page = await open(browser, CHAIN, { 'syntech.chainPresets': JSON.stringify([other]) });
  await openLab(page, F.A, CHAIN);

  await step('01', 'an export owns the source and the chain (01, 07, 08)', async () => {
    const files = page.saved.length;
    await exportHeld(page);
    const src = await page.evaluate(() => window.__synLabDebug.inputVideo().src);
    await page.setInputFiles(q('source-file'), F.B);
    let m = await saw(page, /Export running: stop it first/);
    await sleep(800);
    check('FIX 01  another source during an export is refused with a message', m.ok, m.last);
    check('FIX 01  INPUT and the node graph still say the first clip',
      (await page.evaluate(() => window.__synLabDebug.inputVideo().src)) === src && /clip-a/.test(await text(page, 'nodal-input')), `graph "${await text(page, 'nodal-input')}"`);
    await sleep(1000);
    if (!(await has(page, 'preset-load-other'))) await click(page, 'lab-open-chain');
    await page.waitForSelector(q('preset-load-other'), { state: 'attached', timeout: 5000 });
    await click(page, 'preset-load-other');
    await sleep(900);
    check('FIX 07  a saved chain is not loaded during an export', (await chainNow(page)) === CHAIN.join(','), await chainNow(page));
    if (await has(page, 'nodal-node-analog')) await removeNode(page, 'analog');
    await sleep(900);
    check('FIX 08  a node cannot leave during an export, and the graph shows it again',
      (await has(page, 'lab-frame-analog')) && (await has(page, 'wire-analog')) && (await chainNow(page)) === CHAIN.join(','), await chainNow(page));
    await hold(page, false).catch(() => {}); // the old code has removed the node
    const t = Date.now();
    await idle(page, 90000);
    console.log(`INFO  the rest of it took ${((Date.now() - t) / 1000).toFixed(0)} s`);
    await sleep(500);
    const f = page.saved.length > files ? probe(await page.saved[files]) : null;
    check('FIX 01  the export ends with the whole first clip', !!f && Math.abs(f.sec - 2) < 0.2 && Math.abs(f.frames - 10) <= 1, f ? `${f.sec.toFixed(2)} s, ${f.frames} frames` : `no file; ${await said(page)}`);
  });
  if (!(await idle(page, 100))) { await click(page, 'lab-export-mp4'); await idle(page, 15000); }
  if ((await chainNow(page)) !== CHAIN.join(',')) throw new Error(`the export left the chain ${await chainNow(page)}: nothing after it can be checked (ONLY=02,03,… runs the rest)`);

  await step('08', 'STOP always works; a node that goes away ends the export', async () => {
    const files = page.saved.length;
    await exportHeld(page);
    await sleep(500);
    await click(page, 'lab-export-mp4');
    check('FIX 01  STOP ends an export whose node never answers', await idle(page, 9000), await text(page, 'lab-export-mp4'));
    check('01  a stopped export saves nothing', page.saved.length === files);
    await exportHeld(page);
    await page.evaluate(() => document.querySelector('[data-testid="lab-frame-analog"]').contentWindow.location.reload());
    const m = await saw(page, /closed or reloaded/i, 12000);
    check('FIX 08  a node whose page reloads ends the export with its name, and no file', m.ok && (await idle(page, 9000)) && page.saved.length === files, m.last);
    await linked(page, CHAIN);
  });

  await step('photo', 'EXPORT MP4 of a photo on a slow chain', async () => {
    const photo = file('photo.png');
    if (!fs.existsSync(photo)) execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360', '-frames:v', '1', photo]);
    const p2 = await open(browser, ['analog'], {});
    try {
      await p2.setInputFiles(q('source-file'), photo);
      await sleep(1500);
      await click(p2, 'nav-ailab');
      if (!(await linked(p2, ['analog']))) throw new Error('the chain did not link');
      await sleep(1000);
      // ANALOG answers in a fixed time with a plain picture: 5 frames a second, asked for 30
      await p2.evaluate(() => {
        const fx = document.querySelector('[data-testid="lab-frame-analog"]').contentWindow.SynFx;
        window.__drawn = 0;
        fx.frame = async (input) => {
          if (window.__mute) await new Promise(() => {});
          await new Promise((r) => setTimeout(r, 200));
          const c = window.__pic || (window.__pic = document.createElement('canvas'));
          if (c.width !== input.width) { c.width = input.width; c.height = input.height; }
          const g = c.getContext('2d'); g.fillStyle = `hsl(${(window.__drawn++ * 7) % 360} 80% 50%)`; g.fillRect(0, 0, c.width, c.height);
          return { canvas: c };
        };
      });
      const run = async (ms) => {
        const n = p2.saved.length, d = await p2.evaluate(() => window.__drawn);
        await click(p2, 'lab-export-mp4');
        if (!(await until(p2, (d) => window.__drawn > d + 2, d, 30000))) throw new Error(`the export did not start: ${await said(p2)}`);
        await sleep(ms);
        return { n, d };
      };
      let r = await run(1500);
      await click(p2, 'lab-export-mp4');
      let m = await saw(p2, /photo\S*\.mp4 · /, 90000);
      await idle(p2, 5000);
      let f = p2.saved.length > r.n ? probe(await p2.saved[r.n]) : { frames: 0 };
      const drawn = (await p2.evaluate(() => window.__drawn)) - r.d;
      check('01  STOP on a slow chain: every frame of the file is really drawn', f.frames > 30 && drawn >= f.frames && /✓/.test(m.last), `${f.frames} frames in the file, ${drawn} drawn · ${m.last}`);
      r = await run(1000);
      await p2.evaluate(() => { window.__mute = true; });
      await click(p2, 'lab-export-mp4');
      m = await saw(p2, /did not answer/, 60000);
      f = p2.saved.length > r.n ? probe(await p2.saved[r.n]) : { frames: 0 };
      check('01  a chain that stops answering: the file is saved, and the message says its end is a still picture', m.ok && /⚠/.test(m.last) && f.frames > 0 && (await idle(p2, 5000)), `${f.frames} frames · ${m.last}`);
    } finally { await p2.context().close(); }
  });

  await step('02', 'a panel comes back with its effect', async () => {
    const own = await page.evaluate(() => localStorage.getItem('syntech.effectSettings.analog'));
    const p = await moveParam(page, 'analog');
    await removeNode(page, 'analog');
    if (!(await linked(page, ['bokeh']))) throw new Error('analog did not leave');
    await addNode(page, 'analog');
    if (!(await linked(page, ['bokeh', 'analog']))) throw new Error('analog did not come back');
    await sleep(600);
    const v = await getParam(page, 'analog', p.key);
    check('FIX 02  an effect removed and added again keeps its panel', v === p.now, `${p.key}: ${p.was} → ${p.now}, back with ${v}`);
    check('02  the standalone effect\'s own save is untouched', (await page.evaluate(() => localStorage.getItem('syntech.effectSettings.analog'))) === own);
  });

  await step('UI-03', 'Save with the Lab open', async () => {
    await page.evaluate(() => { localStorage.removeItem('syntech.session'); document.activeElement?.blur?.(); });
    if (await has(page, 'preset-name')) await click(page, 'lab-save-chain');
    const before = await page.evaluate(() => JSON.stringify(Object.entries(localStorage)));
    await click(page, 'nav-save');
    check('FIX UI-03  Save opens SAVE VFX CHAIN with the name field ready', await until(page, () => document.activeElement?.getAttribute('data-testid') === 'preset-name', null, 3000));
    check('UI-03  and writes nothing by itself', (await page.evaluate(() => JSON.stringify(Object.entries(localStorage)))) === before);
  });

  await step('03', 'saved chains', async () => {
    const list = () => page.evaluate(() => { try { return JSON.parse(localStorage.getItem('syntech.chainPresets')); } catch { return null; } });
    if (!(await has(page, 'preset-name'))) await click(page, 'lab-save-chain');
    const save = async (name) => { if (!(await has(page, 'preset-name'))) await click(page, 'lab-save-chain'); await page.waitForSelector(q('preset-name'), { state: 'attached' }); await type(page, 'preset-name', name); await sleep(200); await click(page, 'preset-save'); await sleep(500); };
    // the storage is full
    await page.evaluate(() => { const set = Storage.prototype.setItem; window.__set = set; Storage.prototype.setItem = function (k, v) { if (k === 'syntech.chainPresets') throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v); }; });
    await save('no room');
    const [note, err, kept] = [await said(page), await text(page, 'preset-save-error'), await page.evaluate(() => document.querySelector('[data-testid="preset-name"]')?.value)];
    check('FIX 03  a full storage: no success message, the pane says so and keeps the name', !/saved to Projects/i.test(note) && /not saved/i.test(err) && kept === 'no room', `note "${note}" · pane "${err}" · name "${kept}"`);
    await page.evaluate(() => { Storage.prototype.setItem = window.__set; });
    await save('no room');
    check('03  then it saves', !!(await list())?.some((x) => x.name === 'no room') && !!(await list())?.some((x) => x.name === 'other'));
    // the same name again
    const old = (await list()).find((x) => x.name === 'other');
    await save('other');
    check('FIX 03  a name already used is asked about, nothing written yet', (await has(page, 'preset-replace-ask')) && JSON.stringify((await list()).find((x) => x.name === 'other')) === JSON.stringify(old), await text(page, 'preset-replace-ask'));
    await page.screenshot({ path: file('replace-ask.png'), timeout: 60000 }).catch(() => {});
    if (await has(page, 'preset-replace')) {
      await click(page, 'preset-replace-cancel');
      await sleep(200);
      check('03  CANCEL leaves the saved chain', !(await has(page, 'preset-replace-ask')) && (await list()).find((x) => x.name === 'other').savedAt === old.savedAt);
      await click(page, 'preset-save');
      await sleep(200);
      await click(page, 'preset-replace');
      await sleep(400);
      check('03  REPLACE writes it once', (await list()).filter((x) => x.name === 'other').length === 1 && (await list()).find((x) => x.name === 'other').savedAt > old.savedAt);
    }
    // a damaged list
    const damaged = '[{"v":2,"name":"mine","chain":["ana';
    await page.evaluate((s) => localStorage.setItem('syntech.chainPresets', s), damaged);
    await save('after');
    check('FIX 03  a damaged list is put aside before the first write over it',
      (await page.evaluate(() => localStorage.getItem('syntech.chainPresets.damaged'))) === damaged && !!(await list())?.some((x) => x.name === 'after'));
  });

  await step('09', 'an audio file that does not play', async () => {
    await page.setInputFiles(q('audio-file'), F.brokenAudio);
    await saw(page, /Audio file/);
    await sleep(500);
    const a = await page.evaluate(() => { const e = window.__synLabDebug.audio; return { mode: e.mode, clip: !!e.clipEl, file: !!e.fileEl }; });
    // Clip was on: either the engine is off, or Clip really came back (its element is connected)
    check('FIX 09  the audio is off or back on Clip, never "on" with nothing connected', a.mode === 'off' || (a.mode === 'clip' && a.clip), JSON.stringify(a));
  });

  await step('10', 'a source that does not open', async () => {
    await page.setInputFiles(q('source-file'), F.broken);
    await sleep(2500);
    const s = await page.evaluate(() => ({ kind: window.__synLabDebug.lab.sourceKind(), src: window.__synLabDebug.inputVideo().getAttribute('src') || '' }));
    check('FIX 10  INPUT is empty, not half switched', s.kind === 'none' && !s.src, `${s.kind} · ${s.src || 'no src'} · ${await said(page)}`);
    check('10  the next file loads', await setSource(page, F.B));
  });

  await step('11', 'a video without a duration in its header', async () => {
    const files = page.saved.length;
    // played to its end once, the browser knows the duration: the clip is stopped as soon as it plays
    await page.evaluate(() => window.__synLabDebug.inputVideo().addEventListener('playing', (e) => e.target.pause(), { once: true }));
    if (!(await setSource(page, F.live))) throw new Error('it did not load');
    const dur = await page.evaluate(() => String(window.__synLabDebug.inputVideo().duration));
    await click(page, 'lab-export-mp4');
    const on = await rendering(page);
    check('FIX 11  it is exported', dur === 'Infinity' && on, `browser says ${dur}; ${await text(page, 'lab-export-mp4')} ${await said(page)}`);
    if (process.env.FULL) { // 80 frames: minutes without a graphics card
      await idle(page, 400000);
      await sleep(500);
      const f = page.saved.length > files ? probe(await page.saved[files]) : null;
      check('11  and whole', !!f && Math.abs(f.sec - 40) < 1 && Math.abs(f.frames - 80) <= 1, f ? `${f.sec.toFixed(2)} s, ${f.frames} frames` : `no file; ${await said(page)}`);
    } else if (on) await click(page, 'lab-export-mp4');
    await idle(page, 15000);
  });

  await step('06', 'a camera or a microphone unplugged', async () => {
    await setSource(page, F.B);
    await click(page, 'audio-toggle');
    if (!(await until(page, () => window.__synLabDebug.audio.mode === 'mic', null, 8000))) throw new Error('the microphone did not start');
    await page.evaluate(() => window.__unplug('audio'));
    let m = await saw(page, /Microphone disconnected/);
    check('FIX 06  microphone: a message, and the input is no longer the mic', m.ok && (await page.evaluate(() => window.__synLabDebug.audio.mode)) !== 'mic', m.last);
    await click(page, 'lab-webcam');
    if (!(await until(page, () => window.__synLabDebug.lab.sourceKind() === 'webcam', null, 10000))) throw new Error('the webcam did not start');
    await sleep(1500);
    const files = page.saved.length;
    await click(page, 'lab-export-mp4');
    // a take renders at 1920 px or more: slow without a graphics card, so everything here is awaited, not timed
    const lit = await until(page, () => /0:0[2-9]|0:[1-9]\d/.test(document.querySelector('[data-testid="lab-export-mp4"]')?.textContent || ''), null, 150000);
    await page.evaluate(() => window.__unplug('video'));
    m = await saw(page, /Webcam disconnected/, 90000);
    check('FIX 06  webcam: a message, and INPUT leaves the camera', m.ok && (await page.evaluate(() => window.__synLabDebug.lab.sourceKind())) !== 'webcam', m.last);
    for (const t = Date.now(); page.saved.length === files && Date.now() - t < 20000; await sleep(200));
    const f = page.saved.length > files ? probe(await page.saved[files]) : null;
    check('FIX 06  the take that was running is saved', lit && !!f && f.frames > 0, f ? `${f.sec.toFixed(2)} s, ${f.frames} frames` : `no file; ${await said(page)}`);
  });
  check('no page error', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await page.context().close();
}

/* ── the Gemini panel ── */
const MODEL = 'gemini-4-hydrogen';
async function partGemini(browser, F) {
  const CHAIN = ['analog'];
  /** what the "server" answers: the Agent's next results, and how long it takes */
  const api = { agent: [], delay: 0, asked: 0 };
  const answer = async (route) => {
    const u = route.request().url();
    const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
    if (u.endsWith('/status')) return json({ serverKey: false, model: MODEL });
    if (u.endsWith('/key')) return json({ active: true, model: MODEL, source: 'browser' });
    if (u.endsWith('/models')) return json({ models: [{ id: MODEL, name: 'Test', description: '', inputTokenLimit: null, efforts: ['high'], defaultEffort: 'high', free: 'yes', note: '', known: true, locked: false, listed: true }], recommended: MODEL, source: 'google' });
    if (u.endsWith('/upload')) return json({ fileUri: 'https://generativelanguage.googleapis.com/v1beta/files/test', mimeType: 'video/webm', name: 'files/test', expiresAt: new Date(Date.now() + 47 * 3600e3).toISOString() });
    if (u.endsWith('/art-director')) return json({ read: { subject: 's', setting: 's', mood: 'm', palette: ['red', 'blue', 'white'], motion: 'm', music: null }, proposals: [{ title: 'T', chain: ['quadtree'], why: 'w', audioIdea: 'a' }] });
    if (u.endsWith('/agent')) { api.asked++; await sleep(api.delay); return json(api.agent.shift() || { plan: { summary: 'nothing', params: [], routes: [], cues: [] }, dropped: [] }); }
    return json({});
  };
  const page = await open(browser, CHAIN, { 'syntech.geminiKey': 'MOCKKEY' }, (ctx) => ctx.route('**/api/gemini/**', answer));
  await openLab(page, F.A, CHAIN);
  const role = async (r, run) => { if (!(await page.locator(q(run)).isVisible().catch(() => false))) await click(page, `nav-gemini-${r}`); await page.waitForSelector(q(run), { timeout: 20000 }); };
  const agentRun = async () => {
    await until(page, (s) => { const b = document.querySelector(s); return !!b && !b.disabled; }, q('ai-agent-run'), 30000);
    const n = api.asked;
    await click(page, 'ai-agent-run');
    let again = false;
    for (const t = Date.now(); api.asked === n && Date.now() - t < 60000; await sleep(100)) {
      if (again || Date.now() - t < 10000 || (await page.evaluate(() => !!document.querySelector('.animate-spin')))) continue;
      again = true; // a click on a busy page can be lost (verify-gemini.cjs does the same)
      await click(page, 'ai-agent-run');
    }
    if (api.asked === n) throw new Error(`the Agent was not asked (run ${n + 1}): "${await text(page, 'ai-agent-error')}" ${await text(page, 'ai-agent-export')}`);
  };
  const rest = (ms = 60000) => until(page, (s) => { const b = document.querySelector(s); return !!b && !b.disabled && !document.querySelector('.animate-spin'); }, q('ai-agent-run'), ms);
  const plan = (params) => ({ plan: { summary: 'test plan', params, routes: [], cues: [] }, dropped: [] });
  await until(page, () => /^active$/i.test(document.querySelector('[data-testid="ai-status"]')?.textContent.trim() || ''), null, 15000);

  await step('01', 'the panel and a running export', async () => {
    await role('art_director', 'ai-ad-run');
    await click(page, 'ai-ad-run');
    await page.waitForSelector(q('ai-ad-apply-0'), { state: 'attached', timeout: 60000 });
    await exportHeld(page);
    await click(page, 'ai-ad-apply-0');
    await sleep(700);
    check('FIX 01  "Use this chain" during an export: refused in the panel, chain unchanged', (await chainNow(page)) === 'analog' && /Export running/.test(await text(page, 'ai-ad-error')), `${await chainNow(page)} · "${await text(page, 'ai-ad-error')}"`);
    await role('agent', 'ai-agent-run');
    await type(page, 'ai-agent-intent', 'keep these words').catch(() => {});
    const asked = api.asked;
    if (!(await page.evaluate((s) => document.querySelector(s).disabled, q('ai-agent-run')))) await click(page, 'ai-agent-run');
    await sleep(1500);
    check('FIX 01  the Agent does not start: nothing sent, what was typed stays', api.asked === asked && !(await page.evaluate(() => !!document.querySelector('.animate-spin'))) && (await page.evaluate((s) => document.querySelector(s)?.value, q('ai-agent-intent'))) === 'keep these words', await text(page, 'ai-agent-export'));
    await click(page, 'lab-export-mp4');
    await hold(page, false);
    await idle(page, 30000);
    check('01  Run comes back after the export', await rest(20000));
    await type(page, 'ai-agent-intent', '');
  });

  await role('agent', 'ai-agent-run');
  await step('02', 'the Agent changes the chain, Undo puts it back as it was', async () => {
    const p = await moveParam(page, 'analog');
    const own = await page.evaluate(() => window.__synLabDebug.api('analog').getSettings());
    api.agent = [{ ...plan([]), chain: ['quadtree'] }, plan([])];
    await agentRun();
    if (!(await linked(page, ['quadtree']))) throw new Error('the Agent did not change the chain');
    await rest(90000);
    await click(page, 'ai-agent-undo');
    if (!(await linked(page, CHAIN))) throw new Error('the chain did not come back');
    await rest();
    const now = await page.evaluate(() => window.__synLabDebug.api('analog').getSettings());
    check('FIX 02  Undo: the first chain, with its panel as it was', JSON.stringify(now) === JSON.stringify(own), `${p.key}: ${p.was} → ${p.now}, back with ${await getParam(page, 'analog', p.key)}`);
  });

  await step('04', 'another source during a run', async () => {
    const p = await page.evaluate(() => { const x = window.__synLabDebug.lab.chainState().params.find((y) => y.type === 'number' && !y.locked); return { key: x.key, value: x.value, to: x.value > (x.min + x.max) / 2 ? x.min : x.max }; });
    api.agent = [plan([{ key: p.key, value: p.to }])];
    api.delay = 5000;
    await agentRun();
    await setSource(page, F.B);
    await sleep(5500);
    await rest();
    api.delay = 0;
    api.agent = [];
    const v = await getParam(page, 'analog', p.key.slice(7));
    check('FIX 04  the plan made for the first clip is not applied to the second', v === p.value && /source changed/i.test(await text(page, 'ai-agent-error')), `${p.key} ${v} (was ${p.value}) · "${await text(page, 'ai-agent-error')}"`);
  });

  await step('05', 'an Undo whose effect is gone does not block the ones below', async () => {
    // run 1 on analog; run 2 only on quadtree, added after it; then quadtree leaves
    const pick = (id) => page.evaluate((id) => { const x = window.__synLabDebug.lab.chainState().params.find((y) => y.key.startsWith(`${id}.`) && y.type === 'number' && !y.locked); return { key: x.key, value: x.value, to: x.value > (x.min + x.max) / 2 ? x.min : x.max }; }, id);
    const a = await pick('analog');
    api.agent = [plan([{ key: a.key, value: a.to }])];
    await agentRun(); await rest();
    await addNode(page, 'quadtree');
    if (!(await linked(page, ['analog', 'quadtree']))) throw new Error('quadtree did not link');
    const b = await pick('quadtree');
    api.agent = [plan([{ key: b.key, value: b.to }])];
    await agentRun(); await rest();
    await removeNode(page, 'quadtree');
    if (!(await linked(page, CHAIN))) throw new Error('quadtree did not leave');
    await click(page, 'ai-agent-undo');
    await sleep(700);
    const msg = await text(page, 'ai-agent-error');
    check('FIX 05  the message says what is gone, not that an export runs', /left the chain/i.test(msg) && !/export/i.test(msg), msg);
    await rest();
    if (await has(page, 'ai-agent-undo')) await page.evaluate((s) => document.querySelector(s).click(), q('ai-agent-undo'));
    await sleep(700);
    check('FIX 05  the run below it can still be undone', (await getParam(page, 'analog', a.key.slice(7))) === a.value, `${a.key} ${await getParam(page, 'analog', a.key.slice(7))} (was ${a.value})`);
  });

  await step('12', 'Forget key', async () => {
    await page.evaluate(() => localStorage.setItem('syntech.geminiFiles', '{"fp|clip.webm|1|1":{"fileUri":"x"}}'));
    if (!(await has(page, 'ai-key-forget'))) await click(page, 'nav-gemini-agent'); // the rail closes the role: the key card
    await page.waitForSelector(q('ai-key-forget'), { timeout: 10000 });
    await click(page, 'ai-key-forget');
    await sleep(800);
    check('FIX 12  the key and the list of sent clips are gone', await page.evaluate(() => localStorage.getItem('syntech.geminiKey') === null && localStorage.getItem('syntech.geminiFiles') === null));
    check('FIX 12  one line says when Google drops the clips', /48 hours/.test(await text(page, 'ai-key-forgot')), await text(page, 'ai-key-forgot'));
    await page.screenshot({ path: file('forgot.png'), timeout: 60000 }).catch(() => {});
  });
  check('no page error', page.errors.length === 0, page.errors.slice(0, 3).join(' | '));
  await page.context().close();
}

(async () => {
  const F = fixtures();
  const browser = await chromium.launch({ args: ARGS });
  try {
    if (PART !== 'gemini') await partLab(browser, F).catch((e) => check('PART lab ran to its end', false, e.message.split('\n')[0]));
    if (PART !== 'lab') await partGemini(browser, F).catch((e) => check('PART gemini ran to its end', false, e.message.split('\n')[0]));
  } finally {
    await browser.close();
  }
  console.log(`\n${pass} PASS · ${fail} FAIL  (${Math.round((Date.now() - T0) / 1000)} s)`);
  process.exit(fail ? 1 : 0);
})();
