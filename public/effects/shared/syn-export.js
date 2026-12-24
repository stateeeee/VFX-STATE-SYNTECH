/* VFX SYNTECH — SynExport: MP4-only export for every effect (docs/workflow/10-EXPORT-MASTER.md).
 *
 * Two ways out, both MP4, both at the full resolution of the effect's canvas:
 *
 *  A. render(opts) — OFFLINE, "like Premiere", for a VIDEO FILE source. Every source frame becomes
 *     exactly one output frame, at the source's exact frame rate (read from the MP4/MOV boxes:
 *     23.976 … 240, 29.97 stays 30000/1001), however slow the effect draws:
 *       1. frame rate + frame count from moov → trak[vide] → mdhd + stts (moov at the start or at the
 *          end of the file, 64-bit sizes); MKV / WebM: the declared rate; else estimated with requestVideoFrameCallback;
 *       2. for each frame i: seek the <video> to the frame centre (i+0.5)/fps, wait until that frame is
 *          decoded (rVFC; mediaTime checked, re-seek once when the wrong frame is presented), call the
 *          effect's getFrame(i, t), encode the returned canvas region (openSink: the app's own encoder at
 *          QUALITY ≥ 80, WebCodecs below) at the exact timestamp i·den/num;
 *       3. the source's own audio, trimmed to the video: AAC in MP4/MOV is COPIED packet for packet
 *          (lossless, audioCodec 'aac (copy)'; edit-list priming handled) when it starts with the picture; anything else is decoded
 *          from the file (not recorded) and re-encoded AAC-LC 320k → Opus 256k (warned) → none;
 *       3b. colour: every frame goes through a GPU pass to Y'CbCr BT.709 LIMITED range 4:2:0, tagged
 *          bt709/bt709/bt709 tv (what Premiere / Resolve / QuickTime expect); no WebGL2 → the
 *          browser's RGB path (full range), reported in result.colour;
 *       4. mp4-muxer (vendored, loaded on first use); streamed to disk when the File System Access API
 *          is there (the save dialog opens FIRST, inside the click), else in Blobs + <a download>.
 *     The size is NEVER reduced: with WebCodecs the codec + level are chosen for the native W×H @ fps
 *     (H.264 High up to level 6.2 → HEVC → AV1 → VP9); if no encoder of this machine accepts it the
 *     render stops with an error that says so (no file, no silent downscale).
 *
 *  B. recordLive(opts) — REALTIME, for live sources (webcam / camera / image / Lab stream), which
 *     cannot be re-read. Each presented canvas frame is encoded by WebCodecs with its real time on
 *     a 1/fps grid; audio from a MediaStream via MediaStreamTrackProcessor + AudioEncoder. Without
 *     WebCodecs: MediaRecorder with an MP4 mimeType. Never WebM.
 *
 * ── ADAPTER CONTRACT (what an effect provides; see attach() below for the one-call version) ──
 *   getFrame(i, tSec) → Promise<{canvas, sx?, sy?, sw?, sh?}> | {…}
 *       Called after the <video> shows source frame i. Draw THAT frame with the effect's own render
 *       code and the live parameters, synchronously, using tSec = i/fps as the effect's clock (grain,
 *       breathing, flare animation follow media time, not wall time). Await anything the frame needs
 *       first (e.g. a segmentation mask of this frame). Return the canvas and, optionally, the region
 *       to encode (a letterbox crop). The canvas must still hold the picture when getFrame resolves
 *       (WebGL: preserveDrawingBuffer, or draw + return in the same task).
 *   prepare() / finish(result)   (render opts; attach: beforeRender / afterRender)
 *       prepare runs after the save dialog, before frame 0: stop the live loop from drawing (keep its
 *       rAF alive but idle), pause the video, size the canvas to the FULL source resolution.
 *       finish ALWAYS runs (success / stop / error): restore canvas size, time, play state, live loop.
 *   The live loop's clock and its interval-driven analysers (motion, flare…) must not run on wall
 *   time during a render: the adapter calls them itself at media cadence inside getFrame.
 *
 *   Audio-reactive effects: a real AnalyserNode is silent during a render (the video is paused and
 *   seeked) → swap it for  an = await SynExport.offlineAnalyser({ file, fftSize, smoothingTimeConstant,
 *   minDecibels, maxDecibels })  and call an.setTime(t) in getFrame before the effect reads it
 *   (same read API as AnalyserNode; see offlineAnalyser below).
 *
 *   render opts added 2026-11-23 (Lab offline): audioFile (audio from this file/promise instead of `file`),
 *   audioLoop (tile it when shorter than the video), ready(info) (rate + frame count known, before frame 0).
 *   attach() also installs the native-resolution webcam wrapper (see installNativeCamera).
 *
 *  C. renderSequence(opts) — OFFLINE, frame by frame, WITHOUT a source video (2026-11-28, docs/workflow/13-EXPORT-PANEL.md):
 *     getFrame(i, t) at a fixed fps; frames N (the Lab + TRACK: exact length, audio muxed, stop() saves what is done)
 *     or open-ended (EXPORT MP4 of a PHOTO: paced ≤ realtime, stop() fixes the length at the wall time, a slow
 *     machine completes the missing frames after the stop). Full contract above the function.
 *
 * QUALITY (2026-12-22, 15-EXPORT-LOSSLESS.md): every `quality` option is a number 0…100 (or the old 'master' = 100 / 'high' = 60).
 *   render / renderSequence, 80…100: the app's own H.264 encoder (syn-h264.js) at a FIXED quantizer 20…10: near lossless at 100
 *   (~50 dB against the source, where the browser's encoders stop at ~40 whatever the bitrate); the size follows the picture.
 *   Below 80, live takes, over 4K, or where it cannot run: the browser's encoder at bpp(q) = 0.02 · 50^(q/100) bits per pixel
 *   per frame; at 100 the HIGHEST bitrate it accepts for W×H @ fps (maxBitrateEncoder). Never a smaller picture. The panel's
 *   value: localStorage 'syntech.export.q' (storedQuality). The EXPORT panel itself is syn-panel.js, loaded by attach() (see there).
 *
 *  D. recordScreen(opts) — REALTIME, the WHOLE SCREEN like QuickTime (2026-11-29, 13-EXPORT-PANEL.md §9): see the function.
 *
 * MINIMUM 1920 ON THE LONG SIDE (2026-11-29, §9) — applied INSIDE render / renderSequence / recordLive (so the Lab gets it
 * too): an output region whose long side is < 1920 is scaled up, exact aspect (1280×720 → 1920×1080, 720×1280 → 1080×1920,
 * 640×268 → 1920×804), even sizes (rounded down), never padded; sources ≥ 1920 stay native. The scale is done at encode
 * (drawImage, imageSmoothingQuality 'high', then the GPU colour pass) — an effect that can draw at the target size should
 * be asked to (SynFx.begin({width,height}) with targetSize(w,h): attach() does it for the EXPORT MP4 of a photo).
 * SynExport.targetSize(w, h[, minLong]) → {w, h} is the rule itself (the Lab uses it too). opts.minLong (any of the three
 * engines) overrides the 1920 (0 = off: native size only). recordScreen is NOT affected (native screen resolution).
 *
 * window.SynExport = { isSupported, probeFps, render, renderSequence, recordLive, recordScreen, attach, encoderFor,
 *   offlineAnalyser, decodeFileAudio, snapRate, normQuality, bitrateFor, storedQuality, targetSize, minLong, warmup }
 *   (render / recordLive / renderSequence also accept limitedRange:false → browser RGB path)
 * window.__synExportLast = last result: success {filename, codec, engine 'syn-h264' | 'webcodecs', qp?, audioCodec, width, height,
 *   fps, num, den, frames, bytes, seconds, …} | {stopped:true} | {error:'…'}.
 *   notes = the warnings a person must read; broken {at, why} = a live take that ended by itself (saved up to there).
 *   window.__synExportBusy: true from the call of render / renderSequence / recordLive / recordScreen to the end of its finish.
 * Including this file changes nothing until an effect calls it.
 */
(function () {
  'use strict';
  if (window.SynExport) return;

  var SELF_SRC = (document.currentScript && document.currentScript.src) || '';

  /* ───────────────────────── capability ───────────────────────── */
  function isSupported() {
    return typeof window.VideoEncoder === 'function' && typeof window.VideoFrame === 'function' &&
      typeof window.EncodedVideoChunk === 'function';
  }

  /* ───────────────────────── while an export runs ───────────────────────── */
  /* a wait that hidden tabs do not slow down (SYNTECH-FIX 2026-12-23, EXP-07: the browser wakes their timers once a second, later once a
     minute). A page in front uses the plain timer, as before; a hidden one a timer in a worker, with the plain one as a net. */
  var ticker = null;
  function pause(ms) {
    return new Promise(function (r) {
      setTimeout(r, ms);
      if (!document.hidden || typeof Worker !== 'function') return;
      try {
        if (!ticker) {
          var url = URL.createObjectURL(new Blob(['onmessage=function(e){setTimeout(function(){postMessage(e.data[0])},e.data[1])}'], { type: 'text/javascript' }));
          ticker = { w: new Worker(url), n: 0, wait: {} };
          ticker.w.onmessage = function (e) { var f = ticker.wait[e.data]; delete ticker.wait[e.data]; if (f) f(); };
        }
        ticker.wait[++ticker.n] = r; ticker.w.postMessage([ticker.n, ms]);
      } catch (e) { /* the plain timer is running */ }
    });
  }
  /* hold({busy, notice}) → the function that ends it. Between the two:
     SYNTECH-FIX (2026-12-23, EXP-05): closing or leaving the page threw a running export away without asking → the browser asks first
     (busy: window.__synExportBusy is true too; the photo exporter has its own flag). Nothing is left when nothing runs.
     SYNTECH-FIX (2026-12-23, EXP-06): a computer that fell asleep stopped a long export → the screen stays on. Refused or missing: no matter.
     SYNTECH-FIX (2026-12-23, EXP-07): the tab was hidden → one line that says what to do, through notice(text, ms). */
  var holds = 0, busyHolds = 0, lock = null, HIDDEN = 'Keep this tab in front: the browser slows down hidden tabs';
  function onLeave(e) { e.preventDefault(); e.returnValue = ''; }
  function wake() {
    if (!holds || lock || document.hidden || !navigator.wakeLock) return;
    var mine = lock = {};
    try {
      navigator.wakeLock.request('screen').then(function (l) {
        if (lock !== mine) { l.release().catch(function () {}); return; }
        lock = l; l.addEventListener('release', function () { if (lock === l) lock = null; });
      }, function () { if (lock === mine) lock = null; });
    } catch (e) { lock = null; }
  }
  function hold(o) {
    o = o || {};
    if (!holds++) { window.addEventListener('beforeunload', onLeave); document.addEventListener('visibilitychange', wake); wake(); }
    if (o.busy && !busyHolds++) window.__synExportBusy = true;
    var say = o.notice === false ? null : typeof o.notice === 'function' ? o.notice : function (t, ms) { if (window.SynNotice) window.SynNotice.show(t, ms); };
    var was = false, seen = function () {
      if (document.hidden) was = true; else if (!was) return;
      try { if (say) say(HIDDEN, document.hidden ? 0 : 8000); } catch (e) { /* */ }     /* back in front: it stays a moment more, to be read */
    };
    document.addEventListener('visibilitychange', seen); seen();
    return function () {
      if (!o) return;
      if (o.busy && !--busyHolds) window.__synExportBusy = false;
      o = null;
      document.removeEventListener('visibilitychange', seen);
      var box = was && document.getElementById('syn-notice');                          /* over: the line goes away with it (another message stays) */
      if (box && box.textContent.indexOf(HIDDEN) >= 0 && window.SynNotice) window.SynNotice.hide();
      if (--holds) return;
      window.removeEventListener('beforeunload', onLeave); document.removeEventListener('visibilitychange', wake);
      var l = lock; lock = null;
      if (l && l.release) l.release().catch(function () {});
    };
  }
  /* SYNTECH-FIX (2026-12-23, EXP-03): after a reset of the graphics card (driver, sleep) an effect's canvas stays black or frozen, and the
     export went on to a "✓". lossWatch() → lost(canvas | window): true when this canvas has lost its context, or a canvas of its page (an effect may
     compose several) is lost now or was since the first question. The event does not bubble: capture. Every page with this file keeps its
     own list, so the Lab, whose canvases live in the effects' iframes, asks the right one. */
  var gone = { count: 0, now: [] }, RESET = 'The graphics card was reset — nothing was saved';
  document.addEventListener('webglcontextlost', function (e) { gone.count++; if (gone.now.indexOf(e.target) < 0) gone.now.push(e.target); }, true);
  document.addEventListener('webglcontextrestored', function (e) { var i = gone.now.indexOf(e.target); if (i >= 0) gone.now.splice(i, 1); }, true);
  function lossWatch() {
    var first = new Map();
    return function (canvas) {
      var gl = null, page = gone;
      if (!canvas) return false;                                  /* or the window of a page (the Lab's live take, which draws its own 2D canvas) */
      try { gl = canvas.getContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')); } catch (e) { /* */ }      /* the context it was drawn with; null on 2D canvases */
      if (gl && gl.isContextLost()) return true;
      try { page = (canvas.document ? canvas : canvas.ownerDocument.defaultView).SynExport._gone || gone; } catch (e) { /* an OffscreenCanvas */ }
      if (!first.has(page)) first.set(page, page.count);
      return page.count !== first.get(page) || page.now.some(function (c) { return c.isConnected; });
    };
  }
  function clock(s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  /* the warnings the user has to read (all but the technical ones about the colour path) */
  function notesOf(w) { return w.filter(function (x) { return !/^colour:/.test(x); }); }
  /* SYNTECH-FIX (2026-12-23, EXP-24): only a-z 0-9 survived: "東京.mp4" and "Москва.mp4" were both "_". Letters, accents and digits of every
     alphabet stay, the rest becomes "_"; no ending dots or spaces, no names Windows keeps for itself (CON, COM1 …), 120 characters at most. */
  function safeName(name, fallback) {
    var s = String(name || '').replace(/\.[^.\s]{1,5}$/, '');
    try { s = s.normalize('NFC'); } catch (e) { /* */ }
    s = Array.from(s.replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '_')).slice(0, 120).join('').replace(/^_+|_+$/g, '');
    while (s && new Blob([s]).size > 200) s = Array.from(s).slice(0, -1).join('');            /* 255 bytes is the limit of a file name, ours adds an ending */
    if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s)) s = '_' + s;
    return s || fallback || 'video';
  }

  /* a script next to this one, loaded once, on first use; get() returns what it defines */
  var scripts = {};
  function loadScript(rel, get) {
    if (get()) return Promise.resolve(get());
    if (!scripts[rel]) scripts[rel] = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = SELF_SRC ? new URL(rel, SELF_SRC).href : rel;
      s.onload = function () { if (get()) resolve(get()); else reject(new Error(rel + ' did not load')); };
      s.onerror = function () { scripts[rel] = null; reject(new Error(rel + ' could not be loaded')); };
      document.head.appendChild(s);
    });
    return scripts[rel];
  }
  function loadMuxer() { return loadScript('../vendor/mp4-muxer.min.js', function () { return window.Mp4Muxer && window.Mp4Muxer.Muxer ? window.Mp4Muxer : null; }); }
  function loadOwn() { return loadScript('../shared/syn-h264.js', function () { return window.SynH264; }); }

  /* ───────────────────────── frame rate ───────────────────────── */
  var STD_RATES = [[24000, 1001], [24, 1], [25, 1], [30000, 1001], [30, 1], [48000, 1001], [48, 1], [50, 1],
    [60000, 1001], [60, 1], [90, 1], [100, 1], [120000, 1001], [120, 1], [144, 1], [180, 1], [200, 1],
    [240000, 1001], [240, 1], [300, 1], [12, 1], [15, 1], [20, 1]];
  function gcd(a, b) { while (b) { var t = a % b; a = b; b = t; } return a; }
  /* Snap a measured rate to the NEAREST standard rational when within 0.03 % (24 and 23.976 are only
     0.1 % apart: both must survive), else keep num/den (reduced). */
  function snapRate(fps, num, den, tol) {
    var best = null, bestErr = tol > 0 ? tol : 0.0003;
    for (var i = 0; i < STD_RATES.length; i++) {
      var r = STD_RATES[i][0] / STD_RATES[i][1], err = Math.abs(fps - r) / r;
      if (err < bestErr) { bestErr = err; best = STD_RATES[i]; }
    }
    if (best) return { fps: best[0] / best[1], num: best[0], den: best[1] };
    if (num && den && Number.isInteger(num) && Number.isInteger(den)) {
      var g = gcd(num, den); num /= g; den /= g;
      if (num <= 1e6) return { fps: num / den, num: num, den: den };
    }
    var n = Math.round(fps * 1000), d = 1000, g2 = gcd(n, d);
    return { fps: (n / g2) / (d / g2), num: n / g2, den: d / g2 };
  }

  function readSlice(blob, start, len) {
    return blob.slice(start, start + len).arrayBuffer().then(function (b) { return new DataView(b); });
  }
  function u64(dv, o) { return dv.getUint32(o) * 4294967296 + dv.getUint32(o + 4); }
  function fourcc(dv, o) { return String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3)); }

  /* Top-level walk with random access: the moov may sit after a multi-GB mdat. */
  async function findTopBox(blob, type) {
    var pos = 0, size = blob.size, guard = 0;
    while (pos + 8 <= size && guard++ < 100000) {
      var h = await readSlice(blob, pos, 16);
      var sz = h.getUint32(0), t = fourcc(h, 4), hdr = 8;
      if (sz === 1) { if (h.byteLength < 16) return null; sz = u64(h, 8); hdr = 16; }
      else if (sz === 0) sz = size - pos;
      if (sz < hdr || !/^[\x20-\x7e]{4}$/.test(t)) return null;     /* not an ISO-BMFF file */
      if (t === type) return { start: pos, size: sz, hdr: hdr };
      pos += sz;
    }
    return null;
  }
  function children(dv, o, end) {
    var out = [];
    while (o + 8 <= end) {
      var sz = dv.getUint32(o), t = fourcc(dv, o + 4), hdr = 8;
      if (sz === 1) { sz = u64(dv, o + 8); hdr = 16; } else if (sz === 0) sz = end - o;
      if (sz < hdr || o + sz > end) break;
      out.push({ type: t, start: o, body: o + hdr, end: o + sz });
      o += sz;
    }
    return out;
  }
  function child(dv, box, type) { var c = children(dv, box.body, box.end); for (var i = 0; i < c.length; i++) if (c[i].type === type) return c[i]; return null; }
  /* SYNTECH-FIX (2026-12-23, EXP-16): a table's own count was believed: a damaged 600 KB file that claims millions of samples made the
     page reserve gigabytes. The entries that are really in the box (at = where its count is, size = bytes per entry). */
  function entries(dv, box, at, size) { return Math.min(dv.getUint32(box.body + at), Math.max(0, Math.floor((box.end - box.body - at - 4) / size))); }

  /* SYNTECH-FIX (2026-12-23, EXP-20): a fragmented MP4 (screen recorders, browsers) has no frame table in its moov, so 29.97 was guessed
     as 30. add(duration, how many) for the video samples of its first fragments (moof → traf → trun, defaults in tfhd / trex). */
  async function fragmentDurations(blob, moov, dv, trackId, add) {
    var mvex = child(dv, { body: moov.hdr, end: moov.size }, 'mvex'), base = 0, seen = 0, pos = moov.start + moov.size;
    if (!mvex) return;
    children(dv, mvex.body, mvex.end).forEach(function (b) { if (b.type === 'trex' && dv.getUint32(b.body + 4) === trackId) base = dv.getUint32(b.body + 12); });
    for (var i = 0; i < 400 && seen < 600 && pos + 16 <= blob.size; i++) {
      var h = await readSlice(blob, pos, 16), sz = h.getUint32(0) === 1 ? u64(h, 8) : h.getUint32(0);
      if (sz < 8) return;
      if (fourcc(h, 4) === 'moof' && sz < 16 * 1024 * 1024) {
        var m = await readSlice(blob, pos, sz);
        children(m, 8, m.byteLength).forEach(function (traf) {
          var tfhd = traf.type === 'traf' && child(m, traf, 'tfhd');
          if (!tfhd || m.getUint32(tfhd.body + 4) !== trackId) return;
          var fl = m.getUint32(tfhd.body), each = fl & 8 ? m.getUint32(tfhd.body + 8 + (fl & 1 ? 8 : 0) + (fl & 2 ? 4 : 0)) : base;
          children(m, traf.body, traf.end).forEach(function (run) {
            if (run.type !== 'trun') return;
            var rf = m.getUint32(run.body), o = run.body + 8 + (rf & 1 ? 4 : 0) + (rf & 4 ? 4 : 0), n = m.getUint32(run.body + 4);
            var step = 4 * (!!(rf & 0x100) + !!(rf & 0x200) + !!(rf & 0x400) + !!(rf & 0x800));
            if (step) n = Math.min(n, Math.floor((run.end - o) / step));
            seen += n;
            if (!(rf & 0x100)) add(each, n); else for (var k = 0; k < n; k++) add(m.getUint32(o + k * step), 1);
          });
        });
      }
      pos += sz;
    }
  }

  /* SYNTECH-FIX (2026-12-23, EXP-08, EXP-09, EXP-12, EXP-20): nothing was read from MKV / WebM files (OBS records MKV): the rate was guessed,
     a late or a second sound track went unnoticed. The tracks and the first block times, from the first 16 MB:
     {video: {fps} | null, audio: [{codec, start}]} | null (not Matroska). */
  var mkvCache = new WeakMap();
  function probeMatroska(blob) {
    if (!mkvCache.has(blob)) mkvCache.set(blob, readMatroska(blob).catch(function () { return null; }));
    return mkvCache.get(blob);
  }
  async function readMatroska(blob) {
    var dv = await readSlice(blob, 0, Math.min(blob.size, 16 * 1024 * 1024)), scale = 1e6, cluster = 0, tracks = [], end = dv.byteLength;
    if (end < 64 || dv.getUint32(0) !== 0x1A45DFA3) return null;
    var uint = function (a, b) { var v = 0; for (; a < b; a++) v = v * 256 + dv.getUint8(a); return v; };
    /* fn(id, from, to) for each element; the ones that only hold others are entered, so a size that is not known does no harm */
    var walk = function (o, stop, enter, fn) {
      while (o + 2 <= stop) {
        var n = 1, m = 1, b = dv.getUint8(o);
        while (n < 5 && !(b & (0x100 >> n))) n++;
        if (n > 4 || o + n >= stop) return;
        var id = uint(o, o + n), s = dv.getUint8(o += n);
        while (m < 9 && !(s & (0x100 >> m))) m++;
        if (m > 8 || o + m > stop) return;
        var len = s & ((0x100 >> m) - 1);
        for (var k = 1; k < m; k++) len = len * 256 + dv.getUint8(o + k);
        o += m;
        if (enter.indexOf(id) >= 0) continue;
        if (o + len > stop || fn(id, o, o + len) === false) return;
        o += len;
      }
    };
    walk(0, end, [0x18538067, 0x1549A966, 0x1654AE6B, 0x1F43B675, 0xA0], function (id, a, b) {      /* Segment, Info, Tracks, Cluster, BlockGroup */
      if (id === 0x2AD7B1) scale = uint(a, b) || 1e6;
      else if (id === 0xE7) cluster = uint(a, b);
      else if (id === 0xAE) {
        var t = { n: 0, type: 0, codec: '', dur: 0, on: 1, times: [] };
        walk(a, b, [], function (i2, x, y) {
          if (i2 === 0xD7) t.n = uint(x, y); else if (i2 === 0x83) t.type = uint(x, y); else if (i2 === 0x23E383) t.dur = uint(x, y); else if (i2 === 0xB9) t.on = uint(x, y);
          else if (i2 === 0x86) for (var q = x; q < Math.min(y, x + 40); q++) t.codec += String.fromCharCode(dv.getUint8(q));
        });
        tracks.push(t);
      } else if ((id === 0xA3 || id === 0xA1) && b - a > 4) {                                       /* SimpleBlock, Block: track, time in the cluster */
        var nb = dv.getUint8(a) & 0x80 ? 1 : 2, tn = nb === 1 ? dv.getUint8(a) & 0x7f : dv.getUint16(a) & 0x3fff, more = false;
        for (var k = 0; k < tracks.length; k++) {
          if (tracks[k].n === tn && tracks[k].times.length < 300) tracks[k].times.push((cluster + dv.getInt16(a + nb)) * scale / 1e9);
          if ((tracks[k].type === 1 && tracks[k].times.length < 300) || (tracks[k].type === 2 && !tracks[k].times.length)) more = true;
        }
        return more;
      }
    });
    var video = null, audio = [];
    tracks.forEach(function (t) {
      if (t.type === 2 && t.on) audio.push({ codec: t.codec, start: t.times.length ? Math.max(0, t.times[0]) : 0 });
      if (t.type !== 1 || video || !t.dur) return;
      /* the declared frame duration, if the times of the first pictures agree with it (interlaced files may declare one field) */
      var s = t.times.slice().sort(function (x, y) { return x - y; }), mean = s.length > 2 ? (s[s.length - 1] - s[0]) / (s.length - 1) * 1e9 : 0;
      if (Math.abs(mean - t.dur) < t.dur * 0.02) video = { fps: 1e9 / t.dur };
    });
    return { video: video, audio: audio };
  }

  async function probeContainer(blob) {
    var moov = await findTopBox(blob, 'moov');
    if (!moov || moov.size > 256 * 1024 * 1024) return null;
    var dv = await readSlice(blob, moov.start, moov.size);
    var traks = children(dv, moov.hdr, moov.size).filter(function (b) { return b.type === 'trak'; });
    for (var k = 0; k < traks.length; k++) {
      var mdia = child(dv, traks[k], 'mdia'); if (!mdia) continue;
      var hdlr = child(dv, mdia, 'hdlr'); if (!hdlr || fourcc(dv, hdlr.body + 8) !== 'vide') continue;
      var mdhd = child(dv, mdia, 'mdhd'); if (!mdhd) continue;
      var ver = dv.getUint8(mdhd.body);
      var timescale = ver === 1 ? dv.getUint32(mdhd.body + 20) : dv.getUint32(mdhd.body + 12);
      var duration = ver === 1 ? u64(dv, mdhd.body + 24) : dv.getUint32(mdhd.body + 16);
      var minf = child(dv, mdia, 'minf'), stbl = minf && child(dv, minf, 'stbl'), stts = stbl && child(dv, stbl, 'stts');
      if (!stts || !timescale) continue;
      var n = entries(dv, stts, 4, 8), counts = {}, frames = 0, best = 0, bestN = -1, distinct = 0, units = 0;
      var count = function (d, c) {
        frames += c; units += d * c;
        if (!d) return;
        if (!counts[d]) distinct++;
        counts[d] = (counts[d] || 0) + c;
        if (counts[d] > bestN) { bestN = counts[d]; best = d; }
      };
      for (var e = 0; e < n; e++) count(dv.getUint32(stts.body + 12 + e * 8), dv.getUint32(stts.body + 8 + e * 8));
      var tkhd = child(dv, traks[k], 'tkhd'), whole = frames > 0;
      if (!whole && tkhd) await fragmentDurations(blob, moov, dv, dv.getUint32(tkhd.body + (dv.getUint8(tkhd.body) === 1 ? 20 : 12)), count);
      if (!best || !frames) return null;      /* no durations at all: estimate instead */
      /* SYNTECH-FIX (2026-12-23, EXP-02): the rate was the most common frame duration alone. OBS remuxes keep whole milliseconds (60 fps =
         16, 17, 17 ms) and gave 58.82 fps, phones a jitter and 30.01: it is the average of the durations around the most common one. */
      var nearN = 0, nearSum = 0, msN = 0;
      for (var nd in counts) {
        if (nd >= best * 0.75 && nd <= best * 1.25) { nearN += counts[nd]; nearSum += nd * counts[nd]; }
        if (Math.abs(nd - best) <= timescale * 0.00101) msN += counts[nd];
      }
      var mean = timescale * nearN / nearSum, int = Math.round(mean), intFps = distinct > 1 && Math.abs(mean - int) < mean * 0.0006;    /* 75, 72 … fps */
      var r = snapRate(mean, intFps ? int : timescale, intFps ? 1 : best, distinct > 1 ? 0.0006 : 0);
      /* fragmented: only the first seconds were read. A steady rate is exact; an unsteady one (live recordings) is estimated as before */
      if (!whole) return msN < frames * 0.95 ? null : { fps: r.fps, num: r.num, den: r.den, vfr: false, source: 'container' };
      var trackSec = duration / timescale;
      /* edit list (trimmed / `-c copy` cut files): the presented length is the sum of the edits'
         segment_duration (MOVIE timescale, mvhd); stts counts every stored sample, also those the
         edit list hides. media_time (MEDIA timescale) only says where in the media the edit starts. */
      var presentedSec = 0, leadSec = 0;
      try {
        var edts0 = child(dv, traks[k], 'edts'), elst0 = edts0 && child(dv, edts0, 'elst');
        var mvhd0 = child(dv, { body: moov.hdr, end: moov.size }, 'mvhd');
        if (elst0 && mvhd0) {
          var mv = dv.getUint8(mvhd0.body), movTs = mv === 1 ? dv.getUint32(mvhd0.body + 20) : dv.getUint32(mvhd0.body + 12);
          var ev0 = dv.getUint8(elst0.body), en0 = entries(dv, elst0, 4, ev0 === 1 ? 20 : 12), eo0 = elst0.body + 8, segSum = 0, zero = false, wait = 0;
          for (var ei = 0; ei < en0 && movTs; ei++) {
            var seg = ev0 === 1 ? u64(dv, eo0) : dv.getUint32(eo0);
            if (!seg) zero = true;
            if (wait === segSum && dv.getInt32(eo0 + (ev0 === 1 ? 8 : 4)) === -1) wait += seg;       /* an empty edit first: the picture starts later */
            segSum += seg; eo0 += ev0 === 1 ? 20 : 12;
          }
          if (movTs && !zero && segSum > 0) { presentedSec = segSum / movTs; leadSec = wait / movTs; }
        }
      } catch (e) { presentedSec = leadSec = 0; }
      /* constant rate: the sample count IS the frame count; variable (phones): nominal rate = the most
         common sample delta, frames on that constant grid over the track duration */
      var vfr = distinct > 1 && bestN < frames * 0.98;
      /* SYNTECH-FIX (2026-12-23, EXP-01): a recorder that skipped up to 2 % of the pictures still counts as constant rate, and the number of
         stored pictures was taken as the length: a minute lost its last second. Never shorter than the durations add up to. */
      var nFrames = vfr ? Math.max(1, Math.round(trackSec * r.fps)) : Math.max(frames, Math.round(units / timescale * r.fps));
      /* SYNTECH-FIX (2026-12-23, EXP-09): the pictures before a late start count too, or the end of the clip is cut by as many */
      var lead = Math.round(leadSec * r.fps);
      if (presentedSec > 0) nFrames = Math.max(1, Math.min(nFrames, Math.round((presentedSec - leadSec) * r.fps)) + lead);
      /* steady: every picture lasts the same (the last one may differ, but not by whole pictures: those are held on purpose) */
      var steady = distinct === 1 || (distinct === 2 && bestN === frames - 1 && nFrames === frames);
      return { fps: r.fps, num: r.num, den: r.den, frames: nFrames, lead: lead, steady: steady,
        duration: presentedSec > 0 ? presentedSec : trackSec, vfr: vfr, source: 'container' };
    }
    return null;
  }

  /* ── AAC passthrough: the source's own AAC packets, copied (no re-encode) ──
     trak[soun] → stsd mp4a/esds (AudioSpecificConfig), stts / stsc / stsz / stco|co64, edts/elst.
     → { items:[{data, ts, dur}] (µs), meta:{decoderConfig}, sampleRate, channels } or null (→ re-encode). */
  function readDescLen(dv, o) { var len = 0, n = 0, b; do { b = dv.getUint8(o + n); len = (len << 7) | (b & 0x7f); n++; } while ((b & 0x80) && n < 4); return { len: len, n: n }; }
  function parseEsdsASC(dv, o, end) {
    o += 4;                                               /* fullbox version/flags */
    while (o + 2 <= end) {
      var tag = dv.getUint8(o), L = readDescLen(dv, o + 1), body = o + 1 + L.n;
      if (tag === 0x03) {                                 /* ES_Descriptor: ES_ID(2) flags(1) [+dep(2)] [+url] [+ocr(2)] */
        var fl = dv.getUint8(body + 2), p = body + 3;
        if (fl & 0x80) p += 2;
        if (fl & 0x40) p += 1 + dv.getUint8(p);
        if (fl & 0x20) p += 2;
        o = p; continue;
      }
      if (tag === 0x04) {                                 /* DecoderConfigDescriptor: OTI(1) type(1) buf(3) max(4) avg(4) */
        var oti = dv.getUint8(body);
        if (oti !== 0x40 && oti !== 0x66 && oti !== 0x67 && oti !== 0x68) return null;   /* not AAC */
        o = body + 13; continue;
      }
      if (tag === 0x05) return new Uint8Array(dv.buffer.slice(dv.byteOffset + body, dv.byteOffset + body + L.len));
      o = body + L.len;
    }
    return null;
  }
  function parseASC(asc) {
    var bit = 0, rd = function (n) { var v = 0; for (var i = 0; i < n; i++, bit++) v = (v << 1) | ((asc[bit >> 3] >> (7 - (bit & 7))) & 1); return v; };
    var aot = rd(5); if (aot === 31) aot = 32 + rd(6);
    var fi = rd(4), RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
    var sr = fi === 15 ? rd(24) : RATES[fi];
    var cc = rd(4), ext = 0;
    if (aot === 5 || aot === 29) { var xi = rd(4); ext = xi === 15 ? rd(24) : RATES[xi]; }     /* SBR/PS: output rate */
    return { aot: aot, sampleRate: sr, extRate: ext || 0, channels: cc === 7 ? 8 : cc > 7 ? 0 : cc };
  }
  async function probeAacCopy(blob, videoSec, late) {      /* late: also a track that starts after the picture (the caller moves it) */
    var moov = await findTopBox(blob, 'moov');
    if (!moov || moov.size > 256 * 1024 * 1024) return null;
    var dv = await readSlice(blob, moov.start, moov.size);
    var traks = children(dv, moov.hdr, moov.size).filter(function (b) { return b.type === 'trak'; });
    for (var k = 0; k < traks.length; k++) {
      var mdia = child(dv, traks[k], 'mdia'); if (!mdia) continue;
      var hdlr = child(dv, mdia, 'hdlr'); if (!hdlr || fourcc(dv, hdlr.body + 8) !== 'soun') continue;
      var mdhd = child(dv, mdia, 'mdhd'), minf = child(dv, mdia, 'minf'), stbl = minf && child(dv, minf, 'stbl');
      if (!mdhd || !stbl) return null;
      var ts = dv.getUint8(mdhd.body) === 1 ? dv.getUint32(mdhd.body + 20) : dv.getUint32(mdhd.body + 12);
      var stsd = child(dv, stbl, 'stsd'), stts = child(dv, stbl, 'stts'), stsc = child(dv, stbl, 'stsc'), stsz = child(dv, stbl, 'stsz');
      var stco = child(dv, stbl, 'stco'), co64 = child(dv, stbl, 'co64');
      if (!stsd || !stts || !stsc || !stsz || !(stco || co64) || !ts) return null;
      var entry = children(dv, stsd.body + 8, stsd.end)[0];
      if (!entry || entry.type !== 'mp4a') return null;
      var esds = null;                                    /* esds sits after the (v0/v1/v2) sample entry fields, maybe inside 'wave' */
      for (var p = entry.body + 28; p + 8 <= entry.end; p++) if (fourcc(dv, p + 4) === 'esds') { esds = { body: p + 8, end: p + dv.getUint32(p) }; break; }
      if (!esds || esds.end > entry.end) return null;
      var asc = parseEsdsASC(dv, esds.body, esds.end); if (!asc || asc.length < 2) return null;
      var info = parseASC(asc), entryCh = dv.getUint16(entry.body + 16);
      var channels = info.aot === 29 ? (entryCh || 2) : (info.channels || entryCh);
      /* sample entry rate from the AudioSpecificConfig (HE-AAC: the SBR output rate); the mdhd
         timescale is only the fallback when the ASC is unparseable */
      var outRate = info.extRate || info.sampleRate || ts;
      if (!channels || channels > 8) return null;
      /* edit list: none, or one plain edit (media_time ≥ 0, rate 1) — anything else → re-encode */
      var mediaStart = 0, edts = child(dv, traks[k], 'edts'), elst = edts && child(dv, edts, 'elst');
      if (elst) {
        var ev = dv.getUint8(elst.body), en = entries(dv, elst, 4, ev === 1 ? 20 : 12);
        var eo = elst.body + 8, step = ev === 1 ? 20 : 12;
        while (late && en > 1 && dv.getInt32(eo + (ev === 1 ? 8 : 4)) === -1) { en--; eo += step; }
        if (en > 1) return null;
        if (en === 1) {
          var mt = ev === 1 ? dv.getInt32(eo + 8) * 4294967296 + dv.getUint32(eo + 12) : dv.getInt32(eo + 4);
          var rate = dv.getInt32(eo + (ev === 1 ? 16 : 8));
          if (mt < 0 || rate !== 0x10000) return null;
          mediaStart = mt;
        }
      }
      /* sample table */
      var fixed = dv.getUint32(stsz.body + 4), n = fixed ? Math.min(dv.getUint32(stsz.body + 8), Math.floor(blob.size / fixed)) : entries(dv, stsz, 8, 4), sizes = new Uint32Array(n);
      for (var s = 0; s < n; s++) sizes[s] = fixed || dv.getUint32(stsz.body + 12 + s * 4);
      var dts = new Float64Array(n + 1), sIdx = 0, sttsN = entries(dv, stts, 4, 8), firstDelta = 0;
      for (var e = 0; e < sttsN && sIdx < n; e++) {
        var cnt = dv.getUint32(stts.body + 8 + e * 8), d = dv.getUint32(stts.body + 12 + e * 8);
        if (!firstDelta) firstDelta = d;
        for (var c2 = 0; c2 < cnt && sIdx < n; c2++, sIdx++) dts[sIdx + 1] = dts[sIdx] + d;
      }
      if (sIdx < n || !firstDelta) return null;
      var nChunks = co64 ? entries(dv, co64, 4, 8) : entries(dv, stco, 4, 4), chunkOff = new Float64Array(nChunks);
      for (var ci = 0; ci < nChunks; ci++) chunkOff[ci] = co64 ? u64(dv, co64.body + 8 + ci * 8) : dv.getUint32(stco.body + 8 + ci * 4);
      var scN = entries(dv, stsc, 4, 12), sampleChunk = new Uint32Array(n), sampleOff = new Float64Array(n);
      sIdx = 0;
      for (var r = 0; r < scN; r++) {
        var first = dv.getUint32(stsc.body + 8 + r * 12) - 1, per = dv.getUint32(stsc.body + 12 + r * 12);
        var last = r + 1 < scN ? Math.min(nChunks, dv.getUint32(stsc.body + 8 + (r + 1) * 12) - 1) : nChunks;
        if (first < 0 || !per) return null;               /* damaged: it would go round for billions of empty chunks */
        for (var ch = first; ch < last && sIdx < n; ch++) {
          var off = chunkOff[ch];
          for (var j = 0; j < per && sIdx < n; j++, sIdx++) { sampleChunk[sIdx] = ch; sampleOff[sIdx] = off; off += sizes[sIdx]; }
        }
      }
      if (sIdx < n) return null;
      /* priming: drop the whole packets the edit list skips (the decoder's own delay then lines up
         source sample 0 with t = 0); trim at the end of the video */
      var drop = Math.min(n, Math.round(mediaStart / firstDelta)), t0 = dts[drop], endUnits = videoSec * ts;
      var keep = []; for (var q = drop; q < n && dts[q] - t0 < endUnits - 1e-6; q++) keep.push(q);
      if (!keep.length) return null;
      /* read chunk by chunk (one slice per chunk run) */
      var items = [], gi = 0;
      while (gi < keep.length) {
        var g0 = gi, cId = sampleChunk[keep[gi]];
        while (gi + 1 < keep.length && sampleChunk[keep[gi + 1]] === cId && keep[gi + 1] === keep[gi] + 1) gi++;
        var a = keep[g0], b = keep[gi], start = sampleOff[a], bytes = sampleOff[b] + sizes[b] - start;
        var buf = new Uint8Array(await blob.slice(start, start + bytes).arrayBuffer());
        for (var x = a; x <= b; x++) {
          var o0 = sampleOff[x] - start;
          items.push({ data: buf.subarray(o0, o0 + sizes[x]), ts: Math.round((dts[x] - t0) * 1e6 / ts), dur: Math.round((dts[x + 1] - dts[x]) * 1e6 / ts) });
        }
        gi++;
      }
      return { items: items, sampleRate: outRate, channels: channels, primingDropped: drop, label: 'aac (copy)', asc: info,
        meta: { decoderConfig: { codec: 'mp4a.40.' + info.aot, sampleRate: outRate, numberOfChannels: channels, description: asc } } };
    }
    return null;
  }

  /* What the file says about its sound (MP4/MOV, MKV/WebM): {codec ('ac-3', 'mp4a', 'DTS' …), start (seconds: the first track begins that
     long after the file does), tracks (how many a listener could want)} | null = no sound track, or another kind of file. */
  var MKV_SOUND = { A_AC3: 'AC-3', A_EAC3: 'E-AC-3', A_DTS: 'DTS', A_TRUEHD: 'TrueHD' };
  async function probeSoundTrack(blob) {
    var mk = await probeMatroska(blob);
    if (mk) return mk.audio.length ? { codec: MKV_SOUND[mk.audio[0].codec] || mk.audio[0].codec.replace(/^A_/, ''), start: mk.audio[0].start, tracks: mk.audio.length } : null;
    var moov = await findTopBox(blob, 'moov'), out = null, group = 0;
    if (!moov || moov.size > 256 * 1024 * 1024) return null;
    var dv = await readSlice(blob, moov.start, moov.size);
    var traks = children(dv, moov.hdr, moov.size).filter(function (b) { return b.type === 'trak'; });
    for (var k = 0; k < traks.length; k++) {
      var mdia = child(dv, traks[k], 'mdia'); if (!mdia) continue;
      var hdlr = child(dv, mdia, 'hdlr'); if (!hdlr || fourcc(dv, hdlr.body + 8) !== 'soun') continue;
      /* tkhd: switched on? alternate_group ≠ 0: another version of the same sound (iPhone spatial audio, languages of one film) */
      var tk = child(dv, traks[k], 'tkhd'), on = !tk || dv.getUint8(tk.body + 3) & 1, alt = tk ? dv.getUint16(tk.body + (dv.getUint8(tk.body) === 1 ? 46 : 34)) : 0;
      if (out) { if (on && !(alt && alt === group)) out.tracks++; continue; }
      var minf = child(dv, mdia, 'minf'), stbl = minf && child(dv, minf, 'stbl'), stsd = stbl && child(dv, stbl, 'stsd');
      var entry = stsd && children(dv, stsd.body + 8, stsd.end)[0];
      var edts = child(dv, traks[k], 'edts'), elst = edts && child(dv, edts, 'elst'), mvhd = child(dv, { body: moov.hdr, end: moov.size }, 'mvhd'), wait = 0;
      if (elst && mvhd) {
        var v1 = dv.getUint8(elst.body) === 1, n = entries(dv, elst, 4, v1 ? 20 : 12);
        for (var i = 0, o = elst.body + 8; i < n && dv.getInt32(o + (v1 ? 8 : 4)) === -1; i++, o += v1 ? 20 : 12) wait += v1 ? u64(dv, o) : dv.getUint32(o);
        wait /= dv.getUint32(mvhd.body + (dv.getUint8(mvhd.body) === 1 ? 20 : 12)) || Infinity;
      }
      group = alt; out = { codec: entry ? entry.type.trim() : 'unknown', start: wait, tracks: 1 };
    }
    return out;
  }
  /* SYNTECH-FIX (2026-12-23, EXP-08): of 5.1 only the first two channels were kept, so the voices (centre) disappeared; of a 4-channel camera,
     microphones 3 and 4. planes (Float32Array per channel) → [left, right]: centre and surrounds at -3 dB, no LFE; 4 channels = 1+3 | 2+4, also -3 dB.
     Turned down only where the sum would clip: gain.v, kept by the caller for a take that arrives in pieces. */
  function mixdown(planes, gain) {
    var ch = planes.length, h = Math.SQRT1_2;
    if (ch <= 2) return planes;
    var to = ch === 3 ? ['L', 'R', 'C'] : ch === 5 ? ['L', 'R', 'C', 'l', 'r'] : ch === 6 ? ['L', 'R', 'C', '', 'l', 'r'] : ch === 7 ? ['L', 'R', 'C', '', 'C', 'l', 'r'] : ch === 8 ? ['L', 'R', 'C', '', 'l', 'r', 'l', 'r'] : null;
    var n = planes[0].length, L = new Float32Array(n), Rr = new Float32Array(n), peak = 0;
    for (var c = 0; c < ch; c++) {
      var p = planes[c], k = to ? to[c] : c % 2 ? 'r' : 'l';
      var a = k === 'L' ? 1 : k === 'l' || k === 'C' ? h : 0, b = k === 'R' ? 1 : k === 'r' || k === 'C' ? h : 0;
      if (a) for (var i = 0; i < n; i++) L[i] += a * p[i];
      if (b) for (var j = 0; j < n; j++) Rr[j] += b * p[j];
    }
    for (var q = 0; q < n; q++) peak = Math.max(peak, Math.abs(L[q]), Math.abs(Rr[q]));
    if (peak * gain.v > 1) gain.v = 1 / peak;
    if (gain.v < 1) for (var x = 0; x < n; x++) { L[x] *= gain.v; Rr[x] *= gain.v; }
    return [L, Rr];
  }
  /* the planes of an AudioData (a live take), mixed down to at most two */
  function takePlanes(ad, ch, gain) {
    var planes = [];
    for (var c = 0; c < Math.max(ch, ad.numberOfChannels > 2 ? ad.numberOfChannels : 0); c++) {
      var p = new Float32Array(ad.numberOfFrames);
      try { ad.copyTo(p, { planeIndex: Math.min(c, ad.numberOfChannels - 1), format: 'f32-planar' }); } catch (e) { /* silence */ }
      planes.push(p);
    }
    return ch === 2 ? mixdown(planes, gain) : planes.slice(0, ch);
  }

  function hasRVFC(video) { return typeof video.requestVideoFrameCallback === 'function'; }

  /* Seek and wait until the frame at t is decoded and presented (rVFC), short fallback otherwise. */
  /* the picture the element holds now (hidden tabs send no frame callbacks) */
  function shown(video) {
    try { var f = new window.VideoFrame(video), t = f.timestamp / 1e6; f.close(); return { mediaTime: t }; } catch (e) { return null; }
  }
  function seekFrame(video, t, aborted) {
    return new Promise(function (resolve) {
      var done = false, seeked = false, meta = null, framed = !hasRVFC(video), handle = 0, fb = 0, poll = 0, before = document.hidden ? shown(video) : null;
      function finish() {
        if (done) return; done = true;
        clearTimeout(guard); clearTimeout(fb); clearInterval(poll);
        video.removeEventListener('seeked', onSeeked); video.removeEventListener('error', finish);
        if (handle && !framed && video.cancelVideoFrameCallback) { try { video.cancelVideoFrameCallback(handle); } catch (e) { /* */ } }
        if (!meta && document.hidden) meta = shown(video);
        resolve({ meta: meta, viaFrame: !!meta, stalled: !seeked, failed: !!video.error });
      }
      /* SYNTECH-FIX (2026-12-23, EXP-07): in a hidden tab no frame callback comes and each picture waited a second or more. Go on when the
         element holds another picture than before the seek (up to 150 ms: a source may hold the same one longer). */
      async function hiddenFrame() {
        for (var w = performance.now(), m = null; !done && performance.now() - w < 150; await pause(3)) {
          m = shown(video);
          if (m && m.mediaTime <= t + 0.001 && !(before && before.mediaTime === m.mediaTime)) break;
        }
        finish();
      }
      function onSeeked() { seeked = true; if (framed) finish(); else if (document.hidden) hiddenFrame(); else fb = setTimeout(finish, 250); }
      /* SYNTECH-FIX (2026-12-23, EXP-21): a clip damaged half-way was waited for two minutes */
      video.addEventListener('error', finish);
      if (video.error) { setTimeout(finish, 0); return; }
      if (!framed) handle = video.requestVideoFrameCallback(function (now, m) { meta = m; framed = true; if (seeked) finish(); });
      video.addEventListener('seeked', onSeeked);
      /* never draw before the seek is really over (a slow software 4K/8K decode can take
         seconds): after 5 s only a missing frame callback is given up on; a seek still in
         flight is waited for up to 120 s, then reported as stalled (render stops, no file) */
      var guard = setTimeout(function () { if (seeked || !video.seeking) finish(); else guard = setTimeout(finish, 115000); }, 5000);
      if (typeof aborted === 'function') poll = setInterval(function () { if (aborted()) finish(); }, 100);   /* STOP is instant */
      video.currentTime = t;
    });
  }

  async function ensureDuration(video, aborted) {
    if (isFinite(video.duration) && video.duration > 0) return video.duration;
    await new Promise(function (res) {     /* MediaRecorder WebM: no duration until the end is touched */
      var on = function () { if (isFinite(video.duration)) { video.removeEventListener('durationchange', on); res(); } };
      video.addEventListener('durationchange', on);
      try { video.currentTime = 1e9; } catch (e) { res(); }
      /* SYNTECH-FIX (2026-12-23, EXP-11): given up after 4 s, too early for a big file on a slow disk: as long as it is still being read, up to 90 s */
      (async function () { for (var w = performance.now(), e = 0; e < 90000 && (e < 4000 || video.seeking) && !video.error && !(aborted && aborted()); e = performance.now() - w) await pause(200); res(); })();
    });
    return isFinite(video.duration) ? video.duration : 0;
  }

  /* Fallback: seek in 1 ms steps across a few frames, read the presented mediaTime, snap. */
  async function estimateFps(video) {
    var dur = await ensureDuration(video);
    if (!hasRVFC(video) || !dur) return { fps: 30, num: 30, den: 1, source: 'default' };
    var base = Math.min(0.5, dur * 0.25), seen = [], step = 0.001;
    for (var k = 0; k < 160 && seen.length < 6; k++) {
      var r = await seekFrame(video, Math.min(dur - 0.001, base + k * step));
      if (r.meta && typeof r.meta.mediaTime === 'number') {
        var m = Math.round(r.meta.mediaTime * 1e5) / 1e5;
        if (seen.indexOf(m) < 0) seen.push(m);
      }
      if (k === 20 && seen.length < 2) step = 0.004;   /* slow rates: bigger steps */
    }
    seen.sort(function (a, b) { return a - b; });
    var deltas = [];
    for (var i = 1; i < seen.length; i++) if (seen[i] - seen[i - 1] > 0.0015) deltas.push(seen[i] - seen[i - 1]);
    if (!deltas.length) return { fps: 30, num: 30, den: 1, source: 'default' };
    deltas.sort(function (a, b) { return a - b; });
    /* Containers like WebM store times in whole MILLISECONDS: a 30 fps clip reads 33 / 34 / 33 ms, so one delta
       says 30.303 fps (→ a wrong rate and an extra frame). Average over the whole span seen (± 1 ms over several
       frames) and snap to the nearest standard rate within 1.5 %; an unusual rate keeps the averaged value. */
    var med = deltas[Math.floor(deltas.length / 2)], span = seen[seen.length - 1] - seen[0];
    var nFr = Math.max(1, Math.round(span / med)), avg = span / nFr;
    /* at millisecond resolution 30 and 29.97 (24 / 23.976 …) read the same over a few frames: within the ~1 %
       that rounding can cost, the whole rate wins (WebM is mostly screen / MediaRecorder material at whole rates) */
    var fe = 1 / avg, s = null;
    for (var j = 0; j < STD_RATES.length; j++) {
      var rr = STD_RATES[j];
      if (rr[1] === 1 && Math.abs(fe - rr[0]) / rr[0] < 0.01) { s = { fps: rr[0], num: rr[0], den: 1 }; break; }
    }
    if (!s) s = snapRate(fe, 0, 0, 0.015);
    return { fps: s.fps, num: s.num, den: s.den, source: 'estimate' };
  }

  async function probeFps(file, video) {
    var r = null;
    if (file && typeof file.slice === 'function') { try { r = await probeContainer(file); } catch (e) { r = null; } }
    if (r) return r;
    var mk = file && typeof file.slice === 'function' ? await probeMatroska(file) : null;
    if (mk && mk.video) { r = snapRate(mk.video.fps, 0, 0); return { fps: r.fps, num: r.num, den: r.den, source: 'container' }; }
    if (!video) return { fps: 30, num: 30, den: 1, source: 'default' };
    return estimateFps(video);
  }

  /* ───────────────────────── codec + level for the NATIVE size ───────────────────────── */
  /* H.264: [level_idc, MaxMBPS, MaxFS (MBs), MaxBR kbit/s for High profile (1.25 × table)] */
  var AVC = [[0x1f, 108000, 3600, 17500], [0x20, 216000, 5120, 25000], [0x28, 245760, 8192, 25000],
    [0x29, 245760, 8192, 62500], [0x2a, 522240, 8704, 62500], [0x32, 589824, 22080, 168750],
    [0x33, 983040, 36864, 300000], [0x34, 2073600, 36864, 300000], [0x3c, 4177920, 139264, 300000],
    [0x3d, 8355840, 139264, 600000], [0x3e, 16711680, 139264, 800000]];
  /* HEVC / AV1 / VP9 share the luma-picture-size / luma-sample-rate ladder:
     [name, MaxLumaPs, MaxLumaSr, hevcLevelIdc, av1SeqLevelIdx, vp9Level] */
  var LADDER = [['4.1', 2228224, 133693440, 123, 9, 41], ['5.0', 8912896, 267386880, 150, 12, 50],
    ['5.1', 8912896, 534773760, 153, 13, 51], ['5.2', 8912896, 1069547520, 156, 14, 52],
    ['6.0', 35651584, 1069547520, 180, 16, 60], ['6.1', 35651584, 2139095040, 183, 17, 61],
    ['6.2', 35651584, 4278190080, 186, 18, 62]];
  function hex2(n) { return (n < 16 ? '0' : '') + n.toString(16); }
  function codecList(w, h, fps, bitrate) {
    var list = [], fs = Math.ceil(w / 16) * Math.ceil(h / 16), mbps = fs * fps, kb = bitrate / 1000;
    /* H.264: every level that covers frame size + MB rate, lowest first (higher bitrate levels kept) */
    for (var i = 0; i < AVC.length; i++) {
      var L = AVC[i];
      if (fs <= L[2] && mbps <= L[1] && Math.sqrt(8 * L[2]) * 16 >= Math.max(w, h))
        list.push({ codec: 'avc1.6400' + hex2(L[0]), mux: 'avc', label: 'H.264 High', bitrateOk: kb <= L[3], extra: { avc: { format: 'avc' } } });
    }
    list.sort(function (a, b) { return (b.bitrateOk - a.bitrateOk); });
    var ps = w * h, sr = ps * fps, maxDim = function (P) { return Math.sqrt(8 * P); };
    var lad = LADDER.filter(function (l) { return ps <= l[1] && sr <= l[2] && Math.max(w, h) <= maxDim(l[1]); });
    lad.forEach(function (l) {
      list.push({ codec: 'hvc1.1.6.L' + l[3] + '.B0', mux: 'hevc', label: 'HEVC Main', extra: { hevc: { format: 'hevc' } } });
      list.push({ codec: 'hvc1.1.6.H' + l[3] + '.B0', mux: 'hevc', label: 'HEVC Main (high tier)', extra: { hevc: { format: 'hevc' } } });
    });
    lad.forEach(function (l) {
      list.push({ codec: 'av01.0.' + (l[4] < 10 ? '0' : '') + l[4] + 'M.08', mux: 'av1', label: 'AV1', extra: {} });
      list.push({ codec: 'av01.0.' + (l[4] < 10 ? '0' : '') + l[4] + 'H.08', mux: 'av1', label: 'AV1 (high tier)', extra: {} });
    });
    lad.forEach(function (l) { list.push({ codec: 'vp09.00.' + l[5] + '.08', mux: 'vp9', label: 'VP9', extra: {} }); });
    return list;
  }
  /* ── QUALITY 0–100 for the browser's encoder (docs/workflow/13-EXPORT-PANEL.md §2.1; the app's own: openSink) ──
     normQuality: a number 0…100 (rounded, clamped), or the old names 'master' = 100 / 'high' = 60 (the Lab, until it
     is updated); anything else → 100.
     q < 100: bits per pixel per frame grow smoothly and exponentially, bpp(q) = 0.02 · 50^(q/100)
              (0 → 0.02 ≈ 1.2 Mbps at 1080p30, 50 → 0.14, 60 → 0.21, 80 → 0.46, 99 → 0.96);
     q = 100: the HIGHEST bitrate this machine's encoder accepts for W×H @ fps (maxBitrateEncoder): from the top of
              the H.264 table (level 6.2, 800 Mbit/s) downwards, each bitrate tagged with the LOWEST level that allows
              it (best compatibility); the resolution is never reduced. */
  function normQuality(q) {
    if (q === 'master' || q === undefined || q === null || q === '') return 100;
    if (q === 'high') return 60;
    var n = Number(q);
    return isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 100;
  }
  function bppFor(q) { return 0.02 * Math.pow(50, normQuality(q) / 100); }
  function bitrateFor(w, h, fps, quality) {
    return Math.round(Math.min(240e6, Math.max(5e5, w * h * fps * bppFor(quality))));
  }
  /* q = 100: highest accepted H.264 High bitrate. Geometric steps (×0.9) down from 800 Mbit/s to the first accepted
     value, then a binary refinement between it and the last refused one (±1 %). Each bitrate is tried with the lowest
     level whose MaxBR (High profile) allows it. null = no H.264 at this size (the caller falls back to the 1 bpp list). */
  var maxCache = {};                              /* 'W×H@fps' → result (the search runs once per size and rate) */
  async function maxBitrateEncoder(w, h, fps) {
    var key = w + 'x' + h + '@' + fps;
    if (maxCache[key] !== undefined) return maxCache[key] ? Object.assign({}, maxCache[key], { config: Object.assign({}, maxCache[key].config) }) : null;
    var res = await maxBitrateSearch(w, h, fps);
    maxCache[key] = res;
    return res ? Object.assign({}, res, { config: Object.assign({}, res.config) }) : null;
  }
  async function maxBitrateSearch(w, h, fps) {
    var fs = Math.ceil(w / 16) * Math.ceil(h / 16), mbps = fs * fps;
    var levels = AVC.filter(function (L) { return fs <= L[2] && mbps <= L[1] && Math.sqrt(8 * L[2]) * 16 >= Math.max(w, h); });
    if (!levels.length) return null;
    var top = levels[levels.length - 1][3] * 1000, floor = Math.max(5e5, w * h * fps * 0.02);
    var tried = 0;
    async function test(br) {
      br = Math.round(br);
      var L = null;
      for (var i = 0; i < levels.length; i++) if (levels[i][3] * 1000 >= br) { L = levels[i]; break; }
      if (!L) return null;
      var codec = 'avc1.6400' + hex2(L[0]);
      var variants = [
        { codec: codec, width: w, height: h, bitrate: br, framerate: fps, latencyMode: 'quality', bitrateMode: 'variable', avc: { format: 'avc' } },
        { codec: codec, width: w, height: h, bitrate: br, framerate: fps, avc: { format: 'avc' } }
      ];
      for (var v = 0; v < variants.length; v++) {
        tried++;
        try {
          var r = await window.VideoEncoder.isConfigSupported(variants[v]);
          if (r && r.supported) return { cand: { codec: codec, mux: 'avc', label: 'H.264 High', extra: { avc: { format: 'avc' } } }, config: r.config || variants[v], width: w, height: h, bitrate: br };
        } catch (e) { /* next */ }
      }
      return null;
    }
    var hi = top, ok = null, refused = 0;
    while (hi >= floor) {
      ok = await test(hi);
      if (ok) break;
      refused = hi; hi = hi * 0.9;
    }
    if (!ok) return null;
    if (refused) {
      var lo = ok.bitrate, up = refused;
      for (var k = 0; k < 8 && up - lo > lo * 0.01; k++) {
        var mid = (lo + up) / 2, r2 = await test(mid);
        if (r2) { ok = r2; lo = r2.bitrate; } else up = mid;
      }
    }
    ok.maxSearch = { tried: tried, top: top };
    return ok;
  }
  /* The first encoder of this machine that accepts the native W×H @ fps. null = none (never downscale).
     quality: 0…100 or 'master' / 'high' (normQuality). */
  async function encoderFor(w, h, fps, quality) {
    if (!isSupported()) return null;
    var q = normQuality(quality);
    if (q >= 100) { var mx = await maxBitrateEncoder(w, h, fps); if (mx) { mx.quality = q; return mx; } }
    var bitrate = bitrateFor(w, h, fps, q >= 100 ? 99 : q), list = codecList(w, h, fps, bitrate);
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      var variants = [
        Object.assign({ codec: c.codec, width: w, height: h, bitrate: bitrate, framerate: fps, latencyMode: 'quality', bitrateMode: 'variable' }, c.extra),
        Object.assign({ codec: c.codec, width: w, height: h, bitrate: bitrate, framerate: fps }, c.extra)
      ];
      for (var v = 0; v < variants.length; v++) {
        try {
          var r = await window.VideoEncoder.isConfigSupported(variants[v]);
          if (r && r.supported) return { cand: c, config: r.config || variants[v], width: w, height: h, bitrate: bitrate, quality: q };
        } catch (e) { /* next */ }
      }
    }
    return null;
  }
  function even(n) { n = Math.max(2, Math.round(n)); return n - (n % 2); }
  /* warmup(w, h, fps, quality) → Promise<bool>: runs the encoder search (the q = 100 maximum-bitrate search is cached per
     W×H@fps) BEFORE a realtime take, so the take's first frames never wait for it. Never throws; (w, h) is the SOURCE size,
     the 1920 minimum is applied. attach() warms 1920×1080 at 30 and 60 fps 2.5 s after the page loads (idle). */
  function warmup(w, h, fps, quality) {
    var t = targetSize(w, h);
    return encoderFor(t.w, t.h, fps || 30, quality === undefined ? storedQuality() : quality).then(function () { return true; }, function () { return false; });
  }
  /* MINIMUM LONG SIDE (13-EXPORT-PANEL.md §9): the output size for a w×h region. Long side < minLong (default 1920) →
     scaled up to exactly minLong keeping the aspect (the other side rounded, then both made even, rounding DOWN — never
     padded); long side ≥ minLong → native (even). minLong 0 / false → native. */
  var MIN_LONG = 1920;
  function targetSize(w, h, minLong) {
    w = Math.max(1, Number(w) || 1); h = Math.max(1, Number(h) || 1);
    var m = minLong === undefined || minLong === null ? MIN_LONG : Number(minLong), lg = Math.max(w, h);
    if (m > 0 && lg < m) {
      if (w >= h) { h = h * m / w; w = m; } else { w = w * m / h; h = m; }
    }
    return { w: even(w), h: even(h) };
  }
  function noEncoderError(w, h, fps) {
    return new Error('this machine has no video encoder for ' + w + '×' + h + ' at ' + (Math.round(fps * 1000) / 1000) +
      ' fps (tried H.264 High up to level 6.2, HEVC, AV1, VP9) — nothing was saved; the size is never reduced');
  }

  /* ───────────────────────── output target ───────────────────────── */
  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = filename; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(function () { a.remove(); URL.revokeObjectURL(url); }, 60000);
  }
  /* Ask where to save (must run first, inside the click). → {handle} | {cancelled} | {handle:null} */
  async function askSaveLocation(opts, filename, warnings) {
    if (opts.fileHandle) return { handle: opts.fileHandle, picked: false };
    if (opts.useFilePicker === false || typeof window.showSaveFilePicker !== 'function') return { handle: null };
    try {
      var h = await window.showSaveFilePicker({ suggestedName: filename, types: [{ description: 'MP4 video', accept: { 'video/mp4': ['.mp4'] } }] });
      return { handle: h, picked: true };
    } catch (e) {
      if (e && e.name === 'AbortError') return { cancelled: true };
      warnings.push('save dialog unavailable (' + (e && e.name) + '): download instead');
      return { handle: null };
    }
  }
  /* mp4-muxer target: streamed to the picked file (moov at the end, chunked writes), or blobTarget. mp4-muxer does not wait for
     its writes: the first one that fails is kept in .failed, and the export stops at the next picture. */
  async function makeTarget(Mux, handle, onFail) {
    if (!handle) return blobTarget(Mux);
    var writable = await handle.createWritable(), write = writable.write, t = { writable: writable, failed: null, last: null, again: [] };
    writable.write = function (d) {
      var p = write.call(writable, d);
      t.last = p.catch(function (e) { t.failed = t.failed || diskError(e); if (onFail) { t.again.push(d); onFail(t.failed); } });
      return p;
    };
    /* the pieces that were refused, once more; throws when the file still does not take them */
    t.repair = async function () {
      await t.last;
      for (var list = t.again.splice(0); list.length;) await write.call(writable, list.shift());
      t.failed = null;
    };
    t.target = new Mux.FileSystemWritableFileStreamTarget(writable, { chunkSize: PIECE });
    return t;
  }
  function diskError(e) { return e && e.name === 'QuotaExceededError' ? new Error('the disk is full — nothing was saved') : e; }
  async function saveTarget(t, handle, filename) {
    if (t.writable) {
      try { await t.writable.close(); } catch (e) { throw t.failed || diskError(e); }
      t.writable = null;
      try { return (await handle.getFile()).size; } catch (e) { return 0; }
    }
    var blob = await t.blob();
    downloadBlob(blob, filename);
    return blob.size;
  }
  /* No file picked: the MP4 is kept in 16 MB pieces as Blobs (the browser moves them to disk when they are many), never as one
     block of memory: a long export at QUALITY 100 is several GB. blob() moves the index (moov) to the front, so the file also
     starts at once when it is played from the web; if its offsets have no room for that it stays at the end, just as valid. */
  var PIECE = 16 * 1024 * 1024;
  function blobTarget(Mux) {
    var head = null, rest = [], end = 0;
    return {
      writable: null,
      target: new Mux.StreamTarget({ chunked: true, chunkSize: PIECE, onData: function (data, pos) {
        if (head && pos + data.length <= head.length) { head.set(data, pos); return; }      /* the size of 'mdat', written last */
        if (pos !== end) throw new Error('the MP4 pieces are out of order');
        if (head) rest.push(new Blob([data])); else head = data.slice();
        end += data.length;
      } }),
      blob: async function () {
        var type = { type: 'video/mp4' }, all = new Blob([head].concat(rest), type), dv = new DataView(head.buffer);
        var at = dv.getUint32(0), size = dv.getUint32(at) === 1 ? u64(dv, at + 8) : dv.getUint32(at);         /* ftyp, then mdat */
        var moov = await all.slice(at + size).arrayBuffer();
        if (!shiftChunks(new DataView(moov), 0, moov.byteLength, moov.byteLength)) return all;
        return new Blob([all.slice(0, at), moov, all.slice(at, at + size)], type);
      }
    };
  }
  /* adds `by` to every chunk offset (stco / co64) of a moov box; false = one of them does not fit in 32 bits */
  function shiftChunks(dv, from, to, by) {
    for (var p = from; p + 8 <= to;) {
      var n = dv.getUint32(p), t = fourcc(dv, p + 4);
      if (n < 8 || p + n > to) return false;
      if (/^(moov|trak|mdia|minf|stbl)$/.test(t)) { if (!shiftChunks(dv, p + 8, p + n, by)) return false; }
      else if (t === 'stco' || t === 'co64') {
        for (var i = 0, k = dv.getUint32(p + 12), w = t === 'co64' ? 8 : 4; i < k; i++) {
          var q = p + 16 + i * w, v = (w === 8 ? u64(dv, q) : dv.getUint32(q)) + by;
          if (w === 8) { dv.setUint32(q, Math.floor(v / 4294967296)); dv.setUint32(q + 4, v % 4294967296); }
          else { if (v > 0xffffffff) return false; dv.setUint32(q, v); }
        }
      }
      p += n;
    }
    return true;
  }

  /* ───────────────────────── audio (offline, from the file) ───────────────────────── */
  /* Decoded file audio (48 kHz AudioBuffer | null), cached per file so render() and offlineAnalyser()
     decode once. Key: the Blob itself, else a fingerprint (size + type + first/last 64 KB) — fetch()
     of the same object URL returns a new Blob each time. */
  var decodeCache = {}, decodeCacheFp = {}, LIMITS = { decode: 2000 * 1024 * 1024 };
  async function fingerprint(blob) {
    var h = 2166136261, a = new Uint8Array(await blob.slice(0, 65536).arrayBuffer()), b = new Uint8Array(await blob.slice(Math.max(0, blob.size - 65536)).arrayBuffer());
    [a, b].forEach(function (u) { for (var i = 0; i < u.length; i++) { h ^= u[i]; h = Math.imul(h, 16777619) >>> 0; } });
    return blob.size + '|' + (blob.type || '') + '|' + h.toString(16);
  }
  /* SYNTECH-FIX (2026-12-23, EXP-10): files over 2 GB were not decoded at all (the whole file would have to be in memory), so the effects did not
     react to the sound, silently. Of an AAC track only its packets are needed: with ADTS headers they are a small file of their own. */
  var AAC_ONLY_S = 3600;
  function hourOnly(blob, ab) { return !!ab && !!blob && blob.size > LIMITS.decode && ab.duration > AAC_ONLY_S - 1; }
  async function aacOnly(blob) {
    var c = await probeAacCopy(blob, AAC_ONLY_S, true), a = c && c.asc;               /* an hour: decoded, it is more than a GB in memory */
    if (!a) return null;
    var fi = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350].indexOf(a.sampleRate), cc = a.channels === 8 ? 7 : a.channels;
    if (fi < 0 || !cc) return null;
    var parts = [], prof = (a.aot === 5 || a.aot === 29 ? 2 : a.aot) - 1;
    if (prof < 0 || prof > 3) return null;
    c.items.forEach(function (it) {
      var n = it.data.length + 7;
      parts.push(new Uint8Array([0xff, 0xf1, prof << 6 | fi << 2 | cc >> 2, (cc & 3) << 6 | n >> 11, n >> 3 & 255, (n & 7) << 5 | 0x1f, 0xfc]), it.data);
    });
    return new Blob(parts, { type: 'audio/aac' });
  }
  function decodeFileAudio(blob, rate) {
    rate = Math.round(rate || 48000);
    if (!blob || typeof blob.arrayBuffer !== 'function') return Promise.resolve(null);
    var wm = decodeCache[rate] || (decodeCache[rate] = new WeakMap());
    if (wm.has(blob)) return wm.get(blob);
    var p = (async function () {
      var fp = null;
      try { fp = (await fingerprint(blob)) + '@' + rate; if (decodeCacheFp[fp]) return decodeCacheFp[fp]; } catch (e) { fp = null; }
      var Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (!Ctx) return null;
      var job = (async function () {
        try {
          var from = blob.size > LIMITS.decode ? await aacOnly(blob) : blob;
          if (!from) return null;
          var ab = await new Ctx(2, rate, rate).decodeAudioData(await from.arrayBuffer());
          /* SYNTECH-FIX (2026-12-23, EXP-09): sound that starts after the picture was moved to its start: that much silence comes first */
          var snd = await probeSoundTrack(blob).catch(function () { return null; }), pad = snd ? Math.round(snd.start * ab.sampleRate) : 0;
          if (!(pad > 0 && pad < ab.sampleRate * 3600)) return ab;
          var out = new AudioBuffer({ length: ab.length + pad, numberOfChannels: ab.numberOfChannels, sampleRate: ab.sampleRate });
          for (var c = 0; c < ab.numberOfChannels; c++) out.copyToChannel(ab.getChannelData(c), c, pad);
          return out;
        } catch (e) { return null; }          /* no audio track (or undecodable): silence, no error */
      })();
      if (fp) {                                       /* keep one file (per rate): the operator works on one clip */
        var pre = fp.slice(fp.indexOf('@'));
        Object.keys(decodeCacheFp).forEach(function (k) { if (k.slice(k.indexOf('@')) === pre) delete decodeCacheFp[k]; });
        decodeCacheFp[fp] = job;
      }
      return job;
    })();
    wm.set(blob, p);
    return p;
  }
  async function decodeAudio(blob, seconds, warnings, loop) {
    var ab = await decodeFileAudio(blob);
    if (!ab && blob && blob.size > LIMITS.decode) { warnings.push('source over 2 GB and not AAC-in-MP4: audio not included (memory)'); return null; }
    if (!ab || !ab.length) return null;
    if (hourOnly(blob, ab) && seconds > ab.duration + 1 && !loop) warnings.push('source over 2 GB: only the first hour of its sound is in the file (memory)');
    var all = []; for (var a = 0; a < ab.numberOfChannels; a++) all.push(ab.getChannelData(a));
    all = mixdown(all, { v: 1 });
    var ch = all.length, want = Math.round(seconds * ab.sampleRate);
    var n = loop ? want : Math.min(ab.length, want);
    var planes = [];
    for (var c = 0; c < ch; c++) {
      var src = all[c];
      if (loop && ab.length < want) {            /* a looping soundtrack (the Lab's TRACK) shorter than the video: tiled */
        var tiled = new Float32Array(want);
        for (var o = 0; o < want; o += ab.length) tiled.set(src.subarray(0, Math.min(ab.length, want - o)), o);
        planes.push(tiled);
      } else planes.push(src.subarray(0, n));
    }
    return { sampleRate: ab.sampleRate, channels: ch, length: n, planes: planes };
  }
  async function pickAudioCodec(sr, ch) {
    if (typeof window.AudioEncoder !== 'function') return null;
    var c = [
      { codec: 'mp4a.40.2', mux: 'aac', label: 'AAC-LC 320k', bitrate: 320000 },
      { codec: 'opus', mux: 'opus', label: 'Opus 256k', bitrate: 256000 }
    ];
    for (var i = 0; i < c.length; i++) {
      var cfg = { codec: c[i].codec, sampleRate: sr, numberOfChannels: ch, bitrate: c[i].bitrate };
      try { var r = await window.AudioEncoder.isConfigSupported(cfg); if (r && r.supported) return { cand: c[i], config: cfg }; } catch (e) { /* next */ }
    }
    return null;
  }
  function planarData(planes, off, n) {
    var ch = planes.length, data = new Float32Array(n * ch);
    for (var c = 0; c < ch; c++) data.set(planes[c].subarray(off, off + n), c * n);
    return data;
  }
  async function encodeAudio(pcm, pick, aborted) {
    var chunks = [], firstMeta = null, err = null;
    var enc = new window.AudioEncoder({
      output: function (chunk, meta) { if (!firstMeta && meta && meta.decoderConfig) firstMeta = meta; chunks.push(chunk); },
      error: function (e) { err = e; }
    });
    enc.configure(pick.config);
    var BLOCK = 4800, sr = pcm.sampleRate, ch = pcm.channels;
    for (var off = 0; off < pcm.length; off += BLOCK) {
      if (err) throw err;
      if (aborted()) { try { enc.close(); } catch (e) { /* */ } return null; }
      var n = Math.min(BLOCK, pcm.length - off);
      var ad = new window.AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: n, numberOfChannels: ch, timestamp: Math.round(off * 1e6 / sr), data: planarData(pcm.planes, off, n) });
      enc.encode(ad); ad.close();
      if (enc.encodeQueueSize > 32) await pause(0);
    }
    await enc.flush(); enc.close();
    if (err) throw err;
    return { chunks: chunks, meta: firstMeta };
  }

  /* ── Premiere-safe colour: RGB → Y'CbCr BT.709 LIMITED range (16–235 / 16–240), 4:2:0, on the GPU ──
     A small WebGL2 pass writes the I420 planes packed 4 bytes per RGBA texel into one target
     (Y rows, then U, then V: exactly the I420 byte layout), one readPixels, and a VideoFrame
     'I420' tagged bt709/bt709/bt709 fullRange:false. Without WebGL2 (or if it fails) the caller
     falls back to VideoFrame(canvas) (Chrome: full-range, sRGB-tagged).
     Chroma (15-EXPORT-LOSSLESS.md §2.2): graphics cards spread each 4:2:0 sample of a video linearly over the pixels around it.
     Averaging 2×2 pixels does not give the samples back: the colours get softer at every export (46-51 dB). D() undoes the
     spreading: each of the 4 pixels, with its neighbours on the outer side, gives the sample. Where the four answers agree their
     mean is used (54-67 dB); where they do not (drawn graphics, hard colour edges) the average stays, so they get no colour
     fringes (only 2-pixel patterns that sit exactly on the chroma grid can fool it). Software decoders, and 2D canvases read
     back by the page, repeat the samples instead: there the average is exact and D() would be wrong. Which of the two it is,
     is seen in the picture itself (chromaVotes). */
  var BT709 = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false };
  var YUV_FS = '#version 300 es\n' +
    'precision highp float; precision highp int;\n' +
    'uniform highp sampler2D uSrc; uniform ivec2 uOff; uniform ivec2 uSize; uniform int uWp; uniform int uHp; uniform int uLin;\n' +
    'out vec4 o;\n' +
    'vec3 px(int x,int y){ x=clamp(x,0,uSize.x-1); y=clamp(y,0,uSize.y-1); return texelFetch(uSrc, ivec2(uOff.x+x, uOff.y+y), 0).rgb; }\n' +
    'const vec3 K=vec3(0.2126,0.7152,0.0722);\n' +
    'float Y(vec3 c){ return (16.0+219.0*dot(c,K))/255.0; }\n' +
    'vec2 C(int x,int y){ vec3 c=px(x,y); float l=dot(c,K); return vec2(128.0+224.0*(c.b-l)/1.8556, 128.0+224.0*(c.r-l)/1.5748); }\n' +
    'vec2 E(vec2 p,int x,int y,int sx,int sy){ return (9.0*p-3.0*(C(x+sx,y)+C(x,y+sy))+C(x+sx,y+sy))*0.25; }\n' +
    'vec2 D(int x,int y){\n' +
    '  vec2 a=C(x,y), b=C(x+1,y), c=C(x,y+1), d=C(x+1,y+1), avg=(a+b+c+d)*0.25;\n' +
    '  if(uLin==0) return avg;\n' +
    '  vec2 e=E(a,x,y,-1,-1), f=E(b,x+1,y,1,-1), g=E(c,x,y+1,-1,1), h=E(d,x+1,y+1,1,1), m=(e+f+g+h)*0.25;\n' +
    '  vec2 s=max(max(abs(e-m),abs(f-m)),max(abs(g-m),abs(h-m)));\n' +
    '  return avg+clamp(m-avg,-32.0,32.0)*clamp((4.0-max(s.x,s.y))*0.5,0.0,1.0);\n' +
    '}\n' +
    'void main(){\n' +
    '  int tx=int(gl_FragCoord.x), ty=int(gl_FragCoord.y);\n' +
    '  if(ty<uHp){ int x=tx*4; o=vec4(Y(px(x,ty)),Y(px(x+1,ty)),Y(px(x+2,ty)),Y(px(x+3,ty))); return; }\n' +
    '  int r=ty-uHp, q=uHp/4; bool isV=r>=q; if(isV) r-=q;\n' +
    '  int hw=uWp/8; int cy=r*2+(tx>=hw?1:0); int cx0=(tx-(tx>=hw?hw:0))*4;\n' +
    '  vec4 res;\n' +
    '  for(int k=0;k<4;k++){ vec2 cc=D(2*(cx0+k),2*cy); res[k]=(isV?cc.y:cc.x)/255.0; }\n' +
    '  o=res;\n' +
    '}\n';
  /* How was the chroma of this RGBA window spread? One vote per 2×2 block that has a colour detail: votes.linear when the samples
     D() finds, spread linearly again, give its pixels back; votes.repeated when its 4 pixels are equal and that does not. */
  var WIN_W = 128, WIN_H = 64;
  function chromaVotes(px, votes) {
    var cw = WIN_W / 2, ch = WIN_H / 2, n = cw * ch, p = new Float32Array(n * 4), s = new Float32Array(n), avg = new Float32Array(n);
    var inside = new Float32Array(n), off = new Float32Array(n);                 /* squared distances: from the average, from the re-spread samples */
    for (var c = 0; c < 2; c++) {
      for (var i = 0; i < n * 4; i++) {
        var r = px[i * 4], b = px[i * 4 + 2], l = 0.2126 * r + 0.7152 * px[i * 4 + 1] + 0.0722 * b;
        p[i] = c ? (r - l) * 0.5578 : (b - l) * 0.4734;                          /* Cr, Cb in 8-bit steps */
      }
      for (var pass = 0; pass < 2; pass++) for (var y = 1 + pass; y < ch - 1 - pass; y++) for (var x = 1 + pass; x < cw - 1 - pass; x++) {
        var j = y * cw + x, e = 0, m = 0;
        for (var k = 0; k < 4; k++) {
          var dx = k & 1 ? 1 : -1, dy = k > 1 ? 1 : -1, q = (2 * y + (k >> 1)) * WIN_W + 2 * x + (k & 1), v = p[q];
          if (!pass) { m += v; e += 9 * v - 3 * (p[q + dx] + p[q + dy * WIN_W]) + p[q + dx + dy * WIN_W]; continue; }
          var a = v - avg[j], o = v - (9 * s[j] + 3 * (s[j + dx] + s[j + dy * cw]) + s[j + dx + dy * cw]) / 16;
          inside[j] += a * a; off[j] += o * o;
        }
        if (!pass) { avg[j] = m / 4; s[j] = e / 16; }
      }
    }
    for (j = 0; j < n; j++) {
      if (inside[j] > 2 && inside[j] > 4 * off[j]) votes.linear++;
      else if (off[j] > 2 && off[j] > 4 * inside[j]) votes.repeated++;
    }
  }
  /* exact: undo the linear spreading of the chroma when the picture has it (openSink); false = always the average (live takes) */
  function makeYuv(W, H, exact) {
    try {
      var Wp = Math.ceil(W / 8) * 8, Hp = Math.ceil(H / 4) * 4, tw = Wp / 4, th = Hp * 3 / 2;
      var cv = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(tw, th) : document.createElement('canvas');
      cv.width = tw; cv.height = th;
      var gl = cv.getContext('webgl2', { antialias: false, depth: false, stencil: false, alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
      if (!gl) return null;
      var maxT = gl.getParameter(gl.MAX_TEXTURE_SIZE), maxR = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
      if (W > maxT || H > maxT || th > maxR) return null;
      var sh = function (t, src) { var x = gl.createShader(t); gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
      var prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){ vec2 p=vec2(float((gl_VertexID<<1)&2), float(gl_VertexID&2)); gl_Position=vec4(p*2.0-1.0,0.0,1.0); }'));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, YUV_FS));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      gl.useProgram(prog);
      var U = {}; ['uSrc', 'uOff', 'uSize', 'uWp', 'uHp', 'uLin'].forEach(function (n) { U[n] = gl.getUniformLocation(prog, n); });
      gl.uniform1i(U.uSrc, 0); gl.uniform2i(U.uSize, W, H); gl.uniform1i(U.uWp, Wp); gl.uniform1i(U.uHp, Hp);
      var tex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.viewport(0, 0, tw, th);
      var buf = new Uint8Array(Wp * Hp * 3 / 2);
      var layout = [{ offset: 0, stride: Wp }, { offset: Wp * Hp, stride: Wp / 2 }, { offset: Wp * Hp * 5 / 4, stride: Wp / 2 }];
      var fb = null, win = null, looks = 0, votes = { linear: 0, repeated: 0 };
      /* chromaVotes on 6 windows of the picture in tex: at the first frames, then now and then, until there are enough votes */
      var look = function (sx, sy) {
        if (votes.linear + votes.repeated >= 1500 || W < WIN_W * 3 || H < WIN_H * 2 || (looks++ > 8 && looks % 12)) return;
        if (!fb) { fb = gl.createFramebuffer(); win = new Uint8Array(WIN_W * WIN_H * 4); }
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
        for (var k = 0; k < 6; k++) {
          gl.readPixels(sx + 2 * Math.round((k % 3 + 0.5) * W / 6 - WIN_W / 4), sy + 2 * Math.round((Math.floor(k / 3) + 0.5) * H / 4 - WIN_H / 4), WIN_W, WIN_H, gl.RGBA, gl.UNSIGNED_BYTE, win);
          chromaVotes(win, votes);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        yuv.linear = votes.linear >= 100 && votes.linear > 2 * votes.repeated;
        gl.uniform1i(U.uLin, yuv.linear ? 1 : 0);
      };
      var yuv = {
        stride: Wp, rows: Hp,
        linear: false,                   /* the picture's chroma is spread linearly: it is being undone */
        /* the region's I420 bytes (one buffer, reused by the next call) */
        bytes: function (src, sx, sy) {
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
          if (exact) look(sx, sy);
          gl.uniform2i(U.uOff, sx, sy);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          gl.readPixels(0, 0, tw, th, gl.RGBA, gl.UNSIGNED_BYTE, buf);
          if (gl.isContextLost()) throw new Error('the graphics context was lost');
          return buf;
        },
        /* those bytes as a tagged VideoFrame */
        wrap: function (ts, dur) {
          return new window.VideoFrame(buf, { format: 'I420', codedWidth: Wp, codedHeight: Hp, timestamp: ts, duration: dur,
            visibleRect: { x: 0, y: 0, width: W, height: H }, displayWidth: W, displayHeight: H, layout: layout, colorSpace: BT709 });
        },
        destroy: function () { try { gl.getExtension('WEBGL_lose_context').loseContext(); } catch (e) { /* */ } }
      };
      return yuv;
    } catch (e) { return null; }
  }

  function makeScratch(w, h) {
    var c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
    c.width = w; c.height = h;
    var x = c.getContext('2d', { alpha: false }); x.imageSmoothingQuality = 'high';
    return { canvas: c, ctx: x };
  }
  /* The region's pixels at the encode size: the I420 bytes of the GPU colour pass (scratchRef.yuv; a buffer reused by the next
     call), else a VideoFrame of the canvas (the browser's RGB path; direct when the canvas already is the region). */
  function grab(fr, W, H, ts, dur, scratchRef) {
    var cvs = fr.canvas, sx = fr.sx || 0, sy = fr.sy || 0, sw = fr.sw || cvs.width, sh = fr.sh || cvs.height;
    if (sw - W === 1) sw = W;                     /* odd source size: crop the last column / row, never resample */
    if (sh - H === 1) sh = H;
    if (scratchRef.yuv === undefined) { scratchRef.yuv = scratchRef.noYuv ? null : makeYuv(W, H, scratchRef.exact); }
    if (sw !== W || sh !== H || (!scratchRef.yuv && (sx || sy || cvs.width !== W || cvs.height !== H))) {
      /* 1:1 copy for a crop; a resize for a small source or if the effect's canvas changed size mid-way */
      if (!scratchRef.s || scratchRef.s.canvas.width !== W || scratchRef.s.canvas.height !== H) scratchRef.s = makeScratch(W, H);
      scratchRef.s.ctx.drawImage(cvs, sx, sy, sw, sh, 0, 0, W, H);
      cvs = scratchRef.s.canvas; sx = sy = 0;
    }
    if (!scratchRef.yuv) return new window.VideoFrame(cvs, { timestamp: ts, duration: dur });
    try { return scratchRef.yuv.bytes(cvs, sx, sy); } catch (e) {
      scratchRef.yuv.destroy(); scratchRef.yuvFailed = String(e && e.message || e);
      /* SYNTECH-FIX (2026-12-23, EXP-03): only the converter lost its context: a new one, not the browser's colours for the rest of the file */
      scratchRef.renewed = (scratchRef.renewed || 0) + 1; scratchRef.yuv = scratchRef.renewed < 4 ? undefined : null;
      return grab(fr, W, H, ts, dur, scratchRef);
    }
  }
  /* the same as one VideoFrame */
  function frameOf(fr, W, H, ts, dur, scratchRef) {
    var p = grab(fr, W, H, ts, dur, scratchRef);
    return p instanceof Uint8Array ? scratchRef.yuv.wrap(ts, dur) : p;
  }

  /* The encoder's decoderConfig carries the colour tags into the MP4 'colr' box. */
  function tagColour(meta, scratchRef) {
    if (meta && meta.decoderConfig && scratchRef.yuv) meta.decoderConfig.colorSpace = Object.assign({}, BT709);
    return meta;
  }
  function colourLabel(scratchRef, warnings) {
    if (scratchRef.yuv) return 'BT.709 limited range (tv), 4:2:0';
    warnings.push('colour: browser RGB path (full range' + (scratchRef.yuvFailed ? ', GPU conversion failed: ' + scratchRef.yuvFailed : '') + ')');
    return 'browser default (full range)';
  }

  /* The audio of a source FILE for a video of videoSec seconds (render, renderSequence). AAC in MP4/MOV: the packets
     are COPIED (lossless); otherwise decoded from the file and re-encoded AAC → Opus. loop tiles a shorter file.
     → {audio: {items, meta, mux, raw} | null, audioCodec} | STOPPED (aborted() went true meanwhile). */
  var STOPPED = {};
  async function fileAudio(afile, videoSec, loop, warnings, aborted) {
    var audio = null, audioCodec = 'none';
    var copy = null;
    try { copy = await probeAacCopy(afile, videoSec); } catch (e) { copy = null; }
    if (copy && loop && copy.items.length) {
      var lastIt = copy.items[copy.items.length - 1];
      if ((lastIt.ts + lastIt.dur) / 1e6 < videoSec - 0.05) copy = null;       /* too short: decode + tile instead */
    }
    if (copy) {
      audio = { items: copy.items, meta: copy.meta, mux: { codec: 'aac', numberOfChannels: copy.channels, sampleRate: copy.sampleRate }, raw: true };
      audioCodec = copy.label;
    } else {
      var abortPoll = 0;
      var pcm = await Promise.race([decodeAudio(afile, videoSec, warnings, loop), new Promise(function (res) {
        abortPoll = setInterval(function () { if (aborted()) res(STOPPED); }, 100);
      })]);
      clearInterval(abortPoll);
      if (pcm === STOPPED) return STOPPED;
      if (pcm) {
        var audioPick = await pickAudioCodec(pcm.sampleRate, pcm.channels);
        if (!audioPick) warnings.push('no audio encoder on this machine: video without audio');
        else {
          var enc = await encodeAudio(pcm, audioPick, aborted);
          if (!enc) return STOPPED;
          audio = { items: enc.chunks.map(function (c) { return { chunk: c, ts: c.timestamp }; }), meta: enc.meta, raw: false,
            mux: { codec: audioPick.cand.mux, numberOfChannels: audioPick.config.numberOfChannels, sampleRate: audioPick.config.sampleRate } };
          audioCodec = audioPick.cand.label;
          if (audioPick.cand.mux === 'opus') warnings.push('audio Opus: may not open in Premiere/QuickTime');
        }
      }
    }
    if (!audio && !warnings.some(function (x) { return /audio/i.test(x); })) {
      var snd = null;
      try { snd = await probeSoundTrack(afile); } catch (e) { snd = null; }
      if (snd) warnings.push('the source audio (' + snd.codec + ') could not be included — the file is silent');
    } else if (audio) {
      var more = await probeSoundTrack(afile).catch(function () { return null; });
      if (more && more.tracks > 1) warnings.push('the file has ' + more.tracks + ' audio tracks: only the first one is in the export');
    }
    if (aborted()) return STOPPED;
    return { audio: audio, audioCodec: audioCodec };
  }

  /* ───────────────────────── one MP4 being written: encoder → muxer → file (render, renderSequence) ─────────────────────────
     QUALITY 80…100: the app's own encoder (syn-h264.js, 15-EXPORT-LOSSLESS.md) at a FIXED quantizer, 20 → 10: the quality is
     fixed and the size follows the picture. Below 80, or where it cannot run (a "fallback" warning): the browser's encoder at a
     bitrate (encoderFor).
     openSink({fr, W, H, num, den, quality, limitedRange, audio, Mux, handle, warnings}) also encodes fr, as frame 0: it reads it
     before anything is awaited (a WebGL canvas may be cleared after this task).
     → {codec, engine: 'syn-h264' | 'webcodecs', bitrate, put(fr, i), finish(filename, endUs) → {bytes, bitrate, qp?, colour, chroma}, close()} */
  var OWN_FROM = 80;
  function ownQp(q) { return Math.round(10 + (100 - q) / 2); }
  /* the highest average bitrate: 3.5 bits per pixel (ProRes 422 HQ), within 300 Mbit/s (H.264 level 5.1) and 600 Mbit/s (XAVC Intra
     4K60, the heaviest H.264 cameras and players are made for). Only noise-like pictures reach it */
  function ownLimit(w, h, fps) { return Math.max(300e6, Math.min(600e6, 3.5 * w * h * fps)); }
  async function openSink(o) {
    var W = o.W, H = o.H, fps = o.num / o.den, audio = o.audio, scratchRef = { noYuv: o.limitedRange === false, exact: true };
    var tsOf = function (i) { return Math.round(i * 1e6 * o.den / o.num); }, durOf = function (i) { return tsOf(i + 1) - tsOf(i); };
    var kfi = Math.max(1, Math.round(fps));                       /* a key frame every ~1 s */
    var own = null, venc = null, muxer = null, tgt = null, err = null, first = null, audioIdx = 0, written = 0, audioEnd = Infinity;
    var lost = lossWatch(), last = null, choice = null, early = [], came = false;

    function feedAudio(us) {
      if (!audio) return;
      while (audioIdx < audio.items.length && audio.items[audioIdx].ts <= us && audio.items[audioIdx].ts < audioEnd) {
        var it = audio.items[audioIdx], m = audioIdx === 0 ? audio.meta : undefined;
        if (audio.raw) muxer.addAudioChunkRaw(it.data, 'key', it.ts, it.dur, m);
        else muxer.addAudioChunk(it.chunk, m);
        audioIdx++;
      }
    }
    function read(fr, i) {
      if (lost(last = fr.canvas)) throw new Error(RESET);         /* EXP-03 */
      var p = grab(fr, W, H, tsOf(i), durOf(i), scratchRef);
      if (lost(last)) { if (p.close) p.close(); throw new Error(RESET); }
      if (own && !(p instanceof Uint8Array)) {                    /* the graphics context was lost: once more with a new one */
        p.close(); scratchRef.yuv = undefined; p = grab(fr, W, H, tsOf(i), durOf(i), scratchRef);
        if (!(p instanceof Uint8Array)) { p.close(); throw new Error('the graphics card stopped answering — nothing was saved'); }
      }
      return p;
    }
    async function openOwn(qp) {
      own = await (await loadOwn()).open({ width: W, height: H, num: o.num, den: o.den, qp: qp, stride: scratchRef.yuv.stride, rows: scratchRef.yuv.rows,
        maxBitrate: ownLimit(W, H, fps), onSample: function (data, key, i) {
          feedAudio(tsOf(i));
          muxer.addVideoChunkRaw(data, key ? 'key' : 'delta', tsOf(i), durOf(i), i ? undefined :
            { decoderConfig: { codec: own.codec, codedWidth: W, codedHeight: H, description: own.description, colorSpace: Object.assign({}, BT709) } });
        } });
    }
    /* SYNTECH-FIX (2026-12-23, EXP-18): some machines say their encoder works, then it dies before it gives a single picture: the export was
       impossible below QUALITY 80. Nothing is in the file yet: the app's own encoder starts over with the pictures kept so far (early). */
    async function rescue() {
      if (came || own || !early || !early.length || !err || choice.cand.mux !== 'avc' || !scratchRef.yuv) return false;
      var why = err;
      try { await openOwn(Math.min(40, ownQp(o.quality))); } catch (e) { return false; }
      try { venc.close(); } catch (e) { /* closed by the error */ }
      venc = null; err = null;
      o.warnings.push('fallback: the browser encoder did not start (' + (why.message || why) + '), the app encoder was used');
      for (var k = 0; k < early.length; k++) await own.push(early[k], k % kfi === 0);
      early = null;
      return true;
    }
    async function encode(p, i) {
      if (own) await own.push(p, i % kfi === 0);
      else {
        if (came) early = null;
        else if (early) { if (p instanceof Uint8Array && i < 24 && early.length === i) early.push(p.slice()); else early = null; }
        var f = p instanceof Uint8Array ? scratchRef.yuv.wrap(tsOf(i), durOf(i)) : p;
        try { if (!err) venc.encode(f, { keyFrame: i % kfi === 0 }); } catch (e) { err = err || e; } finally { f.close(); }
        while (!err && venc.encodeQueueSize > 2) await pause(2);
        if (err) await rescue();
      }
      if (err || tgt.failed) throw err || tgt.failed;
      written = i + 1;
    }
    async function close() {
      if (first && first.close) { try { first.close(); } catch (e) { /* */ } }
      if (own) own.close();
      if (venc) { try { venc.close(); } catch (e) { /* */ } venc = null; }
      if (scratchRef.yuv) { scratchRef.yuv.destroy(); scratchRef.yuv = null; }
      if (tgt && tgt.writable) { try { await tgt.writable.abort(); } catch (e) { /* */ } }
    }

    try {
      first = read(o.fr, 0);
      if (o.quality >= OWN_FROM && !scratchRef.noYuv) {
        try {
          if (!(first instanceof Uint8Array)) throw new Error('no WebGL2 colour pass');
          await openOwn(ownQp(o.quality));
        } catch (e) { o.warnings.push('fallback: browser encoder, lower quality (' + ((e && e.message) || e) + ')'); }
      }
      choice = own ? null : await encoderFor(W, H, fps, o.quality);
      if (!own && !choice) throw noEncoderError(W, H, fps);
      tgt = await makeTarget(o.Mux, o.handle);
      /* frameRate = ticks per second, at least 1000 per picture, as cameras write: with one or two Chromium seeks half a picture off */
      var muxOpts = { target: tgt.target, fastStart: false, firstTimestampBehavior: 'strict',
        video: { codec: own ? 'avc' : choice.cand.mux, width: W, height: H, frameRate: o.num * Math.ceil(1000 / o.den) } };
      if (audio) muxOpts.audio = audio.mux;
      muxer = new o.Mux.Muxer(muxOpts);
      if (!own) {
        venc = new window.VideoEncoder({
          output: function (chunk, meta) { came = true; try { feedAudio(chunk.timestamp); muxer.addVideoChunk(chunk, tagColour(meta, scratchRef)); } catch (e) { err = e; } },
          error: function (e) { err = err || e; }
        });
        venc.configure(choice.config);
      }
      var p0 = first; first = null;
      await encode(p0, 0);
    } catch (e) { await close(); throw e; }

    return {
      codec: own ? 'H.264 High (' + own.codec + ')' : choice.cand.label + ' (' + choice.cand.codec + ')', engine: own ? 'syn-h264' : 'webcodecs',
      bitrate: own ? 0 : choice.bitrate,
      put: function (fr, i) { return encode(read(fr, i), i); },
      /* the last frames, the audio up to endUs, the file */
      finish: async function (filename, endUs) {
        audioEnd = endUs;
        if (!own) {
          try { await venc.flush(); } catch (e) { err = err || e; }
          if (err && !(await rescue())) throw err;
          if (venc) { venc.close(); venc = null; }
        }
        if (own) await own.finish();
        if (lost(last)) throw new Error(RESET);                   /* EXP-03: during the last pictures */
        feedAudio(endUs);
        muxer.finalize();
        var r = { colour: colourLabel(scratchRef, o.warnings), chroma: scratchRef.yuv && scratchRef.yuv.linear ? 'exact' : 'average', bytes: await saveTarget(tgt, o.handle, filename) };
        if (own) { r.codec = 'H.264 High (' + own.codec + ')'; r.engine = 'syn-h264'; r.qp = Math.min(40, ownQp(o.quality)); r.maxQp = own.maxQp; r.bitrate = Math.round(own.bytes * 8 * fps / written); }
        return r;
      },
      close: close
    };
  }

  /* ───────────────────────── A. offline render ───────────────────────── */
  async function render(opts) {
    var t0 = performance.now(), warnings = [], result = null;
    var video = opts.video, getFrame = opts.getFrame, quality = normQuality(opts.quality);
    var filename = opts.filename || ('render_' + Date.now() + '.mp4');
    var onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : function () {};
    var signal = opts.signal || null;
    var aborted = function () { return !!(signal && signal.aborted) || (typeof opts.shouldStop === 'function' && !!opts.shouldStop()); };
    var handle = null, picked = false, sink = null, prepared = false, ok = false, playGuard = null, free = hold({ busy: true, notice: opts.onNotice });
    /* EXP-12: caught from the start (the save dialog may stay open for long) */
    var fileP = Promise.resolve(opts.file).catch(function () { return null; }), audioP = opts.audioFile ? Promise.resolve(opts.audioFile).catch(function () { return null; }) : null;
    try {
      if (!isSupported()) throw new Error('WebCodecs is not available in this browser');
      if (!video || typeof getFrame !== 'function') throw new Error('render: video and getFrame are required');

      /* 1. save location FIRST, still inside the click's user activation */
      var loc = await askSaveLocation(opts, filename, warnings);
      if (loc.cancelled) return (result = { stopped: true, cancelled: true });
      handle = loc.handle; picked = !!loc.picked;
      if (handle && handle.name) filename = handle.name;

      var Mux = await loadMuxer();
      onProgress(0, 0, 'probe', {});
      var file = await fileP;
      /* audioFile (optional): the audio is taken from THIS file instead of `file` (the Lab's TRACK); audioLoop
         tiles it when it is shorter than the video. A promise is fine. */
      var afile = audioP ? await audioP : file;
      if (aborted()) return (result = { stopped: true });
      /* SYNTECH-FIX (2026-12-23, EXP-12): the export went on without sound and with a guessed frame rate, and said nothing */
      if ((opts.file && !file) || (opts.audioFile && !afile)) warnings.push('the ' + (opts.audioFile && !afile ? 'audio' : 'source') + ' file could not be read again: no audio' + (file ? '' : ', frame rate estimated'));

      if (typeof opts.prepare === 'function') { prepared = true; await opts.prepare(); }
      if (!video.paused) video.pause();

      var rate = opts.rate || await probeFps(file, video);
      var dur = await ensureDuration(video, aborted);
      if (aborted()) return (result = { stopped: true });
      /* SYNTECH-FIX (2026-12-23, EXP-11): without a length the file had one picture and a "✓" */
      if (!rate.frames && !(dur > 0)) throw new Error('the length of this video could not be read — nothing was saved. Convert it to MP4 and try again');
      var num = rate.num, den = rate.den;
      var total = rate.frames || Math.max(1, Math.round(dur * num / den));
      /* the element's duration is the authority for what is PRESENTED (seeks are in presentation time:
         edit lists / trimmed files hide samples the stts still counts) */
      if (isFinite(video.duration) && video.duration > 0) total = Math.max(1, Math.min(total, Math.round(video.duration * num / den)));
      var videoSec = total * den / num;
      /* ready(info) (optional): rate and frame count are known, frame 0 not drawn yet (the Lab begins its nodes here) */
      if (typeof opts.ready === 'function') await opts.ready({ fps: num / den, num: num, den: den, total: total, width: video.videoWidth, height: video.videoHeight, duration: videoSec });
      if (aborted()) return (result = { stopped: true });

      /* 2. audio. AAC in MP4/MOV: the source packets are COPIED (lossless). Otherwise decoded from the
         file, re-encoded AAC → Opus before the frames. Either way muxed interleaved with the video. */
      var audio = null, audioCodec = 'none';
      if (opts.audio !== false && afile) {
        onProgress(0, total, 'audio', {});
        var fa = await fileAudio(afile, videoSec, !!opts.audioLoop, warnings, aborted);
        if (fa === STOPPED) return (result = { stopped: true });
        audio = fa.audio; audioCodec = fa.audioCodec;
      }
      if (aborted()) return (result = { stopped: true });

      /* 3. frame loop */
      var W = 0, H = 0, mismatches = 0, reseeks = 0, rvfcFrames = 0, lastProg = 0, offs = [], damaged = function (i) {      /* EXP-21 */
        return new Error('the video cannot be read at ' + clock(i * den / num) + ' (damaged file) — nothing was saved');
      };
      var guardFixes = 0, onPlay = function () { try { video.pause(); } catch (e) { /* */ } };
      video.addEventListener('play', onPlay); playGuard = onPlay;
      var lastT = Math.max(0, dur - 0.0005);
      for (var i = 0; i < total; i++) {
        if (aborted()) return (result = { stopped: true });
        if (!video.paused) video.pause();
        var f0 = i * den / num, f1 = (i + 1) * den / num;
        var sk = await seekFrame(video, Math.min((i + 0.5) * den / num, lastT), aborted);
        if (aborted()) return (result = { stopped: true });
        if (sk.failed) throw damaged(i);
        if (sk.stalled && video.seeking) throw new Error('the video decoder stalled while seeking frame ' + (i + 1) + ' of ' + total + ' — nothing was saved');
        /* the frame must be decoded before the effect draws it (else effects paint their black
           "no source" frame): wait while the element has no current data, up to 60 s */
        for (var w0 = Date.now(); (video.seeking || video.readyState < 2) && Date.now() - w0 < 60000;) {
          if (aborted()) return (result = { stopped: true });
          if (video.error) throw damaged(i);
          await pause(20);
        }
        if (video.seeking || video.readyState < 2) throw new Error('the video frame ' + (i + 1) + ' of ' + total + ' never decoded — nothing was saved');
        if (sk.viaFrame && typeof sk.meta.mediaTime === 'number') {
          rvfcFrames++;
          var mt = sk.meta.mediaTime;
          if (mt < f0 - 0.0008 || mt >= f1 - 0.0008) {
            /* wrong frame presented (rounding at very high rates): nudge towards the intended one once */
            reseeks++;
            var nudge = mt < f0 ? Math.min(f0 + (f1 - f0) * 0.85, lastT) : f0 + (f1 - f0) * 0.15;
            sk = await seekFrame(video, nudge, aborted);
            if (aborted()) return (result = { stopped: true });
            mt = sk.meta && sk.meta.mediaTime;
            if (sk.failed) throw damaged(i);
            if (typeof mt === 'number' && (mt < f0 - 0.0008 || mt >= f1 - 0.0008)) mismatches++;
          }
          if (rate.steady && i >= (rate.lead || 0) && typeof mt === 'number') offs.push(mt - f0);
        }
        /* the operator must not move the clip during a render: if currentTime left this frame's
           interval (scrub / loop / play), re-seek once before drawing */
        if (video.currentTime < f0 - 0.002 || video.currentTime >= f1 + 0.002) {
          guardFixes++;
          if (!video.paused) video.pause();
          await seekFrame(video, Math.min((i + 0.5) * den / num, lastT), aborted);
          if (aborted()) return (result = { stopped: true });
          for (var w1 = Date.now(); (video.seeking || video.readyState < 2) && Date.now() - w1 < 60000 && !video.error;) await pause(20);
          if (video.error) throw damaged(i);
        }
        var fr = await getFrame(i, f0);
        if (aborted()) return (result = { stopped: true });
        if (i === 0) {
          var T0 = targetSize(fr.sw || fr.canvas.width, fr.sh || fr.canvas.height, opts.minLong);   /* ≥ 1920 on the long side (§9) */
          W = T0.w; H = T0.h;
          sink = await openSink({ fr: fr, W: W, H: H, num: num, den: den, quality: quality, limitedRange: opts.limitedRange, audio: audio, Mux: Mux, handle: handle, warnings: warnings });
          result = { filename: filename, codec: sink.codec, engine: sink.engine, audioCodec: audioCodec,
            width: W, height: H, fps: num / den, num: num, den: den, frames: total, bitrate: sink.bitrate,
            quality: quality, fpsSource: rate.source };
        } else await sink.put(fr, i);
        var now = performance.now();
        if (now - lastProg > 200 || i === total - 1) {
          lastProg = now;
          var speed = (i + 1) / ((now - t0) / 1000);
          onProgress(i + 1, total, 'render', { speed: speed, eta: (total - i - 1) / speed, width: W, height: H });
        }
      }

      /* SYNTECH-FIX (2026-12-23, EXP-13): pictures other than the one asked for were counted and never reported. Only where every source picture
         lasts the same (rate.steady), against the usual offset (a trimmed clip starts between two pictures) */
      if (offs.length) {
        var usual = offs.slice().sort(function (a, b) { return a - b; })[offs.length >> 1], wrong = offs.filter(function (d) { return Math.abs(d - usual) > 0.6 * den / num; }).length;
        if (wrong) warnings.push(wrong + (wrong === 1 ? ' frame' : ' frames') + ' may be repeated: the browser showed another picture of the clip');
      }

      /* 4. finish */
      onProgress(total, total, 'finalize', {});
      Object.assign(result, await sink.finish(filename, Infinity));
      result.seconds = Math.round((performance.now() - t0) / 100) / 10;
      result.renderFps = Math.round(total / Math.max(0.1, result.seconds) * 100) / 100;
      result.guardReseeks = guardFixes; result.rvfcFrames = rvfcFrames; result.reseeks = reseeks; result.frameMismatches = mismatches;
      result.savedTo = handle ? 'file' : 'download';
      result.warnings = warnings; result.notes = notesOf(warnings);
      ok = true;
      return result;
    } catch (e) {
      result = { error: (e && e.message) || String(e), warnings: warnings };
      return result;
    } finally {
      if (playGuard) { try { video.removeEventListener('play', playGuard); } catch (e) { /* */ } }
      if (sink) await sink.close();
      /* stopped / failed: nothing saved — the empty file the save dialog created goes too */
      if (!ok && picked && handle && typeof handle.remove === 'function') { try { await handle.remove(); } catch (e) { /* */ } }
      if (prepared && typeof opts.finish === 'function') { try { await opts.finish(result); } catch (e) { /* */ } }
      free();
      window.__synExportLast = result;
    }
  }

  /* ───────────────────────── A2. offline render of a frame SEQUENCE (no source video) ─────────────────────────
     renderSequence(opts) → { done: Promise<result>, stop(): Promise<result>, abort(): Promise<result> }
     Call it SYNCHRONOUSLY inside the click: the save dialog opens first. Used by EXPORT MP4 of a PHOTO (an "animated
     photo": SynFx 'lab' frames of the still) and, later, by the Lab with a TRACK (frames = the track's length).
     opts
       getFrame(i, tSec) → {canvas, sx?, sy?, sw?, sh?} | Promise of it — frame i at tSec = i/fps. Read in the same task
                 as it resolves (WebGL canvases without preserveDrawingBuffer are fine).
       fps       frames per second (default 30; snapped to the standard rational: 29.97 → 30000/1001)
       width / height  encode size (optional; default the first frame's region, made even). The size is never reduced.
       frames    N  → exactly N frames, offline, as fast as the machine goes; stop() ends early and SAVES what is done.
                 null / undefined → OPEN-ENDED: runs until stop(), paced no faster than realtime (frame i is not drawn
                 before t0 + i/fps; t0 = the moment the save dialog closed — a slow prepare(), e.g. a model loading,
                 counts as time already elapsed). stop() fixes the length at round((tStop − t0) · fps) frames (≥ 1),
                 i.e. the wall time between the two clicks minus the time the save dialog was open; a machine slower
                 than realtime keeps rendering after the stop until that count, then writes the file.
       pace      overrides the pacing (default: true when open-ended, false with frames)
       audioFile + audioLoop   (frames given) the file's audio for the video's length: AAC in MP4/MOV copied, else
                 decoded + AAC (→ Opus) re-encoded, tiled when audioLoop and shorter; trimmed to the frames written
       quality   0…100 | 'master' | 'high' (normQuality); filename, useFilePicker, fileHandle, limitedRange, signal
       prepare() after the save dialog, before frame 0;  finish(result) ALWAYS runs (saved / stopped / aborted / error)
       onProgress(done, total|null, phase 'audio'|'render'|'finalize', info {speed, elapsed, target|null, width, height})
     abort() = nothing saved.
     result  {filename, codec, audioCodec, width, height, fps, num, den, frames, bytes, seconds, bitrate, quality,
             sequence:true, endedBy:'frames'|'stop', renderFps, savedTo, colour, warnings}
             | {stopped:true} (abort, cancel, or stop before frame 0) | {error}.  Also window.__synExportLast. */
  function renderSequence(opts) {
    opts = opts || {};
    var stopReq = false, abortReq = false, stopAt = 0, stopFrames = 0, t0 = 0, framesDone = 0, wake = null;
    var rr = snapRate(opts.fps > 0 ? opts.fps : 30, 0, 0), num = rr.num, den = rr.den;
    var fixed = opts.frames > 0 ? Math.floor(opts.frames) : 0;
    var pace = opts.pace !== undefined ? !!opts.pace : !fixed;
    var signal = opts.signal || null;
    var quality = normQuality(opts.quality);
    var onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : function () {};
    var aborted = function () { return abortReq || !!(signal && signal.aborted); };
    var target = function () {                      /* how many frames the file gets (Infinity = not known yet) */
      if (fixed) return stopReq ? Math.min(fixed, stopFrames) : fixed;
      if (!stopReq) return Infinity;
      if (!t0) return 0;
      return Math.max(1, Math.round((stopAt - t0) / 1000 * num / den));
    };
    var tsOf = function (i) { return Math.round(i * 1e6 * den / num); };
    var done = (async function () {
      var tStart = performance.now(), warnings = [], handle = null, picked = false, sink = null, prepared = false, ok = false, result = null, free = hold({ busy: true, notice: opts.onNotice });
      var filename = opts.filename || ('sequence_' + Date.now() + '.mp4');
      try {
        if (!isSupported()) throw new Error('WebCodecs is not available in this browser');
        if (typeof opts.getFrame !== 'function') throw new Error('renderSequence: getFrame is required');
        var loc = await askSaveLocation(opts, filename, warnings);
        if (loc.cancelled) return (result = { stopped: true, cancelled: true });
        handle = loc.handle; picked = !!loc.picked;
        if (handle && handle.name) filename = handle.name;
        t0 = performance.now();                       /* the clock starts when the save dialog is closed */
        var Mux = await loadMuxer();
        if (aborted()) return (result = { stopped: true });
        if (typeof opts.prepare === 'function') { prepared = true; await opts.prepare(); }
        if (aborted()) return (result = { stopped: true });

        var audio = null, audioCodec = 'none';
        if (fixed && opts.audioFile && opts.audio !== false) {
          onProgress(0, fixed, 'audio', {});
          var af = await Promise.resolve(opts.audioFile).catch(function () { return null; });
          if (!af) warnings.push('the audio file could not be read again: no audio');       /* EXP-12 */
          if (af) {
            var fa = await fileAudio(af, fixed * den / num, !!opts.audioLoop, warnings, aborted);
            if (fa === STOPPED) return (result = { stopped: true });
            audio = fa.audio; audioCodec = fa.audioCodec;
          }
        }

        var W = 0, H = 0, lastProg = 0;
        if (fixed) t0 = performance.now();
        for (var i = 0; ; i++) {
          if (aborted()) return (result = { stopped: true });
          if (i >= target()) break;
          var t = i * den / num;
          if (pace) {                                 /* never faster than realtime: frame i is due at t0 + t */
            for (;;) {
              var wait = t0 + t * 1000 - performance.now();
              if (wait <= 0 || aborted() || i >= target()) break;
              await new Promise(function (r) { wake = r; pause(Math.min(wait, 50)).then(r); });
              wake = null;
            }
            if (aborted()) return (result = { stopped: true });
            if (i >= target()) break;
          }
          var fr = await opts.getFrame(i, t);
          if (aborted()) return (result = { stopped: true });
          if (!fr || !fr.canvas) throw new Error('frame ' + (i + 1) + ': nothing to encode (no canvas returned)');
          if (i === 0) {
            var T1 = targetSize(opts.width || fr.sw || fr.canvas.width, opts.height || fr.sh || fr.canvas.height, opts.minLong);   /* §9 */
            W = T1.w; H = T1.h;
            sink = await openSink({ fr: fr, W: W, H: H, num: num, den: den, quality: quality, limitedRange: opts.limitedRange, audio: audio, Mux: Mux, handle: handle, warnings: warnings });
            result = { filename: filename, codec: sink.codec, engine: sink.engine, audioCodec: audioCodec,
              width: W, height: H, fps: num / den, num: num, den: den, frames: 0, bitrate: sink.bitrate, quality: quality, sequence: true };
          } else await sink.put(fr, i);
          framesDone = i + 1;
          /* behind realtime (or offline) there is no pacing wait: give the page one task per frame (the STOP click) */
          await pause(0);
          var now = performance.now();
          if (now - lastProg > 200) {
            lastProg = now;
            var tg = target(), el = (now - t0) / 1000;
            onProgress(framesDone, fixed || null, 'render', { speed: framesDone / Math.max(0.001, el), elapsed: el, target: isFinite(tg) ? tg : null, width: W, height: H });
          }
        }
        if (!framesDone) return (result = { stopped: true });
        onProgress(framesDone, framesDone, 'finalize', {});
        Object.assign(result, await sink.finish(filename, tsOf(framesDone)));
        result.frames = framesDone;
        result.endedBy = stopReq ? 'stop' : 'frames';
        result.seconds = Math.round((performance.now() - tStart) / 100) / 10;
        result.renderFps = Math.round(framesDone / Math.max(0.1, (performance.now() - t0) / 1000) * 100) / 100;
        result.savedTo = handle ? 'file' : 'download';
        result.warnings = warnings; result.notes = notesOf(warnings);
        ok = true;
        return result;
      } catch (e) {
        result = { error: (e && e.message) || String(e), warnings: warnings };
        return result;
      } finally {
        if (sink) await sink.close();
        if (!ok && picked && handle && typeof handle.remove === 'function') { try { await handle.remove(); } catch (e) { /* */ } }
        if (prepared && typeof opts.finish === 'function') { try { await opts.finish(result); } catch (e) { /* */ } }
        free();
        window.__synExportLast = result;
      }
    })();
    return {
      stop: function () {
        if (!stopReq) { stopReq = true; stopAt = performance.now(); stopFrames = framesDone; }
        if (wake) wake();
        return done;
      },
      abort: function () { abortReq = true; if (wake) wake(); return done; },
      /* frames the file will get (Infinity while open-ended and running), frames written so far */
      target: target, written: function () { return framesDone; },
      done: done
    };
  }

  /* ───────────────────────── B. realtime recorder (live sources) ───────────────────────── */
  /* recordLive({canvas | getCanvas() → canvas | {canvas,sx,sy,sw,sh}, fps=60 (number | Promise), audioStream?, quality (0…100),
       filename, onProgress(sec, info), useFilePicker, fileHandle, removeHandle,
       onState('recording', warnings), onNotice(text, ms)}) → { stop(): Promise<result>, done }
     Call it synchronously from the click (the save dialog opens first).
     onState: the first picture is recorded (the clock of the button starts here); warnings: what the user should know now (no sound …).
     removeHandle: also a fileHandle given by the caller is removed when nothing is saved (an empty file would stay).
     A take that breaks ends by itself: done resolves without stop(), result.broken = {at, why}. */
  /* SYNTECH-FIX (2026-12-23, EXP-04): a take whose encoder died or whose disk filled up went on "recording" into nothing, and at STOP everything
     was thrown away. It ends by itself at once and says so; what was recorded is kept when the encoder died, and lost when the disk is
     full (Chromium refuses everything after the first refused write). broken = {why, e, at (s)} | null. */
  async function endTake(encoders, broken, fail) {               /* the last chunks; an encoder that died has given all it had */
    for (var i = 0; i < encoders.length; i++) if (encoders[i]) {
      try { if (encoders[i].state === 'configured') await encoders[i].flush(); } catch (e) { fail(e); }
      try { encoders[i].close(); } catch (e) { /* */ }
    }
  }
  async function closeTake(t, at) {                              /* a refused piece once more; if the disk still refuses, nothing can be kept */
    if (!t.writable) return;
    await t.last;
    if (!t.failed) return;
    var full = /disk is full/.test(t.failed.message || '');
    try { await t.repair(); } catch (e) {
      throw new Error((full ? 'the disk is full' : 'the file could not be written') + ': the recording stopped at ' + clock(at) + ' and could not be saved' + (full ? '. Free some space and record again' : ''));
    }
  }
  function whyBroken(e, what) { return /disk is full/.test(e && e.message || '') ? 'the disk is full' : what || 'the encoder of this computer stopped'; }
  function recordLive(opts) {
    var stopRequested = false, stopResolve = null, warnings = [];
    var stopP = new Promise(function (r) { stopResolve = r; });
    var fps = 60;                                 /* opts.fps: a number or a Promise of one (resolved after the save dialog) */
    var quality = normQuality(opts.quality);
    var filename = opts.filename || ('rec_' + Date.now() + '.mp4');
    var onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : function () {};
    var getRegion = function () {
      var c = typeof opts.getCanvas === 'function' ? opts.getCanvas() : opts.canvas;
      return c && c.canvas ? c : { canvas: c };
    };
    var done = (async function () {
      var t0 = performance.now(), handle = null, picked = false, tgt = null, venc = null, aenc = null, reader = null, ok = false, result = null, rafId = 0, scratchRef = {};
      var free = hold({ busy: true, notice: opts.onNotice }), lost = lossWatch(), broken = null, start = 0, savedUs = 0;
      var fail = function (e, what) {                              /* EXP-04 */
        if (!broken) broken = { e: e, why: whyBroken(e, what), at: start ? (performance.now() - start) / 1000 : 0 };
        stopRequested = true; stopResolve();
      };
      try {
        var loc = await askSaveLocation(opts, filename, warnings);
        if (loc.cancelled) return (result = { stopped: true, cancelled: true });
        handle = loc.handle; picked = !!loc.picked; if (handle && handle.name) filename = handle.name;
        try { fps = Math.max(1, Math.round((await Promise.resolve(opts.fps)) || 60)); } catch (e) { fps = 60; }
        if (stopRequested) return (result = { stopped: true });
        if (!isSupported()) return (result = await recordWithMediaRecorder(opts, fps, filename, stopP, warnings));
        var Mux = await loadMuxer();
        var r0 = getRegion();
        var T2 = targetSize(r0.sw || r0.canvas.width, r0.sh || r0.canvas.height, opts.minLong);   /* §9 */
        var W = T2.w, H = T2.h;
        var choice = await encoderFor(W, H, fps, quality);
        if (!choice) throw noEncoderError(W, H, fps);
        /* audio: first AudioData gives rate / channels (needed before the muxer exists) */
        var atrack = opts.audioStream && opts.audioStream.getAudioTracks && opts.audioStream.getAudioTracks()[0];
        var apick = null, firstAD = null;
        if (atrack && typeof window.MediaStreamTrackProcessor === 'function' && typeof window.AudioEncoder === 'function') {
          reader = new window.MediaStreamTrackProcessor({ track: atrack }).readable.getReader();
          var first = await Promise.race([reader.read(), new Promise(function (r) { setTimeout(function () { r(null); }, 1500); })]);
          if (first && first.value) {
            firstAD = first.value;
            apick = await pickAudioCodec(firstAD.sampleRate, Math.min(2, firstAD.numberOfChannels));
            if (!apick) { warnings.push('no audio encoder on this machine: video without audio'); firstAD.close(); firstAD = null; }
            else if (apick.cand.mux === 'opus') warnings.push('audio Opus: may not open in Premiere/QuickTime');
          } else warnings.push('the audio stream sent no data: video without audio');
        } else if (atrack) warnings.push('audio capture (MediaStreamTrackProcessor) unavailable: video without audio');
        if (stopRequested) return (result = { stopped: true });
        tgt = await makeTarget(Mux, handle, fail);
        /* SYNTECH-FIX (2026-12-23, EXP-23): one tick per picture: Chromium seeks half a picture off in such files (as in openSink) */
        var muxOpts = { target: tgt.target, fastStart: false, firstTimestampBehavior: 'strict',
          video: { codec: choice.cand.mux, width: W, height: H, frameRate: fps * 1000 } };
        if (apick) muxOpts.audio = { codec: apick.cand.mux, numberOfChannels: apick.config.numberOfChannels, sampleRate: apick.config.sampleRate };
        var muxer = new Mux.Muxer(muxOpts);
        venc = new window.VideoEncoder({ output: function (c, m) { try { muxer.addVideoChunk(c, tagColour(m, scratchRef)); savedUs = c.timestamp + (c.duration || 0); } catch (e) { fail(e); } }, error: function (e) { fail(e); } });
        venc.configure(choice.config);
        var lastIdx = -1, lastKey = -fps, frames = 0, dropped = 0;
        scratchRef.noYuv = opts.limitedRange === false;
        if (!scratchRef.noYuv) {                 /* realtime: keep the GPU colour pass only if it is cheap here */
          var yb = makeYuv(W, H), bt = 0;
          if (yb) {
            try {
              frameOf(r0, W, H, 0, 1, { yuv: yb }).close();          /* warm-up: shader compile + first upload, not timed */
              for (var bi = 0; bi < 3; bi++) { var b0 = performance.now(); frameOf(r0, W, H, 0, 1, { yuv: yb }).close(); bt += performance.now() - b0; }
            }
            catch (e) { bt = Infinity; }
            if (bt / 3 > 0.35 * 1000 / fps) { yb.destroy(); yb = null; warnings.push('colour: the GPU conversion is too slow for realtime here (' + Math.round(bt / 3) + ' ms/frame)'); }
          }
          scratchRef.yuv = yb;
        }
        /* video: one frame per presented canvas frame (rAF after the effect's own draw), on the 1/fps grid */
        var tick = function () {
          if (stopRequested) return;
          rafId = requestAnimationFrame(tick);
          if (!start) {                                    /* the first captured frame is t = 0 */
            start = performance.now();
            if (typeof opts.onState === 'function') { try { opts.onState('recording', notesOf(warnings)); } catch (e) { /* */ } }
          }
          var idx = Math.round((performance.now() - start) / 1000 * fps);
          if (idx <= lastIdx) return;
          if (venc.encodeQueueSize > 6) { dropped++; return; }      /* realtime: never block the effect */
          var rg, ts = Math.round(idx * 1e6 / fps);
          try { rg = getRegion(); } catch (e) { fail(null, (e && e.message) || String(e)); return; }                 /* the caller gives up: its words are the reason */
          var fr; if (lost(rg.canvas)) { fail(null, 'the graphics card was reset'); return; }            /* EXP-03 */
          try { fr = frameOf(rg, W, H, ts, Math.round(1e6 / fps), scratchRef); } catch (e) { return; }
          if (lost(rg.canvas)) { fr.close(); fail(null, 'the graphics card was reset'); return; }
          var key = idx - lastKey >= fps; if (key) lastKey = idx;
          try { venc.encode(fr, { keyFrame: key }); } catch (e) { fail(e); return; } finally { fr.close(); }
          lastIdx = idx; frames++;
          if (frames % 15 === 0) onProgress((performance.now() - start) / 1000, { frames: frames, dropped: dropped, width: W, height: H });
        };
        var audioPump = null;
        if (apick) {
          var ach = apick.config.numberOfChannels, asr = apick.config.sampleRate, aMeta = null, aFirst = true;
          aenc = new window.AudioEncoder({ output: function (c, m) { try { muxer.addAudioChunk(c, aFirst ? (aMeta = m) : undefined); aFirst = false; } catch (e) { fail(e); } }, error: function (e) { fail(e, 'the audio encoder of this computer stopped'); } });
          aenc.configure(apick.config);
          var written = 0, mixGain = { v: 1 };
          var encodePlanes = function (planes, n) {
            var ad = new window.AudioData({ format: 'f32-planar', sampleRate: asr, numberOfFrames: n, numberOfChannels: ach, timestamp: Math.round(written * 1e6 / asr), data: planarData(planes, 0, n) });
            aenc.encode(ad); ad.close(); written += n;
          };
          var take = function (ad) {
            if (!start) { ad.close(); return; }            /* audio before the first video frame: not part of the clip */
            var n = ad.numberOfFrames, planes = takePlanes(ad, ach, mixGain);
            ad.close();
            /* keep audio on the video clock: pad with silence when the stream lags, drop when it leads */
            var due = Math.round((performance.now() - start) / 1000 * asr) - n;
            if (due - written > asr * 0.1) { var gap = due - written, z = []; for (var k = 0; k < ach; k++) z.push(new Float32Array(gap)); encodePlanes(z, gap); }
            if (written - due > asr * 0.25) return;
            encodePlanes(planes, n);
          };
          take(firstAD); firstAD = null;
          audioPump = (async function () {
            while (!stopRequested) {
              var r = await reader.read();
              if (r.done) break;
              if (stopRequested) { r.value.close(); break; }
              take(r.value);
            }
          })().catch(function (e) { if (!stopRequested) fail(e, 'the sound stopped'); });
        }
        rafId = requestAnimationFrame(tick);
        await stopP;
        cancelAnimationFrame(rafId);
        if (reader) { try { reader.cancel(); } catch (e) { /* */ } }
        if (audioPump) { try { await audioPump; } catch (e) { /* */ } }
        var sec = start ? (performance.now() - start) / 1000 : 0;
        if (!frames && !broken) throw new Error('no frame was recorded');
        await endTake([venc, aenc], broken, fail); venc = aenc = null;
        if (broken && !savedUs) throw new Error(broken.why + (broken.e && broken.e.message ? ' (' + broken.e.message + ')' : '') + ' — nothing was recorded');
        muxer.finalize();
        await closeTake(tgt, broken ? broken.at : sec);
        var bytes = await saveTarget(tgt, handle, filename);
        if (broken) { sec = savedUs / 1e6; warnings.unshift('the recording ended by itself at ' + clock(broken.at) + ': ' + broken.why + '. Saved up to there'); if (!opts.onState && window.SynNotice) window.SynNotice.show('⚠ ' + warnings[0], 9000); }
        result = { filename: filename, codec: choice.cand.label + ' (' + choice.cand.codec + ')', audioCodec: apick ? apick.cand.label : 'none',
          width: W, height: H, fps: fps, num: fps, den: 1, frames: frames, dropped: dropped, bytes: bytes,
          seconds: Math.round(sec * 10) / 10, realtime: true, savedTo: handle ? 'file' : 'download', colour: colourLabel(scratchRef, warnings), warnings: warnings, notes: notesOf(warnings) };
        if (broken) result.broken = { at: Math.round(broken.at * 10) / 10, why: broken.why };
        ok = true;
        return result;
      } catch (e) {
        result = { error: (e && e.message) || String(e), warnings: warnings };
        return result;
      } finally {
        cancelAnimationFrame(rafId);
        if (scratchRef.yuv) scratchRef.yuv.destroy();
        if (venc) { try { venc.close(); } catch (e) { /* */ } }
        if (aenc) { try { aenc.close(); } catch (e) { /* */ } }
        if (reader) { try { reader.cancel(); } catch (e) { /* */ } }
        if (tgt && tgt.writable) { try { await tgt.writable.abort(); } catch (e) { /* */ } }
        if (!ok && (picked || opts.removeHandle) && handle && typeof handle.remove === 'function') { try { await handle.remove(); } catch (e) { /* */ } }     /* EXP-17 */
        free();
        window.__synExportLast = result;
      }
    })();
    return {
      stop: function () { stopRequested = true; stopResolve(); return done; },
      done: done
    };
  }

  /* No WebCodecs: MediaRecorder, MP4 only (never WebM). */
  async function recordWithMediaRecorder(opts, fps, filename, stopP, warnings) {
    var mimes = ['video/mp4;codecs=avc1.640033,mp4a.40.2', 'video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.640028', 'video/mp4'];
    var mime = '';
    if (typeof window.MediaRecorder === 'function') for (var i = 0; i < mimes.length; i++) if (MediaRecorder.isTypeSupported(mimes[i])) { mime = mimes[i]; break; }
    if (!mime) throw new Error('this browser can neither encode MP4 with WebCodecs nor record MP4 with MediaRecorder');
    var c = typeof opts.getCanvas === 'function' ? opts.getCanvas() : opts.canvas; c = c && c.canvas ? c.canvas : c;
    var stream = c.captureStream(fps);
    if (opts.audioStream) opts.audioStream.getAudioTracks().forEach(function (t) { stream.addTrack(t); });
    var bps = bitrateFor(c.width, c.height, fps, opts.quality);
    var rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bps }), parts = [];
    rec.ondataavailable = function (e) { if (e.data.size) parts.push(e.data); };
    var t0 = performance.now(), ended = new Promise(function (r) { rec.onstop = r; });
    rec.start(250);
    if (typeof opts.onState === 'function') { try { opts.onState('recording', []); } catch (e) { /* */ } }
    await Promise.race([stopP, ended]);                          /* EXP-04: it also stops by itself, on an error */
    if (rec.state !== 'inactive') rec.stop();
    await ended;
    var blob = new Blob(parts, { type: 'video/mp4' });
    if (!blob.size) throw new Error('nothing was recorded');
    downloadBlob(blob, filename);
    warnings.push('MediaRecorder fallback (no WebCodecs): realtime encoder, frame rate not guaranteed');
    return { filename: filename, codec: mime, audioCodec: opts.audioStream ? 'MediaRecorder' : 'none', width: c.width, height: c.height,
      fps: fps, num: fps, den: 1, frames: 0, bytes: blob.size, seconds: Math.round((performance.now() - t0) / 100) / 10, realtime: true, warnings: warnings, notes: notesOf(warnings) };
  }

  /* ───────────────────────── D. REC SCREEN: the whole screen, like QuickTime ─────────────────────────
     recordScreen({audioStream?, quality (0…100), filename, fps=60, useFilePicker, limitedRange,
                   onState(state), onProgress(sec, info)}) → { stop(userGesture=true): Promise<result>, done: Promise<result> }
     Call it SYNCHRONOUSLY from the click (the screen-capture request needs the user gesture); call stop() from the
     second click (the save dialog opens inside it).
       1. navigator.mediaDevices.getDisplayMedia({video:{cursor:'always', displaySurface:'monitor', frameRate ≤ fps}, audio:false}):
          the browser asks which screen (unavoidable in a browser); the desktop app answers by itself with the screen the
          window is on (desktop/main.ts, setDisplayMediaRequestHandler). The mouse cursor is in the picture. No system
          audio, no microphone: the sound is `audioStream` (the app's own audio: TRACK / CLIP / video element — whatever
          REC VIDEO records), kept on the video clock exactly like recordLive.
       2. picture: MediaStreamTrackProcessor on the display track → VideoFrame → 2D canvas at the screen's NATIVE size
          (even; NOT scaled up: the minimum-1920 rule does not apply here) → the same GPU colour pass + WebCodecs H.264 +
          mp4-muxer as recordLive, QUALITY → bitrate as everywhere (encoderFor). The output is a CONSTANT frame rate: the
          display track only delivers a frame when the screen changes, so every 1/fps slot without a new frame repeats the
          previous one (a cheap clone of the already converted frame).
       3. the file is written to a temporary file of the browser's private file system (OPFS) while recording, so a long
          take never sits in memory; the second click (stop) opens the save dialog INSIDE that click and copies the file
          there (no dialog possible — track ended by the browser's "stop sharing", OPFS / picker missing → <a download>).
     onState('asking') the picker is open; ('recording') the first picture arrived → light the button; ('finishing').
     result: {filename, codec, audioCodec, width, height, fps, num, den, frames, dropped, bytes, seconds, realtime:true,
              screen:true, savedTo:'file'|'download', colour, warnings} | {stopped:true, cancelled:true, reason} (the picker
              was cancelled or the permission denied: nothing recorded) | {error}.  Also window.__synExportLast. */
  async function tempTarget(Mux, onFail) {
    try {
      if (navigator.storage && typeof navigator.storage.getDirectory === 'function') {
        var root = await navigator.storage.getDirectory();
        try {                                                   /* sweep leftovers of earlier takes (> 1 day old) */
          for await (var ent of root.values()) {
            if (ent.kind === 'file' && /^synrec_/.test(ent.name)) {
              try { var ff = await ent.getFile(); if (Date.now() - ff.lastModified > 864e5) await root.removeEntry(ent.name); } catch (e) { /* */ }
            }
          }
        } catch (e) { /* */ }
        var name = 'synrec_' + Date.now() + '_' + Math.floor(Math.random() * 1e6) + '.mp4';
        var fh = await root.getFileHandle(name, { create: true });
        if (typeof fh.createWritable === 'function') {
          var t = await makeTarget(Mux, fh, onFail);               /* EXP-04: a full disk is noticed here too */
          t.tmp = { root: root, name: name, fh: fh };
          return t;
        }
        await root.removeEntry(name);
      }
    } catch (e) { /* no private file system: Blobs */ }
    return blobTarget(Mux);
  }

  function recordScreen(opts) {
    opts = opts || {};
    var stopRequested = false, stopResolve = null, warnings = [], pickP = null, stopAt = 0, reader = null, areader = null;
    var stopP = new Promise(function (r) { stopResolve = r; });
    /* the stop instant (the take's end) is taken HERE, at the click / "stop sharing", not after the drain; the pending reads are cancelled */
    function markStop() {
      if (!stopAt) stopAt = performance.now();
      stopRequested = true; stopResolve();
      if (reader) { try { reader.cancel(); } catch (e) { /* */ } }
      if (areader) { try { areader.cancel(); } catch (e) { /* */ } }
    }
    var quality = normQuality(opts.quality);
    var filename = opts.filename || ('screen_' + Date.now() + '.mp4');
    var onState = typeof opts.onState === 'function' ? opts.onState : function () {};
    var onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : function () {};
    var wantFps = opts.fps > 0 ? Math.min(60, opts.fps) : 60;
    var usePicker = opts.useFilePicker !== false && typeof window.showSaveFilePicker === 'function';
    /* the save dialog must open inside the click that stops the take */
    function startPicker() {
      if (pickP || !usePicker) return;
      try {
        pickP = window.showSaveFilePicker({ suggestedName: filename, types: [{ description: 'MP4 video', accept: { 'video/mp4': ['.mp4'] } }] })
          .then(function (h) { return { handle: h }; }, function (e) { return { cancelled: !!(e && e.name === 'AbortError'), err: e }; });
      } catch (e) { pickP = null; }
    }
    var done = (async function () {
      var stream = null, track = null, venc = null, aenc = null, tgt = null,
        lastVF = null, ok = false, result = null, scratchRef = { noYuv: opts.limitedRange === false };
      var free = hold({ busy: true, notice: false }), broken = null, err = null, start = 0, savedUs = 0;      /* no notice: recording another window is what it is for */
      var fail = function (e, what) {                              /* EXP-04 */
        err = err || e || new Error(what);
        if (!broken) broken = { e: e, why: whyBroken(e, what), at: start ? (performance.now() - start) / 1000 : 0 };
        markStop();
      };
      try {
        if (!isSupported()) throw new Error('WebCodecs is not available in this browser');
        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') throw new Error('screen capture is not available in this browser');
        if (typeof window.MediaStreamTrackProcessor !== 'function') throw new Error('this browser cannot read the screen picture (MediaStreamTrackProcessor)');
        onState('asking');
        try {
          stream = await navigator.mediaDevices.getDisplayMedia({ video: { cursor: 'always', displaySurface: 'monitor', frameRate: { ideal: wantFps, max: wantFps } }, audio: false });
        } catch (e) {
          if (e && (e.name === 'NotAllowedError' || e.name === 'AbortError' || e.name === 'NotFoundError' || e.name === 'SecurityError'))
            return (result = { stopped: true, cancelled: true, reason: e.name, message: e.message || '' });
          throw e;
        }
        track = stream.getVideoTracks()[0];
        if (!track) throw new Error('the screen capture gave no video');
        track.addEventListener('ended', markStop);      /* browser "stop sharing" → save */
        var Mux = await loadMuxer();
        reader = new window.MediaStreamTrackProcessor({ track: track }).readable.getReader();
        var first = await Promise.race([reader.read(), new Promise(function (r) { setTimeout(function () { r(null); }, 6000); }), stopP.then(function () { return null; })]);
        if (!first || !first.value) {
          if (stopRequested) return (result = { stopped: true });
          throw new Error('the screen sent no picture (macOS: allow Screen Recording for this app in System Settings → Privacy & Security)');
        }
        var t0perf = performance.now();                  /* the shared start of picture slots AND audio: the first screen frame */
        var vf0 = first.value, W = even(vf0.displayWidth || vf0.codedWidth), H = even(vf0.displayHeight || vf0.codedHeight);
        var st = {}; try { st = track.getSettings() || {}; } catch (e) { /* */ }
        var fps = Math.max(10, Math.min(60, Math.round(st.frameRate > 0 ? st.frameRate : wantFps)));
        var choice = await encoderFor(W, H, fps, quality);
        if (!choice) throw noEncoderError(W, H, fps);
        /* app audio: first AudioData gives rate / channels (needed before the muxer exists) */
        var atrack = opts.audioStream && opts.audioStream.getAudioTracks && opts.audioStream.getAudioTracks()[0];
        var apick = null, firstAD = null;
        if (atrack && typeof window.AudioEncoder === 'function') {
          areader = new window.MediaStreamTrackProcessor({ track: atrack }).readable.getReader();
          var fa = await Promise.race([areader.read(), new Promise(function (r) { setTimeout(function () { r(null); }, 1500); })]);
          if (fa && fa.value) {
            firstAD = fa.value;
            apick = await pickAudioCodec(firstAD.sampleRate, Math.min(2, firstAD.numberOfChannels));
            if (!apick) { warnings.push('no audio encoder on this machine: video without audio'); firstAD.close(); firstAD = null; }
            else if (apick.cand.mux === 'opus') warnings.push('audio Opus: may not open in Premiere/QuickTime');
          } else warnings.push('the audio stream sent no data: video without audio');
        } else if (atrack) warnings.push('audio capture unavailable: video without audio');
        if (stopRequested) { vf0.close(); return (result = { stopped: true }); }
        tgt = await tempTarget(Mux, fail);
        var muxOpts = { target: tgt.target, fastStart: false, firstTimestampBehavior: 'strict', video: { codec: choice.cand.mux, width: W, height: H, frameRate: fps * 1000 } };     /* EXP-23 */
        if (apick) muxOpts.audio = { codec: apick.cand.mux, numberOfChannels: apick.config.numberOfChannels, sampleRate: apick.config.sampleRate };
        var muxer = new Mux.Muxer(muxOpts);
        venc = new window.VideoEncoder({ output: function (c, m) { try { muxer.addVideoChunk(c, tagColour(m, scratchRef)); savedUs = c.timestamp + (c.duration || 0); } catch (e) { fail(e); } }, error: function (e) { fail(e); } });
        venc.configure(choice.config);
        var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
        var cx = cv.getContext('2d', { alpha: false }); cx.imageSmoothingQuality = 'high';
        var frameDur = Math.round(1e6 / fps), lastIdx = -1, lastKey = -fps, frames = 0, dropped = 0, srcFrames = 0, t0us = vf0.timestamp;
        start = t0perf; var lastProg = 0;                /* t = 0 = the first picture; the audio clock is this (the setup time above is padded as silence) */
        var slotTs = function (idx) { return Math.round(idx * 1e6 / fps); };
        var pace = async function () { while (venc.encodeQueueSize > 8 && !err) await pause(2); };
        var stopSlot = Infinity;
        var repeatTo = async function (idxEnd, isFinal) {       /* slots lastIdx+1 … idxEnd-1 repeat the last picture */
          idxEnd = Math.min(idxEnd, stopSlot);
          if (!isFinal && idxEnd - lastIdx - 1 > fps * 2 && venc.encodeQueueSize > 8) {   /* the encoder is far behind: drop the slots, never queue seconds of repeats */
            dropped += idxEnd - lastIdx - 1; lastIdx = idxEnd - 1; return;
          }
          for (var k = lastIdx + 1; k < idxEnd && lastVF && !err; k++) {
            if (stopRequested && !isFinal) break;
            var cl = new window.VideoFrame(lastVF, { timestamp: slotTs(k), duration: frameDur });
            var kf = k - lastKey >= fps; if (kf) lastKey = k;       /* a repeated picture is also a keyframe once a second */
            try { venc.encode(cl, { keyFrame: kf }); } catch (e) { fail(e); break; } finally { cl.close(); }
            lastIdx = k; frames++;
            if ((k & 15) === 0) await pace();
          }
        };
        var onPicture = async function (vf) {
          var idx = Math.max(0, Math.round((vf.timestamp - t0us) / 1e6 * fps));
          srcFrames++;
          if (idx <= lastIdx || idx >= stopSlot) { vf.close(); return; }  /* faster than the grid / after the stop: dropped */
          await repeatTo(idx);
          if (stopRequested) { vf.close(); return; }                     /* stopped while catching up: the final fill continues from lastIdx (no hole) */
          cx.drawImage(vf, 0, 0, W, H); vf.close();
          if (venc.encodeQueueSize > 8) { dropped++; lastIdx = idx; return; }   /* never block the screen: skip the slot */
          var ts = slotTs(idx), fr;
          try { fr = frameOf({ canvas: cv }, W, H, ts, frameDur, scratchRef); } catch (e) { return; }
          var key = idx - lastKey >= fps; if (key) lastKey = idx;
          try { venc.encode(fr, { keyFrame: key }); } catch (e) { fr.close(); fail(e); return; }
          if (lastVF) lastVF.close();
          lastVF = fr; lastIdx = idx; frames++;
          var now = performance.now();
          if (now - lastProg > 500) { lastProg = now; onProgress((now - start) / 1000, { frames: frames, dropped: dropped, width: W, height: H }); }
        };
        /* audio pump (same clock rule as recordLive: pad with silence when the stream lags, drop when it leads) */
        var audioPump = null;
        if (apick) {
          var ach = apick.config.numberOfChannels, asr = apick.config.sampleRate, aFirst = true, written = 0, mixGain = { v: 1 };
          aenc = new window.AudioEncoder({ output: function (c, m) { try { muxer.addAudioChunk(c, aFirst ? m : undefined); aFirst = false; } catch (e) { fail(e); } }, error: function (e) { fail(e, 'the audio encoder of this computer stopped'); } });
          aenc.configure(apick.config);
          var encodePlanes = function (planes, n) {
            var ad = new window.AudioData({ format: 'f32-planar', sampleRate: asr, numberOfFrames: n, numberOfChannels: ach, timestamp: Math.round(written * 1e6 / asr), data: planarData(planes, 0, n) });
            aenc.encode(ad); ad.close(); written += n;
          };
          var take = function (ad) {
            var n = ad.numberOfFrames, planes = takePlanes(ad, ach, mixGain);
            ad.close();
            var due = Math.round((performance.now() - start) / 1000 * asr) - n;
            if (due - written > asr * 0.1) { var gap = due - written, z = []; for (var k = 0; k < ach; k++) z.push(new Float32Array(gap)); encodePlanes(z, gap); }
            if (written - due > asr * 0.25) return;
            encodePlanes(planes, n);
          };
          take(firstAD); firstAD = null;
          audioPump = (async function () {
            while (!stopRequested) {
              var r = await areader.read();
              if (r.done) break;
              if (stopRequested) { r.value.close(); break; }
              take(r.value);
            }
          })().catch(function (e) { if (!stopRequested) fail(e, 'the sound stopped'); });
        }
        /* the picture loop */
        scratchRef.yuv = scratchRef.noYuv ? null : makeYuv(W, H);
        await onPicture(vf0);
        onState('recording', notesOf(warnings));
        while (!stopRequested && !err) {
          var r = await reader.read();                       /* stop / "stop sharing" cancel the reader: this resolves {done} */
          if (!r || r.done || !r.value) break;
          if (stopRequested) { r.value.close(); break; }
          await onPicture(r.value);
        }
        if (!stopAt) stopAt = performance.now();
        var endSec = Math.max(0, (stopAt - start) / 1000);
        stopSlot = Math.round(endSec * fps);
        onState('finishing');
        try { reader.cancel(); } catch (e) { /* */ }
        try { track.stop(); } catch (e) { /* */ }
        if (areader) { try { areader.cancel(); } catch (e) { /* */ } }
        if (audioPump) { try { await audioPump; } catch (e) { /* */ } }
        if (aenc && !broken && typeof encodePlanes === 'function') {          /* the audio ends at the stop too: pad the tail with silence */
          var tail = Math.round(endSec * asr) - written;
          if (tail > asr * 0.02) { var zt = []; for (var zc = 0; zc < ach; zc++) zt.push(new Float32Array(tail)); try { encodePlanes(zt, tail); } catch (e) { /* */ } }
        }
        if (!frames && !broken) throw new Error('no picture was recorded');
        await repeatTo(stopSlot, true);                        /* the screen was still: hold the last picture to the stop */
        await endTake([venc, aenc], broken, fail); venc = aenc = null;
        if (broken && !savedUs) throw new Error(broken.why + (broken.e && broken.e.message ? ' (' + broken.e.message + ')' : '') + ' — nothing was recorded');
        muxer.finalize();
        await closeTake(tgt, broken ? broken.at : endSec);
        if (broken) { endSec = savedUs / 1e6; warnings.unshift('the recording ended by itself at ' + clock(broken.at) + ': ' + broken.why + '. Saved up to there'); }
        /* deliver: temp file → the dialog opened by stop() | download */
        var bytes = 0, savedTo = 'download';
        var pr = pickP ? await pickP : null;
        if (tgt.tmp) {
          await tgt.writable.close(); tgt.writable = null;
          var file = await tgt.tmp.fh.getFile(); bytes = file.size;
          if (pr && pr.handle) {
            /* EXP-04: a chosen place that refuses the file (full or unplugged disk) cost the whole take: it goes to Downloads */
            try {
              var wr = await pr.handle.createWritable();
              await file.stream().pipeTo(wr);
              if (pr.handle.name) filename = pr.handle.name;
              savedTo = 'file';
              tgt.tmp.root.removeEntry(tgt.tmp.name).catch(function () {});
            } catch (e) {
              warnings.push('the chosen place refused the file (' + (diskError(e) !== e ? 'disk full' : (e && e.name) || e) + '): saved to the Downloads folder instead');
              if (typeof pr.handle.remove === 'function') pr.handle.remove().catch(function () {});
            }
          }
          if (savedTo !== 'file') {
            if (pr && pr.cancelled) warnings.push('save dialog cancelled: saved to the Downloads folder instead');
            else if (broken) warnings.push('saved to the Downloads folder');
            downloadBlob(file, filename);
            var tmpRef = tgt.tmp;
            setTimeout(function () { tmpRef.root.removeEntry(tmpRef.name).catch(function () {}); }, 30 * 60 * 1000);   /* the daily sweep (tempTarget) also removes it */
          }
        } else {
          bytes = await saveTarget(tgt, null, filename);
        }
        result = { filename: filename, codec: choice.cand.label + ' (' + choice.cand.codec + ')', audioCodec: apick ? apick.cand.label : 'none',
          width: W, height: H, fps: fps, num: fps, den: 1, frames: frames, dropped: dropped, bytes: bytes,
          seconds: Math.round(endSec * 10) / 10, realtime: true, screen: true, sourceFrames: srcFrames, savedTo: savedTo,
          colour: colourLabel(scratchRef, warnings), warnings: warnings, notes: notesOf(warnings) };
        if (broken) result.broken = { at: Math.round(broken.at * 10) / 10, why: broken.why };
        ok = true;
        return result;
      } catch (e) {
        result = { error: (e && e.message) || String(e), warnings: warnings };
        return result;
      } finally {
        if (lastVF) { try { lastVF.close(); } catch (e) { /* */ } }
        if (scratchRef.yuv) scratchRef.yuv.destroy();
        if (venc) { try { venc.close(); } catch (e) { /* */ } }
        if (aenc) { try { aenc.close(); } catch (e) { /* */ } }
        if (reader) { try { reader.cancel(); } catch (e) { /* */ } }
        if (areader) { try { areader.cancel(); } catch (e) { /* */ } }
        if (track) { try { track.stop(); } catch (e) { /* */ } }
        if (tgt && tgt.writable) { try { await tgt.writable.abort(); } catch (e) { /* */ } }
        if (!ok && tgt && tgt.tmp) { tgt.tmp.root.removeEntry(tgt.tmp.name).catch(function () {}); }
        free();
        window.__synExportLast = result;
      }
    })();
    return {
      /* userGesture:false (internal / no click) → no save dialog, <a download> */
      stop: function (userGesture) {
        if (!stopRequested) { if (userGesture !== false) startPicker(); markStop(); }
        return done;
      },
      done: done
    };
  }

  /* ───────────────────────── webcam at the camera's NATIVE resolution ─────────────────────────
     The effects ask for 1280×720; with a 1080p / 4K webcam the file then comes out 720p. attach() installs,
     ONCE per window, a wrapper over navigator.mediaDevices.getUserMedia: a call that asks for VIDEO has its
     width / height (any form: number, {ideal}, {min,max,exact}…) replaced by ideals of 3840 × 2160, and gets
     frameRate ideal 30 when it names none. The browser then picks the closest mode the camera really has,
     i.e. its highest. deviceId / facingMode / aspectRatio / audio and everything else are kept; audio-only
     calls are not touched. (Original constraints stay in window.__synGumLast.asked, what was sent in .sent.) */
  function installNativeCamera() {
    var md = navigator.mediaDevices;
    if (!md || typeof md.getUserMedia !== 'function' || md.__synNativeCam) return;
    var orig = md.getUserMedia.bind(md);
    md.getUserMedia = function (c) {
      var sent = c;
      try {
        if (c && c.video) {
          var v = c.video === true ? {} : Object.assign({}, c.video);
          v.width = { ideal: 3840 };
          v.height = { ideal: 2160 };
          if (v.frameRate === undefined) v.frameRate = { ideal: 30 };
          sent = Object.assign({}, c, { video: v });
        }
      } catch (e) { sent = c; }
      window.__synGumLast = { asked: c, sent: sent };
      return orig(sent);
    };
    md.__synNativeCam = true;
  }

  /* ───────────────────────── offline AnalyserNode stand-in ─────────────────────────
     SynExport.offlineAnalyser({ file | audioBuffer, fftSize=2048, smoothingTimeConstant=0.8,
       minDecibels=-100, maxDecibels=-30, sampleRate=48000 }) → Promise<analyser>
     Pass sampleRate = the effect's own AudioContext.sampleRate so bin k means the same Hz as live
     (an AnalyserNode's bin width is sampleRate / fftSize).
     During an offline render the <video> is paused and seeked, so a real AnalyserNode hears nothing.
     This one reads the file's own decoded audio (48 kHz, cached with render()), mixed down to mono the
     way Web Audio does, and follows the Web Audio spec maths: Blackman window, |X[k]|/N, smoothing
     τ·prev + (1−τ)·now, 20·log10, byte = ⌊255/(max−min)·(dB−min)⌋, time domain byte = ⌊128·(1+x)⌋.
       analyser.setTime(tSec)  → the window is the fftSize samples ENDING at tSec. Each setTime (in
                                 increasing order, e.g. once per rendered frame) is one "analysis
                                 step": the first frequency read after it applies smoothing once.
       frequencyBinCount, fftSize, smoothingTimeConstant, minDecibels, maxDecibels, sampleRate, duration
       getByteFrequencyData / getFloatFrequencyData / getByteTimeDomainData / getFloatTimeDomainData
       connect() / disconnect(): no-ops (drop-in for code that wires the node).
     No audio in the source → an analyser of silence (bytes 0 / dB −Infinity / time domain 128). */
  var fftCache = {};
  function fftTables(N) {
    if (fftCache[N]) return fftCache[N];
    var rev = new Uint32Array(N), bits = Math.round(Math.log2(N));
    for (var i = 0; i < N; i++) { var r = 0, x = i; for (var b = 0; b < bits; b++) { r = (r << 1) | (x & 1); x >>= 1; } rev[i] = r; }
    var cos = new Float64Array(N / 2), sin = new Float64Array(N / 2);
    for (var k = 0; k < N / 2; k++) { cos[k] = Math.cos(2 * Math.PI * k / N); sin[k] = -Math.sin(2 * Math.PI * k / N); }
    var win = new Float64Array(N);
    for (var n = 0; n < N; n++) win[n] = 0.42 - 0.5 * Math.cos(2 * Math.PI * n / N) + 0.08 * Math.cos(4 * Math.PI * n / N);
    return (fftCache[N] = { rev: rev, cos: cos, sin: sin, win: win });
  }
  function fftMag(input, N, out) {           /* out[k] = |FFT(input·blackman)[k]| / N, k < N/2 */
    var T = fftTables(N), re = new Float64Array(N), im = new Float64Array(N);
    for (var i = 0; i < N; i++) re[T.rev[i]] = input[i] * T.win[i];
    for (var size = 2; size <= N; size <<= 1) {
      var half = size >> 1, step = N / size;
      for (var s = 0; s < N; s += size) for (var j = 0; j < half; j++) {
        var c = T.cos[j * step], sn = T.sin[j * step], a = s + j, b = a + half;
        var tr = re[b] * c - im[b] * sn, ti = re[b] * sn + im[b] * c;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
    for (var k = 0; k < N / 2; k++) out[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]) / N;
  }
  function monoMix(ab) {
    if (!ab) return new Float32Array(0);
    var n = ab.length, ch = ab.numberOfChannels, m = new Float32Array(n), c = [];
    for (var i = 0; i < ch; i++) c.push(ab.getChannelData(i));
    if (ch === 1) m.set(c[0]);
    else if (ch === 2) for (var a = 0; a < n; a++) m[a] = 0.5 * (c[0][a] + c[1][a]);
    else if (ch === 4) for (var b = 0; b < n; b++) m[b] = 0.25 * (c[0][b] + c[1][b] + c[2][b] + c[3][b]);
    else if (ch === 6) for (var d = 0; d < n; d++) m[d] = Math.SQRT1_2 * (c[0][d] + c[1][d]) + c[2][d] + 0.5 * (c[4][d] + c[5][d]);
    else for (var e = 0; e < n; e++) { var s2 = 0; for (var k = 0; k < ch; k++) s2 += c[k][e]; m[e] = s2 / ch; }
    return m;
  }
  async function offlineAnalyser(o) {
    o = o || {};
    var of = o.audioBuffer ? null : await Promise.resolve(o.file), ab = o.audioBuffer || (of ? await decodeFileAudio(of, o.sampleRate) : null);
    if (!ab && of && of.size > LIMITS.decode && window.SynNotice) window.SynNotice.show('This clip is over 2 GB: the effect cannot react to its sound in the export', 8000);   /* EXP-10 */
    if (hourOnly(of, ab) && window.SynNotice) window.SynNotice.show('This clip is over 2 GB: the effect reacts to the first hour of its sound', 8000);
    var sr = ab ? ab.sampleRate : (o.sampleRate || 48000), mono = monoMix(ab);
    var N = o.fftSize || 2048;
    if (!(N >= 32 && N <= 32768 && (N & (N - 1)) === 0)) throw new Error('offlineAnalyser: fftSize must be a power of two in 32…32768');
    var an = {
      fftSize: N, frequencyBinCount: N / 2, sampleRate: sr, duration: mono.length / sr,
      smoothingTimeConstant: o.smoothingTimeConstant === undefined ? 0.8 : o.smoothingTimeConstant,
      minDecibels: o.minDecibels === undefined ? -100 : o.minDecibels,
      maxDecibels: o.maxDecibels === undefined ? -30 : o.maxDecibels,
      connect: function () {}, disconnect: function () {}
    };
    var end = 0, dirty = true, td = new Float32Array(N), mag = new Float64Array(N / 2), smooth = new Float64Array(N / 2);
    function fillTime() {
      var s0 = end - N;
      for (var i = 0; i < N; i++) { var j = s0 + i; td[i] = j >= 0 && j < mono.length ? mono[j] : 0; }
    }
    function analyse() {                       /* once per setTime: the spec's "current frequency data" */
      if (!dirty) return;
      dirty = false;
      if (an.fftSize !== N) throw new Error('offlineAnalyser: fftSize is fixed at creation');
      fillTime(); fftMag(td, N, mag);
      var tau = Math.min(1, Math.max(0, an.smoothingTimeConstant));
      for (var k = 0; k < N / 2; k++) { var v = tau * smooth[k] + (1 - tau) * mag[k]; smooth[k] = isFinite(v) ? v : 0; }
    }
    an.setTime = function (t) { end = Math.max(0, Math.round(t * sr)); dirty = true; };
    an.getTime = function () { return end / sr; };
    an.getFloatFrequencyData = function (arr) {
      analyse();
      for (var k = 0; k < Math.min(arr.length, N / 2); k++) arr[k] = 20 * Math.log10(smooth[k]);
    };
    an.getByteFrequencyData = function (arr) {
      analyse();
      var lo = an.minDecibels, rng = an.maxDecibels - an.minDecibels;
      for (var k = 0; k < Math.min(arr.length, N / 2); k++) {
        var db = 20 * Math.log10(smooth[k]), b = Math.floor(255 / rng * (db - lo));
        arr[k] = b > 255 ? 255 : (b > 0 ? b : 0);
      }
    };
    an.getFloatTimeDomainData = function (arr) { fillTime(); for (var i = 0; i < Math.min(arr.length, N); i++) arr[i] = td[i]; };
    an.getByteTimeDomainData = function (arr) {
      fillTime();
      for (var i = 0; i < Math.min(arr.length, N); i++) { var b = Math.floor(128 * (1 + td[i])); arr[i] = b > 255 ? 255 : (b > 0 ? b : 0); }
    };
    return an;
  }

  /* ───────────────────────── quality store + the shared EXPORT panel ─────────────────────────
     The QUALITY slider of the EXPORT panel (syn-panel.js) is remembered in localStorage 'syntech.export.q' (0…100,
     default 100). First read without it: the old 'syntech.export.quality' is migrated (master → 100, high → 60; the old
     key is left for the Lab). syn-panel.js is loaded on demand by attach() (here and in SynStill.attach), resolved next
     to this script, and mounts once per page (docs/workflow/13-EXPORT-PANEL.md §2). */
  var Q_KEY = 'syntech.export.q', Q_OLD = 'syntech.export.quality';
  function storedQuality() {
    try {
      var v = localStorage.getItem(Q_KEY);
      if (v !== null && v !== '' && isFinite(Number(v))) return normQuality(Number(v));
      var q = localStorage.getItem(Q_OLD) === 'high' ? 60 : 100;
      localStorage.setItem(Q_KEY, String(q));
      return q;
    } catch (e) { return 100; }
  }
  function currentQuality() {
    var P = window.SynPanel;
    if (P && typeof P.quality === 'function') { try { return normQuality(P.quality()); } catch (e) { /* */ } }
    return storedQuality();
  }
  /* queue a controller for the panel and load syn-panel.js once (shared with syn-still.js through window globals) */
  function registerPanel(kind, ctl, cfg, src) {
    (window.__synPanelQ = window.__synPanelQ || []).push({ kind: kind, ctl: ctl, cfg: cfg });
    if (window.SynPanel && typeof window.SynPanel._drain === 'function') { window.SynPanel._drain(); return; }
    if (window.__synPanelLoading) return;
    window.__synPanelLoading = true;
    var s = document.createElement('script');
    s.src = src ? new URL('syn-panel.js', src).href : '../shared/syn-panel.js';
    s.onerror = function () { window.__synPanelLoading = false; console.warn('syn-panel.js could not be loaded: the old Export controls stay'); };
    (document.head || document.documentElement).appendChild(s);
  }

  /* ───────────────────────── attach(): the per-effect glue in one call ─────────────────────────
     SynExport.attach({
       label,                       // 'ANAMORPHIC' (file names, messages)
       recBtnId,                    // the effect's REC button: intercepted (capture phase) — video file → offline
                                    //   render, live source → recordLive. The effect's own handler never runs.
       renderBtnId, qualityId, statusId,   // RENDER MP4 button, quality select / [data-q] buttons, status line
       toast(msg, ms),              // the effect's own toast
       hasVideoFile(), hasLiveSource(), getVideo(), getFile() → Blob|Promise<Blob>, sourceName(),
       beforeRender(), getFrame(i, t), afterRender(result),      // see the ADAPTER CONTRACT above
       getLiveCanvas() → canvas | {canvas,sx,sy,sw,sh}, getLiveAudio() → MediaStream|null, liveFps(),
       beforeLive(), afterLive(),   // e.g. full-resolution canvas while recording live
       recUi: { start(kind), progress(kind, pct|sec), stop(kind) },   // the effect's REC visuals
       passThroughRec()             // true → let the click reach the effect's own handler
     }) → controller {
       busy(), stop(), quality() → 0…100,
       exportMp4()   toggle — EXPORT MP4 of the panel: video file → offline render(); photo (linked SynStill config,
                     see linkStill) → offline "animated photo" (renderSequence, SynFx 'lab' frames at targetSize(photo),
                     i.e. ≥ 1920 on the long side, 30 fps, open-ended: second call = stop); live source (webcam / Lab
                     stream) → recordLive;
       recVideo()    toggle — REC VIDEO (was "REC SCREEN" until 2026-11-28): ALWAYS realtime recordLive of what the effect
                     shows (only the video, region / band, no bars), for ANY source; a video file plays from where it is
                     (started if paused) and its own audio is recorded (HTMLMediaElement.captureStream) when
                     cfg.getLiveAudio() gives none;
       recScreen()   toggle — REC SCREEN: the WHOLE SCREEN like QuickTime (recordScreen, native screen size, mouse visible),
                     with the same app audio as REC VIDEO, no microphone. A video file plays from where it is. The button
                     lights only once the screen is really being captured (picker cancelled / denied → toast, nothing lit);
       linkStill(stillCfg)   the SynStill.attach config of the same page (hasStill / getStillFile / sourceName);
       onState(fn)   fn({owner:'mp4'|'video'|'screen'|null, text}) on every change: the running job's button + the text to show
                     inside it ("■ STOP 42%", "■ STOP 0:12", "WRITING…"); owner null = idle;
       source()      → {kind:'video'|'photo'|'live'|'none', video} — what the panel buttons will act on;
       notify(msg, ms)       the effect's toast
     }
     The controller is handed to SynPanel (syn-panel.js, loaded on demand) unless cfg.panel === false.
     Tests: window.__synExportNoPicker = true → no save dialog, <a download>. */
  function attach(cfg) {
    installNativeCamera();
    if (isSupported() && !window.__synWarmed) { window.__synWarmed = true; setTimeout(function () {
      warmup(1920, 1080, 30).then(function () { return warmup(1920, 1080, 60); }).then(function () {
        /* REC SCREEN records the screen at its native size: warm that encoder search too (REC SCREEN start-up), never upscaled */
        try {
          var sc = window.screen, dpr = window.devicePixelRatio || 1;
          var sw = even((sc.width || 1920) * dpr), sh = even((sc.height || 1080) * dpr), st = storedQuality();
          if (!(sw === 1920 && sh === 1080)) return encoderFor(sw, sh, 60, st).then(function () { return encoderFor(sw, sh, 30, st); });
        } catch (e) { /* */ }
      }).catch(function () { /* */ });
    }, 2500); }
    var $ = function (id) { return id ? document.getElementById(id) : null; };
    var rawToast = typeof cfg.toast === 'function' ? cfg.toast : function () {};
    /* through the panel: when the effect's toast is not visible (hidden status line) the panel shows its own */
    var toast = function (m, ms) { var P = window.SynPanel; if (P && typeof P.toastVia === 'function') P.toastVia(rawToast, m, ms); else rawToast(m, ms); };
    var ui = cfg.recUi || {};
    var job = null;               /* {kind:'render'|'live'|'seq'|'screen', owner:'mp4'|'video'|'screen', ac?, ctl?, lit?} */
    var label = cfg.label || 'VFX';
    var renderBtn = $(cfg.renderBtnId), renderLabel = renderBtn ? renderBtn.textContent : 'RENDER MP4';
    var qKey = Q_OLD;
    var stillCfg = null, stateFns = [];

    /* quality control: <select> or [data-q] buttons (.on = selected) — the OLD control (hidden once the panel mounts) */
    var qEl = $(cfg.qualityId);
    function setQ(q) {
      if (!qEl) return;
      if (qEl.tagName === 'SELECT') qEl.value = q;
      else qEl.querySelectorAll('[data-q]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-q') === q); });
      try { localStorage.setItem(qKey, q); } catch (e) { /* */ }
    }
    function oldQ() {
      if (!qEl) return 'master';
      if (qEl.tagName === 'SELECT') return qEl.value === 'high' ? 'high' : 'master';
      var on = qEl.querySelector('[data-q].on');
      return on && on.getAttribute('data-q') === 'high' ? 'high' : 'master';
    }
    /* 0…100: the panel's slider when it is there, else the stored value */
    function getQ() { return window.SynPanel ? currentQuality() : (qEl ? normQuality(oldQ()) : storedQuality()); }
    if (qEl) {
      if (qEl.tagName === 'SELECT') qEl.addEventListener('change', function () { setQ(oldQ()); });
      else qEl.addEventListener('click', function (e) { var b = e.target.closest('[data-q]'); if (b && !job) setQ(b.getAttribute('data-q')); });
      var saved = null; try { saved = localStorage.getItem(qKey); } catch (e) { /* */ }
      setQ(saved === 'high' ? 'high' : 'master');
    }
    function status(t) { var s = $(cfg.statusId); if (s) s.textContent = t; }
    function base(name) { return safeName(name); }
    function noPicker() { return window.__synExportNoPicker === true; }
    function setBusy(b) { window.__synExportBusy = b; }
    function call(fn) { if (typeof fn === 'function') { try { return fn.apply(null, [].slice.call(arguments, 1)); } catch (e) { console.error(e); } } }
    function fmtT(s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
    function panelOn() { return stateFns.length > 0; }
    function emit(text) {
      var shown = job && job.lit !== false;          /* REC SCREEN is not lit while the picker is open */
      var st = { owner: shown ? job.owner : null, text: shown ? (text || null) : null };
      stateFns.forEach(function (fn) { try { fn(st); } catch (e) { console.error(e); } });
    }
    function qLabel(q) { return 'Q' + q; }
    function notice(t, ms) { if (window.SynNotice) window.SynNotice.show(t, ms); else toast(t, ms || 8000); }

    function describe(r) {                                /* EXP-12: a file without sound says so (a photo has none) */
      return r.width + '×' + r.height + ' · ' + (Math.round(r.fps * 1000) / 1000) + ' fps · ' + r.frames + ' fr · ' +
        String(r.codec).split(' (')[0] + (r.audioCodec && r.audioCodec !== 'none' ? ' + ' + r.audioCodec.split(' ')[0] : r.sequence ? '' : ' (no audio)') +
        ' · ' + (r.bytes / 1048576).toFixed(1) + ' MB';
    }
    function report(r, kind) {
      if (!r) return;
      var what = kind === 'screen' ? 'REC SCREEN' : kind === 'live' ? 'REC' : kind === 'seq' ? 'EXPORT' : 'RENDER';
      if (kind === 'screen' && r.stopped && r.cancelled) { status('Screen recording cancelled'); toast('◯ REC SCREEN cancelled or not allowed — nothing recorded', 3200); return; }
      if (r.error) { status('✕ ' + r.error); toast('⚠ ' + what + ': ' + r.error, 6000); return; }
      if (r.stopped) { status(r.cancelled ? 'Cancelled — nothing saved' : 'Stopped — nothing saved'); toast(r.cancelled ? '◯ Cancelled' : '■ Stopped — nothing saved', 2400); return; }
      var w = r.notes || [];                                /* SYNTECH-FIX (2026-12-23, EXP-22): "saved to the Downloads folder" was filtered out */
      status((r.broken ? '⚠ ' : '✓ ') + describe(r) + (w.length ? ' — ' + w.join('; ') : ''));
      if (r.broken) { toast('⚠ ' + what + ': ' + w[0], 9000); return; }
      toast('⬇ ' + what + ' MP4 — ' + describe(r) + (w.length ? ' — ' + w[0] : ''), 5000);
    }

    /* ── what the panel acts on ── */
    function hasPhoto() { return !!(stillCfg && call(stillCfg.hasStill)); }
    function source() {
      var v = call(cfg.getVideo) || null;
      if (hasPhoto()) return { kind: 'photo', video: null };
      if (call(cfg.hasVideoFile)) return { kind: 'video', video: v };
      if (call(cfg.hasLiveSource) === false) return { kind: 'none', video: null };
      return { kind: 'live', video: v };
    }

    function startRender(owner) {
      var v = cfg.getVideo(), ac = new AbortController(), q = getQ(), lastToast = 0;
      job = { kind: 'render', owner: owner || 'mp4', ac: ac };
      setBusy(true);
      if (renderBtn) renderBtn.textContent = '■ STOP 0%';
      call(ui.start, 'render');
      emit('■ STOP 0%');
      status('Preparing Q' + q + ' render…');
      var p = render({
        video: v, file: cfg.getFile(), quality: q, signal: ac.signal, useFilePicker: !noPicker(),
        filename: base(call(cfg.sourceName)) + '_' + label + '_' + qLabel(q) + '.mp4', onNotice: notice,
        prepare: function () { return cfg.beforeRender && cfg.beforeRender(); },
        getFrame: cfg.getFrame,
        finish: function (r) { return cfg.afterRender && cfg.afterRender(r); },
        onProgress: function (i, total, phase, info) {
          if (phase !== 'render') {
            status(phase === 'audio' ? 'Decoding audio…' : phase === 'finalize' ? 'Writing MP4…' : 'Reading source…');
            if (phase === 'finalize') emit('WRITING…');
            return;
          }
          var pct = Math.floor(i / total * 100);
          if (renderBtn) renderBtn.textContent = '■ STOP ' + pct + '%';
          call(ui.progress, 'render', pct);
          emit('■ STOP ' + pct + '%');
          status('Rendering ' + i + '/' + total + ' · ' + info.width + '×' + info.height + ' · ' + info.speed.toFixed(1) + ' fr/s · ETA ' + fmtT(info.eta));
          var now = performance.now();
          if (!panelOn() && now - lastToast > 1000) { lastToast = now; toast('● RENDER ' + pct + '% — ' + i + '/' + total, 1600); }
        }
      });
      p.then(function (r) {
        job = null; setBusy(false);
        if (renderBtn) renderBtn.textContent = renderLabel;
        call(ui.stop, 'render');
        emit(null);
        report(r, 'render');
      });
    }

    /* REC SCREEN of a video file: the playing element's own audio (also when the effect routes it through Web Audio:
       captureStream taps the element, playback is not muted). → {stream, tracks} | null */
    function videoAudio() {
      var v = call(cfg.getVideo);
      if (!v) return null;
      try {
        var cs = typeof v.captureStream === 'function' ? v.captureStream() : (typeof v.mozCaptureStream === 'function' ? v.mozCaptureStream() : null);
        if (!cs) return null;
        cs.getVideoTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* */ } });
        var at = cs.getAudioTracks();
        return at.length ? { stream: new MediaStream(at), tracks: at } : null;
      } catch (e) { return null; }
    }
    /* the app's audio for a take: cfg.getLiveAudio(), else (video file, withVideo) the playing element's own audio.
       Also what REC SCREEN records. → {as: MediaStream|null, own: {tracks}|null, isVideo}. Runs cfg.beforeLive first
       (not for REC SCREEN, noBefore: that take records the whole screen and must not resize / reset the visible effect). */
    function prepTake(withVideo, noBefore) {
      var isVideo = !!(withVideo && call(cfg.hasVideoFile)), own = null;
      if (!noBefore) call(cfg.beforeLive);          /* first, as before: some effects size their canvas / audio tap here */
      var as = call(cfg.getLiveAudio) || null;
      if (as && !(as.getAudioTracks && as.getAudioTracks().length)) as = null;
      if (isVideo) {
        var v = call(cfg.getVideo);
        if (v && v.paused) { try { var pp = v.play(); if (pp && pp.catch) pp.catch(function () {}); } catch (e) { /* */ } }
        if (!as) { own = videoAudio(); if (own) as = own.stream; }
      }
      return { as: as, own: own, isVideo: isVideo };
    }
    /* opts.video: REC VIDEO (any source; a video file plays and gives its audio). Without it: the live REC of
       webcam / image / Lab stream (old REC button, EXPORT MP4 of a live source). */
    function startLive(owner, opts) {
      opts = opts || {};
      var q = getQ(), pt = prepTake(!!opts.video), isVideo = pt.isVideo, own = pt.own, as = pt.as;
      /* frame rate: a video file records at its own rate (≤ 60), a live source at its track's (liveFps) */
      var fps = isVideo ? Promise.resolve(cfg.getFile && cfg.getFile()).then(function (b) { return b ? probeFps(b, null) : null; })
        /* SYNTECH-FIX (2026-12-23, EXP-14): a rate that cannot be read ("default" = 30) halved a 60 fps clip */
        .then(function (r) { return r && r.fps > 0 && r.source !== 'default' ? Math.min(60, r.fps) : 60; }).catch(function () { return 60; }) : (call(cfg.liveFps) || 60);
      var t0l = 0;
      var ctl = recordLive({
        getCanvas: cfg.getLiveCanvas, fps: fps, audioStream: as, quality: q,
        useFilePicker: !noPicker(), filename: base(call(cfg.sourceName) || 'live') + '_' + label + '_REC' + (opts.video ? '_VIDEO' : '') + '.mp4', onNotice: notice,
        /* SYNTECH-FIX (2026-12-23, EXP-15): the clock started at the click, before the save dialog and the reading of the clip. EXP-19: no sound is said now */
        onState: function (s, w) { t0l = performance.now(); if (w && w.length) toast('⚠ ' + w[0], 5000); },
        onProgress: function (sec, info) {
          call(ui.progress, 'live', sec);
          status('● REC ' + fmtT(sec) + ' · ' + info.width + '×' + info.height + ' · ' + info.frames + ' fr' + (info.dropped ? ' (' + info.dropped + ' dropped)' : ''));
        }
      });
      job = { kind: 'live', owner: owner || 'video', ctl: ctl, stopped: false };
      setBusy(true);
      call(ui.start, 'live');
      emit('■ STOP 0:00');
      status('● REC — MP4');
      /* the button's clock: wall time since the first recorded picture (the encoder's own progress comes only every 15 frames) */
      var tickL = setInterval(function () { if (t0l && job && job.kind === 'live' && !job.stopped) emit('■ STOP ' + fmtT((performance.now() - t0l) / 1000)); }, 500);
      ctl.done.then(function (r) {
        clearInterval(tickL);
        if (own) own.tracks.forEach(function (t) { try { t.stop(); } catch (e) { /* */ } });
        job = null; setBusy(false);
        call(cfg.afterLive);
        call(ui.stop, 'live');
        emit(null);
        report(r, 'live');
      });
    }

    /* REC SCREEN: the whole screen (recordScreen). The click only asks for the screen; the job is "lit" once the first
       picture is there. The app's audio is the same as REC VIDEO's. */
    function startScreen(owner) {
      var q = getQ(), pt = prepTake(true, true), own = pt.own, tickS = 0, t0s = 0;
      var ctl = recordScreen({
        audioStream: pt.as, quality: q, useFilePicker: !noPicker(),
        filename: base(call(cfg.sourceName) || 'screen') + '_' + label + '_SCREEN.mp4',
        onState: function (s, w) {
          if (s === 'recording') {
            if (!job) return;
            if (w && w.length) toast('⚠ ' + w[0], 5000);                              /* EXP-19 */
            job.lit = true; t0s = performance.now(); call(ui.start, 'live'); emit('■ STOP 0:00');
            tickS = setInterval(function () { if (job && job.kind === 'screen' && !job.stopped) emit('■ STOP ' + fmtT((performance.now() - t0s) / 1000)); }, 500);
          } else if (s === 'finishing' && job) { job.stopped = true; emit('WRITING…'); }
        },
        onProgress: function (sec, info) { status('● REC SCREEN ' + fmtT(sec) + ' · ' + info.width + '×' + info.height + ' · ' + info.frames + ' fr' + (info.dropped ? ' (' + info.dropped + ' dropped)' : '')); }
      });
      job = { kind: 'screen', owner: owner || 'screen', ctl: ctl, stopped: false, lit: false };
      setBusy(true);
      status('Choose the screen to record…');
      ctl.done.then(function (r) {
        clearInterval(tickS);
        if (own) own.tracks.forEach(function (t) { try { t.stop(); } catch (e) { /* */ } });
        /* no afterLive (beforeLive was not called): release the app-audio tap another way */
        call(cfg.releaseLiveAudio);
        if (pt.as && !own) { try { pt.as.getTracks().forEach(function (t) { t.stop(); }); } catch (e) { /* */ } }
        var wasLit = job && job.lit;
        job = null; setBusy(false);
        if (wasLit) call(ui.stop, 'live');
        emit(null);
        report(r, 'screen');
      });
    }

    /* EXPORT MP4 of a PHOTO: an "animated photo", offline, frame by frame (renderSequence): SynFx 'lab' frames of the
       photo at its NATIVE size, 30 fps; the first click starts (save dialog inside the click), the second stops —
       length = wall time between frame 0 and the stop (never faster than realtime; a slow machine completes the
       missing frames after the stop). SynFx.end() always runs (the effect restores its preview). */
    function drawable(src) {
      return (async function () {
        if (!src) return null;
        var img = src, own = false;
        if (src instanceof Blob) { img = await createImageBitmap(src); own = true; }
        else if (typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement && !src.complete) await src.decode();
        var w = img.naturalWidth || img.videoWidth || img.width, h = img.naturalHeight || img.videoHeight || img.height;
        if (!(w > 0 && h > 0)) return null;
        var c = document.createElement('canvas'); c.width = w; c.height = h;   /* native size, alpha kept (the effect flattens) */
        if (c.width !== w || c.height !== h) throw new Error('could not allocate a ' + w + '×' + h + ' canvas');
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        if (own && img.close) img.close();
        return c;
      })();
    }
    function startPhoto(owner) {
      var fx = window.SynFx;
      if (!fx || typeof fx.begin !== 'function') { toast('⚠ EXPORT MP4: this effect has no offline frame renderer (SynFx)', 4000); return; }
      var srcRef = call(stillCfg.getStillFile), pic = null, begun = false, t0w = 0;
      var name = base(call(stillCfg.sourceName) || 'photo');
      var ctl = renderSequence({
        fps: 30, frames: null, quality: getQ(), useFilePicker: !noPicker(),
        filename: name + '_' + label + '_' + qLabel(getQ()) + '.mp4', onNotice: notice,
        prepare: async function () {
          t0w = performance.now();
          pic = await drawable(srcRef);
          if (!pic) throw new Error('the photo could not be read');
          /* several effects refuse SynFx.begin while "an export runs" (their own guard reads __synExportBusy / this
             controller's busy()): this job IS the export that begins, so the guard is lowered for the call only */
          job.inBegin = true; window.__synExportBusy = false;
          var tp = targetSize(pic.width, pic.height);        /* ≥ 1920 on the long side: the effect draws at the final size */
          try { await fx.begin({ mode: 'lab', width: tp.w, height: tp.h, fps: 30 }); }
          finally { if (job) job.inBegin = false; window.__synExportBusy = true; }
          begun = true;
        },
        getFrame: function (i, t) { return fx.frame(pic, i, t); },
        finish: async function () {
          if (begun) { try { await fx.end(); } catch (e) { console.error(e); } }
          if (pic) pic.width = 0;
        },
        onProgress: function (n, total, phase, info) {
          if (phase === 'finalize') { emit('WRITING…'); return; }
          if (phase !== 'render') return;
          if (info.target) emit('WRITING ' + Math.min(100, Math.floor(n / info.target * 100)) + '%');
          else emit('■ STOP ' + fmtT(info.elapsed));
          status('Rendering ' + n + ' fr · ' + info.width + '×' + info.height + ' · ' + info.speed.toFixed(1) + ' fr/s');
        }
      });
      job = { kind: 'seq', owner: owner || 'mp4', ctl: ctl, stopped: false };
      setBusy(true);
      call(ui.start, 'live');
      emit('■ STOP 0:00');
      /* the button shows the elapsed time even while the machine catches up */
      var tick = setInterval(function () { if (job && job.kind === 'seq' && !job.stopped && t0w) emit('■ STOP ' + fmtT((performance.now() - t0w) / 1000)); }, 500);
      ctl.done.then(function (r) {
        clearInterval(tick);
        job = null; setBusy(false);
        call(ui.stop, 'live');
        emit(null);
        report(r, 'seq');
      });
    }

    function stop() {
      if (!job) return;
      if (job.kind === 'render') { job.ac.abort(); status('Stopping…'); }
      else if (job.kind === 'screen') { if (job.lit) { job.stopped = true; emit('WRITING…'); } job.ctl.stop(job.lit); }   /* inside the click: the save dialog */
      else if (job.kind === 'seq') { job.stopped = true; emit('WRITING…'); job.ctl.stop(); }
      else { job.stopped = true; emit('WRITING…'); job.ctl.stop(); }
    }

    function stillBusy() { if (window.__synStillBusy) { toast('PNG / JPEG / PDF export in progress — wait a moment', 2500); return true; } return false; }
    function noCodecs() { if (!isSupported()) { toast('⚠ MP4 export needs WebCodecs (Chrome / Edge)', 3500); return true; } return false; }
    if (renderBtn) renderBtn.addEventListener('click', function () {
      if (job) { stop(); return; }
      if (stillBusy()) return;
      if (!call(cfg.hasVideoFile)) { toast('RENDER needs a video file — use REC for live sources', 3000); return; }
      if (!isSupported()) { toast('⚠ RENDER needs WebCodecs (Chrome / Edge)', 3500); return; }
      startRender('mp4');
    });
    if (cfg.recBtnId) document.addEventListener('click', function (e) {
      var b = e.target && e.target.closest ? e.target.closest('#' + cfg.recBtnId) : null;
      if (!b) return;
      if (!job && call(cfg.passThroughRec)) return;
      e.stopImmediatePropagation(); e.preventDefault();
      if (job) { stop(); return; }
      if (stillBusy()) return;
      if (call(cfg.hasVideoFile)) { if (!isSupported()) { toast('⚠ RENDER needs WebCodecs (Chrome / Edge)', 3500); return; } startRender('mp4'); }
      else if (call(cfg.hasLiveSource) === false) toast('◯ No active source', 2000);
      else startLive('video');
    }, true);

    /* ── the panel's three VIDEO buttons: REC VIDEO · REC SCREEN · EXPORT MP4 ── */
    function other(mine) {
      var n = { mp4: 'EXPORT MP4', video: 'REC VIDEO', screen: 'REC SCREEN' };
      toast(n[job.owner] + ' is running — stop it first', 2400);
    }
    function exportMp4() {
      if (job) { if (job.owner === 'mp4') stop(); else other(); return; }
      if (window.__synExportBusy) { toast('another export is running — stop it or wait', 2500); return; }
      if (stillBusy() || noCodecs()) return;
      var k = source().kind;
      if (k === 'photo') startPhoto('mp4');
      else if (k === 'video') startRender('mp4');
      else if (k === 'live') startLive('mp4');
      else toast('◯ No active source', 2000);
    }
    function recVideo() {
      if (job) { if (job.owner === 'video') stop(); else other(); return; }
      if (window.__synExportBusy) { toast('another export is running — stop it or wait', 2500); return; }
      if (stillBusy() || noCodecs()) return;
      if (source().kind === 'none') { toast('◯ No active source', 2000); return; }
      startLive('video', { video: true });
    }
    function recScreen() {
      if (job) { if (job.owner === 'screen') stop(); else other(); return; }
      if (window.__synExportBusy) { toast('another export is running — stop it or wait', 2500); return; }
      if (stillBusy() || noCodecs()) return;
      startScreen('screen');
    }

    var ctlApi = {
      busy: function () { return !!job && !job.inBegin; }, stop: stop, quality: getQ,
      exportMp4: exportMp4, recVideo: recVideo, recScreen: recScreen, source: source,
      linkStill: function (c) { stillCfg = c || null; },
      onState: function (fn) { if (typeof fn === 'function') stateFns.push(fn); },
      owner: function () { return job ? job.owner : null; },
      notify: function (m, ms) { toast(m, ms); },
      label: label, renderBtn: renderBtn, cfg: cfg
    };
    if (cfg.panel !== false && renderBtn) registerPanel('export', ctlApi, cfg, SELF_SRC);
    return ctlApi;
  }

  window.SynExport = { isSupported: isSupported, probeFps: probeFps, render: render, renderSequence: renderSequence, recordLive: recordLive, recordScreen: recordScreen, attach: attach,
    targetSize: targetSize, minLong: MIN_LONG, warmup: warmup, normQuality: normQuality, bitrateFor: bitrateFor, storedQuality: storedQuality,
    offlineAnalyser: offlineAnalyser, decodeFileAudio: decodeFileAudio, _probeAacCopy: probeAacCopy, _makeYuv: makeYuv,
    hold: hold, lossWatch: lossWatch, safeName: safeName, _gone: gone, _limits: LIMITS, _mixdown: mixdown, _probeSoundTrack: probeSoundTrack,
    encoderFor: encoderFor, snapRate: snapRate, _seekFrame: seekFrame, _codecList: codecList };
})();
