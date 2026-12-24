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

- **Chi ha già la 0.16.0 o successiva non scarica niente:** l'app si aggiorna da
  sola (sotto, "Aggiornamenti automatici"). Chi ha la 0.15.0 riceve un avviso e deve
  scaricarla di nuovo **una volta**: è cambiata la base dell'app (Electron e firma).
- **Il modo più semplice — pagina Releases:** GitHub → repo → **Releases** (colonna
  a destra) → `VFX SYNTECH <versione>` → clic sui file. Link diretti: non serve
  essere loggati, funziona anche dal telefono, non scadono.
- **Oppure dagli Artifacts:** tab **Actions** → workflow **Desktop app** →
  l'ultima run con la spunta verde → in fondo, **Artifacts** →
  **VFX-SYNTECH-<versione>**. Si scarica **solo da loggati**: senza login il nome
  compare come testo semplice con un codice `sha256` accanto, non come link.

Gira su **Mac con macOS 12 Monterey o successivo** (Apple Silicon e Intel) e
su **Windows 10/11 a 64 bit**. (Fino alla 0.15.0 bastava macOS 10.15: vedi "Electron 43" più sotto.)

I file sono:
   - `VFX-SYNTECH-<versione>-Windows.exe` — un file, doppio clic, niente installazione;
   - `VFX-SYNTECH-<versione>-Mac.zip` — per Mac Apple Silicon **e** Intel:
     doppio clic sullo zip, compare l'app, doppio clic sull'app;
   - `LEGGIMI.txt` — come aprirla, per chi la riceve (i prof);
   - `SHA256SUMS.txt` — il codice di controllo dei due file, `LICENSE.txt` — la licenza d'uso,
     `THIRD_PARTY_NOTICES.txt` — le licenze delle librerie di altri.

I primi tre file sono ciò che si manda alla segreteria insieme alla tesi. Gli
artifact restano scaricabili 90 giorni, la Release finché non la cancelli: in
ogni caso, una volta scaricati, conservali tu.

### Aggiornamenti automatici (dalla 0.15.0; firmati dalla 0.16.0)

> Operatore: *"come nelle app Adobe: vado su Creative Cloud, aggiorna e me la
> aggiorna da sola e io non devo fare nulla."*

L'app installata si aggiorna da sola, su Mac e su Windows:
- a ogni avvio (dopo 8 s) e ogni 6 ore guarda la Release più recente su GitHub;
- se c'è una build più nuova **e firmata** la scarica in sottofondo (~45 MB), la controlla
  e chiede **"VFX SYNTECH x.y.z è pronta" → Riavvia ora / Al prossimo avvio**;
- menu **VFX SYNTECH** (Mac) / **File** (Windows, tasto Alt) → *Cerca
  aggiornamenti…* per controllare subito; lì ci sono anche la build che gira e le *Note legali*.

**Cosa pubblica un aggiornamento:** ogni push su `main` (il workflow rinnova la
Release `v<versione>` con il numero di build = numero della run). I push sui
branch `claude/...` costruiscono e testano ma **non** pubblicano la Release
(solo Artifact): altrimenti le app installate si aggiornerebbero a un branch.
Non serve alzare la versione in `package.json` per far arrivare un
aggiornamento: conta il numero di build. La versione si alza per dare un nome.

**Come funziona (`desktop/updater.ts`).** L'app è divisa in due:
- la **shell** — Electron + `desktop/main.ts` + `desktop/updater.ts`: è il file
  .exe / .app scaricato, cambia raramente;
- il **codice dell'app** — `dist-desktop/dist/` (web app e dieci effetti sigillati in
  `app.bin`, più librerie, font, immagini e modelli) + `dist-desktop/server.cjs` (server
  locale + endpoint AI) + `build.json`.

Ogni build su `main` pubblica, accanto a .exe e .zip, `VFX-SYNTECH-update-<build>.pack`
(il codice dell'app, gzip, formato in `tools/desktop/pack-update.cjs`) e
`latest.json` (versione, build, shell, file, peso, sha256 del pacchetto, sha256 dell'elenco
dei file, note, **firma**). L'app lo scompatta in `<dati app>/updates/b<build>/` e scrive
`updates/current.json`; al lancio la shell usa il codice più nuovo che possiede
(`pickCodeRoot`). Dentro il .app / .exe **non si tocca niente**: la firma del Mac resta
valida, Gatekeeper non richiede nulla, non servono permessi di amministratore.

**Le difese** (il perché sta in `16-SECURITY.md`):
- **Firma.** Un aggiornamento gira solo se `latest.json` è firmato con la chiave dell'operatore
  (Ed25519; la metà pubblica è `UPDATE_KEYS` in `desktop/updater.ts`). Chi entrasse nella pagina
  delle Release, o alterasse il download, non può far girare codice suo sui computer dei clienti.
  Senza firma valida l'app dice solo che c'è una versione nuova e apre la pagina di download.
- **Controllo a ogni avvio.** Tutti i file dell'aggiornamento vengono confrontati con l'elenco
  firmato (~0,1 s): se uno è cambiato o manca, gira il codice originale e l'aggiornamento si riscarica.
- **Deve dimostrare di funzionare.** Se il server non parte, se la pagina resta vuota o va in
  crash, o se per tre avvii non arriva alla schermata, la build è segnata in `updates/bad.json`,
  non viene più usata e l'app riapre da sola sul codice originale. Quando la pagina è comparsa
  una volta, la build è "provata": se poi il server non parte, quella volta gira il codice originale e la
  build ha un'altra possibilità; se succede di nuovo prima che la pagina torni, viene scartata.
- **Solo codice suo.** I programmi dell'app non cercano moduli sul disco (`onlyBuiltIns` in `tools/build/bundle.mjs`
  ferma la build se succede): un file messo da altri accanto all'aggiornamento non viene mai eseguito.
- `last-start.json` nella cartella dati dice quale build è partita e com'è andata: è la prima cosa
  da chiedere a chi segnala un problema di avvio.

Un aggiornamento che richiede una shell più nuova (`shell` > `SHELL_API`) non
viene mai installato: l'app dice che va riscaricata e apre la pagina di download.

**Regola per le sessioni:** se cambi `desktop/main.ts`, `desktop/updater.ts`,
Electron o `electron-builder.yml` in modo che il codice dell'app ne dipenda
(una nuova API del processo principale, un permesso nativo), alza `SHELL_API`
in `desktop/updater.ts`. Le app vecchie allora chiederanno di riscaricare invece
di caricare codice che non possono eseguire. Tutto il resto (React, effetti,
server, AI) arriva da solo. (`SHELL_API` 2, 2026-12-23: Electron 43, firma, server chiuso.)

Test: `tools/verify/verify-update.cjs` (28 controlli, gira nel workflow su Windows e Mac veri
contro un `latest.json` locale: aggiornamento buono, falso, manomesso, rotto, con la pagina vuota).

### La firma: cosa deve fare l'operatore, una volta sola

1. **Metti la chiave su GitHub.** Repo → **Settings** → **Secrets and variables** → **Actions** →
   **New repository secret** → nome `SYNTECH_UPDATE_KEY`, valore = l'unica riga del file
   `SYNTECH_UPDATE_KEY.txt` ricevuto dalla sessione del 2026-12-23.
2. **Conservane una copia** in un posto sicuro (un gestore di password) e cancella il file dai
   download. GitHub non la mostra più.
3. Al push successivo su `main` il workflow firma da solo.

Finché il segreto non c'è, le build si pubblicano lo stesso ma **non firmate** (il workflow lo
scrive come avviso giallo): le app installate non si aggiornano da sole, aprono solo la pagina di download.

- **Se la chiave si perde:** nessun danno per chi usa l'app. Se ne crea una nuova
  (`node tools/desktop/update-key.cjs ~/Desktop/chiave`), la riga di `public-key.txt` va in
  `UPDATE_KEYS`, si alza `SHELL_API`, e i clienti riscaricano l'app una volta.
- **Se la chiave viene rubata:** stessa procedura, **subito**. Chi ce l'ha può firmare
  aggiornamenti solo se riesce anche a scrivere nelle Release del repo.
- Non va mai in una chat, in un commit o in un file del repo. Il controllo `keys.yml`
  (gira a ogni push, documenti compresi) diventa rosso se succede, ma **a push già fatto**: a quel punto la chiave va
  considerata rubata (punto sopra).

### Rendere privato il codice

Il repo è pubblico: chiunque può scaricare i sorgenti con i commenti e la storia. Nessuna
protezione dentro l'app conta finché è così. Ma se il repo diventa privato **anche le Release
diventano private**: i download e gli aggiornamenti smettono di funzionare per tutti gli altri.

**Lo fa l'operatore, quando decide di far uscire l'app** (decisione del 2026-12-23): Claude non cambia mai la
visibilità del repo. I passi, in quest'ordine:

1. Crea un repo **pubblico e vuoto** che si chiama esattamente `VFX-SYNTECH-DOWNLOAD` (con un
   README, così esiste il branch). Dentro ci saranno solo i file da scaricare.
2. Crea un token: GitHub → foto profilo → **Settings** → **Developer settings** → **Personal
   access tokens** → **Fine-grained tokens** → solo il repo `VFX-SYNTECH-DOWNLOAD`, permesso
   **Contents: Read and write**, scadenza un anno (metti un promemoria).
3. Nel repo del codice: **Settings → Secrets and variables → Actions** → segreto
   `SYNTECH_RELEASES_TOKEN` = il token; scheda **Variables** → variabile
   `SYNTECH_RELEASES_REPO` = `stateeeee/VFX-SYNTECH-DOWNLOAD`.
4. Un push su `main` (o **Actions → Desktop app → Run workflow** su `main`): la Release compare
   nel repo dei download. Aprila e scarica un file per prova.
5. **Solo adesso** rendi privato il repo del codice: **Settings → General → Danger Zone → Change
   visibility**. Fai lo stesso con gli altri tuoi repo che contengono versioni vecchie dell'app.

**Dopo, con Claude non cambia niente:** legge, modifica e carica il codice come prima. Serve solo che l'app
GitHub "Claude" sia autorizzata su questo repo: GitHub → foto profilo → **Settings** → **Applications** →
**Claude** → **Configure** → **Repository access**. Se una sessione dice che non vede il repo, si ricollega da
https://claude.ai/connect-github. Tu, entrato nel tuo account, continui a vedere e scaricare tutto. Se qualcosa
va storto si torna indietro dallo stesso menu: **Change visibility** → **Public**.

Le app dalla 0.16.0 guardano già tutti e due gli indirizzi (`REPOS` in `desktop/updater.ts`):
nessuno deve riscaricare niente. Le app 0.15.0 guardano solo il vecchio: dopo il passo 5 non
vedono più aggiornamenti, chi le usa va avvisato a voce.
Prezzo: sui repo privati GitHub conta il tempo delle macchine che costruiscono l'app, e il Mac costa
circa dieci volte Linux. C'è una quota gratuita al mese che, per stima, basta per 15-20 build
complete; quanta ne resta si legge in **Settings → Billing**. Se finisce, le build si fermano fino al
mese dopo oppure si paga a consumo. I push che toccano solo `docs/` non costruiscono niente.
Chi ha già copiato il repo quando era pubblico tiene la sua copia: per quella vale la `LICENSE`.

### Consegna

- Mandare **i primi tre file** dell'elenco: non si sa se il prof ha Windows o Mac.
- Pesano circa 100 MB (Windows) e 220 MB (Mac, perché contiene entrambe le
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

Da quel file l'app legge solo `GEMINI_API_KEY` e `GEMINI_MODEL`.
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
| `desktop/updater.ts` | Aggiornamento automatico: sceglie il codice da eseguire (aggiornamento scaricato o quello interno), controlla la firma di `latest.json`, scarica / verifica / scompatta il `.pack`, scarta quelli rotti, `SHELL_API`, `UPDATE_KEYS` |
| `desktop/server.ts` | Il server dentro l'app: `server.ts` + le pagine lette da `app.bin` invece che da file (`tools/build/seal.mjs`) |
| `tools/build/protect.mjs` · `bundle.mjs` · `seal.mjs` | Codice di `dist/` senza commenti e compatto · i bundle del server e della shell · le nostre pagine in un unico file cifrato (`16-SECURITY.md` §5) |
| `tools/desktop/stamp-build.cjs` · `pack-update.cjs` · `update-key.cjs` | `dist-desktop/build.json` (versione, build = run GitHub, shell) · il `.pack` + `latest.json` e la firma (`--sign`) · crea una chiave |
| `tools/verify/verify-portable.cjs` | Solo Windows: il file `.exe` vero aperto due volte; il secondo doppio clic non deve toccare l'app aperta |
| `tools/verify/verify-update.cjs` | Test dell'aggiornamento sull'app impacchettata, copia di prova (28 controlli) |
| `tools/verify/verify-sealed.cjs` | Guarda **da fuori** l'app che la gente scarica: niente codice in chiaro, niente debugger, il server locale non risponde ad altri programmi |
| `tools/verify/verify-h264.cjs --apple` | Solo sul Mac: il decodificatore di Apple rilegge i flussi del codificatore bit per bit e apre l'MP4 appena esportato dall'app |
| `desktop/main.ts` | Processo principale Electron: avvia `server.ts` (da `dist-desktop/server.cjs`, o dall'aggiornamento) dentro l'app su `127.0.0.1:47291`, apre la finestra, gestisce link esterni, istanza singola, fallback di porta; `installScreenCapture()` concede a REC SCREEN lo schermo dove sta la finestra senza finestra di scelta (`setDisplayMediaRequestHandler`); su macOS la prima volta il sistema chiede il permesso "Registrazione schermo" (`NSScreenCaptureUsageDescription` in `electron-builder.yml`), se negato un dialogo apre Impostazioni di Sistema |
| `server.ts` | Lo stesso server di `npm start`. Esporta `startServer({ port, host, distPath })`; si avvia da solo su :3000 **solo** se `SYNTECH_DESKTOP` non è impostata |
| `electron-builder.yml` | Packaging: Windows `portable` x64, macOS `zip` universal con firma ad-hoc, Linux AppImage (solo test); `electronFuses` = le porte di servizio di Electron chiuse |
| `electron-builder.test.yml` | La **copia di prova**: stesso codice, ma aperta al debugger con cui lavorano i test, e con una chiave usa e getta al posto di quella vera. Va in `release-test/`, non si pubblica mai |
| `desktop/it.lproj/` | I testi dei permessi di macOS in italiano (quelli inglesi sono in `electron-builder.yml`) |
| `desktop/icon.png` | Icona 1024², generata da `tools/gen/gen-app-icon.cjs` da `desktop/icon-source.webp` (l'artwork dell'operatore) |
| `desktop/LEGGIMI.txt` | Istruzioni per chi riceve l'app; il workflow la mette nel pacchetto |
| `.github/workflows/desktop.yml` | Build + test su `windows-latest` e `macos-latest` (copia di prova, poi l'app vera), poi un artifact unico, la firma e la Release `v<versione>` (rinnovata a ogni push su `main`) |
| `tools/verify/verify-desktop.cjs` | Apre la build impacchettata con Playwright/Electron e la verifica (41 controlli: intro, i dieci effetti, export MP4 contro originale, API Gemini senza chiave…) |

`npm run build` crea `dist/` (Vite) e lo protegge (`protect.mjs`), poi `dist-server/server.cjs`
per `npm start`. `npm run desktop:bundle` compila la shell in `dist-desktop/main.cjs` e il server
in `dist-desktop/server.cjs`, sigilla `dist/` in `dist-desktop/dist/` e scrive
`dist-desktop/build.json`. L'app impacchettata contiene **solo** `dist-desktop/`, l'icona,
`package.json` e le licenze: niente `node_modules`, niente sorgenti, niente `.map`.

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

- **Electron 43.10.1 → gira da macOS 12 Monterey e Windows 10 (2026-12-23).** Fino alla 0.15.0
  era la 32.3.3, scelta per i Mac fermi a Catalina. Ma la 32 non riceve più correzioni, e il suo
  Chromium 128 ha falle note che un file video costruito apposta può usare: per un'app data al
  grande pubblico non va bene. La 43 è l'ultima linea che si apre su **macOS 12**, cioè sul Mac M1
  dell'operatore (12.2.1); la 44 chiede macOS 13. Prezzo: niente più macOS 10.15 e 11.
  La versione è **esatta** in `package.json` (niente `^`), `mac.minimumSystemVersion` è `12.0`, e il
  workflow **fallisce** se l'app impacchettata dichiara un minimo diverso.
  **Regola:** restare sull'ultima 43.x finché esce (`npm audit` gira ogni lunedì in
  `security.yml`); quando la 43 non riceve più correzioni si passa alla linea nuova e si perde
  macOS 12. Dopo ogni cambio di Electron: `SHELL_API` + 1 e le tre verifiche qui sotto.
- **Due copie, una chiusa e una di prova.** L'app pubblicata non accetta debugger, `NODE_OPTIONS`,
  `ELECTRON_RUN_AS_NODE`, né file cambiati (`electronFuses`); ma i test di Playwright lavorano
  proprio con un debugger. Quindi il workflow costruisce prima la copia di prova e ci fa girare
  tutti i test, poi costruisce quella vera dallo stesso codice e la controlla da fuori.
- **Il correttore ortografico è spento.** Al primo avvio Electron scaricava un dizionario da
  Google (Windows e Linux): l'app non deve contattare nessuno che l'utente non si aspetti.
- **Icona = l'artwork dell'operatore** (`desktop/icon-source.webp`, la tessera di
  vetro con la stella). `tools/gen/gen-app-icon.cjs` non la ridisegna: rende
  trasparente il nero **fuori** dalla tessera (altrimenti nel Dock è un quadrato
  nero con angoli vivi) e la porta sulla griglia Apple (~824 px in 1024). Il
  taglio sta fuori dal bagliore: lo script fallisce se toglierebbe un pixel acceso.

- **Server interno invece di un protocollo custom.** L'app gira esattamente come
  in `npm start` — stesso server, stessi endpoint AI, stessa origine `http://` —
  quindi niente comportamenti diversi tra browser e desktop, e nessun endpoint da
  duplicare. Bind su `127.0.0.1`: niente rete esposta, niente prompt del firewall.
  Il server risponde **solo alla finestra dell'app**: a ogni avvio la shell crea un codice
  segreto, lo aggiunge alle richieste della finestra (`x-syntech-app`) e tutto il resto, un
  browser o un altro programma dello stesso computer, riceve 403.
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
- **`overrides` in `package.json`: mai `minimatch`.** Il 24 dicembre 2026 una versione forzata per spegnere un avviso di
  `npm audit` ha rotto in silenzio l'unione delle due metà del Mac (Intel e Apple): `app.asar` vuoto, app che non si apre.
  L'ha fermata `verify-sealed.cjs` sul ramo di prova. L'avviso riguarda solo gli strumenti che impacchettano.
- **Windows `portable`.** Un file unico, nessuna installazione — è ciò che serve
  a un prof. Il prezzo è qualche secondo in più a ogni avvio (si scompatta). Ogni avvio usa una cartella
  temporanea sua (`unpackDirName`), cancellata alla chiusura; dopo un crash o un calo di corrente può restare
  (qualche centinaio di MB in Temp: la toglie la pulizia disco di Windows).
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
D=$(mktemp -d); export NODE_PATH=/opt/node22/lib/node_modules
npm run build
# la copia di prova
node tools/desktop/update-key.cjs $D/key
SYNTECH_TEST_KEY=$(cat $D/key/public-key.txt) SYNTECH_BUILD=5 npm run desktop:bundle
npx electron-builder --config electron-builder.test.yml --linux dir --publish never
xvfb-run -a node tools/verify/verify-desktop.cjs $D/screens
xvfb-run -a node tools/verify/verify-update.cjs $D/key
# l'app vera
npm run desktop:bundle && npx electron-builder --linux dir --publish never
xvfb-run -a node tools/verify/verify-sealed.cjs
```

Una alla volta: usano tutte la porta 47291. Su Linux Electron non controlla se `app.asar` è stato
cambiato (lo fa solo su Mac e Windows): quella prova la fa il workflow.

Nel sandbox si possono costruire anche l'`.exe` Windows
(`npx electron-builder --win portable`) ma non eseguirlo; lo `.zip` Mac universal
solo su macOS (serve `lipo`).
Per questo il workflow esegue la stessa verifica su Windows e Mac veri.
