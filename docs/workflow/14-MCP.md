# 14 — MCP server (VFX SYNTECH for Claude, ChatGPT, Gemini, Cursor, Codex)

> Operator request (2026-12-08): *"Vorrei creare un MCP che davvero posso collegare a Claude, così da non
> farti neanche usare la mia app o non dover neanche installare l'app … Deve essere sicuro a prova di hacker
> perché potrebbe potenzialmente uscire sul mercato."* Decisions: local **and** remote-ready, built-in OAuth,
> three dependencies approved (`@modelcontextprotocol/server`, `zod`, `playwright-core`), no other app changes.

## 1. What it is

`mcp/` is a self-contained Node package (its own `package.json`, lockfile, tsconfig) that exposes the **real**
ten effects as MCP tools. It does not reimplement anything: it opens `public/effects/<id>/index.html` in headless
Chromium, chains them with the same `SynLab` / `SynFx` contracts the Lab uses (an `OfflineChain` port), and
encodes with the app's own `SynExport` (MP4) and `SynStill` (PNG / JPEG / PDF). Same look as the app, by construction.

```
AI app ──MCP──▶ mcp/src/server.ts (tools) ──▶ RenderEngine (playwright-core)
                                               └─ page https://engine.vfx-syntech.invalid/   (virtual origin)
                                                  ├─ /runner/index.html + runner.js (MCPRunner) + beatgrid.js
                                                  ├─ /effects/<id>/index.html  ×N iframes (the real effects)
                                                  └─ /input/<token>             (the job's own files)
```

Two transports, one tool set:

| Mode | Start | Who | Media in / out |
|---|---|---|---|
| **stdio** (default) | the AI app runs `node mcp/bin/launch.mjs` | Claude Desktop (.mcpb), Claude Code plugin, Gemini CLI, Cursor, Codex | paths inside `VFX_SYNTECH_ROOTS` / files in `VFX_SYNTECH_OUTPUT_DIR` |
| **http** | `node mcp/bin/launch.mjs http` or the Docker image | claude.ai / ChatGPT connectors, any remote client | `create_upload_link` → `upload:<id>` / signed `https` download links |

**Who gets what (0.2.0):** customers get only the address of the remote server and their access code. The `.mcpb`, the
Claude Code plugin, the Docker image and the repository carry the effects: they are for the owner's own machines. The copies
inside the `.mcpb` and the image go through `tools/build/protect.mjs` (`mcp/scripts/protect.mjs`; packing fails without it).

## 2. Tools, resources, prompts

Tools (17 + 1 over HTTP), in the order the AI uses them:
- footage: `list_media` (local) / `create_upload_link` (http only — chat attachments never reach an MCP server);
- ART DIRECTOR: `inspect_media` (contact sheet with timestamps + size / aspect / fps / duration + BPM, sections, drops +
  the owner's limits), `list_effects`, `get_effect`, `analyze_audio`, `preview_variants` (2–3 looks A/B/C in ONE call,
  small JPEGs saved for the user — the AI shows them and asks the user to pick before any video render);
- AGENT: `preview_frame`; chain nodes take `from` / `to` / `fade` (effect only in a time window, bypassed outside,
  cover-fit when the node changes size) and `cues` (param changes at times, the Lab's cue semantics);
  every render tool takes `aspect` ('21:9', '9:16', '2.39:1', '1:1', '4:5', any W:H) + `fit` ('crop' before the chain /
  'bars' after it) + `focus_x` / `focus_y`;
- OPTIMIZER: `check_render` (exactly the render_video arguments → SOURCE | OUTPUT image, verdict ok / improve / broken,
  error / warning / tip issues with fixes — rejected or clamped params, effect doing nothing, blown / crushed, chain order,
  audio off, windows / cues outside the clip, quality, limits — and the plan: final size, frames, same length, a timed
  render estimate);
- export: `render_image` (png · jpeg · pdf, true alpha), `render_video` (background job, every source frame at the source
  fps, source audio; photo → MP4; result `duration_source` / `duration_output` / `same_length`), `get_job`, `list_jobs`,
  `cancel_job`; `save_preset`, `list_presets`, `get_preset`, `delete_preset`.
Resources: `syntech://guide`, `syntech://effects/{id}`. Prompts: `direct_music_video`, `three_looks`, `beat_synced_look`.
The server INSTRUCTIONS (src/server.ts) carry the whole Art Director → 3 previews → Agent → Optimizer → export flow, so
clients without the skill (ChatGPT, Gemini, Cursor, Copilot) follow it too. Exports keep the app's rule: long side ≥ 1920 px.

## 3. Files

```
mcp/bin/launch.mjs          zero-dependency launcher: Node check, `npm ci --ignore-scripts` + build at the first run and whenever src or the lockfile changed (stamp dist/.made-from.json; stderr only), --roots, --setup
mcp/src/index.ts            entry: stdio | http | doctor | invite …
mcp/src/config.ts           every VFX_SYNTECH_* variable, safe defaults, validation
mcp/src/server.ts           buildServer(deps, owner): registers the tools for ONE owner ('local' or the OAuth subject)
mcp/src/tools/*.ts          one file per tool family; common.ts = schemas (chain node windows/cues, framing), limits, budget;
                            inspect.ts (inspect_media), variants.ts (preview_variants), check.ts (check_render, optimizerIssues)
mcp/src/policy.ts           RenderPolicy contract: per-owner limits (videos left, max seconds, watermark); none in stdio
mcp/src/engine/engine.ts    RenderEngine (browser lifecycle, per-job context, route allowlist) + EngineJob
mcp/src/engine/jobs.ts      background jobs per owner (ids job_<12>), wait/cancel/limits, onEnd (refund rule)
mcp/src/security/paths.ts   root allowlist, realpath, hidden segments, O_EXCL|O_NOFOLLOW output files
mcp/src/media/{sniff,store}.ts  magic-byte sniffing (HEIC = refused image); MediaStore interface + LocalMediaStore
mcp/src/media/probe.ts      bounded header parsing in Node (reader.ts): picture size of photos AND videos (> 8192 px / 50 MP refused), a
                            video's duration and codec (HEVC refused with the iPhone fix)
mcp/src/media/soundlength.ts  seconds of sound COUNTED from the packets (WAV, MP3, FLAC, Ogg, WebM/MKV, MP4/MOV incl. fragments)
mcp/src/http/*.ts           server (routing, Host/Origin, bearer, limits), oauth (AS), clients (DCR/CIMD/SSRF-safe fetch),
                            store (oauth.json), remoteStore (uploads/renders per owner, signed URLs in the path, disk budget),
                            uploads, pages, admin (access codes + optional limit flags), policy.ts (GuestPolicy: the optional per-code limits)
mcp/runner/                 index.html + runner.js (MCPRunner) + beatgrid.js (built from src/lab/beatgrid.ts by scripts/build-runner.mjs)
mcp/catalog/params.json     every parameter of the ten effects (scripts/gen-catalog.ts reads the effect HTMLs) + guide.md
mcp/skills/vfx-syntech/     the director skill (SKILL.md + references/looks.md, workflow.md)
mcp/mcpb/manifest.json      Claude Desktop extension; scripts/pack.mjs builds build/vfx-syntech-<v>.mcpb (copies public/effects)
mcp/gemini-extension.json + GEMINI.md   Gemini CLI extension
.claude-plugin/             Claude Code plugin + marketplace (source = repo root, skill + MCP server + SessionStart setup hook)
mcp/Dockerfile, Dockerfile.dockerignore remote image (build context = repo root; an allow-list of what goes in)
mcp/scripts/protect.mjs     protects the copies that go into a package (calls tools/build/protect.mjs with mcp's esbuild + typescript)
mcp/README.md (IT), docs/clients.md (IT), SECURITY.md   user docs + threat model
mcp/test/*.test.ts          security, OAuth, sessions + store, shared storage, uploads, HTTP harness, policy, media guards, sound length,
                            packaging (versions, launcher, pins), presets, engine v2 (node:test;
                            the real-engine test runs when VFX_SYNTECH_CHROMIUM + ffmpeg are present)
.github/workflows/mcp.yml   lint + tests + npm audit + real headless render on every push touching mcp/ or effects
```

## 4. Commands

```bash
cd mcp && npm ci            # first time (the launcher does it by itself too)
npm run lint                # tsc --noEmit (must stay clean)
npm test                    # node:test — security + http suites
npm run build               # dist/
node bin/launch.mjs doctor  # real render of one effect through the engine
node scripts/pack.mjs       # build/vfx-syntech-<version>.mcpb
npm run catalog             # regenerate catalog/params.json after an effect gains/loses a control
node scripts/build-runner.mjs   # rebuild runner/beatgrid.js after src/lab/beatgrid.ts changes
```

Root shortcuts: `npm run mcp:lint`, `npm run mcp:test`. The root `tsconfig.json` excludes `mcp/`.

## 5. Contracts the MCP depends on (do not break)

- `window.SynLab` (`ready`, `params()`, `setParam`, `setFrameBudget`) and `window.SynFx` (`begin/frame/end`,
  `outSize`, optional `matte`) in every effect — the same ones the Lab uses (03-SPEC-SHELL §5.2, 11-EXPORT-STILLS-LAB).
- `SynExport.render / renderSequence / targetSize` and `SynStill.encode* / readAlpha / save`;
  `window.__synExportNoPicker = true` makes them download instead of opening a save dialog.
- The parameter keys in `catalog/params.json` come from the effect HTML control ids. Renaming a control in an
  effect breaks saved presets and the skill's recipes: run `npm run catalog` and check `skills/…/looks.md`.
- `ModuleId`s are the effect ids of every tool (hard rule 3).

## 6. Security

Full threat model and controls: `mcp/SECURITY.md`. Summary: the calling AI is untrusted; local reads only inside
an allowlist (realpath, no hidden segments, magic bytes, no existence oracle; Photos libraries and Screenshots folders
never readable); outputs never overwrite; Chromium per-job context on a virtual origin with every other request
aborted; remote = OAuth 2.1 (PKCE S256, DCR, CIMD with SSRF-safe fetch, rotation, revocation), owner passphrase or
invites, per-owner isolation, one-time upload links (token in the fragment), signed downloads (signature in the path),
rate limits, strict headers, hashed secrets, redacted logs.

Hardening of 2026-12-08 (public release):
- passphrase / invite brute force: the failure is counted BEFORE the scrypt check, one check in flight per IP and
  page, at most 2 in the whole server; the global lockout needs ≥ 3 distinct IPs (one attacker cannot lock the owner
  out); `X-Forwarded-For` is read only from `VFX_SYNTECH_TRUSTED_PROXIES`;
- engine admission: one interactive task per owner, a bounded queue (8, then "busy, retry"), owner/local first,
  every task aborts when the client goes away;
- engine lanes (review 2026-12-08: one customer's 4-hour render starved everyone's previews — B's preview gave up
  after 150 s "busy"): three lanes, each its own bounded, prioritised semaphore — RENDER (`render_video` jobs,
  `VFX_SYNTECH_MAX_JOBS`, default 1), INTERACTIVE (preview_frame / preview_variants / inspect_media / check_render /
  render_image / analyze_audio, `VFX_SYNTECH_MAX_INTERACTIVE`, default 1, 1–4; a render never holds one of its slots)
  and LIGHT (the up-front probe, 2). Browser contexts open at once ≤ MAX_JOBS + MAX_INTERACTIVE + 2
  (`RenderEngine.maxContexts`). RAM: ≈ 1.1 GB for the browser with one page, ≈ +0.2–0.7 GB per busy context with
  effects (measured: an analog render context = 1.28 GB in all, + a blob_tracker preview context beside it = 1.98 GB) —
  size a remote server for ~1.5 GB × (MAX_JOBS + MAX_INTERACTIVE);
- music analysis guard (review 2026-12-08: a 10.7 MB webm with 3 h of Opus took Chromium from 1 to 6.2 GB in one
  inspect_media): decoding a soundtrack costs ~384 KB per second of sound whatever the file size, so `musicSkip`
  (src/tools/common.ts) lets inspect_media / analyze_audio / check_render decode it (beat grid, the effects' audio in
  previews and checks) only when the sound COUNTED in the file is ≤ 15 min (0.2.0: headers lie, a length that cannot be
  counted is too long); otherwise `found:false, reason:'too_long'` + a note. Videos stay renderable up to
  the server limit, except one whose sound is far longer than its picture (the MP4 decodes all of it: `soundRefusal`); an
  `audio_input` longer than 15 min is refused by render_video / check_render. The count is made in Node because
  `decodeAudioData` cannot be stopped half way in the page;
- media bombs: picture size (photos and videos), sound length and video codec are read in Node before Chromium sees
  the file, the size again in the page on what was decoded (HEVC and HEIC refused with the iPhone fix: "Most Compatible" / export as H.264);
- budgets: a render is refused up front when frames × chain cost is beyond the server budget; disk budget for uploads
  + renders (`VFX_SYNTECH_MAX_DISK_GB`, per guest `VFX_SYNTECH_GUEST_RENDER_GB`, 507 when full);
- presets: one private file per owner (no cross-owner reads, caps 200 owner / 20 guest).

Hardening of 2026-12-23 (0.2.0, audit MCP-01…25): signed refresh tokens with 60 s of grace; `--uses` = apps signed in at the same
time; one lock and no "first start" on an unreadable `oauth.json`; codes outside the global back-off; app list that anonymous
registrations cannot empty; uploads that reserve before they wait; links and running renders that end with their code; turns by
customer (1 running + 1 waiting, `VFX_SYNTECH_MAX_CUSTOMER_RENDERS`), 3 minutes for interactive work on the shared server (5 for a still at full size); MP4 size
estimated before the render; previews counted apart; batches refused; everything downloaded pinned. Details: `mcp/SECURITY.md`.

Personal access codes (http only, `src/http/policy.ts` → `RenderPolicy`): the app is paid, so there is no free trial; the
code a customer gets with the app (`vfx-syntech-mcp invite create [--days D] [--uses N] [--label X]`, default 365 days,
20 apps signed in at once, link shown in the app's MCP button) is UNLIMITED: no video quota, no watermark, only the server limits
(600 s per video, 240 min job time, 2 GB input; every one an env override). Optional per-code limits
(`--videos N --max-seconds S --watermark`): the quota is reserved atomically AFTER every up-front check and refunded
whenever the render fails (never on timeout or cancel); the watermark is a centred, uncroppable "VFX SYNTECH" on videos and
on every still, preview, variant or check made from a video. Previews / stills / check_render never count; the owner and local
(stdio) use never have limits or watermark.

## 7. Verified (2026-12-08)

- stdio end to end with a raw JSON-RPC client: 14 tools, 11 resources, 2 prompts; preview 0.6 s; PNG with alpha
  1920×1440 ~4 s; MP4 1080p 30 fps with AAC audio ~38 s for a 3 s clip on CPU (SwiftShader); analyze_audio BPM;
  path attacks refused (`/etc/passwd`, `../`, symlinks, hidden, non-existent outside roots).
- A 397 MB 1080p clip: preview 2.4 s, full MP4 render OK (inputs are attached with `setInputFiles` as disk-backed
  files; the first version served them through `route.fulfill` and the page crashed above ~75 MB — caught by the
  Opus review).
- `npm test`: 47 tests (43 pass, 4 harness self-tests skipped by design); `npm audit`: 0 vulnerabilities.
- HTTP: OAuth round trip, consent + upload pages driven in real Chrome; MCP `initialize` + `tools/list` over HTTP.
- `.mcpb` packed and its unpacked copy passes `doctor`; `claude plugin validate .` passes.

Default readable folders are Movies, Videos, Pictures, Music (+ the output folder): Desktop, Downloads and Documents
are left out on purpose (ID scans, contracts) and added by the user with `VFX_SYNTECH_ROOTS` / the extension settings.

Not verified here: Docker build and the container limits (no daemon; after the first `update.sh` on the server run `doctor`), Windows launcher, real installs in Claude Desktop / claude.ai /
ChatGPT / Cursor / Codex (their exact config formats are documented in `mcp/docs/clients.md`).

## 8. Next

- Deploy kit ready (not yet run on Oracle): `mcp/deploy/oracle/` (setup / duckdns / update / invite scripts, Caddy + compose) and the
  Italian step-by-step guide `mcp/docs/oracle.md`. Chosen public URL: `https://mcp.vfx-syntech.duckdns.org/mcp`.
- Deploy the remote image behind TLS, put its `/mcp` URL in `src/mcp-config.ts` (`MCP_SERVER_URL`) — the app's
  MCP guide then shows the live link — and connect claude.ai (web + phone) and ChatGPT; tune `VFX_SYNTECH_MAX_*`.
- Try the real installs on the operator's Mac (Claude Desktop `.mcpb`, Claude Code plugin) and Windows.
- The plugin marketplace points at this repository, which holds the whole product: the operator decides about its visibility.
  Never publish the Docker image either: it contains the effects.
- Optional: GPU Chromium on the server (renders are ~1 fps on CPU at 1080p; painting is much slower).
- Optional: warm temporal effects before `from` (blob_tracker starts ~1 s late in a window).
