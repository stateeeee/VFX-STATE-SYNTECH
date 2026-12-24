/* VFX SYNTECH MCP — HTTP plumbing shared by every route (node:http, no framework).
 *
 * - security headers stamped on EVERY response (nosniff, no-referrer, DENY framing, CORP, HSTS on https)
 * - bounded body readers (a route never buffers more than its cap; a body over the cap is a 413)
 * - node req/res ⇄ web Request/Response for the SDK handler (streamed answers, abort on client disconnect)
 * - client IP (socket address; right-most X-Forwarded-For hop only with trustProxy; IPv6 grouped by /64)
 * - HTML escaping + CSP nonces for the few server-rendered pages
 */
import crypto from 'node:crypto';
import type http from 'node:http';
import net from 'node:net';

/** Control, zero-width, line/paragraph-separator and bidi-override characters: never allowed in display text. */
export const UNSAFE_CHARS_SRC = '[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u2028-\\u202e\\u2060-\\u2069\\ufeff]';
export const UNSAFE_CHARS = new RegExp(UNSAFE_CHARS_SRC);
export const UNSAFE_CHARS_G = new RegExp(UNSAFE_CHARS_SRC, 'g');

export class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly headers: Record<string, string> = {}) {
    super(message);
    this.name = 'HttpError';
  }
}

export interface SecurityOpts { https: boolean }

/** Headers every response carries. Route-specific ones (CSP, Cache-Control, CORS) are added on top. */
export function securityHeaders(res: http.ServerResponse, o: SecurityOpts): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  if (o.https) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
}

export function noStore(res: http.ServerResponse): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
}

export function sendJson(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  if (res.headersSent) { res.destroy(); return; }
  const data = Buffer.from(JSON.stringify(body));
  res.statusCode = status;
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', String(data.length));
  res.end(data);
}

export function sendText(res: http.ServerResponse, status: number, text: string, headers: Record<string, string> = {}): void {
  if (res.headersSent) { res.destroy(); return; }
  const data = Buffer.from(text);
  res.statusCode = status;
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Content-Length', String(data.length));
  res.end(data);
}

/** A server-rendered page with a strict, nonce-based CSP. `extraCsp` adds directives (connect-src, form-action targets). */
export function sendHtml(res: http.ServerResponse, status: number, html: string, nonce: string, extraCsp: { formAction?: string[]; connectSelf?: boolean } = {}): void {
  if (res.headersSent) { res.destroy(); return; }
  const formAction = ["'self'", ...(extraCsp.formAction ?? [])].join(' ');
  const csp = [
    "default-src 'none'",
    `style-src 'nonce-${nonce}'`,
    `script-src 'nonce-${nonce}'`,
    extraCsp.connectSelf ? "connect-src 'self'" : '',
    `form-action ${formAction}`,
    "frame-ancestors 'none'",
    "base-uri 'none'",
  ].filter(Boolean).join('; ');
  const data = Buffer.from(html);
  res.statusCode = status;
  noStore(res);
  res.setHeader('Content-Security-Policy', csp);
  /* same-origin, not no-referrer: under no-referrer browsers send "Origin: null" on the page's own form/XHR POSTs,
     which the Origin checks would (rightly) refuse. Cross-origin navigations still carry no Referer. */
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Length', String(data.length));
  res.end(data);
}

export function newNonce(): string {
  return crypto.randomBytes(16).toString('base64');
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"'`]/g, (c) => ESC[c] ?? c);
}

/** Reads the whole body, refusing (413) past `max` bytes — checked against Content-Length first, then while streaming. */
export function readBody(req: http.IncomingMessage, max: number, deadlineMs = 15_000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > max) { reject(new HttpError(413, 'request body too large')); return; }
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    /* slow-drip bodies: a small body that has not arrived within the deadline is refused */
    const timer = setTimeout(() => fail(new HttpError(408, 'request body timed out')), deadlineMs);
    const fail = (e: Error) => { if (done) return; done = true; cleanup(); reject(e); };
    const onData = (c: Buffer) => {
      size += c.length;
      if (size > max) { fail(new HttpError(413, 'request body too large')); req.pause(); return; }
      chunks.push(c);
    };
    const onEnd = () => { if (done) return; done = true; cleanup(); resolve(Buffer.concat(chunks, size)); };
    const onErr = () => fail(new HttpError(400, 'request aborted'));
    const onClose = () => { if (!req.complete) fail(new HttpError(400, 'request aborted')); };
    const cleanup = () => {
      clearTimeout(timer);
      req.off('data', onData); req.off('end', onEnd); req.off('error', onErr); req.off('close', onClose);
    };
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onErr);
    req.on('close', onClose);
  });
}

/** Whether a JSON body is an array. The parser skips a byte-order mark and blanks, so this does too. */
export function isJsonArray(body: Buffer): boolean {
  let i = body[0] === 0xef && body[1] === 0xbb && body[2] === 0xbf ? 3 : 0;
  while (i < body.length && (body[i] === 0x20 || body[i] === 0x09 || body[i] === 0x0a || body[i] === 0x0d)) i++;
  return body[i] === 0x5b;
}

/** Parses an application/x-www-form-urlencoded body. Duplicate keys are refused (RFC 6749 §3.1). */
export async function readForm(req: http.IncomingMessage, max = 8192): Promise<Map<string, string>> {
  const ct = String(req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
  if (ct !== 'application/x-www-form-urlencoded') throw new HttpError(415, 'expected application/x-www-form-urlencoded');
  const body = await readBody(req, max);
  return uniqueParams(new URLSearchParams(body.toString('utf8')));
}

export function uniqueParams(sp: URLSearchParams): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of sp) {
    if (out.has(k)) throw new HttpError(400, `parameter "${k.slice(0, 40)}" is repeated`);
    out.set(k, v);
  }
  return out;
}

/** Drains (and discards) whatever is left of a request body so keep-alive sockets stay usable; destroys on large rests. */
export function discardBody(req: http.IncomingMessage): void {
  if (req.complete || req.readableEnded) return;
  let left = 64 * 1024;
  req.on('data', (c: Buffer) => { left -= c.length; if (left < 0) req.destroy(); });
  req.resume();
}

/* ---------------- client IP ---------------- */

function normalizeIp(ip: string): string {
  const s = ip.trim();
  const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(s);
  return m ? m[1]! : s;
}

/** IPv6 clients are bucketed by their /64 (one subscriber usually owns a whole /64 and can rotate inside it). */
function bucketIp(ip: string): string {
  if (net.isIPv6(ip)) {
    const parts = expandV6(ip);
    return parts ? parts.slice(0, 4).join(':') + '::/64' : ip;
  }
  return ip;
}

export function expandV6(ip: string): string[] | null {
  if (!net.isIPv6(ip)) return null;
  let s = ip.split('%')[0]!;
  /* an embedded IPv4 tail → two hextets */
  const v4 = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(s);
  if (v4) {
    const b = v4.slice(1).map(Number);
    s = s.slice(0, v4.index) + ((b[0]! << 8) | b[1]!).toString(16) + ':' + ((b[2]! << 8) | b[3]!).toString(16);
  }
  const [head, tail] = s.split('::') as [string, string | undefined];
  const h = head ? head.split(':') : [];
  const t = tail !== undefined ? (tail ? tail.split(':') : []) : [];
  const fill = tail !== undefined ? 8 - h.length - t.length : 0;
  const all = [...h, ...Array(Math.max(0, fill)).fill('0'), ...t];
  if (all.length !== 8) return null;
  return all.map((x) => parseInt(x || '0', 16).toString(16).padStart(4, '0'));
}

/** Peers whose X-Forwarded-For is believed when trustProxy is on: loopback and the operator's list. */
export function isTrustedPeer(peer: string, trusted?: ReadonlySet<string>): boolean {
  return peer === '::1' || peer.startsWith('127.') || (trusted?.has(peer) ?? false);
}

/** Parses VFX_SYNTECH_TRUSTED_PROXIES (comma/space separated IPs; anything that is not an IP is ignored). */
export function parseTrustedProxies(v: string | undefined): Set<string> {
  const out = new Set<string>();
  for (const x of (v ?? '').split(/[\s,]+/)) { const n = normalizeIp(x); if (n && net.isIP(n)) out.add(n); }
  return out;
}

/** The socket peer as seen by this process (IPv4-mapped IPv6 unwrapped). */
export function peerAddress(req: http.IncomingMessage): string {
  return normalizeIp(req.socket.remoteAddress ?? 'unknown');
}

/** The peer's address when it sends X-Forwarded-For and is not believed: usually a reverse proxy that nobody listed, and then
 *  every visitor looks like that proxy. null = all is well. */
export function unlistedProxy(req: http.IncomingMessage, trustProxy: boolean, trusted?: ReadonlySet<string>): string | null {
  const peer = peerAddress(req);
  return trustProxy && req.headers['x-forwarded-for'] && !isTrustedPeer(peer, trusted) ? peer : null;
}

/** The client address used for rate limiting. X-Forwarded-For is honoured only when the operator turned on trustProxy
 *  AND the socket peer is loopback or listed in `trusted` (VFX_SYNTECH_TRUSTED_PROXIES); otherwise the socket address. */
export function clientIp(req: http.IncomingMessage, trustProxy: boolean, trusted?: ReadonlySet<string>): string {
  let ip = peerAddress(req);
  if (trustProxy && isTrustedPeer(ip, trusted)) {
    const xff = req.headers['x-forwarded-for'];
    const raw = Array.isArray(xff) ? xff.join(',') : xff ?? '';
    const hops = raw.split(',').map((s) => normalizeIp(s)).filter(Boolean);
    const last = hops[hops.length - 1];
    if (last && net.isIP(last)) ip = last;
  }
  return bucketIp(ip);
}

/* ---------------- node ⇄ web ---------------- */

/** Builds a web Request from a node request whose body has already been read (bounded) into `body`. */
export function toWebRequest(req: http.IncomingMessage, url: URL, body: Buffer | null, signal: AbortSignal): Request {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headersDistinct)) {
    if (!v || k.startsWith(':')) continue;
    for (const one of v) headers.append(k, one);
  }
  const method = (req.method ?? 'GET').toUpperCase();
  const init: RequestInit & { duplex?: 'half' } = { method, headers, signal };
  if (body && method !== 'GET' && method !== 'HEAD') init.body = new Uint8Array(body.buffer, body.byteOffset, body.length);
  return new Request(url, init);
}

/** An AbortController that fires when the client goes away before the response finished. */
export function abortOnDisconnect(req: http.IncomingMessage, res: http.ServerResponse): AbortController {
  const ctl = new AbortController();
  const onClose = () => { if (!res.writableFinished) ctl.abort(new Error('client disconnected')); };
  res.once('close', onClose);
  req.once('aborted', onClose);
  return ctl;
}

const HOP = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'proxy-connection', 'te', 'trailer', 'x-powered-by', 'server']);

/** Streams a web Response to the node response (SSE friendly: headers flushed at once, chunks written as they come). */
export async function writeWebResponse(res: http.ServerResponse, r: Response, signal: AbortSignal): Promise<void> {
  if (res.headersSent) { res.destroy(); return; }
  res.statusCode = r.status;
  r.headers.forEach((v, k) => {
    if (HOP.has(k.toLowerCase())) return;
    /* the security / caching headers we set win over anything the handler sends */
    if (/^(x-content-type-options|referrer-policy|x-frame-options|strict-transport-security|cross-origin-resource-policy|cache-control)$/i.test(k)) return;
    res.setHeader(k, v);
  });
  if (!r.body) { res.end(); return; }
  const isStream = /text\/event-stream/i.test(r.headers.get('content-type') ?? '');
  if (isStream) { res.setHeader('X-Accel-Buffering', 'no'); res.flushHeaders(); }
  const reader = r.body.getReader();
  const onAbort = () => { reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', onAbort, { once: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (res.destroyed) break;
      const ok = res.write(value);
      if (!ok && !res.destroyed) await new Promise<void>((resolve) => { res.once('drain', resolve); res.once('close', resolve); });
    }
    if (!res.destroyed) res.end();
  } catch {
    if (!res.destroyed) res.destroy();
  } finally {
    signal.removeEventListener('abort', onAbort);
    reader.releaseLock?.();
  }
}

/* ---------------- crypto helpers ---------------- */

export function sha256hex(s: string | Buffer): string {
  return crypto.createHash('sha256').update(s).digest('hex');
}

export function randomId(bytes = 18): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

/** Constant-time string compare (lengths compared first via a fixed-size digest so nothing leaks through timing). */
export function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb) && a.length === b.length;
}

export function hmac(secret: Buffer, data: string): string {
  return crypto.createHmac('sha256', secret).update(data).digest('base64url');
}
