/* VFX SYNTECH MCP — saved looks (chain presets), per owner.
 *
 * <dataDir>/presets/<sha256(owner)[0..32]>.json: { version: 2, presets: { "<name>": { chain, note?, updated } } }
 * One small file per owner, so a call parses only that owner's presets (never everyone's). Written atomically
 * (temp file + rename, mode 0600). Names are plain text from a small alphabet; the number of presets per owner
 * (200; guests "guest:…" 20) and the size of each are capped, so a client cannot fill the disk.
 * The old single <dataDir>/presets.json (all owners) is split into per-owner files the first time the store is
 * used, and kept as presets.json.bak.
 */
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { ChainNode } from './engine/engine.js';

export interface Preset { chain: ChainNode[]; note?: string; updated: string }
type PresetMap = Record<string, Preset>;

export const PRESET_NAME = /^[\p{L}\p{N} _.'-]{1,64}$/u;
const MAX_PER_OWNER = 200;
const MAX_PER_GUEST = 20;
const MAX_BYTES = 16_384;

const capFor = (owner: string): number => (owner.startsWith('guest:') ? MAX_PER_GUEST : MAX_PER_OWNER);

export class PresetStore {
  private dir: string;
  private legacy: string;
  private lock: Promise<unknown> = Promise.resolve();
  private migrated: Promise<void> | null = null;

  constructor(private dataDir: string) {
    this.dir = path.join(dataDir, 'presets');
    this.legacy = path.join(dataDir, 'presets.json');
  }

  private fileFor(owner: string): string {
    return path.join(this.dir, `${crypto.createHash('sha256').update(owner).digest('hex').slice(0, 32)}.json`);
  }

  private async readOwnerFile(file: string): Promise<PresetMap> {
    const out: PresetMap = Object.create(null);
    let text: string;
    try { text = await fsp.readFile(file, 'utf8'); } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return out;
      throw new Error('the saved presets cannot be read right now'); /* an empty list here would be saved over them */
    }
    try {
      const j = JSON.parse(text) as { version?: number; presets?: unknown };
      if (j && j.version === 2 && j.presets && typeof j.presets === 'object') Object.assign(out, j.presets);
    } catch { await fsp.rename(file, `${file}.corrupt`).catch(() => {}); /* damaged: put aside, not overwritten */ }
    return out;
  }

  private async writeOwnerFile(file: string, presets: PresetMap): Promise<void> {
    await fsp.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify({ version: 2, presets }, null, 1), { mode: 0o600, flag: 'wx' });
    await fsp.rename(tmp, file);
  }

  /** serialises read-modify-write cycles */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn, fn);
    this.lock = run.catch(() => {});
    return run;
  }

  /** splits the legacy shared presets.json once per process (and once on disk: it is renamed to .bak) */
  private ensureMigrated(): Promise<void> {
    this.migrated ??= this.exclusive(async () => {
      let raw: string;
      try { raw = await fsp.readFile(this.legacy, 'utf8'); } catch { return; }
      let j: { version?: number; owners?: Record<string, Record<string, Preset>> } | null = null;
      try { j = JSON.parse(raw); } catch { /* corrupt legacy file: nothing to migrate */ }
      try {
        if (j && j.version === 1 && j.owners && typeof j.owners === 'object') {
          for (const [owner, mine] of Object.entries(j.owners)) {
            if (!mine || typeof mine !== 'object') continue;
            const file = this.fileFor(owner);
            const target = await this.readOwnerFile(file);
            const cap = capFor(owner);
            const entries = Object.entries(mine).filter(([n, p]) => PRESET_NAME.test(n) && n !== '__proto__' && p && Array.isArray(p.chain))
              .sort((x, y) => String(y[1].updated).localeCompare(String(x[1].updated)));
            for (const [n, p] of entries) {
              if (Object.keys(target).length >= cap) break;
              if (!Object.prototype.hasOwnProperty.call(target, n)) target[n] = p;
            }
            await this.writeOwnerFile(file, target);
          }
        }
      } catch (e) {
        // an owner's file could not be read or written (a full disk): the legacy file stays, the next start tries again
        console.error(`[presets] the old presets.json was not split: ${(e as Error).message}`);
        return;
      }
      await fsp.rename(this.legacy, `${this.legacy}.bak`).catch(() => {});
    }).catch(() => {});
    return this.migrated;
  }

  async list(owner: string): Promise<{ name: string; effects: string[]; note?: string; updated: string }[]> {
    await this.ensureMigrated();
    const mine = await this.readOwnerFile(this.fileFor(owner));
    return Object.entries(mine).map(([name, p]) => ({ name, effects: p.chain.map((n) => n.effect), note: p.note, updated: p.updated }))
      .sort((a, b) => b.updated.localeCompare(a.updated));
  }

  async get(owner: string, name: string): Promise<Preset | null> {
    await this.ensureMigrated();
    const mine = await this.readOwnerFile(this.fileFor(owner));
    return Object.prototype.hasOwnProperty.call(mine, name) ? mine[name]! : null;
  }

  async save(owner: string, name: string, chain: ChainNode[], note?: string): Promise<{ replaced: boolean }> {
    if (!PRESET_NAME.test(name)) throw new Error('preset name: 1–64 letters, digits, spaces, _ . \' -');
    if (name === '__proto__' || name === 'constructor' || name === 'prototype') throw new Error('this preset name is reserved');
    const preset: Preset = { chain, note: note?.slice(0, 500), updated: new Date().toISOString() };
    if (JSON.stringify(preset).length > MAX_BYTES) throw new Error('preset is too large');
    await this.ensureMigrated();
    return this.exclusive(async () => {
      const file = this.fileFor(owner);
      const mine = await this.readOwnerFile(file);
      const replaced = Object.prototype.hasOwnProperty.call(mine, name);
      const cap = capFor(owner);
      if (!replaced && Object.keys(mine).length >= cap) throw new Error(`at most ${cap} presets; delete one first`);
      mine[name] = preset;
      await this.writeOwnerFile(file, mine);
      return { replaced };
    });
  }

  async delete(owner: string, name: string): Promise<boolean> {
    await this.ensureMigrated();
    return this.exclusive(async () => {
      const file = this.fileFor(owner);
      const mine = await this.readOwnerFile(file);
      if (!Object.prototype.hasOwnProperty.call(mine, name)) return false;
      delete mine[name];
      await this.writeOwnerFile(file, mine);
      return true;
    });
  }
}
