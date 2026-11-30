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
    roll: 0.11 * Math.sin(time * 0.78) + 0.04 * Math.sin(time * 0.33),
  };
}

export function graphTransform(point: GraphPoint, pose: ReturnType<typeof graphPose>): GraphPoint {
  const cos = Math.cos(pose.roll);
  const sin = Math.sin(pose.roll);
  return { x: point.x * cos - point.y * sin, y: point.x * sin + point.y * cos };
}

interface OrbitRoute {
  points: GraphPoint[];
  distances: number[];
  length: number;
}

export function orbitRoute(
  center: GraphPoint, hub: GraphPoint, radius: number, hubAngle: number, index: number, roll: number,
): OrbitRoute {
  const orbit = ORBITS[index % ORBITS.length];
  const tilt = orbit.tilt + roll;
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  const major = radius * orbit.major;
  const minor = radius * orbit.minor;
  const end = hubAngle + 0.24;
  const direction = index % 2 === 0 ? 1 : -1;
  const start = end - direction * (0.83 + (index % 3) * 0.18);
  const ellipse = (angle: number) => {
    const x = major * Math.cos(angle);
    const y = minor * Math.sin(angle);
    return { x: center.x + x * cos - y * sin, y: center.y + x * sin + y * cos };
  };
  const tangent = (angle: number) => {
    const x = -major * Math.sin(angle);
    const y = minor * Math.cos(angle);
    const length = Math.hypot(x, y) || 1;
    return { x: (x * cos - y * sin) * direction / length, y: (x * sin + y * cos) * direction / length };
  };
  const shift = (point: GraphPoint, vector: GraphPoint, distance: number) => ({
    x: point.x + vector.x * distance, y: point.y + vector.y * distance,
  });
  const first = ellipse(start);
  const last = ellipse(end);
  const points = [center];
  const cubic = (a: GraphPoint, b: GraphPoint, c: GraphPoint, d: GraphPoint) => {
    for (let step = 1; step <= 12; step++) {
      const t = step / 12;
      const u = 1 - t;
      points.push({
        x: u ** 3 * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t ** 3 * d.x,
        y: u ** 3 * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t ** 3 * d.y,
      });
    }
  };
  const firstTangent = tangent(start);
  const lastTangent = tangent(end);
  const arm = radius * 0.24;
  cubic(center, shift(center, firstTangent, arm * 0.30), shift(first, firstTangent, -arm), first);
  for (let step = 1; step <= 20; step++) {
    points.push(ellipse(start + (end - start) * step / 20));
  }
  const exit = { x: hub.x - center.x, y: hub.y - center.y };
  cubic(last, shift(last, lastTangent, arm), shift(hub, exit, -0.13), hub);
  const distances = [0];
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    length += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    distances.push(length);
  }
  return { points, distances, length };
}

export function drawOrbitRoute(ctx: CanvasRenderingContext2D, route: OrbitRoute) {
  const [start, ...points] = route.points;
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  for (const point of points) ctx.lineTo(point.x, point.y);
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
  return smooth(age / 0.13) * (1 - smooth((age - 0.13) / 0.47));
}

export function drawOrbitPulse(
  ctx: CanvasRenderingContext2D, route: OrbitRoute, time: number, index: number,
  color: (alpha: number) => string, day: boolean,
) {
  const { start, duration } = routeTiming(index);
  const phase = time % CYCLE;
  for (let pearl = 1; pearl >= 0; pearl--) {
    const progress = (phase - start - pearl * 0.13) / duration;
    if (progress <= 0 || progress >= 1) continue;
    const alpha = smooth(progress / 0.08) * (1 - smooth((progress - 0.88) / 0.12)) * (pearl ? 0.46 : 0.96);
    const point = routePoint(route, progress);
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
