/* The length of the SOUND in a file is counted from its packets (src/media/soundlength.ts): headers that lie change nothing,
 * and on ordinary files (made with ffmpeg when it is installed) the count is the real length. No browser needed. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { describeMedia, reads } from '../src/media/store.js';
import { PathDenied } from '../src/security/paths.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vfx-mcp-sound-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const put = (buf: Buffer, ext: string): string => { const f = path.join(tmp, `f${n++}.${ext}`); fs.writeFileSync(f, buf); return f; };
const describe = (f: string) => describeMedia(f, fs.statSync(f).size, path.basename(f));
const near = (a: number | undefined, b: number, by: number, what: string) => assert.ok(a !== undefined && Math.abs(a - b) <= by, `${what}: ${a} instead of ${b}`);

const be = (v: number, bytes: number) => { const b = Buffer.alloc(bytes); b.writeUIntBE(v, 0, bytes); return b; };
const HOUR = 3600;
/** one 20 ms Opus packet of silence */
const OPUS_20MS = Buffer.from([0xf8, 0xff, 0xfe]);

/* ---------- WebM ---------- */
const el = (id: string, ...payload: Buffer[]) => { const p = Buffer.concat(payload); return Buffer.concat([Buffer.from(id, 'hex'), Buffer.from([0x08]), be(p.length, 4), p]); };
const open = (id: string) => Buffer.concat([Buffer.from(id, 'hex'), Buffer.from([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff])]); /* unknown size, as recorders write it */
const f64 = (v: number) => { const b = Buffer.alloc(8); b.writeDoubleBE(v); return b; };
const opusHead = Buffer.concat([Buffer.from('OpusHead'), Buffer.from([1, 2, 0x38, 1, 0x80, 0xbb, 0, 0, 0, 0, 0])]);
const EBML = el('1a45dfa3', el('4282', Buffer.from('webm')));
const TRACKS = el('1654ae6b', el('ae', el('d7', be(1, 1)), el('83', be(2, 1)), el('86', Buffer.from('A_OPUS')), el('63a2', opusHead), el('e1', el('b5', f64(48000)), el('9f', be(2, 1)))));
const info = (ms: number) => el('1549a966', el('2ad7b1', be(1_000_000, 3)), el('4489', f64(ms)));
/** the blocks of `count` packets, all at time 0 (a clock that lies too) */
const blocks = (count: number) => Buffer.alloc(count * 9, Buffer.concat([Buffer.from([0xa3, 0x80 | 7, 0x81, 0, 0, 0x80]), OPUS_20MS]));
const cluster = (...b: Buffer[]) => { const p = Buffer.concat([el('e7', be(0, 1)), ...b]); return Buffer.concat([Buffer.from('1f43b675', 'hex'), Buffer.from([0x08]), be(p.length, 4), p]); };

test('WebM: an hour of Opus behind a header that says 5 seconds, or nothing, is counted as an hour', async () => {
  const hour = HOUR * 50;
  const files = {
    'says 5 s': [EBML, open('18538067'), info(5000), TRACKS, cluster(blocks(hour))],
    'says nothing, open clusters': [EBML, open('18538067'), TRACKS, open('1f43b675'), blocks(hour / 2), open('1f43b675'), blocks(hour / 2)],
    'garbage between two clusters': [EBML, open('18538067'), info(5000), TRACKS, cluster(blocks(10)), Buffer.alloc(300, 0), cluster(blocks(hour))],
    'an element that runs past its cluster': [EBML, open('18538067'), info(5000), TRACKS, cluster(blocks(10), Buffer.from([0xec, 0x08, 0x7f, 0xff, 0xff, 0xff])), cluster(blocks(hour))],
  };
  for (const [what, parts] of Object.entries(files)) near((await describe(put(Buffer.concat(parts), 'webm'))).sound, HOUR, 2, what);
  /* laced blocks: 256 packets in one block, counted at their longest */
  const laced = Buffer.concat([Buffer.from([0xa3, 0x80 | 6, 0x81, 0, 0, 0x84, 0xff, 0xf8])]);
  assert.ok((await describe(put(Buffer.concat([EBML, open('18538067'), info(5000), TRACKS, open('1f43b675'), ...Array(200).fill(laced)]), 'webm'))).sound! > HOUR);
});

/* ---------- MP4 ---------- */
const box = (type: string, ...payload: Buffer[]) => { const p = Buffer.concat(payload); return Buffer.concat([be(8 + p.length, 4), Buffer.from(type, 'latin1'), p]); };
const z = (k: number) => Buffer.alloc(k);
const entry = (type: string, rate: number, ...inner: Buffer[]) => box(type, z(6), be(1, 2), z(8), be(2, 2), be(16, 2), z(4), be(rate, 2), z(2), ...inner);
/** AAC, 8 kHz in the decoder's own configuration while the container says 48 kHz */
const AAC_8K = box('esds', z(4), Buffer.from([3, 25, 0, 0, 0, 4, 17, 0x40, 0x15]), z(11), Buffer.from([5, 2, (2 << 3) | (11 >> 1), ((11 & 1) << 7) | (2 << 3)]));
function mp4(sampleEntry: Buffer, tables: Buffer[], extra: Buffer[] = [], moovExtra: Buffer[] = []): Buffer {
  const trak = box('trak', box('tkhd', z(12), be(1, 4), z(68)), box('mdia', box('mdhd', z(12), be(1000, 4), be(5000, 4), z(4)), box('hdlr', z(8), Buffer.from('soun'), z(13)),
    box('minf', box('stbl', box('stsd', z(4), be(1, 4), sampleEntry), ...tables))));
  return Buffer.concat([box('ftyp', Buffer.from('isom'), z(4), Buffer.from('isom')), box('moov', box('mvhd', z(12), be(1000, 4), be(5000, 4), z(80)), trak, ...moovExtra), ...extra]);
}
const stsz = (size: number, count: number) => box('stsz', z(4), be(size, 4), be(count, 4));
const stco = (...at: number[]) => box('stco', z(4), be(at.length, 4), ...at.map((v) => be(v, 4)));
const stsc = (per: number) => box('stsc', z(4), be(1, 4), be(1, 4), be(per, 4), be(1, 4));

test('MP4: the sample tables and the packets decide, not the 5 seconds of the header', async () => {
  const aac = HOUR * 8000 / 1024;
  near((await describe(put(mp4(entry('mp4a', 48000, AAC_8K), [stsz(4, aac), stsc(aac), stco(100)]), 'mp4'))).sound, HOUR, 2, 'AAC at the decoder\'s own rate');
  /* PCM is read by chunks: many chunks may point at the same bytes */
  near((await describe(put(mp4(entry('sowt', 48000), [stsz(4, 48000), stsc(48000), stco(...Array(HOUR).fill(100))]), 'mov'))).sound, HOUR, 2, 'PCM by chunks');
  /* Opus: the length of a packet is inside the packet */
  const count = HOUR / 0.12, packets = Buffer.alloc(count * 3, Buffer.from([0xfb, 6, 0xff])); /* 6 frames of 20 ms */
  const build = (at: number) => mp4(entry('Opus', 48000, box('dOps', Buffer.from([0, 2]), z(9))), [stsz(3, count), stsc(count), stco(at)], [box('mdat', packets)]);
  near((await describe(put(build(build(0).length - packets.length), 'mp4'))).sound, HOUR, 2, 'Opus');
  /* fragments: the tables are empty, every fragment adds its own */
  const moof = (k: number) => box('moof', box('mfhd', z(8)), box('traf', box('tfhd', be(0x020000, 4), be(1, 4)), box('trun', z(4), be(k, 4))));
  const frag = mp4(entry('mp4a', 48000, AAC_8K), [stsz(0, 0), stsc(1), stco()], Array(125).fill(moof(aac / 125)), [box('mvex', box('trex', z(4), be(1, 4), z(16)))]);
  near((await describe(put(frag, 'mp4'))).sound, HOUR, 2, 'fragments');
});

/* ---------- plain sound files ---------- */
test('WAV, MP3, FLAC and Ogg: an hour is refused whatever the header declares', async () => {
  const refused = (f: string) => assert.rejects(describe(f), (e: unknown) => e instanceof PathDenied && /audio longer than 15 minutes/.test(e.message), f);
  const le = (v: number, bytes: number) => { const b = Buffer.alloc(bytes); b.writeUIntLE(v, 0, bytes); return b; };
  /* 8-bit mono at 3 kHz, a byte rate that would make it one second, and a data chunk that says it is empty */
  const wav = (secs: number) => Buffer.concat([Buffer.from('RIFF'), le(36, 4), Buffer.from('WAVEfmt '), le(16, 4), le(1, 2), le(1, 2), le(3000, 4), le(9e8, 4), le(1, 2), le(8, 2), Buffer.from('data'), le(4, 4), Buffer.alloc(secs * 3000)]);
  await refused(put(wav(HOUR), 'wav'));
  near((await describe(put(wav(30), 'wav'))).sound, 30, 0.1, 'a short one');
  /* MPEG-2 layer III, 8 kbit/s, 24 kHz: 24 ms in 24 bytes; the first frame claims there are 10 frames in all */
  const frame = Buffer.concat([Buffer.from([0xff, 0xf3, 0x14, 0xc4]), z(20)]);
  const xing = Buffer.concat([Buffer.from([0xff, 0xf3, 0x14, 0xc4]), z(9), Buffer.from('Xing'), be(1, 4), be(10, 3)]);
  await refused(put(Buffer.concat([xing, Buffer.alloc((24 * HOUR) / 0.024, frame)]), 'mp3'));
  /* FLAC: blocks of 65535 samples of nothing, 14 bytes each; the header says 5 seconds */
  const crc8 = (b: Buffer) => b.reduce((c, v) => { c ^= v; for (let k = 0; k < 8; k++) c = c & 0x80 ? ((c << 1) ^ 7) & 0xff : (c << 1) & 0xff; return c; }, 0);
  const head = Buffer.from([0xff, 0xf8, 0x70, 0x08, 0x00, 0xff, 0xfe]);
  const block = Buffer.concat([head, Buffer.from([crc8(head)]), z(6)]);
  const streaminfo = Buffer.concat([be(65535, 2), be(65535, 2), z(6), be((48000 * 16 + 1) * 256 + 0xf0, 4), be(5 * 48000, 4), z(16)]);
  await refused(put(Buffer.concat([Buffer.from('fLaC'), Buffer.from([0x80]), be(34, 3), streaminfo, Buffer.alloc(14 * 2640, block)]), 'flac'));
  /* the same behind an ID3 tag (some taggers write one) */
  await refused(put(Buffer.concat([Buffer.from('ID3'), Buffer.from([4, 0, 0, 0, 0, 0, 10]), z(10), Buffer.from('fLaC'), Buffer.from([0x80]), be(34, 3), streaminfo, Buffer.alloc(14 * 2640, block)]), 'mp3'));
  /* Ogg Opus: an hour of packets on pages whose clock never moves */
  const page = (flags: number, ...packets: Buffer[]) => Buffer.concat([Buffer.from('OggS'), Buffer.from([0, flags]), z(8), le(7, 4), z(8), Buffer.from([packets.length, ...packets.map((p) => p.length)]), ...packets]);
  const tags = Buffer.concat([Buffer.from('OpusTags'), z(8)]);
  await refused(put(Buffer.concat([page(2, opusHead), page(0, tags), ...Array(HOUR / 5).fill(page(0, ...Array(250).fill(OPUS_20MS)))]), 'ogg'));
});

test('more pieces than worth counting: refused in a moment, not walked for ever', async () => {
  const t0 = Date.now();
  await assert.rejects(describe(put(Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0]), Buffer.alloc(12_000_000, 0xff)]), 'mp3')), /audio longer than 15 minutes/);
  assert.ok(Date.now() - t0 < 15_000);
});

/* ---------- ordinary files ---------- */
const ff = spawnSync('ffmpeg', ['-version']).status === 0;
test('ordinary files of every kind: the count is the real length', { skip: !ff && 'needs ffmpeg' }, async () => {
  const noise = ['-f', 'lavfi', '-i', "aevalsrc='0.4*sin(2*PI*330*t)*lt(mod(t,0.4),0.05)+0.02*random(0)':s=44100:d=7"]; /* attacks: short Vorbis blocks */
  const picture = ['-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10:duration=7'];
  const cases: [string, string[]][] = [
    ['wav', []], ['wav', ['-c:a', 'pcm_s24le']], ['wav', ['-c:a', 'pcm_mulaw']], ['flac', []], ['mp3', ['-c:a', 'libmp3lame', '-q:a', '4']], ['mp3', ['-c:a', 'libmp3lame', '-ar', '16000', '-b:a', '24k']],
    ['ogg', ['-c:a', 'libopus', '-ar', '48000']], ['ogg', ['-c:a', 'libvorbis']], ['m4a', ['-c:a', 'aac']],
    ['webm', ['+v', '-c:v', 'libvpx', '-c:a', 'libopus', '-ar', '48000']], ['webm', ['+v', '-c:v', 'libvpx', '-c:a', 'libvorbis']], ['webm', ['-c:a', 'libopus', '-ar', '48000', '-frame_duration', '60', '-live', '1']],
    ['mkv', ['-c:a', 'flac']], ['mkv', ['-c:a', 'pcm_s16le']], ['mkv', ['-c:a', 'libmp3lame']], ['mkv', ['-c:a', 'aac']],
    ['mp4', ['+v', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac']], ['mp4', ['+v', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'libopus', '-ar', '48000']],
    ['mp4', ['-c:a', 'libmp3lame']], ['mp4', ['-c:a', 'flac', '-strict', '-2']], ['mov', ['-c:a', 'pcm_s16le']], ['mov', ['-c:a', 'alac']], ['m4a', ['-c:a', 'alac']],
    ['mp4', ['+v', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+frag_keyframe+empty_moov']],
    ['mp4', ['+v', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'libopus', '-ar', '48000', '-movflags', '+frag_keyframe+empty_moov+default_base_moof']],
  ];
  let made = 0;
  for (const [ext, extra] of cases) {
    const out = path.join(tmp, `gen${n++}.${ext}`), video = extra[0] === '+v';
    const r = spawnSync('ffmpeg', ['-y', '-v', 'error', ...noise, ...(video ? [...picture, '-map', '0:a', '-map', '1:v'] : []), ...extra.slice(video ? 1 : 0), out], { timeout: 60_000 });
    if (r.status !== 0) continue; /* this ffmpeg has no such encoder */
    made++;
    near((await describe(out)).sound, 7, 0.2, `${ext} ${extra.join(' ')}`);
  }
  assert.ok(made >= 8, `only ${made} kinds could be made`);
  /* a clip without a soundtrack */
  const mute = path.join(tmp, 'mute.mp4');
  if (spawnSync('ffmpeg', ['-y', '-v', 'error', ...picture, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', mute]).status === 0) assert.equal((await describe(mute)).sound, 0);
});

test('a file is read once, however many calls ask for it together; a changed file is read again', async () => {
  const f = put(Buffer.concat([EBML, open('18538067'), info(5000), TRACKS, cluster(blocks(500))]), 'webm');
  const before = reads.count;
  const all = await Promise.all(Array.from({ length: 50 }, () => describe(f)));
  assert.equal(reads.count - before, 1);
  assert.equal(new Set(all.map((m) => m.sound)).size, 1);
  fs.renameSync(f, `${f}.moved.webm`); /* an upload is described, then renamed into place */
  await describe(`${f}.moved.webm`);
  assert.equal(reads.count - before, 1);
  fs.appendFileSync(`${f}.moved.webm`, cluster(blocks(500)));
  near((await describe(`${f}.moved.webm`)).sound, 20, 0.1, 'after the change');
  assert.equal(reads.count - before, 2);
});
