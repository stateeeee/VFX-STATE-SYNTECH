/* Sessions and the file they live in: renewals (one minute of grace, theft detection without a list), the number of sessions
 * per access code, codes that ended, registered apps, and oauth.json when it cannot be read or two processes write it. */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runAdmin } from '../src/http/admin.js';
import { FailureGate } from '../src/http/ratelimit.js';
import { MAX_CLIENTS, OAuthStore, type ClientRec, type FamilyRec } from '../src/http/store.js';
import { PresetStore } from '../src/presets.js';
import { INIT, PASS, getCode, login, mcp, openConsent, pkce, raw, register, startHarness, token, FORM, form, type Harness } from './http-harness.test.js';

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const DAY = 86_400_000;
const later = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** the store as a second process sees it (the way the admin command works) */
async function outside(h: Harness): Promise<OAuthStore> { const s = new OAuthStore(h.dataDir); await s.load(); return s; }

describe('sessions', () => {
  let h: Harness;
  before(async () => { h = await startHarness({ extraEnv: { VFX_SYNTECH_TRUST_PROXY: '1' } }); });
  after(async () => { await h.close(); });
  const renew = (refresh: string, clientId: string) => token(h, { grant_type: 'refresh_token', refresh_token: refresh, client_id: clientId });
  const idOf = (refresh: string) => refresh.split('.')[1]!;
  async function code(extra: Record<string, unknown> = {}): Promise<{ id: string; code: string }> {
    const id = crypto.randomBytes(6).toString('hex'), c = `syni_${crypto.randomBytes(24).toString('base64url')}`;
    await (await outside(h)).mutate((d) => { d.invites[id] = { id, hash: sha(c), created: Date.now(), expires: Date.now() + DAY, maxUses: 20, uses: 0, videosUsed: 0, watermark: false, ...extra }; });
    return { id, code: c };
  }

  test('the token just replaced gets the same answer for a minute: a lost reply or two processes do not sign the app out', async () => {
    const s = await login(h);
    const all = await Promise.all([1, 2, 3, 4].map(() => renew(s.refresh, s.clientId)));
    for (const r of all) { assert.equal(r.status, 200, r.body); assert.equal(r.json.refresh_token, all[0]!.json.refresh_token); assert.equal(r.json.access_token, all[0]!.json.access_token); }
    const again = await renew(s.refresh, s.clientId);
    assert.equal(again.json.refresh_token, all[0]!.json.refresh_token);
    assert.equal((await mcp(h, String(again.json.access_token), INIT)).status, 200);
    assert.equal((await renew(s.refresh, 'C'.repeat(32))).status, 400, 'not for another app');
    /* the successor goes on normally */
    const next = await renew(String(again.json.refresh_token), s.clientId);
    assert.equal(next.status, 200);
    assert.notEqual(next.json.refresh_token, again.json.refresh_token);
  });

  test('after the minute, or 60 renewals later, a genuine old token closes the session; a made-up one does nothing', async () => {
    const s = await login(h);
    let last = String((await renew(s.refresh, s.clientId)).json.refresh_token);
    const [v, id, rnd] = s.refresh.split('.');
    for (const fake of [`${v}.${id}.${rnd}.${'A'.repeat(43)}`, `${v}.${id}.${crypto.randomBytes(32).toString('base64url')}.${s.refresh.split('.')[3]}`]) assert.equal((await renew(fake, s.clientId)).status, 400);
    for (let i = 0; i < 60; i++) { const r = await renew(last, s.clientId); assert.equal(r.status, 200, `${i}: ${r.body}`); last = String(r.json.refresh_token); }
    assert.ok((await outside(h)).family(id!), 'the made-up tokens closed nothing');
    assert.equal((await renew(s.refresh, s.clientId)).status, 400);
    assert.equal((await renew(last, s.clientId)).status, 400, 'the session is closed');

    const t = await login(h);
    const n = await renew(t.refresh, t.clientId);
    await (await outside(h)).mutate((d) => { d.families[idOf(t.refresh)]!.last!.at -= 61_000; });
    assert.equal((await renew(t.refresh, t.clientId)).status, 400);
    assert.equal((await renew(String(n.json.refresh_token), t.clientId)).status, 400, 'used after the minute: closed');
  });

  test('tokens made before 0.2.0 keep working, are renewed into signed ones, and are still recognised when reused', async () => {
    const s = await login(h), old = crypto.randomBytes(32).toString('base64url');
    await (await outside(h)).mutate((d) => { d.families[idOf(s.refresh)]!.current = sha(old); });
    const r = await renew(old, s.clientId);
    assert.equal(r.status, 200, r.body);
    assert.match(String(r.json.refresh_token), /^r1\./);
    assert.equal((await renew(old, s.clientId)).json.refresh_token, r.json.refresh_token, 'the minute holds for them too');
    const r2 = await renew(String(r.json.refresh_token), s.clientId);
    assert.equal(r2.status, 200);
    assert.equal((await renew(old, s.clientId)).status, 400);
    assert.equal((await renew(String(r2.json.refresh_token), s.clientId)).status, 400);
  });

  test('a session closed while it is being renewed does not come back', async () => {
    const s = await login(h);
    const [r] = await Promise.all([renew(s.refresh, s.clientId), raw(h, 'POST', '/oauth/revoke', { headers: FORM, body: form({ token: s.refresh, client_id: s.clientId }) })]);
    assert.ok(r.status === 200 || r.status === 400);
    assert.equal((await outside(h)).family(idOf(s.refresh)), undefined);
  });

  test('a code has N sessions at the same time, not N sign-ins ever: one more closes the longest unused', async () => {
    const c = await code({ maxUses: 2 });
    const a = await login(h, c.code), b = await login(h, c.code);
    const a2 = await renew(a.refresh, a.clientId); /* the first app is in use: the second is the longest unused */
    const d = await login(h, c.code);
    assert.equal((await mcp(h, b.access, INIT)).status, 401);
    assert.equal((await mcp(h, String(a2.json.access_token), INIT)).status, 200);
    assert.equal((await mcp(h, d.access, INIT)).status, 200);
    for (let i = 0; i < 4; i++) await login(h, c.code);
    const st = await outside(h);
    assert.equal(st.families().filter((f) => f.sub === `guest:${c.id}`).length, 2);
    assert.equal(st.invite(c.id)!.uses, 7);
  });

  test('a right code that ended says so and is no failed attempt; a wrong one does not', async () => {
    const ask = async (secret: string, ip: string) => {
      const cid = String((await register(h)).json.client_id);
      const cons = await openConsent(h, { response_type: 'code', client_id: cid, redirect_uri: 'http://127.0.0.1:9999/cb', code_challenge: pkce().challenge, code_challenge_method: 'S256' });
      return raw(h, 'POST', '/oauth/authorize', { headers: { ...FORM, cookie: cons.cookie, origin: h.base, 'x-forwarded-for': ip }, body: form({ pid: cons.pid, csrf: cons.csrf, secret, action: 'allow' }) });
    };
    const over = await code({ expires: Date.now() - 1000 }), off = await code({ revoked: true });
    for (let i = 0; i < 7; i++) assert.match((await ask(over.code, '203.0.113.20')).body, /This access code expired on \d{4}-\d\d-\d\d/);
    assert.match((await ask(off.code, '203.0.113.20')).body, /switched off/);
    const wrong = await ask(`syni_${'x'.repeat(32)}`, '203.0.113.20');
    assert.equal(wrong.status, 401);
    assert.match(wrong.body, /Wrong passphrase or access code/);
    /* a code copied from an e-mail with the blanks around it */
    const copied = await code();
    assert.ok([302, 303].includes((await ask(` ${copied.code}\r\n`, '203.0.113.20')).status));
    /* a customer's own sign-in does not wipe the wrong passphrases typed from the same address */
    const good = await code();
    for (let i = 0; i < 4; i++) assert.equal((await ask(`wrong guess ${i}`, '203.0.113.21')).status, 401);
    assert.equal((await ask(good.code, '203.0.113.21')).status, 303);
    assert.equal((await ask('wrong guess 5', '203.0.113.21')).status, 401);
    assert.equal((await ask(good.code, '203.0.113.21')).status, 429);
  });

  test('the brake on passphrase guessing does not touch access codes', () => {
    let t = 1e6;
    const g = new FailureGate(5, 900_000, 20, 300_000, () => t);
    for (let i = 0; i < 60; i++) g.fail(`a${i % 12}`);
    assert.equal(g.check('customer').ok, false, 'a passphrase waits');
    assert.equal(g.check('customer', true).ok, true, 'a code does not');
    assert.equal(g.check('a1', true).ok, false, 'an address that keeps failing does');
    const k = new FailureGate(5, 900_000, 20, 300_000, () => t);
    for (let i = 0; i < 600; i++) k.fail(`b${i % 200}`, true);
    assert.equal(k.check('owner').ok, true, 'wrong codes do not close the door to the owner');
    t += 1;
  });

  test('an owner passphrase that looks like a customer code is refused at the start', async () => {
    const { hashOwnerPassphrase } = await import('../src/http/oauth.js');
    await assert.rejects(hashOwnerPassphrase(`syni_${'a'.repeat(32)}`, Buffer.alloc(32)), /looks like a customer access code/);
  });
});

describe('oauth.json', () => {
  const dirs: string[] = [];
  const dir = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vfx-store-')); dirs.push(d); return d; };
  after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
  const invite = (id: string) => ({ id, hash: sha(id), created: Date.now(), expires: Date.now() + DAY, maxUses: 5, uses: 0, videosUsed: 0, watermark: false });

  test('only a missing file is a first start; unreadable or damaged stops the start and changes nothing', async () => {
    const d = dir(), file = path.join(d, 'oauth.json');
    await new OAuthStore(d).load();
    fs.mkdirSync(file); /* "there but cannot be read", also for root */
    await assert.rejects(new OAuthStore(d).load(), /cannot be read \(EISDIR\).*access codes/);
    fs.rmdirSync(file);
    for (const bad of ['', '{"version":1,"invites":{"a"', '{"version":9,"invites":{}}']) {
      fs.writeFileSync(file, bad);
      await assert.rejects(new OAuthStore(d).load(), /is damaged or was written by another version/);
      assert.equal(fs.readFileSync(file, 'utf8'), bad);
    }
  });

  test('a running server keeps its codes when the file goes bad under it, and never writes over one it cannot read', async () => {
    const d = dir(), s = new OAuthStore(d), file = s.file;
    await s.load();
    await s.mutate((x) => { x.invites.a = invite('a'); });
    fs.writeFileSync(file, '{"half":');
    await s.refresh(true);
    assert.ok(s.invite('a'));
    assert.equal(fs.readdirSync(d).filter((n) => n.includes('.corrupt-')).length, 1);
    await s.refresh(true);
    assert.equal(fs.readdirSync(d).filter((n) => n.includes('.corrupt-')).length, 1, 'one copy, not one per look');
    await s.mutate((x) => { x.invites.b = invite('b'); });
    const again = new OAuthStore(d); await again.load();
    assert.ok(again.invite('a') && again.invite('b'));
    fs.rmSync(file); fs.mkdirSync(file); fs.writeFileSync(path.join(file, 'backup'), 'x');
    await s.mutate((x) => { x.invites.c = invite('c'); });
    assert.ok(s.invite('a') && s.invite('c'));
    assert.ok(fs.existsSync(path.join(file, 'backup')), 'not overwritten');
    fs.rmSync(file, { recursive: true });
    await s.refresh(true);
    await s.mutate(() => {});
    const third = new OAuthStore(d); await third.load();
    assert.ok(third.invite('a') && third.invite('c'), 'written again from memory');
  });

  test('two processes writing at the same moment lose nothing; the lock of a dead one is taken over', async () => {
    const d = dir(), a = new OAuthStore(d), b = new OAuthStore(d);
    await a.load(); await b.load();
    await Promise.all(Array.from({ length: 40 }, (_, i) => (i % 2 ? a : b).mutate((x) => { x.invites[`i${i}`] = invite(`i${i}`); })));
    const c = new OAuthStore(d); await c.load();
    assert.equal(c.invites().length, 40);
    assert.ok(!fs.existsSync(`${c.file}.lock`));
    fs.writeFileSync(`${c.file}.lock`, 'dead'); fs.utimesSync(`${c.file}.lock`, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
    await c.mutate((x) => { delete x.invites.i0; });
    assert.ok(!fs.existsSync(`${c.file}.lock`));
  });

  test('invite revoke repeats itself when a server that does not know the lock writes over it', async () => {
    const h = await startHarness();
    const o = process.stdout.write.bind(process.stdout);
    try {
      const s = await outside(h); await s.mutate((x) => { x.invites.a = invite('a'); });
      const old = fs.readFileSync(s.file, 'utf8');
      (process.stdout as unknown as { write: (s: string) => boolean }).write = () => true;
      const done = runAdmin(h.cfg, ['invite', 'revoke', 'a'], 300);
      await later(100);
      fs.writeFileSync(`${s.file}.x`, old); fs.renameSync(`${s.file}.x`, s.file); /* the old server's copy */
      assert.equal(await done, 0);
    } finally { (process.stdout as unknown as { write: typeof o }).write = o; }
    try { assert.equal((await outside(h)).invite('a')!.revoked, true); } finally { await h.close(); }
  });

  test('saved presets that cannot be read are not taken for an empty list and saved over', async () => {
    const d = dir(), p = new PresetStore(d);
    await p.save('local', 'one', [{ effect: 'analog', params: {} } as never]);
    const file = path.join(d, 'presets', fs.readdirSync(path.join(d, 'presets'))[0]!);
    fs.renameSync(file, `${file}.kept`); fs.mkdirSync(file);
    await assert.rejects(p.save('local', 'two', [{ effect: 'analog', params: {} } as never]), /cannot be read right now/);
    fs.rmdirSync(file); fs.writeFileSync(file, '{"version":2,"pres');
    assert.deepEqual(await p.list('local'), []);
    assert.equal(fs.readFileSync(`${file}.corrupt`, 'utf8'), '{"version":2,"pres');
  });
});

describe('registered apps', () => {
  const app = (id: string, created: number, extra: Partial<ClientRec> = {}): ClientRec => ({ client_id: id, redirect_uris: ['https://a.b/c'], created, lastUsed: created, ...extra });
  const session = (id: string, clientId: string): FamilyRec => ({ id, sub: 'guest:x', clientId, scope: 's', resource: 'r', created: 1, current: id, expires: Date.now() + DAY, prev: [] });

  test('anonymous registrations push out each other, never an app somebody signed in with; full of live ones = refused', async () => {
    const h = await startHarness();
    try {
      const s = await outside(h), now = Date.now();
      await s.mutate((d) => {
        d.clients.live = app('live', now - 90 * DAY, { signedIn: true }); d.families.f = session('f', 'live');
        d.clients.idle = app('idle', now - 90 * DAY, { signedIn: true });
        d.clients.stale = app('stale', now - 2 * DAY);
        d.clients.liveUnmarked = app('liveUnmarked', now - 2 * DAY); d.families.g = session('g', 'liveUnmarked');
        for (let i = 0; i < MAX_CLIENTS + 50; i++) d.clients[`n${i}`] = app(`n${i}`, now - 1_000_000 + i);
      });
      assert.equal(s.client('stale'), undefined, 'never signed in, a day old');
      assert.ok(s.client('live') && s.client('idle') && s.client('liveUnmarked'));
      assert.equal(s.client('n0'), undefined, 'the oldest of the never used went first');
      const r = await register(h);
      assert.equal(r.status, 201);
      await s.refresh(true);
      assert.ok(s.client(String(r.json.client_id)) && s.client('idle'));
      /* every app in use: no room */
      await s.mutate((d) => { for (const c of Object.keys(d.clients)) d.families[`s-${c}`] = session(`s-${c}`, c); });
      const full = await register(h);
      assert.equal(full.status, 503, full.body);
      assert.ok(full.headers['retry-after']);
      await s.refresh(true);
      assert.ok(s.client('live'));
    } finally { await h.close(); }
  });

  test('a completed sign-in marks the app; records from before the mark are read by their dates', async () => {
    const h = await startHarness();
    try {
      const l = await getCode(h, PASS);
      const s = await outside(h);
      assert.equal(s.client(l.clientId)!.signedIn, true);
      const j = JSON.parse(fs.readFileSync(s.file, 'utf8'));
      j.clients.old = app('old', 1000, { lastUsed: 2000 });
      fs.writeFileSync(s.file, JSON.stringify(j));
      assert.equal((await outside(h)).client('old')!.signedIn, true);
      const gone = await openConsent(h, { response_type: 'code', client_id: 'Z'.repeat(32), redirect_uri: 'http://127.0.0.1:9999/cb', code_challenge: pkce().challenge, code_challenge_method: 'S256' });
      assert.match(gone.res.body, /remove the VFX SYNTECH connector and add it again/);
    } finally { await h.close(); }
  });
});
