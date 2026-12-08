/* GENERATED from src/lab/beatgrid.ts by `node mcp/scripts/build-runner.mjs` — do not edit by hand. Sets window.SynBeatGrid = { analyzeBeatGrid }. */
"use strict";
(() => {
  // ../src/ai/contract.ts
  var MAX_UPLOAD_BYTES = 300 * 1024 * 1024;

  // ../src/lab/beatgrid.ts
  var DECODE_RATE = 22050;
  var HOP_SEC = 0.01;
  var BPM_MIN = 70;
  var BPM_MAX = 180;
  var PREF_LO = 120;
  var PREF_HI = 175;
  var OCTAVE_AMBIGUOUS = 0.6;
  var BEATS_PER_BAR = 4;
  var MIN_SECONDS = 3;
  var MAX_SECTIONS = 8;
  var PHASE_BINS = 96;
  var ONSET_LAG_SEC = 3e-3;
  var WRAP_SEC = 0.03;
  var MIN_NOVELTY = 0.12;
  var SLICE = 1 << 16;
  var YIELD_MS = 12;
  var round = (v, d) => {
    const k = 10 ** d;
    return Math.round(v * k) / k;
  };
  var clamp01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;
  var aborted = (s) => !!s && s.aborted;
  var tick = () => new Promise((r) => {
    setTimeout(r, 0);
  });
  var now = () => typeof performance !== "undefined" ? performance.now() : Date.now();
  async function analyzeBeatGrid(src, signal) {
    try {
      let file;
      if (typeof src === "string") {
        const res = await fetch(src, { signal });
        if (!res.ok) return null;
        file = await res.blob();
      } else {
        file = src;
      }
      if (!file.size || file.size > MAX_UPLOAD_BYTES || aborted(signal)) return null;
      let bytes = await file.arrayBuffer();
      if (aborted(signal) || !bytes || !bytes.byteLength) return null;
      const g = globalThis;
      const Ctx = g.OfflineAudioContext ?? g.webkitOfflineAudioContext;
      if (!Ctx) return null;
      const ctx = new Ctx(1, 1, DECODE_RATE);
      let buf = await ctx.decodeAudioData(bytes);
      bytes = null;
      if (aborted(signal) || !buf || !buf.length || !buf.numberOfChannels) return null;
      const channels = [];
      for (let c = 0; c < buf.numberOfChannels; c++) channels.push(buf.getChannelData(c));
      const rate = buf.sampleRate;
      buf = null;
      const grid = await beatGridFromPcm(channels, rate, signal);
      channels.length = 0;
      return grid;
    } catch {
      return null;
    }
  }
  function biquad(type, f0, q, rate) {
    const w = 2 * Math.PI * Math.min(f0, rate * 0.45) / rate;
    const cw = Math.cos(w);
    const al = Math.sin(w) / (2 * q);
    let b0, b1, b2;
    if (type === "lp") {
      b0 = (1 - cw) / 2;
      b1 = 1 - cw;
      b2 = b0;
    } else if (type === "hp") {
      b0 = (1 + cw) / 2;
      b1 = -(1 + cw);
      b2 = b0;
    } else {
      b0 = al;
      b1 = 0;
      b2 = -al;
    }
    const a0 = 1 + al;
    return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: -2 * cw / a0, a2: (1 - al) / a0 };
  }
  async function bandEnergies(ch, rate, signal) {
    const len = ch[0].length;
    const hop = Math.max(1, Math.round(rate * HOP_SEC));
    const n = Math.floor(len / hop);
    if (n < 8) return null;
    const all = new Float32Array(n), low = new Float32Array(n), mid = new Float32Array(n), high = new Float32Array(n);
    const L1 = biquad("lp", 150, 0.7071, rate), L2 = biquad("lp", 150, 0.7071, rate);
    const M = biquad("bp", 700, 0.8, rate), H = biquad("hp", 4e3, 0.7071, rate);
    let l1a = 0, l1b = 0, l2a = 0, l2b = 0, ma = 0, mb = 0, ha = 0, hb = 0;
    let eA = 0, eL = 0, eM = 0, eH = 0, k = 0, f = 0;
    let dn = 1e-20;
    const nch = ch.length;
    const c0 = ch[0], c1 = nch > 1 ? ch[1] : ch[0];
    const inv = 1 / nch;
    const end = n * hop;
    let t0 = now();
    for (let s0 = 0; s0 < end; s0 += SLICE) {
      const s1 = Math.min(end, s0 + SLICE);
      for (let i = s0; i < s1; i++) {
        let x;
        if (nch === 1) x = c0[i];
        else if (nch === 2) x = (c0[i] + c1[i]) * 0.5;
        else {
          x = 0;
          for (let c = 0; c < nch; c++) x += ch[c][i];
          x *= inv;
        }
        dn = -dn;
        x += dn;
        eA += x * x;
        let y = L1.b0 * x + l1a;
        l1a = L1.b1 * x - L1.a1 * y + l1b;
        l1b = L1.b2 * x - L1.a2 * y;
        const yl = L2.b0 * y + l2a;
        l2a = L2.b1 * y - L2.a1 * yl + l2b;
        l2b = L2.b2 * y - L2.a2 * yl;
        eL += yl * yl;
        y = M.b0 * x + ma;
        ma = M.b1 * x - M.a1 * y + mb;
        mb = M.b2 * x - M.a2 * y;
        eM += y * y;
        y = H.b0 * x + ha;
        ha = H.b1 * x - H.a1 * y + hb;
        hb = H.b2 * x - H.a2 * y;
        eH += y * y;
        if (++k === hop) {
          all[f] = eA;
          low[f] = eL;
          mid[f] = eM;
          high[f] = eH;
          f++;
          k = 0;
          eA = eL = eM = eH = 0;
        }
      }
      if (now() - t0 > YIELD_MS) {
        await tick();
        if (aborted(signal)) return null;
        t0 = now();
      }
    }
    return { all, low, mid, high, n, hop, fps: rate / hop };
  }
  function addFlux(e, n, w, out) {
    let mean = 0;
    for (let i = 0; i < n; i++) mean += e[i];
    mean = mean / n + 1e-12;
    const g = 100 / mean;
    let prev = 0;
    for (let i = 0; i < n; i++) {
      const c = Math.log1p(g * e[i]);
      const d = c - prev;
      prev = c;
      if (d > 0) out[i] += w * d;
    }
  }
  var lagAt = (r, x) => {
    const i = Math.floor(x);
    if (i < 0 || i + 1 >= r.length) return 0;
    const fr = x - i;
    return r[i] * (1 - fr) + r[i + 1] * fr;
  };
  async function beatGridFromPcm(channels, rate, signal) {
    if (!channels.length || !channels[0].length || !(rate > 0)) return null;
    const duration = channels[0].length / rate;
    if (duration < MIN_SECONDS) return null;
    const bands = await bandEnergies(channels, rate, signal);
    if (!bands || aborted(signal)) return null;
    const { all, low, mid, high, n, hop, fps } = bands;
    let tot = 0;
    for (let i = 0; i < n; i++) tot += all[i];
    const rms = Math.sqrt(tot / (n * hop));
    if (!(rms > 3e-4)) return null;
    const raw = new Float32Array(n);
    addFlux(low, n, 1, raw);
    addFlux(mid, n, 0.5, raw);
    addFlux(high, n, 0.3, raw);
    const W = Math.max(2, Math.round(0.2 * fps));
    const pre = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + raw[i];
    const onset = new Float32Array(n);
    let onsetMax = 0;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - W), b = Math.min(n, i + W + 1);
      const v = raw[i] - (pre[b] - pre[a]) / (b - a);
      if (v > 0) {
        onset[i] = v;
        if (v > onsetMax) onsetMax = v;
      }
    }
    if (!(onsetMax > 0)) return null;
    const sm = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 3 * onset[i];
      if (i > 0) s += 2 * onset[i - 1];
      if (i > 1) s += onset[i - 2];
      if (i + 1 < n) s += 2 * onset[i + 1];
      if (i + 2 < n) s += onset[i + 2];
      sm[i] = s / 9;
    }
    const maxLag = Math.min(n - 2, Math.ceil(4 * 60 * fps / BPM_MIN) + 3);
    if (maxLag < Math.ceil(60 * fps / BPM_MIN) + 2) return null;
    const acf = new Float64Array(maxLag + 2);
    for (let l = 1; l <= maxLag + 1 && l < n; l++) {
      let s = 0;
      for (let i = 0, m = n - l; i < m; i++) s += sm[i] * sm[i + l];
      acf[l] = s / (n - l);
    }
    if (aborted(signal)) return null;
    const score = (bpm2) => {
      const P2 = 60 * fps / bpm2;
      return lagAt(acf, P2) + lagAt(acf, 2 * P2) + 0.5 * lagAt(acf, 3 * P2) + 0.5 * lagAt(acf, 4 * P2);
    };
    const STEP = 0.05;
    const curve = [];
    let best = BPM_MIN, bestS = -1;
    for (let b = BPM_MIN; b <= BPM_MAX + 1e-9; b += STEP) {
      const s = score(b);
      curve.push(s);
      if (s > bestS) {
        bestS = s;
        best = b;
      }
    }
    if (!(bestS > 0)) return null;
    const peakNear = (b) => {
      let pb = b, ps = -1;
      for (let x = b * 0.98; x <= b * 1.02; x += STEP) {
        const s = score(x);
        if (s > ps) {
          ps = s;
          pb = x;
        }
      }
      return { b: pb, s: ps };
    };
    const partner = best * 2 <= BPM_MAX ? best * 2 : best / 2 >= BPM_MIN ? best / 2 : 0;
    let coarse = best;
    if (partner) {
      const p = peakNear(partner);
      const inPref = (b) => b >= PREF_LO && b <= PREF_HI;
      if (p.s >= OCTAVE_AMBIGUOUS * bestS && inPref(p.b) && !inPref(best)) coarse = p.b;
    }
    const sorted = curve.slice().sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1];
    const cAcf = clamp01((score(coarse) - median) / (score(coarse) + 1e-12));
    const nzIdx = [];
    const nzVal = [];
    for (let i = 0; i < n; i++) if (onset[i] > 0) {
      nzIdx.push(i);
      nzVal.push(onset[i]);
    }
    const hist = new Float64Array(PHASE_BINS);
    const smoothMax = () => {
      let m = -1, at2 = 0;
      for (let j = 0; j < PHASE_BINS; j++) {
        const v = hist[(j + PHASE_BINS - 1) % PHASE_BINS] + 2 * hist[j] + hist[(j + 1) % PHASE_BINS];
        if (v > m) {
          m = v;
          at2 = j;
        }
      }
      return { m, at: at2 };
    };
    const span = Math.max(0.5, coarse * 0.015);
    const cands = [];
    let fineBest = -1;
    for (let b = coarse - span; b <= coarse + span + 1e-9; b += 0.01) {
      const inv = PHASE_BINS / (60 * fps / b);
      hist.fill(0);
      for (let j = 0; j < nzIdx.length; j++) hist[Math.floor(nzIdx[j] * inv % PHASE_BINS)] += nzVal[j];
      const { m } = smoothMax();
      cands.push({ bpm: b, m });
      if (m > fineBest) fineBest = m;
    }
    let bpm = coarse, gap = Infinity;
    for (const c of cands) {
      if (c.m >= fineBest * 0.996 && Math.abs(c.bpm - coarse) < gap) {
        gap = Math.abs(c.bpm - coarse);
        bpm = c.bpm;
      }
    }
    bpm = round(bpm, 2);
    const P = 60 * fps / bpm;
    hist.fill(0);
    {
      const inv = PHASE_BINS / P;
      for (let j = 0; j < nzIdx.length; j++) hist[Math.floor(nzIdx[j] * inv % PHASE_BINS)] += nzVal[j];
    }
    const { m: hMax, at } = smoothMax();
    let hSum = 0;
    for (let j = 0; j < PHASE_BINS; j++) hSum += hist[j];
    const cPhase = clamp01((hMax / 4 - hSum / PHASE_BINS) / (hMax / 4 + 1e-12));
    const sh = (j) => {
      const jj = (j + PHASE_BINS) % PHASE_BINS;
      return hist[(jj + PHASE_BINS - 1) % PHASE_BINS] + 2 * hist[jj] + hist[(jj + 1) % PHASE_BINS];
    };
    const y0 = sh(at - 1), y1 = sh(at), y2 = sh(at + 1);
    const den = y0 - 2 * y1 + y2;
    const delta = den < 0 ? Math.max(-0.5, Math.min(0.5, 0.5 * (y0 - y2) / den)) : 0;
    const period = 60 / bpm;
    let phaseSec = (at + 0.5 + delta) / PHASE_BINS * P / fps + ONSET_LAG_SEC;
    phaseSec = (phaseSec % period + period) % period;
    if (phaseSec > period - WRAP_SEC) phaseSec = 0;
    let firstOnset = 0;
    const thr = onsetMax * 0.3;
    for (let i = 0; i < n; i++) if (onset[i] >= thr) {
      firstOnset = i / fps;
      break;
    }
    const kFirst = Math.max(0, Math.ceil((firstOnset - phaseSec - period * 0.25) / period));
    const firstBeat = phaseSec + kFirst * period;
    const cls = new Float64Array(BEATS_PER_BAR);
    const win = Math.max(2, Math.round(0.08 * fps));
    for (let k = 0; ; k++) {
      const t = phaseSec + k * period;
      if (t >= duration) break;
      const c = Math.round((t - ONSET_LAG_SEC) * fps);
      let e = 0;
      for (let i = Math.max(0, c - 1); i < Math.min(n, c + win); i++) e += low[i];
      cls[k % BEATS_PER_BAR] += e;
    }
    let c1 = kFirst % BEATS_PER_BAR, c1v = -1, c2v = -1;
    for (let j = 0; j < BEATS_PER_BAR; j++) {
      if (cls[j] > c1v) {
        c2v = c1v;
        c1v = cls[j];
        c1 = j;
      } else if (cls[j] > c2v) c2v = cls[j];
    }
    const downClass = c1v > 1.1 * c2v ? c1 : kFirst % BEATS_PER_BAR;
    let kDown = downClass;
    while (kDown < kFirst) kDown += BEATS_PER_BAR;
    const firstDownbeat = phaseSec + kDown * period;
    const sections = sectionsOf(all, low, n, hop, fps, duration, firstDownbeat, period * BEATS_PER_BAR);
    return {
      bpm,
      firstBeat: round(firstBeat, 3),
      beatsPerBar: BEATS_PER_BAR,
      firstDownbeat: round(firstDownbeat, 3),
      duration: round(duration, 3),
      sections,
      confidence: round(clamp01(0.5 * cAcf + 0.5 * cPhase), 2)
    };
  }
  function sectionsOf(all, low, n, hop, fps, duration, firstDownbeat, barLen) {
    const whole = () => [{ start: 0, end: round(duration, 3), energy: 1 }];
    if (!(barLen > 0)) return whole();
    const starts = [];
    for (let t = firstDownbeat - Math.ceil(firstDownbeat / barLen - 1e-9) * barLen; t < duration - 1e-6; t += barLen) starts.push(Math.max(0, t));
    if (starts.length > 1 && starts[1] - starts[0] < barLen * 0.5) starts.splice(1, 1);
    if (starts.length > 1 && duration - starts[starts.length - 1] < barLen * 0.5) starts.pop();
    const M = starts.length;
    if (M < 8) return whole();
    const eSum = new Float64Array(M), lSum = new Float64Array(M), cnt = new Float64Array(M);
    for (let m = 0; m < M; m++) {
      const a = Math.floor(starts[m] * fps);
      const b = Math.min(n, Math.floor((m + 1 < M ? starts[m + 1] : duration) * fps));
      for (let i = a; i < b; i++) {
        eSum[m] += all[i];
        lSum[m] += low[i];
      }
      cnt[m] = Math.max(1, b - a);
    }
    const db = new Float64Array(M), share = new Float64Array(M);
    for (let m = 0; m < M; m++) {
      db[m] = 10 * Math.log10(eSum[m] / (cnt[m] * hop) + 1e-10);
      share[m] = lSum[m] / (eSum[m] + 1e-12);
    }
    const minBars = M >= 24 ? 4 : 2;
    const nov = new Float64Array(M);
    for (let i = 1; i < M; i++) {
      const w = Math.min(4, i, M - i);
      if (w < 2) continue;
      let dl = 0, dr = 0, sl = 0, sr = 0;
      for (let j = 0; j < w; j++) {
        dl += db[i - 1 - j];
        dr += db[i + j];
        sl += share[i - 1 - j];
        sr += share[i + j];
      }
      nov[i] = Math.abs(dl - dr) / w / 6 + 2 * Math.abs(sl - sr) / w;
    }
    let novMax = 0;
    for (let i = 0; i < M; i++) if (nov[i] > novMax) novMax = nov[i];
    const thr = Math.max(0.25, novMax * 0.35);
    const peaks = [];
    for (let i = minBars; i <= M - minBars; i++) {
      if (nov[i] > 0 && nov[i] >= nov[i - 1] && (i + 1 >= M || nov[i] >= nov[i + 1])) peaks.push(i);
    }
    peaks.sort((a, b) => nov[b] - nov[a]);
    const cuts = [];
    for (const i of peaks) {
      if (cuts.length >= MAX_SECTIONS - 1) break;
      if (nov[i] < (cuts.length ? thr : MIN_NOVELTY)) break;
      if (cuts.every((c) => Math.abs(c - i) >= minBars)) cuts.push(i);
    }
    cuts.sort((a, b) => a - b);
    const edges = [0, ...cuts, M];
    const out = [];
    let loud = 0;
    const rmsOf = [];
    for (let s = 0; s + 1 < edges.length; s++) {
      let e = 0, c = 0;
      for (let m = edges[s]; m < edges[s + 1]; m++) {
        e += eSum[m];
        c += cnt[m];
      }
      const r = Math.sqrt(e / (c * hop));
      rmsOf.push(r);
      if (r > loud) loud = r;
    }
    for (let s = 0; s + 1 < edges.length; s++) {
      out.push({
        start: round(s === 0 ? 0 : starts[edges[s]], 3),
        end: round(s + 2 === edges.length ? duration : starts[edges[s + 1]], 3),
        energy: round(loud > 0 ? rmsOf[s] / loud : 1, 2)
      });
    }
    return out;
  }

  // scripts/.beatgrid-entry.ts
  window.SynBeatGrid = { analyzeBeatGrid };
})();
