/*
 * Regression test of the Blob Tracker audit fixes (BT-01 … BT-23).
 * Needs a running dev server:
 *   BASE=http://localhost:3000 NODE_PATH=/opt/node22/lib/node_modules node tools/verify/verify-fixes-blob-tracker.cjs
 * OLD_HTML=<file> serves that file as the effect page (to see the checks fail on the old code).
 * Needs ffmpeg on PATH (builds its own short clips in a temp folder).
 */
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const BASE = process.env.BASE || 'http://localhost:3000';
const URL_ = `${BASE}/effects/blob_tracker/index.html`;
const OLD = process.env.OLD_HTML ? fs.readFileSync(process.env.OLD_HTML, 'utf8') : null;

let pass = 0, fail = 0;
const step = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  ok ? pass++ : fail++;
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bt-fix-'));
const f = (n) => path.join(tmp, n);
const ff = (...a) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...a]);
ff('-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25', '-t', '2', '-c:v', 'libvpx', '-b:v', '1M', f('a.webm'));
ff('-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25', '-t', '2', '-c:v', 'libvpx', '-b:v', '1M', f('b.webm'));
ff('-f', 'lavfi', '-i', 'testsrc=size=320x240', '-frames:v', '1', f('a.png'));
fs.writeFileSync(f('bad.webm'), 'not a video');
fs.writeFileSync(f('bad.png'), 'not an image');

/* audio graph edges + getUserMedia counter, installed before the page's own code */
const SPY = () => {
  const edges = new Set();
  let id = 0;
  const nid = (n) => n.__nid || (n.__nid = n.constructor.name + '#' + (++id));
  const c = AudioNode.prototype.connect, d = AudioNode.prototype.disconnect;
  AudioNode.prototype.connect = function (to, ...r) { const x = c.call(this, to, ...r); edges.add(nid(this) + '>' + nid(to)); return x; };
  AudioNode.prototype.disconnect = function (to, ...r) {
    const x = to === undefined ? d.call(this) : d.call(this, to, ...r);
    for (const e of [...edges]) if (e.startsWith(nid(this) + '>') && (to === undefined || e.endsWith('>' + nid(to)))) edges.delete(e);
    return x;
  };
  window.__edges = () => [...edges];
  const gum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  window.__gum = 0;
  navigator.mediaDevices.getUserMedia = async (a) => {
    window.__gum++;
    await new Promise((r) => setTimeout(r, window.__gumDelay || 0));
    return gum(a);
  };
  const rev = URL.revokeObjectURL.bind(URL);
  window.__revoked = [];
  URL.revokeObjectURL = (u) => { window.__revoked.push(u); rev(u); };
};

(async () => {
  const browser = await chromium.launch({
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-gl=angle',
      '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
  });
  const errs = [];
  const open = async (query = '', opts = {}, storage) => {
    const ctx = opts.ctx || await browser.newContext({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 1, timezoneId: 'Asia/Tokyo' });
    if (!opts.ctx) {
      await ctx.grantPermissions(['camera', 'microphone']);
      await ctx.addInitScript(SPY);
      if (OLD) await ctx.route('**/effects/blob_tracker/index.html*', (r) => r.fulfill({ contentType: 'text/html', body: OLD }));
      if (storage) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); for (const k in s) localStorage.setItem(k, s[k]); } }, storage);
    }
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(String(e.message || e)));
    page.setDefaultTimeout(8000);
    await page.goto(URL_ + query, { waitUntil: 'load' });
    await page.waitForTimeout(250);
    return page;
  };
  const E = (p, code) => p.evaluate(code);
  const toastText = (p) => p.evaluate(() => document.getElementById('toast').textContent);
  const video = async (p, file = 'a.webm') => {
    await p.setInputFiles('#fi-v', f(file));
    await p.waitForFunction(() => srcMode === 'video' && vidEl.readyState >= 2);
    await p.waitForTimeout(200);
  };
  const block = async (name, fn) => {
    try { await fn(); } catch (e) { step(name + ' (block aborted)', false, String(e.message).split('\n')[0]); }
  };
  const click = (p, id) => p.evaluate((i) => document.getElementById(i).click(), id);

  await block('keys', async () => {
    const p = await open();
    await E(p, () => { const t = document.getElementById('pro-custom-text'); t.closest('.section'); t.value = ''; t.style.display = 'block'; let n = t; while (n) { n.classList && n.classList.remove('hidden'); n = n.parentElement; } });
    await p.focus('#pro-custom-text');
    let chooser = 0;
    p.on('filechooser', () => chooser++);
    await p.keyboard.type('a v m i b');
    await p.waitForTimeout(200);
    step('BT-01 typing in TEXT EXAMPLE types (spaces included)', await E(p, () => document.getElementById('pro-custom-text').value === 'a v m i b'));
    step('BT-01 typing fires no shortcut', chooser === 0 && await E(p, () => appMode === 'tracker'));
    await E(p, () => document.activeElement.blur());
    await p.keyboard.press('Control+m');
    step('BT-11 Ctrl+M does nothing', await E(p, () => appMode === 'tracker'));
    await p.keyboard.press('f');
    await p.waitForTimeout(300);
    step('BT-17 F opens fullscreen', await E(p, () => !!document.fullscreenElement));
    await E(p, () => document.fullscreenElement && document.exitFullscreen());
    await click(p, 'btn-dashed');
    step('BT-06 one click turns DASHED on', await E(p, () => blobDashed === true && document.getElementById('btn-dashed').classList.contains('on')));
    await p.context().close();
  });

  await block('audio', async () => {
    const p = await open();
    await video(p);
    await click(p, 'ar-src-mic');
    await p.waitForFunction(() => AudioEngine._micInited);
    await click(p, 'ar-src-video');
    await p.waitForTimeout(150);
    step('BT-03 MIC first, then VIDEO: the video is connected', await E(p, () => !!AudioEngine.source && __edges().some((e) => e.startsWith('MediaElementAudioSourceNode') && e.includes('>AnalyserNode'))));
    const out = () => E(p, () => __edges().some((e) => e.startsWith('AnalyserNode') && e.includes('>AudioDestinationNode')));
    step('BT-02 VIDEO source: its sound reaches the speakers', await out());
    await click(p, 'ar-src-mic');
    await p.waitForTimeout(150);
    step('BT-02 MIC source: the analyser is not on the speakers', !(await out()));
    await p.context().close();
    const q = await open();
    await video(q);
    await click(q, 'ar-on-btn');
    await click(q, 'ar-src-mic');
    await q.waitForFunction(() => AudioEngine._micInited);
    step('BT-02 AR on, then MIC: mic never reaches the speakers', await E(q, () => !__edges().some((e) => e.startsWith('AnalyserNode') && e.includes('>AudioDestinationNode'))
      && !__edges().some((e) => e.startsWith('MediaStreamAudioSourceNode') && e.includes('>AudioDestinationNode'))));
    await q.context().close();
  });

  await block('files', async () => {
    const p = await open();
    await video(p);
    const url1 = await E(p, () => vidEl.src);
    await p.setInputFiles('#fi-i', f('bad.png'));
    await p.waitForTimeout(500);
    step('BT-04 a broken image says so and the video keeps playing', /Cannot open/.test(await toastText(p)) && await E(p, () => srcMode === 'video' && !vidEl.paused));
    await p.setInputFiles('#fi-v', f('bad.webm'));
    await p.waitForTimeout(700);
    step('BT-05 a broken video says so and returns to no source', /Cannot open/.test(await toastText(p)) && await E(p, () => srcMode === 'none' && !document.getElementById('drop-overlay').classList.contains('hidden')), await toastText(p));
    await video(p, 'b.webm');
    step('BT-05 the next good video starts normally', await E(p, () => srcMode === 'video') && /b\.webm/.test(await toastText(p)), await toastText(p));
    step('BT-18 the replaced object URL is revoked', await E(p, () => window.__revoked.length > 0) && await E(p, () => window.__revoked.join()).then((r) => r.includes(url1)));
    await p.setInputFiles('#fi-i', f('a.png'));
    await p.waitForTimeout(500);
    step('BT-04 a good image still loads', await E(p, () => srcMode === 'image' && !!activeImg));
    await p.context().close();
  });

  await block('session', async () => {
    const p = await open();
    const bytes = fs.readFileSync(f('a.webm')).toString('base64');
    await p.evaluate((b) => {
      const dt = new DataTransfer();
      dt.items.add(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], 'dropped.webm', { type: 'video/webm' }));
      document.getElementById('canvas-area').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
    }, bytes);
    await p.waitForFunction(() => srcMode === 'video' && vidEl.readyState >= 2);
    await click(p, 'btn-save-session');
    await p.waitForFunction(() => (JSON.parse(localStorage.getItem('bst_session_v2')) || {}).hasBlob === true, null, { timeout: 10000 }).catch(() => {});
    step('BT-07 SAVE SESSION keeps a dropped video', await E(p, () => (JSON.parse(localStorage.getItem('bst_session_v2')) || {}).hasBlob === true));
    const ctx = p.context();
    await p.close();
    const lab = await open('?synlayout=panel', { ctx });
    await lab.waitForTimeout(1200);
    step('BT-09 a Lab node does not restore the session', await E(lab, () => srcMode === 'none'));
    await lab.close();
    const full = await open('', { ctx });
    await full.waitForTimeout(1500);
    step('BT-09 standalone still restores the video', await E(full, () => srcMode === 'video'));
    await ctx.close();
  });

  await block('presets', async () => {
    const p = await open();
    const IDS = ['btn-bgfx', 'ct-edge', 'ct-fill', 'flow-ar-btn', 'btn-mirror-panels', 'btn-mirror-bg', 'btn-tracker-color', 'btn-vfx-color', 'btn-dashed'];
    const state = () => p.evaluate((ids) => ids.map((i) => document.getElementById(i).classList.contains('on')), IDS);
    const before = await state();
    for (const i of IDS) await click(p, i);
    await E(p, () => pickFromPad(30, 20, 100));
    const hex = await E(p, () => connColor);
    const set = await state();
    await click(p, 'btn-save-preset');
    for (const i of IDS) await click(p, i);
    await E(p, () => pickFromPad(200, 60, 100));
    await E(p, () => document.querySelector('.preset-item').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    step('BT-08 a preset restores the toggles that were lost', JSON.stringify(await state()) === JSON.stringify(set), JSON.stringify(await state()));
    step('BT-08 a preset restores the connection colour', await E(p, () => connColor) === hex);
    /* old preset without the new fields leaves them alone */
    await E(p, () => localStorage.setItem('bst_presets_v2', JSON.stringify([{ id: 'p_old', name: 'old', savedAt: 1, state: { sl: {}, led: { 'fx-blob': true }, seg: {}, col: {}, txt: {}, xy: [0.5, 1] } }])));
    await E(p, () => document.querySelector('.sec-head[data-sec="preset"]').click());
    await p.waitForTimeout(200);
    const s0 = await state();
    await E(p, () => document.querySelector('.preset-item').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    step('BT-08 an old preset changes none of the new toggles', JSON.stringify(await state()) === JSON.stringify(s0) && before.length === IDS.length);
    /* rename from the context menu */
    await E(p, () => document.querySelector('.preset-item').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 50, clientY: 50 })));
    await click(p, 'pctx-rename');
    await E(p, () => { const i = document.querySelector('.preset-item input'); i.value = 'renamed'; i.blur(); });
    step('R9 rename from the context menu is saved', await E(p, () => JSON.parse(localStorage.getItem('bst_presets_v2'))[0].name === 'renamed'));
    await p.context().close();
  });

  await block('damaged storage', async () => {
    const n = errs.length;
    const p = await open('', {}, {
      bst_presets_v2: 'null',
      bst_session_v2: JSON.stringify({ savedAt: 1, srcM: 'none', state: { xy: ['a', null], led: { 'fx-invert': true } } }),
    });
    await p.waitForTimeout(1000);
    step('BT-20 "null" presets: no error and the session restore runs', errs.length === n && await E(p, () => FX.invert === true), errs.slice(n).join('; '));
    step('BT-20 a non-number XY is ignored', await E(p, () => Number.isFinite(padX) && Number.isFinite(padY)));
    await E(p, () => localStorage.setItem('bst_presets_v2', '[null,{"id":"p_1","name":"x","savedAt":1}]'));
    await E(p, () => document.querySelector('.sec-head[data-sec="preset"]').click());
    await p.waitForTimeout(200);
    step('BT-20 a null entry is skipped', errs.length === n && await E(p, () => document.querySelectorAll('.preset-item').length === 1));
    await E(p, () => document.querySelector('.preset-item').click());
    await p.waitForSelector('.preset-item input', { state: 'attached', timeout: 5000 });
    const left = await p.evaluate((list) => {
      const i = document.querySelector('.preset-item input');
      for (const [value, key] of list) { i.value = value; i.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); }
      return JSON.parse(localStorage.getItem('bst_presets_v2')).filter(Boolean).length;
    }, [['', 'Backspace'], ['', 'Backspace'], ['y', 'Delete']]);
    step('BT-22 emptying the name while renaming does not delete the preset', left === 1, String(left));
    await p.context().close();
  });

  await block('webcam', async () => {
    const p = await open();
    await E(p, () => { navigator.mediaDevices.dispatchEvent(new Event('devicechange')); });
    await p.waitForTimeout(300);
    step('BT-23 plugging in a device does not ask for the camera', await E(p, () => window.__gum === 0));
    await E(p, () => { window.__gumDelay = 500; });
    await p.keyboard.press('w');
    await p.keyboard.press('w');
    await p.waitForFunction(() => srcMode === 'webcam');
    await p.waitForTimeout(700);
    step('BT-10 two presses open one stream', await E(p, () => window.__gum === 1), 'getUserMedia calls: ' + await E(p, () => window.__gum));
    await E(p, () => webcamStream.getVideoTracks()[0].dispatchEvent(new Event('ended')));
    await p.waitForTimeout(100);
    step('BT-10 unplugged camera switches the webcam off', await E(p, () => srcMode === 'none' && !webcamStream) && /disconnected/i.test(await toastText(p)));
    await E(p, () => { window.__gumDelay = 600; });
    await p.keyboard.press('w');
    await video(p);
    await p.waitForTimeout(1000);
    step('BT-10 a file picked while the prompt is open wins', await E(p, () => srcMode === 'video' && !webcamStream));
    await p.context().close();
  });

  await block('engines', async () => {
    const p = await open();
    await video(p);
    const lm = () => E(p, () => {
      const l = Array.from({ length: 33 }, (_, i) => ({ x: 0.3 + (i % 6) * 0.08, y: 0.3 + (i % 5) * 0.1, z: 0, visibility: 1 }));
      l[15] = { x: 0.6, y: 0.5, z: 0, visibility: 1 }; l[16] = { x: 0.7, y: 0.5, z: 0, visibility: 1 };
      window.__lm = l; vrOn = true; vrPoseOn = true; _vrPoseLM = l;
    });
    await lm();
    await p.waitForTimeout(500);
    const green = await E(p, () => {
      const R = _fitRect(_synBoxW, _synBoxH), j = window.__lm[11];
      const k = dc.width / _synBoxW;
      const d = dCtx.getImageData(Math.round((R.x + j.x * R.w) * k) - 2, Math.round((R.y + j.y * R.h) * k) - 2, 5, 5).data;
      let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 1] > 180 && d[i] < 110 && d[i + 2] < 200) n++;
      return n;
    });
    step('BT-12 VR POSE draws its skeleton on the picture', green >= 6, green + ' green px of 25');
    step('BT-13 the pose colour is a hex colour', await E(p, () => connColor !== '#0011ff' && /^#[0-9a-f]{6}$/i.test(connColor) && !/NaN/.test(hexToRgba(connColor, 0.5))), await E(p, () => connColor));
    await E(p, () => { vrPoseOn = true; document.getElementById('vr-pose-btn').click(); });
    step('BT-13 POSE off gives the line colour back', await E(p, () => connColor === '#0011ff'), await E(p, () => connColor));
    await E(p, () => { vrOn = false; });
    await click(p, 'drive-auto');
    await E(p, () => { P.glitch = 19; P.datamosh = 30; connWidth = 25; padY = 0.6; });
    await click(p, 'drive-manual');
    step('BT-14 AUTO off returns to the sliders', await E(p, () => P.glitch === 6 && P.datamosh === 8 && connWidth === 10 && padY === 1 && padX === 0.5), await E(p, () => [P.glitch, P.datamosh, connWidth, padX, padY].join()));
    await click(p, 'vr-on-btn');
    await E(p, () => { P.glitch = 14; P.datamosh = 18; });
    await click(p, 'vr-on-btn');
    step('BT-14 VR off returns to the sliders', await E(p, () => P.glitch === 6 && P.datamosh === 8));
    await click(p, 'mode-fixedpts');
    await p.waitForTimeout(300);
    await click(p, 'mode-freeblob');
    step('BT-14 FIXED PTS off returns to the sliders', await E(p, () => P.glitch === 6 && P.datamosh === 8 && connWidth === 10));
    await E(p, () => { const s = document.getElementById('sLW'); s.value = 4; s.dispatchEvent(new Event('input')); });
    step('BT-14 AUTO follows the Width slider', await E(p, () => _autoBaseConnWidth === 4));
    await E(p, () => { fixedPoints = [{ x: _synBoxW / 2, y: _synBoxH / 4 }]; });
    await p.setViewportSize({ width: 900, height: 600 });
    await p.waitForTimeout(500);
    step('BT-15 fixed points follow a resize', await E(p, () => Math.abs(fixedPoints[0].x - _synBoxW / 2) < 1 && Math.abs(fixedPoints[0].y - _synBoxH / 4) < 1), await E(p, () => [fixedPoints[0].x, _synBoxW / 2].join(' vs ')));
    await E(p, () => _proRunBoot());
    const stamp = await E(p, () => document.querySelectorAll('#pro-takeover-body div')[1].textContent);
    const want = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tokyo', hour: '2-digit', hourCycle: 'h23' }).format(new Date());
    step('BT-16 the PRO terminal shows local time', stamp.slice(11, 13) === want, stamp);
    await p.context().close();
  });

  await block('bridge', async () => {
    const p = await open();
    await p.route('**/__bt-host.html', (r) => r.fulfill({ contentType: 'text/html', body: `<iframe id="fx" src="${URL_}" style="width:1200px;height:700px"></iframe><iframe id="other" src="about:blank"></iframe>` }));
    await p.goto(`${BASE}/__bt-host.html`, { waitUntil: 'load' });
    await p.waitForTimeout(500);
    const fx = p.frames().find((x) => x.url().includes('blob_tracker'));
    const inv = () => fx.evaluate(() => FX.invert);
    await p.evaluate(() => {
      const t = document.getElementById('fx').contentWindow;
      const s = document.createElement('script');
      s.textContent = "parent.document.getElementById('fx').contentWindow.postMessage({type:'syn:apply-settings',payload:{leds:{'fx-invert':true}}},'*')";
      document.getElementById('other').contentDocument.body.appendChild(s);
      return !!t;
    });
    await p.waitForTimeout(300);
    step('BT-19 a message from another window is ignored', (await inv()) === false);
    await p.evaluate(() => document.getElementById('fx').contentWindow.postMessage({ type: 'syn:apply-settings', payload: { leds: { 'fx-invert': true, 'fx-panels': false, 'btn-ripple': false, 'btn-loop': false }, segs: { 'btn-play': 'btn-loop' } } }, location.origin));
    await p.waitForTimeout(300);
    step('BT-19 the shell still applies settings', (await inv()) === true);
    step('BT-19 only listed ids are clicked', await fx.evaluate(() => document.getElementById('btn-loop').classList.contains('on')));
    await p.context().close();
  });

  await block('english', async () => {
    const p = await open();
    const bad = /\b(nessun|punti|punto|sul|dei|zone luminose|caricamento|carica|permesso|Riconoscimento|Clicca|Blob nascono|modalità|ATTIVAZIONE|CONTROLLO|fino a|pronto|errore|dentro i|tranne)\b/i;
    const seen = await E(p, () => [document.body.innerText, document.body.textContent.replace(/\s+/g, ' ').slice(0, 0),
      ...[...document.querySelectorAll('[title]')].filter((e) => !e.closest('#sec-cam-ctrl')).map((e) => e.title),
      ...[...document.querySelectorAll('#panel .section:not(#sec-cam-ctrl) .det-hint, #panel .section:not(#sec-cam-ctrl) .ctrl-lbl, #fp-hint, #fp-list')].map((e) => e.textContent),
      document.getElementById('pro-custom-text').value]);
    const hit = seen.map((t) => (t || '').match(bad)).filter(Boolean)[0];
    step('BT-21 the visible page text is English', !hit, hit ? hit[0] : '');
    const toasts = [];
    for (const id of ['det-motion', 'det-luma', 'btn-bgfx', 'drive-auto']) { await click(p, id); toasts.push(await toastText(p)); }
    step('BT-21 the toasts are English', !toasts.some((t) => bad.test(t)), toasts.join(' | '));
    await p.context().close();
  });

  await block('storage', async () => {
    const p = await open();
    await video(p);
    const full = /Not saved: the browser's storage is full or blocked/;
    const press = async (b) => { await E(p, () => { document.getElementById('toast').textContent = ''; }); await click(p, b); await p.waitForTimeout(600); return toastText(p); };
    await E(p, () => { IDBObjectStore.prototype.put = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
    let said = await press('btn-save-session');
    step('SIL-06 a video that cannot be stored is said', /without the video: the browser's storage is full or blocked/.test(said), said);
    await E(p, () => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
    said = await press('btn-save-preset');
    step('SIL-06 SAVE PRESET with full storage says so', full.test(said), said);
    said = await press('btn-save-session');
    step('SIL-06 SAVE SESSION with full storage says so', full.test(said), said);
    await p.context().close();
  });

  step('no page errors', errs.length === 0, errs.join('; '));
  await browser.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
