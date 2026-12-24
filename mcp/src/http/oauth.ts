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
 *
 * Refresh tokens: r1.<session>.<random>.<signature>. A token is good only if its hash is the session's current one; the
 * signature tells, without any list of old tokens, that one which is NOT current was really issued here — somebody holds a
 * copy, so the session is closed. The one before the current is accepted for a minute and gets the same answer again.
 * A code has `maxUses` sessions open at the same time; one more closes the one that has not been renewed for longest.
 */
import crypto from 'node:crypto';
import type http from 'node:http';
import { OAuthError, OAuthErrorCode, type AuthInfo, type OAuthTokenVerifier } from '@modelcontextprotocol/server';
import type { Config } from '../config.js';
import { log } from '../log.js';
import { ClientError, type CimdResolver, redirectAllowed, validateClientMetadata } from './clients.js';
import { consentPage, errorPage } from './pages.js';
import { FailureGate } from './ratelimit.js';
import type { FamilyRec, InviteRec, OAuthStore } from './store.js';
import { HttpError, hmac, newNonce, noStore, randomId, readBody, readForm, safeEqual, sendHtml, sendJson, sha256hex, uniqueParams } from './util.js';

export const SCOPE = 'vfx:render';
/** offline_access is accepted for clients that need it to use refresh tokens (they are issued anyway); every grant still carries vfx:render */
export const SCOPES = [SCOPE, 'offline_access'];
export const ACCESS_TTL_S = 3600;
export const REFRESH_TTL_MS = 30 * 86_400_000;
/** how long the refresh token just replaced still gets the answer its first use got */
export const REFRESH_GRACE_MS = 60_000;
const REFRESH_RE = /^r1\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})$/;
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
  if (INVITE_RE.test(pass)) throw new Error('VFX_SYNTECH_OWNER_PASSPHRASE looks like a customer access code (syni_…): choose another one');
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

/** the answer to a renewal; kept (in memory only) for REFRESH_GRACE_MS in case the app did not receive it */
interface Renewal { from: string; until: number; access: string; accessExpires: number; refresh: string; scope: string }

/** what a sign-in form's secret turned out to be: a subject, or a right code that is no longer valid */
interface SignIn { sub?: string; ended?: string }

export interface ResolvedClient { clientId: string; name: string; redirectUris: string[]; verified: boolean }

export class AuthServer {
  readonly issuer: string;
  readonly resource: string;
  readonly resourceMetadataUrl: string;
  private pending = new Map<string, Pending>();
  private codes = new Map<string, CodeRec>();
  private access = new Map<string, AccessRec>();
  /** session → the renewal under way (the next one waits for it) */
  private renewing = new Map<string, Promise<unknown>>();
  /** session → its last renewal */
  private renewed = new Map<string, Renewal>();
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
    for (const [k, r] of this.renewed) if (r.until < t) this.renewed.delete(k);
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
    this.renewed.delete(family);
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
    if (!c) throw new ClientError('invalid_client', 'This app is not registered here (any more). In your AI app, remove the VFX SYNTECH connector and add it again.');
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
    if (!await this.store.addClient({ client_id, client_name: meta.client_name, redirect_uris: meta.redirect_uris, created: now, lastUsed: now })) {
      log.warn('oauth: no room for another app (every one known here is in use)');
      sendJson(res, 503, { error: 'temporarily_unavailable', error_description: 'no more apps can register right now; try again later' }, { 'Retry-After': '3600' });
      return;
    }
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
    if (!redirectAllowed(redirectUri, client.redirectUris)) {
      this.errorHtml(res, 400, 'Invalid redirect', 'The redirect_uri does not match one registered by this application.');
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
    const verdict = this.gate.check(ip, true); /* what is typed is not known yet: only this address's own failures */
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
    const typed = f.get('secret') ?? '';
    const isCode = INVITE_RE.test(typed.trim()); /* looks like an access code: no passphrase guess (see FailureGate) */
    const secretIn = isCode ? typed.trim() : typed; /* a code copied from an e-mail brings a blank or a line end with it */
    /* one verification in flight per IP and per pending request, two passphrases (scrypt) in the whole process: a parallel
       burst cannot test many guesses before the counters notice, nor starve the thread pool */
    const busy = (retry: string, text: string) => {
      res.setHeader('Retry-After', retry);
      this.errorHtml(res, 429, 'Too many attempts', text);
    };
    const again = this.gate.check(ip, isCode);
    if (!again.ok) { busy(String(again.retryAfter), 'Too many failed attempts. Try again later.'); return; }
    if (this.inflightIp.has(ip) || this.inflightPid.has(pid)) {
      this.gate.fail(ip, isCode); /* parallel guessing counts as failed attempts */
      busy('2', 'Another sign-in attempt is still being checked. Wait a moment and try once.');
      return;
    }
    if (!isCode && this.inflightAll >= MAX_CONCURRENT_VERIFY) { busy('2', 'The server is busy checking other sign-ins. Retry in a moment.'); return; }
    /* the attempt is counted BEFORE it is evaluated and taken back only on success */
    this.gate.fail(ip, isCode);
    p.attempts++;
    this.inflightIp.add(ip); this.inflightPid.add(pid);
    if (!isCode) this.inflightAll++;
    let who: SignIn;
    try { who = isCode ? await this.checkCode(secretIn) : await this.checkPassphrase(secretIn); } finally {
      this.inflightIp.delete(ip); this.inflightPid.delete(pid);
      if (!isCode) this.inflightAll--;
    }
    const { sub, ended } = who;
    if (sub || ended) this.gate.unfail(ip, isCode); /* the right secret: not a guess, even when it is no longer valid */
    if (sub) p.attempts--;
    if (sub === 'owner') this.gate.success(ip); /* a customer's sign-in does not wipe wrong passphrases typed from here */
    if (!sub) {
      if (!ended) log.warn('oauth consent: wrong passphrase or invite', { ip, attempts: p.attempts });
      if (p.attempts >= MAX_ATTEMPTS_PER_PENDING) {
        this.pending.delete(pid);
        this.errorHtml(res, 401, 'Too many attempts', 'Too many wrong attempts for this request. Start again from your app.');
        return;
      }
      this.showConsent(res, pid, p, cookie, 401, ended ?? 'Wrong passphrase or access code.');
      return;
    }
    this.pending.delete(pid);
    const code = crypto.randomBytes(32).toString('base64url');
    this.codes.set(sha256hex(code), {
      clientId: p.clientId, redirectUri: p.redirectUri, challenge: p.challenge, resource: p.resource, scope: p.scope,
      sub, expires: Date.now() + CODE_TTL_MS, used: false,
    });
    if (!p.clientId.startsWith('https://')) {
      await this.store.mutate((d) => { const c = d.clients[p.clientId]; if (c) { c.lastUsed = Date.now(); c.signedIn = true; } }).catch(() => {});
    }
    log.info('oauth authorization granted', { sub: sub === 'owner' ? 'owner' : 'guest' });
    this.redirectTo(res, p.redirectUri, { code, state: p.state }, 303);
  }

  /** The owner's passphrase (scrypt, constant time). */
  private async checkPassphrase(input: string): Promise<SignIn> {
    const readable = input.length > 0 && input.length <= 512;
    const h = await scrypt(readable ? input : 'x'.repeat(16), this.owner.salt);
    return crypto.timingSafeEqual(h, this.owner.hash) && readable ? { sub: 'owner' } : {};
  }

  /** A personal access code (random: its SHA-256 is enough). Whoever types the right one is told when it is over. */
  private async checkCode(input: string): Promise<SignIn> {
    await this.store.refresh(true);
    const hash = sha256hex(input);
    let hit: InviteRec | undefined;
    for (const inv of this.store.invites()) if (safeEqual(inv.hash, hash)) hit = inv;
    if (!hit) return {};
    if (hit.revoked) return { ended: 'This access code was switched off. Ask the person who gave it to you for a new one.' };
    if (hit.expires <= Date.now()) return { ended: `This access code expired on ${new Date(hit.expires).toISOString().slice(0, 10)}. Ask the person who gave it to you for a new one.` };
    return { sub: `guest:${hit.id}` };
  }

  /* ---------------- token ---------------- */

  private tokenError(res: http.ServerResponse, status: number, error: string, description: string): void {
    sendJson(res, status, { error, error_description: description }, { 'Cache-Control': 'no-store', Pragma: 'no-cache' });
  }

  private newRefresh(session: string): string {
    const random = crypto.randomBytes(32).toString('base64url');
    return `r1.${session}.${random}.${hmac(this.secret, `refresh\0${session}\0${random}`)}`;
  }

  /** The session named in a refresh token that this server really signed. */
  private signedSession(token: string): string | undefined {
    const m = REFRESH_RE.exec(token);
    return m && safeEqual(m[3]!, hmac(this.secret, `refresh\0${m[1]}\0${m[2]}`)) ? m[1] : undefined;
  }

  private newAccess(f: { id: string; sub: string; clientId: string; resource: string }, scope: string): { access: string; expires: number } {
    if (this.access.size >= MAX_ACCESS) this.sweep();
    const access = crypto.randomBytes(32).toString('base64url'), expires = Date.now() + ACCESS_TTL_S * 1000;
    this.access.set(sha256hex(access), { sub: f.sub, clientId: f.clientId, scope, resource: f.resource, expires, family: f.id });
    return { access, expires };
  }

  private sendTokens(res: http.ServerResponse, r: { access: string; accessExpires: number; refresh: string; scope: string }): void {
    sendJson(res, 200, {
      access_token: r.access, token_type: 'Bearer', expires_in: Math.max(1, Math.round((r.accessExpires - Date.now()) / 1000)), refresh_token: r.refresh, scope: r.scope,
    }, { 'Cache-Control': 'no-store', Pragma: 'no-cache' });
  }

  /** Opens a session for a sign-in that was just completed; null when the access code ended in the meantime. */
  private async openSession(c: CodeRec): Promise<{ id: string; refresh: string } | null> {
    const id = randomId(12), refresh = this.newRefresh(id), now = Date.now();
    const closed = await this.store.mutate((d) => {
      const out: string[] = [];
      const code = /^guest:(.+)$/.exec(c.sub)?.[1];
      if (code !== undefined) {
        const inv = Object.prototype.hasOwnProperty.call(d.invites, code) ? d.invites[code] : undefined;
        if (!inv || inv.revoked || inv.expires <= now) return null;
        inv.uses++;
        const open = Object.values(d.families).filter((f) => f.sub === c.sub && f.expires > now).sort((a, b) => a.expires - b.expires);
        for (const f of open.slice(0, Math.max(0, open.length - inv.maxUses + 1))) { delete d.families[f.id]; out.push(f.id); }
      }
      d.families[id] = {
        id, sub: c.sub, clientId: c.clientId, scope: c.scope, resource: c.resource, created: now, current: sha256hex(refresh), expires: now + REFRESH_TTL_MS, prev: [],
        ...(c.sub === 'owner' ? { tag: this.owner.tag } : {}),
      };
      return out;
    });
    if (!closed) return null;
    for (const f of closed) this.dropAccess(f);
    if (closed.length) log.info('oauth: the longest unused session of an access code was closed for a new one', { closed: closed.length });
    return { id, refresh };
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
    const s = await this.openSession(c);
    if (!s) { this.tokenError(res, 400, 'invalid_grant', 'access was revoked'); return; }
    c.family = s.id;
    const { access, expires } = this.newAccess({ ...c, id: s.id }, c.scope);
    this.sendTokens(res, { access, accessExpires: expires, refresh: s.refresh, scope: c.scope });
  }

  private async grantRefresh(res: http.ServerResponse, f: Map<string, string>, clientId: string): Promise<void> {
    const rt = f.get('refresh_token') ?? '';
    if (!rt || rt.length > 200) { this.tokenError(res, 400, 'invalid_request', 'refresh_token is required'); return; }
    await this.store.refresh(true);
    const hash = sha256hex(rt), signed = this.signedSession(rt);
    const id = signed ?? this.store.sessionByHash(hash);
    if (!id) { this.tokenError(res, 400, 'invalid_grant', 'invalid refresh token'); return; }
    /* the renewals of one session go one after the other: the second use of the same token finds the first one's answer */
    const before = this.renewing.get(id) ?? Promise.resolve();
    const mine = before.then(() => this.renew(res, f, clientId, id, hash, signed !== undefined));
    const settled = mine.catch(() => {});
    this.renewing.set(id, settled);
    try { await mine; } finally { if (this.renewing.get(id) === settled) this.renewing.delete(id); }
  }

  private async renew(res: http.ServerResponse, f: Map<string, string>, clientId: string, id: string, hash: string, signed: boolean): Promise<void> {
    const no = (error: string, why: string) => this.tokenError(res, 400, error, why);
    const fam = this.store.family(id), now = Date.now();
    if (!fam) return no('invalid_grant', 'invalid refresh token');
    const justReplaced = fam.last?.hash === hash && now - fam.last.at <= REFRESH_GRACE_MS;
    if (fam.current !== hash && !justReplaced) {
      log.warn('oauth: refresh token reuse detected; revoking the whole family');
      await this.revokeFamily(id);
      return no('invalid_grant', 'refresh token was already used');
    }
    if (fam.clientId !== clientId) return no('invalid_grant', 'refresh token was issued to another client');
    if (!this.familyActive(fam)) { await this.revokeFamily(id); return no('invalid_grant', 'refresh token expired or access was revoked'); }
    const resource = f.get('resource');
    if (resource !== undefined && !this.resourceOk(resource)) return no('invalid_target', 'unknown resource');
    const scopeReq = (f.get('scope') ?? '').trim();
    const granted = fam.scope.split(' ');
    const asked = scopeReq ? [...new Set(scopeReq.split(/ +/))] : granted;
    if (asked.some((s) => !granted.includes(s))) return no('invalid_scope', 'scope exceeds the original grant');
    if (justReplaced) {
      const r = this.renewed.get(id);
      /* not known after a restart of the server: refused, but this is no theft and the session stays */
      if (!r || r.from !== hash || r.until < now) return no('invalid_grant', 'refresh token was just replaced');
      return this.sendTokens(res, r);
    }
    const refresh = this.newRefresh(id), scope = asked.join(' ');
    const ok = await this.store.mutate((d) => {
      const s = d.families[id];
      if (!s || s.current !== hash) return false; /* closed (or replaced) since it was read: it must not come back */
      if (!signed) s.prev.push(hash);
      s.last = { hash, at: now };
      s.current = sha256hex(refresh);
      s.expires = now + REFRESH_TTL_MS;
      return true;
    });
    if (!ok) return no('invalid_grant', 'this session was closed');
    this.dropAccess(id); /* the access tokens before this renewal stop working */
    const { access, expires } = this.newAccess(fam, scope);
    const r: Renewal = { from: hash, until: now + REFRESH_GRACE_MS, access, accessExpires: expires, refresh, scope };
    this.renewed.set(id, r);
    this.sendTokens(res, r);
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
      const id = this.signedSession(token) ?? this.store.sessionByHash(h);
      const fam = id ? this.store.family(id) : undefined;
      if (fam && (!clientId || fam.clientId === clientId)) await this.revokeFamily(fam.id);
    }
    noStore(res);
    res.statusCode = 200;
    res.setHeader('Content-Length', '0');
    res.end();
  }
}

