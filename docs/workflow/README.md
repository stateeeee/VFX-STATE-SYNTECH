# VFX SYNTECH — Development Workflow

Machine-first workflow docs driving all Claude Code sessions on this repo.
Reading order for a new session: root `CLAUDE.md` (auto-loaded) → `STATE.md`
(live progress + next step) → the current phase in `05-ROADMAP.md` → the spec
sections it references (`01`–`04`) → verify per `06` → operate per `07`.
Operator prompts live in `08-PROMPTS.md`; which model does which task (and
the mandatory Opus review gate) lives in `09-MODEL-ROUTING.md`.

| File | Role |
|---|---|
| `STATE.md` | Live tracker: current phase, next step, decisions, log |
| `01-VISION.md` | Product vision & the 4 pillars |
| `02-ARCHITECTURE.md` | Technical map & known gaps |
| `03-SPEC-SHELL.md` | Binding functional spec of the app shell |
| `04-SPEC-EFFECTS.md` | Inventory of the 5 effects & porting rules |
| `05-ROADMAP.md` | Phases 0–10 with acceptance criteria |
| `06-VERIFICATION.md` | Verification & 1:1 parity protocol |
| `07-SESSION-PROTOCOL.md` | How sessions start, run, and end |
| `08-PROMPTS.md` | Copy-paste prompts for the operator |
| `09-MODEL-ROUTING.md` | Haiku / Sonnet / Opus routing + Opus review gate |
| `10-EXPORT-MASTER.md` | Offline MP4 render (RENDER MP4): diagnosis, design, acceptance |
| `11` … `15` | Photo export, live preview, export panel, MCP server, lossless encoder (list in the root `CLAUDE.md`) |
| `16-SECURITY.md` | Security and anti-cloning: threats, defects found and fixed, protections, permanent checks |
