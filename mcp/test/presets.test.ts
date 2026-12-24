/* Presets: one file per owner, lazy migration of the old shared file, guest cap. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PresetStore } from '../src/presets.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vfx-mcp-presets-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const chain = [{ effect: 'analog' }] as never;

test('one file per owner, owners isolated, nothing shared on disk', async () => {
  const dir = path.join(tmp, 'a');
  const ps = new PresetStore(dir);
  await ps.save('alice', 'One', chain);
  await ps.save('bob', 'Two', chain);
  const files = fs.readdirSync(path.join(dir, 'presets'));
  assert.equal(files.length, 2);
  assert.ok(files.every((f) => /^[0-9a-f]{32}\.json$/.test(f)));
  assert.equal(fs.existsSync(path.join(dir, 'presets.json')), false);
  assert.deepEqual((await ps.list('alice')).map((p) => p.name), ['One']);
  assert.equal(await ps.get('alice', 'Two'), null);
  if (process.platform !== 'win32') for (const f of files) assert.equal(fs.statSync(path.join(dir, 'presets', f)).mode & 0o077, 0);
  assert.equal(await ps.delete('alice', 'One'), true);
  assert.equal((await new PresetStore(dir).list('alice')).length, 0);
});

test('the old shared presets.json is split once and kept as .bak', async () => {
  const dir = path.join(tmp, 'b');
  fs.mkdirSync(dir, { recursive: true });
  const p = (n: number) => ({ chain: [{ effect: 'bokeh' }], updated: new Date(2026, 0, n).toISOString() });
  fs.writeFileSync(path.join(dir, 'presets.json'), JSON.stringify({ version: 1, owners: { alice: { Old: p(1), Older: p(2) }, 'guest:g1': { G: p(3) } } }));
  const ps = new PresetStore(dir);
  assert.deepEqual((await ps.list('alice')).map((x) => x.name), ['Older', 'Old']);
  assert.equal((await ps.list('guest:g1')).length, 1);
  assert.equal(fs.existsSync(path.join(dir, 'presets.json')), false);
  assert.equal(fs.existsSync(path.join(dir, 'presets.json.bak')), true);
  await ps.save('alice', 'New', chain);
  assert.equal((await new PresetStore(dir).list('alice')).length, 3);
});

test('an owner\'s file that cannot be read keeps the old presets.json for the next start (SIL-11)', async () => {
  const dir = path.join(tmp, 'b2');
  const blocked = path.join(dir, 'presets', `${crypto.createHash('sha256').update('alice').digest('hex').slice(0, 32)}.json`);
  fs.mkdirSync(blocked, { recursive: true }); // a folder where the file should be: neither readable nor writable as one
  fs.writeFileSync(path.join(dir, 'presets.json'), JSON.stringify({ version: 1, owners: { alice: { Old: { chain: [{ effect: 'bokeh' }], updated: new Date(2026, 0, 1).toISOString() } } } }));
  await new PresetStore(dir).list('bob');
  assert.equal(fs.existsSync(path.join(dir, 'presets.json')), true);
  fs.rmdirSync(blocked);
  assert.deepEqual((await new PresetStore(dir).list('alice')).map((x) => x.name), ['Old']);
});

test('caps: 200 per owner, 20 per guest; replacing at the cap is allowed', async () => {
  const ps = new PresetStore(path.join(tmp, 'c'));
  for (let i = 0; i < 20; i++) await ps.save('guest:x', `p${i}`, chain);
  await assert.rejects(ps.save('guest:x', 'extra', chain), /at most 20 presets/);
  assert.deepEqual(await ps.save('guest:x', 'p0', chain), { replaced: true });
  await Promise.all(Array.from({ length: 200 }, (_, i) => ps.save('owner', `p${i}`, chain)));
  await assert.rejects(ps.save('owner', 'extra', chain), /at most 200 presets/);
  assert.equal((await ps.list('owner')).length, 200);
  /* chain nodes with extra fields are stored as given */
  await ps.delete('owner', 'p0');
  await ps.save('owner', 'rich', [{ effect: 'bokeh', from: 1, to: 2, fade: 0.5, cues: [{ t: 0 }] }] as never);
  assert.deepEqual((await ps.get('owner', 'rich'))?.chain[0], { effect: 'bokeh', from: 1, to: 2, fade: 0.5, cues: [{ t: 0 }] });
});
