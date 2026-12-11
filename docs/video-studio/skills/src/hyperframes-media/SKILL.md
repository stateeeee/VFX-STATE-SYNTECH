---
name: hyperframes-media
description: Media for HyperFrames videos, by HeyGen (Apache-2.0) - get or make music, sound effects, images, icons, logos, voiceover, transcripts, cutouts, colour grades and looks, with free local tools or HeyGen, and mix placed audio. Companion of the skill hyperframes-video. Use when a HyperFrames video needs sound, voice, captions from audio, a cutout or a grade. Italiano - musica, effetti sonori, voce, trascrizione, scontorno e color per HyperFrames.
---

# HyperFrames media (media-use)

The `media-use` skill of `heygen-com/hyperframes` (commit 93cb485, Apache-2.0, see `LICENSE`).
**Changes (Apache-2.0 §4):** its `SKILL.md` is renamed `guide/media-use/GUIDE.md`; nothing else is
changed. It is a separate skill because a Claude account accepts at most 200 files per zip.

## How to use it

1. Read `guide/media-use/GUIDE.md`. Paths inside it are relative to its folder.
2. Links to `../hyperframes/...` and `<SKILLS>/hyperframes/...` point to the skill
   `hyperframes-video`: there they are in its `guide/hyperframes/` folder. If that skill is not
   installed, tell the user.
3. If `CLAUDE-VIDEO-STUDIO.md` is in the chat, its rules and its taste registry come first.
4. Scripts need Node.js (and some need FFmpeg or Python): if this environment cannot run them,
   plan the media and run them on the PC.

## Rules

- **Never change the artist's master audio**: no loudness, EQ or cuts on the track itself.
- **Paid services** (HeyGen voices, avatars, generated video and any other paid call) only after
  showing the user the tool and the cost and getting a yes. Prefer the free local tools.
- Music, sounds and images from outside keep their own licences: check them before publishing.
- Unreleased music and footage go to an online service only with the user's yes.
