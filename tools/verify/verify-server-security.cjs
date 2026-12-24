/*
 * THE SERVER'S PROTECTIONS (server.ts, ai-provider.ts, ai-roles.ts; docs/workflow/16-SECURITY.md).
 *
 *   node tools/verify/verify-server-security.cjs        (about 20 s; no network, no browser, no key)
 *
 * It bundles the server as the desktop app does, starts it on free ports of this computer with a small fake dist/ and
 * mock-gemini.cjs as Google, and checks that each protection answers as it should:
 *   1 answers      headers and page policy; no server file, map or dotfile; 404 for a missing file; video ranges
 *   2 who gets in  this computer only, HOST opens it; Host, Origin and Sec-Fetch-Site; the desktop app's token
 *   3 the key      never lent by a production server unless told to; never sent anywhere but Google; masked in messages
 *   4 limits       size, encoding, structure and number of the requests in flight; uploads that stop half way
 *   5 Gemini       a lost poll, a wrong answer and a hostile one (regressions of the audit's SRV-07, 08, 10, 13, 14, 18)
 *   6 development  `npm run dev` listens once, on this computer
 * Exit 1 on any FAIL.
 */
'use strict';
const cp = require('child_process'), fs = require('fs'), http = require('http'), net = require('net'), os = require('os'), path = require('path');
const { startMockGemini, GOOD_KEY } = require('./mock-gemini.cjs');
const ROOT = path.resolve(__dirname, '..', '..');

let fails = 0, passes = 0;
const check = (ok, msg, seen) => {
  if (ok) passes++; else fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}${ok || seen === undefined ? '' : `\n        saw: ${typeof seen === 'string' ? seen : JSON.stringify(seen)}`.slice(0, 500)}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Asks until `ok(answer)` holds, 5 s at most; returns the last answer. */
async function until(get, ok) {
  for (let i = 0; ; i++) { const v = await get(); if (ok(v) || i >= 50) return v; await sleep(100); }
}

/* ── the folder the server runs in ── */

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'syntech-server-test-'));
const APP = path.join(TMP, '.config', 'app');        // under a dot folder, like the desktop app's updates on Linux
const DIST = path.join(APP, 'dist'), UPLOADS = path.join(TMP, 'uploads');
const BUNDLE = path.join(TMP, 'server.cjs'), UNITS = path.join(TMP, 'units.cjs'), SPY = path.join(TMP, 'spy.cjs');
const CLIP = Buffer.from(Array.from({ length: 5000 }, (_, i) => i % 251));
const SECRET = 'planted-server-source';
const uploadFolders = () => fs.readdirSync(UPLOADS).filter((n) => n.startsWith('syntech-upload-')).length;

function prepare() {
  const files = {
    'index.html': '<!doctype html><title>THE APP</title>', 'assets/app.js': '1;', 'assets/clip.mp4': CLIP,
    'effects/one/index.html': '<!doctype html><title>AN EFFECT</title>', 'effects/one/model.wasm': Buffer.from([0, 97, 115, 109]),
    'assets/pet.bin': 'a picture', 'app.bin': SECRET, 'server.cjs': SECRET, 'server.cjs.map': SECRET, 'assets/app.js.map': SECRET, '.env': SECRET, '.git/config': SECRET, 'effects/.keep/a.txt': SECRET,
  };
  for (const [name, data] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(DIST, name)), { recursive: true });
    fs.writeFileSync(path.join(DIST, name), data);
  }
  fs.mkdirSync(UPLOADS);
  /* loaded first in every server: writes down each address it listens on */
  fs.writeFileSync(SPY, `const n = require('net'), l = n.Server.prototype.listen;
n.Server.prototype.listen = function (...a) { this.once('listening', () => { const s = this.address(); if (s && s.port) console.log('LISTENS ' + s.address + ' ' + s.port); }); return l.apply(this, a); };`);
  const esbuild = require(path.join(ROOT, 'node_modules', 'esbuild'));
  const common = { bundle: true, platform: 'node', format: 'cjs', external: ['vite'], logLevel: 'error' };
  esbuild.buildSync({ ...common, entryPoints: [path.join(ROOT, 'server.ts')], outfile: BUNDLE });
  esbuild.buildSync({ ...common, stdin: { contents: "export * from './ai-provider'; export * from './ai-roles'; export { ApiError } from '@google/genai';", resolveDir: ROOT }, outfile: UNITS });
}

/* ── starting it ── */

const running = new Set();
const allLogs = [];

const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

/** Starts a server; resolves once it listens, or with `port: 0` if it ended first. */
async function start({ env = {}, args = [BUNDLE], cwd = APP, production = true } = {}) {
  const port = await freePort();
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GEMINI|GOOGLE|SYNTECH|ALLOWED_HOSTS|HOST$|PORT$|NODE_ENV|NODE_OPTIONS)/.test(k)));
  const child = cp.spawn(process.execPath, ['--require', SPY, ...args], {
    cwd, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...clean, TMPDIR: UPLOADS, TEMP: UPLOADS, TMP: UPLOADS, PORT: String(port), ...(production ? { NODE_ENV: 'production' } : {}), ...env },
  });
  const s = { child, port: 0, log: '', listens: () => [...s.log.matchAll(/^LISTENS (\S+) (\d+)$/gm)].map((m) => ({ address: m[1], port: Number(m[2]) })) };
  running.add(s); allLogs.push(s);
  await new Promise((ok) => {
    const read = (d) => { s.log += d; const m = /Server launched on port (\d+)[\s\S]*Gemini: .*\n/.exec(s.log); if (m) { s.port = Number(m[1]); ok(); } };
    child.stdout.on('data', read); child.stderr.on('data', read); child.once('exit', ok);
    setTimeout(ok, 40_000).unref();
  });
  s.stop = () => new Promise((ok) => { running.delete(s); if (child.exitCode !== null || child.signalCode) return ok(); child.once('exit', ok); child.kill(); });
  return s;
}

/** As the desktop shell starts it: imported, startServer() called with options (memory: { path: text }). */
const startDesktop = (options, env = {}) => start({
  env: { SYNTECH_DESKTOP: '1', ...env },
  args: ['-e', `const o = ${JSON.stringify(options)}; if (o.memory) o.memory = new Map(Object.entries(o.memory).map(([p, text]) => [p, Buffer.from(text)]));
    require(${JSON.stringify(BUNDLE)}).startServer(o).catch((e) => { console.error('NOT STARTED ' + e.message); process.exit(1); })`],
});

/* ── asking ── */

/** One request with the headers exactly as given; → { status, headers, body, json }. */
function ask(port, p = '/', { method = 'GET', headers = {}, body, to = '127.0.0.1' } = {}) {
  return new Promise((ok) => {
    const req = http.request({ host: to, port, path: p, method, agent: false, headers: { Host: `localhost:${port}`, ...headers } }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d));
      res.on('end', () => {
        const raw = Buffer.concat(parts), text = raw.toString();
        let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
        ok({ status: res.statusCode, headers: res.headers, body: text, raw, json });
      });
      res.on('error', () => ok({ status: 0, headers: {}, body: 'cut', raw: Buffer.alloc(0), json: null }));
    });
    req.setTimeout(20_000, () => req.destroy(new Error('no answer in 20 s')));
    req.on('error', (e) => ok({ status: 0, headers: {}, body: e.code || e.message, raw: Buffer.alloc(0), json: null }));
    req.end(body);
  });
}
const role = (port, body, headers = {}, name = 'agent') =>
  ask(port, `/api/gemini/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body) });
const upload = (port, headers = {}, body = CLIP) => ask(port, '/api/gemini/upload', { method: 'POST', headers: { 'Content-Type': 'video/mp4', 'x-gemini-key': GOOD_KEY, ...headers }, body });
/** A request that declares `size` bytes, sends a few and waits. */
function hang(port, p, headers, size) {
  const req = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', agent: false, headers: { Host: `localhost:${port}`, 'Content-Length': size, ...headers } });
  req.on('error', () => {}); req.on('response', (r) => r.resume());
  req.write('{"a":"aaaaaaaa');
  return req;
}
const KEY = { 'x-gemini-key': GOOD_KEY };
const canConnect = (host, port) => new Promise((ok) => {
  const s = net.connect({ host, port, timeout: 3000 }, () => { s.destroy(); ok(true); });
  s.on('error', () => ok(false)); s.on('timeout', () => { s.destroy(); ok(false); });
});

/* ── Google: the mock, behind a relay that can hold or break single answers ── */

const google = { url: '', brokenPolls: 0, holdKeyCheck: null, close: () => {} };
async function startGoogle() {
  const mock = await startMockGemini({ processingPolls: 1 });
  const relay = http.createServer(async (req, res) => {
    if (google.holdKeyCheck && /^\/v1beta\/models\/[^/:]+$/.test(req.url.split('?')[0])) await google.holdKeyCheck(req);
    if (google.brokenPolls > 0 && req.method === 'GET' && req.url.startsWith('/v1beta/files/')) { google.brokenPolls--; res.writeHead(503).end(); return; }
    const to = http.request(mock.baseUrl + req.url, { method: req.method, headers: req.headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    to.on('error', () => res.destroy());
    req.pipe(to);
  });
  await new Promise((ok) => relay.listen(0, '127.0.0.1', ok));
  Object.assign(google, { mock, url: `http://127.0.0.1:${relay.address().port}`, close: () => { relay.closeAllConnections(); relay.close(); return mock.close(); } });
}
/** Holds the next key checks: `asked` becomes true when Google was asked (false: nobody asked in 5 s), release() lets the answers go. */
function holdKeyChecks() {
  let release, asked;
  const gate = new Promise((ok) => { release = ok; });
  const seen = new Promise((ok) => { asked = ok; setTimeout(ok, 5000, false); });
  google.holdKeyCheck = () => { asked(true); return gate; };
  return { asked: seen, release: () => { google.holdKeyCheck = null; release(); } };
}

/* ── 1. what it answers ── */

const FIXED = {
  'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'SAMEORIGIN',
  'cross-origin-opener-policy': 'same-origin', 'cross-origin-resource-policy': 'same-origin',
};
const OWN_SOURCES = ["'self'", "'none'", "'unsafe-inline'", "'wasm-unsafe-eval'", 'data:', 'blob:', 'mediastream:'];

async function answers(s) {
  console.log('\n1. What it answers');
  const seen = {
    'the page': await ask(s.port, '/'), 'an effect': await ask(s.port, '/effects/one/index.html'), 'a video': await ask(s.port, '/assets/clip.mp4'),
    'the API': await ask(s.port, '/api/gemini/status'), 'a missing file': await ask(s.port, '/assets/gone.js'),
    'a refused request': await ask(s.port, '/api/gemini/status', { headers: { Host: 'evil.example' } }),
  };
  for (const [what, r] of Object.entries(seen)) {
    const off = Object.entries(FIXED).filter(([k, v]) => r.headers[k] !== v).map(([k]) => k);
    check(!off.length && !!r.headers['permissions-policy'] && !!r.headers['content-security-policy'] && !r.headers['x-powered-by'], `${what}: all the protection headers, no x-powered-by`, off.join() || r.headers);
  }
  const page = seen['the page'];
  const allowed = page.headers['permissions-policy'].split(', ');
  check(['camera', 'microphone', 'display-capture', 'fullscreen', 'autoplay'].every((f) => allowed.includes(`${f}=(self)`)), 'camera, microphone, screen capture, fullscreen and autoplay stay with the app', allowed);
  check(['geolocation', 'usb', 'serial', 'hid', 'midi', 'payment'].every((f) => allowed.includes(`${f}=()`)), 'position, USB, serial, HID, MIDI and payment are off', allowed);

  const policy = new Map(page.headers['content-security-policy'].split('; ').map((d) => { const [name, ...src] = d.split(' '); return [name, src]; }));
  const foreign = [...policy].flatMap(([d, src]) => src.filter((x) => !OWN_SOURCES.includes(x)).map((x) => `${d} ${x}`));
  check(!foreign.length, 'page policy: no other host, no wildcard, no eval', foreign);
  check(['default-src', 'script-src', 'connect-src', 'frame-src', 'worker-src'].every((d) => policy.get(d)?.includes("'self'")) && policy.get('frame-ancestors')?.join() === "'self'"
    && ['object-src', 'base-uri', 'form-action'].every((d) => policy.get(d)?.join() === "'none'"), 'page policy: everything from this server; no plugins, no <base>, no forms, no foreign frame', page.headers['content-security-policy']);

  for (const p of ['/server.cjs', '/server.cjs.map', '/assets/app.js.map', '/.env', '/.git/config', '/effects/.keep/a.txt', '/SERVER.CJS', '/server.cj%73', '/server%2Ecjs',
    '/server.cjs.', '/server.cjs%20', '/server.cjs::$DATA', '/server.cjs/', '/assets/..%2Fserver.cjs', '/assets/%2e%2e/.env', '/%5C.env', '//server.cjs', '/server.cjs?x=1', '/app.bin', '/APP.BIN', '//app.bin', '/app%2Ebin', '/assets/../app.bin']) {
    const r = await ask(s.port, p);
    check(r.status >= 400 && !r.body.includes(SECRET), `${p} is not served (${r.status})`, r.body);
  }
  for (const p of ['/effects/gone/index.html', '/effects/gone', '/assets/gone', '/gone.js', '/favicon.ico', '/%E0%A4%A']) {
    const r = await ask(s.port, p);
    check(r.status >= 400 && r.status < 500 && !r.body.includes('THE APP'), `${p}, which does not exist, is an error and not the app's page (${r.status})`, `${r.status} ${r.body}`);
  }
  for (const [p, title] of [['/assets/pet.bin', 'a picture'], ['/', 'THE APP'], ['/some/view', 'THE APP'], ['/?intro', 'THE APP'], ['/effects/one/', 'AN EFFECT']]) {
    const r = await ask(s.port, p);
    check(r.status === 200 && r.body.includes(title), `${p} opens`, `${r.status} ${r.body}`);
  }
  const part = await ask(s.port, '/assets/clip.mp4', { headers: { Range: 'bytes=1000-1999' } });
  check(part.status === 206 && part.headers['content-range'] === 'bytes 1000-1999/5000' && part.raw.equals(CLIP.subarray(1000, 2000)), 'a video is served by ranges, exact bytes', part.headers);
  const wasm = await ask(s.port, '/effects/one/model.wasm');
  check(wasm.status === 200 && wasm.headers['content-type'] === 'application/wasm', 'a wasm module keeps the type browsers require', wasm.headers['content-type']);
}

/** The desktop app: its pages are not on the disk, startServer() gets them in a map. */
async function heldInMemory() {
  const appToken = 'c4d5'.repeat(16), mine = { 'x-syntech-app': appToken };
  const s = await startDesktop({ port: 0, host: '127.0.0.1', distPath: DIST, appToken, memory: {
    'index.html': '<!doctype html><title>HELD APP</title>', 'effects/two/index.html': '<!doctype html><title>HELD EFFECT</title>', 'effects/two/fx.js': '2;',
  } });
  const get = (p, headers = {}, method = 'GET') => ask(s.port, p, { method, headers: { ...mine, ...headers } });
  const own = ['date', 'etag', 'last-modified', 'accept-ranges', 'content-length']; // of each file
  const rest = (r) => JSON.stringify(Object.entries(r.headers).filter(([k]) => !own.includes(k)).sort()).toLowerCase();
  const disk = await get('/effects/one/index.html'), bad = [];
  for (const [p, title] of [['/', 'HELD APP'], ['/index.html', 'HELD APP'], ['/some/view', 'HELD APP'], ['/effects/two/index.html', 'HELD EFFECT'], ['/effects/tw%6F/index.html?x', 'HELD EFFECT']]) {
    const r = await get(p);
    if (r.status !== 200 || !r.body.includes(title) || rest(r) !== rest(disk)) bad.push(`${p} ${r.status} ${r.body.slice(0, 60)} ${rest(r)}`);
  }
  check(disk.body.includes('AN EFFECT') && !bad.length, 'pages held in memory open, before the ones on the disk and with the same type, policy and headers', bad);

  const js = await get('/effects/two/fx.js'), head = await get('/effects/two/fx.js', {}, 'HEAD'), again = await get('/effects/two/fx.js', { 'If-None-Match': js.headers.etag });
  check(js.body === '2;' && /^application\/javascript/.test(js.headers['content-type']) && head.status === 200 && head.body === '' && head.headers['content-length'] === '2' && again.status === 304,
    '…a script has its type, HEAD has no body, an unchanged file is not sent twice', [js.headers['content-type'], head.status, head.headers['content-length'], again.status]);
  const refused = [];
  for (const p of ['/app.bin', '/effects/two/gone.js', '/effects/three/index.html', '/%', '/effects/%E0%A4%A/index.html', '/effects/two%2']) {
    const r = await get(p);
    if (![400, 404].includes(r.status) || r.body !== 'Not found') refused.push(`${p} ${r.status} ${r.body}`);
  }
  const outside = await ask(s.port, '/effects/two/index.html');
  check(!refused.length && outside.status === 403 && outside.body === '', '…the sealed file, missing ones and broken addresses are a plain 404; without the token nothing opens', [...refused, outside.status]);
  await s.stop();
}

/* ── 2. who gets in ── */

async function whoGetsIn(s) {
  console.log('\n2. Who gets in');
  const others = Object.values(os.networkInterfaces()).flat().filter((i) => i && !i.internal && i.family === 'IPv4').map((i) => i.address);
  if (process.platform === 'linux') others.push('127.0.0.2'); // answers only when a server listens on every address
  const reached = async (port) => (await Promise.all(others.map((h) => canConnect(h, port)))).filter(Boolean).length;

  check(s.listens().length === 1 && s.listens()[0].address === '127.0.0.1', 'by default it listens on 127.0.0.1 only', s.listens());
  check(await reached(s.port) === 0, `not reachable at this computer's other addresses (${others.length} tried)`);
  check(/^Open to: this computer only .*HOST=0\.0\.0\.0/m.test(s.log), 'the boot log says so, and how to open it', s.log);

  const open = await start({ env: { HOST: '0.0.0.0', ALLOWED_HOSTS: 'studio.example.com' } });
  check(open.listens()[0]?.address === '0.0.0.0' && await reached(open.port) === others.length, 'HOST=0.0.0.0 opens it to the network', open.listens());
  check(/^Open to: every device on this network .*remove HOST/m.test(open.log), 'the boot log says so, and how to close it', open.log);
  const name = await start({ env: { HOST: 'studio-mac' } });
  check(name.listens()[0]?.address === '127.0.0.1' && /HOST="studio-mac" ignored/.test(name.log), "a HOST that is the computer's name does not open it", name.log);
  await name.stop();

  const status = (port, headers) => ask(port, '/api/gemini/status', { headers });
  const at = `localhost:${s.port}`;
  const cases = [
    ['no Origin, no Sec-Fetch-Site (curl, an old browser)', {}, 200],
    ['typed in the address bar', { 'Sec-Fetch-Site': 'none' }, 200],
    ["the app's own page", { 'Sec-Fetch-Site': 'same-origin', Origin: `http://${at}` }, 200],
    ["the app's own page, Origin blanked by the browser", { 'Sec-Fetch-Site': 'same-origin', Origin: 'null' }, 200],
    ['a phone by IP address (no Sec-Fetch-Site there)', { Host: '192.168.1.20:3000', Origin: 'http://192.168.1.20:3000' }, 200],
    ['an iPad whose browser blanks Origin, key pasted', { Host: '192.168.1.20:3000', Origin: 'null', ...KEY }, 200],
    ['an iPad whose browser blanks Origin, JSON', { Host: '192.168.1.20:3000', Origin: 'null', 'Content-Type': 'application/json' }, 200],
    ['an iPad by Bonjour name', { Host: 'studio-mac.local:3000', Origin: 'http://studio-mac.local:3000' }, 200],
    ['Host evil.example', { Host: 'evil.example' }, 403],
    ['Host localhost.evil.example', { Host: 'localhost.evil.example' }, 403],
    ['Sec-Fetch-Site: cross-site', { 'Sec-Fetch-Site': 'cross-site' }, 403],
    ['Sec-Fetch-Site: same-site', { 'Sec-Fetch-Site': 'same-site' }, 403],
    ['Origin of another site', { Origin: 'https://evil.example' }, 403],
    ['Origin of another port of this computer', { Origin: `http://localhost:${s.port + 1}` }, 403],
    ['Origin of another device', { Origin: 'http://192.168.1.66:3000' }, 403],
    ['a lookalike Origin', { Origin: `http://${at}.evil.example` }, 403],
    ['Origin null, nothing to vouch for it', { Origin: 'null' }, 403],
    ['Origin null with what a foreign form can send', { Origin: 'null', 'Content-Type': 'text/plain;charset=UTF-8' }, 403],
    ['Origin null from a page the browser calls foreign', { 'Sec-Fetch-Site': 'cross-site', Origin: 'null', 'Content-Type': 'application/json' }, 403],
    ['a foreign Origin that claims same-origin', { 'Sec-Fetch-Site': 'same-origin', Origin: 'https://evil.example' }, 403],
  ];
  for (const [what, headers, want] of cases) {
    const r = await status(s.port, headers);
    check(r.status === want && (want === 200 || r.json?.error === 'bad_request'), `${want === 200 ? 'answered' : 'refused '}: ${what}`, `${r.status} ${r.body}`);
  }
  check((await status(open.port, { Host: 'studio.example.com' })).status === 200, 'a name ALLOWED_HOSTS lists is answered');
  check((await status(open.port, { Host: `127.0.0.1:${open.port}`, Origin: 'https://studio.example.com' })).status === 200, '…also behind a proxy that rewrites Host');
  await open.stop();

  const appToken = 'f3a1'.repeat(16), app = await startDesktop({ port: 0, host: '127.0.0.1', distPath: DIST, appToken });
  const paths = ['/', '/index.html', '/assets/app.js', '/effects/one/index.html', '/gone.js', '/api/gemini/status', '/api/nothing'];
  for (const [what, headers] of [['no token', {}], ['a wrong one', { 'x-syntech-app': 'f3a1'.repeat(15) + 'f3a2' }], ['the start of it', { 'x-syntech-app': appToken.slice(0, 63) }], ['it twice', { 'x-syntech-app': [appToken, appToken] }], ['an empty one', { 'x-syntech-app': '' }]]) {
    const bad = [];
    for (const p of paths) { const r = await ask(app.port, p, { headers }); if (r.status !== 403 || r.body !== '') bad.push(`${p} ${r.status} ${r.body.slice(0, 40)}`); }
    check(!bad.length, `desktop app, ${what}: an empty 403 for pages, files, effects and the API`, bad);
  }
  const got = await Promise.all(paths.map((p) => ask(app.port, p, { headers: { 'x-syntech-app': appToken } }).then((r) => r.status)));
  check(got.join() === '200,200,200,200,404,200,404', "desktop app, its own window (the token): everything as usual", got);
  check(app.listens().length === 1 && app.listens()[0].address === '127.0.0.1' && !app.log.includes(appToken), 'desktop app: one address, and the token is never logged', app.log);
  await app.stop();
  const old = await startDesktop({ port: 0, host: '127.0.0.1', distPath: DIST });
  check((await ask(old.port, '/')).status === 200, 'desktop app without a token (an older shell): answers as before');
  await old.stop();
  const none = await startDesktop({ port: 0, host: '127.0.0.1', distPath: DIST, appToken: '' });
  check(none.port === 0 && /NOT STARTED/.test(none.log), 'an empty token does not start a server open to everyone', none.log);
}

/* ── 3. the key ── */

const SERVER_KEY = `AIza${'S'.repeat(35)}`, NEW_KEY = `AQ.${'Ab1_-'.repeat(9)}`;

async function theKey(s, units) {
  console.log('\n3. The key');
  const lent = async (port, headers) => (await ask(port, '/api/gemini/status', { headers })).json?.serverKey;
  const n = google.mock.log.length;
  check(await lent(s.port) === false && (await ask(s.port, '/api/gemini/key', { method: 'POST' })).json?.error === 'no_key' && (await ask(s.port, '/api/gemini/models')).status === 401 && google.mock.log.length === n,
    "a production server keeps its key to itself, even from this computer's browser");
  check(/server key: set but not used: .*GEMINI_KEY_LOCAL=1/.test(s.log), 'the boot log says so', s.log);
  const local = await start({ env: { GEMINI_API_KEY: SERVER_KEY, GEMINI_KEY_LOCAL: '1' } });
  check(await lent(local.port) === true, 'GEMINI_KEY_LOCAL=1 lends it to this computer');
  check(await lent(local.port, { 'X-Forwarded-For': '203.0.113.7' }) === false && await lent(local.port, { Host: '192.168.1.20:3000' }) === false, '…never to a relayed request or another address');
  await local.stop();
  const desk = await startDesktop({ port: 0, host: '127.0.0.1', distPath: DIST }, { GEMINI_API_KEY: SERVER_KEY });
  check(await lent(desk.port) === true, 'the desktop app still uses the key in its own settings file');
  await desk.stop();

  /* where the SDK would send a key: its effective address, no request made */
  const target = (env, key) => {
    delete process.env.GEMINI_BASE_URL; delete process.env.GOOGLE_GEMINI_BASE_URL;
    Object.assign(process.env, env);
    const warn = console.warn; console.warn = () => {};
    try { return new URL(units.getClient(key).apiClient.getBaseUrl()).host; } finally { console.warn = warn; }
  };
  const GOOGLE = 'generativelanguage.googleapis.com';
  const cases = [
    ['nothing set', {}, GOOGLE], ["another tool's GOOGLE_GEMINI_BASE_URL", { GOOGLE_GEMINI_BASE_URL: 'https://relay.example/' }, GOOGLE],
    ['GEMINI_BASE_URL on another host', { GEMINI_BASE_URL: 'https://relay.example/' }, GOOGLE], ['a disguised one', { GEMINI_BASE_URL: 'http://127.0.0.1@relay.example/' }, GOOGLE],
    ['a lookalike', { GEMINI_BASE_URL: 'http://127.0.0.1.relay.example/' }, GOOGLE], ['another device', { GEMINI_BASE_URL: 'http://192.168.1.66:4010' }, GOOGLE], ['not an address', { GEMINI_BASE_URL: 'relay' }, GOOGLE],
    ["the suites' mock on this computer", { GEMINI_BASE_URL: 'http://127.0.0.1:4010' }, '127.0.0.1:4010'],
  ];
  cases.forEach(([what, env, want], i) => { const got = target(env, `key-${i}`); check(got === want, `with ${what} the key goes to ${want}`, got); });

  const says = (status, message) => units.classifyError(new units.ApiError({ status, message: JSON.stringify({ error: { code: status, message, status: 'X' } }) }));
  for (const key of [SERVER_KEY, NEW_KEY]) {
    const f = says(403, `Consumer 'api_key:${key}' has been suspended.`);
    check(f.message.includes('[key]') && !f.message.includes(key.slice(0, 12)), `a key like ${key.slice(0, 4)}… is masked in messages`, f.message);
  }
}

/* ── 4. limits ── */

const frames = (size) => ({ source: { kind: 'image' }, media: [{ mimeType: 'image/jpeg', data: 'A'.repeat(size), label: 'SOURCE photo' }] });
const MB = 1024 * 1024;

async function limits(s) {
  console.log('\n4. Limits');
  const kind = (r) => `${r.status} ${r.json?.error}`;
  const says = (r, want, msg) => check(kind(r) === want, msg, `${r.status} ${r.body.slice(0, 200)}`);
  says(await role(s.port, {}), '400 no_media', 'an empty request without a key still hears what is missing');
  says(await role(s.port, frames(2000), {}, 'art-director'), '401 no_key', 'a real one without a key: paste a key');
  says(await role(s.port, 'x'.repeat(200_000)), '401 no_key', 'a big one without a key is not read');
  says(await role(s.port, frames(11 * MB), KEY, 'art-director'), '200 undefined', 'an 11 MB request is accepted and answered');
  const big = Buffer.alloc(12 * MB + 1, 'A');
  const declared = await role(s.port, big, KEY);
  check(kind(declared) === '413 too_large' && /limit 12 MB/.test(declared.json.message), 'over 12 MB: 413 in the panel’s words', declared.body);
  const slow = await new Promise((ok) => { // a proxy that is still sending when the answer is decided
    const req = http.request({ host: '127.0.0.1', port: s.port, path: '/api/gemini/agent', method: 'POST', agent: false, headers: { Host: `localhost:${s.port}`, 'Content-Type': 'application/json', 'Content-Length': 13 * MB, ...KEY } }, (r) => { r.resume(); ok(`${r.statusCode} ${sent ? 'after' : 'before'} the last byte`); });
    let sent = false;
    req.on('error', (e) => ok(e.code));
    req.write(Buffer.alloc(MB)); setTimeout(() => { sent = true; req.end(Buffer.alloc(12 * MB)); }, 500);
  });
  check(slow === '413 after the last byte', '…told only when the sender is done: a proxy hears the reason, not a broken connection', slow);
  check(kind(await role(s.port, big, { ...KEY, 'Transfer-Encoding': 'chunked' })) === '413 too_large', '…also when the size is not declared');
  const t0 = Date.now(), nested = await role(s.port, `[${'[],'.repeat(3 * MB)}[]]`, KEY);
  check(kind(nested) === '413 too_large' && Date.now() - t0 < 1500, 'a request made only of brackets is refused unparsed', `${kind(nested)} in ${Date.now() - t0} ms`);
  check(kind(await role(s.port, require('zlib').gzipSync('{}'), { ...KEY, 'Content-Encoding': 'gzip' })) === '415 bad_request', 'a compressed request is refused (it can hide a thousand times its size)');
  check(kind(await role(s.port, '{"media": [', KEY)) === '400 bad_request' && kind(await ask(s.port, '/api/%E0%A4%A')) === '400 bad_request' && kind(await ask(s.port, '/api/nothing')) === '404 bad_request',
    'broken JSON, a broken address, an unknown one: 400, 400, 404 in the panel’s words');

  const held = Array.from({ length: 4 }, () => hang(s.port, '/api/gemini/agent', { ...KEY, 'Content-Type': 'application/json' }, 12 * MB));
  const busy = await until(() => role(s.port, {}, KEY), (r) => r.status === 429);
  check(kind(busy) === '429 upstream', 'with four of the largest requests in flight the next one waits its turn (429)', busy.body);
  held.forEach((r) => r.destroy());
  check(kind(await until(() => role(s.port, {}, KEY), (r) => r.status !== 429)) === '400 no_media', '…and is served once they are gone');
  check(!/server_error|aborted/.test(s.log), 'a browser that hangs up is not logged as an error', s.log);

  /* uploads */
  let hold = holdKeyChecks();
  const starts = google.mock.uploadStarts.length;
  const refused = upload(s.port, { 'x-gemini-key': 'made-up' });
  const asked = await hold.asked; await sleep(200);
  check(asked && uploadFolders() === 0, 'an upload is not written to disk before Google knows the key', `asked ${asked}, ${uploadFolders()} folders`);
  hold.release();
  check(kind(await refused) === '401 invalid_key' && google.mock.uploadStarts.length === starts, 'a made-up key: 401, nothing sent on');

  const noFolder = () => until(async () => uploadFolders(), (n) => n === 0);
  for (let i = 0; i < 3; i++) { // the browser leaves while the key is being checked
    hold = holdKeyChecks();
    const gone = hang(s.port, '/api/gemini/upload', { ...KEY, 'Content-Type': 'video/mp4' }, MB);
    await hold.asked; gone.destroy(); await sleep(100); hold.release();
    await sleep(100);
  }
  check(await noFolder() === 0, 'three uploads abandoned at the start leave nothing on disk');
  const three = Array.from({ length: 3 }, () => hang(s.port, '/api/gemini/upload', { ...KEY, 'Content-Type': 'video/mp4' }, MB));
  await until(async () => uploadFolders(), (n) => n === 3);
  const fourth = await upload(s.port);
  check(uploadFolders() === 3 && kind(fourth) === '429 upstream', '…and gave their place back: three new ones start, the fourth waits (429)', `${uploadFolders()} folders, ${kind(fourth)}`);
  three.forEach((r) => r.destroy());
  check(await noFolder() === 0, 'uploads that stop half way leave nothing on disk');
}

/* ── 5. Gemini ── */

async function gemini(s, units) {
  console.log('\n5. Gemini');
  google.brokenPolls = 2;
  const deletes = google.mock.fileDeletes.length, up = await upload(s.port);
  check(up.status === 200 && !!up.json?.fileUri && google.brokenPolls === 0 && google.mock.fileDeletes.length === deletes && google.mock.uploads.at(-1).bytes === CLIP.length,
    'two lost polls in a row do not throw away a finished upload', up.body);

  process.env.GEMINI_BASE_URL = google.mock.baseUrl; delete process.env.GOOGLE_GEMINI_BASE_URL;
  const answer = (text) => google.mock.failNext({ status: 200, body: { candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] } });
  const ask1 = () => units.generateJson({ apiKey: GOOD_KEY, model: 'gemini-4-hydrogen', effort: 'default', systemInstruction: 'x', parts: [{ text: 'x' }], responseJsonSchema: {} });
  for (const [what, text] of [['bare', '{"a":1}'], ['in a json fence', '```json\n{"a":1}\n```'], ['in a plain fence', ' ```\n {"a":1} \n``` ']]) {
    answer(text);
    check((await ask1()).value.a === 1, `an answer ${what} is read`);
  }
  answer(`\`\`\`json\n{"a":"${' '.repeat(300_000)}x"}\n\`\`\``);
  const t = Date.now(), long = await ask1();
  check(long.value.a.length === 300_001 && Date.now() - t < 1500, 'an answer with 300,000 spaces in a row is read at once', `${Date.now() - t} ms`);

  const says = (status, message) => units.classifyError(new units.ApiError({ status, message: JSON.stringify({ error: { code: status, message, status: 'INVALID_ARGUMENT' } }) })).kind;
  check(says(400, 'Invalid JSON payload received. Unknown name "x"') === 'bad_request' && says(400, 'Request payload size exceeds the limit: 20971520 bytes.') === 'too_large', '"payload" alone is not "too much media"');
  const waits = [[0.2, '1 s'], [59.4, '1 min'], [90, '2 min'], [3599, '1 h'], [7199, '2 h'], [27672, '7 h 41 min']].map(([sec, want]) => [units.humanDelay(`${sec}s`), want]);
  check(waits.every(([got, want]) => got === want), 'waiting times read like a clock (never "1 h 60 min")', waits);

  const param = { key: 'analog.a', label: 'A', type: 'number', min: 0, max: 1, step: 0.1, value: 0, hint: 'Look', locked: false };
  const chainOf = (...order) => ({ order, params: [param], fps: 60, audioMode: 'off', audioActive: false });
  const ctx = { cues: true, chainOpen: true, grid: null, durationSec: null };
  const agent = (raw, chain, more = {}) => units.validateAgent(raw, chain, { ...ctx, ...more });
  const four = chainOf('analog', 'bokeh', 'quadtree', 'painting'), set = { params: [{ key: 'analog.a', value: 0.5 }], summary: '' };
  for (const chain of [['analog', 'bokeh', 'quadtree'], four.order]) {
    const r = agent({ ...set, chain }, four);
    check(!r.chain && r.plan.params.length === 1, `four effects, Gemini repeats ${chain.length}: the chain stays whole and the settings are kept`, r);
  }
  check(agent({ ...set, chain: ['bokeh', 'analog'] }, four).chain?.join() === 'bokeh,analog' && agent({ ...set, chain: ['analog', 'quadtree', 'bokeh'] }, four).chain?.join() === 'analog,quadtree,bokeh', '…while a different chain is still a change');
  check(agent({ params: [], cues: [], summary: 'Ho tolto PAINTING.', chain: ['analog', 'bokeh', 'quadtree'] }, four).chain?.join() === 'analog,bokeh,quadtree', '…and taking away the last effect works (no settings with it)');
  const five = chainOf(...four.order, 'invisible');
  check(agent({ params: [], cues: [], summary: '', chain: ['analog', 'bokeh', 'quadtree', 'painting'] }, five).chain?.length === 4 && units.planSchema(five, { chain: true }).properties.chain.maxItems === 5, '…an answer can name every effect of a long chain');
  const ghosts = Array.from({ length: 20_000 }, (_, i) => ({ key: `analog.ghost${i}${'x'.repeat(i % 7 ? 0 : 5000)}`, value: 1 }));
  const flood = agent({ params: ghosts, summary: '' }, four);
  check(flood.dropped.length === 60 && / more$/.test(flood.dropped[59]) && JSON.stringify(flood).length < 20_000, '20,000 invented controls: 60 short lines, the last says how many more', `${flood.dropped.length} lines, ${JSON.stringify(flood).length} characters`);
  const late = agent({ params: [], summary: '', cues: [{ at: 1e306, label: 'X', params: set.params }, { at: 5, label: 'Y', params: set.params }] }, four);
  check(late.plan.cues.length === 1 && late.plan.cues[0].at === 5 && !JSON.stringify(late).includes('"at":null'), 'an absurd cue time is refused when the clip length is unknown', late.plan.cues);
}

/* ── 6. development ── */

async function development() {
  console.log('\n6. Development');
  const dev = await start({ production: false, cwd: ROOT, args: ['--import', 'tsx', 'server.ts'], env: { HOST: '', ALLOWED_HOSTS: '', GEMINI_API_KEY: '', GEMINI_MODEL: '', GEMINI_BASE_URL: '', DISABLE_HMR: 'true' } });
  check(dev.listens().length === 1 && dev.listens()[0].address === '127.0.0.1', '`npm run dev` opens one port, on this computer (no second one for the reload)', dev.listens().length ? dev.listens() : dev.log);
  const page = await ask(dev.port, '/', { headers: { Accept: 'text/html' } });
  check(page.status === 200 && page.body.includes('/@vite/client') && page.headers['content-security-policy'] === "frame-ancestors 'self'", 'it serves the page through Vite, with a policy that leaves the reload working', page.headers);
  check((await ask(dev.port, '/effects/bokeh/index.html')).status === 200 && (await ask(dev.port, '/effects/gone/index.html')).status === 404, 'effects open, a missing one is a 404');
  await dev.stop();
}

(async () => {
  const t0 = Date.now();
  setTimeout(() => { console.log('FAIL  the suite did not finish in 3 minutes'); running.forEach((s) => s.stop()); setTimeout(process.exit, 1000, 1); }, 180_000);
  try {
    prepare();
    const units = require(UNITS);
    await startGoogle();
    const s = await start({ env: { GEMINI_API_KEY: SERVER_KEY, GEMINI_BASE_URL: google.url } });
    if (!s.port) throw new Error(`the server did not start:\n${s.log}`);
    await answers(s);
    await heldInMemory();
    await whoGetsIn(s);
    await theKey(s, units);
    await limits(s);
    await gemini(s, units);
    await s.stop();
    await development();
    const logs = allLogs.map((x) => x.log).join('');
    check(![GOOD_KEY, SERVER_KEY, 'made-up'].some((k) => logs.includes(k)), 'no key in any log line');
  } catch (e) {
    check(false, `the suite stopped: ${e.stack || e}`);
  } finally {
    for (const s of [...running]) await s.stop();
    await google.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  console.log(`\n${fails ? 'FAILED' : 'OK'}: ${passes} passed, ${fails} failed, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  process.exit(fails ? 1 : 0);
})();
