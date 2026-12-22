/* TEMPORARY diagnostic: node tools/diag/diag.cjs [gpu,codec,colour,e2e] */
const L = require('./lib.cjs'), fs = require('fs'), path = require('path');
const want = (process.argv[2] || 'gpu,codec,colour,e2e').split(','), M = (f) => path.join(L.MEDIA, f);
const row = (r) => (r.error ? 'ERR ' + r.error : `Y ${r.y} U ${r.u} V ${r.v} dB · SSIM ${r.ssimY}`);
const A = { avc: { format: 'annexb' }, latencyMode: 'quality', codec: 'avc1.640033' }, B = 286.7e6;
const CFG = {
  'app (variable 286M)': { ...A, bitrate: B, bitrateMode: 'variable' }, 'constant 286M': { ...A, bitrate: B, bitrateMode: 'constant' },
  'prefer-hardware': { ...A, bitrate: B, bitrateMode: 'variable', hardwareAcceleration: 'prefer-hardware' }, 'prefer-software': { ...A, bitrate: B, bitrateMode: 'variable', hardwareAcceleration: 'prefer-software' },
  'realtime 286M': { ...A, bitrate: B, bitrateMode: 'variable', latencyMode: 'realtime' }, 'variable 100M': { ...A, bitrate: 100e6, bitrateMode: 'variable' }, 'variable 40M': { ...A, bitrate: 40e6, bitrateMode: 'variable' },
  'quantizer 8': [{ ...A, bitrateMode: 'quantizer' }, { avc: { quantizer: 8 } }],
  'hevc 200M': { codec: 'hvc1.1.6.L153.B0', bitrate: 200e6, latencyMode: 'quality', hevc: { format: 'annexb' } },
};
(async () => {
  const { srv, base } = await L.serve(), { app, page, close } = await L.openPage(base + '/__h/lab.html');
  console.log('##', process.platform, process.arch, await page.evaluate(() => navigator.userAgent.match(/Chrome\/[\d.]+/)[0]));
  if (want.includes('gpu')) {
    const g = await app.evaluate(async ({ app }) => ({ st: app.getGPUFeatureStatus(), i: await app.getGPUInfo('complete').catch((e) => ({ err: String(e) })) }));
    console.log('## GPU', JSON.stringify(g.st)); const s = JSON.stringify(g.i); const a = (g.i.auxAttributes || {});
    console.log('gpu', JSON.stringify(g.i.gpuDevice || null), a.glRenderer || ''); const pr = s.match(/"videoEncodeAcceleratorSupportedProfile[\s\S]{0,1800}/); console.log('encoder profiles', pr ? pr[0].slice(0, 1800) : JSON.stringify(Object.keys(a)));
  }
  if (want.includes('codec')) for (const [clip, w, h, n] of [['nat_s', 1920, 1080, 8], ['dark_s', 1920, 1080, 8], ['nat4k', 3840, 2160, 4]]) {
    console.log('## CODEC ' + clip); let i = 0;
    for (const [k, v] of Object.entries(CFG)) {
      const [c0, per] = Array.isArray(v) ? v : [v, null], hv = c0.codec.startsWith('hvc'), cfg = w > 1920 && !hv ? { ...c0, codec: 'avc1.640034' } : c0, name = `${clip}_${i++}.${hv ? 'hevc' : 'h264'}`;
      const r = await page.evaluate((o) => window.lab(o), { yuv: clip + '.yuv', cfg, per, name, n, w, h, loop: 3 });
      const nm = path.join(L.OUT, name);
      console.log(k.padEnd(20), r.bytes ? `${String(r.mbps).padStart(6)} Mbps ${String(r.fps).padStart(5)} fps ${r.frames}f ${r.codec} · ${row(L.measure(['-r', '24', '-i', nm], L.raw(M(clip + '.yuv'), w, h), n))}` : JSON.stringify(r));
    }
  }
  if (want.includes('colour')) for (const c of ['chart709.mp4', 'chart_untagged.mp4', 'chart_full.mp4']) { console.log('## COLORE ' + c); const o = await page.evaluate((x) => window.colour(x), c).catch((e) => ({ ERR: e.message })); for (const [k, v] of Object.entries(o)) console.log(k, v); }
  await close();
  if (want.includes('e2e')) for (const [clip, n] of [['chart709.mp4', 6], ['chart_untagged.mp4', 0], ['nat_s.mp4', 6], ['dark_s.mp4', 6], ['nat4k.mp4', 3]]) { try { await e2e(base, clip, n); } catch (e) { console.log('ERR', clip, e.message); } }
  srv.close();
})().catch((e) => { console.error(e); process.exit(1); });

/* the real ANAMORPHIC page, neutral look, QUALITY 100: source → app → encoder */
async function e2e(base, clip, nRaw) {
  const { page, close } = await L.openPage(`${base}/effects/anamorphic_lab/index.html`);
  try {
    await page.evaluate(() => {
      window.__synExportNoPicker = true; window.__blobs = []; const o = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { if (b && b.type === 'video/mp4' && !(b instanceof File)) window.__blobs.push(b); return o(b); };
      const c = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) return; return c.call(this); };
    });
    await page.setInputFiles('#file-input', M(clip));
    await page.waitForFunction(() => [...document.querySelectorAll('video')].some((v) => v.videoWidth > 0 && v.readyState >= 2), null, { timeout: 60000 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => { P.letterbox = 0; P.barrel = 0; P.ca = 0; P.breathing = 0; P.grain = 0; P.squeeze = 1; P.desqueeze = 0; });
    if (nRaw) await page.evaluate((n) => { window.__raw = []; window.__rawP = []; const e = VideoEncoder.prototype.encode; let k = 0;
      VideoEncoder.prototype.encode = function (f, o) { if (k < n && f.format === 'I420') { const i = k++, W = f.visibleRect.width, H = f.visibleRect.height, b = new Uint8Array(W * H * 3 / 2), c = f.clone(); window.__rawP.push(c.copyTo(b, { rect: f.visibleRect, layout: [{ offset: 0, stride: W }, { offset: W * H, stride: W / 2 }, { offset: W * H * 5 / 4, stride: W / 2 }] }).then(() => { window.__raw[i] = b; c.close(); })); } return e.call(this, f, o); }; }, nRaw);
    await page.evaluate(() => { const r = document.getElementById('syn-q'); r.value = '100'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); window.__synExportLast = null; });
    const t0 = Date.now(); await page.evaluate(() => document.getElementById('syn-export-mp4').click());
    await page.waitForFunction(() => window.__synExportLast && !window.__synExportBusy, null, { timeout: 240000, polling: 300 });
    const last = await page.evaluate(() => window.__synExportLast); if (last.error || last.stopped) throw new Error(JSON.stringify(last));
    const f = await page.evaluate(async (n) => (await fetch('/__up?name=' + n, { method: 'POST', body: window.__blobs[window.__blobs.length - 1] })).text(), 'e2e_' + clip);
    const v = L.probe(f).streams.find((s) => s.codec_type === 'video'), sv = L.probe(M(clip)).streams.find((s) => s.codec_type === 'video');
    console.log(`## EXPORT ${clip} · ${v.width}x${v.height} ${v.nb_read_frames}/${sv.nb_read_frames} f · chiesti ${(last.bitrate / 1e6).toFixed(0)} reali ${(v.bit_rate / 1e6).toFixed(1)} Mbps · ${last.codec} ${last.colour || ''} · ${[v.color_range, v.color_space, v.color_transfer, v.color_primaries].join('/')} · ${((Date.now() - t0) / 1000).toFixed(1)} s ${JSON.stringify(last.warnings || '')}`);
    console.log('file vs originale   ', row(L.measure(['-i', f], ['-i', M(clip)], 0)));
    if (nRaw) { const rf = await page.evaluate(async (n) => { await Promise.all(window.__rawP); return (await fetch('/__up?name=' + n, { method: 'POST', body: new Blob(window.__raw) })).text(); }, 'e2e.yuv');
      const n = Math.round(fs.statSync(rf).size / (v.width * v.height * 1.5)), R = L.raw(rf, v.width, v.height); console.log('app  vs originale   ', row(L.measure(R, ['-i', M(clip)], n))); console.log('codificatore vs app ', row(L.measure(['-i', f], R, n))); }
    if (/^chart/.test(clip)) { const a = L.patches(L.frame(f, 4, 1920, 1080)), P = JSON.parse(fs.readFileSync(M('chart.json'))); console.log('Y dei grigi (originale→export):', [0, 6, 12, 18, 24, 30, 36, 42, 47].map((i) => `${P[i][0]}→${a[i][0].toFixed(1)}`).join('  ')); let e = [0, 0, 0], m = [0, 0, 0]; a.forEach((p, i) => p.forEach((x, k) => { const d = Math.abs(x - P[i][k]); e[k] += d / 144; if (d > m[k]) m[k] = d; })); console.log('errore toppe Y/U/V medio', e.map((x) => x.toFixed(2)).join(' '), 'max', m.map((x) => x.toFixed(1)).join(' ')); }
  } finally { await close().catch(() => {}); }
}
