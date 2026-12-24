/* VFX SYNTECH MCP — persistent OAuth state + the server secret.
 *
 * <dataDir>/oauth.json (0600, written atomically: temp file with O_EXCL + rename, writes serialized):
 *   clients   registered public clients (DCR), at most MAX_CLIENTS. One that never completed a sign-in is forgotten after
 *             24 h and is the first to go; one with a live session never is (a new registration is refused instead)
 *   invites   personal access codes (invites) — ONLY their SHA-256 is stored; the code itself is printed once by the admin CLI
 *   families  sessions (refresh-token families) — ONLY SHA-256 of the current token and of the one before it
 * Access tokens and authorization codes live in memory only (short-lived; a restart simply makes clients refresh).
 *
 * The admin CLI (`vfx-syntech-mcp invite …`) edits the same file from another process. Every mutation therefore holds
 * oauth.json.lock and re-reads the file when it changed since we last saw it, and `refresh()` (throttled to one stat per
 * second) picks up a revoked invite in a running server without a restart.
 *
 * The codes exist only as hashes, so this file cannot be made again: when it cannot be read or is damaged the server does
 * not start, and a server that is already running keeps what it has in memory. Only "no such file" is a first start.
 *
 * Server secret (HMAC key for CSRF tokens and signed download URLs): env VFX_SYNTECH_SECRET (≥ 32 chars), else
 * <dataDir>/secret, generated once (32 random bytes, 0600, O_EXCL).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { constants as FS } from 'node:fs';
import { log } from '../log.js';

export const MAX_CLIENTS = 1000;
export const MAX_INVITES = 1000;
export const MAX_FAMILIES = 20_000;
const MAX_PREV = 50;
/** an app that registered and never completed a sign-in is forgotten after this */
export const NEW_APP_TTL_MS = 24 * 3_600_000;
/** a lock this old was left by a process that died */
const LOCK_STALE_MS = 10_000;

export interface ClientRec {
  client_id: string;
  client_name?: string;
  redirect_uris: string[];
  created: number;
  lastUsed: number;
  /** somebody completed a sign-in with it */
  signedIn?: boolean;
}

export interface InviteRec {
  id: string;
  /** sha256 hex of the invite code */
  hash: string;
  label?: string;
  created: number;
  expires: number;
  /** how many sessions (connected apps) the code can have open at the same time: one more closes the longest unused */
  maxUses: number;
  /** sign-ins made so far (a statistic, not a limit) */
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
  const out: InviteRec = { ...rest, maxUses: nat(v.maxUses, 20, 1, 1000), uses: nat(v.uses, 0, 0, 1e9), videosUsed: nat(v.videosUsed, 0, 0, 1_000_000), watermark: v.watermark === true };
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
  /** the token replaced by the current one and when: accepted for one more minute (a lost reply, two processes of one app) */
  last?: { hash: string; at: number };
  /** sha256 hex of rotated-out tokens that do not carry this server's signature (made before 0.2.0, or before a change of
   *  secret): presenting one again revokes the family. Signed ones are recognised without a list (oauth.ts). */
  prev: string[];
  /** owner families: tag of the passphrase they were granted under (a new passphrase revokes them) */
  tag?: string;
}

export interface StoreData {
  version: 1;
  clients: Record<string, ClientRec>;
  invites: Record<string, InviteRec>;
  families: Record<string, FamilyRec>;
}

function empty(): StoreData {
  return { version: 1, clients: Object.create(null), invites: Object.create(null), families: Object.create(null) };
}

/** The file's content, entry by entry; null when it is not ours to understand (damaged, or made by another version). */
function parse(text: string): StoreData | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!raw || typeof raw !== 'object' || (raw as StoreData).version !== 1) return null;
  const out = empty();
  const r = raw as StoreData;
  for (const [k, v] of Object.entries(r.clients ?? {})) {
    if (v && typeof v.client_id === 'string' && v.client_id === k && Array.isArray(v.redirect_uris)) {
      out.clients[k] = { ...v, created: nat(v.created, 0, 0, 1e15), lastUsed: nat(v.lastUsed, 0, 0, 1e15) };
      if (v.signedIn !== true && v.lastUsed > v.created) out.clients[k]!.signedIn = true; /* written before the field existed */
    }
  }
  for (const [k, v] of Object.entries(r.invites ?? {})) {
    if (v && typeof v.hash === 'string' && v.id === k && typeof v.expires === 'number') out.invites[k] = sanitizeInvite(v);
  }
  for (const [k, v] of Object.entries(r.families ?? {})) {
    if (!v || typeof v.current !== 'string' || v.id !== k || typeof v.sub !== 'string') continue;
    const { last, ...rest } = v;
    out.families[k] = { ...rest, prev: Array.isArray(v.prev) ? v.prev : [], ...(last && typeof last.hash === 'string' && typeof last.at === 'number' ? { last } : {}) };
  }
  return out;
}

export class OAuthStore {
  readonly file: string;
  private data: StoreData = empty();
  private seen = '';
  private lock: Promise<unknown> = Promise.resolve();
  private lastCheck = 0;
  private loaded = false;
  /** the file is there but cannot be read: changes stay in memory, nothing is written over it */
  private hold = false;
  private trouble = '';
  /** refresh-token hash → session, for tokens that do not carry this server's signature */
  private index = new Map<string, string>();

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
    for (const f of Object.values(this.data.families)) for (const h of [f.current, ...(f.last ? [f.last.hash] : []), ...f.prev]) this.index.set(h, f.id);
  }

  /** The file is not as it should be: at the start that is an error, on a running server a line in the log (once). */
  private problem(what: string, start: string): void {
    if (!this.loaded) throw new Error(`${this.file} ${what}. It holds the access codes and the sessions. ${start}`);
    if (this.trouble !== what) log.error(`${path.basename(this.file)} ${what}; the server goes on with the codes and sessions it has in memory`);
    this.trouble = what;
  }

  async load(): Promise<void> {
    const s = this.stamp();
    let text: string;
    try { text = await fsp.readFile(this.file, 'utf8'); } catch (e) {
      const code = (e as NodeJS.ErrnoException).code ?? 'unknown error';
      if (code === 'ENOENT') {
        if (this.loaded && this.seen !== 'missing') this.problem('is gone', '');
        this.hold = false;
        this.seen = 'missing';
        this.loaded = true;
        return;
      }
      this.problem(`cannot be read (${code})`, 'Give the user that runs the server the right to read and write it, then start again.');
      this.hold = true; /* `seen` stays as it was: every look tries again */
      return;
    }
    const data = parse(text);
    if (!data) {
      this.problem('is damaged or was written by another version', 'Put back a good copy of it. To start without any code or session, move it away.');
      await fsp.copyFile(this.file, `${this.file}.corrupt-${Date.now()}`).catch(() => {});
      this.hold = false;
      this.seen = s; /* the next change writes a good file again; what was in this one is in the copy */
      return;
    }
    this.data = data;
    this.seen = s;
    this.loaded = true;
    this.hold = false;
    this.trouble = '';
    this.reindex();
  }

  /** one thing at a time in this process, in the order asked */
  private inTurn<T>(run: () => Promise<T>): Promise<T> {
    const p = this.lock.then(run, run);
    this.lock = p.catch(() => {});
    return p;
  }

  /** Re-reads the file if another process (the admin CLI) changed it. Throttled to one stat per second. */
  async refresh(force = false): Promise<void> {
    const t = Date.now();
    if (!force && t - this.lastCheck < 1000) return;
    this.lastCheck = t;
    if (this.stamp() !== this.seen) await this.inTurn(async () => { if (this.stamp() !== this.seen) await this.load(); });
  }

  private async write(): Promise<void> {
    const tmp = `${this.file}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    try {
      const fh = await fsp.open(tmp, FS.O_CREAT | FS.O_EXCL | FS.O_WRONLY | (FS.O_NOFOLLOW ?? 0), 0o600);
      try {
        await fh.writeFile(JSON.stringify(this.data));
        await fh.sync();
      } finally { await fh.close(); }
      await fsp.rename(tmp, this.file);
    } catch (e) {
      await fsp.rm(tmp, { force: true }).catch(() => {});
      this.seen = 'not written'; /* memory is ahead of the file: read it again before anything else */
      throw e;
    }
    this.seen = this.stamp();
  }

  /** Holds oauth.json.lock (O_EXCL) while `fn` runs: the server and the admin CLI never overwrite each other's change. */
  private async withLock<T>(fn: () => Promise<T>): Promise<T> {
    const lock = `${this.file}.lock`, mine = crypto.randomUUID();
    await fsp.mkdir(path.dirname(lock), { recursive: true, mode: 0o700 });
    for (let held = '', since = 0; ;) {
      try {
        const fh = await fsp.open(lock, FS.O_CREAT | FS.O_EXCL | FS.O_WRONLY | (FS.O_NOFOLLOW ?? 0), 0o600);
        try { await fh.writeFile(mine); } catch (e) { await fsp.rm(lock, { force: true }).catch(() => {}); throw e; } finally { await fh.close(); }
        break;
      } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e; }
      const st = await fsp.lstat(lock).catch(() => null);
      if (!st) continue;
      const id = `${st.ino}:${st.mtimeMs}`, t = performance.now();
      if (id !== held) { held = id; since = t; }
      if (Date.now() - st.mtimeMs > LOCK_STALE_MS || t - since > LOCK_STALE_MS) await fsp.rm(lock, { force: true });
      else await new Promise((r) => setTimeout(r, 5 + Math.random() * 20));
    }
    try { return await fn(); } finally {
      if (await fsp.readFile(lock, 'utf8').catch(() => '') === mine) await fsp.rm(lock, { force: true }).catch(() => {});
    }
  }

  /** Serialized read-modify-write. `fn` mutates the in-memory data; the file is re-read first if it changed. */
  mutate<T>(fn: (d: StoreData) => T): Promise<T> {
    return this.inTurn(() => this.withLock(async () => {
      if (this.stamp() !== this.seen) await this.load();
      const out = fn(this.data);
      this.prune();
      if (!this.hold) await this.write();
      this.reindex();
      return out;
    }));
  }

  private prune(): void {
    const t = Date.now();
    const d = this.data;
    for (const [k, f] of Object.entries(d.families)) if (f.expires < t) delete d.families[k];
    for (const [k, i] of Object.entries(d.invites)) if (i.expires + 30 * 86_400_000 < t) delete d.invites[k];
    const fams = Object.values(d.families);
    if (fams.length > MAX_FAMILIES) {
      fams.sort((a, b) => a.expires - b.expires); /* the longest without a renewal */
      for (const f of fams.slice(0, fams.length - MAX_FAMILIES)) delete d.families[f.id];
    }
    for (const f of Object.values(d.families)) if (f.prev.length > MAX_PREV) f.prev = f.prev.slice(-MAX_PREV);
    this.pruneClients(MAX_CLIENTS);
  }

  /** Forgets the apps that registered a day ago and never signed in; above `max`, the others that are not in use: first
   *  those that never signed in (anybody can register any number of them), then the longest unused. */
  private pruneClients(max: number): void {
    const d = this.data, t = Date.now(), all = Object.values(d.clients);
    const old = (c: ClientRec) => !c.signedIn && c.created + NEW_APP_TTL_MS < t;
    if (all.length <= max && !all.some(old)) return;
    const inUse = new Set(Object.values(d.families).map((f) => f.clientId));
    const free = all.filter((c) => !inUse.has(c.client_id)).sort((a, b) => Number(!!a.signedIn) - Number(!!b.signedIn) || a.lastUsed - b.lastUsed);
    let over = all.length - max;
    for (const c of free) if (over > 0 || old(c)) { delete d.clients[c.client_id]; over--; }
  }

  /** Registers an app; false when there is no room because every app known here has a live session. */
  addClient(c: ClientRec): Promise<boolean> {
    return this.mutate((d) => {
      this.pruneClients(MAX_CLIENTS - 1);
      if (Object.keys(d.clients).length >= MAX_CLIENTS) return false;
      d.clients[c.client_id] = c;
      return true;
    });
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

  /** the session a refresh token belongs to, by the token's hash */
  sessionByHash(hash: string): string | undefined {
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
