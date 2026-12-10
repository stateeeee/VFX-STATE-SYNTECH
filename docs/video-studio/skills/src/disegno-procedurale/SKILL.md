---
name: disegno-procedurale
description: Procedural painting and drawing in code, with no image model (cloveric/claude-drawing-skill, MIT) - Python with numpy and Pillow paints stroke by stroke in 83 styles, among them ink wash, watercolor, oil impasto, ukiyo-e woodblock, linocut, pencil, ballpoint, comic, anime, risograph, cut-paper collage, VHS, thermal camera, ASCII printout; reproducible with a seed, and it can output stage snapshots to animate a painting being drawn. Use for illustrations, covers, frames or inserts in a hand-made style, or a "being drawn" animation. Italiano - disegno, pittura, illustrazione, acquerello, inchiostro, xilografia, animazione del disegno.
---

# Disegno procedurale

Skill "Claude 绘图" by cloveric (MIT, see `LICENSE`). Its original instructions are in `GUIDA.md`,
unchanged (Chinese). Renamed for upload: the original name is not a valid skill name, and its
description is about 31,000 characters, too long for a skill. The `examples/` folder has only the
`.py` scripts; the sample images are not included.

## How to read GUIDA.md (it is about 3,100 lines: never read it whole)

1. Read lines 6-205 first (skip lines 1-5: they are the original frontmatter, whose description alone
   is about 31,000 characters): the table of the 83 styles with their class in `lib/` and their
   example script, and the step-by-step process.
2. Pick one style. Read its example `examples/<name>.py` and search `GUIDA.md` for its class name
   (for example `grep -n "Watercolor" GUIDA.md`) to read only its part of the API section
   (lines 206-1477) and of the checklist of known faults (lines 1478-2867).
3. For an animation of the painting being drawn, read lines 2868-3007; files are listed from line 3008.
4. Needs Python 3 with `numpy` and `Pillow` (`requirements.txt`). Paths are relative to this folder.

## Rules

If `CLAUDE-VIDEO-STUDIO.md` is in the chat, its rules and its taste registry come first. Show a
draft at small size before the final render.
