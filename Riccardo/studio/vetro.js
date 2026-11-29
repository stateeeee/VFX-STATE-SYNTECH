const SVG = 'http://www.w3.org/2000/svg';
const graphDefs = '[data-testid="nodal-svg"] > defs';
const nodeFaces = [
  '[data-testid="nodal-input"] > rect:first-child',
  '[data-testid="nodal-output"] > rect:first-child',
  '[data-testid^="nodal-node-"] > g > rect[rx="9"]',
].join(',');
const surfaces = [
  '[data-testid^="effect-card-"]', '[data-testid="nodal-add"]', '[data-testid="ai-status"]',
  'div:has(> div > .syn-gemini-mark):has(> h2)',
  'div:has(> div > [data-testid="nodal-add"]) + div > span',
  '[data-testid="ai-active-card"]', 'form:has([data-testid="ai-key-input"])',
  'div:has(> [data-testid="ai-key-input"])', 'div:has(> [data-testid="ai-key-masked"])',
  '[data-testid="ai-model-button"]', '[data-testid^="audio-meter-track"]',
].join(',');

function svgElement(doc, name, attrs) {
  const element = doc.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  return element;
}

// A rounded-rectangle signed distance supplies the local surface normal.
// Its shoulder bends light inwards and returns to a plane at the clear centre.
function normalMap(doc, width, height, radius, band) {
  const canvas = doc.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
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
      const shoulder = Math.sin(Math.PI * t) * (1 - .35 * t);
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

export function installGlass(root = document) {
  const doc = root.ownerDocument ?? root;
  const target = root.documentElement ?? root;
  const disposable = new Map();
  const maps = new Map();
  const anchors = new Map();
  const filters = svgElement(doc, 'svg', {width: 0, height: 0, 'aria-hidden': true});
  filters.style.cssText = 'position:absolute;inset:0;pointer-events:none';
  const library = svgElement(doc, 'defs', {});
  filters.append(library);
  doc.body.append(filters);
  let serial = 0;

  function addNodePaint(defs) {
    if (defs.querySelector('#riccardo-node-glass')) return;
    const glass = svgElement(doc, 'linearGradient', {
      id: 'riccardo-node-glass', x1: '0%', y1: '0%', x2: '55%', y2: '100%',
    });
    for (const [offset, tone, opacity] of [
      ['0%', 'hi', '.72'], ['17%', 'mid', '.65'], ['45%', 'mid', '.20'], ['78%', 'mid', '.20'], ['100%', 'lo', '.5'],
    ]) {
      glass.append(svgElement(doc, 'stop', {
        offset, 'stop-color': `var(--rv-node-${tone})`, 'stop-opacity': opacity,
      }));
    }
    const edge = svgElement(doc, 'linearGradient', {
      id: 'riccardo-node-edge', x1: '3%', y1: '0%', x2: '78%', y2: '100%',
    });
    for (const [offset, color] of [
      ['0%', '#e2dfe2'], ['18%', '#98959a'], ['57%', '#454447'], ['100%', '#878489'],
    ]) edge.append(svgElement(doc, 'stop', {offset, 'stop-color': color}));
    const bevel = svgElement(doc, 'filter', {
      id: 'riccardo-node-bevel', x: '-10%', y: '-12%', width: '120%', height: '125%',
      'color-interpolation-filters': 'sRGB',
    });
    bevel.append(svgElement(doc, 'feDropShadow', {
      dx: '0', dy: '1', stdDeviation: '.65', 'flood-color': '#0b0910', 'flood-opacity': '.24',
    }));
    defs.append(glass, edge, bevel);
  }

  function release(entry) {
    const previous = maps.get(entry.key);
    if (previous && --previous.count === 0) {
      previous.filter.remove();
      maps.delete(entry.key);
    }
    entry.key = null;
  }

  function place(entry) {
    const { source, lens, anchor, svg } = entry;
    const bounds = source.getBoundingClientRect();
    const box = anchor.getBoundingClientRect();
    Object.assign(lens.style, {
      left: (bounds.x - box.x - anchor.clientLeft + anchor.scrollLeft) + 'px',
      top: (bounds.y - box.y - anchor.clientTop + anchor.scrollTop) + 'px',
      width: bounds.width + 'px', height: bounds.height + 'px',
    });
    const width = Math.round(lens.clientWidth), height = Math.round(lens.clientHeight);
    if (!width || !height) return;
    const radius = Math.min(width / 2, height / 2, svg
      ? source.rx.baseVal.value * bounds.width / (source.width.baseVal.value || 1)
      : parseFloat(getComputedStyle(source).borderTopLeftRadius) || 0);
    lens.style.borderRadius = radius + 'px';
    const band = Math.min(6, Math.max(2.2, Math.min(width, height) * .15));
    const key = [width, height, radius.toFixed(1)].join('-');
    if (entry.key === key) return;
    release(entry);
    let cached = maps.get(key);
    if (!cached) {
      const id = 'riccardo-refraction-' + ++serial;
      const filter = svgElement(doc, 'filter', {
        id, x: 0, y: 0, width: '100%', height: '100%', 'color-interpolation-filters': 'sRGB',
      });
      filter.append(svgElement(doc, 'feImage', {
        href: normalMap(doc, width, height, radius, band), width: '100%', height: '100%',
        preserveAspectRatio: 'none', result: 'normals',
      }), svgElement(doc, 'feDisplacementMap', {
        in: 'SourceGraphic', in2: 'normals', scale: (band * .70).toFixed(2),
        xChannelSelector: 'R', yChannelSelector: 'G',
      }));
      library.append(filter);
      cached = { id, filter, count: 0 };
      maps.set(key, cached);
    }
    cached.count++;
    entry.key = key;
    // Clip the flat central region entirely: it has no filter sampling or interpolation.
    lens.style.setProperty('--ric-optical-width', band + 'px');
    lens.style.setProperty('--ric-optical-filter', `url("#${cached.id}")`);
  }

  const resized = new ResizeObserver(records => {
    for (const {target} of records) {
      const entry = disposable.get(target);
      if (entry) place(entry);
    }
  });

  function attach(source, svg) {
    if (disposable.has(source)) return;
    const face = svg ? source.ownerSVGElement : source;
    const anchor = face.parentElement;
    if (!anchors.has(anchor)) {
      anchor.classList.toggle('ric-optic-anchor', getComputedStyle(anchor).position === 'static');
      anchors.set(anchor, 0);
    }
    anchors.set(anchor, anchors.get(anchor) + 1);
    face.classList.add('ric-optic-face');
    if (getComputedStyle(face).position === 'static') face.classList.add('ric-optic-host');
    const lens = doc.createElement('i');
    lens.className = svg ? 'ric-lens ric-node-lens' : 'ric-lens';
    lens.setAttribute('aria-hidden', 'true');
    // Sample the scene *before* the original foreground paints. A lens drawn
    // over the finished control would sample and repeat its lettering and rim.
    anchor.insertBefore(lens, face);
    const entry = { source, anchor, face, svg, lens, key: null };
    disposable.set(source, entry);
    resized.observe(source);
    place(entry);
  }
  function remove(source, entry) {
    resized.unobserve(source);
    release(entry);
    entry.lens.remove();
    disposable.delete(source);
    if (![...disposable.values()].some(other => other.face === entry.face)) {
      entry.face.classList.remove('ric-optic-host', 'ric-optic-face');
    }
    const count = anchors.get(entry.anchor) - 1;
    if (!count) {
      entry.anchor.classList.remove('ric-optic-anchor');
      anchors.delete(entry.anchor);
    } else anchors.set(entry.anchor, count);
  }

  // React can replace a status pill, a search result, or the entire SVG.
  function discover() {
    for (const [source, entry] of disposable) {
      if (!source.isConnected) remove(source, entry);
    }
    root.querySelectorAll(graphDefs).forEach(addNodePaint);
    root.querySelectorAll(surfaces).forEach(el => attach(el, false));
    root.querySelectorAll(nodeFaces).forEach(el => attach(el, true));
  }
  discover();
  const observer = new MutationObserver(records => {
    let explore = false, repaintNodes = false;
    for (const record of records) {
      if (record.type === 'attributes') {
        if (record.target.closest('[data-testid="nodal-svg"]')) repaintNodes = true;
      } else if ([...record.addedNodes, ...record.removedNodes].some(n =>
        n.nodeType === 1 && !filters.contains(n) && !n.matches('.ric-lens, filter, linearGradient, stop, feImage, feDisplacementMap')
      )) explore = true;
    }
    if (explore) {
      discover();
      for (const entry of disposable.values()) place(entry);
    }
    if (repaintNodes) {
      for (const entry of disposable.values()) if (entry.svg) place(entry);
    }
  });
  observer.observe(target, { childList: true, subtree: true, attributes: true,
    attributeFilter: ['x', 'y', 'width', 'height', 'viewBox', 'transform'] });
  return () => {
    observer.disconnect();
    resized.disconnect();
    for (const [source, entry] of disposable) remove(source, entry);
    filters.remove();
    root.querySelectorAll(`${graphDefs} > :is(#riccardo-node-glass, #riccardo-node-edge, #riccardo-node-bevel)`)
      .forEach(node => node.remove());
  };
}
