/* VFX SYNTECH MCP — header-only media probe (dimensions, duration, codec) done in Node, BEFORE the headless browser.
 *
 * Why: a 783 KB PNG that declares 16384×16384 or a 5.8 MB, 3-hour Opus file each took Chromium to several GB.
 * Everything here reads small slices at offsets (fs.open + read, never the whole file), checks every length against
 * the file size, walks boxes with a depth and count limit, and treats ANY parse problem as "unknown" (undefined),
 * never as a crash. The policy (what is refused) lives in media/store.ts.
 */
import fsp from 'node:fs/promises';
import type { Sniffed } from './sniff.js';

export interface ProbeInfo {
  width?: number;
  height?: number;
  /** seconds, when the container tells */
  duration?: number;
  /** codec fourcc / name when cheap (e.g. "avc1", "hvc1", "opus") */
  codec?: string;
}

const MAX_TOTAL_READ = 8 * 1024 * 1024;
const MAX_DEPTH = 8;
const MAX_BOXES_PER_LEVEL = 4096;

/** A bounded random-access reader over one open file. Every read is counted against a total budget. */
class Reader {
  used = 0;
  constructor(private fh: fsp.FileHandle, readonly size: number) {}
  async read(pos: number, len: number): Promise<Buffer> {
    if (!Number.isFinite(pos) || !Number.isFinite(len) || pos < 0 || len <= 0 || pos >= this.size) return Buffer.alloc(0);
    len = Math.min(len, this.size - pos);
    this.used += len;
    if (this.used > MAX_TOTAL_READ) throw new Error('probe budget exceeded');
    const buf = Buffer.alloc(len);
    const { bytesRead } = await this.fh.read(buf, 0, len, pos);
    return bytesRead === len ? buf : buf.subarray(0, bytesRead);
  }
}

const u16 = (b: Buffer, o: number): number => (o + 2 <= b.length ? b.readUInt16BE(o) : NaN);
const u32 = (b: Buffer, o: number): number => (o + 4 <= b.length ? b.readUInt32BE(o) : NaN);
const u64 = (b: Buffer, o: number): number => (o + 8 <= b.length ? Number(b.readBigUInt64BE(o)) : NaN);
const tag = (b: Buffer, o: number): string => (o + 4 <= b.length ? b.toString('latin1', o, o + 4) : '');
const okNum = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

/* ---------------- ISO base media (MP4 / MOV / M4A / AVIF / HEIC) ---------------- */

interface Box { type: string; /** first payload byte */ data: number; end: number }

/** The boxes directly inside [start, end). Zero / tiny sizes end the walk (no infinite loops). */
async function boxes(r: Reader, start: number, end: number): Promise<Box[]> {
  const out: Box[] = [];
  let pos = start;
  end = Math.min(end, r.size);
  while (pos + 8 <= end && out.length < MAX_BOXES_PER_LEVEL) {
    const h = await r.read(pos, 16);
    if (h.length < 8) break;
    let size = u32(h, 0);
    const type = tag(h, 4);
    let hdr = 8;
    if (size === 1) { size = u64(h, 8); hdr = 16; } else if (size === 0) size = end - pos;
    if (!Number.isFinite(size) || size < hdr || pos + size > end) {
      /* a lying size: accept a box that runs to the end of the file only if it is the last one */
      if (Number.isFinite(size) && size >= hdr && pos + size > end && type) out.push({ type, data: pos + hdr, end });
      break;
    }
    out.push({ type, data: pos + hdr, end: pos + size });
    pos += size;
  }
  return out;
}

const find = (list: Box[], type: string): Box | undefined => list.find((b) => b.type === type);

/** Collects the max `ispe` (image spatial extent) of an AVIF/HEIF file: meta → iprp → ipco → ispe. */
async function isoImageSize(r: Reader): Promise<{ width: number; height: number } | undefined> {
  const top = await boxes(r, 0, r.size);
  const meta = find(top, 'meta');
  if (!meta) return undefined;
  const inner = await boxes(r, meta.data + 4, meta.end); /* meta is a FullBox */
  const iprp = find(inner, 'iprp');
  if (!iprp) return undefined;
  const ipco = find(await boxes(r, iprp.data, iprp.end), 'ipco');
  if (!ipco) return undefined;
  let best: { width: number; height: number } | undefined;
  for (const b of await boxes(r, ipco.data, ipco.end)) {
    if (b.type !== 'ispe') continue;
    const d = await r.read(b.data, 12);
    const w = u32(d, 4), h = u32(d, 8);
    if (!(w > 0) || !(h > 0)) continue;
    if (!best || w * h > best.width * best.height) best = { width: w, height: h };
  }
  return best;
}

async function isoMovie(r: Reader): Promise<ProbeInfo> {
  const info: ProbeInfo = {};
  const top = await boxes(r, 0, r.size);
  const moov = find(top, 'moov');
  if (!moov) return info;
  const kids = await boxes(r, moov.data, moov.end);
  const mvhd = find(kids, 'mvhd');
  let timescale = 0;
  if (mvhd) {
    const d = await r.read(mvhd.data, 32);
    const ver = d[0] ?? 0;
    let dur: number;
    if (ver === 1) { timescale = u32(d, 20); dur = u64(d, 24); } else { timescale = u32(d, 12); dur = u32(d, 16); }
    if (timescale > 0 && okNum(dur) && dur > 0 && dur < 2 ** 53 && !(ver === 0 && dur === 0xffffffff)) info.duration = dur / timescale;
  }
  /* fragmented files: mvex/mehd holds the total */
  if (info.duration === undefined && timescale > 0) {
    const mvex = find(kids, 'mvex');
    const mehd = mvex ? find(await boxes(r, mvex.data, mvex.end), 'mehd') : undefined;
    if (mehd) {
      const d = await r.read(mehd.data, 12);
      const dur = (d[0] ?? 0) === 1 ? u64(d, 4) : u32(d, 4);
      if (okNum(dur) && dur > 0) info.duration = dur / timescale;
    }
  }
  /* tracks: first video sample entry gives the codec and size */
  for (const trak of kids.filter((k) => k.type === 'trak').slice(0, 16)) {
    const tk = await boxes(r, trak.data, trak.end);
    const mdia = find(tk, 'mdia');
    if (!mdia) continue;
    const md = await boxes(r, mdia.data, mdia.end);
    const hdlr = find(md, 'hdlr');
    const hd = hdlr ? await r.read(hdlr.data, 12) : Buffer.alloc(0);
    const handler = tag(hd, 8);
    if (handler !== 'vide') continue;
    const tkhd = find(tk, 'tkhd');
    if (tkhd) {
      const d = await r.read(tkhd.data, 96);
      const off = (d[0] ?? 0) === 1 ? 88 : 76;
      const w = u32(d, off) / 65536, h = u32(d, off + 4) / 65536;
      if (w > 0 && h > 0) { info.width = Math.round(w); info.height = Math.round(h); }
    }
    const minf = find(md, 'minf');
    const stbl = minf ? find(await boxes(r, minf.data, minf.end), 'stbl') : undefined;
    const stsd = stbl ? find(await boxes(r, stbl.data, stbl.end), 'stsd') : undefined;
    if (stsd) {
      const d = await r.read(stsd.data, 8 + 40);
      const entry = 8; /* version/flags + entry_count, then the first sample entry */
      const codec = tag(d, entry + 4);
      if (codec) info.codec = codec;
      const w = u16(d, entry + 32), h = u16(d, entry + 34);
      if (w > 0 && h > 0) { info.width = w; info.height = h; }
    }
    break;
  }
  return info;
}

/* ---------------- still images ---------------- */

async function imageSize(r: Reader, s: Sniffed): Promise<{ width: number; height: number } | undefined> {
  const head = await r.read(0, 64);
  switch (s.mime) {
    case 'image/png': {
      if (tag(head, 12) !== 'IHDR') return undefined;
      return { width: u32(head, 16), height: u32(head, 20) };
    }
    case 'image/gif':
      return head.length >= 10 ? { width: head.readUInt16LE(6), height: head.readUInt16LE(8) } : undefined;
    case 'image/webp': {
      const kind = tag(head, 12);
      if (kind === 'VP8X') return { width: (head[24]! | (head[25]! << 8) | (head[26]! << 16)) + 1, height: (head[27]! | (head[28]! << 8) | (head[29]! << 16)) + 1 };
      if (kind === 'VP8L') {
        if (head[20] !== 0x2f) return undefined;
        const bits = head.readUInt32LE(21);
        return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
      }
      if (kind === 'VP8 ') {
        if (head[23] !== 0x9d || head[24] !== 0x01 || head[25] !== 0x2a) return undefined;
        return { width: head.readUInt16LE(26) & 0x3fff, height: head.readUInt16LE(28) & 0x3fff };
      }
      return undefined;
    }
    case 'image/jpeg': {
      let pos = 2;
      for (let n = 0; n < 4000 && pos + 4 <= r.size; n++) {
        const m = await r.read(pos, 10);
        if (m.length < 4) return undefined;
        if (m[0] !== 0xff) return undefined;
        const mk = m[1]!;
        if (mk === 0xff) { pos += 1; continue; } /* fill byte */
        if (mk === 0x01 || (mk >= 0xd0 && mk <= 0xd8)) { pos += 2; continue; } /* no length */
        if (mk === 0xd9 || mk === 0xda) return undefined; /* EOI / start of scan before any frame header */
        const len = m.readUInt16BE(2);
        if (len < 2) return undefined;
        if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) {
          if (m.length < 9) return undefined;
          return { width: m.readUInt16BE(7), height: m.readUInt16BE(5) };
        }
        pos += 2 + len;
      }
      return undefined;
    }
    case 'image/avif':
      return isoImageSize(r);
    default:
      return undefined;
  }
}

/* ---------------- audio / video duration ---------------- */

async function wavDuration(r: Reader): Promise<number | undefined> {
  let pos = 12, byteRate = 0;
  for (let n = 0; n < 64 && pos + 8 <= r.size; n++) {
    const h = await r.read(pos, 24);
    const id = tag(h, 0);
    const size = h.length >= 8 ? h.readUInt32LE(4) : NaN;
    if (!Number.isFinite(size)) return undefined;
    if (id === 'fmt ') byteRate = h.length >= 20 ? h.readUInt32LE(16) : 0;
    if (id === 'data') {
      const avail = r.size - (pos + 8);
      const len = size === 0 || size === 0xffffffff || size > avail ? avail : size;
      return byteRate > 0 ? len / byteRate : undefined;
    }
    pos += 8 + size + (size & 1);
  }
  return undefined;
}

async function flacDuration(r: Reader): Promise<number | undefined> {
  const d = await r.read(0, 42);
  if (d.length < 42 || ((d[4] ?? 0) & 0x7f) !== 0) return undefined;
  const rate = (d[18]! << 12) | (d[19]! << 4) | (d[20]! >> 4);
  const total = (d[21]! & 0x0f) * 2 ** 32 + d.readUInt32BE(22);
  return rate > 0 && total > 0 ? total / rate : undefined;
}

async function oggDuration(r: Reader): Promise<number | undefined> {
  const first = await r.read(0, 512);
  if (tag(first, 0) !== 'OggS') return undefined;
  const nseg = first[26] ?? 0;
  const p = 27 + nseg;
  let rate = 0, skip = 0;
  if (first.toString('latin1', p, p + 8) === 'OpusHead') { rate = 48000; skip = first.length >= p + 12 ? first.readUInt16LE(p + 10) : 0; }
  else if (first.toString('latin1', p + 1, p + 7) === 'vorbis') rate = first.length >= p + 16 ? first.readUInt32LE(p + 12) : 0;
  if (!(rate > 0)) return undefined;
  const tailLen = Math.min(65536, r.size);
  const tail = await r.read(r.size - tailLen, tailLen);
  for (let i = tail.length - 27; i >= 0; i--) {
    if (tail[i] === 0x4f && tail.toString('latin1', i, i + 4) === 'OggS' && tail[i + 4] === 0) {
      const lo = tail.readUInt32LE(i + 6), hi = tail.readUInt32LE(i + 10);
      if (lo === 0xffffffff && hi === 0xffffffff) continue; /* granule -1: no sample position on this page */
      const g = hi * 2 ** 32 + lo;
      return Math.max(0, g - skip) / rate;
    }
  }
  return undefined;
}

const MP3_BR = {
  v1l1: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  v1l2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  v1l3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  v2l1: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  v2l23: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const MP3_SR = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] } as const;

async function mp3Duration(r: Reader): Promise<number | undefined> {
  let start = 0;
  const h0 = await r.read(0, 10);
  if (tag(h0, 0).startsWith('ID3') && h0.length >= 10) {
    start = 10 + (((h0[6]! & 0x7f) << 21) | ((h0[7]! & 0x7f) << 14) | ((h0[8]! & 0x7f) << 7) | (h0[9]! & 0x7f)) + (((h0[5] ?? 0) & 0x10) ? 10 : 0);
  }
  const win = await r.read(start, 65536);
  for (let i = 0; i + 4 <= win.length; i++) {
    if (win[i] !== 0xff || (win[i + 1]! & 0xe0) !== 0xe0) continue;
    const verBits = (win[i + 1]! >> 3) & 3; /* 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5, 1 reserved */
    const layerBits = (win[i + 1]! >> 1) & 3; /* 3 = L1, 2 = L2, 1 = L3 */
    const brIdx = win[i + 2]! >> 4, srIdx = (win[i + 2]! >> 2) & 3;
    if (verBits === 1 || layerBits === 0 || brIdx === 0 || brIdx === 15 || srIdx === 3) continue;
    const v1 = verBits === 3;
    const layer = 4 - layerBits;
    const table = layer === 1 ? (v1 ? MP3_BR.v1l1 : MP3_BR.v2l1) : v1 ? (layer === 2 ? MP3_BR.v1l2 : MP3_BR.v1l3) : MP3_BR.v2l23;
    const br = table[brIdx]! * 1000;
    const sr = MP3_SR[verBits as 3 | 2 | 0][srIdx]!;
    const spf = layer === 1 ? 384 : layer === 3 && !v1 ? 576 : 1152;
    const mono = ((win[i + 3]! >> 6) & 3) === 3;
    const side = v1 ? (mono ? 17 : 32) : mono ? 9 : 17;
    const x = i + 4 + side;
    const tagAt = win.toString('latin1', x, x + 4);
    if ((tagAt === 'Xing' || tagAt === 'Info') && x + 12 <= win.length) {
      if (win[x + 7]! & 1) {
        const frames = win.readUInt32BE(x + 8);
        if (frames > 0) return (frames * spf) / sr;
      }
    }
    const vbri = win.toString('latin1', i + 4 + 32, i + 4 + 36);
    if (vbri === 'VBRI' && i + 4 + 32 + 18 <= win.length) {
      const frames = win.readUInt32BE(i + 4 + 32 + 14);
      if (frames > 0) return (frames * spf) / sr;
    }
    const audioBytes = Math.max(0, r.size - (start + i));
    return (audioBytes * 8) / br;
  }
  return undefined;
}

/** EBML variable-length integer at b[o]: { len, value (marker removed), raw all-ones = unknown size } */
function vint(b: Buffer, o: number, keepMarker: boolean): { len: number; value: number; unknown: boolean } | undefined {
  const first = b[o];
  if (!first) return undefined;
  let len = 1;
  while (len <= 8 && !(first & (0x80 >> (len - 1)))) len++;
  if (len > 8 || o + len > b.length) return undefined;
  let value = keepMarker ? first : first & (0xff >> len);
  let allOnes = (first & (0xff >> len)) === (0xff >> len);
  for (let k = 1; k < len; k++) { value = value * 256 + b[o + k]!; if (b[o + k] !== 0xff) allOnes = false; }
  return { len, value, unknown: allOnes };
}

async function ebmlDuration(r: Reader): Promise<number | undefined> {
  /* children of a master element, header-only, at [pos, end) */
  const children = async (pos: number, end: number, stopAt?: number): Promise<{ id: number; data: number; end: number; unknown: boolean }[]> => {
    const out: { id: number; data: number; end: number; unknown: boolean }[] = [];
    end = Math.min(end, r.size);
    for (let n = 0; n < 512 && pos + 2 <= end; n++) {
      const h = await r.read(pos, 16);
      const id = vint(h, 0, true);
      if (!id) break;
      const sz = vint(h, id.len, false);
      if (!sz) break;
      const data = pos + id.len + sz.len;
      const e = sz.unknown ? end : data + sz.value;
      if (e > end || e < data) { out.push({ id: id.value, data, end, unknown: true }); break; }
      out.push({ id: id.value, data, end: e, unknown: sz.unknown });
      if (id.value === stopAt) break;
      pos = e;
    }
    return out;
  };
  const top = await children(0, r.size);
  const seg = top.find((c) => c.id === 0x18538067);
  if (!seg) return undefined;
  const kids = await children(seg.data, seg.end, 0x1549a966);
  const info = kids.find((c) => c.id === 0x1549a966);
  if (!info) return undefined;
  let scale = 1_000_000, dur: number | undefined;
  for (const c of await children(info.data, info.end)) {
    if (c.id === 0x2ad7b1) {
      const d = await r.read(c.data, Math.min(8, c.end - c.data));
      scale = d.reduce((a, v) => a * 256 + v, 0);
    } else if (c.id === 0x4489) {
      const d = await r.read(c.data, c.end - c.data);
      if (d.length === 4) dur = d.readFloatBE(0); else if (d.length === 8) dur = d.readDoubleBE(0);
    }
  }
  return dur !== undefined && Number.isFinite(dur) && dur > 0 && scale > 0 ? (dur * scale) / 1e9 : undefined;
}

/** Reads what the file's own header says. Never throws: a file that cannot be parsed yields {} (= unknown). */
export async function probeFile(file: string, s: Sniffed, bytes?: number): Promise<ProbeInfo> {
  let fh: fsp.FileHandle | undefined;
  try {
    fh = await fsp.open(file, 'r');
    const size = bytes ?? (await fh.stat()).size;
    const r = new Reader(fh, size);
    const info: ProbeInfo = {};
    if (s.kind === 'image') {
      const d = await imageSize(r, s);
      if (d && d.width > 0 && d.height > 0) { info.width = d.width; info.height = d.height; }
      return info;
    }
    let dur: number | undefined;
    switch (s.mime) {
      case 'video/mp4': case 'video/quicktime': case 'audio/mp4': {
        const m = await isoMovie(r);
        return m;
      }
      case 'audio/wav': dur = await wavDuration(r); break;
      case 'audio/flac': dur = await flacDuration(r); break;
      case 'audio/ogg': dur = await oggDuration(r); break;
      case 'audio/mpeg': dur = await mp3Duration(r); break;
      case 'video/webm': case 'video/x-matroska': dur = await ebmlDuration(r); break;
      default: break;
    }
    if (okNum(dur) && dur > 0 && Number.isFinite(dur)) info.duration = dur;
    return info;
  } catch {
    return {};
  } finally {
    await fh?.close().catch(() => {});
  }
}
