# VFX SYNTECH MCP — security model

This server lets an AI assistant (Claude, ChatGPT, Gemini, Cursor, Codex…) render the
ten VFX SYNTECH effects. It runs in two modes:

- **local (stdio)** — the AI app starts the server on your computer. It reads footage
  from folders you allow and writes renders to one output folder. Nothing goes on
  the network except what the AI app itself sends.
- **remote (Streamable HTTP)** — one server on the internet for claude.ai / ChatGPT
  connectors, protected by its own OAuth 2.1 authorization server. Footage arrives
  through one-time upload links; renders leave through signed download links.

The assistant that calls the tools is **not trusted**: a prompt injection hidden in
a web page, a file name or a document may try to make it read secrets, overwrite
files, exhaust the machine or reach other users' data. Every control below assumes
the caller is hostile.

## What is protected, and how

### 1. Files on your computer (local mode)

| Threat | Control |
|---|---|
| Reading `~/.ssh/id_rsa`, `/etc/passwd`, browser profiles | Inputs must resolve (after `realpath`, so symlinks are followed first) **inside an allowlist of folders** (`VFX_SYNTECH_ROOTS`; default Movies, Videos, Pictures, Music + the output folder; Desktop, Downloads and Documents are deliberately left out because they often hold ID scans and contracts). |
| `../` traversal, symlink escapes, `\0` tricks | Path normalized, control characters refused, the **real** path re-checked against the **real** roots. A symlink inside a root that points outside is refused. |
| Probing which files exist elsewhere | A path that is lexically outside the roots is refused **before any disk access**, with the same message whether it exists or not. |
| Hidden material (`.git`, `.env`, `.config`, `.ssh` under an allowed root) | Any path segment starting with `.` below the root is refused. |
| Feeding a non-media file to the browser | File type is decided by **magic bytes** (PNG, JPEG, WebP, GIF, MP4/MOV/M4A, WebM/MKV, WAV, FLAC, OGG, MP3), never by the name. |
| Overwriting / clobbering files | Renders are only written in the output folder, with server-chosen names (`[A-Za-z0-9_-]` + timestamp), opened `O_CREAT | O_EXCL | O_NOFOLLOW`, mode `0600`. An existing file is never replaced. |
| Huge inputs | Size cap (`VFX_SYNTECH_MAX_INPUT_MB`, 2048), video length cap, chain length cap, one render at a time by default, job timeout. |
| A small file that unpacks into gigabytes | Pictures **and videos** over 8192 px per side or 50 megapixels are refused from their header, and again in the page on what the decoder really found, before any canvas exists. Sound is measured by **counting its packets**, not by believing the header: over 15 minutes it is never decoded, and a video whose sound is much longer than its picture is refused. |

### 2. The render engine (headless Chromium)

- Each job gets a **fresh browser context** (no shared cookies, storage, cache), closed afterwards.
- The page lives on a **virtual origin** (`https://engine.vfx-syntech.invalid`). A route handler
  serves only the runner, the effects folder and the job's own inputs (one random token per input);
  **every other request is aborted** — the page cannot reach the internet, your LAN or `file://`.
- Only `GET`/`HEAD`; effect files are `realpath`-checked to stay inside the effects folder.
- Service workers blocked, no permissions granted, downloads captured into a private temp folder.
- Chromium's own sandbox stays **on** whenever possible (`VFX_SYNTECH_CHROMIUM_SANDBOX=auto`:
  off only when running as root on Linux, where Chromium refuses it; the Docker image runs as a
  non-root user with the sandbox **on**).
- Effect parameters are validated against each effect's own parameter list: unknown or locked keys rejected,
  numbers clamped, enums by name/index only; `save_preset` also checks the keys against the catalog, so stored
  presets hold only real parameters. No code from the caller is ever evaluated.
- Inputs are attached to the page as disk-backed files (`setInputFiles` with the path), not served over HTTP:
  multi-GB clips stream from disk without being copied into memory.

### 3. Remote server: who may connect

- **OAuth 2.1** authorization server on the same origin as the MCP endpoint:
  RFC 8414 + RFC 9728 metadata, Dynamic Client Registration (RFC 7591), Client ID Metadata
  Documents, RFC 8707 resource indicators, RFC 7009 revocation, `iss` in the redirect (RFC 9207).
- **PKCE S256 is mandatory**; `plain` is not offered. Authorization codes live 60 s and are single
  use; a reused code revokes the tokens it produced.
- **Public clients only** (`token_endpoint_auth_method: none`). Redirect URIs must match exactly, except the port of a
  loopback address (RFC 8252: a program on the user's computer takes any free port);
  a bad client or redirect shows an error page and **never redirects** (no open redirect).
- **Client metadata URLs** are fetched with an SSRF-safe fetcher: https on port 443 only, public IP
  addresses only (checked at DNS-resolution time, so DNS rebinding to `127.0.0.1` / `10.x` /
  `169.254.x` fails), IP literals and `.local` / `.internal`-style hosts refused, no redirects,
  5 s timeout, 10 KB body cap. When the address does not answer, the last good copy serves for up to 24 h.
- **Registered apps:** anybody can register one, so an app nobody signed in with is forgotten after 24 h and is the first to
  go when the list (1000) is full; an app with a live session is never dropped, a new registration gets a 503 instead.
- **Who signs in:** the owner (passphrase, `VFX_SYNTECH_OWNER_PASSPHRASE`, ≥ 16 characters) or a
  customer with a personal **access code** (`invite create --days N --uses N --label X`; default 365 days,
  20 apps signed in at the same time — one more signs out the one unused for longest; revocable). Each code is its own
  isolated user (`guest:<id>`). Who types a right code that is expired or revoked is told so; a wrong one is just wrong.
- **Tokens:** access 1 h, refresh 30 days with **rotation**. A refresh token is signed and names its session: using one that
  is not the current one closes the whole session, however old it is. Exception: the token just replaced gets the *same*
  answer again for 60 s, because a lost reply or two processes of one app are not a theft (a copy used inside that minute is
  therefore noticed only at the next renewal). A session closed during a renewal does not come back. Tokens are bound to client, resource and subject. Revoking or expiring an access code kills
  that customer's sessions within about a second; changing the owner passphrase ends every owner session.
- **Brute force:** 5 wrong tries per IP per 15 min locks that IP; each sign-in page dies after 5 tries;
  a global back-off (1 s doubling up to 5 min) slows distributed guessing of the owner's **passphrase**. Access codes are
  192 random bits: they neither feed that back-off nor wait for it. A customer's sign-in does not wipe the wrong
  passphrases typed from the same address. Rate limits per IP on every route and per user on `/mcp`, where every request
  carries one message (batches are refused).

### 4. Remote server: secrets at rest

Nothing reversible is stored.

- Owner passphrase → **scrypt** hash (N = 2^15, r = 8) kept in memory, with a random salt per start. The tag that
  ties owner sessions to the current passphrase is also derived from a scrypt output, so a copy of the data volume
  gives no fast way to test guesses. The variable is dropped from `process.env` at start — that does **not** erase it
  from `/proc/<pid>/environ` or `docker inspect`: in production pass it as a file with
  `VFX_SYNTECH_OWNER_PASSPHRASE_FILE` (e.g. a Docker secret).
- Access codes, authorization codes, access and refresh tokens → stored only as **SHA-256** hashes;
  comparisons are constant-time. An access code is printed once.
- Signing key for download links: `VFX_SYNTECH_SECRET` (dropped from `process.env` like the passphrase), or a
  random key generated in `<dataDir>/secret` (mode `0600`).
- `oauth.json`, presets: mode `0600`, written to a temp file and renamed (atomic). `oauth.json` is changed under a lock file, so
  the server and `invite …` never undo each other. The codes cannot be made again from it: if it cannot be read or is
  damaged the server **does not start** (a running one keeps its codes in memory) and never writes an empty one over it.
- Logs go to **stderr only**, as JSON lines, with secret-looking keys, bearer tokens and long
  token-like strings **redacted**. Errors sent to the AI carry one redacted line, never a stack trace.

### 5. Remote server: users never see each other

- Every user (owner or guest) has a separate presets namespace, jobs list, uploads and renders folder.
  Another user's job id answers "no such job", exactly like a job that does not exist.
- Uploads: `create_upload_link` gives a one-time link; its token travels in the URL **fragment**
  (`/upload/<id>#<token>`), which browsers never send to servers, proxies or `Referer`. The link is
  consumed by the first successful upload. Per-user caps on live uploads, bytes and renders: an upload takes its place,
  at its declared size, before anything else happens, and is counted again when it is kept, so uploads started together
  cannot overfill it.
- Downloads: HMAC-signed URLs bound to the file and its expiry; files are swept after 24 h. Download and upload links stop
  working within about a second when their access code is revoked or expires, and a render that waits or runs is stopped
  within 30 seconds.
- **Turns:** a customer has one render running and one waiting (`VFX_SYNTECH_MAX_CUSTOMER_RENDERS`); the next free slot goes to
  the customer served longest ago. A preview holds the interactive slot for 3 minutes at most, a still at full size for 5.
- An MP4 that would not fit in the space left is refused before it starts (an estimate from size, frames and quality).

### 6. HTTP hardening

- **Host check** on every route except `/healthz` (DNS-rebinding defence; `/healthz` only ever answers
  `{"ok":true}`). **Origin check** on `/mcp` and on the two browser form posts (sign-in, upload); `/mcp` allows CORS
  only for origins you list in `VFX_SYNTECH_ALLOWED_ORIGINS` and always needs a bearer token as well.
- Headers on every response: `nosniff`, `X-Frame-Options: DENY`, CORP/COOP `same-origin`,
  restrictive `Permissions-Policy`, `Cache-Control: no-store`, HSTS on https, strict nonce-based CSP
  on the HTML pages (no external resources, everything escaped).
- Body size caps, header / body / idle / request timeouts, at most 64 connections per IP.
- Refuses to start with a non-https public URL unless it is loopback, and refuses a non-loopback
  bind address without an `https://` public URL.

### 7. Supply chain

- Three runtime dependencies, pinned to exact versions with a lockfile:
  `@modelcontextprotocol/server`, `zod`, `playwright-core` (no bundled browser download).
- Installs use `npm ci --ignore-scripts` (no install scripts run), in CI too.
- Docker base image and Caddy pinned by digest, GitHub Actions by commit, the extension packer by version. Pinned means **not
  updated by itself**: raising them (Chromium fixes above all) is a job to do regularly.
- The Oracle kit runs both containers without capabilities, without new privileges and with memory and process limits.
- CI (`.github/workflows/mcp.yml`) runs type check, unit + security tests, `npm audit`, the packaged copy and a real
  headless render on every push.

### 8. The product's own code

- Customers get only the address of the remote server: no effect code reaches them. The `.mcpb`, the plugin, the Docker image
  and the repository contain the effects and are for the owner's own machines.
- The copies in the `.mcpb` and in the image are protected (comments removed, minified, copyright line, licences included);
  packing fails if the protector is missing. That makes copying unpleasant, not impossible.

## Known limits (read before going to market)

- **Footage is processed by a real browser engine.** Chromium is sandboxed and cut off from the network,
  but a Chromium 0-day in a video decoder is out of this server's control: keep Chrome / the Docker
  image updated. Remote deployments should run in a container or VM dedicated to this server.
- **Local mode trusts the AI app you install it in.** The folder allowlist limits what the AI can read,
  but anything inside those folders can be rendered. Do not add folders with private material.
- **Renders are not encrypted at rest** on the remote server (they are private files, deleted after 24 h).
- Rate limits and brute-force guards are **per process**. Several replicas behind a load balancer need a
  shared limiter in front (e.g. the reverse proxy).
- Behind a reverse proxy set `VFX_SYNTECH_TRUST_PROXY=1` **and** the proxy's address in `VFX_SYNTECH_TRUSTED_PROXIES`: without
  it every visitor counts as the proxy (five wrong passwords from a stranger lock everybody out for 15 minutes); the
  server logs a warning with the address to add. Only when the proxy overwrites or appends to `X-Forwarded-For`.
- The back-off on the **passphrase** can be kept at its 5-minute maximum from about six addresses: the owner may have to wait
  to sign in. Customers' codes and open sessions are not touched. Block such traffic at the reverse proxy.
- `VFX_SYNTECH_ROOTS` takes full paths only: a folder whose name holds a comma must be written as a JSON list
  (`["/a, b"]`); a name cut at its comma stops the start instead of opening another folder.
- The sound of a file is counted without decoding it: a file built so that nothing countable is found is refused, but its
  length is only as exact as its packets.
- The size of an MP4 is an estimate (real footage varies by about 2x): it can refuse a very plain clip that would have fitted
  (ask for a lower quality) or let a very noisy one through, which then fails when it is saved and gives its credit back.
- The beat analyser (`analyze_audio`) decodes the whole file in memory and refuses files above 300 MB, like the app.
- The skill, prompts and tool descriptions shipped here are data for the model, not a security boundary.

## Operating the remote server safely

1. Put it behind TLS (Caddy / nginx) and set `VFX_SYNTECH_PUBLIC_URL=https://…`.
2. Use a long, unique owner passphrase (a sentence of 5+ words), passed as a file with
   `VFX_SYNTECH_OWNER_PASSPHRASE_FILE`. To rotate it, restart with a new value: every owner session ends.
3. Give customers and collaborators **access codes**, never the passphrase. `invite list` / `invite revoke <id>`.
4. Keep `/data` on a private volume; back it up only to encrypted storage.
5. Update regularly: raise the pinned base image together with `playwright-core` (Chromium security fixes) and Caddy.
6. After a restore, check that `oauth.json` belongs to the user the server runs as.

## Per-code limits (optional)

An access code is unlimited by default: no video quota, no per-code length cap (the server's own limit applies),
no watermark. A single code can be restricted at creation with
`invite create [--videos N] [--max-seconds S] [--watermark]` (the watermark is a centred "VFX SYNTECH", so it
cannot be cropped out). Previews, stills and inspections never count. When a quota is set, the count is kept in
`oauth.json` and reserved atomically before a render starts (parallel requests cannot overspend it); a render that
fails gives its reservation back, once, at whatever frame it failed; not when the customer cancels it nor when it runs
out of time. For a code with the watermark, every frame of a **video** that leaves the server carries it: renders, stills,
`preview_frame`, `preview_variants` and the output half of `check_render`. A revoked or expired code ends the customer's
access within about a second, and a render under way within 30 seconds. The owner (passphrase) is unlimited. `invite list` shows `videos used/granted` (or "videos
unlimited"), the length cap and the watermark. The OAuth scope `offline_access` is accepted for clients that require it; every grant carries
`vfx:render` regardless, and refresh tokens are issued either way.

## Reporting a vulnerability

Please do **not** open a public issue. Use GitHub's private vulnerability reporting on this repository
(Security → Report a vulnerability) with steps to reproduce.
