/*
 * THE APP PEOPLE DOWNLOAD — is it really closed? (docs/workflow/16-SECURITY.md)
 *
 * verify-desktop.cjs and verify-update.cjs drive a test copy through a debugger; the published app refuses debuggers,
 * so this looks at it from the outside, as another program on the same computer would:
 *
 *   1. It opens and shows its page (it writes last-start.json).
 *   2. Its local server answers only to its own window: everything else gets an empty 403.
 *   3. No debugger can be attached (--remote-debugging-port, --inspect), it cannot be used as a bare Node
 *      (ELECTRON_RUN_AS_NODE), no code can be slipped in (NODE_OPTIONS).
 *   4. An update that is not signed with the operator's key is not installed.
 *   5. The package holds no readable pages of ours, no source maps, no test key, and a real update key.
 *   6. Mac and Windows: a copy with one byte of app.asar changed does not open.
 *
 * Build first:  npm run build && npm run desktop:bundle && npx electron-builder --linux dir
 * Run:          xvfb-run -a node tools/verify/verify-sealed.cjs       (SYNTECH_EXE = another copy of the app)
 */
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { makeUpdate } = require('../desktop/pack-update.cjs');

const ROOT = path.join(__dirname, '../..');
const EXE = path.resolve(process.env.SYNTECH_EXE || path.join(ROOT, 'release', {
  linux: 'linux-unpacked/vfx-syntech',
  win32: 'win-unpacked/VFX SYNTECH.exe',
  darwin: 'mac-universal/VFX SYNTECH.app/Contents/MacOS/VFX SYNTECH',
}[process.platform]));
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'syn-sealed-'));
const LINUX = process.platform === 'linux' ? ['--no-sandbox'] : [];
const ORIGIN = 'http://127.0.0.1:47291';

let pass = 0, fail = 0;
const step = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? ` — ${detail}` : ''}`);
  ok ? pass++ : fail++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(200); } return !!(await fn()); };
const listens = (port) => new Promise((r) => { const s = net.connect(port, '127.0.0.1', () => { s.destroy(); r(true); }); s.once('error', () => r(false)); });
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });

function start(exe, profile, args = [], env = {}) {
  const child = spawn(exe, [...LINUX, `--user-data-dir=${profile}`, ...args], { env: { ...process.env, SYNTECH_NO_UPDATE: '1', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.text = '';
  child.stdout.on('data', (d) => { child.text += d; });
  child.stderr.on('data', (d) => { child.text += d; });
  child.gone = new Promise((r) => child.once('exit', (code, sig) => r({ code, sig })));
  child.once('error', (e) => { child.text += e; });
  return child;
}
const stop = async (child) => { child.kill(); await Promise.race([child.gone, sleep(5000)]); if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); await Promise.race([child.gone, sleep(3000)]); };
const lastStart = (profile) => { try { return JSON.parse(fs.readFileSync(path.join(profile, 'last-start.json'), 'utf8')); } catch { return null; } };

/* app.asar, read without tools: u32 4, u32 header size, u32, u32 JSON length, JSON, files */
function readAsar(file) {
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(16);
  fs.readSync(fd, head, 0, 16, 0);
  const json = Buffer.alloc(head.readUInt32LE(12));
  fs.readSync(fd, json, 0, json.length, 16);
  const base = 8 + head.readUInt32LE(4);
  const files = new Map();
  const walk = (node, rel) => { for (const [k, v] of Object.entries(node.files)) { if (v.files) walk(v, `${rel}${k}/`); else files.set(rel + k, { at: base + Number(v.offset), size: v.size }); } };
  walk(JSON.parse(json.toString('utf8')), '');
  const read = (name) => { const f = files.get(name); const b = Buffer.alloc(f.size); fs.readSync(fd, b, 0, f.size, f.at); return b; };
  return { files, read };
}

(async () => {
  if (!fs.existsSync(EXE)) throw new Error(`no packaged app at ${EXE} — build it first (see header)`);
  const resources = process.platform === 'darwin' ? path.join(path.dirname(EXE), '../Resources') : path.join(path.dirname(EXE), 'resources');

  // ── 5. what is in the package ──
  const asar = readAsar(path.join(resources, 'app.asar'));
  const names = [...asar.files.keys()];
  const ours = names.filter((n) => /\.(html|js|mjs|css)$/.test(n) && !/(^|\/)vendor\//.test(n));
  const missing = ['dist-desktop/dist/app.bin', 'dist-desktop/server.cjs', 'package.json'].filter((n) => !names.includes(n));
  if (missing.length) throw new Error(`the package holds ${names.length} files and not ${missing.join(', ')} (a Mac app is two halves put together: see "overrides" in docs/workflow/DESKTOP.md)`);
  step('no page, script or style sheet of ours in the clear', !ours.length, ours.slice(0, 5).join());
  step('no source maps', !names.some((n) => n.endsWith('.map')));
  const main = asar.read('dist-desktop/main.cjs').toString('utf8');
  const code = main + asar.read('dist-desktop/server.cjs').toString('utf8');
  step('no notes of ours in the code', !/SYNTECH-(FIX|LAB|EXPORT|PREVIEW|UNIFORM)\b|docs\/workflow/.test(code));
  const info = JSON.parse(asar.read('dist-desktop/build.json').toString('utf8'));
  step('it is not a test copy', !info.testKey, JSON.stringify(info));
  const updater = fs.readFileSync(path.join(ROOT, 'desktop/updater.ts'), 'utf8');
  const keys = [...((updater.match(/export const UPDATE_KEYS: string\[\] = \[([^\]]*)\]/) || [])[1] || '').matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  step('it trusts a real update key', keys.length > 0 && keys.every((k) => Buffer.from(k, 'base64').length === 32 && main.includes(k)), keys.join());

  // ── 1 + 3 + 4. it opens, whatever it is started with ──
  const [chromePort, nodePort] = [await freePort(), await freePort()];
  const slipped = path.join(TMP, 'slipped-in');
  const script = path.join(TMP, 'slip.cjs');
  fs.writeFileSync(script, `require('fs').writeFileSync(${JSON.stringify(slipped)}, 'x')`);
  const { pack, manifest } = makeUpdate({ files: [['dist/app.bin', Buffer.from('x')], ['server.cjs', Buffer.from('x')]], info: { version: '99.0.0', build: 999999, shell: info.shell }, key: crypto.generateKeyPairSync('ed25519').privateKey });
  const hits = [];
  const github = http.createServer((q, a) => { hits.push(q.url); a.end(q.url === '/latest.json' ? JSON.stringify(manifest) : pack); });
  await new Promise((r) => github.listen(0, '127.0.0.1', r));
  const profile = path.join(TMP, 'profile');
  fs.mkdirSync(profile);
  const app = start(EXE, profile, [`--remote-debugging-port=${chromePort}`, `--inspect=${nodePort}`], {
    NODE_OPTIONS: `--require=${script}`, SYNTECH_NO_UPDATE: '', SYNTECH_UPDATE_DELAY_MS: '500', SYNTECH_UPDATE_URL: `http://127.0.0.1:${github.address().port}/latest.json`,
  });
  await until(() => lastStart(profile) || app.exitCode !== null, 120000);
  step('the app opens and shows its page', lastStart(profile)?.page === 'ok', `${JSON.stringify(lastStart(profile))} exit ${app.exitCode} ${app.text.slice(-400)}`);

  // ── 2. its server, seen by somebody else ──
  for (const [what, url, init] of [
    ['the app', '/'], ['an effect', '/effects/bokeh/index.html'], ['the sealed code', '/app.bin'], ['a library', '/effects/vendor/three.min.js'], ['the AI status', '/api/gemini/status'],
    ['the AI', '/api/gemini/chat', { method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN }, body: '{}' }],
    ['a guessed key', '/', { headers: { 'x-syntech-app': '0'.repeat(64) } }],
  ]) {
    const r = await fetch(ORIGIN + url, init).then(async (x) => ({ status: x.status, n: (await x.arrayBuffer()).byteLength }), (e) => ({ status: String(e) }));
    step(`another program asks for ${what}: refused`, r.status === 403 && r.n < 200, JSON.stringify(r));
  }
  step('no debugger on the page (--remote-debugging-port)', !(await listens(chromePort)));
  step('no debugger on the program (--inspect)', !(await listens(nodePort)));
  step('no code slipped in through NODE_OPTIONS', !fs.existsSync(slipped));
  await until(() => hits.length > 0, 20000);
  await sleep(2500);
  step('an update signed by somebody else is not even downloaded', hits.length > 0 && hits.every((u) => u === '/latest.json') && !fs.existsSync(path.join(profile, 'updates/current.json')), hits.join());
  await stop(app);
  github.close();

  // ── 3. as a bare Node ──
  const asNode = path.join(TMP, 'as-node');
  const p2 = path.join(TMP, 'profile2');
  fs.mkdirSync(p2);
  const bare = start(EXE, p2, ['-e', `require('fs').writeFileSync(${JSON.stringify(asNode)}, 'x')`], { ELECTRON_RUN_AS_NODE: '1' });
  await until(() => fs.existsSync(asNode) || bare.exitCode !== null || lastStart(p2), 20000);
  step('it cannot be used as a bare Node (ELECTRON_RUN_AS_NODE)', !fs.existsSync(asNode));
  await stop(bare);

  // ── 6. a changed copy ──
  if (process.platform === 'linux') console.log('SKIP  a changed copy does not open: Electron checks app.asar only on Mac and Windows');
  else {
    const root = process.platform === 'darwin' ? path.join(path.dirname(EXE), '../..') : path.dirname(EXE);
    const copy = path.join(TMP, path.basename(root));
    fs.cpSync(root, copy, { recursive: true, verbatimSymlinks: true });
    const file = path.join(copy, path.relative(root, path.join(resources, 'app.asar')));
    const f = asar.files.get('dist-desktop/main.cjs');
    const fd = fs.openSync(file, 'r+');
    const b = Buffer.alloc(1);
    const at = f.at + 40; // inside the copyright line: the code itself still works
    fs.readSync(fd, b, 0, 1, at);
    fs.writeSync(fd, Buffer.from([b[0] ^ 1]), 0, 1, at);
    fs.closeSync(fd);
    const p3 = path.join(TMP, 'profile3');
    fs.mkdirSync(p3);
    const altered = start(path.join(copy, path.relative(root, EXE)), p3);
    await until(() => altered.exitCode !== null || altered.signalCode !== null || lastStart(p3), 60000);
    step('a copy with one byte of app.asar changed does not open', !lastStart(p3) && (altered.exitCode !== null || altered.signalCode !== null), altered.text.slice(-300));
    await stop(altered);
  }

  fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
