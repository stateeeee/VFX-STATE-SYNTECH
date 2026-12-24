/* VFX SYNTECH MCP — how many seconds of SOUND a file really holds, counted from its packets.
 *
 * Why: the browser decodes a soundtrack in one go (decodeAudioData cannot be stopped half way) and keeps ~384 KB per second
 * of sound for every copy, whatever the file weighs. A header that says "5 seconds" proves nothing: an hour of silence is
 * 2 MB of Opus and took Chromium from 1.3 to 5.8 GB. So the length that decides is counted here, the way the browser's own
 * demuxer reads the file: every packet × the samples its codec gives. Where a structure lies (a size past the end, garbage
 * between two parts) the count picks up at the next part that can be recognised, as the demuxer does.
 *
 * Several sound tracks: the longest one (the browser takes the first). Vorbis is exact when its block modes can be read,
 * else counted as all long blocks. A codec the browser does not decode counts for what the container claims.
 */
import type fsp from 'node:fs/promises';
import { Reader, boxAt, boxes, elements, find, float, tag, u16, u32, u64, uint, vint, type Box } from './reader.js';
import type { Sniffed } from './sniff.js';

/** more pieces than this (a day of ordinary sound) and nobody needs to know the exact length */
const MAX_PIECES = 4_000_000;
class TooMany extends Error {}
class Counter {
  private n = 0;
  tick(by = 1): void { this.n += by; if (!(this.n <= MAX_PIECES)) throw new TooMany(); }
}

type Codec = 'opus' | 'vorbis' | 'aac' | 'mpeg' | 'flac' | 'alac' | 'ac3' | 'pcm' | 'other';
interface Track {
  codec: Codec;
  rate: number;
  channels: number;
  /** pcm: bytes of one frame (all channels) */
  frame?: number;
  /** flac / alac: samples of the largest block */
  block?: number;
  /** modes: is mode i a long block? null = could not be told */
  vorbis?: { short: number; long: number; modes: boolean[] | null };
  /** seconds, as the container claims */
  claims?: number;
}

/** what is remembered of a track's packets; it turns into seconds once the codec is known */
class Packets {
  n = 0;
  bytes = 0;
  /** samples at 48 kHz, if these are Opus packets */
  opus = 0;
  /** packets by their first byte (Vorbis: it names the block mode) */
  readonly first = new Float64Array(256);
  /** the start of the first packet (MPEG audio: its real sample rate) */
  head: Buffer | null = null;
  add(start: Buffer, bytes: number): void {
    this.n++;
    this.bytes += bytes;
    this.first[start[0] ?? 0]!++;
    this.opus += opusSamples(start[0] ?? 0, start[1] ?? 0);
    this.head ??= Buffer.from(start.subarray(0, 4));
  }
  /** `n` packets whose own first bytes are not looked at (Matroska lacing): counted at their longest */
  addBlind(n: number, bytes: number): void { this.n += n; this.bytes += bytes; this.opus += n * 5760; }
}

function secondsOf(t: Track, p: Packets): number {
  const rate = Math.max(t.rate || 48_000, 3000); /* the browser refuses less than 3 kHz */
  let s: number;
  switch (t.codec) {
    case 'opus': s = p.opus / 48_000; break;
    case 'aac': s = (p.n * 1024) / rate; break;
    case 'ac3': s = (p.n * 1536) / rate; break;
    case 'flac': case 'alac': s = (p.n * (t.block || 65_535)) / rate; break;
    case 'pcm': s = p.bytes / (t.frame || 1) / rate; break;
    case 'mpeg': { const f = p.head && mpegFrame(p.head, 0); s = p.n * (f ? f.samples / f.rate : 1152 / rate); break; }
    case 'vorbis': s = vorbisSamples(t, p) / rate; break;
    default: s = t.claims ?? 0;
  }
  return s * Math.max(1, t.channels / 8); /* memory goes with the channels too: beyond 7.1 they weigh */
}

/* ---------------- codecs ---------------- */

/** RFC 6716 §3.1: the first byte(s) of an Opus packet → samples at 48 kHz (120 ms at most) */
function opusSamples(toc: number, second: number): number {
  const c = toc >> 3;
  const frame = c < 12 ? [480, 960, 1920, 2880][c & 3]! : c < 16 ? [480, 960][c & 1]! : [120, 240, 480, 960][c & 3]!;
  return Math.min(5760, frame * ((toc & 3) === 0 ? 1 : (toc & 3) === 3 ? second & 0x3f : 2));
}

const KBPS = {
  v1l1: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  v1l2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  v1l3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  v2l1: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  v2l23: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const MPEG_RATES: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

/** the MPEG audio frame whose header is at b[o]: its bytes, samples and sample rate; null = not a header */
function mpegFrame(b: Buffer, o: number): { bytes: number; samples: number; rate: number } | null {
  if (o + 4 > b.length || b[o] !== 0xff || (b[o + 1]! & 0xe0) !== 0xe0) return null;
  const ver = (b[o + 1]! >> 3) & 3; /* 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5, 1 reserved */
  const layer = 4 - ((b[o + 1]! >> 1) & 3); /* 4 = reserved */
  const kb = b[o + 2]! >> 4, sr = (b[o + 2]! >> 2) & 3, pad = (b[o + 2]! >> 1) & 1;
  if (ver === 1 || layer === 4 || kb === 0 || kb === 15 || sr === 3) return null;
  const v1 = ver === 3;
  const table = layer === 1 ? (v1 ? KBPS.v1l1 : KBPS.v2l1) : v1 ? (layer === 2 ? KBPS.v1l2 : KBPS.v1l3) : KBPS.v2l23;
  const bps = table[kb]! * 1000, rate = MPEG_RATES[ver]![sr]!;
  const samples = layer === 1 ? 384 : layer === 3 && !v1 ? 576 : 1152;
  return { samples, rate, bytes: layer === 1 ? (Math.floor((12 * bps) / rate) + pad) * 4 : Math.floor(((samples / 8) * bps) / rate) + pad };
}

const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
/** the core sample rate of an AudioSpecificConfig (what the decoder obeys; the container may say otherwise); 0 = unreadable */
function aacRate(asc: Buffer): number {
  let at = 0;
  const bits = (n: number) => { let v = 0; for (; n > 0; n--, at++) v = v * 2 + (((asc[at >> 3] ?? 0) >> (7 - (at & 7))) & 1); return v; };
  if (asc.length < 2) return 0;
  if (bits(5) === 31) bits(6);
  const i = bits(4);
  return i === 15 ? bits(24) : AAC_RATES[i] ?? 0;
}

/** Vorbis: which modes are long blocks, read from the END of the setup header (the variable parts before the modes are not
 *  parsed: the method of ffmpeg's vorbis_parser). null = could not be told. */
function vorbisModes(setup: Buffer): boolean[] | null {
  const n = setup.length * 8;
  const bit = (i: number) => (setup[setup.length - 1 - (i >> 3)]! >> (7 - (i & 7))) & 1;
  const bits = (i: number, len: number) => { let v = 0; for (let k = 0; k < len; k++) v = v * 2 + bit(i + k); return v; };
  let at = 0;
  while (n - at > 97 && !bit(at)) at++;
  if (n - at <= 97) return null;
  const start = ++at; /* after the framing bit */
  let count = 0, found = 0;
  while (n - at >= 97 && count < 64 && bits(at, 8) <= 63 && !bits(at + 8, 16) && !bits(at + 24, 16)) {
    at += 41;
    if (bits(at, 6) + 1 === ++count) found = count;
  }
  if (!found) return null;
  return Array.from({ length: found }, (_, i) => bit(start + (found - 1 - i) * 41 + 40) === 1);
}

/** a Vorbis track from its identification header (at b[o]) and its setup header */
function vorbisTrack(b: Buffer, o: number, setup: Buffer | null): Track {
  const sizes = b[o + 28] ?? 0xdd;
  return {
    codec: 'vorbis', channels: b[o + 11] ?? 2, rate: o + 16 <= b.length ? b.readUInt32LE(o + 12) : 0,
    vorbis: { short: 1 << (sizes & 15), long: 1 << (sizes >> 4), modes: setup ? vorbisModes(setup) : null },
  };
}

/** each packet gives half its block. A setup header made to mislead vorbisModes gains a factor of two at most. */
function vorbisSamples(t: Track, p: Packets): number {
  const v = t.vorbis!;
  const most = (p.n * v.long) / 2;
  if (!v.modes) return most;
  const mask = (1 << (32 - Math.clz32(v.modes.length - 1))) - 1;
  let sum = 0, seen = 0;
  p.first.forEach((n, b) => {
    seen += n;
    if (!(b & 1)) sum += (n * ((v.modes![(b >> 1) & mask] ?? true) ? v.long : v.short)) / 2; /* odd = a header packet */
  });
  return Math.max(sum + ((p.n - seen) * v.long) / 2, most / 2);
}

/** STREAMINFO (34 bytes at b[o]) */
function flacTrack(b: Buffer, o: number): Track {
  if (o < 0 || o + 34 > b.length) return { codec: 'flac', rate: 0, channels: 2 };
  return { codec: 'flac', block: u16(b, o + 2), rate: (b[o + 10]! << 12) | (b[o + 11]! << 4) | (b[o + 12]! >> 4), channels: ((b[o + 12]! >> 1) & 7) + 1 };
}

const CRC8 = Uint8Array.from({ length: 256 }, (_, i) => { for (let k = 0; k < 8; k++) i = i & 0x80 ? (i << 1) ^ 0x07 : i << 1; return i & 0xff; });
/** the samples of the FLAC frame whose header is at b[o] (checked by its CRC); 0 = not a header */
function flacFrame(b: Buffer, o: number): number {
  const size = b[o + 2]! >> 4, rate = b[o + 2]! & 15, u = b[o + 4]!;
  if (size === 0 || rate === 15 || b[o + 3]! >> 4 > 10 || (b[o + 3]! & 1)) return 0;
  let p = o + 5; /* the frame / sample number: a UTF-8 style number of 1 to 7 bytes */
  if (u & 0x80) { if (!(u & 0x40) || u === 0xff) return 0; for (let m = 0x40; u & m; m >>= 1) p++; }
  let samples = size === 1 ? 192 : size < 6 ? 576 << (size - 2) : 256 << (size - 8);
  if (size === 6) samples = (b[p++] ?? 0) + 1; else if (size === 7) { samples = u16(b, p) + 1; p += 2; }
  p += rate === 12 ? 1 : rate > 12 ? 2 : 0;
  if (p >= b.length) return 0;
  let crc = 0;
  for (let k = o; k < p; k++) crc = CRC8[crc ^ b[k]!]!;
  return crc === b[p] ? samples : 0;
}

/* ---------------- plain sound files ---------------- */

async function wav(r: Reader, c: Counter): Promise<number> {
  let t: Track | null = null, mpegInside = false;
  for (let pos = 12; pos + 8 <= r.size;) {
    c.tick();
    const h = await r.read(pos, 48);
    const size = h.readUInt32LE(4);
    if (tag(h, 0) === 'fmt ' && h.length >= 24) {
      let code = h.readUInt16LE(8);
      if (code === 0xfffe && h.length >= 34) code = h.readUInt16LE(32); /* "extensible": the format is in the sub-format id */
      const channels = h.readUInt16LE(10) || 1, bits = h.readUInt16LE(22);
      mpegInside = code === 0x55 || code === 0x50;
      const plain = code === 1 || code === 3 || code === 6 || code === 7;
      t = { codec: plain ? 'pcm' : 'other', channels, rate: h.readUInt32LE(12), frame: channels * Math.max(1, Math.ceil(bits / 8)) };
    } else if (tag(h, 0) === 'data') {
      /* everything up to the end of the file: a demuxer goes on to further data chunks, and the size here can say anything */
      if (mpegInside) return mpeg(r, pos + 8, c);
      if (!t) return 0;
      const p = new Packets();
      p.bytes = r.size - (pos + 8);
      return secondsOf(t, p);
    }
    pos += 8 + size + (size & 1);
  }
  return 0;
}

async function mpeg(r: Reader, pos: number, c: Counter): Promise<number> {
  let seconds = 0;
  for (;;) {
    const b = await r.ahead(pos);
    let i = 0;
    while (i + 4 <= b.length) {
      c.tick();
      const f = mpegFrame(b, i);
      if (f) { seconds += f.samples / f.rate; i += f.bytes; continue; }
      const next = b.indexOf(0xff, i + 1); /* lost: on to the next byte that can start a frame */
      i = next < 0 ? b.length : next;
    }
    if (pos + b.length >= r.size) return seconds;
    pos += i;
  }
}

const FLAC_SYNC = [Buffer.from([0xff, 0xf8]), Buffer.from([0xff, 0xf9])];
async function flac(r: Reader, start: number, c: Counter): Promise<number> {
  const t = flacTrack(await r.read(start, 42), 8);
  let samples = 0;
  for (let pos = start + 42; pos + 6 <= r.size;) {
    const b = await r.ahead(pos);
    const last = pos + b.length >= r.size;
    const end = last ? b.length - 5 : b.length - 16; /* a header is at most 16 bytes: those on the edge belong to the next window */
    for (const sync of FLAC_SYNC) for (let i = b.indexOf(sync); i >= 0 && i < end; i = b.indexOf(sync, i + 1)) { c.tick(); samples += flacFrame(b, i); }
    pos += last ? b.length : end;
  }
  return samples / Math.max(t.rate || 44_100, 3000);
}

async function mp3OrTagged(r: Reader, c: Counter): Promise<number> {
  /* ID3v2 tags come first (sometimes several) and any sound file can carry one: the demuxer skips them and looks again */
  let pos = 0;
  for (let k = 0; k < 16; k++) {
    const h = await r.read(pos, 10);
    if (h.length < 10 || h.toString('latin1', 0, 3) !== 'ID3') break;
    pos += 10 + (((h[6]! & 0x7f) << 21) | ((h[7]! & 0x7f) << 14) | ((h[8]! & 0x7f) << 7) | (h[9]! & 0x7f)) + (h[5]! & 0x10 ? 10 : 0);
  }
  const what = tag(await r.read(pos, 4), 0);
  if (what === 'fLaC') return flac(r, pos, c);
  if (pos > 0 && ['OggS', 'RIFF', '\x1aE\xdf\xa3'].includes(what)) throw new Error('another container behind an ID3 tag');
  return mpeg(r, pos, c);
}

const OGGS = Buffer.from('OggS');
async function ogg(r: Reader, c: Counter): Promise<number> {
  /** seen: packets started; open: the last one goes on in the next page; heads: the 1st and the 3rd packet, whole */
  interface Stream { packets: Packets; seen: number; open: boolean; heads: Buffer[] }
  const streams = new Map<number, Stream>();
  for (let pos = 0; ;) {
    const h = await r.read(pos, 27 + 255);
    if (h.length < 27) break;
    c.tick();
    if (tag(h, 0) !== 'OggS') { pos = await r.find(OGGS, pos + 1); if (pos < 0) break; continue; }
    const serial = h.readUInt32LE(14), segments = Math.min(h[26]!, h.length - 27);
    let s = streams.get(serial);
    if (!s) {
      if (streams.size >= 1000) throw new TooMany();
      streams.set(serial, s = { packets: new Packets(), seen: 0, open: false, heads: [] });
    }
    if (!(h[5]! & 1)) s.open = false; /* this page does not continue the packet of the last one */
    let at = pos + 27 + segments;
    for (let i = 0, len = 0; i < segments; i++) {
      len += h[27 + i]!;
      if (h[27 + i] === 255 && i < segments - 1) continue;
      c.tick();
      if (!s.open) s.seen++;
      const k = s.seen - 1;
      if (k === 0 || k === 2) { /* the codec's own header, and the Vorbis setup (the 2nd packet is only names and cover art) */
        const had = s.open ? s.heads[k] : undefined;
        if ((had?.length ?? 0) < 1 << 20) s.heads[k] = Buffer.concat([had ?? Buffer.alloc(0), await r.read(at, len)]);
      }
      if (!s.open && k > 0) s.packets.add(await r.read(at, 4), len);
      s.open = h[27 + i] === 255;
      at += len;
      len = 0;
    }
    pos = at;
  }
  /* streams one after the other (a "chained" file) are all played: they add up */
  let total = 0;
  for (const s of streams.values()) {
    const id = s.heads[0] ?? Buffer.alloc(0);
    let t: Track | null = null;
    if (id.toString('latin1', 0, 8) === 'OpusHead') t = { codec: 'opus', rate: 48_000, channels: id[9] ?? 2 };
    else if (id.toString('latin1', 0, 7) === '\x01vorbis') t = vorbisTrack(id, 0, s.heads[2] ?? null);
    else if (id.toString('latin1', 1, 5) === 'FLAC') t = flacTrack(id, 17);
    if (t) total += secondsOf(t, s.packets);
  }
  return total;
}

/* ---------------- WebM / Matroska ---------------- */

const CLUSTER = Buffer.from([0x1f, 0x43, 0xb6, 0x75]);
const ID = { segment: 0x18538067, cluster: 0x1f43b675, tracks: 0x1654ae6b, group: 0xa0, block: 0xa1, simple: 0xa3 };

/** packed: the blocks went through a further step (compression, removed first bytes), so they do not start as the codec's */
interface MkvTrack { number: number; track: Track; packed: boolean }

function matroskaTrack(b: Buffer, from: number, to: number): MkvTrack | null {
  const kids = elements(b, from, to);
  const get = (id: number) => kids.find((e) => e.id === id);
  if (uint(b, get(0x83)) !== 2) return null; /* not a sound track */
  const codecId = get(0x86), priv = get(0x63a2), audio = get(0xe1);
  const name = codecId ? b.toString('latin1', codecId.data, codecId.end).replace(/\0+$/, '') : '';
  const p = priv ? b.subarray(priv.data, priv.end) : Buffer.alloc(0);
  const ak = audio ? elements(b, audio.data, audio.end) : [];
  const rate = float(b, ak.find((e) => e.id === 0xb5)) || 8000, channels = uint(b, ak.find((e) => e.id === 0x9f)) || 1;
  const bits = uint(b, ak.find((e) => e.id === 0x6264));
  let track: Track = { codec: 'other', rate, channels };
  if (name === 'A_OPUS') track = { codec: 'opus', rate, channels: Math.max(channels, p.toString('latin1', 0, 8) === 'OpusHead' ? p[9] ?? 1 : 1) };
  else if (name === 'A_VORBIS') {
    const id = p.indexOf('\x01vorbis', 0, 'latin1'), setup = p.lastIndexOf('\x05vorbis', undefined, 'latin1');
    track = id >= 0 ? vorbisTrack(p, id, setup >= 0 ? p.subarray(setup) : null) : { codec: 'vorbis', rate, channels, vorbis: { short: 8192, long: 8192, modes: null } };
  } else if (name.startsWith('A_AAC')) track = { codec: 'aac', rate: aacRate(p) || rate, channels };
  else if (name.startsWith('A_MPEG/L')) track = { codec: 'mpeg', rate, channels };
  else if (name === 'A_FLAC') track = flacTrack(p, p.toString('latin1', 0, 4) === 'fLaC' ? 8 : 0);
  else if (name.startsWith('A_PCM')) track = { codec: 'pcm', rate, channels, frame: channels * Math.max(1, Math.ceil(bits / 8)) };
  else if (name === 'A_AC3' || name === 'A_EAC3') track = { codec: 'ac3', rate, channels };
  return { number: uint(b, get(0xd7)), track, packed: !!get(0x6d80) };
}

async function matroska(r: Reader, c: Counter): Promise<number> {
  const tracks = new Map<number, MkvTrack>();
  const packets = new Map<number, Packets>();
  let clusterEnd = Infinity;
  for (let pos = 0; pos + 2 <= r.size;) {
    c.tick();
    if (pos >= clusterEnd) clusterEnd = Infinity;
    const h = await r.read(pos, 32);
    const id = vint(h, 0, true), size = id && vint(h, id.len, false);
    const enter = !!id && (id.value === ID.segment || id.value === ID.cluster || id.value === ID.group); /* walked into, whatever its size says */
    const data = id && size ? pos + id.len + size.len : 0;
    const end = size ? (size.unknown ? Infinity : data + size.value) : 0;
    if (!id || !size || id.len > 4 || (!enter && (end > r.size || end > clusterEnd))) {
      /* not an element, or one that runs out of its parent: on to the next cluster, like the demuxer */
      pos = await r.find(CLUSTER, pos + 1);
      if (pos < 0) break;
      clusterEnd = Infinity;
      continue;
    }
    if (enter) {
      if (id.value === ID.cluster) clusterEnd = end;
      pos = data;
      continue;
    }
    if (id.value === ID.tracks) {
      const b = await r.read(data, Math.min(end - data, 4 << 20));
      for (const e of elements(b)) {
        const t = e.id === 0xae ? matroskaTrack(b, e.data, e.end) : null;
        if (t && !tracks.has(t.number)) tracks.set(t.number, t);
      }
    } else if (id.value === ID.simple || id.value === ID.block) {
      /* track number, 2 bytes of time, flags, [how many frames are laced], the frame(s) */
      const o = data - pos, n = vint(h, o, false);
      if (n) {
        let p = packets.get(n.value);
        if (!p) { if (packets.size >= 1000) throw new TooMany(); packets.set(n.value, p = new Packets()); }
        const body = o + n.len + 3;
        if ((h[body - 1]! >> 1) & 3) { const k = (h[body] ?? 0) + 1; c.tick(k); p.addBlind(k, Math.max(0, end - pos - body - 1)); }
        else p.add(h.subarray(body), Math.max(0, end - pos - body));
      }
    }
    pos = end;
  }
  let most = 0;
  for (const [n, t] of tracks) {
    const p = packets.get(n);
    if (!p) continue;
    if (t.packed && ['opus', 'vorbis', 'pcm'].includes(t.track.codec)) throw new Error('packed sound track');
    most = Math.max(most, secondsOf(t.track, p));
  }
  return most;
}

/* ---------------- MP4 / MOV / M4A ---------------- */

/** size: the default sample size of a fragment (trex) */
interface IsoTrack { track: Track; packets: Packets; size: number }

/** an `esds` descriptor (b[o] = its first byte): the codec's object type and, for AAC, the decoder's sample rate */
function esds(b: Buffer, o: number): { object: number; rate: number } {
  const body = (p: number) => { for (let k = 0; k < 4 && (b[p] ?? 0) & 0x80; k++) p++; return p + 1; }; /* skips a descriptor's length */
  if (b[o] !== 3) return { object: 0, rate: 0 };
  let p = body(o + 1);
  const flags = b[p + 2] ?? 0;
  p += 3 + (flags & 0x80 ? 2 : 0);
  if (flags & 0x40) p += 1 + (b[p] ?? 0);
  if (flags & 0x20) p += 2;
  if (b[p] !== 4) return { object: 0, rate: 0 };
  p = body(p + 1);
  const object = b[p] ?? 0;
  p += 13;
  return { object, rate: b[p] === 5 ? aacRate(b.subarray(body(p + 1))) : 0 };
}

const ISO_PCM = ['sowt', 'twos', 'raw ', 'NONE', 'in24', 'in32', 'fl32', 'fl64', 'lpcm', 'ulaw', 'alaw', 'ipcm', 'fpcm'];
/** the first sample entry of a sound track's `stsd` (b = the box's payload) */
function isoCodec(b: Buffer, claims: number): Track {
  const e = 8, name = tag(b, e + 4);
  const v2 = u16(b, e + 16) === 2 && b.length >= e + 52; /* QuickTime's second layout */
  const rate = v2 ? b.readDoubleBE(e + 40) : u32(b, e + 32) / 65536;
  const base = { rate: rate > 0 ? rate : 0, channels: (v2 ? u32(b, e + 48) : u16(b, e + 24)) || 2, claims };
  /* payload of an inner box. The name alone is not enough: in a .mov, `frma` holds the codec's name as its value, so the size in front must fit too */
  const at = (what: string) => {
    for (let i = b.indexOf(what, e + 8, 'latin1'); i >= 0; i = b.indexOf(what, i + 1, 'latin1')) {
      const size = u32(b, i - 4);
      if (size >= 8 && i - 4 + size <= b.length) return i + 4;
    }
    return -1;
  };
  if (name === 'mp4a') {
    const o = at('esds'), d = o < 0 ? { object: 0, rate: 0 } : esds(b, o + 4);
    if (d.object === 0x69 || d.object === 0x6b) return { ...base, codec: 'mpeg' };
    if (d.object === 0xa5 || d.object === 0xa6) return { ...base, codec: 'ac3' };
    if (d.object === 0xdd) return { ...base, codec: 'vorbis', vorbis: { short: 8192, long: 8192, modes: null } };
    return { ...base, codec: 'aac', rate: d.rate || base.rate };
  }
  if (name === 'Opus') { const o = at('dOps'); return { ...base, codec: 'opus', channels: o < 0 ? base.channels : b[o + 1] || 2 }; }
  if (name === 'fLaC') { const o = at('dfLa'); return flacTrack(b, o < 0 ? -1 : o + 8); }
  if (name === 'alac') { const o = at('alac'); return { ...base, codec: 'alac', block: Math.min(65_535, (o < 0 ? 0 : u32(b, o + 4)) || 4096) }; }
  if (['.mp3', '.mp2', '.mp1', 'ms\0U', 'ms\0P'].includes(name)) return { ...base, codec: 'mpeg' };
  if (['ac-3', 'ec-3', 'sac3'].includes(name)) return { ...base, codec: 'ac3' };
  if (ISO_PCM.includes(name)) return { ...base, codec: 'pcm', frame: 1 }; /* one entry of the table = one frame */
  return { ...base, codec: 'other' };
}

/** counts the track's samples from its tables; an Opus packet is looked at one by one (its length is in its first byte) */
async function isoSamples(r: Reader, c: Counter, stbl: Box[], t: IsoTrack): Promise<void> {
  const sz = find(stbl, 'stsz') ?? find(stbl, 'stz2'), co = find(stbl, 'stco') ?? find(stbl, 'co64'), sc = find(stbl, 'stsc');
  if (!sz || !co) return;
  const head = await r.read(sz.data, 12);
  const count = u32(head, 8) || 0, same = sz.type === 'stsz' ? u32(head, 4) || 0 : 0;
  const chunks = u32(await r.read(co.data, 8), 4) || 0;
  const wide = co.type === 'co64' ? 8 : 4;
  const offset = (b: Buffer, i: number) => (wide === 8 ? u64(b, i * 8) : u32(b, i * 4));
  if (t.track.codec !== 'opus' && t.track.codec !== 'pcm') {
    t.packets.n += count;
    if (count && t.track.codec === 'mpeg') t.packets.head = Buffer.from(await r.read(offset(await r.read(co.data + 8, 8), 0), 4));
    return;
  }
  /* samples per chunk, in runs */
  const runs: { first: number; per: number }[] = [];
  if (sc) {
    const n = Math.min(u32(await r.read(sc.data, 8), 4) || 0, Math.floor((sc.end - sc.data - 8) / 12));
    c.tick(n);
    const b = await r.read(sc.data + 8, n * 12);
    for (let i = 0; i + 12 <= b.length; i += 12) runs.push({ first: u32(b, i), per: u32(b, i + 4) });
  }
  if (t.track.codec === 'pcm') { /* read by chunks, not by samples: the larger of the two counts */
    let frames = 0;
    runs.forEach((x, i) => { frames += Math.max(0, (runs[i + 1]?.first ?? chunks + 1) - x.first) * x.per; });
    t.packets.bytes += Math.max(count, frames);
    return;
  }
  if (!runs.length || !count) return;
  c.tick(count + chunks);
  const sizes = !same && sz.type === 'stsz' ? await r.read(sz.data + 12, count * 4) : null;
  const offsets = await r.read(co.data + 8, chunks * wide);
  for (let i = 0, k = 0, chunk = 0; chunk < chunks && i < count; chunk++) {
    while (k + 1 < runs.length && chunk + 1 >= runs[k + 1]!.first) k++;
    let at = offset(offsets, chunk);
    for (let j = 0; j < runs[k]!.per && i < count; j++, i++) {
      const size = same || (sizes && u32(sizes, i * 4)) || 0;
      t.packets.add(await r.read(at, 4), size);
      at += size;
    }
  }
}

async function isoTracks(r: Reader, c: Counter, moov: Box): Promise<Map<number, IsoTrack>> {
  const out = new Map<number, IsoTrack>();
  const kids = await boxes(r, moov.data, moov.end);
  if (find(kids, 'cmov')) throw new Error('packed movie header');
  for (const trak of kids.filter((k) => k.type === 'trak')) {
    const tk = await boxes(r, trak.data, trak.end);
    const mdia = find(tk, 'mdia'), tkhd = find(tk, 'tkhd');
    if (!mdia || !tkhd) continue;
    const md = await boxes(r, mdia.data, mdia.end);
    const hdlr = find(md, 'hdlr'), mdhd = find(md, 'mdhd'), minf = find(md, 'minf');
    if (!hdlr || !minf || tag(await r.read(hdlr.data, 12), 8) !== 'soun') continue;
    const stblBox = find(await boxes(r, minf.data, minf.end), 'stbl');
    const stbl = stblBox ? await boxes(r, stblBox.data, stblBox.end) : [];
    const stsd = find(stbl, 'stsd');
    if (!stsd) continue;
    if (out.size >= 100) throw new TooMany();
    const head = await r.read(tkhd.data, 24), number = u32(head, head[0] === 1 ? 20 : 12);
    const m = mdhd ? await r.read(mdhd.data, 32) : Buffer.alloc(0);
    const claims = m[0] === 1 ? u64(m, 24) / u32(m, 20) : u32(m, 16) / u32(m, 12);
    const codec = isoCodec(await r.read(stsd.data, Math.min(stsd.end - stsd.data, 64 * 1024)), Number.isFinite(claims) ? claims : 0);
    const t: IsoTrack = { track: codec, packets: new Packets(), size: 0 };
    await isoSamples(r, c, stbl, t);
    out.set(number, t);
  }
  const mvex = find(kids, 'mvex');
  for (const x of mvex ? await boxes(r, mvex.data, mvex.end) : []) {
    if (x.type !== 'trex') continue;
    const d = await r.read(x.data, 24), t = out.get(u32(d, 4));
    if (t) t.size = u32(d, 16) || 0;
  }
  return out;
}

/** one `moof`: the samples its runs add */
async function isoFragment(r: Reader, c: Counter, moof: Box, tracks: Map<number, IsoTrack>): Promise<void> {
  for (const traf of (await boxes(r, moof.data, moof.end)).filter((b) => b.type === 'traf')) {
    const kids = await boxes(r, traf.data, traf.end);
    const tfhd = find(kids, 'tfhd');
    const h = tfhd ? await r.read(tfhd.data, 32) : Buffer.alloc(0);
    const t = tracks.get(u32(h, 4));
    if (!t) continue;
    const flags = u32(h, 0);
    let o = 8, base = moof.start, same = t.size;
    if (flags & 0x1) { base = u64(h, o); o += 8; }
    if (flags & 0x2) o += 4;
    if (flags & 0x8) o += 4;
    if (flags & 0x10) same = u32(h, o) || 0;
    let at = base;
    for (const trun of kids.filter((b) => b.type === 'trun')) {
      const d = await r.read(trun.data, 16);
      const f = u32(d, 0), count = u32(d, 4) || 0;
      c.tick(count);
      if (t.track.codec !== 'opus') { t.packets.n += count; t.packets.bytes += count; continue; }
      let p = 8;
      if (f & 0x1) { at = base + (p + 4 <= d.length ? d.readInt32BE(p) : 0); p += 4; } /* else: right after the last run */
      if (f & 0x4) p += 4;
      const step = 4 * [0x100, 0x200, 0x400, 0x800].filter((x) => f & x).length;
      const table = step ? await r.read(trun.data + p, Math.min(count * step, trun.end - trun.data - p)) : Buffer.alloc(0);
      for (let i = 0; i < count; i++) {
        const size = f & 0x200 ? u32(table, i * step + (f & 0x100 ? 4 : 0)) || 0 : same;
        t.packets.add(await r.read(at, 4), size);
        at += size;
      }
    }
  }
}

async function iso(r: Reader, c: Counter): Promise<number> {
  let tracks: Map<number, IsoTrack> | null = null;
  for (let pos = 0; ;) {
    const b = await boxAt(r, pos, r.size);
    if (!b) break;
    c.tick();
    if (b.type === 'moov' && !tracks) tracks = await isoTracks(r, c, b);
    else if (b.type === 'moof' && tracks) await isoFragment(r, c, b, tracks);
    pos = b.end;
  }
  let most = 0;
  for (const t of tracks?.values() ?? []) most = Math.max(most, secondsOf(t.track, t.packets));
  return most;
}

/** Seconds of sound in the file. 0 = none the browser could decode; Infinity = more pieces than worth counting;
 *  undefined = it could not be read. Never throws. */
export async function soundSeconds(fh: fsp.FileHandle, size: number, s: Sniffed): Promise<number | undefined> {
  const r = new Reader(fh, size, 4 * size + 64 * 1024 * 1024, MAX_PIECES, true);
  const c = new Counter();
  try {
    switch (s.mime) {
      case 'video/mp4': case 'video/quicktime': case 'audio/mp4': return await iso(r, c);
      case 'video/webm': case 'video/x-matroska': return await matroska(r, c);
      case 'audio/wav': return await wav(r, c);
      case 'audio/flac': return await flac(r, 0, c);
      case 'audio/ogg': return await ogg(r, c);
      case 'audio/mpeg': return await mp3OrTagged(r, c);
      default: return 0;
    }
  } catch (e) {
    return e instanceof TooMany ? Infinity : undefined;
  }
}
