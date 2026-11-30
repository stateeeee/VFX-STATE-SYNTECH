const TAU = Math.PI * 2;
const CYCLE = 3.8;
export const GRAPH_LOOP_SECONDS = CYCLE * 4;

export function graphLoopPhase(time: number) {
  return (time % GRAPH_LOOP_SECONDS) * TAU / GRAPH_LOOP_SECONDS;
}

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

export function graphTransform(point: GraphPoint, pose: { roll: number }): GraphPoint {
  const cos = Math.cos(pose.roll);
  const sin = Math.sin(pose.roll);
  return { x: point.x * cos - point.y * sin, y: point.x * sin + point.y * cos };
}

const PLANET_TILTS = [0, -Math.PI * 0.31, Math.PI * 0.31];
const ORBIT_ASPECT = 0.35;
const ORBIT_SAMPLES = 1024;
const ORBIT_STEP = TAU / ORBIT_SAMPLES;

// All three ellipses have the same perimeter. Sample it once to convert
// uniform time into uniform distance, including through the narrow ends.
const orbitDistances = new Float64Array(ORBIT_SAMPLES + 1);
const orbitSlopes = new Float64Array(ORBIT_SAMPLES + 1);
orbitSlopes[0] = 1 / ORBIT_ASPECT;
for (let sample = 1; sample <= ORBIT_SAMPLES; sample++) {
  const from = (sample - 1) * ORBIT_STEP;
  const to = sample * ORBIT_STEP;
  orbitDistances[sample] = orbitDistances[sample - 1] + Math.hypot(
    Math.cos(to) - Math.cos(from),
    ORBIT_ASPECT * (Math.sin(to) - Math.sin(from)),
  );
  orbitSlopes[sample] = 1 / Math.hypot(Math.sin(to), ORBIT_ASPECT * Math.cos(to));
}

type OrbitLane = { major: number; minor: number; tilt: number };

export function planetOrbit(radius: number, index: number): OrbitLane {
  const major = radius * 1.08;
  return { major, minor: major * ORBIT_ASPECT, tilt: PLANET_TILTS[index % PLANET_TILTS.length] };
}

export function planetPosition(center: GraphPoint, orbit: OrbitLane, time: number, index: number, count: number): GraphPoint {
  const lane = index % PLANET_TILTS.length;
  const occupants = Math.ceil((count - lane) / PLANET_TILTS.length);
  const slot = Math.floor(index / PLANET_TILTS.length);
  const turns = time / GRAPH_LOOP_SECONDS + slot / occupants + lane * 0.137;
  const distance = (turns - Math.floor(turns)) * orbitDistances[ORBIT_SAMPLES];
  let low = 0;
  let high = ORBIT_SAMPLES;
  while (high - low > 1) {
    const middle = (low + high) >>> 1;
    if (orbitDistances[middle] <= distance) low = middle;
    else high = middle;
  }
  const span = orbitDistances[high] - orbitDistances[low];
  const t = (distance - orbitDistances[low]) / span;
  // Match the inverse arc-length derivative at each sample boundary.
  const angle = (low + t * t * (3 - 2 * t)) * ORBIT_STEP
    + t * (1 - t) * span * ((1 - t) * orbitSlopes[low] - t * orbitSlopes[high]);
  const x = orbit.major * Math.cos(angle);
  const y = orbit.minor * Math.sin(angle);
  const cos = Math.cos(orbit.tilt);
  const sin = Math.sin(orbit.tilt);
  return { x: center.x + x * cos - y * sin, y: center.y + x * sin + y * cos };
}

export function drawPlanetOrbit(
  ctx: CanvasRenderingContext2D, center: GraphPoint, orbit: OrbitLane, color: (alpha: number) => string,
) {
  ctx.beginPath();
  ctx.ellipse(center.x, center.y, orbit.major, orbit.minor, orbit.tilt, 0, TAU);
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = color(0.42);
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(center.x, center.y, orbit.major, orbit.minor, orbit.tilt, 0, Math.PI);
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = color(0.32);
  ctx.stroke();
}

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
  return { scale: 1 - 0.21 * contraction + 0.23 * expansion, light: expansion };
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
  ctx: CanvasRenderingContext2D, center: GraphPoint, orbit: OrbitLane, time: number,
  index: number, count: number, color: (alpha: number) => string,
) {
  const { start, duration } = routeTiming(index);
  const phase = time % CYCLE;
  for (let pearl = 1; pearl >= 0; pearl--) {
    const progress = (phase - start - pearl * 0.13) / duration;
    if (progress <= 0 || progress > 1.08) continue;
    const alpha = smooth(progress / 0.08) * (1 - smooth((progress - 1) / 0.08)) * (pearl ? 0.46 : 0.96);
    // Aim at the node's position at arrival, so the flight stays on one line
    // while the receiver advances along its ellipse.
    const travel = Math.min(progress, 1);
    const arrivalTime = time + (1 - travel) * duration;
    const target = planetPosition(center, orbit, arrivalTime, index, count);
    const point = {
      x: center.x + (target.x - center.x) * travel,
      y: center.y + (target.y - center.y) * travel,
    };
    const size = pearl ? 1.05 : 1.65;
    const glow = ctx.createRadialGradient(point.x, point.y, 0, point.x, point.y, size * 3.1);
    glow.addColorStop(0, color(alpha * 0.63));
    glow.addColorStop(1, color(0));
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(point.x, point.y, size * 3.1, 0, TAU);
    ctx.fill();
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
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

  if (shade < 0 && light > 0.01) {
    const violet = day ? '128, 71, 224' : '178, 114, 255';
    const outer = radius * 3.6;
    const glow = ctx.createRadialGradient(point.x, point.y, radius * 0.65, point.x, point.y, outer);
    glow.addColorStop(0, `rgba(${violet}, ${light * 0.76})`);
    glow.addColorStop(0.45, `rgba(${violet}, ${light * 0.28})`);
    glow.addColorStop(1, `rgba(${violet}, 0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(point.x, point.y, outer, 0, TAU);
    ctx.fill();
  }

  ctx.save();
  ctx.globalAlpha = Math.min(1, (shade < 0 ? material.core : material.sphere) + light * 0.10);
  ctx.drawImage(sphereSprite(ctx.canvas.ownerDocument, shade), point.x - radius, point.y - radius, radius * 2, radius * 2);
  ctx.restore();
}
