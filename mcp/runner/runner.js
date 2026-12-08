/* VFX SYNTECH MCP — headless render runner (window.MCPRunner).
 *
 * Runs inside the MCP's sandboxed Chromium only. The Node side (mcp/src/engine/) drives it with page.evaluate:
 *
 *   load(nodes)            nodes = [{id, params:{key: number|boolean|string}}] → one iframe per node
 *                          (/effects/<id>/index.html), waits for window.SynLab.ready + window.SynFx, applies the
 *                          params through SynLab.setParam (same events as a user gesture). Returns what was applied
 *                          and what was rejected (unknown key, locked, out of range → clamped and reported).
 *   params(id)             SynLab.params() of a loaded node (the catalog generator uses it)
 *   preview(o)             one frame through the chain, scaled to o.maxSide, as a JPEG data URL (for the AI to SEE)
 *   still(o)               PNG / JPEG / PDF of one frame at native size (min 1920 long side, like the app), photo
 *                          alpha carried through the chain (alpha v2) — handed to the Node side as a download
 *   video(o)               MP4 of a whole video source, offline frame by frame (SynExport.render), audio-reactive
 *                          from the source's own audio (or o.audioInput) — handed over as a download
 *   photoVideo(o)          MP4 of a photo animated by the chain (SynExport.renderSequence), fixed length
 *
 * The chain logic is a faithful vanilla port of OfflineChain (src/lab/offline.ts): node 1 gets the native frame, the
 * next nodes the previous node's region; begin/end bracket every job; end() ALWAYS runs.
 * Nothing here talks to the network: every URL is on the runner's own (virtual) origin.
 */
(function () {
  'use strict';

  window.__synExportNoPicker = true; // SynExport / SynStill save through <a download>: the MCP catches the download

  var EFFECT_IDS = ['blob_tracker', 'analog', 'blob_reveal', 'bokeh', 'anamorphic_lab', 'invisible', 'time_machine',
    'quadtree', 'pointcloud', 'painting'];
  var MAX_SIDE = 32767;
  var MAX_AREA = 268435456;

  var nodes = []; // [{id, frame, lab, fx}]
  var progress = { phase: 'idle', done: 0, total: 0 };
  var abortCtl = null;

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function even(n) { var r = Math.max(2, Math.round(n)); return r - (r % 2); }

  /* min 1920 on the long side, exact aspect, even dims; ≥ 1920 stays native (SynExport.targetSize) */
  function exportSize(w, h) {
    var te = window.SynExport;
    if (te && typeof te.targetSize === 'function') {
      try {
        var r = te.targetSize(w, h);
        var a = Array.isArray(r) ? { w: r[0], h: r[1] } : r;
        var rw = Math.round(Number(a && (a.w != null ? a.w : a.width)));
        var rh = Math.round(Number(a && (a.h != null ? a.h : a.height)));
        if (rw >= 2 && rh >= 2) return { w: rw, h: rh };
      } catch (e) { /* the local rule */ }
    }
    var long = Math.max(w, h);
    if (!(w > 0 && h > 0) || long >= 1920) return { w: w, h: h };
    var k = 1920 / long;
    return { w: even(w * k), h: even(h * k) };
  }

  function canvasOf(w, h, black) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    var g = c.getContext('2d', { willReadFrequently: true });
    if (!g || c.width !== w || c.height !== h) throw new Error('could not allocate a ' + w + 'x' + h + ' canvas');
    if (black) { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); }
    return c;
  }

  /* ── loading the chain ── */

  function waitNode(frame, id, timeoutMs) {
    var t0 = Date.now();
    return new Promise(function (resolve, reject) {
      (function poll() {
        var w = null;
        try { w = frame.contentWindow; } catch (e) { /* not yet */ }
        var lab = w && w.SynLab;
        var fx = w && w.SynFx;
        if (lab && lab.ready && fx && typeof fx.begin === 'function' && typeof fx.frame === 'function' &&
            typeof fx.end === 'function' && typeof fx.outSize === 'function') { resolve({ lab: lab, fx: fx }); return; }
        if (Date.now() - t0 > timeoutMs) { reject(new Error('effect "' + id + '" did not become ready in time')); return; }
        setTimeout(poll, 50);
      })();
    });
  }

  function applyParams(lab, id, wanted) {
    var list = typeof lab.params === 'function' ? lab.params() : [];
    var byKey = Object.create(null); // no Object.prototype members: 'constructor' / '__proto__' are unknown keys
    list.forEach(function (p) { byKey[p.key] = p; });
    var applied = [];
    var rejected = [];
    Object.keys(wanted || {}).forEach(function (key) {
      var p = byKey[key];
      var raw = wanted[key];
      if (!p) { rejected.push({ key: key, reason: 'unknown parameter for ' + id }); return; }
      if (p.locked) { rejected.push({ key: key, reason: 'locked' }); return; }
      var v;
      var note = '';
      if (p.type === 'boolean') {
        v = raw === true || raw === 1 || raw === 'true' || raw === 'on' ? 1 : 0;
      } else if (p.type === 'enum') {
        var opts = p.options || [];
        if (typeof raw === 'string') {
          var ix = opts.findIndex(function (o) { return String(o).toLowerCase() === raw.toLowerCase(); });
          if (ix < 0) { rejected.push({ key: key, reason: 'unknown option "' + raw + '"; options: ' + opts.join(', ') }); return; }
          v = ix;
        } else {
          v = Math.round(Number(raw));
          if (!(v >= 0 && v < Math.max(opts.length, p.max + 1))) { rejected.push({ key: key, reason: 'option index out of range' }); return; }
        }
      } else {
        v = Number(raw);
        if (!isFinite(v)) { rejected.push({ key: key, reason: 'not a number' }); return; }
        if (v < p.min) { note = 'clamped to min ' + p.min; v = p.min; }
        if (v > p.max) { note = 'clamped to max ' + p.max; v = p.max; }
      }
      var ok = false;
      try { ok = lab.setParam(key, v) !== false; } catch (e) { ok = false; }
      if (!ok) { rejected.push({ key: key, reason: 'the effect refused the value' }); return; }
      applied.push(note ? { key: key, value: v, note: note } : { key: key, value: v });
    });
    return { applied: applied, rejected: rejected };
  }

  async function load(spec) {
    await unload();
    var host = document.getElementById('nodes');
    var report = [];
    for (var i = 0; i < spec.length; i++) {
      var s = spec[i];
      if (EFFECT_IDS.indexOf(s.id) < 0) throw new Error('unknown effect "' + s.id + '"');
      var f = document.createElement('iframe');
      f.setAttribute('data-effect', s.id);
      f.src = '/effects/' + s.id + '/index.html';
      host.appendChild(f);
      var api = await waitNode(f, s.id, 60000);
      try { if (typeof api.lab.setFrameBudget === 'function') api.lab.setFrameBudget(0); } catch (e) { /* optional */ }
      await sleep(30);
      var r = applyParams(api.lab, s.id, s.params);
      nodes.push({ id: s.id, frame: f, lab: api.lab, fx: api.fx });
      report.push({ id: s.id, applied: r.applied, rejected: r.rejected });
    }
    return report;
  }

  async function unload() {
    nodes.forEach(function (n) { try { n.frame.remove(); } catch (e) { /* */ } });
    nodes = [];
    await sleep(0);
  }

  function params(id) {
    var n = nodes.find(function (x) { return x.id === id; });
    if (!n) throw new Error('effect "' + id + '" is not loaded');
    return typeof n.lab.params === 'function' ? n.lab.params() : [];
  }

  /* ── the chain, one frame at a time (OfflineChain port) ── */

  function Chain(list) {
    this.nodes = list; this.began = []; this.sizes = []; this.hops = []; this.outW = 0; this.outH = 0;
  }
  Chain.prototype.begin = async function (mode, width, height, fps, audioFile) {
    var w = width, h = height;
    for (var k = 0; k < this.nodes.length; k++) {
      var n = this.nodes[k];
      var o = { mode: mode, width: w, height: h };
      if (mode === 'lab') { o.fps = fps; o.audioFile = audioFile || null; }
      this.began.push(n);
      await n.fx.begin(o);
      this.sizes.push({ w: w, h: h });
      var s = n.fx.outSize(w, h);
      w = Math.max(1, Math.round(s.w)); h = Math.max(1, Math.round(s.h));
    }
    this.outW = w; this.outH = h;
  };
  Chain.prototype.frame = async function (src, i, t) {
    var cur = { canvas: src };
    for (var k = 0; k < this.began.length; k++) {
      var need = this.sizes[k];
      var c = cur.canvas;
      var sx = cur.sx || 0, sy = cur.sy || 0;
      var sw = cur.sw != null ? cur.sw : c.width, sh = cur.sh != null ? cur.sh : c.height;
      var input = c;
      if (k > 0 && !(sx === 0 && sy === 0 && sw === c.width && sh === c.height && c.width === need.w && c.height === need.h)) {
        var hop = this.hops[k];
        if (!hop) { hop = document.createElement('canvas'); this.hops[k] = hop; }
        if (hop.width !== need.w || hop.height !== need.h) { hop.width = need.w; hop.height = need.h; }
        var g = hop.getContext('2d');
        if (!g) throw new Error('could not allocate a hop canvas');
        g.drawImage(c, sx, sy, sw, sh, 0, 0, need.w, need.h);
        input = hop;
      }
      var r = await this.began[k].fx.frame(input, i, t);
      if (!r || !r.canvas) throw new Error(this.began[k].id + ' returned no frame');
      cur = { canvas: r.canvas, sx: r.sx, sy: r.sy, sw: r.sw, sh: r.sh, alphaRect: r.alphaRect };
    }
    return cur;
  };
  /* alpha v2 (13-EXPORT-PANEL §3), still mode — port of OfflineChain.frameAlpha */
  Chain.prototype.frameAlpha = async function (still, src, alpha, i, t) {
    var colour = src, plane = alpha, planeW = src.width, planeH = src.height, rgba = null;
    function alphaFor(pl, w, h) {
      if (planeW === w && planeH === h) return still.makeAlphaSource(pl, w, h);
      var own = still.makeAlphaSource(pl, planeW, planeH);
      var sc = document.createElement('canvas'); sc.width = w; sc.height = h;
      var g = sc.getContext('2d'); g.imageSmoothingQuality = 'high';
      g.drawImage(own, 0, 0, w, h);
      own.width = 0;
      return sc;
    }
    function redPlane(cv, w, h) {
      var d = cv.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
      var m = new Uint8Array(w * h);
      for (var p = 0, o = 0; p < m.length; p++, o += 4) m[p] = d[o];
      return m;
    }
    for (var k = 0; k < this.began.length; k++) {
      var node = this.began[k];
      var need = this.sizes[k];
      var input = colour;
      if (colour.width !== need.w || colour.height !== need.h) {
        var hop = this.hops[k];
        if (!hop) { hop = document.createElement('canvas'); this.hops[k] = hop; }
        if (hop.width !== need.w || hop.height !== need.h) { hop.width = need.w; hop.height = need.h; }
        hop.getContext('2d').drawImage(colour, 0, 0, need.w, need.h);
        input = hop;
      }
      var r = await node.fx.frame(input, i, t);
      if (!r || !r.canvas) throw new Error(node.id + ' returned no frame');
      var sw = r.sw != null ? r.sw : r.canvas.width;
      var sh = r.sh != null ? r.sh : r.canvas.height;
      var cc = canvasOf(sw, sh, true);
      var cg = cc.getContext('2d', { willReadFrequently: true });
      cg.drawImage(r.canvas, r.sx || 0, r.sy || 0, sw, sh, 0, 0, sw, sh);
      if (!plane) { colour = cc; rgba = null; continue; }
      var m = null;
      if (typeof node.fx.matte === 'function') {
        var mr = await node.fx.matte(alphaFor(plane, need.w, need.h), i, t);
        if (mr && mr.canvas) {
          var mc = canvasOf(sw, sh, true);
          mc.getContext('2d').drawImage(mr.canvas, mr.sx || 0, mr.sy || 0, mr.sw != null ? mr.sw : mr.canvas.width,
            mr.sh != null ? mr.sh : mr.canvas.height, 0, 0, sw, sh);
          m = redPlane(mc, sw, sh);
          mc.width = 0;
        }
      }
      if (!m) {
        var ar = r.alphaRect || null;
        if (!ar && sw === need.w && sh === need.h && planeW === sw && planeH === sh) m = plane;
        else {
          var a = alphaFor(plane, need.w, need.h);
          var mc2 = canvasOf(sw, sh, false);
          var mg = mc2.getContext('2d', { willReadFrequently: true });
          mg.fillStyle = '#fff'; mg.fillRect(0, 0, sw, sh);
          mg.imageSmoothingQuality = 'high';
          if (ar) mg.drawImage(a, 0, 0, need.w, need.h, ar.x, ar.y, ar.w, ar.h);
          else mg.drawImage(a, 0, 0, need.w, need.h, 0, 0, sw, sh);
          m = redPlane(mc2, sw, sh);
          mc2.width = 0; a.width = 0;
        }
      }
      var img = cg.getImageData(0, 0, sw, sh);
      var res = still.combineAlpha(img, m, { unmult: r.unmult !== false });
      var np = new Uint8Array(sw * sh);
      for (var p = 0, o = 3; p < np.length; p++, o += 4) np[p] = res.data[o];
      plane = np; planeW = sw; planeH = sh; rgba = res; colour = cc;
    }
    return { colour: colour, rgba: rgba && rgba.hasAlpha ? rgba : null };
  };
  Chain.prototype.end = async function () {
    var list = this.began.splice(0);
    this.sizes = [];
    for (var k = 0; k < list.length; k++) { try { await list[k].fx.end(); } catch (e) { /* */ } }
    this.hops.forEach(function (h) { h.width = h.height = 0; });
    this.hops = [];
  };

  /* ── sources ── */

  /* The job's inputs are attached by the MCP to the hidden <input id="in" type="file"> (page.setInputFiles): disk-backed
     Files, never copied into memory. A reference is "input:<index>:<mime sniffed by the server>"; slice() re-types the
     File with that mime without reading it. */
  async function fetchBlob(ref) {
    var m = /^input:(\d{1,3}):([a-z]+\/[a-z0-9.+-]+)$/.exec(String(ref));
    var files = document.getElementById('in').files;
    var f = m && files ? files[Number(m[1])] : null;
    if (!f) throw new Error('could not read the input');
    return f.slice(0, f.size, m[2]);
  }

  async function decodePhoto(blob) {
    var bmp = await createImageBitmap(blob);
    var w = bmp.width, h = bmp.height;
    try {
      if (!w || !h) throw new Error('the photo has no size');
      if (w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_AREA) throw new Error('the photo (' + w + 'x' + h + ') is too large');
      var c = canvasOf(w, h, true);
      c.getContext('2d').drawImage(bmp, 0, 0);
      return c;
    } finally { bmp.close(); }
  }

  var srcUrl = null;
  async function openVideo(blob) {
    var v = document.getElementById('src');
    if (srcUrl) { URL.revokeObjectURL(srcUrl); srcUrl = null; }
    srcUrl = URL.createObjectURL(blob);
    v.loop = false; v.muted = true;
    await new Promise(function (resolve, reject) {
      var done = false;
      function ok() { if (done) return; done = true; cleanup(); resolve(); }
      function bad() { if (done) return; done = true; cleanup(); reject(new Error('this video cannot be decoded by the engine (codec not supported?)')); }
      function cleanup() { v.removeEventListener('loadeddata', ok); v.removeEventListener('error', bad); }
      v.addEventListener('loadeddata', ok);
      v.addEventListener('error', bad);
      setTimeout(bad, 30000);
      v.src = srcUrl;
    });
    if (!(v.videoWidth > 0 && v.videoHeight > 0)) throw new Error('the video has no picture');
    return v;
  }

  function seek(v, t) {
    return new Promise(function (resolve) {
      var target = Math.max(0, Math.min(t, (v.duration || t) - 0.001));
      if (Math.abs(v.currentTime - target) < 0.0005 && v.readyState >= 2) { resolve(); return; }
      var done = false;
      function fin() { if (done) return; done = true; v.removeEventListener('seeked', fin); resolve(); }
      v.addEventListener('seeked', fin);
      setTimeout(fin, 5000);
      v.currentTime = target;
    });
  }

  /* the source frame at native size, over black: a photo, or the video at time t */
  async function sourceFrame(o) {
    var blob = await fetchBlob(o.input);
    if (o.kind === 'image') {
      var pic = await decodePhoto(blob);
      return { canvas: pic, blob: blob, duration: 0 };
    }
    var v = await openVideo(blob);
    await seek(v, Number(o.time) || 0);
    var c = canvasOf(v.videoWidth, v.videoHeight, true);
    c.getContext('2d').drawImage(v, 0, 0);
    return { canvas: c, blob: blob, duration: v.duration || 0 };
  }

  function scaled(c, w, h) {
    if (c.width === w && c.height === h) return c;
    var o = canvasOf(w, h, true);
    var g = o.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(c, 0, 0, w, h);
    return o;
  }

  function regionCanvas(r) {
    var sw = r.sw != null ? r.sw : r.canvas.width, sh = r.sh != null ? r.sh : r.canvas.height;
    var c = canvasOf(sw, sh, true);
    c.getContext('2d').drawImage(r.canvas, r.sx || 0, r.sy || 0, sw, sh, 0, 0, sw, sh);
    return c;
  }

  function stillApi() {
    if (!window.SynStill) throw new Error('the still engine is not loaded');
    return window.SynStill;
  }

  /* ── jobs ── */

  async function preview(o) {
    var maxSide = Math.max(64, Math.min(2048, Number(o.maxSide) || 768));
    var src = await sourceFrame(o);
    var k = Math.min(1, maxSide / Math.max(src.canvas.width, src.canvas.height));
    var w = even(src.canvas.width * k), h = even(src.canvas.height * k);
    var work = scaled(src.canvas, w, h);
    var chain = new Chain(nodes);
    try {
      await chain.begin('still', w, h, undefined, null);
      var r = await chain.frame(work, 0, Number(o.time) || 0);
      var out = regionCanvas(r);
      var url = out.toDataURL('image/jpeg', 0.86);
      return { dataUrl: url, width: out.width, height: out.height, sourceWidth: src.canvas.width,
        sourceHeight: src.canvas.height, duration: src.duration };
    } finally { await chain.end(); }
  }

  async function still(o) {
    var st = stillApi();
    var format = o.format === 'jpeg' || o.format === 'pdf' ? o.format : 'png';
    var q = Math.max(0, Math.min(100, Number(o.quality) || 100));
    var src = await sourceFrame(o);
    var z = exportSize(src.canvas.width, src.canvas.height);
    var work = scaled(src.canvas, z.w, z.h);
    var alpha = null;
    if (o.kind === 'image' && format !== 'jpeg') {
      var bmp = await createImageBitmap(src.blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      try { alpha = await st.readAlpha(bmp, work.width, work.height); } finally { bmp.close(); }
      if (alpha && alpha.length !== work.width * work.height) alpha = null;
    }
    var chain = new Chain(nodes);
    var t0 = performance.now();
    try {
      await chain.begin('still', work.width, work.height, undefined, null);
      var res = await chain.frameAlpha(st, work, alpha, 0, Number(o.time) || 0);
      var cw = res.colour.width, ch = res.colour.height;
      var blob, hasAlpha = false;
      if (format === 'jpeg') blob = await st.encodeJPEG(res.colour, st.jpegQuality(q));
      else {
        var data;
        if (res.rgba) { data = res.rgba.data; hasAlpha = true; }
        else data = res.colour.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, cw, ch).data;
        blob = format === 'png' ? await st.encodePNG(data, cw, ch, { alpha: hasAlpha }) : await st.encodePDF(data, cw, ch, { alpha: hasAlpha });
      }
      res.colour.width = res.colour.height = 0;
      await st.save(blob, o.filename || ('syntech.' + (format === 'jpeg' ? 'jpg' : format)));
      return { format: format, width: cw, height: ch, alpha: hasAlpha, bytes: blob.size,
        seconds: (performance.now() - t0) / 1000 };
    } finally { await chain.end(); }
  }

  async function video(o) {
    var eng = window.SynExport;
    if (!eng || !eng.isSupported()) throw new Error('this browser has no WebCodecs: MP4 render is not possible');
    var blob = await fetchBlob(o.input);
    var audioBlob = o.audioInput ? await fetchBlob(o.audioInput) : null;
    var v = await openVideo(blob);
    var chain = null, work = null;
    abortCtl = new AbortController();
    progress = { phase: 'probe', done: 0, total: 0 };
    try {
      var r = await eng.render({
        video: v,
        file: blob,
        audioFile: audioBlob,
        audioLoop: !!audioBlob,
        audio: o.audio !== false,
        quality: Math.max(0, Math.min(100, Number(o.quality) || 100)),
        signal: abortCtl.signal,
        useFilePicker: false,
        filename: o.filename || 'syntech.mp4',
        prepare: function () { v.loop = false; v.pause(); },
        ready: async function (info) {
          if (o.maxSeconds > 0 && info.duration > o.maxSeconds + 0.5) {
            throw new Error('the video is ' + info.duration.toFixed(1) + ' s long; this server renders at most ' + o.maxSeconds + ' s per video (trim it first)');
          }
          chain = new Chain(nodes);
          var tz = exportSize(info.width, info.height);
          await chain.begin('lab', tz.w, tz.h, info.fps, audioBlob || blob);
          work = canvasOf(tz.w, tz.h, false);
          progress = { phase: 'render', done: 0, total: info.total };
        },
        getFrame: async function (i, t) {
          if (!chain || !work) throw new Error('the chain is not ready');
          work.getContext('2d').drawImage(v, 0, 0, work.width, work.height);
          return chain.frame(work, i, t);
        },
        onProgress: function (i, total, phase) { progress = { phase: phase, done: i, total: total }; }
      });
      return r;
    } finally {
      if (chain) await chain.end();
      if (work) work.width = work.height = 0;
      abortCtl = null;
      progress = { phase: 'idle', done: 0, total: 0 };
    }
  }

  async function photoVideo(o) {
    var eng = window.SynExport;
    if (!eng || !eng.isSupported()) throw new Error('this browser has no WebCodecs: MP4 render is not possible');
    var fps = Math.max(1, Math.min(60, Math.round(Number(o.fps) || 30)));
    var frames = Math.max(1, Math.round((Number(o.seconds) || 5) * fps));
    var blob = await fetchBlob(o.input);
    var audioBlob = o.audioInput ? await fetchBlob(o.audioInput) : null;
    var pic = await decodePhoto(blob);
    var z = exportSize(pic.width, pic.height);
    var work = scaled(pic, z.w, z.h);
    var chain = new Chain(nodes);
    abortCtl = new AbortController();
    progress = { phase: 'render', done: 0, total: frames };
    try {
      await chain.begin('lab', work.width, work.height, fps, audioBlob);
      var ctl = eng.renderSequence({
        getFrame: function (i, t) { return chain.frame(work, i, t); },
        fps: fps,
        width: chain.outW,
        height: chain.outH,
        frames: frames,
        audioFile: audioBlob,
        audioLoop: !!audioBlob,
        quality: Math.max(0, Math.min(100, Number(o.quality) || 100)),
        signal: abortCtl.signal,
        useFilePicker: false,
        filename: o.filename || 'syntech.mp4',
        onProgress: function (done, total, phase) { progress = { phase: phase, done: done, total: total || frames }; }
      });
      return await ctl.done;
    } finally {
      await chain.end();
      abortCtl = null;
      progress = { phase: 'idle', done: 0, total: 0 };
    }
  }

  function abort() { if (abortCtl) abortCtl.abort(); }
  function getProgress() { return progress; }

  /* analyze: the beat grid of the input's soundtrack (src/lab/beatgrid.ts, bundled as beatgrid.js) */
  async function analyze(o) {
    var blob = await fetchBlob(o.input);
    if (!window.SynBeatGrid) throw new Error('the beat-grid analyser is not loaded');
    // the app's analyser decodes the whole file in memory and skips files above 300 MB (src/ai/contract MAX_UPLOAD_BYTES)
    if (blob.size > 300 * 1024 * 1024) return { found: false, reason: 'too_big' };
    var g = await window.SynBeatGrid.analyzeBeatGrid(blob);
    if (!g) return { found: false };
    var r3 = function (v) { return Math.round(v * 1000) / 1000; };
    var bpm = g.bpm, beat = 60 / bpm, per = g.beatsPerBar || 4;
    var beats = [], downbeats = [], total = 0;
    var k0 = Math.ceil((0 - g.firstBeat) / beat - 1e-6);
    for (var k = k0; ; k++) {
      var t = g.firstBeat + k * beat;
      if (t > g.duration + 1e-6) break;
      total++;
      if (beats.length < 64) beats.push(r3(t));
    }
    var d0 = Math.ceil((0 - g.firstDownbeat) / (beat * per) - 1e-6), bars = 0;
    for (var d = d0; ; d++) {
      var td = g.firstDownbeat + d * beat * per;
      if (td > g.duration + 1e-6) break;
      bars++;
      if (downbeats.length < 32) downbeats.push(r3(td));
    }
    return {
      found: true, bpm: Math.round(bpm * 100) / 100, firstBeat: r3(g.firstBeat), firstDownbeat: r3(g.firstDownbeat),
      beatsPerBar: per, duration: r3(g.duration), confidence: r3(g.confidence),
      beatCount: total, barCount: bars, beats: beats, downbeats: downbeats,
      sections: (g.sections || []).map(function (s) { return { start: r3(s.start), end: r3(s.end), energy: r3(s.energy) }; })
    };
  }

  window.MCPRunner = { analyze: analyze, load: load, unload: unload, params: params, preview: preview, still: still, video: video,
    photoVideo: photoVideo, abort: abort, progress: getProgress, ready: true };
})();
