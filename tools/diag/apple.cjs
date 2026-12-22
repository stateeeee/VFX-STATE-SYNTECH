// Temporary (removed after the run): Apple's frameworks against ffmpeg's decoder, on our streams and on x264's.
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os');
const ROOT = path.resolve(__dirname, '..', '..'), TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'diag-')), T = (f) => path.join(TMP, f);
const run = (c, a) => { const r = cp.spawnSync(c, a, { encoding: 'utf8', maxBuffer: 1 << 28 }); if (r.status !== 0) console.log(`! ${c} ${a.slice(-1)}: exit ${r.status} ${(r.stderr || '').slice(-1500)}`); return r; };
const F = path.join(ROOT, 'tools/verify/verify-h264.cjs'), M = { exports: {} };
new Function('module', 'exports', 'require', '__dirname', '__filename', 'process', fs.readFileSync(F, 'utf8').replace(/if \(process\.argv\[2\] === '--part'\)[\s\S]*$/, 'module.exports = { encode, picture };'))(M, M.exports, require, path.dirname(F), F, process);
const Mux = require('vm').runInNewContext(fs.readFileSync(path.join(ROOT, 'public/effects/vendor/mp4-muxer.min.js'), 'utf8') + ';Mp4Muxer', { Uint8Array, ArrayBuffer, DataView });
function mux(e, w, h, colour) {
  const n = e.headers.readUInt32BE(0), sps = e.headers.subarray(4, 4 + n), pps = e.headers.subarray(8 + n), target = new Mux.ArrayBufferTarget();
  const description = Uint8Array.from([1, sps[1], sps[2], sps[3], 0xff, 0xe1, n >> 8, n & 255, ...sps, 1, pps.length >> 8, pps.length & 255, ...pps, 0xfd, 0xf8, 0xf8, 0]);
  const m = new Mux.Muxer({ target, fastStart: 'in-memory', video: { codec: 'avc', width: w, height: h, frameRate: 24000 } });
  const dc = { codec: 'avc1.640033', codedWidth: w, codedHeight: h, description };
  if (colour) dc.colorSpace = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false };
  e.samples.forEach((s, i) => m.addVideoChunkRaw(new Uint8Array(s.data), s.key ? 'key' : 'delta', Math.round(i * 1e6 / 24), Math.round(1e6 / 24), i ? undefined : { decoderConfig: dc }));
  m.finalize();
  return Buffer.from(target.buffer);
}
/* one plane against the expected one: exact? else how far, and does "moved a quarter of a sample left / right" explain it? */
function plane(a, b, W, H) {
  let n = 0, max = 0, left = 0, right = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, d = Math.abs(a[i] - b[i]);
    if (d) n++; if (d > max) max = d;
    const l = b[i - (x ? 1 : 0)], r = b[i + (x < W - 1 ? 1 : 0)];
    if (Math.abs(a[i] - (3 * b[i] + l) / 4) <= 1) left++;
    if (Math.abs(a[i] - (3 * b[i] + r) / 4) <= 1) right++;
  }
  return n ? `${(100 * n / (W * H)).toFixed(0)}% differ, max ${max} (mixed with the left neighbour explains ${(100 * left / (W * H)).toFixed(0)}%, right ${(100 * right / (W * H)).toFixed(0)}%)` : 'exact';
}
(async () => {
  console.log(os.release(), os.arch(), os.cpus()[0].model);
  const files = [];
  for (const [w, h, bands] of [[176, 144, 2], [176, 144, 6], [320, 180, 1], [1920, 1080, 4]]) {
    const fr = [0, 1, 2, 3].map((t) => M.exports.picture('pan', t, w, h)), e = await M.exports.encode(fr, w, h, { qp: 10, bands });
    const P = `${w}-${bands}b-`, x264 = ['-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${w}x${h}`, '-r', '24', '-i', T(P + 'src.yuv'), '-c:v', 'libx264', '-slices', String(bands), '-qp', '10', '-bf', '0', '-pix_fmt', 'yuv420p'];
    const tag = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-color_range', 'tv'], loc = (n) => ['-c', 'copy', '-bsf:v', `h264_metadata=chroma_sample_loc_type=${n}`];
    fs.writeFileSync(T(P + 'src.yuv'), Buffer.concat(fr));
    fs.writeFileSync(T(P + 'ours.mp4'), mux(e, w, h, false));
    fs.writeFileSync(T(P + 'ours-colr.mp4'), mux(e, w, h, true));
    const ff = (a, out) => { run('ffmpeg', ['-v', 'error', '-y', ...a, T(P + out)]); files.push([P + out, w, h]); };
    files.push([P + 'ours.mp4', w, h], [P + 'ours-colr.mp4', w, h]);
    ff(['-i', T(P + 'ours.mp4'), '-c', 'copy'], 'ours-copy.mp4');
    ff(['-i', T(P + 'ours.mp4'), ...loc(0)], 'ours-loc0.mp4');
    ff(['-i', T(P + 'ours.mp4'), ...loc(1)], 'ours-loc1.mp4');
    ff([...x264, ...tag], 'x264.mp4');
    ff(x264, 'x264-untagged.mp4');
    ff(['-i', T(P + 'x264.mp4'), ...loc(0)], 'x264-loc0.mp4');
  }
  const tool = process.env.DIAG_TOOL || T('apple');
  if (!process.env.DIAG_TOOL) run('clang', ['-fobjc-arc', '-O2', '-Wno-deprecated-declarations', path.join(__dirname, 'apple.m'), ...['Foundation', 'AVFoundation', 'CoreMedia', 'CoreVideo', 'VideoToolbox'].flatMap((f) => ['-framework', f]), '-o', tool]);
  for (const [f, w, h] of files) {
    if (!fs.existsSync(T(f))) { console.log(f, 'was not made'); continue; }
    const want = cp.spawnSync('ffmpeg', ['-v', 'error', '-i', T(f), '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-'], { maxBuffer: 1 << 28 }).stdout, S = w * h * 3 / 2;
    for (const mode of w < 1920 ? ['reader-420v', 'reader-y420', 'vt-native', 'vt-420v', 'vt-sw'] : ['reader-420v', 'vt-native']) {
      const once = () => { fs.rmSync(T('o.yuv'), { force: true }); const r = run(tool, [T(f), T('o.yuv'), mode]); return [r, fs.existsSync(T('o.yuv')) ? fs.readFileSync(T('o.yuv')) : Buffer.alloc(0)]; };
      const [r, got] = once(), again = once()[1].equals(got) ? '' : ' [A SECOND RUN GAVE OTHER PICTURES]';
      let res = `${got.length / S} of ${want.length / S} pictures`;
      if (got.length === want.length && got.length) {
        const all = [];
        for (let i = 0; i < got.length / S; i++) { const o = i * S; all.push([plane(got.subarray(o, o + w * h), want.subarray(o, o + w * h), w, h), plane(got.subarray(o + w * h, o + w * h * 5 / 4), want.subarray(o + w * h, o + w * h * 5 / 4), w / 2, h / 2), plane(got.subarray(o + w * h * 5 / 4, o + S), want.subarray(o + w * h * 5 / 4, o + S), w / 2, h / 2)]); }
        const bad = all.find((p) => p.some((q) => q !== 'exact'));
        res = bad ? `Y ${bad[0]} · U ${bad[1]} · V ${bad[2]}` : `exact (${all.length} pictures)`;
      }
      console.log(`${f.padEnd(27)} ${mode.padEnd(12)} ${res}${again}   ${(r.stdout || '').trim()}`);
      fs.rmSync(T('o.yuv'), { force: true });
    }
  }
})().catch((e) => { console.log('FATAL', e.stack); process.exit(1); });
