/*
 * Fogli riassuntivi e showreel delle varianti (richiede il server della cartella acceso).
 *   node brain-varianti/strumenti/anteprime.cjs fogli               → brain-varianti/anteprime/foglio-{notte,giorno}.jpg
 *   node brain-varianti/strumenti/anteprime.cjs showreel <out.mp4>  → video: ogni variante 4 s nella vista grande
 * Playwright + Chromium (preinstallati nell'ambiente cloud) e, per lo showreel, ffmpeg.
 */
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const BASE = 'http://127.0.0.1:5298/brain-varianti/';
const OUT = path.join(__dirname, '..', 'anteprime');

async function fogli() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  for (const day of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 1760, height: 1000 }, deviceScaleFactor: 1 });
    await page.addInitScript((d) => localStorage.setItem('brain-varianti:giorno', JSON.stringify(d)), day);
    await page.goto(BASE);
    await page.waitForFunction(() => window.__brainVarianti);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--tile', '400px');
      document.querySelector('.hint').remove();
    });
    // scorre tutta la pagina perché ogni tessera venga montata e animata
    const h = await page.evaluate(() => document.body.scrollHeight);
    for (let y = 0; y < h; y += 600) { await page.evaluate((v) => window.scrollTo(0, v), y); await page.waitForTimeout(250); }
    await page.evaluate(() => window.scrollTo(0, 0));
    // tiene tutte le tessere "visibili" per lo screenshot a pagina intera
    await page.setViewportSize({ width: 1760, height: await page.evaluate(() => document.body.scrollHeight) });
    await page.waitForTimeout(3500);
    const file = path.join(OUT, `foglio-${day ? 'giorno' : 'notte'}.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 82, fullPage: true });
    console.log(file);
    await page.close();
  }
  await browser.close();
}

async function showreel(out) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brain-reel-'));
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 760 }, recordVideo: { dir, size: { width: 1280, height: 760 } } });
  const page = await context.newPage();
  await page.goto(BASE);
  await page.waitForFunction(() => window.__brainVarianti);
  await page.evaluate(() => document.fonts.ready);
  const n = await page.evaluate(() => window.__brainVarianti.VARIANTS.length);
  for (let i = 0; i < n; i++) {
    await page.evaluate((k) => window.__brainVarianti.openViewer(k), i);
    await page.waitForTimeout(4000);
  }
  const video = await page.video().path();
  await context.close();
  await browser.close();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out]);
  console.log(out);
}

const [mode, arg] = process.argv.slice(2);
(mode === 'showreel' ? showreel(arg || path.join(OUT, 'showreel.mp4')) : fogli()).catch((e) => { console.error(e); process.exit(1); });
