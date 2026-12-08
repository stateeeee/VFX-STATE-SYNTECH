/* VFX SYNTECH MCP — preview_frame, render_image, render_video: the real effects, rendered headlessly. */
import * as z from 'zod';
import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import type { ChainNode, NodeReport } from '../engine/engine.js';
import type { ResolvedMedia, SavedOutput } from '../media/store.js';
import { slug } from '../security/paths.js';
import type { ToolCtx } from '../server.js';
import { READ_ONLY, WRITES, chainSchema, inputSchema, json, presetName, resolveChain, safe, sendProgress } from './common.js';

/** only what the AI needs to fix its params: applied clamps and rejections */
function paramsReport(rep: NodeReport[]) {
  return rep.map((n) => ({
    effect: n.id,
    applied: n.applied.length,
    ...(n.applied.some((a) => a.note) ? { clamped: n.applied.filter((a) => a.note) } : {}),
    ...(n.rejected.length ? { rejected: n.rejected } : {}),
  }));
}

function outputBase(media: ResolvedMedia, chain: ChainNode[]): string {
  const stem = media.name.replace(/\.[^.]+$/, '');
  return slug(`${stem}_${chain.map((n) => n.effect).join('-')}`);
}

function outputContent(saved: SavedOutput): CallToolResult['content'] {
  return [{ type: 'resource_link', uri: saved.uri, name: saved.name, mimeType: saved.mime }];
}

function publicOutput(saved: SavedOutput) {
  const { path, id, url, expiresAt, name, bytes, mime } = saved;
  return { name, mime, megabytes: Math.round(bytes / 10485.76) / 100, ...(path ? { path } : {}), ...(id ? { ref: `render:${id}` } : {}), ...(url ? { download_url: url, expires_at: expiresAt } : {}) };
}

const chainArgs = {
  chain: chainSchema.optional(),
  preset: presetName.optional(),
};

export function registerRenderTools(server: McpServer, ctx: ToolCtx): void {
  const { deps } = ctx;
  const hint = deps.media.inputHint;

  /* ── preview_frame ── */
  server.registerTool('preview_frame', {
    title: 'Preview one frame through an effect chain',
    description: 'Renders ONE frame of a photo or video through a chain of real VFX SYNTECH effects and returns it as an image you can see (fast, reduced size). Use it to iterate on effects and parameters before a full render. Also reports parameters that were clamped or rejected.',
    inputSchema: z.object({
      input: inputSchema.describe(hint),
      ...chainArgs,
      time: z.number().min(0).max(36000).optional().describe('seconds into a video (default 0); ignored for photos'),
      max_side: z.number().int().min(128).max(1536).optional().describe('longest side of the preview in pixels (default 768)'),
    }),
    annotations: READ_ONLY,
  }, safe('preview_frame', async (args: { input: string; chain?: ChainNode[]; preset?: string; time?: number; max_side?: number }) => {
    const chain = await resolveChain(ctx, args);
    const media = await deps.media.resolveInput(args.input, ctx.owner);
    if (media.kind === 'audio') throw new Error('preview needs a photo or a video, not an audio file');
    const out = await deps.engine.run(async (job) => {
      const url = job.input(media);
      const report = await job.load(chain);
      const pv = await job.preview({ input: url, kind: media.kind, time: args.time ?? 0, maxSide: args.max_side ?? 768 });
      return { report, pv };
    }, { timeoutMs: 5 * 60_000 });
    const m = /^data:(image\/jpeg);base64,(.+)$/.exec(out.pv.dataUrl);
    if (!m || !m[2]) throw new Error('the preview could not be encoded');
    const info = {
      size: `${out.pv.width}x${out.pv.height}`,
      source: `${out.pv.sourceWidth}x${out.pv.sourceHeight}${out.pv.duration ? `, ${out.pv.duration.toFixed(2)} s` : ''}`,
      chain: chain.map((n) => n.effect),
      params: paramsReport(out.report),
    };
    return {
      content: [
        { type: 'image', data: m[2], mimeType: 'image/jpeg' },
        { type: 'text', text: `Preview of ${media.name}.\n\n${JSON.stringify(info, null, 2)}` },
      ],
    };
  }));

  /* ── render_image ── */
  server.registerTool('render_image', {
    title: 'Render a still (PNG / JPEG / PDF)',
    description: 'Renders a photo (or one frame of a video) through the chain at FULL resolution (at least 1920 px on the long side, never downscaled) and saves it. PNG and PDF keep the photo\'s transparency through the chain (true alpha). Returns where the file is.',
    inputSchema: z.object({
      input: inputSchema.describe(hint),
      ...chainArgs,
      format: z.enum(['png', 'jpeg', 'pdf']).optional().describe('default png'),
      quality: z.number().int().min(1).max(100).optional().describe('JPEG quality (default 95)'),
      time: z.number().min(0).max(36000).optional().describe('seconds into a video (default 0)'),
    }),
    annotations: WRITES,
  }, safe('render_image', async (args: { input: string; chain?: ChainNode[]; preset?: string; format?: 'png' | 'jpeg' | 'pdf'; quality?: number; time?: number }) => {
    const chain = await resolveChain(ctx, args);
    const media = await deps.media.resolveInput(args.input, ctx.owner);
    if (media.kind === 'audio') throw new Error('render_image needs a photo or a video');
    const format = args.format ?? 'png';
    const ext = format === 'jpeg' ? 'jpg' : format;
    const res = await deps.engine.run(async (job) => {
      const url = job.input(media);
      const report = await job.load(chain);
      const r = await job.still({ input: url, kind: media.kind, format, quality: args.quality ?? 95, time: args.time ?? 0 });
      const saved = await deps.media.saveOutput(ctx.owner, outputBase(media, chain), ext, r.file);
      return { report, still: r.result, saved };
    }, { timeoutMs: 10 * 60_000 });
    return {
      content: [
        ...outputContent(res.saved),
        { type: 'text', text: `Saved ${res.saved.name} (${res.still.width}x${res.still.height}${res.still.alpha ? ', transparent' : ''}).\n\n${JSON.stringify({ output: publicOutput(res.saved), width: res.still.width, height: res.still.height, alpha: res.still.alpha, seconds: Math.round(res.still.seconds * 10) / 10, params: paramsReport(res.report) }, null, 2)}` },
      ],
    };
  }));

  /* ── render_video ── */
  server.registerTool('render_video', {
    title: 'Render an MP4 (video or animated photo)',
    description: 'Renders a whole VIDEO through the chain offline, frame by frame, at its native resolution and exact frame rate (H.264 MP4, BT.709), audio-reactive to its own soundtrack (kept in the file), or animates a PHOTO for `seconds` (optionally driven by an `audio_input` track). Runs as a background job: returns the result if it finishes within wait_seconds, otherwise a job id — then call get_job until status is "done". Rendering is slow on machines without a GPU (about 1 frame/s at 1080p); preview first.',
    inputSchema: z.object({
      input: inputSchema.describe(hint),
      ...chainArgs,
      quality: z.number().int().min(1).max(100).optional().describe('0–100, default 90 (100 = the highest bitrate the encoder accepts)'),
      audio: z.boolean().optional().describe('keep the source audio in the MP4 (default true)'),
      audio_input: inputSchema.optional().describe('an audio (or video) file whose sound drives the effects and is muxed instead of the source audio; required to make a photo animation audio-reactive'),
      seconds: z.number().min(1).max(3600).optional().describe('photo input only: length of the animation in seconds (default 8)'),
      fps: z.number().int().min(12).max(60).optional().describe('photo input only: frame rate (default 30)'),
      wait_seconds: z.number().int().min(0).max(50).optional().describe('how long to wait for the result before returning a job id (default 20)'),
    }),
    annotations: WRITES,
  }, safe('render_video', async (args: { input: string; chain?: ChainNode[]; preset?: string; quality?: number; audio?: boolean; audio_input?: string; seconds?: number; fps?: number; wait_seconds?: number }, extra) => {
    const chain = await resolveChain(ctx, args);
    const media = await deps.media.resolveInput(args.input, ctx.owner);
    if (media.kind === 'audio') throw new Error('render_video needs a video or a photo as input (audio goes in audio_input)');
    const audio = args.audio_input ? await deps.media.resolveInput(args.audio_input, ctx.owner) : null;
    if (audio && audio.kind === 'image') throw new Error('audio_input must be an audio or video file');
    const maxS = deps.cfg.limits.maxVideoSeconds;
    if (media.kind === 'image' && args.seconds !== undefined && args.seconds > maxS) throw new Error(`at most ${maxS} s on this server`);
    const quality = args.quality ?? 90;
    const view = deps.jobs.start(ctx.owner, 'render_video', (signal, setPoll) => deps.engine.run(async (job) => {
      setPoll(() => job.progress());
      const url = job.input(media);
      const aurl = audio ? job.input(audio) : undefined;
      const report = await job.load(chain);
      const r = media.kind === 'video'
        ? await job.video({ input: url, audioInput: aurl, audio: args.audio !== false, quality, maxSeconds: maxS })
        : await job.photoVideo({ input: url, audioInput: aurl, seconds: Math.min(maxS, args.seconds ?? 8), fps: args.fps ?? 30, quality });
      const saved = await deps.media.saveOutput(ctx.owner, outputBase(media, chain), 'mp4', r.file);
      const v = r.result;
      return {
        output: publicOutput(saved),
        uri: saved.uri,
        video: { width: v.width, height: v.height, fps: v.fps, frames: v.frames, codec: v.codec, audio: v.audioCodec ?? 'none', colour: v.colour, render_seconds: v.seconds, render_fps: v.renderFps, warnings: v.warnings?.length ? v.warnings : undefined },
        params: paramsReport(report),
      };
    }, { signal }));
    const done = await deps.jobs.wait(ctx.owner, view.id, (args.wait_seconds ?? 20) * 1000, (v) => {
      void sendProgress(extra, v.progress.done, v.progress.total || undefined, `${v.progress.phase} ${v.progress.done}/${v.progress.total}`);
    });
    return jobResult(done);
  }));
}

/** the same answer for render_video and get_job */
export function jobResult(v: { id: string; status: string; progress: { phase: string; done: number; total: number }; error?: string; result?: unknown }): CallToolResult {
  if (v.status === 'done') {
    const r = v.result as { output: { name: string; mime: string }; uri: string };
    return {
      content: [
        { type: 'resource_link', uri: r.uri, name: r.output.name, mimeType: r.output.mime },
        { type: 'text', text: `Render finished: ${r.output.name}.\n\n${JSON.stringify({ job_id: v.id, status: v.status, ...(v.result as object), uri: undefined }, null, 2)}` },
      ],
    };
  }
  if (v.status === 'failed' || v.status === 'cancelled') {
    return { isError: true, content: [{ type: 'text', text: `Render ${v.status}: ${v.error ?? 'unknown error'} (job ${v.id})` }] };
  }
  const pct = v.progress.total ? Math.floor((v.progress.done / v.progress.total) * 100) : 0;
  return json(`Still rendering (${v.progress.phase}${v.progress.total ? `, ${pct}%` : ''}). Call get_job with this job_id to wait for it.`, { job_id: v.id, status: v.status, progress: { ...v.progress, percent: pct } });
}
