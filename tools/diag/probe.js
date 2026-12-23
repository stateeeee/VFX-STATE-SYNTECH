/* TEMPORARY DIAGNOSIS (tools/diag/launch.cjs) — runs in the page before anything else.
   Records every freeze of the main thread, every slow synchronous call, and the
   browser's own account of the long frames. Read back as window.__diag. */
(() => {
  const D = (window.__diag = { gaps: [], calls: {}, slow: [], frames: [], media: [], paint: [] });
  const now = () => performance.now();
  const r = Math.round;
  performance.mark('diag:start');

  // A beat every 20 ms: a hole in it is a page that did not answer.
  let last = now();
  setInterval(() => {
    const t = now();
    if (t - last > 200) D.gaps.push([r(last), r(t - last)]);
    last = t;
  }, 20);
  // the freeze still going on when the page is asked (the beat has not come back yet)
  D.flush = () => { const t = now(); if (t - last > 200) { D.gaps.push([r(last), r(t - last)]); last = t; } };

  const where = () => (new Error().stack || '').split('\n').slice(3, 6)
    .map((s) => s.trim().replace(/^at /, '').replace(/https?:\/\/[^/]+/, '')).join(' < ');
  const note = (label, t, d) => {
    const c = (D.calls[label] ||= { n: 0, ms: 0, max: 0 });
    c.n++; c.ms += d; if (d > c.max) c.max = d;
    if (d > 30) D.slow.push([label, r(t), r(d), where()]);
  };
  const wrap = (proto, name, label = name) => {
    const d = proto && Object.getOwnPropertyDescriptor(proto, name);
    if (!d || typeof d.value !== 'function') return;
    const f = d.value;
    proto[name] = function (...a) {
      const t = now();
      try { return f.apply(this, a); } finally { note(typeof label === 'function' ? label(a) : label, t, now() - t); }
    };
  };
  const C = HTMLCanvasElement.prototype, C2 = CanvasRenderingContext2D.prototype;
  wrap(C, 'getContext', (a) => `getContext(${a[0]})`);
  wrap(C, 'toDataURL'); wrap(C, 'toBlob');
  for (const n of ['getImageData', 'putImageData', 'createImageData', 'drawImage', 'fillText', 'measureText', 'createPattern']) wrap(C2, n);
  for (const G of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) if (G)
    for (const n of ['readPixels', 'getParameter', 'getProgramParameter', 'getShaderParameter', 'linkProgram', 'compileShader', 'finish', 'getError', 'getExtension', 'getSupportedExtensions', 'getShaderPrecisionFormat', 'texImage2D'])
      wrap(G.prototype, n, `gl.${n}`);
  wrap(Element.prototype, 'getBoundingClientRect');
  wrap(HTMLMediaElement.prototype, 'play'); wrap(HTMLMediaElement.prototype, 'canPlayType'); wrap(HTMLMediaElement.prototype, 'load');
  wrap(window, 'getComputedStyle');
  for (const k of ['AudioContext', 'OfflineAudioContext']) {
    const K = window[k];
    if (K) window[k] = new Proxy(K, { construct(T, a, N) { const t = now(); try { return Reflect.construct(T, a, N); } finally { note(`new ${k}`, t, now() - t); } } });
  }

  // The browser's own breakdown of long frames: script · style+layout · the rest (paint, commit).
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (e.duration > 200) D.frames.push({
        at: r(e.startTime), ms: r(e.duration), render: e.renderStart ? r(e.renderStart - e.startTime) : -1,
        layout: e.styleAndLayoutStart ? r(e.styleAndLayoutStart - e.startTime) : -1,
        scripts: e.scripts.filter((s) => s.duration > 50).map((s) => `${s.invoker} ${r(s.duration)}ms (layout forced ${r(s.forcedStyleAndLayoutDuration)})`),
      });
    }).observe({ type: 'long-animation-frame', buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) D.paint.push([e.name, r(e.startTime)]); }).observe({ type: 'paint', buffered: true });
  } catch { /* older engine: the gaps are enough */ }
  for (const ev of ['loadstart', 'loadedmetadata', 'canplay', 'playing', 'ended'])
    document.addEventListener(ev, (e) => { if (e.target.dataset?.testid === 'intro-video') D.media.push([ev, r(now())]); }, true);
})();
