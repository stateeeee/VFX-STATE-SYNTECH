---
name: huashu-art-motion
description: Art animation in code by Huashu (alchaincyf, MIT) - breaks down and recreates animations, 36 tested art styles plus 16 research recipes (Van Gogh, pixel art, ink, paper cut and more), 9 explainer grammars (3Blue1Brown-like math, keynote UI, finance chart, Kurzgesagt-like, Vox-like, whiteboard, storytime), shot list, lint, render, QA and delivery scripts; optional voiceover. Use to make a painting or an illustration move, an art-style explainer, or to break down a reference animation and rebuild it. Italiano - animazione artistica, far muovere un quadro, stili pittorici animati, video esplicativo animato.
---

# Huashu art motion

Skill `huashu-art-motion` v1.3.1 by 花叔 (alchaincyf, MIT, see `LICENSE`). The original instructions
are in `GUIDA.md`, unchanged, written in **Chinese**: read them and answer the user in the user's
language. Paths in `GUIDA.md` are relative to this folder. Not included: `assets/showcase`
(demo GIFs), `assets/新风格v2_证据` (work-in-progress evidence images) and `tests/`.

**First step before any script:** the render engine is packed as `scripts/engine.zip` (348 files;
a Claude account accepts at most 200 files per zip). Unzip it in place once, so that
`scripts/engine/` exists as `GUIDA.md` expects: `cd scripts && unzip -q -o engine.zip` (or
`python -c "import zipfile; zipfile.ZipFile('engine.zip').extractall('.')"`). If the skill folder is read-only, first copy the whole
folder to a writable working folder and work from the copy. In a copy that already has
`scripts/engine/` (installed on the PC with npx), skip this step.

## Rules

1. If `CLAUDE-VIDEO-STUDIO.md` is in the chat, its rules and its taste registry come first.
2. **Voice:** voiceover is optional. Voice cloning (Volcengine, a paid Chinese cloud) only with the
   written consent of the person whose voice it is and after showing the cost; never clone an
   artist's voice on your own initiative.
3. **AI images** (`references/images.md`, `scripts/images.py`, frames with people on screen): only
   after showing the user the tool and the cost and getting a yes; never Higgsfield unless the user
   asks for it.
4. **Styles named after shows or artists** are inspiration for a look: never copy characters,
   logos or frames of protected works. `scripts/analyze/fetch_reference.py` downloads from
   Wikimedia Commons: use it only for public-domain works, and check each one.
5. **Music videos:** never change the artist's master audio. To put the track under the film,
   copy it untouched (`-map 0:v -map 1:a -c:v copy -c:a copy`) instead of the `-shortest` mix of `GUIDA.md`;
   if the master is a WAV, write a `.mov`, which every editor reads.
6. Needs Python with `uv`, Playwright (`uv run --with playwright ...`) and FFmpeg. If this
   environment cannot run them, write the shot list and the specs and propose the render on the PC.
