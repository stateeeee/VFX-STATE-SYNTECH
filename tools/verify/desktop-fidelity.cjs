/*
 * EXPORT FIDELITY INSIDE THE APP — no ffmpeg, no file from disk (the Windows / Mac runners of verify-desktop.cjs).
 *
 * Proves that EXPORT MP4 in the packaged app (a) uses the app's own encoder (syn-h264) and (b) keeps the picture:
 * a grainy 1080p clip built in the page goes into ANAMORPHIC LAB with everything neutral, is exported at QUALITY 100,
 * and both are compared frame by frame as a player shows them (worst PSNR of luma and of colour).
 */
const fs = require('fs');

const W = 1920, H = 1080, NUM = 24000, DEN = 1001, FRAMES = 12;
const MIN_LUMA = 46, MIN_COLOUR = 42; // dB; the browser's own encoder stays well under

const within = (p, ms, what, t) => Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`timeout: ${what}`)), ms); })])
  .finally(() => clearTimeout(t));

/* Runs in the effect's frame: the source clip → window.__fidSource (a File). */
async function makeClip({ W, H, NUM, DEN, FRAMES }) {
  const load = (src) => new Promise((ok, no) => {
    const s = document.createElement('script');
    Object.assign(s, { src, onload: ok, onerror: () => no(new Error('cannot load ' + src)) });
    document.head.appendChild(s);
  });
  await load('../shared/syn-h264.js'); // relative to /effects/anamorphic_lab/
  if (!window.Mp4Muxer) await load('../vendor/mp4-muxer.min.js');
  let seed = 12345; // LCG: the same grain on every machine
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const muxer = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), fastStart: 'in-memory', video: { codec: 'avc', width: W, height: H } });
  const ts = (i) => Math.round(i * 1e6 * DEN / NUM);
  const enc = await SynH264.open({ width: W, height: H, num: NUM, den: DEN, qp: 4, stride: W, rows: H, maxBitrate: 2e9,
    onSample: (data, key, i) => muxer.addVideoChunkRaw(data, key ? 'key' : 'delta', ts(i), ts(i + 1) - ts(i), i ? undefined :
      { decoderConfig: { codec: enc.codec, codedWidth: W, codedHeight: H, description: enc.description,
        colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false } } }) });
  try {
    for (let n = 0; n < FRAMES; n++) {
      const px = new Uint8Array(W * H * 3 / 2);
      for (let y = 0, at = 0; y < H; y++) for (let x = 0; x < W; x++, at++) {
        const v = 125 + 55 * Math.sin((x + 9 * n) / 310) * Math.cos((y - 5 * n) / 230) +
          14 * Math.sin((x + 3 * n) / 3.1) * Math.sin((y + 2 * n) / 4.3) + rnd() * 10 - 5;
        px[at] = Math.max(40, Math.min(215, Math.round(v)));
      }
      for (let c = 0, at = W * H; c < 2; c++) for (let y = 0; y < H / 2; y++) for (let x = 0; x < W / 2; x++, at++) {
        px[at] = Math.round(128 + 16 * Math.sin((x + 4 * n) / (170 + 60 * c) + y / 140 + 2 * c) + // soft colours + as much colour detail as real footage has
          15 * Math.sin((x + 2 * n) / 6 + c) * Math.cos((y - n) / 7));
      }
      await enc.push(px, n === 0);
    }
    await enc.finish();
  } finally { enc.close(); }
  muxer.finalize();
  window.__fidSource = new File([muxer.target.buffer], 'grain.mp4', { type: 'video/mp4' });
}

/* Runs in the effect's frame: the exported Blob against the source, on the screen's side of the decoder. */
async function compare({ W, H, NUM, DEN }) {
  const wait = (v, ev, ms) => new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error('video: no ' + ev)), ms);
    v.addEventListener(ev, () => { clearTimeout(t); ok(); }, { once: true });
    v.addEventListener('error', () => { clearTimeout(t); no(new Error('video does not play')); }, { once: true });
  });
  const urls = [window.__fidSource, window.__fidOut].map((b) => URL.createObjectURL(b));
  try {
    const vids = await Promise.all(urls.map(async (u) => {
      const v = document.createElement('video');
      Object.assign(v, { muted: true, preload: 'auto', src: u });
      await wait(v, 'loadeddata', 30000);
      return v;
    }));
    const g = Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d', { willReadFrequently: true });
    const shown = async (v, i) => {
      const seeked = wait(v, 'seeked', 30000);
      const frame = new Promise((ok) => { v.requestVideoFrameCallback(ok); setTimeout(ok, 700); });
      v.currentTime = (i + 0.5) * DEN / NUM;
      await seeked; await frame; g.drawImage(v, 0, 0, W, H);
      return g.getImageData(0, 0, W, H).data;
    };
    let luma = Infinity, colour = Infinity;
    const db = (se, n) => 10 * Math.log10(255 * 255 / (se / n || 1e-10));
    for (const i of [1, 5, 10]) {
      const a = await shown(vids[0], i), b = await shown(vids[1], i);
      let sy = 0, sc = 0;
      for (let p = 0; p < a.length; p += 4) {
        const r = a[p] - b[p], gr = a[p + 1] - b[p + 1], bl = a[p + 2] - b[p + 2], y = 0.2126 * r + 0.7152 * gr + 0.0722 * bl;
        sy += y * y; sc += r * r + gr * gr + bl * bl;
      }
      luma = Math.min(luma, db(sy, W * H)); colour = Math.min(colour, db(sc, 3 * W * H));
    }
    return { luma, colour, width: vids[1].videoWidth, height: vids[1].videoHeight, drift: Math.abs(vids[1].duration - vids[0].duration) };
  } finally { urls.forEach((u) => URL.revokeObjectURL(u)); }
}

/* The export as base64, in slices a function call can take */
async function base64() {
  const b = new Uint8Array(await window.__fidOut.arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
  return btoa(s);
}

/* saveTo: where to write the exported MP4 (verify-h264.cjs --apple reads it) */
async function exportFidelity(page, step, saveTo) {
  const NAMES = ['export uses the app\'s own encoder', 'export keeps the picture'];
  let done = 0, f = null;
  const run = (what, fn, arg, ms = 10000) => within(f.evaluate(fn, arg), ms, what);
  const report = (ok, detail) => step(NAMES[done++], ok, detail);
  try {
    await page.click('[data-testid="effect-card-anamorphic_lab"]', { timeout: 15000 });
    for (const t0 = Date.now(); !f; await page.waitForTimeout(250)) {
      if (Date.now() - t0 > 30000) throw new Error('ANAMORPHIC LAB never loaded');
      const fr = page.frames().find((x) => x.url().endsWith('/effects/anamorphic_lab/index.html'));
      if (fr && (await fr.evaluate(() => document.readyState).catch(() => '')) === 'complete') f = fr;
    }
    await page.waitForTimeout(1500);
    await run('building the source clip', makeClip, { W, H, NUM, DEN, FRAMES }, 120000);
    await run('giving the clip to the effect', () => { // the clip, as if picked in the file dialog
      const input = document.querySelector('#file-input'), dt = new DataTransfer();
      dt.items.add(window.__fidSource); input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await f.waitForFunction(() => [...document.querySelectorAll('video')].some((v) => v.videoWidth > 0 && v.readyState >= 2), null, { timeout: 30000, polling: 250 });
    await page.waitForTimeout(1200);
    await run('neutral settings', 'P.letterbox=0;P.barrel=0;P.ca=0;P.breathing=0;P.grain=0;P.squeeze=1;P.desqueeze=0;');
    await run('starting the export', () => {
      const q = document.querySelector('#syn-q');
      q.value = '100';
      for (const ev of ['input', 'change']) q.dispatchEvent(new Event(ev, { bubbles: true }));
      window.__synExportNoPicker = true; window.__synExportLast = null; window.__fidOut = null;
      /* catch the file instead of downloading it */
      const create = URL.createObjectURL, click = HTMLAnchorElement.prototype.click;
      URL.createObjectURL = function (b) { if (b.type === 'video/mp4' && !(b instanceof File)) window.__fidOut = b; return create.call(URL, b); };
      HTMLAnchorElement.prototype.click = function () { if (!this.download) click.call(this); };
      window.__fidRestore = () => { URL.createObjectURL = create; HTMLAnchorElement.prototype.click = click; };
      document.querySelector('#syn-export-mp4').click();
    });
    await f.waitForFunction(() => window.__synExportLast && !window.__synExportBusy, null, { timeout: 240000, polling: 500 });
    const last = await run('reading the result', () => window.__synExportLast);
    if (last.error || last.stopped) throw new Error(`export ${last.error || 'stopped'}`);
    report(last.engine === 'syn-h264', `engine ${last.engine} · qp ${last.qp} · maxQp ${last.maxQp} · chroma ${last.chroma} · ${last.codec}` +
      ` · warnings ${JSON.stringify(last.warnings)}`);
    console.log(`INFO  export: ${last.frames} frames · ${last.seconds} s · ${last.renderFps} fps · ${(last.bitrate / 1e6).toFixed(0)} Mbps` +
      ` · chroma ${last.chroma} · ${await run('core count', () => navigator.hardwareConcurrency)} cores`);
    if (saveTo) fs.writeFileSync(saveTo, Buffer.from(await run('saving the export', base64, null, 60000), 'base64'));
    const c = await run('comparing the two videos', compare, { W, H, NUM, DEN }, 120000);
    report(c.luma >= MIN_LUMA && c.colour >= MIN_COLOUR && c.width === W && c.height === H && c.drift <= DEN / NUM,
      `worst luma ${c.luma.toFixed(2)} dB (min ${MIN_LUMA}) · colour ${c.colour.toFixed(2)} dB (min ${MIN_COLOUR})` +
      ` · ${c.width}×${c.height} · duration off by ${(c.drift * 1000).toFixed(1)} ms`);
  } catch (e) {
    while (done < NAMES.length) report(false, String((e && e.message) || e).split('\n')[0]);
  } finally {
    if (f) await run('cleanup', () => { if (window.__fidRestore) window.__fidRestore(); window.__fidSource = window.__fidOut = null; }).catch(() => {});
  }
}

module.exports = { exportFidelity };
