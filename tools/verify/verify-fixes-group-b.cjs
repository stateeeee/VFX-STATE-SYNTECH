/*
 * Regression test of the audited fixes in BLOB REVEAL, PAINTING, POINTCLOUD, INVISIBLE (FXB-02/07/09/10/12/13/14/15/17/19)
 * and of the shared notice (R10 / FXB-20, shared/syn-extras.js), and of the start of the subject detector in BOKEH and
 * BLOB REVEAL (FXA-31, ONLY=detector). Needs the dev server and ffmpeg. About one minute.
 * Run: BASE=http://localhost:3000 NODE_PATH=/opt/node22/lib/node_modules node tools/verify/verify-fixes-group-b.cjs
 * OVERRIDE=<dir with <effect>.html and / or syn-extras.js> tests those files instead (to see the old code fail).
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const BASE = (process.env.BASE || 'http://localhost:3000').replace(/\/$/, '');
const OVERRIDE = process.env.OVERRIDE || '';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'syn-gb-'));
const ff = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
ff(['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30', '-t', '3', '-c:v', 'libvpx', path.join(TMP, 'a.webm')]);
ff(['-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30', '-t', '3', '-c:v', 'libvpx', path.join(TMP, 'b.webm')]);
ff(['-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '1', '-c:a', 'libvorbis', path.join(TMP, 'sound.webm')]);
ff(['-f', 'lavfi', '-i', 'testsrc2=size=320x180', '-frames:v', '1', path.join(TMP, 'pic.png')]);
fs.writeFileSync(path.join(TMP, 'bad.bin'), Buffer.from('this is neither a video nor an image'));
const FILES = {
  a: ['a.webm', 'a.webm', 'video/webm'], b: ['b.webm', 'b.webm', 'video/webm'], pic: ['pic.png', 'pic.png', 'image/png'],
  badVideo: ['bad.bin', 'bad.mp4', 'video/mp4'], sound: ['sound.webm', 'sound.webm', 'video/webm'],
  badImage: ['bad.bin', 'bad.heic', 'image/heic'], text: ['bad.bin', 'notes.txt', 'text/plain'],
};
const DATA = {};
for (const k in FILES) DATA[k] = [fs.readFileSync(path.join(TMP, FILES[k][0])).toString('base64'), FILES[k][1], FILES[k][2]];

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) pass++; else fail++;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (ok || extra === undefined ? '' : '  → ' + JSON.stringify(extra)));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* drop a file on an element (default: the canvas area), as the user does; true = the page took the drop */
const drop = (f, key, sel) => f.evaluate(([[data, name, type], s]) => {
  const dt = new DataTransfer();
  dt.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type }));
  return !document.querySelector(s).dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
}, [DATA[key], sel || '#canvas-area']);

/* fake camera / microphone under the test's control: the camera resolves only when released */
const fakeDevices = (f) => f.evaluate(() => {
  const cam = window.__cam = { calls: 0, streams: [], waiting: [], deny: false, mics: [] };
  const fake = (c) => new Promise((ok, no) => {
    if (c && c.audio) { const a = new AudioContext().createMediaStreamDestination().stream; cam.mics.push(a); return ok(a); }
    cam.calls++;
    cam.waiting.push(() => {
      if (cam.deny) return no(new DOMException('Permission denied', 'NotAllowedError'));
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 36;
      const x = cv.getContext('2d'); x.fillStyle = '#4a8'; x.fillRect(0, 0, 64, 36);
      const s = cv.captureStream(10); setInterval(() => x.fillRect(0, 0, 64, 36), 100); cam.streams.push(s); ok(s);
    });
  });
  cam.release = () => cam.waiting.splice(0).forEach((fn) => fn());
  /* PAINTING wraps getUserMedia itself (image / Lab hand-over): replace what is underneath when it has one */
  if (window.__gbRealGUM) window.__gbRealGUM.fn = fake; else navigator.mediaDevices.getUserMedia = fake;
});
/* installed before the page's own scripts: a replaceable bottom layer of getUserMedia */
const GUM_LAYER = () => {
  const md = navigator.mediaDevices; if (!md) return;
  const real = md.getUserMedia.bind(md);
  const layer = window.__gbRealGUM = { fn: real };
  md.getUserMedia = (c) => layer.fn(c);
};

const notice = (f) => f.evaluate(() => { const e = document.getElementById('syn-notice'); return e && e.checkVisibility() ? e.firstChild.textContent : ''; });
/* every visible message: the shared notice, the effect's own toast / status line */
const messages = (f) => f.evaluate(() => ['syn-notice', 'toast', 'src-status', 'export-status'].map((id) => {
  const e = document.getElementById(id);
  return e && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ? e.textContent : '';
}).join(' | '));
const clearMessages = (f) => f.evaluate(() => {
  if (window.SynNotice) SynNotice.hide();
  for (const id of ['toast', 'src-status']) { const e = document.getElementById(id); if (e) { e.textContent = ''; e.classList.remove('err'); } }
});

async function newPage(browser, errors) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 640 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(GUM_LAYER);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => { errors.push('dialog: ' + d.message()); d.dismiss().catch(() => {}); });
  if (OVERRIDE) {
    await page.route(/\/effects\/(\w+)\/index\.html|\/shared\/syn-extras\.js/, (r) => {
      const m = /\/effects\/(\w+)\/index\.html/.exec(r.request().url());
      const file = path.join(OVERRIDE, m && m[1] !== 'shared' ? m[1] + '.html' : 'syn-extras.js');
      if (!fs.existsSync(file)) return r.continue();
      r.fulfill({ contentType: m ? 'text/html' : 'application/javascript', body: fs.readFileSync(file, 'utf8') });
    });
  }
  await page.route('**/__gb_host.html*', (r) => {
    const u = new URL(r.request().url());
    r.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><body style="margin:0"><iframe id="f" style="width:960px;height:640px;border:0" allow="camera;microphone"></iframe><script>
        window.got=[];addEventListener('message',e=>got.push(e.data));
        document.getElementById('f').src='/effects/${u.searchParams.get('fx')}/index.html${u.searchParams.get('q') || ''}';</script>`,
    });
  });
  const open = async (fx, q) => {
    await page.goto(`${BASE}/__gb_host.html?fx=${fx}${q ? '&q=' + encodeURIComponent(q) : ''}`);
    const f = await (await page.waitForSelector('#f')).contentFrame();
    await f.waitForFunction(() => document.readyState === 'complete' && window.SynExtras);
    await sleep(500);
    return f;
  };
  const post = async (msg) => { await page.evaluate((m) => document.getElementById('f').contentWindow.postMessage(m, location.origin), msg); await sleep(200); };
  return { ctx, page, open, post };
}

const SRC = {
  blob_reveal: () => srcMode,
  pointcloud: () => window.PointcloudFX.hasSource() ? (document.getElementById('pill-label').textContent.toLowerCase()) : 'none',
  painting: () => document.getElementById('pill-label').textContent === 'NONE' ? 'none' : (document.getElementById('btnUp').classList.contains('on') ? 'video' : document.getElementById('btnCam').classList.contains('on') ? 'webcam' : 'image'),
  invisible: () => srcMode,
};
const OVERLAY = { blob_reveal: 'drop-overlay', pointcloud: 'drop-overlay', painting: 'idle', invisible: 'drop-overlay' };
const overlayShown = (f, id) => f.evaluate((i) => { const s = getComputedStyle(document.getElementById(i)); return s.display !== 'none' && s.visibility !== 'hidden' && !document.getElementById(i).classList.contains('gone') && !document.getElementById(i).classList.contains('hidden'); }, id);
const WEBCAM = { blob_reveal: 'src-webcam', pointcloud: 'src-webcam', painting: 'btnCam', invisible: 'bw' };
const press = (f, id) => f.evaluate((i) => document.getElementById(i).click(), id);

async function effect(browser, id) {
  const tag = (s) => `[${id}] ${s}`;
  const errors = [];
  const { ctx, page, open, post } = await newPage(browser, errors);
  const src = () => f.evaluate(SRC[id]);
  let f = await open(id);
  /* INVISIBLE loads its AI model at the first source and then toasts over whatever is there: let it finish first */
  if (id === 'invisible') { await drop(f, 'a'); await f.waitForFunction(() => /READY|ERROR/.test(document.getElementById('iA').textContent), null, { timeout: 60000 }); await sleep(2600); }

  /* ── FXB-12: files that cannot be opened ── */
  for (const [key, label] of [['badVideo', 'a corrupt video'], ['sound', 'a video without a readable picture']]) {
    await drop(f, 'a'); await sleep(900);
    await clearMessages(f);
    await drop(f, key); await sleep(900);
    for (let i = 0; i < 30 && !/cannot open/i.test(await messages(f)); i++) await sleep(150);
    check(tag(`FXB-12 ${label}: message`), /cannot open/i.test(await messages(f)), await messages(f));
    check(tag(`FXB-12 ${label}: back to "no source" with the drop screen`), await src() === 'none' && await overlayShown(f, OVERLAY[id]), [await src(), await overlayShown(f, OVERLAY[id])]);
  }
  await drop(f, 'a'); await sleep(900);
  await clearMessages(f);
  await drop(f, 'badImage'); await sleep(600);
  for (let i = 0; i < 30 && !/cannot open/i.test(await messages(f)); i++) await sleep(150);
  check(tag('FXB-12 a broken image: message'), /cannot open/i.test(await messages(f)), await messages(f));
  check(tag('FXB-12 a broken image keeps the video playing'), await src() === 'video' && await f.evaluate(() => !document.getElementById('vid').paused), await src());
  await clearMessages(f);
  await drop(f, 'text'); await sleep(400);
  for (let i = 0; i < 30 && !/not supported/i.test(await messages(f)); i++) await sleep(150);
  check(tag('FXB-12 a wrong file type: message, video kept'), /not supported/i.test(await messages(f)) && await src() === 'video', [await messages(f), await src()]);

  /* ── FXB-19: the video's object URL is released when replaced ── */
  await f.evaluate(() => {
    window.__urls = []; window.__revoked = [];
    const c = URL.createObjectURL.bind(URL), r = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (o) => { const u = c(o); __urls.push(u); return u; };
    URL.revokeObjectURL = (u) => { __revoked.push(u); r(u); };
  });
  await drop(f, 'b'); await sleep(700);
  await drop(f, 'a'); await sleep(700);
  check(tag('FXB-19 the replaced video URL is revoked, the current one is not'), await f.evaluate(() => __urls.length >= 2 && __revoked.includes(__urls[0]) && !__revoked.includes(__urls[__urls.length - 1])), await f.evaluate(() => [__urls, __revoked]));

  /* ── FXB-17: the bridge ── */
  const probe = {
    blob_reveal: { msg: { toggles: { 'btn-seg': null, 'rec-btn': true } }, listed: 'btn-seg', other: 'rec-btn' },
    invisible: { msg: { toggles: { bges: null, brec: true, bfx: true } }, listed: 'bges', other: 'bfx' },
    painting: { msg: { style: 'x"], #btnImg, [data-style="' }, other: 'btnImg' },
    pointcloud: { msg: { sliders: {} }, other: null },
  }[id];
  if (probe.listed) probe.msg.toggles[probe.listed] = !(await f.evaluate((i) => document.getElementById(i).classList.contains('on'), probe.listed));
  await f.evaluate((i) => { window.__clicks = 0; if (i) document.getElementById(i).addEventListener('click', (e) => { __clicks++; e.stopImmediatePropagation(); }, true); }, probe.other);
  const slider = await f.evaluate(() => { const e = document.querySelector('#panel input[type="range"]:not(#syn-q):not(#tl)'); return e && { id: e.id, v: e.value, max: e.max }; });
  const sval = () => f.evaluate((i) => document.getElementById(i).value, slider.id);
  await f.evaluate((s) => window.postMessage({ type: 'syn:apply-settings', payload: { sliders: { [s.id]: s.max } } }, location.origin), slider);
  await sleep(200);
  check(tag('FXB-17 a message that is not from the parent is ignored'), await sval() === slider.v, [await sval(), slider.v]);
  await post({ type: 'syn:apply-settings', payload: probe.msg });
  await sleep(200);
  if (probe.other) check(tag('FXB-17 a message cannot click an id outside the list'), await f.evaluate(() => __clicks) === 0, await f.evaluate(() => __clicks));
  if (probe.listed) check(tag('FXB-17 a listed toggle still follows the parent'), await f.evaluate((i) => document.getElementById(i).classList.contains('on'), probe.listed) === probe.msg.toggles[probe.listed]);
  await post({ type: 'syn:apply-settings', payload: { sliders: { [slider.id]: slider.max } } });
  await post({ type: 'syn:get-settings' });
  check(tag('the parent still sets and reads the settings'), await sval() === slider.max && await page.evaluate(() => got.some((m) => m && m.type === 'syn:settings')), await sval());

  /* ── webcam: FXB-13 and R3 ── */
  f = await open(id);
  await fakeDevices(f);
  const live = () => f.evaluate(() => __cam.streams.filter((s) => s.getTracks().some((t) => t.readyState === 'live')).length);
  await press(f, WEBCAM[id]); await press(f, WEBCAM[id]); await sleep(100);
  check(tag('R3 two presses open one camera request'), await f.evaluate(() => __cam.calls) === 1, await f.evaluate(() => __cam.calls));
  await f.evaluate(() => __cam.release()); await sleep(900);
  for (let i = 0; i < 40 && await src() !== 'webcam'; i++) await sleep(150);
  check(tag('webcam on'), await src() === 'webcam', await src());
  if (id === 'invisible') { await f.evaluate(() => startCapture()); await sleep(300); check(tag('CAPTURE BG counts down'), await f.evaluate(() => document.getElementById('cd').style.display !== 'none' && capAt > 0)); }
  await press(f, WEBCAM[id]); await sleep(500);
  if (id === 'invisible') check(tag('FXB-21 webcam off during CAPTURE BG: the countdown goes away'), await f.evaluate(() => document.getElementById('cd').style.display === 'none' && capAt === 0));
  check(tag('FXB-13 the second press switches the webcam off and stops the camera'), await live() === 0 && await f.evaluate(() => __cam.calls) === 1, [await live(), await f.evaluate(() => __cam.calls)]);
  check(tag('FXB-13 webcam off shows the drop screen'), await overlayShown(f, OVERLAY[id]) || id === 'blob_reveal', await src());
  await press(f, WEBCAM[id]); await drop(f, 'a'); await sleep(500);
  await f.evaluate(() => __cam.release()); await sleep(700);
  for (let i = 0; i < 40 && (await src() !== 'video' || await live() !== 0); i++) await sleep(150);
  check(tag('R3 a file picked during the prompt wins and the late stream is stopped'), await src() === 'video' && await live() === 0, [await src(), await live()]);
  await press(f, WEBCAM[id]); await f.evaluate(() => __cam.release()); await sleep(900);
  await clearMessages(f);
  await f.evaluate(() => __cam.streams[__cam.streams.length - 1].getVideoTracks()[0].dispatchEvent(new Event('ended')));
  await sleep(300);
  check(tag('R3 an unplugged camera: webcam off with a message'), await src() === 'none' && /disconnected/i.test(await messages(f)), [await src(), await messages(f)]);
  await clearMessages(f);
  await f.evaluate(() => { __cam.deny = true; }); await press(f, WEBCAM[id]); await f.evaluate(() => __cam.release()); await sleep(300);
  check(tag('R3 a denied camera shows a visible message'), /Permission denied/.test(await messages(f)), await messages(f));

  /* ── per effect ── */
  const key = (init) => f.evaluate((i) => document.body.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, i))), init);
  const on = (i) => f.evaluate((x) => document.getElementById(x).classList.contains('on'), i);
  if (id === 'painting') {
    await f.setInputFiles('#fi', { name: 'a.webm', mimeType: 'video/webm', buffer: Buffer.from(DATA.a[0], 'base64') });
    for (let i = 0; i < 40 && await src() !== 'video'; i++) await sleep(150);
    check(tag('FXB-22 the input is empty after a pick, so the same video can be picked again'), await src() === 'video' && await f.evaluate(() => document.getElementById('fi').value === ''), await src());
    const loop = () => f.evaluate(() => document.getElementById('vid').loop);
    const l0 = await loop();
    for (const m of ['ctrlKey', 'metaKey', 'altKey']) await key({ key: 'l', code: 'KeyL', [m]: true });
    check(tag('FXB-14 Ctrl / Cmd / Alt + key is left to the browser'), await loop() === l0);
    await key({ key: 'l', code: 'KeyL' });
    check(tag('FXB-14 the plain shortcut still works'), await loop() !== l0);
    await clearMessages(f);
    await press(f, 'btn-export'); await sleep(200);
    const st = await f.evaluate(() => document.getElementById('export-status').textContent + ' ' + document.getElementById('render-status').textContent);
    check(tag('FXB-15 export messages are English'), !/CARICA|ANNULLAT|SALVATO/.test(st), st);
  }
  if (id === 'invisible') {
    for (const m of ['ctrlKey', 'metaKey', 'altKey']) await key({ key: 'x', [m]: true });
    check(tag('FXB-14 Ctrl / Cmd / Alt + key is left to the browser'), !(await on('bfx')));
    await key({ key: 'x' });
    check(tag('FXB-14 the plain shortcut still works'), await on('bfx'));
    await press(f, 'bcap');
    check(tag('FXB-15 messages are English'), /Load a source first/.test(await messages(f)), await messages(f));
    check(tag('FXB-15 no Italian in the panel'), !/Mano aperta|quantità|INQUADRATURA/.test(await f.evaluate(() => document.body.textContent.replace(/\s+/g, ' '))));
    await drop(f, 'a'); await sleep(500);
    check(tag('FXB-07 a drop outside the frame is not opened by the browser'), await drop(f, 'a', '#panel'));
    await fakeDevices(f);
    await press(f, 'bw'); await f.evaluate(() => __cam.release()); await sleep(900);
    await press(f, 'bw'); await sleep(300);
    const sum = await f.evaluate(() => { const c = document.createElement('canvas'); c.width = 32; c.height = 18; const x = c.getContext('2d'); x.drawImage(document.getElementById('cv'), 0, 0, 32, 18); return x.getImageData(0, 0, 32, 18).data.reduce((s, v, i) => s + (i % 4 === 3 ? 0 : v), 0); });
    check(tag('FXB-13 webcam off leaves no frozen camera frame'), sum === 0, sum);
  }
  if (id === 'blob_reveal') {
    f = await open(id);
    await drop(f, 'a'); await sleep(1500);
    await f.evaluate(() => {
      const ca = document.getElementById('canvas-area');
      ca.dispatchEvent(new DragEvent('dragenter', { dataTransfer: new DataTransfer(), bubbles: true, cancelable: true }));
      ca.dispatchEvent(new DragEvent('dragleave', { dataTransfer: new DataTransfer(), bubbles: true }));
    });
    check(tag('FXB-09 drag over and away leaves no drop screen on the picture'), !(await overlayShown(f, 'drop-overlay')) && await f.evaluate(() => getComputedStyle(document.getElementById('drop-overlay')).display === 'none'));
    await press(f, 'btn-pause'); await sleep(300);
    await f.evaluate(() => window.dispatchEvent(new Event('resize'))); await sleep(400);
    const lum = await f.evaluate(() => { const c = document.createElement('canvas'); c.width = 32; c.height = 18; const x = c.getContext('2d'); x.drawImage(document.getElementById('dc'), 0, 0, 32, 18); return x.getImageData(0, 0, 32, 18).data.reduce((s, v, i) => s + (i % 4 === 3 ? 0 : v), 0); });
    check(tag('FXB-10 a resize while paused does not leave a black frame'), lum > 1000, lum);
    await fakeDevices(f);
    await press(f, 'btn-mic'); await sleep(500);
    await press(f, 'btn-mic'); await sleep(300);
    check(tag('FXB-02 Audio OFF closes the microphone'), await f.evaluate(() => __cam.mics.length === 1 && __cam.mics[0].getTracks().every((t) => t.readyState === 'ended')), await f.evaluate(() => __cam.mics.map((s) => s.getTracks()[0].readyState)));

    /* ── SIL-04: a refused or missing microphone ── */
    const mic = () => f.evaluate(() => [document.querySelector('#btn-mic .led-txt').textContent, document.getElementById('pill-beat-lbl').textContent]);
    const refuse = () => f.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError')); });
    for (const [video, label, state] of [[true, 'with a video file the audio stays on', ['ACTIVE', 'ON']], [false, 'without a video file Audio goes back to OFF', ['OFF', 'OFF']]]) {
      f = await open(id);
      if (video) { await drop(f, 'a'); await sleep(1500); }
      await refuse(); await clearMessages(f);
      await press(f, 'btn-mic');
      for (let i = 0; i < 30 && !/Microphone not available/.test(await notice(f)); i++) await sleep(150);
      const msg = await notice(f);
      check(tag(`SIL-04 refused microphone: ${label}`), String(await mic()) === String(state), await mic());
      check(tag(`SIL-04 refused microphone: message (${video ? 'video' : 'no video'})`), /Microphone not available/.test(msg) && /video's sound/.test(msg) === video, msg);
    }
  }
  check(tag('no page errors, no blocking dialog'), errors.length === 0, errors);
  await ctx.close();
}

async function shared(browser) {
  const errors = [];
  const { ctx, open } = await newPage(browser, errors);

  /* every effect still loads and plays a video with the shared file */
  for (const id of ['analog', 'anamorphic_lab', 'blob_reveal', 'blob_tracker', 'bokeh', 'invisible', 'painting', 'pointcloud', 'quadtree', 'time_machine']) {
    const n = errors.length;
    const f = await open(id);
    await drop(f, 'a'); await sleep(1300);
    const src = await f.evaluate(() => document.documentElement.getAttribute('data-syn-src'));
    check(`[${id}] loads and shows a video, no page errors, no notice`, errors.length === n && src === 'on' && !(await notice(f)), [errors.slice(n), src, await notice(f)]);
  }

  /* R10: #bb-warn is mirrored */
  let f = await open('analog');
  await f.evaluate(() => { document.getElementById('bb-warn').textContent = '! IMAGE ERROR'; });
  await sleep(150);
  check('R10 a #bb-warn message is visible, without the "!"', await notice(f) === 'IMAGE ERROR', await notice(f));
  await f.evaluate(() => { document.getElementById('bb-warn').textContent = ''; });
  await sleep(150);
  check('R10 an emptied #bb-warn hides it', !(await notice(f)), await notice(f));
  await f.evaluate(() => SynNotice.show('<b>x</b>' + 'y'.repeat(300), 200));
  check('R10 text only, at most 140 characters', await f.evaluate(() => { const e = document.getElementById('syn-notice'); return !e.querySelector('b') && e.firstChild.textContent.length <= 140; }));
  await sleep(500);
  check('R10 the notice goes away after its time', !(await notice(f)));

  /* FXB-20: lost graphics context */
  const lose = (fr, sel, restore) => fr.evaluate(([s, r]) => {
    const ext = document.querySelector(s).getContext('webgl2').getExtension('WEBGL_lose_context');
    ext.loseContext(); if (r) setTimeout(() => ext.restoreContext(), 300);
  }, [sel, restore]);
  for (const [q, label, button] of [['', 'with a RELOAD button', true], ['?synlayout=panel', 'in a Lab node without the button', false]]) {
    f = await open('quadtree', q);
    await lose(f, '#glcanvas'); await sleep(2100);
    const st = await f.evaluate(() => { const e = document.getElementById('syn-notice'); const b = e && e.querySelector('button'); return { t: e && e.checkVisibility() ? e.textContent : '', b: !!b && b.checkVisibility() }; });
    check(`FXB-20 a lost context is reported ${label}`, /graphics card was reset/.test(st.t) && st.b === button, st);
  }
  f = await open('pointcloud');
  await drop(f, 'a'); await sleep(900);
  await lose(f, '#c', true); await sleep(2200);
  check('FXB-20 a context that comes back by itself is not reported', !(await notice(f)), await notice(f));
  await ctx.close();
}

/* FXA-31: no frame may reach MediaPipe while it starts (it ran a graph that was not loaded, and the page crashed).
   The detector's files are held back, so that the start is always slower than the first frames. */
async function detector(browser) {
  for (const [id, model] of [['bokeh', false], ['blob_reveal', true]]) {
    const errors = [];
    const { ctx, page } = await newPage(browser, errors);
    let crashed = false;
    page.on('crash', () => { crashed = true; });
    await page.route(/selfie_segmentation\/.*\.(tflite|binarypb|data)$/, async (r) => { await sleep(2500); await r.continue().catch(() => {}); });
    await page.addInitScript(() => {
      const st = window.__seg = { starting: 0, starts: 0, early: 0, sends: 0, results: 0 };
      let real;
      Object.defineProperty(window, 'SelfieSegmentation', { configurable: true, get: () => real, set: (C) => {
        real = class extends C {
          initialize() { st.starts++; st.starting++; const p = super.initialize(); const end = () => { st.starting--; }; p.then(end, end); return p; }
          send(x) { st.sends++; if (st.starting) st.early++; return super.send(x); }
          onResults(fn) { return super.onResults((r) => { st.results++; return fn(r); }); }
        };
      } });
    });
    try {
      await page.goto(`${BASE}/effects/${id}/index.html`, { waitUntil: 'domcontentloaded' });
      if (model) await page.evaluate(() => document.getElementById('btn-model').click()); // what saved settings do at the start
      await drop(page, 'a', id === 'bokeh' ? '#canvas-area' : undefined);
      await page.waitForFunction(() => window.__seg.results > 2, null, { timeout: 60000 });
    } catch (e) { errors.push(String(e.message).split('\n')[0]); }
    const st = crashed ? 'the page crashed' : await page.evaluate(() => window.__seg).catch((e) => e.message);
    check(`FXA-31 ${id}: no frame reaches the detector while it starts${model ? ' (MODEL clicked meanwhile)' : ''}`, !crashed && st.starts > 0 && st.early === 0, st);
    check(`FXA-31 ${id}: the subject is found once it has started`, !crashed && st.results > 2 && !errors.length, [st, errors]);
    await ctx.close();
  }
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const only = (process.env.ONLY || 'blob_reveal,pointcloud,painting,invisible,shared,detector').split(',');
  try {
    for (const id of only) {
      try { if (id === 'shared') await shared(browser); else if (id === 'detector') await detector(browser); else await effect(browser, id); }
      catch (e) { check(`[${id}] the test ran to the end`, false, String(e.message).split('\n')[0]); }
    }
  } finally {
    await browser.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
