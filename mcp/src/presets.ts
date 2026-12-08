/* VFX SYNTECH MCP — saved looks (chain presets), per owner.
 *
 * <dataDir>/presets.json: { version: 1, owners: { "<owner>": { "<name>": { chain, note?, updated } } } }
 * Written atomically (temp file + rename, mode 0600). Names are plain text from a small alphabet; the number of
 * presets per owner and the size of each are capped, so a client cannot fill the disk.
 */
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { ChainNode } from './engine/engine.js';

export interface Preset { chain: ChainNode[]; note?: string; updated: string }
interface FileShape { version: 1; owners: Record<string, Record<string, Preset>> }

export const PRESET_NAME = /^[\p{L}\p{N} _.'-]{1,64}$/u;
const MAX_PER_OWNER = 200;
const MAX_BYTES = 16_384;

export class PresetStore {
  private file: string;
  private lock: Promise<unknown> = Promise.resolve();

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'presets.json');
  }

  private async read(): Promise<FileShape> {
    try {
      const j = JSON.parse(await fsp.readFile(this.file, 'utf8')) as FileShape;
      if (j && j.version === 1 && j.owners && typeof j.owners === 'object') return j;
    } catch { /* missing or corrupt: start fresh */ }
    return { version: 1, owners: Object.create(null) };
  }

  private async write(data: FileShape): Promise<void> {
    await fsp.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const tmp = `${this.file}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(data, null, 1), { mode: 0o600, flag: 'wx' });
    await fsp.rename(tmp, this.file);
  }

  /** serialises read-modify-write cycles */
  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.then(fn, fn);
    this.lock = run.catch(() => {});
    return run;
  }

  async list(owner: string): Promise<{ name: string; effects: string[]; note?: string; updated: string }[]> {
    const d = await this.read();
    const mine = d.owners[owner] ?? {};
    return Object.entries(mine).map(([name, p]) => ({ name, effects: p.chain.map((n) => n.effect), note: p.note, updated: p.updated }))
      .sort((a, b) => b.updated.localeCompare(a.updated));
  }

  async get(owner: string, name: string): Promise<Preset | null> {
    const d = await this.read();
    const mine = d.owners[owner];
    return mine && Object.prototype.hasOwnProperty.call(mine, name) ? mine[name]! : null;
  }

  async save(owner: string, name: string, chain: ChainNode[], note?: string): Promise<{ replaced: boolean }> {
    if (!PRESET_NAME.test(name)) throw new Error('preset name: 1–64 letters, digits, spaces, _ . \' -');
    if (name === '__proto__' || name === 'constructor' || name === 'prototype') throw new Error('this preset name is reserved');
    const preset: Preset = { chain, note: note?.slice(0, 500), updated: new Date().toISOString() };
    if (JSON.stringify(preset).length > MAX_BYTES) throw new Error('preset is too large');
    return this.exclusive(async () => {
      const d = await this.read();
      const mine = (d.owners[owner] ??= Object.create(null) as Record<string, Preset>);
      const replaced = Object.prototype.hasOwnProperty.call(mine, name);
      if (!replaced && Object.keys(mine).length >= MAX_PER_OWNER) throw new Error(`at most ${MAX_PER_OWNER} presets; delete one first`);
      mine[name] = preset;
      await this.write(d);
      return { replaced };
    });
  }

  async delete(owner: string, name: string): Promise<boolean> {
    return this.exclusive(async () => {
      const d = await this.read();
      const mine = d.owners[owner];
      if (!mine || !Object.prototype.hasOwnProperty.call(mine, name)) return false;
      delete mine[name];
      await this.write(d);
      return true;
    });
  }
}
