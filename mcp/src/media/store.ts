/* VFX SYNTECH MCP — where media comes from and where renders go.
 *
 * MediaStore is the one interface the tools use; two implementations:
 *   LocalMediaStore   (stdio)  input = a path on this computer, inside the allowed roots (security/paths.ts);
 *                              renders written to outputDir and returned as their local path
 *   RemoteMediaStore  (http)   input = "upload:<id>" (a file the user uploaded through a one-time link) or
 *                              "render:<id>" (a previous render, so chains of renders work); renders kept per
 *                              user under dataDir and returned as a signed, expiring download URL
 *                              (src/http/remoteStore.ts)
 * Every input, whatever the store, is sniffed from its bytes (media/sniff.ts) before the engine sees it.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Config } from '../config.js';
import { PathDenied, createOutputFile, existingRoots, fillOutputFile, resolveFolder, resolveInputPath } from '../security/paths.js';
import { sniffBytes, sniffFile, type MediaKind, type Sniffed } from './sniff.js';
import { probeFile, type ProbeInfo } from './probe.js';
import { soundSeconds } from './soundlength.js';

/** limits applied before any file reaches the headless browser (a small file can hold a picture or a sound of GBs).
 *  The picture limits are for photos AND videos; runner/runner.js checks the same numbers on what the decoder really found
 *  (test/media-guards.test.ts keeps the two equal). */
export const MAX_PICTURE_SIDE = 8192;
export const MAX_PICTURE_PIXELS = 50_000_000;
export const MAX_AUDIO_SECONDS = 15 * 60;

export interface ResolvedMedia {
  /** real path the engine serves to its sandboxed browser */
  path: string;
  kind: MediaKind;
  mime: string;
  bytes: number;
  /** display name (no directories), for output naming and messages */
  name: string;
  /** seconds: what a video's container says (undefined = it does not), what was counted in an audio file */
  duration?: number;
  /** seconds of sound COUNTED in the file, whatever its header says (soundlength.ts): 0 = no soundtrack, Infinity = more
   *  than worth counting, undefined = it could not be read */
  sound?: number;
  /** video codec fourcc (MP4/MOV), e.g. "avc1" */
  codec?: string;
  /** pixel size (images always; videos when the container says it) */
  width?: number;
  height?: number;
}

export type OutputExt = 'png' | 'jpg' | 'pdf' | 'mp4';

export interface SavedOutput {
  mime: string;
  bytes: number;
  /** stdio: the absolute local path */
  path?: string;
  /** http: render id (usable as "render:<id>" input) */
  id?: string;
  /** http: signed download URL */
  url?: string;
  expiresAt?: string;
  /** resource URI for a resource_link: file:///… (stdio) or the signed https download URL (http) */
  uri: string;
  name: string;
}

export interface MediaEntry { ref: string; name: string; kind: MediaKind; bytes: number; modified: string }

export interface MediaStore {
  readonly remote: boolean;
  /** what an `input` argument looks like for this store (shown in tool descriptions) */
  readonly inputHint: string;
  resolveInput(ref: string, owner: string): Promise<ResolvedMedia>;
  /** moves a finished temp file into the owner's renders; the temp file is left for the caller to delete */
  saveOutput(owner: string, base: string, ext: OutputExt, tmpFile: string, opts?: { preview?: boolean }): Promise<SavedOutput>;
  /** bytes this owner can still save (only where there is a limit) */
  room?(owner: string): Promise<number>;
  listMedia(owner: string, folder?: string): Promise<MediaEntry[]>;
}

export const OUTPUT_MIME: Record<OutputExt, string> = { png: 'image/png', jpg: 'image/jpeg', pdf: 'application/pdf', mp4: 'video/mp4' };

interface Facts { type: Sniffed | null; probe: ProbeInfo; sound: number | undefined }

/* What a file's bytes say, kept while the file stays the same: every tool call starts by asking, and one call can ask many
   times. The promise itself is kept, so calls that arrive together share one reading. Key: the file on disk (not its
   path: an upload is described, then renamed into place), its size and its time. */
const known = new Map<string, Promise<Facts>>();
const MAX_KNOWN = 1000;
/** how many files were really read (the tests look at it) */
export const reads = { count: 0 };

async function readFacts(file: string): Promise<Facts> {
  reads.count++;
  const fh = await fsp.open(file, 'r');
  try {
    const { size } = await fh.stat();
    const head = Buffer.alloc(256);
    const { bytesRead } = await fh.read(head, 0, 256, 0);
    const type = sniffBytes(head.subarray(0, bytesRead));
    if (!type || type.mime === 'image/heic') return { type, probe: {}, sound: 0 };
    return { type, probe: await probeFile(fh, size, type), sound: type.kind === 'image' ? 0 : await soundSeconds(fh, size, type) };
  } finally { await fh.close(); }
}

async function factsOf(file: string): Promise<Facts> {
  const st = await fsp.stat(file, { bigint: true });
  const key = `${st.dev}:${st.ino}:${st.size}:${st.mtimeNs}`;
  const hit = known.get(key);
  if (hit) return hit;
  const p = readFacts(file);
  known.set(key, p);
  if (known.size > MAX_KNOWN) known.delete(known.keys().next().value!);
  p.catch(() => known.delete(key));
  return p;
}

/** type from the content + header probe + limits, shared by both stores. Refusals are PathDenied (safe to show). */
export async function describeMedia(file: string, bytes: number, name: string): Promise<ResolvedMedia> {
  const { type: s, probe: p, sound } = await factsOf(file);
  if (!s) throw new PathDenied('not a supported image, video or audio file (checked from its content, not its name)');
  if (s.mime === 'image/heic') {
    throw new PathDenied('HEIC photos are not supported: export as JPEG/PNG (iPhone: Settings → Camera → Formats → Most Compatible)');
  }
  const { width, height } = p;
  if (s.kind === 'image' && (!width || !height)) throw new PathDenied('could not read the image size');
  if (width && height && (width > MAX_PICTURE_SIDE || height > MAX_PICTURE_SIDE || width * height > MAX_PICTURE_PIXELS)) {
    throw new PathDenied(`This ${s.kind} is ${width}×${height}; the limit is ${MAX_PICTURE_SIDE} px per side / ${MAX_PICTURE_PIXELS / 1_000_000} megapixels`);
  }
  if (s.kind === 'audio') {
    if (!sound) throw new PathDenied('no sound could be read from this audio file: export it again as MP3, WAV or M4A');
    if (sound > MAX_AUDIO_SECONDS) throw new PathDenied('audio longer than 15 minutes is not supported here');
  } else if (p.codec && /^(hvc1|hev1|dvh1|dvhe)$/.test(p.codec)) {
    throw new PathDenied("This video is HEVC (iPhone 'High Efficiency'), which the render engine cannot decode: export it as H.264, or set iPhone Settings → Camera → Formats → Most Compatible.");
  }
  const out: ResolvedMedia = { path: file, kind: s.kind, mime: s.mime, bytes, name };
  const duration = s.kind === 'audio' ? sound : p.duration;
  if (duration !== undefined) out.duration = duration;
  if (sound !== undefined) out.sound = sound;
  if (p.codec) out.codec = p.codec;
  if (p.width && p.height) { out.width = p.width; out.height = p.height; }
  return out;
}

export class LocalMediaStore implements MediaStore {
  readonly remote = false;
  readonly inputHint = 'absolute path of a file on this computer (e.g. ~/Movies/clip.mp4), inside the allowed folders';

  constructor(private cfg: Config) {}

  async resolveInput(ref: string): Promise<ResolvedMedia> {
    const r = await resolveInputPath(ref, this.cfg.inputRoots, this.cfg.limits.maxInputBytes);
    return describeMedia(r.path, r.bytes, path.basename(r.path));
  }

  async saveOutput(_owner: string, base: string, ext: OutputExt, tmpFile: string): Promise<SavedOutput> {
    const dest = await createOutputFile(this.cfg.outputDir, base, ext);
    try {
      const bytes = await fillOutputFile(tmpFile, dest);
      return { mime: OUTPUT_MIME[ext], bytes, path: dest, uri: pathToFileURL(dest).href, name: path.basename(dest) };
    } catch (e) {
      await fsp.rm(dest, { force: true }).catch(() => {});
      throw e;
    }
  }

  async listMedia(_owner: string, folder?: string): Promise<MediaEntry[]> {
    const dirs = folder ? [await resolveFolder(folder, this.cfg.inputRoots)] : await existingRoots(this.cfg.inputRoots);
    const out: MediaEntry[] = [];
    for (const dir of dirs) {
      let names: string[] = [];
      try { names = await fsp.readdir(dir); } catch { continue; }
      for (const n of names) {
        if (n.startsWith('.') || out.length >= 200) continue;
        const full = path.join(dir, n);
        try {
          const st = await fsp.lstat(full);
          if (!st.isFile() || st.size <= 0 || st.size > this.cfg.limits.maxInputBytes) continue;
          const s = await sniffFile(full);
          if (!s || s.mime === 'image/heic') continue;
          out.push({ ref: full, name: n, kind: s.kind, bytes: st.size, modified: st.mtime.toISOString() });
        } catch { /* unreadable entry: skipped */ }
      }
    }
    return out.sort((a, b) => b.modified.localeCompare(a.modified));
  }
}
