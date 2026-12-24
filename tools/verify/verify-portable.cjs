/*
 * THE WINDOWS FILE, OPENED TWICE (Windows only; docs/workflow/DESKTOP.md)
 *
 * The portable .exe unpacks the app into a temporary folder and deletes it at the end. If two launches shared that
 * folder (electron-builder's default), a second double click would delete files of the app that is open. Here the real
 * published file is started, then started again: the first must keep every file and go on working.
 *
 * Run after `npx electron-builder --win`:  node tools/verify/verify-portable.cjs
 */
const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

if (process.platform !== 'win32') { console.log('SKIP  only on Windows'); process.exit(0); }

const release = path.join(__dirname, '../../release');
const exe = path.join(release, fs.readdirSync(release).find((f) => /^VFX-SYNTECH-.*-Windows\.exe$/.test(f)) || 'missing.exe');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'syn-portable-'));
const env = { ...process.env, SYNTECH_NO_UPDATE: '1' };

let pass = 0, fail = 0;
const step = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? ` — ${detail}` : ''}`);
  ok ? pass++ : fail++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(300); } return !!(await fn()); };
const lastStart = () => { try { return JSON.parse(fs.readFileSync(path.join(profile, 'last-start.json'), 'utf8')); } catch { return null; } };
const launch = () => {
  const p = spawn(exe, [`--user-data-dir=${profile}`], { env, stdio: 'ignore' });
  p.gone = new Promise((r) => { p.once('exit', () => r(true)); p.once('error', () => r(true)); });
  return p;
};
/* Windows may give the same folder in its long or in its short form (RUNNER~1) */
const folder = (d) => { try { return fs.realpathSync.native(d); } catch { return d; } };
/* the running copies of the app: [folder, process id] */
const running = () => execFileSync('powershell', ['-NoProfile', '-Command', "Get-Process -Name 'VFX SYNTECH' -ErrorAction SilentlyContinue | Where-Object Path | ForEach-Object { $_.Path + '|' + $_.Id }"], { encoding: 'utf8' })
  .split(/\r?\n/).filter(Boolean).map((l) => [folder(path.dirname(l.split('|')[0])), Number(l.split('|')[1])])
  .filter(([d]) => d.toLowerCase().includes('\\temp\\')); // not a copy left open by the test before this one
const list = (dir) => fs.readdirSync(dir, { recursive: true }).map(String).sort();

(async () => {
  const first = launch();
  step('the .exe opens and shows its page', await until(() => lastStart(), 120000) && lastStart().page === 'ok', JSON.stringify(lastStart()));
  const dirs = [...new Set(running().map(([d]) => d))];
  const dir = dirs[0] || '';
  step('it runs from a temporary folder of its own', dirs.length === 1 && path.basename(dir) === 'app' && dir.toLowerCase().includes('\\temp\\'), dirs.join(' , '));
  const before = dir ? list(dir) : [];
  const second = launch();
  step('a second double click ends by itself (the open window comes to the front)', await Promise.race([second.gone, sleep(90000)]) === true);
  const after = dir && fs.existsSync(dir) ? list(dir) : [];
  const lost = before.filter((f) => !after.includes(f));
  step('… and the open app keeps all its files', before.length > 20 && !lost.length, `${before.length} files, lost: ${lost.slice(0, 5).join()}`);
  step('… and is still open', first.exitCode === null && running().some(([d]) => d === dir));
  for (const [d, id] of running()) if (d === dir) { try { process.kill(id); } catch { /* already gone with its parent */ } }
  await Promise.race([first.gone, sleep(30000)]);
  step('nothing is left behind when it closes', await until(() => !fs.existsSync(dir), 20000), dir);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
