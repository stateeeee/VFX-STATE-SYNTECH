/* VFX SYNTECH MCP — check_render: the OPTIMIZER's pre-flight of a render_video call (MCP v2 §4).
 *
 * One read-only job with the EXACT arguments render_video will get: probe the input, load the chain (param report),
 * render the SOURCE and the OUTPUT frame at one telling moment (the loudest section's start when there is music, else
 * the middle), measure them, time one full-size frame, and turn the facts into issues (error / warning / tip, each a
 * finding + a fix), a verdict and the render plan (size, frames, same length, audio, estimated minutes). Nothing is
 * saved and no quota is used. The issue rules are a pure function (optimizerIssues) so they are unit-tested.
 */
import * as z from 'zod';
import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import type { EffectId } from '../catalog/effects.js';
import type { ChainNode, CheckResult, ImageStats, NodeReport, ProbeResult } from '../engine/engine.js';
import type { ToolCtx } from '../server.js';
import {
  AUDIO_INPUT_TOO_LONG, READ_ONLY, allowance, budgetRefusal, chainArgs, fmtSec, framingArgs, imageBlock, inputSchema, interactive, lengthRefusal, limitsJson,
  musicSkip, paramsReport, parseFraming, plannedSize, quoteName, resolveChain, round, safe, soundRefusal, spaceRefusal, estimatedBytes, windowErrors, type Allowance, type FramingArgs,
} from './common.js';
import { MAX_AUDIO_SECONDS } from '../media/store.js';
import { loudestStart, type Analysis } from './inspect.js';

export type Severity = 'error' | 'warning' | 'tip';
export interface Issue { severity: Severity; finding: string; fix: string }

const PERSON_MASK: EffectId[] = ['bokeh', 'blob_reveal', 'invisible'];
const DESTRUCTIVE: EffectId[] = ['quadtree', 'pointcloud', 'painting', 'time_machine', 'analog'];
const REACTIVE: EffectId[] = ['analog', 'time_machine', 'quadtree', 'blob_reveal', 'blob_tracker'];

/** below this mean absolute difference (0..255) the output MAY be "the source" … */
export const SAME_AS_SOURCE_MAD = 2;
/** … unless at least this % of the pixels changed visibly (> 24/255): a thin overlay (tracker boxes, a HUD) moves few
 *  pixels a lot — mean 1.89 on a clearly visible overlay (review 2026-12-08) */
export const VISIBLE_CHANGE_PCT = 1;
/** below this % of visibly changed pixels nothing a viewer would notice changed: a warning */
export const NOTHING_CHANGED_PCT = 0.1;

/** everything the rules look at (all optional facts are simply skipped when unknown) */
export interface CheckFacts {
  kind: 'image' | 'video' | 'audio';
  chain: ChainNode[];
  report?: NodeReport[];
  /** video: its length; photo: the animation's seconds */
  duration: number;
  /** the source has a soundtrack (video); null = unknown */
  sourceAudio: boolean | null;
  audioInput: boolean;
  /** render_video's audio flag (keep the source audio) */
  audio: boolean;
  quality: number;
  allowance: Allowance;
  /** refusals render_video would give up front (length / photo seconds / time budget) */
  refusals?: { finding: string; fix: string }[];
  stats?: { source: ImageStats; output: ImageStats; mean_abs_diff: number | null; changed_pct?: number | null; max_diff?: number | null };
  /** per node at the checked time: 1 on, 0 bypassed */
  active?: number[];
  time?: number;
  /** share of the source kept by the aspect crop (1 = all) */
  cropArea?: number;
  /** the render estimate and this server's job time limit, in minutes */
  estimatedMinutes?: number;
  jobLimitMinutes?: number;
}

const n1 = (v: number) => round(v, 1);
const at = (i: number, n: ChainNode) => `chain[${i}] (${n.effect})`;

/** The Optimizer's rules (MCP v2 §4): facts → issues, most severe first. */
export function optimizerIssues(f: CheckFacts): Issue[] {
  const out: Issue[] = [];
  const add = (severity: Severity, finding: string, fix: string) => out.push({ severity, finding, fix });
  const chain = f.chain;
  const D = f.duration;

  /* ── errors: the render would fail, be refused, or not be what was asked ── */
  if (f.kind === 'audio') add('error', 'The input is an audio file: there is no picture to render.', 'Give a video or a photo as input and pass the song as audio_input.');
  if (!chain.length) add('error', 'The chain is empty.', 'Add 1–3 effects (list_effects / get_effect) or give a saved preset.');
  for (const r of f.refusals ?? []) add('error', r.finding, r.fix);
  const left = f.allowance.limits.videosLeft;
  if (left !== undefined && left <= 0) add('error', 'No video renders are left on this access code.', 'Tell the user; previews and stills still work.');
  for (const [i, rep] of (f.report ?? []).entries()) {
    const n = chain[i];
    if (!n) continue;
    if (rep.rejected.length) add('error', `${at(i, n)}: ${rep.rejected.length} param${rep.rejected.length === 1 ? '' : 's'} rejected (${rep.rejected.map((r) => r.key).join(', ')}).`, `Use only the keys and options get_effect lists for ${n.effect}.`);
    const cr = (rep.cues ?? []).flatMap((c) => c.rejected.map((r) => `${r.key}@${c.at}s`));
    if (cr.length) add('error', `${at(i, n)}: cue params rejected (${cr.join(', ')}).`, `Cues take the same keys as params: use only the keys get_effect lists for ${n.effect}.`);
  }
  if (f.kind !== 'audio') for (const e of windowErrors(chain, D)) add('error', `${e}.`, `Set from inside 0–${n1(D)} s, or drop the node.`);
  const est = f.estimatedMinutes, lim = f.jobLimitMinutes;
  const slowFix = 'Trim the video, use fewer or lighter effects, or render it in the VFX SYNTECH app on your computer.';
  if (est !== undefined && lim !== undefined && est > lim) add('error', `The estimated render time (${est} min) is over this server's ${lim} min job limit: it would be stopped.`, slowFix);

  /* ── warnings: it renders, but not as well as it could ── */
  for (const [i, rep] of (f.report ?? []).entries()) {
    const n = chain[i];
    if (!n) continue;
    const cl = rep.applied.filter((a) => a.note).map((a) => a.key);
    const cc = (rep.cues ?? []).flatMap((c) => c.applied.filter((a) => a.note).map((a) => `${a.key}@${c.at}s`));
    if (cl.length || cc.length) add('warning', `${at(i, n)}: values clamped to their range (${[...cl, ...cc].join(', ')}).`, 'Use values inside the ranges get_effect lists — the clamped value is what will render.');
  }
  const anyOn = !f.active || f.active.some((a) => a > 0);
  if (f.stats && f.stats.mean_abs_diff !== null && chain.length) {
    if (!anyOn) {
      add('tip', `At ${n1(f.time ?? 0)} s every node is outside its window, so this frame is the source.`, 'Pass a time inside a window to check the effect itself.');
    } else if (f.stats.mean_abs_diff < SAME_AS_SOURCE_MAD) {
      /* a low mean alone is ambiguous (a thin overlay): the share of visibly changed pixels decides */
      const changed = f.stats.changed_pct ?? null;
      const fix = 'Check the params — e.g. painting\'s paint switch off, thresholds catching nothing, amounts near 0 — or whether `time` is outside the window.';
      if (changed === null || changed < NOTHING_CHANGED_PCT) {
        add('warning', `The effect does almost nothing here: at ${n1(f.time ?? 0)} s the output is almost identical to the source (mean difference ${f.stats.mean_abs_diff}/255${changed !== null ? `, ${changed}% of the pixels visibly changed` : ''}).`, fix);
      } else if (changed < VISIBLE_CHANGE_PCT) {
        add('tip', `The effect is subtle here: at ${n1(f.time ?? 0)} s only ${changed}% of the pixels visibly changed (mean difference ${f.stats.mean_abs_diff}/255) — fine for an overlay, too little for a look.`,
          `Look at the OUTPUT image: if that is the look, keep it; if not, ${fix.charAt(0).toLowerCase()}${fix.slice(1)}`);
      }
    }
    const s = f.stats.source, o = f.stats.output;
    if (o.clipped_pct > s.clipped_pct + 8) add('warning', `${n1(o.clipped_pct)}% of the output is clipped to white (source ${n1(s.clipped_pct)}%).`, 'Unless that is the look the user picked: lower the brightness / exposure / glow / bloom amounts.');
    if (o.crushed_pct > s.crushed_pct + 12) add('warning', `${n1(o.crushed_pct)}% of the output is crushed to black (source ${n1(s.crushed_pct)}%).`, 'Unless that is the look the user picked: lower the contrast / darkness / vignette amounts or lift the blacks.');
  }
  chain.forEach((n, j) => {
    if (!PERSON_MASK.includes(n.effect)) return;
    const i = chain.findIndex((m, k) => k < j && DESTRUCTIVE.includes(m.effect));
    if (i >= 0) add('warning', `${n.effect} (chain[${j}]) runs after ${chain[i]!.effect} (chain[${i}]): its person mask is found on an already transformed picture.`, `Put ${n.effect} before ${chain[i]!.effect} (person-mask effects first).`);
  });
  if (f.kind === 'video' && !f.audio && f.sourceAudio === true && !f.audioInput) {
    add('warning', 'audio: false — the MP4 will be silent although the source has a soundtrack.', 'Leave audio on (the default) unless the user asked for a silent file.');
  }
  chain.forEach((n, i) => {
    const from = n.from ?? 0;
    const to = Math.min(n.to ?? D, D > 0 ? D : Infinity);
    if (n.fade !== undefined && n.fade > 0 && Number.isFinite(to) && to > from && n.fade > (to - from) / 2) {
      add('warning', `${at(i, n)}: fade ${n.fade} s is more than half its ${n1(to - from)} s window, so it never reaches full strength.`, `Use fade ≤ ${n1((to - from) / 2)} s or widen the window.`);
    }
    for (const c of n.cues ?? []) {
      if (D > 0 && (c.at < 0 || c.at > D)) add('warning', `${at(i, n)}: a cue at ${c.at} s is outside the media (0–${n1(D)} s) and never fires.`, `Move it inside 0–${n1(D)} s (drop times come from inspect_media / analyze_audio).`);
    }
  });
  if (f.kind === 'image' && chain.some((n) => n.effect === 'time_machine')) {
    add('warning', 'time_machine on a photo: it works on motion between frames, so a still barely changes.', 'Use it on a video, or pick another effect for the photo.');
  }
  if (est !== undefined && lim !== undefined && est <= lim && est > lim * 0.7) add('warning', `The estimated render time (${est} min) is close to this server's ${lim} min job limit.`, slowFix);
  if (f.quality < 70) add('warning', `quality ${f.quality} is low: compression blocks will show.`, 'Use quality 100 for the final export.');

  /* ── tips ── */
  if (f.quality >= 70 && f.quality < 100) add('tip', `quality ${f.quality}.`, 'Use 100 for the final export (near-lossless master, about 1 GB per minute in 1080p).');
  const ana = chain.findIndex((n) => n.effect === 'anamorphic_lab');
  if (ana >= 0 && ana < chain.length - 1) add('tip', 'anamorphic_lab is not the last effect, so the effects after it rework its grade and flares.', 'Put anamorphic_lab last (grades go last).');
  if (chain.length >= 3) add('tip', `${chain.length} effects: each one adds render time and they can muddy each other.`, 'Keep only the effects that earn their place (1–3 is usually best).');
  chain.forEach((n, i) => {
    if (D > 0 && n.to !== undefined && n.to > D + 1e-3) add('tip', `${at(i, n)}: to ${n.to} s is beyond the end (${n1(D)} s) and is clamped there.`, 'Fine as is; omit `to` to mean "until the end".');
  });
  if (f.cropArea !== undefined && f.cropArea < 0.55) add('tip', `The aspect crop keeps only ${Math.round(f.cropArea * 100)}% of the picture.`, "Check the framing with preview_frame and move focus_x / focus_y, or use fit 'bars'.");
  const reactive = chain.filter((n) => REACTIVE.includes(n.effect)).map((n) => n.effect);
  if (reactive.length && !f.audioInput && f.sourceAudio !== true && f.kind !== 'audio') {
    add('tip', `${[...new Set(reactive)].join(', ')} react${reactive.length === 1 ? 's' : ''} to music, but there is no soundtrack and no audio_input.`, 'Pass a song as audio_input for audio-reactive motion, or accept the calmer look.');
  }
  if (f.allowance.limits.watermark) add('tip', 'This access code adds a centred "VFX SYNTECH" watermark to videos.', 'Tell the user before rendering.');
  if (left !== undefined && left > 0) add('tip', `${left} video render${left === 1 ? '' : 's'} left on this access code.`, 'Tell the user, and render only the version they picked.');

  const rank: Record<Severity, number> = { error: 0, warning: 1, tip: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

export function verdictOf(issues: Issue[]): 'broken' | 'improve' | 'ok' {
  return issues.some((i) => i.severity === 'error') ? 'broken' : issues.some((i) => i.severity === 'warning') ? 'improve' : 'ok';
}

const FINAL = 'Fix every error and warning (re-run check_render), then call render_video with exactly these arguments.';

interface CheckArgs extends FramingArgs {
  input: string; chain?: ChainNode[]; preset?: string; quality?: number; audio?: boolean; audio_input?: string; seconds?: number; fps?: number; time?: number;
}

export function registerCheckTools(server: McpServer, ctx: ToolCtx): void {
  const { deps } = ctx;
  server.registerTool('check_render', {
    title: 'Check a render before running it (Optimizer)',
    description: 'OPTIMIZER — call it with EXACTLY the arguments you will give render_video, before render_video. Renders the SOURCE and the OUTPUT side by side at one telling moment (the loudest part of the music, else the middle), measures them and returns a verdict (ok / improve / broken), issues (error / warning / tip, each with its fix), the render plan (output size, frames, same length as the source, audio, estimated minutes) and the param report. Fix every error and warning, re-check, then render. Read-only, no quota used.',
    inputSchema: z.object({
      input: inputSchema.describe(deps.media.inputHint),
      ...chainArgs,
      ...framingArgs,
      quality: z.number().int().min(1).max(100).optional().describe('as render_video (default 80; 100 for the final export)'),
      audio: z.boolean().optional().describe('as render_video (default true)'),
      audio_input: inputSchema.optional().describe('as render_video'),
      seconds: z.number().min(1).max(3600).optional().describe('as render_video (photo input only, default 8)'),
      fps: z.number().int().min(12).max(60).optional().describe('as render_video (photo input only, default 30)'),
      time: z.number().min(0).max(36000).optional().describe('the moment to check (default: the start of the loudest section when there is music, else the middle)'),
    }),
    annotations: READ_ONLY,
  }, safe('check_render', async (args: CheckArgs, extra) => {
    const frame = parseFraming(args);
    const quality = args.quality ?? 80;
    const a = await allowance(ctx);
    const media = await deps.media.resolveInput(args.input, ctx.owner);
    const base = { audioInput: !!args.audio_input, audio: args.audio !== false, quality, allowance: a };

    /* nothing to render at all: answer without the engine */
    let chain: ChainNode[] = [];
    if (args.chain?.length || args.preset) chain = await resolveChain(ctx, args);
    if (media.kind === 'audio' || !chain.length) {
      const issues = optimizerIssues({ kind: media.kind, chain, duration: 0, sourceAudio: null, ...base });
      return result(null, { verdict: verdictOf(issues), issues, plan: null, limits: limitsJson(a) }, media.name);
    }
    const audioIn = args.audio_input ? await deps.media.resolveInput(args.audio_input, ctx.owner) : null;
    if (audioIn && audioIn.kind === 'image') throw new Error('audio_input must be an audio or video file');
    /* render_video refuses an audio_input too long to decode: so does the check — and it is never decoded here */
    const audioTooLong = audioIn !== null && musicSkip(audioIn) === 'too_long';
    const audio = audioTooLong ? null : audioIn;

    const seconds = args.seconds ?? 8;
    const out = await deps.engine.run(async (job) => {
      const url = job.input(media);
      const aurl = audio ? job.input(audio) : undefined;
      const probe: ProbeResult = await job.probe({ input: url, kind: media.kind });
      /* the video's own soundtrack is decoded (analysis, the effects' audio) only when it is short enough (musicSkip) */
      const ownAudio = media.kind === 'video' && musicSkip(media) === null;
      /* the moment: the loudest section of the music that will drive the effects (audio_input, else the soundtrack) */
      let time: number | null = args.time ?? null;
      if (time === null) {
        const song = audio ?? (media.kind === 'video' && probe.hasAudio !== false && ownAudio ? media : null);
        if (song && musicSkip(song) === null) {
          const an = (await job.analyzeAudio({ input: song === audio ? aurl! : url }).catch(() => null)) as Analysis | null;
          const length = media.kind === 'video' ? probe.duration : seconds;
          const t = loudestStart(an);
          if (t !== null && t < length) time = t;
        }
        if (time === null) time = media.kind === 'video' ? probe.duration / 2 : seconds / 2;
      }
      const report = await job.load(chain);
      const check: CheckResult = await job.check({
        input: url, kind: media.kind, time, maxSide: 768, frame, timing: true,
        audioInput: aurl, fps: media.kind === 'video' ? probe.fps : (args.fps ?? 30), seconds,
        watermark: a.limits.watermark === true, audio: ownAudio, audioMaxSeconds: MAX_AUDIO_SECONDS,
      });
      return { probe, report, check };
    }, interactive(ctx, extra, 8 * 60_000));

    const { probe, report, check } = out;
    const isVideo = media.kind === 'video';
    const fps = isVideo ? (probe.fps ?? 30) : (args.fps ?? 30);
    const frames = isVideo ? (probe.frames ?? Math.round(probe.duration * fps)) : Math.round(seconds * fps);
    const durationSource = isVideo ? probe.duration : seconds;
    const durationOutput = frames / fps;
    const planned = plannedSize(probe.width ?? check.sourceWidth, probe.height ?? check.sourceHeight, frame);

    /* the refusals render_video would give up front, in its order */
    const refusals: { finding: string; fix: string }[] = [];
    if (audioTooLong) refusals.push({ finding: AUDIO_INPUT_TOO_LONG, fix: 'Give a song (or a clip) of 15 min or less as audio_input.' });
    const appFix = 'Trim it first, or use the VFX SYNTECH app on your computer for full-length renders.';
    const oddSound = soundRefusal(media, probe.duration);
    if (oddSound) refusals.push(oddSound);
    if (isVideo) {
      if (lengthRefusal(probe.duration, a)) refusals.push({ finding: `This video is ${probe.duration.toFixed(1)} s; this server renders at most ${fmtSec(a.maxSeconds)} s per video${a.ownerLimited ? ' for your account' : ''}.`, fix: appFix });
    } else if (seconds > a.maxSeconds) {
      refusals.push({ finding: `An animated photo can be at most ${fmtSec(a.maxSeconds)} s on this server${a.ownerLimited ? ' for your account' : ''}.`, fix: `Ask for ${fmtSec(a.maxSeconds)} seconds or fewer.` });
    }
    const budget = budgetRefusal(deps.cfg.limits.jobTimeoutMs, frames, planned, chain.length);
    if (budget) refusals.push({ finding: budget.split(' — ')[0]! + ' — too long for this server.', fix: 'Trim it (or use fewer effects), or render it in the VFX SYNTECH app on your computer.' });

    const space = await spaceRefusal(deps.media, ctx.owner, planned, frames, quality);
    if (space) refusals.push(space);

    const full = check.full;
    const estimated = full ? Math.max(1, Math.ceil((full.frameMs * frames * 1.15) / 60000)) : undefined;
    const issues = optimizerIssues({
      kind: media.kind, chain, report, duration: durationSource, sourceAudio: isVideo ? probe.hasAudio : false, ...base,
      refusals, stats: check.stats, active: check.active, time: check.time, cropArea: check.cropArea,
      /* the up-front budget already said "too long": no second, similar error */
      ...(estimated !== undefined && !budget ? { estimatedMinutes: estimated, jobLimitMinutes: Math.round(deps.cfg.limits.jobTimeoutMs / 60000) } : {}),
    });
    const audioOut = args.audio_input ? 'audio_input' : isVideo && args.audio !== false && probe.hasAudio !== false ? 'source' : 'none';
    const plan = {
      output: {
        width: full?.width ?? planned.w, height: full?.height ?? planned.h, fps: round(fps, 3), frames,
        duration_source: round(durationSource), duration_output: round(durationOutput),
        same_length: Math.abs(durationOutput - durationSource) <= 1 / fps + 1e-3,
        estimated_mb: Math.max(1, Math.round(estimatedBytes(planned, frames, quality) / 1e6)),
        audio: audioOut, quality, aspect: args.aspect ?? 'original', ...(frame ? { fit: frame.fit } : {}),
        ...(a.limits.watermark ? { watermark: true } : {}),
      },
      ...(full ? {
        estimated_render_minutes: estimated,
        estimate: `from one timed full-size frame (${full.frameMs} ms) × ${frames} frames × 1.15 — an estimate`,
      } : {}),
    };
    const data = {
      verdict: verdictOf(issues),
      issues,
      plan,
      checked: {
        time: check.time, source: check.stats.source, output: check.stats.output, mean_abs_diff: check.stats.mean_abs_diff,
        ...(check.stats.changed_pct !== undefined ? { changed_pct: check.stats.changed_pct } : {}),
        ...(isVideo && !musicSkip(media) ? {} : isVideo ? { audio_note: 'the soundtrack is too long to decode here: the effects were checked without their audio reaction (the MP4 has it)' } : {}),
      },
      params: paramsReport(report),
      limits: limitsJson(a),
    };
    return result(check.dataUrl, data, media.name);
  }));
}

function result(dataUrl: string | null, data: { verdict: string; issues: Issue[] } & Record<string, unknown>, name: string): CallToolResult {
  const count = (s: Severity) => data.issues.filter((i) => i.severity === s).length;
  const head = `check_render of ${quoteName(name)}: verdict ${data.verdict} — ${count('error')} error(s), ${count('warning')} warning(s), ${count('tip')} tip(s). ` +
    (dataUrl ? 'Image: SOURCE (left) | OUTPUT (right). ' : '') + FINAL;
  return {
    content: [
      ...(dataUrl ? [imageBlock(dataUrl)] : []),
      { type: 'text', text: `${head}\n\n${JSON.stringify(data)}` },
    ],
  };
}
