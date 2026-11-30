import {
  coreBeat, drawGraphSphere, drawOrbitPulse, drawPlanetOrbit, graphLoopPhase,
  orbitArrival, ORBITS, orbitRelay, planetOrbit, planetPosition,
} from '../../src/components/brainGraphAppearance';

const TAU = 2 * Math.PI;
const labels = [
  'ANALOG', 'ANAMORPHIC', 'BLOB REVEAL', 'BLOB TRACKER', 'BOKEH',
  'INVISIBLE', 'PAINTING', 'POINTCLOUD', 'QUADTREE', 'TIME MACHINE',
];
const ids = [
  'analog', 'anamorphic_lab', 'blob_reveal', 'blob_tracker', 'bokeh',
  'invisible', 'painting', 'pointcloud', 'quadtree', 'time_machine',
];
const atomicHeadings = labels.map((_, i) => {
  const node = planetPosition({ x: 0, y: 0 }, planetOrbit(1, i), 0, i, labels.length);
  return Math.atan2(node.y, node.x);
});
const fraction = (value) => value - Math.floor(value);
const seed = (i) => fraction(Math.sin(i * 127.1 + 311.7) * 43758.5453);
const clusters = labels.map((_, i) => Array.from({ length: 14 }, (_, j) => {
  const key = i * 37 + j;
  const branch = j % 3;
  const position = Math.floor(j / 3);
  return {
    angle: (branch - 1) * 1.04 + (seed(key) - 0.5) * 0.51,
    distance: 8 + position * 5.6 + seed(key + 200) * 5,
    size: 0.43 + seed(key + 400) * 1.21,
    layer: (seed(key + 800) - 0.5) * 0.24,
    parent: position ? j - 3 : null,
  };
}));
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function dot(ctx, x, y, radius, color) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fillStyle = color;
  ctx.fill();
}

function line(ctx, a, b, color, width = 0.65) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function planet(ctx, x, y, radius, index, day) {
  const hue = 265;
  const tone = (index % 5 - 2) * 1.8;
  const fill = ctx.createRadialGradient(x - radius * 0.37, y - radius * 0.45, 0, x, y, radius);
  fill.addColorStop(0, `hsl(${hue} 92% ${day ? 85 : 91}%)`);
  fill.addColorStop(0.51, `hsl(${hue} 69% ${(day ? 59 : 65) + tone}%)`);
  fill.addColorStop(0.86, `hsl(${hue} 62% 36%)`);
  fill.addColorStop(1, `hsl(${hue} 57% ${day ? 28 : 24}%)`);
  dot(ctx, x, y, radius, fill);
  if (radius < 3) return;
  ctx.beginPath();
  ctx.ellipse(x - radius * 0.06, y + radius * 0.08, radius * 0.83, radius * 0.59, -0.37, 0.13, 2.24);
  ctx.strokeStyle = 'rgba(24,7,45,.24)';
  ctx.lineWidth = Math.max(0.35, radius * 0.09);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(x - radius * 0.11, y - radius * 0.09, radius * 0.78, radius * 0.53, -0.37, 3.76, 5.02);
  ctx.strokeStyle = 'rgba(235,211,255,.24)';
  ctx.lineWidth = Math.max(0.35, radius * 0.055);
  ctx.stroke();
  for (let grain = 0; grain < 24; grain++) {
    const angle = grain * 2.39996;
    const offset = radius * 0.92 * Math.sqrt((grain + 1) / 25);
    const opacity = 0.04 + fraction(grain * 0.41) * 0.17;
    dot(ctx, x + Math.cos(angle) * offset, y + Math.sin(angle) * offset, 0.36,
      `rgba(229,220,255,${opacity})`);
  }
}

// Bake the lighting once. The sprite uses surface normals from a sphere, so
// the terminator, specular lobe and bounce light follow the curvature.
const sphereSprites = new Map();
function shadeSphere(ctx, x, y, radius, pearl, day) {
  const key = (pearl ? 'pearl' : 'violet') + (day ? '-day' : '-night');
  if (!sphereSprites.has(key)) {
    const sprite = ctx.canvas.ownerDocument.createElement('canvas');
    const size = 96;
    sprite.width = sprite.height = size;
    const paint = sprite.getContext('2d');
    const pixels = paint.createImageData(size, size);
    const base = pearl ? [219, 215, 230] : [143, 83, 220];
    const reflectedLight = [53, 34, 83];
    for (let row = 0; row < size; row++) {
      for (let col = 0; col < size; col++) {
        const nx = (col + .5) / (size / 2) - 1;
        const ny = (row + .5) / (size / 2) - 1;
        const distance = Math.hypot(nx, ny);
        const opacity = clamp((1 - distance) * size / 1.8, 0, 1);
        if (!opacity) continue;
        const nz = Math.sqrt(Math.max(0, 1 - distance ** 2));
        const diffuse = Math.max(0, -.45 * nx - .50 * ny + .73 * nz);
        const highlight = Math.max(0, -.24 * nx - .29 * ny + .924 * nz) ** 32;
        const bounce = Math.max(0, .76 * nx + .52 * ny + .38 * nz) * (1 - nz) ** 1.4;
        const surface = .24 + .72 * diffuse + (day ? .04 : 0);
        const index = (row * size + col) * 4;
        for (let channel = 0; channel < 3; channel++) {
          pixels.data[index + channel] = base[channel] * surface
            + reflectedLight[channel] * bounce
            + (pearl ? 74 : 112) * highlight;
        }
        pixels.data[index + 3] = opacity * 255;
      }
    }
    paint.putImageData(pixels, 0, 0);
    sphereSprites.set(key, sprite);
  }
  ctx.drawImage(sphereSprites.get(key), x - radius, y - radius, radius * 2, radius * 2);
}

function core(ctx, x, y, radius, day, time, ring) {
  const swell = 1 + 0.055 * Math.sin(time * 2.6);
  const glow = ctx.createRadialGradient(x, y - radius * 0.39, 0, x, y - radius * 0.39, radius * 1.3);
  glow.addColorStop(0, day ? 'rgba(134,83,223,.35)' : 'rgba(198,171,255,.52)');
  glow.addColorStop(1, 'rgba(159,101,252,0)');
  dot(ctx, x, y - radius * 0.39, radius * 1.3, glow);
  if (ring) {
    dot(ctx, x, y, radius, day ? 'rgba(244,237,255,.91)' : 'rgba(22,13,32,.94)');
    ctx.strokeStyle = day ? 'rgba(111,66,174,.64)' : 'rgba(194,168,247,.62)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  ctx.save();
  ctx.shadowColor = day ? 'rgba(124,72,209,.75)' : 'rgba(212,185,255,.85)';
  ctx.shadowBlur = radius * 0.32;
  if (ring) dot(ctx, x, y - radius * 0.41, radius * 0.18 * swell, '#fff');
  else shadeSphere(ctx, x, y - radius * .29, radius * .42 * swell, true, day);
  ctx.restore();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = day ? '#49276b' : '#f5edff';
  ctx.font = `600 ${radius * 0.28}px "Space Grotesk", sans-serif`;
  ctx.fillText('VFX', x, y + radius * (ring ? .07 : .34));
  ctx.font = `600 ${radius * 0.27}px "Space Grotesk", sans-serif`;
  ctx.fillText('Syntech', x, y + radius * (ring ? .38 : .65));
}

function drawPianeti(ctx, center, hubs, radius, time, color, day) {
  hubs.forEach((hub, i) => {
    line(ctx, center, hub, color(day ? 0.32 : 0.27));
    for (let bead = 0; bead < 2; bead++) {
      const progress = fraction(time * 0.28 + i * 0.193 + bead * 0.36);
      const x = center.x + (hub.x - center.x) * progress;
      const y = center.y + (hub.y - center.y) * progress;
      const size = (0.75 + 1.75 * progress) * clamp(radius / 128, 0.7, 1.4);
      ctx.save();
      ctx.globalAlpha = Math.sin(progress * Math.PI) * (bead ? 0.53 : 0.94);
      planet(ctx, x, y, size, i, day);
      ctx.restore();
    }
  });
}

function sphereProjection(center, radius, time, lean) {
  const tilt = time * 0.25 + 0.24 + lean;
  const cosine = Math.cos(tilt);
  const sine = Math.sin(tilt);
  return (x, y, z) => {
    const depth = y * sine + z * cosine;
    const perspective = radius / (1 - depth * 0.18);
    return {
      x: center.x + x * perspective,
      y: center.y + (y * cosine - z * sine) * perspective,
      depth,
    };
  };
}

// The shell consists of the branches of the ten modules. Some terminals sit
// near their hub, others occupy the caps and connect to neighbouring branches.
function sphereNetwork() {
  const direction = (angle, latitude) => [
    Math.cos(angle) * Math.cos(latitude), Math.sin(angle) * Math.cos(latitude), Math.sin(latitude),
  ];
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const hubDirections = labels.map((_, i) => {
    const angle = -Math.PI / 2 + i * TAU / labels.length;
    return direction(angle, 0.56 * Math.sin(angle * 3 + 0.62));
  });
  const terminals = hubDirections.map((_, i) => {
    const angle = -Math.PI / 2 + i * TAU / labels.length;
    const latitude = 0.56 * Math.sin(angle * 3 + 0.62);
    return Array.from({ length: 4 }, (_, j) => {
      const spread = 0.14 + j * 0.034;
      const heading = j * 2.4 + i;
      return direction(angle + spread * Math.cos(heading), latitude + spread * Math.sin(heading));
    });
  });
  const shellCount = labels.length * (clusters[0].length - terminals[0].length);
  const shell = Array.from({ length: shellCount }, (_, j) => {
    const latitude = Math.asin(1 - 2 * (j + 0.5) / shellCount);
    return direction(j * 2.399963 + (seed(j) - 0.5) * 0.18, latitude + (seed(j + 50) - 0.5) * 0.12);
  });
  // Match the spatial samples to their nearest available branch, with the
  // same number of identifiable terminals and pointer springs per module.
  const assignments = shell.flatMap((point, j) => hubDirections.map((hub, index) =>
    ({ j, index, distance: distance(point, hub) }))).sort((a, b) => a.distance - b.distance);
  const placed = new Set();
  for (const { j, index } of assignments) {
    if (placed.has(j) || terminals[index].length === clusters[index].length) continue;
    terminals[index].push(shell[j]);
    placed.add(j);
  }

  const vertices = hubDirections.flatMap((hub, i) => [hub, ...terminals[i]]);
  const links = [];
  for (let a = 0; a < vertices.length; a++) {
    for (let b = a + 1; b < vertices.length; b++) {
      const va = vertices[a], vb = vertices[b];
      const length = distance(va, vb);
      if (length > 0.63) continue;
      // Gabriel neighbours connect through empty local space instead of
      // laying a second, unrelated latitude/longitude grid over the graph.
      const midpoint = va.map((v, i) => (v + vb[i]) / 2);
      if (vertices.some((v, i) => i !== a && i !== b && distance(v, midpoint) < length * 0.51)) continue;
      const norm = Math.hypot(...midpoint);
      links.push({ a, b, arc: midpoint.map(v => v / norm), pulse: seed(a * 19 + b) > 0.89 });
    }
  }
  return { terminals, links };
}

function drawSphereLight(ctx, center, radius, day) {
  // Perspective moves the silhouette slightly past the equator.
  const rim = radius / Math.sqrt(1 - 0.18 ** 2);
  const light = ctx.createRadialGradient(center.x - rim * .35, center.y - rim * .46, 0,
    center.x + rim * .12, center.y + rim * .20, rim * 1.4);
  light.addColorStop(0, day ? 'rgba(151,119,221,.07)' : 'rgba(155,121,220,.13)');
  light.addColorStop(.6, day ? 'rgba(130,97,195,.05)' : 'rgba(85,52,134,.085)');
  light.addColorStop(1, day ? 'rgba(110,85,166,.13)' : 'rgba(44,28,73,.17)');
  dot(ctx, center.x, center.y, rim, light);
  const edge = ctx.createLinearGradient(center.x - rim, center.y - rim, center.x + rim, center.y + rim);
  edge.addColorStop(0, day ? 'rgba(108,76,171,.39)' : 'rgba(207,185,253,.68)');
  edge.addColorStop(.55, day ? 'rgba(124,92,172,.15)' : 'rgba(181,150,227,.16)');
  edge.addColorStop(1, 'rgba(108,74,159,.22)');
  ctx.strokeStyle = edge;
  ctx.lineWidth = 0.75;
  ctx.stroke();
}

function drawSphereConnections(ctx, network, hubs, project, time, color, day) {
  const vertices = hubs.flatMap(hub => [hub, ...hub.satellites]);
  // Split each short geodesic at its on-surface midpoint. Front fibres
  // brighten smoothly and naturally cover the more distant connections.
  const strokes = network.links.map(link => {
    const a = vertices[link.a], b = vertices[link.b];
    const mid = project(...link.arc);
    return { a, b, mid, depth: (a.depth + mid.depth + b.depth) / 3, pulse: link.pulse, phase: link.a };
  }).sort((a, b) => a.depth - b.depth);
  for (const { a, b, mid, depth, pulse, phase } of strokes) {
    const lit = clamp((depth + .12) / 1.12, 0, 1);
    const alpha = depth < 0 ? .09 + (depth + 1) * .13 : .34 + .39 * lit;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(2 * mid.x - (a.x + b.x) * .5, 2 * mid.y - (a.y + b.y) * .5, b.x, b.y);
    ctx.strokeStyle = color(alpha);
    ctx.lineWidth = .58 + .37 * lit;
    ctx.stroke();
    if (pulse && depth > 0) {
      const t = fraction(time * .22 + phase * .21);
      const u = 1 - t;
      const x = u*u*a.x + 2*u*t*(2*mid.x - (a.x + b.x)*.5) + t*t*b.x;
      const y = u*u*a.y + 2*u*t*(2*mid.y - (a.y + b.y)*.5) + t*t*b.y;
      dot(ctx, x, y, 1 + .36 * lit, color(Math.sin(t * Math.PI) * .86));
    }
  }
  const terminals = hubs.flatMap(hub => hub.satellites).sort((a, b) => a.depth - b.depth);
  terminals.forEach(point => {
    const lit = Math.max(0, point.depth);
    const twinkle = .94 + .06 * Math.sin(time + point.phase);
    ctx.globalAlpha = (point.depth < 0 ? .34 : .70 + .30 * lit) * twinkle;
    const bead = clamp(point.size * .68 + .48 + .52 * lit, .62, 2.75);
    dot(ctx, point.x, point.y, bead, day ? '#7651a9' : '#bc9ef1');
    if (bead > 1.38 && lit > .27) {
      dot(ctx, point.x - bead * .24, point.y - bead * .28, bead * .39, day ? '#cbb4f0' : '#f1e6ff');
    }
  });
  ctx.globalAlpha = 1;
}

function drawSphereSpokes(ctx, center, hubs, time, color) {
  hubs.forEach((hub, i) => {
    const front = hub.depth >= 0;
    line(ctx, center, hub, color(front ? .27 : .12), front ? .72 : .53);
    const progress = fraction(time * .27 + i * .14);
    const x = center.x + (hub.x - center.x) * progress;
    const y = center.y + (hub.y - center.y) * progress;
    dot(ctx, x, y, front ? 1.7 : .85, color((front ? .94 : .48) * Math.sin(progress * Math.PI)));
  });
}

function drawSatellites(ctx, hubs, variant, color, day, twinklePhase, front, twinkleDepth = 0.12) {
  const satellites = hubs.flatMap((hub) => hub.satellites
    .map((point) => ({ point, anchor: point.parent === null ? hub : hub.satellites[point.parent] })))
    .filter(({ point }) => variant !== 'sfera' || (point.depth >= 0) === front)
    .sort((a, b) => a.point.depth - b.point.depth);
  satellites.forEach(({ point, anchor }) => {
    const depthOpacity = variant === 'sfera' && point.depth < 0 ? 0.49 : 1;
    line(ctx, anchor, point, color((point.parent === null ? 0.29 : 0.20) * depthOpacity), 0.58);
    const twinkle = 1 - twinkleDepth * (1 - Math.sin(twinklePhase + point.phase));
    ctx.save();
    ctx.globalAlpha = depthOpacity * twinkle;
    if (point.size > 1.25 && variant === 'pianeti') {
      planet(ctx, point.x, point.y, point.size, point.phase, day);
    } else {
      dot(ctx, point.x, point.y, point.size, color(point.size > 1.3 ? 0.87 : 0.64));
    }
    ctx.restore();
  });
}

function drawOrbite(ctx, center, hubs, radius, time, color, day, lanes) {
  if (lanes) {
    for (const orbit of lanes) drawPlanetOrbit(ctx, center, orbit, color);
    for (const hub of hubs) {
      drawOrbitPulse(ctx, center, lanes[hub.index % lanes.length], time, hub.index, hubs.length, color);
    }
    return;
  }
  const speeds = [0.58, -0.43, 0.37];
  const onOrbit = (orbit, angle) => {
    const x = Math.cos(angle) * radius * orbit.major;
    const y = Math.sin(angle) * radius * orbit.minor;
    return {
      x: center.x + x * Math.cos(orbit.tilt) - y * Math.sin(orbit.tilt),
      y: center.y + x * Math.sin(orbit.tilt) + y * Math.cos(orbit.tilt),
    };
  };
  hubs.forEach((hub, i) => {
    const relay = orbitRelay(center, radius, hub.angle, i);
    line(ctx, hub, relay, color(0.33));
    line(ctx, relay, center, color(0.18));
    dot(ctx, relay.x, relay.y, 1.28, color(0.80));
  });
  ORBITS.forEach((orbit, i) => {
    ctx.setLineDash([2, 4]);
    ctx.beginPath();
    ctx.ellipse(center.x, center.y, radius * orbit.major, radius * orbit.minor, orbit.tilt, Math.PI, TAU);
    ctx.strokeStyle = color(0.23);
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.ellipse(center.x, center.y, radius * orbit.major, radius * orbit.minor, orbit.tilt, 0, Math.PI);
    ctx.strokeStyle = color(0.53);
    ctx.lineWidth = 0.85;
    ctx.stroke();
    const angle = time * speeds[i] + i * 2.4;
    for (let tail = 7; tail >= 1; tail--) {
      const point = onOrbit(orbit, angle - Math.sign(speeds[i]) * tail * 0.029);
      dot(ctx, point.x, point.y, 1.25 - tail * 0.11, color(0.58 - tail * 0.063));
    }
    const point = onOrbit(orbit, angle);
    dot(ctx, point.x, point.y, 2.3, day ? '#7a3d80' : '#e8baed');
  });
}

function drawWiring(ctx, hubs, wiring, radius, time, color) {
  const byId = new Map(hubs.map((hub, index) => [ids[index], hub]));
  const { chain = [], drag } = wiring;
  ctx.save();
  for (let i = 1; i < chain.length; i++) {
    const from = byId.get(chain[i - 1]);
    const to = byId.get(chain[i]);
    if (!from || !to || from === to) continue;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const heading = Math.atan2(dy, dx);
    ctx.shadowColor = color(0.58);
    ctx.shadowBlur = 5;
    line(ctx, from, to, color(0.86), 1.55);
    ctx.shadowBlur = 0;
    const arrow = { x: from.x + dx * 0.63, y: from.y + dy * 0.63 };
    for (const side of [-1, 1]) {
      const angle = heading + side * 0.64;
      line(ctx, { x: arrow.x - Math.cos(angle) * 6, y: arrow.y - Math.sin(angle) * 6 }, arrow, color(0.92), 1.25);
    }
    const phase = fraction(time * 0.77 + i * 0.34);
    dot(ctx, from.x + dx * phase, from.y + dy * phase, 1.8, color(Math.sin(phase * Math.PI)));
  }

  const source = byId.get(drag?.from);
  if (source) {
    const candidate = byId.get(drag.to);
    const snap = candidate && candidate !== source ? candidate : null;
    if (snap || (Number.isFinite(drag.x) && Number.isFinite(drag.y))) {
      ctx.setLineDash([6, 5]);
      line(ctx, source, snap ?? drag, color(0.91), 1.3);
      ctx.setLineDash([]);
    }
    if (snap) {
      ctx.beginPath();
      ctx.arc(snap.x, snap.y, clamp(radius * 0.047, 3.5, 8.5) + 6, 0, TAU);
      ctx.strokeStyle = color(0.87);
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawHubs(ctx, hubs, radius, variant, color, day, activeModule, material, time) {
  const size = clamp(radius * 0.047, 3.5, 8.5);
  [...hubs].sort((a, b) => a.depth - b.depth).forEach((hub) => {
    ctx.save();
    if (variant === 'sfera' && hub.depth < 0) ctx.globalAlpha = 0.66;
    const selected = ids[hub.index] === activeModule;
    if (selected) {
      const halo = size + 8;
      const glow = ctx.createRadialGradient(hub.x, hub.y, size * 0.45, hub.x, hub.y, halo);
      glow.addColorStop(0, color(0.63));
      glow.addColorStop(1, color(0));
      dot(ctx, hub.x, hub.y, halo, glow);
    }
    if (variant === 'pianeti') {
      planet(ctx, hub.x, hub.y, size, hub.index, day);
    } else if (variant === 'orbite') {
      if (material) {
        const flash = orbitArrival(time, hub.index);
        drawGraphSphere(ctx, hub, size * (1 + flash * 0.045), hub.index, material, day, flash);
      } else {
        shadeSphere(ctx, hub.x, hub.y, size, false, day);
      }
    } else {
      const mark = size * (0.61 + hub.depth * 0.15);
      dot(ctx, hub.x, hub.y, mark + 2, color(0.30));
      ctx.strokeStyle = color(0.75);
      ctx.lineWidth = 0.65;
      ctx.stroke();
      dot(ctx, hub.x, hub.y, mark, day ? '#7851b6' : '#c4a3fc');
    }
    if (selected) {
      ctx.beginPath();
      ctx.arc(hub.x, hub.y, size + 2.8, 0, TAU);
      ctx.strokeStyle = color(0.91);
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
    ctx.restore();
  });
}

function drawLabels(ctx, center, hubs, radius, coreRadius, width, height, color, day, variant, obstacles, previousPositions, blend = 1) {
  const fontSize = clamp(radius * 0.074, 8.5, 11.5);
  ctx.font = `600 ${fontSize}px "JetBrains Mono", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const taken = [];
  const boxes = [];
  hubs.forEach((hub) => {
    const halfWidth = ctx.measureText(hub.label).width / 2 + 3;
    const halfHeight = fontSize * 0.64 + 1.5;
    const direction = variant === 'sfera' ? Math.atan2(hub.y - center.y, hub.x - center.x) : hub.angle;
    const offsets = [0, 0.34, -0.34, 0.65, -0.65, 1.04, -1.04, 1.57, -1.57, Math.PI];
    const fits = (x, y) => {
      if (x - halfWidth < 0 || x + halfWidth > width || y - halfHeight < 0 || y + halfHeight > height) return false;
      if (obstacles.some(({ x: left, y: top, w, h }) =>
        x + halfWidth > left && x - halfWidth < left + w &&
        y + halfHeight > top && y - halfHeight < top + h)) return false;
      const nearestX = Math.max(0, Math.abs(x - center.x) - halfWidth);
      const nearestY = Math.max(0, Math.abs(y - center.y) - halfHeight);
      if (Math.hypot(nearestX, nearestY) < coreRadius + 5) return false;
      if (taken.some((box) => box && Math.abs(x - box.x) < halfWidth + box.halfWidth &&
        Math.abs(y - box.y) < halfHeight + box.halfHeight)) return false;
      return !hubs.some((node) => node !== hub && Math.abs(x - node.x) < halfWidth + 6 &&
        Math.abs(y - node.y) < halfHeight + 6);
    };
    const prior = previousPositions?.[hub.index];
    let position = prior && fits(hub.x + prior.dx, hub.y + prior.dy)
      ? { x: hub.x + prior.dx, y: hub.y + prior.dy, halfWidth, halfHeight, callout: prior.callout }
      : undefined;
    for (const distance of [12, 22, 34, 49, 65, 84]) {
      if (position) break;
      for (const offset of offsets) {
        const dx = Math.cos(direction + offset);
        const dy = Math.sin(direction + offset);
        const x = clamp(hub.x + dx * (distance + halfWidth * Math.abs(dx)), halfWidth + 3, width - halfWidth - 3);
        const y = clamp(hub.y + dy * (distance + halfHeight * Math.abs(dy)), halfHeight + 3, height - halfHeight - 3);
        if (!fits(x, y)) continue;
        position = { x, y, halfWidth, halfHeight, callout: Math.abs(offset) >= 1.57 };
        break;
      }
      if (position) break;
    }
    if (!position) {
      let shortest = Infinity;
      for (let y = halfHeight + 3; y <= height - halfHeight - 3; y += 12) {
        for (let x = halfWidth + 3; x <= width - halfWidth - 3; x += 12) {
          const distance = Math.hypot(x - hub.x, y - hub.y);
          if (distance >= shortest || !fits(x, y)) continue;
          position = { x, y, halfWidth, halfHeight, callout: true };
          shortest = distance;
        }
      }
    }
    taken.push(position ?? null);
    if (!position) {
      if (previousPositions) previousPositions[hub.index] = null;
      boxes.push(null);
      return;
    }
    let { x, y } = position;
    if (previousPositions) {
      const dx = x - hub.x;
      const dy = y - hub.y;
      const shownX = prior ? prior.shownX + (dx - prior.shownX) * blend : dx;
      const shownY = prior ? prior.shownY + (dy - prior.shownY) * blend : dy;
      previousPositions[hub.index] = { dx, dy, shownX, shownY, callout: position.callout };
      x = hub.x + shownX;
      y = hub.y + shownY;
    }
    boxes.push({ x, y, halfWidth, halfHeight });
    const anchor = { x: clamp(hub.x, x - halfWidth, x + halfWidth), y: clamp(hub.y, y - halfHeight, y + halfHeight) };
    const gap = Math.hypot(anchor.x - hub.x, anchor.y - hub.y);
    const hasCallout = position.callout || variant === 'sfera' || Math.hypot(x - hub.x, y - hub.y) > halfWidth + 16;
    const shade = previousPositions ? 0.32 * clamp((gap - 12) / 16, 0, 1) : (hasCallout ? 0.43 : 0);
    if (shade > 0) {
      const from = Math.hypot(hub.x - center.x, hub.y - center.y) > coreRadius
        ? hub
        : { x: center.x + Math.cos(direction) * (coreRadius + 2), y: center.y + Math.sin(direction) * (coreRadius + 2) };
      line(ctx, from, anchor, color(shade), 0.6);
    }
    ctx.lineWidth = 2.6;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = day ? 'rgba(251,250,247,.91)' : 'rgba(15,10,21,.90)';
    ctx.fillStyle = day ? '#482961' : '#dfd3eb';
    ctx.strokeText(hub.label, x, y);
    ctx.fillText(hub.label, x, y);
  });
  return boxes;
}

function spring(point, offset, pointer, reach, strength, steps) {
  const dx = point.x - pointer.x;
  const dy = point.y - pointer.y;
  const distance = Math.max(1, Math.hypot(dx, dy));
  const repel = pointer.active ? Math.max(0, 1 - distance / reach) * reach * strength : 0;
  const iterations = Math.ceil(steps);
  const dt = steps / iterations;
  const friction = Math.pow(0.79, dt);
  for (let i = 0; i < iterations; i++) {
    offset.vx = (offset.vx + (dx / distance * repel - offset.x) * 0.12 * dt) * friction;
    offset.vy = (offset.vy + (dy / distance * repel - offset.y) * 0.12 * dt) * friction;
    offset.x += offset.vx * dt;
    offset.y += offset.vy * dt;
  }
  return { ...point, x: point.x + offset.x, y: point.y + offset.y };
}

/**
 * Mount a transparent BrainGraph proposal. With animate disabled, draw(t) renders a fixed frame.
 * A preview recording can pass the time between frames to draw(t, elapsedSeconds)
 * to ease its labels at the same pace as the live view.
 * getWiring supplies current module IDs in chain / activeModule and CSS pixels in drag.x / drag.y.
 * getObstacles supplies label exclusion rectangles in canvas-local CSS pixels.
 */
export function mountBrain(canvas, variant, { day = false, animate = true, getWiring, getObstacles, material } = {}) {
  if (!['pianeti', 'sfera', 'orbite'].includes(variant)) throw new RangeError(`Unknown BrainGraph variant: ${variant}`);
  const ctx = canvas.getContext('2d');
  const view = canvas.ownerDocument.defaultView;
  const motion = view.matchMedia('(prefers-reduced-motion: reduce)');
  const pointer = { x: 0, y: 0, active: false };
  const makeOffset = () => ({ x: 0, y: 0, vx: 0, vy: 0 });
  const sphere = variant === 'sfera' ? sphereNetwork() : null;
  const offsets = labels.map(makeOffset);
  const satelliteOffsets = clusters.map((cluster) => cluster.map(makeOffset));
  let targets = [];
  const labelPositions = [];
  let lean = 0;
  const color = (alpha) => day ? `rgba(97,48,156,${alpha})` : `rgba(180,136,248,${alpha})`;
  const start = view.performance.now();
  let frame = null;
  let previous = start;
  let destroyed = false;

  function paint(time, steps, interactive, smoothLabels = interactive) {
    const { width, height } = canvas.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;
    const dpr = view.devicePixelRatio || 1;
    const realWidth = Math.max(1, Math.round(width * dpr));
    const realHeight = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== realWidth) canvas.width = realWidth;
    if (canvas.height !== realHeight) canvas.height = realHeight;
    ctx.setTransform(realWidth / width, 0, 0, realHeight / height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const orbital = variant === 'orbite';
    const center = { x: width * (orbital ? .655 : .62), y: height / 2 };
    const verticalLimit = height * (orbital ? .352 : .33);
    const radius = orbital && material
      ? Math.max(36, Math.min(height * .30, width * .24))
      : Math.max(50, Math.min(verticalLimit, width - center.x - Math.min(105, width * 0.1), center.x * .62));
    const lanes = orbital && material ? Array.from({ length: 3 }, (_, i) => planetOrbit(radius, i)) : null;
    const phase = lanes ? graphLoopPhase(time) : 0;
    const coreRadius = clamp(radius * 0.22, 19, 37);
    const reach = clamp(radius * 0.59, 47, 97);
    const leanTarget = interactive && pointer.active ? clamp((pointer.y - center.y) / height, -0.5, 0.5) * 0.35 : 0;
    if (interactive) lean += (leanTarget - lean) * 0.08 * steps;
    const project = sphereProjection(center, radius, time, interactive ? lean : 0);
    const spread = clamp(radius / 128, 0.54, 1.18);
    const hubs = labels.map((label, i) => {
      const initialAngle = -Math.PI / 2 + i * TAU / labels.length;
      let angle = initialAngle;
      const latitude = 0.56 * Math.sin(angle * 3 + 0.62);
      const projectHub = (theta, phi) => project(
        Math.cos(theta) * Math.cos(phi),
        Math.sin(theta) * Math.cos(phi),
        Math.sin(phi),
      );
      const orbit = lanes?.[i % lanes.length];
      let hub;
      if (orbit) {
        hub = { ...planetPosition(center, orbit, time, i, labels.length), depth: 0 };
        angle = Math.atan2(hub.y - center.y, hub.x - center.x);
      } else {
        hub = variant === 'sfera' ? projectHub(angle, latitude)
          : { x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius, depth: 0 };
        if (interactive) hub = spring(hub, offsets[i], pointer, reach, 0.39, steps);
      }
      const restAngle = lanes ? atomicHeadings[i] + phase : angle;
      const satellites = clusters[i].map((seedPoint, j) => {
        const drift = lanes ? (Math.sin(phase + i * 1.81 + j * 0.57)
          - Math.sin(i * 1.81 + j * 0.57)) * 0.04 : 0;
        const direction = restAngle + seedPoint.angle + drift;
        const distance = seedPoint.distance * spread;
        let point;
        if (variant === 'sfera') {
          point = project(...sphere.terminals[i][j]);
          if (interactive) {
            point.x += offsets[i].x * 0.61;
            point.y += offsets[i].y * 0.61;
          }
        } else {
          point = { x: hub.x + Math.cos(direction) * distance, y: hub.y + Math.sin(direction) * distance, depth: 0 };
        }
        if (interactive) point = spring(point, satelliteOffsets[i][j], pointer, reach * 0.68, 0.18, steps);
        const depthScale = variant === 'sfera' ? 0.84 + point.depth * 0.28 : 1;
        return { ...point, size: seedPoint.size * spread * depthScale, parent: seedPoint.parent, phase: i * 4 + j };
      });
      return { ...hub, angle, label, index: i, satellites };
    });
    if (variant === 'pianeti') drawPianeti(ctx, center, hubs, radius, time, color, day);
    if (orbital) drawOrbite(ctx, center, hubs, radius, time, color, day, lanes);
    if (sphere) {
      drawSphereLight(ctx, center, radius, day);
      drawSphereSpokes(ctx, center, hubs, time, color);
      drawSphereConnections(ctx, sphere, hubs, project, time, color, day);
    } else {
      drawSatellites(ctx, hubs, variant, color, day, lanes ? phase * 2 : time * 1.7, false, lanes ? 0.07 : 0.12);
    }
    const wiring = getWiring?.();
    if (wiring?.chain?.length > 1 || wiring?.drag) drawWiring(ctx, hubs, wiring, radius, time, color);
    drawHubs(ctx, hubs, radius, variant, color, day, wiring?.activeModule, orbital ? material : null, time);
    if (orbital && material) {
      const beat = coreBeat(time);
      const size = clamp(radius * 0.047, 3.5, 8.5) * 1.25 * beat.scale;
      drawGraphSphere(ctx, center, size, -1, material, day, beat.light);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = day ? '#49276b' : '#f5edff';
      ctx.font = `600 ${coreRadius * 0.28}px "Space Grotesk", sans-serif`;
      ctx.fillText('VFX', center.x, center.y + coreRadius * .34);
      ctx.font = `600 ${coreRadius * 0.27}px "Space Grotesk", sans-serif`;
      ctx.fillText('Syntech', center.x, center.y + coreRadius * .65);
    } else {
      core(ctx, center.x, center.y, coreRadius, day, time, !orbital);
    }
    const obstacles = getObstacles?.() ?? [];
    const labelBlend = smoothLabels ? 1 - Math.exp(-steps * 0.20) : 1;
    const boxes = drawLabels(ctx, center, hubs, radius, coreRadius, width, height, color, day, variant,
      obstacles, lanes ? labelPositions : null, labelBlend);
    targets = hubs.map((hub, index) => ({
      id: ids[index], x: hub.x, y: hub.y, depth: hub.depth, label: boxes[index],
      occluded: Math.hypot(hub.x - center.x, hub.y - center.y) < coreRadius,
    }));
  }

  function draw(timeSeconds = 0, elapsedSeconds = 0) {
    if (!destroyed) paint(timeSeconds, elapsedSeconds * 60, false, elapsedSeconds > 0);
  }

  function tick(now) {
    frame = null;
    if (destroyed || motion.matches) return;
    paint((now - start) / 1000, clamp((now - previous) / (1000 / 60), 0.5, 1.8), true);
    previous = now;
    frame = view.requestAnimationFrame(tick);
  }

  function onMotionChange() {
    if (frame !== null) view.cancelAnimationFrame(frame);
    frame = null;
    if (motion.matches) {
      draw(0);
    } else {
      previous = view.performance.now();
      frame = view.requestAnimationFrame(tick);
    }
  }

  function onPointerMove(event) {
    const bounds = canvas.getBoundingClientRect();
    pointer.x = event.clientX - bounds.left;
    pointer.y = event.clientY - bounds.top;
    pointer.active = true;
  }

  function onPointerLeave() {
    pointer.active = false;
  }

  let observer;
  if (animate) {
    observer = new view.ResizeObserver(() => {
      if (motion.matches) draw(0);
    });
    observer.observe(canvas);
    motion.addEventListener('change', onMotionChange);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerleave', onPointerLeave);
    canvas.addEventListener('pointercancel', onPointerLeave);
    onMotionChange();
  }
  draw();
  return {
    draw,
    hitTest(x, y) {
      if (destroyed) return null;
      const labelled = targets.find(({ label }) => label && Math.abs(x - label.x) <= label.halfWidth &&
        Math.abs(y - label.y) <= label.halfHeight);
      const heartbeatPreview = variant === 'orbite' && material;
      if (labelled && !heartbeatPreview) return labelled.id;
      const hitRadius = heartbeatPreview ? 26 : 15;
      const nearby = targets.filter((target) => !target.occluded && Math.hypot(x - target.x, y - target.y) <= hitRadius);
      nearby.sort((a, b) => Math.hypot(x - a.x, y - a.y) - Math.hypot(x - b.x, y - b.y) || b.depth - a.depth);
      return nearby[0]?.id ?? labelled?.id ?? null;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (!animate) return;
      if (frame !== null) view.cancelAnimationFrame(frame);
      observer.disconnect();
      motion.removeEventListener('change', onMotionChange);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('pointercancel', onPointerLeave);
    },
  };
}
