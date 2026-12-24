<div align="center">
<img width="160" alt="VFX SYNTECH" src="desktop/icon.png" />

# VFX SYNTECH

Audio- and video-reactive effects for music videos. Ten real-time effects, a Lab that chains them, lossless MP4 export.
Built by State, a music-video director.
</div>

**Download:** the [Releases](../../releases/latest) page. Windows 10/11 and macOS 12 or newer, no installation, no
account, works offline. How to open it: `LEGGIMI.txt` (Italian), next to the files.

**This is not open source.** Copyright (c) 2026 State, all rights reserved. Being able to read this code gives no right to
use it: see [LICENSE](LICENSE). Libraries by others keep their own licences: [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).

## Working on it

Node.js 22 or newer.

```bash
npm install
npm run dev            # http://localhost:3000, this computer only
npm run lint
npm run build          # dist/ (protected web app) + dist-server/ (the server, never published)
npm start              # the built version
npm run desktop        # the desktop app, not packaged
```

Only the Gemini panel (Art Director, Agent, Optimizer) needs a key, free at https://aistudio.google.com/apikey: paste it in
the panel, or put `GEMINI_API_KEY` in `.env.local` (see `.env.example`). Everything else works without one.

Start from [CLAUDE.md](CLAUDE.md) and [docs/workflow/](docs/workflow/README.md): `STATE.md` says what is done and what is
next, `DESKTOP.md` how the app is built and published, `16-SECURITY.md` how it is protected.
