export type RaisedTitleVariant = 'lacca' | 'resina' | 'cromo';
export type RaisedTitleHandle = { destroy(): void };

/** Raised light on the existing, independently animated wordmark. */
export async function mountTitle(wordmark: HTMLElement, variant: RaisedTitleVariant = 'lacca'): Promise<RaisedTitleHandle> {
  if (!wordmark) throw new TypeError('mountTitle needs the hero wordmark');
  if (!['lacca', 'resina', 'cromo'].includes(variant)) throw new RangeError(`Unknown title variant: ${variant}`);
  await document.fonts.ready;
  let closed = false;
  const overlay = document.createElement('div');
  Object.assign(overlay.style, { position: 'absolute', inset: '0', pointerEvents: 'none', overflow: 'visible', zIndex: '1' });
  overlay.setAttribute('aria-hidden', 'true');
  const originals = [...wordmark.querySelectorAll('h1')].map(el => ({
    el,
    value: el.style.getPropertyValue('--syn-gel-tex-text'),
    priority: el.style.getPropertyPriority('--syn-gel-tex-text'),
  }));
  const resinTitles = variant === 'resina' ? originals.filter(({ el }) => el.classList.contains('hero-gel-text')).map(({ el }) => el) : [];
  for (const { el } of originals) el.style.setProperty('--syn-gel-tex-text', 'none');
  // Reuse the exact header CSS, including its day/night stops, without restarting
  // its clock: align the new animations to the already running header animation.
  for (const el of resinTitles) el.classList.remove('hero-gel-text');
  let syncFrame = 0;
  const isShimmer = (animation: Animation): animation is CSSAnimation =>
    'animationName' in animation && (animation as CSSAnimation).animationName === 'gradient-shimmer';
  function syncPhase(attempt = 0) {
    if (closed) return;
    const header = document.querySelector('span.hero-gradient');
    const source = header?.getAnimations().find(isShimmer);
    const targets = resinTitles.map(el => el.getAnimations().find(isShimmer));
    if (!source || source.currentTime == null || targets.some(a => !a) || (source.playState === 'running' && source.startTime == null)) {
      if (attempt < 8) syncFrame = requestAnimationFrame(() => syncPhase(attempt + 1));
      return;
    }
    for (const target of targets) {
      if (source.playState === 'paused') {
        target.pause();
        target.currentTime = source.currentTime;
      } else {
        target.startTime = source.startTime;
      }
    }
  }
  if (resinTitles.length) syncPhase();
  wordmark.appendChild(overlay);
  let frame = 0;

  function draw() {
    if (closed) return;
    overlay.replaceChildren();
    const parentRect = wordmark.getBoundingClientRect();
    for (const title of wordmark.querySelectorAll('h1')) {
      const rect = title.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const s = getComputedStyle(title);
      const scale = Math.min(devicePixelRatio || 1, 2);
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(rect.width * scale);
      canvas.height = Math.ceil(rect.height * scale);
      Object.assign(canvas.style, { position: 'absolute', left: `${rect.left - parentRect.left}px`, top: `${rect.top - parentRect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.scale(scale, scale);
      ctx.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
      ctx.textBaseline = 'alphabetic';
      if ('letterSpacing' in ctx) ctx.letterSpacing = s.letterSpacing;
      const text = title.textContent || '';
      const metrics = ctx.measureText(text);
      const ascent = metrics.fontBoundingBoxAscent || parseFloat(s.fontSize) * .8;
      const descent = metrics.fontBoundingBoxDescent || parseFloat(s.fontSize) * .2;
      const baseline = (rect.height - ascent - descent) / 2 + ascent;
      ctx.fillStyle = '#fff';
      ctx.fillText(text, 0, baseline);
      const w = canvas.width, h = canvas.height;
      const pixels = ctx.getImageData(0, 0, w, h);
      const alpha = new Uint8Array(w * h);
      const distance = new Float32Array(w * h);
      for (let i = 0; i < alpha.length; i++) {
        alpha[i] = pixels.data[i * 4 + 3];
        distance[i] = alpha[i] > 127 ? 1e4 : 0;
      }
      // Chamfer distance to the glyph boundary gives each letter its own rounded normal.
      const diagonal = Math.SQRT2;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!distance[i]) continue;
        let d = distance[i];
        d = Math.min(d, x ? distance[i - 1] + 1 : 1, y ? distance[i - w] + 1 : 1);
        if (x && y) d = Math.min(d, distance[i - w - 1] + diagonal);
        if (x + 1 < w && y) d = Math.min(d, distance[i - w + 1] + diagonal);
        distance[i] = d;
      }
      for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
        const i = y * w + x;
        if (!distance[i]) continue;
        let d = distance[i];
        d = Math.min(d, x + 1 < w ? distance[i + 1] + 1 : 1, y + 1 < h ? distance[i + w] + 1 : 1);
        if (x + 1 < w && y + 1 < h) d = Math.min(d, distance[i + w + 1] + diagonal);
        if (x && y + 1 < h) d = Math.min(d, distance[i + w - 1] + diagonal);
        distance[i] = d;
      }
      // A softly blurred distance field describes a continuous inflated surface.
      // Its gradient, rather than a hard bevel, supplies a normal at each pixel.
      let field = new Float32Array(distance.length);
      for (let i = 0; i < field.length; i++) field[i] = Math.sin(Math.PI / 2 * Math.min(1, distance[i] / (5.7 * scale)));
      const radius = Math.max(1, Math.round(1.6 * scale));
      for (let pass = 0; pass < 3; pass++) {
        const next = new Float32Array(field.length);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          let sum = 0, n = 0;
          for (let d = -radius; d <= radius; d++) {
            const xx = pass === 1 ? x : x + d, yy = pass === 1 ? y + d : y;
            if (xx >= 0 && xx < w && yy >= 0 && yy < h) { sum += field[yy * w + xx]; n++; }
          }
          next[y * w + x] = sum / n;
        }
        field = next;
      }
      const sample = (x, y) => field[Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))];
      const gauss = (v, center, width) => Math.exp(-(((v - center) / width) ** 2));
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x, p = i * 4;
        if (!alpha[i]) { pixels.data[p + 3] = 0; continue; }
        const dx = (sample(x + 1, y) - sample(x - 1, y)) * 4.5 * scale;
        const dy = (sample(x, y + 1) - sample(x, y - 1)) * 4.5 * scale;
        const norm = Math.hypot(dx, dy, 1);
        const nx = -dx / norm, ny = -dy / norm;
        const directional = -.48 * nx - .88 * ny;
        const edge = Math.min(1, Math.hypot(nx, ny));
        let value;
        if (variant === 'lacca') {
          value = .66 * directional - .12 + .70 * gauss(directional, .48, .14) * edge;
        } else if (variant === 'resina') {
          value = .27 * directional - .035 + .34 * gauss(directional, .58, .11) * edge + .10 * gauss(directional, -.50, .12) * edge;
        } else {
          value = .45 * directional - .35 * gauss(directional, .05, .30) + .75 * gauss(directional, .55, .22) + .46 * gauss(directional, -.55, .2);
        }
        value = Math.max(-.67, Math.min(.88, value));
        const color = value >= 0 ? 255 : 0;
        pixels.data[p] = pixels.data[p + 1] = pixels.data[p + 2] = color;
        pixels.data[p + 3] = Math.round(alpha[i] * Math.abs(value));
      }
      ctx.putImageData(pixels, 0, 0);
      overlay.appendChild(canvas);
    }
  }
  const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw); };
  const observer = new ResizeObserver(schedule);
  observer.observe(wordmark);
  wordmark.querySelectorAll('h1').forEach(el => observer.observe(el));
  draw();
  return { destroy() { closed = true; cancelAnimationFrame(frame); cancelAnimationFrame(syncFrame); observer.disconnect(); overlay.remove(); for (const el of resinTitles) el.classList.add('hero-gel-text'); for (const { el, value, priority } of originals) { if (value) el.style.setProperty('--syn-gel-tex-text', value, priority); else el.style.removeProperty('--syn-gel-tex-text'); } } };
}
