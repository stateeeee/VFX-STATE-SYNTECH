# Pacchetti di skill per l'account Claude

Zip da caricare in claude.ai → Impostazioni → Capacità → Skill (vedi §10.10 di `../CLAUDE-VIDEO-STUDIO.md`).
Ogni zip contiene una sola cartella, con il nome della skill e il suo `SKILL.md` alla radice.
`src/` contiene i file scritti qui: gli indici (`SKILL.md`) dei pacchetti e le due skill nuove.

| Zip | Da dove viene (commit) | Cosa è cambiato rispetto all'originale |
|---|---|---|
| `threejs-skills.zip` | cloudai-x/threejs-skills `0e18186` | 13 skill sotto `guide/`, invariate; aggiunto l'indice `SKILL.md` |
| `motion-graphics-skills.zip` | charlie947/motion-graphics-skills `229022e` | 15 skill sotto `guide/`, invariate; aggiunto l'indice |
| `barty-motion-graphics.zip` | Barty-Bart/motion-graphics `3d83d98` | 6 skill sotto `guide/`, invariate; aggiunto l'indice |
| `bang-motion.zip` | bangtutorial/bang-motion `c1aa65e` | `SKILL.md` originale rinominato `GUIDA.md`, invariato; tolta la galleria `docs/`; aggiunto l'indice |
| `disegno-procedurale.zip` | cloveric/claude-drawing-skill `6af36dc` | `SKILL.md` originale → `GUIDA.md`, invariato; di `examples/` solo i `.py`; di `docs/` solo i `.md`; aggiunto l'indice (il nome originale non è valido e la descrizione supera i 1.024 caratteri) |
| `vox-explainer-atlas.zip` | CK42BB/vox-explainer-skill `7003225` | `SKILL.md` originale → `GUIDA.md`, invariato; aggiunto l'indice con il nome `vox-explainer-atlas` |
| `huashu-art-motion.zip` (26 MB, **non nel repository**, consegnato in chat) | alchaincyf/huashu-art-motion `d67c6ab` | `SKILL.md` originale → `GUIDA.md`, invariato; tolti `assets/showcase`, `assets/新风格v2_证据`, `tests/`; aggiunto l'indice |
| `trascrizione-whisper.zip` | scritta qui (`src/trascrizione-whisper`) | — |
| `scarica-riferimento.zip` | scritta qui (`src/scarica-riferimento`) | — |

Licenze: tutti i progetti di origine sono MIT, e il loro `LICENSE` è dentro ogni zip dei progetti di terzi. I suoni di
`barty-motion-graphics` sono CC0 (`guide/sound-effects/LICENSES.md`).

Per rifare uno zip: clona il repository al commit indicato, ricrea la struttura descritta, copia
l'indice da `src/<nome>/SKILL.md` e comprimi la cartella `<nome>/` (il percorso nello zip deve
iniziare con `<nome>/`).
