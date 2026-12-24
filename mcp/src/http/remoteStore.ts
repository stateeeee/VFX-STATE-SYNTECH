/* VFX SYNTECH MCP — RemoteMediaStore: media for the HTTP transport.
 *
 * Layout (all dirs 0700, files 0600, created with O_EXCL|O_NOFOLLOW — nothing is ever followed or overwritten):
 *   <dataDir>/uploads/<ownerKey>/<id>        a file the user uploaded through a one-time link   → "upload:<id>"
 *   <dataDir>/uploads/<ownerKey>/<id>.json   its metadata (display name, kind, mime, bytes, created, expires)
 *   <dataDir>/renders/<ownerKey>/<id>.<ext>  a finished render                                 → "render:<id>"
 *   <dataDir>/renders/<ownerKey>/<id>.json
 * ownerKey = first 16 hex of sha256(owner): an owner never names a directory, and never reaches another owner's.
 * IDs are 18 random bytes, base64url (24 chars), checked against a strict regex BEFORE any path is built.
 * Everything expires after 24 h (hourly sweeper). Renders are downloaded through HMAC-signed, expiring URLs
 * (/files/<id>/<exp>/<sig>/<name>) — the signature is the capability; an index id → file is kept in memory.
 */
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { constants as FS } from 'node:fs';
import type { Config } from '../config.js';
import { log } from '../log.js';
import { OUTPUT_MIME, describeMedia, type MediaEntry, type MediaStore, type OutputExt, type ResolvedMedia, type SavedOutput } from '../media/store.js';
import type { MediaKind } from '../media/sniff.js';
import { PathDenied, fillOutputFile, isInside, slug } from '../security/paths.js';
import { UNSAFE_CHARS_G, hmac, randomId, safeEqual, sha256hex } from './util.js';

export const ID_RE = /^[A-Za-z0-9_-]{24}$/;
const REF_RE = /^(upload|render):([A-Za-z0-9_-]{24})$/;
export const MEDIA_TTL_MS = 24 * 3_600_000;
export const URL_TTL_S = 24 * 3600;
const MAX_UPLOADS_PER_OWNER = 100;
const MAX_RENDERS_PER_OWNER = 200;
/** preview pictures are counted apart: any number of them never pushes a finished render out */
const MAX_PREVIEWS_PER_OWNER = 100;
const EXT_RE = /^(png|jpg|pdf|mp4)$/;

export interface Meta {
  name: string;
  kind?: MediaKind;
  mime: string;
  bytes: number;
  created: number;
  expires: number;
  ext?: OutputExt;
  /** a preview picture (preview_variants), not a render the user asked for */
  preview?: boolean;
}

export function ownerKey(owner: string): string {
  return sha256hex('owner\0' + owner).slice(0, 16);
}

/** A display name from a client-supplied file name: no directories, no control/bidi characters, ≤ 120 chars. */
export function displayName(raw: string | undefined, fallback: string): string {
  const base = String(raw ?? '').split(/[\\/]/).pop() ?? '';
  const s = base.normalize('NFC').replace(UNSAFE_CHARS_G, '').replace(/["<>]/g, '').trim().slice(0, 120);
  return s && s !== '.' && s !== '..' ? s : fallback;
}

async function createExclusive(file: string): Promise<void> {
  const fh = await fsp.open(file, FS.O_CREAT | FS.O_EXCL | FS.O_WRONLY | (FS.O_NOFOLLOW ?? 0), 0o600);
  await fh.close();
}

async function writeExclusive(file: string, data: string): Promise<void> {
  const fh = await fsp.open(file, FS.O_CREAT | FS.O_EXCL | FS.O_WRONLY | (FS.O_NOFOLLOW ?? 0), 0o600);
  try { await fh.writeFile(data); } finally { await fh.close(); }
}

async function readMeta(file: string): Promise<Meta | null> {
  try {
    const fh = await fsp.open(file, FS.O_RDONLY | (FS.O_NOFOLLOW ?? 0));
    try {
      const st = await fh.stat();
      if (!st.isFile() || st.size > 4096) return null;
      const m = JSON.parse(await fh.readFile('utf8')) as Meta;
      if (!m || typeof m.name !== 'string' || typeof m.expires !== 'number' || typeof m.mime !== 'string') return null;
      return m;
    } finally { await fh.close(); }
  } catch { return null; }
}

export class RemoteMediaStore implements MediaStore {
  readonly remote = true;
  readonly inputHint = '"upload:<id>" (a file the user uploaded through create_upload_link) or "render:<id>" (one of your previous renders); see list_media';
  /** where the engine writes a render before it is saved */
  private readonly tmpDir: string;
  readonly uploadsDir: string;
  readonly rendersDir: string;
  /** render id → absolute file path (for signed downloads) */
  private index = new Map<string, string>();
  private timer: NodeJS.Timeout | null = null;

  /** global byte budget over uploads + renders */
  readonly maxDiskBytes: number;
  /** per-guest byte quota over renders (the owner is unlimited) */
  readonly guestRenderBytes: number;
  /** bytes promised to uploads that are still arriving (uploads.ts) */
  arriving = 0;
  /** is this owner (an ownerKey) still allowed in? The server asks its access codes: links die with the code. */
  active: (key: string) => Promise<boolean> = async () => true;

  constructor(private cfg: Config, private secret: Buffer, budget: { maxDiskBytes?: number; guestRenderBytes?: number } = {}) {
    this.maxDiskBytes = budget.maxDiskBytes ?? 20 * 1024 ** 3;
    this.guestRenderBytes = budget.guestRenderBytes ?? 2 * 1024 ** 3;
    this.tmpDir = path.join(cfg.dataDir, 'tmp');
    this.uploadsDir = path.join(cfg.dataDir, 'uploads');
    this.rendersDir = path.join(cfg.dataDir, 'renders');
  }

  async init(): Promise<void> {
    await fsp.mkdir(this.uploadsDir, { recursive: true, mode: 0o700 });
    await fsp.mkdir(this.rendersDir, { recursive: true, mode: 0o700 });
    await this.sweep(true);
    this.timer = setInterval(() => { this.sweep().catch((e) => log.warn('media sweep failed', { err: String(e) })); }, 3_600_000);
    this.timer.unref();
  }

  stop(): void { if (this.timer) clearInterval(this.timer); }

  ownerDir(kind: 'uploads' | 'renders', owner: string): string {
    return path.join(kind === 'uploads' ? this.uploadsDir : this.rendersDir, ownerKey(owner));
  }

  /* ---------------- signed URLs ---------------- */

  sign(id: string, exp: number): string {
    return hmac(this.secret, `${id}.${exp}`);
  }

  signedUrl(id: string, expiresMs: number, name = 'render'): { url: string; exp: number } {
    const exp = Math.floor(Math.min(expiresMs, Date.now() + URL_TTL_S * 1000) / 1000);
    /* exp + signature travel in the PATH (query strings land in proxy access logs); the trailing name is cosmetic */
    const tail = encodeURIComponent(name.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80) || 'render');
    return { url: `${this.cfg.http.publicUrl}/files/${id}/${exp}/${this.sign(id, exp)}/${tail}`, exp };
  }

  /** Verifies a download request; returns the file path + meta, or null (the caller answers 403/404). */
  async verifyDownload(id: string, expRaw: string | null, sig: string | null): Promise<{ status: 200; file: string; meta: Meta } | { status: 403 | 404 }> {
    if (!ID_RE.test(id)) return { status: 404 };
    if (!expRaw || !/^\d{1,12}$/.test(expRaw) || !sig || sig.length > 100) return { status: 403 };
    const exp = Number(expRaw);
    if (!safeEqual(sig, this.sign(id, exp))) return { status: 403 };
    if (exp * 1000 < Date.now()) return { status: 403 };
    const file = this.index.get(id) ?? await this.findRender(id);
    if (!file || !isInside(this.rendersDir, file)) return { status: 404 };
    const meta = await readMeta(file.replace(/\.[a-z0-9]+$/, '.json'));
    if (!meta || meta.expires < Date.now()) return { status: 404 };
    if (!await this.active(path.basename(path.dirname(file)))) return { status: 403 };
    return { status: 200, file, meta };
  }

  /** Index miss (render written by another process / before a restart's sweep): look it up on disk. */
  private async findRender(id: string): Promise<string | undefined> {
    if (!ID_RE.test(id)) return undefined;
    let owners: string[] = [];
    try { owners = await fsp.readdir(this.rendersDir); } catch { return undefined; }
    for (const o of owners) {
      if (!/^[0-9a-f]{16}$/.test(o)) continue;
      const meta = await readMeta(path.join(this.rendersDir, o, `${id}.json`));
      if (meta?.ext && EXT_RE.test(meta.ext)) {
        const file = path.join(this.rendersDir, o, `${id}.${meta.ext}`);
        this.index.set(id, file);
        return file;
      }
    }
    return undefined;
  }

  /* ---------------- MediaStore ---------------- */

  async resolveInput(ref: string, owner: string): Promise<ResolvedMedia> {
    const m = typeof ref === 'string' ? REF_RE.exec(ref.trim()) : null;
    if (!m) throw new PathDenied(`input must be "upload:<id>" or "render:<id>" (call create_upload_link to get the user's file, or list_media)`);
    const [, kind, id] = m as unknown as [string, 'upload' | 'render', string];
    const dir = this.ownerDir(kind === 'upload' ? 'uploads' : 'renders', owner);
    let file: string;
    let meta: Meta | null;
    if (kind === 'upload') {
      file = path.join(dir, id);
      meta = await readMeta(path.join(dir, `${id}.json`));
    } else {
      meta = await readMeta(path.join(dir, `${id}.json`));
      if (meta && (!meta.ext || !EXT_RE.test(meta.ext))) meta = null;
      file = path.join(dir, `${id}.${meta?.ext ?? 'x'}`);
    }
    if (!meta || meta.expires < Date.now()) throw new PathDenied(`no such ${kind} (it may have expired; uploads and renders are kept 24 hours)`);
    let st;
    try { st = await fsp.lstat(file); } catch { throw new PathDenied(`no such ${kind}`); }
    if (!st.isFile()) throw new PathDenied(`no such ${kind}`);
    if (st.size <= 0) throw new PathDenied('input file is empty');
    if (st.size > this.cfg.limits.maxInputBytes) throw new PathDenied(`input file is larger than the limit (${Math.round(this.cfg.limits.maxInputBytes / 1048576)} MB)`);
    return describeMedia(file, st.size, meta.name);
  }

  /** bytes `owner` can still save: their own quota and what the whole server has left */
  async room(owner: string): Promise<number> {
    const server = this.maxDiskBytes - await this.diskUsed();
    return Math.max(0, owner === 'owner' ? server : Math.min(server, this.guestRenderBytes - await this.dirBytes(this.ownerDir('renders', owner))));
  }

  async saveOutput(owner: string, base: string, ext: OutputExt, tmpFile: string, opts: { preview?: boolean } = {}): Promise<SavedOutput> {
    if (!EXT_RE.test(ext)) throw new Error('unsupported output extension');
    const dir = this.ownerDir('renders', owner);
    await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
    const preview = opts.preview === true;
    await this.enforceCount(dir, (preview ? MAX_PREVIEWS_PER_OWNER : MAX_RENDERS_PER_OWNER) - 1, preview);
    const size = (await fsp.lstat(tmpFile)).size;
    if (owner !== 'owner' && (await this.dirBytes(dir)) + size > this.guestRenderBytes) {
      throw new PathDenied(`Your render storage is full (${Math.round(this.guestRenderBytes / 1048576)} MB). Renders are deleted 24 hours after they are made.`);
    }
    /* the file itself is already on this disk (in tmp/, counted): it is moved, not copied */
    const here = isInside(this.tmpDir, tmpFile) ? 0 : size;
    if ((await this.diskUsed()) + here > this.maxDiskBytes) throw new PathDenied('The server storage is full. Try again later.');
    const id = randomId(18);
    const dest = path.join(dir, `${id}.${ext}`);
    let bytes = size;
    if (here || !await fsp.link(tmpFile, dest).then(() => true, () => false)) { /* a link refuses to replace a file, as O_EXCL */
      await createExclusive(dest);
      try { bytes = await fillOutputFile(tmpFile, dest); } catch (e) {
        await fsp.rm(dest, { force: true }).catch(() => {});
        throw e;
      }
    }
    const now = Date.now();
    const name = `${slug(base)}.${ext}`;
    const meta: Meta = { name, kind: ext === 'mp4' ? 'video' : ext === 'pdf' ? undefined : 'image', mime: OUTPUT_MIME[ext], bytes, created: now, expires: now + MEDIA_TTL_MS, ext, ...(preview ? { preview } : {}) };
    try { await writeExclusive(path.join(dir, `${id}.json`), JSON.stringify(meta)); } catch (e) {
      await fsp.rm(dest, { force: true }).catch(() => {});
      throw e;
    }
    this.index.set(id, dest);
    const { url } = this.signedUrl(id, meta.expires, name);
    return { id, url, expiresAt: new Date(Math.min(meta.expires, Date.now() + URL_TTL_S * 1000)).toISOString(), uri: url /* the signed https link itself: clients open it directly (an MP4 inlined as a base64 resource would be far too big) */, mime: meta.mime, bytes, name };
  }

  async listMedia(owner: string): Promise<MediaEntry[]> {
    const out: MediaEntry[] = [];
    for (const kind of ['uploads', 'renders'] as const) {
      const dir = this.ownerDir(kind, owner);
      let names: string[] = [];
      try { names = await fsp.readdir(dir); } catch { continue; }
      for (const n of names) {
        const m = /^([A-Za-z0-9_-]{24})\.json$/.exec(n);
        if (!m) continue;
        const meta = await readMeta(path.join(dir, n));
        if (!meta || meta.expires < Date.now() || meta.kind === undefined) continue;
        out.push({ ref: `${kind === 'uploads' ? 'upload' : 'render'}:${m[1]}`, name: meta.name, kind: meta.kind, bytes: meta.bytes, modified: new Date(meta.created).toISOString() });
      }
    }
    return out.sort((a, b) => b.modified.localeCompare(a.modified)).slice(0, 300);
  }

  /** A render's signed URL again (e.g. for get_job after the first URL was lost). Owner-checked. */
  async renderUrl(owner: string, id: string): Promise<string | null> {
    if (!ID_RE.test(id)) return null;
    const meta = await readMeta(path.join(this.ownerDir('renders', owner), `${id}.json`));
    if (!meta || meta.expires < Date.now()) return null;
    return this.signedUrl(id, meta.expires, meta.name).url;
  }

  /* ---------------- uploads ---------------- */

  /** Total bytes of the regular files directly in `dir`, without uploads that are still arriving (see `arriving`). */
  async dirBytes(dir: string): Promise<number> {
    let names: string[] = [];
    try { names = await fsp.readdir(dir); } catch { return 0; }
    let total = 0;
    for (const n of names) {
      if (n.endsWith('.part')) continue;
      try { const st = await fsp.lstat(path.join(dir, n)); if (st.isFile()) total += st.size; } catch { /* gone */ }
    }
    return total;
  }

  /** Bytes of uploads/ + renders/ (all owners) + tmp/ (renders being finished). */
  async storedBytes(): Promise<number> {
    let total = await this.dirBytes(this.tmpDir);
    for (const root of [this.uploadsDir, this.rendersDir]) {
      let owners: string[] = [];
      try { owners = await fsp.readdir(root); } catch { continue; }
      for (const o of owners) if (/^[0-9a-f]{16}$/.test(o)) total += await this.dirBytes(path.join(root, o));
    }
    return total;
  }

  /** The global budget's current usage: what is stored + the uploads still arriving, at the size they declared. */
  async diskUsed(): Promise<number> {
    const stored = await this.storedBytes();
    return stored + this.arriving;
  }

  /** Bytes + count an owner currently keeps in uploads (quota check). */
  async uploadUsage(owner: string): Promise<{ count: number; bytes: number }> {
    const dir = this.ownerDir('uploads', owner);
    let names: string[] = [];
    try { names = await fsp.readdir(dir); } catch { return { count: 0, bytes: 0 }; }
    let count = 0;
    let bytes = 0;
    for (const n of names) {
      if (!/^[A-Za-z0-9_-]{24}\.json$/.test(n)) continue;
      const meta = await readMeta(path.join(dir, n));
      if (!meta || meta.expires < Date.now()) continue;
      count++;
      bytes += meta.bytes;
    }
    return { count, bytes };
  }

  /** Per-owner quota: count and total bytes of live uploads. */
  quota(): { count: number; bytes: number } {
    return { count: MAX_UPLOADS_PER_OWNER, bytes: 8 * this.cfg.limits.maxInputBytes };
  }

  /** Reserves the temp file an upload streams into (exclusive, 0600). */
  async reserveUpload(owner: string, id: string): Promise<string> {
    if (!ID_RE.test(id)) throw new Error('bad id');
    const dir = this.ownerDir('uploads', owner);
    await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
    const part = path.join(dir, `.${id}.${crypto.randomBytes(6).toString('hex')}.part`);
    await createExclusive(part);
    return part;
  }

  /** Sniffs a fully received upload; media → kept as upload:<id>; anything else → deleted, PathDenied thrown. */
  async commitUpload(owner: string, id: string, part: string, bytes: number, rawName: string | undefined): Promise<{ ref: string; name: string; kind: MediaKind; bytes: number }> {
    const dir = this.ownerDir('uploads', owner);
    if (!ID_RE.test(id) || !isInside(dir, part)) throw new Error('bad upload');
    let media: ResolvedMedia;
    try {
      if (bytes <= 0) throw new PathDenied('the file is empty');
      media = await describeMedia(part, bytes, displayName(rawName, 'upload'));
    } catch (e) {
      await fsp.rm(part, { force: true }).catch(() => {});
      throw e;
    }
    const final = path.join(dir, id);
    const now = Date.now();
    const meta: Meta = { name: displayName(rawName, `upload.${media.mime.split('/')[1] ?? 'bin'}`), kind: media.kind, mime: media.mime, bytes, created: now, expires: now + MEDIA_TTL_MS };
    try {
      /* link() refuses to replace an existing name (unlike rename): the id can never overwrite anything */
      await fsp.link(part, final);
      await fsp.rm(part, { force: true });
      await writeExclusive(path.join(dir, `${id}.json`), JSON.stringify(meta));
    } catch (e) {
      await fsp.rm(part, { force: true }).catch(() => {});
      throw e;
    }
    return { ref: `upload:${id}`, name: meta.name, kind: media.kind, bytes };
  }

  /* ---------------- housekeeping ---------------- */

  /** Keeps at most `keep` renders, or `keep` previews, in a dir (oldest removed first). */
  private async enforceCount(dir: string, keep: number, preview: boolean): Promise<void> {
    let names: string[] = [];
    try { names = await fsp.readdir(dir); } catch { return; }
    const metas: { id: string; created: number; ext?: string }[] = [];
    for (const n of names) {
      const m = /^([A-Za-z0-9_-]{24})\.json$/.exec(n);
      if (!m) continue;
      const meta = await readMeta(path.join(dir, n));
      /* before the mark existed: preview_variants' own name */
      if ((meta?.preview ?? /_variant-[^/]*\.jpg$/.test(meta?.name ?? '')) !== preview) continue;
      metas.push({ id: m[1]!, created: meta?.created ?? 0, ext: meta?.ext });
    }
    if (metas.length <= keep) return;
    metas.sort((a, b) => a.created - b.created);
    for (const x of metas.slice(0, metas.length - keep)) await this.removeEntry(dir, x.id, x.ext);
  }

  private async removeEntry(dir: string, id: string, ext?: string): Promise<void> {
    if (!ID_RE.test(id)) return;
    await fsp.rm(path.join(dir, `${id}.json`), { force: true }).catch(() => {});
    if (ext && EXT_RE.test(ext)) await fsp.rm(path.join(dir, `${id}.${ext}`), { force: true }).catch(() => {});
    else await fsp.rm(path.join(dir, id), { force: true }).catch(() => {});
    this.index.delete(id);
  }

  /** Deletes expired entries, stale partial uploads and orphans; rebuilds the render index. `start`: nothing is arriving
   *  yet, so every partial upload was left by the process before. */
  async sweep(start = false): Promise<void> {
    const t = Date.now();
    for (const [root, kind] of [[this.uploadsDir, 'uploads'], [this.rendersDir, 'renders']] as const) {
      let owners: string[] = [];
      try { owners = await fsp.readdir(root); } catch { continue; }
      for (const o of owners) {
        if (!/^[0-9a-f]{16}$/.test(o)) continue;
        const dir = path.join(root, o);
        let names: string[] = [];
        try {
          const st = await fsp.lstat(dir);
          if (!st.isDirectory()) continue;
          names = await fsp.readdir(dir);
        } catch { continue; }
        const live = new Set<string>();
        for (const n of names) {
          const m = /^([A-Za-z0-9_-]{24})\.json$/.exec(n);
          if (!m) continue;
          const meta = await readMeta(path.join(dir, n));
          if (!meta || meta.expires < t) { await this.removeEntry(dir, m[1]!, meta?.ext); continue; }
          live.add(m[1]!);
          if (kind === 'renders' && meta.ext && EXT_RE.test(meta.ext)) this.index.set(m[1]!, path.join(dir, `${m[1]}.${meta.ext}`));
        }
        for (const n of names) {
          const full = path.join(dir, n);
          if (n.endsWith('.json')) continue;
          const id = n.startsWith('.') ? null : n.replace(/\.(png|jpg|pdf|mp4)$/, '');
          if (id && live.has(id)) continue;
          /* partial uploads and orphans: only once they are clearly stale (an upload may be streaming right now) */
          try {
            const st = await fsp.lstat(full);
            if (t - st.mtimeMs > 2 * 3_600_000 || (start && n.endsWith('.part'))) await fsp.rm(full, { force: true });
          } catch { /* gone */ }
        }
      }
    }
    for (const [id, file] of this.index) {
      try { await fsp.lstat(file); } catch { this.index.delete(id); }
    }
  }
}
