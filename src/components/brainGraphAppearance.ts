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

/** Distance-based sampling keeps the same speed on both segments of a signal route. */
function pointOnRoute(start: GraphPoint, end: GraphPoint, progress: number, relay?: GraphPoint): GraphPoint {
  let from = start;
  let to = end;
  if (relay) {
    const first = Math.hypot(relay.x - start.x, relay.y - start.y);
    const second = Math.hypot(end.x - relay.x, end.y - relay.y);
    const distance = (first + second) * progress;
    if (distance <= first) {
      to = relay;
      progress = distance / (first || 1);
    } else {
      from = relay;
      progress = (distance - first) / (second || 1);
    }
  }
  return {
    x: from.x + (to.x - from.x) * progress,
    y: from.y + (to.y - from.y) * progress,
  };
}

export const BEAT_SECONDS = 2.05;
export const BEAT_IMPACTS = [0.16, 0.40];

export function heartbeat(phase: number) {
  const lobe = (peak: number, rise: number, fall: number) => {
    const offset = phase - peak;
    const distance = Math.abs(offset) / (offset < 0 ? rise : fall);
    return distance < 1 ? (1 + Math.cos(distance * Math.PI)) / 2 : 0;
  };
  return lobe(BEAT_IMPACTS[0], 0.11, 0.19) + 0.53 * lobe(BEAT_IMPACTS[1], 0.07, 0.24);
}

export function hubPulseDuration(index: number) {
  return 0.70 + (index % 5) * 0.045;
}

export function drawHeartbeatPulse(
  ctx: CanvasRenderingContext2D, from: GraphPoint, to: GraphPoint, progress: number,
  strength: number, color: (alpha: number) => string, day: boolean, relay?: GraphPoint,
) {
  if (progress <= 0 || progress >= 1) return;
  const alpha = Math.min(1, progress * 10, (1 - progress) * 8) * strength;
  for (let trail = relay ? 3 : 0; trail >= 0; trail--) {
    const point = pointOnRoute(from, to, Math.max(0, progress - trail * 0.026), relay);
    const radius = (relay ? 2.45 : 1.3) - trail * 0.34;
    ctx.fillStyle = color(alpha * (trail === 0 ? 0.55 : 0.16 + (3 - trail) * 0.12));
    ctx.beginPath();
    ctx.arc(point.x, point.y, radius + (trail === 0 ? 2 : 0), 0, TAU);
    ctx.fill();
    if (trail !== 0) continue;
    ctx.fillStyle = day ? `rgba(109, 52, 200, ${alpha})` : `rgba(235, 213, 255, ${alpha})`;
    ctx.beginPath();
    ctx.arc(point.x, point.y, radius, 0, TAU);
    ctx.fill();
  }
}

const materials = {
  a: { sphere: 0.91, core: 0.94, shadow: 0.72 },
  b: { sphere: 0.79, core: 0.86, shadow: 0.62 },
  c: { sphere: 0.66, core: 0.76, shadow: 0.50 },
};

export function sphereMaterial(search: string) {
  const option = new URLSearchParams(search).get('brain');
  return option === 'a' ? materials.a : option === 'c' ? materials.c : materials.b;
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
  material: ReturnType<typeof sphereMaterial>, day: boolean, light: number,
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
  const violet = day ? '112, 51, 225' : '168, 101, 255';
  const inner = radius + 2;
  const outer = inner + radius * 1.55;
  const glow = ctx.createRadialGradient(point.x, point.y, inner, point.x, point.y, outer);
  glow.addColorStop(0, `rgba(${violet}, ${light * 0.78})`);
  glow.addColorStop(0.2, `rgba(${violet}, ${light * 0.34})`);
  glow.addColorStop(1, `rgba(${violet}, 0)`);
  ctx.save();
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(point.x, point.y, outer, 0, TAU);
  ctx.arc(point.x, point.y, inner, 0, TAU);
  ctx.fill('evenodd');
  ctx.strokeStyle = `rgba(${day ? violet : '209, 166, 255'}, ${light * 0.98})`;
  ctx.lineWidth = 0.9 + light * 0.55;
  ctx.beginPath();
  ctx.arc(point.x, point.y, inner, 0, TAU);
  ctx.stroke();
  ctx.restore();
}
