# 03 — SHELL FUNCTIONAL SPEC

This is the operator's (founder's) exact intended behavior. Where the current
code differs, THIS SPEC WINS. Anything not covered here: keep current behavior.

## 1. Layout (already in place — do not restructure)

- **Top bar**: status left, "VFX Syntech / Created by State" wordmark centered,
  session clock right.
  Next to the day/night toggle: the hero fullscreen button (YouTube-style
  corner icons); in fullscreen a matching exit button sits bottom-right of the
  hero, Esc also exits.
  Next to fullscreen: the **MCP** label (2026-12-08, same colour and size as
  the two icons, uppercase, light weight (`font-light`), `data-testid="top-mcp"`). It opens the MCP guide
  (`src/components/McpGuide.tsx`): a black dialog with white text in BOTH
  themes — 1 the server link with one-click Copy, 2 the steps for every AI all
  visible at once, no tabs (Claude first and once: website + phone + desktop
  app share one connector; then ChatGPT, Gemini, Claude Code, Cursor, VS Code)
  with the things to click shown as chips, 3 the personal access code the buyer
  receives with the app (no free trial), 4 how to use it.
  The link is `MCP_SERVER_URL` in `src/mcp-config.ts` (one place; only an
  https URL counts): empty = "Coming soon" and the URL copy buttons disabled.
  Esc / ✕ / backdrop close it. Check: `tools/verify/verify-mcp-guide.cjs`.
- **Node graph** (NodalComposition): click selects an effect node, Delete /
  Backspace removes it, Esc / click elsewhere deselects, double-click opens the
  Lab, the ✕ still removes.
- **Left sidebar**: nav = Home (its icon IS the app logo — no separate logo
  above it, 2026-10-10), Save, Projects,
  Lab; below the divider, the GEMINI label and the three Gemini modes
  (Art Dir, Agent, Optimizer) — locked until a key is active (§9).
- **Center hero**: on launch, the animated brain graph (`VfxCanvas`) — the
  app's "second brain": VFX SYNTECH core firing neural connections to every
  effect. The graph IS the app (operator, 2026-10-22): the core sits in the middle and
  **every** effect in `modules` (all 10, A → Z) is a hub on an ellipse around it, with
  its own satellite cluster; nodes, clusters and labels shrink as the hub count grows
  so the whole constellation always fits. This space is where the video/effect appears while working.
  Dragging one hub onto another links them into the chain (bright persistent
  links are drawn); the graph shows **no chain overlay/HUD** (no "CHAIN … Open
  Lab / Clear" bar — operator request 2026-10-11). Open the Lab from the left
  bar; clear/edit the chain in the node graph panel.
- **Below the hero**: the node graph panel (`NodalComposition`) — this IS the
  Lab's wiring surface — plus the Gemini panel (`AiDirector`, §9) beside
  it.
- **Right sidebar**: the effects library (10 cards since 2026-10-22; artwork images arrive
  later).

## 2. Single-effect mode

- Clicking an effect card on the right (or its hub on the brain graph) opens
  that effect's standalone HTML **in the hero space** (iframe via
  `EffectHost`). It fills the section; the shell chrome stays around it.
- **One effect at a time.** Applying multiple effects simultaneously is
  exclusively a Lab capability.
- **Home** returns to the brain graph view. Unsaved parameter changes in the
  effect are lost — this is intended, no blocking "are you sure" dialogs.
  One exception (2026-12-23): while an export or a recording runs in the effect
  (`EffectHost.busy()` → the iframe's `__synExportBusy`), leaving it asks first,
  because the file would be lost. The Lab never asks: it goes on exporting while
  hidden.
- Re-opening an effect restores its **saved** settings (see §4), not the
  abandoned ones.

## 3. Lab activation model

- The Lab nav button (testid still `nav-ailab`, label **Lab**) toggles the Lab:
  click → the Lab takes the hero opening and the button turns violet
  (`--syn-accent`); click again → the Lab is hidden. The button is lit only
  while the Lab is on screen.
- **Home leaves the Lab too** (and any open effect, and the Gemini mode);
  opening an effect from the library also covers it. In every case the Lab is
  only **hidden, never unmounted**: once opened it stays mounted for the
  session, so its chain, every node's settings, source, audio — and the
  Gemini panel's handle on it — survive. Hidden means laid out but invisible
  (`invisible`, z-index −1, no pointer events), **never `display:none`**:
  with `display:none` Chromium froze the effect iframes and a plain evaluate
  on the page took 663 s.
- **The media follow the visibility.** On hide the INPUT video and a playing
  Track are parked (paused) and come back playing on show (only what was
  playing); Clip audio is the video's own sound, so it goes silent with it.
  The webcam and the mic are switched off on hide and stay off on show. A
  running Master export or a Gemini capture already in flight plays the media
  for its window. Hidden, every node's rendering is **paused** through its
  frame budget (§3.1, `SynLab.setFrameBudget(0)`); an export or a Gemini
  capture runs them at 30 fps for its window.

### 3.1 LAB v2 — a chain of the real effects (operator decision 2026-10-28)

> **Layout superseded by §3.2 (LAB v3, 2026-11-19)**: no tabs, no command bar,
> the iframes live in the right column. The chain plumbing, link status,
> bypass and presets below still hold.

Every Lab node **is** the standalone effect page (`/effects/<id>/index.html`,
`labFrameSrc(id)` in `src/effects-registry.ts`) in a same-origin iframe, with
its whole interface — top bar, frame, every panel section — identical to
opening it alone. All ten effects are available as nodes. The chain is
INPUT → effect 1 → … → OUTPUT: each hop is the previous node's
`SynLab.captureStream()` fed to the next node's `SynLab.setVideoStream()`
(an external source, never treated as a webcam: no mirror). See §5.2 for the
effect side.

- **Stage** (`lab-stage`): one iframe per wired node (`lab-frame-<id>`), all
  stacked in the same rect; the selected tab is on top and takes the pointer,
  the others stay laid out underneath (rendering as the frame budget says). Iframes keep a stable DOM order
  (moving one would reload it), so re-ordering in the node graph only
  re-plumbs the streams. A node whose SynLab link does not come up is
  bypassed, and after 15 s the status line says "<EFFECT>: Lab link not
  available" (`chain-link-missing`). The plumbing (`replumb`) compares stream
  identities only and runs on every event plus a short poll.
- **LAB strip**: tabs `INPUT · <effect 1> · … · OUTPUT` (`lab-tab-input`,
  `lab-tab-<id>` with `data-link` = loading / ready / missing,
  `lab-tab-output`). INPUT shows the source (`lab-layer-input`:
  `lab-input-video` / `lab-input-photo` / `lab-input-cam`); OUTPUT shows the
  last node's stream (`lab-layer-output`, `lab-output-video`). The commands:
  Video / Photo (`chain-file`), Webcam (`lab-webcam`), Mic (`audio-toggle`),
  Track (`audio-file-btn` / `audio-file`, with `audio-playpause`,
  `audio-seek`, `audio-track-name`), Clip (`audio-clip`), Preset (popover:
  `preset-toggle`, `preset-pop`, `preset-name`, `preset-save`,
  `preset-load-<name>`, `preset-del-<name>`), Master MP4 (`chain-master`,
  `chain-export-msg`). Status: `chain-fps` (OUTPUT fps), `chain-input`,
  `chain-audio`, `chain-route`, `chain-link-<id>`, `chain-note`,
  `chain-error`, the meters `audio-bass/loud/treble/bpm`. An empty chain shows
  "Add effects with + Add Node in the node graph" (`chain-empty`).
- **INPUT** is shell-owned: a video file → the video track of the element's
  `captureStream()`; a photo → a canvas redrawn every 100 ms (long side
  ≤ 1920); the webcam → its `getUserMedia` stream, not mirrored (stopping it
  falls back to the loaded file). No source → `setVideoStream(null)`. When a
  clip ends with loop off (Chromium ends the captured tracks) Play, a seek or
  the poll re-captures it.
- **Transport** (`lab-transport`, Blob Reveal's bar): ▶ / ▮▮ (`lab-play`),
  time (`lab-time`), scrub (`lab-scrub`), ⟳ LOOP (`lab-loop`); shown for a
  video INPUT. Pause also pauses a playing Track.
- **Audio**: `AudioEngine` stays the Lab's audio owner (clip / Track / mic,
  meter tap, BPM). A video INPUT **turns Clip on by itself** (unless Track or
  Mic is on): the operator hears the clip at once. Clip taps the INPUT
  `<video>` and unmutes it (Chromium 128 captures a muted element as
  silence — the 0.11.0 `startClip` fix); the sound plays once, from the
  element, and the effects get `AudioEngine.getOutputStream()` through every
  node's `SynLab.setAudioStream()` (their own analysers, never to the
  speakers). The sidebar meter reads `AudioEngine.meterTap()` as before.
- **Saved settings**: a node opens with the preset's settings; else with its
  own panel as it was when it last left the chain in this session, unless the
  standalone effect was saved after that; else with
  `syntech.effectSettings.<id>`. QUADTREE / TIME MACHINE restore a standalone session video
  ~600 ms after load: if a node reports `state().external === false` within
  4 s of its link, it is re-fed the Lab stream once; a source the operator
  picks inside the effect later is respected.
- **Presets v2** (`src/lab/presets.ts`): `{ v: 2, name, chain, settings:
  { <id>: SynLab.getSettings() }, savedAt }` — the exact standalone save
  format per node. Old v1 presets (SynEngine params) load their chain order
  only and say "old preset: chain loaded — effect settings not restored".
  Saving under a name already used asks REPLACE / CANCEL in the pane. A failed
  write says "Not saved" and keeps the name. A damaged list is copied to
  `syntech.chainPresets.damaged` before the first write.
- **An offline export owns the source and the chain** (2026-12-24): any change,
  from the Lab, Home, Projects or the Gemini panel, is refused with "Export
  running: stop it first" and the shell is put back. STOP always answers; a
  node whose page closes or reloads ends the export with its name. The sliders
  inside the node panels stay usable. Realtime takes refuse nothing.
- **Master export** (`src/lab/record.ts`): realtime — rewind, play once to
  the end, record the OUTPUT through a fixed-size canvas plus the Lab audio
  (a dropped Clip is re-tapped first). 1920 px wide when the chain output is
  ≥ 1600 px, otherwise native size; the message names both. A photo or the
  webcam records a fixed 10 s take. MP4 (H.264 + AAC) when the browser can
  record it, otherwise WebM (Electron 32 / Chromium 128 cannot record MP4
  with audio, so the desktop file is WebM whenever there is sound). STOP
  cancels.
- **Gemini `LabHandle`** on top of SynLab: keys `<ModuleId>.<SynLab key>`,
  hint = the panel section, `locked` = adapter-locked or §9.13's lists,
  `options` for enums; `applyPlan` applies floors, snaps to the step, records
  the undo values, reports routes as skipped, and refuses during an export.
  OUTPUT stills come from the OUTPUT `<video>`.
- **Frame budget** (2026-11-05, the "LAB lags with several nodes" fix): the
  node iframes are same-origin, so every effect's render loop shares the
  shell's main thread (and a 120 Hz display would run each at 120 fps). The
  shell sets each node's `SynLab.setFrameBudget()` from one function
  (`applyBudgets`, called by the plumbing, visibility, tab, export and Gemini
  hold changes): a Master export or a Gemini capture hold → every node at
  `LAB_FPS` = 30 (the Master records the OUTPUT at 30 fps); Lab hidden → every
  node 0 (paused); OUTPUT tab → every node at 30; effect tab k → nodes 1..k at
  30, every node after k at 0 (it feeds nothing on screen); INPUT tab → every
  node 0 (INPUT shows the source only). When exactly one node renders and
  nothing holds the Lab, it runs native (`null`) instead of 30. While the
  OUTPUT is paused the FPS pill reads `–`. A capture or export that raises a
  paused node first waits for fresh OUTPUT frames (`awaitFreshOutput`:
  chain length + 1 frames, bounded), so it never grabs the paused frame; the
  Gemini performance check uses `LabHandle.measureFps()` (held live, ~1.1 s)
  against `ChainState.fpsCap` (30, ok at ≥ 27). Paused means the effect's rendering only: its media and audio keep
  playing. A single effect (opened alone or in EffectHost) never gets a budget
  and runs at the native rate.
- **Order and bypass live in the node graph only**. More than five effect
  nodes lay out in two columns.
- Projects → a saved chain opens the Lab and loads that preset, whether the
  Lab was never opened, is hidden, or is on screen.
- `?labdebug` exposes `window.__synLabDebug` (tests only).

### 3.2 LAB v3 — the Lab IS an effect screen, with several effects (operator, 2026-11-19)

Operator: *"se seleziono la modalità LAB … devo avere la stessa identica
schermata che vedo se seleziono un effetto … la sezione LAB serve per avere
nella stessa schermata due effetti in contemporanea"*. Approved on three
mockup rounds (screenshots before any code). Supersedes the §3.1 layout.

- **Removed**: the Lab command bar (VIDEO / PHOTO / WEBCAM / MIC / TRACK /
  CLIP / PRESET / MASTER, INPUT and AUDIO pills, meters, BPM, FPS) and the
  tabs `INPUT · <effects> · OUTPUT`.
- **Top bar** (shell-rendered, the effects' syn-chrome look): `.logo`
  (`lab-title`) = the chain's display names in **alphabetical order** joined
  by " · " (e.g. "ANALOG · ANAMORPHIC") · INPUT pill (source name / NONE) ·
  ENGINE pill · work timer · FPS (0 with no source).
- **Stage** (`lab-stage`): the chain OUTPUT in the effects' animated frame;
  with no source the effects' drop overlay (SOURCE · IMAGE — VIDEO — WEBCAM),
  drag & drop or click loads the chain input. Under it the transport
  (`lab-transport`: PAUSE · time · scrub · Gemini cue lane · CUE AUTO · LOOP).
  **LOOP is identical to PAUSE** (no outline); ON only changes the text
  colour (night `#e8c000`, day the effects' day accent) — same rule in the
  effects' own timeline (`syn-extras.js`).
- **Right column** (296 px, one scroll), top to bottom:
  1. **SOURCE** (`lab-block-source`): only 6 buttons, no text — IMAGE ·
     VIDEO · WEBCAM / CLIP · MIC · TRACK. It feeds the whole chain.
  2. **One block per node, alphabetical** (display only — the image runs in
     the node graph's order, operator decision): header = the name only (no
     number), yellow (`--syn-fx-amber`) on **black**, an animated **LED
     outline** cycling `--syn-led-1..4` (violet → cyan → pink → amber); all
     node blocks **collapsed** when the Lab opens. Open → the node's REAL
     effect panel (its iframe in panel-only mode, §5.2 `setLayout`), every
     section working as standalone, **its own Source section removed**.
  3. **LABORATORY** (`lab-block-laboratory`): exactly 4 buttons, no
     captions: SAVE VFX CHAIN TO PROJECTS · OPEN VFX CHAIN FROM PROJECTS ·
     RESET VFX CHAIN (`lab-reset`: every node back to the settings it booted
     with; removes the cue timeline) · EXPORT VFX CHAIN (`chain-master`, the
     Master export of the whole chain; no dot).
  SOURCE and LABORATORY start open.
- **Collapse** = a 0-px `overflow:hidden` clip; a node iframe is never
  `display:none` and never moved in the DOM (blocks render A→Z, so a
  re-order only re-plumbs). Each iframe's viewport is ≥ 2400 px (800-px
  steps) and the clip follows the panel height the effect posts
  (`syn:lab-panel`), so opening a section never resizes the effect's window.
  The off-screen canvas area keeps the stage's size (the Master export
  enlarges it through `setLayout`).
- **Frame budget**: there is only one view (the OUTPUT): Lab visible → every
  node at 30 fps (native with a single node), hidden → paused, export /
  Gemini capture → as before.
- Test ids: `lab-title`, `lab-block-<source|laboratory|<id>>`,
  `lab-block-head-<…>` (node heads carry `data-link` loading / ready /
  missing), `lab-reset`; kept: `chain-file`, `lab-webcam`, `audio-clip`,
  `audio-toggle` (MIC), `audio-file-btn` (TRACK), `preset-*`, `chain-master`,
  `chain-export-msg`, `chain-input`, `lab-stage`, `lab-output-video`,
  `lab-transport`, `lab-play`, `lab-scrub`, `lab-loop`, `cue-*`,
  `chain-empty`, `lab-frame-<id>`.

## 4. Save semantics (operator decision: settings/presets only)

- **Save, in single-effect mode** = persist that effect's current parameter
  settings (localStorage key `syntech.effectSettings.<moduleId>`), via the
  bridge (§5). A brief "Saved" flash on the nav button confirms it. No video
  export here — exporting stays inside each effect's own UI, and chain export
  belongs to the Lab's Master MP4 (later phase).
- **Save, with the Lab on screen** = opens SAVE VFX CHAIN TO PROJECTS with
  the name field focused, and writes nothing by itself (2026-12-24).
- **Save, on Home** = the session snapshot.
- **Projects** lists saved chain presets (existing behavior; keep).

## 5. Shell ⇄ effect bridge (permitted edit #1 to effect HTMLs)

The ten standalone HTMLs are ground truth and must keep working when opened
directly as plain files. To support settings save/restore, each HTML gets one
clearly delimited, additive script block appended before `</body>`:

```
<!-- SYNTECH-BRIDGE-START (shell integration; standalone-safe) -->
<script> /* postMessage bridge */ </script>
<!-- SYNTECH-BRIDGE-END -->
```

Contract (window.postMessage, both directions, `{ type, payload }`):

| Direction | type | payload | Behavior |
|---|---|---|---|
| shell → effect | `syn:get-settings` | — | Effect replies with `syn:settings` |
| effect → shell | `syn:settings` | `{ [paramKey]: value }` | Snapshot of current UI parameter values |
| shell → effect | `syn:apply-settings` | `{ [paramKey]: value }` | Effect applies values to its controls (and re-renders) |
| effect → shell | `syn:ready` | `{ id }` | Fired on load; shell then applies saved settings if any |

Rules:
- The bridge reads/writes the effect's existing controls (sliders, toggles) by
  their existing DOM ids — it must not duplicate state or alter visuals.
- If the effect is opened standalone (no parent), the bridge stays silent.
- It listens only to the window that hosts it (`ev.source === window.parent`),
  and applies only the controls it knows: a payload is not a list of buttons
  to press.
- `EffectHost` gains the shell side: on `syn:ready` apply
  `syntech.effectSettings.<id>`; on nav Save send `syn:get-settings` and
  persist the reply.

### 5.1 Shared chrome (operator request 2026-10-11 — second permitted edit)

*"Gli effetti devono avere tutti l'estetica UI non simile, ma identica"* — the
top bar, the video frame and the right panel of every effect are **Bokeh's**,
pixel for pixel. Bokeh (`public/effects/bokeh/index.html`) is the reference
look; its chrome CSS is copied verbatim into
`public/effects/shared/syn-chrome.css`, and `shared/syn-chrome.js` keeps each
section line (`.sec-mark`) lit in sync with its title. The other four effects
link both inside a delimited `SYNTECH-UNIFORM` block (plus a per-effect
`<style id="syntech-uniform">` that only neutralises leftovers of their old
chrome). Contract every effect follows:

- **Top bar**: name · one separator · `INPUT` pill · `ENGINE` pill ·
  **work timer** `DD:HH:MM:SS` (in place of the old video timecode) · `FPS`.
  Anything else moves into Info. FPS is the real render rate while a source is
  active and **0 with no source** (like Bokeh).
- **Work timers** (operator request 2026-10-11, second round): two separate
  timers. The app's `SESSION` timer (top bar of the shell) starts when the app
  opens; each effect has its own (`public/effects/shared/syn-extras.js`) that
  starts when the effect opens. Both count only while the app window is
  visible **and** focused (focus inside an effect iframe counts) — using other
  apps pauses them; an effect's timer also pauses while the effect is not on
  screen. They live in `sessionStorage` (`syntech.timer.app`,
  `syntech.timer.fx.<ModuleId>`): leaving and reopening an effect, or reloading,
  keeps the value; closing the app (the tab) resets them.
- **Sources**: exactly Bokeh's — `IMAGE · VIDEO · WEBCAM`, in this order, in
  the drop overlay and in Source. The external-camera source (`#src-camera`)
  and the `Camera` section that served it (`#sec-cam-ctrl`) are hidden by
  `shared/syn-chrome.css` (kept in the DOM: the effects' JS binds to them).
- **Timeline**: Blob Reveal's transport bar (▶ PLAY / ▮▮ PAUSE · time · scrub
  track · duration · ⟳ LOOP) under the video in all five. Blob Reveal keeps
  its own `#transport` with its own visibility rule (it appears with the first
  video and stays); the other four get the same bar from
  `shared/syn-extras.js`, shown only while a video **file** is the source
  (Blob Tracker's C camera shortcut is disabled with the source; its old
  ■ ▶ `#tl-bar` is hidden). Play/loop go through each effect's own functions,
  so its Source-section LEDs stay in sync.
- **Frame**: centred `#canvas-wrap` (area − 24 px) with `#frame-outline`, the
  amber corner brackets and Bokeh's drop overlay (name, sources, SOURCE). 16:9
  like Bokeh; blob reveal keeps following the source aspect (16:9 when empty).
- **Panel**: 296 px on the right at every size (no responsive stacking — the
  app shows effects in a ~722×396 frame); every section closed at load except
  **Info** (last, open, Bokeh's 2-column grid + "<NAME> — by STATE").
- **Day theme** (operator request 2026-10-28): the shell's day/night toggle
  reaches every effect iframe (the single-effect `EffectHost` and every Lab
  node). The `<iframe>` carries `data-syn-theme="day" | "night"`, kept in sync,
  and the shell posts `{type:'syn:theme', payload:{mode}}` on load and on
  every change. Inside the effect, `shared/syn-chrome.js` (Bokeh, which has no
  syn-chrome: `shared/syn-extras.js`) reads `frameElement.dataset.synTheme` at
  boot, observes it and listens for `syn:theme`, and sets
  `html[data-syn-theme]` plus `html[data-syn-fx=<ModuleId>]`. The day rules
  live in `shared/syn-chrome.css` under `html[data-syn-theme="day"]` (and the
  transport / timer rules in `syn-extras.js`): the black of the chrome — top
  bar, panel, sections, frame surround, transport, drop overlay, buttons —
  turns white / light with dark text, on all ten effects. The picture itself
  is never recoloured; night is exactly the old look. An effect opened alone
  (no frame, no message) stays night.
- Changing the look means changing Bokeh **and** `shared/syn-chrome.css`
  together. Verified with the computed-style audit described in STATE.md
  (2026-10-11 evening).

### 5.2 The Lab link — `SYNTECH-LAB` (operator decision 2026-10-28 — third permitted edit)

*"Ogni nodo del LAB sia l'effetto vero … serve un ingresso 'stream esterno' negli
effetti tramite bridge additivo e delimitato, senza farlo trattare come webcam:
niente specchio."* Every effect HTML carries one more delimited block, right
after `SYNTECH-BRIDGE-END`:

```
<!-- SYNTECH-LAB-START (Lab chain adapter; standalone-safe) -->
<script src="../shared/syn-lab.js"></script>
<script> SynLab.register({ …this effect's adapter… }) </script>
<!-- SYNTECH-LAB-END -->
```

plus one line in its `SYNTECH-BRIDGE` block exposing the bridge's own
`collect` / `apply` as `window.__synBridge` (so Lab presets use the exact
standalone save format). Where an existing function had to learn about the
external source (e.g. skip the webcam mirror), the hook is a few lines marked
`/* SYNTECH-LAB */`. The API (`window.SynLab`, read synchronously by the shell,
same origin) is specified in 02-ARCHITECTURE "One rendering world". Rules:

- Nothing changes until the shell calls SynLab: opened alone, or as a single
  effect in the shell, the effect behaves exactly as before.
- `setVideoStream(stream)` = a video source that is not the webcam: no mirror,
  the INPUT pill reads `LAB`, the effect's own timeline stays hidden (the Lab
  has the transport). `null` = no source, as at boot. The effect never stops
  the shell's tracks. Picking a file / webcam in the effect's own Source
  section still works and wins.
- `setAudioStream(stream)` = the Lab's music into the effect's own analyser,
  reactivity on as its audio control would turn it on, never to the speakers.
- `params()` lists the look controls of the panel (never Source / Export /
  Info / Camera), grouped by panel section; `setParam` fires the same events a
  user gesture does.
- `setFrameBudget(fps)` (2026-11-05): `null` / `undefined` = native (the
  default; standalone never calls it), `0` = paused, `> 0` = the effect's
  `requestAnimationFrame` callbacks capped at that rate. `syn-lab.js` gates
  `window.requestAnimationFrame` / `cancelAnimationFrame` of the iframe,
  installed on the shell's first `outputCanvas()` / `captureStream()` /
  non-native budget call (a pure pass-through while native), before an
  adapter wraps rAF itself (POINTCLOUD / PAINTING copy the WebGL canvas right
  after the engine's frame). Under a cap queued callbacks fire together, in
  order, with the real timestamp, once the interval has elapsed; paused they
  are held (never dropped) and resume when the budget is raised; cancel
  cancels a held one. `kit.compositor` follows it (paused, it neither redraws nor copies). Not gated: `setInterval` /
  `setTimeout` loops (the effects' motion meters, UI refreshes) and
  `requestVideoFrameCallback` counters. `state().budget` reports it.
- `setLayout('panel'|'standalone', {width, height})` (LAB v3, 2026-11-19),
  `layout()`, `panelHeight()`: panel mode = one injected stylesheet +
  `html[data-syn-layout="panel"]`; only `#panel` shows, full width, natural
  height; topbar / own timelines / `#canvas-area` move off-screen but stay laid
  out (`#canvas-area` at the explicit size, so the render size never drops);
  the `.section` whose `.sec-title` is "Source" is hidden (all 10 match). A
  layout change dispatches `resize`. `?synlayout=panel` applies it before the
  first paint. In panel mode a ResizeObserver posts `{type:'syn:lab-panel',
  payload:{id,h}}` to the parent. Standalone / EffectHost: nothing runs
  without the flag or a call.

### 5.3 Offline MP4 render — `SYNTECH-EXPORT` (operator request 2026-11-22 — fourth permitted edit)

*"Un export mp4 il più lossless possibile, come Premiere … se carico un video da 30 fps,
da 24 fps sembra che scenda a 15."* Design and reasons: `10-EXPORT-MASTER.md`. An effect
that supports it carries one more delimited block, right after `SYNTECH-LAB-END`:

```
<!-- SYNTECH-EXPORT-START (offline MP4 render; standalone-safe) -->
<script src="../shared/syn-export.js"></script>
<script> …adapter: getFrame(i, t) + the RENDER MP4 control… </script>
<!-- SYNTECH-EXPORT-END -->
```

plus its controls inside the effect's own Export section (wrapped in `<!-- SYNTECH-EXPORT -->`
comments) and one-line hooks marked `/* SYNTECH-EXPORT */` where the render loop must learn
about the export (deterministic clock `t = i/fps`, live loop paused, full source resolution).
Rules:

- **RENDER MP4** works on a loaded video file only: the source is read frame by frame
  (seek → effect draws that frame → encoder), so the file has exactly the
  source's frame count, frame rate (read from the MP4/MOV container) and resolution
  (desqueeze / letterbox crop applied), never fewer frames because the machine is slow.
- Quality = the EXPORT panel's QUALITY 0–100 (`13-EXPORT-PANEL.md`), default 100. **80–100: the app's
  own H.264 encoder at a fixed quality** (`15-EXPORT-LOSSLESS.md`), keyframe every second. Below 80, over
  4K, or where it cannot run: WebCodecs at a bitrate, H.264 → HEVC → AV1 → VP9, reported.
  Audio = the source file's own AAC packets copied losslessly (MP4/MOV); otherwise decoded and
  re-encoded AAC 320 kbps (Opus fallback, reported). Colour: BT.709 limited range, tagged.
- Saved through the browser's "Save as" stream when available (no RAM ceiling), else a
  download. STOP saves nothing. The live preview, REC (still the realtime recorder for
  webcam / camera / image), the Lab adapter and the bridge are unchanged.
- Engine: `public/effects/shared/syn-export.js` (`window.SynExport`), shared by every
  effect that adopts it. **All ten effects carry the block** (2026-11-23). REC with a
  video file runs the offline render; REC with a live source records MP4 through
  `SynExport.recordLive`; no WebM path is reachable in any effect. Pixel-sized look values
  (stroke widths, kernels, bloom radii, dot sizes) keep their preview footprint at native
  resolution, so the file looks like the preview, only sharper. Per-frame temporal state
  (feedback, datamosh, trails) runs k = max(1, round(60/fps)) passes per output frame so it
  matches the ≈60 Hz preview; TIME MACHINE instead caches one native layer per source frame
  and scales its offsets by fps/60. Audio-reactive effects read `SynExport.offlineAnalyser`
  (the file's music) during a render.


**Added 2026-11-24 (`11-EXPORT-STILLS-LAB.md`) — same block, same rules:** the block also defines
`window.SynFx {outSize, begin, frame, end}` (the effect as a function of a GIVEN picture at native
resolution: `still` = the photo export, `lab` = one node of the Lab's offline chain) and loads
`../shared/syn-still.js`, whose `SynStill.attach` adds the **PNG · JPEG · PDF** row under RENDER MP4
(native size, PNG/PDF lossless with the photo's own alpha, JPEG q 1.0 4:4:4). The Lab's EXPORT VFX CHAIN
with a video input renders the chain frame by frame through every node's `SynFx` (`src/lab/offline.ts`).

### 5.4 Live preview quality — `SYNTECH-PREVIEW` (operator request 2026-11-26 — fifth permitted edit)

*"Il mio video, oltre a perdere di qualità visiva sgranandosi, va anche a scatti … come Premiere: non deve
perdere di qualità, non deve perdere FPS."* Operator decision: preview resolution **automatic** (Premiere's
"Auto": as sharp as the screen shows, never above the source). Design, causes and acceptance:
`12-PREVIEW-QUALITY.md`. An effect carries one more delimited block, right after `SYNTECH-EXPORT-END`:

```
<!-- SYNTECH-PREVIEW-START (live preview quality — docs/workflow/12-PREVIEW-QUALITY.md; standalone-safe) -->
<script src="../shared/syn-view.js"></script>
<script> …adapter: preview size, new-frame upload gate, capRefresh… </script>
<!-- SYNTECH-PREVIEW-END -->
```

plus one-line hooks marked `/* SYNTECH-PREVIEW */` where the effect's code must ask for the preview size or
the upload gate (also allowed inside its SYNTECH-EXPORT / SYNTECH-LAB blocks, e.g. exposing a closure sizer
or making a post-export restore use the current preview size). Rules:

- **Resolution** = `SynView.size(source, visible area)` (`public/effects/shared/syn-view.js`): the source
  aspect fitted into the area the picture occupies × `devicePixelRatio`, never above the source, shrunk only
  if the GPU cannot draw it. It reuses the effect's own native-size machinery from its SYNTECH-EXPORT block
  (same FBOs, same pixel-footprint compensation), so the preview looks like the export, only sharper; the
  frame follows the source aspect (a 9:16 clip stays 9:16). No source → the effect's old default size.
  Never re-sized during an export / SynFx / live REC; afterwards back to the current preview size. Live REC
  never records smaller than before. PAINTING and POINTCLOUD keep their resolution (already screen × DPR).
- **New-frame gate**: the video is uploaded to the GPU only when a new frame was presented
  (`SynView.frames`, `requestVideoFrameCallback`), once while paused, always while an export / SynFx draws;
  the effect's own drawing (time-animated looks) keeps running every tick.
- **Refresh cap**: `SynView.capRefresh()` — on displays faster than ~75 Hz the page draws every n-th vsync
  (120 Hz → 60, 144 → 72) unless the video is faster; a pass-through at 60 Hz. It sits under SynLab's gate.
- The Lab: multi-node chains run at the source's frame rate (not a fixed 30) and every node's gate fires on
  the same absolute time slots (`syn-lab.js`), so the nodes draw in the same vsync.

## 6. Node graph spec (INPUT → effects → OUTPUT)

- **Nodes**: INPUT (the loaded source video, with audio — or a still photo,
  §9.11), one node per added effect, OUTPUT (the final composited video).
- **Ports ("holes")**: every effect node has one port on its **left (in)** and
  one on its **right (out)**. INPUT has only a **right** port. OUTPUT has only
  a **left** port.
- **Add Node** (top-left of the panel) opens the effect list in **alphabetical
  order** — all ten since LAB v2 (2026-10-28): ANALOG, ANAMORPHIC, BLOB REVEAL,
  BLOB TRACKER, BOKEH, INVISIBLE, PAINTING, POINTCLOUD, QUADTREE, TIME MACHINE. Selecting
  one inserts its node between INPUT and OUTPUT.
- **Connecting**: press on a port, **drag** a wire to another node's port,
  release on the port → connected. (Current click-to-toggle ports must be
  upgraded to this drag interaction; the brain graph's hub-drag in `VfxCanvas`
  already proves the pattern.)
- **Disconnecting**: the inverse gesture — grab the wire at the port and drag
  it back to where it started, then release.
- **Ghosting rule**: an effect node NOT connected on **both** sides
  (input-side path and output-side path) renders at ~50% opacity, is excluded
  from processing, and its controls are inert until reconnected.
- **Chain order** = wiring order (INPUT → A → B → OUTPUT applies A then B).
  With N connected effects the video renders with all of them simultaneously
  in real time.
- Removing a node (✕) deletes it from the graph entirely.

## 7. Right sidebar (effects library)

- Cards show effect names now; each will get a cover image (assets phase).
  Alphabetical or curated order — keep current order until the assets phase,
  then match the artwork set.
- Clicking a card = single-effect mode (§2). Search box becomes functional in
  a later polish phase (filter by name); non-blocking until then.

## 8. Explicit non-goals for v1

- No user accounts, no server-side persistence, no collaborative editing.
- No mobile layout work (desktop browser is the target).
- ~~No new effects beyond the original five in the Lab~~ — superseded 2026-10-28 (LAB v2):
  all ten effects (the five originals plus INVISIBLE, TIME MACHINE, QUADTREE, POINTCLOUD,
  PAINTING) are Lab nodes, chainable from the node graph, the brain-graph hub drag,
  saved compositions and the Art Director's "Use" on a proposal (`isLabModule` = `MODULE_IDS`, all ten).

## 9. Gemini panel (Art Director · Agent · Optimizer)

The panel beside the node graph (`AiDirector`). The model is the operator's
choice, made in the panel (§9.14): default **`gemini-4-hydrogen` at effort
High** (operator, 2026-11-18 — "the best one, and free"); the server's
`GEMINI_MODEL` only sets the default when the panel sends none. The name is
just "Gemini" everywhere (header, rail). Gemini always receives real pixels
and/or audio — never just a filename. The wire format shared by panel and
server is `src/ai/contract.ts`. Panel chrome is English; everything Gemini
writes back (reads, proposals, summaries, findings) is in Italian.

### 9.1 Key: STANDBY → ACTIVE

- Header pill (`ai-status`): grey **STANDBY** (no key, checking, or
  rejected) → green **ACTIVE** only once a key has been validated.
- Until ACTIVE the panel body is the key form: a password field with
  show/hide (`ai-key-input`), **Connect** (`ai-key-submit`), and a link to
  the free key page (aistudio.google.com/apikey).
- Connect sends the typed key to OUR server (`POST /api/gemini/key`, header
  `x-gemini-key`), which validates it with one `models.get` — no tokens
  spent. Only a key Google accepts is stored (localStorage
  `syntech.geminiKey`); a rejected key stays in the field for correction and
  is never stored. The reason sits beside the label (`ai-key-error`): key
  rejected, model not available for this key, quota, server not reachable…
  A key with characters a header cannot carry (curly quote, non-ASCII space)
  is caught before sending ("copy it again").
- On every load the shell re-checks: `GET /api/gemini/status` (model, and
  whether a server key is usable by THIS browser), then validates the stored
  key, else the server key; with neither it stays STANDBY.
- The key travels only browser → our server, in that header: never in a URL,
  never in a log line, never from the browser to Google.
- ACTIVE card (operator-approved redesign, 2026-11-18): the SAME card as the
  key form — "API KEY" with **Forget key** (`ai-key-forget`, browser key
  only; "server key" otherwise) on the right, the key masked (last 4
  characters, eye to reveal; "key from server .env" for the server key), the
  AI Studio link under it — and in the place of Connect the **model button**
  (`ai-model-button`): the model's short name only ("HYDROGEN") + a chevron.
  It opens the picker (§9.14). The three role buttons are gone: roles are
  picked only in the left rail. The header icon is the original full-colour
  Gemini logo (`GeminiMark`, `public/assets/gemini.png`, operator 2026-12-07).
- **Forget key** also removes `syntech.geminiFiles` and says that clips
  already sent expire at Google within 48 hours.
- A role call that comes back `invalid_key` or `no_key` (key revoked
  mid-session) drops the panel back to STANDBY and locks the rail again.

### 9.2 Rail gating

- The three mode buttons under GEMINI (`nav-gemini-art_director`,
  `nav-gemini-agent`, `nav-gemini-optimizer`) are disabled until ACTIVE:
  dimmed, not-allowed cursor, tooltip "Paste your Gemini key in the Gemini
  panel to unlock". Leaving ACTIVE closes whatever mode was open.
- Once unlocked, a click toggles that mode; the panel header shows its name.

### 9.3 Server key fallback (this machine only)

- `GEMINI_API_KEY` in `.env.local` (or `.env`) lets this machine skip the
  paste. A pasted key always wins over it. **Only `npm run dev` and the desktop
  app lend it** (2026-12-23): the built server (`npm start`) keeps it to itself
  unless `GEMINI_KEY_LOCAL=1`, because behind a plain nginx every visitor looks
  like this machine's own browser.
- The server listens on this computer only. `HOST=0.0.0.0` opens it to the
  devices on the same Wi-Fi.
- It is used only for a browser on this machine talking to the server
  directly: a loopback socket (127.0.0.0/8, ::1), no relay header
  (`Forwarded`, `X-Forwarded-For`, `X-Forwarded-Host`, `X-Real-IP`) and a
  `Host` of `localhost`, `*.localhost` or a loopback address. A phone or
  laptop on the LAN opening `http://<ip>:3000`, a `.local` name, a name from
  `ALLOWED_HOSTS`, or anyone coming through a reverse proxy or tunnel on this
  machine gets `serverKey: false` from `/status` and must paste its own key —
  nobody else spends the operator's quota.
- `/api` answers only when the `Host` is `localhost`, `*.localhost`, an IP
  literal, a `*.local` mDNS name (the Mac's Bonjour name, from the iPad) or a
  name listed in `ALLOWED_HOSTS` (comma-separated; `.example.com` /
  `*.example.com` for a domain and its subdomains; `*` turns the check off) —
  the DNS-rebinding guard. Anything else gets 403 `bad_request` whose message
  names the fix ("add <name> to ALLOWED_HOSTS … or open the app by IP address,
  or at http://localhost:PORT"); the key form shows that message, and the
  server logs one `[host] refused …` line per refused name. In dev the same
  rule is Vite's `allowedHosts`, so the page and its API open on the same
  names.
- `/api` also refuses (403) a request sent by a page of another site
  (`Sec-Fetch-Site`, `Origin`). In the desktop app every request, pages
  included, must carry the secret of that launch (`x-syntech-app`).

### 9.4 The three roles (the operator's definitions)

- **Art Director** — the creative mind. Watches the source (a video with its
  music, a photo, or the webcam) and proposes which effects fit. Works
  everywhere: Home, an open effect, the Lab — always on the INPUT node's
  source (or the Lab's webcam).
- **Agent** — the operator. It sets the effects' own controls (their audio
  reaction included) so video, music and effect play together, and applies
  them. Since 2026-11-18 it may also CHANGE THE CHAIN (add / remove /
  reorder, 1–3 effects) and, on a video, write a beat-synced CUE TIMELINE
  (§9.15) — so "in base al beat e al video metti gli effetti" on a clip with
  no effects is a complete request. Long, structured requests (numbered
  points, timestamps, slang) are read whole (`INTENT_MAX` 4000 characters,
  multi-line field) and answered point by point. **Lab only.**
- **Optimizer** — the Agent's controller. Looks at the RESULT (a short output
  clip with its music, plus frames) and reports errors and improvements, each
  with a fix that can be applied. **Lab only.**

### 9.5 What each role sends (captured on demand)

Nothing samples in the background: frames, clips and signal windows are
captured on the button press, once, downscaled, and everything the capture
created is released before the request goes. Each tab shows a "Sends: …"
line saying exactly what will leave the machine (and, when a whole clip is
uploaded, that Google keeps it ~48h and a free key may use it to improve
Google's products).

| Role | Sends |
|---|---|
| Art Director | **Video ≤ 300 MB** (`MAX_UPLOAD_BYTES`) in an uploadable container: the whole file, uploaded once (`/api/gemini/upload` → Files API) and referenced by `fileUri` — Gemini sees the motion AND hears the music; reused from the upload cache (localStorage `syntech.geminiFiles`) while Google keeps it (~48h). **Larger, or MKV**: 12 sampled frames, no audio (the panel says so). **Photo**: 1 JPEG ≤ 1024 px. **Webcam** (Lab): 4 frames over ~2 s. In the Lab also 2 s of live signals and the current chain. Optional direction text (`ai-ad-intent`). |
| Agent | The source video whole (cached upload, or uploaded now when ≤ 300 MB; above that it is not sent and the panel says the song is missing); a SOURCE/OUTPUT frame pair; a **4 s OUTPUT clip with the music** when audio is on; 3 s of live signals; the chain table (enabled effects in render order; every parameter's range, base, route and flags; fps, resolution scale, source kind, audio mode, person-mask state); the art direction (§9.7) when chosen; optional intent (`ai-agent-intent`). In the iframe Lab the chain table lists, per node, every control `SynLab.params()` reports (key `<ModuleId>.<control key>`, label, panel section, type, range / step or the enum's options, current value, locked) — no routes. |
| Optimizer | A 4 s OUTPUT clip (with the music when audio is on, silent otherwise); a SOURCE/OUTPUT frame pair; 2 s of live signals; the chain table; the Lab's deterministic checks (performance, music — reactive effects with audio on or waiting for it, still source, person mask, output exposure — the output's mean luma against the source frame's, so an already dark night or club source is the footage, not a fault: "almost black" only when the output is ≤ 0.04 AND under half the source's, "blown out" by the mirrored rule); the Agent's last plan when that run is still in effect on this Lab, for this chain order (§9.8); the art direction when chosen; optional intent (`ai-opt-intent`, "What should it check? (optional)", next to Check output — when given it says what to look at and wins over the generic checks). |

Inline clips go with `videoMetadata.fps = 12` (`INLINE_VIDEO_FPS`) so a
flash can be checked against a kick; an uploaded source is sampled at 1 fps
(0.5 fps past 10 minutes). The chain table is read before any recording, so
the recording's own load never shows up as a performance problem.

### 9.6 What comes back

- **Art Director** (`ai-ad-run` → `ai-ad-result`): a read — subject,
  setting, mood, palette, motion, and music (energy, tempo feel, timestamped
  moments; null when nothing can be heard) — shown NOT as a card but as a
  second Art Director chat bubble (`ai-ad-lead`, same look as the intro
  bubble) in plain sentences without field labels, right after the user's
  prompt and before the proposals reply (`RoleTurn.lead`, kept in the role's
  sessionStorage history) — and 1–3 proposals, each a title,
  a chain of 1–3 effects in render order, why, and audioIdea. The server
  makes every chain renderable: valid ids (any of the ten), no repeats, at
  most three. In the iframe Lab any order renders; the prompt says which
  orders make sense (effects that must find a person before the ones that
  destroy its shape). Each proposal has **Use this chain**
  (`ai-ad-apply-<i>`, §9.7).
- **Agent** (`ai-agent-run` → `ai-agent-result`): a plan — summary and ≤ 12
  control values (no routes since LAB v2: an effect moves with the music
  through its own reactive controls, which are ordinary parameters) — already
  validated by the server, plus what it
  refused (`dropped`) and what it kept but changed (`adjusted`: a base raised
  to its floor or clamped to its range, a route depth capped). **Applied at
  once.** The card lists every change "from → to" (`ai-agent-rows`), each
  adjusted one with its note on the row itself ("Mod Depth: 0.4 → 0.1 ·
  Gemini asked 0, raised to its floor 0.1"), and a "Not applied" list (server
  refusals + anything the Lab skipped), in plain words — an applied change is
  never listed as not applied. A plan the Lab refused whole (a Master export)
  leaves the previous card and its Undo in place, with an error line.
- **Optimizer** (`ai-opt-run` "Check output" → `ai-opt-result`): verdict
  ok / improve / broken, a summary, ≤ 6 issues (error / warning / tip, with
  finding, evidence and clip timestamp, and a fix = a validated plan, or none
  when no parameter can fix it). Failed checks show in amber. Issue cards are
  numbered ("2 · tip", `ai-opt-issue-<i>`) the way the server's "fix N" lines
  are, and each card holds its own refusals (`ai-opt-not-applied-<i>`). Each
  fix lists its rows before it is applied ("Would change:",
  `ai-opt-fix-rows-<i>`, with its adjusted notes) and after ("Changed:").
  **Apply fix** per issue (`ai-opt-fix-<i>`, then a small Undo next to
  "Applied", `ai-opt-fix-undo-<i>`) or **Apply all** (`ai-opt-fix-all`).
- There is **one Lab per session** (§3: once opened it stays mounted), so its
  handle never changes: hiding and showing the Lab (Home, an opened effect, the
  Lab toggle) does not make an Agent or Optimizer result stale — it stays
  live, its Undo / Apply fix keep working on the same Lab. The Art Director's
  read of another source than the one loaded now stays readable but dimmed,
  opens with "Read of <name>, not the current source — run Analyze again for
  this one." (`ai-ad-stale`), and its actions are off; the tab scrolls back to
  its action row when the source changes. The Agent / Optimizer stale path
  ("Earlier run — on a Lab that has closed", `ai-agent-stale`, `ai-opt-stale`)
  stays in the panel as defensive code for a handle that changes, which the
  shell no longer does.

### 9.7 Art Director → Agent handoff

- **Use this chain** wires the proposal's chain in the node graph, opens the
  Lab, keeps the proposal as the **art direction** (title, chain, why,
  audioIdea, music read) in the panel's state for the session, marks its card
  "In use" (check icon, full violet border, `data-in-use` on
  `ai-ad-proposal-<i>`) and switches the panel to the **Agent** tab — the
  director's pipeline: creative mind, then operator. Clearing or replacing
  the direction removes the mark.
- All three tabs show one line "Direction: <title>" with a small × that
  clears it (`ai-ad-direction`, `ai-agent-direction`, `ai-opt-direction`,
  each with `-clear`; the Art Director's also has an "Agent →" link,
  `ai-ad-direction-next`). Agent and Optimizer send it with every run. The
  server prompts treat it as the brief: the
  Agent turns its audioIdea into the effects' reactive controls and its why into values; the Optimizer
  flags a result that does not deliver it. A typed intent still wins where
  the two disagree. If the Lab chain changed since, the idea applies to the
  effects actually there.

### 9.8 Apply / Undo (per-key revert)

- The Lab applies a plan through `LabHandle.applyPlan`, which enforces the
  safety lists (§9.13) again and records the previous base / switch / route
  of every key it touches (`PlanUndo`).
- **Undo** = `revertPlan` of that run's record: it puts back exactly those
  keys — never the operator's other edits, never chain order or enabled.
- **One undo stack per Lab, shared by the Agent and the Optimizer**, last in
  first out: every applied Agent run and every applied fix is pushed on it.
  A tab's Undo works only while its own newest entry is on top; otherwise it
  is off and says what comes first ("Undo the Optimizer's fixes first",
  "Undo the Agent's run first", "Undo fix 2 first"), so an undo can never
  bring back a value another undo already took away. Agent Undo
  (`ai-agent-undo`) reverts its run — or, once that is undone, offers the
  earlier run still in effect ("Undo the 09:47 run"). Optimizer Undo
  (`ai-opt-undo`) reverts the fixes on top of the stack, newest first.
- The Optimizer judges the newest Agent run still on the stack for this Lab,
  and only while the chain order is the one that run was made for; otherwise
  it says "The Agent's last run was undone: judges the Lab as it is" / "The
  Agent's last run was on another chain: judges the Lab as it is" (or "No
  Agent run yet…", `ai-opt-agent-line`) and sends `lastAgent: null`.
- A run is bound to the Lab handle it started on. Since the Lab is mounted
  once for the session, hiding it mid-run (Home, an opened effect, the Lab
  toggle) does **not** stop the run: its captures hold the render loop (and
  the clip / Track, §3) live until each one settles, the plan is applied to
  the hidden Lab, and its Undo is there when the Lab is back. The "The Lab
  changed — run again" stop and the disabled Undo / Apply fix on another Lab
  (the stale result, §9.6) remain only as defensive code for a handle that
  changes. A webcam or
  mic switched off by the hide (§3) is gone for the rest of the run: a later
  capture finds no webcam picture.
- A Master export makes the Lab refuse grabs, plans and reverts. The panel
  learns of it from those refusals only (a ready Lab giving no frame, a
  refused apply or undo): it stops before any upload or request ("A Master
  export is running — run again after it", `ai-agent-export` /
  `ai-opt-export`), turns Run / Check output / Apply / Undo off, and polls
  with a tiny grab until the export is over. The server also answers an
  Agent or Optimizer request with no frame from the Lab with 400 `no_media`,
  even when the whole source is already uploaded, so Gemini is never paid to
  tune blind.

### 9.9 Audio: one rule, and auto Clip audio

- A video INPUT turns Clip audio on by itself (§3.1); a photo or the webcam starts with audio off.
- One rule everywhere (prompts, Optimizer checks): an effect's music
  reaction while audio is off is **waiting for music**, not an error (the
  `music` check). A still photo is flagged only for what it really cannot do
  (the `still_source` check: motion-driven effects on a still).
- When Agent **Run** or Optimizer **Check output** fires on a VIDEO source
  with audio off, the panel first calls `lab.startClipAudio()` — inside the
  click, before any await, so the browser lets the AudioContext start — and
  says so in one line: "Clip audio switched on so Gemini can hear the music"
  (`ai-agent-note` / `ai-opt-note`). If the clip has no audio track, the run
  goes on without and says so: "This clip has no soundtrack: Gemini gets the
  picture only. Start Track or Mic for music." The panel remembers that per
  clip (it does not try again), and every line stops promising sound: Sends
  reads "video only — it has no soundtrack" instead of "(video + audio)", the
  Agent sends no output clip (it records one only with music on), the
  Optimizer's is "4s output clip (silent)", and the context line reads "this
  clip has no soundtrack — the effects' music reactions wait for Track or Mic".
- It is the same switch as the Lab's **Clip** button (`audio-clip`): the
  source video's own soundtrack drives the analysers. Clip is disabled for a
  photo or the webcam (Track or Mic instead).

### 9.10 Lab-only roles

- Outside the Lab, the Agent tab shows only its intro message ("I apply the
  effects requested by the user or by Gemini Art Director.") and its composer,
  disabled until the Lab is open (operator 2026-12-07: no "Open in Lab" card,
  no explanatory sentence). The Lab is opened from the left rail or by the Art
  Director's "Use" on a proposal.

### 9.11 Photo source

- The INPUT node (`source-file`) and the Lab's source button take a video or
  a still photo (`video/*,image/*`).
- On Home the photo fills the hero (`hero-image`). In the Lab the INPUT
  redraws it on a canvas (long side ≤ 1920) whose stream feeds the chain; every effect renders on it.
- A photo has no sound: the sidebar meter stays idle, the INPUT node's
  waveform is flat, Clip is disabled — music comes from Track or Mic. A Master
  export of a photo is a fixed 10 s take.

### 9.12 Endpoints

| Method + path | Does | Answers |
|---|---|---|
| `GET /api/gemini/status` | model + whether this client may use a server key (no key needed) | `StatusResponse` |
| `POST /api/gemini/key` | validates the header key (or the server key) with one `models.get` on the chosen model | `KeyResponse` (200 either way) |
| `GET /api/gemini/models` | the Gemini models this key can use (`models.list`, filtered), with FREE/PAID/NEW facts and efforts | `ModelsResponse` |
| `POST /api/gemini/upload` | raw file bytes → Files API, waits until Google has processed it | `UploadResponse` |
| `POST /api/gemini/art-director` | watch the source, propose chains | `ArtDirectorResult` |
| `POST /api/gemini/agent` | values for the effects' own controls in the Lab chain | `AgentResult` |
| `POST /api/gemini/optimizer` | judge the Lab's OUTPUT, propose fixes | `OptimizerResult` |

Every failure is `{ error, message }` (`AiErrorResponse`) with a 4xx/5xx
status; `error` is one of `no_key`, `invalid_key`, `model_unavailable`,
`quota`, `too_large`, `no_media`, `bad_request`, `upstream`, `network`,
`server_error`. Any other `/api` path is a 404 in the same shape (the old
`/chat`, `/analyze-video`, `/optimize`, `/analyze` are gone). A role whose strict response schema
Google rejects is retried once with a loose schema (the server logs which
branch ran): a 400 naming the schema, a **bare 400 INVALID_ARGUMENT**
("Request contains an invalid argument." with no reason — the cause of the
Optimizer's `bad_request` after Art Director + Agent in 0.11.0: its schema had
268 enum values), or a bare 500. The schemas are flat, and a key list is sent
as an enum only while it has ≤ 60 entries (`ENUM_KEY_LIMIT`). Limits: JSON
bodies 12 MB each and 48 MB for all the calls in flight; uploads 500 MB on the
server (the panel already stops at 300 MB and falls back to frames), three at a
time, only with a key Google knows. The checks are in
`tools/verify/verify-server-security.cjs`.

### 9.13 Safety lists (server validator AND the Lab)

Defined once in `src/ai/contract.ts`; enforced by the server's validator
(`validatePlan`, ai-roles.ts) on the Agent's plan and on every Optimizer fix,
and again by the Lab's `applyPlan`. Every refusal or adjustment is reported
back. Since LAB v2 a key is `<ModuleId>.<SynLabParam.key>`
(`PARAM_KEY_PATTERN`) and there are **no signal routes**: an effect reacts to
the music through its own reactive controls, which are ordinary parameters.

- **Unknown** keys (not a control of this chain) are dropped.
- **Locked** controls are never touched: anything the effect's adapter marks
  `locked` (e.g. a webcam mirror), any control in a `LOCKED_GROUPS` section
  (Source, Preset, Performance Pad, Export, Record, Shortcuts, Info — the
  sections whose controls drive other controls, which a per-key Undo could
  not put back), and any key or label matching `LOCKED_CONTROL_PATTERN`
  (an A/B compare split, fullscreen).
- **Values**: numbers clamped to their range and snapped to their step,
  booleans 0/1, enums the option index (an option label from Gemini is
  mapped to its index).
- **Floors** (`PARAM_FLOORS`): `analog` / `quadtree` / `time_machine`
  Reactive › Mod Depth (`sl-modDepth`) never below 0.1 (it scales the
  effect's whole music response); a lower value is raised to the floor.
- **Plan size**: at most 20 parameter changes (`MAX_PLAN_PARAMS`); a route Gemini still sends is
  refused ("signal routes no longer exist"), and the plan carries
  `routes: []`.
- The old SynEngine lists (`ENUM_KEYS`, `CARRIER_KEYS`, `PROTECTED_KEYS`,
  `MAX_ROUTE_AMOUNT`, `CARRIER_AMOUNT_*`) stay exported as `@deprecated`
  only so legacy code compiles; nothing reads them.

### 9.14 Model + effort picker (operator, 2026-11-18)

- The model button opens the picker IN the same card (`ai-model-picker`):
  "MODEL" + **Done** (`ai-model-done`), the list (`ai-model-row-<id>`, ~4 rows
  visible — ~2.5 on windows under 850 px tall — scrolls), then "EFFORT" and a **slider** (`ai-effort-slider`,
  a real range input — the operator asked for a ChatGPT-style slider, not
  buttons) with one dot per stop inside the track and the labels under it
  (LOW · MEDIUM · HIGH · X-HIGH for Hydrogen).
- The rows come from `GET /api/gemini/models`: every `gemini-…` model the key
  can call with generateContent, version ≥ 2.5 **or versionless and named**
  (`gemini-helium`, 2026-12-19 — `keepListedModel()`), minus embedding / image /
  TTS / live / Gemma models, `-latest` aliases and `gemini-exp-…`, **strongest first** (operator, 2026-11-19; reordered 2026-11-25):
  `strengthOf()` — known models by the operator's ranking (Carbon 462 > Neon
  461 > Helium 455 > Argon 454 > Hydrogen 450 > 3.8 Flash 385 > 3.1 Pro Preview > 2.5
  Pro; strength = 400 + Artificial Analysis Intelligence Index), then a
  **learned** strength, then version × 100 + tier (Pro 9, named 8, Flash 5,
  Flash-Lite 2; a versionless named id = 408).
- **New models rank themselves** (operator, 2026-12-19: "ogni volta che esce un
  modello nuovo deve automaticamente inserirsi"): for a listed model the build
  does not know, the server asks once a free known model of the same key
  (Helium → Hydrogen → 3.8 Flash) with Google Search grounding for its
  Intelligence Index; a bare number 10–99 → strength 400 + n, kept in server
  memory for all keys (≤ 3 lookups per listing, ≤ 10 s wait, a failure retried
  after 10 min, never a lock, never a user run). Until then it sits at its
  heuristic place. No code change is needed for a new release.
- **No Free / Paid / New text anywhere** (not even tooltips). A row shows
  only its name, plus a **closed lock** (`ai-model-lock-<id>`, row disabled)
  when THIS key cannot use the model; never an open lock. The server probes
  the known paid-only models once per key (one minimal generateContent;
  429 "limit: 0", 403 or 404 = locked; cached 6 h; "could not tell" = not locked, 2 min),
  never probes free / unknown models (it would spend their daily quota),
  dedupes concurrent probes, and learns from runs (a run answered "limit: 0"
  locks that model for the key; a successful one unlocks it). A key with
  billing sees no lock. Until the list arrives nothing is locked.
- **Auto pick**: with nothing chosen, the panel picks the strongest KNOWN
  unlocked model (`recommended`: a free key → Helium, a billing key → Carbon)
  and stores it with `auto: true`; an auto pick follows `recommended` on
  every load. Any pick by the operator (row, effort) has no `auto` and is
  never replaced. A model unknown to the build is never auto-picked.
  If the list call fails, the rows are `KNOWN_MODELS` and a one-line warning.
- The choice (`syntech.geminiChoice` = `{ model, effort }`) is stored at once
  and sent with every call (`x-gemini-model`, `x-gemini-effort`). Effort =
  Gemini's thinking level, sent as `thinkingConfig.thinkingLevel` (LOW,
  MEDIUM, HIGH, XHIGH, MINIMAL) — never substituted: an effort a known model
  does not offer is a 400 from OUR server before Google, and one Google
  refuses is shown as such. 'default' ("Auto") sends no thinking config.
- **Proof**: every role result carries `meta` (`RunMeta`): Google's own
  `modelVersion`, the effort sent, thinking/input/output tokens. Each result
  card ends with that line (`ai-meta-<role>`), e.g. "gemini-4-hydrogen · high
  · 1,204 thinking tokens".
- Errors name the chosen model: not available for this key (404 → pick
  another), **no free quota** (429 with limit 0 → a paid-only model on a free
  key), effort refused. A stored choice whose model disappeared is forgotten
  automatically at the next key check (never locks the operator out).

### 9.15 Agent: chain change + beat-synced cue timeline (operator, 2026-11-18)

- **Beat grid**: the Lab decodes the INPUT video's own soundtrack in the
  browser (`src/lab/beatgrid.ts`): BPM, beat phase, downbeat, energy
  sections, confidence (`BeatGrid`). Local, free, no quota.
- **First Agent call** (`chainChanged` absent, `allowChain: true`): may
  answer `chain` (1–3 ids). An EMPTY Lab is accepted on this call (the
  operator's main case: a clip with no effects + "in base al beat e al video
  metti gli effetti") — the prompt then says the Agent must choose the chain. Then params and cues are emptied by the validator; the panel wires
  that chain, waits for the Lab, and calls again with `chainChanged: true`
  (chain final). At most two calls.
- **Cues** (`wantCues` on a video): `{ at, label, params }`, at most
  `MAX_CUES` (24). The server validates each cue's params like a plan, drops
  cues outside the clip, snaps `at` to the nearest beat (anything up to half a
  beat after the first beat → 0), merges cues on the same beat (at most 20
  changes per cue), sorts. The chain may change only when the panel sends
  `allowChain: true` (opt-in). The top-level params
  are the base look; cues are the changes over time.
- **The Lab plays them** on the SOURCE video's timeline (frame-accurate, not
  timeupdate): state at t = the value each cued key had before install +
  every cue at ≤ t. Scrubbing, loop and the Master export follow it. **CUE
  AUTO** (`cue-auto`) holds/plays the automation. One Undo (`PlanUndo.cues`)
  returns EXACTLY to the state before that run: it removes the run's
  timeline, restores every key, reinstalls the timeline the run replaced,
  and — when the run changed the chain — puts the previous chain back
  (orchestrator decision 2026-11-19: "one Undo" means back to before the
  run). The undo stack and the Lab always agree: every Agent run on a video
  replaces the timeline (with its cues, or with none).
- **A run belongs to the source it started on**: another source stops it. Undo
  restores the chain with its panels; an entry whose effect has left the chain
  is dropped with a message. A timeline installed without a beat grid says that
  it is not synced to the music (2026-12-24).
- **Lane** (`cue-lane`) above the scrub track: one block per stretch between
  cues (same labels merged; high energy amber), faint bar lines, a diamond
  per cue (`cue-mark-<i>`) with a tooltip of its changes in the panel's own
  words. The Agent's result card lists the cues (time · label · changes).

