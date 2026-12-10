---
name: vox-explainer-atlas
description: Vox-style explainer video from one topic, made with paid AI models through the Atlas Cloud API (CK42BB, MIT) - script, voiceover (xAI TTS), keyframes (Seedream 5.0 Pro), animation (Gemini Omni Flash), music (MiniMax Music 2.6), assembled locally with FFmpeg. Use when someone wants a narrated documentary-style explainer with AI-generated images and voice. For a free code-only Vox look use the vox-explainer guide of motion-graphics-skills instead. Italiano - video esplicativo stile Vox con voce e immagini AI, a pagamento.
---

# Vox explainer con Atlas Cloud (a pagamento)

Skill `vox-explainer` di CK42BB (MIT, see `LICENSE`), renamed `vox-explainer-atlas` so it does
not overwrite the free `vox-explainer` of motion-graphics-skills. The original instructions are
in `GUIDA.md`, unchanged: read it whole (about 150 lines) and its `references/` when needed.

## Rules before running it

1. **It costs money.** Every stage calls a paid model on Atlas Cloud (pay-per-use; free credits
   on signup). Before the first call, show the user the models, the number of calls and the
   estimated cost, and wait for a yes. If `CLAUDE-VIDEO-STUDIO.md` is in the chat, its rule 7 applies.
2. **API key:** the user puts `ATLASCLOUD_API_KEY` in their environment. Never ask them to paste
   the key in the chat and never write it into a file of the project.
3. **Free alternative first:** if the user only wants the Vox look (paper, halftone, bold type,
   motion on twos) with no AI images or AI voice, propose `motion-graphics-skills` → `guide/vox-explainer`.
4. **Never replace or alter the artist's master audio** with the generated voice or music.
5. Needs Python with `requests` and FFmpeg on the PC; from a cloud chat the API may be unreachable.
