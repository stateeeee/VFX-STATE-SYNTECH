/* VFX SYNTECH MCP — preview_frame, render_image, render_video: the real effects, rendered headlessly.
 *
 * render_video (MCP v2 §3): a video is always rendered WHOLE (every source frame at the source fps: same length).
 * Its length is probed UP FRONT (a short job of its own) and checked against the owner's limit before any quota is
 * reserved or any effect loaded; then the policy reserves one render, given back when the job ends 'failed' (whatever went
 * wrong, at any frame), not when the user cancels it nor when it runs out of time.
 */
import * as z from 'zod';
import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import { EngineTimeout, type ChainNode, type ProbeResult } from '../engine/engine.js';
import type { Reservation } from '../policy.js';
import type { ToolCtx } from '../server.js';
import {
  AUDIO_INPUT_TOO_LONG, READ_ONLY, WRITES, activityReport, allowance, budgetRefusal, chainArgs, fmtSec, framingArgs, framingLabel, imageBlock, inputSchema,
  interactive, json, lengthRefusal, outputBase, outputContent, paramsReport, parseFraming, plannedSize, probeMedia, publicOutput,
  musicSkip, quoteName, resolveChain, round, safe, sendProgress, soundRefusal, spaceRefusal, windowErrors, type FramingArgs, SHARED_STILL_MS,
} from './common.js';
import { MAX_AUDIO_SECONDS } from '../media/store.js';

export const WATERMARK_NOTE = 'a "VFX SYNTECH" watermark was added in the centre (this access code has the watermark option)';

/** a waiting or running render asks this often whether its access code is still valid (the tests ask sooner) */
export const accessCheck = { everyMs: 30_000 };

export function registerRenderTools(server: McpServer, ctx: ToolCtx): void {
  const { deps } = ctx;
  const hint = deps.media.inputHint;

  /* ── preview_frame ── */
  server.registerTool('preview_frame', {
    title: 'Preview one frame through an effect chain',
    description: 'AGENT step (tuning). Renders ONE frame of a photo or video through a chain of the real VFX SYNTECH effects and returns it as an image you can see (seconds, reduced size). A video frame is rendered the way the MP4 renders it (frame by frame, warmed up on the frames just before `time`, so motion-driven effects match). Use small previews (max_side 512) at 2–3 key moments — e.g. a verse and the drop — to tune params, windows (from/to/fade) and cues. Applies aspect/fit and the chain\'s state at `time`; reports clamped or rejected params and nodes bypassed at that time. To show the user options, use preview_variants instead.',
    inputSchema: z.object({
      input: inputSchema.describe(hint),
      ...chainArgs,
      ...framingArgs,
      time: z.number().min(0).max(36000).optional().describe('seconds into a video (default 0); for a photo: the time the windows/cues are evaluated at'),
      max_side: z.number().int().min(128).max(1536).optional().describe('longest side of the preview in pixels (default 768; 512 is enough to tune)'),
    }),
    annotations: READ_ONLY,
  }, safe('preview_frame', async (args: { input: string; chain?: ChainNode[]; preset?: string; time?: number; max_side?: number } & FramingArgs, extra) => {
    const chain = await resolveChain(ctx, args);
    const frame = parseFraming(args);
    const media = await deps.media.resolveInput(args.input, ctx.owner);
    if (media.kind === 'audio') throw new Error('preview needs a photo or a video, not an audio file');
    /* a watermarked code's frame of a VIDEO carries the watermark, as render_image's (else previews would bypass it) */
    const watermark = media.kind === 'video' && (await allowance(ctx)).limits.watermark === true;
    const out = await deps.engine.run(async (job) => {
      const url = job.input(media);
      const report = await job.load(chain);
      const pv = await job.preview({
        input: url, kind: media.kind, time: args.time ?? 0, maxSide: args.max_side ?? 768, frame, watermark,
        audio: media.kind === 'video' && musicSkip(media) === null, audioMaxSeconds: MAX_AUDIO_SECONDS,
      });
      return { report, pv };
    }, interactive(ctx, extra, 5 * 60_000));
    const info = {
      size: `${out.pv.width}x${out.pv.height}`,
      source: `${out.pv.sourceWidth}x${out.pv.sourceHeight}${out.pv.duration ? `, ${out.pv.duration.toFixed(2)} s` : ''}`,
      ...(frame ? { framing: framingLabel(args) } : {}),
      ...(media.kind === 'video' ? { time: out.pv.time } : {}),
      ...(watermark ? { watermark: true } : {}),
      chain: chain.map((n) => n.effect),
      ...(activityReport(chain, out.pv.active, out.pv.time) ? { inactive: activityReport(chain, out.pv.active, out.pv.time) } : {}),
      params: paramsReport(out.report),
    };
    return {
      content: [
        imageBlock(out.pv.dataUrl),
        { type: 'text', text: `Preview of ${quoteName(media.name)}.\n\n${JSON.stringify(info, null, 2)}` },
      ],
    };
  }));

  /* ── render_image ── */
  server.registerTool('render_image', {
    title: 'Render a still (PNG / JPEG / PDF)',
    description: 'EXPORT a still: renders a photo (or one frame of a video) through the chain at FULL resolution (at least 1920 px on the long side, never downscaled) and saves it. PNG and PDF keep the photo\'s transparency through the chain (true alpha). aspect/fit reframe it like a video. Returns where the file is.',
    inputSchema: z.object({
      input: inputSchema.describe(hint),
      ...chainArgs,
      ...framingArgs,
      format: z.enum(['png', 'jpeg', 'pdf']).optional().describe('default png'),
      quality: z.number().int().min(1).max(100).optional().describe('JPEG quality (default 95)'),
      time: z.number().min(0).max(36000).optional().describe('seconds into a video (default 0); for a photo: the time the windows/cues are evaluated at'),
    }),
    annotations: WRITES,
  }, safe('render_image', async (args: { input: string; chain?: ChainNode[]; preset?: string; format?: 'png' | 'jpeg' | 'pdf'; quality?: number; time?: number } & FramingArgs, extra) => {
    const chain = await resolveChain(ctx, args);
    const frame = parseFraming(args);
    const media = await deps.media.resolveInput(args.input, ctx.owner);
    if (media.kind === 'audio') throw new Error('render_image needs a photo or a video');
    const format = args.format ?? 'png';
    const ext = format === 'jpeg' ? 'jpg' : format;
    /* a watermarked code's still from a VIDEO carries the watermark (else a still per frame would bypass it); photos stay clean */
    const watermark = media.kind === 'video' && (await allowance(ctx)).limits.watermark === true;
    const res = await deps.engine.run(async (job) => {
      const url = job.input(media);
      const report = await job.load(chain);
      const r = await job.still({ input: url, kind: media.kind, format, quality: args.quality ?? 95, time: args.time ?? 0, frame, watermark });
      const saved = await deps.media.saveOutput(ctx.owner, outputBase(media, chain), ext, r.file);
      return { report, still: r.result, saved };
    }, interactive(ctx, extra, 10 * 60_000, SHARED_STILL_MS));
    const t = res.still.time ?? args.time ?? 0;
    const inactive = activityReport(chain, res.still.active, t);
    return {
      content: [
        ...outputContent(res.saved),
        { type: 'text', text: `Saved ${quoteName(res.saved.name)} (${res.still.width}x${res.still.height}${res.still.alpha ? ', transparent' : ''}${watermark ? ', watermark' : ''}).\n\n${JSON.stringify({ output: publicOutput(res.saved), width: res.still.width, height: res.still.height, alpha: res.still.alpha, ...(frame ? { framing: framingLabel(args) } : {}), ...(watermark ? { watermark: true } : {}), seconds: Math.round(res.still.seconds * 10) / 10, ...(inactive ? { inactive } : {}), params: paramsReport(res.report) }, null, 2)}` },
      ],
    };
  }));

  /* ── render_video ── */
  server.registerTool('render_video', {
    title: 'Render an MP4 (video or animated photo)',
    description: 'EXPORT (the last step). Before calling: show the user preview_variants and pass check_render with exactly these arguments. Renders a whole VIDEO through the chain offline, frame by frame: every source frame at the source\'s exact frame rate, so the MP4 has the SAME LENGTH as the source (never cut), native resolution (≥ 1920 px long side), H.264 BT.709, audio-reactive to its own soundtrack (kept in the file); or animates a PHOTO for `seconds` (optionally driven by an `audio_input` track). The length limit is checked up front. Runs as a background job: returns the result if it finishes within wait_seconds, otherwise a job id — then call get_job until status is "done". About 1 frame/s at 1080p on machines without a GPU.',
    inputSchema: z.object({
      input: inputSchema.describe(hint),
      ...chainArgs,
      ...framingArgs,
      quality: z.number().int().min(1).max(100).optional().describe('1–100, default 80; use 100 for the final export (near-lossless master, about 1 GB per minute in 1080p)'),
      audio: z.boolean().optional().describe('keep the source audio in the MP4 (default true)'),
      audio_input: inputSchema.optional().describe('an audio (or video) file whose sound drives the effects and is muxed instead of the source audio; required to make a photo animation audio-reactive'),
      seconds: z.number().min(1).max(3600).optional().describe('photo input only: length of the animation in seconds (default 8)'),
      fps: z.number().int().min(12).max(60).optional().describe('photo input only: frame rate (default 30)'),
      wait_seconds: z.number().int().min(0).max(50).optional().describe('how long to wait for the result before returning a job id (default 20)'),
    }),
    annotations: WRITES,
  }, safe('render_video', async (args: { input: string; chain?: ChainNode[]; preset?: string; quality?: number; audio?: boolean; audio_input?: string; seconds?: number; fps?: number; wait_seconds?: number } & FramingArgs, extra) => {
    const chain = await resolveChain(ctx, args);
    const frame = parseFraming(args);
    const media = await deps.media.resolveInput(args.input, ctx.owner);
    if (media.kind === 'audio') throw new Error('render_video needs a video or a photo as input (audio goes in audio_input)');
    const audio = args.audio_input ? await deps.media.resolveInput(args.audio_input, ctx.owner) : null;
    if (audio && audio.kind === 'image') throw new Error('audio_input must be an audio or video file');
    /* its whole sound is decoded in the browser: a long VIDEO given as audio_input would take GBs (musicSkip) */
    if (audio && musicSkip(audio) === 'too_long') throw new Error(`${AUDIO_INPUT_TOO_LONG} Give a song (or a clip) of 15 min or less.`);
    const a = await allowance(ctx);
    const quality = args.quality ?? 80;
    const fps = args.fps ?? 30;
    const seconds = args.seconds ?? 8;

    /* 1. up front, before any quota or effect: the real length (never a silent cut), the windows, the time budget */
    let probe: ProbeResult | null = null;
    let size: { w: number; h: number };
    let frames: number;
    if (media.kind === 'video') {
      /* the container header already tells (Node, no browser): refuse at once; else the browser probe decides */
      const early = media.duration !== undefined ? lengthRefusal(media.duration, a) : null;
      if (early) throw new Error(early);
      probe = await probeMedia(ctx, media, extra);
      const refusal = lengthRefusal(probe.duration, a);
      if (refusal) throw new Error(refusal);
      const oddSound = soundRefusal(media, probe.duration);
      if (oddSound) throw new Error(`${oddSound.finding} ${oddSound.fix}`);
      size = plannedSize(probe.width ?? 1920, probe.height ?? 1080, frame);
      frames = probe.frames ?? Math.round(probe.duration * (probe.fps ?? 30));
    } else {
      if (seconds > a.maxSeconds) {
        throw new Error(`An animated photo can be at most ${fmtSec(a.maxSeconds)} s on this server${a.ownerLimited ? ' for your account' : ''}; ask for fewer seconds.`);
      }
      size = plannedSize(media.width ?? 1920, media.height ?? 1080, frame);
      frames = Math.round(seconds * fps);
    }
    const length = probe ? probe.duration : seconds;
    const bad = windowErrors(chain, length);
    if (bad.length) throw new Error(bad[0]!);
    const tooBig = budgetRefusal(deps.cfg.limits.jobTimeoutMs, frames, size, chain.length);
    if (tooBig) throw new Error(tooBig);
    const fits = async () => { const no = await spaceRefusal(deps.media, ctx.owner, size, frames, quality); if (no) throw new Error(`${no.finding} ${no.fix}`); };
    await fits();
    deps.engine.assertCapacity();

    /* 2. the quota (codes with a video quota): reserved now; given back if the render fails (not when the user cancels it,
       not on a timeout) */
    const reservation: Reservation | null = deps.policy ? await deps.policy.reserveVideo(ctx.owner) : null;
    const watermark = a.limits.watermark === true;
    let timedOut = false;
    let view;
    try {
      view = deps.jobs.start(ctx.owner, 'render_video', async (signal, setPoll) => {
        /* a code that is revoked or runs out while the render waits or runs ends it */
        const ended = new AbortController();
        const stillIn = () => deps.policy?.limits(ctx.owner).catch((e: unknown) => ended.abort(e));
        const timer = deps.policy ? setInterval(() => void stillIn(), accessCheck.everyMs) : undefined;
        return deps.engine.run(async (job) => {
          await stillIn();
          if (ended.signal.aborted) throw new Error('cancelled');
          await fits(); /* the renders before this one have taken their space */
          setPoll(() => job.progress());
          const url = job.input(media);
          const aurl = audio ? job.input(audio) : undefined;
          const report = await job.load(chain);
          const r = media.kind === 'video'
            ? await job.video({ input: url, audioInput: aurl, audio: args.audio !== false, quality, maxSeconds: a.maxSeconds, frame, watermark })
            : await job.photoVideo({ input: url, audioInput: aurl, seconds, fps, quality, frame, watermark });
          const saved = await deps.media.saveOutput(ctx.owner, outputBase(media, chain), 'mp4', r.file);
          const v = r.result;
          const outFps = v.fps && v.fps > 0 ? v.fps : (probe?.fps ?? fps);
          const frames = v.frames ?? 0;
          const durationSource = media.kind === 'video' ? (v.sourceDuration && v.sourceDuration > 0 ? v.sourceDuration : length) : seconds;
          const durationOutput = frames / outFps;
          return {
            output: publicOutput(saved),
            uri: saved.uri,
            duration_source: round(durationSource),
            duration_output: round(durationOutput),
            same_length: Math.abs(durationOutput - durationSource) <= 1 / outFps + 1e-3,
            watermark,
            ...(watermark ? { note: WATERMARK_NOTE } : {}),
            video: { width: v.width, height: v.height, fps: v.fps, frames: v.frames, codec: v.codec, audio: v.audioCodec ?? 'none', colour: v.colour, render_seconds: v.seconds, render_fps: v.renderFps, warnings: v.warnings?.length ? v.warnings : undefined },
            ...(frame ? { framing: framingLabel(args) } : {}),
            params: paramsReport(report),
          };
        }, { signal: AbortSignal.any([signal, ended.signal]), owner: ctx.owner }).catch((e: unknown) => {
          timedOut = e instanceof EngineTimeout;
          throw ended.signal.aborted && !signal.aborted ? ended.signal.reason : e;
        }).finally(() => clearInterval(timer));
      }, {
        onEnd: async (status) => {
          if (status === 'failed' && !timedOut && reservation) await reservation.refund();
        },
      });
    } catch (e) {
      if (reservation) await reservation.refund().catch(() => {});
      throw e;
    }
    const done = await deps.jobs.wait(ctx.owner, view.id, (args.wait_seconds ?? 20) * 1000, (v) => {
      void sendProgress(extra, v.progress.done, v.progress.total || undefined, `${v.progress.phase} ${v.progress.done}/${v.progress.total}`);
    });
    return jobResult(done);
  }));
}

interface RenderVideoResult {
  output: { name: string; mime: string };
  uri: string;
  duration_source?: number;
  duration_output?: number;
  same_length?: boolean;
  watermark?: boolean;
  video?: { width?: number; height?: number };
}

/** the same answer for render_video and get_job */
export function jobResult(v: { id: string; status: string; progress: { phase: string; done: number; total: number }; error?: string; result?: unknown }): CallToolResult {
  if (v.status === 'done') {
    const r = v.result as RenderVideoResult;
    const size = r.video?.width && r.video?.height ? `${r.video.width}x${r.video.height}, ` : '';
    const length = r.duration_output !== undefined
      ? `${r.duration_output.toFixed(3)} s${r.same_length ? ` — same length as the source (${r.duration_source?.toFixed(3)} s)` : r.duration_source !== undefined ? ` — the source is ${r.duration_source.toFixed(3)} s` : ''}`
      : '';
    const mark = r.watermark ? ` ${WATERMARK_NOTE[0]!.toUpperCase()}${WATERMARK_NOTE.slice(1)}.` : '';
    return {
      content: [
        { type: 'resource_link', uri: r.uri, name: r.output.name, mimeType: r.output.mime },
        { type: 'text', text: `Render finished: ${quoteName(r.output.name)} (${size}${length}).${mark}\n\n${JSON.stringify({ job_id: v.id, status: v.status, ...(v.result as object), uri: undefined }, null, 2)}` },
      ],
    };
  }
  if (v.status === 'failed' || v.status === 'cancelled') {
    return { isError: true, content: [{ type: 'text', text: `Render ${v.status}: ${v.error ?? 'unknown error'} (job ${v.id})` }] };
  }
  const pct = v.progress.total ? Math.floor((v.progress.done / v.progress.total) * 100) : 0;
  return json(`Still rendering (${v.progress.phase}${v.progress.total ? `, ${pct}%` : ''}). Call get_job with this job_id to wait for it.`, { job_id: v.id, status: v.status, progress: { ...v.progress, percent: pct } });
}
