/* Shared harness for the HTTP transport tests (also a smoke test of its own: the server starts and stops).
 * Raw node:http requests are used everywhere so the tests control every header (Host, Origin, Cookie) and see
 * redirects instead of following them. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig, rendersFor, type Config } from '../src/config.js';
import { RenderEngine } from '../src/engine/engine.js';
import { JobManager } from '../src/engine/jobs.js';
import { PresetStore } from '../src/presets.js';
import { startHttpServer, type HttpServerOptions } from '../src/http/server.js';

export const PASS = 'correct horse battery staple 42';
export const SECRET = 'test-secret-0123456789abcdef0123456789abcdef';

export interface Harness {
  cfg: Config;
  port: number;
  base: string;
  dataDir: string;
  close(): Promise<void>;
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
}

export async function startHarness(opts: HttpServerOptions & { maxInputMb?: number; extraEnv?: Record<string, string> } = {}): Promise<Harness> {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vfx-http-test-'));
  const base = `http://127.0.0.1:${port}`;
  const cfg = loadConfig(['http', '--port', String(port)], {
    VFX_SYNTECH_DATA_DIR: dataDir,
    VFX_SYNTECH_PUBLIC_URL: base,
    VFX_SYNTECH_MAX_INPUT_MB: String(opts.maxInputMb ?? 1),
    VFX_SYNTECH_OUTPUT_DIR: path.join(dataDir, 'out'),
    ...opts.extraEnv,
  });
  const env: NodeJS.ProcessEnv = { VFX_SYNTECH_OWNER_PASSPHRASE: PASS, VFX_SYNTECH_SECRET: SECRET };
  const srv = await startHttpServer(cfg, {
    engine: new RenderEngine(cfg),
    jobs: new JobManager(cfg.limits.maxJobsKept, rendersFor(cfg)),
    presets: new PresetStore(cfg.dataDir),
  }, {
    env,
    rateLimits: { ipCapacity: 10_000, ipPerSec: 1000, authorizeCapacity: 1000, registerCapacity: 1000, tokenCapacity: 1000, badTokenCapacity: 1000, uploadCapacity: 1000, ...opts.rateLimits },
    cimdFetcher: opts.cimdFetcher,
    trustedProxies: opts.trustedProxies, maxDiskBytes: opts.maxDiskBytes, guestRenderBytes: opts.guestRenderBytes,
  });
  return {
    cfg, port, base, dataDir,
    async close() {
      await srv.close();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export interface RawRes { status: number; headers: http.IncomingHttpHeaders; body: string; buf: Buffer }

export function raw(h: Harness, method: string, pathname: string, o: { headers?: Record<string, string>; body?: string | Buffer; host?: string } = {}): Promise<RawRes> {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port: h.port, method, path: pathname,
      headers: { host: o.host ?? `127.0.0.1:${h.port}`, connection: 'close', ...o.headers },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => { const buf = Buffer.concat(chunks); resolve({ status: res.statusCode ?? 0, headers: res.headers, body: buf.toString('utf8'), buf }); });
      res.on('error', reject);
    });
    req.on('error', reject);
    if (o.body !== undefined) req.end(o.body); else req.end();
  });
}

export function form(o: Record<string, string>): string {
  return new URLSearchParams(o).toString();
}

export const FORM = { 'content-type': 'application/x-www-form-urlencoded' };

export function pkce(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(32).toString('base64url');
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
}

export async function register(h: Harness, redirect_uris: string[] = ['http://127.0.0.1:9999/cb'], client_name = 'Test App'): Promise<RawRes & { json: Record<string, unknown> }> {
  const r = await raw(h, 'POST', '/oauth/register', { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ redirect_uris, client_name }) });
  let json: Record<string, unknown> = {};
  try { json = JSON.parse(r.body) as Record<string, unknown>; } catch { /* not json */ }
  return { ...r, json };
}

export interface ConsentState { pid: string; csrf: string; cookie: string; res: RawRes }

export async function openConsent(h: Harness, q: Record<string, string>): Promise<ConsentState> {
  const res = await raw(h, 'GET', '/oauth/authorize?' + new URLSearchParams(q).toString());
  const pid = /name="pid" value="([^"]+)"/.exec(res.body)?.[1] ?? '';
  const csrf = /name="csrf" value="([^"]+)"/.exec(res.body)?.[1] ?? '';
  const sc = res.headers['set-cookie']?.[0] ?? '';
  const cookie = sc.split(';')[0] ?? '';
  return { pid, csrf, cookie, res };
}

export function submitConsent(h: Harness, c: ConsentState, secret: string, action = 'allow', extra: Record<string, string> = {}): Promise<RawRes> {
  return raw(h, 'POST', '/oauth/authorize', {
    headers: { ...FORM, cookie: c.cookie, origin: h.base },
    body: form({ pid: c.pid, csrf: c.csrf, secret, action, ...extra }),
  });
}

export interface Login { clientId: string; redirect: string; verifier: string; challenge: string; code: string; location: URL }

/** register → authorize (consent with `secret`) → code */
export async function getCode(h: Harness, secret = PASS, clientId?: string, redirect = 'http://127.0.0.1:9999/cb'): Promise<Login> {
  const cid = clientId ?? String((await register(h, [redirect])).json.client_id);
  const { verifier, challenge } = pkce();
  const c = await openConsent(h, {
    response_type: 'code', client_id: cid, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256',
    state: 'st4te', resource: `${h.base}/mcp`, scope: 'vfx:render',
  });
  assert.equal(c.res.status, 200, c.res.body.slice(0, 300));
  const r = await submitConsent(h, c, secret);
  assert.equal(r.status, 303, r.body.slice(0, 300));
  const location = new URL(String(r.headers.location));
  return { clientId: cid, redirect, verifier, challenge, code: location.searchParams.get('code') ?? '', location };
}

export async function token(h: Harness, params: Record<string, string>): Promise<RawRes & { json: Record<string, unknown> }> {
  const r = await raw(h, 'POST', '/oauth/token', { headers: FORM, body: form(params) });
  let json: Record<string, unknown> = {};
  try { json = JSON.parse(r.body) as Record<string, unknown>; } catch { /* not json */ }
  return { ...r, json };
}

export async function login(h: Harness, secret = PASS): Promise<{ access: string; refresh: string; clientId: string }> {
  const l = await getCode(h, secret);
  const t = await token(h, { grant_type: 'authorization_code', code: l.code, client_id: l.clientId, redirect_uri: l.redirect, code_verifier: l.verifier, resource: `${h.base}/mcp` });
  assert.equal(t.status, 200, t.body);
  return { access: String(t.json.access_token), refresh: String(t.json.refresh_token), clientId: l.clientId };
}

/** One JSON-RPC message to /mcp; returns the parsed JSON-RPC response (JSON or SSE framing). */
export async function mcp(h: Harness, accessToken: string | null, msg: unknown, headers: Record<string, string> = {}): Promise<RawRes & { rpc: any }> {
  const r = await raw(h, 'POST', '/mcp', {
    headers: {
      'content-type': 'application/json', accept: 'application/json, text/event-stream',
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}), ...headers,
    },
    body: JSON.stringify(msg),
  });
  let rpc: any = null;
  const ct = String(r.headers['content-type'] ?? '');
  try {
    if (ct.includes('text/event-stream')) {
      const datas = r.body.split('\n').filter((l) => l.startsWith('data:')).map((l) => JSON.parse(l.slice(5)));
      rpc = datas.find((d) => d && (d.result !== undefined || d.error !== undefined)) ?? datas[datas.length - 1] ?? null;
    } else if (r.body) rpc = JSON.parse(r.body);
  } catch { /* leave null */ }
  return { ...r, rpc };
}

export const INIT = {
  jsonrpc: '2.0', id: 1, method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'http-test', version: '1.0.0' } },
};

/* the smoke tests below run only when this file itself is the test file (not when imported by the others) */
const MAIN = !!process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

test('harness: server starts, /healthz answers only {"ok":true}, and stops', { skip: !MAIN && 'imported' }, async () => {
  const h = await startHarness();
  try {
    const r = await raw(h, 'GET', '/healthz');
    assert.equal(r.status, 200);
    assert.deepEqual(JSON.parse(r.body), { ok: true });
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(r.headers['x-powered-by'], undefined);
    assert.equal(r.headers['x-frame-options'], 'DENY');
    assert.equal(r.headers['referrer-policy'], 'no-referrer');
  } finally { await h.close(); }
});

test('harness: refuses to start without a strong owner passphrase', { skip: !MAIN && 'imported' }, async () => {
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vfx-http-test-'));
  try {
    const cfg = loadConfig(['http', '--port', String(port)], { VFX_SYNTECH_DATA_DIR: dataDir, VFX_SYNTECH_PUBLIC_URL: `http://127.0.0.1:${port}` });
    const deps = { engine: new RenderEngine(cfg), jobs: new JobManager(5), presets: new PresetStore(dataDir) };
    await assert.rejects(startHttpServer(cfg, deps, { env: {} }), /VFX_SYNTECH_OWNER_PASSPHRASE/);
    await assert.rejects(startHttpServer(cfg, deps, { env: { VFX_SYNTECH_OWNER_PASSPHRASE: 'short' } }), /at least 16/);
    const env: NodeJS.ProcessEnv = { VFX_SYNTECH_OWNER_PASSPHRASE: PASS };
    const srv = await startHttpServer(cfg, deps, { env });
    assert.equal(env.VFX_SYNTECH_OWNER_PASSPHRASE, undefined, 'plaintext passphrase dropped from the environment');
    const st = fs.statSync(path.join(dataDir, 'secret'));
    assert.equal(st.mode & 0o777, 0o600);
    await srv.close();
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});
