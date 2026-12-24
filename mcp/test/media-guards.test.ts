/* Media intake guards: image-size bombs, duration bombs, HEIC / HEVC, sensitive folders. No browser needed. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { MAX_PICTURE_PIXELS, MAX_PICTURE_SIDE, describeMedia } from '../src/media/store.js';
import { PathDenied, resolveFolder, resolveInputPath } from '../src/security/paths.js';
import { sniffBytes } from '../src/media/sniff.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vfx-mcp-media-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const put = (buf: Buffer, ext = 'bin'): string => { const f = path.join(tmp, `f${n++}.${ext}`); fs.writeFileSync(f, buf); return f; };
const describe = (f: string) => describeMedia(f, fs.statSync(f).size, path.basename(f));
const refused = async (f: string, re: RegExp) => assert.rejects(describe(f), (e: unknown) => e instanceof PathDenied && re.test((e as Error).message));

const be32 = (v: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(v); return b; };
const be16 = (v: number) => { const b = Buffer.alloc(2); b.writeUInt16BE(v); return b; };
const box = (type: string, ...payload: Buffer[]) => { const p = Buffer.concat(payload); return Buffer.concat([be32(8 + p.length), Buffer.from(type, 'latin1'), p]); };

const png = (w: number, h: number) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), be32(13), Buffer.from('IHDR'), be32(w), be32(h), Buffer.alloc(40)]);
const gif = (w: number, h: number) => { const b = Buffer.alloc(32); b.write('GIF89a'); b.writeUInt16LE(w, 6); b.writeUInt16LE(h, 8); return b; };
const jpeg = (w: number, h: number) => Buffer.concat([
  Buffer.from([0xff, 0xd8]), Buffer.from([0xff, 0xe1]), be16(302), Buffer.alloc(300, 0xff), /* APP1 with 0xff bytes inside */
  Buffer.from([0xff, 0xc2]), be16(11), Buffer.from([8]), be16(h), be16(w), Buffer.from([1, 1, 0x11, 0]), Buffer.alloc(30)]);
const webpX = (w: number, h: number) => { const b = Buffer.alloc(40); b.write('RIFF'); b.writeUInt32LE(32, 4); b.write('WEBPVP8X', 8); b.writeUInt32LE(10, 16); b.writeUIntLE(w - 1, 24, 3); b.writeUIntLE(h - 1, 27, 3); return b; };
const webpL = (w: number, h: number) => { const b = Buffer.alloc(40); b.write('RIFF'); b.writeUInt32LE(32, 4); b.write('WEBPVP8L', 8); b[20] = 0x2f; b.writeUInt32LE(((w - 1) | ((h - 1) << 14)) >>> 0, 21); return b; };
const webpLossy = (w: number, h: number) => { const b = Buffer.alloc(40); b.write('RIFF'); b.writeUInt32LE(32, 4); b.write('WEBPVP8 ', 8); b.writeUInt32LE(20, 16); b.set([0x9d, 0x01, 0x2a], 23); b.writeUInt16LE(Math.min(w, 16383), 26); b.writeUInt16LE(Math.min(h, 16383), 28); return b; };
const avif = (w: number, h: number, brand = 'avif') => Buffer.concat([
  box('ftyp', Buffer.from(brand), be32(0), Buffer.from('avif'), Buffer.from('mif1')),
  box('meta', be32(0), box('iprp', box('ipco', box('ispe', be32(0), be32(64), be32(64)), box('ispe', be32(0), be32(w), be32(h)))))]);

const BOMB = /This image is \d+×\d+; the limit is 8192 px per side \/ 50 megapixels/;

test('images: bombs are refused from the header, normal sizes pass', async () => {
  for (const [name, mk, ext] of [['png', png, 'png'], ['gif', gif, 'gif'], ['jpeg', jpeg, 'jpg'], ['webp-x', webpX, 'webp'], ['webp-l', webpL, 'webp'], ['webp-lossy', webpLossy, 'webp'], ['avif', avif, 'avif']] as const) {
    const bomb = put(mk(16384, 16384), ext);
    await refused(bomb, BOMB);
    const wide = put(mk(8193, 100), ext);
    if (name !== 'gif' && name !== 'webp-lossy') await refused(wide, BOMB);
    const ok = await describe(put(mk(1920, 1080), ext));
    assert.equal(ok.kind, 'image', name);
    assert.equal(ok.width, 1920, name);
    assert.equal(ok.height, 1080, name);
  }
  /* 8000×8000 = 64 MP: inside the side limit, over the megapixel limit */
  await refused(put(png(8000, 8000), 'png'), BOMB);
  assert.ok(await describe(put(png(8192, 6000), 'png')));
  assert.match(String((await describe(put(png(1, 1), 'png'))).width), /1/);
});

test('images: unreadable size is refused', async () => {
  await refused(put(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 7)]), 'png'), /could not read the image size/);
  await refused(put(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x00]), Buffer.alloc(40)]), 'jpg'), /could not read the image size/);
  await refused(put(Buffer.concat([box('ftyp', Buffer.from('avif'), be32(0), Buffer.from('avif')), Buffer.alloc(20)]), 'avif'), /could not read the image size/);
});

test('a GIF counts for its first frame when that is larger than the screen it declares', async () => {
  const frame = (w: number, h: number, left = 0) => { const b = Buffer.alloc(11); b[0] = 0x2c; b.writeUInt16LE(left, 1); b.writeUInt16LE(w, 5); b.writeUInt16LE(h, 7); return b; };
  const head = (w: number, h: number) => { const b = gif(w, h).subarray(0, 13); b[10] = 0x80; return Buffer.concat([b, Buffer.alloc(6)]); }; /* with a colour table */
  const comment = Buffer.concat([Buffer.from([0x21, 0xfe, 5]), Buffer.from('hello'), Buffer.from([0])]);
  await refused(put(Buffer.concat([head(16, 16), comment, frame(12000, 12000), Buffer.alloc(20)]), 'gif'), /This image is 12000×12000; the limit/);
  await refused(put(Buffer.concat([head(16, 16), frame(4000, 100, 5000), Buffer.alloc(20)]), 'gif'), /This image is 9000×100/);
  const ok = await describe(put(Buffer.concat([head(320, 240), comment, frame(100, 100, 10), Buffer.alloc(20)]), 'gif'));
  assert.deepEqual([ok.width, ok.height], [320, 240]);
  /* endless comments before the first picture: not readable, refused */
  await refused(put(Buffer.concat([head(16, 16), Buffer.alloc(200_000, Buffer.from([0x21, 0xfe, 1, 65, 0]))]), 'gif'), /could not read the image size/);
});

test('videos obey the same picture limits as photos (MP4 and WebM)', async () => {
  const mp4 = (w: number, h: number) => {
    const entry = Buffer.concat([Buffer.alloc(6), be16(1), Buffer.alloc(16), be16(w), be16(h), Buffer.alloc(50)]);
    const stsd = box('stsd', be32(0), be32(1), box('avc1', entry));
    const trak = box('trak', box('mdia', box('hdlr', be32(0), be32(0), Buffer.from('vide'), Buffer.alloc(12)), box('minf', box('stbl', stsd))));
    return Buffer.concat([box('ftyp', Buffer.from('isom'), be32(0), Buffer.from('isom')), box('moov', trak)]);
  };
  const el = (id: string, ...p: Buffer[]) => { const b = Buffer.concat(p); return Buffer.concat([Buffer.from(id, 'hex'), Buffer.from([0x40 | (b.length >> 8), b.length & 0xff]), b]); };
  const webm = (w: number, h: number, dw = w, dh = h) => Buffer.concat([el('1a45dfa3', el('4282', Buffer.from('webm'))),
    el('18538067', el('1654ae6b', el('ae', el('d7', Buffer.from([1])), el('83', Buffer.from([1])), el('e0', el('b0', be16(w)), el('ba', be16(h)), el('54b0', be16(dw)), el('54ba', be16(dh))))))]);
  const limit = /This video is \d+×\d+; the limit is 8192 px per side \/ 50 megapixels/;
  for (const make of [mp4, webm]) {
    await refused(put(make(8192, 8192), 'mp4'), limit);
    await refused(put(make(9000, 1000), 'mp4'), limit);
    const ok = await describe(put(make(7680, 4320), 'mp4')); /* 8K is fine */
    assert.deepEqual([ok.width, ok.height], [7680, 4320]);
  }
  await refused(put(webm(640, 360, 16000, 9000), 'webm'), limit); /* small pixels, shown huge: that is the size the page gets */
});

test('the page that renders has the same picture limits as the server', () => {
  const runner = fs.readFileSync(new URL('../runner/runner.js', import.meta.url), 'utf8');
  assert.equal(Number(/var MAX_SIDE = (\d+);/.exec(runner)?.[1]), MAX_PICTURE_SIDE);
  assert.equal(Number(/var MAX_PIXELS = (\d+);/.exec(runner)?.[1]), MAX_PICTURE_PIXELS);
});

test('garbage and zero-size boxes never hang or crash', async () => {
  const t0 = Date.now();
  const zero = Buffer.concat([box('ftyp', Buffer.from('isom'), be32(0), Buffer.from('isom')), Buffer.alloc(4096)]); /* a run of zero-size boxes */
  const m = await describe(put(zero, 'mp4'));
  assert.equal(m.kind, 'video');
  assert.equal(m.duration, undefined);
  const loop = Buffer.concat([box('ftyp', Buffer.from('isom'), be32(0), Buffer.from('isom')), be32(8), Buffer.from('moov'), be32(8), Buffer.from('trak')]);
  assert.ok(await describe(put(loop, 'mp4')));
  const huge = Buffer.concat([box('ftyp', Buffer.from('isom'), be32(0), Buffer.from('isom')), be32(0xffffffff), Buffer.from('moov'), Buffer.alloc(64, 0xff)]);
  assert.ok(await describe(put(huge, 'mp4')));
  const rnd = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(5000, 0xab)]);
  assert.ok(await describe(put(rnd, 'ogg')).catch(() => null) !== undefined);
  const ebml = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0xff]), Buffer.alloc(300, 0xff)]);
  assert.ok(await describe(put(ebml, 'webm')));
  assert.ok(Date.now() - t0 < 3000);
});

test('HEIC photos are refused as photos, not taken for videos', async () => {
  for (const brand of ['heic', 'heix', 'mif1', 'msf1']) {
    const buf = Buffer.concat([box('ftyp', Buffer.from(brand), be32(0), Buffer.from('mif1'), Buffer.from('heic')), Buffer.alloc(64)]);
    const s = sniffBytes(buf);
    assert.equal(s?.kind, 'image');
    assert.equal(s?.mime, 'image/heic');
    await refused(put(buf, 'heic'), /HEIC photos are not supported: export as JPEG\/PNG \(iPhone: Settings → Camera → Formats → Most Compatible\)/);
  }
  /* an AVIF whose major brand is mif1 stays AVIF */
  assert.equal(sniffBytes(Buffer.concat([box('ftyp', Buffer.from('mif1'), be32(0), Buffer.from('avif'), Buffer.from('miaf')), Buffer.alloc(32)]))?.mime, 'image/avif');
});

/* ---------- durations ---------- */
const ff = spawnSync('ffmpeg', ['-version']).status === 0;
const gen = (args: string[], ext: string): string | null => {
  const out = path.join(tmp, `gen${n++}.${ext}`);
  const r = spawnSync('ffmpeg', ['-y', '-v', 'error', ...args, out], { timeout: 60000 });
  return r.status === 0 && fs.existsSync(out) ? out : null;
};
const sine = (secs: number) => ['-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=16000:duration=${secs}`];

test('audio durations read in Node match the real length (±1 s)', { skip: !ff }, async () => {
  const cases: [string, string[]][] = [
    ['wav', ['-ac', '1']], ['flac', ['-ac', '1']], ['mp3', ['-c:a', 'libmp3lame', '-b:a', '64k']], ['mp3', ['-c:a', 'libmp3lame', '-write_xing', '0', '-b:a', '64k']],
    ['ogg', ['-c:a', 'libopus', '-ar', '48000']], ['ogg', ['-c:a', 'libvorbis']], ['m4a', ['-c:a', 'aac']], ['webm', ['-c:a', 'libopus', '-ar', '48000']],
  ];
  for (const [ext, extra] of cases) {
    const f = gen([...sine(12), ...extra], ext);
    if (!f) continue; /* encoder missing here */
    const m = await describe(f);
    assert.ok(m.duration !== undefined, `${ext} duration known`);
    assert.ok(Math.abs(m.duration! - 12) <= 1, `${ext} ${extra.join(' ')}: ${m.duration}`);
  }
});

test('MP4 with moov at the end and fragmented/stream files still report the duration; video codec + size', { skip: !ff }, async () => {
  const f = gen(['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10:duration=5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p'], 'mp4');
  if (!f) return;
  const m = await describe(f); /* ffmpeg writes moov at the end unless +faststart */
  assert.ok(Math.abs(m.duration! - 5) <= 1);
  assert.equal(m.codec, 'avc1');
  assert.deepEqual([m.width, m.height], [320, 240]);
  const g = gen(['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10:duration=5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'], 'mov');
  if (g) assert.ok(Math.abs((await describe(g)).duration! - 5) <= 1);
  const w = gen(['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10:duration=5', '-c:v', 'libvpx-vp9'], 'webm');
  if (w) assert.ok(Math.abs((await describe(w)).duration! - 5) <= 1);
});

test('an H.265 (HEVC) video is refused with the iPhone hint', async () => {
  const f = ff ? gen(['-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10:duration=2', '-c:v', 'libx265', '-tag:v', 'hvc1', '-pix_fmt', 'yuv420p'], 'mov') : null;
  const re = /This video is HEVC \(iPhone 'High Efficiency'\).*Most Compatible\./;
  if (f) await refused(f, re);
  /* crafted: moov/trak/mdia(hdlr vide, minf/stbl/stsd[hvc1]) — works without an encoder */
  for (const codec of ['hvc1', 'hev1', 'dvh1', 'dvhe']) {
    const entry = Buffer.concat([be32(0), be32(0), Buffer.alloc(6), be16(1), Buffer.alloc(16), be16(1920), be16(1080), Buffer.alloc(50)]);
    const entryBox = Buffer.concat([be32(8 + entry.length - 8), Buffer.from(codec), entry.subarray(8)]);
    const stsd = box('stsd', be32(0), be32(1), entryBox);
    const trak = box('trak', box('mdia', box('hdlr', be32(0), be32(0), Buffer.from('vide'), Buffer.alloc(12)), box('minf', box('stbl', stsd))));
    const buf = Buffer.concat([box('ftyp', Buffer.from('qt  '), be32(0), Buffer.from('qt  ')), box('moov', trak)]);
    await refused(put(buf, 'mov'), re);
  }
});

test('audio longer than 15 minutes is refused, and so is a file whose sound cannot be found', async () => {
  /* WAV header declaring 2 h of 16 kHz mono 16-bit, with only a few bytes of data present */
  const wav = (secs: number) => {
    const b = Buffer.alloc(64); b.write('RIFF'); b.writeUInt32LE(56, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
    b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
    b.write('data', 36); b.writeUInt32LE(secs * 32000, 40); return b;
  };
  /* the declared data size is clipped to the real file size, so build a sparse file */
  const long = path.join(tmp, 'long.wav');
  fs.writeFileSync(long, wav(3600));
  fs.truncateSync(long, 44 + 3600 * 32000);
  await refused(long, /audio longer than 15 minutes is not supported here/);
  const ok = path.join(tmp, 'short.wav');
  fs.writeFileSync(ok, wav(30)); fs.truncateSync(ok, 44 + 30 * 32000);
  const m = await describe(ok);
  assert.ok(Math.abs(m.duration! - 30) < 1);
  /* an Ogg with nothing readable inside, small or large: it used to pass up to 50 MB */
  const none = path.join(tmp, 'none.ogg');
  fs.writeFileSync(none, Buffer.concat([Buffer.from('OggS'), Buffer.alloc(100)]));
  await refused(none, /no sound could be read/);
  fs.truncateSync(none, 51 * 1024 * 1024);
  await refused(none, /no sound could be read/);
});

test('a 16-minute Opus file (tiny on disk) is refused', { skip: !ff }, async () => {
  const f = gen(['-f', 'lavfi', '-i', 'anullsrc=r=8000:cl=mono', '-t', '960', '-c:a', 'libopus', '-b:a', '6k', '-frame_duration', '60', '-compression_level', '0'], 'ogg');
  if (!f) return;
  await refused(f, /audio longer than 15 minutes/);
});

/* ---------- paths ---------- */
test('photo libraries and Screenshots folders are not readable or listable', async () => {
  const root = path.join(tmp, 'Pictures');
  const dirs = ['Photos Library.photoslibrary/originals', 'Aperture.aplibrary/x', 'Old.photolibrary', 'Screenshots', 'screen shots', 'Trips'];
  const PNG = png(10, 10);
  for (const d of dirs) { fs.mkdirSync(path.join(root, d), { recursive: true }); fs.writeFileSync(path.join(root, d, 'a.png'), PNG); }
  for (const d of dirs.slice(0, 5)) {
    await assert.rejects(resolveInputPath(path.join(root, d, 'a.png'), [root], 1 << 20), (e: unknown) => e instanceof PathDenied && /not allowed/.test((e as Error).message), d);
    await assert.rejects(resolveFolder(path.join(root, d), [root]), (e: unknown) => e instanceof PathDenied, d);
  }
  assert.ok(await resolveInputPath(path.join(root, 'Trips', 'a.png'), [root], 1 << 20));
  assert.ok(await resolveFolder(path.join(root, 'Trips'), [root]));
  /* a symlink into a library is followed first, then refused */
  try {
    fs.symlinkSync(path.join(root, 'Screenshots'), path.join(root, 'Trips', 'alias'));
    await assert.rejects(resolveInputPath(path.join(root, 'Trips', 'alias', 'a.png'), [root], 1 << 20), PathDenied);
  } catch (e) { if (e instanceof assert.AssertionError) throw e; }
});
