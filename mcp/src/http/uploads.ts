/* VFX SYNTECH MCP — getting big files in and out of a remote tool.
 *
 * claude.ai / ChatGPT cannot pass a 300 MB video to a remote tool, so:
 *   create_upload_link (tool)  → a one-time page  ${publicUrl}/upload/<id>#<token>, 15 min, bound to the caller.
 *     The token travels in the URL FRAGMENT: browsers never send fragments to a server, so the secret never lands in
 *     reverse-proxy access logs, server logs, browser history sync of the request line, or a Referer header. The
 *     page's own script reads it and sends it in the X-Upload-Token header with the raw file bytes.
 *   GET  /upload/<id>          the page (nonce CSP, no external resources)
 *   POST /upload/<id>          token required; streamed to an exclusive temp file, counted, cut at maxInputBytes (413),
 *                              sniffed from its bytes (non-media → deleted, 415); success → "upload:<id>"
 *   GET  /files/<id>/<exp>/<sig>/<name>   signed (HMAC-SHA256 over "<id>.<exp>"), expiring download of a render
 * The slot is consumed by the first SUCCESSFUL upload; a refused file (too big / not media) may be retried with
 * another file until the link expires (max 5 tries). One upload at a time per link.
 */
import fsp from 'node:fs/promises';
import type http from 'node:http';
import { constants as FS } from 'node:fs';
import * as z from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import type { Config } from '../config.js';
import { log, publicMessage } from '../log.js';
import { PathDenied } from '../security/paths.js';
import { errorPage, uploadPage } from './pages.js';
import { ID_RE, type RemoteMediaStore } from './remoteStore.js';
import { HttpError, UNSAFE_CHARS_G, discardBody, newNonce, noStore, randomId, safeEqual, sendHtml, sendJson, sha256hex } from './util.js';

export const UPLOAD_TTL_MS = 15 * 60_000;
const MAX_SLOTS_PER_OWNER = 20;
const MAX_SLOTS = 10_000;
const MAX_TRIES = 5;

interface Slot {
  owner: string;
  tokenHash: string;
  expires: number;
  purpose?: string;
  busy: boolean;
  tries: number;
  done: boolean;
}

export class UploadSlots {
  private slots = new Map<string, Slot>();
  private timer: NodeJS.Timeout;

  constructor() {
    this.timer = setInterval(() => this.sweep(), 60_000);
    this.timer.unref();
  }

  stop(): void { clearInterval(this.timer); }

  private sweep(): void {
    const t = Date.now();
    for (const [k, s] of this.slots) if ((s.expires < t || s.done) && !s.busy) this.slots.delete(k);
  }

  create(owner: string, purpose?: string): { id: string; token: string; expires: number } {
    this.sweep();
    const mine = [...this.slots.values()].filter((s) => s.owner === owner && !s.done).length;
    if (mine >= MAX_SLOTS_PER_OWNER) throw new Error(`you already have ${mine} open upload links; use one of them or wait until they expire (15 minutes)`);
    if (this.slots.size >= MAX_SLOTS) throw new Error('the server has too many open upload links right now; try again in a few minutes');
    const id = randomId(18);
    const token = randomId(32);
    const expires = Date.now() + UPLOAD_TTL_MS;
    this.slots.set(id, { owner, tokenHash: sha256hex(token), expires, purpose, busy: false, tries: 0, done: false });
    return { id, token, expires };
  }

  /** The live slot for a page view (no token needed to SEE the page; the page itself is harmless). */
  peek(id: string): Slot | undefined {
    const s = ID_RE.test(id) ? this.slots.get(id) : undefined;
    return s && !s.done && s.expires > Date.now() ? s : undefined;
  }

  /** Token check for an upload; returns the slot or why not. */
  claim(id: string, token: string | undefined): { slot?: Slot; status: number; error: string } {
    const s = this.peek(id);
    if (!s) return { status: 404, error: 'This upload link expired or was already used. Ask your assistant for a new one.' };
    if (!token || token.length > 100 || !safeEqual(sha256hex(token), s.tokenHash)) return { status: 403, error: 'This upload link is not valid.' };
    if (s.busy) return { status: 409, error: 'An upload is already running on this link.' };
    if (s.tries >= MAX_TRIES) return { status: 429, error: 'Too many attempts on this link. Ask your assistant for a new one.' };
    return { slot: s, status: 200, error: '' };
  }
}

/** The create_upload_link tool (registered through AppDeps.extraTools). */
export function makeUploadTool(cfg: Config, slots: UploadSlots, store: RemoteMediaStore): (server: McpServer, owner: string) => void {
  return (server, owner) => {
    server.registerTool('create_upload_link', {
      title: 'Create a file upload link',
      description: 'Creates a private, one-time web page where the user uploads ONE image, video or audio file from their device (for footage too big to attach in chat). ' +
        'Give the user the link, ask them to open it and pick the file, and wait until they confirm. The file then becomes the input ref "upload:<id>" (returned here) for the render tools. ' +
        `The link works once and expires in 15 minutes; uploads are kept 24 hours; max ${Math.round(cfg.limits.maxInputBytes / 1048576)} MB.`,
      inputSchema: z.object({
        purpose: z.string().max(100).optional().describe('short note shown on the upload page, e.g. "the music video clip"'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    }, async ({ purpose }: { purpose?: string }) => {
      try {
        const usage = await store.uploadUsage(owner);
        const q = store.quota();
        if (usage.count >= q.count) throw new Error(`you have ${usage.count} uploads stored (limit ${q.count}); they are deleted 24 hours after upload`);
        const clean = purpose?.replace(UNSAFE_CHARS_G, ' ').trim().slice(0, 100) || undefined;
        const { id, token, expires } = slots.create(owner, clean);
        const url = `${cfg.http.publicUrl}/upload/${id}#${token}`;
        const ref = `upload:${id}`;
        const expiresAt = new Date(expires).toISOString();
        const textOut = `Upload link (one use, expires in 15 minutes): ${url}\n\nAsk the user to open it, pick the file and wait for "Done". Then use input "${ref}" with the render tools.`;
        return {
          content: [{ type: 'text' as const, text: textOut }],
          structuredContent: { url, ref, expiresAt },
        };
      } catch (e) {
        return { isError: true, content: [{ type: 'text' as const, text: publicMessage(e) }] };
      }
    });
  };
}

/* ---------------- routes ---------------- */

/** per owner: uploads still streaming and their bytes so far (counted against the quota until committed) */
/** bytes received so far by ALL uploads still streaming (they are also on disk, in .part files) */
let globalInflightBytes = 0;
const inFlight = new Map<string, { count: number; bytes: number }>();

function htmlError(res: http.ServerResponse, status: number, title: string, msg: string): void {
  const nonce = newNonce();
  sendHtml(res, status, errorPage(nonce, title, msg), nonce);
}

export function uploadGet(res: http.ServerResponse, id: string, slots: UploadSlots, cfg: Config): void {
  const s = slots.peek(id);
  if (!s) { htmlError(res, 404, 'Link expired', 'This upload link expired or was already used. Ask your assistant for a new one.'); return; }
  const nonce = newNonce();
  sendHtml(res, 200, uploadPage(nonce, s.purpose, Math.round(cfg.limits.maxInputBytes / 1048576)), nonce, { connectSelf: true });
}

export async function uploadPost(req: http.IncomingMessage, res: http.ServerResponse, id: string, slots: UploadSlots, store: RemoteMediaStore, cfg: Config): Promise<void> {
  noStore(res);
  const origin = req.headers.origin;
  if (origin && origin !== new URL(cfg.http.publicUrl).origin) { discardBody(req); sendJson(res, 403, { error: 'cross-site upload refused' }); return; }
  const tokenHdr = req.headers['x-upload-token'];
  const c = slots.claim(id, typeof tokenHdr === 'string' ? tokenHdr : undefined);
  if (!c.slot) { discardBody(req); sendJson(res, c.status, { error: c.error }, { Connection: 'close' }); return; }
  const slot = c.slot;
  const max = cfg.limits.maxInputBytes;
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > max) {
    slot.tries++;
    sendJson(res, 413, { error: `The file is larger than the limit (${Math.round(max / 1048576)} MB).` }, { Connection: 'close' });
    res.once('finish', () => req.destroy());
    return;
  }
  const usage = await store.uploadUsage(slot.owner);
  const q = store.quota();
  const live = inFlight.get(slot.owner) ?? { count: 0, bytes: 0 };
  if (usage.count + live.count >= q.count || usage.bytes + live.bytes + (Number.isFinite(declared) ? declared : 0) > q.bytes) {
    discardBody(req);
    sendJson(res, 507, { error: 'Your upload storage is full. Uploads are deleted 24 hours after upload.' }, { Connection: 'close' });
    return;
  }
  const diskBase = await store.diskUsed();
  if (diskBase + globalInflightBytes + (Number.isFinite(declared) ? declared : 0) > store.maxDiskBytes) {
    discardBody(req);
    sendJson(res, 507, { error: 'The server storage is full. Try again later.' }, { Connection: 'close' });
    return;
  }
  slot.busy = true;
  slot.tries++;
  let part: string | null = null;
  // bytes still streaming count against the quota too: parallel uploads cannot each pass the check above and overfill it
  live.count++;
  inFlight.set(slot.owner, live);
  let mine = 0;
  try {
    part = await store.reserveUpload(slot.owner, id);
    const fh = await fsp.open(part, FS.O_WRONLY | (FS.O_NOFOLLOW ?? 0));
    let bytes = 0;
    try {
      for await (const chunk of req as AsyncIterable<Buffer>) {
        bytes += chunk.length;
        mine += chunk.length;
        live.bytes += chunk.length;
        globalInflightBytes += chunk.length;
        if (diskBase + globalInflightBytes > store.maxDiskBytes) throw new HttpError(507, 'The server storage is full. Try again later.');
        if (bytes > max || usage.bytes + live.bytes > q.bytes) throw new HttpError(413, `The file is larger than the limit (${Math.round(max / 1048576)} MB).`);
        await fh.write(chunk);
      }
      if (!req.complete) throw new HttpError(400, 'upload interrupted');
    } finally { await fh.close(); }
    const rawName = typeof req.headers['x-file-name'] === 'string' ? safeDecode(req.headers['x-file-name']) : undefined;
    /* parallel uploads each passed the start check on a stale snapshot: re-read the real usage before keeping this one */
    if (await store.diskUsed() > store.maxDiskBytes) throw new HttpError(507, 'The server storage is full. Try again later.');
    const out = await store.commitUpload(slot.owner, id, part, bytes, rawName);
    part = null;
    slot.done = true;
    log.info('upload stored', { kind: out.kind, bytes: out.bytes });
    sendJson(res, 200, out);
  } catch (e) {
    if (part) await fsp.rm(part, { force: true }).catch(() => {});
    if (e instanceof HttpError) {
      sendJson(res, e.status, { error: e.message }, { Connection: 'close' });
      if (e.status === 413) res.once('finish', () => req.destroy());
    } else if (e instanceof PathDenied) {
      sendJson(res, 415, { error: 'This is not a supported image, video or audio file (checked from its content).' });
    } else {
      log.warn('upload failed', { err: publicMessage(e) });
      sendJson(res, 500, { error: 'upload failed' }, { Connection: 'close' });
    }
  } finally {
    slot.busy = false;
    live.count--;
    live.bytes -= mine;
    globalInflightBytes -= mine;
    if (live.count <= 0) inFlight.delete(slot.owner);
  }
}

function safeDecode(s: string): string | undefined {
  try { return decodeURIComponent(s).slice(0, 400); } catch { return undefined; }
}

export async function fileGet(req: http.IncomingMessage, res: http.ServerResponse, id: string, exp: string, sig: string, store: RemoteMediaStore): Promise<void> {
  noStore(res);
  const v = await store.verifyDownload(id, exp, sig);
  if (v.status !== 200) { sendJson(res, v.status, { error: v.status === 403 ? 'invalid or expired link' : 'not found' }); return; }
  let fh: fsp.FileHandle;
  try { fh = await fsp.open(v.file, FS.O_RDONLY | (FS.O_NOFOLLOW ?? 0)); } catch { sendJson(res, 404, { error: 'not found' }); return; }
  try {
    const st = await fh.stat();
    if (!st.isFile()) { sendJson(res, 404, { error: 'not found' }); await fh.close(); return; }
    const ascii = v.meta.name.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120) || 'render';
    res.statusCode = 200;
    res.setHeader('Content-Type', v.meta.mime);
    res.setHeader('Content-Length', String(st.size));
    res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(v.meta.name)}`);
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    if (req.method === 'HEAD') { res.end(); await fh.close(); return; }
    const stream = fh.createReadStream({ autoClose: false });
    await new Promise<void>((resolve) => {
      stream.on('error', () => { res.destroy(); resolve(); });
      res.on('close', () => { stream.destroy(); resolve(); });
      stream.pipe(res);
    });
  } finally {
    await fh.close().catch(() => {});
  }
}
