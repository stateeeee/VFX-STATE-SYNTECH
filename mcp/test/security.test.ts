/* Security unit tests: filesystem guard, media sniffing, output files, presets, jobs isolation. No browser needed. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PathDenied, createOutputFile, fillOutputFile, resolveFolder, resolveInputPath, slug } from '../src/security/paths.js';
import { sniffBytes } from '../src/media/sniff.js';
import { PresetStore } from '../src/presets.js';
import { JobManager } from '../src/engine/jobs.js';
import { redact, publicMessage } from '../src/log.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vfx-mcp-test-'));
const root = path.join(tmp, 'root');
const outside = path.join(tmp, 'outside');
fs.mkdirSync(path.join(root, 'clips'), { recursive: true });
fs.mkdirSync(path.join(root, '.secret'), { recursive: true });
fs.mkdirSync(outside, { recursive: true });
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(56)]);
fs.writeFileSync(path.join(root, 'clips', 'a.png'), PNG);
fs.writeFileSync(path.join(root, '.secret', 'b.png'), PNG);
fs.writeFileSync(path.join(root, '.env'), 'KEY=1');
fs.writeFileSync(path.join(outside, 'passwd'), 'root:x:0:0');
fs.writeFileSync(path.join(root, 'empty.png'), '');
try { fs.symlinkSync(path.join(outside, 'passwd'), path.join(root, 'clips', 'link.png')); } catch { /* no symlinks on this FS */ }
try { fs.symlinkSync(outside, path.join(root, 'dirlink')); } catch { /* */ }

test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const MB = 1024 * 1024;
const denied = async (p: unknown, re?: RegExp) => {
  await assert.rejects(resolveInputPath(p, [root], MB), (e: unknown) => e instanceof PathDenied && (!re || re.test((e as Error).message)));
};

test('a file inside the root resolves to its real path', async () => {
  const r = await resolveInputPath(path.join(root, 'clips', 'a.png'), [root], MB);
  assert.equal(r.path, fs.realpathSync(path.join(root, 'clips', 'a.png')));
  assert.equal(r.bytes, PNG.length);
});

test('traversal, outside paths, relative paths and bad strings are refused', async () => {
  await denied(path.join(root, 'clips', '..', '..', 'outside', 'passwd'), /outside/);
  await denied(path.join(outside, 'passwd'), /outside/);
  await denied(path.join(outside, 'does-not-exist.png'), /outside/); // no existence oracle outside the roots
  await denied('/etc/passwd');
  await denied('clips/a.png', /absolute/);
  await denied('../outside/passwd', /absolute/);
  await denied(path.join(root, 'clips', 'a.png') + '\0.mp4', /not valid/);
  await denied('x'.repeat(5000), /not valid/);
  await denied(42);
  await denied('');
  await denied(path.join(root, 'nope.png'), /not found/);
});

test('symlinks are resolved before the root check (no escape through a link)', async () => {
  if (fs.existsSync(path.join(root, 'clips', 'link.png'))) await denied(path.join(root, 'clips', 'link.png'), /outside/);
  if (fs.existsSync(path.join(root, 'dirlink'))) await denied(path.join(root, 'dirlink', 'passwd'), /outside/);
});

test('hidden files and folders are refused, folders and empty files too', async () => {
  await denied(path.join(root, '.env'), /hidden/);
  await denied(path.join(root, '.secret', 'b.png'), /hidden/);
  await denied(path.join(root, 'clips'), /regular file/);
  await denied(path.join(root, 'empty.png'), /empty/);
});

test('size limit', async () => {
  await assert.rejects(resolveInputPath(path.join(root, 'clips', 'a.png'), [root], 10), /larger than the limit/);
});

test('resolveFolder: inside only, no hidden', async () => {
  assert.equal(await resolveFolder(path.join(root, 'clips'), [root]), fs.realpathSync(path.join(root, 'clips')));
  await assert.rejects(resolveFolder(outside, [root]), PathDenied);
  await assert.rejects(resolveFolder(path.join(root, '.secret'), [root]), PathDenied);
});

test('media sniffing reads bytes, not names', () => {
  assert.equal(sniffBytes(PNG)?.kind, 'image');
  assert.equal(sniffBytes(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)]))?.mime, 'image/jpeg');
  const mp4 = Buffer.alloc(32); mp4.write('ftypisom', 4, 'latin1');
  assert.equal(sniffBytes(mp4)?.kind, 'video');
  const mov = Buffer.alloc(32); mov.write('ftypqt  ', 4, 'latin1');
  assert.equal(sniffBytes(mov)?.mime, 'video/quicktime');
  const wav = Buffer.alloc(32); wav.write('RIFF', 0, 'latin1'); wav.write('WAVE', 8, 'latin1');
  assert.equal(sniffBytes(wav)?.kind, 'audio');
  assert.equal(sniffBytes(Buffer.from('<html><script>alert(1)</script></html>')), null);
  assert.equal(sniffBytes(Buffer.from('#!/bin/sh\nrm -rf / # padding')), null);
  assert.equal(sniffBytes(Buffer.from('MZ\x90\x00 windows exe padding....')), null);
  assert.equal(sniffBytes(Buffer.alloc(4)), null);
});

test('output files: safe names, O_EXCL, never overwrite, refuse tampering', async () => {
  const out = path.join(tmp, 'renders');
  const a = await createOutputFile(out, '../../etc/passwd; rm -rf ~', 'png');
  assert.equal(path.dirname(a), fs.realpathSync(out));
  assert.match(path.basename(a), /^etc_passwd_rm_-rf_\d{8}_\d{6}\.png$/);
  const b = await createOutputFile(out, '../../etc/passwd; rm -rf ~', 'png');
  assert.notEqual(a, b);
  await assert.rejects(createOutputFile(out, 'x', 'sh'), /unsupported/);
  const src = path.join(tmp, 'src.bin');
  fs.writeFileSync(src, 'hello');
  assert.equal(await fillOutputFile(src, a), 5);
  await assert.rejects(fillOutputFile(src, a), /tampered/); /* not empty any more */
  const c = await createOutputFile(out, 'c', 'mp4');
  fs.rmSync(c);
  let linked = false;
  try { fs.symlinkSync(path.join(outside, 'passwd'), c); linked = true; } catch { /* no symlinks here */ }
  if (linked) {
    await assert.rejects(fillOutputFile(src, c)); /* O_NOFOLLOW */
    assert.equal(fs.readFileSync(path.join(outside, 'passwd'), 'utf8'), 'root:x:0:0');
  }
  assert.equal(slug('../../'), 'render');
  assert.equal(slug('Clip finale (v2).mov'), 'Clip_finale_v2_mov');
});

test('presets: per owner, validated names, atomic file', async () => {
  const dir = path.join(tmp, 'data');
  const ps = new PresetStore(dir);
  await ps.save('alice', 'Dark VHS', [{ effect: 'analog', params: { 'sl-modDepth': 0.7 } }]);
  assert.equal((await ps.list('alice')).length, 1);
  assert.equal((await ps.list('bob')).length, 0);
  assert.equal(await ps.get('bob', 'Dark VHS'), null);
  assert.equal(await ps.get('alice', '__proto__'), null);
  assert.equal(await ps.get('alice', 'constructor'), null);
  await assert.rejects(ps.save('alice', '../x', [{ effect: 'analog' }]), /preset name/);
  for (const n of ['__proto__', 'constructor', 'prototype']) await assert.rejects(ps.save('alice', n, [{ effect: 'analog' }]), /reserved/);
  await assert.rejects(ps.save('alice', 'a'.repeat(65), [{ effect: 'analog' }]), /preset name/);
  await assert.rejects(ps.save('alice', 'big', [{ effect: 'analog', params: { note: 'x'.repeat(20000) } }]), /too large/);
  assert.equal(await ps.delete('bob', 'Dark VHS'), false);
  assert.equal(await ps.delete('alice', 'Dark VHS'), true);
  /* one private file per owner (presets/<hash>.json), never readable by group/others */
  const files = await fsp.readdir(path.join(dir, 'presets'));
  assert.ok(files.length >= 1, 'a per-owner preset file exists');
  for (const f of files) {
    const st = await fsp.stat(path.join(dir, 'presets', f));
    if (process.platform !== 'win32') assert.equal(st.mode & 0o077, 0);
  }
  await Promise.all(Array.from({ length: 20 }, (_, i) => ps.save('alice', `p${i}`, [{ effect: 'bokeh' }])));
  assert.equal((await ps.list('alice')).length, 20); /* serialized writes: none lost */
});

test('jobs: owners cannot see, wait on or cancel each other\'s jobs', async () => {
  const jm = new JobManager(10, () => 2);
  const v = jm.start('alice', 'render_video', async (signal) => {
    await new Promise((r, j) => { const t = setTimeout(r, 200); signal.addEventListener('abort', () => { clearTimeout(t); j(new Error('stop')); }); });
    return { ok: true };
  });
  await assert.rejects(jm.get('bob', v.id), /no such job/);
  assert.throws(() => jm.cancel('bob', v.id), /no such job/);
  assert.equal(jm.list('bob').length, 0);
  jm.start('alice', 'x', async () => new Promise((r) => setTimeout(r, 300)));
  assert.throws(() => jm.start('alice', 'y', async () => 1), /already have 2/);
  const done = await jm.wait('alice', v.id, 2000);
  assert.equal(done.status, 'done');
  const c = jm.start('carol', 'z', async (signal) => new Promise((_, j) => signal.addEventListener('abort', () => j(new Error('aborted')))));
  jm.cancel('carol', c.id);
  assert.equal((await jm.wait('carol', c.id, 1000)).status, 'cancelled');
});

test('jobs: one owner\'s finished jobs never evict another owner\'s history', async () => {
  const jm = new JobManager(2, () => 10);
  const mine = jm.start('owner', 'keep', async () => 1);
  await jm.wait('owner', mine.id, 1000);
  for (let i = 0; i < 5; i++) { const g = jm.start('guest', `g${i}`, async () => i); await jm.wait('guest', g.id, 1000); }
  assert.equal((await jm.get('owner', mine.id)).status, 'done');
  assert.equal(jm.list('guest').length, 2);
});

test('logs and client messages never carry secrets or stacks', () => {
  const r = redact({ authorization: 'Bearer abc.def', passphrase: 'hunter2hunter2hunter2', nested: { access_token: 'x' }, msg: 'token Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig' }) as Record<string, unknown>;
  assert.equal(r.authorization, '[redacted]');
  assert.equal(r.passphrase, '[redacted]');
  assert.equal((r.nested as Record<string, unknown>).access_token, '[redacted]');
  assert.doesNotMatch(String(r.msg), /eyJ/);
  const e = new Error('boom\n    at secret (/home/x/file.ts:1:1)');
  assert.equal(publicMessage(e), 'boom');
});
