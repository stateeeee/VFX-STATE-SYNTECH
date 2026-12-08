/* Upload links, the RemoteMediaStore and signed downloads of the HTTP transport. */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { RemoteMediaStore, ownerKey } from '../src/http/remoteStore.js';
import { INIT, SECRET, login, mcp, raw, startHarness, type Harness } from './http-harness.test.js';

/** the HMAC key the server derives from VFX_SYNTECH_SECRET (store.ts loadSecret) */
const KEY = crypto.createHash('sha256').update('vfx-syntech-secret\0' + SECRET).digest();
const PNG = Buffer.concat([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'), Buffer.alloc(60, 7)]);
const sig = (id: string, exp: number) => crypto.createHmac('sha256', KEY).update(`${id}.${exp}`).digest('base64url');

async function uploadLink(h: Harness, access: string, purpose?: string): Promise<{ url: URL; id: string; token: string; ref: string }> {
  const r = await mcp(h, access, { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'create_upload_link', arguments: purpose ? { purpose } : {} } }, { 'mcp-protocol-version': '2025-06-18' });
  assert.equal(r.status, 200, r.body.slice(0, 300));
  const sc = r.rpc?.result?.structuredContent;
  assert.ok(sc?.url, JSON.stringify(r.rpc));
  const url = new URL(sc.url);
  const id = url.pathname.split('/').pop()!;
  return { url, id, token: url.hash.slice(1), ref: sc.ref };
}

function post(h: Harness, id: string, body: Buffer, headers: Record<string, string> = {}) {
  return raw(h, 'POST', `/upload/${id}`, { headers: { 'content-type': 'application/octet-stream', ...headers }, body });
}

describe('uploads', () => {
  let h: Harness;
  let access: string;
  before(async () => {
    h = await startHarness({ maxInputMb: 1 });
    access = (await login(h)).access;
    assert.equal((await mcp(h, access, INIT)).status, 200);
  });
  after(async () => { await h.close(); });

  test('create_upload_link returns a one-time fragment-token URL bound to the caller', async () => {
    const l = await uploadLink(h, access, 'the <b>clip</b>');
    assert.equal(l.url.origin, h.base);
    assert.match(l.id, /^[A-Za-z0-9_-]{24}$/);
    assert.match(l.token, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(l.ref, `upload:${l.id}`);
    const page = await raw(h, 'GET', `/upload/${l.id}`);
    assert.equal(page.status, 200);
    const csp = String(page.headers['content-security-policy']);
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /connect-src 'self'/);
    assert.match(csp, /script-src 'nonce-[A-Za-z0-9+/=]+'/);
    assert.ok(!page.body.includes(l.token), 'token must never be rendered by the server');
    assert.ok(page.body.includes('the &lt;b&gt;clip&lt;/b&gt;'));
    assert.equal(page.headers['cache-control'], 'no-store');
    const listed = await mcp(h, access, { jsonrpc: '2.0', id: 4, method: 'tools/list', params: {} }, { 'mcp-protocol-version': '2025-06-18' });
    const tool = listed.rpc.result.tools.find((t: { name: string }) => t.name === 'create_upload_link');
    assert.equal(tool.annotations.readOnlyHint, false);
    assert.equal(tool.annotations.destructiveHint, false);
    assert.equal(tool.annotations.openWorldHint, false);
  });

  test('token required; non-media 415; too big 413; then a real image succeeds once', async () => {
    const l = await uploadLink(h, access);
    assert.equal((await post(h, l.id, PNG)).status, 403, 'no token');
    assert.equal((await post(h, l.id, PNG, { 'x-upload-token': 'A'.repeat(43) })).status, 403, 'wrong token');
    assert.equal((await post(h, l.id, PNG, { 'x-upload-token': l.token, origin: 'https://evil.example' })).status, 403, 'cross-site');
    const html = await post(h, l.id, Buffer.from('<html><script>alert(1)</script></html>'.padEnd(200, ' ')), { 'x-upload-token': l.token });
    assert.equal(html.status, 415);
    const big = await post(h, l.id, Buffer.concat([PNG, Buffer.alloc(1024 * 1024 + 10)]), { 'x-upload-token': l.token });
    assert.equal(big.status, 413);
    const ok = await post(h, l.id, PNG, { 'x-upload-token': l.token, 'x-file-name': encodeURIComponent('../../etc/my "clip".png') });
    assert.equal(ok.status, 200, ok.body);
    const j = JSON.parse(ok.body);
    assert.equal(j.ref, `upload:${l.id}`);
    assert.equal(j.kind, 'image');
    assert.equal(j.name, 'my clip.png');
    /* single use */
    assert.equal((await post(h, l.id, PNG, { 'x-upload-token': l.token })).status, 404);
    assert.equal((await raw(h, 'GET', `/upload/${l.id}`)).status, 404);
    /* nothing but the upload and its metadata is left on disk */
    const dir = path.join(h.dataDir, 'uploads', ownerKey('owner'));
    const files = fs.readdirSync(dir).filter((n) => n.startsWith(l.id) || n.startsWith('.'));
    assert.deepEqual(files.sort(), [l.id, `${l.id}.json`]);
    assert.equal(fs.statSync(path.join(dir, l.id)).mode & 0o777, 0o600);
    assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
    /* list_media sees it */
    const lm = await mcp(h, access, { jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'list_media', arguments: {} } }, { 'mcp-protocol-version': '2025-06-18' });
    assert.ok(JSON.stringify(lm.rpc).includes(`upload:${l.id}`), JSON.stringify(lm.rpc).slice(0, 400));
  });

  test('declared Content-Length over the limit is refused before reading (413)', async () => {
    const l = await uploadLink(h, access);
    const r = await post(h, l.id, Buffer.alloc(10), { 'x-upload-token': l.token, 'content-length': String(5 * 1024 * 1024) }).catch((e: Error) => ({ status: -1, err: e }));
    assert.ok(r.status === 413 || r.status === -1, `status ${r.status}`);
  });

  test('traversal-looking ids are 404', async () => {
    for (const p of ['/upload/..%2f..%2foauth.json', '/upload/%2e%2e', '/upload/../oauth.json', '/upload/%2e%2e%2fsecret', '/files/..%2fsecret?exp=9999999999&sig=x',
      '/files/%2e%2e?exp=1&sig=x', '/files/../../secret', '/upload/AAAAAAAAAAAAAAAAAAAAAAAA', '/upload/a/b']) {
      const r = await raw(h, 'GET', p);
      assert.equal(r.status, 404, p);
    }
    const r = await raw(h, 'POST', '/upload/..%2f..%2foauth.json', { headers: { 'x-upload-token': 'x' }, body: PNG });
    assert.equal(r.status, 404);
  });

  test('signed downloads: valid 200 attachment; tampered or expired 403', async () => {
    const store = new RemoteMediaStore(h.cfg, KEY);
    const tmp = path.join(h.dataDir, 'tmp-render.png');
    fs.writeFileSync(tmp, PNG);
    const saved = await store.saveOutput('owner', 'My Render <final>', 'png', tmp);
    // the resource_link URI IS the signed https download link (clients open it directly)
    assert.equal(saved.uri, saved.url);
    assert.match(saved.uri, /^http:\/\/127\.0\.0\.1:\d+\/files\/[A-Za-z0-9_-]{24}\/\d+\/[A-Za-z0-9_-]+\/My_Render_final\.png$/);
    assert.equal(saved.mime, 'image/png');
    assert.equal(saved.bytes, PNG.length);
    const u = new URL(saved.url!);
    assert.equal(u.origin, h.base);
    assert.equal(u.search, '', 'no signature in the query string');
    const ok = await raw(h, 'GET', u.pathname + u.search);
    assert.equal(ok.status, 200);
    assert.ok(ok.buf.equals(PNG));
    assert.equal(ok.headers['content-type'], 'image/png');
    assert.match(String(ok.headers['content-disposition']), /^attachment; filename="My_Render_final.png"/);
    assert.equal(ok.headers['x-content-type-options'], 'nosniff');
    assert.equal(ok.headers['cache-control'], 'no-store');
    const id = saved.id!;
    const [, , , expStr, s] = u.pathname.split('/') as [string, string, string, string, string];
    const exp = Number(expStr);
    const flip = s.slice(0, -1) + (s.endsWith('A') ? 'B' : 'A');
    assert.equal((await raw(h, 'GET', `/files/${id}/${exp}/${flip}/x`)).status, 403, 'tampered signature');
    assert.equal((await raw(h, 'GET', `/files/${id}/${exp + 1}/${s}/x`)).status, 403, 'tampered expiry');
    assert.equal((await raw(h, 'GET', `/files/${id}?exp=${exp}&sig=${s}`)).status, 404, 'old query-string form is rejected');
    assert.equal((await raw(h, 'GET', `/files/${id}/${exp}`)).status, 404, 'no signature');
    const other = 'B'.repeat(24);
    assert.equal((await raw(h, 'GET', `/files/${other}/${exp}/${s}/x`)).status, 403, 'signature of another id');
    const past = Math.floor(Date.now() / 1000) - 10;
    assert.equal((await raw(h, 'GET', `/files/${id}/${past}/${sig(id, past)}/x`)).status, 403, 'expired');
    const forged = sig(other, exp);
    assert.equal((await raw(h, 'GET', `/files/${other}/${exp}/${forged}/x`)).status, 404, 'valid signature, unknown id');
    assert.ok(exp - Date.now() / 1000 <= 24 * 3600 + 5, 'signed URL lifetime ≤ 24 h');
  });

  test('RemoteMediaStore: refs, owner isolation, expiry sweep', async () => {
    const store = new RemoteMediaStore(h.cfg, KEY);
    const tmp = path.join(h.dataDir, 'tmp-render2.png');
    fs.writeFileSync(tmp, PNG);
    const saved = await store.saveOutput('owner', 'iso', 'png', tmp);
    const mine = await store.resolveInput(`render:${saved.id}`, 'owner');
    assert.equal(mine.kind, 'image');
    assert.equal(mine.name, 'iso.png');
    await assert.rejects(store.resolveInput(`render:${saved.id}`, 'guest:someone'), /no such render/);
    for (const bad of ['upload:../../oauth.json', 'render:' + 'A'.repeat(23), '/etc/passwd', 'upload:%2e%2e', 'file:///etc/passwd', '']) {
      await assert.rejects(store.resolveInput(bad, 'owner'), /input must be/);
    }
    const guestList = await store.listMedia('guest:someone');
    assert.equal(guestList.length, 0);
    const ownerList = await store.listMedia('owner');
    assert.ok(ownerList.some((m) => m.ref === `render:${saved.id}`));
    /* expire it and sweep */
    const metaFile = path.join(h.dataDir, 'renders', ownerKey('owner'), `${saved.id}.json`);
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    meta.expires = Date.now() - 1;
    fs.writeFileSync(metaFile, JSON.stringify(meta));
    await store.sweep();
    assert.equal(fs.existsSync(metaFile), false);
    assert.equal(fs.existsSync(path.join(h.dataDir, 'renders', ownerKey('owner'), `${saved.id}.png`)), false);
    await assert.rejects(store.resolveInput(`render:${saved.id}`, 'owner'), /no such render/);
  });

  test('an upload link of one subject cannot be listed or resolved by another', async () => {
    const l = await uploadLink(h, access);
    assert.equal((await post(h, l.id, PNG, { 'x-upload-token': l.token })).status, 200);
    const store = new RemoteMediaStore(h.cfg, KEY);
    assert.equal((await store.resolveInput(`upload:${l.id}`, 'owner')).kind, 'image');
    await assert.rejects(store.resolveInput(`upload:${l.id}`, 'guest:abc'), /no such upload/);
  });
});
