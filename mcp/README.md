# VFX SYNTECH per Claude, ChatGPT, Gemini, Cursor e Codex (server MCP)

Questo server collega **VFX SYNTECH** alle intelligenze artificiali che usi ogni giorno. Tu scrivi in italiano cosa vuoi ("dammi un look VHS trap su questo clip"), l'AI sceglie gli effetti **veri** di VFX SYNTECH tra i dieci disponibili, ti **mostra un'anteprima** nella chat, la corregge con te, e alla fine renderizza il file finale (PNG, JPEG, PDF oppure MP4 con l'audio originale).

- Funziona **sul tuo computer**: i tuoi video non vengono caricati da nessuna parte (tranne se usi la modalità remota, vedi sotto).
- Gli effetti sono gli stessi dell'app: Analog State (VHS/CRT), Anamorphic, Bokeh, Blob Reveal, Blob Tracker, Invisible, Time Machine, Quadtree, Pointcloud, Painting.
- Include una **skill da direttore** (`skills/vfx-syntech`) che insegna all'AI i look trap / rap / drill / hyperpop, le regole di catena e come sincronizzare sul beat.

Sicurezza e privacy: leggi [SECURITY.md](SECURITY.md).

---

## 1. Cosa serve

| Cosa | Perché |
|---|---|
| **Node.js 20.11 o più nuovo** ([nodejs.org](https://nodejs.org), scegli LTS) | fa girare il server |
| **Google Chrome** (o Microsoft Edge) installato | il render usa un browser nascosto. Niente Chrome? Vedi "Problemi" |
| Un client AI: Claude Desktop, Claude Code, Gemini CLI, Cursor, Codex... | è la chat da cui comandi |
| Spazio e pazienza | senza scheda video il render dura circa **1 secondo per fotogramma a 1080p** (un clip di 10 s a 30 fps = circa 5 minuti) |

Con il file `.mcpb` (consigliato) non devi installare dipendenze: il pacchetto è completo. Claude Desktop di solito usa il proprio Node; se ti dice che manca Node, installalo da nodejs.org.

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
2. **Doppio clic** sul file `.mcpb` (oppure trascinalo in Claude Desktop > Impostazioni > Estensioni).
3. Claude Desktop ti chiede due cartelle: **dove tieni i video** (puoi sceglierne più di una) e **dove salvare i render**. Il browser (Chrome) di solito non va indicato.
4. Apri una nuova chat: l'estensione "VFX SYNTECH" è attiva. Scrivi per esempio:
   > Applica un look VHS trap al video ~/Movies/clip.mp4 e fammi vedere l'anteprima

### Claude Desktop, metodo manuale (file di configurazione)

Apri il file (menu Claude > Impostazioni > Sviluppatore > Modifica configurazione):
macOS `~/Library/Application Support/Claude/claude_desktop_config.json`, Windows `%APPDATA%\Claude\claude_desktop_config.json`. Aggiungi:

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

Opzione B, solo il server:
```bash
claude mcp add vfx-syntech -- node /PERCORSO/VFX-STATE-SYNTECH/mcp/bin/launch.mjs
```
Per dare più cartelle: `claude mcp add vfx-syntech -e VFX_SYNTECH_ROOTS=/Users/tu/Movies,/Volumes/SSD/clip -- node /PERCORSO/mcp/bin/launch.mjs`.

### Gemini CLI

```bash
gemini extensions link /PERCORSO/VFX-STATE-SYNTECH/mcp
```
(l'estensione è la cartella `mcp`, con `gemini-extension.json` e `GEMINI.md`). Oppure a mano in `~/.gemini/settings.json`:
```json
{ "mcpServers": { "vfx-syntech": { "command": "node", "args": ["/PERCORSO/VFX-STATE-SYNTECH/mcp/bin/launch.mjs"] } } }
```

### Cursor

`~/.cursor/mcp.json` (oppure `.cursor/mcp.json` nel progetto):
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

### Codex (OpenAI)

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

### claude.ai e ChatGPT (server remoto)

Questi due non possono leggere il tuo computer: serve un server **su Internet con HTTPS**. Passi in breve (dettagli e file pronti in [docs/clients.md](docs/clients.md)):

1. Costruisci l'immagine dalla radice del repository: `docker build -f mcp/Dockerfile -t vfx-syntech-mcp .`
2. Avviala dietro un reverse proxy HTTPS (esempio **Caddy** con certificato automatico in `docs/clients.md`, oppure Fly.io / Render) con queste variabili:
   - `VFX_SYNTECH_PUBLIC_URL=https://mcp.tuodominio.it`
   - `VFX_SYNTECH_OWNER_PASSPHRASE=` una frase lunga (almeno 16 caratteri): è la tua password da proprietario
3. **claude.ai**: Personalizza > Connettori > Aggiungi connettore personalizzato > URL `https://mcp.tuodominio.it/mcp` > Aggiungi > Connetti. Si apre la pagina di login del server: inserisci la passphrase.
4. **ChatGPT**: Impostazioni > Connettori > Avanzate > attiva la **modalità sviluppatore**, poi crea un connettore con lo stesso URL `https://mcp.tuodominio.it/mcp` e accesso OAuth (i nomi dei menu cambiano spesso).
5. **Inviti** (per collaboratori, o per vendere l'accesso): `docker exec -it vfx-syntech node dist/index.js invite create` stampa un codice monouso da dare alla persona; lo inserisce nella pagina di login al posto della passphrase. Opzioni: `--days N` (scadenza), `--uses N` (usi), `--label TESTO`. Altri comandi: `invite list`, `invite revoke <id>`.
6. In modalità remota il server **non legge il tuo disco**: per dare un video all'AI usa lo strumento `create_upload_link` (ti dà un link per caricare il file). I limiti sono più bassi: video fino a 60 secondi, 512 MB.

---

## 3. Gli strumenti

| Strumento | Cosa fa |
|---|---|
| `list_effects` | I dieci effetti: cosa fanno, quando servono, cosa li pilota (audio, beat, persona), costo di render |
| `get_effect` | Tutti i parametri di un effetto (nome, intervallo, valore di default) |
| `list_media` | Video, foto e audio che il server può leggere |
| `analyze_audio` | BPM e sezioni di energia (intro, build, drop) di un brano o di un clip, per look a tempo |
| `preview_frame` | **Anteprima** di un fotogramma con la catena di effetti: la vedi nella chat |
| `render_image` | PNG / JPEG / PDF a piena risoluzione (il PNG mantiene la trasparenza) |
| `render_video` | MP4 di tutto il video, frame per frame, stesso fps e audio dell'originale; oppure anima una foto |
| `get_job` / `list_jobs` / `cancel_job` | Segui, elenca o ferma i render lunghi |
| `save_preset` / `list_presets` / `get_preset` / `delete_preset` | Salva e riusa i tuoi look con un nome |
| `create_upload_link` | Solo server remoto: link per caricare un file |

Inoltre il server offre la **guida del direttore** (risorsa `syntech://guide`, per i client senza skill come ChatGPT) e due prompt pronti (`direct_music_video`, `beat_synced_look`).

---

## 4. Esempi da scrivere in chat

- "Applica un look VHS trap al video ~/Movies/clip.mp4 e fammi vedere l'anteprima."
- "Dammi tre anteprime diverse di questo fotogramma al secondo 12: una cinematic notte blu, una drill glitch, una hyperpop."
- "Più grana e flare più blu. Va bene? Allora renderizza l'MP4 e salva il look come 'notte-blu'."
- "Analizza il beat di ~/Music/traccia.wav e fai reagire il glitch sui drop."
- "Metti in primo piano l'artista con il bokeh anamorfico e sfondo che si scioglie, poi grading freddo."
- "Rendi questa copertina ~/Pictures/cover.png in stile olio, PNG a piena risoluzione."
- "Usa il look 'notte-blu' su ~/Movies/verso2.mp4, solo i primi 10 secondi."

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
| `VFX_SYNTECH_MAX_INPUT_MB` | 2048 (remoto 512) | dimensione massima del file di input |
| `VFX_SYNTECH_MAX_VIDEO_SECONDS` | 600 (remoto 60) | durata massima dei video |
| `VFX_SYNTECH_MAX_CHAIN` | 6 | effetti in una catena (max 10) |
| `VFX_SYNTECH_MAX_JOBS` | 1 | render contemporanei (max 8) |
| `VFX_SYNTECH_JOB_TIMEOUT_MIN` | 120 (remoto 30) | un render più lungo viene interrotto |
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
