---
name: barty-motion-graphics
description: Six video skills by Barty-Bart (MIT) - motion-graphic B-roll timed to the spoken words of a video, separating a person or object from the background locally with SAM 2 (masks per frame), a measured sound-effects pass locked to the beat with a bundled CC0 sound library, and three product explainer styles rendered from code to MP4. Use for B-roll on a talking video, rotoscoping or cut-out of a subject, adding whooshes, risers, impacts and clicks on the beat, or a hype teaser. Italiano - scontorno, roto, maschere, effetti sonori a tempo, B-roll grafico.
---

# Barty-Bart motion graphics (pacchetto unico)

Bundle of the 6 skills of `Barty-Bart/motion-graphics` (MIT, see `LICENSE`), packed as one skill
so it uploads to a Claude account in one go. The guides are unchanged except for the file name: each guide's upstream `SKILL.md` is renamed `GUIDE.md` (a Claude account accepts one SKILL.md per zip). When a guide or its README mentions `SKILL.md`, it means that guide's `GUIDE.md`. The sounds in
`guide/sound-effects/sfx/` are CC0 (sources in `guide/sound-effects/LICENSES.md`); the Mixkit
sounds listed under `runtime` in the manifest are downloaded into the project when used (Mixkit
free licence: commercial videos yes, redistributing the files no).
Keep the Mixkit files out of any project folder handed to a client: inside the finished video
they are fine, as loose files they are not.

## How to use it

1. Pick the guide for the task below and read it: `guide/<name>/GUIDE.md`. Paths inside a guide
   (`scripts/`, `engine/`, `sfx/`...) are relative to that guide's folder.
2. If `CLAUDE-VIDEO-STUDIO.md` is in the chat, its rules and its taste registry come first.
   Never change the artist's master audio: the sound pass goes on a copy or on its own track.
3. These guides need local tools: Python, FFmpeg, Playwright, and PyTorch for SAM 2. If this
   environment cannot install or run them, say so and propose the PC with Claude Code.
   `object-separation` downloads the SAM 2 model on first run and wants a GPU for long clips.

| Task | Guide |
|---|---|
| Cut out a person / object from the background, masks per frame | `guide/object-separation/GUIDE.md` |
| Sound effects on cues, cuts locked to the beat | `guide/sound-effects/GUIDE.md` |
| Motion-graphic B-roll timed to the spoken words | `guide/motion-broll/GUIDE.md` |
| 12-20 s high-energy teaser, beat-locked, kinetic type | `guide/explainer-high-energy/GUIDE.md` |
| 10-30 s one-shot explainer (one element travelling) | `guide/explainer-engaging/GUIDE.md` |
| 45-90 s clean product demo | `guide/explainer-default/GUIDE.md` |
