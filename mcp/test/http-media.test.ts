/* What customers store on a shared server: the limit per customer with uploads that arrive together, links that end with the
 * access code, previews that never push a render out, a render that is moved instead of copied. */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { OAuthStore } from '../src/http/store.js';
import { MEDIA_TTL_MS, RemoteMediaStore, ownerKey } from '../src/http/remoteStore.js';
import { login, mcp, raw, startHarness, type Harness } from './http-harness.test.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const MB = 1024 * 1024;

async function link(h: Harness, access: string): Promise<{ id: string; token: string }> {
  const r = await mcp(h, access, { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'create_upload_link', arguments: {} } }, { 'mcp-protocol-version': '2025-06-18' });
  const url = new URL(r.rpc.result.structuredContent.url);
  return { id: url.pathname.split('/').pop()!, token: url.hash.slice(1) };
}
const send = (h: Harness, l: { id: string; token: string }, body: Buffer, headers: Record<string, string> = {}) => raw(h, 'POST', `/upload/${l.id}`, { headers: { 'x-upload-token': l.token, 'content-type': 'application/octet-stream', ...headers }, body });
async function customer(h: Harness): Promise<{ id: string; code: string }> {
  const id = crypto.randomBytes(6).toString('hex'), code = `syni_${crypto.randomBytes(24).toString('base64url')}`;
  const s = new OAuthStore(h.dataDir); await s.load();
  await s.mutate((d) => { d.invites[id] = { id, hash: crypto.createHash('sha256').update(code).digest('hex'), created: Date.now(), expires: Date.now() + 86_400_000, maxUses: 20, uses: 0, videosUsed: 0, watermark: false }; });
  return { id, code };
}
async function revoke(h: Harness, id: string): Promise<void> { const s = new OAuthStore(h.dataDir); await s.load(); await s.mutate((d) => { d.invites[id]!.revoked = true; }); }

describe('storage on a shared server', () => {
  let h: Harness;
  before(async () => { h = await startHarness({ maxInputMb: 1 }); });
  after(async () => { await h.close(); });

  test('20 uploads started together do not pass the customer limit (8 files of the largest size), with or without a declared length', async () => {
    /* files of other people make reading the disk usage slow, which is when the old check was passed by all */
    const other = path.join(h.dataDir, 'uploads', '0'.repeat(16));
    fs.mkdirSync(other, { recursive: true });
    for (let i = 0; i < 500; i++) fs.writeFileSync(path.join(other, `f${i}`), 'x');
    const body = Buffer.concat([PNG, Buffer.alloc(MB - PNG.length)]);
    for (const chunked of [false, true]) {
      const c = await customer(h), { access } = await login(h, c.code);
      const links = await Promise.all(Array.from({ length: 20 }, () => link(h, access)));
      const res = await Promise.all(links.map((l) => send(h, l, body, chunked ? { 'transfer-encoding': 'chunked' } : {}).then((r) => r.status, () => 507 /* closed while still sending */)));
      const stored = fs.readdirSync(path.join(h.dataDir, 'uploads', ownerKey(`guest:${c.id}`)));
      assert.equal(stored.filter((n) => n.endsWith('.json')).length, res.filter((s) => s === 200).length);
      assert.ok(stored.filter((n) => n.endsWith('.json')).length <= 8 && res.includes(507), res.join(' '));
      if (!chunked) assert.ok(res.filter((s) => s === 200).length >= 5, `most of the room is used: ${res.join(' ')}`);
      assert.equal(stored.filter((n) => n.endsWith('.part')).length, 0);
    }
  });

  test('one link takes one upload: the second that starts at the same moment is told so', async () => {
    const { access } = await login(h), l = await link(h, access);
    const r = (await Promise.all([send(h, l, PNG), send(h, l, PNG)])).map((x) => x.status).sort();
    assert.equal(r[0], 200);
    assert.ok(r[1] === 409 || r[1] === 404, String(r[1]));
  });

  test('revoking a code closes its download and upload links at once', async () => {
    const c = await customer(h), { access } = await login(h, c.code), l = await link(h, access);
    const side = new RemoteMediaStore(h.cfg, crypto.createHash('sha256').update('vfx-syntech-secret\0test-secret-0123456789abcdef0123456789abcdef').digest());
    const tmp = path.join(h.dataDir, 'r.png'); fs.writeFileSync(tmp, PNG);
    const saved = await side.saveOutput(`guest:${c.id}`, 'r', 'png', tmp), mine = await side.saveOutput('owner', 'o', 'png', tmp);
    const get = (u: string) => raw(h, 'GET', new URL(u).pathname).then((r) => r.status);
    assert.equal(await get(saved.url!), 200);
    await revoke(h, c.id);
    await new Promise((r) => setTimeout(r, 1100));
    assert.equal(await get(saved.url!), 403);
    assert.equal(await get(mine.url!), 200, 'the owner\'s own links stay');
    const up = await send(h, l, PNG);
    assert.equal(up.status, 403);
    assert.match(up.body, /Your access has ended/);
  });

  test('an upload nobody finishes gives its place back', async () => {
    const { access } = await login(h, (await customer(h)).code), l = await link(h, access);
    await new Promise<void>((resolve) => {
      const req = http.request({ host: '127.0.0.1', port: h.port, method: 'POST', path: `/upload/${l.id}`, headers: { host: `127.0.0.1:${h.port}`, 'x-upload-token': l.token, 'content-length': String(MB) } });
      req.on('error', () => {}); req.on('close', () => resolve());
      req.write(PNG); setTimeout(() => req.destroy(), 100);
    });
    await new Promise((r) => setTimeout(r, 200));
    assert.equal((await send(h, l, PNG)).status, 200);
  });

  test('previews are counted apart: 120 of them do not delete a finished video', async () => {
    const store = new RemoteMediaStore(h.cfg, Buffer.alloc(32, 3), { maxDiskBytes: 1e9, guestRenderBytes: 1e9 });
    const tmp = path.join(h.dataDir, 'p.png'); fs.writeFileSync(tmp, PNG);
    const video = await store.saveOutput('guest:p', 'film', 'mp4', tmp);
    const dir = store.ownerDir('renders', 'guest:p');
    const old = { mime: 'image/jpeg', bytes: 1, kind: 'image', expires: Date.now() + MEDIA_TTL_MS, ext: 'jpg' };
    for (let i = 0; i < 120; i++) { /* saved before previews were marked: known by their name */
      const id = `old${String(i).padStart(21, '0')}`;
      fs.writeFileSync(path.join(dir, `${id}.jpg`), 'x'); fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ ...old, name: `clip_variant-${i}.jpg`, created: 1000 + i }));
    }
    for (let i = 0; i < 3; i++) await store.saveOutput('guest:p', 'clip_variant-A', 'jpg', tmp, { preview: true });
    const names = fs.readdirSync(dir).filter((n) => n.endsWith('.json'));
    assert.equal(names.length, 101);
    assert.ok(names.includes(`${video.id}.json`));
  });

  test('a render is moved into place, not copied, and the room left counts everything on the disk', async () => {
    const store = new RemoteMediaStore(h.cfg, Buffer.alloc(32, 3), { maxDiskBytes: 1e9, guestRenderBytes: 5 * MB });
    const tmpDir = path.join(h.dataDir, 'tmp'); fs.mkdirSync(tmpDir, { recursive: true });
    const tmp = path.join(tmpDir, 'out-1'); fs.writeFileSync(tmp, Buffer.alloc(3 * MB), { mode: 0o600 });
    const before = await store.diskUsed();
    const saved = await store.saveOutput('guest:m', 'a', 'mp4', tmp);
    const file = path.join(store.ownerDir('renders', 'guest:m'), `${saved.id}.mp4`);
    assert.equal(fs.statSync(file).ino, fs.statSync(tmp).ino, 'the same file, no second copy');
    assert.equal(saved.bytes, 3 * MB);
    fs.rmSync(tmp);
    assert.ok(Math.abs(await store.diskUsed() - before) < 1000);
    const room = await store.room('guest:m');
    assert.ok(room > 1.9 * MB && room <= 2 * MB, String(room));
    store.arriving += 1e9;
    assert.equal(await store.room('owner'), 0, 'uploads on their way count');
  });
});
