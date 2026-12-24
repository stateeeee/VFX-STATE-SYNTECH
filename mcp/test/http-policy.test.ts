/* Per-code limits (default = unlimited, optional quota): invite fields, GuestPolicy, admin CLI flags, offline_access. */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runAdmin } from '../src/http/admin.js';
import { GuestPolicy } from '../src/http/policy.js';
import { OAuthStore, type InviteRec } from '../src/http/store.js';
import { UNLIMITED } from '../src/policy.js';
import { INIT, mcp, openConsent, pkce, raw, register, startHarness, submitConsent, token, PASS, type Harness } from './http-harness.test.js';

async function mkStore(extra: Partial<InviteRec> = {}, raw_?: Record<string, unknown>): Promise<{ store: OAuthStore; dir: string }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vfx-policy-'));
  const store = new OAuthStore(dir);
  await store.load();
  if (raw_) {
    fs.writeFileSync(store.file, JSON.stringify({ version: 1, clients: {}, families: {}, invites: { g1: raw_ } }));
    await store.load();
  } else {
    await store.mutate((d) => {
      d.invites.g1 = { id: 'g1', hash: 'h', created: Date.now(), expires: Date.now() + 86_400_000, maxUses: 5, uses: 0, videos: 3, videosUsed: 0, maxSeconds: 30, watermark: true, ...extra };
    });
  }
  return { store, dir };
}

async function cli(h: Harness, args: string[]): Promise<{ rc: number; out: string; err: string }> {
  let out = '', err = '';
  const o = process.stdout.write.bind(process.stdout), e = process.stderr.write.bind(process.stderr);
  (process.stdout as unknown as { write: (s: string) => boolean }).write = (s: string) => { out += s; return true; };
  (process.stderr as unknown as { write: (s: string) => boolean }).write = (s: string) => { err += s; return true; };
  try { return { rc: await runAdmin(h.cfg, args, 0), out, err }; } finally {
    (process.stdout as unknown as { write: typeof o }).write = o;
    (process.stderr as unknown as { write: typeof e }).write = e;
  }
}

describe('GuestPolicy', () => {
  test('limits come from the invite; owner is unlimited', async () => {
    const { store, dir } = await mkStore();
    try {
      const p = new GuestPolicy(store);
      const l = await p.limits('guest:g1');
      assert.equal(l.videosLeft, 3); assert.equal(l.videosTotal, 3); assert.equal(l.maxVideoSeconds, 30); assert.equal(l.watermark, true);
      assert.ok(l.expiresAt);
      assert.equal(await p.limits('owner'), UNLIMITED);
      for (let i = 0; i < 20; i++) await p.reserveVideo('owner');
      await assert.rejects(p.limits('weird'), /access has ended/);
      await assert.rejects(p.reserveVideo('guest:nope'), /access has ended/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  test('default code (no quota fields) is unlimited and has no watermark', async () => {
    const base = { id: 'g1', hash: 'h', created: 1, expires: Date.now() + 1e6, maxUses: 5, uses: 0 };
    for (const extra of [{}, { videos: 'x', videosUsed: -4, maxSeconds: 99999, watermark: 'yes' }]) {
      const { store, dir } = await mkStore({}, { ...base, ...extra });
      try {
        const p = new GuestPolicy(store);
        const l = await p.limits('guest:g1');
        assert.equal(l.maxVideoSeconds, undefined); assert.equal(l.videosLeft, undefined); assert.equal(l.videosTotal, undefined);
        assert.equal(l.watermark, false); assert.ok(!('maxVideoSeconds' in l));
        for (let i = 0; i < 30; i++) await (await p.reserveVideo('guest:g1')).refund();
        for (let i = 0; i < 30; i++) await p.reserveVideo('guest:g1');
        assert.equal(store.invite('g1')!.videosUsed, 0);
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
  });

  test('old invite with quota fields keeps them; bad values are dropped', async () => {
    const base = { id: 'g1', hash: 'h', created: 1, expires: Date.now() + 1e6, maxUses: 5, uses: 0 };
    {
      const { store, dir } = await mkStore({}, { ...base, videos: 3, maxSeconds: 30, watermark: true });
      try {
        const l = await new GuestPolicy(store).limits('guest:g1');
        assert.equal(l.videosTotal, 3); assert.equal(l.videosLeft, 3); assert.equal(l.maxVideoSeconds, 30); assert.equal(l.watermark, true);
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
  });

  test('reserve until empty, exact error, refund idempotent and never below 0', async () => {
    const { store, dir } = await mkStore();
    try {
      const p = new GuestPolicy(store);
      const rs = [await p.reserveVideo('guest:g1'), await p.reserveVideo('guest:g1'), await p.reserveVideo('guest:g1')];
      await assert.rejects(p.reserveVideo('guest:g1'), { message: 'Your access code has no video renders left (3 of 3 used). Previews and stills are still available.' });
      assert.equal((await p.limits('guest:g1')).videosLeft, 0);
      await rs[0]!.refund(); await rs[0]!.refund();
      assert.equal((await p.limits('guest:g1')).videosLeft, 1);
      await p.reserveVideo('guest:g1');
      await rs[1]!.refund(); await rs[2]!.refund(); await rs[2]!.refund();
      assert.equal((await p.limits('guest:g1')).videosLeft, 2);
      await store.mutate((d) => { d.invites.g1!.videosUsed = 0; });
      await rs[1]!.refund();
      assert.equal(store.invite('g1')!.videosUsed, 0);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  test('10 parallel reserves on 3 → exactly 3 succeed', async () => {
    const { store, dir } = await mkStore();
    try {
      const p = new GuestPolicy(store);
      const r = await Promise.allSettled(Array.from({ length: 10 }, () => p.reserveVideo('guest:g1')));
      assert.equal(r.filter((x) => x.status === 'fulfilled').length, 3);
      assert.equal(store.invite('g1')!.videosUsed, 3);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  test('revoked and expired guests: access ended', async () => {
    for (const extra of [{ revoked: true }, { expires: Date.now() - 1000 }]) {
      const { store, dir } = await mkStore(extra);
      try {
        const p = new GuestPolicy(store);
        await assert.rejects(p.limits('guest:g1'), { message: 'Your access has ended (the code was revoked or expired).' });
        await assert.rejects(p.reserveVideo('guest:g1'), { message: 'Your access has ended (the code was revoked or expired).' });
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
  });
});

describe('admin CLI quota flags + offline_access', () => {
  let h: Harness;
  before(async () => { h = await startHarness(); });
  after(async () => { await h.close(); });

  test('flag validation, defaults, --no-watermark, list output', async () => {
    for (const bad of [['--videos', '1001'], ['--videos', 'x'], ['--videos', '-1'], ['--max-seconds', '0'], ['--max-seconds', '3601'], ['--max-seconds', 'abc'], ['--no-watermark=1'], ['--videos']]) {
      const r = await cli(h, ['invite', 'create', ...bad]);
      assert.equal(r.rc, 1, `accepted ${bad.join(' ')}`);
    }
    const d = await cli(h, ['invite', 'create', '--label', 'defaults']);
    assert.equal(d.rc, 0);
    assert.match(d.out, /Limits: videos unlimited · max length: server limit · watermark off/);
    const legacy = await cli(h, ['invite', 'create', '--label', 'legacy', '--no-watermark']);
    assert.equal(legacy.rc, 0, legacy.err);
    assert.match(legacy.out, /watermark off/);
    const c = await cli(h, ['invite', 'create', '--label', 'custom', '--videos', '2', '--max-seconds', '30', '--watermark']);
    assert.equal(c.rc, 0, c.err);
    assert.match(c.out, /Limits: videos 2 · max 30 s · watermark on/);
    const l = await cli(h, ['invite', 'list']);
    assert.match(l.out, /videos unlimited · max length: server limit · watermark off/);
    assert.match(l.out, /videos 0\/2 · max 30 s · watermark on/);
    // the code made with --videos 2 refuses the 3rd render, refunds on failure, shows the watermark
    const store = new OAuthStore(h.cfg.dataDir); await store.load();
    const rec = store.invites().find((i) => i.label === 'custom')!;
    assert.equal(rec.videos, 2); assert.equal(rec.maxSeconds, 30); assert.equal(rec.watermark, true);
    const p = new GuestPolicy(store); const who = `guest:${rec.id}`;
    assert.equal((await p.limits(who)).watermark, true);
    const r1 = await p.reserveVideo(who); await p.reserveVideo(who);
    await assert.rejects(p.reserveVideo(who), /no video renders left \(2 of 2 used\)/);
    await r1.refund();
    assert.equal((await p.limits(who)).videosLeft, 1);
    const dRec = store.invites().find((i) => i.label === 'defaults')!;
    assert.equal(dRec.videos, undefined); assert.equal(dRec.maxSeconds, undefined); assert.equal(dRec.watermark, false);
    assert.ok(dRec.expires - dRec.created > 360 * 86_400_000 && dRec.maxUses === 20);
  });

  test('metadata lists offline_access; "vfx:render offline_access" and "offline_access" grants work on /mcp', async () => {
    const m = JSON.parse((await raw(h, 'GET', '/.well-known/oauth-authorization-server')).body);
    assert.ok(m.scopes_supported.includes('offline_access'));
    for (const scope of ['vfx:render offline_access', 'offline_access']) {
      const cid = String((await register(h)).json.client_id);
      const { verifier, challenge } = pkce();
      const redirect = 'http://127.0.0.1:9999/cb';
      const c = await openConsent(h, { response_type: 'code', client_id: cid, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state: 's', resource: `${h.base}/mcp`, scope });
      assert.equal(c.res.status, 200);
      const r = await submitConsent(h, c, PASS);
      assert.equal(r.status, 303);
      const code = new URL(String(r.headers.location)).searchParams.get('code') ?? '';
      const t = await token(h, { grant_type: 'authorization_code', code, client_id: cid, redirect_uri: redirect, code_verifier: verifier, resource: `${h.base}/mcp` });
      assert.equal(t.status, 200, t.body);
      assert.ok(String(t.json.scope).split(' ').includes('vfx:render'));
      assert.ok(String(t.json.scope).split(' ').includes('offline_access'));
      assert.equal((await mcp(h, String(t.json.access_token), INIT)).status, 200);
      const rt = await token(h, { grant_type: 'refresh_token', refresh_token: String(t.json.refresh_token), client_id: cid });
      assert.equal(rt.status, 200, rt.body);
    }
  });
});

/* ---------------- audit fixes ---------------- */
import http from 'node:http';
import { FailureGate } from '../src/http/ratelimit.js';
import { clientIp, parseTrustedProxies } from '../src/http/util.js';
import { RemoteMediaStore } from '../src/http/remoteStore.js';
import { FORM, form, login } from './http-harness.test.js';

const PNG8 = Buffer.concat([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'), Buffer.alloc(60, 7)]);

describe('sign-in brute force', () => {
  let h: Harness;
  before(async () => { h = await startHarness({ extraEnv: { VFX_SYNTECH_TRUST_PROXY: '1' } }); });
  after(async () => { await h.close(); });

  async function consent(): Promise<{ c: Awaited<ReturnType<typeof openConsent>>; }> {
    const cid = String((await register(h)).json.client_id);
    const { challenge } = pkce();
    const c = await openConsent(h, { response_type: 'code', client_id: cid, redirect_uri: 'http://127.0.0.1:9999/cb', code_challenge: challenge, code_challenge_method: 'S256', state: 's', resource: `${h.base}/mcp`, scope: 'vfx:render' });
    return { c };
  }
  const post = (c: Awaited<ReturnType<typeof openConsent>>, secret: string, ip: string) => raw(h, 'POST', '/oauth/authorize', {
    headers: { ...FORM, cookie: c.cookie, origin: h.base, 'x-forwarded-for': ip },
    body: form({ pid: c.pid, csrf: c.csrf, secret, action: 'allow' }),
  });

  test('a parallel burst of 60 cannot slip the correct passphrase through; another IP can still sign in', async () => {
    const { c } = await consent();
    const reqs = Array.from({ length: 60 }, (_, i) => post(c, i === 30 ? PASS : `wrong-guess-${i}`, '198.51.100.1'));
    const res = await Promise.all(reqs);
    assert.ok(res.every((r) => r.status !== 303), 'a code was issued inside the burst');
    assert.ok(res.filter((r) => r.status === 401).length <= 2, 'more than two guesses were evaluated');
    assert.ok(res.some((r) => r.status === 429));
    /* the attacker's IP is now blocked even with the right passphrase */
    assert.equal((await post((await consent()).c, PASS, '198.51.100.1')).status, 429);
    /* the owner, from elsewhere, is not locked out by that one address */
    const ok = await post((await consent()).c, PASS, '203.0.113.9');
    assert.equal(ok.status, 303, ok.body.slice(0, 200));
  });

  test('FailureGate: one source cannot trigger the global lockout, three can; unfail takes an attempt back', () => {
    let t = 1_000_000;
    const g = new FailureGate(5, 900_000, 20, 300_000, () => t);
    for (let i = 0; i < 100; i++) g.fail('a');
    assert.equal(g.check('b').ok, true);
    const g2 = new FailureGate(5, 900_000, 20, 300_000, () => t);
    for (let i = 0; i < 30; i++) g2.fail(['a', 'b', 'c'][i % 3]!);
    assert.equal(g2.check('d').ok, false);
    const g3 = new FailureGate(2, 900_000, 20, 300_000, () => t);
    g3.fail('x'); g3.fail('x'); assert.equal(g3.check('x').ok, false);
    g3.unfail('x'); assert.equal(g3.check('x').ok, true);
  });
});

describe('disk budget, trusted proxies, signed paths', () => {
  const KEY = Buffer.alloc(32, 3);
  test('global budget and per-guest render quota (owner unlimited)', async () => {
    const h = await startHarness();
    try {
      const tmp = path.join(h.dataDir, 't.png');
      fs.writeFileSync(tmp, PNG8);
      const probe = new RemoteMediaStore(h.cfg, KEY);
      await probe.saveOutput('guest:g1', 'a', 'png', tmp);
      const one = await probe.diskUsed(); /* one render + its metadata */
      fs.rmSync(h.dataDir + '/renders', { recursive: true, force: true });
      const s = new RemoteMediaStore(h.cfg, KEY, { maxDiskBytes: Math.floor(one * 2.5), guestRenderBytes: Math.floor(one * 1.5) });
      await s.saveOutput('guest:g1', 'a', 'png', tmp);
      await assert.rejects(s.saveOutput('guest:g1', 'b', 'png', tmp), /render storage is full/);
      await s.saveOutput('owner', 'c', 'png', tmp); /* owner: only the global budget applies */
      await assert.rejects(s.saveOutput('owner', 'd', 'png', tmp), /server storage is full/);
      const big = new RemoteMediaStore(h.cfg, KEY, { maxDiskBytes: 1e9, guestRenderBytes: 1e9 });
      await big.saveOutput('guest:g1', 'e', 'png', tmp);
    } finally { await h.close(); }
  });

  test('an upload over the global budget is refused with 507', async () => {
    const h = await startHarness({ maxDiskBytes: 100 });
    try {
      const { access } = await login(h);
      const call = await mcp(h, access, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'create_upload_link', arguments: {} } }, { 'mcp-protocol-version': '2025-06-18' });
      const url = new URL(call.rpc.result.structuredContent.url as string);
      const r = await raw(h, 'POST', url.pathname, { headers: { 'x-upload-token': url.hash.slice(1), 'content-type': 'application/octet-stream' }, body: PNG8 });
      assert.equal(r.status, 507, r.body);
    } finally { await h.close(); }
  });

  test('X-Forwarded-For only from loopback or a listed proxy', () => {
    const mk = (peer: string, xff: string) => ({ socket: { remoteAddress: peer }, headers: { 'x-forwarded-for': xff } }) as unknown as http.IncomingMessage;
    assert.equal(clientIp(mk('127.0.0.1', '9.9.9.9'), true), '9.9.9.9');
    assert.equal(clientIp(mk('::ffff:127.0.0.1', '9.9.9.9'), true), '9.9.9.9');
    assert.equal(clientIp(mk('8.8.8.8', '9.9.9.9'), true), '8.8.8.8');
    assert.equal(clientIp(mk('10.0.0.5', '9.9.9.9'), true, parseTrustedProxies('10.0.0.5, bogus')), '9.9.9.9');
    assert.equal(clientIp(mk('127.0.0.1', '9.9.9.9'), false), '127.0.0.1');
  });
});
