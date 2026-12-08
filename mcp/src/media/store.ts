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

export interface ResolvedMedia {
  /** real path the engine serves to its sandboxed browser */
  path: string;
  kind: MediaKind;
  mime: string;
  bytes: number;
  /** display name (no directories), for output naming and messages */
  name: string;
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

/** sniff + limit check shared by both stores */
export async function describeMedia(file: string, bytes: number, name: string): Promise<ResolvedMedia> {
  const s = await sniffFile(file);
  if (!s) throw new PathDenied('not a supported image, video or audio file (checked from its content, not its name)');
  return { path: file, kind: s.kind, mime: s.mime, bytes, name };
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
          if (!s) continue;
          out.push({ ref: full, name: n, kind: s.kind, bytes: st.size, modified: st.mtime.toISOString() });
        } catch { /* unreadable entry: skipped */ }
      }
    }
    return out.sort((a, b) => b.modified.localeCompare(a.modified));
  }
}
