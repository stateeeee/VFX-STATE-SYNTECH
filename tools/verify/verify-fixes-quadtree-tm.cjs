/*
 * Regression test of the audited fixes in QUADTREE and TIME MACHINE (FXB-01/03/04/05/06/08/11/14/17/18).
 * Needs the dev server and ffmpeg. About one minute.
 * Run: BASE=http://localhost:3000 NODE_PATH=/opt/node22/lib/node_modules node tools/verify/verify-fixes-quadtree-tm.cjs
 * OVERRIDE=<dir with quadtree.html / time_machine.html> tests those files instead (to see the old code fail).
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const BASE = (process.env.BASE || 'http://localhost:3000').replace(/\/$/, '');
const OVERRIDE = process.env.OVERRIDE || '';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'syn-qttm-'));
const ff = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
ff(['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30', '-t', '2', '-c:v', 'libvpx', path.join(TMP, 'a.webm')]);
ff(['-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30', '-t', '2', '-c:v', 'libvpx', path.join(TMP, 'b.webm')]);
ff(['-f', 'lavfi', '-i', 'testsrc2=size=320x180', '-frames:v', '1', path.join(TMP, 'pic.png')]);
fs.writeFileSync(path.join(TMP, 'bad.heic'), Buffer.from('this is not an image'));
const FILES = {
  a: ['a.webm', 'video/webm'], b: ['b.webm', 'video/webm'], pic: ['pic.png', 'image/png'], bad: ['bad.heic', 'image/heic'],
};
const b64 = {};
for (const k in FILES) b64[k] = fs.readFileSync(path.join(TMP, FILES[k][0])).toString('base64');

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) pass++; else fail++;
  console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (ok || extra === undefined ? '' : '  → ' + JSON.stringify(extra)));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* drop a file on the canvas area, as the user does */
const drop = (f, key) => f.evaluate(([data, name, type]) => {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const dt = new DataTransfer();
  dt.items.add(new File([bytes], name, { type }));
  document.getElementById('canvas-area').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
}, [b64[key], FILES[key][0], FILES[key][1]]);

/* fake camera under the test's control: resolves only when released */
const CAMERA = () => {
  window.__cam = { calls: 0, streams: [], waiting: [], deny: false };
  navigator.mediaDevices.getUserMedia = () => new Promise((ok, no) => {
    window.__cam.calls++;
    window.__cam.waiting.push(() => {
      if (window.__cam.deny) return no(new DOMException('Permission denied', 'NotAllowedError'));
      const c = document.createElement('canvas'); c.width = 64; c.height = 36; c.getContext('2d').fillRect(0, 0, 64, 36);
      const s = c.captureStream(10); window.__cam.streams.push(s); ok(s);
    });
  });
  window.__cam.release = () => window.__cam.waiting.splice(0).forEach((fn) => fn());
};

const knobs = (f) => f.evaluate(() => Object.fromEntries([...document.querySelectorAll('.knob[data-id]')].map((k) => [k.dataset.id, parseFloat(k.dataset.val)])));
/* every knob to a value inside its range; seed picks which one */
const scramble = (f, seed) => f.evaluate((seed) => {
  [...document.querySelectorAll('.knob[data-id]')].forEach((k, i) => {
    const min = +k.dataset.min, max = +k.dataset.max;
    let v = min + (max - min) * (((i * 37 + seed * 53) % 89) + 5) / 100;
    if (+k.dataset.dec === 0) v = Math.round(v);
    syncKnob(k.dataset.id, v);
  });
}, seed);
const same = (a, b) => Object.keys(a).every((k) => Math.abs(a[k] - b[k]) < 1e-9);
const diff = (a, b) => Object.keys(a).filter((k) => Math.abs(a[k] - b[k]) >= 1e-9).map((k) => [k, a[k], b[k]]);

async function movePad(page, f, offset) {
  await f.evaluate(() => {
    const p = document.getElementById('xy-pad');
    for (let e = p.parentElement; e; e = e.parentElement) e.classList.remove('hidden');
    p.scrollIntoView({ block: 'center' });
  });
  await sleep(150);
  const box = await (await f.$('#xy-pad')).boundingBox();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * offset[0], box.y + box.height * offset[1], { steps: 3 });
  await page.mouse.up();
}

const openPresets = (f) => f.evaluate(() => {
  const b = document.getElementById('preset-list-wrap');
  for (let e = b; e; e = e.parentElement) e.classList.remove('hidden');
});
const stored = (f, key) => f.evaluate((k) => JSON.parse(localStorage.getItem(k) || 'null'), key);
const dblPreset = async (f) => {
  await openPresets(f);
  await f.evaluate(() => document.querySelector('.preset-item').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
  await sleep(900);
};

async function run(browser, id, pre) {
  const tag = (s) => `[${id}] ${s}`;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const errors = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  if (OVERRIDE) await page.route(new RegExp(`/effects/${id}/index\\.html`), (r) => r.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(OVERRIDE, id + '.html'), 'utf8') }));
  await page.route('**/__qttm_host.html*', (r) => r.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><body style="margin:0"><iframe id="f" style="width:1440px;height:900px;border:0"></iframe><script>
      window.got=[];addEventListener('message',e=>{got.push(e.data);const m=new URLSearchParams(location.search).get('shell');if(m&&e.data&&e.data.type==='syn:ready')e.source.postMessage(JSON.parse(m),location.origin);});
      document.getElementById('f').src='/effects/${id}/index.html'+location.search;</script>`,
  }));
  const open = async (q) => {
    await page.goto(`${BASE}/__qttm_host.html${q || ''}`);
    const h = await page.waitForSelector('#f');
    const f = await h.contentFrame();
    await f.waitForFunction(() => typeof window.__synBridge === 'object' && document.querySelector('.knob[data-id]'));
    await sleep(900);
    return f;
  };
  const post = async (msg) => { await page.evaluate((m) => document.getElementById('f').contentWindow.postMessage(m, location.origin), msg); await sleep(250); };

  let f = await open();
  await f.evaluate(() => localStorage.clear());
  f = await open();

  /* ── FXB-01: presets, saved session, shell settings ── */
  for (const [label, padTo] of [['pad at default', null], ['pad moved', [0.8, 0.25]]]) {
    if (padTo) {
      const before = await knobs(f);
      await movePad(page, f, padTo);
      check(tag('pad still drives its knobs by hand'), !same(before, await knobs(f)));
      await f.evaluate(() => { const a = [PAD.xParam, PAD.yParam]; [...document.querySelectorAll('.knob[data-id]')].filter((k) => !a.includes(k.dataset.id)).forEach((k) => syncKnob(k.dataset.id, +k.dataset.min + (+k.dataset.max - +k.dataset.min) * 0.4)); });
    }
    await f.evaluate(() => localStorage.removeItem(Object.keys(localStorage).find((k) => /_presets_v1$/.test(k)) || '-'));
    const want = await knobs(f);
    const wantPad = await f.evaluate(() => [PAD.x, PAD.y]);
    await f.evaluate(() => document.getElementById('btn-save-preset').click());
    await f.evaluate(() => document.getElementById('btn-save-session').click());
    await sleep(400);
    await post({ type: 'syn:get-settings' });
    const shell = await page.evaluate(() => got.filter((m) => m && m.type === 'syn:settings').pop());

    await scramble(f, 3); await movePad(page, f, [0.2, 0.9]);
    await dblPreset(f);
    let now = await knobs(f);
    check(tag(`FXB-01 preset recall gives the saved knobs (${label})`), same(want, now), diff(want, now));
    const pad = await f.evaluate(() => [PAD.x, PAD.y]);
    check(tag(`FXB-01 preset recall places the pad (${label})`), Math.abs(pad[0] - wantPad[0]) < 1e-9 && Math.abs(pad[1] - wantPad[1]) < 1e-9, [pad, wantPad]);

    await scramble(f, 5); await movePad(page, f, [0.3, 0.7]);
    await post({ type: 'syn:apply-settings', payload: shell && shell.payload });
    await sleep(700);
    now = await knobs(f);
    check(tag(`FXB-01 shell settings give the saved knobs (${label})`), !!shell && same(want, now), diff(want, now));

    f = await open();
    await sleep(700);
    now = await knobs(f);
    check(tag(`FXB-01 saved session gives the saved knobs after reload (${label})`), same(want, now), diff(want, now));
  }

  /* ── FXB-03 / FXB-04 ── */
  await openPresets(f);
  await f.evaluate(() => {
    const r = document.querySelector('.preset-item');
    r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 50 }));
    document.getElementById('pctx-rename').click();
  });
  await page.keyboard.type('My look');
  await page.keyboard.press('Enter');
  await sleep(250);
  let list = await stored(f, pre + '_presets_v1');
  check(tag('FXB-03 right-click RENAME keeps the new name'), list && list[0] && list[0].name === 'My look', list && list[0] && list[0].name);
  await openPresets(f);
  await f.evaluate(() => document.querySelector('.preset-item').click());
  await f.waitForSelector('.preset-item input');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Escape');
  await sleep(250);
  list = await stored(f, pre + '_presets_v1');
  check(tag('FXB-04 Delete / Backspace while renaming never deletes the preset'), list && list.length === 1, list && list.length);

  /* ── FXB-05 ── */
  const saveSession = async () => { await f.evaluate(() => document.getElementById('btn-save-session').click()); await sleep(500); for (let i = 0; i < 30 && !(await stored(f, pre + '_session_v1')); i++) await sleep(150); return stored(f, pre + '_session_v1'); };
  await f.evaluate(() => localStorage.clear()); f = await open();
  await drop(f, 'a'); await sleep(800);
  let ses = await saveSession();
  check(tag('FXB-05 a dropped video is saved with the session'), ses && ses.hasBlob && ses.vName === 'a.webm', ses && [ses.hasBlob, ses.vName]);
  await f.setInputFiles('#file-input', path.join(TMP, 'a.webm')); await sleep(500);
  await drop(f, 'b'); await sleep(800);
  ses = await saveSession();
  check(tag('FXB-05 browse A then drop B saves B'), ses && ses.vName === 'b.webm', ses && ses.vName);
  f = await open(); await sleep(1200);
  ses = await saveSession();
  check(tag('FXB-05 saving again after a restore keeps the video'), ses && ses.hasBlob && ses.vName === 'b.webm', ses && [ses.hasBlob, ses.vName]);
  await drop(f, 'pic'); await sleep(800);
  ses = await saveSession();
  check(tag('FXB-05 an image session does not store the old video'), ses && !ses.hasBlob && !ses.vName, ses && [ses.hasBlob, ses.vName]);

  /* ── FXB-06 ── */
  await f.evaluate(() => localStorage.clear()); f = await open();
  await scramble(f, 7);
  const sessionKnobs = await knobs(f);
  await saveSession();
  f = await open('?synlayout=panel'); await sleep(700);
  check(tag('FXB-06 a Lab node does not restore the saved session'), !same(sessionKnobs, await knobs(f)));
  for (const [newer, label] of [[true, 'newer shell settings win over the session'], [false, 'a newer session wins over older shell settings']]) {
    /* the shell replays the settings on syn:ready, before the session restore (600 ms): a message sent later by hand raced it */
    const k = Object.keys(sessionKnobs).find((n) => n !== 'tCacheSize');
    const val = await f.evaluate((k) => +document.querySelector(`.knob[data-id="${k}"]`).dataset.max, k);
    const msg = { type: 'syn:apply-settings', payload: { savedAt: newer ? Date.now() + 1e6 : 1, knobs: { [k]: val } } };
    await page.goto(`${BASE}/__qttm_host.html?shell=${encodeURIComponent(JSON.stringify(msg))}`);
    f = await (await page.waitForSelector('#f')).contentFrame();
    await f.waitForFunction(() => window.__synBridge);
    await sleep(900);
    const got = (await knobs(f))[k];
    check(tag('FXB-06 ' + label), Math.abs(got - (newer ? val : sessionKnobs[k])) < 1e-9, [got, val, sessionKnobs[k]]);
  }

  /* ── FXB-11 ── */
  await f.evaluate(() => localStorage.clear()); f = await open();
  await drop(f, 'a'); await sleep(800);
  await drop(f, 'bad'); await sleep(600);
  let st = await f.evaluate(() => ({ mode: STATE.srcMode, playing: !video.paused, err: (() => { const e = document.getElementById('syn-notice'); return !!e && e.checkVisibility() && e.textContent; })() }));
  check(tag('FXB-11 a broken image keeps the video playing'), st.mode === 'video' && st.playing, st);
  check(tag('FXB-11 a broken image shows a message'), !!st.err, st);
  await f.evaluate(([p, v]) => {
    const file = (d, n, t) => new File([Uint8Array.from(atob(d), (c) => c.charCodeAt(0))], n, { type: t });
    loadImageFile(file(p, 'pic.png', 'image/png')); loadVideoFile(file(v, 'b.webm', 'video/webm'));
  }, [b64.pic, b64.b]);
  await sleep(800);
  st = await f.evaluate(() => ({ mode: STATE.srcMode, w: video.videoWidth }));
  check(tag('FXB-11 a video picked right after an image wins'), st.mode === 'video' && st.w === 320, st);

  /* ── FXB-08 ── */
  await f.evaluate(CAMERA);
  await f.evaluate(() => { loadWebcam(); loadWebcam(); });
  check(tag('FXB-08 two presses open one camera request'), await f.evaluate(() => __cam.calls) === 1);
  await f.evaluate(() => __cam.release()); await sleep(300);
  await f.evaluate(() => loadWebcam()); await sleep(100);
  check(tag('FXB-08 WEBCAM OFF stops every track'), await f.evaluate(() => __cam.streams.every((s) => s.getTracks().every((t) => t.readyState === 'ended'))));
  await f.evaluate(() => loadWebcam());
  await drop(f, 'a'); await sleep(500);
  await f.evaluate(() => __cam.release()); await sleep(400);
  st = await f.evaluate(() => ({ mode: STATE.srcMode, live: __cam.streams.some((s) => s.getTracks().some((t) => t.readyState === 'live')) }));
  check(tag('FXB-08 a file picked during the prompt wins and the late stream is stopped'), st.mode === 'video' && !st.live, st);
  await f.evaluate(() => { loadCamera(); }); await sleep(100);
  await drop(f, 'a'); await sleep(500);
  for (let i = 0; i < 4; i++) { await f.evaluate(() => __cam.release()); await sleep(150); }
  st = await f.evaluate(() => ({ mode: STATE.srcMode, live: __cam.streams.some((s) => s.getTracks().some((t) => t.readyState === 'live')) }));
  check(tag('FXB-08 the same with the external camera'), st.mode === 'video' && !st.live, st);
  await f.evaluate(() => loadWebcam()); await f.evaluate(() => __cam.release()); await sleep(400);
  await f.evaluate(() => __cam.streams[__cam.streams.length - 1].getVideoTracks()[0].dispatchEvent(new Event('ended')));
  st = await f.evaluate(() => ({ mode: STATE.srcMode, err: (() => { const e = document.getElementById('syn-notice'); return !!e && e.checkVisibility() && e.textContent; })() }));
  check(tag('FXB-08 an unplugged camera switches the webcam off with a message'), st.mode === 'none' && /disconnected/i.test(st.err || ''), st);
  await f.evaluate(() => { __cam.deny = true; loadWebcam(); __cam.release(); }); await sleep(200);
  st = await f.evaluate(() => (() => { const e = document.getElementById('syn-notice'); return !!e && e.checkVisibility() && e.textContent; })());
  check(tag('FXB-08 a denied camera shows a visible message'), /Permission denied/.test(st || ''), st);

  /* ── SIL-06: a full or blocked storage is said ── */
  const said = async () => { await sleep(350); return f.evaluate(() => { const e = document.getElementById('syn-notice'); return e && e.checkVisibility() ? e.firstChild.textContent : ''; }); };
  const NOT_SAVED = "Not saved: the browser's storage is full or blocked";
  await f.evaluate(() => { window.__set = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; SynNotice.hide(); });
  await f.evaluate(() => document.getElementById('btn-save-preset').click());
  let msg = await said();
  check(tag('SIL-06 SAVE PRESET with a full storage says it'), msg === NOT_SAVED, msg);
  await f.evaluate(() => { SynNotice.hide(); document.getElementById('btn-save-session').click(); });
  msg = await said();
  check(tag('SIL-06 SAVE SESSION with a full storage says it'), msg === NOT_SAVED, msg);
  await f.evaluate(() => { Storage.prototype.setItem = window.__set; });
  await drop(f, 'a'); await sleep(800);
  await f.evaluate(() => { window.__put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); }; SynNotice.hide(); document.getElementById('btn-save-session').click(); });
  msg = await said();
  check(tag('SIL-06 a video that cannot be stored is said'), msg === "Session saved without the video: the browser's storage is full or blocked", msg);
  await f.evaluate(() => { IDBObjectStore.prototype.put = window.__put; SynNotice.hide(); document.getElementById('btn-save-preset').click(); });
  msg = await said();
  check(tag('SIL-06 a save that works still says PRESET SAVED'), /PRESET SAVED/.test(msg), msg);

  /* ── FXB-14 ── */
  const flag = () => f.evaluate(() => !!(document.getElementById('btn-loop').classList.contains('on')));
  const key = (init) => f.evaluate((i) => document.body.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, i))), init);
  const l0 = await flag();
  for (const mod of ['ctrlKey', 'metaKey', 'altKey']) await key({ code: 'KeyL', key: 'l', [mod]: true });
  check(tag('FXB-14 Ctrl / Cmd / Alt + key is left to the browser'), await flag() === l0);
  await key({ code: 'KeyL', key: 'l' });
  check(tag('FXB-14 the plain shortcut still works'), await flag() !== l0);

  /* ── FXB-17 ── */
  const n0 = ((await stored(f, pre + '_presets_v1')) || []).length;
  await post({ type: 'syn:apply-settings', payload: { leds: { 'btn-save-preset': true, 'btn-loop': !(await flag()) } } });
  const l1 = await flag();
  check(tag('FXB-17 a message cannot click ids outside the LED list'), ((await stored(f, pre + '_presets_v1')) || []).length === n0 && l1 !== l0);
  const r0 = await f.evaluate(() => document.getElementById('btn-react').classList.contains('on'));
  await f.evaluate((on) => window.postMessage({ type: 'syn:apply-settings', payload: { leds: { 'btn-react': !on } } }, '*'), r0);
  await sleep(250);
  check(tag('FXB-17 a message not from the parent is ignored'), await f.evaluate(() => document.getElementById('btn-react').classList.contains('on')) === r0);
  await post({ type: 'syn:apply-settings', payload: { leds: { 'btn-react': !r0 } } });
  check(tag('FXB-17 the shell can still set an LED'), await f.evaluate(() => document.getElementById('btn-react').classList.contains('on')) !== r0);

  /* ── FXB-18 ── */
  for (const bad of ['{}', '[null]', '"x"']) {
    await f.evaluate(([k, v]) => { localStorage.clear(); localStorage.setItem(k, v); }, [pre + '_presets_v1', bad]);
    const e0 = errors.length;
    f = await open();
    await f.evaluate(() => document.getElementById('btn-save-preset').click());
    const rows = await f.evaluate(() => document.querySelectorAll('.preset-item').length);
    check(tag(`FXB-18 damaged storage ${bad}: no error, presets still work`), errors.length === e0 && rows === 1, { rows, errors: errors.slice(e0) });
  }

  check(tag('no page errors'), errors.length === 0, errors.slice(0, 5));
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  try {
    for (const [id, pre] of [['quadtree', 'qs'], ['time_machine', 'tm']]) {
      try { await run(browser, id, pre); } catch (e) { check(`[${id}] suite ran to the end`, false, e.message.split('\n')[0]); }
    }
  } finally {
    await browser.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
