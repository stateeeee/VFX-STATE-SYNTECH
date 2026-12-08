/* VFX SYNTECH MCP — persistent OAuth state + the server secret.
 *
 * <dataDir>/oauth.json (0600, written atomically: temp file with O_EXCL + rename, writes serialized):
 *   clients   registered public clients (DCR), capped at MAX_CLIENTS, least-recently-used evicted
 *   invites   personal access codes (invites) — ONLY their SHA-256 is stored; the code itself is printed once by the admin CLI
 *   families  refresh-token families — ONLY SHA-256 of the current token and of the rotated-out ones (reuse detection)
 * Access tokens and authorization codes live in memory only (short-lived; a restart simply makes clients refresh).
 *
 * The admin CLI (`vfx-syntech-mcp invite …`) edits the same file from another process. Every mutation therefore
 * re-reads the file when its mtime/size changed since we last saw it, and `refresh()` (throttled to one stat per
 * second) picks up a revoked invite in a running server without a restart.
 *
 * Server secret (HMAC key for CSRF tokens and signed download URLs): env VFX_SYNTECH_SECRET (≥ 32 chars), else
 * <dataDir>/secret, generated once (32 random bytes, 0600, O_EXCL).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { constants as FS } from 'node:fs';

export const MAX_CLIENTS = 1000;
export const MAX_INVITES = 1000;
export const MAX_FAMILIES = 20_000;
const MAX_PREV = 50;

export interface ClientRec {
  client_id: string;
  client_name?: string;
  redirect_uris: string[];
  created: number;
  lastUsed: number;
}

export interface InviteRec {
  id: string;
  /** sha256 hex of the invite code */
  hash: string;
  label?: string;
  created: number;
  expires: number;
  /** how many authorizations the code allows (multi-use until expiry, capped) */
  maxUses: number;
  uses: number;
  revoked?: boolean;
  /** optional per-code limits. Absent = unlimited (the default access code of a paying customer). */
  videos?: number;
  videosUsed: number;
  maxSeconds?: number;
  /** burn a centred "VFX SYNTECH" mark into videos (opt-in, default off) */
  watermark: boolean;
}

function nat(v: unknown, def: number, min: number, max: number): number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : def;
}

/** Optional limits stay absent unless valid; bad values are dropped. Watermark is opt-in. */
function sanitizeInvite(v: InviteRec): InviteRec {
  const { videos: _v, maxSeconds: _m, ...rest } = v;
  const out: InviteRec = { ...rest, videosUsed: nat(v.videosUsed, 0, 0, 1_000_000), watermark: v.watermark === true };
  if (typeof v.videos === 'number' && nat(v.videos, -1, 0, 1000) >= 0) out.videos = v.videos;
  if (typeof v.maxSeconds === 'number' && nat(v.maxSeconds, -1, 1, 3600) >= 1) out.maxSeconds = v.maxSeconds;
  return out;
}

export interface FamilyRec {
  id: string;
  sub: string;
  clientId: string;
  scope: string;
  resource: string;
  created: number;
  /** sha256 hex of the live refresh token */
  current: string;
  /** expiry (ms) of the live refresh token */
  expires: number;
  /** sha256 hex of rotated-out refresh tokens: presenting one again revokes the family */
  prev: string[];
  /** owner families: tag of the passphrase they were granted under (a new passphrase revokes them) */
  tag?: string;
}

interface FileShape {
  version: 1;
  clients: Record<string, ClientRec>;
  invites: Record<string, InviteRec>;
  families: Record<string, FamilyRec>;
}

function empty(): FileShape {
  return { version: 1, clients: Object.create(null), invites: Object.create(null), families: Object.create(null) };
}

function sanitize(raw: unknown): FileShape {
  const out = empty();
  if (!raw || typeof raw !== 'object' || (raw as FileShape).version !== 1) return out;
  const r = raw as FileShape;
  for (const [k, v] of Object.entries(r.clients ?? {})) {
    if (v && typeof v.client_id === 'string' && v.client_id === k && Array.isArray(v.redirect_uris)) out.clients[k] = v;
  }
  for (const [k, v] of Object.entries(r.invites ?? {})) {
    if (v && typeof v.hash === 'string' && v.id === k && typeof v.expires === 'number') out.invites[k] = sanitizeInvite(v);
  }
  for (const [k, v] of Object.entries(r.families ?? {})) {
    if (v && typeof v.current === 'string' && v.id === k && typeof v.sub === 'string') out.families[k] = { ...v, prev: Array.isArray(v.prev) ? v.prev : [] };
  }
  return out;
}

export class OAuthStore {
  readonly file: string;
  private data: FileShape = empty();
  private seen = '';
  private lock: Promise<unknown> = Promise.resolve();
  private lastCheck = 0;
  /** refresh-token hash → family id + whether it is the live token */
  private index = new Map<string, { fam: string; live: boolean }>();

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'oauth.json');
  }

  private stamp(): string {
    try {
      const st = fs.statSync(this.file);
      return `${st.mtimeMs}:${st.size}:${st.ino}`;
    } catch { return 'missing'; }
  }

  private reindex(): void {
    this.index.clear();
    for (const f of Object.values(this.data.families)) {
      this.index.set(f.current, { fam: f.id, live: true });
      for (const p of f.prev) this.index.set(p, { fam: f.id, live: false });
    }
  }

  async load(): Promise<void> {
    const s = this.stamp();
    let txt = '';
    try { txt = await fsp.readFile(this.file, 'utf8'); } catch { /* first run */ }
    let parsed: unknown = null;
    try { parsed = txt ? JSON.parse(txt) : null; } catch {
      /* a corrupt store must not silently drop invites/families: keep a copy for the operator, start clean */
      await fsp.copyFile(this.file, `${this.file}.corrupt-${Date.now()}`).catch(() => {});
    }
    this.data = sanitize(parsed);
    this.seen = s;
    this.reindex();
  }

  /** Re-reads the file if another process (the admin CLI) changed it. Throttled to one stat per second. */
  async refresh(force = false): Promise<void> {
    const t = Date.now();
    if (!force && t - this.lastCheck < 1000) return;
    this.lastCheck = t;
    if (this.stamp() !== this.seen) await this.load();
  }

  private async write(): Promise<void> {
    const dir = path.dirname(this.file);
    await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
    const tmp = `${this.file}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    const fh = await fsp.open(tmp, FS.O_CREAT | FS.O_EXCL | FS.O_WRONLY | (FS.O_NOFOLLOW ?? 0), 0o600);
    try {
      await fh.writeFile(JSON.stringify(this.data));
      await fh.sync();
    } finally { await fh.close(); }
    await fsp.rename(tmp, this.file);
    this.seen = this.stamp();
  }

  /** Serialized read-modify-write. `fn` mutates the in-memory data; the file is re-read first if it changed. */
  mutate<T>(fn: (d: FileShape) => T): Promise<T> {
    const run = async () => {
      if (this.stamp() !== this.seen) await this.load();
      const out = fn(this.data);
      this.prune();
      await this.write();
      this.reindex();
      return out;
    };
    const p = this.lock.then(run, run);
    this.lock = p.catch(() => {});
    return p;
  }

  private prune(): void {
    const t = Date.now();
    const d = this.data;
    for (const [k, f] of Object.entries(d.families)) if (f.expires < t) delete d.families[k];
    for (const [k, i] of Object.entries(d.invites)) if (i.expires + 30 * 86_400_000 < t) delete d.invites[k];
    const clients = Object.values(d.clients);
    if (clients.length > MAX_CLIENTS) {
      clients.sort((a, b) => a.lastUsed - b.lastUsed);
      for (const c of clients.slice(0, clients.length - MAX_CLIENTS)) delete d.clients[c.client_id];
    }
    const fams = Object.values(d.families);
    if (fams.length > MAX_FAMILIES) {
      fams.sort((a, b) => a.created - b.created);
      for (const f of fams.slice(0, fams.length - MAX_FAMILIES)) delete d.families[f.id];
    }
    for (const f of Object.values(d.families)) if (f.prev.length > MAX_PREV) f.prev = f.prev.slice(-MAX_PREV);
  }

  /* ---- reads (in-memory; call refresh() first where freshness matters) ---- */

  client(id: string): ClientRec | undefined {
    return Object.prototype.hasOwnProperty.call(this.data.clients, id) ? this.data.clients[id] : undefined;
  }

  invites(): InviteRec[] { return Object.values(this.data.invites); }

  invite(id: string): InviteRec | undefined {
    return Object.prototype.hasOwnProperty.call(this.data.invites, id) ? this.data.invites[id] : undefined;
  }

  family(id: string): FamilyRec | undefined {
    return Object.prototype.hasOwnProperty.call(this.data.families, id) ? this.data.families[id] : undefined;
  }

  byRefreshHash(hash: string): { fam: string; live: boolean } | undefined {
    return this.index.get(hash);
  }

  families(): FamilyRec[] { return Object.values(this.data.families); }
}

/** The HMAC key: VFX_SYNTECH_SECRET, else a random key generated once into <dataDir>/secret. */
export async function loadSecret(dataDir: string, env: NodeJS.ProcessEnv): Promise<Buffer> {
  const fromEnv = env.VFX_SYNTECH_SECRET;
  if (fromEnv !== undefined && fromEnv !== '') {
    if (fromEnv.length < 32) throw new Error('VFX_SYNTECH_SECRET must be at least 32 characters');
    delete env.VFX_SYNTECH_SECRET;
    return crypto.createHash('sha256').update('vfx-syntech-secret\0' + fromEnv).digest();
  }
  await fsp.mkdir(dataDir, { recursive: true, mode: 0o700 });
  const file = path.join(dataDir, 'secret');
  try {
    const fh = await fsp.open(file, FS.O_CREAT | FS.O_EXCL | FS.O_WRONLY | (FS.O_NOFOLLOW ?? 0), 0o600);
    try { await fh.writeFile(crypto.randomBytes(32).toString('hex')); } finally { await fh.close(); }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
  }
  const fh = await fsp.open(file, FS.O_RDONLY | (FS.O_NOFOLLOW ?? 0));
  let txt: string;
  try {
    const st = await fh.stat();
    if (!st.isFile()) throw new Error(`${file} is not a regular file`);
    if (process.platform !== 'win32' && (st.mode & 0o077) !== 0) await fh.chmod(0o600);
    txt = (await fh.readFile('utf8')).trim();
  } finally { await fh.close(); }
  if (!/^[0-9a-f]{64}$/.test(txt)) throw new Error(`${file} is corrupt (expected 64 hex characters); delete it to generate a new one`);
  return crypto.createHash('sha256').update('vfx-syntech-secret\0' + txt).digest();
}
