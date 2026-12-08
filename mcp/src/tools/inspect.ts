/* VFX SYNTECH MCP — inspect_media: the ART DIRECTOR's eyes and ears (MCP v2 §4).
 *
 * One job: probe the input, draw a contact sheet (N labelled frames of a video, or the photo itself) and, when there
 * is a soundtrack, run the app's beat-grid analyser. Returns the sheet as ONE image + a small JSON of facts, so the
 * AI can pick three directions before anything expensive is rendered.
 */
import * as z from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import type { ToolCtx } from '../server.js';
import { MAX_ANALYSIS_BYTES, READ_ONLY, allowance, imageBlock, inputSchema, interactive, limitsJson, musicSkip, musicSkipNote, quoteName, round, safe, type MusicSkip } from './common.js';

interface Section { start: number; end: number; energy: number }
export interface Analysis {
  found: boolean; reason?: string; bpm?: number; firstBeat?: number; firstDownbeat?: number; beatsPerBar?: number; duration?: number;
  confidence?: number; beatCount?: number; barCount?: number; beats?: number[]; downbeats?: number[]; sections?: Section[];
}

export { MAX_ANALYSIS_BYTES };

const LABELS: [string, number][] = [['16:9', 16 / 9], ['9:16', 9 / 16], ['4:3', 4 / 3], ['3:4', 3 / 4], ['1:1', 1], ['21:9', 21 / 9], ['2.39:1', 2.39], ['4:5', 4 / 5]];

/** the nearest common label within 3 %, else W:H (small integers) or R:1 */
export function aspectLabel(w: number, h: number): string {
  if (!(w > 0 && h > 0)) return 'unknown';
  const r = w / h;
  let best: [string, number] | null = null;
  for (const l of LABELS) {
    const err = Math.abs(r / l[1] - 1);
    if (err < 0.03 && (!best || err < best[1])) best = [l[0], err];
  }
  if (best) return best[0];
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const g = gcd(Math.round(w), Math.round(h));
  const W = Math.round(w) / g, H = Math.round(h) / g;
  if (W <= 32 && H <= 32) return `${W}:${H}`;
  return r >= 1 ? `${r.toFixed(2)}:1` : `1:${(1 / r).toFixed(2)}`;
}

export function orientation(w: number, h: number): 'landscape' | 'portrait' | 'square' {
  const r = w / h;
  return Math.abs(r - 1) < 0.02 ? 'square' : r > 1 ? 'landscape' : 'portrait';
}

export const level = (e: number) => (e >= 0.75 ? 'high' : e >= 0.4 ? 'mid' : 'low');

/** the music facts the Art Director needs (sections with a level, drops = starts of sections with energy ≥ 0.75) */
export function musicFacts(a: Analysis | null) {
  if (!a || !a.found) return null;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const sections = (a.sections ?? []).map((s) => ({ start: r2(s.start), end: r2(s.end), energy: r2(s.energy), level: level(s.energy) }));
  return {
    bpm: a.bpm, confidence: a.confidence, first_downbeat: a.firstDownbeat, beats_per_bar: a.beatsPerBar,
    sections, drops: sections.filter((s) => s.energy >= 0.75).map((s) => s.start),
  };
}

/** check_render's default moment: the start of the loudest section (the drop) — or its middle when it starts the
 *  song (no change to land on); null without music */
export function loudestStart(a: Analysis | null): number | null {
  const secs = a?.found ? a.sections ?? [] : [];
  if (!secs.length) return null;
  const s = [...secs].sort((x, y) => y.energy - x.energy)[0]!;
  return s.start > 0.05 ? s.start : (s.start + s.end) / 2;
}

export function registerInspectTools(server: McpServer, ctx: ToolCtx): void {
  const { deps } = ctx;
  server.registerTool('inspect_media', {
    title: 'Look at the footage and hear the music (Art Director)',
    description: 'ART DIRECTOR, step 1 — call it first on new footage. Returns ONE image (a contact sheet: 4–12 frames of the video, each labelled with its time; or the photo) and the facts: size, aspect, orientation, duration, fps, soundtrack (BPM, energy sections, drop times) and this account\'s render limits. Read the sheet and the music, then pick 3 distinct directions and call preview_variants. Read-only; a few seconds.',
    inputSchema: z.object({
      input: inputSchema.describe(deps.media.inputHint),
      frames: z.number().int().min(4).max(12).optional().describe('frames on the sheet for a video (default 8)'),
      sheet_width: z.number().int().min(512).max(1600).optional().describe('width of the sheet in pixels (default 1200)'),
    }),
    annotations: READ_ONLY,
  }, safe('inspect_media', async (args: { input: string; frames?: number; sheet_width?: number }, extra) => {
    const media = await deps.media.resolveInput(args.input, ctx.owner);
    const al = await allowance(ctx);
    const out = await deps.engine.run(async (job) => {
      const url = job.input(media);
      const probe = await job.probe({ input: url, kind: media.kind });
      const sheet = media.kind === 'audio' ? null
        : await job.sheet({ input: url, kind: media.kind, frames: args.frames ?? 8, sheetWidth: args.sheet_width ?? 1200 });
      const listen = media.kind === 'audio' || (media.kind === 'video' && probe.hasAudio !== false);
      let analysis: Analysis | null = null;
      if (listen) {
        /* the length decides (the whole soundtrack is decoded): the header's and the browser's duration */
        const skip = musicSkip(media, probe.duration);
        analysis = skip ? { found: false, reason: skip }
          : ((await job.analyzeAudio({ input: url }).catch(() => ({ found: false, reason: 'unreadable' }))) as Analysis);
      }
      return { probe, sheet, analysis };
    }, interactive(ctx, extra, 5 * 60_000));
    const p = out.probe;
    const music = musicFacts(out.analysis);
    const hasAudio = media.kind === 'audio' ? true : media.kind === 'image' ? false : (p.hasAudio ?? !!music);
    const w = p.width ?? out.sheet?.sourceWidth ?? 0;
    const h = p.height ?? out.sheet?.sourceHeight ?? 0;
    const duration = media.kind === 'audio' ? (out.analysis?.duration ?? p.duration) : p.duration;
    const facts = {
      name: media.name,
      kind: media.kind,
      ...(media.kind !== 'audio' ? { width: w, height: h, aspect: aspectLabel(w, h), orientation: orientation(w, h) } : {}),
      ...(media.kind !== 'image' ? { duration: round(duration ?? 0, 2) } : {}),
      ...(media.kind === 'video' ? { fps: p.fps ? round(p.fps, 3) : undefined, frames: p.frames } : {}),
      has_audio: hasAudio,
      audio: music,
      ...(out.analysis && !out.analysis.found && (out.analysis.reason === 'too_big' || out.analysis.reason === 'too_long')
        ? { audio_note: musicSkipNote(out.analysis.reason as MusicSkip) } : {}),
      ...(out.sheet && out.sheet.times.length ? { sheet_times: out.sheet.times } : {}),
      limits: limitsJson(al),
      next: media.kind === 'audio'
        ? 'this is a song: use it as audio_input of render_video (a photo animated to the music), or pick a video to inspect'
        : 'pick 3 directions and call preview_variants',
    };
    const head = media.kind === 'audio'
      ? `${quoteName(media.name)}: audio, ${round(duration ?? 0, 1)} s${music ? `, ≈ ${music.bpm} BPM` : ''}.`
      : `${quoteName(media.name)}: ${w}x${h} ${facts.aspect} ${facts.orientation}${media.kind === 'video' ? `, ${round(p.duration, 1)} s at ${round(p.fps ?? 0, 2)} fps` : ''}${music ? `, ≈ ${music.bpm} BPM, ${music.drops.length} drop${music.drops.length === 1 ? '' : 's'}` : hasAudio ? '' : ', no soundtrack'}.`;
    return {
      content: [
        ...(out.sheet ? [imageBlock(out.sheet.dataUrl)] : []),
        { type: 'text', text: `${head}\n\n${JSON.stringify(facts)}` },
      ],
    };
  }));
}
