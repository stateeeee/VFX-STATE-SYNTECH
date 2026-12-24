/* The apps that sign in: the loopback port of a program on the user's computer (Claude Code), and what happens when an
 * app's own description (Client ID Metadata Document) cannot be fetched for a moment. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CimdResolver, redirectAllowed } from '../src/http/clients.js';
import { INIT, PASS, mcp, openConsent, pkce, startHarness, submitConsent, token } from './http-harness.test.js';

/* the document Claude Code publishes, as served on 2026-12-22 */
const CLAUDE_CODE = 'https://claude.ai/oauth/claude-code-client-metadata';
const CLAUDE_CODE_DOC = {
  client_id: CLAUDE_CODE, client_name: 'Claude Code', client_uri: 'https://claude.ai',
  redirect_uris: ['http://localhost/callback', 'http://127.0.0.1/callback'],
  grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], application_type: 'native', token_endpoint_auth_method: 'none',
};

test('redirect rule: any port on the registered loopback address, nothing else may differ', () => {
  const reg = CLAUDE_CODE_DOC.redirect_uris;
  for (const ok of ['http://localhost/callback', 'http://localhost:53682/callback', 'http://127.0.0.1:1/callback', 'http://LOCALHOST:8080/callback']) {
    assert.equal(redirectAllowed(ok, reg), true, ok);
  }
  for (const bad of [
    'http://localhost:53682/callback2', 'http://localhost:53682/', 'http://localhost:53682/callback?x=1', 'http://localhost:53682/x/../callback',
    'http://[::1]:53682/callback', 'https://localhost:53682/callback', 'http://localhost.evil.example:53682/callback', 'http://evil.example:53682/callback',
    'http://localhost:53682@evil.example/callback', 'http://localhost:99999/callback', 'http://localhost:53682/callback#x', '',
  ]) assert.equal(redirectAllowed(bad, reg), false, bad);
  /* only loopback: the port of a website and of a private scheme stays part of the comparison */
  assert.equal(redirectAllowed('https://a.example:8443/cb', ['https://a.example/cb']), false);
  assert.equal(redirectAllowed('cursor://x:1/cb', ['cursor://x/cb']), false);
  assert.equal(redirectAllowed('http://127.0.0.1:5000', ['http://127.0.0.1:9999/']), true);
});

test('Claude Code signs in on the port it opened, with its real metadata document', async () => {
  const h = await startHarness({ cimdFetcher: async (u) => { if (u.href !== CLAUDE_CODE) throw new Error('404'); return JSON.stringify(CLAUDE_CODE_DOC); } });
  try {
    const { verifier, challenge } = pkce();
    const redirect = 'http://localhost:53682/callback';
    const q = { response_type: 'code', client_id: CLAUDE_CODE, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state: 's', resource: `${h.base}/mcp` };
    const c = await openConsent(h, q);
    assert.equal(c.res.status, 200, c.res.body.slice(0, 300));
    assert.ok(c.res.body.includes('Claude Code (claude.ai)') && c.res.body.includes('localhost:53682'), 'the page names the app and where it goes back to');
    const back = await submitConsent(h, c, PASS);
    assert.equal(back.status, 303);
    const u = new URL(String(back.headers.location));
    assert.equal(u.origin + u.pathname, redirect);
    const params = { grant_type: 'authorization_code', code: String(u.searchParams.get('code')), client_id: CLAUDE_CODE, redirect_uri: redirect, code_verifier: verifier };
    const t = await token(h, params);
    assert.equal(t.status, 200, t.body);
    assert.equal((await mcp(h, String(t.json.access_token), INIT)).status, 200);

    /* the token step still wants the very URI of the request: another port is refused */
    const p2 = pkce();
    const c2 = await openConsent(h, { ...q, code_challenge: p2.challenge });
    const u2 = new URL(String((await submitConsent(h, c2, PASS)).headers.location));
    const other = await token(h, { ...params, code: String(u2.searchParams.get('code')), code_verifier: p2.verifier, redirect_uri: 'http://localhost:53683/callback' });
    assert.equal(other.status, 400);
    assert.equal(other.json.error, 'invalid_grant');

    for (const bad of ['http://localhost:53682/other', 'http://evil.example:53682/callback', 'https://localhost:53682/callback']) {
      const r = await openConsent(h, { ...q, redirect_uri: bad });
      assert.equal(r.res.status, 400, bad);
      assert.equal(r.res.headers.location, undefined, bad);
    }
  } finally { await h.close(); }
});

test('an app whose description cannot be fetched for a moment goes on with the last good copy', async () => {
  let answer: () => string = () => JSON.stringify(CLAUDE_CODE_DOC), asked = 0;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const r = new CimdResolver(async () => { asked++; return answer(); }, 20, 40, 500, 400, 60);
  assert.equal((await r.resolve(CLAUDE_CODE)).client_name, 'Claude Code');
  await wait(30);
  answer = () => { throw new Error('offline'); };
  assert.equal((await r.resolve(CLAUDE_CODE)).client_name, 'Claude Code');
  await r.resolve(CLAUDE_CODE);
  assert.equal(asked, 2, 'asked again only after a while');
  await wait(70);
  answer = () => JSON.stringify({ ...CLAUDE_CODE_DOC, client_name: 'Claude Code 2' });
  assert.equal((await r.resolve(CLAUDE_CODE)).client_name, 'Claude Code 2', 'a new document counts at once');
  /* a document that arrives and is wrong is not covered by the old one */
  await wait(30);
  answer = () => JSON.stringify({ ...CLAUDE_CODE_DOC, client_id: 'https://other.com/x' });
  await assert.rejects(r.resolve(CLAUDE_CODE), /does not match/);
  /* too old a copy does not serve; an app never seen is tried again soon */
  const s = new CimdResolver(async () => answer(), 10, 40, 500, 60, 10);
  answer = () => JSON.stringify(CLAUDE_CODE_DOC);
  await s.resolve(CLAUDE_CODE);
  answer = () => { throw new Error('offline'); };
  await wait(80);
  await assert.rejects(s.resolve(CLAUDE_CODE), /could not be fetched/);
  answer = () => JSON.stringify(CLAUDE_CODE_DOC);
  await wait(50);
  assert.equal((await s.resolve(CLAUDE_CODE)).client_name, 'Claude Code');
});
