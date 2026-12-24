/* VFX SYNTECH MCP — headless render runner (window.MCPRunner).
 *
 * Runs inside the MCP's sandboxed Chromium only. The Node side (mcp/src/engine/) drives it with page.evaluate:
 *
 *   load(nodes)            nodes = [{id, params, from?, to?, fade?, cues?:[{at, params}]}] → one iframe per node
 *                          (/effects/<id>/index.html), waits for window.SynLab.ready + window.SynFx, applies the
 *                          params through SynLab.setParam (same events as a user gesture). Returns what was applied
 *                          and what was rejected (unknown key, locked, out of range → clamped and reported); every
 *                          cue's params are checked the same way (applied later, as t passes them).
 *   params(id)             SynLab.params() of a loaded node (the catalog generator uses it)
 *   probe(o)               size / duration / frame rate / frame count / soundtrack of an input, nothing rendered
 *   preview(o)             one frame through the chain, scaled to o.maxSide, as a JPEG data URL (for the AI to SEE);
 *                          a video frame is rendered as the MP4 renders it (Lab mode, warmed up: previewPair)
 *   sheet(o)               contact sheet: N frames of a video in a labelled grid, one JPEG (the Art Director's eyes)
 *   check(o)               SOURCE | OUTPUT side by side + image statistics + one timed full-size frame (the Optimizer)
 *   still(o)               PNG / JPEG / PDF of one frame at native size (min 1920 long side, like the app), photo
 *                          alpha carried through the chain (alpha v2) — handed to the Node side as a download
 *   video(o)               MP4 of a whole video source, offline frame by frame (SynExport.render), audio-reactive
 *                          from the source's own audio (or o.audioInput) — handed over as a download
 *   photoVideo(o)          MP4 of a photo animated by the chain (SynExport.renderSequence), fixed length
 *
 * Time on the chain (MCP v2): a node is ACTIVE for from <= t < to (t = media time: the source's clock, a photo's
 * animation clock, or the `time` of a still). Outside its window it is BYPASSED — its input passes through untouched,
 * cover-fitted (centred, never stretched) when the node changes the frame size (anamorphic letterbox / desqueeze).
 * `fade` cross-fades bypass and effect inside the window (in at from > 0, out at a `to` before the end). Cues: the
 * node's state at t is its params overlaid with every cue at <= t (src/lab/cues.ts semantics), written through
 * SynLab.setParam just before the node draws.
 * Output framing: o.frame = {aspect: W/H | null, fit: 'crop' | 'bars', fx, fy}. crop = the SOURCE is cropped to the
 * aspect before the chain (focus fx/fy places the window); bars = after the chain the picture is centred on a black
 * canvas of the aspect whose long side is the chain output's long side. The watermark (o.watermark, VIDEO renders
 * only) is drawn last, on the final output canvas.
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
  /* the largest picture taken in, photo or video: the server's own limits (src/media/store.ts, the same numbers), checked
     again here on what the decoder really found — a header can say anything */
  var MAX_SIDE = 8192;
  var MAX_PIXELS = 50000000;
  var CUE_EPS = 1e-3; /* a cue at `at` is active from at - CUE_EPS on (src/lab/cues.ts) */
  var MARK_FONT = 'MCPMark, "Space Grotesk", Inter, Arial, Helvetica, sans-serif';
  var LABEL_FONT = 'MCPLabel, Inter, Arial, Helvetica, sans-serif';

  var nodes = []; // [{id, frame, lab, fx, win, cues, baseline, cueIdx, lastSet}]
  var progress = { phase: 'idle', done: 0, total: 0 };
  var encodedFrames = 0; /* frames handed to the encoder by the current MP4 render (getFrame(i) follows frame i-1's encode) */
  var abortCtl = null;

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function even(n) { var r = Math.max(2, Math.round(n)); return r - (r % 2); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function r3(v) { return Math.round(v * 1000) / 1000; }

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

  /* ── output framing (MCP v2 §2) ── */

  /* the SOURCE rectangle kept by fit 'crop': the largest aspect-A rectangle inside W×H, placed by focus fx / fy */
  function cropRect(W, H, fr) {
    var full = { x: 0, y: 0, w: W, h: H, cropped: false };
    if (!fr || fr.fit === 'bars' || !(fr.aspect > 0) || !(W > 0 && H > 0)) return full;
    var A = fr.aspect, srcA = W / H;
    if (Math.abs(A / srcA - 1) < 0.002) return full;
    var cw = W, ch = H;
    if (A < srcA) cw = clamp(Math.round(H * A), 2, W); else ch = clamp(Math.round(W / A), 2, H);
    var fx = fr.fx >= 0 && fr.fx <= 1 ? fr.fx : 0.5, fy = fr.fy >= 0 && fr.fy <= 1 ? fr.fy : 0.5;
    return { x: Math.round((W - cw) * fx), y: Math.round((H - ch) * fy), w: cw, h: ch, cropped: true };
  }

  /* the work size of a crop: SynExport's target size — but a small crop scaled up takes its short side from the
     exact aspect asked for (a 203×360 crop of a 640×360 clip is 9:16 within rounding: 1080×1920, not 1082×1920) */
  function workSize(crop, fr) {
    var z = exportSize(crop.w, crop.h);
    if (!crop.cropped || !(fr && fr.aspect > 0) || Math.max(crop.w, crop.h) >= 1920) return z;
    return fr.aspect >= 1 ? { w: z.w, h: even(z.w / fr.aspect) } : { w: even(z.h * fr.aspect), h: z.h };
  }

  /* fit 'bars': the black canvas of aspect A around an ow×oh picture; long side = the picture's long side */
  function barsSize(ow, oh, fr) {
    if (!fr || fr.fit !== 'bars' || !(fr.aspect > 0) || !(ow > 0 && oh > 0)) return null;
    var A = fr.aspect;
    if (Math.abs(A / (ow / oh) - 1) < 0.002) return null;
    var L = Math.max(ow, oh);
    return A >= 1 ? { w: even(L), h: even(L / A) } : { w: even(L * A), h: even(L) };
  }

  function containRect(sw, sh, W, H) {
    var s = Math.min(W / sw, H / sh), w = sw * s, h = sh * s;
    return { x: (W - w) / 2, y: (H - h) / 2, w: w, h: h };
  }

  /* draws the region (sx, sy, sw, sh) of src over the whole dw×dh target, centred COVER crop (never stretched) */
  function coverDraw(g, src, sx, sy, sw, sh, dw, dh) {
    var s = Math.max(dw / sw, dh / sh), cw = dw / s, ch = dh / s;
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, sx + (sw - cw) / 2, sy + (sh - ch) / 2, cw, ch, 0, 0, dw, dh);
  }

  function regionOf(r) {
    return { canvas: r.canvas, sx: r.sx || 0, sy: r.sy || 0, sw: r.sw != null ? r.sw : r.canvas.width,
      sh: r.sh != null ? r.sh : r.canvas.height, alphaRect: r.alphaRect };
  }

  /* ── text (the runner's own fonts, served from public/effects/vendor/fonts: same look on every machine) ── */

  var fontsReady = null;
  function fonts() {
    if (!fontsReady) {
      fontsReady = Promise.all([document.fonts.load('700 40px MCPMark'), document.fonts.load('600 20px MCPLabel')])
        .then(function () { return true; }, function () { return false; });
    }
    return fontsReady;
  }

  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    if (typeof g.roundRect === 'function') g.roundRect(x, y, w, h, r);
    else g.rect(x, y, w, h);
  }

  /* small white text on a dark pill; (x, y) = its top-left corner, or bottom-left with fromBottom */
  function pill(g, text, x, y, px, fromBottom) {
    g.save();
    g.font = '600 ' + px + 'px ' + LABEL_FONT;
    var padX = Math.round(px * 0.55), padY = Math.round(px * 0.32);
    var w = Math.ceil(g.measureText(text).width) + padX * 2, h = px + padY * 2;
    var top = fromBottom ? y - h : y;
    g.fillStyle = 'rgba(0,0,0,0.66)';
    roundRect(g, x, top, w, h, h / 2);
    g.fill();
    g.fillStyle = '#fff';
    g.textBaseline = 'middle';
    g.fillText(text, x + padX, top + h / 2 + px * 0.05);
    g.restore();
  }

  /* "VFX SYNTECH", bold sans, cap height ≈ 7 % of the short side (≥ 14 px), white 0.35 with a soft dark shadow,
     CENTRED in the frame so it cannot be cropped out (opt-in per access code). Drawn on the FINAL output canvas. */
  var markCache = { s: 0, px: 0 };
  function drawWatermark(c) {
    var W = c.width, H = c.height, s = Math.min(W, H);
    var g = c.getContext('2d');
    var cap = Math.max(14, s * 0.07);
    if (markCache.s !== s) {
      g.save();
      g.font = '700 100px ' + MARK_FONT;
      var asc = g.measureText('H').actualBoundingBoxAscent || 70;
      g.restore();
      markCache = { s: s, px: Math.max(8, Math.round(cap * 100 / asc)) };
    }
    var px = markCache.px;
    g.save();
    g.font = '700 ' + px + 'px ' + MARK_FONT;
    try { g.letterSpacing = Math.round(px * 0.06) + 'px'; } catch (e) { /* older engines */ }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,0.55)';
    g.shadowBlur = Math.max(2, cap * 0.35);
    g.shadowOffsetY = Math.max(1, Math.round(cap * 0.06));
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.fillText('VFX SYNTECH', W / 2, H / 2);
    g.restore();
  }

  /* The last stage of every output: bars (fit 'bars') and the watermark (video renders of a code with the watermark option).
     finish(region) is SYNCHRONOUS (a WebGL region must be read in the task it resolved in) and reuses one canvas. */
  function OutputStage(w, h, fr, watermark) {
    this.bars = barsSize(w, h, fr);
    this.watermark = !!watermark;
    this.w = this.bars ? this.bars.w : w;
    this.h = this.bars ? this.bars.h : h;
    this.canvas = null;
  }
  OutputStage.prototype.active = function () { return !!(this.bars || this.watermark); };
  OutputStage.prototype.draw = function (r, c) {
    var g = c.getContext('2d');
    var reg = regionOf(r);
    g.imageSmoothingQuality = 'high';
    if (this.bars) {
      g.fillStyle = '#000';
      g.fillRect(0, 0, c.width, c.height);
      var cr = containRect(reg.sw, reg.sh, c.width, c.height);
      g.drawImage(reg.canvas, reg.sx, reg.sy, reg.sw, reg.sh, cr.x, cr.y, cr.w, cr.h);
    } else {
      g.drawImage(reg.canvas, reg.sx, reg.sy, reg.sw, reg.sh, 0, 0, c.width, c.height);
    }
    if (this.watermark) drawWatermark(c);
    return { canvas: c };
  };
  OutputStage.prototype.finish = function (r) {
    if (!this.active()) return r;
    if (!this.canvas) this.canvas = canvasOf(this.w, this.h, true);
    return this.draw(r, this.canvas);
  };
  /* a NEW canvas with the final picture (previews, checks) */
  OutputStage.prototype.snapshot = function (r) {
    var reg = regionOf(r);
    var c = canvasOf(this.bars ? this.w : reg.sw, this.bars ? this.h : reg.sh, true);
    return this.draw(r, c).canvas;
  };
  OutputStage.prototype.release = function () { if (this.canvas) this.canvas.width = this.canvas.height = 0; this.canvas = null; };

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

  /* checks wanted {key: value} against the effect's own params(): → {ok: [{key, value, note?}], rejected} */
  function checkParams(lab, id, wanted) {
    var list = typeof lab.params === 'function' ? lab.params() : [];
    var byKey = Object.create(null); // no Object.prototype members: 'constructor' / '__proto__' are unknown keys
    list.forEach(function (p) { byKey[p.key] = p; });
    var ok = [];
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
      ok.push(note ? { key: key, value: v, note: note } : { key: key, value: v });
    });
    return { ok: ok, rejected: rejected };
  }

  function applyParams(lab, id, wanted) {
    var c = checkParams(lab, id, wanted);
    var applied = [];
    var rejected = c.rejected;
    c.ok.forEach(function (p) {
      var ok = false;
      try { ok = lab.setParam(p.key, p.value) !== false; } catch (e) { ok = false; }
      if (!ok) { rejected.push({ key: p.key, reason: 'the effect refused the value' }); return; }
      applied.push(p);
    });
    return { applied: applied, rejected: rejected };
  }

  function normWindow(s) {
    var from = Math.max(0, Number(s.from) || 0);
    var to = s.to != null && isFinite(Number(s.to)) ? Number(s.to) : Infinity;
    return { from: from, to: to > from ? to : Infinity, fade: clamp(Number(s.fade) || 0, 0, 5) };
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
      /* cues: checked like params now, written as t passes them (stable order by `at`) */
      var list = Array.isArray(s.cues) ? s.cues.map(function (c, k) { return { at: Math.max(0, Number(c && c.at) || 0), params: (c && c.params) || {}, k: k }; }) : [];
      list.sort(function (a, b) { return a.at - b.at || a.k - b.k; });
      var cues = [];
      var cueReport = [];
      list.forEach(function (c) {
        var v = checkParams(api.lab, s.id, c.params);
        cues.push({ at: c.at, set: v.ok });
        cueReport.push({ at: c.at, applied: v.ok, rejected: v.rejected });
      });
      /* baseline = each cued key's value once the params are applied (the state before the first cue) */
      var baseline = Object.create(null);
      if (cues.length) {
        var now = Object.create(null);
        (typeof api.lab.params === 'function' ? api.lab.params() : []).forEach(function (p) { now[p.key] = p.value; });
        cues.forEach(function (c) {
          c.set.forEach(function (p) { if (!(p.key in baseline)) baseline[p.key] = p.key in now ? now[p.key] : p.value; });
        });
      }
      var lastSet = Object.create(null);
      Object.keys(baseline).forEach(function (k2) { lastSet[k2] = baseline[k2]; });
      nodes.push({ id: s.id, frame: f, lab: api.lab, fx: api.fx, win: normWindow(s), cues: cues, baseline: baseline, cueIdx: -1, lastSet: lastSet });
      var rep = { id: s.id, applied: r.applied, rejected: r.rejected };
      if (cueReport.length) rep.cues = cueReport;
      report.push(rep);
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

  /* ── time on the chain: windows, fades, cues ── */

  /* 0 = bypassed, 1 = fully on, in between = cross-fade. end = the media's length (Infinity for a still). */
  function weight(win, t, end) {
    if (!win) return 1;
    if (t < win.from - 1e-6 || t >= win.to - 1e-6) return 0;
    var f = win.fade, w = 1;
    if (f > 0) {
      if (win.from > 0) w = Math.min(w, (t - win.from) / f);
      if (isFinite(win.to) && win.to < end - 1e-3) w = Math.min(w, (win.to - t) / f);
    }
    return clamp(w, 0, 1);
  }

  function activeCue(cues, t) {
    var lo = 0, hi = cues.length - 1, ans = -1, x = t + CUE_EPS;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (cues[mid].at <= x) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  }

  /* writes the node's cue state at t (baseline + every cue at <= t), only the keys whose value changes */
  function applyCues(n, t) {
    if (!n.cues || !n.cues.length) return;
    var idx = activeCue(n.cues, t);
    if (idx === n.cueIdx) return;
    n.cueIdx = idx;
    var state = Object.create(null);
    Object.keys(n.baseline).forEach(function (k) { state[k] = n.baseline[k]; });
    for (var i = 0; i <= idx; i++) n.cues[i].set.forEach(function (p) { state[p.key] = p.value; });
    Object.keys(state).forEach(function (k) {
      if (n.lastSet[k] === state[k]) return;
      try { n.lab.setParam(k, state[k]); } catch (e) { /* the effect refused: keeps its value */ }
      n.lastSet[k] = state[k];
    });
  }

  /* ── the chain, one frame at a time (OfflineChain port + windows) ── */

  function Chain(list) {
    this.nodes = list; this.began = []; this.sizes = []; this.outs = []; this.hops = []; this.aux = [];
    this.outW = 0; this.outH = 0;
    this.mediaEnd = Infinity; /* the media's length: a fade-out happens only at a `to` before it */
    this.bypassAll = false;   /* every node bypassed: the framed source through the chain's geometry (check) */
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
      this.outs.push({ w: w, h: h });
    }
    this.outW = w; this.outH = h;
  };
  Chain.prototype.weightAt = function (k, t) {
    return this.bypassAll ? 0 : weight(this.began[k].win, t, this.mediaEnd);
  };
  Chain.prototype.auxCanvas = function (k, w, h) {
    var c = this.aux[k];
    if (!c) { c = document.createElement('canvas'); this.aux[k] = c; }
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    return c;
  };
  Chain.prototype.frame = async function (src, i, t) {
    var cur = { canvas: src, sx: 0, sy: 0, sw: src.width, sh: src.height };
    for (var k = 0; k < this.began.length; k++) {
      var node = this.began[k];
      var need = this.sizes[k];
      var out = this.outs[k];
      var wt = this.weightAt(k, t);
      if (wt <= 0) {
        /* bypassed: the input passes through untouched; cover-fitted when the node changes the frame size */
        if (out.w === need.w && out.h === need.h) continue;
        var bc = this.auxCanvas(k, out.w, out.h), bg = bc.getContext('2d');
        bg.fillStyle = '#000'; bg.fillRect(0, 0, out.w, out.h);
        coverDraw(bg, cur.canvas, cur.sx, cur.sy, cur.sw, cur.sh, out.w, out.h);
        cur = { canvas: bc, sx: 0, sy: 0, sw: out.w, sh: out.h };
        continue;
      }
      applyCues(node, t);
      var c = cur.canvas;
      var input = c;
      if (!(cur.sx === 0 && cur.sy === 0 && cur.sw === c.width && cur.sh === c.height && c.width === need.w && c.height === need.h)) {
        var hop = this.hops[k];
        if (!hop) { hop = document.createElement('canvas'); this.hops[k] = hop; }
        if (hop.width !== need.w || hop.height !== need.h) { hop.width = need.w; hop.height = need.h; }
        var g = hop.getContext('2d');
        if (!g) throw new Error('could not allocate a hop canvas');
        g.drawImage(c, cur.sx, cur.sy, cur.sw, cur.sh, 0, 0, need.w, need.h);
        input = hop;
      }
      var mix = null;
      if (wt < 1) {
        /* cross-fade: the bypass picture first (read NOW: the previous region may not survive the next await) */
        mix = this.auxCanvas(k, out.w, out.h);
        var mg = mix.getContext('2d');
        mg.globalAlpha = 1;
        mg.fillStyle = '#000'; mg.fillRect(0, 0, out.w, out.h);
        coverDraw(mg, cur.canvas, cur.sx, cur.sy, cur.sw, cur.sh, out.w, out.h);
      }
      var r = await node.fx.frame(input, i, t);
      if (!r || !r.canvas) throw new Error(node.id + ' returned no frame');
      if (mix) {
        var rr = regionOf(r), mg2 = mix.getContext('2d');
        mg2.globalAlpha = wt;
        mg2.imageSmoothingQuality = 'high';
        mg2.drawImage(rr.canvas, rr.sx, rr.sy, rr.sw, rr.sh, 0, 0, out.w, out.h);
        mg2.globalAlpha = 1;
        cur = { canvas: mix, sx: 0, sy: 0, sw: out.w, sh: out.h };
      } else {
        cur = regionOf(r);
      }
    }
    return cur;
  };

  /* an alpha plane (planeW×planeH bytes) cover-fitted to w×h */
  function fitPlane(still, plane, planeW, planeH, w, h) {
    if (planeW === w && planeH === h) return plane;
    var own = still.makeAlphaSource(plane, planeW, planeH);
    var sc = canvasOf(w, h, true);
    coverDraw(sc.getContext('2d'), own, 0, 0, planeW, planeH, w, h);
    own.width = 0;
    var d = sc.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
    var m = new Uint8Array(w * h);
    for (var p = 0, o = 0; p < m.length; p++, o += 4) m[p] = d[o];
    sc.width = 0;
    return m;
  }
  function fitColour(colour, w, h) {
    var c = canvasOf(w, h, true);
    coverDraw(c.getContext('2d', { willReadFrequently: true }), colour, 0, 0, colour.width, colour.height, w, h);
    return c;
  }

  /* alpha v2 (13-EXPORT-PANEL §3), still mode — port of OfflineChain.frameAlpha, + windows: a bypassed node passes
     colour AND alpha (cover-fitted on a size change), a cross-faded node mixes both linearly */
  Chain.prototype.frameAlpha = async function (still, src, alpha, i, t) {
    var colour = src, plane = alpha, planeW = src.width, planeH = src.height, rgba = null, rgbaValid = false;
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
      var out = this.outs[k];
      var wt = this.weightAt(k, t);
      if (wt <= 0) {
        if (colour.width !== out.w || colour.height !== out.h) {
          if (plane) { plane = fitPlane(still, plane, planeW, planeH, out.w, out.h); planeW = out.w; planeH = out.h; }
          colour = fitColour(colour, out.w, out.h);
          rgbaValid = false;
        }
        continue;
      }
      applyCues(node, t);
      var byC = null, byP = null;
      if (wt < 1) {
        byC = fitColour(colour, out.w, out.h);
        if (plane) byP = fitPlane(still, plane, planeW, planeH, out.w, out.h);
      }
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
      if (!plane) {
        colour = cc; rgba = null; rgbaValid = false;
      } else {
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
        plane = np; planeW = sw; planeH = sh; rgba = res; rgbaValid = true; colour = cc;
      }
      if (byC) {
        /* cross-fade: premultiplied colours (both over black) and alpha planes mix linearly */
        var bg = byC.getContext('2d', { willReadFrequently: true });
        bg.globalAlpha = wt;
        bg.drawImage(colour, 0, 0, colour.width, colour.height, 0, 0, out.w, out.h);
        bg.globalAlpha = 1;
        colour = byC;
        if (plane && byP) {
          var fp = fitPlane(still, plane, planeW, planeH, out.w, out.h);
          var mixP = new Uint8Array(out.w * out.h);
          for (var q = 0; q < mixP.length; q++) mixP[q] = Math.round(byP[q] * (1 - wt) + fp[q] * wt);
          plane = mixP; planeW = out.w; planeH = out.h;
        }
        rgbaValid = false;
      }
    }
    if (plane && !rgbaValid) {
      /* the last node did not compute the straight-alpha picture (bypass / cross-fade): rebuild it from the
         premultiplied colour and the plane (A = the plane, colour un-premultiplied) */
      var ci = colour.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, colour.width, colour.height);
      rgba = still.combineAlpha(ci, plane.length === colour.width * colour.height ? plane : fitPlane(still, plane, planeW, planeH, colour.width, colour.height), { unmult: false, gate: false });
    }
    return { colour: colour, rgba: rgba && rgba.hasAlpha ? rgba : null };
  };
  Chain.prototype.end = async function () {
    var list = this.began.splice(0);
    this.sizes = [];
    this.outs = [];
    for (var k = 0; k < list.length; k++) { try { await list[k].fx.end(); } catch (e) { /* */ } }
    this.hops.forEach(function (h) { h.width = h.height = 0; });
    this.aux.forEach(function (h) { if (h) h.width = h.height = 0; });
    this.hops = [];
    this.aux = [];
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

  function checkSize(what, w, h) {
    if (!(w > 0 && h > 0)) throw new Error('the ' + what + (what === 'video' ? ' has no picture' : ' has no size'));
    if (w > MAX_SIDE || h > MAX_SIDE || w * h > MAX_PIXELS) {
      throw new Error('this ' + what + ' is ' + w + 'x' + h + '; the limit is ' + MAX_SIDE + ' px per side / ' + MAX_PIXELS / 1e6 + ' megapixels');
    }
  }

  async function decodePhoto(blob) {
    var bmp = await createImageBitmap(blob);
    var w = bmp.width, h = bmp.height;
    try {
      checkSize('photo', w, h);
      var c = canvasOf(w, h, true);
      c.getContext('2d').drawImage(bmp, 0, 0);
      return c;
    } finally { bmp.close(); }
  }

  /* waits for the element's `okEvent`. A video's size is checked as soon as it is known and again on its first picture:
     too large = its source is dropped at once */
  function waitMedia(v, okEvent, what) {
    return new Promise(function (resolve, reject) {
      var done = false, timer = 0;
      function end(e) {
        if (done) return;
        done = true;
        v.removeEventListener('loadedmetadata', size); v.removeEventListener(okEvent, ok); v.removeEventListener('error', bad);
        clearTimeout(timer);
        if (e) { v.removeAttribute('src'); v.load(); reject(e); } else resolve();
      }
      function size() { if (what === 'video' && v.videoWidth) { try { checkSize('video', v.videoWidth, v.videoHeight); } catch (e) { end(e); } } }
      function ok() { size(); end(); }
      function bad() { end(new Error('this ' + what + ' cannot be decoded by the engine (codec not supported?)')); }
      v.addEventListener('loadedmetadata', size);
      v.addEventListener(okEvent, ok);
      v.addEventListener('error', bad);
      timer = setTimeout(bad, 30000);
    });
  }

  var srcUrl = null, srcRef = null;
  async function openVideo(blob, ref) {
    var v = document.getElementById('src');
    if (ref && ref === srcRef && srcUrl && v.readyState >= 2 && v.videoWidth > 0) return v; /* same input: reuse */
    if (srcUrl) { URL.revokeObjectURL(srcUrl); srcUrl = null; srcRef = null; }
    srcUrl = URL.createObjectURL(blob);
    v.loop = false; v.muted = true;
    var wait = waitMedia(v, 'loadeddata', 'video');
    v.src = srcUrl;
    await wait;
    checkSize('video', v.videoWidth, v.videoHeight);
    srcRef = ref || null;
    return v;
  }

  function seek(v, t) {
    return new Promise(function (resolve) {
      var target = Math.max(0, Math.min(t, (v.duration || t) - 0.001));
      if (Math.abs(v.currentTime - target) < 0.0005 && v.readyState >= 2) { resolve(); return; }
      var done = false, timer = 0;
      function fin() { if (done) return; done = true; clearTimeout(timer); v.removeEventListener('seeked', fin); resolve(); }
      v.addEventListener('seeked', fin);
      timer = setTimeout(fin, 5000);
      v.currentTime = target;
    });
  }

  /* the source frame at native size, over black: a photo, or the video at time t (null / < 0 = the middle) */
  async function sourceFrame(o) {
    var blob = await fetchBlob(o.input);
    if (o.kind === 'image') {
      var pic = await decodePhoto(blob);
      return { canvas: pic, blob: blob, duration: 0, t: Math.max(0, Number(o.time) || 0), video: null };
    }
    var v = await openVideo(blob, o.input);
    var dur = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    var t = o.time == null || !(Number(o.time) >= 0) ? dur / 2 : Number(o.time);
    if (dur > 0) t = Math.min(t, Math.max(0, dur - 0.001));
    await seek(v, t);
    var c = canvasOf(v.videoWidth, v.videoHeight, true);
    c.getContext('2d').drawImage(v, 0, 0);
    return { canvas: c, blob: blob, duration: dur, t: t, video: v };
  }

  function stillApi() {
    if (!window.SynStill) throw new Error('the still engine is not loaded');
    return window.SynStill;
  }

  /* the framed work picture: the crop of `src` (a canvas or the <video>) at w×h */
  function drawCrop(work, src, crop) {
    var g = work.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, crop.x, crop.y, crop.w, crop.h, 0, 0, work.width, work.height);
  }

  /* ── image statistics (the Optimizer's numbers) ── */

  function stats(c) {
    var d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data;
    var n = d.length / 4, sum = 0, hi = 0, lo = 0;
    for (var o = 0; o < d.length; o += 4) {
      var L = 0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2];
      sum += L;
      if (L >= 250) hi++;
      if (L <= 5) lo++;
    }
    return { mean_luma: Math.round(sum / n * 10) / 10, clipped_pct: Math.round(hi / n * 1000) / 10, crushed_pct: Math.round(lo / n * 1000) / 10 };
  }

  /* mean |a - b| per channel (0..255), the % of pixels whose largest channel difference is over 24 (a thin overlay:
     few pixels, changed a lot) and the largest difference; all null when the sizes differ */
  var VISIBLE_DIFF = 24;
  function diffStats(a, b) {
    if (a.width !== b.width || a.height !== b.height) return { mad: null, changed: null, max: null };
    var da = a.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, a.width, a.height).data;
    var db = b.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, b.width, b.height).data;
    var s = 0, changed = 0, max = 0;
    for (var o = 0; o < da.length; o += 4) {
      var dr = Math.abs(da[o] - db[o]), dg = Math.abs(da[o + 1] - db[o + 1]), dbl = Math.abs(da[o + 2] - db[o + 2]);
      s += dr + dg + dbl;
      var m = dr > dg ? (dr > dbl ? dr : dbl) : (dg > dbl ? dg : dbl);
      if (m > VISIBLE_DIFF) changed++;
      if (m > max) max = m;
    }
    var n = da.length / 4;
    return { mad: Math.round(s / (n * 3) * 100) / 100, changed: Math.round(changed / n * 10000) / 100, max: max };
  }

  /* ── jobs ── */

  /* A VIDEO is previewed the way the MP4 renders it (review 2026-12-08: blob_tracker's MOTION detection found boxes on a
     still frame that the MP4 never had): the chain runs in LAB mode, frame by frame, over the WARM_FRAMES source frames
     that end at the asked moment — seeked and timed exactly as SynExport.render (frame i shown at (i + 0.5)/fps, drawn
     with t = i/fps) — and the last one is the preview. Temporal effects (motion detection, time_machine, flow) see the
     movement between frames; audio-reactive ones hear the soundtrack when it is short enough to decode (o.audio, re-
     checked here against the element's duration). A photo keeps the one-frame STILL mode. */
  var WARM_FRAMES = 8;
  var rateMemo = { ref: null, rate: null };
  async function videoRate(ref, blob, v) {
    if (ref && rateMemo.ref === ref && rateMemo.rate) return rateMemo.rate;
    var eng = window.SynExport, r = null;
    try { r = eng && typeof eng.probeFps === 'function' ? await eng.probeFps(blob, v) : null; } catch (e) { r = null; }
    var num = r && r.num > 0 ? r.num : 30, den = r && r.den > 0 ? r.den : 1;
    rateMemo = { ref: ref || null, rate: { num: num, den: den, fps: num / den } };
    return rateMemo.rate;
  }
  /* the video's own soundtrack for the Lab-mode chain, or null (not allowed / too long / unknown length) */
  function ownAudio(o, src) {
    var max = Number(o.audioMaxSeconds) > 0 ? Number(o.audioMaxSeconds) : 900;
    return src.video && o.audio === true && src.duration > 0 && src.duration <= max ? src.blob : null;
  }

  /* the framed source at preview size through the chain, as a NEW canvas (+ the bypassed version for check).
     opt: { ref, audio (Blob | null: what drives the effects, video only), watermark } */
  async function previewPair(src, maxSide, fr, withSource, opt) {
    opt = opt || {};
    var crop = cropRect(src.canvas.width, src.canvas.height, fr);
    var k = Math.min(1, maxSide / Math.max(crop.w, crop.h));
    var w = even(crop.w * k), h = even(crop.h * k);
    var work = canvasOf(w, h, true);
    drawCrop(work, src.canvas, crop);
    var chain = new Chain(nodes);
    chain.mediaEnd = src.duration > 0 ? src.duration : Infinity;
    try {
      var r, t = src.t, idx = 0, stage;
      if (src.video) {
        var v = src.video, rate = await videoRate(opt.ref, src.blob, v), num = rate.num, den = rate.den;
        var total = src.duration > 0 ? Math.max(1, Math.round(src.duration * num / den)) : 1;
        var last = clamp(Math.floor(src.t * num / den + 1e-6), 0, total - 1);
        var lastT = Math.max(0, src.duration - 0.0005);
        await chain.begin('lab', w, h, rate.fps, opt.audio || null);
        stage = new OutputStage(chain.outW, chain.outH, fr, !!opt.watermark);
        for (var i = Math.max(0, last - (WARM_FRAMES - 1)); i <= last; i++) {
          await seek(v, Math.min((i + 0.5) * den / num, lastT));
          for (var w0 = Date.now(); (v.seeking || v.readyState < 2) && Date.now() - w0 < 10000;) await sleep(20);
          drawCrop(work, v, crop);
          r = await chain.frame(work, i, i * den / num);
        }
        idx = last; t = last * den / num;
      } else {
        await chain.begin('still', w, h, undefined, null);
        stage = new OutputStage(chain.outW, chain.outH, fr, !!opt.watermark);
        r = await chain.frame(work, 0, t);
      }
      var out = stage.snapshot(r); /* same task as the last frame: a WebGL region is still readable */
      var source = null;
      if (withSource) {
        chain.bypassAll = true;
        var plain = new OutputStage(chain.outW, chain.outH, fr, false);
        source = plain.snapshot(await chain.frame(work, idx, t));
        chain.bypassAll = false;
      }
      var active = nodes.map(function (n) { return r3(weight(n.win, t, chain.mediaEnd)); });
      return { out: out, source: source, crop: crop, active: active, time: t };
    } finally { await chain.end(); work.width = work.height = 0; }
  }

  async function preview(o) {
    var maxSide = clamp(Number(o.maxSide) || 768, 64, 2048);
    var src = await sourceFrame(o);
    if (o.watermark) await fonts();
    var p = await previewPair(src, maxSide, o.frame, false, { ref: o.input, audio: ownAudio(o, src), watermark: !!o.watermark && !!src.video });
    var url = p.out.toDataURL('image/jpeg', 0.86);
    return { dataUrl: url, width: p.out.width, height: p.out.height, sourceWidth: src.canvas.width,
      sourceHeight: src.canvas.height, duration: src.duration, time: r3(p.time), active: p.active };
  }

  /* size / duration / frame rate / frame count / soundtrack — nothing rendered (render_video's up-front check) */
  async function probe(o) {
    var blob = await fetchBlob(o.input);
    if (o.kind === 'image') {
      var bmp = await createImageBitmap(blob);
      try { checkSize('photo', bmp.width, bmp.height); return { kind: 'image', width: bmp.width, height: bmp.height, duration: 0, hasAudio: false }; } finally { bmp.close(); }
    }
    var url = URL.createObjectURL(blob);
    var el = document.createElement(o.kind === 'audio' ? 'audio' : 'video');
    el.muted = true; el.preload = 'auto';
    el.setAttribute('playsinline', '');
    el.style.cssText = 'position:absolute;left:0;top:0;width:32px;height:18px;opacity:0.01';
    document.body.appendChild(el);
    try {
      var wait = waitMedia(el, o.kind === 'audio' ? 'loadedmetadata' : 'loadeddata', o.kind === 'audio' ? 'audio file' : 'video');
      el.src = url;
      await wait;
      var dur = el.duration;
      if (!isFinite(dur) || !(dur > 0)) {
        await new Promise(function (res) {
          var timer = 0;
          var fin = function () { el.removeEventListener('durationchange', on); clearTimeout(timer); res(); };
          var on = function () { if (isFinite(el.duration)) fin(); };
          el.addEventListener('durationchange', on); timer = setTimeout(fin, 4000);
          try { el.currentTime = 1e9; } catch (e) { fin(); }
        });
        dur = isFinite(el.duration) ? el.duration : 0;
      }
      if (o.kind === 'audio') return { kind: 'audio', duration: r3(dur), hasAudio: true };
      checkSize('video', el.videoWidth, el.videoHeight);
      var hasAudio = null;
      try { hasAudio = el.captureStream().getAudioTracks().length > 0; } catch (e) { hasAudio = null; }
      var eng = window.SynExport;
      var rate = eng && typeof eng.probeFps === 'function' ? await eng.probeFps(blob, el) : { fps: 30, num: 30, den: 1, source: 'default' };
      var num = rate.num, den = rate.den;
      /* the frame count exactly as SynExport.render computes it (the element's duration is the authority) */
      var total = rate.frames || Math.max(1, Math.round(dur * num / den));
      if (isFinite(el.duration) && el.duration > 0) total = Math.max(1, Math.min(total, Math.round(el.duration * num / den)));
      return { kind: 'video', width: el.videoWidth, height: el.videoHeight, duration: r3(dur), fps: num / den, num: num, den: den,
        frames: total, fpsSource: rate.source || 'container', hasAudio: hasAudio };
    } finally {
      try { el.removeAttribute('src'); el.load(); } catch (e) { /* */ }
      el.remove();
      URL.revokeObjectURL(url);
    }
  }

  function fmtTime(t) {
    var d = Math.round(Math.max(0, t) * 10);
    var m = Math.floor(d / 600), s = Math.floor((d % 600) / 10), f = d % 10;
    return m + ':' + (s < 10 ? '0' : '') + s + '.' + f;
  }

  /* contact sheet: N frames at (k + 0.5) / N · duration, 3–4 columns, each labelled with its time (bottom-left pill) */
  async function sheet(o) {
    var width = clamp(Math.round(Number(o.sheetWidth) || 1200), 512, 1600);
    var blob = await fetchBlob(o.input);
    await fonts();
    if (o.kind === 'image') {
      var pic = await decodePhoto(blob);
      var k = Math.min(1, width / Math.max(pic.width, pic.height));
      var sc = canvasOf(even(pic.width * k), even(pic.height * k), true);
      drawCrop(sc, pic, { x: 0, y: 0, w: pic.width, h: pic.height });
      var u = sc.toDataURL('image/jpeg', 0.82);
      return { dataUrl: u, width: sc.width, height: sc.height, times: [], sourceWidth: pic.width, sourceHeight: pic.height };
    }
    var n = clamp(Math.round(Number(o.frames) || 8), 4, 12);
    var v = await openVideo(blob, o.input);
    var dur = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    var cols = 4, best = Infinity;
    [4, 3].forEach(function (c) { var empty = Math.ceil(n / c) * c - n; if (empty < best) { best = empty; cols = c; } });
    var rows = Math.ceil(n / cols), gap = 6;
    var tw = Math.floor((width - gap * (cols + 1)) / cols);
    var th = Math.max(16, Math.round(tw * v.videoHeight / v.videoWidth));
    var c = canvasOf(width, rows * th + gap * (rows + 1), false);
    var g = c.getContext('2d');
    g.fillStyle = '#111114'; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    var px = clamp(Math.round(tw * 0.055), 12, 22);
    var times = [];
    for (var i = 0; i < n; i++) {
      var t = dur * (i + 0.5) / n;
      await seek(v, t);
      var x = gap + (i % cols) * (tw + gap), y = gap + Math.floor(i / cols) * (th + gap);
      g.drawImage(v, x, y, tw, th);
      pill(g, fmtTime(t), x + Math.round(px * 0.5), y + th - Math.round(px * 0.5), px, true);
      times.push(Math.round(t * 10) / 10);
    }
    var url = c.toDataURL('image/jpeg', 0.82);
    return { dataUrl: url, width: c.width, height: c.height, times: times, sourceWidth: v.videoWidth, sourceHeight: v.videoHeight, duration: r3(dur) };
  }

  function sideBySide(a, b) {
    var gap = 8, W = a.width + gap + b.width, H = Math.max(a.height, b.height);
    var c = canvasOf(W, H, false), g = c.getContext('2d');
    g.fillStyle = '#111114'; g.fillRect(0, 0, W, H);
    g.drawImage(a, 0, Math.round((H - a.height) / 2));
    g.drawImage(b, a.width + gap, Math.round((H - b.height) / 2));
    var px = clamp(Math.round(Math.max(a.width, a.height) * 0.024), 11, 18);
    pill(g, 'SOURCE', Math.round(px * 0.6), Math.round(px * 0.6), px, false);
    pill(g, 'OUTPUT', a.width + gap + Math.round(px * 0.6), Math.round(px * 0.6), px, false);
    return c;
  }

  /* the Optimizer's look at the render: SOURCE | OUTPUT at `time` (preview size, same framing), their statistics,
     and one full-size frame through the chain, timed after a warm-up frame (the estimate) */
  async function check(o) {
    var maxSide = clamp(Number(o.maxSide) || 768, 128, 1024);
    var src = await sourceFrame(o);
    await fonts();
    /* what drives the effects in the MP4: audio_input, else the video's own soundtrack (when short enough to decode) */
    var audioBlob = o.audioInput ? await fetchBlob(o.audioInput) : ownAudio(o, src);
    var p = await previewPair(src, maxSide, o.frame, true, { ref: o.input, audio: audioBlob });
    var sa = stats(p.source), so = stats(p.out), d = diffStats(p.source, p.out);
    if (o.watermark) drawWatermark(p.out); /* after the measures: they are about the effects */
    var sbs = sideBySide(p.source, p.out);
    var image = sbs.toDataURL('image/jpeg', 0.84);
    var res = { dataUrl: image, width: sbs.width, height: sbs.height, time: r3(p.time), duration: src.duration,
      sourceWidth: src.canvas.width, sourceHeight: src.canvas.height, active: p.active,
      stats: { source: sa, output: so, mean_abs_diff: d.mad, changed_pct: d.changed, max_diff: d.max },
      cropArea: r3(p.crop.w * p.crop.h / (src.canvas.width * src.canvas.height)), full: null };
    sbs.width = sbs.height = 0;
    if (o.timing) {
      var crop = p.crop;
      var z = workSize(crop, o.frame);
      var fps = src.video ? (Number(o.fps) > 0 ? Number(o.fps) : 30) : clamp(Number(o.fps) || 30, 1, 60);
      var end = src.video ? src.duration : (Number(o.seconds) > 0 ? Number(o.seconds) : Infinity);
      var work = canvasOf(z.w, z.h, true);
      var chain = new Chain(nodes);
      chain.mediaEnd = end;
      try {
        await chain.begin('lab', z.w, z.h, fps, audioBlob);
        var stage = new OutputStage(chain.outW, chain.outH, o.frame, !!o.watermark);
        drawCrop(work, src.canvas, crop);
        stage.finish(await chain.frame(work, 0, p.time)); /* warm-up (models, shaders, first-frame work) */
        var t1 = p.time + 1 / fps;
        var t0 = performance.now();
        if (src.video) { await seek(src.video, Math.min(t1, Math.max(0, src.duration - 0.001))); drawCrop(work, src.video, crop); }
        else drawCrop(work, src.canvas, crop);
        stage.finish(await chain.frame(work, 1, t1));
        var ms = performance.now() - t0;
        var ez = exportSize(stage.w, stage.h);
        res.full = { frameMs: Math.round(ms), width: ez.w, height: ez.h, chainWidth: chain.outW, chainHeight: chain.outH };
        stage.release();
      } finally { await chain.end(); work.width = work.height = 0; }
    }
    return res;
  }

  async function still(o) {
    var st = stillApi();
    var format = o.format === 'jpeg' || o.format === 'pdf' ? o.format : 'png';
    var q = Math.max(0, Math.min(100, Number(o.quality) || 100));
    var src = await sourceFrame(o);
    var crop = cropRect(src.canvas.width, src.canvas.height, o.frame);
    var z = workSize(crop, o.frame);
    var work;
    if (!crop.cropped && z.w === src.canvas.width && z.h === src.canvas.height) work = src.canvas;
    else { work = canvasOf(z.w, z.h, true); drawCrop(work, src.canvas, crop); }
    var alpha = null;
    if (o.kind === 'image' && format !== 'jpeg') {
      var bmp = crop.cropped
        ? await createImageBitmap(src.blob, crop.x, crop.y, crop.w, crop.h, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
        : await createImageBitmap(src.blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      try { alpha = await st.readAlpha(bmp, work.width, work.height); } finally { bmp.close(); }
      if (alpha && alpha.length !== work.width * work.height) alpha = null;
    }
    var chain = new Chain(nodes);
    chain.mediaEnd = src.duration > 0 ? src.duration : Infinity;
    var t0 = performance.now();
    try {
      await chain.begin('still', work.width, work.height, undefined, null);
      var res = await chain.frameAlpha(st, work, alpha, 0, src.t);
      var colour = res.colour, rgba = res.rgba;
      var bs = barsSize(colour.width, colour.height, o.frame);
      if (bs) {
        /* bars: the picture centred on an opaque black canvas of the aspect (the bars stay opaque in a PNG) */
        var cr = containRect(colour.width, colour.height, bs.w, bs.h);
        var bc = canvasOf(bs.w, bs.h, !rgba);
        var bg = bc.getContext('2d', { willReadFrequently: true });
        bg.imageSmoothingQuality = 'high';
        if (rgba) {
          var pc = canvasOf(colour.width, colour.height, false);
          pc.getContext('2d').putImageData(new ImageData(rgba.data, rgba.width, rgba.height), 0, 0);
          bg.fillStyle = '#000';
          var x0 = Math.floor(cr.x), y0 = Math.floor(cr.y), x1 = Math.ceil(cr.x + cr.w), y1 = Math.ceil(cr.y + cr.h);
          if (y0 > 0) bg.fillRect(0, 0, bs.w, y0);
          if (y1 < bs.h) bg.fillRect(0, y1, bs.w, bs.h - y1);
          if (x0 > 0) bg.fillRect(0, 0, x0, bs.h);
          if (x1 < bs.w) bg.fillRect(x1, 0, bs.w - x1, bs.h);
          bg.drawImage(pc, cr.x, cr.y, cr.w, cr.h);
          pc.width = 0;
          var id = bg.getImageData(0, 0, bs.w, bs.h);
          rgba = { data: id.data, width: bs.w, height: bs.h, hasAlpha: true };
        } else {
          bg.drawImage(colour, cr.x, cr.y, cr.w, cr.h);
        }
        if (colour !== work) colour.width = colour.height = 0;
        colour = bc;
      }
      /* a watermarked code's still taken from a VIDEO carries the watermark too (a video input is opaque: no rgba) */
      if (o.watermark && !rgba) { await fonts(); drawWatermark(colour); }
      var cw = colour.width, ch = colour.height;
      var blob, hasAlpha = false;
      if (format === 'jpeg') blob = await st.encodeJPEG(colour, st.jpegQuality(q));
      else {
        var data;
        if (rgba) { data = rgba.data; hasAlpha = true; }
        else data = colour.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, cw, ch).data;
        blob = format === 'png' ? await st.encodePNG(data, cw, ch, { alpha: hasAlpha }) : await st.encodePDF(data, cw, ch, { alpha: hasAlpha });
      }
      if (colour !== src.canvas) colour.width = colour.height = 0;
      await st.save(blob, o.filename || ('syntech.' + (format === 'jpeg' ? 'jpg' : format)));
      return { format: format, width: cw, height: ch, alpha: hasAlpha, bytes: blob.size,
        seconds: (performance.now() - t0) / 1000, time: r3(src.t), active: nodes.map(function (n) { return r3(weight(n.win, src.t, chain.mediaEnd)); }) };
    } finally { await chain.end(); }
  }

  async function video(o) {
    var eng = window.SynExport;
    if (!eng || !eng.isSupported()) throw new Error('this browser has no WebCodecs: MP4 render is not possible');
    var blob = await fetchBlob(o.input);
    var audioBlob = o.audioInput ? await fetchBlob(o.audioInput) : null;
    var v = await openVideo(blob, o.input);
    var sourceDuration = isFinite(v.duration) ? v.duration : 0;
    var chain = null, work = null, stage = null, crop = null, expected = 0;
    encodedFrames = 0;
    if (o.watermark) await fonts();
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
          expected = info.total;
          crop = cropRect(info.width, info.height, o.frame);
          chain = new Chain(nodes);
          chain.mediaEnd = sourceDuration > 0 ? sourceDuration : info.duration;
          var tz = workSize(crop, o.frame);
          await chain.begin('lab', tz.w, tz.h, info.fps, audioBlob || blob);
          work = canvasOf(tz.w, tz.h, false);
          stage = new OutputStage(chain.outW, chain.outH, o.frame, !!o.watermark);
          progress = { phase: 'render', done: 0, total: info.total };
        },
        getFrame: async function (i, t) {
          encodedFrames = i;
          if (!chain || !work || !stage) throw new Error('the chain is not ready');
          drawCrop(work, v, crop);
          var fr = await chain.frame(work, i, t);
          return stage.finish(fr);
        },
        onProgress: function (i, total, phase) { progress = { phase: phase, done: i, total: total }; }
      });
      if (r && !r.error && !r.stopped) { r.sourceDuration = r3(sourceDuration); r.expectedFrames = expected; r.watermark = !!o.watermark; }
      if (r && r.error) r.encoded = encodedFrames;
      return r;
    } finally {
      if (chain) await chain.end();
      if (work) work.width = work.height = 0;
      if (stage) stage.release();
      abortCtl = null;
      progress = { phase: 'idle', done: 0, total: 0 };
    }
  }

  async function photoVideo(o) {
    var eng = window.SynExport;
    if (!eng || !eng.isSupported()) throw new Error('this browser has no WebCodecs: MP4 render is not possible');
    var fps = Math.max(1, Math.min(60, Math.round(Number(o.fps) || 30)));
    var seconds = Number(o.seconds) || 5;
    var frames = Math.max(1, Math.round(seconds * fps));
    var blob = await fetchBlob(o.input);
    var audioBlob = o.audioInput ? await fetchBlob(o.audioInput) : null;
    var pic = await decodePhoto(blob);
    var crop = cropRect(pic.width, pic.height, o.frame);
    var z = workSize(crop, o.frame);
    var work = canvasOf(z.w, z.h, true);
    drawCrop(work, pic, crop);
    pic.width = pic.height = 0;
    if (o.watermark) await fonts();
    encodedFrames = 0;
    var chain = new Chain(nodes);
    chain.mediaEnd = seconds;
    var stage = null;
    abortCtl = new AbortController();
    progress = { phase: 'render', done: 0, total: frames };
    try {
      await chain.begin('lab', work.width, work.height, fps, audioBlob);
      stage = new OutputStage(chain.outW, chain.outH, o.frame, !!o.watermark);
      var st = stage;
      var ctl = eng.renderSequence({
        getFrame: function (i, t) { encodedFrames = i; return chain.frame(work, i, t).then(function (fr) { return st.finish(fr); }); },
        fps: fps,
        width: stage.w,
        height: stage.h,
        frames: frames,
        audioFile: audioBlob,
        audioLoop: !!audioBlob,
        quality: Math.max(0, Math.min(100, Number(o.quality) || 100)),
        signal: abortCtl.signal,
        useFilePicker: false,
        filename: o.filename || 'syntech.mp4',
        onProgress: function (done, total, phase) { progress = { phase: phase, done: done, total: total || frames }; }
      });
      var r = await ctl.done;
      if (r && !r.error && !r.stopped) { r.sourceDuration = r3(frames / fps); r.expectedFrames = frames; r.watermark = !!o.watermark; }
      if (r && r.error) r.encoded = encodedFrames;
      return r;
    } finally {
      await chain.end();
      if (stage) stage.release();
      work.width = work.height = 0;
      abortCtl = null;
      progress = { phase: 'idle', done: 0, total: 0 };
    }
  }

  function abort() { if (abortCtl) abortCtl.abort(); }
  function getProgress() { return { phase: progress.phase, done: progress.done, total: progress.total, encoded: encodedFrames }; }

  /* analyze: the beat grid of the input's soundtrack (src/lab/beatgrid.ts, bundled as beatgrid.js) */
  async function analyze(o) {
    var blob = await fetchBlob(o.input);
    if (!window.SynBeatGrid) throw new Error('the beat-grid analyser is not loaded');
    // the app's analyser decodes the whole file in memory and skips files above 300 MB (src/ai/contract MAX_UPLOAD_BYTES)
    if (blob.size > 300 * 1024 * 1024) return { found: false, reason: 'too_big' };
    var g = await window.SynBeatGrid.analyzeBeatGrid(blob);
    if (!g) return { found: false };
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

  window.MCPRunner = { analyze: analyze, load: load, unload: unload, params: params, probe: probe, preview: preview,
    sheet: sheet, check: check, still: still, video: video, photoVideo: photoVideo, abort: abort, progress: getProgress, ready: true };
})();
