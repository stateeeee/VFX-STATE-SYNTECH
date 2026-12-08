/* VFX SYNTECH MCP — the effect catalog.
 *
 * The ten ModuleIds are load-bearing across the app (CLAUDE.md rule 3): they are copied here verbatim, never renamed.
 * META is the curated, human description an AI needs to choose an effect (what it does, when a trap / rap video
 * wants it, where it sits in a chain). PARAMS is the generated snapshot of each effect's live SynLab.params()
 * (mcp/catalog/params.json, `npm run catalog`), so get_effect answers instantly without starting the browser.
 */
import fs from 'node:fs';
import path from 'node:path';

export const EFFECT_IDS = [
  'blob_tracker', 'analog', 'blob_reveal', 'bokeh', 'anamorphic_lab',
  'invisible', 'time_machine', 'quadtree', 'pointcloud', 'painting',
] as const;
export type EffectId = (typeof EFFECT_IDS)[number];

export interface EffectMeta {
  id: EffectId;
  name: string;
  /** one line: what it does to the picture */
  summary: string;
  /** when a music video wants it (mood / section / genre) */
  useFor: string[];
  /** what drives it: audio bands, beats, motion, person mask */
  reactive: string[];
  /** where it usually sits in a chain */
  chainPosition: 'first' | 'middle' | 'last' | 'any';
  /** uses on-device person segmentation (MediaPipe) — slower, needs a person in frame */
  personMask: boolean;
  /** relative render cost 1 (light) … 5 (heavy) */
  cost: 1 | 2 | 3 | 4 | 5;
  /** the few parameters that matter most for the look, by key */
  keyParams: string[];
}

export interface EffectParam {
  key: string;
  label: string;
  group: string;
  type: 'number' | 'boolean' | 'enum';
  min: number;
  max: number;
  step: number;
  default: number;
  options?: string[];
  locked?: boolean;
}

export const META: Record<EffectId, EffectMeta> = {
  analog: {
    id: 'analog', name: 'Analog State',
    summary: 'Video synthesizer: CRT monitor (scanlines, phosphor, barrel), VHS / analog glitches (H-tear, dropout, chroma, tracking), a feedback loop with zoom / rotate / hue drift and a pixel sorter.',
    useFor: ['lo-fi / VHS trap and rap visuals', 'glitchy hooks and drill drops (pixel sort + H-tear on the kick)', 'retro cassette / CRT monitor aesthetic', 'feedback-loop trails on hyperpop sections', 'final "broken signal" pass at the end of a chain'],
    reactive: ['audio: bass / mid / treble from the soundtrack FFT drive the glitch and feedback amounts (Reactive, depth = sl-modDepth, gain = sl-reactSens)', 'a built-in pseudo-random engine takes over when there is no audio', 'video: a motion meter is read from the picture'],
    chainPosition: 'last', personMask: false, cost: 2,
    keyParams: ['sl-modDepth', 'sl-reactSens', 'knob:feedbackAmt', 'knob:tearAmt', 'knob:chromaAmt', 'sl-sortThresh', 'knob:scanlinesAmt'],
  },
  bokeh: {
    id: 'bokeh', name: 'Bokeh State',
    summary: 'Cinematic depth of field: MediaPipe finds the person, who stays sharp while the background melts into shaped bokeh (oval / star / cat-eye / square) with anamorphic squeeze, barrel and vignette, or into a background effect (datamosh, pixel sort, liquid warp, mirror, lava).',
    useFor: ['performance shots that need a "cinema lens" look', 'isolating the artist from a busy background', 'night-city lights turned into big bokeh', 'glitched or liquid backgrounds behind a sharp rapper (BG Effect)'],
    reactive: ['person mask (MediaPipe segmentation) separates subject and background', 'not audio-reactive: the effect has no audio analyser'],
    chainPosition: 'first', personMask: true, cost: 3,
    keyParams: ['sl-bokehRadius', 'sl-anamRatio', 'sl-anamSqueeze', 'sl-anamVignette', 'knob:bokehBloom', 'knob:bokehFeather', 'seg:bgfx'],
  },
  anamorphic_lab: {
    id: 'anamorphic_lab', name: 'Anamorphic',
    summary: 'Full anamorphic cinema-lens rig and grade: squeeze / aspect ratio / barrel, horizontal flares (yellow to blue), halation, grain, chromatic aberration, exposure, temperature, contrast, plus optional subject-aware background blur.',
    useFor: ['premium "shot on Alexa" grade', 'blue streak flares on car and street lights', 'moody night scenes with halation', 'the final grade of a chain'],
    reactive: ['not audio-reactive: no audio analyser', 'optional "Recognize & Blur" uses MediaPipe selfie segmentation to blur only the background', 'flares can auto-detect bright highlights (Flare Auto Detect)'],
    chainPosition: 'last', personMask: true, cost: 3,
    keyParams: ['s-flareAmt', 's-flareColor', 's-flareLength', 's-grain', 's-halation', 's-exposure', 's-contrast'],
  },
  blob_reveal: {
    id: 'blob_reveal', name: 'Blob Reveal',
    summary: 'Rotoscope engine: MediaPipe segmentation cuts out the person and organic blobs (detected from luminance) are revealed around them, growing on the beat.',
    useFor: ['intro reveals of the artist', 'stylised silhouettes', 'drops where the subject pops out of the picture', 'beat-pulsing blob overlays on hooks'],
    reactive: ['audio: analyser expands the blobs (sl-audioexp) with beat sensitivity (sl-bsens) and minimum gap between beats (sl-bgap)', 'person mask (MediaPipe ImageSegmenter, optional high-quality model)'],
    chainPosition: 'first', personMask: true, cost: 2,
    keyParams: ['sl-thr', 'sl-feather', 'sl-opacity', 'sl-audioexp', 'sl-bsens', 'sl-maxblobs', 'sl-lum'],
  },
  blob_tracker: {
    id: 'blob_tracker', name: 'Blob Tracker',
    summary: 'Tracks bright / moving shapes and draws a glowing network of boxes, connection lines, panels, optical-flow arrows and trails, with text / number overlays and glitch, thermal, liquid and water-ripple video effects.',
    useFor: ['tech / cyber aesthetic', 'dance and movement shots', 'data-visual overlays on drill and rage beats', 'HUD-style "tracking" looks on the artist (Face / Hands / Body)'],
    reactive: ['audio: bass / mid / treble gains and onset sensitivity (ar-*)', 'video: motion, cut detection, optical flow, pose and face (vr-*)', 'MediaPipe face / hands / pose landmarks (Body section)'],
    chainPosition: 'middle', personMask: true, cost: 5,
    keyParams: ['sThr', 'sConnGlow', 'sConnOp', 'sMin', 'ar-bass-gain', 'ar-onset-sens', 'vr-mot-sens'],
  },
  invisible: {
    id: 'invisible', name: 'Invisible',
    summary: 'Predator-style invisibility: MediaPipe segments the person (and hands) and replaces them with a refractive, shimmering copy of the background plate captured earlier, with an echo trail.',
    useFor: ['ghost / phantom concepts', 'surreal hooks where the artist vanishes', 'the artist disappearing on a drop (XY pad amount, or the pinch gesture live)', 'cloaked-figure shots in horror trap'],
    reactive: ['person mask (MediaPipe segmentation + hands, pinch gesture toggles the effect)', 'not audio-reactive; a clean background plate (static camera) works best'],
    chainPosition: 'first', personMask: true, cost: 3,
    keyParams: ['sl-gho', 'sl-fea', 'sl-grow', 'sl-ew', 'sl-dist', 'sl-echo', 'sl-ad'],
  },
  time_machine: {
    id: 'time_machine', name: 'Time Machine',
    summary: 'Time displacement: every pixel reads a different past frame from a frame cache, chosen by a time map (luma, horizontal / vertical ramp, radial or motion), giving slit-scan smears and frame echoes.',
    useFor: ['psychedelic / codeine-wave moods', 'slow-motion dream sections', 'motion trails on dancers and walks', 'slit-scan transitions on a beat'],
    reactive: ['audio: bass / mid / treble from the soundtrack FFT modulate the black / white offsets and map (Reactive Engine, sl-modDepth, sl-reactSens)', 'video motion energy can be the time map itself (Map Source = motion)', 'a pseudo-random engine takes over when there is no audio'],
    chainPosition: 'any', personMask: false, cost: 3,
    keyParams: ['knob:tMix', 'knob:tBlack', 'knob:tWhite', 'knob:tContrast', 'knob:tBlur', 'knob:tCacheSize', 'mapMode'],
  },
  quadtree: {
    id: 'quadtree', name: 'Quadtree',
    summary: 'Splits the image into a recursive quadtree of cells that subdivide where there is detail, with coloured cell borders and a mix back to the original.',
    useFor: ['digital / pixel-mosaic look', 'hyperpop and glitch edits', 'beat-cut transitions where cells explode on the kick', 'data-art treatment of a face or a crowd'],
    reactive: ['audio: bass / mid / treble from the soundtrack FFT lower the split threshold (more cells on the beat), depth = sl-modDepth, gain = sl-reactSens', 'video motion energy also refines the cells', 'a pseudo-random engine takes over when there is no audio'],
    chainPosition: 'last', personMask: false, cost: 2,
    keyParams: ['knob:qThreshold', 'knob:qMaxDepth', 'knob:qMix', 'knob:qAcuity', 'knob:qBorderWidth', 'knob:qBorderOpacity', 'sl-modDepth'],
  },
  pointcloud: {
    id: 'pointcloud', name: 'Pointcloud',
    summary: 'Turns the picture into a 3D cloud of points (three.js): each pixel becomes a point pushed back by its brightness, with size, noise and bloom controls and an orbit camera.',
    useFor: ['3D hologram look', 'futuristic intros and outros', 'visualiser-style sections', 'a 3D reveal of a performance shot'],
    reactive: ['not reactive: no audio or motion analysis, only the source picture drives it'],
    chainPosition: 'last', personMask: false, cost: 3,
    keyParams: ['sDepth', 'sSize', 'sBri', 'sNoise', 'sBloom'],
  },
  painting: {
    id: 'painting', name: 'Painting',
    summary: 'Paints the footage with five brush-stroke styles (three.js): oil, tempera, pointillism, impressionism, expressionism, with saturation, light and temperature grading.',
    useFor: ['artistic interludes', 'album-cover stills (render_image)', 'storytelling flashbacks', 'a painted look on a verse before the beat drops'],
    reactive: ['not reactive: no audio or motion analysis, only the source picture drives it'],
    chainPosition: 'last', personMask: false, cost: 3,
    keyParams: ['style', 'sKernel', 'sImpasto', 'sDots', 'sLength', 'sSwirl', 'knob:sColor'],
  },
};

let cache: Record<EffectId, EffectParam[]> | null = null;

/** The parameter snapshot (mcp/catalog/params.json). Throws if the catalog is missing or malformed. */
export function loadParams(catalogDir: string): Record<EffectId, EffectParam[]> {
  if (cache) return cache;
  const raw = JSON.parse(fs.readFileSync(path.join(catalogDir, 'params.json'), 'utf8')) as { effects?: Record<string, EffectParam[]> };
  const out = {} as Record<EffectId, EffectParam[]>;
  for (const id of EFFECT_IDS) {
    const list = raw.effects?.[id];
    if (!Array.isArray(list)) throw new Error(`catalog has no parameters for ${id} (run npm run catalog)`);
    out[id] = list;
  }
  cache = out;
  return out;
}

export function isEffectId(v: unknown): v is EffectId {
  return typeof v === 'string' && (EFFECT_IDS as readonly string[]).includes(v);
}
