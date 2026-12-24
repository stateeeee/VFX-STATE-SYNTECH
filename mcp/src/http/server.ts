/* VFX SYNTECH MCP — the remote transport: Streamable HTTP + OAuth 2.1, on plain node:http.
 *
 * Every request, in this order:
 *   1. security headers; request-target must be origin-form (no absolute URLs, no "//host" tricks)
 *   2. per-IP token bucket (all routes) — 429 + Retry-After
 *   3. GET /healthz → {"ok":true} (before the Host check, for load balancers that probe by IP)
 *   4. Host header allow-list (publicUrl host + VFX_SYNTECH_ALLOWED_HOSTS + loopback names when bound to loopback):
 *      DNS-rebinding guard for EVERY route → 400 / 421
 *   5. route: OAuth metadata + AS endpoints, /mcp (Origin allow-list → bearer token → per-subject bucket → SDK),
 *      /upload/<id>, /files/<id>/<exp>/<sig>/<name>
 * Slowloris / resource limits: headersTimeout, requestTimeout, keepAliveTimeout, idle socket timeout, a deadline on
 * every small body, per-route body caps, a per-IP concurrent-connection cap (when not behind a proxy).
 */
import fsp from 'node:fs/promises';
import http from 'node:http';
import type net from 'node:net';
import { createMcpHandler, requireBearerAuth, validateHostHeader, validateOriginHeader } from '@modelcontextprotocol/server';
import type { Config } from '../config.js';
import { log, publicMessage } from '../log.js';
import { buildServer, type AppDeps } from '../server.js';
import { CimdResolver, makeCimdFetcher, type CimdFetcher } from './clients.js';
import { AuthServer, SCOPE, hashOwnerPassphrase } from './oauth.js';
import { TokenBucket } from './ratelimit.js';
import { RemoteMediaStore, ownerKey } from './remoteStore.js';
import { GuestPolicy } from './policy.js';
import { OAuthStore, loadSecret } from './store.js';
import { UploadSlots, fileGet, makeUploadTool, uploadGet, uploadPost } from './uploads.js';
import {
  HttpError, abortOnDisconnect, clientIp, discardBody, isJsonArray, isTrustedPeer, parseTrustedProxies, noStore, readBody, securityHeaders, sendJson, toWebRequest, unlistedProxy, writeWebResponse,
} from './util.js';

export const MCP_MAX_BODY = 1024 * 1024;

export interface RateLimits {
  /** every route, per client IP */
  ipCapacity: number; ipPerSec: number;
  /** GET /oauth/authorize, per IP */
  authorizeCapacity: number; authorizePerSec: number;
  /** POST /oauth/register, per IP */
  registerCapacity: number; registerPerSec: number;
  /** POST /oauth/token + /oauth/revoke, per IP */
  tokenCapacity: number; tokenPerSec: number;
  /** /mcp, per OAuth subject */
  mcpCapacity: number; mcpPerSec: number;
  /** /mcp requests whose bearer token was refused, per IP */
  badTokenCapacity: number; badTokenPerSec: number;
  /** POST /upload, per IP */
  uploadCapacity: number; uploadPerSec: number;
}

export const DEFAULT_LIMITS: RateLimits = {
  ipCapacity: 300, ipPerSec: 5,
  authorizeCapacity: 30, authorizePerSec: 0.5,
  registerCapacity: 10, registerPerSec: 10 / 3600,
  tokenCapacity: 30, tokenPerSec: 1,
  mcpCapacity: 120, mcpPerSec: 2,
  badTokenCapacity: 30, badTokenPerSec: 0.5,
  uploadCapacity: 20, uploadPerSec: 20 / 60,
};

export interface HttpServerOptions {
  /** where the owner passphrase / secret are read from (default process.env); both are deleted from it after reading */
  env?: NodeJS.ProcessEnv;
  /** Client ID Metadata Document fetcher (tests inject one; default: the hardened https fetcher) */
  cimdFetcher?: CimdFetcher;
  rateLimits?: Partial<RateLimits>;
  /** peers (besides loopback) whose X-Forwarded-For is trusted when VFX_SYNTECH_TRUST_PROXY=1 (default: env VFX_SYNTECH_TRUSTED_PROXIES) */
  trustedProxies?: string[];
  /** global byte budget over uploads + renders (default: env VFX_SYNTECH_MAX_DISK_GB, 50 GB) */
  maxDiskBytes?: number;
  /** per-guest byte quota over renders (default: env VFX_SYNTECH_GUEST_RENDER_GB, 8 GB) */
  guestRenderBytes?: number;
}

const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost', '[::1]']);
const MAX_CONN_PER_IP = 64;

export async function startHttpServer(
  cfg: Config,
  base: Omit<AppDeps, 'media' | 'extraTools' | 'cfg'>,
  opts: HttpServerOptions = {},
): Promise<{ url: string; close(): Promise<void> }> {
  const env = opts.env ?? process.env;
  const lim: RateLimits = { ...DEFAULT_LIMITS, ...opts.rateLimits };
  const publicUrl = new URL(cfg.http.publicUrl);
  const isHttps = publicUrl.protocol === 'https:';
  const origin = publicUrl.origin;

  /* ---- secrets: refuse to start without the owner passphrase; drop plaintext from the environment ---- */
  // VFX_SYNTECH_OWNER_PASSPHRASE_FILE (e.g. a Docker secret) keeps it out of `docker inspect` and /proc/<pid>/environ;
  // deleting the variable below only removes it from process.env.
  let passphrase = env.VFX_SYNTECH_OWNER_PASSPHRASE;
  const passFile = env.VFX_SYNTECH_OWNER_PASSPHRASE_FILE;
  delete env.VFX_SYNTECH_OWNER_PASSPHRASE;
  delete env.VFX_SYNTECH_OWNER_PASSPHRASE_FILE;
  if (!passphrase && passFile) {
    try { passphrase = (await fsp.readFile(passFile, 'utf8')).replace(/\r?\n$/, ''); }
    catch { throw new Error('VFX_SYNTECH_OWNER_PASSPHRASE_FILE cannot be read'); }
  }
  const secret = await loadSecret(cfg.dataDir, env);
  const owner = await hashOwnerPassphrase(passphrase, secret);

  const store = new OAuthStore(cfg.dataDir);
  await store.load();
  const auth = new AuthServer(cfg, store, secret, owner, new CimdResolver(opts.cimdFetcher ?? makeCimdFetcher()));
  const trusted = opts.trustedProxies ? parseTrustedProxies(opts.trustedProxies.join(',')) : parseTrustedProxies(env.VFX_SYNTECH_TRUSTED_PROXIES);
  const gb = (v: string | undefined, def: number) => { const n = Number(v); return v !== undefined && Number.isFinite(n) && n > 0 && n <= 100_000 ? n : def; };
  const media = new RemoteMediaStore(cfg, secret, {
    maxDiskBytes: opts.maxDiskBytes ?? Math.floor(gb(env.VFX_SYNTECH_MAX_DISK_GB, 50) * 1024 ** 3),
    guestRenderBytes: opts.guestRenderBytes ?? Math.floor(gb(env.VFX_SYNTECH_GUEST_RENDER_GB, 8) * 1024 ** 3),
  });
  await media.init();
  media.active = async (key) => {
    await store.refresh();
    return key === ownerKey('owner') || store.invites().some((i) => !i.revoked && i.expires > Date.now() && ownerKey(`guest:${i.id}`) === key);
  };
  const slots = new UploadSlots();

  const deps: AppDeps = { ...base, cfg, media, extraTools: makeUploadTool(cfg, slots, media), policy: new GuestPolicy(store) };
  const handler = createMcpHandler((ctx) => {
    const sub = (ctx.authInfo?.extra as { sub?: unknown } | undefined)?.sub;
    if (typeof sub !== 'string' || !sub) throw new Error('unauthenticated request reached the MCP handler');
    return buildServer(deps, sub);
  }, {
    legacy: 'stateless',
    maxRequestBodySize: MCP_MAX_BODY,
    responseMode: 'auto',
    onerror: (e) => log.debug('mcp handler', { error: publicMessage(e) }),
  });
  const gate = requireBearerAuth({
    verifier: auth.verifier,
    requiredScopes: [SCOPE],
    resourceMetadataUrl: auth.resourceMetadataUrl,
    expectedResource: new URL(auth.resource),
  });

  const ipBucket = new TokenBucket(lim.ipCapacity, lim.ipPerSec);
  const authorizeBucket = new TokenBucket(lim.authorizeCapacity, lim.authorizePerSec);
  const registerBucket = new TokenBucket(lim.registerCapacity, lim.registerPerSec);
  const tokenBucket = new TokenBucket(lim.tokenCapacity, lim.tokenPerSec);
  const mcpBucket = new TokenBucket(lim.mcpCapacity, lim.mcpPerSec);
  const badTokenBucket = new TokenBucket(lim.badTokenCapacity, lim.badTokenPerSec);
  const uploadBucket = new TokenBucket(lim.uploadCapacity, lim.uploadPerSec);
  const buckets = [ipBucket, authorizeBucket, registerBucket, tokenBucket, mcpBucket, badTokenBucket, uploadBucket];

  let strangerSeen = false;
  const allowedHosts = [publicUrl.hostname.toLowerCase(), ...cfg.http.allowedHosts];
  if (LOOPBACK.has(cfg.http.host)) allowedHosts.push('localhost', '127.0.0.1', '[::1]');

  const tooMany = (res: http.ServerResponse, retryAfter: number) => {
    noStore(res);
    sendJson(res, 429, { error: 'too_many_requests', error_description: 'rate limit exceeded' }, { 'Retry-After': String(retryAfter) });
  };
  const limit = (b: TokenBucket, key: string, res: http.ServerResponse): boolean => {
    const v = b.take(key);
    if (!v.ok) tooMany(res, v.retryAfter);
    return v.ok;
  };
  const corsPublic = (res: http.ServerResponse) => {
    /* metadata + token/registration endpoints carry no cookies or ambient authority: open CORS is safe and lets
       browser-based MCP clients discover and sign in */
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, MCP-Protocol-Version');
    res.setHeader('Access-Control-Max-Age', '600');
  };
  const methodNotAllowed = (res: http.ServerResponse, allow: string) => {
    sendJson(res, 405, { error: 'method_not_allowed' }, { Allow: allow });
  };

  async function handleMcp(req: http.IncomingMessage, res: http.ServerResponse, url: URL, ip: string): Promise<void> {
    noStore(res);
    const originHdr = req.headers.origin;
    const ov = validateOriginHeader(originHdr, cfg.http.allowedOrigins);
    if (!ov.ok) { discardBody(req); sendJson(res, 403, { jsonrpc: '2.0', error: { code: -32000, message: 'Forbidden: origin not allowed' }, id: null }); return; }
    if (originHdr) {
      res.setHeader('Access-Control-Allow-Origin', originHdr);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Expose-Headers', 'WWW-Authenticate, Mcp-Session-Id, MCP-Protocol-Version');
    }
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id, Last-Event-ID');
      res.setHeader('Access-Control-Max-Age', '600');
      res.statusCode = 204;
      res.end();
      return;
    }
    if (req.method !== 'POST' && req.method !== 'GET' && req.method !== 'DELETE') { discardBody(req); methodNotAllowed(res, 'GET, POST, DELETE, OPTIONS'); return; }

    /* bearer token first: nothing of the body is read for an anonymous caller */
    const authz = req.headers.authorization;
    const probe = new Request(url, { headers: authz ? { authorization: authz } : {} });
    if (authz && !badTokenBucket.peek(ip)) { discardBody(req); tooMany(res, Math.ceil(1 / lim.badTokenPerSec)); return; }
    const authRes = await gate(probe);
    if (authRes instanceof Response) {
      if (authz) badTokenBucket.take(ip);
      discardBody(req);
      await writeWebResponse(res, authRes, new AbortController().signal);
      return;
    }
    const sub = String((authRes.extra as { sub?: unknown } | undefined)?.sub ?? '');
    if (!limit(mcpBucket, sub, res)) { discardBody(req); return; }

    const body = req.method === 'POST' ? await readBody(req, MCP_MAX_BODY, 30_000) : null;
    /* one message per request: the limit above counts requests, and a batch would carry thousands of calls in one
       (the protocol itself dropped batches in 2025-06-18) */
    if (body && isJsonArray(body)) {
      sendJson(res, 400, { jsonrpc: '2.0', error: { code: -32600, message: 'Batches are not accepted: send one message per request.' }, id: null });
      return;
    }
    /* tool calls (renders) can run for minutes without a byte on the wire */
    req.socket.setTimeout(15 * 60_000);
    const ctl = abortOnDisconnect(req, res);
    const webReq = toWebRequest(req, url, body, ctl.signal);
    const webRes = await handler.fetch(webReq, { authInfo: authRes });
    await writeWebResponse(res, webRes, ctl.signal);
  }

  async function route(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    securityHeaders(res, { https: isHttps });
    const rawUrl = req.url ?? '';
    if (!rawUrl.startsWith('/') || rawUrl.length > 4096) { discardBody(req); sendJson(res, 400, { error: 'bad request target' }); return; }
    let url: URL;
    try { url = new URL(origin + rawUrl); } catch { discardBody(req); sendJson(res, 400, { error: 'bad request target' }); return; }
    const ip = clientIp(req, cfg.http.trustProxy, trusted);
    const stranger = strangerSeen ? null : unlistedProxy(req, cfg.http.trustProxy, trusted);
    if (stranger) {
      strangerSeen = true; /* said once */
      log.warn('X-Forwarded-For ignored: it comes from an address that is not in VFX_SYNTECH_TRUSTED_PROXIES. If this is your reverse proxy, add it, or every visitor shares one limit', { peer: stranger });
    }
    if (!limit(ipBucket, ip, res)) { discardBody(req); return; }
    const method = (req.method ?? 'GET').toUpperCase();
    const p = url.pathname;

    if (p === '/healthz') {
      discardBody(req);
      if (method !== 'GET' && method !== 'HEAD') { methodNotAllowed(res, 'GET, HEAD'); return; }
      noStore(res);
      sendJson(res, 200, { ok: true });
      return;
    }

    const hv = validateHostHeader(req.headers.host, allowedHosts);
    if (!hv.ok) {
      discardBody(req);
      sendJson(res, hv.errorCode === 'invalid_host' ? 421 : 400, { error: hv.errorCode === 'invalid_host' ? 'misdirected request' : 'invalid Host header' });
      return;
    }

    if (p === '/.well-known/oauth-protected-resource' || p === '/.well-known/oauth-protected-resource/mcp' || p === '/.well-known/oauth-authorization-server') {
      discardBody(req);
      corsPublic(res);
      if (method === 'OPTIONS') { res.statusCode = 204; res.end(); return; }
      if (method !== 'GET' && method !== 'HEAD') { methodNotAllowed(res, 'GET, HEAD, OPTIONS'); return; }
      res.setHeader('Cache-Control', 'public, max-age=300');
      sendJson(res, 200, p.endsWith('authorization-server') ? auth.asMetadata() : auth.prMetadata());
      return;
    }

    if (p === '/oauth/register' || p === '/oauth/token' || p === '/oauth/revoke') {
      corsPublic(res);
      noStore(res);
      if (method === 'OPTIONS') { discardBody(req); res.statusCode = 204; res.end(); return; }
      if (method !== 'POST') { discardBody(req); methodNotAllowed(res, 'POST, OPTIONS'); return; }
      if (p === '/oauth/register') {
        if (!limit(registerBucket, ip, res)) { discardBody(req); return; }
        await auth.register(req, res);
      } else {
        if (!limit(tokenBucket, ip, res)) { discardBody(req); return; }
        if (p === '/oauth/token') await auth.token(req, res); else await auth.revoke(req, res);
      }
      return;
    }

    if (p === '/oauth/authorize') {
      noStore(res);
      if (method === 'GET') {
        discardBody(req);
        if (!limit(authorizeBucket, ip, res)) return;
        await auth.authorizeGet(req, res, url);
        return;
      }
      if (method === 'POST') { await auth.authorizePost(req, res, ip); return; }
      discardBody(req);
      methodNotAllowed(res, 'GET, POST');
      return;
    }

    if (p === '/mcp') { await handleMcp(req, res, url, ip); return; }

    const up = /^\/upload\/([^/]+)$/.exec(p);
    if (up) {
      const id = up[1]!;
      if (method === 'GET' || method === 'HEAD') { discardBody(req); uploadGet(res, id, slots, cfg); return; }
      if (method === 'POST') {
        if (!limit(uploadBucket, ip, res)) { discardBody(req); return; }
        await uploadPost(req, res, id, slots, media, cfg);
        return;
      }
      discardBody(req);
      methodNotAllowed(res, 'GET, POST');
      return;
    }

    /* signed download: /files/<id>/<exp>/<sig>[/<name>] — the signature lives in the path, never in a query string */
    const fm = /^\/files\/([^/]+)\/(\d{1,12})\/([A-Za-z0-9_-]{1,100})(?:\/[^/]*)?$/.exec(p);
    if (fm) {
      discardBody(req);
      if (method !== 'GET' && method !== 'HEAD') { methodNotAllowed(res, 'GET, HEAD'); return; }
      await fileGet(req, res, fm[1]!, fm[2]!, fm[3]!, media);
      return;
    }

    discardBody(req);
    noStore(res);
    sendJson(res, 404, { error: 'not found' });
  }

  const server = http.createServer({
    headersTimeout: 20_000,
    requestTimeout: 60 * 60_000, /* whole request incl. body: a 512 MB upload on a slow line */
    keepAliveTimeout: 5_000,
    maxHeaderSize: 16 * 1024,
    connectionsCheckingInterval: 5_000,
  }, (req, res) => {
    route(req, res).catch((e: unknown) => {
      if (e instanceof HttpError) {
        if (!res.headersSent) { noStore(res); sendJson(res, e.status, { error: e.message }, { ...e.headers, ...(e.status >= 400 && e.status !== 401 ? { Connection: 'close' } : {}) }); }
        else res.destroy();
        if (e.status === 413 || e.status === 408) res.once('finish', () => req.destroy());
        return;
      }
      log.error('http request failed', { path: (req.url ?? '').slice(0, 80).replace(/\?.*$/, ''), error: publicMessage(e) });
      if (!res.headersSent) sendJson(res, 500, { error: 'internal error' });
      else res.destroy();
    });
  });
  server.setTimeout(120_000); /* idle sockets */
  server.maxConnections = 4096;
  server.maxRequestsPerSocket = 1000;

  const perIp = new Map<string, number>();
  server.on('connection', (sock: net.Socket) => {
    const key = sock.remoteAddress ?? '?';
    /* behind a trusted proxy every connection comes from the proxy; any other peer keeps the cap */
    if (cfg.http.trustProxy && isTrustedPeer(key.replace(/^::ffff:/i, ''), trusted)) return;
    const n = (perIp.get(key) ?? 0) + 1;
    if (n > MAX_CONN_PER_IP) { sock.destroy(); return; }
    perIp.set(key, n);
    sock.once('close', () => {
      const m = (perIp.get(key) ?? 1) - 1;
      if (m <= 0) perIp.delete(key); else perIp.set(key, m);
    });
  });
  server.on('clientError', (err: NodeJS.ErrnoException, sock: net.Socket) => {
    if (sock.writable && !sock.destroyed) {
      const code = err.code === 'HPE_HEADER_OVERFLOW' ? 431 : err.code === 'ERR_HTTP_REQUEST_TIMEOUT' ? 408 : 400;
      sock.end(`HTTP/1.1 ${code} ${http.STATUS_CODES[code]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    } else sock.destroy();
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(cfg.http.port, cfg.http.host, () => { server.off('error', reject); resolve(); });
  });
  const addr = server.address() as net.AddressInfo;
  const hostForUrl = addr.family === 'IPv6' || addr.address.includes(':') ? `[${addr.address}]` : addr.address;
  const url = `http://${hostForUrl}:${addr.port}`;
  log.info('http transport ready', { listen: url, public: cfg.http.publicUrl, guests: store.invites().filter((i) => !i.revoked && i.expires > Date.now()).length });

  let closed = false;
  return {
    url,
    async close() {
      if (closed) return;
      closed = true;
      await handler.close().catch(() => {});
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeIdleConnections();
        setTimeout(() => server.closeAllConnections(), 2000).unref();
      });
      for (const b of buckets) b.stop();
      auth.stop();
      slots.stop();
      media.stop();
    },
  };
}
