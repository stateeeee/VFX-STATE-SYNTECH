# Workflow details

```
footage -> inspect_media -> (get_effect) -> preview_variants A/B/C -> USER PICKS
        -> preview_frame (windows, cues, aspect) -> check_render -> fix -> check_render
        -> render_video quality 100 -> get_job -> deliver
```

## 1. Footage

- Local (stdio): `list_media`, or an exact path. A refused path means the folder is not in `VFX_SYNTECH_ROOTS`.
- Remote (HTTP): the server cannot see the user's disk or the chat attachments. `create_upload_link` returns a link; the user opens it in any browser (phone too), uploads, and you use the `upload:<id>` ref. Finished renders come back as a `download_url` that expires.

## 2. ART DIRECTOR in practice

`inspect_media` `{input, frames?, sheet_width?}` returns a contact sheet (frames at even spacing, each labelled with its time) and JSON: size, aspect label, orientation, duration, fps, `has_audio`, `audio` (`bpm`, `confidence`, `sections` with `level`, `drops` = starts of high-energy sections), and `limits` (max video seconds, renders left, watermark). Use it ONCE per footage.

Look at the sheet and write down (silently): subject and framing, setting and light, mood, palette, motion, tempo feel, the 2-6 key moments (drop, hook, beat switch).

Three directions, A/B/C:
- Effects named by the user: same effects, three treatments (subtle / dirty / extreme; or different params and toggles).
- No effects named: three different looks (cinema grade / VHS or glitch / graphic or stylised), each with a one-line reason tied to the footage.
- Always check footage fit: person effects need a person; `time_machine` needs motion; `invisible` needs a locked camera; `bokeh` on footage with no person melts the whole frame.

`preview_variants` `{input, variants:[{label?, chain|preset, note?}], time?, max_side?, aspect?, fit?, focus_x?, focus_y?, save?}`: 2-3 variants, one frame each at `time`. Default `max_side` 640. Pick `time` where the look shows (busy, bright, loud), or the middle of the clip. If the look is meant for the drop, use a drop time from `inspect_media`.

Present: "A — <look in 8 words>", "B — ...", "C — ...", then ask: which one, or what is wrong. Wait. When none fits, ask why, then make 3 NEW variants shaped by the answer (keep what was liked, change what was not).

## 3. AGENT in practice

- Chain node fields: `effect`, `params`, `from`, `to`, `fade`, `cues`. `from` default 0, `to` default end. Outside [from, to) the node is bypassed. `fade` 0-5 s cross-fades in/out inside the window (0.3-0.5 for smooth, 0 for a hard hit). If the node changes the frame size (anamorphic letterbox), the bypassed picture is cover-fitted to it, never stretched.
- `cues`: up to 32 per node, `{at, params}`; at time `at` those params are set and stay until another cue changes them; baseline = `params`. For a preview at time t the state is baseline + every cue with `at <= t`, so preview a cue by passing `time` after it.
- Time words: "da 0:12 a 0:20" -> from 12, to 20. "sull'hook" -> the section from `inspect_media`. "dal drop in poi" -> from = drop, no `to`. Convert m:ss to seconds.
- Aspect: `aspect` (`original` default, `16:9`, `9:16`, `21:9`, `2.39:1`, `1:1`, `4:5`, `4:3`, `3:4`, or any `W:H`), `fit` `crop` (source cropped BEFORE the chain: faster, person effects see the reframed shot) or `bars` (chain on the full picture, black bars after), `focus_x` / `focus_y` 0..1 place the crop window (0.5 = centre). Exports keep the long side at least 1920 px. If a crop keeps under ~55% of the frame, check `focus_x/y` so the subject stays in.
- Check with `preview_frame` `{input, chain, time, max_side 512, aspect...}` at: inside the window, outside it, at the drop. Compare quiet vs loud.

## 4. Beat sync

`analyze_audio` `{input}` (video or audio file) returns `bpm`, `confidence`, `first_beat` (beat k at `first_beat + k*60/bpm`), `beats_per_bar`, `sections` `{start, end, energy, level}`. With `confidence` under 0.4 trust the sections more than the grid. Snap cue times to a downbeat.
Reactive keys to raise until the loud frame clearly hits and the quiet one is calm:
- `analog`, `time_machine`, `quadtree`: `sl-modDepth` (0-1), `sl-reactSens` (0.1-2)
- `blob_reveal`: `sl-audioexp`, `sl-bsens` (lower = more triggers), `sl-bgap` (a beat at 128 BPM = 0.47 s)
- `blob_tracker`: `ar-on-btn` true, `ar-bass-gain`, `ar-mid-gain`, `ar-hi-gain`, `ar-onset-sens`
A video render is reactive to its own soundtrack automatically; for a photo animated to MP4, or b-roll without music, pass `audio_input`.

## 5. OPTIMIZER in practice

`check_render` takes the render_video arguments plus `time` (the frame to judge; default the loudest moment). Read the SOURCE | OUTPUT image yourself too, then the JSON:
- `verdict`: `broken` (any error), `improve` (any warning), `ok`.
- Errors: rejected params, video longer than the account limit, no renders left, window starting after the end, audio-only input, empty chain.
- Warnings: clamped params; output ~ source (effect does almost nothing: switch off, thresholds, `time` outside the window); blown highlights or crushed blacks versus the source; person effect after a destructive one; `audio: false` with a soundtrack; fade longer than half the window; cue outside the clip; `time_machine` on a photo; `quality` under 70.
- Tips: `quality` 100 for the final; `anamorphic_lab` not last (only `analog` may follow it, as a finishing texture); 3+ effects (slower); `to` past the end (clamped); reactive effects with no soundtrack; watermark and renders left (only if the code has them).
- `plan`: final width x height, fps, frames, `duration_source` / `duration_output` / `same_length`, audio source, estimated minutes (an estimate).

Fix, re-run, repeat until no error or warning remains. Then `render_video` with the same arguments and `quality` 100. A dark or bright SOURCE is the footage, not the chain's fault: judge what the chain did to it.

## 6. Rendering and jobs

- `render_image`: PNG (true alpha), JPEG (`quality`), PDF; at least 1920 px long side; `time` picks the frame; window/cue state at that time.
- `render_video`: MP4 H.264, every source frame at the source fps, source audio kept (`audio` true). Output length equals the source; the result reports `duration_source`, `duration_output`, `same_length`. A photo input becomes an animation: `seconds` (default 8), `fps` (30), optional `audio_input`.
- Background job: the call waits `wait_seconds`, then returns a `job_id`; poll `get_job` (up to 30 s per call) until `done`; `cancel_job` stops it. Tell the user progress and estimate; do not go silent.
- Cost: without a GPU ~1 frame/s at 1080p. Heavy: `blob_tracker` (5), then `bokeh`, `anamorphic_lab`, `invisible`, `pointcloud`, `painting` (3). `crop` renders fewer pixels than `bars`.
- Servers cap chain length and video length; a video over the account limit is refused UP FRONT (never silently cut): tell the user to trim it or use the desktop app.

## 7. Access codes (remote server)

Remote users sign in with their personal access code. It is unlimited by default: no video quota, no watermark, only the server's own length limit. A code MAY carry optional limits (a video quota, a max length per video, a centred "VFX SYNTECH" watermark on VIDEOS only). Previews, variants, stills and checks never count. `inspect_media` and `check_render` show a limit only if there is one: then tell the user BEFORE rendering ("ti restano 2 render video"). A render that fails gives the credit back.

## 8. Presets

`save_preset` {name, chain} (same name replaces), `list_presets`, `get_preset`, `delete_preset` (irreversible: ask first). Use `preset: "name"` instead of `chain` (never both), also inside `preview_variants`. Name by mood ("night-city-trap"). A preset keeps windows and cues if the chain had them.

## 9. Errors

| Message | Action |
|---|---|
| path not allowed | add the folder to `VFX_SYNTECH_ROOTS` (README) |
| no browser found | install Chrome, or `npx playwright-core install chromium` |
| at most N effects in a chain | shorten it |
| video is N s; this server renders at most M s | trim it, or use the app |
| access code has no video renders left | previews/stills still work |
| job failed / timeout | retry on a shorter excerpt; `vfx-syntech-mcp doctor` |
| params `rejected` | wrong key or type: fix with `get_effect` |
