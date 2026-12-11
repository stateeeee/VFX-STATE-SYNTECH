# DR — Verifica dei report GPT e Gemini e delle due infografiche (2026-12-10)

**Esito centrale.** Lo scheletro dei due report regge: Remotion, HyperFrames, un MCP di Blender e MCP comunitari per Adobe esistono davvero. Quasi tutti i **comandi di installazione** di GPT, però, sono sbagliati o inventati. Gemini è più preciso sui nomi, ma il suo comando per l'overlay trasparente produce un file senza alfa. Le infografiche hanno nomi in gran parte reali, con descrizioni e "tutto gratis" inaffidabili.

**Calibro:** campagna. **Perimetro:** stato dei progetti al 10 dicembre 2026, uso su Windows (principale) e Mac.

**Limiti di questa verifica**
- Pagine non raggiungibili dalla sessione: github.com (solo raw), blender.org, remotion.dev, adobe.com, elevenlabs.io, fal.ai, ffmpeg.org.
- Le fonti lette sono i file raw dei repo, i registri npm e PyPI, code.claude.com, support.claude.com, anthropic.com e claude.com.
- Le stelle GitHub non sono verificabili.

Livelli delle fonti:
- **A** = fonte primaria (codice, registro, documentazione ufficiale del produttore).
- **B** = README del progetto stesso (autodichiarazione).
- **C** = terzi.
- **T** = test eseguito qui con FFmpeg 6.1.1.

## 1. Tabella dei verdetti

### Blender
| # | Affermazione (fonte) | Verdetto | Prova | Liv. |
|---|---|---|---|---|
| B1 | Esiste un MCP ufficiale di Blender Lab, Blender 5.1+ (GPT) | **VERO in sostanza** | Directory Anthropic: connettore "Blender", "Made by Blender Lab", Anthropic verified, aggiunto aprile 2026, estensione v1.0.1 (claude.com/marketplace/connectors/blender); annuncio Anthropic "Claude for Creative Work", 28-04-2026. "5.1+" e "sperimentale" solo da fonti di terzi | A + C |
| B1b | Licenza GPL, avvio come server TCP/REST (GPT) | **NON VERIFICABILE** | blender.org e projects.blender.org bloccati | — |
| B2 | MCP for Blender: MIT fino a 2.3.4, GPL da 2.4.0 (GPT) | **PARZIALE** | Il README dice così, ma l'artefatto PyPI 2.4.0 è ancora MIT; il primo GPL è 2.4.1 (01-12-2026) | A |
| B2b | `npm install -g mcp-for-blender` (GPT) | **FALSO** | npm 404. È un pacchetto PyPI: `uvx mcp-for-blender` | A |
| B2c | "Attivo (agg. 2024)" (GPT) | **FALSO** | Nasce nel 2025; v2.5.2 dell'08-12-2026, 36 release da settembre | A |
| B3 | axcel-blade/Blender-MCP, MIT, v1.9.0, 339 strumenti (GPT) | **VERO con riserva** | 339 solo con `BLENDER_MCP_TOOL_PROFILE=full`; di base 16; il README dice «~340», 339 è il conteggio nel sorgente | A |
| B3b | `npm install -g blender-mcp` per axcel-blade (GPT) | **FALSO** | Il nome npm è di un altro progetto (react-frameui, 7 strumenti) | A |
| B4 | `look(mode="angles")` e `look(mode="frames")` (Gemini) | **VERO per MCP for Blender** | Lo strumento `look` ha le modalità viewport, camera, angles, frames; axcel-blade ha "angles" ma non "frames" | A |
| B6 | "ie3 Design Bridge MCP" per Blender, `npx -y blender-mcp-server@latest`, `npx skills add ia-blender` (GPT) | **FALSO / confuso** | Design Bridge by IE3 è l'MCP di **Illustrator** (README ie3jp); `blender-mcp-server` e `ia-blender` danno npm 404 | A/B |
| B7 | "Blender MCP ★37K" (INF2) | **NON VERIFICABILE** (stelle) | — | — |
| B8 | `blender -b scene.blend -a`; motion blur 0.5 = 180° (Gemini) | **NON VERIFICATO QUI** | Manuale Blender bloccato; è la sintassi standard | — |

### Motion
| # | Affermazione | Verdetto | Prova | Liv. |
|---|---|---|---|---|
| M1 | Remotion gratis fino a 3 persone, source-available (GPT) | **VERO** | LICENSE.md 4.0.549 e FAQ; il freelance che consegna solo l'MP4 non conta i dipendenti del cliente; Company $25/mese a persona o $0,01 a render (minimo $100) | A |
| M1b | `npm i -g @remotion/cli`, `npx remotion create`, `npx remotion init` (GPT) | **FALSO** | La CLI 4.0.549 risponde "Command not found"; lo scaffolding è `npx create-video@latest` | A |
| M1c | Skill ufficiali in `remotion-dev/claude-code-plugin` (GPT), `remotion-dev/skills` (Gemini) | **VERO entrambi** | Plugin: `claude plugin install remotion@remotion`; skill: `npx remotion skills add` | A |
| M1d | `npx remotion add @remotion/player` "installa skill" (GPT) | **PARZIALE** | Il comando è valido, ma installa il pacchetto npm del Player, non skill | A |
| M1e | `@remotion/google-charts` (GPT) | **FALSO** | npm 404; `@remotion/lottie`, `/rive`, `/gsap` esistono | A |
| M1f | Overlay alfa con `--codec=prores --prores-profile=4444 --image-format=png` (Gemini) | **INCOMPLETO** | Serve anche `--pixel-format=yuva444p10le`; il formato predefinito è yuv420p (render-media.ts) | A |
| M1g | Molle mass/stiffness/damping (Gemini) | **SCELTA STILISTICA** | I valori predefiniti di `spring()` sono 1/100/10 | A |
| M2 | HyperFrames: Apache-2.0, Node 22.19+, `npx skills add heygen-com/hyperframes`, Studio gratis (GPT) | **VERO** | README e package.json; Studio ha un piano gratis (20.000 crediti una volta), Pro $25/mese | A/B |
| M2b | `npx hyperframes skills add heygen-com/hyperframes` (GPT, tabella) | **FALSO nella forma** | Le forme reali sono `npx skills add heygen-com/hyperframes` o `npx hyperframes skills update` | B |
| M2c | `npx hyperframes init reel` (INF2) | **VERO** | README: `npx hyperframes init my-video` | B |
| M3 | Manim, MIT, `pip install manim` (GPT) | **VERO** | 0.22.1, Python 3.11+ | A |
| M4 | "Motion Skills", "Three.js Skills" (INF1) | **PARZIALE** | CloudAI-X/threejs-skills esiste (MIT); le voci "Motion Skills" non sono identificabili con certezza | A/C |
| M5 | MotionClone "clona stili di movimento" (INF1) | **FUORVIANTE** | Modello di ricerca (ICLR 2025), richiede GPU CUDA, senza LICENSE; non è motion design | A |

### Claude
| # | Affermazione | Verdetto | Prova | Liv. |
|---|---|---|---|---|
| C1 | `npm i -g @claude/cli` (GPT) | **INVENTATO** | npm 404. Reale: `irm https://claude.ai/install.ps1 \| iex` (Windows), `curl -fsSL https://claude.ai/install.sh \| bash` (Mac), `winget install Anthropic.ClaudeCode` | A |
| C1b | `claude mcp call elevenlabs {...}` (GPT) | **FALSO** | Testato sul binario: "unknown command 'call'" | T/A |
| C1c | `claude plugin install <nome>` (GPT) | **PARZIALE** | La forma è `<plugin>@<marketplace>` | A |
| C2 | Skill da "30–50 token" (GPT) | **SENZA FONTE** | La documentazione dice che si caricano prima nome e descrizione, troncati a 1.536 caratteri | A |
| C3 | Attenzione che "degrada oltre 100–200k" (GPT) | **SENZA FONTE** | Non c'è nella documentazione ufficiale | — |
| C4 | "Tier 3 computer use max 5%, vietato per keyframe" (Gemini) | **INTERPRETAZIONE** | Il computer use esiste in Desktop su Windows e Mac (Pro); la regola del 5% è di Gemini | A + giudizio |
| C5 | Cowork comanda MCP locali | **VERO, con condizione** | Anche in cloud, MCP locali, file e computer use richiedono l'app Desktop aperta e collegata | A |
| C6 | "Claude Code: paid plan" (INF2) | **VERO** | Il piano Free non include Claude Code | A |

### Adobe
| # | Affermazione | Verdetto | Prova | Liv. |
|---|---|---|---|---|
| A1 | "Adobe non offre un MCP ufficiale" (GPT) | **FALSO** | Plugin/connettore "Adobe for creativity" di Adobe (3.5.0, Apache-2.0, `adobe-creativity.adobe.io/mcp`): solo operazioni cloud; c'è anche l'MCP integrato in Illustrator Beta 30.4+ (B, secondo ie3jp) | A/B |
| A2 | Dakkshin/after-effects-mcp, MIT, AE 2022+, Win/Mac (GPT) | **VERO** | README e LICENSE | A |
| A2b | "Attivo (agg. 2023)" (GPT) | **FALSO** | Dipendenze del 2026; copyright 2025 | A (inferenza) |
| A2c | `npm install -g @aarderal/claude-mcp-ae` (GPT) | **INVENTATO** | npm 404, ricerca "aarderal" vuota; il nome è libero (rischio di registrazione malevola) | A |
| A3 | Premiere MCP hetpatel-11, MIT, "composer install" (GPT) | **PARZIALE** | MIT sì; installazione reale `npm install -g adobe-premiere-pro-mcp` + `premiere-pro-mcp --install-cep`; 283 strumenti; `verify_premiere_connection` (Gemini) **VERO** | B |
| A4 | Photoshop MCP alisaitteke, 111 strumenti + 17 ricette (GPT) | **VERO** | README: 128 = 111 + 17; MIT, non ufficiale. Il comando reale è `claude mcp add photoshop -- npx -y @alisaitteke/photoshop-mcp` | B |
| A5 | Illustrator MCP ie3jp, 66 strumenti, `npm install -g illustrator-mcp-server` (GPT) | **VERO** (il comando consigliato è `npx -y illustrator-mcp-server@latest`) | README e npm 1.14.0 | A/B |
| A6 | AJSMonty/adobe-mcp (Gemini) | **VERO** | 72 strumenti, 10+ app incluse AE e Blender; MIT | B |
| A7 | "Flexile" come MCP di AE (Gemini) | **NON IDENTIFICATO** | Nessuna traccia | — |
| A8 | `aerender … -OMtemplate "High Quality"` (Gemini) | **PARZIALE** | Gli argomenti esistono in codice di terzi; il template "High Quality" non è verificato | C |

### AI, audio, editing, infografiche
| # | Affermazione | Verdetto | Prova | Liv. |
|---|---|---|---|---|
| G1 | ElevenLabs MCP ufficiale, a pagamento (GPT) | **PARZIALE** | Ufficiale sì, MIT; piano gratis da 10k crediti/mese; MCP ospitato OAuth | B |
| G2 | fal.ai MCP (Gemini) | **VERO** | Server remoto ufficiale `mcp.fal.ai/mcp-relay`, a consumo, con `get_pricing` | B |
| G3 | Piper e Kokoro voci gratis (INF2) | **VERO** | Kokoro Apache-2.0; Piper 1.9.0 **GPL-3.0** | A |
| G4 | ChatCut con MCP e export XML (GPT, Gemini) | **NON VERIFICATO** | Sito non letto | — |
| I1 | "Tutti i 34 repo sono gratis" (INF2) | **FALSO** | video-use richiede ElevenLabs Scribe; OpenMontage è AGPL; AI Shorts Gen richiede API a pagamento | A/B |
| I2 | Ghost Editor "Simple markdown editor" (INF1) | **FALSO** | kurbaitaev/ghost-editor è una skill per reel su Mac Apple Silicon | B |
| I3 | FavStash come repo (INF2) | **DUBBIO** | Sembra un servizio SaaS (solo snippet) | C |
| I4 | Stelle di tutti i repo | **NON VERIFICABILE** | API GitHub bloccata | — |

### Comandi FFmpeg (testati, livello T)
| Comando | Esito |
|---|---|
| `-vsync cfr` | Funziona ma è deprecato ("Use -fps_mode") |
| `select='not(mod(N\,30))'` | **Errore** ("Undefined constant"); con `n` funziona |
| `-c:a pcm_s16le` in `.mp4` | FFmpeg 6.1 lo scrive; la compatibilità con gli NLE non è testata → `.mov` |
| `ebur128=peak=true`, `loudnorm=I=-14:TP=-1:LRA=11`, `drawbox` | Funzionano |
| `prores_ks -profile:v 4444 -pix_fmt yuva444p10le` | Funziona; l'alfa c'è |

## 2. Le affermazioni inventate
- `npm i -g @claude/cli`
- `claude mcp call`
- `npm install -g @aarderal/claude-mcp-ae`
- `npm install -g mcp-for-blender`
- `npx -y blender-mcp-server@latest`
- `npx skills add ia-blender`
- `npx remotion create` / `npx remotion init`
- `@remotion/google-charts`
- "Flexile"
- "30–50 token per skill"

## 3. Le intuizioni che restano (passate nel manuale)
- Da Gemini:
  - il ciclo con controllo visivo (`look` di MCP for Blender);
  - `verify_premiere_connection` prima di toccare Premiere;
  - la catena bozza a bassa risoluzione → HD;
  - l'uso del computer use solo come ultima risorsa.
- Da GPT: la mappa per categorie e l'avviso sulle licenze (GPL di MCP for Blender, source-available di Remotion).
- Dalle infografiche:
  - HyperFrames, faster-whisper, auto-editor e Demucs come strumenti gratis;
  - la mappa per fasi (registra → trascrivi → taglia → audio → motion → consegna).
- Dalle verifiche di questa sessione:
  - il connettore Adobe ufficiale non comanda le app desktop;
  - Cowork richiede Desktop aperto per gli MCP locali;
  - Remotion è gratis per un freelance che consegna MP4;
  - il master dell'artista non si normalizza.

## 4. Robustezza
- **Lavoro fatto.** Sei esploratori in parallelo, poi chiusura dei gap fatta in prima persona: i riavvii del container hanno interrotto gli agenti. I file di lavoro di quella sessione non sono stati conservati.
- **Verificatore cieco.** 15 gruppi di affermazioni controllati contro i file scaricati: tutti supportati. Dei 5 rilievi, 4 sono corretti nel manuale (versione 1.0.1 del connettore Blender, ~340 strumenti, disaccordo GPL 2.4.0/2.4.1, comando Photoshop); il quinto (supporto Mac dell'MCP di After Effects) è respinto: install-bridge.js ha un ramo `isMac` con i percorsi /Applications.
- **Contro-prova.** Il controllo di possibilità è stato fatto su versioni e date (ad esempio la licenza GPL attribuita alla 2.4.0 contro l'artefatto PyPI).
- **Lacune dichiarate.**
  - Pagina blender.org/lab/mcp-server: versione, licenza, trasporto.
  - Zone sicure ufficiali delle piattaforme.
  - ChatCut.
  - Stelle GitHub.

## 5. Seconda verifica (2026-12-10, manuale v2)

Fatta per il manuale v2 (memoria del gusto, reverse engineering, catalogo skill). Fonti: catalogo dei plugin e
dei connettori dell'account claude.ai, lo zip `reanimate-main.zip` caricato dall'utente, test eseguiti qui.

| # | Affermazione | Verdetto | Prova | Liv. |
|---|---|---|---|---|
| V1 | Il plugin Remotion è nella directory dei plugin di Anthropic | **VERO** | Catalogo: "Remotion", autore Remotion, versione 4.0.528, 12 skill (`remotion-best-practices`, `remotion-create`, `remotion-render`, `remotion-captions`…); non attivo sull'account | A |
| V2 | HyperFrames è nella directory dei plugin di Anthropic | **NON TROVATO** | Ricerca "hyperframes", "heygen": nessun risultato. Si installa da Claude Code (`hyperframes@hyperframes`) | A |
| V3 | L'utente ha già il connettore Blender | **NON a livello di account** | Elenco dei connettori dell'account: Adobe, Exa, higgsfield, invideo Editor collegati; Higgsfield AI, perplexity, Three.js 3D Viewer incompleti; nessun Blender. Un'estensione locale di Desktop non compare in questo elenco: va controllata sul PC (manuale §10.2) | A |
| V4 | reanimate: MIT, lavora anche da mp4/gif | **VERO** | LICENSE e SKILL.md nello zip; `frames.ts` legge il video ed estrae i fotogrammi, `compare.ts` confronta fotogramma per fotogramma (testati qui con Bun 1.4.4 su un video di prova) | A + T |
| V5 | reanimate: contact sheet senza installazioni extra | **FALSO** | `sheet.ts` usa Playwright/Chromium 1.64.1: senza quel browser si ferma. `setup.sh` lo installa | T |
| V6 | reanimate gira su Windows | **NON VERIFICATO** | Il README dice "Windows is untested" | B |
| V7 | Gli script di reanimate fanno chiamate di rete o eseguono comandi arbitrari | **Solo l'uso di rete previsto** | `capture.ts` apre in Chromium l'URL che gli dai (`page.goto`); `setup.sh` scarica una volta i pacchetti npm e Chromium. Nessun `fetch`. L'unico programma esterno avviato è ffmpeg (`spawnSync` in `lib.ts` e `frames.ts`) | A |
| V8 | Motion Reel consegna a −14 LUFS | **VERO (autodichiarato)** | Descrizione nel catalogo dei plugin: "frame-exact 16:9 / 9:16 / 1:1 delivery at -14 LUFS" → in conflitto con "il master non si tocca" | B |
| V9 | FontHound è gratis | **NON VERIFICATO** | Il catalogo dice "Windows app, free trial" | B |

**Comandi FFmpeg nuovi (livello T, FFmpeg 6.1.1)**, provati su un video di prova di 4 s con un taglio a 2 s:
- `select='gt(scene,0.3)',showinfo` → trova il taglio a `pts_time:2`;
- `hstack=inputs=2` (affiancato), `blend=all_mode=difference` (differenza), `-lavfi ssim` (SSIM All 0.99 su una copia
  schiarita del 5 %), `fps=2,scale=320:-1` (fotogrammi), `palettegen=max_colors=8` (palette): funzionano tutti.

**Lacune dichiarate**: il connettore Blender sul PC dell'utente (visibile solo da lì), la pagina
blender.org/lab/mcp-server, il comando d'installazione di Bun su Windows, il funzionamento di reanimate su
Windows, se un plugin attivato sull'account arriva anche in Claude Code.

### 5.1 Aggiornamento (2026-12-10, manuale v2.1)
- **Comando "passo due"** `fps=12,noise=alls=6:allf=t` + `-r 24`: provato con FFmpeg 6.1.1 → uscita 24/1, ogni posa tenuta
  2 fotogrammi (livello T). Taglio di prova `-ss 0 -t 5 -c copy`: funziona (T).
- **Plugin dell'account**: ancora nessuno. L'utente dice di aver installato Remotion e HyperFrames in un'altra chat:
  quindi in Claude Code sul PC, non verificabile da qui.
- **invideo Editor**: collegato all'account; il catalogo non mostra né descrizione né strumenti → ⚪.
- **Connettore Blender**: secondo l'utente funziona solo nelle sessioni locali; coerente con quanto visto qui (assente
  dai connettori dell'account).
- **Adobe**: spento dall'utente.
- **Skill dell'account** (515 elencate): nessuna skill FFmpeg; per il video solo le skill ECC (`video-editing`,
  `remotion-video-creation`, `short-video-distribution`, `fal-ai-media`, `taste`…). Nessun plugin attivo.
- **ffmpeg-llm** e **watch-video**: presenti nella directory dei plugin di Anthropic (catalogo letto il 2026-12-10),
  non provati qui (livello A per l'esistenza, ⚪ per il funzionamento).
- **Finitura stop motion a due ingressi** (`-map 0:v -map 1:a?`, audio copiato): provata con FFmpeg 6.1.1 (livello T)
  con audio AAC (audio identico bit per bit all'originale), senza audio (esce solo video) e con PCM in .mov.
  A 24/25/30 fps (`fps=12`/`12.5`/`15` con `-r 24`/`25`/`30`) ogni posa è tenuta esattamente 2 fotogrammi. `-shortest` tolto:
  tagliava l'ultima posa.
- **ffmpeg-llm**: attivato dall'utente sull'account durante la sessione; le sue skill (`ffmpeg-llm:ffmpeg`,
  `ffmpeg-llm:ffmpeg-command`) e l'agente `ffmpeg-expert` sono comparsi in questa sessione di Claude Code (livello A).

### 5.2 Altri strumenti richiesti dall'utente (2026-12-10, manuale v2.2)
Fonti: registro PyPI (JSON), README e LICENSE grezzi su raw.githubusercontent.com, ricerca repository dell'API GitHub
(ora raggiungibile), elenco delle 515 skill dell'account.

| Strumento | Verdetto | Prova | Liv. |
|---|---|---|---|
| Installati sull'account? | **NO, nessuno** | nessuna skill con three/whisper/ghost/shorts/clone/yt-dlp; solo ECC `motion-*` (UI web) | A |
| Three.js Skills = CloudAI-X/threejs-skills | **VERO** | README: 13 skill, three.js r186, `npx skills add cloudai-x/threejs-skills`; LICENSE presente | A/B |
| "Claude Shorts" = AgriciDaniel/claude-shorts | **PROBABILE** (nome identico) | README: video lungo → clip verticali, faster-whisper + Remotion; Windows solo con WSL 2; MIT. Omonimi: mromidev/claude-animated-shorts (corti animati three.js) e altri | B |
| Ghost Editor = kurbaitaev/ghost-editor | **VERO** | README: reel talking-head, 19 stili, Mac Apple silicon, Windows port non provato da v0.3.0, MIT | B |
| Whisper | **VERO** | PyPI: faster-whisper 1.2.1 MIT, openai-whisper 20250625 MIT, whisperx 3.8.6 BSD-2 | A |
| "YouTube DLP" = yt-dlp | **VERO** | PyPI: yt-dlp 2026.12.6, Unlicense, Python 3.11+ | A |
| "Motion Skill" | **AMBIGUO** | Candidati: charlie947/motion-graphics-skills (MIT, 15 skill su HyperFrames) e Barty-Bart/motion-graphics (MIT dal README; GitHub: NOASSERTION) | B |
| MotionClone | **DUE PROGETTI** | LPengYang/MotionClone (ICLR 2025, nessuna licenza, ultimo push 2025-06); blixvip/MotionClone (MIT, Windows, rifà un video come progetto HyperFrames, richiede Codex CLI + account ChatGPT; costi e limiti del tuo account, fotogrammi inviati a ChatGPT) | B |

Nessuno di questi è stato eseguito qui; le stelle GitHub non sono usate come criterio.

### 5.3 invideo dal vivo e pacchetti delle skill (2026-12-10, manuale v2.3)
| Cosa | Verdetto | Prova | Liv. |
|---|---|---|---|
| invideo Editor fa video-to-video? | **NO** (nessun modello di generazione video; ci sono modelli a crediti per upscale e scontorno video) | Connettore acceso dall'utente: SDK 1.6.0, generatori disponibili `audio_tools`, `image_tools`, `video_tools` (taglio, loop, inversione, scene, audio, frame) e `nanobanana_2` (solo immagini, 0,24/0,32/0,48 crediti a 1K/2K/4K); nessun modello video | T |
| invideo: costi dell'account | piano free, 10 crediti, generazione non inclusa | `current_user` | T |
| invideo: cosa è gratis | modifiche, export video e progetto Premiere/Final Cut/DaVinci, letture (metadati, fotogrammi, loudness, beat, sezioni, tonalità) | descrizioni degli strumenti `export` e `media` | A |
| `npx skills add` (skills 1.10.1) con `-g -a claude-code -y` | **funziona** | in una cartella home di prova: 13 skill threejs, 15 di charlie947, 6 di Barty-Bart copiate in `~/.claude/skills` | T |
| Licenze dei 4 repository | **MIT** | file LICENSE di cloudai-x, charlie947, Barty-Bart (ora presente) e AgriciDaniel | T |
| Suoni di Barty-Bart | 109 file CC0 nel repo; 41 Mixkit scaricati al momento | `LICENSES.md` della skill e `manifest.json` | B |
| claude-shorts `install.sh` | **richiede rsync** | eseguito in una home di prova: si ferma con `rsync: command not found` | T |
| Whisper e yt-dlp | si installano | venv: faster-whisper 1.2.1, yt-dlp 2026.12.06; le opzioni usate nella skill esistono in `yt-dlp --help` | T |
| `trascrivi.py` | **funziona** con un modello finto | escono SRT per frase, SRT per parola, JSON; la parola sotto soglia viene segnalata; il file audio resta identico (md5). Il modello vero non si scarica da qui (Hugging Face bloccato dalla rete della sessione) | T (parziale) |
| Zip per l'account | struttura corretta | 5 zip, ognuno con `<nome>/SKILL.md` alla radice; caricamento su claude.ai non provabile da qui | T / ⚪ |

Codice delle skill di terzi letto prima di impacchettarlo: nessuna chiamata di rete oltre all'installazione dei
pacchetti, al download di SAM 2 (Hugging Face) e dei suoni Mixkit, e ai font Google nelle pagine di confronto di
motion-broll; nessuna richiesta di chiavi.

### 5.4 Le quattro skill chieste dopo e le correzioni della revisione (2026-12-10, manuale v2.3)
| Cosa | Verdetto | Prova | Liv. |
|---|---|---|---|
| "CK42BB Vox Explainer Skill" = CK42BB/vox-explainer-skill | **VERO**, MIT | ricerca repository GitHub + LICENSE; pipeline su Atlas Cloud a pagamento (`ATLASCLOUD_API_KEY`) | A |
| "Bang Tutorial Bang Motion" = bangtutorial/bang-motion | **VERO**, MIT | idem; esiste anche una copia di un altro utente (`eduardoferreira465-sys/https-github.com-bangtutorial-bang-motion`), scartata | A |
| "Cloveric Claude Drawing Skill" = cloveric/claude-drawing-skill | **VERO**, MIT | idem; nome `claude绘图` non valido per una skill, descrizione di 31.274 caratteri, `SKILL.md` di 372.580 caratteri | T |
| "Alchaincyf Huashu Art Motion" = alchaincyf/huashu-art-motion | **VERO**, MIT | idem; voce clonata facoltativa su Volcengine (a pagamento); `fetch_reference.py` scarica da Wikimedia Commons | A |
| `npx skills add` dei quattro | installati | home di prova: bang-motion, huashu-art-motion, `claude` (Claude Drawing), e vox-explainer di CK42BB che **sovrascrive** quello di charlie947 (l'installatore scrive "overwrites") | T |
| Zip delle nove skill | struttura e frontmatter validi | nome `[a-z0-9-]`, senza "claude"/"anthropic", descrizione ≤ 1.024 caratteri, nome = cartella (controllato con PyYAML) | T |
| `trascrivi.py`, ripiego sulla CPU | **funziona** | finto modello che fallisce sulla GPU con "cublas64_12.dll is not found" durante la lettura dei segmenti: lo script riprova sulla CPU con int8 ed esce regolarmente | T |
| `yt-dlp -S "vcodec:h264,res,acodec:m4a"` | opzione accettata | yt-dlp 2026.12.06 arriva al passo dell'URL senza errori di opzione | T |

### 5.5 Caricamenti rifiutati e pacchetti rifatti (2026-12-10, manuale v2.4)
**Correzione:** le righe "Zip per l'account" di §5.3 e "Zip delle nove skill" di §5.4 controllavano solo la radice e il
frontmatter: **tre zip su nove erano sbagliati** (e un quarto troppo pieno). Lo ha scoperto l'utente caricandoli.

| Cosa | Verdetto | Prova | Liv. |
|---|---|---|---|
| Regole di claude.ai per uno zip di skill | un solo `SKILL.md`, ≤ 200 file, `description` ≤ 1.024 caratteri | messaggi d'errore riportati dall'utente: "exactly one SKILL.md file. Currently there are 7" (barty) e "14" (threejs), "too many files (maximum 200)" (huashu), "description … at most 1024 characters" (reanimate-main); "Plugin failed validation with 2 errors" (motion-graphics-skills, 16 SKILL.md) | T (utente) |
| Caricati senza errori | bang-motion, disegno-procedurale, trascrizione-whisper, scarica-riferimento, vox-explainer-atlas | elenco delle skill attive nella sessione | T |
| `controlla_zip.py` riconosce gli errori | **sì** | sui vecchi zip dà `BAD` proprio per threejs (14 SKILL.md), motion-graphics (16) e barty (7); `OK` sui 5 caricati | T |
| Zip rifatti | tutti `OK` (superato da §5.6: huashu, hyperframes-video e ghost-editor rifiutati per gli zip interni) | threejs 15 file, motion-graphics 19, barty 152, huashu 139 (motore in `scripts/engine.zip`), reanimate 19 (descrizione 861), hyperframes-video 131 (Apache-2.0), ghost-editor 4 (repo in zip interno, 12 MB) | T |
| Riferimenti dopo la rinomina `SKILL.md` → `GUIDE.md` | coerenti | gli indici puntano a `guide/<nome>/GUIDE.md`; nelle guide i riferimenti a `SKILL.md` sono spiegati dall'indice; `<SKILLS>` di HyperFrames = cartella `guide/` | T |
| Caricamento dei nuovi zip su claude.ai | ⚪ da fare dall'utente | non possibile da qui; peso massimo accettato non noto (huashu 26 MB, ghost-editor 12 MB) | ⚪ |
| Remotion sull'account | plugin della directory Anthropic (12 skill, autore Remotion, 4.0.528) | ricerca nel catalogo plugin, scheda di installazione mostrata all'utente | T |
| Nomi cinesi in huashu (revisione) | **corretto** | la prima versione, fatta con `zip` senza lingua UTF-8, aveva 99 nomi senza flag UTF-8 (Python li estraeva storpiati); rifatta con Python `zipfile`, anche `scripts/engine.zip`: 0 nomi errati; `controlla_zip.py` ora lo controlla | T |
| Remotion e HyperFrames "spariti" | non spariti: installati in Claude Code sul PC, che non li mostra sull'account | §4 del manuale | A |

### 5.6 Niente zip dentro gli zip (2026-12-11, manuale v2.5)
| Cosa | Verdetto | Prova | Liv. |
|---|---|---|---|
| Caricati con gli zip v2.4 | threejs-skills, motion-graphics-skills, barty-motion-graphics, reanimate; plugin Remotion | elenco delle skill attive nella sessione del 2026-12-11 | T |
| Rifiutati: huashu-art-motion, hyperframes-video, ghost-editor | regola nuova: **nessuno zip dentro lo zip** | errore riportato dall'utente: "Zip cannot contain nested zip files" | T (utente) |
| Zip rifatti senza zip interni | tutti `OK` | huashu 138 file (senza `scripts/engine/`), hyperframes-video 144, hyperframes-media 142 (`media-use` separata), ghost-editor 188 (senza script); `controlla_zip.py` ora segnala `.zip`/`.skill` interni (il vecchio hyperframes-video risulta `BAD`) | T |
| Cosa si perde sull'account | il render di huashu e di ghost-editor; il corpus di test di remotion-to-hyperframes | le guide lo dicono; il render resta sul PC (B5, B9, §10.4) | A |
| Caricamento dei 4 nuovi zip | ⚪ da fare dall'utente | — | ⚪ |
