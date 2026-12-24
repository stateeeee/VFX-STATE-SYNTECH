/* VFX SYNTECH MCP — preview_variants: the ART DIRECTOR shows 2–3 directions side by side (MCP v2 §4).
 *
 * ONE engine job, sequential: per variant the chain is loaded and one preview frame is taken at the same time of the
 * same input (same framing), so the user compares looks, not moments. A video's frame is rendered the way the MP4 renders
 * it (Lab mode, warmed up on the frames just before `time`: runner.js previewPair). Each preview is returned as an image and, when
 * `save`, written as a small JPEG (<stem>_variant-<label>.jpg) the user can open. For a code with the watermark option the
 * frames of a VIDEO carry the watermark, as in preview_frame and render_image: a clean frame per call would bypass it.
 */
import * as z from 'zod';
import type { CallToolResult, McpServer } from '@modelcontextprotocol/server';
import type { ChainNode, NodeReport, PreviewResult } from '../engine/engine.js';
import type { SavedOutput } from '../media/store.js';
import { slug } from '../security/paths.js';
import type { ToolCtx } from '../server.js';
import {
  WRITES, activityReport, musicSkip, allowance, chainSchema, framingArgs, framingLabel, imageBlock, inputSchema, interactive, paramsReport, parseFraming,
  oneLine, presetName, publicOutput, quoteName, resolveChain, safe, type FramingArgs,
} from './common.js';
import { MAX_AUDIO_SECONDS } from '../media/store.js';

interface VariantArg { label?: string; chain?: ChainNode[]; preset?: string; note?: string }

const variantSchema = z.object({
  label: z.string().min(1).max(24).optional().describe("short name shown to the user (default 'A', 'B', 'C')"),
  chain: chainSchema.optional(),
  preset: presetName.optional(),
  note: z.string().max(200).optional().describe('one line for the user: what this direction is ("dreamy: soft bokeh, warm grade")'),
}).strict().refine((v) => (v.chain ? 1 : 0) + (v.preset ? 1 : 0) === 1, { message: 'each variant needs exactly one of chain or preset' });

/** `<stem>_variant-<label>`: the stem is shortened so the label always survives slug()'s 80 characters */
export function variantBase(name: string, label: string): string {
  const stem = slug(name.replace(/\.[^.]+$/, ''), 'media').slice(0, 48);
  return `${stem}_variant-${slug(label, 'X').slice(0, 24)}`;
}

export function registerVariantTools(server: McpServer, ctx: ToolCtx): void {
  const { deps } = ctx;
  server.registerTool('preview_variants', {
    title: 'Show 2–3 directions to choose from (Art Director)',
    description: 'ART DIRECTOR, step 2 — after inspect_media. Renders the SAME frame of the input through 2–3 different chains (the directions you picked: 3 intensities of the effects the user named, or 3 different looks) in one call, and returns one image per variant, labelled A / B / C, saved as small JPEGs the user can open. Then show the user the variants with one line each and ASK which one to develop or what to change — do not render a video until the user picks.',
    inputSchema: z.object({
      input: inputSchema.describe(deps.media.inputHint),
      variants: z.array(variantSchema).min(2).max(3).describe('2–3 directions; each is a chain (or a saved preset) + a one-line note'),
      time: z.number().min(0).max(36000).optional().describe('seconds into a video (default: the middle); for a photo: the time windows / cues are evaluated at (default 0)'),
      max_side: z.number().int().min(256).max(1024).optional().describe('longest side of each preview in pixels (default 640)'),
      ...framingArgs,
      save: z.boolean().optional().describe('also save each preview as a JPEG (default true)'),
    }),
    annotations: WRITES,
  }, safe('preview_variants', async (args: { input: string; variants: VariantArg[]; time?: number; max_side?: number; save?: boolean } & FramingArgs, extra) => {
    const frame = parseFraming(args);
    const labels = args.variants.map((v, i) => oneLine(v.label ?? 'ABC'[i]!, 24) || 'ABC'[i]!);
    if (new Set(labels.map((l) => l.toLowerCase())).size !== labels.length) throw new Error('variant labels must all be different');
    const chains: ChainNode[][] = [];
    for (const [i, v] of args.variants.entries()) {
      try { chains.push(await resolveChain(ctx, v)); }
      catch (e) { throw new Error(`variant ${labels[i]}: ${(e as Error).message}`); }
    }
    const media = await deps.media.resolveInput(args.input, ctx.owner);
    if (media.kind === 'audio') throw new Error('preview_variants needs a photo or a video, not an audio file');
    const save = args.save !== false;
    const time = media.kind === 'video' ? (args.time ?? null) : (args.time ?? 0);
    const maxSide = args.max_side ?? 640;
    /* a video is previewed as the MP4 renders it, audio-reactive to its own soundtrack when that is short enough to decode */
    const audio = media.kind === 'video' && musicSkip(media) === null;
    const watermark = media.kind === 'video' && (await allowance(ctx)).limits.watermark === true;
    const out = await deps.engine.run(async (job) => {
      const url = job.input(media);
      const res: { report: NodeReport[]; pv: PreviewResult; saved: SavedOutput | null }[] = [];
      for (const [i, chain] of chains.entries()) {
        const report = await job.load(chain);
        const pv = await job.preview({ input: url, kind: media.kind, time, maxSide, frame, watermark, audio, audioMaxSeconds: MAX_AUDIO_SECONDS });
        let saved: SavedOutput | null = null;
        if (save) {
          const b64 = /^data:image\/jpeg;base64,(.+)$/.exec(pv.dataUrl)?.[1];
          if (!b64) throw new Error('the preview could not be encoded');
          const file = await job.tempFile(Buffer.from(b64, 'base64'));
          saved = await deps.media.saveOutput(ctx.owner, variantBase(media.name, labels[i]!), 'jpg', file, { preview: true });
        }
        res.push({ report, pv, saved });
      }
      return res;
    }, interactive(ctx, extra, 8 * 60_000));

    const t = out[0]?.pv.time ?? 0;
    const content: CallToolResult['content'] = [];
    for (const [i, r] of out.entries()) {
      const note = args.variants[i]!.note ? oneLine(args.variants[i]!.note!, 200) : chains[i]!.map((n) => n.effect).join(' → ');
      const inactive = activityReport(chains[i]!, r.pv.active, r.pv.time);
      const info = {
        chain: chains[i]!.map((n) => n.effect),
        ...(args.variants[i]!.preset ? { preset: args.variants[i]!.preset } : {}),
        ...(inactive ? { inactive } : {}),
        params: paramsReport(r.report),
        ...(r.saved ? { saved: publicOutput(r.saved) } : {}),
      };
      content.push(imageBlock(r.pv.dataUrl));
      content.push({ type: 'text', text: `Variant ${labels[i]} — ${note}\n${JSON.stringify(info)}` });
    }
    const first = out[0]?.pv;
    const where = media.kind === 'video' ? ` at ${t.toFixed(2)} s` : '';
    content.push({
      type: 'text',
      text: `${out.length} variants of ${quoteName(media.name)}${where}${first ? `, ${first.width}x${first.height}` : ''}${frame ? `, ${framingLabel(args)}` : ''}. ` +
        'Show the user the variants with one line each and ASK which one to develop or what to change. Do not render a video until the user picks.',
    });
    return { content };
  }));
}
