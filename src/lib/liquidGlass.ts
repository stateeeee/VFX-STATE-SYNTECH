/* Liquid Glass refraction lens (ported from Riccardo/studio/vetro.js).
   For every glass surface an <i class="syn-glass-lens"> is placed BEFORE the face. It
   backdrop-filters the pixels behind it through an feDisplacementMap driven by a
   rounded-rectangle normal map, so the shoulder of the glass bends the scene while
   the clear centre stays flat. The paint itself lives in liquidGlass.css; the node
   gradients live in NodalComposition's <defs>. */

const SVG = 'http://www.w3.org/2000/svg';
const NODE_FACES = [
  '[data-testid="nodal-input"] > rect:first-child',
  '[data-testid="nodal-output"] > rect:first-child',
  '[data-testid^="nodal-node-"] > g > rect[rx="9"]',
].join(',');
const SURFACES = [
  '[data-testid^="effect-card-"]',
  '[data-testid="nodal-add"]',
  '[data-testid="nodal-status"]',
  '[data-testid="ai-status"]',
  '.syn-glass-card',
  '.syn-glass-field',
].join(',');
const OWN = '.syn-glass-lens, filter, feImage, feDisplacementMap';

interface MapEntry { id: string; filter: SVGElement; count: number }
interface Entry {
  source: Element;
  anchor: HTMLElement;
  face: Element;
  svg: boolean;
  lens: HTMLElement;
  key: string | null;
}

function svgEl(doc: Document, name: string, attrs: Record<string, string | number>): SVGElement {
  const el = doc.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/* The signed distance of a rounded rectangle gives the surface normal: the shoulder
   bends light inwards and returns to a plane at the clear centre. */
function normalMap(doc: Document, width: number, height: number, radius: number, band: number): string {
  const canvas = doc.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  // CPU canvas: read back from the GPU, toDataURL() waits for the Mac's first shader compile (seconds, before the intro)
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '';
  const image = ctx.createImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x + 0.5 - width / 2, dy = y + 0.5 - height / 2;
      const ax = Math.abs(dx) - (width / 2 - radius);
      const ay = Math.abs(dy) - (height / 2 - radius);
      const cx = Math.max(ax, 0), cy = Math.max(ay, 0);
      const corner = Math.hypot(cx, cy);
      const depth = radius - corner - Math.min(Math.max(ax, ay), 0);
      let nx = corner ? cx / corner : Number(ax >= ay);
      let ny = corner ? cy / corner : Number(ay > ax);
      const t = Math.max(0, Math.min(1, depth / band));
      const shoulder = Math.sin(Math.PI * t) * (1 - 0.35 * t);
      nx *= Math.sign(dx) * shoulder;
      ny *= Math.sign(dy) * shoulder;
      const i = 4 * (width * y + x);
      image.data[i] = Math.round(127.5 - 127.5 * nx);
      image.data[i + 1] = Math.round(127.5 - 127.5 * ny);
      image.data[i + 2] = 128;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL();
}

export function installGlass(root: Document = document): () => void {
  const doc = root;
  const entries = new Map<Element, Entry>();
  const maps = new Map<string, MapEntry>();
  const anchors = new Map<HTMLElement, number>();
  const filters = svgEl(doc, 'svg', { width: 0, height: 0, 'aria-hidden': 'true' }) as SVGSVGElement;
  filters.style.cssText = 'position:absolute;inset:0;pointer-events:none';
  const library = svgEl(doc, 'defs', {});
  filters.append(library);
  let serial = 0;
  const mountFilters = () => { if (!filters.isConnected && doc.body) doc.body.append(filters); };
  mountFilters();

  function release(entry: Entry) {
    if (entry.key === null) return;
    const prev = maps.get(entry.key);
    if (prev && --prev.count === 0) {
      prev.filter.remove();
      maps.delete(entry.key);
    }
    entry.key = null;
  }

  function place(entry: Entry) {
    const { source, lens, anchor, svg } = entry;
    if (!source.isConnected) return;
    const bounds = source.getBoundingClientRect();
    const box = anchor.getBoundingClientRect();
    Object.assign(lens.style, {
      left: bounds.x - box.x - anchor.clientLeft + anchor.scrollLeft + 'px',
      top: bounds.y - box.y - anchor.clientTop + anchor.scrollTop + 'px',
      width: bounds.width + 'px',
      height: bounds.height + 'px',
    });
    const width = Math.round(lens.clientWidth), height = Math.round(lens.clientHeight);
    if (!width || !height) return;
    let radius: number;
    if (svg) {
      const r = source as SVGRectElement;
      radius = r.rx.baseVal.value * bounds.width / (r.width.baseVal.value || 1);
    } else {
      radius = parseFloat(getComputedStyle(source).borderTopLeftRadius) || 0;
    }
    radius = Math.min(width / 2, height / 2, radius);
    lens.style.borderRadius = radius + 'px';
    const band = Math.min(6, Math.max(2.2, Math.min(width, height) * 0.15));
    const key = [width, height, radius.toFixed(1)].join('-');
    if (entry.key === key) return;
    release(entry);
    let cached = maps.get(key);
    if (!cached) {
      const id = 'syn-glass-refraction-' + ++serial;
      const filter = svgEl(doc, 'filter', {
        id, x: 0, y: 0, width: '100%', height: '100%', 'color-interpolation-filters': 'sRGB',
      });
      filter.append(
        svgEl(doc, 'feImage', {
          href: normalMap(doc, width, height, radius, band),
          width: '100%', height: '100%', preserveAspectRatio: 'none', result: 'normals',
        }),
        svgEl(doc, 'feDisplacementMap', {
          in: 'SourceGraphic', in2: 'normals', scale: (band * 0.7).toFixed(2),
          xChannelSelector: 'R', yChannelSelector: 'G',
        }),
      );
      library.append(filter);
      cached = { id, filter, count: 0 };
      maps.set(key, cached);
    }
    cached.count++;
    entry.key = key;
    // the flat centre is clipped out of the lens entirely (mask), so only the shoulder samples
    lens.style.setProperty('--syn-glass-optical-width', band + 'px');
    lens.style.setProperty('--syn-glass-optical-filter', `url("#${cached.id}")`);
  }

  const resized = new ResizeObserver((records) => {
    for (const { target } of records) {
      const entry = entries.get(target);
      if (entry) place(entry);
    }
  });

  function attach(source: Element, svg: boolean) {
    if (entries.has(source)) return;
    const face: Element | null = svg ? (source as SVGElement).ownerSVGElement : source;
    const anchor = face?.parentElement;
    if (!face || !anchor) return;
    if (!anchors.has(anchor)) {
      anchor.classList.toggle('syn-glass-optic-anchor', getComputedStyle(anchor).position === 'static');
      anchors.set(anchor, 0);
    }
    anchors.set(anchor, (anchors.get(anchor) ?? 0) + 1);
    face.classList.add('syn-glass-optic-face');
    if (getComputedStyle(face).position === 'static') face.classList.add('syn-glass-optic-host');
    const lens = doc.createElement('i');
    lens.className = svg ? 'syn-glass-lens syn-glass-node-lens' : 'syn-glass-lens';
    lens.setAttribute('aria-hidden', 'true');
    // sample the scene BEFORE the foreground paints, else the lens would repeat lettering/rim
    anchor.insertBefore(lens, face);
    const entry: Entry = { source, anchor, face, svg, lens, key: null };
    entries.set(source, entry);
    resized.observe(source);
    place(entry);
  }

  function remove(source: Element, entry: Entry) {
    resized.unobserve(source);
    release(entry);
    entry.lens.remove();
    entries.delete(source);
    if (![...entries.values()].some((o) => o.face === entry.face)) {
      entry.face.classList.remove('syn-glass-optic-host', 'syn-glass-optic-face');
    }
    const count = (anchors.get(entry.anchor) ?? 1) - 1;
    if (!count) {
      entry.anchor.classList.remove('syn-glass-optic-anchor');
      anchors.delete(entry.anchor);
    } else anchors.set(entry.anchor, count);
  }

  // React can replace a pill, a menu or the whole SVG: keep the set in sync.
  function discover() {
    mountFilters();
    for (const [source, entry] of entries) if (!source.isConnected) remove(source, entry);
    doc.querySelectorAll(SURFACES).forEach((el) => attach(el, false));
    doc.querySelectorAll(NODE_FACES).forEach((el) => attach(el, true));
  }

  // One rAF per frame; an "explore" request is never lost to an earlier "place only" one.
  let queued = 0;
  let wantDiscover = false;
  const schedule = (nodes: boolean) => {
    wantDiscover ||= nodes;
    if (queued) return;
    queued = requestAnimationFrame(() => {
      queued = 0;
      const explore = wantDiscover;
      wantDiscover = false;
      if (explore) discover();
      for (const entry of entries.values()) place(entry);
    });
  };

  /* Only DOM changes that can add or remove a glass surface trigger a full discover(): the Lab's
     nodal ports remount ~24×/s, and a document-wide query on each of those was wasted work. */
  const GLASS = `${SURFACES},${NODE_FACES}`;
  const addsGlass = (n: Node) => n.nodeType === 1 && !filters.contains(n) && !(n as Element).matches(OWN)
    && ((n as Element).matches(GLASS) || !!(n as Element).querySelector(GLASS));
  const dropsGlass = (n: Node) => {
    for (const source of entries.keys()) if (n === source || n.contains(source)) return true;
    return false;
  };

  discover();
  const observer = new MutationObserver((records) => {
    let explore = false, repaint = false;
    for (const rec of records) {
      if (rec.type === 'attributes') {
        if ((rec.target as Element).closest?.('[data-testid="nodal-svg"]')) repaint = true;
      } else if ([...rec.addedNodes].some(addsGlass) || [...rec.removedNodes].some(dropsGlass)) {
        explore = true;
      } else {
        repaint = true; // other DOM changes can still move a surface: re-place the lenses (cheap)
      }
    }
    if (explore) schedule(true);
    else if (repaint) schedule(false);
  });
  observer.observe(doc.documentElement, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ['x', 'y', 'width', 'height', 'viewBox', 'transform'],
  });

  return () => {
    observer.disconnect();
    resized.disconnect();
    if (queued) cancelAnimationFrame(queued);
    for (const [source, entry] of entries) remove(source, entry);
    filters.remove();
  };
}
