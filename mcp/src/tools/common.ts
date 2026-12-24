/* VFX SYNTECH MCP — shared tool plumbing: input schemas (chain with time windows + cues, output framing), result
 * helpers, error wrapper, chain resolution, the up-front probe and the per-owner limits. */
import * as z from 'zod';
import type { CallToolResult } from '@modelcontextprotocol/server';
import { EFFECT_IDS } from '../catalog/effects.js';
import type { ChainNode, Framing, NodeReport, ProbeResult } from '../engine/engine.js';
import { log, publicMessage } from '../log.js';
import { MAX_AUDIO_SECONDS, type MediaStore, type ResolvedMedia, type SavedOutput } from '../media/store.js';
import { effectiveMaxSeconds, limitsFor, type OwnerLimits } from '../policy.js';
import { PathDenied, slug } from '../security/paths.js';
import type { ToolCtx } from '../server.js';

export const paramKey = z.string().regex(/^[A-Za-z0-9_:.-]{1,64}$/, 'parameter keys are the ones get_effect lists');
export const paramValue = z.union([z.number().finite(), z.boolean(), z.string().max(64)]);
const paramRecord = z.record(paramKey, paramValue).refine((r) => Object.keys(r).length <= 100, 'at most 100 parameters per effect');

export const MAX_CUES = 32;

export const cueSchema = z.object({
  at: z.number().min(0).max(36000).describe('seconds of media time at which these params are set'),
  params: paramRecord.describe('the params that change at `at` (same keys and rules as params)'),
}).strict();

export const chainNode = z.object({
  effect: z.enum(EFFECT_IDS).describe('effect id (see list_effects)'),
  params: paramRecord
    .optional()
    .describe('parameter key → value, keys from get_effect. Numbers are clamped to the range; booleans for toggles; enums by option name or index'),
  from: z.number().min(0).max(36000).optional()
    .describe('seconds: the effect starts here (default 0). Before it the picture passes through untouched'),
  to: z.number().min(0).max(36000).optional()
    .describe('seconds: the effect stops here (default: the end of the media). After it the picture passes through untouched'),
  fade: z.number().min(0).max(5).optional()
    .describe('seconds of cross-fade in at `from` and out at `to`, inside the window (default 0 = a cut)'),
  cues: z.array(cueSchema).max(MAX_CUES).optional()
    .describe('a timeline like the Lab\'s: at `at` the cue\'s params are set and stay until a later cue changes them; the baseline is `params`. Use it for "harder on the drop" (drop times from inspect_media / analyze_audio)'),
}).strict().refine((n) => n.from === undefined || n.to === undefined || n.to > n.from, { message: '`to` must be after `from`', path: ['to'] });

export const chainSchema = z.array(chainNode).min(1).max(10)
  .describe('effects applied in order: input → chain[0] → chain[1] → … → output. Each node may have a time window (from / to / fade) and cues');

export const presetName = z.string().min(1).max(64).describe('name of a saved preset (see list_presets)');

export const inputSchema = z.string().min(1).max(4096);

export const chainArgs = {
  chain: chainSchema.optional(),
  preset: presetName.optional(),
};

/* ── output framing (aspect / fit / focus) ── */

export const ASPECT_RE = /^(original|\d{1,3}(?:\.\d{1,4})?:\d{1,3}(?:\.\d{1,4})?)$/i;

export const framingArgs = {
  aspect: z.string().max(16).regex(ASPECT_RE, "aspect is 'original' or 'W:H', e.g. '16:9', '9:16', '21:9', '2.39:1', '1:1', '4:5'").optional()
    .describe("output aspect: 'original' (default) | '16:9' | '9:16' | '21:9' | '2.39:1' | '1:1' | '4:5' | '4:3' | '3:4' | any 'W:H'. \"Make it 21:9\" → '21:9'"),
  fit: z.enum(['crop', 'bars']).optional()
    .describe("'crop' (default): the source is cropped to the aspect BEFORE the effects (faster, person-mask effects see the reframed shot); 'bars': the effects run on the whole picture, then black bars fill the aspect"),
  focus_x: z.number().min(0).max(1).optional().describe('crop: horizontal centre of the kept window (0 = keep the left edge, 0.5 = centre, 1 = the right edge)'),
  focus_y: z.number().min(0).max(1).optional().describe('crop: vertical centre of the kept window (0 = keep the top, 0.5 = centre, 1 = the bottom)'),
};

export interface FramingArgs { aspect?: string; fit?: 'crop' | 'bars'; focus_x?: number; focus_y?: number }

/** 'W:H' → W/H (null for 'original'); W, H in (0, 100], W/H within [0.25, 4] */
export function parseAspect(aspect: string | undefined): number | null {
  if (aspect === undefined || /^original$/i.test(aspect)) return null;
  if (!ASPECT_RE.test(aspect)) throw new Error(`aspect ${JSON.stringify(aspect.slice(0, 16))} is not 'original' or 'W:H'`);
  const [w, h] = aspect.split(':').map(Number) as [number, number];
  if (!(w > 0 && w <= 100 && h > 0 && h <= 100)) throw new Error('aspect: W and H must be numbers in (0, 100]');
  const r = w / h;
  if (!(r >= 0.25 && r <= 4)) throw new Error('aspect: W/H must be between 0.25 (1:4) and 4 (4:1)');
  return r;
}

export function parseFraming(a: FramingArgs): Framing | null {
  const aspect = parseAspect(a.aspect);
  if (aspect === null) return null;
  return { aspect, fit: a.fit ?? 'crop', fx: a.focus_x ?? 0.5, fy: a.focus_y ?? 0.5 };
}

export function framingLabel(a: FramingArgs): string {
  if (a.aspect === undefined || /^original$/i.test(a.aspect)) return 'original';
  return `${a.aspect} ${a.fit ?? 'crop'}`;
}

/* ── results ── */

export function text(t: string): CallToolResult {
  return { content: [{ type: 'text', text: t }] };
}

export function json(summary: string, data: unknown): CallToolResult {
  return { content: [{ type: 'text', text: `${summary}\n\n${JSON.stringify(data, null, 2)}` }] };
}

export function fail(message: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] };
}

/** a JPEG data URL from the runner → an MCP image block */
export function imageBlock(dataUrl: string): { type: 'image'; data: string; mimeType: string } {
  const m = /^data:(image\/jpeg);base64,(.+)$/.exec(dataUrl);
  if (!m || !m[2]) throw new Error('the image could not be encoded');
  return { type: 'image', data: m[2], mimeType: 'image/jpeg' };
}

/** an effect that found no room for a picture this large says it in graphics-card terms: say what to do instead */
export function plain(message: string): string {
  return /the GPU (could not allocate|cannot (allocate|draw|hold)|gave a)|could not allocate a \d+[x×]\d+/.test(message)
    ? `this picture is too large for one of these effects on this computer: use a smaller copy (about 6000 px on the long side, or 4000) or fewer effects. (${message})`
    : message;
}

/** Wraps a tool body: any throw becomes a clean isError result (message only, never a stack or a secret). */
export function safe<A>(name: string, fn: (args: A, extra: any) => Promise<CallToolResult>): (args: A, extra: any) => Promise<CallToolResult> {
  return async (args, extra) => {
    try {
      return await fn(args, extra);
    } catch (e) {
      if (!(e instanceof PathDenied)) log.warn('tool failed', { tool: name, error: publicMessage(e) });
      return fail(plain(publicMessage(e)));
    }
  };
}

/** The chain to run: an explicit chain, or a saved preset. Exactly one of the two. Cues come back sorted by `at`. */
export async function resolveChain(ctx: ToolCtx, args: { chain?: ChainNode[]; preset?: string }): Promise<ChainNode[]> {
  if (args.chain && args.preset) throw new Error('give either chain or preset, not both');
  let chain: ChainNode[] | undefined = args.chain;
  if (args.preset) {
    const p = await ctx.deps.presets.get(ctx.owner, args.preset);
    if (!p) throw new Error(`no preset named ${quoteName(args.preset)} (see list_presets)`);
    chain = p.chain;
  }
  if (!chain || !chain.length) throw new Error('give a chain of effects (or a preset)');
  const max = ctx.deps.cfg.limits.maxChainLength;
  if (chain.length > max) throw new Error(`at most ${max} effects in a chain on this server`);
  return chain.map((n, i) => {
    if (n.from !== undefined && n.to !== undefined && !(n.to > n.from)) throw new Error(`chain[${i}] (${n.effect}): \`to\` must be after \`from\``);
    if (n.cues && n.cues.length > MAX_CUES) throw new Error(`chain[${i}] (${n.effect}): at most ${MAX_CUES} cues`);
    return n.cues?.length ? { ...n, cues: [...n.cues].sort((a, b) => a.at - b.at) } : n;
  });
}

/** only what the AI needs to fix its params: applied clamps and rejections (cues included) */
export function paramsReport(rep: NodeReport[]) {
  return rep.map((n) => {
    const cueClamped = (n.cues ?? []).flatMap((c) => c.applied.filter((a) => a.note).map((a) => ({ at: c.at, key: a.key, note: a.note })));
    const cueRejected = (n.cues ?? []).flatMap((c) => c.rejected.map((r) => ({ at: c.at, key: r.key, reason: r.reason })));
    return {
      effect: n.id,
      applied: n.applied.length,
      ...(n.applied.some((a) => a.note) ? { clamped: n.applied.filter((a) => a.note) } : {}),
      ...(n.rejected.length ? { rejected: n.rejected } : {}),
      ...(n.cues?.length ? { cues: n.cues.length } : {}),
      ...(cueClamped.length ? { cue_clamped: cueClamped } : {}),
      ...(cueRejected.length ? { cue_rejected: cueRejected } : {}),
    };
  });
}

/** nodes not fully on at the frame's time: "bypassed" (outside its window) or "fading 0.4" */
export function activityReport(chain: ChainNode[], active: number[] | undefined, time: number) {
  if (!active) return undefined;
  const out = chain.flatMap((n, i) => {
    const a = active[i] ?? 1;
    if (a >= 1) return [];
    const win = `${n.from ?? 0}–${n.to ?? 'end'} s`;
    return [{ node: i, effect: n.effect, state: a <= 0 ? `bypassed at ${round(time, 2)} s (window ${win})` : `fading (${round(a, 2)}) at ${round(time, 2)} s` }];
  });
  return out.length ? out : undefined;
}

export const round = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

/* ── outputs ── */

export function outputBase(media: ResolvedMedia, chain: ChainNode[]): string {
  const stem = media.name.replace(/\.[^.]+$/, '');
  return slug(`${stem}_${chain.map((n) => n.effect).join('-')}`);
}

export function outputContent(saved: SavedOutput): CallToolResult['content'] {
  return [{ type: 'resource_link', uri: saved.uri, name: saved.name, mimeType: saved.mime }];
}

export function publicOutput(saved: SavedOutput) {
  const { path, id, url, expiresAt, name, bytes, mime } = saved;
  return { name, mime, megabytes: Math.round(bytes / 10485.76) / 100, ...(path ? { path } : {}), ...(id ? { ref: `render:${id}` } : {}), ...(url ? { download_url: url, expires_at: expiresAt } : {}) };
}

/* ── limits (MCP v2 §3) ── */

export interface Allowance {
  limits: OwnerLimits;
  /** the longest video this owner may render here (server limit ∧ owner limit) */
  maxSeconds: number;
  /** the owner's own limit is the binding one ("for your account") */
  ownerLimited: boolean;
}

export async function allowance(ctx: ToolCtx): Promise<Allowance> {
  const limits = await limitsFor(ctx.deps.policy, ctx.owner);
  const server = ctx.deps.cfg.limits.maxVideoSeconds;
  const maxSeconds = effectiveMaxSeconds(server, limits);
  return { limits, maxSeconds, ownerLimited: limits.maxVideoSeconds !== undefined && limits.maxVideoSeconds < server };
}

export const fmtSec = (s: number) => (Number.isInteger(s) ? String(s) : s.toFixed(1));

/** tolerance on the length limit: a "30 s" clip is often 30.02 s */
export const LENGTH_TOLERANCE = 0.5;

export function lengthRefusal(duration: number, a: Allowance): string | null {
  if (!(duration > a.maxSeconds + LENGTH_TOLERANCE)) return null;
  return `This video is ${duration.toFixed(1)} s; this server renders at most ${fmtSec(a.maxSeconds)} s per video${a.ownerLimited ? ' for your account' : ''}. ` +
    'Trim it first, or use the VFX SYNTECH app on your computer for full-length renders.';
}

export function limitsJson(a: Allowance) {
  const l = a.limits;
  return {
    max_video_seconds: a.maxSeconds,
    ...(l.videosLeft !== undefined ? { videos_left: l.videosLeft } : {}),
    ...(l.videosTotal !== undefined ? { videos_total: l.videosTotal } : {}),
    watermark: l.watermark,
    ...(l.expiresAt ? { expires_at: l.expiresAt } : {}),
  };
}

/** chain windows that can never be active on media of `duration` seconds */
export function windowErrors(chain: ChainNode[], duration: number): string[] {
  if (!(duration > 0)) return [];
  return chain.flatMap((n, i) => (n.from !== undefined && n.from >= duration
    ? [`chain[${i}] (${n.effect}) starts at ${n.from} s but the media is only ${duration.toFixed(2)} s long: it would never show`]
    : []));
}

/* ── the music analysis guard (review 2026-12-08: a 10.7 MB webm with 3 h of Opus took Chromium from 1 to 6.2 GB) ── */

/** the app's beat grid analyser decodes the whole file: above this it is skipped */
export const MAX_ANALYSIS_BYTES = 300 * 1024 * 1024;

export type MusicSkip = 'too_big' | 'too_long';

/** Whether a soundtrack may be DECODED in the browser (the beat grid, an effect's audio analysis): null = yes, else why
 *  not. Decoding is ~ 384 KB per second of sound (48 kHz stereo float) whatever the file size, so the length decides: the
 *  seconds COUNTED in the file (media/soundlength.ts — a header can say anything) must be ≤ MAX_AUDIO_SECONDS (15 min,
 *  the limit of audio files). A length that could not be counted is too long. Videos stay renderable up to the server's
 *  limit: only the audio analysis is skipped. */
export function musicSkip(media: { bytes: number; sound?: number }): MusicSkip | null {
  if (media.sound === undefined || media.sound > MAX_AUDIO_SECONDS) return 'too_long';
  return media.bytes > MAX_ANALYSIS_BYTES ? 'too_big' : null;
}

/** render_video / check_render: a video whose soundtrack is not the length of its picture. The MP4 and every audio-reactive
 *  effect decode ALL of it, so 5 seconds of picture with hours of sound would fill the memory: it is refused before the
 *  engine sees it. An ordinary long clip (sound as long as the picture) is not touched. */
export function soundRefusal(media: { kind: string; sound?: number }, seconds: number): { finding: string; fix: string } | null {
  if (media.kind !== 'video') return null;
  const fix = 'Export the clip again (MP4, H.264 + AAC) with sound and picture of the same length.';
  if (media.sound === undefined) return { finding: 'The soundtrack of this video could not be read, so its real length is unknown.', fix };
  if (media.sound <= MAX_AUDIO_SECONDS || media.sound <= seconds * 1.1 + 30) return null;
  return { finding: `This video lasts ${seconds.toFixed(1)} s but holds ${media.sound === Infinity ? 'hours' : `about ${Math.round(media.sound / 60)} minutes`} of sound.`, fix };
}

/** render_video / check_render: an audio_input whose sound is too long to decode (a long VIDEO given as audio_input) */
export const AUDIO_INPUT_TOO_LONG = `audio_input is longer than ${MAX_AUDIO_SECONDS / 60} minutes (or of unknown length): its sound cannot drive the effects here.`;

/** the human text of a skipped analysis */
export function musicSkipNote(reason: MusicSkip): string {
  return reason === 'too_big'
    ? 'over 300 MB: the music analysis is skipped — give the song itself (MP3 / WAV / M4A) to analyze_audio'
    : `longer than ${MAX_AUDIO_SECONDS / 60} min (or of unknown length): the music analysis is skipped for media this long (it decodes the whole soundtrack) — give a clip or the song itself, up to ${MAX_AUDIO_SECONDS / 60} min, to analyze_audio`;
}

/** size / duration / fps / frames / soundtrack, from a short job of its own (never queued behind a long render) */
export async function probeMedia(ctx: ToolCtx, media: ResolvedMedia, extra?: any): Promise<ProbeResult> {
  return ctx.deps.engine.run(async (job) => {
    const url = job.input(media);
    return job.probe({ input: url, kind: media.kind });
  }, { ...interactive(ctx, extra, 90_000), light: true });
}

/** engine.run options for a tool call that waits for its answer: the caller's abort signal (a client that went away
 *  drops its queued / running work), one such task per owner, owner priority, a bounded queue (engine.ts) */
/** on a server that customers share, no interactive call holds the preview slot longer than this */
export const SHARED_INTERACTIVE_MS = 3 * 60_000;
/** a still at full size: a 24 MP photo takes minutes on a server without a graphics card */
export const SHARED_STILL_MS = 5 * 60_000;
export function interactive(ctx: ToolCtx, extra: any, timeoutMs: number, sharedMs = SHARED_INTERACTIVE_MS): { signal?: AbortSignal; owner: string; interactive: true; timeoutMs: number } {
  const signal = extra?.mcpReq?.signal ?? extra?.signal;
  return { ...(signal instanceof AbortSignal ? { signal } : {}), owner: ctx.owner, interactive: true, timeoutMs: ctx.deps.media.remote ? Math.min(timeoutMs, sharedMs) : timeoutMs };
}

/** control, line-separator and bidi-override characters (never shown inside free text) */
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;

/** text written by a caller, shown back on one line: control / bidi characters replaced, trimmed, at most `max` */
export function oneLine(s: string, max: number): string {
  return s.replace(CONTROL, ' ').trim().slice(0, max);
}

/** a file name inside free text: JSON-quoted, control and bidi characters removed (names are data, never prose) */
export function quoteName(name: string): string {
  return JSON.stringify(name.replace(CONTROL, ' ').slice(0, 120));
}

/* ── the up-front budget (audit: refuse what cannot finish within the job time limit) ── */

/** megapixel-frames per second one effect gets through on this server (VFX_SYNTECH_MP_FRAMES_PER_SEC, default 2) */
export function mpFramesPerSec(): number {
  const v = Number(process.env.VFX_SYNTECH_MP_FRAMES_PER_SEC);
  return Number.isFinite(v) && v > 0 && v <= 10_000 ? v : 2;
}

const evenDown = (n: number) => { const r = Math.max(2, Math.round(n)); return r - (r % 2); };

/** SynExport.targetSize: long side < 1920 → scaled up to 1920, exact aspect, even (rounded down) */
export function targetSize(w: number, h: number): { w: number; h: number } {
  let W = Math.max(1, w), H = Math.max(1, h);
  if (Math.max(W, H) < 1920) { if (W >= H) { H = (H * 1920) / W; W = 1920; } else { W = (W * 1920) / H; H = 1920; } }
  return { w: evenDown(W), h: evenDown(H) };
}

/** the exported size for a W×H source with this framing (the runner's rule; effects that resize are not counted) */
export function plannedSize(W: number, H: number, f: Framing | null): { w: number; h: number; cropArea: number } {
  let cw = W, ch = H;
  if (f && f.fit === 'crop' && f.aspect && Math.abs(f.aspect / (W / H) - 1) >= 0.002) {
    if (f.aspect < W / H) cw = Math.min(W, Math.max(2, Math.round(H * f.aspect))); else ch = Math.min(H, Math.max(2, Math.round(W / f.aspect)));
  }
  let out = targetSize(cw, ch);
  /* a small crop scaled up: the short side from the exact aspect (the runner's workSize) */
  if (f && f.aspect && (cw !== W || ch !== H) && Math.max(cw, ch) < 1920) {
    out = f.aspect >= 1 ? { w: out.w, h: evenDown(out.w / f.aspect) } : { w: evenDown(out.h * f.aspect), h: out.h };
  }
  if (f && f.fit === 'bars' && f.aspect && Math.abs(f.aspect / (out.w / out.h) - 1) >= 0.002) {
    const L = Math.max(out.w, out.h);
    out = targetSize(f.aspect >= 1 ? L : L * f.aspect, f.aspect >= 1 ? L / f.aspect : L);
  }
  return { ...out, cropArea: (cw * ch) / (W * H) };
}

/** null when `frames` at `size` through `effects` effects fits the job time limit, else the refusal */
export function budgetRefusal(jobTimeoutMs: number, frames: number, size: { w: number; h: number }, effects: number): string | null {
  const rate = mpFramesPerSec();
  const n = Math.max(1, effects);
  const work = frames * (size.w * size.h) / 1e6;
  const budget = (jobTimeoutMs / 1000) * rate / n;
  if (work <= budget) return null;
  const minutes = Math.ceil((work * n) / rate / 60);
  return `Estimated render: ${frames} frames at ${size.w}x${size.h} through ${n} effect${n === 1 ? '' : 's'} ≈ ${minutes} min, over this server's ${Math.round(jobTimeoutMs / 60000)} min limit — too long for this server; trim it (or use fewer effects), or use the VFX SYNTECH app on your computer.`;
}

/** About how big the MP4 will be, in bytes. QUALITY 100 is 1.6–4 bits per pixel per frame on real footage (the figures in
 *  docs/workflow/STATE.md), 90 about half, 80 about a quarter; below 80 the browser's encoder is told its bitrate
 *  (syn-export.js bppFor). */
export function estimatedBytes(size: { w: number; h: number }, frames: number, quality: number): number {
  const bpp = quality >= 80 ? 2.5 * 2 ** ((quality - 100) / 10) : 0.02 * 50 ** (quality / 100);
  return (size.w * size.h * frames * bpp) / 8;
}

/** null when the finished MP4 should fit in the space `owner` has left on the server, else why not and what would fit */
export async function spaceRefusal(media: MediaStore, owner: string, size: { w: number; h: number }, frames: number, quality: number): Promise<{ finding: string; fix: string } | null> {
  const free = await media.room?.(owner);
  if (free === undefined) return null;
  const need = estimatedBytes(size, frames, quality);
  if (need <= free) return null;
  const mb = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(0, Math.floor(n / 1e6))} MB`);
  const fits = [95, 90, 85, 80, 70, 60, 50].find((q) => q < quality && estimatedBytes(size, frames, q) <= free);
  return {
    finding: `The MP4 would be about ${mb(need)} at quality ${quality}, and there is room for ${mb(free)} on this server right now.`,
    fix: `${fits ? `Use quality ${fits}` : 'Use a shorter clip'}, or wait: renders are deleted 24 hours after they are made.`,
  };
}

/** Sends an MCP progress notification when the client asked for progress (best effort, never throws). */
export async function sendProgress(extra: any, progress: number, total: number | undefined, message: string): Promise<void> {
  const token = extra?.mcpReq?._meta?.progressToken;
  if (token === undefined || typeof extra?.mcpReq?.notify !== 'function') return;
  try {
    await extra.mcpReq.notify({ method: 'notifications/progress', params: { progressToken: token, progress, ...(total ? { total } : {}), message } });
  } catch { /* the client went away */ }
}

export const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
export const WRITES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
