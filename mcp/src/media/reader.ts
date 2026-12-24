/* VFX SYNTECH MCP — bounded random access to a media file, and the two container structures walked with it (ISO boxes,
 * EBML elements). Used by the header probe (probe.ts) and by the sound counter (soundlength.ts).
 *
 * Containers are walked in tiny steps (a box header is 8 bytes) and each step used to be a disk read of its own: a 1 MB
 * file made of tiny boxes cost 4 seconds, at every tool call. Now everything goes through ONE window: 4 KB after a jump,
 * twice as much (up to 256 KB) each time the reading goes on in order. What is taken from the disk is counted against a
 * budget, and so are the boxes. Every length is checked against the file size.
 */
import type fsp from 'node:fs/promises';

const FAR = 4 * 1024;
const NEAR = 256 * 1024;
const MAX_BOXES_PER_LEVEL = 5000;

export class Reader {
  /** bytes taken from the disk so far */
  used = 0;
  /** boxes walked so far */
  walked = 0;
  private win: Buffer = Buffer.alloc(0);
  private at = 0;
  private step = FAR;

  /** `whole`: a walk that meets a limit fails instead of ending early (for whoever must not miss a part) */
  constructor(private readonly fh: fsp.FileHandle, readonly size: number, private readonly budget: number, readonly maxBoxes: number, readonly whole = false) {}

  private async load(pos: number, len: number): Promise<void> {
    this.step = pos >= this.at && pos <= this.at + this.win.length ? Math.min(this.step * 2, NEAR) : FAR;
    const want = Math.min(Math.max(len, this.step), this.size - pos);
    this.used += want;
    if (this.used > this.budget) throw new Error('probe budget exceeded');
    const buf = Buffer.allocUnsafe(want); /* a new one each time: slices handed out before stay valid */
    const { bytesRead } = await this.fh.read(buf, 0, want, pos);
    this.win = buf.subarray(0, bytesRead);
    this.at = pos;
  }

  /** bytes [pos, pos + len); fewer at the end of the file, none outside it */
  async read(pos: number, len: number): Promise<Buffer> {
    if (!Number.isFinite(pos) || !Number.isFinite(len) || pos < 0 || len <= 0 || pos >= this.size) return Buffer.alloc(0);
    len = Math.min(len, this.size - pos);
    if (pos < this.at || pos + len > this.at + this.win.length) await this.load(pos, len);
    return this.win.subarray(pos - this.at, pos - this.at + len);
  }

  /** what is at hand from `pos` on: at least 64 bytes unless the file ends first */
  async ahead(pos: number): Promise<Buffer> {
    if (!Number.isFinite(pos) || pos < 0 || pos >= this.size) return Buffer.alloc(0);
    const need = Math.min(64, this.size - pos);
    if (pos < this.at || pos + need > this.at + this.win.length) await this.load(pos, need);
    return this.win.subarray(pos - this.at);
  }

  /** where `needle` is next, from `pos` on; -1 = nowhere */
  async find(needle: Buffer, pos: number): Promise<number> {
    for (;;) {
      const b = await this.ahead(pos);
      const i = b.indexOf(needle);
      if (i >= 0) return pos + i;
      if (pos + b.length >= this.size || b.length < needle.length) return -1;
      pos += b.length - needle.length + 1;
    }
  }
}

export const u16 = (b: Buffer, o: number): number => (o >= 0 && o + 2 <= b.length ? b.readUInt16BE(o) : NaN);
export const u32 = (b: Buffer, o: number): number => (o >= 0 && o + 4 <= b.length ? b.readUInt32BE(o) : NaN);
export const u64 = (b: Buffer, o: number): number => (o >= 0 && o + 8 <= b.length ? Number(b.readBigUInt64BE(o)) : NaN);
export const tag = (b: Buffer, o: number): string => (o >= 0 && o + 4 <= b.length ? b.toString('latin1', o, o + 4) : '');

/* ---------------- ISO base media (MP4 / MOV / M4A / AVIF / HEIC) ---------------- */

export interface Box { type: string; /** where it starts */ start: number; /** first payload byte */ data: number; end: number }

/** the box at `pos`, or null when there is none (a zero / tiny size, no room left). A size past `end` is cut there. */
export async function boxAt(r: Reader, pos: number, end: number): Promise<Box | null> {
  end = Math.min(end, r.size);
  if (!(pos + 8 <= end)) return null;
  const h = await r.read(pos, 16);
  let size = u32(h, 0);
  let hdr = 8;
  if (size === 1) { size = u64(h, 8); hdr = 16; } else if (size === 0) size = end - pos;
  if (!Number.isFinite(size) || size < hdr) return null;
  return { type: tag(h, 4), start: pos, data: pos + hdr, end: Math.min(pos + size, end) };
}

/** The boxes directly inside [start, end), in order; the walk ends after the box `until`, or at the reader's limits. */
export async function boxes(r: Reader, start: number, end: number, until?: string): Promise<Box[]> {
  const out: Box[] = [];
  for (let pos = start; ;) {
    const b = await boxAt(r, pos, end);
    if (!b) return out;
    if (++r.walked > r.maxBoxes || out.length >= MAX_BOXES_PER_LEVEL) {
      if (r.whole) throw new Error('too many boxes');
      return out;
    }
    out.push(b);
    if (b.type === until) return out;
    pos = b.end;
  }
}

export const find = (list: Box[], type: string): Box | undefined => list.find((b) => b.type === type);

/* ---------------- EBML (WebM / Matroska) ---------------- */

/** EBML variable-length integer at b[o]: { len, value (marker removed unless keepMarker), unknown = all ones (no size given) } */
export function vint(b: Buffer, o: number, keepMarker: boolean): { len: number; value: number; unknown: boolean } | undefined {
  const first = b[o];
  if (!first) return undefined;
  const len = Math.clz32(first) - 23;
  if (o + len > b.length) return undefined;
  let value = keepMarker ? first : first & (0xff >> len);
  let allOnes = (first & (0xff >> len)) === (0xff >> len);
  for (let k = 1; k < len; k++) { value = value * 256 + b[o + k]!; if (b[o + k] !== 0xff) allOnes = false; }
  return { len, value, unknown: allOnes };
}

export interface Element { id: number; data: number; end: number }

/** the elements inside b[from, to) (a master element read in memory); stops at the first malformed one */
export function elements(b: Buffer, from = 0, to = b.length): Element[] {
  const out: Element[] = [];
  for (let pos = from; pos < to && out.length < 10_000;) {
    const id = vint(b, pos, true);
    const size = id && vint(b, pos + id.len, false);
    if (!id || !size) break;
    const data = pos + id.len + size.len;
    if (data > to) break;
    const end = size.unknown ? to : Math.min(to, data + size.value);
    out.push({ id: id.value, data, end });
    pos = end;
  }
  return out;
}

/** the element's payload as a whole number / as a float (0 when it is missing or has another shape) */
export const uint = (b: Buffer, e: Element | undefined): number => (e && e.end - e.data <= 8 ? b.subarray(e.data, e.end).reduce((a, v) => a * 256 + v, 0) : 0);
export function float(b: Buffer, e: Element | undefined): number {
  const n = e ? e.end - e.data : 0;
  return n === 4 ? b.readFloatBE(e!.data) : n === 8 ? b.readDoubleBE(e!.data) : 0;
}
