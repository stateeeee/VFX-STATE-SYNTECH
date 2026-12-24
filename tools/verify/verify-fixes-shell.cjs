// Regression checks for the app-shell fixes (audit UI-01…UI-08, EXP-05, SIL-05). Needs `npm run dev` (BASE, default :3000):
// the area-crash checks swap a source module on the fly, which only a dev server serves.
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:3000';
let pass = 0, fail = 0;
const ok = (c, m, extra = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}${extra ? ` (${extra})` : ''}`); c ? pass++ : fail++; };
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const IDS = ['blob_tracker', 'analog', 'blob_reveal', 'bokeh', 'anamorphic_lab', 'invisible', 'time_machine', 'quadtree', 'pointcloud', 'painting'];
const tid = (id) => `[data-testid="${id}"]`;

/* counts the commits in which <App/> itself rendered (React DevTools hook; nothing in the app's code) */
function renderCounter() {
  window.__appRenders = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, renderers: new Map(), inject: () => 1, checkDCE() {}, onScheduleFiberRoot() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {},
    onCommitFiberRoot(_i, root) {
      const walk = (f) => {
        for (; f; f = f.sibling) {
          if (f.type && f.type.name === 'App') { if (!f.alternate || f.flags & 1) window.__appRenders++; return true; }
          if (walk(f.child)) return true;
        }
        return false;
      };
      walk(root.current);
    },
  };
}

(async () => {
  const browser = await chromium.launch({ args: ARGS });
  const t0 = Date.now();
  const at = (s) => process.env.TIMES && console.log(`… ${s} ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  const errors = [];
  async function fresh(setup) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    page.setDefaultTimeout(20000);
    if (setup) await setup(ctx, page);
    return { ctx, page };
  }
  const load = async (page, q = '') => {
    await page.goto(`${BASE}/${q}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector(tid('nav-home'), { timeout: 60000 });
  };
  const label = (page) => page.locator(tid('nav-save')).innerText().then((t) => t.trim().toUpperCase());
  const waitLabel = (page, want) => page.waitForFunction((w) => document.querySelector('[data-testid="nav-save"]').innerText.trim().toUpperCase() === w, want, { timeout: 4000 }).then(() => true, () => false);
  const frameOf = async (page) => (await (await page.waitForSelector('iframe[data-syn-theme]')).contentFrame());
  /* Save until the effect has booted and answered */
  const saveEffect = async (page, id) => {
    for (let i = 0; i < 12; i++) {
      await page.click(tid('nav-save'));
      if (await waitLabel(page, 'SAVED')) {
        await page.waitForTimeout(1900);
        return page.evaluate((k) => JSON.parse(localStorage.getItem(k)), `syntech.effectSettings.${id}`);
      }
    }
    return null;
  };

  try {
    /* ── theme, renders, ports, save, effects, guide, drop ── */
    {
      const { ctx, page } = await fresh((c) => c.addInitScript(renderCounter));
      page.on('pageerror', (e) => errors.push(e.message));
      await load(page);

      await page.click('button[title="Toggle day / night"]');
      await load(page);
      ok(await page.locator('.syn-cage.syn-day').count() === 1, 'UI-03 the theme survives a reload without Save');
      await page.click('button[title="Toggle day / night"]');

      await page.waitForSelector(tid('port-out-IN'));
      await page.$eval(tid('port-out-IN'), (el) => { el.__kept = true; });
      await page.click('button[title="Toggle day / night"]');
      await page.click('button[title="Toggle day / night"]');
      ok(await page.$eval(tid('port-out-IN'), (el) => el.__kept === true), 'UI-01 a re-render keeps the port DOM nodes');

      const drop = await page.evaluate(() => ['dragover', 'drop'].map((type) => {
        const dt = new DataTransfer();
        dt.items.add(new File(['x'], 'clip.mp4', { type: 'video/mp4' }));
        const ev = new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt });
        document.querySelector('[data-testid="effect-search"]').closest('.syn-hole').dispatchEvent(ev);
        return ev.defaultPrevented;
      }));
      ok(drop[0] && drop[1], 'UI-08 a file dropped outside a drop zone is not opened by the browser');

      await page.evaluate(() => {
        window.__setItem = Storage.prototype.setItem;
        Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); };
      });
      await page.click(tid('nav-save'));
      ok(await waitLabel(page, 'NOT SAVED'), 'UI-05 a failed save says "Not saved"', await label(page));
      await page.evaluate(() => { Storage.prototype.setItem = window.__setItem; });

      await page.click(tid('nav-ailab'));
      await page.waitForTimeout(2500);
      const a = await page.evaluate(() => window.__appRenders);
      await page.waitForTimeout(2000);
      const rate = (await page.evaluate(() => window.__appRenders) - a) / 2;
      ok(rate < 10, 'UI-01 with the Lab on screen App does not re-render continuously', `${rate} renders/s`);

      await page.click(tid('effect-card-analog'));
      const first = await saveEffect(page, 'analog');
      ok(!!first && Number.isFinite(first.savedAt) && Math.abs(Date.now() - first.savedAt) < 60000, 'Save stores the effect settings with savedAt');

      // an answer from another origin is ignored
      await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', {
        data: { type: 'syn:settings', payload: { forged: 1 } }, origin: 'https://evil.example', source: document.querySelector('iframe[data-syn-theme]').contentWindow,
      })));
      ok(await page.evaluate(() => !('forged' in JSON.parse(localStorage.getItem('syntech.effectSettings.analog') || '{}'))), 'UI-02 a bridge message from another origin is ignored');

      // an older snapshot (no savedAt) is still applied when the effect opens
      const slider = await (await frameOf(page)).evaluate((keys) => {
        const el = [...document.querySelectorAll('input[type="range"]')].find((e) => keys.includes(e.id) && e.value !== e.min);
        return el ? { id: el.id, min: el.min } : null;
      }, Object.keys((first && (first.sliders || first)) || {}));
      if (slider) {
        await page.evaluate(({ id, min }) => {
          const s = JSON.parse(localStorage.getItem('syntech.effectSettings.analog'));
          delete s.savedAt;
          const bag = s.sliders || s;
          bag[id] = typeof bag[id] === 'number' ? Number(min) : min;
          localStorage.setItem('syntech.effectSettings.analog', JSON.stringify(s));
        }, slider);
      }
      await page.$eval('iframe[data-syn-theme]', (el) => { el.__old = true; });
      await page.click(tid('effect-card-quadtree'));
      ok(await page.$eval('iframe[data-syn-theme]', (el) => !el.__old && el.src.includes('quadtree')), 'UI-02 each effect gets its own iframe');
      await page.click(tid('effect-card-analog'));
      const applied = !!slider && await (await frameOf(page)).waitForFunction(({ id, min }) => Number(document.getElementById(id)?.value) === Number(min), slider, { timeout: 15000 }).then(() => true, () => false);
      ok(applied, 'an older snapshot without savedAt is still applied', slider ? slider.id : 'no slider found');

      await page.click(tid('nav-home'));
      await page.click(tid('top-mcp'));
      await page.click('#mcpg-title');
      await page.keyboard.press('Tab');
      ok(await page.evaluate(() => !!document.activeElement.closest('[data-testid="mcp-guide"]')), 'UI-07 Tab stays in the guide after a click on text');
      await page.click('#mcpg-title');
      await page.keyboard.press('Escape');
      ok(await page.locator(tid('mcp-guide')).count() === 0, 'UI-07 Escape works after a click on text');

      let live = [];
      for (const u of ["https://a.example/';x;'", 'https://a.example/a b', 'https://a.example/\u0007', 'https://a.example/mcp']) {
        await load(page, `?mcpUrl=${encodeURIComponent(u)}`);
        await page.click(tid('top-mcp'));
        live.push(await page.getAttribute(tid('mcp-guide'), 'data-live'));
      }
      ok(live.join('') === '0001', 'UI-06 an address with quotes, spaces or control characters is refused', live.join(''));
      await ctx.close();
    }

    at('basics');
    /* ── Home: files it cannot show · leaving an effect that is exporting ── */
    {
      const { ctx, page } = await fresh();
      await load(page);
      const wav = Buffer.alloc(44 + 1600); // sound only: 0.1 s of silence at 8 kHz
      wav.write('RIFF', 0); wav.writeUInt32LE(36 + 1600, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
      wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(1600, 40);
      const files = [['a photo it cannot read', 'photo.heic', 'image/heic', Buffer.from('not a picture')], ['a clip it cannot read', 'clip.mov', 'video/quicktime', Buffer.from('not a video')], ['a clip with sound and no picture', 'sound.mp4', 'video/mp4', wav]];
      for (const [what, name, mimeType, buffer] of files) {
        await page.setInputFiles(tid('source-file'), { name, mimeType, buffer });
        const said = await page.waitForSelector(tid('source-error'), { timeout: 8000 }).then((e) => e.textContent(), () => '');
        const left = await page.locator(`${tid('hero-image')}, ${tid('hero-video')}`).count();
        ok(/^Cannot open this (image|video)/.test(said) && left === 0, `SIL-05 ${what}: Home says so and lets it go`, said);
        await page.evaluate(() => new Promise((r) => setTimeout(r, 50)));
      }
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
      await page.setInputFiles(tid('source-file'), { name: 'ok.png', mimeType: 'image/png', buffer: png });
      await page.waitForSelector(tid('hero-image'));
      await page.waitForTimeout(400);
      ok(await page.locator(tid('hero-image')).count() === 1 && await page.locator(tid('source-error')).count() === 0, 'SIL-05 a good photo stays, and takes the message away');

      const asked = [];
      let leave = false;
      page.on('dialog', (d) => { asked.push(d.message()); return leave ? d.accept() : d.dismiss(); });
      await page.click(tid('effect-card-analog'));
      await (await frameOf(page)).evaluate(() => { window.__synExportBusy = true; });
      const open = () => page.locator('iframe[data-syn-theme][src*="analog"]').count();
      for (const id of ['nav-home', 'effect-card-quadtree', 'nav-ailab']) await page.click(tid(id));
      ok(asked.length === 3 && await open() === 1, 'EXP-05 Home, another effect and the Lab ask before they close an effect that is exporting', `${asked.length} questions`);
      leave = true;
      await page.click(tid('nav-home'));
      ok(asked.length === 4 && await open() === 0, 'EXP-05 … and close it if the answer is yes');
      await page.click(tid('effect-card-analog'));
      await frameOf(page);
      await page.click(tid('nav-home'));
      ok(asked.length === 4 && await open() === 0, 'EXP-05 an effect at rest closes without questions');
      await page.click(tid('effect-card-analog'));
      await (await frameOf(page)).evaluate(() => { window.__synStillBusy = true; });
      leave = false;
      await page.click(tid('nav-home'));
      ok(asked.length === 5 && await open() === 1, 'EXP-05 a photo being written asks too');
      await ctx.close();
    }

    at('home');
    /* ── a render error in one area leaves the rest alive ── */
    for (const [area, file] of [['lab', 'ChainLab'], ['gemini', 'AiDirector']]) {
      const { ctx, page } = await fresh((c) => c.route(new RegExp(`/src/components/${file}\\.tsx`), (r) => r.fulfill({
        contentType: 'text/javascript',
        body: 'export default function Broken() { if (!window.__areaOk) throw new Error("test: render error"); return null; }',
      })));
      try {
        await load(page);
        if (area === 'lab') await page.click(tid('nav-ailab'));
        await page.waitForSelector(tid(`error-area-${area}`), { timeout: 8000 });
        await page.click(tid('nav-home'));
        await page.click(tid('top-mcp'));
        ok(await page.locator(tid('mcp-guide')).count() === 1, `UI-04 a render error in the ${area} area leaves the rest usable`);
        await page.keyboard.press('Escape');
        if (area === 'lab') await page.click(tid('nav-ailab'));
        await page.evaluate(() => { window.__areaOk = true; });
        await page.click(tid('error-restart'));
        ok(await page.locator(tid(`error-area-${area}`)).count() === 0, `UI-04 Restart remounts the ${area} area`);
      } catch (e) {
        ok(false, `UI-04 a render error in the ${area} area leaves the rest usable`, e.message.split('\n')[0]);
      }
      await ctx.close();
    }

    at('areas');
    /* ── damaged panel layout: error screen, Reset layout brings the app back ── */
    {
      const { ctx, page } = await fresh();
      try {
        await load(page);
        await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith('react-resizable-panels:')), null, { timeout: 8000 });
        await page.waitForTimeout(500);
        await page.evaluate(() => {
          Object.keys(localStorage).filter((k) => k.startsWith('react-resizable-panels:')).forEach((k) => {
            const v = JSON.parse(localStorage.getItem(k));
            Object.keys(v).forEach((e) => { v[e] = { layout: [100] }; });
            localStorage.setItem(k, JSON.stringify(v));
          });
          localStorage.setItem('syntech.chainPresets', '[{"v":2,"name":"keep","chain":["analog"],"settings":{},"savedAt":1}]');
          localStorage.setItem('syntech.geminiKey', 'keep-me');
        });
        await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
        await page.waitForSelector(tid('error-screen'), { timeout: 20000 });
        ok(true, 'UI-04 a damaged panel layout shows the error screen, not a black window');
        await page.click(tid('error-reset-layout'));
        await page.waitForSelector(tid('nav-home'), { timeout: 30000 });
        ok(await page.locator(tid('error-screen')).count() === 0, 'UI-04 Reset layout brings the app back');
        ok(await page.evaluate(() => /"keep"/.test(localStorage.getItem('syntech.chainPresets')) && localStorage.getItem('syntech.geminiKey') === 'keep-me'), 'UI-04 Reset layout keeps presets and key');
      } catch (e) {
        ok(false, 'UI-04 damaged panel layout is recoverable', e.message.split('\n')[0]);
      }
      await ctx.close();
    }

    at('layout');
    /* ── damaged values in every syntech.* key ── */
    for (const bad of ['{not json', '[null,5,"x"]', '{"nodes":5,"wires":"x","model":5,"isDayMode":{}}']) {
      const { ctx, page } = await fresh((c) => c.addInitScript(({ bad, ids }) => {
        if (window.top !== window || sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        ['session', 'composition.v3', 'composition.v2', 'chainPresets', 'export.q', 'export.quality', 'geminiKey', 'geminiChoice', 'geminiFiles',
          'gemini.chat.art_director', 'gemini.chat.agent', 'gemini.chat.optimizer', ...ids.map((i) => `effectSettings.${i}`)]
          .forEach((k) => localStorage.setItem(`syntech.${k}`, bad));
        sessionStorage.setItem('syntech.timer.app', bad);
        sessionStorage.setItem('syntech.timer.fx.lab', bad);
      }, { bad, ids: IDS }));
      let good = false, why = '';
      try {
        await load(page);
        await page.click(tid('nav-projects'));
        await page.waitForSelector(tid('projects-modal'));
        await page.click('[data-testid="projects-modal"] button'); // [CLOSE]
        await page.click(tid('nav-ailab'));
        await page.click(tid('effect-card-analog'));
        await page.waitForSelector('iframe[data-syn-theme]');
        await page.waitForTimeout(500);
        good = await page.locator('[data-testid^="error-"]').count() === 0;
      } catch (e) { why = e.message.split('\n')[0]; }
      ok(good, `the app stays usable with every syntech.* key set to ${bad.slice(0, 20)}`, why);
      await ctx.close();
    }

    at('damaged');
    ok(errors.length === 0, 'no page errors in the normal run', errors.join(' | '));
  } finally {
    await browser.close();
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
