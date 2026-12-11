# Pacchetti di skill per l'account Claude

Zip da caricare in claude.ai → Impostazioni → Capacità → Skill (vedi §10.10 di `../CLAUDE-VIDEO-STUDIO.md`).
Ogni zip contiene una sola cartella, con il nome della skill e il suo `SKILL.md` alla radice.

**Regole del caricamento su claude.ai** (ricavate dagli errori veri del 2026-12-10): **un solo** file chiamato
`SKILL.md` in tutto lo zip, **al massimo 200 file**, `description` di **al massimo 1.024 caratteri**, `name` con sole
lettere minuscole, cifre e trattini (max 64, senza "claude" o "anthropic"). Per questo, nei pacchetti che riuniscono più
skill, il `SKILL.md` di ogni guida è rinominato `GUIDE.md`. **Nessuno zip dentro lo zip** (errore del 2026-12-11):
quando i file sono troppi, si toglie quello che serve solo al render sul PC (huashu, ghost-editor) o si divide il
pacchetto in due skill (HyperFrames). Controllo prima di consegnare: `python3 controlla_zip.py *.zip` (deve dire `OK` per ogni zip).
`src/` contiene i file scritti qui: gli indici (`SKILL.md`) dei pacchetti e le due skill nuove.

| Zip | Da dove viene (commit) | Cosa è cambiato rispetto all'originale |
|---|---|---|
| `threejs-skills.zip` | cloudai-x/threejs-skills `0e18186` | 13 skill sotto `guide/`, invariate tranne il nome del file (`SKILL.md` → `GUIDE.md`); aggiunto l'indice `SKILL.md` |
| `motion-graphics-skills.zip` | charlie947/motion-graphics-skills `229022e` | 15 skill sotto `guide/`, `SKILL.md` → `GUIDE.md`, per il resto invariate; aggiunto l'indice |
| `barty-motion-graphics.zip` | Barty-Bart/motion-graphics `3d83d98` | 6 skill sotto `guide/`, `SKILL.md` → `GUIDE.md`, per il resto invariate; aggiunto l'indice |
| `bang-motion.zip` | bangtutorial/bang-motion `c1aa65e` | `SKILL.md` originale rinominato `GUIDA.md`, invariato; tolta la galleria `docs/`; aggiunto l'indice |
| `disegno-procedurale.zip` | cloveric/claude-drawing-skill `6af36dc` | `SKILL.md` originale → `GUIDA.md`, invariato; di `examples/` solo i `.py`; di `docs/` solo i `.md`; aggiunto l'indice (il nome originale non è valido e la descrizione supera i 1.024 caratteri) |
| `vox-explainer-atlas.zip` | CK42BB/vox-explainer-skill `7003225` | `SKILL.md` originale → `GUIDA.md`, invariato; aggiunto l'indice con il nome `vox-explainer-atlas` |
| `huashu-art-motion.zip` | alchaincyf/huashu-art-motion `d67c6ab` | `SKILL.md` originale → `GUIDA.md`, invariato; tolti `assets/showcase`, `assets/新风格v2_证据`, `tests/` e il motore di render `scripts/engine/` (348 file: resta nell'installazione sul PC); aggiunto l'indice |
| `hyperframes-video.zip` | heygen-com/hyperframes `93cb485` (Apache-2.0) | 8 skill di `skills/` sotto `guide/` (tutte tranne `media-use`), `SKILL.md` → `GUIDE.md`; tolti `assets/test-corpus/` e `scripts/tests/` di `remotion-to-hyperframes`; aggiunti l'indice e il `LICENSE` (le modifiche sono dichiarate nell'indice, come chiede Apache-2.0) |
| `hyperframes-media.zip` | heygen-com/hyperframes `93cb485` (Apache-2.0) | la skill `media-use` sotto `guide/`, `SKILL.md` → `GUIDE.md`; aggiunti l'indice e il `LICENSE` |
| `ghost-editor.zip` | kurbaitaev/ghost-editor `68584c7` | `SKILL.md` originale → `GUIDE.md`, invariato; solo `recipes/`, `styles/`, `references/`, `docs/` (senza `docs/media`), `taste.json`, `people-rules.example.json`; tolti script, template, libreria, strumenti, test ed esempi (servono solo al render sul PC); aggiunto l'indice con una descrizione più corta |
| `../reanimate-skill.zip` | NiazMorshed2007/reanimate (commit non registrato: zip preparato il 2026-10-31) | solo la `description` del `SKILL.md` accorciata (da 1.086 a 861 caratteri); il resto invariato |
| `trascrizione-whisper.zip` | scritta qui (`src/trascrizione-whisper`) | — |
| `scarica-riferimento.zip` | scritta qui (`src/scarica-riferimento`) | — |

Licenze: tutti i progetti di origine sono MIT tranne HyperFrames (Apache-2.0), e il loro `LICENSE` è dentro ogni zip dei progetti di terzi. I suoni di
`barty-motion-graphics` sono CC0 (`guide/sound-effects/LICENSES.md`).

Per rifare uno zip: clona il repository al commit indicato, ricrea la struttura descritta, copia
l'indice da `src/<nome>/SKILL.md` e comprimi la cartella `<nome>/` (il percorso nello zip deve
iniziare con `<nome>/`). Comprimi con Python `zipfile` (non con il comando `zip`, che anche con lingua UTF-8 non segna i nomi come UTF-8): altrimenti i nomi
non ASCII, come quelli cinesi di huashu, vengono salvati senza il flag UTF-8 e si estraggono storpiati. Poi controlla
con `python3 controlla_zip.py <zip>`.
