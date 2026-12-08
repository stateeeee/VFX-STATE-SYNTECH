# VFX SYNTECH MCP — guida dettagliata per client e per il server remoto

Panoramica e installazione veloce: [../README.md](../README.md). Sicurezza: [../SECURITY.md](../SECURITY.md).

Nota sui formati: i formati dei client cambiano spesso. Quelli di Claude Code (plugin/marketplace), `.mcpb` e Gemini CLI sono stati controllati sulla documentazione ufficiale (dicembre 2026); quelli di Cursor, Codex e ChatGPT sono i formati noti e **non sono stati ricontrollati online**: se un menu non corrisponde, cerca la voce "MCP" / "Connectors" nella documentazione del client.

## Come il server trova le sue risorse

- Effetti (`public/effects`): `VFX_SYNTECH_EFFECTS_DIR`, altrimenti `mcp/effects` (pacchetto `.mcpb`, Docker), altrimenti `../public/effects` (cartella del repository).
- Browser per il render: Chromium di Playwright, poi Google Chrome, poi Microsoft Edge, oppure `VFX_SYNTECH_CHROMIUM`.
- Controllo: `node mcp/bin/launch.mjs doctor`.

## Locale (stdio)

Tutti i client locali lanciano lo stesso comando: `node /PERCORSO/mcp/bin/launch.mjs`. Il lanciatore controlla Node (>= 20.11), al primo avvio esegue `npm ci` + `npm run build` (messaggi solo su stderr), poi avvia il server. Prepara tutto in anticipo con `node mcp/bin/launch.mjs --setup`.

### Claude Code: plugin

```
/plugin marketplace add stateeeee/vfx-state-syntech
/plugin install vfx-syntech@vfx-syntech
```
Il plugin porta la skill `vfx-syntech` (comando `/vfx-syntech:vfx-syntech` o automatica) e il server MCP. Al primo avvio di sessione un hook prepara le dipendenze in background (un minuto). Cartelle consentite: `/plugin` > VFX SYNTECH > Configure > "Media folders" (separate da virgola).

Aggiornare: `/plugin marketplace update vfx-syntech`.

### Claude Code: solo server

```bash
claude mcp add vfx-syntech -s user -e VFX_SYNTECH_ROOTS=/Users/tu/Movies -- node /PERCORSO/mcp/bin/launch.mjs
claude mcp list
```
Per avere anche la skill senza plugin: copia `mcp/skills/vfx-syntech` in `~/.claude/skills/`.

### Claude Desktop

- Estensione: `cd mcp && npm install && npm run build && node scripts/pack.mjs`, poi doppio clic su `mcp/build/vfx-syntech-<versione>.mcpb`. Se `npx @anthropic-ai/mcpb` non è disponibile (nessuna rete), lo script lascia la cartella pronta in `mcp/build/mcpb` e stampa i due comandi per impacchettarla (`mcpb pack` oppure `zip -r -X`: un `.mcpb` è uno zip con `manifest.json` nella radice).
- Manuale: `claude_desktop_config.json` come nel README.
- Le skill di Claude Desktop/claude.ai: Impostazioni > Capacità > Skill > carica la cartella `mcp/skills/vfx-syntech` zippata.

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
Poi Impostazioni > MCP: deve comparire "vfx-syntech" con gli strumenti.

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

## Remoto (claude.ai, ChatGPT, qualsiasi client MCP remoto)

Il server HTTP parla "Streamable HTTP" e ha un login OAuth 2.1 integrato. L'indirizzo da incollare nel client è `<VFX_SYNTECH_PUBLIC_URL>/mcp`. Deve essere raggiungibile da Internet sulla porta 443 con certificato valido (claude.ai e ChatGPT si connettono dai loro server, non dal tuo computer).

### Immagine Docker

```bash
# dalla radice del repository (il contesto serve per public/effects)
docker build -f mcp/Dockerfile -t vfx-syntech-mcp .
docker run -d --name vfx-syntech --restart unless-stopped \
  -p 127.0.0.1:8787:8787 -v vfx-data:/data \
  -e VFX_SYNTECH_PUBLIC_URL=https://mcp.tuodominio.it \
  -e VFX_SYNTECH_OWNER_PASSPHRASE='una frase lunga almeno 16 caratteri' \
  -e VFX_SYNTECH_SECRET='una stringa casuale lunga' \
  -e VFX_SYNTECH_TRUST_PROXY=1 \
  vfx-syntech-mcp
curl http://127.0.0.1:8787/healthz
```
Non mettere mai la passphrase nel Dockerfile o nel repository: solo variabili d'ambiente (o un file `--env-file` fuori dal repository). Il container gira come utente non-root `pwuser`, i dati stanno nel volume `/data`.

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
    env_file: .env                # VFX_SYNTECH_PUBLIC_URL, VFX_SYNTECH_OWNER_PASSPHRASE, VFX_SYNTECH_SECRET
    environment:
      VFX_SYNTECH_TRUST_PROXY: "1"
    volumes:
      - vfx-data:/data
  caddy:
    image: caddy:2
    restart: unless-stopped
    ports: ["80:80", "443:443"]
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
    depends_on: [vfx]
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
`.env` (non committare):
```
VFX_SYNTECH_PUBLIC_URL=https://mcp.tuodominio.it
VFX_SYNTECH_OWNER_PASSPHRASE=...
VFX_SYNTECH_SECRET=...
```
Il DNS di `mcp.tuodominio.it` deve già puntare al server; Caddy ottiene e rinnova il certificato da solo. `flush_interval -1` evita che il proxy trattenga gli eventi in streaming.

### Fly.io

Serve un volume e almeno 2 GB di RAM (Chromium):
```bash
fly launch --no-deploy --dockerfile mcp/Dockerfile --name vfx-syntech-tuo
fly volumes create vfx_data --size 10 --region fra
fly secrets set VFX_SYNTECH_OWNER_PASSPHRASE='...' VFX_SYNTECH_SECRET='...' VFX_SYNTECH_PUBLIC_URL=https://vfx-syntech-tuo.fly.dev
fly deploy --dockerfile mcp/Dockerfile
```
In `fly.toml`: `[http_service] internal_port = 8787 force_https = true`, `[[mounts]] source = "vfx_data" destination = "/data"`, `[env] VFX_SYNTECH_TRUST_PROXY = "1"`, `[[vm]] memory = "2gb"`.

### Render

Web Service > "Docker" > Dockerfile path `mcp/Dockerfile`, build context `.` (radice). Aggiungi un Disk montato su `/data`, le variabili d'ambiente come sopra (`VFX_SYNTECH_PUBLIC_URL` = l'indirizzo `https://...onrender.com` o il tuo dominio), `VFX_SYNTECH_TRUST_PROXY=1`, piano con almeno 2 GB di RAM, health check path `/healthz`.

### Collegare claude.ai

Personalizza > Connettori > "+" > Aggiungi connettore personalizzato: URL `https://mcp.tuodominio.it/mcp` > Continua > metodo di accesso OAuth (registrazione automatica) > Aggiungi > Connetti. Si apre la pagina del tuo server: inserisci la passphrase (o un codice invito). Poi in una chat: "+" > Connettori > attiva VFX SYNTECH. Funziona su tutti i piani (il piano gratuito ha un solo connettore personalizzato); su Team/Enterprise un Owner lo aggiunge da Impostazioni organizzazione > Connettori.

### Collegare ChatGPT

Impostazioni > Connettori (App) > Avanzate > **Modalità sviluppatore** (disponibile sui piani a pagamento; l'etichetta esatta cambia), poi "Crea" un connettore: nome VFX SYNTECH, URL MCP `https://mcp.tuodominio.it/mcp`, autenticazione OAuth. Dopo il login con la passphrase abilitalo in una chat nuova. Ricorda che ChatGPT non ha la skill: legge `syntech://guide` e le istruzioni del server.

### Inviti

```bash
docker exec -it vfx-syntech node dist/index.js invite create
```
stampa un codice da dare a un collaboratore o a un cliente: lo inserisce nella pagina di login al posto della passphrase e ottiene il proprio spazio separato (preset, upload, render). Gli altri sottocomandi (`list`, `revoke`...) sono elencati da `invite` senza argomenti.

### Footage in modalità remota

Il server remoto non legge il tuo disco. L'AI chiama `create_upload_link`, ti dà un link, tu carichi il file dal browser, e poi l'AI usa il riferimento `upload:<id>`. I render finiti hanno un link di download (`download_url`) a scadenza. Limiti predefiniti: 60 s di video, 512 MB per file, 30 minuti per render (modificabili con le variabili `VFX_SYNTECH_MAX_*`).
