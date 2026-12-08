/* VFX SYNTECH MCP — the OAuth 2.1 Authorization Server (same origin as the MCP resource).
 *
 * Endpoints: RFC 8414 + RFC 9728 metadata, RFC 7591 registration (public clients), /oauth/authorize (consent page
 * with the owner passphrase or a personal access code), /oauth/token (authorization_code + PKCE S256, refresh_token
 * with rotation), RFC 7009 revocation, and the token verifier the /mcp bearer gate uses.
 *
 * Secrets at rest: nothing reversible. Passphrase → scrypt hash in memory only (plaintext dropped from the env);
 * invite codes, refresh tokens → SHA-256 in oauth.json; access tokens, codes → SHA-256 keys in memory.
 * Subjects: "owner" (passphrase) or "guest:<inviteId>" (one per invite). A guest's tokens die with its invite
 * (revoked or expired); every owner session dies when the passphrase changes (families carry a passphrase tag).
 */
import crypto from 'node:crypto';
import type http from 'node:http';
import { OAuthError, OAuthErrorCode, type AuthInfo, type OAuthTokenVerifier } from '@modelcontextprotocol/server';
import type { Config } from '../config.js';
import { log } from '../log.js';
import { ClientError, type CimdResolver, validateClientMetadata, validateRedirectUri } from './clients.js';
import { consentPage, errorPage } from './pages.js';
import { FailureGate } from './ratelimit.js';
import type { FamilyRec, OAuthStore } from './store.js';
import { HttpError, hmac, newNonce, noStore, randomId, readBody, readForm, safeEqual, sendHtml, sendJson, sha256hex, uniqueParams } from './util.js';

export const SCOPE = 'vfx:render';
/** offline_access is accepted for clients that need it to use refresh tokens (they are issued anyway); every grant still carries vfx:render */
export const SCOPES = [SCOPE, 'offline_access'];
export const ACCESS_TTL_S = 3600;
export const REFRESH_TTL_MS = 30 * 86_400_000;
const CODE_TTL_MS = 60_000;
const PENDING_TTL_MS = 10 * 60_000;
const MAX_PENDING = 10_000;
const MAX_CONCURRENT_VERIFY = 2;
const MAX_ACCESS = 200_000;
const MAX_ATTEMPTS_PER_PENDING = 5;
const PKCE = /^[A-Za-z0-9._~-]{43,128}$/;
const INVITE_RE = /^syni_[A-Za-z0-9_-]{32}$/;

/* scrypt: N=2^15, r=8 (32 MiB, ~50–100 ms) */
const SCRYPT = { N: 1 << 15, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };

function scrypt(pass: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => crypto.scrypt(pass.normalize('NFC'), salt, 32, SCRYPT, (e, k) => (e ? reject(e) : resolve(k))));
}

export interface OwnerSecret { salt: Buffer; hash: Buffer; tag: string }

/** Hashes the owner passphrase (≥ 16 chars) and returns only the hash; the caller drops the plaintext. */
export async function hashOwnerPassphrase(pass: string | undefined, secret: Buffer): Promise<OwnerSecret> {
  if (typeof pass !== 'string' || [...pass].length < 16) {
    throw new Error('VFX_SYNTECH_OWNER_PASSPHRASE must be set (at least 16 characters) to run the HTTP server');
  }
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(pass, salt);
  // The tag stored in every owner token family must not be a fast oracle for the passphrase: whoever copies the data
  // volume also has the HMAC key (<dataDir>/secret), so the tag is derived from a scrypt output, never the plaintext.
  const tagSalt = crypto.createHmac('sha256', secret).update('owner-tag-salt').digest().subarray(0, 16);
  const tag = hmac(secret, 'owner-tag\0' + (await scrypt(pass, tagSalt)).toString('hex')).slice(0, 22);
  return { salt, hash, tag };
}

export function newInviteCode(): string {
  return 'syni_' + crypto.randomBytes(24).toString('base64url');
}

interface Pending {
  clientId: string;
  clientName: string;
  verified: boolean;
  redirectUri: string;
  challenge: string;
  state?: string;
  resource: string;
  scope: string;
  created: number;
  attempts: number;
}

interface CodeRec {
  clientId: string;
  redirectUri: string;
  challenge: string;
  resource: string;
  scope: string;
  sub: string;
  expires: number;
  used: boolean;
  family?: string;
}

interface AccessRec { sub: string; clientId: string; scope: string; resource: string; expires: number; family: string }

export interface ResolvedClient { clientId: string; name: string; redirectUris: string[]; verified: boolean }

export class AuthServer {
  readonly issuer: string;
  private readonly rotating = new Set<string>();
  readonly resource: string;
  readonly resourceMetadataUrl: string;
  private pending = new Map<string, Pending>();
  private codes = new Map<string, CodeRec>();
  private access = new Map<string, AccessRec>();
  private gate = new FailureGate();
  private inflightIp = new Set<string>();
  private inflightPid = new Set<string>();
  private inflightAll = 0;
  private timer: NodeJS.Timeout;
  private readonly cookieName: string;
  private readonly https: boolean;

  constructor(private cfg: Config, private store: OAuthStore, private secret: Buffer, private owner: OwnerSecret, private cimd: CimdResolver) {
    this.issuer = cfg.http.publicUrl;
    this.resource = `${cfg.http.publicUrl}/mcp`;
    this.resourceMetadataUrl = `${cfg.http.publicUrl}/.well-known/oauth-protected-resource/mcp`;
    this.https = this.issuer.startsWith('https:');
    this.cookieName = this.https ? '__Host-vfx_csrf' : 'vfx_csrf';
    this.timer = setInterval(() => this.sweep(), 30_000);
    this.timer.unref();
  }

  stop(): void { clearInterval(this.timer); }

  private sweep(): void {
    const t = Date.now();
    for (const [k, p] of this.pending) if (t - p.created > PENDING_TTL_MS) this.pending.delete(k);
    /* used codes are kept a while past expiry so a late replay still triggers revocation */
    for (const [k, c] of this.codes) if (c.expires + 10 * 60_000 < t) this.codes.delete(k);
    for (const [k, a] of this.access) if (a.expires < t) this.access.delete(k);
  }

  /* ---------------- metadata ---------------- */

  asMetadata(): Record<string, unknown> {
    const b = this.issuer;
    return {
      issuer: b,
      authorization_endpoint: `${b}/oauth/authorize`,
      token_endpoint: `${b}/oauth/token`,
      registration_endpoint: `${b}/oauth/register`,
      revocation_endpoint: `${b}/oauth/revoke`,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      scopes_supported: SCOPES,
      authorization_response_iss_parameter_supported: true,
      client_id_metadata_document_supported: true,
    };
  }

  prMetadata(): Record<string, unknown> {
    return {
      resource: this.resource,
      authorization_servers: [this.issuer],
      scopes_supported: SCOPES,
      bearer_methods_supported: ['header'],
      resource_name: 'VFX SYNTECH',
    };
  }

  /* ---------------- subjects ---------------- */

  /** Is this subject still allowed in? (guest: its invite exists, is not revoked and not expired) */
  subjectActive(sub: string): boolean {
    if (sub === 'owner') return true;
    const m = /^guest:([A-Za-z0-9_-]{1,40})$/.exec(sub);
    if (!m) return false;
    const inv = this.store.invite(m[1]!);
    return !!inv && !inv.revoked && inv.expires > Date.now();
  }

  private familyActive(f: FamilyRec): boolean {
    if (f.expires < Date.now()) return false;
    if (f.sub === 'owner') return f.tag === this.owner.tag;
    return this.subjectActive(f.sub);
  }

  /** Drops every in-memory access token of a family (the persistent family is deleted by the caller). */
  private dropAccess(family: string): void {
    for (const [k, a] of this.access) if (a.family === family) this.access.delete(k);
  }

  private async revokeFamily(id: string): Promise<void> {
    this.dropAccess(id);
    await this.store.mutate((d) => { delete d.families[id]; });
  }

  /* ---------------- token verifier (the /mcp gate) ---------------- */

  readonly verifier: OAuthTokenVerifier = {
    verifyAccessToken: async (token: string): Promise<AuthInfo> => {
      if (typeof token !== 'string' || token.length < 20 || token.length > 200) throw new OAuthError(OAuthErrorCode.InvalidToken, 'Invalid access token');
      const key = sha256hex(token);
      const rec = this.access.get(key);
      if (!rec || rec.expires <= Date.now()) { if (rec) this.access.delete(key); throw new OAuthError(OAuthErrorCode.InvalidToken, 'Invalid or expired access token'); }
      await this.store.refresh();
      const fam = this.store.family(rec.family);
      if (!fam || !this.familyActive(fam)) { this.access.delete(key); throw new OAuthError(OAuthErrorCode.InvalidToken, 'Access token was revoked'); }
      return {
        token,
        clientId: rec.clientId,
        scopes: rec.scope.split(' '),
        expiresAt: Math.floor(rec.expires / 1000),
        resource: new URL(rec.resource),
        extra: { sub: rec.sub },
      };
    },
  };

  /* ---------------- clients ---------------- */

  async resolveClient(clientId: string): Promise<ResolvedClient> {
    if (typeof clientId !== 'string' || !clientId || clientId.length > 2000) throw new ClientError('invalid_client', 'client_id is missing or invalid');
    if (clientId.startsWith('https://')) {
      const meta = await this.cimd.resolve(clientId);
      let host = '';
      try { host = new URL(clientId).hostname; } catch { /* checked by resolve */ }
      return { clientId, name: meta.client_name ? `${meta.client_name} (${host})` : host, redirectUris: meta.redirect_uris, verified: true };
    }
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(clientId)) throw new ClientError('invalid_client', 'unknown client');
    await this.store.refresh();
    const c = this.store.client(clientId);
    if (!c) throw new ClientError('invalid_client', 'unknown client');
    return { clientId, name: c.client_name ?? 'Unnamed app', redirectUris: c.redirect_uris, verified: false };
  }

  /** POST /oauth/register — RFC 7591, public clients only. */
  async register(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    noStore(res);
    const ct = String(req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
    if (ct !== 'application/json') { sendJson(res, 400, { error: 'invalid_client_metadata', error_description: 'expected application/json' }); return; }
    let body: unknown;
    try { body = JSON.parse((await readBody(req, 16 * 1024)).toString('utf8')); } catch (e) {
      if (e instanceof HttpError) throw e;
      sendJson(res, 400, { error: 'invalid_client_metadata', error_description: 'body is not valid JSON' });
      return;
    }
    let meta;
    try { meta = validateClientMetadata(body); } catch (e) {
      if (e instanceof ClientError) { sendJson(res, 400, { error: e.code, error_description: e.message }); return; }
      throw e;
    }
    const now = Date.now();
    const client_id = randomId(24);
    await this.store.mutate((d) => {
      d.clients[client_id] = { client_id, client_name: meta.client_name, redirect_uris: meta.redirect_uris, created: now, lastUsed: now };
    });
    log.info('oauth client registered', { client: client_id.slice(0, 8) });
    sendJson(res, 201, {
      client_id,
      client_id_issued_at: Math.floor(now / 1000),
      client_name: meta.client_name,
      redirect_uris: meta.redirect_uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: SCOPE,
    });
  }

  /* ---------------- authorize ---------------- */

  private errorHtml(res: http.ServerResponse, status: number, title: string, message: string): void {
    const nonce = newNonce();
    sendHtml(res, status, errorPage(nonce, title, message), nonce);
  }

  private redirectTo(res: http.ServerResponse, redirectUri: string, params: Record<string, string | undefined>, status = 302): void {
    const u = new URL(redirectUri);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v);
    u.searchParams.set('iss', this.issuer);
    noStore(res);
    res.statusCode = status;
    res.setHeader('Location', u.toString());
    res.setHeader('Content-Length', '0');
    res.end();
  }

  /** CSP form-action source for the redirect target (Chrome applies form-action to the redirect after a POST). */
  private formActionFor(redirectUri: string): string[] {
    try {
      const u = new URL(redirectUri);
      if (u.protocol === 'https:' || u.protocol === 'http:') return [u.origin];
      if (/^[a-z][a-z0-9+.-]*:$/.test(u.protocol)) return [u.protocol];
    } catch { /* validated earlier */ }
    return [];
  }

  private csrfFor(pid: string, cookie: string): string {
    return hmac(this.secret, `csrf\0${pid}\0${cookie}`);
  }

  private readCookie(req: http.IncomingMessage): string | undefined {
    const raw = req.headers.cookie;
    if (!raw) return undefined;
    for (const part of raw.split(';')) {
      const i = part.indexOf('=');
      if (i < 0) continue;
      if (part.slice(0, i).trim() === this.cookieName) {
        const v = part.slice(i + 1).trim();
        return /^[A-Za-z0-9_-]{22,64}$/.test(v) ? v : undefined;
      }
    }
    return undefined;
  }

  private setCookie(res: http.ServerResponse, value: string): void {
    res.setHeader('Set-Cookie', `${this.cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=900${this.https ? '; Secure' : ''}`);
  }

  private showConsent(res: http.ServerResponse, pid: string, p: Pending, cookie: string, status = 200, error?: string): void {
    const nonce = newNonce();
    let host = p.redirectUri;
    try { const u = new URL(p.redirectUri); host = u.host || u.protocol + '//' + u.pathname; } catch { /* keep raw */ }
    const html = consentPage(nonce, {
      clientName: p.clientName, clientId: p.clientId, redirectHost: host, verified: p.verified,
      pid, csrf: this.csrfFor(pid, cookie), error,
    });
    sendHtml(res, status, html, nonce, { formAction: this.formActionFor(p.redirectUri) });
  }

  private resourceOk(r: string): boolean {
    return r === this.resource || r === this.resource + '/';
  }

  /** GET /oauth/authorize */
  async authorizeGet(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
    let q: Map<string, string>;
    try { q = uniqueParams(url.searchParams); } catch (e) {
      this.errorHtml(res, 400, 'Invalid request', e instanceof Error ? e.message : 'bad request');
      return;
    }
    /* 1. client + redirect_uri: problems here are shown, NEVER redirected (open-redirect protection) */
    let client: ResolvedClient;
    try { client = await this.resolveClient(q.get('client_id') ?? ''); } catch (e) {
      this.errorHtml(res, 400, 'Unknown application', e instanceof ClientError ? e.message : 'client could not be verified');
      return;
    }
    const redirectUri = q.get('redirect_uri') ?? '';
    let okRedirect = false;
    try { okRedirect = !!redirectUri && validateRedirectUri(redirectUri) === redirectUri && client.redirectUris.includes(redirectUri); } catch { okRedirect = false; }
    if (!okRedirect) {
      this.errorHtml(res, 400, 'Invalid redirect', 'The redirect_uri does not exactly match one registered by this application.');
      return;
    }
    const state = q.get('state');
    const fail = (error: string, description: string) => this.redirectTo(res, redirectUri, { error, error_description: description, state });
    if (state !== undefined && state.length > 2048) { fail('invalid_request', 'state is too long'); return; }
    /* 2. everything else: errors go back to the (now trusted) redirect_uri */
    if (q.get('response_type') !== 'code') { fail('unsupported_response_type', 'response_type must be "code"'); return; }
    const challenge = q.get('code_challenge') ?? '';
    if ((q.get('code_challenge_method') ?? '') !== 'S256') { fail('invalid_request', 'PKCE with code_challenge_method=S256 is required'); return; }
    if (!PKCE.test(challenge)) { fail('invalid_request', 'code_challenge must be 43-128 characters [A-Za-z0-9-._~]'); return; }
    const resource = q.get('resource');
    if (resource !== undefined && !this.resourceOk(resource)) { fail('invalid_target', 'unknown resource'); return; }
    const scopeRaw = (q.get('scope') ?? '').trim();
    const scopes = scopeRaw ? [...new Set(scopeRaw.split(/ +/))] : [SCOPE];
    if (scopes.some((s) => !SCOPES.includes(s))) { fail('invalid_scope', 'unsupported scope'); return; }
    /* the /mcp gate requires vfx:render: an offline_access-only request is granted vfx:render too */
    if (!scopes.includes(SCOPE)) scopes.unshift(SCOPE);

    if (this.pending.size >= MAX_PENDING) this.sweep();
    /* still full (a flood): forget the oldest pending requests rather than locking everyone out */
    while (this.pending.size >= MAX_PENDING) {
      const oldest = this.pending.keys().next().value;
      if (oldest === undefined) break;
      this.pending.delete(oldest);
    }
    const pid = randomId(18);
    const p: Pending = {
      clientId: client.clientId, clientName: client.name, verified: client.verified, redirectUri, challenge, state,
      resource: this.resource, scope: scopes.join(' '), created: Date.now(), attempts: 0,
    };
    this.pending.set(pid, p);
    const cookie = this.readCookie(req) ?? randomId(24);
    this.setCookie(res, cookie);
    this.showConsent(res, pid, p, cookie);
  }

  /** POST /oauth/authorize (the consent form) */
  async authorizePost(req: http.IncomingMessage, res: http.ServerResponse, ip: string): Promise<void> {
    /* cross-site form posts are refused outright (CSRF defence in depth on top of the token + SameSite cookie) */
    const origin = req.headers.origin;
    if ((origin && origin !== new URL(this.issuer).origin) || req.headers['sec-fetch-site'] === 'cross-site') {
      this.errorHtml(res, 403, 'Forbidden', 'This form can only be submitted from this site.');
      return;
    }
    const verdict = this.gate.check(ip);
    if (!verdict.ok) {
      res.setHeader('Retry-After', String(verdict.retryAfter));
      this.errorHtml(res, 429, 'Too many attempts', `Too many failed attempts. Try again in ${Math.ceil(verdict.retryAfter / 60)} minute(s).`);
      return;
    }
    const f = await readForm(req, 4096);
    const pid = f.get('pid') ?? '';
    const p = /^[A-Za-z0-9_-]{24}$/.test(pid) ? this.pending.get(pid) : undefined;
    if (!p || Date.now() - p.created > PENDING_TTL_MS) {
      if (p) this.pending.delete(pid);
      this.errorHtml(res, 400, 'Request expired', 'This sign-in request expired or was already used. Start again from your app.');
      return;
    }
    const cookie = this.readCookie(req);
    const csrf = f.get('csrf') ?? '';
    if (!cookie || !csrf || !safeEqual(csrf, this.csrfFor(pid, cookie))) {
      this.errorHtml(res, 403, 'Forbidden', 'The form token is missing or invalid. Start again from your app.');
      return;
    }
    if (f.get('action') === 'deny') {
      this.pending.delete(pid);
      this.redirectTo(res, p.redirectUri, { error: 'access_denied', error_description: 'the user denied access', state: p.state }, 303);
      return;
    }
    if (f.get('action') !== 'allow') { this.errorHtml(res, 400, 'Invalid request', 'Unknown action.'); return; }
    const secretIn = f.get('secret') ?? '';
    /* one verification in flight per IP and per pending request, two (scrypt) in the whole process: a parallel burst
       cannot test many guesses before the counters notice, nor starve the thread pool */
    const busy = (retry: string, text: string) => {
      res.setHeader('Retry-After', retry);
      this.errorHtml(res, 429, 'Too many attempts', text);
    };
    const again = this.gate.check(ip);
    if (!again.ok) { busy(String(again.retryAfter), 'Too many failed attempts. Try again later.'); return; }
    if (this.inflightIp.has(ip) || this.inflightPid.has(pid)) {
      this.gate.fail(ip); /* parallel guessing counts as failed attempts */
      busy('2', 'Another sign-in attempt is still being checked. Wait a moment and try once.');
      return;
    }
    if (this.inflightAll >= MAX_CONCURRENT_VERIFY) { busy('2', 'The server is busy checking other sign-ins. Retry in a moment.'); return; }
    /* the attempt is counted BEFORE it is evaluated and taken back only on success */
    this.gate.fail(ip);
    p.attempts++;
    this.inflightIp.add(ip); this.inflightPid.add(pid); this.inflightAll++;
    let sub: string | null;
    try { sub = await this.checkSecret(secretIn); } finally {
      this.inflightIp.delete(ip); this.inflightPid.delete(pid); this.inflightAll--;
    }
    if (sub) { this.gate.unfail(ip); this.gate.success(ip); p.attempts--; }
    if (!sub) {
      log.warn('oauth consent: wrong passphrase or invite', { ip, attempts: p.attempts });
      if (p.attempts >= MAX_ATTEMPTS_PER_PENDING) {
        this.pending.delete(pid);
        this.errorHtml(res, 401, 'Too many attempts', 'Too many wrong attempts for this request. Start again from your app.');
        return;
      }
      this.showConsent(res, pid, p, cookie, 401, 'Wrong passphrase or access code.');
      return;
    }
    this.pending.delete(pid);
    const code = crypto.randomBytes(32).toString('base64url');
    this.codes.set(sha256hex(code), {
      clientId: p.clientId, redirectUri: p.redirectUri, challenge: p.challenge, resource: p.resource, scope: p.scope,
      sub, expires: Date.now() + CODE_TTL_MS, used: false,
    });
    if (!p.clientId.startsWith('https://')) {
      await this.store.mutate((d) => { const c = d.clients[p.clientId]; if (c) c.lastUsed = Date.now(); }).catch(() => {});
    }
    log.info('oauth authorization granted', { sub: sub === 'owner' ? 'owner' : 'guest' });
    this.redirectTo(res, p.redirectUri, { code, state: p.state }, 303);
  }

  /** Owner passphrase (scrypt, constant time) or a live invite code (SHA-256, constant time). Returns the subject. */
  private async checkSecret(input: string): Promise<string | null> {
    if (!input || input.length > 512) { await scrypt('x'.repeat(16), this.owner.salt); return null; }
    const h = await scrypt(input, this.owner.salt);
    const ownerOk = crypto.timingSafeEqual(h, this.owner.hash);
    if (ownerOk) return 'owner';
    if (!INVITE_RE.test(input)) return null;
    await this.store.refresh(true);
    const hash = sha256hex(input);
    const t = Date.now();
    let hit: string | null = null;
    for (const inv of this.store.invites()) {
      if (safeEqual(inv.hash, hash) && !inv.revoked && inv.expires > t && inv.uses < inv.maxUses) hit = inv.id;
    }
    if (!hit) return null;
    const id = hit;
    const ok = await this.store.mutate((d) => {
      const inv = d.invites[id];
      if (!inv || inv.revoked || inv.expires <= Date.now() || inv.uses >= inv.maxUses) return false;
      inv.uses++;
      return true;
    });
    return ok ? `guest:${id}` : null;
  }

  /* ---------------- token ---------------- */

  private tokenError(res: http.ServerResponse, status: number, error: string, description: string): void {
    sendJson(res, status, { error, error_description: description }, { 'Cache-Control': 'no-store', Pragma: 'no-cache' });
  }

  private async issue(sub: string, clientId: string, scope: string, resource: string, familyId?: string): Promise<{ access: string; refresh: string; family: string }> {
    if (this.access.size >= MAX_ACCESS) this.sweep();
    const access = crypto.randomBytes(32).toString('base64url');
    const refresh = crypto.randomBytes(32).toString('base64url');
    const rHash = sha256hex(refresh);
    const now = Date.now();
    const family = familyId ?? randomId(12);
    await this.store.mutate((d) => {
      const f = d.families[family];
      if (f) {
        f.prev.push(f.current);
        f.current = rHash;
        f.expires = now + REFRESH_TTL_MS;
      } else {
        const rec: FamilyRec = { id: family, sub, clientId, scope, resource, created: now, current: rHash, expires: now + REFRESH_TTL_MS, prev: [] };
        if (sub === 'owner') rec.tag = this.owner.tag;
        d.families[family] = rec;
      }
    });
    this.access.set(sha256hex(access), { sub, clientId, scope, resource, expires: now + ACCESS_TTL_S * 1000, family });
    return { access, refresh, family };
  }

  /** POST /oauth/token */
  async token(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    let f: Map<string, string>;
    try { f = await readForm(req, 8192); } catch (e) {
      if (e instanceof HttpError && e.status === 413) throw e;
      this.tokenError(res, 400, 'invalid_request', e instanceof Error ? e.message : 'bad request');
      return;
    }
    if (req.headers.authorization) { this.tokenError(res, 401, 'invalid_client', 'only public clients (no client authentication) are supported'); return; }
    const grant = f.get('grant_type');
    const clientId = f.get('client_id') ?? '';
    if (!clientId) { this.tokenError(res, 401, 'invalid_client', 'client_id is required'); return; }
    if (grant === 'authorization_code') return this.grantCode(res, f, clientId);
    if (grant === 'refresh_token') return this.grantRefresh(res, f, clientId);
    this.tokenError(res, 400, 'unsupported_grant_type', 'grant_type must be authorization_code or refresh_token');
  }

  private async grantCode(res: http.ServerResponse, f: Map<string, string>, clientId: string): Promise<void> {
    const code = f.get('code') ?? '';
    const verifier = f.get('code_verifier') ?? '';
    const redirectUri = f.get('redirect_uri') ?? '';
    if (!code || code.length > 200) { this.tokenError(res, 400, 'invalid_request', 'code is required'); return; }
    const key = sha256hex(code);
    const c = this.codes.get(key);
    if (!c) { this.tokenError(res, 400, 'invalid_grant', 'invalid authorization code'); return; }
    if (c.used) {
      /* replay: kill everything this code produced */
      log.warn('oauth: authorization code reuse detected; revoking its tokens');
      if (c.family) await this.revokeFamily(c.family);
      this.tokenError(res, 400, 'invalid_grant', 'authorization code was already used');
      return;
    }
    c.used = true; /* burned whatever happens next */
    if (c.expires < Date.now()) { this.tokenError(res, 400, 'invalid_grant', 'authorization code expired'); return; }
    if (c.clientId !== clientId) { this.tokenError(res, 400, 'invalid_grant', 'code was issued to another client'); return; }
    if (c.redirectUri !== redirectUri) { this.tokenError(res, 400, 'invalid_grant', 'redirect_uri does not match the authorization request'); return; }
    const resource = f.get('resource');
    if (resource !== undefined && !this.resourceOk(resource)) { this.tokenError(res, 400, 'invalid_target', 'unknown resource'); return; }
    if (!PKCE.test(verifier)) { this.tokenError(res, 400, 'invalid_grant', 'code_verifier is missing or malformed'); return; }
    const computed = Buffer.from(crypto.createHash('sha256').update(verifier).digest('base64url'));
    const expected = Buffer.from(c.challenge);
    if (computed.length !== expected.length || !crypto.timingSafeEqual(computed, expected)) {
      this.tokenError(res, 400, 'invalid_grant', 'PKCE verification failed');
      return;
    }
    await this.store.refresh(true);
    if (!this.subjectActive(c.sub)) { this.tokenError(res, 400, 'invalid_grant', 'access was revoked'); return; }
    const out = await this.issue(c.sub, c.clientId, c.scope, c.resource);
    c.family = out.family;
    sendJson(res, 200, {
      access_token: out.access, token_type: 'Bearer', expires_in: ACCESS_TTL_S, refresh_token: out.refresh, scope: c.scope,
    }, { 'Cache-Control': 'no-store', Pragma: 'no-cache' });
  }

  private async grantRefresh(res: http.ServerResponse, f: Map<string, string>, clientId: string): Promise<void> {
    const rt = f.get('refresh_token') ?? '';
    if (!rt || rt.length > 200) { this.tokenError(res, 400, 'invalid_request', 'refresh_token is required'); return; }
    await this.store.refresh(true);
    const hit = this.store.byRefreshHash(sha256hex(rt));
    const fam = hit ? this.store.family(hit.fam) : undefined;
    if (!hit || !fam) { this.tokenError(res, 400, 'invalid_grant', 'invalid refresh token'); return; }
    if (!hit.live) {
      log.warn('oauth: refresh token reuse detected; revoking the whole family');
      await this.revokeFamily(fam.id);
      this.tokenError(res, 400, 'invalid_grant', 'refresh token was already used');
      return;
    }
    // one rotation per family at a time: two concurrent uses of the same refresh token must not both succeed
    // (checked and set with no await in between, so it is atomic in this process)
    if (this.rotating.has(fam.id)) { this.tokenError(res, 400, 'invalid_grant', 'this refresh token is already being used'); return; }
    this.rotating.add(fam.id);
    try {
      if (fam.clientId !== clientId) { this.tokenError(res, 400, 'invalid_grant', 'refresh token was issued to another client'); return; }
      if (!this.familyActive(fam)) { await this.revokeFamily(fam.id); this.tokenError(res, 400, 'invalid_grant', 'refresh token expired or access was revoked'); return; }
      const resource = f.get('resource');
      if (resource !== undefined && !this.resourceOk(resource)) { this.tokenError(res, 400, 'invalid_target', 'unknown resource'); return; }
      const scopeReq = (f.get('scope') ?? '').trim();
      const granted = fam.scope.split(' ');
      const scope = scopeReq ? [...new Set(scopeReq.split(/ +/))] : granted;
      if (scope.some((s) => !granted.includes(s))) { this.tokenError(res, 400, 'invalid_scope', 'scope exceeds the original grant'); return; }
      /* the previous access tokens of this family stop working at rotation */
      this.dropAccess(fam.id);
      const out = await this.issue(fam.sub, fam.clientId, scope.join(' '), fam.resource, fam.id);
      sendJson(res, 200, {
        access_token: out.access, token_type: 'Bearer', expires_in: ACCESS_TTL_S, refresh_token: out.refresh, scope: scope.join(' '),
      }, { 'Cache-Control': 'no-store', Pragma: 'no-cache' });
    } finally { this.rotating.delete(fam.id); }
  }

  /** POST /oauth/revoke — RFC 7009: always 200 for a well-formed request, whether or not the token existed. */
  async revoke(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    let f: Map<string, string>;
    try { f = await readForm(req, 4096); } catch (e) {
      if (e instanceof HttpError && e.status === 413) throw e;
      this.tokenError(res, 400, 'invalid_request', e instanceof Error ? e.message : 'bad request');
      return;
    }
    const token = f.get('token') ?? '';
    const clientId = f.get('client_id') ?? '';
    if (!token) { this.tokenError(res, 400, 'invalid_request', 'token is required'); return; }
    if (token.length <= 200) {
      const h = sha256hex(token);
      const a = this.access.get(h);
      if (a && (!clientId || a.clientId === clientId)) this.access.delete(h);
      await this.store.refresh(true);
      const hit = this.store.byRefreshHash(h);
      const fam = hit ? this.store.family(hit.fam) : undefined;
      if (fam && hit?.live && (!clientId || fam.clientId === clientId)) await this.revokeFamily(fam.id);
    }
    noStore(res);
    res.statusCode = 200;
    res.setHeader('Content-Length', '0');
    res.end();
  }
}

