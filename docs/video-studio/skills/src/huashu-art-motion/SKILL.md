---
name: huashu-art-motion
description: Art animation in code by Huashu (alchaincyf, MIT) - breaks down and recreates animations, 36 tested art styles plus 16 research recipes (Van Gogh, pixel art, ink, paper cut and more), 9 explainer grammars (3Blue1Brown-like math, keynote UI, finance chart, Kurzgesagt-like, Vox-like, whiteboard, storytime), shot list and specs (account version: the render engine runs on the PC); optional voiceover. Use to make a painting or an illustration move, an art-style explainer, or to break down a reference animation and rebuild it. Italiano - animazione artistica, far muovere un quadro, stili pittorici animati, video esplicativo animato.
---

# Huashu art motion

Skill `huashu-art-motion` v1.3.1 by 花叔 (alchaincyf, MIT, see `LICENSE`). The original instructions
are in `GUIDA.md`, unchanged, written in **Chinese**: read them and answer the user in the user's
language. Paths in `GUIDA.md` are relative to this folder. Not included: `assets/showcase`
(demo GIFs), `assets/新风格v2_证据` (work-in-progress evidence images) and `tests/`.

**Account version: no render engine.** `scripts/engine/` (348 files: render library, fonts, scenes,
demos, reference films) is left out, because a Claude account accepts at most 200 files per zip and
no zip inside a zip. Here, use the guides, the 57 style recipes and the explainer grammars to break
down a reference and write the shot list and the specs; the render runs on the PC, where the full
skill is installed with `npx skills add alchaincyf/huashu-art-motion` (`CLAUDE-VIDEO-STUDIO.md`
§10.10 B5). Scripts in `scripts/` that import the engine do not work in this version.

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
