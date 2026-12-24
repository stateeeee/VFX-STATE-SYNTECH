import express, { type NextFunction, type Request, type Response } from "express";
import { createHash, timingSafeEqual } from "crypto";
import http from "http";
import path from "path";
import os from "os";
import fs from "fs";
import net from "net";
import dotenv from "dotenv";

/* .env.local first (the operator's own, git-ignored), then .env. The first
   file to define a variable wins; neither is required. */
dotenv.config({ path: [".env.local", ".env"], quiet: true });

/* GEMINI — seven endpoints under /api/gemini, all speaking the wire format of
   src/ai/contract.ts:

     GET  /status        is there a server key, which default model  (no key needed)
     GET  /models        the models Google lists for this key        → ModelsResponse
     POST /key           validate the pasted key (one models.get)    → KeyResponse
     POST /upload        a whole source video → Gemini Files API     → UploadResponse
     POST /art-director  watch the source, propose effect chains     → ArtDirectorResult
     POST /agent         set the Lab chain's effect controls        → AgentResult
     POST /optimizer     judge the Lab's OUTPUT, propose fixes       → OptimizerResult

   Every failure is an AiErrorResponse {error, message} with a 4xx/5xx status.
   Only Host names that cannot be rebound by a web page (localhost, an IP
   literal, a *.local mDNS name) or that ALLOWED_HOSTS lists reach /api — see
   hostAllowed — and only from the app's own pages (isOwnOrigin). The server's
   own GEMINI_API_KEY is used only by a browser on this machine, opened at
   localhost and not relayed by a proxy or a tunnel (ai-provider.ts resolveKey).
   There are no offline answers any more: without a key the panel simply stays
   locked, and nothing that is not AI ever needs one. The prompts, schemas and
   validators live in ai-roles.ts; the Gemini client, key handling and error
   classification in ai-provider.ts. */
import {
  checkKey,
  classifyError,
  failure,
  generateJson,
  geminiModel,
  GeminiFailure,
  hostnameOf,
  lendsKey,
  listModels,
  looseRetryReason,
  reportFailure,
  resolveEffort,
  resolveKey,
  resolveModel,
  serverKeyAvailable,
  uploadAndWait,
  type AiFailure,
} from "./ai-provider";
import { agentJob, artDirectorJob, optimizerJob, type RoleJob } from "./ai-roles";
import { GEMINI_KEY_HEADER, type EffortT, type KeyResponse, type RunMeta, type StatusResponse, type UploadResponse } from "./src/ai/contract";

const app = express();
app.disable("x-powered-by");

/* ── every answer ─────────────────────────────────────────────── */

/* What the browser lets our pages use. The effects run in iframes of this same
   origin, so "self" covers them; what the app never uses is off. */
const PERMISSIONS = [
  ...["camera", "microphone", "display-capture", "fullscreen", "autoplay"].map((f) => `${f}=(self)`),
  ...["geolocation", "usb", "serial", "hid", "midi", "payment", "accelerometer", "gyroscope", "magnetometer",
    "xr-spatial-tracking", "idle-detection", "local-fonts", "window-management", "publickey-credentials-get"].map((f) => `${f}=()`),
].join(", ");

/* The built app loads from this server and sends to this server, never to
   another host. Inline scripts must stay: every effect is a one-file page with
   its code and its buttons' handlers inside. 'wasm-unsafe-eval' compiles the
   vendored MediaPipe and H.264 modules; nothing needs 'unsafe-eval'. */
const BUILT_PAGE_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob: mediastream:",
  "font-src 'self' data:",
  "connect-src 'self' data: blob:",
  "frame-src 'self' blob:",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

/* Set once by startServer. In development Vite's page needs more than the
   policy above, so there it only says who may frame the app. */
let pagePolicy = "frame-ancestors 'self'";
let appToken: Buffer | null = null;

app.use((_req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "SAMEORIGIN",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": PERMISSIONS,
    "Content-Security-Policy": pagePolicy,
  });
  next();
});

/* The desktop shell makes up a token at every launch and adds it to each
   request of its own window. Any other program or browser on that computer
   gets an empty 403, whatever it asks for. Hashing both sides makes them the
   same length, so the comparison takes the same time for every guess. */
const APP_HEADER = "x-syntech-app";
const digest = (text: string) => createHash("sha256").update(text).digest();

app.use((req, res, next) => {
  if (!appToken || timingSafeEqual(digest(req.get(APP_HEADER) ?? ""), appToken)) return next();
  res.status(403).end();
});

/* PORT from the environment (default 3000), so a second server — a test run,
   a parallel session — can live next to the operator's own. */
const PORT = (() => {
  const n = Number(process.env.PORT);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : 3000;
})();

const NO_KEY_MESSAGE = "No Gemini key: paste one in the Gemini panel (free at https://aistudio.google.com/apikey).";

function sendFailure(res: Response, f: AiFailure) {
  if (res.headersSent) return;
  if (f.status === 408) res.set("Connection", "close"); // the rest of the request is not waited for
  res.status(f.status).json({ error: f.kind, message: f.message });
}

/* DNS-rebinding guard. A web page on some evil.example can re-point its own
   name at 127.0.0.1 and then call this API "same-origin" — but its requests
   still carry Host: evil.example. /api is mounted before Vite (and in a
   production build nothing else checks the Host at all), so it gets its own
   check. Allowed:
     - localhost and *.localhost (browsers resolve them to this machine);
     - any IP literal (a rebinding attack needs a DNS name; the operator on a
       phone or another laptop can type an IP);
     - *.local — the Mac's own Bonjour/mDNS name (studio-mac.local from the
       iPad). Those names are answered on the LAN only, never by a DNS server
       a web page on the internet controls;
     - whatever ALLOWED_HOSTS lists (comma-separated, .env.local): exact names,
       or ".example.com" / "*.example.com" for a domain and all its
       subdomains — Vite's own allowedHosts rule. ALLOWED_HOSTS="*" turns the
       check off (a deploy behind a proxy that checks the Host itself).
       Letting a name in never lends it the server's key: a request through a
       proxy or tunnel must paste its own (ai-provider.ts serverKeyFor).
   The same rule is handed to Vite's dev host check below, so in dev the page
   and its API open on the same names. Runs before the body parser, so a
   refused request is never read. */
interface HostRule { any: boolean; names: string[] }

function readHostRule(raw = process.env.ALLOWED_HOSTS || ""): HostRule {
  const names: string[] = [];
  for (const part of raw.split(",")) {
    const entry = part.trim().toLowerCase()
      .replace(/^[a-z][a-z0-9+.-]*:\/\//, "") // a pasted URL: keep only its host
      .replace(/\/.*$/, "");
    if (!entry) continue;
    if (entry === "*") return { any: true, names: [] };
    const wildcard = entry.startsWith("*.") || entry.startsWith(".");
    const name = hostnameOf(entry.replace(/^\*?\./, ""));
    if (name) names.push(wildcard ? `.${name}` : name);
  }
  return { any: false, names: [...new Set(names)] };
}

const HOST_RULE = readHostRule();

/** ALLOWED_HOSTS lists this name. */
const isListed = (name: string | null): boolean =>
  !!name && HOST_RULE.names.some((n) => (n.startsWith(".") ? name === n.slice(1) || name.endsWith(n) : name === n));

function hostAllowed(hostHeader: string | undefined): boolean {
  if (HOST_RULE.any) return true;
  const name = hostnameOf(hostHeader);
  if (!name) return false;
  if (net.isIP(name) !== 0) return true;
  return name === "localhost" || name.endsWith(".localhost") || name.endsWith(".local") || isListed(name);
}

/** One log line per refusal (up to 20 different ones), so the operator who
 *  opened the app under a new name sees in the terminal what to add. */
const refusals = new Set<string>();
function warnOnce(line: string) {
  if (refusals.size >= 20 || refusals.has(line)) return;
  refusals.add(line);
  console.warn(line);
}
const showName = (name: string | null) => (name ?? "").replace(/[^a-z0-9.:_-]/g, "").slice(0, 100);

app.use("/api", (req, res, next) => {
  if (hostAllowed(req.headers.host)) return next();
  const shown = showName(hostnameOf(req.headers.host));
  if (shown) warnOnce(`[host] refused /api on "${shown}" — to allow that name, add it to ALLOWED_HOSTS in .env.local and restart.`);
  res.set("Connection", "close");
  const message = shown
    ? `This server's API does not answer on "${shown}" — only on localhost, an IP address or a .local name. To use this name, add ${shown} to ALLOWED_HOSTS (in .env.local or the server's environment) and restart the server; or open the app by IP address, or at http://localhost:${PORT} on the server's own machine.`
    : `This server's API needs a Host name: open the app by IP address, or at http://localhost:${PORT} on the server's own machine.`;
  sendFailure(res, { ...failure("bad_request", message), status: 403 });
});

/* Cross-site guard. A page of another site can make this browser send a
   request here: it never reads the answer, but the request could still spend
   the server's own key. The browser itself says where a request comes from, in
   two headers no page can write: Sec-Fetch-Site (absent on plain http from
   another device) and Origin. */

const FORM_TYPE = /^(text\/plain|multipart\/form-data|application\/x-www-form-urlencoded)\s*(;|$)/i;

/** The page that sent the request is served by the address it was sent to. */
function isOwnOrigin(origin: string, req: Request): boolean {
  const sameOrigin = req.headers["sec-fetch-site"] === "same-origin";
  /* Blanked: our Referrer-Policy makes some browsers do it, but a foreign page
     can too. That page may send only what a plain form could: before our key
     header or any other type of body its browser asks this server for leave, and
     never gets it. */
  if (origin === "null") {
    const type = req.get("content-type")?.trim();
    return sameOrigin || req.get(GEMINI_KEY_HEADER) !== undefined || (!!type && !FORM_TYPE.test(type));
  }
  if (!URL.canParse(origin)) return false;
  const page = new URL(origin).host;
  if (page === req.headers.host?.toLowerCase().replace(/:(80|443)$/, "")) return true;
  /* A proxy may put its own name in Host: then the page's name must be one the
     operator listed (under "*", one the browser vouches for). */
  return HOST_RULE.any ? sameOrigin : isListed(hostnameOf(page));
}

app.use("/api", (req, res, next) => {
  const site = req.headers["sec-fetch-site"];
  const origin = req.headers.origin;
  if ((site === undefined || site === "same-origin" || site === "none") && (origin === undefined || isOwnOrigin(origin, req))) return next();
  const shown = origin && URL.canParse(origin) ? showName(hostnameOf(new URL(origin).host)) : "";
  warnOnce(`[host] refused /api to a page of ${shown ? `"${shown}"` : "another site"} — it only answers the app's own pages.`);
  res.set("Connection", "close");
  sendFailure(res, {
    ...failure("bad_request", `This server's API only answers the app's own pages.${shown ? ` If you open the app as "${shown}", add ${shown} to ALLOWED_HOSTS (in .env.local or the server's environment) and restart the server.` : ""}`),
    status: 403,
  });
});

/* ── status + key ─────────────────────────────────────────────── */

/* serverKey is true only for a client that may USE it (this machine): a LAN
   client is told to paste its own key. */
app.get("/api/gemini/status", (req, res) => {
  const body: StatusResponse = { serverKey: serverKeyAvailable(req), model: geminiModel() };
  res.json(body);
});

/* Answers 200 with a KeyResponse either way: "this key does not work" is the
   successful outcome of a validation, not a server failure. */
app.post("/api/gemini/key", async (req, res) => {
  const fromHeader = !!req.get(GEMINI_KEY_HEADER)?.trim();
  const apiKey = resolveKey(req);
  let body: KeyResponse;
  let model = geminiModel();
  if (!apiKey) {
    body = { active: false, error: "no_key", message: NO_KEY_MESSAGE };
  } else {
    try {
      model = resolveModel(req);
      await checkKey(apiKey, model);
      body = { active: true, model, source: fromHeader ? "browser" : "server" };
    } catch (err) {
      const f = reportFailure(err, { model, effort: "default" });
      body = { active: false, error: f.kind, message: f.message };
    }
  }
  res.json(body);
});

/* The models Google lists for this key, filtered to the usable Gemini text
   models (ai-provider.ts listModels). New releases appear with no code change. */
app.get("/api/gemini/models", async (req, res) => {
  try {
    const apiKey = resolveKey(req);
    if (!apiKey) throw new GeminiFailure("no_key", NO_KEY_MESSAGE);
    res.json(await listModels(apiKey));
  } catch (err) {
    sendFailure(res, reportFailure(err));
  }
});

/* ── upload ───────────────────────────────────────────────────── */

/* The browser sends the file's raw bytes (no multipart, no base64): we stream
   them to a temp file, hand that path to the Files API, and wait for Google to
   finish processing. 500MB is our hard ceiling; the panel already stops at
   MAX_UPLOAD_BYTES (300MB) and falls back to sampled frames above it. */
const UPLOAD_CAP_BYTES = 500 * 1024 * 1024;
/* Each one may fill 500MB of the temp folder: three at a time are plenty. */
const UPLOAD_SLOTS = 3;
let uploads = 0;
/* A sender that has gone silent (a phone out of range) gives its slot back. */
const UPLOAD_IDLE_MS = 60_000;
const UPLOAD_MIME = /^(video|audio|image)\/[a-z0-9.+-]+$/;
/* Browsers name some containers with legacy x- types; Gemini's documented
   list uses the plain names. Send those, so the stored file's type is one
   Gemini reads when a role references it later. */
const MIME_ALIASES: Record<string, string> = {
  "video/x-msvideo": "video/avi",
  "video/msvideo": "video/avi",
  "video/x-ms-wmv": "video/wmv",
};

class TooLarge extends Error {}

/* The browser going away (reset, tab closed) is not "could not reach
   Gemini": say what happened, in the contract's words. */
const interrupted = (status?: number) => new GeminiFailure("server_error", "Upload interrupted by the browser.", status);

/** Streams the request body into `filePath`, refusing past `cap` bytes.
 *  On refusal the rest of the body is drained and discarded (not
 *  destroyed), so the 413 can still reach the browser. */
function receiveToFile(req: Request, filePath: string, cap: number): Promise<number> {
  /* It left before we started listening: no event would ever say so. */
  if (req.destroyed) return Promise.reject(interrupted());
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(filePath);
    let bytes = 0;
    let settled = false;
    const idle = setTimeout(() => fail(interrupted(408)), UPLOAD_IDLE_MS);
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(idle);
      req.unpipe(out);
      out.destroy();
      req.resume();
      reject(err);
    };
    req.on("data", (chunk: Buffer) => {
      idle.refresh();
      bytes += chunk.length;
      if (bytes > cap) fail(new TooLarge());
    });
    req.on("error", () => fail(interrupted()));
    req.on("close", () => { if (!req.complete) fail(interrupted()); });
    out.on("error", fail);
    out.on("finish", () => {
      if (settled) return;
      settled = true;
      clearTimeout(idle);
      resolve(bytes);
    });
    req.pipe(out);
  });
}

app.post("/api/gemini/upload", async (req, res) => {
  let tmpDir: string | null = null;
  let hasSlot = false;
  /* If the browser goes away at any point — mid-body or while Google works —
     give up on its behalf: the handler returns at once, the transfer to
     Google is cut at the next 8MB chunk and whatever already reached Google
     is deleted (best effort — the SDK itself ignores an abort signal on
     upload; see uploadAndWait). */
  const abort = new AbortController();
  res.on("close", () => { if (!res.writableFinished) abort.abort(); });
  try {
    const sent = (req.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const mimeType = MIME_ALIASES[sent] ?? sent;
    if (!UPLOAD_MIME.test(mimeType)) {
      throw new GeminiFailure("bad_request", `Only video, audio or image files can be uploaded (got "${mimeType || "no type"}").`);
    }
    const apiKey = resolveKey(req);
    if (!apiKey) throw new GeminiFailure("no_key", NO_KEY_MESSAGE);
    const declared = Number(req.get("content-length") || 0);
    if (declared > UPLOAD_CAP_BYTES) throw new TooLarge();
    if (uploads >= UPLOAD_SLOTS) throw new GeminiFailure("upstream", "This server is already sending other clips to Google. Try again when they are done.", 429);
    uploads++;
    hasSlot = true;
    /* Nothing is written to disk for a key Google does not know. Any other
       trouble with the check is left for the upload itself to report. */
    await checkKey(apiKey, geminiModel()).catch((err) => { if (classifyError(err).kind === "invalid_key") throw err; });

    let displayName = "source";
    try {
      displayName = decodeURIComponent(req.get("x-file-name") || "source").replace(/[\r\n\t]/g, " ").trim().slice(0, 120) || "source";
    } catch {
      /* a malformed URI escape is not worth a failed upload */
    }

    tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "syntech-upload-"));
    const tmpPath = path.join(tmpDir, "source.bin");
    const bytes = await receiveToFile(req, tmpPath, UPLOAD_CAP_BYTES);
    if (!bytes) throw new GeminiFailure("no_media", "The upload was empty.");

    const file = await uploadAndWait(apiKey, tmpPath, mimeType, displayName, abort.signal);
    const body: UploadResponse = {
      fileUri: file.uri as string,
      mimeType: file.mimeType || mimeType,
      name: file.name || "",
      expiresAt: file.expirationTime ?? null,
    };
    res.json(body);
  } catch (err) {
    if (err instanceof TooLarge) {
      res.set("Connection", "close");
      sendFailure(res, reportFailure(new GeminiFailure("too_large", "File too large to upload (limit 500 MB).")));
    } else {
      sendFailure(res, reportFailure(err));
    }
  } finally {
    if (hasSlot) uploads--;
    if (tmpDir) fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});

/* ── the three roles ──────────────────────────────────────────── */

/* Only the roles read a JSON body: frames and a 4s clip, inline as base64. The
   panel's largest, the Art Director's 12 frames, is 5.7 MB even when they are
   pure noise. All role calls in flight together hold at most BODY_BUDGET bytes,
   four of the largest. A big body is read only when there is a key to use it; a
   small one always is, so a wrong request still hears what is wrong with it. */
const BODY_LIMIT = 12 * 1024 * 1024;
const BODY_BUDGET = 4 * BODY_LIMIT;
const BODY_MIN_SHARE = 256 * 1024;
const KEYLESS_BODY = 64 * 1024;
const BODY_DEADLINE_MS = 2 * 60_000;
let bodyBytes = 0;

const bodyTooLarge = () => new GeminiFailure("too_large", `Request too large (limit ${BODY_LIMIT / 1024 / 1024} MB). Send fewer frames or a shorter clip.`);

/** Takes this request's share of BODY_BUDGET; the caller gives it back. */
function reserveBody(req: Request): number {
  const size = req.get("transfer-encoding") === undefined ? Number(req.get("content-length") ?? 0) : BODY_LIMIT; // no length told: the most it can be
  if (size > BODY_LIMIT) throw bodyTooLarge();
  if (size > KEYLESS_BODY && !resolveKey(req)) throw new GeminiFailure("no_key", NO_KEY_MESSAGE);
  const share = Math.max(size, BODY_MIN_SHARE);
  if (bodyBytes + share > BODY_BUDGET) throw new GeminiFailure("upstream", "This server is already working on other AI requests. Try again in a moment.", 429);
  bodyBytes += share;
  return share;
}

/* A real request is long base64 texts and a few thousand values. One made only
   of brackets takes 30 times its size in memory to parse, so the values are
   counted before (under 50 ms for the largest body). */
const BODY_MAX_VALUES = 500_000;
function countValues(_req: unknown, _res: unknown, body: Buffer) {
  let values = 0;
  for (let i = 0; i < body.length; i++) {
    const byte = body[i];
    if ((byte === 0x2c || byte === 0x5b || byte === 0x7b) && ++values > BODY_MAX_VALUES) { // , [ {
      throw Object.assign(new Error("too many values"), { type: "entity.too.large" });
    }
  }
}

/** Lets the rest of a refused body go by, unread, for 10 seconds at most: with
 *  an answer sent at once, a proxy still sending would see a broken connection
 *  instead of the reason. */
function drain(req: Request): Promise<void> {
  if (req.complete || req.destroyed) return Promise.resolve();
  return new Promise((done) => {
    const late = setTimeout(done, 10_000);
    const over = () => { clearTimeout(late); done(); };
    req.once("end", over).once("close", over).once("error", over).resume();
  });
}

const parseJson = express.json({ limit: BODY_LIMIT, inflate: false, verify: countValues });

/** Reads the JSON into req.body, or throws in the contract's words. */
function readBody(req: Request, res: Response): Promise<void> {
  return new Promise((resolve, reject) => {
    const late = setTimeout(() => reject(new GeminiFailure("server_error", "The request took too long to arrive. Try again.", 408)), BODY_DEADLINE_MS);
    parseJson(req, res, (err?: unknown) => {
      clearTimeout(late);
      if (!err) return resolve();
      const { type, status = 500, message } = err as { type?: string; status?: number; message?: string };
      if (type === "entity.too.large") return reject(bodyTooLarge());
      if (type === "entity.parse.failed") return reject(new GeminiFailure("bad_request", "Request body is not valid JSON."));
      reject(status < 500 ? new GeminiFailure("bad_request", `The request could not be read: ${message}.`, status) : err);
    });
  });
}

/* Same shape for all three: read + validate the body (400 no_media / bad_request
   before anything else), find a key (401 no_key), ask Gemini for JSON in the
   role's schema, validate the answer, send it. Fully try/caught: Express 4 does
   not catch a rejected async handler. A browser that hangs up (panel closed,
   page reloaded) aborts the Gemini call: nobody is left to read the answer. */
function roleEndpoint<R>(build: (body: unknown) => RoleJob<R>) {
  return async (req: Request, res: Response) => {
    const abort = new AbortController();
    res.on("close", () => { if (!res.writableFinished) abort.abort(); });
    let ctx: { model: string; effort: EffortT } | undefined;
    let share = 0;
    try {
      try { share = reserveBody(req); } catch (err) { await drain(req); throw err; }
      await readBody(req, res);
      const job = build(req.body);
      const apiKey = resolveKey(req);
      if (!apiKey) throw new GeminiFailure("no_key", NO_KEY_MESSAGE);
      const model = resolveModel(req);
      const effort = resolveEffort(req, model);
      ctx = { model, effort };
      const ask = (responseJsonSchema: Record<string, unknown>) => generateJson<unknown>({
        apiKey,
        model,
        effort,
        systemInstruction: job.systemInstruction,
        parts: job.parts,
        responseJsonSchema,
        mediaResolution: job.mediaResolution,
        signal: abort.signal,
      });
      let raw: unknown;
      let meta: RunMeta;
      const t0 = Date.now();
      try {
        ({ value: raw, meta } = await ask(job.responseJsonSchema));
      } catch (err) {
        /* Google refuses a response schema it finds too complex (big key
           enums, arrays with length limits nested under other arrays,
           numeric bounds) with a 400 — often the bare "Request contains an
           invalid argument." that names nothing — or sometimes a bare 500.
           Then ask once more with the role's loose schema: no enums, caps or
           bounds; the validator enforces all of them anyway. Anything else
           is a failure. One log line says which branch ran. */
        const why = job.looseSchema && !abort.signal.aborted ? looseRetryReason(err) : null;
        if (!why) throw err;
        console.warn(`[gemini] ${req.path}: strict schema failed (${why}), retrying once with the loose schema`);
        try {
          ({ value: raw, meta } = await ask(job.looseSchema as Record<string, unknown>));
        } catch (err2) {
          console.warn(`[gemini] ${req.path}: the loose schema failed too`);
          throw err2;
        }
        console.warn(`[gemini] ${req.path}: the loose schema answered`);
        meta = { ...meta, ms: Date.now() - t0 };
      }
      res.json({ ...(job.finish(raw) as object), meta });
    } catch (err) {
      if (abort.signal.aborted) {
        console.warn("[gemini] request cancelled: the browser hung up before Gemini answered");
        return;
      }
      sendFailure(res, reportFailure(err, ctx));
    } finally {
      bodyBytes -= share;
    }
  };
}

app.post("/api/gemini/art-director", roleEndpoint(artDirectorJob));
app.post("/api/gemini/agent", roleEndpoint(agentJob));
app.post("/api/gemini/optimizer", roleEndpoint(optimizerJob));

/* Anything else under /api is a 404 in the contract's error shape — not the
   SPA's index.html, which is what the Vite middleware would answer. */
app.all("/api/*", (_req, res) => {
  sendFailure(res, { ...failure("bad_request", "Unknown API endpoint."), status: 404 });
});

/* Errors raised before a handler runs (an address Express cannot decode is a
   400) still answer as AiErrorResponse JSON. */
app.use("/api", (err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(err);
  const status = (err as { status?: number })?.status ?? 500;
  if (status >= 400 && status < 500) return sendFailure(res, { ...failure("bad_request", "The request could not be read."), status });
  sendFailure(res, reportFailure(err));
});

/* ── the pages ────────────────────────────────────────────────── */

/* Never served, whatever lies in dist/: the server's own bundle (*.cjs), source
   maps, dotfiles, the desktop app's sealed pages (app.bin). On Windows
   "x.cjs." , "x.cjs " and "x.cjs::$DATA" are the same file as x.cjs. */
const SERVER_ONLY = /[\\/]\.|:|(\.(cjs|map)|[\\/]app\.bin)[\s.\\/]*$/iu;

function isServerOnly(urlPath: string): boolean {
  try {
    return SERVER_ONLY.test(decodeURIComponent(urlPath));
  } catch {
    return true; // not a path at all
  }
}

const notFound = (_req: Request, res: Response) => { res.status(404).type("txt").send("Not found"); };

/** A file, not a view of the app: missing, it is a 404 and not index.html. */
const isFilePath = (urlPath: string) => /^\/(effects|assets)(\/|$)/i.test(urlPath) || path.posix.extname(urlPath) !== "";

/* Uploads in flight live in os.tmpdir()/syntech-upload-*; the handler's
   `finally` removes them, but not when the server is killed mid-upload
   (Ctrl+C during a 300MB "Uploading clip…"). Sweep leftovers at boot — only
   ones untouched for 10 minutes, so a second server's live upload is safe. */
const STALE_UPLOAD_MS = 10 * 60_000;
async function sweepStaleUploads(): Promise<void> {
  const dir = os.tmpdir();
  let names: string[];
  try {
    names = await fs.promises.readdir(dir);
  } catch {
    return;
  }
  const cutoff = Date.now() - STALE_UPLOAD_MS;
  let removed = 0;
  for (const name of names) {
    if (!name.startsWith("syntech-upload-")) continue;
    const full = path.join(dir, name);
    try {
      let newest = (await fs.promises.stat(full)).mtimeMs;
      for (const f of await fs.promises.readdir(full)) {
        newest = Math.max(newest, (await fs.promises.stat(path.join(full, f))).mtimeMs);
      }
      if (newest >= cutoff) continue;
      await fs.promises.rm(full, { recursive: true, force: true });
      removed++;
    } catch {
      /* raced with another process, or not ours to remove: leave it */
    }
  }
  if (removed) console.log(`Removed ${removed} stale upload temp folder${removed === 1 ? "" : "s"} from ${dir}.`);
}

export interface ServeOptions {
  port?: number;
  /** The address to listen on. Default: HOST from the environment, else this computer only. */
  host?: string;
  /** Serve this built `dist/` folder instead of running Vite. The desktop shell passes its own. */
  distPath?: string;
  /** Files of dist/ held in memory instead of on the disk, by path ("index.html", "effects/bokeh/index.html"): the desktop app's (desktop/server.ts). */
  memory?: ReadonlyMap<string, Buffer>;
  /** Answer only requests that carry it in x-syntech-app (the desktop shell's own window). */
  appToken?: string;
}

/* Only this computer can reach the server, unless HOST opens it on purpose:
   HOST=0.0.0.0 for a phone or an iPad on the same Wi-Fi. An address only: some
   shells export HOST as the computer's own name, which nobody meant as "open". */
function hostFromEnv(): string {
  const asked = process.env.HOST?.trim();
  if (!asked || asked === "localhost") return "127.0.0.1";
  if (net.isIP(asked)) return asked;
  console.warn(`HOST="${asked}" ignored: it must be an IP address (0.0.0.0 = every device on this network).`);
  return "127.0.0.1";
}

/** The boot log's line on who can reach the server and how to change it. */
function reach(opts: ServeOptions, host: string): string {
  const open = !/^(127\.|::1$)/.test(host);
  const who = !open ? "this computer only" : host === "0.0.0.0" || host === "::" ? "every device on this network" : `every device that can reach ${host}`;
  if (opts.host) return who;
  return open ? `${who} — to close it, remove HOST and restart` : `${who} — for a phone or an iPad on the same Wi-Fi, set HOST=0.0.0.0 in .env.local and restart`;
}

// Configure Vite middleware or static route handling depending on production state
export const startServer = async (opts: ServeOptions = {}): Promise<number> => {
  const port = opts.port ?? PORT;
  const host = opts.host ?? hostFromEnv();
  if (opts.appToken !== undefined) {
    if (!opts.appToken) throw new Error("appToken is empty: the app would be open to every program on this computer.");
    appToken = digest(opts.appToken);
  }
  const server = http.createServer(app);
  server.requestTimeout = 30 * 60_000; // Node's 5 minutes cut a 300MB clip from a phone; the roles' bodies have their own limit
  await sweepStaleUploads();
  if (!opts.distPath && process.env.NODE_ENV !== "production") {
    // Effect builds are self-contained static apps: serve them ahead of the
    // Vite pipeline, which blocks public assets requested as <script src>
    app.use("/effects", express.static(path.join(process.cwd(), "public/effects")), notFound);
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      /* allowedHosts: Vite already accepts localhost, *.localhost and IP
         literals; add what hostAllowed adds, so the page never loads on a name
         its API refuses (or the reverse).
         hmr.server: the reload socket shares our port. On its own Vite opens a
         second one (24678), on every interface, whatever HOST says. */
      server: { middlewareMode: true, hmr: { server }, allowedHosts: HOST_RULE.any ? true : [".local", ...HOST_RULE.names] },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = opts.distPath ?? path.join(process.cwd(), "dist");
    pagePolicy = BUILT_PAGE_POLICY;
    /** Sends a file held in memory; false when there is none. Like one from the
     *  disk, the browser asks for it again every time: after an update of the
     *  app no old page is left. */
    const sendHeld = (res: Response, name: string): boolean => {
      const file = opts.memory?.get(name);
      if (file) res.set("Cache-Control", "public, max-age=0").type(path.extname(name)).send(file);
      return !!file;
    };
    app.use((req, res, next) => {
      if (isServerOnly(req.path)) return notFound(req, res); // also a path that cannot be decoded
      const reads = req.method === "GET" || req.method === "HEAD";
      if (!reads || !sendHeld(res, decodeURIComponent(req.path).slice(1) || "index.html")) next();
    });
    app.use(express.static(distPath, { dotfiles: "ignore" }));
    app.get("*", (req, res) => {
      if (isFilePath(req.path)) return notFound(req, res);
      if (!sendHeld(res, "index.html")) res.sendFile(path.join(distPath, "index.html"));
    });
  }

  return new Promise<number>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const bound = (server.address() as net.AddressInfo).port;
      console.log(`Server launched on port ${bound} // Full-stack core ready.`);
      console.log(`Open to: ${reach(opts, host)}`);
      console.log(`API hosts: ${HOST_RULE.any ? "any (ALLOWED_HOSTS=*)" : ["localhost", "IP addresses", "*.local", ...HOST_RULE.names.map((n) => (n.startsWith(".") ? `*${n}` : n))].join(", ")}`);
      console.log(`Gemini: default model=${geminiModel()}, server key: ${!process.env.GEMINI_API_KEY?.trim() ? "not set (a key can be pasted in the panel)" : lendsKey() ? "set (used only by browsers on this machine)" : "set but not used: this is a production server (GEMINI_KEY_LOCAL=1 lends it to browsers on this machine)"}`);
      resolve(bound);
    });
  });
};

/* `npm run dev` and `npm start` run this file directly: listen on :3000 now.
   The desktop shell (desktop/main.ts) imports it instead and calls startServer
   itself, on its own port and with its own dist/ — it sets SYNTECH_DESKTOP first. */
if (!process.env.SYNTECH_DESKTOP) {
  startServer().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
