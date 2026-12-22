/*
 * SYN-H264, the export's own encoder (docs/workflow/15-EXPORT-LOSSLESS.md §4.1), against ffmpeg's decoder.
 * Subject: public/effects/shared/syn-h264.wasm (source tools/h264/syn-h264.c, built by tools/h264/build.sh).
 *
 *   node tools/verify/verify-h264.cjs                       (needs ffmpeg + ffprobe; clang + wasm-ld only for check e)
 *   node tools/verify/verify-h264.cjs --apple [export.mp4]  (macOS with swiftc, no ffmpeg: desktop.yml runs it)
 *
 * a. ~500 synthetic moving streams (sizes, generators, QP 0..51, 1..8 bands, GOPs, a third with the quantizer
 *    changing per picture and band): the decoded picture is EXACTLY the encoder's rebuilt one, no decoder warnings.
 * b. long motion (hundreds of pixels per frame): bit-exact, motion vectors <= 512 px (when ffprobe prints them).
 * c. fidelity of a natural 1080p clip at QP 10: Y, U, V >= 50 dB.
 * d. stream headers as ffprobe reads them.   e. the committed wasm is what the source builds.
 * --apple: the streams of a. from 176x144 up, a 1080p and a 4K one, as MP4 files through APPLE'S decoder (apple-decode.swift:
 *    QuickTime, Final Cut, Premiere on a Mac): bit-exact too. export.mp4 = a file the app exported: it opens, whole.
 */
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const WASM = path.join(ROOT, 'public', 'effects', 'shared', 'syn-h264.wasm');
let fails = 0, passes = 0;
const check = (ok, msg) => { if (ok) passes++; else fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); return ok; };

/* ---------- encoder + decoder ---------- */
let mod = null;
const load = async () => mod || (mod = await WebAssembly.compile(fs.readFileSync(WASM)));
/* NAL length prefixes -> Annex-B start codes (in place) */
const annexb = (u) => { for (let p = 0; p < u.length;) { const l = u.readUInt32BE(p); u.writeUInt32BE(1, p); p += 4 + l; } return u; };
/* macroblock rows split in `bands` runs, as even as possible */
function split(mbRows, bands) {
  const n = Math.max(1, Math.min(bands, mbRows)), out = [];
  for (let i = 0, r = 0; i < n; i++) { const e = Math.round((i + 1) * mbRows / n); out.push([r, e - r]); r = e; }
  return out;
}
/* I420 frames -> { stream (Annex-B), headers + samples (as in an MP4), recs (rebuilt I420 per frame), bytes, F } */
async function encode(frames, w, h, { qp = 10, bands = 1, gop = 24, num = 24, den = 1, level = 51, qpOf = null } = {}) {
  const m = await load(), X = [];
  for (const [r0, n] of split((h + 15) >> 4, bands)) {
    const x = (await WebAssembly.instantiate(m, {})).exports, src = x.init(w, h, r0, n, w, qp, level, num, den);
    if (!src) throw new Error('encoder init: no memory');
    X.push({ x, src, y0: r0 * 16, bh: Math.min(h - r0 * 16, n * 16) });
  }
  const F = w * h * 3 / 2, take = (x, sz) => Buffer.from(new Uint8Array(x.memory.buffer, x.output(), sz).slice().buffer);
  const headers = take(X[0].x, X[0].x.headers(h)), samples = [], recs = [];
  let idr = 0, bytes = 0;
  frames.forEach((f, i) => {
    const key = i % gop === 0 ? 1 : 0, rec = Buffer.alloc(F), slices = [];
    if (key) idr++;
    X.forEach((b, k) => {
      const mem = new Uint8Array(b.x.memory.buffer), Y = w * b.bh, C = b.y0 / 2 * w / 2;
      mem.set(f.subarray(b.y0 * w, b.y0 * w + Y), b.src);
      mem.set(f.subarray(w * h + C, w * h + C + Y / 4), b.src + Y);
      mem.set(f.subarray(w * h * 5 / 4 + C, w * h * 5 / 4 + C + Y / 4), b.src + Y * 5 / 4);
      if (qpOf) b.x.setQuantizer(qpOf(i, k));
      const n = b.x.encode(key, idr);
      if (!n) throw new Error('encode returned an empty slice');
      slices.push(take(b.x, n)); bytes += n;
      const M = new Uint8Array(b.x.memory.buffer);
      for (let c = 0; c < 3; c++) {
        const W = c ? w / 2 : w, H = c ? b.bh / 2 : b.bh, st = b.x.rebuiltStride(c), p = b.x.rebuilt(c);
        const o0 = (c === 0 ? 0 : c === 1 ? w * h : w * h * 5 / 4) + (c ? b.y0 / 2 : b.y0) * W;
        for (let y = 0; y < H; y++) rec.set(M.subarray(p + y * st, p + y * st + W), o0 + y * W);
      }
    });
    recs.push(rec); samples.push({ data: Buffer.concat(slices), key });
  });
  return { stream: annexb(Buffer.concat([headers, ...samples.map((s) => s.data)])), headers, samples, recs, bytes, F, num, den };
}
/* ffmpeg must give back the rebuilt pictures, byte for byte, without complaining -> '' or what is wrong */
function verify(e, w, h) {
  const d = cp.spawnSync('ffmpeg', ['-v', 'warning', '-err_detect', 'explode', '-threads', '1', '-f', 'h264', '-i', '-',
    '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-'], { input: e.stream, maxBuffer: 1 << 30 });
  const warn = String(d.stderr).split('\n').filter((l) => l && !/not enough frames to estimate rate/.test(l)).join(' | ');
  return [d.status === 0 ? '' : `ffmpeg exit ${d.status}`, mismatch(e, d.stdout, w, h), warn.slice(0, 200)].filter(Boolean).join(' ; ');
}
/* decoded I420 against the rebuilt pictures -> '' or the first difference */
function mismatch(e, yuv, w, h) {
  if (yuv.length !== e.recs.length * e.F) return `decoded ${yuv.length / e.F}/${e.recs.length} frames`;
  let diff = '';
  e.recs.some((r, i) => {
    const a = yuv.subarray(i * e.F, (i + 1) * e.F);
    if (a.equals(r)) return false;
    const k = a.findIndex((v, j) => v !== r[j]), Y = w * h, pl = k < Y ? 0 : k < Y * 5 / 4 ? 1 : 2;
    const o = k - (pl === 0 ? 0 : pl === 1 ? Y : Y * 5 / 4), W = pl ? w / 2 : w;
    diff = `MISMATCH frame ${i} plane ${pl} x ${o % W} y ${Math.floor(o / W)}`;
    return true;
  });
  return diff;
}

/* ---------- --apple: the same through Apple's decoder ---------- */
const APPLE = process.argv.includes('--apple') || !!process.env.SYN_APPLE;      /* SYN_APPLE: the compiled apple-decode (set for the children) */
const appleDecode = (mp4, yuv) => cp.spawnSync(process.env.SYN_APPLE, [mp4, yuv], { encoding: 'utf8' });
function verifyApple(e, w, h) {
  const Mux = require('vm').runInNewContext(fs.readFileSync(path.join(ROOT, 'public/effects/vendor/mp4-muxer.min.js'), 'utf8') + ';Mp4Muxer', { Uint8Array, ArrayBuffer, DataView });
  const n = e.headers.readUInt32BE(0), sps = e.headers.subarray(4, 4 + n), pps = e.headers.subarray(8 + n), target = new Mux.ArrayBufferTarget();
  const description = Uint8Array.from([1, sps[1], sps[2], sps[3], 0xff, 0xe1, n >> 8, n & 255, ...sps, 1, pps.length >> 8, pps.length & 255, ...pps, 0xfd, 0xf8, 0xf8, 0]);
  const mux = new Mux.Muxer({ target, fastStart: 'in-memory', video: { codec: 'avc', width: w, height: h } }), ts = (i) => Math.round(i * 1e6 * e.den / e.num);
  e.samples.forEach((s, i) => mux.addVideoChunkRaw(new Uint8Array(s.data), s.key ? 'key' : 'delta', ts(i), ts(i + 1) - ts(i),
    i ? undefined : { decoderConfig: { codec: 'avc1.640033', codedWidth: w, codedHeight: h, description } }));
  mux.finalize();
  const f = path.join(os.tmpdir(), `syn-apple-${process.pid}`);
  try {
    fs.writeFileSync(f + '.mp4', Buffer.from(target.buffer));
    const d = appleDecode(f + '.mp4', f + '.yuv');
    return d.status !== 0 ? `apple-decode: ${(d.error ? d.error.message : d.stderr).trim().slice(0, 300)}` : mismatch(e, fs.readFileSync(f + '.yuv'), w, h);
  } finally { ['.mp4', '.yuv'].forEach((x) => fs.rmSync(f + x, { force: true })); }
}
async function apple(file) {
  if (!process.env.SYN_APPLE) {
    process.env.SYN_APPLE = path.join(tmp, 'apple-decode');
    cp.execFileSync('swiftc', ['-O', '-suppress-warnings', path.join(__dirname, 'apple-decode.swift'), '-o', process.env.SYN_APPLE], { stdio: 'inherit' });
  }
  await synthetic();
  for (const [gen, w, h, n, o] of [['pan', 1920, 1080, 6, { bands: 4, num: 24000, den: 1001 }], ['half', 3840, 2160, 3, { bands: 8, num: 60, level: 52 }]]) {
    const e = await encode(Array.from({ length: n }, (_, t) => picture(gen, t, w, h)), w, h, o), why = verifyApple(e, w, h);
    check(!why, `apple: ${w}x${h} at ${(e.num / e.den).toFixed(2)} fps, qp 10, ${o.bands} bands, ${n} frames, ${(e.bytes / n * 8 * e.num / e.den / 1e6).toFixed(0)} Mbps: ${why || 'bit-exact'}`);
  }
  if (file) {
    const d = appleDecode(file, path.join(tmp, 'export.yuv'));
    check(d.status === 0 && d.stdout.trim() === '12 1920 1080', `apple: the app's own export (desktop-fidelity.cjs: 12 pictures) opens, whole: ${d.stdout.trim() || d.stderr.trim()} (frames width height)`);
  }
}

/* ---------- synthetic moving pictures ---------- */
const hash = (x, y) => { let h = Math.imul(x * 374761393 + y * 668265263 ^ (x << 7), 1274126177); h ^= h >>> 15; return (h >>> 8) & 255; };
const smooth = (x, y) => {
  const X = Math.floor(x), Y = Math.floor(y), a = x - X, b = y - Y;
  return (hash(X, Y) * (1 - a) + hash(X + 1, Y) * a) * (1 - b) + (hash(X, Y + 1) * (1 - a) + hash(X + 1, Y + 1) * a) * b;
};
let seed = 1;
const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x80000000; };
/* (x, y, t, plane, width, height) -> value; m = chroma planes move half as far */
const m = (c) => (c ? 2 : 1);
const GEN = {
  still: (x, y) => smooth(x / 4, y / 4),
  pan: (x, y, t, c) => smooth((x * m(c) + t * 7.25) / 6, (y * m(c) + t * 2.5) / 6),
  panfast: (x, y, t, c) => smooth((x * m(c) + t * 41) / 5, (y * m(c) - t * 23) / 5),
  diag: (x, y, t, c) => smooth((x * m(c) - t * 3.5) / 3, (y * m(c) - t * 11.75) / 3),
  zoom: (x, y, t, c, w, h) => smooth((x - w / 2) * (1 + t * 0.03) / 5 + 90, (y - h / 2) * (1 + t * 0.03) / 5 + 90),
  noise: () => rnd() * 256,
  binary: () => (rnd() < 0.5 ? 0 : 255),
  black: () => 16,
  flash: (x, y, t) => (t & 1 ? 235 : 16),
  cut: (x, y, t) => smooth(x / (3 + t * 2), y / (2 + t * 3) + t * 50),
  grain: (x, y, t, c) => smooth((x * m(c) + t * 3.25) / 7, y * m(c) / 7) * 0.7 + rnd() * 24,
  edges: (x, y, t, c) => (Math.sin(((x + y * 1.7) * m(c) + t * 5) / 5) > 0 ? 220 : 30),
  half: (x, y, t, c, w) => (x < w / 2 ? 40 : smooth((x * m(c) + t * 9) / 4, y * m(c) / 4)),
  jump: (x, y, t, c) => smooth((x * m(c) + hash(t, 3)) / 6, (y * m(c) + hash(t, 9)) / 6),
  sparse: (x, y, t) => (hash(x + t * 3, y) < 3 ? 255 : 40),
  line: (x, y, t, c, w, h) => (y === (t * 5) % h ? 255 : 80),
};
function picture(gen, t, w, h) {
  const b = Buffer.alloc(w * h * 3 / 2);
  let o = 0;
  for (let c = 0; c < 3; c++) {
    const W = c ? w / 2 : w, H = c ? h / 2 : h;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) b[o++] = Math.max(0, Math.min(255, GEN[gen](x, y, t, c, W, H)));
  }
  return b;
}
/* case list: every dimension has its values equally often, paired by a fixed shuffle */
const STREAMS = 500, FRAMES = 5;
function cases() {
  seed = 20261222;
  const spread = (vals) => {
    const a = Array.from({ length: STREAMS }, (_, i) => vals[i % vals.length]);
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
  const size = spread([[2, 2], [16, 16], [18, 34], [48, 2], [64, 400], [176, 144], [322, 182], [320, 180], [480, 272]]);
  const gen = spread(Object.keys(GEN)), qp = spread(range(52)), bands = spread(range(8, 1)), gop = spread([1, 3, 4, 100]), vary = spread([true, false, false]);
  return range(STREAMS).map((i) => ({ i, w: size[i][0], h: size[i][1], gen: gen[i], qp: qp[i], bands: bands[i], gop: gop[i], vary: vary[i] }));
}
async function worker(part, parts) {
  let done = 0;
  const bad = [];
  for (const c of cases()) {
    if (c.i % parts !== part || !wanted(c)) continue;
    seed = c.i * 7919 + 1;
    const fr = Array.from({ length: FRAMES }, (_, t) => picture(c.gen, t, c.w, c.h));
    let why;
    try { why = (APPLE ? verifyApple : verify)(await encode(fr, c.w, c.h, { qp: c.qp, bands: c.bands, gop: c.gop, qpOf: c.vary ? (t, b) => (c.qp + t * 7 + b * 3) % 52 : null }), c.w, c.h); } catch (e) { why = e.message; }
    done++;
    if (why) bad.push(`#${c.i} ${c.w}x${c.h} ${c.gen} qp ${c.qp}${c.vary ? ' (varying)' : ''} bands ${c.bands} gop ${c.gop}: ${why}`);
  }
  process.send({ done, bad }, () => process.exit(0));
}
const wanted = (c) => !APPLE || c.w >= 176;                                      /* smaller pictures are not video for Apple's decoder */
function synthetic() {
  const parts = Math.max(1, os.cpus().length - 1), all = cases().filter(wanted).length;
  return Promise.all(Array.from({ length: parts }, (_, p) => new Promise((res) => {
    const ch = cp.fork(__filename, ['--part', String(p), String(parts)]);
    let got = null;
    ch.on('message', (r) => { got = r; });
    ch.on('exit', (code) => res(got || { done: 0, bad: [`child ${p} died (exit ${code})`] }));
  }))).then((rs) => {
    const done = rs.reduce((s, r) => s + r.done, 0), bad = rs.flatMap((r) => r.bad);
    bad.slice(0, APPLE ? all : 10).forEach((b) => console.log('      ' + b));
    check(done === all && !bad.length, `a. synthetic moving pictures${APPLE ? ", Apple's decoder" : ''}: ${done}/${all} streams decoded, ${bad.length} not bit-exact or with decoder warnings (${parts} processes)`);
  });
}

/* ---------- b. long motion ---------- */
async function longMotion() {
  const w = 4096, h = 128, shifts = [0, 300, 800, 1310, 1010, 310];
  const fr = shifts.map((s) => {
    const b = Buffer.alloc(w * h * 3 / 2);
    let o = 0;
    for (let c = 0; c < 3; c++) for (let y = 0; y < h / m(c); y++) for (let x = 0; x < w / m(c); x++) b[o++] = smooth((x * m(c) + s) / 48, y * m(c) / 24 + c * 40);
    return b;
  });
  for (const [qp, bands] of [[10, 1], [24, 4]]) {
    const e = await encode(fr, w, h, { qp, bands, gop: 100 }), why = verify(e, w, h);
    check(!why, `b. long motion ${w}x${h}, shifts 300..700 px/frame, qp ${qp}, ${bands} band(s): ${why || 'bit-exact'} (${(e.bytes / 1024).toFixed(0)} KiB)`);
    const f = path.join(tmp, 'long.264');
    fs.writeFileSync(f, e.stream);
    const j = JSON.parse(cp.execFileSync('ffprobe', ['-v', 'error', '-flags2', '+export_mvs', '-show_frames', '-of', 'json', f], { maxBuffer: 1 << 29 }));
    const mvs = j.frames.flatMap((x) => (x.side_data_list || []).flatMap((s) => s.motion_vectors || []));
    if (!mvs.length) console.log('SKIP  b. motion vector length <= 512 px: this ffprobe names the "Motion vectors" side data but does not print the vectors');
    else {
      const max = mvs.reduce((a, v) => Math.max(a, Math.abs(v.motion_x / v.motion_scale), Math.abs(v.motion_y / v.motion_scale)), 0);
      check(max <= 512, `b. longest motion vector ${max.toFixed(2)} px <= 512 (${mvs.length} vectors)`);
    }
  }
}

/* ---------- c. fidelity ---------- */
const psnr = (a, b, o, n) => { let s = 0; for (let i = o; i < o + n; i++) { const d = a[i] - b[i]; s += d * d; } return s ? 10 * Math.log10(65025 * n / s) : 99; };
async function fidelity() {
  const w = 1920, h = 1080, F = w * h * 3 / 2;
  const raw = cp.execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `mandelbrot=s=${w}x${h}:r=24,noise=alls=8:allf=t,format=yuv420p`, '-frames:v', '6', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 28 });
  const fr = Array.from({ length: raw.length / F }, (_, i) => raw.subarray(i * F, (i + 1) * F));
  const e = await encode(fr, w, h, { qp: 10, bands: 4 }), Y = w * h, q = [0, 0, 0];
  fr.forEach((s, i) => [[0, Y], [Y, Y / 4], [Y * 5 / 4, Y / 4]].forEach(([o, n], k) => { q[k] += psnr(s, e.recs[i], o, n) / fr.length; }));
  const why = verify(e, w, h), mbps = e.bytes / fr.length * 8 * 24 / 1e6;
  check(!why && q.every((v) => v >= 50), `c. fidelity 1080p mandelbrot+noise, qp 10, 4 bands, ${fr.length} frames: PSNR Y ${q[0].toFixed(2)} U ${q[1].toFixed(2)} V ${q[2].toFixed(2)} dB (>= 50), ${mbps.toFixed(0)} Mbps at 24 fps${why ? ' ; ' + why : ''}`);
}

/* ---------- d. headers ---------- */
async function headers() {
  for (const [w, h] of [[322, 182], [1918, 1078]]) {
    const fr = [0, 1, 2].map((t) => picture('pan', t, w, h));
    const f = path.join(tmp, `h${w}.264`);
    fs.writeFileSync(f, (await encode(fr, w, h, { qp: 24, bands: 4, num: 24000, den: 1001 })).stream);
    const v = JSON.parse(cp.execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', f])).streams[0];
    const want = { codec_name: 'h264', profile: 'High', width: w, height: h, pix_fmt: 'yuv420p', color_range: 'tv', color_space: 'bt709',
      color_primaries: 'bt709', color_transfer: 'bt709', has_b_frames: 0 };
    /* frame rate from the SPS itself: on a bare .264 ffprobe reports the FIELD rate (48000/1001, libx264's streams too) */
    const t = cp.spawnSync('ffmpeg', ['-v', 'trace', '-i', f, '-c', 'copy', '-bsf:v', 'trace_headers', '-frames:v', '1', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 26 }).stderr;
    const vui = (k) => +((t.match(new RegExp(k + '\\s+[01]+ = (\\d+)')) || [])[1]);
    const scale = vui('time_scale'), tick = vui('num_units_in_tick'), fixed = vui('fixed_frame_rate_flag');
    const off = Object.keys(want).filter((k) => v[k] !== want[k]);
    if (!(scale === 48000 && tick === 1001 && fixed === 1)) off.push('rate');
    check(!off.length, `d. headers ${w}x${h}: ${Object.keys(want).map((k) => v[k]).join(' ')}, VUI ${scale}/(2x${tick}) fixed ${fixed} = 24000/1001${off.length ? ' ; wrong: ' + off.map((k) => (k === 'rate' ? 'frame rate' : `${k} ${v[k]} != ${want[k]}`)).join(', ') : ''}`);
  }
}

/* ---------- e. committed wasm = source ---------- */
function rebuild() {
  if (['clang', 'wasm-ld'].some((t) => cp.spawnSync(t, ['--version']).status !== 0)) return console.log('SKIP  e. committed wasm vs source: clang / wasm-ld not installed');
  const out = path.join(tmp, 'rebuilt.wasm');
  const r = cp.spawnSync('sh', [path.join(ROOT, 'tools', 'h264', 'build.sh'), out], { encoding: 'utf8' });
  if (r.status !== 0) return check(false, `e. build.sh failed: ${(r.stderr || '').slice(0, 300)}`);
  const a = fs.readFileSync(WASM), b = fs.readFileSync(out), same = a.equals(b);
  check(same, `e. committed wasm = build of tools/h264/syn-h264.c: ${a.length} vs ${b.length} bytes${same ? '' : ' ; ' + cp.execFileSync('clang', ['--version'], { encoding: 'utf8' }).split('\n')[0]}`);
}

let tmp = null;
async function main() {
  const t0 = Date.now();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'syn-h264-'));
  const step = async (name, fn) => { try { await fn(); } catch (e) { check(false, `${name}: ${e.message}`); } };
  try {
    if (APPLE) await step('apple', () => apple(process.argv[3]));
    else {
      await step('a', synthetic);
      await step('b', longMotion);
      await step('c', fidelity);
      await step('d', headers);
      await step('e', rebuild);
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  console.log(`\n${fails ? 'FAILED' : 'OK'}: ${passes} passed, ${fails} failed, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  process.exit(fails ? 1 : 0);
}
if (process.argv[2] === '--part') worker(+process.argv[3], +process.argv[4]);
else main();
