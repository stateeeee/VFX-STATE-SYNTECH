/*
 * Regression test of the audited fixes in BOKEH, ANALOG and ANAMORPHIC LAB (FXA-01…29, without FXA-26).
 * Needs the dev server and ffmpeg. About a minute and a half.
 * Run: BASE=http://localhost:3000 NODE_PATH=/opt/node22/lib/node_modules node tools/verify/verify-fixes-group-a.cjs
 * OVERRIDE=<dir with bokeh.html / analog.html / anamorphic_lab.html> tests those files instead (to see the old code fail).
 * ONLY=bokeh|analog|anamorphic_lab runs one effect.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const BASE = (process.env.BASE || 'http://localhost:3000').replace(/\/$/, '');
const OVERRIDE = process.env.OVERRIDE || '';
const ONLY = process.env.ONLY || '';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'syn-ga-'));
const ff = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
ff(['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30', '-t', '3', '-c:v', 'libvpx', path.join(TMP, 'a.webm')]);
ff(['-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30', '-t', '3', '-c:v', 'libvpx', path.join(TMP, 'b.webm')]);
ff(['-f', 'lavfi', '-i', 'testsrc2=size=320x180', '-frames:v', '1', path.join(TMP, 'pic.png')]);
ff(['-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '2', '-c:a', 'libopus', path.join(TMP, 'sound.webm')]);
fs.writeFileSync(path.join(TMP, 'bad.bin'), Buffer.from('this is neither a video nor an image'));
const FILES = {
  a: ['a.webm', 'video/webm'], b: ['b.webm', 'video/webm'], pic: ['pic.png', 'image/png'],
  badimg: ['bad.bin', 'image/heic'], badvid: ['bad.bin', 'video/quicktime'], text: ['bad.bin', 'text/plain'],
  notype: ['a.webm', ''], soundonly: ['sound.webm', 'video/webm'],
};
const NAMES = { badimg: 'bad.heic', badvid: 'bad.mov', text: 'notes.txt', notype: 'clip.mkv' };
const b64 = {};
for (const k in FILES) b64[k] = fs.readFileSync(path.join(TMP, FILES[k][0])).toString('base64');

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) pass++; else fail++;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (ok || extra === undefined ? '' : '  -> ' + JSON.stringify(extra)));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const drop = (f, key) => f.evaluate(([data, name, type]) => {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const dt = new DataTransfer();
  dt.items.add(new File([bytes], name, { type }));
  document.getElementById('canvas-area').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
}, [b64[key], NAMES[key] || FILES[key][0], FILES[key][1]]);

/* page-side helpers: a camera under the test's control, a record of revoked URLs */
const HOOKS = () => {
  window.__revoked = []; window.__made = [];
  const mk = URL.createObjectURL.bind(URL), rv = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (b) => { const u = mk(b); window.__made.push(u); return u; };
  URL.revokeObjectURL = (u) => { window.__revoked.push(u); rv(u); };
  window.__cam = { calls: 0, streams: [], waiting: [], deny: false, hold: false };
  if (!navigator.mediaDevices) return;
  navigator.mediaDevices.getUserMedia = () => new Promise((ok, no) => {
    window.__cam.calls++;
    const go = () => {
      if (window.__cam.deny) return no(new DOMException('Permission denied', 'NotAllowedError'));
      const c = document.createElement('canvas'); c.width = 64; c.height = 36; const x = c.getContext('2d');
      setInterval(() => { x.fillStyle = '#' + (Math.random() > 0.5 ? '456' : '654'); x.fillRect(0, 0, 64, 36); }, 40);
      const s = c.captureStream(20); window.__cam.streams.push(s); ok(s);
    };
    if (window.__cam.hold) window.__cam.waiting.push(go); else setTimeout(go, 20);
  });
  window.__cam.release = () => window.__cam.waiting.splice(0).forEach((fn) => fn());
  window.__cam.unplug = () => window.__cam.streams[window.__cam.streams.length - 1].getVideoTracks()[0].dispatchEvent(new Event('ended'));
};

const notice = (f) => f.evaluate(() => {
  const n = document.getElementById('syn-notice');
  return n && getComputedStyle(n).display !== 'none' ? n.textContent : '';
});
const overlayShown = (f) => f.evaluate(() => getComputedStyle(document.getElementById('drop-overlay')).display !== 'none');
const key = (f, code, k, mod) => f.evaluate(([code, k, mod]) => {
  document.body.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ code, key: k, bubbles: true, cancelable: true }, mod)));
}, [code, k, mod || {}]);

let browser;
const ctxs = [];
async function open(id, { embed, query = '', init, storage } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  ctxs.push(context);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (OVERRIDE) {
    await page.route(`**/effects/${id}/index.html*`, (r) => r.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(OVERRIDE, id + '.html'), 'utf8') }));
  }
  await page.addInitScript(HOOKS);
  if (init) await page.addInitScript(init);
  if (storage) await page.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); for (const k in s) localStorage.setItem(k, s[k]); } }, storage);
  const url = `${BASE}/effects/${id}/index.html${query}`;
  let f = page;
  if (embed) {
    await page.route('**/__host.html', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><body style="margin:0"><script>window.__in=[];addEventListener('message',e=>__in.push(e.data))</script><iframe id="fx" src="${url}" style="width:1280px;height:800px;border:0" allow="camera"></iframe>` }));
    await page.goto(`${BASE}/__host.html`);
    f = await (await page.waitForSelector('#fx')).contentFrame();
    await f.waitForLoadState('load');
  } else {
    await page.goto(url);
  }
  await sleep(700);
  return { page, f, errors, context };
}
const closeAll = async () => { while (ctxs.length) await ctxs.pop().close(); };

/* the shell's messages, and a forged one (right shape, sender is not the parent) */
const send = (page, data) => page.evaluate((d) => document.getElementById('fx').contentWindow.postMessage(d, location.origin), data);
const forge = (f, data) => f.evaluate((d) => window.dispatchEvent(new MessageEvent('message', { data: d, source: window, origin: location.origin })), data);
const getSettings = async (page) => {
  await page.evaluate(() => { window.__in.length = 0; });
  await send(page, { type: 'syn:get-settings' });
  await sleep(150);
  return page.evaluate(() => (window.__in.find((m) => m && m.type === 'syn:settings') || {}).payload);
};

async function bridgeChecks(id, page, f, sliderSel) {
  const before = await f.evaluate((s) => document.querySelector(s).value, sliderSel);
  const sid = sliderSel.slice(1);
  const other = await f.evaluate((s) => { const e = document.querySelector(s); return String(+e.value === +e.max ? +e.min : +e.max); }, sliderSel);
  await forge(f, { type: 'syn:apply-settings', payload: { sliders: { [sid]: other } } });
  await sleep(100);
  check(`${id} FXA-29 message from a window that is not the parent is ignored`, (await f.evaluate((s) => document.querySelector(s).value, sliderSel)) === before);
  await send(page, { type: 'syn:apply-settings', payload: { sliders: { [sid]: other } } });
  await sleep(150);
  check(`${id} FXA-29 the parent can still apply settings`, (await f.evaluate((s) => document.querySelector(s).value, sliderSel)) !== before);
  const hit = await f.evaluate(() => { const b = document.createElement('button'); b.id = 'zz-foreign'; b.onclick = () => { window.__hit = 1; }; document.body.appendChild(b); return true; });
  await send(page, { type: 'syn:apply-settings', payload: { toggles: { 'zz-foreign': true }, leds: { 'zz-foreign': true } } });
  await sleep(150);
  check(`${id} FXA-29 an id outside the toggle list is not clicked`, hit && !(await f.evaluate(() => window.__hit)));
}

async function labNode(id) {
  const { page, f, errors } = await open(id, { embed: true, query: '?synlayout=panel' });
  const r = await f.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 320; c.height = 180; const x = c.getContext('2d');
    const t = setInterval(() => { x.fillStyle = '#c84'; x.fillRect(0, 0, 320, 180); x.fillStyle = '#48c'; x.fillRect(Math.random() * 100, 20, 120, 90); }, 30);
    SynLab.setVideoStream(c.captureStream(30));
    await new Promise((res) => setTimeout(res, 1200));
    const st = SynLab.state();
    const out = SynLab.outputCanvas(), k = document.createElement('canvas'); k.width = 32; k.height = 18;
    k.getContext('2d').drawImage(out, 0, 0, 32, 18);
    const lit = k.getContext('2d').getImageData(0, 0, 32, 18).data.some((v, i) => i % 4 !== 3 && v > 40);
    SynLab.setVideoStream(null); clearInterval(t);
    await new Promise((res) => setTimeout(res, 300));
    return { st, lit, after: SynLab.state() };
  });
  check(`${id} Lab node: takes the stream, draws it, lets it go`, r.st.hasSource && r.st.external && r.lit && !r.after.hasSource, r);
  check(`${id} Lab node: no page errors`, errors.length === 0, errors);
  await page.close();
}

async function noWebgl(id) {
  const { f, page } = await open(id, { init: () => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, o) { return /webgl/.test(t) ? null : g.call(this, t, o); }; } });
  await sleep(400);
  check(`${id} FXA-28 no WebGL: a visible message`, /WebGL/i.test(await notice(f)), await notice(f));
  await page.close();
}

/* ───────────────────────── BOKEH ───────────────────────── */
async function bokeh() {
  const id = 'bokeh';
  {
    const { f, errors } = await open(id);
    const st = () => f.evaluate(() => ({ has: STATE.hasVideo, cam: STATE.webcamActive, muted: video.muted, loop: video.loop, paused: video.paused, src: video.getAttribute('src'), loopOn: STATE.isLooping }));
    await drop(f, 'pic'); await sleep(900);
    await drop(f, 'a'); await sleep(900);
    let s = await st();
    check('bokeh FXA-01 video after a photo has sound and loops', s.has && !s.muted && s.loop, s);
    check('bokeh FXA-19 the photo URL is revoked', await f.evaluate(() => window.__made.length >= 2 && window.__revoked.includes(window.__made[0])));
    await f.setInputFiles('#file-input', { name: 'a.webm', mimeType: 'video/webm', buffer: Buffer.from(b64.a, 'base64') }); await sleep(900);
    s = await st();
    check('bokeh FXA-30 the input is empty after a pick, so the same file can be picked again', s.has && await f.evaluate(() => document.getElementById('file-input').value === ''), s);

    await f.evaluate(() => toggleWebcam()); await sleep(600);
    await f.evaluate(() => srcSelect('webcam')); await sleep(300);
    check('bokeh FXA-17 the WEBCAM source button keeps the webcam on', (await st()).cam);
    const lit = () => f.evaluate(() => ['image', 'video', 'webcam'].filter((m) => document.getElementById('src-' + m)?.classList.contains('on')).join());
    await f.evaluate(() => { const i = document.getElementById('file-input'); i.click = () => {}; srcSelect('image'); srcSelect('video'); i.dispatchEvent(new Event('cancel')); delete i.click; }); await sleep(300);
    s = await st();
    check('bokeh FXA-17 IMAGE / VIDEO and then no file: the webcam goes on', s.cam && s.has && await lit() === 'webcam', [s, await lit()]);
    await f.evaluate(() => toggleWebcam()); await sleep(900);
    s = await st();
    check('bokeh FXA-02 webcam off: the old file does not come back', !s.has && !s.cam && s.src === null && s.paused, s);
    await drop(f, 'b'); await sleep(900);
    s = await st();
    check('bokeh FXA-10 a file after the webcam loops and has sound', s.loop && !s.muted, s);

    for (const k of ['text', 'badvid']) {
      await drop(f, 'a'); await sleep(500);
      await drop(f, k); await sleep(900);
      s = await st();
      check(`bokeh FXA-11 unreadable file (${k}): drop area back and a message`, !s.has && (await overlayShown(f)) && /cannot be opened/.test(await notice(f)), { s, n: await notice(f) });
    }
    await drop(f, 'badimg'); await sleep(700);
    check('bokeh FXA-11 unreadable picture: drop area back and a message', (await overlayShown(f)) && /cannot be opened/.test(await notice(f)), await notice(f));

    await f.evaluate(() => { SynNotice.hide(); window.__cam.deny = true; return toggleWebcam(); }); await sleep(300);
    check('bokeh FXA-13 denied camera: a message', /denied/i.test(await notice(f)), await notice(f));
    await f.evaluate(() => { window.__cam.deny = false; window.__cam.hold = true; window.__cam.calls = 0; toggleWebcam(); toggleWebcam(); });
    await sleep(200);
    check('bokeh FXA-21 two presses ask for one stream', (await f.evaluate(() => window.__cam.calls)) === 1, await f.evaluate(() => window.__cam.calls));
    await drop(f, 'a'); await sleep(300);
    await f.evaluate(() => window.__cam.release()); await sleep(600);
    check('bokeh FXA-21 a file picked meanwhile wins, the late stream is stopped', await f.evaluate(() => !STATE.webcamActive && !video.srcObject && window.__cam.streams.every((s) => s.getTracks().every((t) => t.readyState === 'ended'))));
    await f.evaluate(() => { window.__cam.hold = false; return toggleWebcam(); }); await sleep(600);
    await f.evaluate(() => window.__cam.unplug()); await sleep(300);
    check('bokeh FXA-21 unplugged camera: webcam off with a message', !(await st()).cam && /disconnected/i.test(await notice(f)), await notice(f));

    await drop(f, 'a'); await sleep(700);
    await key(f, 'KeyL', 'l', { ctrlKey: true }); await key(f, 'Digit5', '5', { metaKey: true }); await sleep(100);
    s = await st();
    check('bokeh FXA-15 Ctrl/Cmd shortcuts do nothing', s.loopOn && !(await f.evaluate(() => document.querySelector('.preset-btn.on') && document.querySelectorAll('.preset-btn')[4].classList.contains('on'))), s);
    await key(f, 'KeyL', 'l'); await sleep(100);
    check('bokeh FXA-15 plain L still toggles loop', !(await st()).loopOn);
    await key(f, 'KeyL', 'l');

    check('bokeh no page errors (standalone)', errors.length === 0, errors);
  }
  {
    const { f } = await open(id); /* a fresh page: nothing from the checks above on the picture */
    await drop(f, 'a'); await sleep(900);
    /* FXA-05: LIQUID against OFF on one paused frame; how far to the right the picture changes */
    await f.evaluate(async () => { video.pause(); video.currentTime = 1; await new Promise((r) => video.addEventListener('seeked', r, { once: true })); });
    await sleep(1200);
    const grab = () => f.evaluate(() => { const c = document.createElement('canvas'); c.width = 100; c.height = 56; const x = c.getContext('2d'); x.drawImage(document.getElementById('glcanvas'), 0, 0, 100, 56); return Array.from(x.getImageData(0, 0, 100, 56).data); });
    const off = await grab();
    await f.evaluate(() => document.querySelector('#bgfx-sel [data-bgfx="3"]').click()); await sleep(700);
    const liq = await grab();
    let cols = 0;
    for (let cx = 0; cx < 100; cx++) { let d = 0; for (let y = 0; y < 56; y++) { const i = (y * 100 + cx) * 4; d += Math.abs(off[i] - liq[i]) + Math.abs(off[i + 1] - liq[i + 1]) + Math.abs(off[i + 2] - liq[i + 2]); } if (d / 56 > 6) cols = cx; }
    check('bokeh FXA-05 LIQUID at the default knob changes the picture well past the left edge', cols >= 15, { lastChangedColumn: cols });
  }
  {
    const { page, f, errors } = await open(id, { embed: true });
    await bridgeChecks(id, page, f, '#sl-bokehRadius');
    await f.evaluate(() => { document.querySelector('#bgfx-sel [data-bgfx="1"]').click(); toggleBshape(); updateBshapeUI(0.9, 0.15); });
    const snap = await getSettings(page);
    await f.evaluate(() => { document.querySelector('#bgfx-sel [data-bgfx="0"]').click(); updateBshapeUI(0.5, 0.5); toggleBshape(); });
    await send(page, { type: 'syn:apply-settings', payload: snap });
    await sleep(200);
    const r = await f.evaluate(() => ({ bg: P.bgfxStyle, on: BSHAPE.on, x: BSHAPE.x, y: BSHAPE.y }));
    check('bokeh FXA-08 BG FX and the custom shape come back', r.bg === 1 && r.on && Math.abs(r.x - 0.8) < 1e-6 && Math.abs(r.y - 0.7) < 1e-6, r);
    await drop(f, 'a'); await sleep(700);
    check('bokeh no page errors (embedded)', errors.length === 0, errors);
  }
  await noWebgl(id);
  await labNode(id);
}

/* ───────────────────────── ANALOG ───────────────────────── */
async function analog() {
  const id = 'analog';
  const knobs = (f) => f.evaluate(() => Object.fromEntries([...document.querySelectorAll('.knob[data-id]')].map((k) => [k.dataset.id, +k.dataset.val])));
  const scramble = (f, seed) => f.evaluate((seed) => [...document.querySelectorAll('.knob[data-id]')].forEach((k, i) => {
    const min = +k.dataset.min, max = +k.dataset.max; let v = min + (max - min) * (((i * 37 + seed * 53) % 89) + 5) / 100;
    if (+k.dataset.dec === 0) v = Math.round(v);
    syncKnob(k.dataset.id, v);
  }), seed);
  const diff = (a, b) => Object.keys(a).filter((k) => Math.abs(a[k] - b[k]) >= 1e-9).map((k) => [k, a[k], b[k]]);
  const list = (f) => f.evaluate(() => JSON.parse(localStorage.getItem('as_presets_v1') || '[]'));
  const fire = (f, sel, type) => f.evaluate(([sel, type]) => document.querySelector(sel).dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true })), [sel, type]);
  {
    const { f, errors } = await open(id);
    await scramble(f, 1);
    const saved = await knobs(f);
    await f.evaluate(() => document.getElementById('btn-save-preset').click());
    await scramble(f, 2);
    await fire(f, '.preset-item', 'dblclick'); await sleep(900);
    check('analog FXA-04 a preset brings the saved knobs back', diff(saved, await knobs(f)).length === 0, diff(saved, await knobs(f)));

    await f.evaluate(() => document.querySelector('.sec-head[data-sec="preset"]').click()); await sleep(200); /* the list must be open for the name field to take focus */
    await fire(f, '.preset-item', 'contextmenu'); await fire(f, '#pctx-rename', 'click');
    await f.evaluate(() => { const i = document.querySelector('.preset-item input'); i.value = 'Night tape'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    await sleep(100);
    check('analog FXA-03 RENAME from the context menu is saved', ((await list(f))[0] || {}).name === 'Night tape', await list(f));

    await fire(f, '.preset-item', 'click'); await sleep(350);
    await f.evaluate(() => { const i = document.querySelector('.preset-item input'); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })); i.value = ''; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true })); });
    await sleep(100);
    check('analog FXA-06 Delete while typing a name keeps the preset', (await list(f)).length === 1);

    const sortWas = await f.evaluate(() => P.sortEnabled || document.getElementById('btn-sort').classList.contains('on'));
    await key(f, 'KeyS', 's', { ctrlKey: true }); await key(f, 'KeyW', 'w', { metaKey: true }); await sleep(150);
    check('analog FXA-16 Ctrl/Cmd shortcuts do nothing', (await f.evaluate(() => document.getElementById('btn-sort').classList.contains('on'))) === !!sortWas && (await f.evaluate(() => window.__cam.calls)) === 0);

    const session = () => f.evaluate(async () => { document.getElementById('btn-save-session').click(); await new Promise((r) => setTimeout(r, 400)); return JSON.parse(localStorage.getItem('as_session_v1')); });
    await drop(f, 'a'); await sleep(800);
    let s = await session();
    check('analog FXA-07 a dropped video is saved with the session', s.hasBlob && s.vName === 'a.webm', s);
    await drop(f, 'pic'); await sleep(600);
    s = await session();
    check('analog FXA-07 an image session stores no old video', !s.hasBlob, s);

    await f.evaluate(() => { window.__cam.hold = true; window.__cam.calls = 0; loadWebcam(); loadWebcam(); });
    await sleep(200);
    check('analog FXA-20 two presses ask for one stream', (await f.evaluate(() => window.__cam.calls)) === 1, await f.evaluate(() => window.__cam.calls));
    await drop(f, 'a'); await sleep(300);
    await f.evaluate(() => window.__cam.release()); await sleep(500);
    check('analog FXA-20 a file picked meanwhile wins, the late stream is stopped', await f.evaluate(() => STATE.srcMode === 'video' && window.__cam.streams.every((s) => s.getTracks().every((t) => t.readyState === 'ended'))));
    await f.evaluate(() => { window.__cam.hold = false; loadWebcam(); }); await sleep(500);
    await f.evaluate(() => window.__cam.unplug()); await sleep(300);
    check('analog FXA-20 unplugged camera: source off with a message', (await f.evaluate(() => STATE.srcMode)) === 'none' && /disconnected/i.test(await notice(f)), await notice(f));
    await drop(f, 'pic'); await sleep(500);
    await drop(f, 'pic'); await sleep(500);
    check('analog FXA-20 the previous image URL is revoked', await f.evaluate(() => window.__revoked.includes(window.__made[window.__made.length - 2])));
    await drop(f, 'badimg'); await sleep(500);
    check('analog FXA-20 broken image: drop area back and a message', (await overlayShown(f)) && /cannot be opened/.test(await notice(f)), await notice(f));
    check('analog no page errors (standalone)', errors.length === 0, errors);
  }
  for (const bad of ['{}', '[null,7]']) {
    const { f, errors } = await open(id, { storage: { as_presets_v1: bad } });
    await f.evaluate(() => document.getElementById('btn-save-preset').click());
    await sleep(100);
    check(`analog FXA-27 damaged preset list ${bad}: no error, saving works`, errors.length === 0 && (await f.evaluate(() => document.querySelectorAll('.preset-item').length)) === 1, errors);
  }
  {
    const { page, f, errors } = await open(id, { embed: true });
    await bridgeChecks(id, page, f, '#sl-sortThresh');
    await scramble(f, 3);
    const snap = await getSettings(page);
    await scramble(f, 4);
    await send(page, { type: 'syn:apply-settings', payload: snap }); await sleep(900);
    check('analog FXA-04 shell settings bring the knobs back', diff(snap.knobs, await knobs(f)).length === 0, diff(snap.knobs, await knobs(f)));

    await drop(f, 'a'); await sleep(800);
    await f.evaluate(async () => { document.getElementById('btn-save-session').click(); await new Promise((r) => setTimeout(r, 500)); });
    const inSession = await knobs(f);
    await f.evaluate(() => location.reload()); await sleep(1800);
    await f.waitForFunction(() => typeof STATE !== 'undefined' && STATE.srcMode === 'video', null, { timeout: 8000 }).catch(() => {}); /* a busy machine restores later */
    check('analog FXA-14 a normal open still restores video and knobs', (await f.evaluate(() => STATE.srcMode)) === 'video' && diff(inSession, await knobs(f)).length === 0, diff(inSession, await knobs(f)));
    await page.evaluate(() => { const i = document.getElementById('fx'); i.src = i.src.split('?')[0] + '?synlayout=panel'; }); await sleep(2000);
    let fr = await (await page.$('#fx')).contentFrame();
    check('analog FXA-14 a Lab node restores nothing', (await fr.evaluate(() => STATE.srcMode)) === 'none' && diff(inSession, await knobs(fr)).length > 0, await fr.evaluate(() => STATE.srcMode));
    /* newer settings from the shell, sent before the 600 ms restore */
    await page.evaluate((p) => new Promise((done) => {
      const i = document.getElementById('fx');
      const on = (e) => { if (e.data && e.data.type === 'syn:ready') { removeEventListener('message', on); i.contentWindow.postMessage({ type: 'syn:apply-settings', payload: p }, location.origin); done(); } };
      addEventListener('message', on);
      i.src = i.src.split('?')[0];
    }), Object.assign({}, snap, { savedAt: Date.now() + 60000 }));
    await sleep(2000);
    fr = await (await page.$('#fx')).contentFrame();
    check('analog FXA-14 newer shell settings win, the video is still restored', (await fr.evaluate(() => STATE.srcMode)) === 'video' && diff(snap.knobs, await knobs(fr)).length === 0, diff(snap.knobs, await knobs(fr)));
    check('analog no page errors (embedded)', errors.length === 0, errors);
  }
  await noWebgl(id);
  await labNode(id);
}

/* full / blocked storage: the list, the session record and the video each fail on their own */
async function analogStorage() {
  const id = 'analog';
  const { f, errors } = await open(id);
  for (const [name, key] of [['sound but no picture', 'soundonly'], ['unreadable file', 'badvid']]) {
    await drop(f, 'a'); await sleep(600);
    await drop(f, key); await sleep(900);
    check(`analog SIL-01 ${name}: no source, drop area, message`, (await f.evaluate(() => STATE.srcMode === 'none' && !STATE.hasVideo)) && (await overlayShown(f)) && /Cannot open this video/.test(await notice(f)), await notice(f));
  }
  await sleep(7000);
  check('analog SIL-01 the message is still there after 8 s', /Cannot open this video/.test(await notice(f)), await notice(f));
  await drop(f, 'a'); await sleep(700);
  check('analog SIL-01 a good video takes the message away', !/Cannot open/.test(await notice(f)) && (await f.evaluate(() => STATE.hasVideo)), await notice(f));

  const full = /Not saved: the browser's storage is full or blocked/;
  const press = async (b) => { await f.evaluate((b) => { SynNotice.hide(); document.getElementById('bb-warn').textContent = ''; document.getElementById(b).click(); }, b); await sleep(600); return notice(f); };
  await f.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  let said = await press('btn-save-session');
  check('analog SIL-06 a video that cannot be stored is said', /without the video: the browser's storage is full or blocked/.test(said), said);
  await f.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  said = await press('btn-save-preset');
  check('analog SIL-06 SAVE PRESET with full storage says so', full.test(said), said);
  said = await press('btn-save-session');
  check('analog SIL-06 SAVE SESSION with full storage says so', full.test(said), said);
  check('analog SIL-06 no page errors', errors.length === 0, errors);
}

/* ───────────────────────── ANAMORPHIC LAB ───────────────────────── */
async function anamorphic() {
  const id = 'anamorphic_lab';
  const toast = (f) => f.evaluate(() => { const t = document.getElementById('toast'); return +t.style.opacity > 0 ? t.textContent : ''; });
  {
    const { f, errors } = await open(id, { init: () => { window.__toasts = []; document.addEventListener('DOMContentLoaded', () => { const t = document.getElementById('toast'); new MutationObserver(() => window.__toasts.push(t.textContent)).observe(t, { childList: true }); }); } });
    await sleep(500);
    check('anamorphic FXA-18 no camera toast on open', !(await f.evaluate(() => window.__toasts.some((t) => /cam/i.test(t)))), await f.evaluate(() => window.__toasts));
    await f.evaluate(() => document.getElementById('cam-refresh-btn').click()); await sleep(300);
    const said = await f.evaluate(() => window.__toasts.slice(-1)[0] || '');
    check('anamorphic FXA-18 Refresh answers in English', /camera.*external/.test(said) && !/ester|cere/.test(said), said);
    check('anamorphic FXA-18 the AUTO tooltip is English', !/Analisi/.test(await f.evaluate(() => document.querySelector('.auto-badge').title)));

    await drop(f, 'a'); await sleep(800);
    await drop(f, 'notype'); await sleep(900);
    check('anamorphic FXA-25 a file with an empty type opens', await f.evaluate(() => srcMode === 'video' && vid.videoWidth === 320 && document.getElementById('info-file').textContent === 'clip.mkv'));
    await drop(f, 'text'); await sleep(300);
    check('anamorphic FXA-25 a wrong file says so and keeps the video', /not supported/.test(await toast(f)) && (await f.evaluate(() => srcMode)) === 'video', await toast(f));
    await drop(f, 'badvid'); await sleep(900);
    check('anamorphic FXA-25 an unreadable video returns to no source', (await f.evaluate(() => srcMode)) === 'none' && /cannot be opened/.test(await toast(f)) && (await overlayShown(f)), await toast(f));
    await drop(f, 'a'); await sleep(700);
    await drop(f, 'badimg'); await sleep(600);
    check('anamorphic FXA-12 broken image: no source, drop area, message', (await f.evaluate(() => srcMode === 'none' && !cv.classList.contains('on'))) && (await overlayShown(f)) && /cannot be opened/.test(await toast(f)), await toast(f));
    await drop(f, 'pic'); await sleep(500);
    await drop(f, 'a'); await sleep(500);
    check('anamorphic FXA-12 the image URL is revoked when replaced', await f.evaluate(() => window.__revoked.includes(window.__made[window.__made.length - 2])));

    await f.evaluate(() => { tog('ghostGlitch'); saveUserPreset(); tog('ghostGlitch'); loadUserPreset(); });
    check('anamorphic FXA-09 Load last lights Ghost FX', await f.evaluate(() => !!P.ghostGlitch && document.getElementById('tog-ghostGlitch').classList.contains('on')));
    await f.evaluate(() => tog('ghostGlitch'));

    await f.evaluate(() => { window.__cam.hold = true; window.__cam.calls = 0; toggleWebcam(); toggleWebcam(); });
    await sleep(200);
    check('anamorphic FXA-22 two presses ask for one stream', (await f.evaluate(() => window.__cam.calls)) === 1, await f.evaluate(() => window.__cam.calls));
    await drop(f, 'a'); await sleep(400);
    await f.evaluate(() => window.__cam.release()); await sleep(500);
    check('anamorphic FXA-22 a file picked meanwhile wins', await f.evaluate(() => srcMode === 'video' && window.__cam.streams.every((s) => s.getTracks().every((t) => t.readyState === 'ended'))));
    await f.evaluate(() => { window.__cam.hold = false; return toggleWebcam(); }); await sleep(600);
    await f.evaluate(() => window.__cam.unplug()); await sleep(300);
    check('anamorphic FXA-22 unplugged webcam: source off with a message', (await f.evaluate(() => srcMode)) === 'none' && /disconnected/i.test(await toast(f)), await toast(f));
    await f.evaluate(() => { window.__cam.deny = true; return toggleWebcam(); }); await sleep(300);
    check('anamorphic FXA-22 refused camera: drop area back', (await f.evaluate(() => srcMode)) === 'none' && (await overlayShown(f)) && /Webcam/.test(await toast(f)));

    const rec = await f.evaluate(() => { srcMode = 'camera'; nikonStream = document.createElement('canvas').captureStream(1); camRecActive = true; document.getElementById('cam-rec-btn').classList.add('on'); stopAllSources(); srcMode = 'none'; return { active: camRecActive, lit: document.getElementById('cam-rec-btn').classList.contains('on') }; });
    check('anamorphic FXA-23 RAW REC is reset when the camera goes', !rec.active && !rec.lit, rec);
    check('anamorphic no page errors (standalone)', errors.length === 0, errors);
  }
  {
    const { f } = await open(id, { init: () => Object.defineProperty(window, 'isSecureContext', { get: () => false }) });
    await f.evaluate(() => toggleWebcam()); await sleep(200);
    const txt = await f.evaluate(() => document.getElementById('cam-diag').textContent + ' ' + document.getElementById('toast').textContent);
    check('anamorphic FXA-24 insecure page: one plain sentence', /secure/i.test(txt) && !/localhost|python|your-domain/i.test(txt), txt);
  }
  {
    const { page, f, errors } = await open(id, { embed: true });
    await bridgeChecks(id, page, f, '#s-temp');
    await f.evaluate(() => tog('ghostGlitch'));
    const snap = await getSettings(page);
    await f.evaluate(() => tog('ghostGlitch'));
    await send(page, { type: 'syn:apply-settings', payload: snap }); await sleep(200);
    check('anamorphic FXA-09 the saved session keeps Ghost FX', await f.evaluate(() => !!P.ghostGlitch && document.getElementById('tog-ghostGlitch').classList.contains('on')));
    await drop(f, 'a'); await sleep(700);
    check('anamorphic no page errors (embedded)', errors.length === 0, errors);
  }
  await noWebgl(id);
  await labNode(id);
}

(async () => {
  browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  for (const [name, run] of [['bokeh', bokeh], ['analog', analog], ['analog', analogStorage], ['anamorphic_lab', anamorphic]]) {
    if (ONLY && ONLY !== name) continue;
    try { await run(); } catch (e) { check(`${name} suite stopped`, false, String(e.message || e).split('\n')[0]); }
    await closeAll();
  }
  await browser.close();
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
