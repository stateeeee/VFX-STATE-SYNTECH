# DESKTOP — VFX SYNTECH come app da doppio clic

> Aggiunta il 2026-09-28 per la consegna della tesi a Brera: l'app deve arrivare
> alla segreteria come un file che si apre con un doppio clic su qualsiasi PC o
> Mac, senza terminale, senza `npm`, senza localhost, senza internet.

## In una frase

L'app desktop **è la web app, identica**, dentro una finestra sua (Electron).
Non c'è una seconda versione da tenere allineata: ogni modifica fatta all'app
finisce nella prossima build desktop da sola.

## Per l'operatore

### Scaricare l'app aggiornata

Ogni push su GitHub (su `main` o su un branch `claude/...`) costruisce l'app su
macchine Windows e Mac vere, la **apre e la testa** (anche l'aggiornamento
automatico); solo i push su `main` pubblicano la Release:

- **Chi ha già la 0.15.0 o successiva non scarica niente:** l'app si aggiorna da
  sola (sotto, "Aggiornamenti automatici").
- **Il modo più semplice — pagina Releases:** GitHub → repo → **Releases** (colonna
  a destra) → `VFX SYNTECH <versione>` → clic sui file. Link diretti: non serve
  essere loggati, funziona anche dal telefono, non scadono.
- **Oppure dagli Artifacts:** tab **Actions** → workflow **Desktop app** →
  l'ultima run con la spunta verde → in fondo, **Artifacts** →
  **VFX-SYNTECH-<versione>**. Si scarica **solo da loggati**: senza login il nome
  compare come testo semplice con un codice `sha256` accanto, non come link.

Gira su **Mac con macOS 10.15 Catalina o successivo** (Apple Silicon e Intel) e
su **Windows 10/11 a 64 bit**.

I file sono:
   - `VFX-SYNTECH-<versione>-Windows.exe` — un file, doppio clic, niente installazione;
   - `VFX-SYNTECH-<versione>-Mac.zip` — per Mac Apple Silicon **e** Intel:
     doppio clic sullo zip, compare l'app, doppio clic sull'app;
   - `LEGGIMI.txt` — come aprirla, per chi la riceve (i prof).

Questi tre file sono ciò che si manda alla segreteria insieme alla tesi. Gli
artifact restano scaricabili 90 giorni, la Release finché non la cancelli: in
ogni caso, una volta scaricati, conservali tu.

### Aggiornamenti automatici (dalla 0.15.0, 2026-12-19)

> Operatore: *"come nelle app Adobe: vado su Creative Cloud, aggiorna e me la
> aggiorna da sola e io non devo fare nulla."*

Dalla **0.15.0** l'app installata si aggiorna da sola, su Mac e su Windows:
- a ogni avvio (dopo 8 s) e ogni 6 ore guarda la Release più recente su GitHub;
- se c'è una build più nuova la scarica in sottofondo (~45 MB), controlla lo
  sha256 e chiede **"VFX SYNTECH x.y.z è pronta" → Riavvia ora / Al prossimo avvio**;
- menu **VFX SYNTECH** (Mac) / **File** (Windows, tasto Alt) → *Cerca
  aggiornamenti…* per controllare subito; lì c'è anche la build che gira.

**Cosa pubblica un aggiornamento:** ogni push su `main` (il workflow ricrea la
Release `v<versione>` con il numero di build = numero della run). I push sui
branch `claude/...` costruiscono e testano ma **non** pubblicano la Release
(solo Artifact): altrimenti le app installate si aggiornerebbero a un branch.
Non serve alzare la versione in `package.json` per far arrivare un
aggiornamento: conta il numero di build. La versione si alza per dare un nome.

**L'unica volta a mano:** passare da un'app che non ha ancora l'aggiornamento
automatico (≤ 0.14.0) alla 0.15.0. Da lì in poi, niente più zip da sostituire.

**Come funziona (`desktop/updater.ts`).** L'app è divisa in due:
- la **shell** — Electron + `desktop/main.ts` + `desktop/updater.ts`: è il file
  .exe / .app scaricato, cambia raramente;
- il **codice dell'app** — `dist/` (web app, dieci effetti, asset) +
  `dist-desktop/server.cjs` (server locale + endpoint AI) + `build.json`.

Ogni build su `main` pubblica, accanto a .exe e .zip, `VFX-SYNTECH-update-<build>.pack`
(il codice dell'app, gzip, formato in `tools/desktop/pack-update.cjs`) e
`latest.json` (`version`, `build`, `shell`, `file`, `size`, `sha256`). L'app lo
scompatta in `<dati app>/updates/b<build>/` e scrive `updates/current.json`; al
lancio la shell usa il codice più nuovo che possiede (`pickCodeRoot`). Dentro il
.app / .exe **non si tocca niente**: la firma del Mac resta valida, Gatekeeper
non richiede nulla, non servono permessi di amministratore. Il certificato
Apple / Windows non serve (con Squirrel / electron-updater servirebbe, sul Mac).

Sicurezze: un aggiornamento il cui server non parte viene segnato in
`updates/bad.json`, l'app si apre col codice con cui è stata distribuita e quella
build non viene più scaricata. Un pacchetto con sha256 diverso viene rifiutato. (Limiti noti: anche un errore
momentaneo all'avvio del server segna la build come bad — si riprende con la build
successiva; una pagina rotta con un server che parte non viene riconosciuta.
Rilanciare una vecchia run su main ripubblica la build vecchia come Release: le app
installate non tornano indietro, ma chi scarica da zero la prende fino al push dopo.)
Un aggiornamento che richiede una shell più nuova (`shell` > `SHELL_API`) non
viene mai installato: l'app dice che va riscaricata e apre la pagina Releases.

**Regola per le sessioni:** se cambi `desktop/main.ts`, `desktop/updater.ts`,
Electron o `electron-builder.yml` in modo che il codice dell'app ne dipenda
(una nuova API del processo principale, un permesso nativo), alza `SHELL_API`
in `desktop/updater.ts`. Le app vecchie allora chiederanno di riscaricare invece
di caricare codice che non possono eseguire. Tutto il resto (React, effetti,
server, AI) arriva da solo.

Test: `tools/verify/verify-update.cjs` (10 controlli, gira nel workflow su
Windows e Mac veri contro un `latest.json` locale con build 999999).

### Consegna

- Mandare **tutti e tre i file**: non si sa se il prof ha Windows o Mac.
- Pesano circa 90 MB (Windows) e 205 MB (Mac, perché contiene entrambe le
  architetture): serve WeTransfer/Drive/chiavetta, non un allegato email.
- Prima di consegnare: scarica i file e **aprili tu** su un Mac e, se puoi, su un
  PC Windows. È la prova che conta.

### Perché compaiono gli avvisi di sicurezza

L'app non è firmata con un certificato commerciale (Apple Developer ID, 99 $/anno;
certificato Windows, a pagamento). Quindi alla **prima** apertura:
- Windows mostra "Windows ha protetto il PC" → *Ulteriori informazioni* → *Esegui comunque*;
- macOS dice che non può verificare lo sviluppatore → *Impostazioni di Sistema →
  Privacy e sicurezza → Apri comunque* (su macOS 14 e precedenti: tasto destro → Apri).

È tutto scritto in `LEGGIMI.txt`. Se un giorno servisse l'apertura senza avvisi
sul Mac, la strada è l'account Apple Developer + notarizzazione: si aggiunge al
workflow senza toccare l'app.

### L'AI nella versione desktop

Nulla dell'app ha bisogno di una chiave tranne il pannello Gemini: senza,
resta bloccato (come in browser — non ci sono più risposte AI offline). La chiave
si incolla nel pannello; resta salvata nell'app perché l'origine è fissa
(`127.0.0.1:47291`). In alternativa, sul **tuo** computer, un file di testo
chiamato `.env` con dentro `GEMINI_API_KEY=...` nella cartella dati dell'app:
- Mac: `~/Library/Application Support/VFX SYNTECH/.env`
- Windows: `%APPDATA%\VFX SYNTECH\.env`

La chiave **non** va mai dentro la build: chi riceve l'app la vedrebbe.

### Provarla sul tuo Mac senza aspettare GitHub

```bash
npm install
npm run desktop        # build + apre l'app desktop (non impacchettata)
npm run desktop:dist   # crea lo .zip in release/ (sul Mac) o l'.exe (su Windows)
```

## Per le sessioni di sviluppo

### Com'è fatta

| File | Cosa fa |
|---|---|
| `desktop/updater.ts` | Aggiornamento automatico: sceglie il codice da eseguire (aggiornamento scaricato o quello interno), controlla `latest.json`, scarica / verifica / scompatta il `.pack`, `SHELL_API` |
| `tools/desktop/stamp-build.cjs` · `pack-update.cjs` | `dist-desktop/build.json` (versione, build = run GitHub, shell) · il `.pack` + `latest.json` |
| `tools/verify/verify-update.cjs` | Test dell'aggiornamento sull'app impacchettata (10 controlli) |
| `tools/verify/verify-h264.cjs --apple` | Solo sul Mac: il decodificatore di Apple rilegge i flussi del codificatore bit per bit e apre l'MP4 appena esportato dall'app |
| `desktop/main.ts` | Processo principale Electron: avvia `server.ts` (da `dist-desktop/server.cjs`, o dall'aggiornamento) dentro l'app su `127.0.0.1:47291`, apre la finestra, gestisce link esterni, istanza singola, fallback di porta; `installScreenCapture()` concede a REC SCREEN lo schermo dove sta la finestra senza finestra di scelta (`setDisplayMediaRequestHandler`); su macOS la prima volta il sistema chiede il permesso "Registrazione schermo" (`NSScreenCaptureUsageDescription` in `electron-builder.yml`), se negato un dialogo apre Impostazioni di Sistema |
| `server.ts` | Lo stesso server di `npm start`. Esporta `startServer({ port, host, distPath })`; si avvia da solo su :3000 **solo** se `SYNTECH_DESKTOP` non è impostata |
| `electron-builder.yml` | Packaging: Windows `portable` x64, macOS `zip` universal con firma ad-hoc, Linux AppImage (solo test) |
| `desktop/icon.png` | Icona 1024², generata da `tools/gen/gen-app-icon.cjs` da `desktop/icon-source.webp` (l'artwork dell'operatore) |
| `desktop/LEGGIMI.txt` | Istruzioni per chi riceve l'app; il workflow la mette nel pacchetto |
| `.github/workflows/desktop.yml` | Build + test su `windows-latest` e `macos-latest`, poi un artifact unico e la Release `v<versione>` (ricreata a ogni push) |
| `tools/verify/verify-desktop.cjs` | Apre la build impacchettata con Playwright/Electron e la verifica (40 controlli: intro, i dieci effetti, export MP4 contro originale, API Gemini senza chiave…) |

`npm run desktop:bundle` compila `desktop/main.ts` + `desktop/updater.ts` in
`dist-desktop/main.cjs` (la shell) e `server.ts` (con express e i client AI) in
`dist-desktop/server.cjs` (parte del codice aggiornabile), poi scrive
`dist-desktop/build.json`. L'app impacchettata
contiene **solo** `dist/`, `dist-desktop/`, l'icona e `package.json`: niente
`node_modules`.

### Decisioni (e perché)

- **L'intro (2026-09-29).** All'avvio dell'app desktop gira il video
  dell'operatore — il logo che diventa il pet, poi la camera entra nel suo occhio
  e taglia a nero — su schermo nero, con un `LOADING 0–100%` discreto sincronizzato
  al video. `src/components/IntroSplash.tsx`, montato in `src/main.tsx` **sopra**
  l'app: l'app si costruisce sotto mentre il video gira, così quando il video
  finisce (9,13 s, sul nero) l'overlay sfuma in 0,7 s su un'app già pronta.
  Il file è `public/assets/intro/logo-to-pet.mp4`: quello dell'operatore con la
  sola traccia audio tolta (era silenzio digitale, −91 dB), rimuxato senza
  ricodifica — gli hash dei pacchetti video coincidono con l'originale.
  Un clic o un tasto la salta; se il video non parte o si blocca, dopo 14 s
  l'app si apre comunque. Nel **browser** non parte (dev e suite di verifica non
  aspettano 9 s a ogni ricarica): per vederla lì, `http://localhost:3000/?intro`.
  Per cambiarla basta sostituire il file mp4 (H.264, così gira ovunque).

- **Electron bloccato a 32.3.3 → gira da macOS 10.15 Catalina e Windows 10.**
  La prima build usava Electron 44 (Chromium 152), che richiede **macOS 13**: sul
  MacBook Pro M1 dell'operatore, fermo a macOS 12.2.1, l'app si rifiutava di
  partire ("richiede macOS 13.0 o versione successiva"). I prof avranno computer
  di ogni età. Minimi misurati negli `Info.plist` delle release Electron:
  44 → 13.0, 37 → 11.0, **32 → 10.15** (ultima linea che supporta Catalina, cioè
  i Mac dal 2012 in poi). Scelta la 32 (Chromium 128) dopo aver verificato che
  basta: il CSS compilato usa `color-mix`, `oklch`, `@property`, `@layer` (tutti
  Chromium ≤ 111) e nessuna API JS più recente di Chromium 128; stessa
  `verify-desktop.cjs` 24/24; screenshot confrontati pixel per pixel con la 44:
  differenze **solo** nelle parti animate (grafo, gradiente del brand, orologio,
  FPS). La versione è **esatta** in `package.json` (niente `^`), c'è
  `mac.minimumSystemVersion: "10.15"` in `electron-builder.yml`, e il workflow
  **fallisce** se l'app impacchettata dichiara un minimo diverso.
  Prezzo: Electron 32 non riceve più patch di sicurezza. L'app carica solo le
  proprie pagine locali e non naviga mai fuori (vedi `will-navigate`), quindi il
  rischio è minimo. **Non aggiornare Electron** senza rifare questa verifica e
  senza accettare di perdere i Mac più vecchi.
- **Icona = l'artwork dell'operatore** (`desktop/icon-source.webp`, la tessera di
  vetro con la stella). `tools/gen/gen-app-icon.cjs` non la ridisegna: rende
  trasparente il nero **fuori** dalla tessera (altrimenti nel Dock è un quadrato
  nero con angoli vivi) e la porta sulla griglia Apple (~824 px in 1024). Il
  taglio sta fuori dal bagliore: lo script fallisce se toglierebbe un pixel acceso.

- **Server interno invece di un protocollo custom.** L'app gira esattamente come
  in `npm start` — stesso server, stessi endpoint AI, stessa origine `http://` —
  quindi niente comportamenti diversi tra browser e desktop, e nessun endpoint da
  duplicare. Bind su `127.0.0.1`: niente rete esposta, niente prompt del firewall.
- **Porta fissa 47291.** Preset, sessioni e impostazioni degli effetti stanno in
  `localStorage`, che appartiene a un'origine (`http://127.0.0.1:<porta>`): una
  porta casuale sarebbe un archivio vuoto a ogni avvio. **Non cambiarla**: chi ha
  già usato l'app perderebbe i propri preset. Se è occupata da un altro programma
  l'app si apre lo stesso su una porta libera (senza i preset salvati in quella run).
- **`enable-unsafe-swiftshader`.** Senza GPU utilizzabile (driver in blocklist, VM,
  desktop remoto) Chromium non ripiega più da solo sul WebGL software e ogni effetto
  mostrerebbe "no webgl". Con lo switch rende sulla CPU, lento ma visibile. L'app
  carica solo le proprie pagine, quindi il rischio "unsafe" non si applica.
- **`force_high_performance_gpu`.** Sui portatili con due GPU chiede la discreta.
- **Firma ad-hoc su Mac (`identity: "-"`, `hardenedRuntime: false`).** Senza
  alcuna firma un Mac Apple Silicon dichiara l'app "danneggiata"; con la firma
  ad-hoc chiede solo la conferma in Privacy e sicurezza. Nessun account Apple.
- **Mac in `.zip`, non `.dmg`.** Il primo tentativo era un `.dmg`: l'operatore,
  al primo colpo, ha visto il 🚫 trascinando l'app (il disco del dmg è in sola
  lettura: il cursore diventa "+" solo esattamente sopra la cartella Applicazioni)
  e l'icona del disco sulla scrivania riapriva la stessa finestra, in loop. Lo
  `.zip` si apre con un doppio clic e mostra direttamente l'app. electron-builder
  lo crea con `zip -y` nativo di macOS, che preserva i symlink dei framework —
  senza, la firma si rompe. Il workflow lo scompatta con `ditto` (come il Finder),
  fa `codesign --verify --deep --strict` e testa **quell'**app.
- **Windows `portable`.** Un file unico, nessuna installazione — è ciò che serve
  a un prof. Il prezzo è qualche secondo in più al primo avvio (si scompatta).
- **Intro: watchdog invece del timer fisso (2026-12-19).** Dal 3 dicembre ogni
  build falliva sul Mac di GitHub (quindi niente Release, niente .exe nuovo): la
  macchina impiega ~7 s a FAR PARTIRE il video e il vecchio "chiudi dopo 14 s dal
  montaggio" lo tagliava a 6 s (`ended by give-up@6.09`, ora il test stampa il
  motivo). Ora l'intro si chiude da sola solo se il video non parte in 20 s, si
  ferma per 4 s, o dopo 40 s in tutto (10 s non bastavano al runner); un Mac lento vede tutta l'animazione.
- **`.env.local` ora viene letto davvero.** `server.ts` faceva `dotenv.config()`,
  che legge solo `.env`, mentre tutta la documentazione dice `.env.local`: una
  chiave Groq messa lì veniva ignorata. Ora legge `.env.local` e poi `.env`.

### Verifica

```bash
npm run build && npm run desktop:bundle && npx electron-builder --linux dir
NODE_PATH=/opt/node22/lib/node_modules xvfb-run -a node tools/verify/verify-desktop.cjs <scratch>
```

Nel sandbox si possono costruire anche l'`.exe` Windows
(`npx electron-builder --win portable`) ma non eseguirlo; lo `.zip` Mac universal
solo su macOS (serve `lipo`).
Per questo il workflow esegue la stessa verifica su Windows e Mac veri.
