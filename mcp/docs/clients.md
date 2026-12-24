# VFX SYNTECH MCP — guida dettagliata per client e per il server remoto

Panoramica e installazione veloce: [../README.md](../README.md). Sicurezza: [../SECURITY.md](../SECURITY.md).

Nota sui formati: i formati dei client cambiano spesso. Verificati sulla documentazione ufficiale a dicembre 2026: claude.ai / Claude Desktop (connettori personalizzati, `.mcpb`), Claude Code, Gemini CLI, Codex, Windsurf. Letti solo da estratti dei risultati di ricerca (pagine ufficiali non aperte direttamente): ChatGPT, Cursor, VS Code. Ogni punto non verificato è segnato "non verificato". Se un menu non corrisponde, cerca la voce "MCP" / "Connectors" nella documentazione del client.

## Clienti: collegarsi al server remoto

È l'unico modo per i clienti: l'indirizzo `https://mcp.tuodominio.it/mcp` e il codice di accesso personale, senza installare niente. Quando il client si collega si apre la pagina di accesso di VFX SYNTECH: si scrive lì il codice (il proprietario la sua passphrase).

### claude.ai (sito, Claude Desktop, telefono)

1. Apri claude.ai (o Claude Desktop) > **Personalizza** > **Connettori** > "+" > **Aggiungi connettore personalizzato** (su alcuni account la voce sta sotto Impostazioni > Connettori: l'etichetta esatta cambia).
2. Incolla `https://mcp.tuodominio.it/mcp` > Continua > conferma il nome > scegli il metodo di accesso: **OAuth** (registrazione automatica DCR, oppure il client OAuth di Claude "CIMD"; "il tuo client OAuth" richiede il redirect `https://claude.ai/api/mcp/auth_callback`) > Aggiungi > Connetti.
3. Si apre la pagina del tuo server: inserisci la passphrase (o un codice invito).
4. In una chat: "+" > Connettori > attiva VFX SYNTECH.

Requisiti e limiti: indirizzo pubblico **HTTPS sulla porta 443** (niente porte personalizzate); piano gratuito = **un solo** connettore personalizzato (gli altri piani ne ammettono di più); su Team/Enterprise un Owner lo aggiunge da Impostazioni organizzazione > Connettori > Aggiungi > Personalizzato > Web, poi ogni membro preme Connetti. Per i token di aggiornamento il server dichiara lo scope `offline_access` (accettato). Sul sito non esiste il collegamento locale (stdio): serve il server remoto.

**Telefono**: i connettori aggiunti dal sito o da Claude Desktop si sincronizzano con l'account e funzionano nell'app Claude (le chiamate partono dai server di Anthropic). Aggiungerne uno direttamente dall'app del telefono non è verificato: usa il sito.

### ChatGPT

Impostazioni > **App** > **Impostazioni avanzate** > **Modalità sviluppatore**; poi compare "Crea app": nome VFX SYNTECH, URL MCP `https://mcp.tuodominio.it/mcp`, autenticazione OAuth. Dopo il login con la passphrase, l'app si seleziona nel compositore ("Developer Mode"). Note: ChatGPT chiede conferma per ogni azione che scrive (gli strumenti senza indicazione di sola lettura sono trattati come scritture; i nostri strumenti di analisi e anteprima sono marcati di sola lettura); solo server remoti; piani: la guida OpenAI cita Business ed Enterprise/Edu (web, beta), per Plus/Pro non verificato; da telefono non verificato. Fonte: estratti della documentazione OpenAI (pagine non aperte direttamente). ChatGPT non ha la skill: legge le istruzioni del server e `syntech://guide`.

### Claude Code

```bash
claude mcp add --transport http vfx-syntech https://mcp.tuodominio.it/mcp
```
Poi, dentro una sessione, `/mcp` > `vfx-syntech` > accedi dal browser (se il reindirizzamento non funziona incolla l'indirizzo di ritorno); oppure dal terminale `claude mcp login vfx-syntech` (`--no-browser` se sei su un server senza browser). Nei file JSON il campo `"type": "http"` è obbligatorio: una voce con solo `url` viene ignorata. Opzioni: `--scope local|project|user`.

### Gemini

Server remoto con la CLI: `gemini mcp add --transport http vfx-syntech https://mcp.tuodominio.it/mcp`, poi nella CLI `/mcp auth` per l'accesso (serve un browser sul computer; i token stanno in `~/.gemini/mcp-oauth-tokens.json`). In `settings.json` la chiave per Streamable HTTP è `httpUrl` (`url` è per SSE). Evita i trattini bassi nel nome del server. Nota non verificata: alcune fonti non ufficiali dicono che gli account CLI consumer passano a un altro strumento Google; controlla la tua versione.

**App web di Gemini** (non la CLI): la guida Google dice che le app personalizzate si aggiungono con l'URL di un server MCP solo dalla versione web, solo in inglese, con "Attività Gemini" attiva, e poi funzionano anche sul telefono; la disponibilità varia per account e regione (non verificata per il tuo). Senza skill, Gemini web si affida a `syntech://guide` e alle istruzioni del server.

### Cursor

Server remoto: `{ "mcpServers": { "vfx-syntech": { "url": "https://mcp.tuodominio.it/mcp" } } }` (l'accesso OAuth dei server remoti è supportato, non riverificato). Poi Impostazioni > MCP: deve comparire "vfx-syntech" con gli strumenti. I link di installazione automatica di Cursor (deeplink) risultano fragili dopo un cambio di interfaccia: preferisci il file.

### VS Code (GitHub Copilot)

`.vscode/mcp.json` (o il profilo utente). La chiave di primo livello è **`servers`**, non `mcpServers`:
```json
{ "servers": { "vfx-syntech": { "type": "http", "url": "https://mcp.tuodominio.it/mcp" } } }
```
`"type": "http"` è obbligatorio per i server remoti (senza, VS Code lo tratta come processo locale). Da terminale: `code --add-mcp '{"name":"vfx-syntech","type":"http","url":"https://mcp.tuodominio.it/mcp"}'` (il nome è obbligatorio). Fonte: estratti della documentazione VS Code, non aperta direttamente.

### Windsurf

`~/.codeium/windsurf/mcp_config.json`: per un server remoto la chiave è **`serverUrl`** (non `url`), con `headers` facoltativi: `{ "mcpServers": { "vfx-syntech": { "serverUrl": "https://mcp.tuodominio.it/mcp" } } }`.

### Codex

Server remoto: nel `config.toml` `[mcp_servers.vfx-syntech]` con `url = "https://mcp.tuodominio.it/mcp"` (opzioni `bearer_token_env_var`, `http_headers`), poi `codex mcp login vfx-syntech` per l'accesso OAuth. Il vecchio flag `experimental_use_rmcp_client` probabilmente non serve più (non verificato).

### Footage in modalità remota (e dal telefono)

Il server remoto non legge il tuo disco e **gli allegati della chat non arrivano al server** (allegare un video in claude.ai o ChatGPT non lo rende disponibile agli strumenti: non verificato il contrario, trattalo come no). L'AI chiama `create_upload_link`, ti dà un link, tu lo apri nel browser (anche del telefono: scegli il video dalla galleria) e carichi il file; poi l'AI usa il riferimento `upload:<id>`. I render finiti hanno un link di download (`download_url`) a scadenza.

Flusso dal telefono: connettore già aggiunto dal sito > nell'app scrivi cosa vuoi > apri il link di upload nel browser del telefono > torna in chat e scrivi "fatto" > l'AI ti mostra le 3 anteprime A/B/C > scegli > link di download del video finito. Non è verificato che le immagini restituite dagli strumenti siano mostrate in chat da ogni app (Claude, ChatGPT): se non le vedi, chiedi il link di download del file di anteprima salvato.

Limiti predefiniti del server remoto: 600 s di video, 2 GB per file, 240 minuti per render (modificabili con le variabili `VFX_SYNTECH_MAX_*`). Un codice di accesso è illimitato salvo limiti facoltativi impostati alla creazione (vedi sopra).

## Come il server trova le sue risorse

- Effetti (`public/effects`): `VFX_SYNTECH_EFFECTS_DIR`, altrimenti `mcp/effects` (pacchetto `.mcpb`, Docker), altrimenti `../public/effects` (cartella del repository).
- Browser per il render: Chromium di Playwright, poi Google Chrome, poi Microsoft Edge, oppure `VFX_SYNTECH_CHROMIUM`.
- Controllo: `node mcp/bin/launch.mjs doctor`.

## Solo per il proprietario: uso locale (stdio)

Usa il repository o un pacchetto che contiene gli effetti: va bene sulle tue macchine, non si manda ai clienti.

Tutti i client locali lanciano lo stesso comando: `node /PERCORSO/mcp/bin/launch.mjs`. Il lanciatore controlla Node (>= 20.11), al primo avvio e quando i sorgenti sono cambiati esegue `npm ci --ignore-scripts` + `npm run build` (messaggi solo su stderr), poi avvia il server. Prepara tutto in anticipo con `node mcp/bin/launch.mjs --setup`.

### Claude Code: plugin

```
/plugin marketplace add stateeeee/vfx-state-syntech
/plugin install vfx-syntech@vfx-syntech
```
Il plugin porta la skill `vfx-syntech` (comando `/vfx-syntech:vfx-syntech` o automatica) e il server MCP. All'avvio di sessione, la prima volta e dopo un aggiornamento, un hook prepara il server in background (un minuto; cosa è successo si legge in `mcp/setup.log`). Cartelle consentite: `/plugin` > VFX SYNTECH > Configure > "Media folders" (separate da virgola).

Aggiornare: `/plugin marketplace update vfx-syntech`.

### Claude Code: solo server

```bash
claude mcp add vfx-syntech -s user -e VFX_SYNTECH_ROOTS=/Users/tu/Movies -- node /PERCORSO/mcp/bin/launch.mjs
claude mcp list
```
Per avere anche la skill senza plugin: copia `mcp/skills/vfx-syntech` in `~/.claude/skills/`.

### Claude Desktop

- Estensione: `cd mcp && npm install && npm run build && node scripts/pack.mjs`, poi doppio clic su `mcp/build/vfx-syntech-<versione>.mcpb`. Se il programma che impacchetta (`@anthropic-ai/mcpb`, versione fissata nello script) non è disponibile (nessuna rete), lo script lascia la cartella pronta in `mcp/build/mcpb` e stampa i due comandi per impacchettarla (`mcpb pack` oppure `zip -r -X`: un `.mcpb` è uno zip con `manifest.json` nella radice).
- Installazione dell'estensione: doppio clic sul `.mcpb`, oppure trascinalo nella finestra, oppure Impostazioni > Estensioni > Impostazioni avanzate > "Installa estensione..." (etichette in italiano non verificate). Il `.mcpb` contiene gli effetti: è per i tuoi computer, non si manda ai clienti.
- Manuale: `claude_desktop_config.json` come nel README (serve per i server locali; il percorso del menu che lo apre non è stato riverificato).
- Le skill di Claude Desktop/claude.ai: Impostazioni > Capacità > Skill > carica la cartella `mcp/skills/vfx-syntech` zippata (voce di menu non riverificata). Senza skill l'AI usa comunque le istruzioni del server e `syntech://guide`.

### Gemini CLI

```bash
gemini extensions link /PERCORSO/VFX-STATE-SYNTECH/mcp
gemini extensions list
```
`link` usa la cartella `mcp` in modo diretto (serve l'intero repository perché gli effetti stanno in `../public/effects`). Le impostazioni dell'estensione (`Media folders`, `Renders folder`) diventano `VFX_SYNTECH_ROOTS` e `VFX_SYNTECH_OUTPUT_DIR`. `GEMINI.md` è il contesto caricato automaticamente.
Installare direttamente da GitHub (`gemini extensions install <url>`) richiede un `gemini-extension.json` nella **radice** del repository: oggi è in `mcp/`.

### Cursor

`~/.cursor/mcp.json` (globale) o `.cursor/mcp.json` (progetto):
```json
{ "mcpServers": { "vfx-syntech": { "command": "node", "args": ["/PERCORSO/mcp/bin/launch.mjs"], "env": { "VFX_SYNTECH_ROOTS": "/Users/tu/Movies" } } } }
```

### Codex

`~/.codex/config.toml`:
```toml
[mcp_servers.vfx-syntech]
command = "node"
args = ["/PERCORSO/mcp/bin/launch.mjs"]
startup_timeout_sec = 120
tool_timeout_sec = 600

[mcp_servers.vfx-syntech.env]
VFX_SYNTECH_ROOTS = "/Users/tu/Movies"
```
oppure `codex mcp add vfx-syntech --env VFX_SYNTECH_ROOTS=/Users/tu/Movies -- node /PERCORSO/mcp/bin/launch.mjs`.

## Solo per il proprietario: mettere online il server remoto

Il server HTTP parla "Streamable HTTP" e ha un login OAuth 2.1 integrato. L'indirizzo da incollare nel client è `<VFX_SYNTECH_PUBLIC_URL>/mcp`. Deve essere raggiungibile da Internet sulla porta 443 con certificato valido (claude.ai e ChatGPT si connettono dai loro server, non dal tuo computer).

### Immagine Docker

```bash
# la passphrase in un file, non sul comando (resterebbe nella cronologia del terminale e in `docker inspect`)
sudo install -d -m 700 /etc/vfx-syntech
openssl rand -base64 24 | sudo tee /etc/vfx-syntech/owner-passphrase >/dev/null
sudo chmod 644 /etc/vfx-syntech/owner-passphrase      # la cartella è chiusa; il container (non root) la deve leggere
# dalla radice del repository (il contesto serve per public/effects e tools/build/protect.mjs)
docker build -f mcp/Dockerfile -t vfx-syntech-mcp .
docker run -d --name vfx-syntech --restart unless-stopped \
  -p 127.0.0.1:8787:8787 -v vfx-data:/data \
  -e VFX_SYNTECH_PUBLIC_URL=https://mcp.tuodominio.it \
  -v /etc/vfx-syntech/owner-passphrase:/run/secrets/owner-passphrase:ro \
  -e VFX_SYNTECH_OWNER_PASSPHRASE_FILE=/run/secrets/owner-passphrase \
  -e VFX_SYNTECH_TRUST_PROXY=1 -e VFX_SYNTECH_TRUSTED_PROXIES=INDIRIZZO_DEL_PROXY \
  --cap-drop ALL --security-opt no-new-privileges --memory 8g --pids-limit 2048 \
  vfx-syntech-mcp
curl http://127.0.0.1:8787/healthz
```
`INDIRIZZO_DEL_PROXY` è l'IP da cui arriva il proxy **visto dal container** (con Caddy sulla stessa macchina è di solito il gateway di Docker, `172.17.0.1`): se è sbagliato, alla prima visita il server scrive nei log quello giusto. L'immagine contiene gli effetti: tienila sulla tua macchina o in un registro privato. Non mettere mai la passphrase nel Dockerfile o nel repository. Il container gira come utente non-root `pwuser`, i dati stanno nel volume `/data`.

**Sandbox di Chromium.** L'immagine imposta `VFX_SYNTECH_CHROMIUM_SANDBOX=on` (più sicuro). Funziona se l'host permette gli user namespaces non privilegiati. Se nei log compare un errore di avvio del browser ("No usable sandbox", "Failed to move to new namespace"): 
1. prova `--security-opt seccomp=PROFILO` con il profilo seccomp ufficiale di Playwright (`seccomp_profile.json` nella documentazione Docker di Playwright), oppure `--cap-add=SYS_ADMIN`;
2. ultima risorsa, `-e VFX_SYNTECH_CHROMIUM_SANDBOX=off`: il browser perde l'isolamento, usalo solo su una macchina dedicata che elabora solo i tuoi file.
Su Fly.io e Render le microVM di solito permettono la sandbox; se no, usa l'ultima risorsa.

### Caddy con HTTPS automatico (consigliato)

`docker-compose.yml` (in una cartella sul server, con il repository clonato accanto):
```yaml
services:
  vfx:
    build:
      context: ./VFX-STATE-SYNTECH
      dockerfile: mcp/Dockerfile
    restart: unless-stopped
    security_opt: ["no-new-privileges:true"]
    cap_drop: [ALL]
    mem_limit: 8g
    pids_limit: 2048
    environment:
      VFX_SYNTECH_PUBLIC_URL: "https://mcp.tuodominio.it"
      VFX_SYNTECH_OWNER_PASSPHRASE_FILE: "/run/secrets/owner-passphrase"
      VFX_SYNTECH_TRUST_PROXY: "1"
      VFX_SYNTECH_TRUSTED_PROXIES: "172.30.0.10"      # l'IP fisso di Caddy qui sotto
    volumes:
      - vfx-data:/data
      - /etc/vfx-syntech/owner-passphrase:/run/secrets/owner-passphrase:ro
    networks: [web]
  caddy:
    image: caddy:2.11.9@sha256:ba5419d52b77fc3e52d78418342ed27f009d9d36dbae790d12a5dfbbde1b4ab7
    restart: unless-stopped
    ports: ["80:80", "443:443"]
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
    depends_on: [vfx]
    networks:
      web:
        ipv4_address: 172.30.0.10
networks:
  web:
    ipam:
      config:
        - subnet: 172.30.0.0/24
          ip_range: 172.30.0.128/25                  # gli altri indirizzi restano lontani da quello di Caddy
volumes:
  vfx-data:
  caddy-data:
```
`Caddyfile`:
```
mcp.tuodominio.it {
	reverse_proxy vfx:8787 {
		flush_interval -1
	}
}
```
Il DNS di `mcp.tuodominio.it` deve già puntare al server; Caddy ottiene e rinnova il certificato da solo. `flush_interval -1` evita che il proxy trattenga gli eventi in streaming.

### Fly.io

Serve un volume e almeno 2 GB di RAM (Chromium):
```bash
fly launch --no-deploy --dockerfile mcp/Dockerfile --name vfx-syntech-tuo
fly volumes create vfx_data --size 10 --region fra
fly secrets import < segreti.txt     # un file fuori dal repository: VFX_SYNTECH_OWNER_PASSPHRASE, VFX_SYNTECH_SECRET, VFX_SYNTECH_PUBLIC_URL
fly deploy --dockerfile mcp/Dockerfile
```
In `fly.toml`: `[http_service] internal_port = 8787 force_https = true`, `[[mounts]] source = "vfx_data" destination = "/data"`, `[env] VFX_SYNTECH_TRUST_PROXY = "1"` e `VFX_SYNTECH_TRUSTED_PROXIES`, `[[vm]] memory = "2gb"`.

Su Fly.io e Render il proxy è loro: l'indirizzo da mettere in `VFX_SYNTECH_TRUSTED_PROXIES` si legge nei log del server alla prima visita e può cambiare nel tempo (non verificato). Finché manca, tutti i visitatori contano come uno solo e cinque password sbagliate di chiunque chiudono l'accesso per 15 minuti: per i clienti è meglio la strada con Caddy o il kit Oracle.

### Render

Web Service > "Docker" > Dockerfile path `mcp/Dockerfile`, build context `.` (radice). Aggiungi un Disk montato su `/data`, le variabili d'ambiente come sopra (`VFX_SYNTECH_PUBLIC_URL` = l'indirizzo `https://...onrender.com` o il tuo dominio), `VFX_SYNTECH_TRUST_PROXY=1` con `VFX_SYNTECH_TRUSTED_PROXIES` (vedi Fly.io), piano con almeno 2 GB di RAM, health check path `/healthz`.

### Codici di accesso personali

```bash
docker exec -it vfx-syntech node dist/index.js invite create --label "Mario Rossi"
```
stampa il codice di accesso personale che il cliente riceve con l'app: lo inserisce nella pagina di login al posto della passphrase e ottiene il proprio spazio separato (preset, upload, render). Predefiniti: **render illimitati, nessuna filigrana, durata massima quella del server, 365 giorni, 20 app collegate nello stesso momento** (una in più scollega quella ferma da più tempo). Il proprietario (passphrase) non ha limiti né filigrana.

Opzioni: `--days N`, `--uses N`, `--label TESTO`; facoltative per limitare un codice: `--videos N`, `--max-seconds S`, `--watermark` (filigrana al centro). Altri comandi: `invite list` (app collegate, render usati/concessi, durata massima, filigrana), `invite revoke <id>`.

Cosa mandare al cliente: (1) l'indirizzo `https://mcp.tuodominio.it/mcp`; (2) il codice; (3) le istruzioni di "claude.ai" (o ChatGPT) in due righe, dicendo di inserire il codice al posto della password. Un video più lungo del limite viene rifiutato prima di consumare un render (mai tagliato in silenzio); un render fallito restituisce il credito; finiti i render restano anteprime e immagini.
