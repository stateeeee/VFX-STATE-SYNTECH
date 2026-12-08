/* VFX SYNTECH MCP — filesystem guard.
 *
 * The ONLY way a client-supplied path becomes a file the server opens. Rules (all must hold):
 *   - a string, ≤ 4096 chars, no NUL / control characters
 *   - absolute after expanding a leading ~ (relative paths are ambiguous for a server started by a client)
 *   - after resolving EVERY symlink (realpath), inside one of the allowed roots (also realpath'd)
 *   - no path segment under the root starts with "." (no ~/.ssh, .git, .env, hidden caches)
 *   - no segment under the root that is a photo library (*.photoslibrary, *.aplibrary, *.photolibrary) or a
 *     Screenshots / Screen Shots folder (~/Pictures is a default root)
 *   - a regular file, not larger than the limit
 * Outputs are never named by the client: slug() keeps fixed characters only, and files are created with O_EXCL
 * so a planted symlink or an existing file is never followed or overwritten.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { constants as FS } from 'node:fs';
import { expandHome } from '../config.js';

export class PathDenied extends Error {
  constructor(msg: string) { super(msg); this.name = 'PathDenied'; }
}

const CONTROL = /[\u0000-\u001f\u007f]/;

async function realRoots(roots: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const r of roots) {
    try { out.push(await fsp.realpath(r)); } catch { /* a root that does not exist allows nothing */ }
  }
  return out;
}

/** true when `child` is `root` itself or below it (both already real, absolute paths) */
export function isInside(root: string, child: string): boolean {
  const rel = path.relative(root, child);
  return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}

function hasHiddenSegment(root: string, child: string): boolean {
  const rel = path.relative(root, child);
  return rel !== '' && rel.split(/[\\/]+/).some((seg) => seg.startsWith('.'));
}

/** Photo libraries (originals of every photo the user ever took) and screenshot folders, below an allowed root.
 *  ~/Pictures is a default root, so these are carved out by name. */
const SENSITIVE_SEGMENT = /(\.(photoslibrary|aplibrary|photolibrary)|^screen ?shots)$/i;
export function hasSensitiveSegment(root: string, child: string): boolean {
  const rel = path.relative(root, child);
  return rel !== '' && rel.split(/[\\/]+/).some((seg) => SENSITIVE_SEGMENT.test(seg));
}

function checkRaw(raw: unknown, what: string): string {
  if (typeof raw !== 'string' || !raw.trim()) throw new PathDenied(`${what} must be a path`);
  if (raw.length > 4096 || CONTROL.test(raw)) throw new PathDenied(`${what} path is not valid`);
  const expanded = expandHome(raw.trim());
  if (!path.isAbsolute(expanded)) throw new PathDenied(`${what} must be an absolute path (or start with ~/)`);
  return path.resolve(expanded);
}

/** Lexical gate before any disk access: a normalized path outside every root (as configured or realpath'd)
 *  is refused the same way whether it exists or not, so the answers never reveal which files exist elsewhere. */
async function lexicallyInside(abs: string, roots: string[]): Promise<boolean> {
  const all = [...roots.map((r) => path.resolve(expandHome(r))), ...(await realRoots(roots))];
  return all.some((r) => isInside(r, abs));
}

/** Resolves a client path to a real file inside the allowed roots, or throws PathDenied (with a safe message). */
export async function resolveInputPath(raw: unknown, roots: string[], maxBytes: number): Promise<{ path: string; bytes: number }> {
  const abs = checkRaw(raw, 'input');
  if (!(await lexicallyInside(abs, roots))) throw new PathDenied('this file is outside the folders the server is allowed to read (VFX_SYNTECH_ROOTS)');
  let real: string;
  try { real = await fsp.realpath(abs); } catch { throw new PathDenied('file not found'); }
  const rr = await realRoots(roots);
  const root = rr.find((r) => isInside(r, real));
  if (!root) throw new PathDenied('this file is outside the folders the server is allowed to read (VFX_SYNTECH_ROOTS)');
  if (hasHiddenSegment(root, real)) throw new PathDenied('hidden files and folders are not allowed');
  if (hasSensitiveSegment(root, real)) throw new PathDenied('photo libraries and screenshot folders are not allowed');
  let st: fs.Stats;
  try { st = await fsp.stat(real); } catch { throw new PathDenied('file not found'); }
  if (!st.isFile()) throw new PathDenied('input is not a regular file');
  if (st.size <= 0) throw new PathDenied('input file is empty');
  if (st.size > maxBytes) throw new PathDenied(`input file is larger than the limit (${Math.round(maxBytes / 1048576)} MB)`);
  return { path: real, bytes: st.size };
}

/** A folder inside the roots (list_media): realpath'd, hidden segments refused. */
export async function resolveFolder(raw: unknown, roots: string[]): Promise<string> {
  const abs = checkRaw(raw, 'folder');
  if (!(await lexicallyInside(abs, roots))) throw new PathDenied('this folder is outside the folders the server is allowed to read');
  let real: string;
  try { real = await fsp.realpath(abs); } catch { throw new PathDenied('folder not found'); }
  const rr = await realRoots(roots);
  const root = rr.find((r) => isInside(r, real));
  if (!root) throw new PathDenied('this folder is outside the folders the server is allowed to read');
  if (hasHiddenSegment(root, real)) throw new PathDenied('hidden folders are not allowed');
  if (hasSensitiveSegment(root, real)) throw new PathDenied('photo libraries and screenshot folders are not allowed');
  const st = await fsp.stat(real);
  if (!st.isDirectory()) throw new PathDenied('not a folder');
  return real;
}

/** The roots that exist, realpath'd (for list_media with no folder). */
export async function existingRoots(roots: string[]): Promise<string[]> {
  return [...new Set(await realRoots(roots))];
}

/** A file name made only of [A-Za-z0-9_-] from free text, ≤ 80 chars (never empty). */
export function slug(text: string, fallback = 'render'): string {
  const s = text.normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 80);
  return s || fallback;
}

const EXT = /^(png|jpg|pdf|mp4)$/;

/** Creates a NEW empty file in `dir` with a unique, safe name. O_EXCL (+ O_NOFOLLOW): never follows or replaces anything. */
export async function createOutputFile(dir: string, base: string, ext: string): Promise<string> {
  if (!EXT.test(ext)) throw new Error('unsupported output extension');
  await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
  const realDir = await fsp.realpath(dir);
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '_');
  const name0 = `${slug(base)}_${stamp}`;
  for (let i = 0; i < 1000; i++) {
    const name = `${name0}${i ? '_' + i : ''}.${ext}`;
    const full = path.join(realDir, name);
    try {
      const fh = await fsp.open(full, FS.O_CREAT | FS.O_EXCL | FS.O_WRONLY | (FS.O_NOFOLLOW ?? 0), 0o600);
      await fh.close();
      return full;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') continue;
      throw e;
    }
  }
  throw new Error('could not allocate an output file name');
}

/** Copies `src` over the reserved (empty, O_EXCL-created) `dest`; refuses if dest became anything but that file. */
export async function fillOutputFile(src: string, dest: string): Promise<number> {
  /* O_NOFOLLOW on the open itself: no window between a check and the write for a swapped-in symlink */
  const out = await fsp.open(dest, FS.O_WRONLY | (FS.O_NOFOLLOW ?? 0));
  try {
    const st = await out.stat();
    if (!st.isFile() || st.size !== 0) throw new Error('output file was tampered with');
    const inp = await fsp.open(src, FS.O_RDONLY);
    try {
      const buf = Buffer.allocUnsafe(1 << 20);
      let total = 0;
      for (;;) {
        const { bytesRead } = await inp.read(buf, 0, buf.length, null);
        if (!bytesRead) break;
        await out.write(buf, 0, bytesRead);
        total += bytesRead;
      }
      return total;
    } finally { await inp.close(); }
  } finally { await out.close(); }
}
