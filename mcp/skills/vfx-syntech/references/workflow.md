# Workflow details

## 1. The iterate-with-preview loop

```
list_media -> (list_effects) -> get_effect x1-3 -> preview_frame -> adjust -> preview_frame ... -> render
```

- `preview_frame` returns ONE frame as an image (default 768 px long side, a few seconds). Use `time` to pick the moment and `max_side` (up to 1536) when you need detail (grain, flares, small text).
- Preview at least: a quiet moment, the busiest/loudest moment, and a close-up of the artist's face if a person mask is involved.
- The reply lists `params` with `clamped` (value moved into range: report the real value to the user) and `rejected` (unknown key or wrong type: fix it and re-run). Never ignore these.
- Change 2-4 params per round. Describe the change in look words ("more tape noise, colder shadows"), not keys.
- Stop iterating when the user says it is right; then render.

Sanity checks when a preview looks wrong:
- Image unchanged: a needed toggle is off (see `boolean` params, e.g. `btn-sort`, `tog-flareMaster`, `paint`, `bfx`).
- Person effect does nothing: no person visible at that `time`, or the person is too small; try another `time`.
- Too strong/unreadable: lower `sl-modDepth`, `knob:qMix`, `knob:tMix` or the effect's mix/opacity.

## 2. Beat sync with analyze_audio

`analyze_audio` takes `{input}` (a video or an audio track, not a photo) and returns: `bpm`, `confidence` (0-1), `duration`, `beats_per_bar`, `first_beat` (seconds; beat k is at `first_beat + k*60/bpm`), `bar_count`, and `sections`: a list of `{start, end, energy, level}` where `level` is low / mid / high (quiet intro, build, drop...). If `found` is false the file has no usable soundtrack. With `confidence` below 0.4 trust the sections more than the exact beat grid.

1. Call it once for the song.
2. `preview_frame` at a quiet time and at a drop time (`time` in seconds from the sections). Compare.
3. Raise the reactive params until the loud frame clearly hits and the quiet one is calm:
   - `analog`, `time_machine`, `quadtree`: `sl-modDepth` (0-1) and `sl-reactSens` (0.1-2)
   - `blob_reveal`: `sl-audioexp` (blob growth), `sl-bsens` (1.05-2.5, lower = more triggers), `sl-bgap` (min seconds between blobs; at 128 BPM a beat is 0.47 s)
   - `blob_tracker`: `ar-on-btn` true, `ar-bass-gain`, `ar-mid-gain`, `ar-hi-gain`, `ar-onset-sens`
   - `anamorphic_lab`: flares pulse with the audio when flares are on
4. A video render is audio-reactive to the clip's own soundtrack automatically. If the video has no music (b-roll) or you animate a photo, pass `audio_input` (the track) to `render_video`.
5. For a different look in the drop than in the verse: render two excerpts with two chains and let the user cut them in the editor (the tool applies one chain per render).

## 3. Rendering

- `render_image`: full resolution (at least 1920 px long side), PNG (true alpha kept), JPEG (`quality` 1-100, default 95) or PDF. `time` picks the frame of a video. A few seconds to ~1 min.
- `render_video`: MP4 H.264, source resolution and exact fps, `quality` 1-100 (default 90), `audio` true keeps the source audio. A photo input becomes an animation: `seconds` (default 8), `fps` (default 30), optional `audio_input`.
- It is a background job. The call waits `wait_seconds` (default 20, max 50), then returns a `job_id`. Poll `get_job` (it waits up to 30 s per call) until `status` is `done`; the result gives the output file path. `cancel_job` stops it; `list_jobs` shows recent ones.
- While polling, tell the user the progress (`percent`) and the estimate; do not go silent.

### Cost and time

- Without a GPU: about 1 frame per second at 1080p. 10 s at 30 fps = 300 frames = ~5 min; a 3-minute song is far too long to try blindly.
- Heavier effects (`blob_tracker` cost 5, then `bokeh` / `anamorphic_lab` / `invisible` / `pointcloud` / `painting` cost 3) and 4K sources slow it down; more effects in the chain multiply the time.
- Servers cap video length (`VFX_SYNTECH_MAX_VIDEO_SECONDS`: 600 s locally, 60 s on a remote server) and chain length (6). If refused, render an excerpt.
- Plan: preview -> still (`render_image`) of the key frame -> 5-10 s excerpt -> full clip, asking before each long step.

## 4. Presets

- `save_preset` {name, chain}: keeps a look under a name (same name replaces it). `list_presets`, `get_preset`, `delete_preset` (irreversible: ask first).
- Use `preset: "name"` instead of `chain` in `preview_frame` / `render_image` / `render_video` (give one of the two, never both).
- Name presets by mood ("night-city-trap", "vhs-hook"), not by tool.
- To vary a preset: `get_preset`, copy its chain, change a few params, pass it as `chain`, save under a new name.

## 5. Chain-order cheat sheet

1. Person-mask effect (`bokeh` | `blob_reveal` | `invisible`)
2. Motion / time (`time_machine`, `blob_tracker`)
3. Glitch / stylise (`analog`, `quadtree`, `pointcloud`, `painting`)
4. Grade (`anamorphic_lab`) last

Exceptions: put `analog` after `anamorphic_lab` only if the user wants a "recorded on tape" feel over the grade (VHS over cinema).

## 6. Errors and what to tell the user

| Message | Meaning / action |
|---|---|
| path not allowed / outside the allowed folders | the folder is not readable: add it to `VFX_SYNTECH_ROOTS` (README) |
| no browser found | install Google Chrome, or run `npx playwright-core install chromium` |
| at most N effects in a chain | shorten the chain |
| job failed / timeout | retry with a shorter excerpt; check `vfx-syntech-mcp doctor` |
| on a remote server: `create_upload_link` | footage is uploaded through a link, not read from the user's disk |
