const TAU = Math.PI * 2;

export const ORBITS = [
  { tilt: -0.58, major: 1.08, minor: 0.44 },
  { tilt: 0.49, major: 0.91, minor: 0.53 },
  { tilt: -1.40, major: 0.93, minor: 0.39 },
];

export interface GraphPoint {
  x: number;
  y: number;
}

export function orbitRelay(center: GraphPoint, radius: number, hubAngle: number, index: number): GraphPoint {
  const orbit = ORBITS[index % ORBITS.length];
  const x = Math.cos(hubAngle + 0.24) * radius * orbit.major;
  const y = Math.sin(hubAngle + 0.24) * radius * orbit.minor;
  return {
    x: center.x + x * Math.cos(orbit.tilt) - y * Math.sin(orbit.tilt),
    y: center.y + x * Math.sin(orbit.tilt) + y * Math.cos(orbit.tilt),
  };
}

export const GRAPH_MATERIAL = { sphere: 0.79, core: 0.86, shadow: 0.62 };

export function graphPose(time: number, radius: number) {
  return {
    x: radius * 0.035 * Math.sin(time * 0.61),
    y: radius * 0.041 * Math.sin(time * 0.82),
  };
}

export function graphTransform(point: GraphPoint, pose: { roll: number }): GraphPoint {
  const cos = Math.cos(pose.roll);
  const sin = Math.sin(pose.roll);
  return { x: point.x * cos - point.y * sin, y: point.x * sin + point.y * cos };
}

const PLANET_LANES = [
  { major: 1.03, minor: 0.83, tilt: -0.47 },
  { major: 0.95, minor: 0.87, tilt: 0.38 },
  { major: 1.08, minor: 0.78, tilt: 1.13 },
];

type OrbitLane = { major: number; minor: number; tilt: number };

export function planetOrbit(radius: number, time: number, index: number): OrbitLane {
  const laneIndex = index % PLANET_LANES.length;
  const lane = PLANET_LANES[laneIndex];
  const phase = laneIndex * 2.15;
  const flex = 0.035 * (Math.sin(time * 0.83 + phase) - Math.sin(phase));
  return {
    major: radius * (lane.major + flex),
    minor: radius * (lane.minor - 0.63 * flex),
    tilt: lane.tilt + 0.14 * (Math.sin(time * 0.48 + phase) - Math.sin(phase)),
  };
}

export function planetAngle(time: number, index: number, count: number, orbit: OrbitLane) {
  const phase = index * 2.39;
  const wander = 0.16 * (Math.sin(time * (0.58 + (index % 4) * 0.16) + phase) - Math.sin(phase));
  const drift = 0.065 * (Math.sin(time * 0.36 + phase * 1.7) - Math.sin(phase * 1.7));
  return -Math.PI / 2 + index * TAU / count - orbit.tilt + time * 0.135 + wander + drift;
}

export function planetPoint(center: GraphPoint, orbit: OrbitLane, angle: number): GraphPoint {
  const x = orbit.major * Math.cos(angle);
  const y = orbit.minor * Math.sin(angle);
  const cos = Math.cos(orbit.tilt);
  const sin = Math.sin(orbit.tilt);
  return { x: center.x + x * cos - y * sin, y: center.y + x * sin + y * cos };
}

export function planetPointerOffset(
  center: GraphPoint, orbit: OrbitLane, angle: number, pointer: GraphPoint,
) {
  const planet = planetPoint(center, orbit, angle);
  const ahead = planetPoint(center, orbit, angle + 0.01);
  const dx = planet.x - pointer.x;
  const dy = planet.y - pointer.y;
  const distance = Math.hypot(dx, dy);
  const reach = Math.min(75, orbit.major * 0.74);
  if (distance >= reach) return 0;
  const tx = ahead.x - planet.x;
  const ty = ahead.y - planet.y;
  const direction = (dx * tx + dy * ty) / (Math.max(distance, 12) * (Math.hypot(tx, ty) || 1));
  return direction * 0.18 * (1 - distance / reach);
}

export function drawPlanetOrbit(
  ctx: CanvasRenderingContext2D, center: GraphPoint, orbit: OrbitLane, color: (alpha: number) => string,
) {
  ctx.lineWidth = 0.72;
  ctx.strokeStyle = color(0.24);
  ctx.beginPath();
  ctx.ellipse(center.x, center.y, orbit.major, orbit.minor, orbit.tilt, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = color(0.30);
  ctx.beginPath();
  ctx.ellipse(center.x, center.y, orbit.major, orbit.minor, orbit.tilt, 0, Math.PI);
  ctx.stroke();
}

interface OrbitRoute {
  points: GraphPoint[];
  distances: number[];
  length: number;
}

export function orbitRoute(
  center: GraphPoint, orbit: OrbitLane, endAngle: number, index: number,
): OrbitRoute {
  const travel = 0.66 + (index % 4) * 0.22;
  const start = endAngle - travel;
  const entry = planetPoint(center, orbit, start);
  const tangentX = -orbit.major * Math.sin(start);
  const tangentY = orbit.minor * Math.cos(start);
  const cos = Math.cos(orbit.tilt);
  const sin = Math.sin(orbit.tilt);
  const length = Math.hypot(tangentX, tangentY) || 1;
  const tx = (tangentX * cos - tangentY * sin) / length;
  const ty = (tangentX * sin + tangentY * cos) / length;
  const arm = Math.hypot(entry.x - center.x, entry.y - center.y) * 0.32;
  const a = { x: center.x + (entry.x - center.x) * 0.30 - tx * arm * 0.3,
    y: center.y + (entry.y - center.y) * 0.30 - ty * arm * 0.3 };
  const b = { x: entry.x - tx * arm, y: entry.y - ty * arm };
  const points = [center];

  for (let step = 1; step <= 16; step++) {
    const t = step / 16;
    const u = 1 - t;
    points.push({
      x: u ** 3 * center.x + 3 * u * u * t * a.x + 3 * u * t * t * b.x + t ** 3 * entry.x,
      y: u ** 3 * center.y + 3 * u * u * t * a.y + 3 * u * t * t * b.y + t ** 3 * entry.y,
    });
  }
  for (let step = 1; step <= 24; step++) {
    const angle = step === 24 ? endAngle : start + travel * step / 24;
    points.push(planetPoint(center, orbit, angle));
  }
  const distances = [0];
  let distance = 0;
  for (let i = 1; i < points.length; i++) {
    distance += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    distances.push(distance);
  }
  return { points, distances, length: distance };
}

export function drawOrbitRoute(ctx: CanvasRenderingContext2D, route: OrbitRoute) {
  ctx.beginPath();
  ctx.moveTo(route.points[0].x, route.points[0].y);
  for (let i = 1; i < route.points.length; i++) ctx.lineTo(route.points[i].x, route.points[i].y);
}

function routePoint(route: OrbitRoute, progress: number): GraphPoint {
  const distance = route.length * progress;
  let low = 0;
  let high = route.distances.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >>> 1;
    if (route.distances[middle] < distance) low = middle;
    else high = middle;
  }
  const from = route.points[low];
  const to = route.points[high];
  const t = (distance - route.distances[low]) / (route.distances[high] - route.distances[low] || 1);
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
}

const CYCLE = 3.8;
const RELEASE = 0.75;
const smooth = (value: number) => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};

export function coreBeat(time: number) {
  const phase = time % CYCLE;
  const contraction = phase < 0.53
    ? smooth((phase - 0.22) / 0.31)
    : 1 - smooth((phase - 0.53) / 0.22);
  const expansion = phase < 0.91
    ? smooth((phase - 0.54) / 0.37)
    : 1 - smooth((phase - 0.91) / 0.69);
  const light = phase < 0.89
    ? smooth((phase - 0.58) / 0.31)
    : 1 - smooth((phase - 0.89) / 0.94);
  return { scale: 1 - 0.21 * contraction + 0.23 * expansion, light };
}

function routeTiming(index: number) {
  return { start: RELEASE + (index % 5) * 0.045, duration: 1.30 + (index % 3) * 0.21 };
}

export function orbitArrival(time: number, index: number) {
  const { start, duration } = routeTiming(index);
  const age = time % CYCLE - start - duration;
  return smooth((age + 0.025) / 0.095) * (1 - smooth((age - 0.07) / 0.54));
}

export function drawOrbitPulse(
  ctx: CanvasRenderingContext2D, route: OrbitRoute, time: number, index: number,
  color: (alpha: number) => string, day: boolean,
) {
  const { start, duration } = routeTiming(index);
  const phase = time % CYCLE;
  for (let pearl = 1; pearl >= 0; pearl--) {
    const progress = (phase - start - pearl * 0.13) / duration;
    if (progress <= 0 || progress > 1.08) continue;
    const alpha = smooth(progress / 0.08) * (1 - smooth((progress - 1) / 0.08)) * (pearl ? 0.46 : 0.96);
    // The route ends at this frame's planet position, including pointer motion.
    const point = routePoint(route, Math.min(progress, 1));
    const size = pearl ? 1.22 : 1.86;
    const glow = ctx.createRadialGradient(point.x, point.y, 0, point.x, point.y, size * 3.1);
    glow.addColorStop(0, color(alpha * 0.63));
    glow.addColorStop(1, color(0));
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(point.x, point.y, size * 3.1, 0, TAU);
    ctx.fill();
    ctx.fillStyle = day ? `rgba(111, 64, 197, ${alpha})` : `rgba(235, 217, 255, ${alpha})`;
    ctx.beginPath();
    ctx.arc(point.x, point.y, size, 0, TAU);
    ctx.fill();
  }
}

const violets = [
  [155, 110, 224], [118, 74, 198], [173, 121, 246], [125, 91, 208], [155, 97, 220],
  [109, 64, 183], [167, 139, 230], [148, 83, 233], [133, 109, 215], [183, 131, 234],
];
const pearl = [230, 226, 239];
const sprites = new Map<number, HTMLCanvasElement>();

// Adapt the Orbite study's normal lighting to each violet material. Cache it at
// sprite resolution so that shading never competes with the pointer loop.
function sphereSprite(document: Document, shade: number) {
  const cached = sprites.get(shade);
  if (cached) return cached;
  const sprite = document.createElement('canvas');
  const size = 64;
  sprite.width = sprite.height = size;
  const ctx = sprite.getContext('2d')!;
  const image = ctx.createImageData(size, size);
  const base = shade < 0 ? pearl : violets[shade % violets.length];
  const bounceLight = [52, 34, 77];

  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const x = (col + 0.5) * 2 / size - 1;
      const y = (row + 0.5) * 2 / size - 1;
      const distance = Math.hypot(x, y);
      if (distance >= 1) continue;
      const z = Math.sqrt(1 - distance ** 2);
      const diffuse = Math.max(0, -0.45 * x - 0.50 * y + 0.73 * z);
      const highlight = Math.max(0, -0.24 * x - 0.29 * y + 0.924 * z) ** 21;
      const bounce = Math.max(0, 0.76 * x + 0.52 * y + 0.38 * z) * (1 - z) ** 1.3;
      const pixel = (row * size + col) * 4;
      for (let channel = 0; channel < 3; channel++) {
        image.data[pixel + channel] = base[channel] * (0.32 + 0.66 * diffuse)
          + bounceLight[channel] * bounce + (shade < 0 ? 66 : 72) * highlight;
      }
      image.data[pixel + 3] = Math.min(1, (1 - distance) * size / 1.8) * 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  sprites.set(shade, sprite);
  return sprite;
}

export function drawGraphSphere(
  ctx: CanvasRenderingContext2D, point: GraphPoint, radius: number, shade: number,
  material: typeof GRAPH_MATERIAL, day: boolean, light: number,
) {
  const shadowRadius = radius * 1.85;
  ctx.save();
  ctx.translate(point.x + radius * 0.28, point.y + radius * 0.50);
  ctx.scale(1, 0.72);
  const shadow = ctx.createRadialGradient(0, 0, radius * 0.25, 0, 0, shadowRadius);
  shadow.addColorStop(0, `rgba(23, 11, 39, ${material.shadow})`);
  shadow.addColorStop(1, 'rgba(12, 6, 22, 0)');
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.arc(0, 0, shadowRadius, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = Math.min(1, (shade < 0 ? material.core : material.sphere) + light * 0.10);
  ctx.drawImage(sphereSprite(ctx.canvas.ownerDocument, shade), point.x - radius, point.y - radius, radius * 2, radius * 2);
  ctx.restore();

  if (shade >= 0 || light <= 0.01) return;
  const violet = day ? '128, 71, 224' : '178, 114, 255';
  const outer = radius * 3.10;
  const glow = ctx.createRadialGradient(point.x, point.y, 0, point.x, point.y, outer);
  glow.addColorStop(0, `rgba(${violet}, ${light * 0.39})`);
  glow.addColorStop(0.32, `rgba(${violet}, ${light * 0.34})`);
  glow.addColorStop(0.54, `rgba(${violet}, ${light * 0.18})`);
  glow.addColorStop(1, `rgba(${violet}, 0)`);
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(point.x, point.y, outer, 0, TAU);
  ctx.fill();
}
