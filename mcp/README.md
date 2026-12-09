# VFX SYNTECH per Claude, ChatGPT, Gemini, Cursor e Codex (server MCP)

Questo server collega **VFX SYNTECH** alle intelligenze artificiali che usi ogni giorno. Tu scrivi in italiano cosa vuoi ("blob tracker e analog su questo clip, in 21:9", "questo effetto solo da 0:12 a 0:20", "più forte sul drop"), e l'AI lavora come il pannello AI dell'app, con tre ruoli:

1. **Art Director**: guarda il tuo video (un foglio di fotogrammi con i tempi) e ascolta la musica (BPM, drop), poi ti mostra **3 anteprime A/B/C** tra cui scegliere. Se nessuna va bene, ti chiede perché e ne fa altre 3.
2. **Agent**: applica la variante scelta: parametri, finestre temporali (da / a, con dissolvenza), spinte sul drop, formato (21:9, 9:16, bande nere).
3. **Optimizer**: prima del render controlla ogni impostazione (effetto che non si vede, bianchi bruciati, ordine sbagliato, audio spento...) e corregge. Poi esporta l'MP4 **al massimo della qualità, della stessa durata dell'originale**.

- Funziona **sul tuo computer**: i tuoi video non vengono caricati da nessuna parte (tranne se usi la modalità remota, vedi sotto).
- Gli effetti sono gli stessi dell'app: Analog State (VHS/CRT), Anamorphic, Bokeh, Blob Reveal, Blob Tracker, Invisible, Time Machine, Quadtree, Pointcloud, Painting.
- Include una **skill da direttore** (`skills/vfx-syntech`) che insegna all'AI i tre ruoli, i look trap / rap / drill / hyperpop, le regole di catena e il beat sync. Per i client senza skill (ChatGPT, Gemini web) la stessa guida è la risorsa `syntech://guide` e le istruzioni del server.

Sicurezza e privacy: leggi [SECURITY.md](SECURITY.md).

---

## 1. Cosa serve

| Cosa | Perché |
|---|---|
| **Node.js 20.11 o più nuovo** ([nodejs.org](https://nodejs.org), scegli LTS) | fa girare il server |
| **Google Chrome** (o Microsoft Edge) installato | il render usa un browser nascosto. Niente Chrome? Vedi "Problemi" |
| Un client AI: Claude Desktop, Claude Code, Gemini CLI, Cursor, Codex... | è la chat da cui comandi |
| Spazio e pazienza | senza scheda video il render dura circa **1 secondo per fotogramma a 1080p** (un clip di 10 s a 30 fps = circa 5 minuti). `check_render` ti dà la stima prima di partire |

Con il file `.mcpb` (consigliato) non devi installare dipendenze: il pacchetto è completo. Claude Desktop di solito usa il proprio Node; se ti dice che manca Node, installalo da nodejs.org.

I formati dei client cambiano spesso. Quanto scritto qui è stato verificato su documentazione ufficiale a dicembre 2026, tranne dove indicato "non verificato": se un menu non corrisponde, cerca la voce "MCP" / "Connectors" nella documentazione del client. Dettagli per ogni client in [docs/clients.md](docs/clients.md).

---

## 2. Installazione veloce (scegli il tuo client)

### Claude Desktop, metodo facile: estensione `.mcpb`

1. Costruisci il file (una volta sola, da un terminale nella cartella del progetto):
   ```bash
   cd mcp
   npm install
   npm run build
   node scripts/pack.mjs
   ```
   Alla fine trovi `mcp/build/vfx-syntech-0.1.0.mcpb` (circa 40 MB, contiene tutto: non scarica nulla).
2. **Doppio clic** sul file `.mcpb`, oppure trascinalo nella finestra di Claude Desktop, oppure Impostazioni > Estensioni > Impostazioni avanzate > "Installa estensione..." (le etichette esatte possono variare con la lingua e la versione).
3. Claude Desktop ti chiede due cartelle: **dove tieni i video** (puoi sceglierne più di una) e **dove salvare i render**. Il browser (Chrome) di solito non va indicato.
4. Apri una nuova chat: l'estensione "VFX SYNTECH" è attiva. Scrivi per esempio:
   > Dammi 3 look per il video ~/Movies/clip.mp4: blob tracker con estetica analog

Claude Desktop può anche collegarsi a un **server remoto** come un connettore personalizzato (vedi sotto, "claude.ai").

### Claude Desktop, metodo manuale (file di configurazione)

Per i server locali (stdio) esiste ancora il file `claude_desktop_config.json`: macOS `~/Library/Application Support/Claude/claude_desktop_config.json`, Windows `%APPDATA%\Claude\claude_desktop_config.json` (il percorso del menu che lo apre non è stato riverificato). Aggiungi:

```json
{
  "mcpServers": {
    "vfx-syntech": {
      "command": "node",
      "args": ["/PERCORSO/VFX-STATE-SYNTECH/mcp/bin/launch.mjs"],
      "env": {
        "VFX_SYNTECH_ROOTS": "/Users/tuo-nome/Movies,/Users/tuo-nome/Desktop",
        "VFX_SYNTECH_OUTPUT_DIR": "/Users/tuo-nome/VFX-Syntech-Renders"
      }
    }
  }
}
```

Su Windows usa `"C:\\Users\\tuo-nome\\...\\mcp\\bin\\launch.mjs"` (doppi backslash). Riavvia Claude Desktop. **Il primo avvio** installa le dipendenze da solo (uno o due minuti): è normale.

### Claude Code (da terminale)

Opzione A, **plugin** (installa anche la skill da direttore):
```
/plugin marketplace add stateeeee/vfx-state-syntech
/plugin install vfx-syntech@vfx-syntech
```
Al primo avvio di una sessione il plugin installa da solo, in background, le dipendenze del server (`npm ci --ignore-scripts` dal lockfile + build, circa un minuto, una volta sola). Non esegue nient'altro.

Opzione B, solo il server locale:
```bash
claude mcp add vfx-syntech -- node /PERCORSO/VFX-STATE-SYNTECH/mcp/bin/launch.mjs
```
Per dare più cartelle: `claude mcp add vfx-syntech -e VFX_SYNTECH_ROOTS=/Users/tu/Movies,/Volumes/SSD/clip -- node /PERCORSO/mcp/bin/launch.mjs`.

Opzione C, server **remoto**:
```bash
claude mcp add --transport http vfx-syntech https://mcp.tuodominio.it/mcp
```
poi in una sessione `/mcp`, scegli `vfx-syntech` e accedi dal browser (oppure `claude mcp login vfx-syntech` dal terminale).

### Gemini CLI

```bash
gemini extensions link /PERCORSO/VFX-STATE-SYNTECH/mcp
```
(l'estensione è la cartella `mcp`, con `gemini-extension.json` e `GEMINI.md`). Oppure a mano in `~/.gemini/settings.json`:
```json
{ "mcpServers": { "vfx-syntech": { "command": "node", "args": ["/PERCORSO/VFX-STATE-SYNTECH/mcp/bin/launch.mjs"] } } }
```
Server remoto: `gemini mcp add --transport http vfx-syntech https://mcp.tuodominio.it/mcp`, poi nella CLI `/mcp auth` (serve un browser sul tuo computer; evita i trattini bassi nel nome). L'app web di Gemini permette app personalizzate con l'URL di un server MCP solo in alcuni account e regioni (non verificato per il tuo): vedi docs/clients.md.

### Cursor

`~/.cursor/mcp.json` (oppure `.cursor/mcp.json` nel progetto). Locale:
```json
{
  "mcpServers": {
    "vfx-syntech": {
      "command": "node",
      "args": ["/PERCORSO/VFX-STATE-SYNTECH/mcp/bin/launch.mjs"],
      "env": { "VFX_SYNTECH_ROOTS": "/Users/tuo-nome/Movies" }
    }
  }
}
```
Remoto: `{ "mcpServers": { "vfx-syntech": { "url": "https://mcp.tuodominio.it/mcp" } } }`.

### VS Code (GitHub Copilot)

`.vscode/mcp.json`: la chiave è **`servers`** (non `mcpServers`) e per un server remoto serve `"type": "http"`:
```json
{ "servers": { "vfx-syntech": { "type": "http", "url": "https://mcp.tuodominio.it/mcp" } } }
```
Oppure da terminale: `code --add-mcp '{"name":"vfx-syntech","type":"http","url":"https://mcp.tuodominio.it/mcp"}'`. Locale: `{"servers":{"vfx-syntech":{"type":"stdio","command":"node","args":["/PERCORSO/mcp/bin/launch.mjs"]}}}`.

### Codex (OpenAI)

Locale:
```bash
codex mcp add vfx-syntech -- node /PERCORSO/VFX-STATE-SYNTECH/mcp/bin/launch.mjs
```
oppure in `~/.codex/config.toml`:
```toml
[mcp_servers.vfx-syntech]
command = "node"
args = ["/PERCORSO/VFX-STATE-SYNTECH/mcp/bin/launch.mjs"]
startup_timeout_sec = 120   # il primo avvio installa le dipendenze
env = { VFX_SYNTECH_ROOTS = "/Users/tuo-nome/Movies" }
```
Remoto: `[mcp_servers.vfx-syntech]` con `url = "https://mcp.tuodominio.it/mcp"`, poi `codex mcp login vfx-syntech`.

### Windsurf

`~/.codeium/windsurf/mcp_config.json`; per un server remoto la chiave è `serverUrl` (non `url`): `{ "mcpServers": { "vfx-syntech": { "serverUrl": "https://mcp.tuodominio.it/mcp" } } }`.

### claude.ai (sito, telefono) e ChatGPT: server remoto

Questi due non possono leggere il tuo computer: serve un server **su Internet con HTTPS** (porta 443, certificato valido). Passi in breve (dettagli e file pronti in [docs/clients.md](docs/clients.md)):

1. Costruisci l'immagine dalla radice del repository: `docker build -f mcp/Dockerfile -t vfx-syntech-mcp .`
2. Avviala dietro un reverse proxy HTTPS (esempio **Caddy** con certificato automatico in `docs/clients.md`, oppure Fly.io / Render) con queste variabili:
   - `VFX_SYNTECH_PUBLIC_URL=https://mcp.tuodominio.it`
   - `VFX_SYNTECH_OWNER_PASSPHRASE=` una frase lunga (almeno 16 caratteri): è la tua password da proprietario
3. **claude.ai**: Personalizza (o Impostazioni) > Connettori > "+" > Aggiungi connettore personalizzato > URL `https://mcp.tuodominio.it/mcp` > scegli come accedere (OAuth con registrazione automatica) > Aggiungi > Connetti. Si apre la pagina di login del server: inserisci la passphrase (o un codice invito). Il piano gratuito ammette **un solo** connettore personalizzato.
4. **Telefono (app Claude)**: aggiungi il connettore dal sito o da Claude Desktop; poi lo usi anche dall'app del telefono (aggiungerlo direttamente dal telefono non è verificato). Vedi "Come si usa dal telefono".
5. **ChatGPT**: Impostazioni > App > Impostazioni avanzate > **Modalità sviluppatore**, poi "Crea app" con URL `https://mcp.tuodominio.it/mcp` e accesso OAuth. La disponibilità dipende dal piano (la guida OpenAI indica i piani Business ed Enterprise/Edu; per Plus/Pro non verificato) e dal sito web; da telefono non verificato. Le etichette cambiano spesso.
6. **Gratis su Oracle Cloud + DuckDNS** (guida passo passo, script pronti in `mcp/deploy/oracle/`): [docs/oracle.md](docs/oracle.md). Indirizzo scelto: `https://mcp.vfx-syntech.duckdns.org/mcp`.
7. In modalità remota il server **non legge il tuo disco**: per dare un video all'AI usa `create_upload_link` (vedi sotto).

---

## 3. Gli strumenti

| Strumento | Cosa fa | Ruolo |
|---|---|---|
| `list_effects` / `get_effect` | I dieci effetti e tutti i loro parametri (nome, intervallo, default) | tutti |
| `list_media` | Video, foto e audio che il server può leggere (locale) | footage |
| `create_upload_link` | Solo server remoto: link per caricare un file dal browser (anche da telefono) | footage |
| `inspect_media` | **Gli occhi dell'Art Director**: foglio di fotogrammi con i tempi + dimensioni, formato, fps, durata, BPM, drop, limiti dell'account | Art Director |
| `analyze_audio` | BPM, battere e sezioni di energia (intro, build, drop) di un brano o di un clip | Art Director / Agent |
| `preview_variants` | **Le 3 foto A/B/C**: tre look a confronto in un solo passaggio, piccole e veloci | Art Director |
| `preview_frame` | Anteprima di un fotogramma con la catena di effetti (anche in 21:9, 9:16...) | Agent |
| `check_render` | **L'Optimizer**: controlla gli argomenti finali (sorgente e uscita affiancate, errori, avvisi, stima del tempo) prima del render | Optimizer |
| `render_image` | PNG / JPEG / PDF a piena risoluzione (il PNG mantiene la trasparenza) | export |
| `render_video` | MP4 di tutto il video, frame per frame, stesso fps, **stessa durata** e audio dell'originale; oppure anima una foto | export |
| `get_job` / `list_jobs` / `cancel_job` | Segui, elenca o ferma i render lunghi | export |
| `save_preset` / `list_presets` / `get_preset` / `delete_preset` | Salva e riusa i tuoi look con un nome | tutti |

Ogni effetto della catena accetta `from` / `to` (finestra in secondi), `fade` (dissolvenza 0-5 s) e `cues` (cambi di parametri a un certo istante, per "più forte sul drop"). Tutte le anteprime e i render accettano `aspect` (`original`, `16:9`, `9:16`, `21:9`, `2.39:1`, `1:1`, `4:5`, qualsiasi `L:A`), `fit` (`crop` ritaglia, `bars` mette bande nere) e `focus_x` / `focus_y` (dove centrare il ritaglio).

Il server offre anche la **guida del direttore** (risorsa `syntech://guide`, per i client senza skill) e tre prompt pronti: `direct_music_video` (flusso completo), `three_looks` (solo le 3 anteprime) e `beat_synced_look`.

---

## 4. Esempi da scrivere in chat

- "Dammi 3 look per ~/Movies/clip.mp4: blob tracker con estetica analog." (arrivano A, B, C: scegli o dì cosa cambiare)
- "Prendo la B. Fammela in 21:9, da 0:12 a 0:20, con dissolvenza." Poi controllo e render a qualità 100.
- "Questo 16:9 mi serve verticale per i Reels, il soggetto sta a sinistra."
- "Analizza il beat di ~/Music/traccia.wav e sul drop fai il glitch più forte."
- "Look VHS trap, bande nere invece del ritaglio."
- "Metti in primo piano l'artista con il bokeh anamorfico, sfondo che si scioglie, grading freddo."
- "Rendi questa copertina ~/Pictures/cover.png in stile olio, PNG a piena risoluzione."
- "Salva il look come 'notte-blu' e usalo su ~/Movies/verso2.mp4."

Un'AI ben istruita non renderizza un video senza averti mostrato prima le anteprime (puoi dirle di saltarle) e controlla tutto con `check_render` prima dell'export.

---

## 4b. Come si usa dal telefono

Il server remoto non vede la galleria del telefono e gli **allegati della chat non arrivano al server**. Il flusso è:

1. Aggiungi il connettore dal sito o dal computer (una sola volta); sul telefono lo trovi nell'app Claude.
2. Scrivi: "Voglio un look VHS su un mio video". L'AI chiama `create_upload_link` e ti dà un link.
3. Apri il link **nel browser del telefono**, scegli il video dalla galleria e carica. Poi dì all'AI "fatto".
4. L'AI guarda il video (`inspect_media`), ti mostra le 3 anteprime A/B/C nella chat, tu rispondi "la B, più grana".
5. Alla fine ti dà un link di download del video finito (scade dopo un po').

Non è verificato che le immagini restituite dagli strumenti vengano mostrate in ogni app (Claude, ChatGPT): se non vedi le anteprime, l'AI deve darti il link di download del file salvato.

---

## 4c. Codici di accesso personali (clienti)

L'app è a pagamento: chi la compra riceve l'app **e** il suo **codice di accesso personale** per il server MCP (il link è dentro l'app, bottone MCP). Nessuna prova gratuita. Ogni codice è personale, ha il proprio spazio separato (preset, upload, render) e si revoca in qualsiasi momento, senza condividere la tua password.

```bash
docker exec -it vfx-syntech node dist/index.js invite create --label "Mario Rossi"
```

Predefiniti: **render video illimitati, nessuna filigrana, durata massima quella del server (600 s), validità 365 giorni, 20 accessi**. Le opzioni sono facoltative e servono solo per limitare un singolo codice:

| Opzione | Cosa fa |
|---|---|
| `--days N` | validità in giorni (predefinito 365, max 3650) |
| `--uses N` | quante volte il codice può essere usato per accedere (predefinito 20, max 100) |
| `--label TESTO` | un nome per riconoscerlo |
| `--videos N` | (facoltativo) limita il numero di render video |
| `--max-seconds S` | (facoltativo) durata massima di ogni video per questo codice |
| `--watermark` | (facoltativo) filigrana "VFX SYNTECH" **al centro** del video (non ritagliabile) |

Altri comandi: `invite list` (mostra render usati/concessi, durata massima, filigrana), `invite revoke <id>`.

**Cosa mandare al cliente** (un messaggio solo):
1. L'indirizzo del connettore: `https://mcp.tuodominio.it/mcp`
2. Il codice di accesso stampato dal comando (personale, uno per cliente).
3. Due righe: "Nell'app VFX SYNTECH clicca MCP in alto: c'è il link e i passi per Claude, ChatGPT, Gemini, Cursor e VS Code. Quando colleghi, si apre una pagina VFX SYNTECH: scrivi il tuo codice di accesso."

Se a un codice dai dei limiti (`--videos`, `--max-seconds`), un video più lungo viene rifiutato **subito**, prima di consumare un render, mai tagliato in silenzio, e un render fallito restituisce il credito. Senza limiti (predefinito) vale solo il limite del server (600 s per video).

---

## 5. Variabili d'ambiente (impostazioni)

Tutte facoltative in locale. Si impostano nel blocco `env` della configurazione del client.

| Variabile | Predefinito | Cosa fa |
|---|---|---|
| `VFX_SYNTECH_ROOTS` | Movies, Videos, Pictures, Music (quelle che esistono) | cartelle da cui il server può **leggere** i media, separate da virgola. Le cartelle dei render sono sempre incluse. Scrivania, Download e Documenti **non** sono incluse di proposito (spesso contengono documenti personali): aggiungile qui se ti servono, es. `~/Movies,~/Downloads` |
| `VFX_SYNTECH_OUTPUT_DIR` | `~/VFX-Syntech-Renders` | dove salva i render (locale) |
| `VFX_SYNTECH_DATA_DIR` | `~/.vfx-syntech-mcp` | preset, stato OAuth, upload |
| `VFX_SYNTECH_EFFECTS_DIR` | `mcp/effects` o `../public/effects` | cartella `public/effects` dell'app |
| `VFX_SYNTECH_CHROMIUM` | cerca da solo | percorso di un Chrome/Chromium specifico |
| `VFX_SYNTECH_BROWSER_CHANNEL` | | `chrome`, `msedge`... per forzare quale browser |
| `VFX_SYNTECH_CHROMIUM_SANDBOX` | `auto` | `on` / `off` / `auto`: sandbox del browser |
| `VFX_SYNTECH_MAX_INPUT_MB` | 2048 | dimensione massima del file di input |
| `VFX_SYNTECH_MAX_VIDEO_SECONDS` | 600 | durata massima dei video |
| `VFX_SYNTECH_MAX_CHAIN` | 6 | effetti in una catena (max 10) |
| `VFX_SYNTECH_MAX_JOBS` | 1 | render video contemporanei (max 8) |
| `VFX_SYNTECH_MAX_INTERACTIVE` | 1 | anteprime / inspect / varianti / check / foto contemporanee (1–4), in una **corsia tutta loro**: un render lungo non le blocca mai. Ogni slot è un contesto del browser in più: in tutto il motore apre al massimo `MAX_JOBS` + `MAX_INTERACTIVE` + 2 contesti (i 2 sono le sonde leggere). Misurato: ≈ 1,1 GB per il browser con una pagina aperta, ≈ +0,2–0,7 GB per ogni contesto con effetti (misurato: render analog 1,28 GB in tutto, + un’anteprima blob_tracker in parallelo → 1,98 GB); sul server remoto calcola ~1,5 GB × (`MAX_JOBS` + `MAX_INTERACTIVE`) |
| `VFX_SYNTECH_JOB_TIMEOUT_MIN` | 120 (remoto 240) | un render più lungo viene interrotto |
| `VFX_SYNTECH_MODE` | `stdio` | `http` per il server remoto (come il comando `... http`) |
| `VFX_SYNTECH_HOST` / `VFX_SYNTECH_PORT` | `127.0.0.1` / `8787` | indirizzo del server HTTP (nel Docker: `0.0.0.0`) |
| `VFX_SYNTECH_PUBLIC_URL` | `http://localhost:8787` | solo remoto: indirizzo pubblico **https** (senza percorso) |
| `VFX_SYNTECH_OWNER_PASSPHRASE` | | solo remoto: la tua password di proprietario, almeno 16 caratteri. **Segreta** |
| `VFX_SYNTECH_OWNER_PASSPHRASE_FILE` | | solo remoto: in alternativa, il percorso di un file che contiene la password (es. un Docker secret). **Consigliato**: così la password non compare in `docker inspect` |
| `VFX_SYNTECH_SECRET` | generato | solo remoto: chiave per firmare i token (facoltativa; impostala per non perdere le sessioni a ogni riavvio) |
| `VFX_SYNTECH_TRUST_PROXY` | `0` | `1` se il server sta dietro Caddy/nginx |
| `VFX_SYNTECH_ALLOWED_HOSTS` / `VFX_SYNTECH_ALLOWED_ORIGINS` | | nomi host / origini browser extra accettati |

Comandi utili: `node mcp/bin/launch.mjs doctor` (controlla che tutto funzioni), `node mcp/bin/launch.mjs http` (server remoto), `node mcp/bin/launch.mjs invite create`.

---

## 6. Problemi comuni

**"No browser found" / il render non parte.** Installa Google Chrome (o Edge). Oppure scarica un Chromium dedicato: `npx playwright-core install chromium`. Se Chrome è in un posto strano, imposta `VFX_SYNTECH_CHROMIUM` (nell'estensione: campo "Browser").

**"Path not allowed" / file fuori dalle cartelle consentite.** Il server legge solo le cartelle dichiarate. Aggiungi la cartella a `VFX_SYNTECH_ROOTS` (nell'estensione `.mcpb`: Impostazioni > Estensioni > VFX SYNTECH > Cartelle) e riavvia il client. Non è un errore del file.

**Il render è lentissimo.** Senza scheda video è normale: circa 1 fotogramma al secondo a 1080p, e `blob_tracker` è l'effetto più pesante. Fai sempre: anteprima, poi un fotogramma intero (`render_image`), poi 5-10 secondi, poi il clip completo. Meno effetti in catena = render più veloce.

**Al primo avvio non succede niente per un minuto.** Sta installando le dipendenze e compilando. Aspetta, o preparalo prima con `node mcp/bin/launch.mjs --setup`. Serve Internet solo quella volta (non con l'estensione `.mcpb`, che è già completa).

**Errore "Node ... too old".** Aggiorna Node alla versione 20.11 o superiore.

**Il server remoto non parte nel Docker (Chromium).** La sandbox di Chromium richiede i "user namespaces". Se il tuo host li blocca avvia con `--security-opt seccomp=profilo-playwright.json` o `--cap-add=SYS_ADMIN`; come ultima risorsa `-e VFX_SYNTECH_CHROMIUM_SANDBOX=off` (isolamento più debole). Dettagli in [docs/clients.md](docs/clients.md).

**Sul server remoto il login non funziona.** `VFX_SYNTECH_PUBLIC_URL` deve essere esattamente l'indirizzo https che usi dal browser, e il proxy deve passare l'intestazione Host originale (Caddy lo fa da solo).

---

## 7. Per chi sviluppa

```bash
cd mcp
npm install
npm run dev        # stdio, da TypeScript
npm run lint       # tsc --noEmit
npm test
npm run build      # compila in dist/
node scripts/pack.mjs         # estensione Claude Desktop (.mcpb)
node scripts/pack.mjs --stage # solo la cartella pronta in build/mcpb
```

Struttura del pacchetto: `bin/launch.mjs` (avvio senza dipendenze, installa e compila se serve), `skills/vfx-syntech` (skill da direttore), `catalog/guide.md` (risorsa `syntech://guide`), `mcpb/manifest.json` (estensione), `gemini-extension.json` + `GEMINI.md`, `Dockerfile` (server remoto), `docs/clients.md` (guide dettagliate per client). Nella radice del repository: `.claude-plugin/` (plugin + marketplace per Claude Code).
