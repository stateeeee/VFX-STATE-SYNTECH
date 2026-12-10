---
name: hyperframes-video
description: HyperFrames by HeyGen (Apache-2.0) packed as one skill - make, edit, animate and render videos written as HTML (music videos, launch films, explainers, kinetic type, captions, charts, maps, vertical clips, title cards, overlays), about 450 ready-made blocks (transitions, CRT, glitch, 3D, camera moves), rebuild any video file as an editable project checked frame by frame, port Remotion / Lottie / three.js / p5 code, media (music, sfx, voice, cutouts, grades), slideshows, proven explainer styles, Figma import. Use when the user names HyperFrames, wants a video made from HTML/CSS/JS, wants to recreate or reverse a video, or to move a Remotion project to HyperFrames. Italiano - video da codice HTML, ricreare un video, blocchi pronti, render MP4.
---

# HyperFrames (pacchetto unico)

The skills of `heygen-com/hyperframes` (commit 93cb485, Apache-2.0, see `LICENSE`), packed as one
skill so they upload to a Claude account (one SKILL.md and at most 200 files per zip).

**Changes made to the upstream files (Apache-2.0 §4):** each skill's `SKILL.md` is renamed
`GUIDE.md`; the folders `media-use` and `remotion-to-hyperframes` are packed as
`guide/media-use.zip` and `guide/remotion-to-hyperframes.zip`; nothing else is changed.

## How to use it

1. **Always read `guide/hyperframes/GUIDE.md` first** (the render contract and the work loop),
   then the guide for the task from the table. Paths inside a guide are relative to its folder.
   When a guide mentions `SKILL.md`, it means that guide's `GUIDE.md`. `<SKILLS>` in the guides is
   this skill's `guide/` folder.
2. **Packed guides:** before using `media-use` or `remotion-to-hyperframes`, unzip them in place:
   `cd guide && unzip -q -o media-use.zip` (or `python -c "import zipfile; zipfile.ZipFile('media-use.zip').extractall('.')"`).
   If the skill folder is read-only, copy the whole folder to a writable working folder first.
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
| Port Remotion / Motion Canvas / Lottie / three.js / p5 code (zip) | `guide/remotion-to-hyperframes.zip` |
| Music, sfx, images, voiceover, transcripts, cutouts, grades (zip) | `guide/media-use.zip` |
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
