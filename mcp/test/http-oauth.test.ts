/* OAuth 2.1 authorization server + the /mcp bearer gate of the HTTP transport. */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { runAdmin } from '../src/http/admin.js';
import { CimdResolver, checkCimdUrl, isPublicAddress, makeSafeLookup, validateRedirectUri } from '../src/http/clients.js';
import {
  FORM, INIT, PASS, form, getCode, login, mcp, openConsent, pkce, raw, register, startHarness, submitConsent, token, type Harness,
} from './http-harness.test.js';

describe('oauth', () => {
  let h: Harness;
  before(async () => { h = await startHarness(); });
  after(async () => { await h.close(); });

  test('metadata documents (RFC 9728 + RFC 8414)', async () => {
    for (const p of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
      const r = await raw(h, 'GET', p);
      assert.equal(r.status, 200);
      const j = JSON.parse(r.body);
      assert.equal(j.resource, `${h.base}/mcp`);
      assert.deepEqual(j.authorization_servers, [h.base]);
      assert.deepEqual(j.scopes_supported, ['vfx:render', 'offline_access']);
      assert.deepEqual(j.bearer_methods_supported, ['header']);
    }
    const r = await raw(h, 'GET', '/.well-known/oauth-authorization-server');
    const j = JSON.parse(r.body);
    assert.equal(j.issuer, h.base);
    assert.equal(j.authorization_endpoint, `${h.base}/oauth/authorize`);
    assert.equal(j.token_endpoint, `${h.base}/oauth/token`);
    assert.equal(j.registration_endpoint, `${h.base}/oauth/register`);
    assert.equal(j.revocation_endpoint, `${h.base}/oauth/revoke`);
    assert.deepEqual(j.code_challenge_methods_supported, ['S256']);
    assert.deepEqual(j.token_endpoint_auth_methods_supported, ['none']);
    assert.deepEqual(j.grant_types_supported, ['authorization_code', 'refresh_token']);
    assert.equal(j.authorization_response_iss_parameter_supported, true);
    assert.equal(j.client_id_metadata_document_supported, true);
  });

  test('DCR accepts https, loopback http and private-use schemes', async () => {
    const r = await register(h, ['https://claude.ai/api/mcp/auth_callback', 'http://localhost:33418/callback', 'http://[::1]:8080/cb', 'cursor://anysphere.cursor-retrieval/oauth/callback']);
    assert.equal(r.status, 201, r.body);
    assert.match(String(r.json.client_id), /^[A-Za-z0-9_-]{32}$/);
    assert.equal(r.json.token_endpoint_auth_method, 'none');
    assert.equal(r.json.client_secret, undefined);
    assert.equal(r.headers['cache-control'], 'no-store');
  });

  test('DCR rejects dangerous or malformed redirect URIs and metadata', async () => {
    const bad: unknown[][] = [
      ['javascript:alert(1)'], ['data:text/html,x'], ['file:///etc/passwd'], ['vbscript:x'], ['blob:https://a/b'], ['about:blank'],
      ['http://evil.example/cb'], ['https://a.example/cb#frag'], ['https://user:pw@a.example/cb'], ['not a url'], [],
      ['https://a.example/1', 'https://a.example/2', 'https://a.example/3', 'https://a.example/4', 'https://a.example/5', 'https://a.example/6'],
      [42],
    ];
    for (const uris of bad) {
      const r = await register(h, uris as string[]);
      assert.equal(r.status, 400, `accepted ${JSON.stringify(uris)}`);
      assert.match(String(r.json.error), /invalid_redirect_uri|invalid_client_metadata/);
    }
    const long = await register(h, ['https://a.example/cb'], 'x'.repeat(101));
    assert.equal(long.status, 400);
    const ctrl = await register(h, ['https://a.example/cb'], 'evil\u202eppa');
    assert.equal(ctrl.status, 400);
    const notJson = await raw(h, 'POST', '/oauth/register', { headers: { 'content-type': 'text/plain' }, body: '{}' });
    assert.equal(notJson.status, 400);
    const huge = await raw(h, 'POST', '/oauth/register', { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['https://a.example/cb'], pad: 'x'.repeat(20_000) }) });
    assert.equal(huge.status, 413);
  });

  test('full authorize → token → /mcp round trip with PKCE (2025 initialize + tools/list)', async () => {
    const l = await getCode(h);
    assert.equal(l.location.origin + l.location.pathname, l.redirect);
    assert.equal(l.location.searchParams.get('state'), 'st4te');
    assert.equal(l.location.searchParams.get('iss'), h.base);
    assert.match(l.code, /^[A-Za-z0-9_-]{43}$/);
    const t = await token(h, { grant_type: 'authorization_code', code: l.code, client_id: l.clientId, redirect_uri: l.redirect, code_verifier: l.verifier, resource: `${h.base}/mcp` });
    assert.equal(t.status, 200, t.body);
    assert.equal(t.headers['cache-control'], 'no-store');
    assert.equal(t.json.token_type, 'Bearer');
    assert.equal(t.json.expires_in, 3600);
    assert.equal(t.json.scope, 'vfx:render');
    const access = String(t.json.access_token);
    const init = await mcp(h, access, INIT);
    assert.equal(init.status, 200, init.body.slice(0, 400));
    assert.equal(init.rpc?.result?.serverInfo?.name, 'vfx-syntech');
    const list = await mcp(h, access, { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }, { 'mcp-protocol-version': '2025-06-18' });
    assert.equal(list.status, 200, list.body.slice(0, 400));
    const names = (list.rpc?.result?.tools ?? []).map((x: { name: string }) => x.name);
    assert.ok(names.includes('render_video'), `tools: ${names.join(', ')}`);
    assert.ok(names.includes('create_upload_link'), `tools: ${names.join(', ')}`);
    assert.equal(list.headers['cache-control'], 'no-store');
  });

  test('consent page: escaped client name, strict CSP, CSRF cookie', async () => {
    const r = await register(h, ['https://app.example/cb'], '<script>alert(1)</script>');
    const { challenge } = pkce();
    const c = await openConsent(h, { response_type: 'code', client_id: String(r.json.client_id), redirect_uri: 'https://app.example/cb', code_challenge: challenge, code_challenge_method: 'S256' });
    assert.equal(c.res.status, 200);
    assert.ok(!c.res.body.includes('<script>alert(1)'), 'client name not escaped');
    assert.ok(c.res.body.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
    const csp = String(c.res.headers['content-security-policy']);
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /form-action 'self' https:\/\/app\.example/);
    assert.match(csp, /script-src 'nonce-/);
    assert.match(String(c.res.headers['set-cookie']), /HttpOnly; SameSite=Strict/);
    assert.equal(c.res.headers['x-frame-options'], 'DENY');
    /* no-referrer would make browsers send "Origin: null" on the form POST (refused by the Origin check) */
    assert.equal(c.res.headers['referrer-policy'], 'same-origin');
  });

  test('wrong passphrase: re-shown with 401, never redirected; 5 failures lock the IP (429)', async () => {
    const h2 = await startHarness();
    try {
      const cid = String((await register(h2)).json.client_id);
      const { challenge } = pkce();
      const q = { response_type: 'code', client_id: cid, redirect_uri: 'http://127.0.0.1:9999/cb', code_challenge: challenge, code_challenge_method: 'S256' };
      for (let i = 0; i < 5; i++) {
        const c = await openConsent(h2, q);
        const r = await submitConsent(h2, c, 'definitely the wrong passphrase');
        assert.equal(r.status, 401);
        assert.equal(r.headers.location, undefined);
      }
      const c = await openConsent(h2, q);
      const r = await submitConsent(h2, c, PASS);
      assert.equal(r.status, 429, 'locked out after 5 failures even with the right passphrase');
      assert.ok(Number(r.headers['retry-after']) > 0);
    } finally { await h2.close(); }
  });

  test('CSRF: missing token, foreign cookie, cross-site origin are refused', async () => {
    const cid = String((await register(h)).json.client_id);
    const { challenge } = pkce();
    const q = { response_type: 'code', client_id: cid, redirect_uri: 'http://127.0.0.1:9999/cb', code_challenge: challenge, code_challenge_method: 'S256' };
    const c = await openConsent(h, q);
    const noCsrf = await raw(h, 'POST', '/oauth/authorize', { headers: { ...FORM, cookie: c.cookie }, body: form({ pid: c.pid, secret: PASS, action: 'allow' }) });
    assert.equal(noCsrf.status, 403);
    const noCookie = await raw(h, 'POST', '/oauth/authorize', { headers: FORM, body: form({ pid: c.pid, csrf: c.csrf, secret: PASS, action: 'allow' }) });
    assert.equal(noCookie.status, 403);
    const otherCookie = await submitConsent(h, { ...c, cookie: 'vfx_csrf=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' }, PASS);
    assert.equal(otherCookie.status, 403);
    const cross = await raw(h, 'POST', '/oauth/authorize', { headers: { ...FORM, cookie: c.cookie, origin: 'https://evil.example' }, body: form({ pid: c.pid, csrf: c.csrf, secret: PASS, action: 'allow' }) });
    assert.equal(cross.status, 403);
    /* the pending request is still usable by its legitimate owner */
    const ok = await submitConsent(h, c, PASS);
    assert.equal(ok.status, 303);
    /* …once */
    const again = await submitConsent(h, c, PASS);
    assert.equal(again.status, 400);
  });

  test('deny redirects with access_denied + state + iss', async () => {
    const cid = String((await register(h)).json.client_id);
    const { challenge } = pkce();
    const c = await openConsent(h, { response_type: 'code', client_id: cid, redirect_uri: 'http://127.0.0.1:9999/cb', code_challenge: challenge, code_challenge_method: 'S256', state: 'xyz' });
    const r = await submitConsent(h, c, '', 'deny');
    assert.equal(r.status, 303);
    const u = new URL(String(r.headers.location));
    assert.equal(u.searchParams.get('error'), 'access_denied');
    assert.equal(u.searchParams.get('state'), 'xyz');
    assert.equal(u.searchParams.get('iss'), h.base);
  });

  test('authorize validation: unknown client / redirect mismatch → error page (no redirect); other errors → redirect', async () => {
    const cid = String((await register(h)).json.client_id);
    const { challenge } = pkce();
    const base = { response_type: 'code', client_id: cid, redirect_uri: 'http://127.0.0.1:9999/cb', code_challenge: challenge, code_challenge_method: 'S256' };
    const unknown = await openConsent(h, { ...base, client_id: 'A'.repeat(32) });
    assert.equal(unknown.res.status, 400);
    assert.equal(unknown.res.headers.location, undefined);
    const mismatch = await openConsent(h, { ...base, redirect_uri: 'http://127.0.0.1:9999/cb2' });
    assert.equal(mismatch.res.status, 400);
    assert.equal(mismatch.res.headers.location, undefined);
    const evil = await openConsent(h, { ...base, redirect_uri: 'https://evil.example/cb' });
    assert.equal(evil.res.status, 400);
    assert.equal(evil.res.headers.location, undefined);
    const dup = await raw(h, 'GET', `/oauth/authorize?${new URLSearchParams(base).toString()}&client_id=${cid}`);
    assert.equal(dup.status, 400);
    const cases: [Record<string, string>, string][] = [
      [{ ...base, response_type: 'token' }, 'unsupported_response_type'],
      [{ ...base, code_challenge_method: 'plain' }, 'invalid_request'],
      [{ ...base, code_challenge: 'short' }, 'invalid_request'],
      [{ ...base, resource: 'https://other.example/mcp' }, 'invalid_target'],
      [{ ...base, scope: 'admin' }, 'invalid_scope'],
    ];
    for (const [q, err] of cases) {
      const r = await raw(h, 'GET', '/oauth/authorize?' + new URLSearchParams(q).toString());
      assert.equal(r.status, 302, JSON.stringify(q));
      const u = new URL(String(r.headers.location));
      assert.equal(u.searchParams.get('error'), err);
      assert.equal(u.searchParams.get('iss'), h.base);
    }
  });

  test('authorization code reuse revokes the tokens issued from it', async () => {
    const l = await getCode(h);
    const params = { grant_type: 'authorization_code', code: l.code, client_id: l.clientId, redirect_uri: l.redirect, code_verifier: l.verifier };
    const t1 = await token(h, params);
    assert.equal(t1.status, 200);
    assert.equal((await mcp(h, String(t1.json.access_token), INIT)).status, 200);
    const t2 = await token(h, params);
    assert.equal(t2.status, 400);
    assert.equal(t2.json.error, 'invalid_grant');
    assert.equal((await mcp(h, String(t1.json.access_token), INIT)).status, 401, 'access token revoked after code replay');
    const rt = await token(h, { grant_type: 'refresh_token', refresh_token: String(t1.json.refresh_token), client_id: l.clientId });
    assert.equal(rt.status, 400, 'refresh token revoked after code replay');
  });

  test('PKCE mismatch, wrong client, wrong redirect_uri → invalid_grant (and the code is burned)', async () => {
    const l = await getCode(h);
    const bad = await token(h, { grant_type: 'authorization_code', code: l.code, client_id: l.clientId, redirect_uri: l.redirect, code_verifier: pkce().verifier });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.error, 'invalid_grant');
    const good = await token(h, { grant_type: 'authorization_code', code: l.code, client_id: l.clientId, redirect_uri: l.redirect, code_verifier: l.verifier });
    assert.equal(good.status, 400, 'code burned by the failed attempt');

    const l2 = await getCode(h);
    const wrongRedirect = await token(h, { grant_type: 'authorization_code', code: l2.code, client_id: l2.clientId, redirect_uri: 'http://127.0.0.1:9999/other', code_verifier: l2.verifier });
    assert.equal(wrongRedirect.json.error, 'invalid_grant');

    const l3 = await getCode(h);
    const wrongClient = await token(h, { grant_type: 'authorization_code', code: l3.code, client_id: 'B'.repeat(32), redirect_uri: l3.redirect, code_verifier: l3.verifier });
    assert.equal(wrongClient.json.error, 'invalid_grant');

    const noVerifier = await token(h, { grant_type: 'authorization_code', code: 'x'.repeat(43), client_id: l3.clientId, redirect_uri: l3.redirect });
    assert.equal(noVerifier.json.error, 'invalid_grant');
    const grant = await token(h, { grant_type: 'password', client_id: l3.clientId });
    assert.equal(grant.json.error, 'unsupported_grant_type');
    const basic = await raw(h, 'POST', '/oauth/token', { headers: { ...FORM, authorization: 'Basic eDp5' }, body: form({ grant_type: 'refresh_token', client_id: 'x' }) });
    assert.equal(basic.status, 401);
    const json = await raw(h, 'POST', '/oauth/token', { headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(json.status, 400);
  });

  test('refresh rotation; reuse of a rotated refresh token revokes the whole family', async () => {
    const s = await login(h);
    const r1 = await token(h, { grant_type: 'refresh_token', refresh_token: s.refresh, client_id: s.clientId });
    assert.equal(r1.status, 200, r1.body);
    assert.notEqual(r1.json.refresh_token, s.refresh);
    assert.equal((await mcp(h, s.access, INIT)).status, 401, 'old access token dropped at rotation');
    const a2 = String(r1.json.access_token);
    assert.equal((await mcp(h, a2, INIT)).status, 200);
    const wrongClient = await token(h, { grant_type: 'refresh_token', refresh_token: String(r1.json.refresh_token), client_id: 'C'.repeat(32) });
    assert.equal(wrongClient.json.error, 'invalid_grant');
    /* the token before the last one, replayed: somebody holds a copy */
    const r2 = await token(h, { grant_type: 'refresh_token', refresh_token: String(r1.json.refresh_token), client_id: s.clientId });
    assert.equal(r2.status, 200, r2.body);
    const a3 = String(r2.json.access_token);
    assert.equal((await mcp(h, a3, INIT)).status, 200);
    const replay = await token(h, { grant_type: 'refresh_token', refresh_token: s.refresh, client_id: s.clientId });
    assert.equal(replay.status, 400);
    assert.equal(replay.json.error, 'invalid_grant');
    const r3 = await token(h, { grant_type: 'refresh_token', refresh_token: String(r2.json.refresh_token), client_id: s.clientId });
    assert.equal(r3.status, 400, 'the live refresh token died with its family');
    assert.equal((await mcp(h, a3, INIT)).status, 401, 'the live access token died with its family');
  });

  test('revocation endpoint (RFC 7009)', async () => {
    const s = await login(h);
    const r = await raw(h, 'POST', '/oauth/revoke', { headers: FORM, body: form({ token: s.refresh, client_id: s.clientId }) });
    assert.equal(r.status, 200);
    assert.equal((await mcp(h, s.access, INIT)).status, 401);
    const unknown = await raw(h, 'POST', '/oauth/revoke', { headers: FORM, body: form({ token: 'nope', client_id: s.clientId }) });
    assert.equal(unknown.status, 200);
  });

  test('/mcp gate: bad Host 421, foreign Origin 403, no token 401 + resource_metadata, garbage token 401', async () => {
    const s = await login(h);
    const badHost = await raw(h, 'POST', '/mcp', { host: 'evil.example', headers: { 'content-type': 'application/json', authorization: `Bearer ${s.access}` }, body: JSON.stringify(INIT) });
    assert.equal(badHost.status, 421);
    const badHost2 = await raw(h, 'GET', '/.well-known/oauth-authorization-server', { host: 'attacker.example:80' });
    assert.equal(badHost2.status, 421);
    const origin = await mcp(h, s.access, INIT, { origin: 'https://evil.example' });
    assert.equal(origin.status, 403);
    const none = await mcp(h, null, INIT);
    assert.equal(none.status, 401);
    assert.match(String(none.headers['www-authenticate']), /^Bearer /);
    assert.ok(String(none.headers['www-authenticate']).includes(`resource_metadata="${h.base}/.well-known/oauth-protected-resource/mcp"`));
    const garbage = await mcp(h, 'garbage-token-garbage-token-garbage', INIT);
    assert.equal(garbage.status, 401);
    const basicAuth = await mcp(h, null, INIT, { authorization: 'Basic Zm9vOmJhcg==' });
    assert.equal(basicAuth.status, 401);
    const absoluteTarget = await raw(h, 'GET', 'http://evil.example/healthz');
    assert.equal(absoluteTarget.status, 400);
    const notFound = await raw(h, 'GET', '/nope');
    assert.equal(notFound.status, 404);
  });

  test('/mcp takes one message per request: a batch is refused, however it is written', async () => {
    const { access } = await login(h);
    const call = { jsonrpc: '2.0', id: 7, method: 'tools/list', params: {} };
    const post = (body: string | Buffer) => raw(h, 'POST', '/mcp', { headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body });
    const list = JSON.stringify([call, { ...call, id: 8 }]);
    for (const body of [list, `[${JSON.stringify(call)}]`, ` \r\n\t${list}`, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(list)]), '[]']) {
      const r = await post(body);
      assert.equal(r.status, 400, r.body);
      assert.equal(JSON.parse(r.body).error.code, -32600);
      assert.match(r.body, /one message per request/);
    }
    assert.equal((await mcp(h, access, INIT)).status, 200);
  });

  test('guest invites: created by the admin CLI, own subject, revocation kills the session', async () => {
    let printed = '';
    const orig = process.stdout.write.bind(process.stdout);
    (process.stdout as unknown as { write: (s: string) => boolean }).write = (s: string) => { printed += s; return true; };
    let rc: number;
    try { rc = await runAdmin(h.cfg, ['invite', 'create', '--days', '2', '--label', 'Rapper friend', '--uses', '2'], 0); } finally {
      (process.stdout as unknown as { write: typeof orig }).write = orig;
    }
    assert.equal(rc, 0);
    const code = /(syni_[A-Za-z0-9_-]{32})/.exec(printed)?.[1];
    const id = /Access code ([A-Za-z0-9_-]+) created/.exec(printed)?.[1];
    assert.ok(code && id, printed);
    const fs = await import('node:fs');
    const stored = fs.readFileSync(`${h.dataDir}/oauth.json`, 'utf8');
    assert.ok(!stored.includes(code!), 'invite code stored in clear');
    assert.equal(fs.statSync(`${h.dataDir}/oauth.json`).mode & 0o777, 0o600);

    const g = await login(h, code!);
    const init = await mcp(h, g.access, INIT);
    assert.equal(init.status, 200);
    /* use the same session to check the subject: an upload link is created for the guest */
    const call = await mcp(h, g.access, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'create_upload_link', arguments: {} } }, { 'mcp-protocol-version': '2025-06-18' });
    assert.equal(call.status, 200);

    const quiet = process.stdout.write.bind(process.stdout);
    (process.stdout as unknown as { write: (s: string) => boolean }).write = () => true;
    try { assert.equal(await runAdmin(h.cfg, ['invite', 'revoke', id!], 0), 0); } finally {
      (process.stdout as unknown as { write: typeof quiet }).write = quiet;
    }
    await new Promise((r) => setTimeout(r, 1100)); /* the server re-reads the store at most once a second */
    assert.equal((await mcp(h, g.access, INIT)).status, 401, 'revoked guest still has access');
    const rt = await token(h, { grant_type: 'refresh_token', refresh_token: g.refresh, client_id: g.clientId });
    assert.equal(rt.status, 400);
    /* the code no longer works either */
    const cid = String((await register(h)).json.client_id);
    const { challenge } = pkce();
    const c = await openConsent(h, { response_type: 'code', client_id: cid, redirect_uri: 'http://127.0.0.1:9999/cb', code_challenge: challenge, code_challenge_method: 'S256' });
    assert.equal((await submitConsent(h, c, code!)).status, 401);
  });
});

describe('rate limits', () => {
  test('registration is rate limited per IP (429 + Retry-After)', async () => {
    const h = await startHarness({ rateLimits: { registerCapacity: 2 } });
    try {
      assert.equal((await register(h)).status, 201);
      assert.equal((await register(h)).status, 201);
      const r = await register(h);
      assert.equal(r.status, 429);
      assert.ok(Number(r.headers['retry-after']) >= 1);
    } finally { await h.close(); }
  });

  test('/mcp is rate limited per subject', async () => {
    const h = await startHarness({ rateLimits: { mcpCapacity: 3, mcpPerSec: 0.01 } });
    try {
      const s = await login(h);
      for (let i = 0; i < 3; i++) assert.equal((await mcp(h, s.access, INIT)).status, 200);
      const r = await mcp(h, s.access, INIT);
      assert.equal(r.status, 429);
      assert.ok(r.headers['retry-after']);
    } finally { await h.close(); }
  });
});

describe('client id metadata documents', () => {
  test('address classification refuses every non-public range', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0',
      '224.0.0.1', '240.0.0.1', '255.255.255.255', '198.18.0.1', '192.0.2.1', '::', '::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', 'fe80::1',
      'fc00::1', 'fd12:3456::1', 'ff02::1', '64:ff9b::808:808', '2001:db8::1', '2002:7f00:1::1', '2001:0:4136:e378::1', 'not-an-ip']) {
      assert.equal(isPublicAddress(ip), false, ip);
    }
    for (const ip of ['8.8.8.8', '1.1.1.1', '93.184.216.34', '2606:4700:4700::1111', '2a00:1450:4001::200e']) assert.equal(isPublicAddress(ip), true, ip);
  });

  test('the safe lookup rejects a name if any address is private (DNS rebinding / SSRF)', async () => {
    const lookupWith = (addrs: { address: string; family: number }[]) => {
      const lk = makeSafeLookup(async () => addrs);
      return new Promise<unknown>((resolve, reject) => {
        (lk as unknown as (h: string, o: object, cb: (e: Error | null, a?: unknown) => void) => void)('client.example.com', { all: true }, (e, a) => (e ? reject(e) : resolve(a)));
      });
    };
    await assert.rejects(lookupWith([{ address: '10.0.0.5', family: 4 }]), /non-public/);
    await assert.rejects(lookupWith([{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }]), /non-public/);
    await assert.rejects(lookupWith([{ address: '::ffff:169.254.169.254', family: 6 }]), /non-public/);
    assert.deepEqual(await lookupWith([{ address: '93.184.216.34', family: 4 }]), [{ address: '93.184.216.34', family: 4 }]);
  });

  test('client_id URLs: https, :443, DNS name, path required', () => {
    for (const bad of ['http://client.example.com/meta', 'https://client.example.com:8443/meta', 'https://127.0.0.1/meta', 'https://[::1]/meta',
      'https://localhost/meta', 'https://client.example.com/', 'https://u:p@client.example.com/meta', 'https://client.local/meta', 'https://client.example.com/m#x']) {
      assert.throws(() => checkCimdUrl(bad), bad);
    }
    assert.equal(checkCimdUrl('https://client.example.com/oauth/meta.json').hostname, 'client.example.com');
  });

  test('redirect URI validator', () => {
    assert.equal(validateRedirectUri('https://a.example/cb?x=1'), 'https://a.example/cb?x=1');
    assert.throws(() => validateRedirectUri('JAVASCRIPT:alert(1)'));
    assert.throws(() => validateRedirectUri('http://192.168.0.1/cb'));
    assert.throws(() => validateRedirectUri('https://a.example/c\nb'));
  });

  test('CIMD client: fetched, validated, cached; mismatched documents refused', async () => {
    const id = 'https://client.example.com/oauth/meta.json';
    let fetches = 0;
    const docs: Record<string, unknown> = {
      [id]: { client_id: id, client_name: 'Example Client', redirect_uris: ['https://client.example.com/cb'] },
      'https://liar.example.com/meta': { client_id: 'https://other.example.com/meta', redirect_uris: ['https://liar.example.com/cb'] },
      'https://js.example.com/meta': { client_id: 'https://js.example.com/meta', redirect_uris: ['javascript:alert(1)'] },
    };
    const h = await startHarness({ cimdFetcher: async (u) => { fetches++; if (!(u.href in docs)) throw new Error('404'); return JSON.stringify(docs[u.href]); } });
    try {
      const { challenge } = pkce();
      const q = { response_type: 'code', client_id: id, redirect_uri: 'https://client.example.com/cb', code_challenge: challenge, code_challenge_method: 'S256' };
      const c = await openConsent(h, q);
      assert.equal(c.res.status, 200, c.res.body.slice(0, 300));
      assert.ok(c.res.body.includes('Example Client (client.example.com)'));
      await openConsent(h, q);
      assert.equal(fetches, 1, 'metadata cached');
      const wrongRedirect = await openConsent(h, { ...q, redirect_uri: 'https://client.example.com/other' });
      assert.equal(wrongRedirect.res.status, 400);
      const liar = await openConsent(h, { ...q, client_id: 'https://liar.example.com/meta', redirect_uri: 'https://liar.example.com/cb' });
      assert.equal(liar.res.status, 400);
      const js = await openConsent(h, { ...q, client_id: 'https://js.example.com/meta', redirect_uri: 'javascript:alert(1)' });
      assert.equal(js.res.status, 400);
      const ipClient = await openConsent(h, { ...q, client_id: 'https://10.0.0.1/meta' });
      assert.equal(ipClient.res.status, 400);
    } finally { await h.close(); }
  });

  test('the real fetcher never connects to a private address', async () => {
    const { makeCimdFetcher } = await import('../src/http/clients.js');
    const fetcher = makeCimdFetcher(async () => [{ address: '127.0.0.1', family: 4 }]);
    const r = new CimdResolver(fetcher);
    await assert.rejects(r.resolve('https://client.example.com/meta'), /could not be fetched/);
  });
});
