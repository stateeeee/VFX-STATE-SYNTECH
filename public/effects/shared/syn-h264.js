/*
 * SYN-H264 — page + worker side of the export's own H.264 encoder (docs/workflow/15-EXPORT-LOSSLESS.md).
 *
 * The encoder is syn-h264.wasm (source: tools/h264/syn-h264.c). It keeps the QUALITY fixed and lets the size follow the
 * picture, like ProRes / XAVC; the browser's encoder does the opposite and stops at ~38-43 dB whatever bitrate it is given.
 * syn-export.js loads this file on demand. The same file is the script of the Web Workers (first half: no document there):
 * the picture is cut into horizontal bands, one per worker, that need nothing from each other.
 *
 *   SynH264.open({width, height,        even
 *                 num, den,             frame rate num/den
 *                 qp,                   quantizer 0…51 (10 = visually lossless, 20 = very good)
 *                 stride, rows,         padded size of the luma plane in the pictures given to push()
 *                 maxBitrate,           bit/s the average settles under: over it the quantizer rises, step by step (seconds of pure
 *                                       noise can start above it)
 *                 onSample(data, key, index)})   one MP4 sample per picture, in order
 *     → Promise<encoder>; it rejects when the encoder cannot run here or the picture is over 4K (the caller then uses the browser's)
 *   encoder.codec 'avc1.6400…' · encoder.description (avcC) · encoder.bytes / encoder.maxQp (what came out so far)
 *   encoder.push(i420, key) → Promise. Copies the picture (luma, then the two chroma planes at stride / 2) and hands it to the
 *                             workers; first waits until fewer than IN_FLIGHT pictures are being encoded. One call at a time.
 *   encoder.finish() → Promise: every picture has come out.   encoder.close(): stops the workers at once.
 */
(function () {
  'use strict';

  /* ───────────────────────── worker: one band ───────────────────────── */
  if (typeof document === 'undefined') {
    var x = null, src = 0, qpNow = 0;
    var output = function (n) { var p = x.output(); return x.memory.buffer.slice(p, p + n); };
    self.onmessage = function (e) {
      var m = e.data;
      try {
        if (m.module) {
          x = new WebAssembly.Instance(m.module, {}).exports;
          src = x.init(m.width, m.height, m.row0, m.rows, m.stride, qpNow = m.qp, m.level, m.num, m.den);
          if (!src) throw new Error('not enough memory');
          self.postMessage({ headers: output(x.headers(m.height)) });
          return;
        }
        new Uint8Array(x.memory.buffer).set(new Uint8Array(m.pixels), src);
        if (m.qp !== qpNow) x.setQuantizer(qpNow = m.qp);
        var s = output(x.encode(m.key ? 1 : 0, m.idr));
        self.postMessage({ slice: s, pixels: m.pixels }, [s, m.pixels]);
      } catch (err) { self.postMessage({ error: String((err && err.message) || err) }); }
    };
    return;
  }

  /* ───────────────────────── page ───────────────────────── */
  var SELF_SRC = (document.currentScript && document.currentScript.src) || '';
  var MAX_BANDS = 8, MIN_BAND_ROWS = 4, IN_FLIGHT = 3, MAX_QP = 40, START_TIMEOUT = 20000;
  /* [level_idc, macroblocks per picture, per second]. Level 5.1 (4K up to 30 fps) or 5.2 (4K60, 1080p up to 240), the highest that
     graphics cards, QuickTime and phones play as H.264: a bigger picture is left to the browser's encoders (HEVC) */
  var MAX_MB = 36864, LEVELS = [[51, 983040], [52, 2073600]];

  var modulePromise = null;
  function loadModule() {
    if (!modulePromise) {
      modulePromise = fetch(new URL('syn-h264.wasm', SELF_SRC).href).then(function (r) {
        if (!r.ok) throw new Error('syn-h264.wasm: HTTP ' + r.status);
        return r.arrayBuffer();
      }).then(function (b) { return WebAssembly.compile(b); });
      modulePromise.catch(function () { modulePromise = null; });
    }
    return modulePromise;
  }

  /* [u32 length][SPS][u32 length][PPS] → the MP4's AVCDecoderConfigurationRecord (High profile) */
  function avcConfig(headers) {
    var u = new Uint8Array(headers), n = new DataView(headers).getUint32(0), sps = u.subarray(4, 4 + n), pps = u.subarray(8 + n);
    return new Uint8Array([1, sps[1], sps[2], sps[3], 0xff, 0xe1, n >> 8, n & 255].concat(Array.from(sps), [1, pps.length >> 8, pps.length & 255], Array.from(pps),
      [0xfd, 0xf8, 0xf8, 0]));
  }

  async function open(o) {
    var w = o.width, h = o.height, fps = o.num / o.den, mbw = (w + 15) >> 4, mbh = (h + 15) >> 4;
    var level = LEVELS.filter(function (l) { return mbw * mbh <= MAX_MB && Math.max(mbw, mbh) <= Math.sqrt(8 * MAX_MB) && mbw * mbh * fps <= l[1]; })[0];
    if (!level) throw new Error(w + '×' + h + ' at ' + Math.round(fps) + ' fps is more than H.264 level 5.2');
    var module = await loadModule();

    var count = Math.max(1, Math.min(MAX_BANDS, Math.floor(mbh / MIN_BAND_ROWS), (navigator.hardwareConcurrency || 4) - 1));
    var bands = [], frames = [], sizes = [], sent = 0, out = 0, idr = 0, failed = null, waiting = null, timer = 0;
    /* the bitrate limit: `fill` = bits above the limit so far; every 0.1 s worth of them raises the quantizer by one.
       It counts pictures at a fixed distance (IN_FLIGHT), not "what is ready": the same clip always gives the same file */
    var frameBits = o.maxBitrate ? o.maxBitrate / fps : Infinity, stepBits = o.maxBitrate ? o.maxBitrate / 10 : Infinity, fill = 0, counted = 0;
    var enc = { codec: '', description: null, bytes: 0, maxQp: o.qp, bands: count };

    function settle() {
      if (!waiting || !(failed || out >= waiting.n)) return;
      var w0 = waiting; waiting = null;
      if (failed) w0.no(failed); else w0.ok();
    }
    function until(n) { return new Promise(function (ok, no) { waiting = { n: n, ok: ok, no: no }; settle(); }); }
    function fail(e) { failed = failed || e; settle(); }

    function received(b, m) {
      b.free.push(m.pixels);
      var f = frames[b.done++ - out];                                    /* a band's pictures come back in order */
      f.slices[b.index] = m.slice; f.size += m.slice.byteLength;
      if (--f.left) return;
      var data = new Uint8Array(f.size), at = 0;
      f.slices.forEach(function (s) { data.set(new Uint8Array(s), at); at += s.byteLength; });
      frames.shift(); sizes.push(f.size); enc.bytes += f.size;
      o.onSample(data, f.key, out++);
      settle();
    }

    enc.push = async function (i420, key) {
      await until(sent - IN_FLIGHT + 1);
      while (counted <= sent - IN_FLIGHT) fill = Math.max(0, fill + sizes[counted++] * 8 - frameBits);
      var qp = Math.max(o.qp, Math.min(MAX_QP, o.qp + Math.floor(fill / stepBits)));
      enc.maxQp = Math.max(enc.maxQp, qp);
      if (key) idr = (idr + 1) & 0xffff;
      frames.push({ slices: new Array(count), left: count, size: 0, key: !!key });
      sent++;
      bands.forEach(function (b) {
        var buf = b.free.pop() || new ArrayBuffer(b.luma * 3 / 2), d = new Uint8Array(buf);
        d.set(i420.subarray(b.y, b.y + b.luma)); d.set(i420.subarray(b.u, b.u + b.luma / 4), b.luma); d.set(i420.subarray(b.v, b.v + b.luma / 4), b.luma * 5 / 4);
        b.worker.postMessage({ pixels: buf, key: !!key, idr: idr, qp: qp }, [buf]);
      });
    };
    enc.finish = function () { return until(sent); };
    enc.close = function () { fail(new Error('the encoder was closed')); bands.forEach(function (b) { b.worker.terminate(); }); };

    /* one worker with its band → its answer to the first message: the stream headers */
    function start(b, row0, rows) {
      return new Promise(function (ok, no) {
        var broken = function (e) { no(e); fail(e); };
        b.worker.onerror = function (e) { broken(new Error('H.264 worker: ' + ((e && e.message) || 'could not start'))); };
        b.worker.onmessage = function (e) {
          if (failed) return;
          if (e.data.error) broken(new Error('H.264 encoder: ' + e.data.error));
          else if (e.data.headers) ok(e.data.headers);
          else try { received(b, e.data); } catch (er) { fail(er); }
        };
        b.worker.postMessage({ module: module, width: w, height: h, row0: row0, rows: rows, stride: o.stride, qp: o.qp, level: level[0], num: o.num, den: o.den });
      });
    }
    try {
      var starting = [], plane = o.stride * o.rows;
      for (var i = 0; i < count; i++) {
        var row0 = Math.round(i * mbh / count), rows = Math.round((i + 1) * mbh / count) - row0, chroma = row0 * 8 * o.stride / 2;
        var b = { index: i, worker: new Worker(SELF_SRC), free: [], done: 0, luma: o.stride * Math.min(rows * 16, h - row0 * 16),
          y: row0 * 16 * o.stride, u: plane + chroma, v: plane * 5 / 4 + chroma };
        bands.push(b);
        starting.push(start(b, row0, rows));
      }
      starting.push(new Promise(function (_, no) { timer = setTimeout(function () { no(new Error('H.264 workers did not start')); }, START_TIMEOUT); }));
      var headers = await Promise.race([Promise.all(starting.slice(0, count)), starting[count]]);
      enc.description = avcConfig(headers[0]);
      enc.codec = 'avc1.' + [1, 2, 3].map(function (k) { return (256 + enc.description[k]).toString(16).slice(1); }).join('');
      return enc;
    } catch (e) { enc.close(); throw e; } finally { clearTimeout(timer); }
  }

  window.SynH264 = { open: open };
})();
