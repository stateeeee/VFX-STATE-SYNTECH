# Mettere online il server MCP gratis (Oracle Cloud + DuckDNS)

**Questa guida è per te, il proprietario.** I clienti non installano niente: ricevono solo l'indirizzo qui sotto e il loro codice. Il progetto e l'immagine Docker che costruisci restano sulla tua macchina.

Alla fine avrai questo indirizzo, che funziona da claude.ai (sito e telefono) e da ChatGPT:

**`https://mcp.vfx-syntech.duckdns.org/mcp`**

Costo: **0 euro**. Tempo: circa un'ora, quasi tutta di attesa. Non serve saper programmare: copi e incolli i comandi.

Quello che ti serve: una carta di credito/debito (Oracle la chiede solo per verificare che sei una persona vera; restando nel piano "Always Free" non ti addebita nulla) e il Terminale del Mac (Cmd+Spazio, scrivi `Terminale`, Invio).

---

## Parte 1. Oracle Cloud

### 1. Crea l'account
1. Vai su **oracle.com/cloud/free** e clicca **Start for free**.
2. Compila i dati. Alla voce **Home Region** scegli una regione vicina all'Italia: **Germany Central (Frankfurt)** oppure **Italy Northwest (Milan)**. **Non si può cambiare dopo.**
3. Inserisci la carta per la verifica (può comparire un blocco temporaneo di 1 euro circa, poi sparisce).
4. Aspetta la mail di conferma e accedi alla Console (cloud.oracle.com).

Resta sempre su risorse con l'etichetta **Always Free**: non fare mai "Upgrade" dell'account e non ti verrà addebitato niente.

### 2. Crea la macchina (istanza)
1. In alto a sinistra clicca il menu (tre righe) > **Compute** > **Instances** > **Create instance**.
2. **Name**: `vfx-syntech`.
3. **Image and shape** > **Edit**:
   - **Image** > Change image > **Ubuntu** > **Canonical Ubuntu 24.04** > Select image.
   - **Shape** > Change shape > **Ampere** > **VM.Standard.A1.Flex** > **4 OCPU** e **24 GB** di memoria > Select shape.
4. **Networking**: lascia tutto com'è, ma controlla che **Public IPv4 address** sia su **Automatically assign**.
5. **Add SSH keys**: scegli **Generate a key pair for me** e clicca **Save private key** (scarica un file `.key`; **tienilo, serve per entrare**). Salva anche la chiave pubblica.
6. **Boot volume**: spunta **Specify a custom boot volume size** e scrivi **100** (GB). Il gratuito arriva a 200 GB totali.
7. Clicca **Create**. Dopo un minuto lo stato diventa **Running** (verde). Annota l'**Public IP address** (es. `141.144.xx.xx`).

**Se compare "Out of capacity for shape VM.Standard.A1.Flex"**: succede spesso, Oracle ha finito le macchine gratuite in quel momento. Non è un tuo errore. Riprova più tardi (meglio di notte o la mattina presto), prova un altro "Availability domain" se la regione ne ha più di uno, oppure scendi a 2 OCPU / 12 GB (basta per iniziare). Può servire riprovare per qualche giorno.

### 3. Apri le porte 80 e 443 (rete Oracle)
1. Nella pagina dell'istanza clicca il nome della **Virtual cloud network** (sezione Primary VNIC) > **Subnets** > la subnet pubblica > **Security** (o "Security Lists") > **Default Security List**.
2. **Security rules** > **Add Ingress Rules**, e crea due regole:
   - **Source CIDR** `0.0.0.0/0`, **IP Protocol** TCP, **Destination Port Range** `80`
   - **Source CIDR** `0.0.0.0/0`, **IP Protocol** TCP, **Destination Port Range** `443`
3. Clicca **Add Ingress Rules** a ogni regola.

(Il firewall interno della macchina lo apre lo script, più avanti.)

### 4. Collegati dal Mac
Nel Terminale (sostituisci il percorso della chiave e l'IP con i tuoi):
```bash
chmod 600 ~/Downloads/ssh-key-2026-*.key
ssh -i ~/Downloads/ssh-key-2026-*.key ubuntu@IL_TUO_IP_PUBBLICO
```
Alla domanda `Are you sure you want to continue connecting` scrivi `yes`. Quando il prompt diventa `ubuntu@vfx-syntech:~$` sei dentro. Da qui in poi tutti i comandi si incollano **in questa finestra**.

---

## Parte 2. DuckDNS (il nome gratuito)

1. Vai su **duckdns.org** e accedi (con Google, GitHub ecc.).
2. Nel campo **sub domain** scrivi `vfx-syntech` e clicca **add domain**.
3. Nel campo **current ip** della riga appena creata incolla l'**IP pubblico** dell'istanza e clicca **update ip**.
4. In alto nella pagina c'è il **token** (una lunga stringa): tienilo a portata di mano, non mostrarlo a nessuno.

L'indirizzo `mcp.vfx-syntech.duckdns.org` funziona da solo: DuckDNS fa puntare allo stesso IP anche tutti i nomi che finiscono con `.vfx-syntech.duckdns.org`. (Se per caso il certificato non si ottenesse con il nome `mcp.`, scrivimelo: si passa a `vfx-syntech.duckdns.org`.)

---

## Parte 3. Installazione (nella finestra SSH)

### 5. Scarica il progetto
```bash
sudo mkdir -p /opt/vfx-syntech
sudo chown ubuntu:ubuntu /opt/vfx-syntech
git clone https://github.com/stateeeee/VFX-STATE-SYNTECH /opt/vfx-syntech/repo
cd /opt/vfx-syntech/repo/mcp/deploy/oracle
```
Il progetto sta in **una sola cartella**, `/opt/vfx-syntech/repo`: tutti i comandi della guida partono da `/opt/vfx-syntech/repo/mcp/deploy/oracle`.

### 6. Mantieni il nome DuckDNS aggiornato
```bash
sudo bash duckdns.sh install
```
Incolla il token quando lo chiede (non si vede mentre lo scrivi, è normale) e premi Invio. Deve comparire `duckdns: OK`. Il token resta solo nel file `/etc/vfx-syntech/duckdns.token`, mai nel progetto. Lo script si copia in `/usr/local/sbin/vfx-syntech-duckdns` (di proprietà di root) e il cron usa quella copia.

### 7. Installa tutto
```bash
bash setup.sh
```
Apre le porte 80/443 nel firewall della macchina, installa Docker, costruisce il server (5-15 minuti la prima volta: è normale che sembri fermo) e lo avvia con HTTPS automatico. Alla fine stampa **la tua password da proprietario**: **copiala e salvala** (puoi rivederla con `sudo cat /etc/vfx-syntech/owner-passphrase`).

Alla fine lo script esegue anche una prova vera di Chromium (`doctor`): deve scrivere `OK`. Se scrive `FAILED`, guarda "Se qualcosa non va".

Puoi rilanciare `bash setup.sh` quando vuoi: non rompe nulla (la password viene mostrata solo quando viene creata).

### 8. Prova
Aspetta un minuto, poi dal Mac (o dal browser):
```bash
curl https://mcp.vfx-syntech.duckdns.org/healthz
```
Deve rispondere `{"ok":true}`. Per un secondo controllo:
```bash
curl https://mcp.vfx-syntech.duckdns.org/.well-known/oauth-protected-resource
```
Deve rispondere con un testo che contiene `https://mcp.vfx-syntech.duckdns.org`.

`healthz` dice solo che il server è acceso. Per verificare che i render funzionino davvero (avvia il browser interno ed elabora un effetto):
```bash
sudo docker exec vfx-syntech node dist/index.js doctor
```
Deve stampare `OK`.

---

## Parte 4. Usalo

### 9. Collegati tu per primo (proprietario)
1. In **claude.ai** vai su **Personalizza** (o Impostazioni) > **Connettori** > **+** > **Aggiungi connettore personalizzato**.
2. Nome `VFX Syntech`, URL `https://mcp.vfx-syntech.duckdns.org/mcp` > **Aggiungi** > **Connetti**.
3. Si apre la pagina di login del server: incolla la **password da proprietario** (quella dello step 7) e conferma.
4. Prova in una chat: "Elenca gli effetti di VFX SYNTECH".

Il piano gratuito di Claude ammette un solo connettore personalizzato.

### 10. Crea un codice per un cliente
Sulla macchina (SSH):
```bash
cd /opt/vfx-syntech/repo/mcp/deploy/oracle
bash invite.sh create "Nome Cliente"
```
Stampa un codice **una volta sola**: copialo subito. Altri comandi:
```bash
bash invite.sh list            # elenco dei codici
bash invite.sh revoke ID       # blocca un codice (ID preso da "list")
```
Opzioni utili: `--days 30` (durata), `--uses 5` (app collegate nello stesso momento, di solito 20), `--videos 5` (massimo video), `--max-seconds 30` (durata massima), `--watermark`.

**Cosa mandare al cliente**: l'indirizzo `https://mcp.vfx-syntech.duckdns.org/mcp`, il suo codice, e queste istruzioni: "In Claude > Connettori > Aggiungi connettore personalizzato > incolla l'indirizzo > Connetti > nella pagina che si apre scrivi il codice."

### 11. Ultimo passo: dillo a Claude
Scrivi a Claude (nella sessione del progetto): **"Il server è online"**. Lui mette l'indirizzo in `src/mcp-config.ts` e la guida MCP dell'app mostra il link vero.

---

## Aggiornare, costi, limiti

- **Aggiornare** all'ultima versione del progetto: `bash /opt/vfx-syntech/repo/mcp/deploy/oracle/update.sh` (scarica, ricostruisce, riavvia).
- **Costi**: zero, finché usi solo risorse Always Free (A1 fino a 4 OCPU / 24 GB, 200 GB di disco) e DuckDNS gratuito. Il traffico in uscita gratuito è 10 TB al mese.
- **Limiti onesti**: il server lavora **solo con la CPU**, circa **1 fotogramma al secondo a 1080p** (un video di 10 secondi a 30 fps richiede alcuni minuti; "painting" è molto più lento). Fa **un render alla volta** (più una anteprima in parallelo): se due clienti chiedono insieme, il secondo aspetta; ognuno può avere un render in corso e uno in attesa, e si va a turno. Oracle può spegnere istanze Always Free rimaste inattive a lungo: ogni tanto usa il server.
- **Se il repository diventa privato**: crea su GitHub un token *fine-grained* (Settings > Developer settings > Personal access tokens > Fine-grained) solo per questo repository, con permesso **Contents: Read-only**. Poi usa:
  ```bash
  read -r -s -p "Token GitHub: " GITHUB_TOKEN; export GITHUB_TOKEN
  bash /opt/vfx-syntech/repo/mcp/deploy/oracle/update.sh
  ```
  (scrivi o incolla il token quando lo chiede: non si vede, è normale; vale anche per `setup.sh` e per il primo `git clone`, che con un repository privato chiede utente e token). Il token non viene salvato sulla macchina e non compare nei comandi.

## Se qualcosa non va

- **Il certificato non arriva / il browser dice "non sicuro"**: quasi sempre è colpa di porte o DNS. Controlla (a) le regole Ingress 80 e 443 della step 3, (b) che su duckdns.org l'IP sia quello dell'istanza, (c) `nslookup mcp.vfx-syntech.duckdns.org` mostra quell'IP. Poi guarda cosa dice Caddy: `sudo docker logs vfx-caddy --tail 50`. Riavvia con `cd /opt/vfx-syntech/repo/mcp/deploy/oracle && sudo docker compose restart caddy`.
- **"Out of capacity"**: vedi step 2 (riprova più tardi, meno CPU).
- **`doctor` scrive FAILED / i render non partono ma `healthz` risponde**: di solito il browser interno non si avvia. Guarda `sudo docker logs vfx-syntech --tail 100`; il profilo di sicurezza `seccomp_profile.json` deve essere caricato (rilancia `bash setup.sh`, che lo passa a Docker).
- **Il server si riavvia da solo durante un render**: ha superato la memoria concessa (8 GB, per proteggere il resto della macchina). Se succede con video normali scrivi `VFX_MEM_LIMIT=12g` in un file `.env` nella cartella `mcp/deploy/oracle` e rilancia `update.sh`.
- **Il server non parte e nei log c'è scritto `oauth.json cannot be read` o `is damaged`**: è il file dei codici dei clienti, e il server si ferma apposta invece di ricominciare da zero. Rimetti la copia di sicurezza; se l'hai copiata con `docker cp`, rendila leggibile: `sudo docker run --rm -u 0 -v vfx-data:/data --entrypoint chown vfx-syntech-mcp pwuser:pwuser /data/oauth.json`.
- **Il server non risponde**: `sudo docker ps` deve mostrare `vfx-syntech` e `vfx-caddy`. Log del server: `sudo docker logs vfx-syntech --tail 100`.
- **Ho perso la password**: `sudo cat /etc/vfx-syntech/owner-passphrase`.
- **Login con errore sul sito**: l'indirizzo scritto nel connettore deve essere identico a quello sopra (https, senza spazi).
