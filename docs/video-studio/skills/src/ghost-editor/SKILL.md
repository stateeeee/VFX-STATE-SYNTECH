---
name: ghost-editor
description: Ghost Editor by kurbaitaev (MIT) - turns a raw talking-head phone recording (retakes, pauses, false starts) into a finished vertical 1080x1920 reel - best take of each sentence, pause trimming, word-timed captions that never cover the face, motion scenes on the spoken word, sound effects and checked B-roll, 19 named styles. Use when the user hands over a talking-head video and says edit this, make a reel, pick the best takes, remove the pauses, add captions or sound effects, or names one of its styles. Not for landscape screen recordings or music-video edits. The full pipeline renders only on the user's own computer (Claude Code); in a chat it plans the edit. Italiano - reel verticale da un parlato, scelta delle take, sottotitoli parola per parola.
---

# Ghost Editor (account version)

Skill `ghost-editor` by kurbaitaev (commit 68584c7, MIT, see `LICENSE`). The original instructions
are in `GUIDE.md`, unchanged. This account version holds only what is needed to plan an edit:
`recipes/` (the styles), `styles/`, `references/`, `docs/` (without the demo GIFs of
`docs/media`), `taste.json` and `people-rules.example.json`. Scripts, templates, examples (`examples/gallery/`
mentioned in the guides is not here), the sound and model library and the tools are left out (a Claude account accepts at most 200 files per zip and
no zip inside a zip): every `scripts/...` command in `GUIDE.md` runs only on the PC.

## Where it really works

- **Rendering needs the user's own computer:** ffmpeg, Node 18+ with HyperFrames, Whisper, Python
  with numpy/opencv/pillow, run by Claude Code. Its author built it for a Mac with Apple silicon;
  Windows 10/11 is a community port (Git Bash, `python` not `python3`, `setx PYTHONUTF8 1`) that
  has not been run on Windows since v0.3.0: expect rough edges. On the PC it is installed with
  the steps in `CLAUDE-VIDEO-STUDIO.md` §10.10 B.
- **In a chat (claude.ai):** read `GUIDE.md` and the recipe or style the user names, and plan the edit: takes, cut list,
  beats, captions, the style. Do not promise a rendered reel here: hand the plan to Claude Code
  on the PC.

## Rules

1. If `CLAUDE-VIDEO-STUDIO.md` is in the chat, its rules and its taste registry come first.
2. It edits speech (talking heads). For a music video, never cut or remix the artist's master
   audio; use it only for spoken promos, behind-the-scenes and announcements.
3. **Gemini** (`google-genai`, optional) checks B-roll: the user's footage goes to Google. Ask before
   sending unreleased material, and follow the `gemini-aiuto` rules if that skill is installed.
4. Stock B-roll, memes and sound effects keep their own licences: check them before publishing.
