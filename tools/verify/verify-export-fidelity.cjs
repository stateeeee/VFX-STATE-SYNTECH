/*
 * The real EXPORT MP4 against the original (docs/workflow/15-EXPORT-LOSSLESS.md §4.2-4.3): opens the real effect
 * page in Chromium, imports a 1080p grainy clip, makes the effect neutral, sets QUALITY, exports, and compares the
 * saved file with the imported one (PSNR, SSIM, size, fps, frame count, colour tags, audio packets).
 *
 *   NODE_PATH=/opt/node22/lib/node_modules node tools/verify/verify-export-fidelity.cjs \
 *       [--public=DIR] [--only=master,second,q80,q60,fallback,disk,encoder,flush] [--keep]
 *
 * --public = which copy of the app's public/ folder to test (default: the repo's); --keep keeps the exported files.
 * Cases: master (ANAMORPHIC, QUALITY 100), second (QUADTREE, 100), q80, q60 (browser encoder), fallback (100 with
 * syn-h264.wasm unavailable), disk (it fills up), encoder and flush (the browser's dies half way / after the last picture): the
 * user reads why, no file is left.
 * Size checks need the case they compare with in the same run. At most 2 run at once.
 * The fixture is made with ffmpeg on first use in <os tmpdir>/syn-export-fidelity.
 */
const { execFileSync, spawnSync } = require('child_process');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const m = a.match(/^--([^=]+)(?:=(.*))?$/); return m ? [m[1], m[2] === undefined ? true : m[2]] : [a, true]; }));
const PUBLIC = path.resolve(typeof args.public === 'string' ? args.public : path.join(__dirname, '..', '..', 'public'));
const ONLY = typeof args.only === 'string' ? args.only.split(',') : null;
const DIR = path.join(os.tmpdir(), 'syn-export-fidelity');
const SRC = path.join(DIR, 'grain1080p23976-v3.mp4');
const FRAMES = 12;

/* neutral = the effect draws the source unchanged */
const ANA = { effect: 'anamorphic_lab', neutral: 'P.letterbox=0;P.barrel=0;P.ca=0;P.breathing=0;P.grain=0;P.squeeze=1;P.desqueeze=0;' };
const QUAD = { effect: 'quadtree', neutral: 'P.qMix=0;P.qSmooth=0;P.qBorderWidth=0;P.qBorderOpacity=0;P.reactEnabled=false;' };
/* measured: Y 50.5 U 46.4 V 51.9 dB, SSIM 0.9957 at ~265 Mbps; of which the effects' 8-bit RGB canvas alone Y 56.4 and the encoder alone
   51.7. The browser's encoder, before: Y ~39, SSIM ~0.94 */
const MASTER = { y: 48, u: 45, v: 45, ssim: 0.995 };
const CASES = {
  master: { ...ANA, q: 100, engine: 'syn-h264', min: MASTER, full: true },
  second: { ...QUAD, q: 100, engine: 'syn-h264', min: MASTER, full: true },
  q80: { ...ANA, q: 80, engine: 'syn-h264', min: { y: 40 }, smallerThan: 'master' },
  q60: { ...ANA, q: 60, engine: 'webcodecs', smallerThan: 'q80' },
  fallback: { ...ANA, q: 100, engine: 'webcodecs', block: true },
  disk: { ...ANA, q: 100, fault: fullDisk, error: /^the disk is full/ },
  encoder: { ...ANA, q: 60, fault: deadEncoder, at: 3, error: /hardware refused/ },
  flush: { ...ANA, q: 60, fault: deadEncoder, at: FRAMES, error: /hardware refused/ },
};

/* ---------- faults: they run in the page, before the app ---------- */
function fullDisk() {                                              /* a save dialog whose disk has no room */
  window.showSaveFilePicker = async () => {
    const h = await (await navigator.storage.getDirectory()).getFileHandle('full-disk.mp4', { create: true });
    return { name: 'full-disk.mp4', getFile: () => h.getFile(), remove: () => h.remove(), createWritable: async () => {
      const w = await h.createWritable();
      w.write = () => {
        const e = new DOMException('The operation failed because it would cause the application to exceed its storage quota.', 'QuotaExceededError');
        w.abort(e).catch(() => {});
        return Promise.reject(e);
      };
      return w;
    } };
  };
}
function deadEncoder(at) {                                         /* it says "supported", then dies after picture `at` (seen on Macs) */
  window.VideoEncoder = class extends window.VideoEncoder {
    constructor(init) { super(init); this.left = at; this.init = init; }
    encode(f, o) {
      super.encode(f, o);
      if (--this.left === 0) setTimeout(() => { this.close(); this.init.error(new DOMException('Encoder creation error: hardware refused', 'OperationError')); }, 0);
    }
  };
}

function makeFixture() {
  if (fs.existsSync(SRC)) return;
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = SRC + '.tmp.mp4', sec = String(FRAMES * 1001 / 24000);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', /* colours as strong as in real footage; camera-like grain, new on every frame, stronger on the luma; blacks lifted so that it is not clipped */
    'mandelbrot=s=1920x1080:r=24000/1001,hue=s=0.6,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,lutyuv=y=40+val*0.75,noise=c0s=10:c0f=t:c1s=3:c1f=t:c2s=3:c2f=t',
    '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${sec}`, '-frames:v', String(FRAMES), '-ac', '2', '-c:a', 'aac', '-b:a', '256k',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '6', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', tmp], { stdio: 'inherit' });
  fs.renameSync(tmp, SRC);
}

/* ---------- static server with Range; block = the request for syn-h264.wasm is cut (page and workers alike) ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.mp4': 'video/mp4', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
function serve(block, hits) {
  const srv = http.createServer((req, res) => {
    let file = path.join(PUBLIC, path.normalize(decodeURIComponent(req.url.split('?')[0])));
    if (block && file.endsWith('syn-h264.wasm')) { hits.n++; return req.socket.destroy(); }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end('not found'); }
    const size = fs.statSync(file).size, h = { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
    const m = req.headers.range && req.headers.range.match(/bytes=(\d*)-(\d*)/);
    if (m && (m[1] || m[2])) {
      const s = m[1] ? +m[1] : size - +m[2], e = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
      res.writeHead(206, { ...h, 'Content-Range': `bytes ${s}-${e}/${size}`, 'Content-Length': e - s + 1 });
      return fs.createReadStream(file, { start: s, end: e }).pipe(res);
    }
    res.writeHead(200, { ...h, 'Content-Length': size });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

/* ---------- measurements ---------- */
const probe = (f) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-of', 'json', f], { maxBuffer: 1 << 26 })).streams;
function compare(src, out, scale) {
  const a = `[0:v]settb=1/1000,setpts=N${scale}`, b = '[1:v]settb=1/1000,setpts=N';
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', out, '-i', src, '-lavfi', `${a}[x];${b}[y];[x][y]psnr;${a}[p];${b}[q];[p][q]ssim`, '-an', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 26 }).stderr;
  const p = r.match(/PSNR y:([\d.inf]+) u:([\d.inf]+) v:([\d.inf]+)/), s = r.match(/SSIM Y:([\d.]+)/);
  if (!p || !s) throw new Error('ffmpeg psnr/ssim failed: ' + r.slice(-300));
  const n = (x) => (x === 'inf' ? Infinity : +x);
  return { y: n(p[1]), u: n(p[2]), v: n(p[3]), ssim: +s[1] };
}
/* the audio packets, stream-copied (never re-encoded): presentation time + hash */
const packets = (f) => String(spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-map', '0:a', '-c', 'copy', '-f', 'framemd5', '-']).stdout)
  .split('\n').filter((l) => l && l[0] !== '#').map((l) => { const c = l.split(',').map((x) => x.trim()); return { pts: +c[2], hash: c[5] }; });
function sameAudio(src, out) {
  const all = packets(src), b = packets(out);
  /* the AAC encoder's priming packet (time < 0, never heard) may be left out; everything else must be the source's */
  const a = b.length && all[0] && all[0].pts < 0 && all[0].hash !== b[0].hash ? all.slice(1) : all;
  const n = Math.min(a.length, b.length);
  let same = 0;
  while (same < n && a[same].hash === b[same].hash && a[same].pts === b[same].pts) same++;
  /* the export may be cut to the video's length: every packet both have is equal, and they cover the picture */
  const need = Math.floor(FRAMES * 1001 / 24000 * 48000 / 1024);
  return { ok: same === n && n >= need, msg: `${same}/${n} common packets identical, same times (source ${all.length}${a === all ? '' : ' incl. 1 priming'}, export ${b.length}, >= ${need} needed)` };
}

/* ---------- one case ---------- */
async function runCase(browser, name) {
  const c = CASES[name], lines = [], hits = { n: 0 };
  let fails = 0, passes = 0, bytes = 0, saved = 0;
  const done = () => { console.log(lines.join('\n')); return { fails, passes, bytes }; };
  const check = (ok, msg) => { if (ok) passes++; else fails++; lines.push(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${msg}`); };
  const srv = await serve(c.block, hits);
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  try {
    const page = await ctx.newPage(), errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    page.on('download', () => saved++);
    if (c.fault) await page.addInitScript(c.fault, c.at);
    await page.goto(`http://127.0.0.1:${srv.address().port}/effects/${c.effect}/index.html`, { waitUntil: 'load' });
    await page.setInputFiles('#file-input', SRC);
    await page.waitForFunction(() => [...document.querySelectorAll('video'), ...(typeof video !== 'undefined' && video && video.videoWidth !== undefined ? [video] : [])]
      .some((v) => v.videoWidth > 0 && v.readyState >= 2), null, { timeout: 90000 });
    await page.waitForTimeout(1200);
    await page.evaluate(c.neutral);
    await page.evaluate(([q, picker]) => {
      window.__synExportNoPicker = !picker;
      const r = document.getElementById('syn-q');
      r.value = String(q); r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true }));
      window.__synExportLast = null;
    }, [c.q, c.fault === fullDisk]);
    const t0 = Date.now();
    const download = page.waitForEvent('download', { timeout: 900000 }).catch(() => null);
    await page.evaluate(() => document.getElementById('syn-export-mp4').click());
    await page.waitForFunction(() => window.__synExportLast && !window.__synExportBusy, null, { timeout: 900000, polling: 500 });
    const last = await page.evaluate(() => window.__synExportLast);
    const secs = ((Date.now() - t0) / 1000).toFixed(0);
    if (c.error) {
      const left = await page.evaluate(async () => { const names = []; for await (const n of (await navigator.storage.getDirectory()).keys()) names.push(n); return names; });
      check(c.error.test(last.error || ''), `the export stops and says why: ${last.error || JSON.stringify(last)}`);
      check(!left.length && !saved, `no unfinished file is left (${left.length + saved})`);
      check(!errs.length, `no page errors${errs.length ? ': ' + errs[0] : ''}`);
      return done();
    }
    if (last.error || last.stopped) throw new Error('export failed: ' + JSON.stringify(last));
    const d = await download;
    if (!d) throw new Error('no file was saved');
    const out = path.join(DIR, `out-${process.pid}-${name}.mp4`);
    await d.saveAs(out);
    bytes = fs.statSync(out).size;

    const S = probe(SRC).find((s) => s.codec_type === 'video'), V = probe(out).find((s) => s.codec_type === 'video');
    const m = compare(SRC, out, V.width === S.width && V.height === S.height ? '' : `,scale=${S.width}:${S.height}`);
    const mbps = (V.bit_rate / 1e6).toFixed(0), warn = last.warnings || [];
    const nums = `Y ${m.y.toFixed(2)} U ${m.u.toFixed(2)} V ${m.v.toFixed(2)} dB, SSIM Y ${m.ssim.toFixed(4)}`;
    lines.push(`      ${name}: ${c.effect} q${c.q}: ${nums}; ${(bytes / 1e6).toFixed(2)} MB, ${mbps} Mbps; engine ${last.engine || '(none)'}, qp ${last.qp ?? '-'}, ${secs} s; ${last.codec}`);
    check(last.engine === c.engine, `engine ${last.engine || '(none)'} == ${c.engine}`);
    for (const [k, label] of [['y', 'Y PSNR'], ['u', 'U PSNR'], ['v', 'V PSNR'], ['ssim', 'SSIM Y']]) {
      if (c.min && c.min[k] !== undefined) check(m[k] >= c.min[k], `${label} ${m[k].toFixed(k === 'ssim' ? 4 : 2)} >= ${c.min[k]}`);
    }
    if (c.full) {
      check(V.width === S.width && V.height === S.height, `size ${V.width}x${V.height} == ${S.width}x${S.height}`);
      check(V.r_frame_rate === S.r_frame_rate, `fps ${V.r_frame_rate} == ${S.r_frame_rate}`);
      check(V.nb_read_frames === S.nb_read_frames, `frames ${V.nb_read_frames} == ${S.nb_read_frames}`);
      const tags = [V.color_range, V.color_space, V.color_transfer, V.color_primaries].join('/');
      check(tags === 'tv/bt709/bt709/bt709', `colour tags ${tags}`);
      const a = sameAudio(SRC, out);
      check(a.ok, `audio: ${a.msg}`);
    }
    if (c.block) {
      check(hits.n > 0, `the request for syn-h264.wasm was made and blocked (${hits.n} time(s))`);
      check(warn.some((w) => /fallback/i.test(w)), `a warning says fallback: ${JSON.stringify(warn)}`);
    }
    check(!errs.length, `no page errors${errs.length ? ': ' + errs[0] : ''}`);
    if (args.keep) lines.push(`      ${name}: kept ${out}`); else fs.unlinkSync(out);
  } catch (e) { check(false, e.message.split('\n')[0]); } finally { await ctx.close().catch(() => {}); srv.close(); }
  return done();
}

async function main() {
  const names = Object.keys(CASES).filter((n) => !ONLY || ONLY.includes(n));
  if (!names.length) throw new Error('no such case: ' + args.only);
  if (!fs.existsSync(path.join(PUBLIC, 'effects'))) throw new Error(`no effects/ folder in ${PUBLIC}`);
  makeFixture();
  console.log(`testing ${PUBLIC}; source ${SRC} (${(fs.statSync(SRC).size / 1e6).toFixed(1)} MB, ${FRAMES} frames)`);
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const res = {}, queue = names.slice();
  try {
    await Promise.all([0, 1].map(async () => { while (queue.length) { const n = queue.shift(); res[n] = await runCase(browser, n); } }));
  } finally { await browser.close(); }
  let fails = 0, passes = 0;
  for (const r of Object.values(res)) { fails += r.fails; passes += r.passes; }
  for (const n of names) {
    const ref = CASES[n].smallerThan;
    if (!ref) continue;
    if (!res[ref] || !res[ref].bytes || !res[n].bytes) { console.log(`SKIP  ${n}: file size vs ${ref} (needs both exports in this run)`); continue; }
    const ok = res[n].bytes < res[ref].bytes;
    if (ok) passes++; else fails++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}: file ${res[n].bytes} bytes < ${ref} ${res[ref].bytes} bytes`);
  }
  console.log(`\n${fails ? 'FAILED' : 'OK'}: ${passes} passed, ${fails} failed`);
  process.exit(fails ? 1 : 0);
}
main().catch((e) => { console.error('FATAL', e.message); process.exit(1); });
