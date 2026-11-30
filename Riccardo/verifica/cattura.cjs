// Run against the dedicated preview server; Playwright and a Chromium browser are required.
const { chromium } = require('playwright');
const { PNG } = require('pngjs');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const folder = path.resolve(__dirname, '../anteprime');
const origin = process.env.RICCARDO_URL || 'http://127.0.0.1:5199';
const snapshots = [
  ['cornice', ['argento', 'ambra', 'petrolio']],
  ['titolo', ['lacca', 'resina', 'cromo']],
  ['grafo', ['pianeti', 'sfera', 'orbite']],
];

async function holdPose(page) {
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      animation.pause();
      animation.currentTime = animation.effect.getTiming().iterations === Infinity
        ? 5920 : animation.effect.getComputedTiming().endTime;
    }
  });
}

async function run() {
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'riccardo-pixel-'));
  const options = { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };
  if (process.env.CHROMIUM_PATH) options.executablePath = process.env.CHROMIUM_PATH;
  const browser = await chromium.launch(options);
  try {
    const page = await browser.newPage({
      viewport: {width: 1440, height: 837}, deviceScaleFactor: 2048 / 1440, timezoneId: 'Europe/Rome',
    });
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    await page.clock.setFixedTime(new Date('2026-11-29T20:52:00Z'));
    await page.addInitScript(() => {
      sessionStorage.setItem('syntech.timer.app', '10000');
      let seed = 12;
      Math.random = () => {
        seed = (1664525 * seed + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      // The visual comparison fixes both wall time and the application's elapsed timer.
      const interval = window.setInterval.bind(window);
      window.setInterval = (callback, ms, ...args) => interval(() => {
        if (!window.captureLocked && typeof callback === 'function') callback(...args);
      }, ms);
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = callback => raf(t => { if (!window.captureLocked) callback(t); });
    });
    for (const day of [true, false]) {
      await page.goto(origin + '/Riccardo/?fermo&studio=precedente' + (day ? '&tema=giorno' : '&confronto'), {waitUntil: 'networkidle'});
      await page.getByTestId('ai-active-card').waitFor();
      await page.locator('[data-testid="state-pet"] canvas').waitFor();
      await page.getByTestId('nodal-node-analog').waitFor();
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map(image => image.decode().catch(() => {})));
      });
      // Still meter levels illustrate the two glass tubes without changing the real audio meter.
      await page.addStyleTag({content:
        '[data-testid="audio-meter-fill"]{height:62%!important;background:#17bd64!important}' +
        '[data-testid="audio-meter-fill-r"]{height:45%!important;background:#17bd64!important}',
      });
      await page.evaluate(() => new Promise(resolve => {
        let frames = 0;
        function settle() {
          if (++frames < 12) { requestAnimationFrame(settle); return; }
          window.captureLocked = true;
          for (const a of document.getAnimations()) {
            a.pause();
            a.currentTime = a.effect.getTiming().iterations === Infinity ? 5920 : a.effect.getComputedTiming().endTime;
          }
          resolve();
        }
        requestAnimationFrame(settle);
      }));
      if (day) {
        await page.screenshot({path:path.join(folder, '00-giorno.png')});
        continue;
      }

      const frameMask = await page.addStyleTag({content: `
        * { visibility: hidden !important; }
        html, body, #root, .syn-cage { background: transparent !important; }
        [data-testid="cage-frame"] { visibility: visible !important; }
      `});
      await page.screenshot({path:path.join(scratch,'frame.png'), omitBackground:true});
      const titleMask = await page.addStyleTag({content: `
        [data-testid="cage-frame"] { visibility: hidden !important; }
        [data-testid="hero-wordmark"] h1 { visibility: visible !important;
          background: none !important; color: white !important; -webkit-text-stroke: 0 !important;
          filter: none !important; text-shadow: none !important; }
      `});
      await page.screenshot({path:path.join(scratch,'glifi.png'), omitBackground:true});
      await titleMask.evaluate(el => el.remove());
      await frameMask.evaluate(el => el.remove());
      await page.getByTestId('cage-frame').waitFor();
      await page.waitForTimeout(240);
      await page.screenshot({path:path.join(__dirname,'base-notte.png')});
      const boxes = await page.evaluate(() => {
        const mark = document.querySelector('[data-testid="hero-wordmark"]');
        const canvas = mark.parentElement.querySelector('canvas');
        const box = e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
        const [left, top, width, height] = box(mark);
        // Descenders can extend past the line box of the original wordmark.
        const ink = [...mark.querySelectorAll('h1')].map(heading => {
          const range = document.createRange();
          range.selectNodeContents(heading);
          return range.getBoundingClientRect();
        });
        const x = Math.min(left, ...ink.map(r => r.left)) - 2;
        const y = Math.min(top, ...ink.map(r => r.top)) - 2;
        const right = Math.max(left + width, ...ink.map(r => r.right)) + 2;
        const bottom = Math.max(top + height, ...ink.map(r => r.bottom)) + 2;
        return { titolo: [x, y, right - x, bottom - y], grafo: box(canvas), dpr: devicePixelRatio };
      });
      await fs.writeFile(path.join(scratch,'regioni.json'), JSON.stringify(boxes));

      const base = PNG.sync.read(await fs.readFile(path.join(__dirname, 'base-notte.png')));
      const mask = PNG.sync.read(await fs.readFile(path.join(scratch, 'frame.png')));
      const glyph = PNG.sync.read(await fs.readFile(path.join(scratch, 'glifi.png')));
      for (const [family, values] of snapshots) {
        for (const [i, value] of values.entries()) {
          await page.evaluate(([f, v]) => { document.documentElement.dataset[f] = v; }, [family, value]);
          if (family === 'titolo') await page.waitForFunction(() => document.querySelectorAll('[data-testid="hero-wordmark"] canvas').length === 2, null, {polling:50});
          if (family === 'grafo') await page.locator('[data-testid="riccardo-brain"][data-variant="' + value + '"]').waitFor();
          const filename = family + '-' + (i+1) + '-' + value + '.png';
          await holdPose(page);
          const raw = await page.screenshot({path: path.join(scratch, filename)});
          const shot = PNG.sync.read(raw);
          // Use a registered plate for the surrounding UI. Raw browser screenshots stay
          // in scratch for independent inspection of compositor rounding and animations.
          const rect = boxes[family];
          const area = rect && [Math.floor(rect[0]*boxes.dpr), Math.floor(rect[1]*boxes.dpr),
            Math.ceil((rect[0]+rect[2])*boxes.dpr), Math.ceil((rect[1]+rect[3])*boxes.dpr)];
          for (let y = 0; y < shot.height; y++) for (let x = 0; x < shot.width; x++) {
            const k = (y * shot.width + x) * 4;
            const inArea = area ? x >= area[0] && y >= area[1] && x < area[2] && y < area[3] : mask.data[k+3] > 0;
            if (!inArea || (family === 'grafo' && glyph.data[k+3] === 255))
              base.data.copy(shot.data, k, k, k + 4);
          }
          await fs.writeFile(path.join(folder, filename), PNG.sync.write(shot));
        }
        if (family !== 'grafo') await page.evaluate(f => { delete document.documentElement.dataset[f]; }, family);
        if (family === 'titolo') await page.waitForFunction(() => !document.querySelector('[data-testid="hero-wordmark"] canvas'), null, {polling:50});
      }
      await page.evaluate(() => Object.assign(document.documentElement.dataset, {grafo:'orbite', titolo:'resina'}));
      await page.waitForFunction(() => document.querySelector('[data-testid="riccardo-brain"]') && document.querySelector('[data-testid="hero-wordmark"] canvas'), null, { polling: 50 });
      await holdPose(page);
      await page.screenshot({path:path.join(folder, '01-selezione-notte.png')});
    }
    if (errors.length) throw Error(errors.join('\n'));
    console.log(scratch);
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
