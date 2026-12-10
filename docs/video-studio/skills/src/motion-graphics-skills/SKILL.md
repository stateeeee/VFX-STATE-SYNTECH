---
name: motion-graphics-skills
description: Motion graphics built in code (HyperFrames, Claude Motion, Three.js), 15 guides by Charlie Hills (MIT) - brand intake (brand.md + MOTION.md), brief and prompt writers, 16 premium looping motion effects exported frame-exact to MP4/GIF, launch video, 3D title sequence, loop cover GIF, milestone counter, animated chart, Vox-style explainer on twos, reference-to-motion, model showdown, 9:16 reel export with safe zones. Use for titles, kinetic type, logo or number reveals, promos, social reels and animated graphics made from code. Italiano - motion grafica, titoli animati, reel 9:16, loop, promo.
---

# Motion graphics skills (pacchetto unico)

Bundle of the 15 skills of `charlie947/motion-graphics-skills` (MIT, see `LICENSE`), packed as
one skill so it uploads to a Claude account in one go. The guides are unchanged except for the file name: each guide's upstream `SKILL.md` is renamed `GUIDE.md` (a Claude account accepts one SKILL.md per zip). When a guide or its README mentions `SKILL.md`, it means that guide's `GUIDE.md`.

## How to use it

1. Pick the guide for the task below and read it: `guide/<name>/GUIDE.md`. Paths inside a guide
   are relative to that guide's folder. When a guide says "use the X skill", read `guide/X/GUIDE.md`.
2. If `CLAUDE-VIDEO-STUDIO.md` is in the chat, its rules and its taste registry come first.
   `brand-intake` writes `brand.md` and `MOTION.md`: ask the user before it adds a rule to a
   `CLAUDE.md`, and copy what it learns into the taste registry when the user agrees.
3. The guides render with HyperFrames (`npx hyperframes`, Node 22+). If this environment cannot
   install or run it, say so and propose doing the render on the PC with Claude Code.

| Task | Guide |
|---|---|
| First setup of a brand (colours, fonts, logo, motion rules) | `guide/brand-intake/GUIDE.md` |
| Turn a rough idea into a precise build brief | `guide/motion-brief-writer/GUIDE.md` |
| Write an 8-part Claude Motion prompt | `guide/motion-prompt-writer/GUIDE.md` |
| Copy the moves of a reference video into a new scene plan | `guide/reference-to-motion/GUIDE.md` |
| One of 16 premium looping effects (UI, data, type, reveals) | `guide/motion-effects/GUIDE.md` |
| Cinematic 3D title sequence (Three.js) | `guide/title-sequence-3d/GUIDE.md` |
| 30-45 s launch / release promo | `guide/launch-video/GUIDE.md` |
| Number reveal (streams, followers, views) | `guide/milestone-reveal/GUIDE.md` |
| Animated chart | `guide/animated-chart/GUIDE.md` |
| Vox-style explainer (paper, halftone, on twos) | `guide/vox-explainer/GUIDE.md` |
| Looping cover GIF | `guide/loop-cover/GUIDE.md` |
| Newsletter / release teaser clip | `guide/newsletter-promo/GUIDE.md` |
| Apple-style launch film | `guide/apple-launch-film/GUIDE.md` |
| Same brief to three AI models, side by side | `guide/model-showdown/GUIDE.md` |
| Any video to a clean 1080x1920 Reel / TikTok | `guide/reel-export/GUIDE.md` |
