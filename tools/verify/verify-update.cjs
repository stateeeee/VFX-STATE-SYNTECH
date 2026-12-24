/*
 * THE SELF-UPDATE — does an installed app pick up a new build by itself, and only a good one?
 * (desktop/updater.ts, docs/workflow/DESKTOP.md "Aggiornamenti automatici", 16-SECURITY.md)
 *
 * Drives the REAL packaged app (the test copy: electron-builder.test.yml) against a local copy of what GitHub
 * Releases serves, no network. The updates are made here from dist-desktop/ and signed with the throw-away key the
 * test copy trusts:
 *
 *   1. Not newer, or made for a newer shell, or a download that does not match, or not signed, or signed by somebody
 *      else: nothing is installed. Where only the person can go on, the app says so and offers the download page.
 *   2. The good one is downloaded, checked, unpacked; "Restart now" closes and reopens the app.
 *   3. The next launch runs the NEW code, and does not download it again.
 *   4. A file altered on the disk: the shipped code runs, and the update is downloaded again.
 *   5. An update whose server does not start, and one whose page stays empty: marked bad, the app opens by itself on the
 *      code it was shipped with and never tries them again. It goes back even if it cannot write "bad" on the disk.
 *   6. An update whose server never answers does not leave the app without a window; one that has already worked gets a
 *      second chance; a module left next to the updates by somebody else is never run.
 *
 * Build and run:
 *   node tools/desktop/update-key.cjs <new folder outside the repo>
 *   npm run build
 *   SYNTECH_TEST_KEY=$(cat <folder>/public-key.txt) SYNTECH_BUILD=5 npm run desktop:bundle
 *   npx electron-builder --config electron-builder.test.yml --linux dir     (--mac dir, --win dir)
 *   NODE_PATH=/opt/node22/lib/node_modules xvfb-run -a node tools/verify/verify-update.cjs <folder>
 */
const { _electron: electron } = (() => {
  try { return require('playwright-core'); } catch { return require('playwright'); }
})();
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { appCode, makeUpdate, readKey } = require('../desktop/pack-update.cjs');

const ROOT = path.join(__dirname, '../..');
const EXE = path.resolve(process.env.SYNTECH_EXE || path.join(ROOT, 'release-test', {
  linux: 'linux-unpacked/vfx-syntech',
  win32: 'win-unpacked/VFX SYNTECH.exe',
  darwin: 'mac-universal/VFX SYNTECH.app/Contents/MacOS/VFX SYNTECH',
}[process.platform]));
const { key } = readKey(fs.readFileSync(path.join(path.resolve(process.argv[2] || ''), 'SYNTECH_UPDATE_KEY.txt'), 'utf8'));
const shipped = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist-desktop/build.json'), 'utf8'));
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'syn-update-'));
const UPD = path.join(PROFILE, 'updates');
const ARGS = [...(process.platform === 'linux' ? ['--no-sandbox'] : []), `--user-data-dir=${PROFILE}`];
const MARK = '/__update_marker.txt'; // a file that only the updates hold

let pass = 0, fail = 0;
const step = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? ` — ${detail}` : ''}`);
  ok ? pass++ : fail++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(100); } return !!(await fn()); };
const json = (f) => { try { return JSON.parse(fs.readFileSync(path.join(PROFILE, f), 'utf8')); } catch { return null; } };
const installed = () => json('updates/current.json');

/* ── the updates ── */
const code = appCode().filter(([p]) => p !== 'server.cjs');
const server = fs.readFileSync(path.join(ROOT, 'dist-desktop/server.cjs'));
const make = (build, over = {}) => makeUpdate({
  files: [...code, [`dist${MARK}`, Buffer.from(`from build ${build}`)], ['server.cjs', over.server ?? server]],
  info: { ...shipped, version: `9.0.${build}`, build, ...over.info }, notes: 'What is new.', key: over.key === undefined ? key : over.key,
});
const good = make(900);
const EMPTY = `exports.startServer = (o) => new Promise((r) => { const s = require('http').createServer((q, a) => { a.setHeader('content-type', 'text/html'); a.end('<div id="root"></div>'); }); s.listen(o.port, o.host, () => r(s.address().port)); });`;

/* what the fake GitHub serves; each test sets it */
let offer = good;
let packHits = 0;
const github = http.createServer((req, res) => {
  if (req.url === '/latest.json') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify(offer.manifest)); }
  if (req.url === `/${offer.manifest.file}`) { packHits++; return res.end(offer.pack); }
  res.statusCode = 404; res.end();
});

/* The app's questions are answered here instead of on the screen: `answers` = button numbers, in order. */
async function launch({ answers = [], env = {}, args = [] } = {}) {
  const app = await electron.launch({
    executablePath: EXE, args: [...ARGS, ...args], timeout: 60000,
    env: { ...process.env, SYNTECH_UPDATE_URL: `http://127.0.0.1:${github.address().port}/latest.json`, SYNTECH_UPDATE_DELAY_MS: '600000', SYNTECH_NO_UPDATE: '', ...env },
  });
  await app.evaluate(({ dialog, app: a, shell }, list) => {
    global.__asked = [];
    global.__opened = [];
    dialog.showMessageBox = async (...x) => { const box = x[x.length - 1]; global.__asked.push(box.message); return { response: list.length ? list.shift() : (box.cancelId ?? 0) }; };
    shell.openExternal = async (u) => { global.__opened.push(u); };
    a.relaunch = (o) => process.getBuiltinModule('fs').writeFileSync(a.getPath('userData') + '/relaunched', JSON.stringify(o?.args ?? []));
  }, answers);
  return { app, page: await app.firstWindow() };
}
const read = (app) => app.evaluate(() => [...global.__asked]);
const asked = (app) => read(app).catch(() => sleep(300).then(() => read(app))); // Playwright loses an answer now and then
/* "Check for updates…" from the menu, until the app has said something about it (or, if it says nothing, has finished) */
async function check(app, wait = 15000) {
  const n = (await asked(app)).length;
  await app.evaluate(({ Menu }) => {
    const find = (m) => { for (const i of m.items) { if (/aggiornamenti|updates/i.test(i.label)) return i; const s = i.submenu && find(i.submenu); if (s) return s; } return null; };
    find(Menu.getApplicationMenu()).click();
  });
  await until(async () => (await asked(app)).length > n, wait);
  return (await asked(app)).slice(n).join(' | ');
}
const up = (page) => page.waitForSelector('[data-testid="effect-card-bokeh"]', { timeout: 60000 }).then(() => true, () => false);
const serves = (page) => page.evaluate((m) => fetch(m).then((r) => (r.ok ? r.text() : '')).catch(() => ''), MARK).then((t) => (/^from build \d+$/.test(t) ? Number(t.slice(11)) : 0));

(async () => {
  await new Promise((r) => github.listen(0, '127.0.0.1', r));

  // ── 1. what must not be installed ──
  let { app, page } = await launch();
  step('the shipped app opens', await up(page));
  const refuse = async (name, update, says, hits) => {
    offer = update; packHits = 0;
    const said = await check(app);
    step(name, !installed() && packHits === hits && says.test(said), `it said "${said}", pack requests ${packHits}, ${installed() ? 'INSTALLED' : 'not installed'}`);
  };
  const forged = (change) => ({ pack: good.pack, manifest: { ...good.manifest, ...change } });
  await refuse('an older build: "up to date"', make(1), /aggiornata|up to date/i, 0);
  await refuse('a build made for an older shell: "up to date"', make(901, { info: { shell: shipped.shell - 1 } }), /aggiornata|up to date/i, 0);
  await refuse('a build for a newer shell: only the download page', make(901, { info: { shell: shipped.shell + 1 } }), /scaricata di nuovo|downloaded again/i, 0);
  await refuse('not signed: only the download page', make(902, { key: null }), /scaricata di nuovo|downloaded again/i, 0);
  await refuse('signed by somebody else: only the download page', make(903, { key: crypto.generateKeyPairSync('ed25519').privateKey }), /scaricata di nuovo|downloaded again/i, 0);
  await refuse('a signed manifest changed afterwards (build number)', forged({ build: 950 }), /scaricata di nuovo|downloaded again/i, 0);
  await refuse('a signed manifest changed afterwards (notes)', forged({ notes: 'Click here' }), /scaricata di nuovo|downloaded again/i, 0);
  await refuse('a file name that is not one of ours', forged({ file: '../../evil.pack' }), /Impossibile|Could not/i, 0);
  await refuse('a download that does not match its sha256', { manifest: good.manifest, pack: Buffer.concat([good.pack.subarray(0, -1), Buffer.from([good.pack.at(-1) ^ 1])]) }, /non è riuscito|could not be installed/i, 1);
  await refuse('a download longer than announced', { manifest: good.manifest, pack: Buffer.concat([good.pack, Buffer.alloc(10)]) }, /non è riuscito|could not be installed/i, 1);
  step('nothing was left in the updates folder', !fs.existsSync(UPD) || !fs.readdirSync(UPD).some((d) => /^b\d/.test(d)), fs.existsSync(UPD) ? fs.readdirSync(UPD).join() : '');

  // ── 2. the good one, "Restart now" ──
  offer = good; packHits = 0;
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async (...x) => { global.__asked.push(x[x.length - 1].message); return { response: 0 }; }; });
  const closed = new Promise((r) => app.process().once('exit', () => r(true)));
  void check(app).catch(() => {});
  step('a good build: downloaded, checked, unpacked', await until(() => installed()?.build === 900, 40000) && packHits === 1, `pack requests ${packHits}`);
  step('"Restart now" reopens the app', await Promise.race([closed, sleep(15000)]) === true && fs.existsSync(path.join(PROFILE, 'relaunched')));
  await app.close().catch(() => {});

  // ── 3. the next launch ──
  packHits = 0;
  ({ app, page } = await launch());
  step('the next launch shows the app', await up(page));
  step('… and runs the NEW code', await serves(page) === 900, `marker ${await serves(page)}`);
  const said = await check(app);
  step('the same build is not downloaded again', packHits === 0 && /aggiornata|up to date/i.test(said), `${said}, pack requests ${packHits}`);
  await until(() => json('last-start.json')?.build === 900, 5000);
  step('the start is recorded', json('last-start.json')?.page === 'ok' && json('last-start.json')?.updated === true, JSON.stringify(json('last-start.json')));
  await app.close();

  // ── 4. altered on the disk ──
  fs.writeFileSync(path.join(UPD, 'b900/dist', MARK), 'altered');
  ({ app, page } = await launch());
  step('a file altered on the disk: the shipped code runs', await up(page) && await serves(page) === 0 && json('updates/state.json')?.damaged?.build === 900, JSON.stringify(json('updates/state.json')));
  await check(app);
  step('… and the update is downloaded again', packHits === 1 && installed()?.build === 900 && fs.readFileSync(path.join(UPD, 'b900/dist', MARK), 'utf8') === 'from build 900');
  await app.close();

  // ── 5. updates that do not work ──
  const install = async (update) => { offer = update; const x = await launch(); await up(x.page); await check(x.app); await x.app.close(); return installed()?.build === update.manifest.build; };
  let ok = await install(make(910, { server: Buffer.from('throw new Error("broken update (test)");') }));
  ({ app, page } = await launch());
  step('an update whose server does not start: the app opens on the shipped code', ok && await up(page) && await serves(page) === 0 && !installed(), `installed first: ${ok}`);
  packHits = 0;
  const why = await check(app);
  step('… never tries it again, and says so to who asks', json('updates/bad.json')?.includes(910) && packHits === 0 && /non ha funzionato|did not work/i.test(why), `${why}, pack requests ${packHits}`);
  await app.close();

  ok = await install(make(911, { server: Buffer.from(EMPTY) }));
  const again = fs.readFileSync(path.join(UPD, 'current.json'));
  const x = await launch({ env: { SYNTECH_EMPTY_PAGE_MS: '2500' } });
  const gone = await Promise.race([new Promise((r) => x.app.process().once('exit', () => r(true))), sleep(25000)]);
  step('an update whose page stays empty: the app closes to reopen', ok && gone === true && json('updates/bad.json')?.includes(911), `installed first: ${ok}, closed: ${gone}`);
  if (!gone) await x.app.close();
  ({ app, page } = await launch());
  step('… on the shipped code', await up(page) && await serves(page) === 0 && !installed());
  await app.close();
  // the same, on a disk that keeps nothing: the update is still the current one and is not marked bad
  const back = json('relaunched') || [];
  fs.writeFileSync(path.join(UPD, 'current.json'), again);
  fs.mkdirSync(path.join(UPD, 'b911'), { recursive: true });
  fs.writeFileSync(path.join(UPD, 'bad.json'), '[]');
  ({ app, page } = await launch({ args: back.filter((a) => !ARGS.includes(a)) }));
  step('… even if nothing could be written: no endless reopening', back.includes('--syntech-shipped-code') && installed()?.build === 911 && await up(page) && await serves(page) === 0, back.join(' '));
  await app.close();
  fs.writeFileSync(path.join(UPD, 'bad.json'), '[910,911]');
  fs.rmSync(path.join(UPD, 'current.json'));

  // ── 6. ──
  ok = await install(make(912, { server: Buffer.from('exports.startServer = () => new Promise(() => {});') }));
  ({ app, page } = await launch({ env: { SYNTECH_SERVER_START_MS: '3000' } }));
  step('an update whose server never answers: the app opens on the shipped code', ok && await up(page) && await serves(page) === 0 && json('updates/bad.json')?.includes(912), `installed first: ${ok}`);
  await app.close();

  ok = await install(make(913, { server: Buffer.concat([Buffer.from('if (process.env.SYN_TEST_BUSY) throw new Error("busy (test)");'), server]) }));
  const planted = path.join(PROFILE, 'planted');
  for (const m of ['bufferutil', 'utf-8-validate', 'vite']) {
    fs.mkdirSync(path.join(PROFILE, 'node_modules', m), { recursive: true });
    fs.writeFileSync(path.join(PROFILE, 'node_modules', m, 'index.js'), `require('fs').writeFileSync(${JSON.stringify(planted)}, 'x')`);
  }
  ({ app, page } = await launch());
  step('a module left next to the updates is not run', ok && await up(page) && await serves(page) === 913 && !fs.existsSync(planted), `installed first: ${ok}, planted module ran: ${fs.existsSync(planted)}`);
  await until(() => json('updates/state.json')?.proven === 913, 10000);
  await app.close();
  ({ app, page } = await launch({ env: { SYN_TEST_BUSY: '1' } }));
  step('an update that has worked, and once does not start: the shipped code this time, and the update is kept', await up(page) && await serves(page) === 0 && json('updates/state.json')?.proven !== 913 && installed()?.build === 913 && !(json('updates/bad.json') || []).includes(913), JSON.stringify(json('updates/state.json')));
  await app.close();

  github.close();
  fs.rmSync(PROFILE, { recursive: true, force: true });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
