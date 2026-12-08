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

## 2. Tools, resources, prompts

Tools: `list_effects`, `get_effect`, `list_media`, `analyze_audio`, `preview_frame` (image in chat), `render_image`
(png · jpeg · pdf, true alpha), `render_video` (background job, MP4 at source fps, source audio; photo → MP4),
`get_job`, `list_jobs`, `cancel_job`, `save_preset`, `list_presets`, `get_preset`, `delete_preset`; http only:
`create_upload_link`. Resources: `syntech://guide`, `syntech://effects/{id}`. Prompts: `direct_music_video`,
`beat_synced_look`. Exports keep the app's rule: long side ≥ 1920 px.

## 3. Files

```
mcp/bin/launch.mjs          zero-dependency launcher: Node check, first-run `npm ci --ignore-scripts` + build (stderr only), --roots, --setup
mcp/src/index.ts            entry: stdio | http | doctor | invite …
mcp/src/config.ts           every VFX_SYNTECH_* variable, safe defaults, validation
mcp/src/server.ts           buildServer(deps, owner): registers the tools for ONE owner ('local' or the OAuth subject)
mcp/src/tools/*.ts          one file per tool family; common.ts = schemas, safe() error wrapper, chain resolution
mcp/src/engine/engine.ts    RenderEngine (browser lifecycle, per-job context, route allowlist) + EngineJob
mcp/src/engine/jobs.ts      background jobs per owner (ids job_<12>), wait/cancel/limits
mcp/src/security/paths.ts   root allowlist, realpath, hidden segments, O_EXCL|O_NOFOLLOW output files
mcp/src/media/{sniff,store}.ts  magic-byte sniffing; MediaStore interface + LocalMediaStore
mcp/src/http/*.ts           server (routing, Host/Origin, bearer, limits), oauth (AS), clients (DCR/CIMD/SSRF-safe fetch),
                            store (oauth.json), remoteStore (uploads/renders per owner, signed URLs), uploads, pages, admin (invites)
mcp/runner/                 index.html + runner.js (MCPRunner) + beatgrid.js (built from src/lab/beatgrid.ts by scripts/build-runner.mjs)
mcp/catalog/params.json     every parameter of the ten effects (scripts/gen-catalog.ts reads the effect HTMLs) + guide.md
mcp/skills/vfx-syntech/     the director skill (SKILL.md + references/looks.md, workflow.md)
mcp/mcpb/manifest.json      Claude Desktop extension; scripts/pack.mjs builds build/vfx-syntech-<v>.mcpb (copies public/effects)
mcp/gemini-extension.json + GEMINI.md   Gemini CLI extension
.claude-plugin/             Claude Code plugin + marketplace (source = repo root, skill + MCP server + SessionStart setup hook)
mcp/Dockerfile, .dockerignore           remote image (build context = repo root)
mcp/README.md (IT), docs/clients.md (IT), SECURITY.md   user docs + threat model
mcp/test/*.test.ts          security, OAuth, uploads, HTTP harness (node:test)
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
an allowlist (realpath, no hidden segments, magic bytes, no existence oracle); outputs never overwrite; Chromium
per-job context on a virtual origin with every other request aborted; remote = OAuth 2.1 (PKCE S256, DCR, CIMD
with SSRF-safe fetch, rotation, revocation), owner passphrase or invites, per-owner isolation, one-time upload
links (token in the fragment), signed downloads, rate limits, strict headers, hashed secrets, redacted logs.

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

Not verified here: Docker build (no daemon), Windows launcher, real installs in Claude Desktop / claude.ai /
ChatGPT / Cursor / Codex (their exact config formats are documented in `mcp/docs/clients.md`).

## 8. Next

- Try the real installs on the operator's Mac (Claude Desktop `.mcpb`, Claude Code plugin) and Windows.
- Deploy the remote image behind TLS and connect claude.ai + ChatGPT; tune `VFX_SYNTECH_MAX_*` on real hardware.
- Optional: GPU Chromium on the server (renders are ~1 fps on CPU at 1080p).
- Optional: cue timelines (the Lab's §9.15) as a `render_video` argument, now that `analyze_audio` gives the grid.
