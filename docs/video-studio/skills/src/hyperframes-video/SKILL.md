---
name: hyperframes-video
description: HyperFrames by HeyGen (Apache-2.0), main skills - make, edit, animate and render videos written as HTML (music videos, launch films, explainers, kinetic type, captions, charts, maps, vertical clips, title cards, overlays), about 450 ready-made blocks (transitions, CRT, glitch, 3D, camera moves), rebuild any video file as an editable project checked frame by frame, port Remotion / Lottie / three.js / p5 code, slideshows, proven explainer styles, Figma import (media tools are in the companion skill hyperframes-media). Use when the user names HyperFrames, wants a video made from HTML/CSS/JS, wants to recreate or reverse a video, or to move a Remotion project to HyperFrames. Italiano - video da codice HTML, ricreare un video, blocchi pronti, render MP4.
---

# HyperFrames (skill principali)

The main skills of `heygen-com/hyperframes` (commit 93cb485, Apache-2.0, see `LICENSE`; `media-use`
is in `hyperframes-media`), packed as one skill so they upload to a Claude account (one SKILL.md, at most 200 files, no zip inside a zip).

**Changes made to the upstream files (Apache-2.0 §4):** each skill's `SKILL.md` is renamed
`GUIDE.md`; `media-use` is in the separate skill `hyperframes-media`; the test corpus and the tests
of `remotion-to-hyperframes` (`assets/test-corpus/`, `scripts/tests/`) are left out, so the link to
`tier-4-escape-hatch` in its `references/api-map.md` points to nothing; nothing else is changed.

## How to use it

1. **Always read `guide/hyperframes/GUIDE.md` first** (the render contract and the work loop),
   then the guide for the task from the table. Paths inside a guide are relative to its folder.
   When a guide mentions `SKILL.md`, it means that guide's `GUIDE.md`. `<SKILLS>` in the guides is
   this skill's `guide/` folder.
2. **Media** (music, sfx, images, voiceover, transcripts, cutouts, grades): use the skill
   `hyperframes-media` if it is installed; if not, tell the user it is a separate zip.
3. If `CLAUDE-VIDEO-STUDIO.md` is in the chat, its rules and its taste registry come first.
4. **Rendering needs Node.js, the HyperFrames CLI (downloaded from npm) and a Chrome browser.**
   If this environment cannot run them or cannot reach npm, write the composition files and the
   plan, and propose the render on the PC (Claude Code, where HyperFrames is installed as a plugin).

| Task | Guide |
|---|---|
| Any HyperFrames video (read first) | `guide/hyperframes/GUIDE.md` |
| CLI: scaffold, check, preview, render, share, recover from errors | `guide/hyperframes-cli/GUIDE.md` |
| Ready-made blocks: transitions, overlays, titles, kinetic type, captions, 3D, camera | `guide/hyperframes-registry/GUIDE.md` |
| Rebuild a video file as an editable project (reverse engineering) | `guide/reverse-any-video/GUIDE.md` |
| Port Remotion / Motion Canvas / Lottie / three.js / p5 code | `guide/remotion-to-hyperframes/GUIDE.md` |
| Music, sfx, images, voiceover, transcripts, cutouts, grades | skill `hyperframes-media` |
| New episode in a proven explainer style | `guide/style-sampling/GUIDE.md` |
| Slideshow to present live | `guide/slideshow/GUIDE.md` |
| Figma design into a video (needs the Figma connector) | `guide/figma/GUIDE.md` |

## Rules

- **Music videos:** never change the artist's master audio; put it under the render untouched.
- **Paid services:** HeyGen avatars, generated video, cloud voices and any other paid call only
  after showing the user the tool and the cost and getting a yes. Prefer the free local tools.
- **Reverse engineering:** recreate the motion and the structure, never ship someone else's
  footage, logos, characters or fonts in the user's video.
- **Telemetry:** the CLI sends a usage beacon and the guides ask for `feedback` reports after a
  render. Tell the user before the first run, and send no feedback or report about their project
  without their yes (unreleased music videos stay private).
