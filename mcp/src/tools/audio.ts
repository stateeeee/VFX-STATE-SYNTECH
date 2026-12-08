/* VFX SYNTECH MCP — analyze_audio: the beat grid of a soundtrack, for beat-synced edits. */
import * as z from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import type { ToolCtx } from '../server.js';
import { READ_ONLY, inputSchema, interactive, json, musicSkip, musicSkipNote, quoteName, safe, type MusicSkip } from './common.js';

interface Section { start: number; end: number; energy: number }
interface Analysis {
  found: boolean; reason?: string; bpm?: number; firstBeat?: number; firstDownbeat?: number; beatsPerBar?: number; duration?: number;
  confidence?: number; beatCount?: number; barCount?: number; beats?: number[]; downbeats?: number[]; sections?: Section[];
}

const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export function registerAudioTools(server: McpServer, ctx: ToolCtx): void {
  const { deps } = ctx;
  server.registerTool('analyze_audio', {
    title: 'Analyze the soundtrack (BPM, beats, sections)',
    description: 'ART DIRECTOR / AGENT step. Analyzes the soundtrack of a video or audio file with the app\'s own beat-grid analyser: tempo (BPM), where the beats and bars fall, and the energy sections of the song (quiet intro, build, loud drop…). inspect_media already includes the essentials; use this for the full beat list when writing cues (chain[].cues at downbeats / the drop) or windows (from / to). Read-only; takes a few seconds.',
    inputSchema: z.object({ input: inputSchema.describe(deps.media.inputHint) }),
    annotations: READ_ONLY,
  }, safe('analyze_audio', async (args: { input: string }, extra) => {
    const media = await deps.media.resolveInput(args.input, ctx.owner);
    if (media.kind === 'image') throw new Error('analyze_audio needs a video or an audio file, not an image');
    /* the whole soundtrack is decoded: refused by length (header, else the browser's probe) before the analyser runs */
    const early = musicSkip(media);
    const a: Analysis = early ? { found: false, reason: early } : await deps.engine.run(async (job) => {
      const url = job.input(media);
      if (media.duration === undefined) {
        const p = await job.probe({ input: url, kind: media.kind });
        const skip = musicSkip(media, p.duration);
        if (skip) return { found: false, reason: skip };
      }
      return (await job.analyzeAudio({ input: url })) as Analysis;
    }, interactive(ctx, extra, 5 * 60_000));
    if (!a.found && (a.reason === 'too_big' || a.reason === 'too_long')) {
      const why = a.reason === 'too_big'
        ? `${quoteName(media.name)} is over 300 MB, too big for the beat analyser (it decodes the whole file in memory). Give the song itself (MP3 / WAV / M4A) or a shorter export of the clip.`
        : `${quoteName(media.name)} is longer than 15 minutes (or of unknown length): the beat analyser decodes the whole soundtrack, so it is skipped for media this long. Give a clip or the song itself, up to 15 min.`;
      return json(why, { found: false, reason: a.reason, note: musicSkipNote(a.reason as MusicSkip) });
    }
    if (!a.found) {
      return json(`No usable soundtrack in ${quoteName(media.name)} (no audio track, silence, or an undecodable file).`, { found: false });
    }
    const secs = a.sections ?? [];
    const label = (e: number) => (e >= 0.75 ? 'high' : e >= 0.4 ? 'mid' : 'low');
    const sections = secs.map((s, i) => ({ index: i + 1, start: s.start, end: s.end, energy: s.energy, level: label(s.energy) }));
    const list = sections.map((s) => `${s.level} ${mmss(s.start)}–${mmss(s.end)}`).join(', ');
    const loud = [...sections].sort((x, y) => y.energy - x.energy)[0];
    const summary = `≈ ${a.bpm} BPM, ${sections.length} section${sections.length === 1 ? '' : 's'} (${list}), ${a.barCount} bars, confidence ${a.confidence}.`;
    return json(summary, {
      file: media.name, bpm: a.bpm, confidence: a.confidence, duration: a.duration, beats_per_bar: a.beatsPerBar,
      first_beat: a.firstBeat, first_downbeat: a.firstDownbeat, beat_count: a.beatCount, bar_count: a.barCount,
      beats_first_64: a.beats, downbeats_first_32: a.downbeats, sections,
      tip: `Beat k is at first_beat + k·60/bpm. ${loud ? `The loudest section is ${mmss(loud.start)}–${mmss(loud.end)}: preview_frame with time ≈ ${loud.start} to see the look on the drop, and use stronger audio-reactive gains there.` : ''} ${a.confidence !== undefined && a.confidence < 0.4 ? 'Confidence is low: trust the sections more than the exact beat grid.' : ''}`.trim(),
    });
  }));
}
