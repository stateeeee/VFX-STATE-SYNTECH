/*
 * THE SELF-UPDATE — does an installed app pick up a new build by itself?
 * (desktop/updater.ts, docs/workflow/DESKTOP.md "Aggiornamenti automatici")
 *
 * Drives the REAL packaged app against a local copy of what GitHub Releases
 * serves (latest.json + the .pack), no network:
 *
 *   1. A newer build is found, downloaded, checked (sha256) and unpacked into
 *      the app's data folder; "VFX SYNTECH x.y.z è pronta" is asked.
 *   2. On the next launch the app serves the NEW code (a marker file only the
 *      update holds is served) and the shell still renders.
 *   3. Nothing is downloaded when the published build is not newer.
 *   4. A pack whose sha256 does not match is refused (nothing installed).
 *   5. An update whose server crashes is marked bad: the app still opens, on
 *      the code it was shipped with, and never tries that build again.
 *   6. A build made for a newer shell is never installed.
 *
 * Build first (the shipped build must be LOWER than the pack's):
 *   npm run build && npm run desktop:bundle
 *   SYNTECH_BUILD=5 node tools/desktop/stamp-build.cjs && npx electron-builder --linux dir
 *   SYNTECH_BUILD=900 node tools/desktop/stamp-build.cjs && node tools/desktop/pack-update.cjs <scratch>/pub
 * Run:
 *   NODE_PATH=/opt/node22/lib/node_modules xvfb-run -a node tools/verify/verify-update.cjs <scratch>/pub
 */
const { _electron: electron } = (() => {
  try { return require('playwright-core'); } catch { return require('playwright'); }
})();
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '../..');
const EXE = process.env.SYNTECH_EXE || path.join(ROOT, 'release', {
  linux: 'linux-unpacked/vfx-syntech',
  win32: 'win-unpacked/VFX SYNTECH.exe',
  darwin: 'mac-universal/VFX SYNTECH.app/Contents/MacOS/VFX SYNTECH',
}[process.platform]);
const PUB = path.resolve(process.argv[2] || '');
const real = JSON.parse(fs.readFileSync(path.join(PUB, 'latest.json'), 'utf8'));
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'syn-update-'));
const UPD = path.join(PROFILE, 'updates');
const ARGS = [...(process.platform === 'linux' ? ['--no-sandbox'] : []), `--user-data-dir=${PROFILE}`];

let pass = 0, fail = 0;
const step = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  ok ? pass++ : fail++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await sleep(250); } return !!fn(); };

/* What the fake GitHub serves; each test sets it. */
let manifest = real;
let packHits = 0;
const server = http.createServer((req, res) => {
  if (req.url === '/latest.json') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(manifest)); }
  if (req.url === `/${real.file}`) { packHits++; return fs.createReadStream(path.join(PUB, real.file)).pipe(res); }
  res.statusCode = 404; res.end();
});

async function launch() {
  const port = server.address().port;
  const app = await electron.launch({
    executablePath: EXE, args: ARGS, timeout: 60000,
    env: { ...process.env, SYNTECH_UPDATE_URL: `http://127.0.0.1:${port}/latest.json`, SYNTECH_UPDATE_DELAY_MS: '300', SYNTECH_NO_UPDATE: '' },
  });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return { app, page, origin: new URL(page.url()).origin };
}
/* The server answers unknown paths with index.html (SPA fallback), so look at the body. */
const servesMarker = (origin, p) => fetch(origin + p).then((r) => r.text()).then((t) => t === 'from the update').catch(() => false);

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));

  // 3. not newer → nothing downloaded
  manifest = { ...real, build: 1 };
  let { app } = await launch();
  await sleep(3000);
  step('older build on GitHub → nothing downloaded', packHits === 0 && !fs.existsSync(path.join(UPD, 'current.json')), `pack requests ${packHits}`);
  await app.close();

  // 6. newer shell → never installed
  manifest = { ...real, shell: real.shell + 1 };
  ({ app } = await launch());
  await sleep(3000);
  step('build for a newer shell → not installed', packHits === 0 && !fs.existsSync(path.join(UPD, 'current.json')), `pack requests ${packHits}`);
  await app.close();

  // 4. wrong sha256 → refused
  manifest = { ...real, sha256: '0'.repeat(64) };
  ({ app } = await launch());
  await until(() => packHits > 0, 15000);
  await sleep(3000);
  step('sha256 mismatch → refused', packHits === 1 && !fs.existsSync(path.join(UPD, 'current.json')), `pack requests ${packHits}`);
  await app.close();

  // 1. the real update
  manifest = real;
  ({ app } = await launch());
  const ok = await until(() => fs.existsSync(path.join(UPD, 'current.json')), 60000);
  const cur = ok ? JSON.parse(fs.readFileSync(path.join(UPD, 'current.json'), 'utf8')) : null;
  step('newer build → downloaded, checked, unpacked', ok && cur.build === real.build && fs.existsSync(path.join(UPD, `b${real.build}`, 'dist', 'index.html')),
    cur ? JSON.stringify(cur) : 'no current.json');
  await app.close();

  // 2. next launch runs the update
  const MARK = '/__update_marker.txt';
  fs.writeFileSync(path.join(UPD, `b${real.build}`, 'dist', MARK.slice(1)), 'from the update');
  manifest = real; // same build again: must not download it twice
  packHits = 0;
  let page, origin;
  ({ app, page, origin } = await launch());
  await page.waitForSelector('[data-testid="effect-card-bokeh"]', { timeout: 40000 });
  step('next launch serves the NEW code', await servesMarker(origin, MARK));
  step('the updated app renders its shell', true);
  await sleep(2000);
  step('same build is not downloaded again', packHits === 0, `pack requests ${packHits}`);
  await app.close();

  // 5. a broken update → marked bad, shipped code runs
  fs.writeFileSync(path.join(UPD, `b${real.build}`, 'server.cjs'), 'throw new Error("broken update (test)");');
  ({ app, page, origin } = await launch());
  await page.waitForSelector('[data-testid="effect-card-bokeh"]', { timeout: 40000 });
  const bad = JSON.parse(fs.readFileSync(path.join(UPD, 'bad.json'), 'utf8'));
  step('broken update → app still opens on the shipped code', !(await servesMarker(origin, MARK)));
  step('broken build is marked bad', bad.includes(real.build) && !fs.existsSync(path.join(UPD, 'current.json')), JSON.stringify(bad));
  await sleep(2000);
  step('a bad build is never downloaded again', packHits === 0, `pack requests ${packHits}`);
  await app.close();

  server.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
