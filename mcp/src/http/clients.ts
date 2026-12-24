/* VFX SYNTECH MCP — OAuth client identity: redirect URI rules, Dynamic Client Registration input, and Client ID
 * Metadata Documents (an https URL used as client_id, fetched from the open internet).
 *
 * The CIMD fetcher is the one place the server makes an outbound request on behalf of an unauthenticated caller,
 * so it is locked down like an SSRF target:
 *   https only, port 443, no userinfo, no IP-literal hosts, NO redirects, 5 s total timeout, ≤ 10 KB body;
 *   DNS answered through a custom `lookup` that refuses private / loopback / link-local / CGNAT / multicast /
 *   reserved / IPv4-mapped / NAT64 / 6to4 / Teredo addresses — and the socket connects to exactly the address that
 *   passed the check (the lookup IS the connection's resolver), so DNS rebinding has no window.
 * Results (good and bad) are cached; the cache is bounded.
 */
import dns from 'node:dns';
import https from 'node:https';
import net from 'node:net';
import type { LookupFunction } from 'node:net';
import { UNSAFE_CHARS, expandV6 } from './util.js';

export class ClientError extends Error {
  constructor(readonly code: 'invalid_redirect_uri' | 'invalid_client_metadata' | 'invalid_client', message: string) {
    super(message);
    this.name = 'ClientError';
  }
}

/* ---------------- redirect URIs ---------------- */

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '[::1]', 'localhost']);
const FORBIDDEN_SCHEMES = new Set([
  'javascript', 'data', 'file', 'vbscript', 'blob', 'about', 'filesystem', 'view-source', 'jar', 'ftp', 'ws', 'wss',
  'chrome', 'chrome-extension', 'resource', 'mailto', 'tel', 'sms', 'intent', 'ms-browser-extension', 'moz-extension',
]);

/** Validates one redirect URI (registration time). Returns the canonical string to store and compare. */
export function validateRedirectUri(raw: unknown): string {
  if (typeof raw !== 'string' || !raw || raw.length > 2000) throw new ClientError('invalid_redirect_uri', 'redirect_uri must be a URL of at most 2000 characters');
  if (/[\u0000- \u007f-\u009f\\]/.test(raw)) throw new ClientError('invalid_redirect_uri', 'redirect_uri contains forbidden characters');
  if (raw.includes('#')) throw new ClientError('invalid_redirect_uri', 'redirect_uri must not contain a fragment');
  let u: URL;
  try { u = new URL(raw); } catch { throw new ClientError('invalid_redirect_uri', 'redirect_uri is not a valid absolute URL'); }
  const scheme = u.protocol.slice(0, -1).toLowerCase();
  if (u.username || u.password) throw new ClientError('invalid_redirect_uri', 'redirect_uri must not contain credentials');
  if (scheme === 'https') {
    if (!u.hostname) throw new ClientError('invalid_redirect_uri', 'redirect_uri needs a host');
    return raw;
  }
  if (scheme === 'http') {
    if (!LOOPBACK_HOSTS.has(u.hostname.toLowerCase())) throw new ClientError('invalid_redirect_uri', 'http redirect URIs are only allowed for loopback (127.0.0.1, [::1], localhost)');
    return raw;
  }
  /* private-use URI scheme of a native app (RFC 8252 §7.1), e.g. cursor://, vscode://, com.example.app:/cb */
  if (!/^[a-z][a-z0-9+.-]{1,62}$/.test(scheme) || FORBIDDEN_SCHEMES.has(scheme)) {
    throw new ClientError('invalid_redirect_uri', `redirect URI scheme "${scheme.slice(0, 30)}" is not allowed`);
  }
  return raw;
}

const LOOPBACK_URI = /^http:\/\/(127\.0\.0\.1|\[::1\]|localhost)(?::\d{1,5})?((?:[/?].*)?)$/i;

/** Is the redirect_uri of a sign-in request one of those the app registered? Compared character by character, with the
 *  one exception RFC 8252 §7.3 asks for: a program on the user's own computer listens on a port it gets at that
 *  moment, so on a loopback address (and only there) the PORT may differ from the registered one. Claude Code depends
 *  on it: it registers http://localhost/callback and comes back on http://localhost:<port>/callback. */
export function redirectAllowed(requested: string, registered: readonly string[]): boolean {
  try { validateRedirectUri(requested); } catch { return false; }
  if (registered.includes(requested)) return true;
  const want = LOOPBACK_URI.exec(requested);
  return !!want && registered.some((r) => {
    const have = LOOPBACK_URI.exec(r);
    return !!have && have[1]!.toLowerCase() === want[1]!.toLowerCase() && (have[2] || '/') === (want[2] || '/');
  });
}

export function validateClientName(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') throw new ClientError('invalid_client_metadata', 'client_name must be a string');
  const s = raw.trim();
  if (s.length > 100) throw new ClientError('invalid_client_metadata', 'client_name must be at most 100 characters');
  if (UNSAFE_CHARS.test(s)) throw new ClientError('invalid_client_metadata', 'client_name must be plain text');
  return s || undefined;
}

export interface ClientMetadataIn {
  redirect_uris: string[];
  client_name?: string;
}

/** Validates a DCR request body / a CIMD document (public clients only). */
export function validateClientMetadata(body: unknown): ClientMetadataIn {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ClientError('invalid_client_metadata', 'expected a JSON object');
  const b = body as Record<string, unknown>;
  const uris = b.redirect_uris;
  if (!Array.isArray(uris) || uris.length < 1 || uris.length > 5) throw new ClientError('invalid_redirect_uri', 'redirect_uris must list 1 to 5 URIs');
  const redirect_uris = [...new Set(uris.map(validateRedirectUri))];
  const method = b.token_endpoint_auth_method;
  if (method !== undefined && method !== 'none' && typeof method !== 'string') throw new ClientError('invalid_client_metadata', 'token_endpoint_auth_method must be a string');
  const gt = b.grant_types;
  if (gt !== undefined && (!Array.isArray(gt) || gt.some((g) => g !== 'authorization_code' && g !== 'refresh_token'))) {
    throw new ClientError('invalid_client_metadata', 'only the authorization_code and refresh_token grant types are supported');
  }
  const rt = b.response_types;
  if (rt !== undefined && (!Array.isArray(rt) || rt.some((r) => r !== 'code'))) throw new ClientError('invalid_client_metadata', 'only response_type "code" is supported');
  return { redirect_uris, client_name: validateClientName(b.client_name) };
}

/* ---------------- address classification ---------------- */

const bad4 = new net.BlockList();
for (const [a, p] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.31.196.0', 24], ['192.52.193.0', 24], ['192.88.99.0', 24],
  ['192.168.0.0', 16], ['192.175.48.0', 24], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) bad4.addSubnet(a, p, 'ipv4');

const global6 = new net.BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
const bad6 = new net.BlockList();
for (const [a, p] of [
  ['2001::', 23], /* IETF protocol assignments incl. Teredo 2001::/32 */
  ['2001:db8::', 32], ['2002::', 16] /* 6to4 */, ['3fff::', 20] /* documentation */,
] as const) bad6.addSubnet(a, p, 'ipv6');

/** true only for a globally routable unicast address a public website could live on. */
export function isPublicAddress(ip: string): boolean {
  const fam = net.isIP(ip);
  if (fam === 4) return !bad4.check(ip, 'ipv4');
  if (fam === 6) {
    const parts = expandV6(ip);
    if (!parts) return false;
    const canon = parts.join(':');
    /* only 2000::/3 is global unicast; that excludes ::, ::1, ::ffff:0:0/96 (mapped), 64:ff9b::/96 (NAT64),
       100::/64, fc00::/7 (ULA), fe80::/10, fec0::/10, ff00::/8 (multicast) */
    return global6.check(canon, 'ipv6') && !bad6.check(canon, 'ipv6');
  }
  return false;
}

export type Resolver = (host: string) => Promise<{ address: string; family: number }[]>;

const systemResolver: Resolver = (host) => dns.promises.lookup(host, { all: true, verbatim: true });

/** A net/https `lookup` that refuses the whole name if ANY of its addresses is not public. */
export function makeSafeLookup(resolve: Resolver = systemResolver): LookupFunction {
  return ((hostname: string, options: dns.LookupOptions | number | undefined, callback: (...a: unknown[]) => void) => {
    const opts: dns.LookupOptions = typeof options === 'object' && options ? options : {};
    resolve(hostname).then((addrs) => {
      const usable = addrs.filter((a) => a && typeof a.address === 'string');
      if (!usable.length) throw Object.assign(new Error('no address'), { code: 'ENOTFOUND' });
      if (usable.some((a) => !isPublicAddress(a.address))) {
        throw Object.assign(new Error('client metadata host resolves to a non-public address'), { code: 'EACCES' });
      }
      const fam = (a: { address: string }) => (net.isIPv6(a.address) ? 6 : 4);
      if (opts.all) callback(null, usable.map((a) => ({ address: a.address, family: fam(a) })));
      else callback(null, usable[0]!.address, fam(usable[0]!));
    }).catch((e: unknown) => callback(e instanceof Error ? e : new Error('lookup failed')));
  }) as LookupFunction;
}

/* ---------------- CIMD fetch ---------------- */

export const CIMD_MAX_BYTES = 10 * 1024;
export const CIMD_TIMEOUT_MS = 5000;

export type CimdFetcher = (url: URL) => Promise<string>;

/** Checks that an https client_id URL is one we are willing to fetch at all. */
export function checkCimdUrl(raw: string): URL {
  if (raw.length > 2000 || /[\u0000- \u007f\\]/.test(raw)) throw new ClientError('invalid_client', 'client_id URL is not valid');
  let u: URL;
  try { u = new URL(raw); } catch { throw new ClientError('invalid_client', 'client_id URL is not valid'); }
  if (u.protocol !== 'https:') throw new ClientError('invalid_client', 'client_id URL must be https');
  if (u.port !== '' && u.port !== '443') throw new ClientError('invalid_client', 'client_id URL must use port 443');
  if (u.username || u.password || u.hash || raw.includes('#')) throw new ClientError('invalid_client', 'client_id URL must not contain credentials or a fragment');
  if (u.pathname === '/' || u.pathname === '') throw new ClientError('invalid_client', 'client_id URL must have a path');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) throw new ClientError('invalid_client', 'client_id URL must use a DNS name, not an IP address');
  if (!host.includes('.') || /\.(local|localhost|internal|lan|home|arpa|invalid|test|example)$/i.test(host) || host.toLowerCase() === 'localhost') {
    throw new ClientError('invalid_client', 'client_id URL host is not a public name');
  }
  return u;
}

/** The hardened fetcher: https, :443, no redirects, safe DNS, 5 s, ≤ 10 KB. */
export function makeCimdFetcher(resolve?: Resolver): CimdFetcher {
  const lookup = makeSafeLookup(resolve);
  return (url: URL) => new Promise<string>((resolveP, reject) => {
    let settled = false;
    const done = (e: Error | null, v?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (e) reject(e); else resolveP(v!);
    };
    const req = https.request(url, {
      method: 'GET',
      lookup,
      agent: false,
      headers: { accept: 'application/json', 'user-agent': 'vfx-syntech-mcp (client metadata fetch)' },
      maxHeaderSize: 16 * 1024,
      timeout: CIMD_TIMEOUT_MS,
    }, (res) => {
      if (res.statusCode !== 200) { res.destroy(); done(new Error(`client metadata answered HTTP ${res.statusCode}`)); return; }
      const ct = String(res.headers['content-type'] ?? '').toLowerCase();
      if (!/^application\/([a-z0-9.+-]*\+)?json\b/.test(ct)) { res.destroy(); done(new Error('client metadata is not JSON')); return; }
      const len = Number(res.headers['content-length']);
      if (Number.isFinite(len) && len > CIMD_MAX_BYTES) { res.destroy(); done(new Error('client metadata document too large')); return; }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (c: Buffer) => {
        size += c.length;
        if (size > CIMD_MAX_BYTES) { res.destroy(); done(new Error('client metadata document too large')); return; }
        chunks.push(c);
      });
      res.on('end', () => done(null, Buffer.concat(chunks).toString('utf8')));
      res.on('error', (e) => done(e));
    });
    const timer = setTimeout(() => { req.destroy(); done(new Error('client metadata fetch timed out')); }, CIMD_TIMEOUT_MS);
    req.on('timeout', () => { req.destroy(); done(new Error('client metadata fetch timed out')); });
    req.on('error', (e) => done(e));
    req.end();
  });
}

interface CacheEntry { at: number; ok?: ClientMetadataIn; err?: string; /** a good copy whose address did not answer: not asked again before this */ retry?: number }

/** Resolves https client_ids to validated metadata, with a bounded 1 h cache (5 min for failures). */
export class CimdResolver {
  private cache = new Map<string, CacheEntry>();
  private inflight = new Map<string, Promise<ClientMetadataIn>>();

  /** `ttlMs`: how long a document is good; `errTtlMs`: how long a failure is remembered for an app never seen; `staleMs`: how
   *  long the last good copy still serves when its address does not answer (asked again every `retryMs`). */
  constructor(private fetcher: CimdFetcher, private ttlMs = 3_600_000, private errTtlMs = 30_000, private max = 500, private staleMs = 24 * 3_600_000, private retryMs = 60_000) {}

  async resolve(clientId: string): Promise<ClientMetadataIn> {
    const url = checkCimdUrl(clientId);
    const hit = this.cache.get(clientId);
    const t = Date.now();
    if (hit && (t - hit.at < (hit.ok ? this.ttlMs : this.errTtlMs) || t < (hit.retry ?? 0))) {
      if (hit.ok) return hit.ok;
      throw new ClientError('invalid_client', hit.err ?? 'client metadata unavailable');
    }
    const running = this.inflight.get(clientId);
    if (running) return running;
    const p = (async () => {
      try {
        let txt: string;
        try { txt = await this.fetcher(url); } catch (e) {
          /* its address does not answer: the last good copy goes on (a document that arrives and is wrong does not) */
          if (!hit?.ok || Date.now() - hit.at > this.staleMs) throw e;
          this.put(clientId, { ...hit, retry: Date.now() + this.retryMs });
          return hit.ok;
        }
        let doc: unknown;
        try { doc = JSON.parse(txt); } catch { throw new ClientError('invalid_client_metadata', 'client metadata is not valid JSON'); }
        if (!doc || typeof doc !== 'object' || (doc as Record<string, unknown>).client_id !== clientId) {
          throw new ClientError('invalid_client_metadata', 'client metadata client_id does not match its URL');
        }
        const m = doc as Record<string, unknown>;
        if (m.token_endpoint_auth_method !== undefined && m.token_endpoint_auth_method !== 'none') {
          throw new ClientError('invalid_client_metadata', 'only public clients (token_endpoint_auth_method "none") are supported');
        }
        const meta = validateClientMetadata(m);
        this.put(clientId, { at: Date.now(), ok: meta });
        return meta;
      } catch (e) {
        const msg = e instanceof ClientError ? e.message : 'client metadata could not be fetched';
        this.put(clientId, { at: Date.now(), err: msg });
        throw new ClientError('invalid_client', msg);
      } finally {
        this.inflight.delete(clientId);
      }
    })();
    this.inflight.set(clientId, p);
    return p;
  }

  private put(k: string, v: CacheEntry): void {
    this.cache.delete(k);
    this.cache.set(k, v);
    while (this.cache.size > this.max) {
      const first = this.cache.keys().next().value;
      if (first === undefined) break;
      this.cache.delete(first);
    }
  }
}
