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
import { sniffFile, type MediaKind } from './sniff.js';
import { probeFile } from './probe.js';

/** limits applied before any file reaches the headless browser (decompression / duration bombs) */
export const MAX_IMAGE_SIDE = 8192;
export const MAX_IMAGE_PIXELS = 50_000_000;
export const MAX_AUDIO_SECONDS = 15 * 60;
export const MAX_AUDIO_UNKNOWN_BYTES = 50 * 1024 * 1024;

export interface ResolvedMedia {
  /** real path the engine serves to its sandboxed browser */
  path: string;
  kind: MediaKind;
  mime: string;
  bytes: number;
  /** display name (no directories), for output naming and messages */
  name: string;
  /** seconds, read from the container header in Node (undefined = unknown) */
  duration?: number;
  /** video codec fourcc (MP4/MOV), e.g. "avc1" */
  codec?: string;
  /** pixel size (images always; videos when the container says) */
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
  saveOutput(owner: string, base: string, ext: OutputExt, tmpFile: string): Promise<SavedOutput>;
  listMedia(owner: string, folder?: string): Promise<MediaEntry[]>;
}

export const OUTPUT_MIME: Record<OutputExt, string> = { png: 'image/png', jpg: 'image/jpeg', pdf: 'application/pdf', mp4: 'video/mp4' };

/** sniff + header probe + limit check shared by both stores. Refusals are PathDenied (safe to show). */
export async function describeMedia(file: string, bytes: number, name: string): Promise<ResolvedMedia> {
  const s = await sniffFile(file);
  if (!s) throw new PathDenied('not a supported image, video or audio file (checked from its content, not its name)');
  if (s.mime === 'image/heic') {
    throw new PathDenied('HEIC photos are not supported: export as JPEG/PNG (iPhone: Settings → Camera → Formats → Most Compatible)');
  }
  const p = await probeFile(file, s, bytes);
  if (s.kind === 'image') {
    const { width, height } = p;
    if (!width || !height) throw new PathDenied('could not read the image size');
    if (width > MAX_IMAGE_SIDE || height > MAX_IMAGE_SIDE || width * height > MAX_IMAGE_PIXELS) {
      throw new PathDenied(`This image is ${width}×${height}; the limit is ${MAX_IMAGE_SIDE} px per side / ${MAX_IMAGE_PIXELS / 1_000_000} megapixels`);
    }
  } else if (s.kind === 'audio') {
    if ((p.duration !== undefined && p.duration > MAX_AUDIO_SECONDS) || (p.duration === undefined && bytes > MAX_AUDIO_UNKNOWN_BYTES)) {
      throw new PathDenied('audio longer than 15 minutes is not supported here');
    }
  } else if (p.codec && /^(hvc1|hev1|dvh1|dvhe)$/.test(p.codec)) {
    throw new PathDenied("This video is HEVC (iPhone 'High Efficiency'), which the render engine cannot decode: export it as H.264, or set iPhone Settings → Camera → Formats → Most Compatible.");
  }
  const out: ResolvedMedia = { path: file, kind: s.kind, mime: s.mime, bytes, name };
  if (p.duration !== undefined) out.duration = p.duration;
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
