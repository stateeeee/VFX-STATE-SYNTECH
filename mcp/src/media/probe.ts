/* VFX SYNTECH MCP — header-only media probe (picture size, a video's length and codec) done in Node, BEFORE the headless
 * browser.
 *
 * Why: a 783 KB PNG that declares 16384×16384 took Chromium to several GB, and so did a 194 KB video of 8192×8192.
 * Everything here reads small slices at offsets (reader.ts, never the whole file), checks every length against the file
 * size, walks boxes with a count limit, and treats ANY parse problem as "unknown" (undefined), never as a crash. The
 * policy (what is refused) lives in media/store.ts. How long the SOUND is, is not asked of the header at all: it is
 * counted (soundlength.ts).
 */
import type fsp from 'node:fs/promises';
import { Reader, boxes, elements, find, float, tag, u16, u32, u64, uint, vint } from './reader.js';
import type { Sniffed } from './sniff.js';

export interface ProbeInfo {
  width?: number;
  height?: number;
  /** seconds, when a video's container tells */
  duration?: number;
  /** codec fourcc when cheap (e.g. "avc1", "hvc1") */
  codec?: string;
}
interface Size { width: number; height: number }

const MAX_TOTAL_READ = 32 * 1024 * 1024;
const MAX_BOXES = 5000;

/* ---------------- ISO base media (MP4 / MOV / M4A / AVIF / HEIC) ---------------- */

/** Collects the max `ispe` (image spatial extent) of an AVIF/HEIF file: meta → iprp → ipco → ispe. */
async function isoImageSize(r: Reader): Promise<Size | undefined> {
  const meta = find(await boxes(r, 0, r.size, 'meta'), 'meta');
  if (!meta) return undefined;
  const iprp = find(await boxes(r, meta.data + 4, meta.end), 'iprp'); /* meta is a FullBox */
  const ipco = iprp ? find(await boxes(r, iprp.data, iprp.end), 'ipco') : undefined;
  if (!ipco) return undefined;
  let best: Size | undefined;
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
  const moov = find(await boxes(r, 0, r.size, 'moov'), 'moov');
  if (!moov) return info;
  const kids = await boxes(r, moov.data, moov.end);
  const mvhd = find(kids, 'mvhd');
  let timescale = 0;
  if (mvhd) {
    const d = await r.read(mvhd.data, 32);
    const long = d[0] === 1;
    timescale = long ? u32(d, 20) : u32(d, 12);
    const dur = long ? u64(d, 24) : u32(d, 16);
    if (timescale > 0 && dur > 0 && dur < 2 ** 53 && !(!long && dur === 0xffffffff)) info.duration = dur / timescale;
  }
  /* fragmented files: mvex/mehd holds the total */
  if (info.duration === undefined && timescale > 0) {
    const mvex = find(kids, 'mvex');
    const mehd = mvex ? find(await boxes(r, mvex.data, mvex.end), 'mehd') : undefined;
    if (mehd) {
      const d = await r.read(mehd.data, 12);
      const dur = d[0] === 1 ? u64(d, 4) : u32(d, 4);
      if (dur > 0) info.duration = dur / timescale;
    }
  }
  /* tracks: the first video sample entry gives the codec and size */
  for (const trak of kids.filter((k) => k.type === 'trak').slice(0, 16)) {
    const tk = await boxes(r, trak.data, trak.end);
    const mdia = find(tk, 'mdia');
    if (!mdia) continue;
    const md = await boxes(r, mdia.data, mdia.end);
    const hdlr = find(md, 'hdlr');
    if (!hdlr || tag(await r.read(hdlr.data, 12), 8) !== 'vide') continue;
    const tkhd = find(tk, 'tkhd');
    if (tkhd) {
      const d = await r.read(tkhd.data, 96);
      const off = d[0] === 1 ? 88 : 76;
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

/* ---------------- WebM / Matroska ---------------- */

async function matroskaInfo(r: Reader): Promise<ProbeInfo> {
  const info: ProbeInfo = {};
  let seen = 0; /* Info and Tracks */
  for (let pos = 0, n = 0; n < 1000 && seen < 2 && pos + 2 <= r.size; n++) {
    const h = await r.read(pos, 16);
    const id = vint(h, 0, true), size = id && vint(h, id.len, false);
    if (!id || !size) break;
    const data = pos + id.len + size.len;
    if (id.value === 0x18538067) { pos = data; continue; } /* the Segment: go in */
    const end = data + size.value;
    if (size.unknown || end > r.size) break;
    if (id.value === 0x1549a966) { /* Info: the clock's unit and the length */
      seen++;
      const b = await r.read(data, Math.min(size.value, 64 * 1024)), kids = elements(b);
      const unit = uint(b, kids.find((e) => e.id === 0x2ad7b1)) || 1_000_000;
      const dur = (float(b, kids.find((e) => e.id === 0x4489)) * unit) / 1e9;
      if (Number.isFinite(dur) && dur > 0) info.duration = dur;
    } else if (id.value === 0x1654ae6b) { /* Tracks: the first video track's size, in pixels and as it asks to be shown */
      seen++;
      const b = await r.read(data, Math.min(size.value, 4 << 20));
      for (const t of elements(b)) {
        const kids = t.id === 0xae ? elements(b, t.data, t.end) : [];
        const video = kids.find((e) => e.id === 0xe0);
        if (!video || uint(b, kids.find((e) => e.id === 0x83)) !== 1) continue;
        const v = elements(b, video.data, video.end);
        const get = (k: number) => uint(b, v.find((e) => e.id === k));
        const shown = get(0x54b2) === 0; /* DisplayUnit 0 = pixels (others: a ratio) */
        const w = Math.max(get(0xb0), shown ? get(0x54b0) : 0), height = Math.max(get(0xba), shown ? get(0x54ba) : 0);
        if (w > 0 && height > 0) { info.width = w; info.height = height; }
        break;
      }
    }
    pos = end;
  }
  return info;
}

/* ---------------- still images ---------------- */

/** a GIF's own screen, or its first frame where that is larger: the browser makes room for it (16×16 declared, 12000×12000
 *  decoded). undefined when no first frame is found. */
async function gifSize(r: Reader, head: Buffer): Promise<Size | undefined> {
  if (head.length < 13) return undefined;
  const size = { width: head.readUInt16LE(6), height: head.readUInt16LE(8) };
  let pos = 13 + (head[10]! & 0x80 ? 3 * 2 ** ((head[10]! & 7) + 1) : 0); /* after the global colour table */
  for (let n = 0; n < 50_000; n++) {
    const b = await r.read(pos, 10);
    if (b[0] === 0x2c && b.length === 10) {
      return { width: Math.max(size.width, b.readUInt16LE(1) + b.readUInt16LE(5)), height: Math.max(size.height, b.readUInt16LE(3) + b.readUInt16LE(7)) };
    }
    if (b[0] !== 0x21) return size; /* the end, or not a block: nothing the browser would draw */
    pos += 2; /* an extension: its sub-blocks, up to the empty one */
    for (let len = 1; len > 0 && n < 50_000; n++) { len = (await r.read(pos, 1))[0] ?? 0; pos += 1 + len; }
  }
  return undefined;
}

async function imageSize(r: Reader, s: Sniffed): Promise<Size | undefined> {
  const head = await r.read(0, 64);
  switch (s.mime) {
    case 'image/png': {
      if (tag(head, 12) !== 'IHDR') return undefined;
      return { width: u32(head, 16), height: u32(head, 20) };
    }
    case 'image/gif':
      return gifSize(r, head);
    case 'image/webp': {
      const kind = tag(head, 12);
      if (head.length < 30) return undefined;
      if (kind === 'VP8X') return { width: head.readUIntLE(24, 3) + 1, height: head.readUIntLE(27, 3) + 1 };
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

/** What the file's own header says of its picture. Never throws: a file that cannot be parsed yields {} (= unknown). */
export async function probeFile(fh: fsp.FileHandle, size: number, s: Sniffed): Promise<ProbeInfo> {
  const r = new Reader(fh, size, MAX_TOTAL_READ, MAX_BOXES);
  try {
    if (s.kind === 'image') {
      const d = await imageSize(r, s);
      return d && d.width > 0 && d.height > 0 ? d : {};
    }
    switch (s.mime) {
      case 'video/mp4': case 'video/quicktime': return await isoMovie(r);
      case 'video/webm': case 'video/x-matroska': return await matroskaInfo(r);
      default: return {};
    }
  } catch {
    return {};
  }
}
