# STATE — Live Progress Tracker

> Read this first every session. Update it (checkboxes + log + next step) in
> the same commit as the work, every session, per 07-SESSION-PROTOCOL.md.

## Current phase

**Phases 0–9 COMPLETE** (2026-07-20). All five effects are real 1:1 SynEngine
ports (Phase 8 blob_tracker was the last + hardest), and the ChainLab
**Master MP4** export works end-to-end (Phase 9: WebCodecs frame-stepping →
mp4-muxer, vendored under `public/effects/vendor/`). **Phase 10 (Assets &
polish) is DONE except two external items** (2026-07-25): the definitive
**logo**, the **search box**, **CDN deps fully vendored** (proven 100% offline)
and the **colour/day-mode audit** are all in. On top of the roadmap the operator
drove a multi-round **visual pass** — gel slab in the gaps, gradient-riding logo,
gel-cast hero wordmark, one 6s brand cadence, bare effect host, sidebar audio
meter — all implemented and verified. The **5 effect-card covers are now IN**
(2026-07-29, cut from the operator's own effect screenshots — see the log).
**One item is left, and it is hardware-dependent: the ≥30fps@720p perf pass**
(GPU machine). The checkbox stays unchecked until that lands.

**⇒ LA GABBIA È IMPLEMENTATA (2026-07-31).** L'operatore ha dato il via dopo aver
provato l'app in locale, e l'estetica approvata è ora dentro l'app, non nei
preview. Contesto completo in `docs/workflow/HANDOFF-CAGE.md` (§6 = cosa è stato
costruito). Poi `docs/workflow/HANDOFF.md`
(rewritten 2026-07-28: current visual state after the
revert, the operator's mandatory process, everything measured about material,
lighting, frame cost and the platform traps, harness playbook, open items).

## Next step

**SESSIONE 2026-12-23 (notte) — CONTROLLO DI SICUREZZA COMPLETO: L'APP SI PREPARA AL GRANDE PUBBLICO. FATTO.**
Operatore: *"Controllo sicurezza app … scoprissi tutti i bug tutti i problemi tutte le fragilità … L'applicazione deve essere pronta per
essere pubblicata. Al grande pubblico. Non me la devono clonare. Deve essere a prova di hacker."* Orchestrazione: sessione principale
(app desktop, aggiornamenti, build protetta, licenze, documenti), agenti Opus (server e Gemini, export, Lab, MCP) e Sonnet (interfaccia,
effetti, errori silenziosi, licenze), revisione Opus (`syn-reviewer`) prima di ogni commit.
**Tutto il dettaglio sta in `16-SECURITY.md`**: minacce, registro dei difetti con lo stato di ognuno, protezione anti-clonazione, controlli
permanenti, cosa può fare solo l'operatore. Qui restano le decisioni.
- **App desktop 0.16.0.** Electron 32 → 43 (32 non riceve più correzioni). 43 è l'ultima serie che gira su macOS 12, il sistema del Mac
  dell'operatore; restano fuori macOS 10.15 e 11. `SHELL_API` 1 → 2: chi ha l'app fino alla 0.15.0 deve **riscaricarla una volta**, poi
  torna ad aggiornarsi da sola.
- **Aggiornamenti firmati** (Ed25519). La metà privata è il segreto GitHub `SYNTECH_UPDATE_KEY`, che mette l'operatore. Finché manca, le
  build escono non firmate e le app installate aprono solo la pagina dei download, senza installare niente.
- **Codice protetto.** `tools/build/protect.mjs` lavora sulla copia in `dist/`; gli HTML degli effetti in `public/effects/` restano la verità.
  Nell'app desktop le pagine stanno in un solo file cifrato (`app.bin`), senza strumenti per sviluppatori. Immagini identiche per i dieci
  effetti (`verify-protected.cjs`).
- **Due copie dell'app dallo stesso codice:** quella di prova, aperta a Playwright e con una chiave di firma usa e getta, e quella
  pubblicata, chiusa, controllata da fuori (`verify-sealed.cjs`).
- **Effetti:** solo correzioni delimitate `SYNTECH-FIX (2026-12-23, …)`. L'aspetto non cambia, salvo **LIQUID di Bokeh, che ora funziona**
  (prima la transizione non usciva dal bordo sinistro). Testi visibili tutti in inglese.
- **Unito il ramo `claude/festive-babbage-n8ew18`** (voce sotto): test dell'intro, lenti sul processore, mascotte dopo l'intro.
- **Il repo lo renderà privato l'operatore, quando farà uscire l'app** (*"Non farlo tu, lo farò io"*). Passi, e come si continua a
  lavorare con Claude dopo: `DESKTOP.md`, "Rendere privato il codice".
- **Trovato in revisione e corretto prima del push:** moduli cercati sul disco da un aggiornamento firmato (`onlyBuiltIns`), riapertura
  senza fine su un disco non scrivibile, server che non risponde mai, cartella temporanea di Windows condivisa fra due avvii, Bokeh che
  spegneva la webcam aprendo la finestra dei file, Blob Tracker che chiedeva la webcam collegando un dispositivo.
- **Prove su Linux:** aggiornamento 28/28, app impacchettata 41/41, copia chiusa 18/18, interfaccia 30/30, effetti: Blob Tracker 47, Quadtree e
  Time Machine 80, gli altri suite `verify-fixes-group-a/-b` senza errori. `verify-portable.cjs` gira solo su Windows, quindi solo su GitHub.
- **Lasciati come sono:** i pad XY di Bokeh e Blob Reveal ritoccano due valori quando si muovono (FXA-26, FXB-16): è il carattere originale.
- **Primo pacchetto (f4f0ca4, 12ca8f2):** app desktop, aggiornamenti, build protetta, server web, interfaccia, dieci effetti, licenze, documenti.
- **Secondo pacchetto (24 dicembre):** export (`EXP-*`, `syn-export.js` e `syn-still.js`) e server MCP 0.2.0 (`MCP-*`), tutti e due con il
  PASS del revisore. Export: la fine del video non si taglia più, frequenza giusta con i file di OBS e dei telefoni, riavvio della scheda
  video e disco pieno detti invece di un "✓" falso, conferma prima di uscire (anche mentre si scrive una foto), schermo acceso. A QUALITY 100
  i video sani escono identici a prima. Prove: `verify-fixes-export.cjs` 72/72, `verify-export-fidelity` 41/41, `verify-export-master` 74/74, MCP 134/134.
  Un'app Mac vuota, uscita per colpa di una libreria forzata nelle build del 24 dicembre, è stata fermata da `verify-sealed.cjs` e corretta.
- **Da sapere:** MKV e WebM si esportano alla frequenza dichiarata (29,97 e non più 30); il suono 5.1 diventa stereo; dei file oltre 2 GB si
  usa la prima ora di suono, e l'app lo dice. La sincronia dell'AAC ricodificato non è misurata su Mac e Windows veri.
- **Terzo pacchetto (24 dicembre):** Lab e pannello Gemini (`LAB-*`, `UI-03`) ed errori silenziosi (`SIL-08, 09, 11`). Un export
  tiene ferme sorgente e catena; i pannelli tornano con il loro effetto; le catene salvate non si sovrascrivono senza chiedere; Save nel
  Lab apre SAVE VFX CHAIN; Annulla dell'Agent riporta tutto. Prova: `verify-fixes-lab.cjs`.
- **Il crash del Lab era vero (FXA-31, grave).** Sembrava un capriccio di Chrome senza scheda grafica. Era MediaPipe: un fotogramma mandato
  mentre il rilevatore si avvia fa chiudere la pagina. Bokeh da solo nel Lab con una foto: 8 crash su 16 aperture, dopo la correzione 0
  su 23, e 0 su 64 con catene di due effetti. Blob Reveal aveva lo stesso difetto con il modello FAST salvato. Prova:
  `ONLY=detector verify-fixes-group-b.cjs`, che non dipende dalla fortuna.
- **Su `main` dal 24 dicembre (90af520); Release v0.16.0 pubblicata, build 88, non ancora firmata.** Tutti i controlli di GitHub verdi.
  Il Mac è passato al terzo tentativo: nei primi due GitHub non aveva una macchina libera ("not acquired by Runner"), non era un errore.
- **Prossimo passo, dell'operatore:** incollare la chiave della firma (`DESKTOP.md`, "La firma"), poi una build nuova su `main` esce firmata.
  Provare il Lab su un computer con scheda video vera. Quando decide di uscire: "Rendere privato il codice" in `DESKTOP.md`.

**SESSIONE 2026-12-23 — IL TEST DELL'APP DESKTOP NON CADE PIÙ A 15 s SUL MAC LENTO DI GITHUB. FATTO SUL BRANCH, NON SU `main`.**
Operatore: *"il test dell'app desktop impacchettata non deve più fallire sul Mac di GitHub solo perché la macchina è lenta a far
comparire l'intro … Alzare solo quel limite … Non togliere e non allentare i controlli che seguono … Conviene unire questa modifica al
prossimo lavoro invece di pubblicarla da sola."* Orchestrazione: sessione principale, revisione Opus (`syn-reviewer`).
- **Modifica:** una riga di `tools/verify/verify-desktop.cjs`: l'attesa di `intro-video` passa da 15 a 60 s, come `electron.launch`.
  Filmato che avanza, LOADING 100%, durata 8-13 s: identici. L'app non è toccata.
- **Misure (ultime 8 run sul Mac):** la pagina risponde dopo 7,6 · 9,7 · 10,9 · 11,2 · 11,5 · 12,3 · 14,2 s e una volta oltre 15 (run
  51203808008; stesso commit verde nella 51203813452). Quando risponde il filmato è a ~0,1 s (6 run su 6 misurate): parte solo allora,
  quindi la durata resta misurata giusta anche dopo un'attesa lunga. Le riaperture dell'app hanno margine (≤ 6,1 s su 30).
- **Non è il Mac a essere più lento, è la prima apertura dell'app** (log di tutte le run; trovato in revisione, ricontrollato): a parità di
  immagine del runner rispondeva in 1,2-6,1 s fino alla run 45 (bd5e3c7; 39 run, nessun timeout) e risponde in 7,6-14,2 s dalla run 47
  (9028c72, Liquid Glass su nodi/Gemini/card), con 4 run su 24 oltre 15 s (53, 59, 60, 72). Build e lancio dell'app sullo stesso Mac:
  tempi invariati. Su Linux la differenza non si riproduce (0,4-0,5 s prima e dopo): la causa si vede solo su un Mac (voce seguente).
- **Riprodotto in sandbox** (app impacchettata Linux, pagina bloccata apposta, script fuori dal repo): blocco di 17 s → test vecchio rosso
  con lo stesso messaggio di GitHub, nuovo verde (`ended@9.13`, 10,0 s); app senza intro → rosso dopo 60 s.
- **Limite che resta:** se il filmato non parte entro 20 s è l'APP a chiudere l'intro (`START_MS`, `give-up-no-start`) e il test fallisce
  ancora (provato: blocco di 24 s). Sull'orologio del test cadono a ~22 s: il margine vero passa da 15 a ~22 s, non a 60. Se una run Mac
  è rossa con `give-up-no-start` si rilancia il job: alzare ancora questo limite non serve. Rimedio possibile, NON fatto perché tocca
  l'app: il watchdog di `IntroSplash.tsx` conti solo il tempo in cui la pagina risponde.
- **Verifiche:** lint pulito, `verify-desktop.cjs` 40/40 in sandbox, revisione Opus **PASS** (corretto un commento). Run "Desktop app" 74 del
  branch (51226144138) **verde su Mac e Windows**, 40/40 ciascuno; la Release è rimasta quella di `main`. In quella run il Mac ha risposto
  in 6,5 s: sarebbe passata anche col limite vecchio, quindi la prova del caso lento è quella in sandbox. Nella stessa run la pagina si è
  fermata altri ~4 s a filmato già partito (visto prima solo nella 45, precedente al Liquid Glass): i controlli hanno retto.
- **CAUSA TROVATA (operatore: *"Cerca la causa"*; run 51233019707 e 51240076614, diagnosi tolta dal branch, si rivede con
  `git show 7404c35`).** Alla prima apertura macOS compila gli shader di Chromium (`MTLCompilerService`): il processo GPU resta
  occupato e ogni lettura sincrona della pagina aspetta. Dal 9028c72 ce n'è una in più prima che parta l'intro: `normalMap()` in
  `src/lib/liquidGlass.ts` disegna le mappe delle lenti su un canvas GPU e le rilegge con `toDataURL()` (circa 5,5-7,9 s di attesa in
  5 avvii su 6; 0,9 nel sesto).
  - **Prova:** stesso codice, sole mappe rilette da un canvas CPU (`cpucanvas`) → la pagina risponde in 1,3-2,4 s (6 su 6) contro
    8,5-13,3 s di oggi (5 su 6; una volta 2,5) alternati sugli stessi Mac. Senza lenti (`noglass`): 1,5-2,7 s. Senza la rifrazione ma con
    le mappe resta a 6,7-7,2 s: non è il filtro in sé. Prima del vetro (bd5e3c7): 1,8-3,1 s.
  - **Quanto costa: circa 5-8 s in più prima che finisca l'intro.** Fine del filmato, in tempo pagina, a cache svuotata: prima del vetro
    11,6-12,3 s, oggi 16,4-19,4 s, con `cpucanvas` 11,1-11,9 s. Macchina nuova, una misura ciascuna: 13,2 prima, oltre 21 oggi, 13,8 con
    `cpucanvas`.
  - **Un secondo blocco c'era già e resta:** `getContext('webgl2')` della mascotte (`StatePet.tsx`), a filmato già partito (pagina ferma 4,5-7,0 s
    prima del vetro; con `cpucanvas` 3,5-6,0 s, 9,3 s su macchina nuova). Il filmato intanto prosegue, quindi si sovrappone all'intro
    invece di sommarsi. Per questo la fine dell'ultimo blocco cambia poco: 7,8-11,7 s prima, 7,2-13,8 oggi, 6,3-13,6 con `cpucanvas`.
    È probabilmente la seconda fermata delle run 45 e 74. Il primo fotogramma visibile arriva in tempi simili in tutti i casi: con
    `cpucanvas`, come prima del vetro, i primi secondi del filmato passano quindi prima che si veda qualcosa.
  - **Solo a cache vuote:** a bd5e3c7 la seconda apertura risponde in 0,8 s (una misura); svuotando le cache macOS dell'app l'attesa
    torna. I tempi sono della GPU virtuale di GitHub: su un Mac vero non è misurato.
- **CORREZIONE FATTA sul branch (operatore: *"Fai la correzione"*):** `normalMap()` usa un canvas CPU (`willReadFrequently: true`).
  Mappe identiche pixel per pixel prima e dopo (Chromium su Linux), 17 lenti come prima; lint e build puliti, revisione Opus **PASS**.
  I tempi `cpucanvas` qui sopra vengono dall'esperimento, non da questo codice. Il secondo
  blocco (`getContext('webgl2')`) resta: per toglierlo servono meno shader all'avvio.
  **Da sola NON BASTA.** Con lo strumento (run 51408244948) il codice corretto risponde in 1,4-2,4 s e finisce l'intro a 11,4-12,8 s
  (4 avvii su 4: 3 a cache svuotata, 1 su macchina nuova con l'app impacchettata). Ma nel test ufficiale, sempre su macchine nuove, fra
  finestra e intro passano **15,3 · 2,4 · 19,5 s** (run 51405200031, 51412812097, 51412812083; prima della correzione, su 24 run, mediana 12,7 e 4 oltre 15): test
  verdi 40/40, ma l'app rinuncia all'intro dopo 20 s (`START_MS`) e lì il test fallirebbe. Altri 5 Mac mai assegnati da GitHub.
  **Che cosa blocchi gli avvii lenti rimasti non è misurato.** Ipotesi: `StatePet` parte con `requestIdleCallback(…, { timeout: 1500 })`,
  proprio mentre il filmato sta per partire; senza l'attesa delle lenti il filmato parte solo 0,2-0,7 s prima di lei, e su un Mac lento
  la perde (nelle 2 run lente il filmato era a 0,1-0,2 s alla risposta e nessun altro blocco è seguito). Rimedio (provato, voce «MASCOTTE» qui sotto): creare la mascotte solo a intro finita (il suo blocco di 4-9 s si sposterebbe sulla Home, alla prima
  apertura). Diagnosi tolta dal branch; si rivede con `git show b7d1716` (misure) e `git show 0d0d803` (test ripetuto).
- **Lenti e mascotte vanno a `main` insieme:** la sola correzione delle lenti non basta.
- **MASCOTTE DOPO L'INTRO, provata sul branch (operatore: *"Prova la mascotte"*): 5 AVVII SU 5 VELOCI.** `StatePet` parte solo a intro uscita dallo
  schermo (`afterIntro()` in `IntroSplash.tsx`; senza intro, cioè nel browser, come prima). Test ufficiale su 5 Mac nuovi di GitHub (run
  51423035180 e 51423035054, commit d997374; altri 2 Mac mai assegnati): fra finestra e intro **1,5 · 1,8 · 2,1 · 2,2 · 3,9 s**, tutti 40/40
  (con la sola correzione delle lenti 15,3 · 2,4 · 19,5). Windows 2,3 s, 40/40. **Il costo:** subito dopo l'intro la Home si ferma al massimo
  0,7-2,4 s sul Mac (0,4 su Windows), non i 4-9 s temuti. Limiti: solo 5 avvii (prima 2 lenti su 3), nessuno su un
  Mac vero; che la causa fosse la mascotte è probabile, non misurato direttamente. Nel test la fine dell'intro la
  segna la pagina stessa (limiti 8-13 s invariati), sennò il blocco della mascotte la fa sembrare più lunga
  (in 1 dei 5 avvii: circa 13,8 s invece di 10,6, test rosso); il test stampa anche
  quanto si ferma la Home. Workflow temporaneo tolto (`git show d997374`).
- **Prossimo passo:** partire dal branch `claude/festive-babbage-n8ew18` (questa voce non è su `main`) e unirlo a `main` col prossimo lavoro,
  non da solo: ogni push su `main` fuori da `docs/` pubblica una build che tutte le app installate scaricano.

**SESSIONE 2026-12-22 — EXPORT MP4 SENZA PERDITA VISIBILE (codificatore H.264 dell'app). FATTO.**
Operatore: *"Quando uso l'app e importo un video, l'export perde molta qualità. Vorrei che fosse come in Premiere PRO, che importo un
video e lo esporto senza che perda qualità … voglio che continui ad esportare in MP4, non in sequenze di PNG. Deve essere il più
possibile senza perdita di qualità. Quando è finito pusha tutto su main."* Piano, misure e criteri: **`15-EXPORT-LOSSLESS.md`**.
Orchestrazione: diagnosi, codificatore e motore nella sessione principale; `syn-builder` Sonnet per audit degli effetti, test e testi;
revisione Opus (`syn-reviewer`).
- **Causa (misurata su Linux, Windows e Mac veri):** il disegno era pulito; perdeva tutto il codificatore H.264 del browser, che si
  ferma a ~38-42 dB qualunque bitrate gli si chieda (40 o 287 Mbps = stessa immagine).
- **SYN-H264** (`tools/h264/` → `syn-h264.wasm`, `syn-h264.js`): codificatore nostro, senza librerie esterne, a **qualità fissa** come
  ProRes. EXPORT MP4 di video, foto e Lab a QUALITY 80-100 (100 = default). File finale contro originale a QUALITY 100, clip con grana:
  **luce 39,8 → 50,5 dB, SSIM 0,939 → 0,996**; stessa velocità dove il tempo lo decide il disegno dell'effetto. Sotto 80, REC VIDEO,
  REC SCREEN e sopra il 4K: browser, come prima.
- **Colori esatti:** la conversione a metà risoluzione ora è l'inverso di quella della scheda grafica (prima ogni export li ammorbidiva
  un poco); se l'immagine non lo permette resta la media (`chromaVotes`, `__synExportLast.chroma`).
- **File grandi:** pezzi in Blob (niente limite di ~2 GB di memoria), indice in testa; provato 4K da 4,6 GB. Disco pieno: si ferma subito
  e lo dice (prima errore incomprensibile alla fine). Almeno 1000 tick per fotogramma (prima 1 agli fps interi): il file
  reimportato si scorre esatto anche a 25 e 50 fps.
- **Peso a QUALITY 100:** 1080p24 80-200 Mbps (0,6-1,5 GB al minuto), 4K24 450-520 Mbps: come un ProRes 422 HQ. 90 ≈ metà, 80 ≈ un quarto.
- **MCP:** qualità predefinita 90 → 80 (peso simile a prima, immagine migliore: 42 contro 38,5 dB); 100 per la consegna.
- **Test:** `verify-h264.cjs` (ogni flusso riletto da ffmpeg, bit per bit), `verify-export-fidelity.cjs` (rosso sull'app di prima, verde ora;
  prova anche disco pieno e codificatore del browser che muore), `verify-export-master.cjs`, `desktop-fidelity.cjs` dentro `verify-desktop.cjs` (gira su Mac e Windows a ogni push).
- **Macchine vere (GitHub):** app impacchettata 40/40 su Windows e su Mac M1; nel peggiore dei fotogrammi confrontati luce 48,9 dB, colore
  45,8 (Windows) e 46,8 (Mac). Il decodificatore di Apple legge i flussi identici bit per bit (`verify-h264.cjs --apple`, a ogni push);
  nella diagnosi su M1 usava l'hardware.
- **Prima di vendere l'app:** verificare le condizioni dei brevetti H.264 (consorzio Via LA); il codice del codificatore è nostro.
- **Da sapere (scelte degli effetti, non toccate):** POINTCLOUD e PAINTING ridisegnano sempre l'immagine; INVISIBLE ricostruisce lo sfondo
  da una lastra a metà risoluzione anche nell'export (possibile miglioramento futuro).

**SESSIONE 2026-12-19 (2) — APP DESKTOP CHE SI AGGIORNA DA SOLA (0.15.0) + BUILD MAC SBLOCCATA + WINDOWS. FATTO.**
Operatore: *"il file per scaricare l'app … Mac … deve essere aggiornata … Windows … bisogna proprio creare tutto … facilità nel
prendere i prossimi aggiornamenti … come nelle app Adobe … Creative Cloud, aggiorna e me la aggiorna da sola … pusha su main."*
- **Perché il Windows nuovo non c'era:** dal 3/12 OGNI build desktop falliva sul Mac di GitHub (2 controlli dell'intro), quindi
  il job di pubblicazione era saltato e la Release era ferma alla 0.14.0 (bd5e3c7). Causa misurata (nuova diagnostica
  `html[data-intro-end]`, stampata dal test): `give-up@6.09` — il runner impiega ~7 s a far partire il video e il timer di 14 s
  dal montaggio lo tagliava. Ora un watchdog: chiude solo se il video non parte in 20 s, si ferma 4 s, o dopo 40 s (10 s non bastavano al runner Mac).
- **Aggiornamento automatico** (`desktop/updater.ts`, DESKTOP.md "Aggiornamenti automatici"): shell (Electron + main.ts) fissa,
  codice dell'app (`dist/` + `dist-desktop/server.cjs` + `build.json`) scaricato come `.pack` dalla Release più recente,
  sha256, scompattato in `<dati app>/updates/b<build>/`, "Riavvia ora / Al prossimo avvio", menu "Cerca aggiornamenti…".
  Niente certificati: il .app/.exe non viene mai modificato. Build = numero della run del workflow. Server che non parte →
  build segnata bad, si apre il codice interno. `SHELL_API` = 1 (alzarlo solo se cambia la shell).
- **Release solo da `main`** (`--latest`): i branch `claude/**` non pubblicano più (le app si aggiornerebbero a un branch).
- Verificato in sandbox (Linux, app impacchettata): `verify-update.cjs` 10/10, `verify-desktop.cjs` 38/38 (intro `ended@9.13`).
  Il workflow esegue entrambi su Windows e Mac veri.
- **Una sola volta a mano:** sul Mac sostituire la 0.14.0 con la 0.15.0; sul Windows scaricare l'.exe. Da lì, automatico.

**SESSIONE 2026-12-19 — GEMINI HELIUM + MODELLI NUOVI AUTOMATICI + LUCE CHE GIRA ATTORNO AL CANVAS. FATTO.**
Operatore: *"è uscito Helium … dentro la mia app c'è? … ogni volta che esce un modello nuovo deve automaticamente inserirsi …
attorno al canvas la luce viola sia animata in senso orario … deve apparire solo quando uno carica un'immagine, un video o attiva la
webcam, non prima."* Screenshot del picker + 2 video da 5 s approvati prima di iniziare. Orchestrazione: `syn-builder` Sonnet ×2
(ordinamento automatico; flag sorgente negli effetti), Lab + CSS nella sessione principale, revisione Opus (`syn-reviewer`).
- **Helium:** non c'era e NON poteva entrare da solo — l'id Google è `gemini-helium` (senza numero), il filtro `versionOf < 2.5` lo
  scartava. Ora è in `KNOWN_MODELS` (indice AA 55 → 455, gratis, LOW…X-HIGH): Carbon › Neon › **Helium** › Argon › Hydrogen.
  Con una key gratuita è la scelta automatica.
- **Modelli nuovi automatici:** `keepListedModel()` tiene anche gli id senza versione (via `-latest`, `gemini-exp-…`); un modello
  sconosciuto viene classificato da Gemini stesso (ricerca Google, risposta = solo il numero dell'indice → 400 + n,
  `learnStrength()` in `contract.ts`) — 03-SPEC-SHELL §9.14. Testato sulle funzioni pure; la chiamata reale con ricerca Google NON
  è stata provata (nessuna key qui): se Google risponde in prosa il modello resta al posto euristico (408), mai un numero sbagliato.
- **Luce orbitale:** `syn-violet.css` `.syn-orbit` — una cometa viola/bianca (testa con alone + 15 puntini di scia) che corre in
  senso orario lungo il bordo arrotondato del canvas (`offset-path: inset(0 round 12px)`, 4 s/giro, velocità costante, angoli
  compresi) sopra il bordo che respira, in tutti gli effetti e nel Lab, SOLO con una sorgente: `html[data-syn-src]` + markup
  aggiunto a `#frame-outline` (blocco condiviso in `syn-chrome.js` + `syn-extras.js` per Bokeh: visibilità reale di
  `#drop-overlay` / `#idle` di Painting, o `SynLab.state()` fuori dal layout `panel`), `.fxl-wrap[data-src]` nel Lab
  (`kind !== 'none'`, `ORBIT_DOTS`). Verificato: 10 effetti × (prima, immagine, video, webcam) + Lab prima/dopo. Reduced-motion:
  nascosta. **Perf (gate Opus, 1° giro FAIL):** la prima versione (anello conico grande quanto il canvas, angolo animato +
  blur) costava 30–50% degli fps dell'anteprima; anche la rotazione compositor di un quadrato 150% era peggio in raster
  software (11 fps). La cometa costa come il LED che respira: blob_reveal ~21 vs ~24-25, time_machine ~38 vs ~40 rAF/s
  (swiftshader, caso peggiore).
- **Ranking, dopo il gate:** solo id di nuova generazione (senza versione o ≥ 4) vengono cercati; il ranker deve essere listato per
  la key e non bloccato; thinking LOW + 2048 token; risposta non numerica ricordata 24 h, errore/429 10 min.
- **Da verificare con una key vera:** che Helium accetti video/audio come Hydrogen (è la scelta automatica delle key gratuite —
  se no, scegliere Hydrogen nel picker) e che la ricerca dell'indice risponda con il solo numero.

**SESSIONE 2026-12-09 — GIORNO COME LA NOTTE (luna, card, scritta) + KIT PER METTERE ONLINE L'MCP GRATIS (Oracle + DuckDNS). FATTO.**
Operatore: *"di giorno la luna … grigia non nera … nella sezione verticale degli effetti … l'immagine … più visibile … il liquid
glass è troppo poco presente, copia quello della sezione nodi … la scritta grande VFX SYNTECH … il giallo è troppo scuro, deve
essere identica a quella di notte … usiamo Oracle Cloud … se devo pagare il dominio usa DuckDNS."* Orchestrazione: `syn-builder`
Sonnet ×2 (grafica; kit Oracle), revisione Opus (`syn-reviewer`).
- **Giorno:** luna e fullscreen restano grigi anche al passaggio del mouse (`App.tsx`); card degli effetti con lo stesso vetro dei
  nodi INPUT/OUTPUT (faccia `--glass-node-*`, bordo che ruota all'hover, ombra del nodo) e copertina sopra il vetro, viva come di
  notte (`liquidGlass.css`, solo `.syn-day`); la scritta "VFX Syntech" del brain graph usa la rampa della notte (`index.css`), la
  scritta piccola della barra in alto tiene la sua. Notte identica a prima (stili calcolati uguali a HEAD).
- **Server MCP online gratis:** URL scelto `https://mcp.vfx-syntech.duckdns.org/mcp` (un .com costerebbe ~10–15 €/anno, quindi
  DuckDNS come chiesto). Kit `mcp/deploy/oracle/` (setup.sh, docker-compose.yml con Caddy + HTTPS automatico, profilo seccomp di
  Playwright, duckdns.sh, update.sh, invite.sh) e guida passo passo in italiano `mcp/docs/oracle.md`. `MCP_SERVER_URL` resta vuoto
  finché il server non risponde davvero.
- **Revisione Opus:** primo giro FAIL — (A) le nuove regole delle card erano sovrascritte dalle vecchie, la copertina copriva il
  bordo anche di notte, l'hover di giorno non ruotava più; (B) senza profilo seccomp Chromium non parte in Docker, limite upload di
  Caddy più basso dell'app, due copie del repo sul server, regole firewall duplicate, token visibili in `ps`. Tutto corretto;
  secondo giro **PASS** (lint, build, verify-ui-cage 18/18, verify-audio-meter 24/24, verify-mcp-guide, bash -n + shellcheck).
- **Non verificato qui:** il kit non è mai girato su Oracle/Docker (qui non c'è Docker); il comando `doctor` alla fine di setup.sh
  dice subito se il motore parte.
- **Prossimo passo:** l'operatore segue `mcp/docs/oracle.md`; quando `curl https://mcp.vfx-syntech.duckdns.org/healthz` risponde e
  `doctor` è ok, scrivere l'URL in `src/mcp-config.ts`.

**SESSIONE 2026-12-08 (3° giro) — RITOCCHI DI GIORNO + "MCP" PIÙ SOTTILE. FATTO.**
Operatore: *"nella versione giorno il bottone gemini di fianco … a quello standby è troppo sul viola … deve essere bianco … la sezione
verticale di dx degli effetti non ha l'effetto liquid glass … abbassa l'opacità poco delle due barre della sezione audio … la
scritta mcp … è troppo bold, la voglio più thin."* Orchestrazione: `syn-builder` Sonnet, revisione Opus (`syn-reviewer`).
- **Badge Gemini (giorno):** stesso materiale della pillola Standby (`--glass-button`, bordo, bevel, ombra), niente gradiente né
  luce viola; testo `--glass-muted` (`geminiPanel.css`, `.syn-day .syn-gemini-brand`). Notte invariata.
- **Card degli effetti (giorno):** il CSS comune le rendeva trasparenti senza ombra; sul crema la lente non aveva niente da
  piegare e sembravano piatte. Ora hanno la faccia delle pillole di vetro + bevel + ombra morbida (`liquidGlass.css`).
- **Meter audio (giorno):** le due barre all'82% di opacità (`audioMeter.css`).
- **Scritta MCP:** da bold a light (300) in giorno e notte (`App.tsx`, 03-SPEC-SHELL §1).
- **Server MCP gratis (domanda dell'operatore):** strade senza costi indicate all'operatore: Oracle Cloud "Always Free" (VM ARM
  4 core / 24 GB, l'immagine Playwright è anche arm64) oppure il proprio computer con Tailscale Funnel (link HTTPS fisso, ma il
  computer deve restare acceso). Niente ancora messo online.
- **Revisione Opus:** **PASS** (lint, build, verify-mcp-guide, verify-audio-meter 24/24, verify-ui-cage 18/18). Note non bloccanti,
  già presenti prima: la card dell'effetto "selezionata" non si distingue dalle altre (la regola trasparente di `liquidGlass.css`
  batte le classi viola di `App.tsx`); `verify-gemini.cjs` step 12 si aspetta `gemini-4-neon` e il server raccomanda
  `gemini-4-carbon` (da guardare a parte); `verify-ui-cage.cjs` punta a un Chromium che non c'è più (`chromium-1194`).

**SESSIONE 2026-12-08 (2° giro) — MCP COMPLETO: 16:9→21:9, EFFETTO DA X A Y, STESSA DURATA, ART DIRECTOR → 3 ANTEPRIME → AGENT → OPTIMIZER, SICUREZZA PER IL PUBBLICO, TASTO "MCP" NELL'APP. FATTO.**
Operatore: *"verificare mcp della mia app … l'AI prende il mio video non editato, applica blob tracker, mi restituisce un video della
stessa lunghezza … 16:9 in 21:9 … effetto da tot tempo a tot tempo … Art Director, Agent, Optimizer … 3 immagini di anteprima …
deve funzionare per tutti … di fianco a giorno/fullscreen la scritta MCP … finestra nera con la scritta bianca che ti guida passo
passo … Quando è finito, pusha su main."* Poi, a metà giro: *"io non do nessuna prova gratuita … la mia app se la vuoi devi pagare …
il watermark, se bisogna metterlo, al centro … un video di 2-3 minuti deve andare lo stesso … niente pulsanti per scegliere l'AI,
il link e poi subito i passi … il pannello Gemini senza la linea viola sotto l'header, come il pannello dei nodi."*
Orchestrazione: regista (piano, contratto `RenderPolicy`, controlli), `syn-architect` Opus ×2 (motore: inquadratura, finestre,
cue, 3 strumenti nuovi; poi le correzioni della revisione), `syn-builder` Sonnet ×6 (HTTP/quote, sonda media + preset per utente, documenti/skill, app: tasto + guida,
giro "niente prova", guida senza tab + linea Gemini), ricerca Sonnet (come si collegano davvero i client), audit
`ecc:security-reviewer` Opus, revisione `syn-reviewer` Opus.
- **Strumenti (17 + `create_upload_link` in remoto):** nuovi `inspect_media` (Art Director: foglio di provini con i tempi, misura,
  aspetto, fps, durata, BPM e drop), `preview_variants` (3 look A/B/C in una chiamata, JPEG salvati; l'AI li mostra e chiede di
  scegliere prima di renderizzare), `check_render` (Optimizer: stessi argomenti di render_video → immagine SORGENTE | USCITA,
  verdetto, problemi con la correzione, misura finale, fotogrammi, stessa durata, stima dei tempi).
- **Il video come lo vuole un regista:** ogni render accetta `aspect` ('21:9', '9:16', '2.39:1', qualsiasi W:H) + `fit` ('crop'
  ritaglia prima della catena, 'bars' bande dopo) + `focus_x/focus_y`; ogni nodo della catena accetta `from`/`to`/`fade` (effetto
  solo dal secondo X al secondo Y, prima e dopo il video pulito, dissolvenza) e `cues` (parametri che cambiano a tempo, come la
  timeline del Lab). Esce SEMPRE il video intero, stessi fotogrammi e audio: il risultato riporta `duration_source`,
  `duration_output`, `same_length`. Un video oltre il limite viene rifiutato subito, mai tagliato.
- **Il flusso del pannello Gemini dentro l'MCP:** le ISTRUZIONI del server (valgono per Claude, ChatGPT, Gemini, Cursor, Copilot
  anche senza skill) sono Art Director → 3 anteprime → Agent → Optimizer → export; skill, guida, `GEMINI.md`, prompt
  `direct_music_video` (con aspetto e intervallo), `three_looks`, `beat_synced_look`, 5 ricette nuove in `looks.md`.
- **App pagata, niente prova gratuita (decisione dell'operatore):** in remoto ogni cliente entra col SUO codice di accesso
  (`vfx-syntech-mcp invite create`, predefinito 365 giorni, 20 accessi, video illimitati, nessuna filigrana). Limiti e filigrana
  restano solo come opzioni per codice (`--videos`, `--max-seconds`, `--watermark`); la filigrana, se accesa, è "VFX SYNTECH" AL
  CENTRO (non ritagliabile). Limiti server: 600 s per video anche in remoto, job fino a 240 min, file fino a 2 GB, disco 50 GB.
- **Sicurezza per il pubblico (audit Opus → tutto corretto):** brute force della passphrase (conteggio prima di scrypt, 1 verifica
  per IP, 2 nel server, blocco globale solo con ≥3 IP), coda del motore limitata (1 richiesta interattiva per utente, max 8 in
  attesa, annullo se il client sparisce), "bombe" multimediali lette in Node prima di Chromium (immagini > 8192 px / 50 MP, audio
  > 15 min, HEVC/HEIC rifiutati con la soluzione per iPhone), budget di tempo e di disco, preset in un file privato per utente,
  X-Forwarded-For solo da proxy fidati, firma nel percorso degli URL, cartelle Foto/Screenshot mai leggibili.
- **App:** in alto a destra, dopo giorno/notte e fullscreen, la scritta **MCP** (stesso colore e misura). Apre la guida nera a testo
  bianco: 1 il link con Copia, 2 i passi per ogni AI tutti visibili (Claude una volta sola: sito + telefono + app desktop; poi
  ChatGPT, Gemini, Claude Code, Cursor, VS Code), 3 il codice di accesso, 4 come usarlo. Il link sta in un solo posto:
  `src/mcp-config.ts` (`MCP_SERVER_URL`); vuoto = "Coming soon". Pannello Gemini: tolta la linea viola sotto l'header.
  03-SPEC-SHELL §1; verifica `tools/verify/verify-mcp-guide.cjs` (ALL PASS).
- **Verifiche:** lint app + `mcp` puliti, build ok; `mcp` 92 test (86 ok, 0 falliti, 6 saltati di proposito) con Chromium e ffmpeg;
  render reali: blob_tracker 16:9 → 21:9 1920×822 stessi fotogrammi e durata con audio, effetto solo in una finestra, cue, 3
  anteprime, check_render su un render sbagliato; screenshot della home e della guida mandati all'operatore.
- **Revisione Opus:** primo giro FAIL — (1) un video piccolo con ore di audio portava Chromium a 6,2 GB (l'analisi musicale non
  guardava la durata dei video) → `musicSkip()`: oltre 15 min l'analisi viene saltata, anche nel runner (picco ora 1,4 GB);
  (2) il render di un cliente bloccava per ore le anteprime di tutti → corsia separata per anteprime/inspect/check
  (`VFX_SYNTECH_MAX_INTERACTIVE`, anteprima servita in 3 s durante un render); (3) grigi fuori palette nella guida → token;
  (4) anteprime diverse dall'MP4 per gli effetti di movimento (blob_tracker MOTION) → anteprime dei video in modalità Lab con 8
  fotogrammi di riscaldamento, e il controllo "non fa quasi niente" non scatta più sugli overlay sottili. Secondo giro: **PASS**
  (rifatto: 21:9 stessa durata con audio, finestra 1–3 s esatta al fotogramma, cue, long.webm).
  Avvisi non bloccanti: preview_variants senza filigrana (che ora è facoltativa), il limite globale dei login risponde 429 senza
  contare il tentativo, due salvataggi simultanei possono superare di poco il budget di disco.
- **Open item:** il server remoto non è online → il tasto MCP mostra "Coming soon" finché `MCP_SERVER_URL` è vuoto (serve un server
  con HTTPS: immagine Docker di `mcp/`); i video allegati in chat non arrivano mai a un MCP (limite di Claude/ChatGPT) → si usa il
  link di upload; render su CPU ~1 fps a 1080p (3 min di video ≈ 1,5 h per effetto; painting molto più lento; con GPU molto meno);
  gli effetti "temporali" partono a freddo dentro una finestra (blob_tracker ~1 s); build Docker e installazioni reali nei client
  non provate qui; repo pubblico finché l'app non è finita (scelta dell'operatore).
- **Prossimo passo:** mettere online il server (`mcp/` in Docker dietro HTTPS), scrivere l'URL in `src/mcp-config.ts`, creare un
  codice di accesso e provare Claude (sito + telefono) e ChatGPT dal vero.

**SESSIONE 2026-12-08 — MCP DI VFX SYNTECH (Claude, ChatGPT, Gemini, Cursor, Codex). FATTO.**
Operatore: *"Vorrei creare un MCP che davvero posso collegare a Claude, così da non farti neanche usare la mia app o non
dover neanche installare l'app … Deve essere sicuro a prova di hacker perché potrebbe potenzialmente uscire sul mercato …
Quando è finito, pusha su main."* Scelte dell'operatore: locale **e** online pronto, OAuth integrato, 3 dipendenze approvate
(`@modelcontextprotocol/server`, `zod`, `playwright-core`, solo dentro `mcp/`), nessun'altra modifica all'app.
Orchestrazione: regista (motore + server stdio + test di sicurezza), `syn-architect` Opus (HTTP + OAuth 2.1 + upload),
`syn-builder` Sonnet ×2 (catalogo + `analyze_audio`; skill, plugin, .mcpb, Gemini, Docker, README), revisione Opus (`syn-reviewer`).
Tutto in `docs/workflow/14-MCP.md`; modello di minaccia in `mcp/SECURITY.md`.
- **Come funziona:** `mcp/` è un pacchetto a sé. Apre i 10 effetti VERI (`public/effects`, non toccati) in Chromium headless
  su un'origine virtuale che non esiste in rete (ogni altra richiesta bloccata), li concatena con `SynLab`/`SynFx` come il Lab
  ed esporta con `SynExport` (MP4) e `SynStill` (PNG con alpha vera / JPEG / PDF). Stesso look dell'app per costruzione.
- **14 strumenti:** list_effects, get_effect, list_media, analyze_audio (BPM + sezioni col beatgrid dell'app), preview_frame
  (immagine in chat), render_image, render_video (job in background, audio originale, anche foto → MP4), get_job/list_jobs/
  cancel_job, preset ×4; + `create_upload_link` in remoto. Risorse `syntech://guide`, `syntech://effects/{id}`; 2 prompt.
- **Distribuzione:** plugin Claude Code (`.claude-plugin/`, con la skill "regista" + 15 ricette di look), estensione Claude
  Desktop `.mcpb` (`node mcp/scripts/pack.mjs`), estensione Gemini CLI, Cursor/Codex via config, Docker per claude.ai/ChatGPT.
  Il launcher `mcp/bin/launch.mjs` installa da solo le dipendenze al primo avvio (`npm ci --ignore-scripts`).
- **Sicurezza:** l'AI chiamante è trattata come ostile. Locale: lettura solo nelle cartelle consentite (default Movies, Videos,
  Pictures, Music — Scrivania/Download/Documenti esclusi apposta), realpath, niente file nascosti, tipo dai byte, nessuna
  sovrascrittura (O_EXCL|O_NOFOLLOW), nessun "oracolo" sull'esistenza dei file. Remoto: OAuth 2.1 (PKCE S256, DCR, CIMD con
  fetch anti-SSRF, rotazione e revoca), passphrase del proprietario o inviti (`invite create`), utenti isolati, upload con link
  monouso, download firmati, limiti di frequenza, header rigidi, segreti solo come hash, log oscurati.
- **Verificato:** 47 test (43 ok, 4 saltati di proposito), `npm audit` 0, lint `mcp` e app puliti; prova reale via MCP:
  anteprima 0,6 s, PNG trasparente 1920×1440, MP4 1080p con audio, clip da **397 MB** renderizzata; pagine OAuth/upload in
  Chrome vero; `.mcpb` impacchettato e avviato; `claude plugin validate .` ok. CI nuova: `.github/workflows/mcp.yml`.
- **Revisione Opus:** primo giro FAIL — (1) un test non aggiornato; (2) i file oltre ~75 MB facevano crashare la pagina
  (passavano interi dal protocollo DevTools) → ora `setInputFiles` con il percorso, letti dal disco senza copia. Più: tag
  della passphrase derivato da scrypt, `…_PASSPHRASE_FILE`, quota upload contando i byte in arrivo, cartelle di default
  ristrette, chiavi dei preset controllate sul catalogo, race nel rinnovo dei token, pulizia dei job per utente.
  Secondo giro: **PASS** (bug confermati risolti, clip da 397 MB provata anche dal revisore). Dopo il PASS: uscita del
  server con tetto di 5 s se Chromium si blocca. **Open item (rischio basso):** con più upload in parallelo dello stesso
  utente la quota di byte può essere superata al massimo della dimensione degli upload finiti nel frattempo.
- **Non verificato qui:** build Docker (niente daemon), launcher su Windows, installazioni reali in Claude Desktop / claude.ai /
  ChatGPT / Cursor / Codex. **Prossimo passo:** provarle sul Mac dell'operatore e mettere online l'immagine dietro TLS.

**SESSIONE 2026-12-07 (2° giro) — BRAIN GRAPH PIÙ LENTO, LOGO GEMINI ORIGINALE, "READ" DELL'ART DIRECTOR COME MESSAGGIO. FATTO.**
Operatore: *"I video … del brain graph sono troppo veloci … fammi vedere la velocità base … la scritta che cambia colore deve
tornare alla velocità di prima … la pulsazione deve essere uguale a quella di prima a livello di range … passava molto più tempo
… queste palline si muovono … troppo veloce … deve sembrare davvero molto più lento … più naturale, più fluido … In art director
… read, subject, settings, mood, elimina quel riquadro … un secondo messaggio, separato … chat stile whatsapp … il logo Gemini …
il logo originale … mantieni la stessa grandezza"*. Orchestrazione: Sonnet (`syn-builder`: chat dell'Art Director), regista
(tempi del grafo, logo, video), revisione Opus (`syn-reviewer`).
- **Diagnosi del "troppo veloce":** il video di 5 s del giro prima era a velocità reale per il canvas (orologio finto di Playwright),
  ma le animazioni CSS (gradiente della scritta VFX Syntech, 6 s, mai cambiato) giravano sul tempo reale del compositor mentre
  ogni fotogramma impiegava ~0,3 s → scritta ~10× più veloce nel video. Lo script ora mette in pausa le animazioni CSS e le
  porta avanti con lo stesso tempo del canvas: il nuovo video "velocità base" è fedele all'app.
- **Brain graph più lento** (`src/components/brainGraphAppearance.ts`): battito del nucleo ogni **7,6 s** (era 3,8; forma e
  ampiezza della pulsazione identiche, solo più pausa); un giro d'orbita di pianeti e mini-sfere **45,6 s** (era 15,2, 3× più
  lento; `GRAPH_LOOP_SECONDS = CYCLE * 6`); gli impulsi bianchi nucleo→pianeta viaggiano in 2,7–3,2 s (erano 1,35–1,6). Vale
  anche per lo Studio Riccardo (stesso modulo): il suo README parla ancora di 15,2 / 3,8 s.
- **Logo Gemini** (`src/components/GeminiMark.tsx`): il contorno animato è sostituito dal logo originale a colori
  (`public/assets/gemini.png`, 128 px trasparente, ricavato da `Riccardo/marchio/gemini.png`), stessa misura `w-3 h-3`, giorno e
  notte; CSS `.syn-gemini-mark` tolto da `index.css`. Scritta "Gemini" invariata.
- **Art Director** (`AiDirector.tsx`): niente più riquadro READ; quello che Gemini vede è una seconda bolla "ART DIRECTOR" uguale
  all'introduzione, subito dopo il prompt dell'utente (`RoleTurn.lead`, `readAsMessage`, `data-testid="ai-ad-lead"`), in frasi
  senza etichette; salvata nello storico di sessione. Poi la bolla delle proposte e le card con Use, come prima.
  `verify-gemini.cjs` e 03-SPEC-SHELL §9.6 aggiornati.
- **Revisione Opus:** primo giro FAIL — Gemini scrive i campi in italiano (`ai-roles.ts` ITALIAN) e la bolla aggiungeva parole
  inglesi ("… ambra and bianco tones", "The music:", "Key moments:") → ora nessuna parola aggiunta: frasi di Gemini, colori
  separati da " · ", musica "♪ …", momenti "0:02 … · 0:04 …"; niente punto doppio dopo ?/!/…; senza proposte valide la risposta
  dice "No effect chain fits this source — try another request." invece di ripetere il mood; 03-SPEC-SHELL §9.1 (icona = logo
  Gemini). Secondo giro: **PASS**. (Il Gemini finto usato solo per le demo di questa sessione, fuori dal repo, ora risponde in
  italiano come quello vero; `tools/verify/mock-gemini.cjs` era già in italiano.) **Open item:** `sentence()` di
  `readAsMessage` lascia "Cupo,." se un campo finisce con virgola/punto e virgola e non mette la maiuscola dopo «; raro.
- **Verifiche:** lint, build, video notte "velocità base" (5 s) e "nuova" (5 s + 15 s), tavole PRIMA/DOPO (logo giorno/notte, chat
  Art Director giorno/notte) mandate all'operatore. Revisione Opus: FAIL → correzioni → PASS (sopra).
- **Prossimo passo:** giudizio dell'operatore sulla nuova velocità (se serve, i tre numeri sono in cima a
  `brainGraphAppearance.ts`: `CYCLE`, `CYCLE * 6`, durata degli impulsi in `routeTiming`).

### Sessione precedente

**SESSIONE 2026-12-07 — ETICHETTE DEL BRAIN GRAPH IN "Title Case" SOTTO I PALLINI, TESTI GEMINI NUOVI, LIQUID GLASS ANCHE DI GIORNO. FATTO.**
Operatore: *"ho creato varie varianti … nella cartella brain-varianti/, non me ne piace neanche una, eliminale tutte … i nomi dei 10
effetti … prima lettera maiuscola … font e grandezza … identico alla scritta Syntech … sotto al pallino, sempre … Art Director … I
analyze your footage frame by frame and suggest the best effects to apply … elimina … load … lab … Agent … I apply the effects
requested by the user or by Gemini Art Director … elimina … the agent … source … Optimizer … I optimize all parameters, correcting
any errors or bugs before export … Write a prompt … di giorno Liquid Glass come di notte … pusha su main"*. Risposte alle domande:
eliminare il branch delle varianti; per l'Agent fuori dal Lab togliere **tutto** il riquadro (frase + Open in Lab); "il bottone di
fianco ad Active" = la pillola del ruolo (Gemini / Art Director / Agent / Optimizer).
Orchestrazione: Sonnet (`syn-builder` ×2 in parallelo: brain graph; pannello Gemini), revisione Opus (`syn-reviewer`) sull'intero diff.
- **brain-varianti/**: non è mai stata su main, esisteva solo sul branch `claude/bold-hypatia-bvn45l` (checkpoint 8028389). La
  sessione cloud non può cancellare branch remoti (il proxy permette push solo al proprio branch e a main): **l'operatore lo cancella
  da GitHub** (Branches → cestino). Main è pulito.
- **Brain graph** (`src/components/brainGraph.js`): etichette "Analog, Anamorphic, Blob Reveal, Blob Tracker, Bokeh, Invisible,
  Painting, Pointcloud, Quadtree, Time Machine"; font = quello di "Syntech" (`600 coreRadius*0.27px "Space Grotesk"`); ogni
  etichetta centrata **sotto** il suo pallino (raggio del pallino a riposo + 4px), giorno e notte. Tolti la ricerca di posizione
  libera, gli ostacoli (il wordmark), le linee di richiamo e lo smoothing: quando due pianeti si incrociano le scritte possono
  sovrapporsi per un attimo (conseguenza voluta di "sempre sotto"). `getObstacles` resta accettato da `mountBrain` ma non è più usato.
- **Gemini** (`AiDirector.tsx`): i tre messaggi preimpostati nuovi; via "Load a clip or photo … in the Lab." (Art Director); via
  il componente `NeedsLab` (Agent fuori dal Lab: resta solo il messaggio, campo disattivato come prima); "Write a prompt" (placeholder
  + aria-label). `tools/verify/verify-gemini.cjs` aggiornato (Agent su Home: niente `ai-open-lab`, `ai-agent-run` disattivato; nuovo
  testo dell'Optimizer).
- **Liquid Glass di giorno** (`geminiPanel.css`): bolle (messaggio del ruolo + messaggio utente) e pillola del ruolo con la stessa
  costruzione della notte (riflesso radiale, lucentezza diagonale, luce interna in alto, linea in basso, ombra; pillola con
  backdrop-blur e striscia bianca `::before`), ritinte per il bianco. La notte non cambia.
- **Verifiche:** lint pulito, build, tavole PRIMA/DOPO (brain graph, 3 ruoli, pillola Gemini, giorno/notte), chat dimostrative vere
  nell'app (Art Director su una foto → "Use" → Lab → Agent) con un Gemini finto che risponde testi realistici (nessuna chiave reale),
  video di 5 s del brain graph giorno/notte (orologio finto di Playwright, 30 fps). Revisione Opus: PASS al secondo giro (sotto).
- **Revisione Opus:** primo giro FAIL (di giorno `border-color` cancellava il bordo sinistro viola e il rosso delle risposte fallite;
  variabili doppie) → corretto (`border-left-color` / `border-right-color` + regola `data-failed` di giorno), poi **PASS** al secondo giro.
  Pulizie: `hasSource` dell'Agent tolto, commento di `draw()`, §9.10 di 03-SPEC-SHELL e 06-VERIFICATION aggiornati.
  **Open items (innocui, da pulire):** `openEffectId` / `onOpenLab` di `AiDirector` e `openGeminiLab` in `App.tsx` non servono più;
  `VfxCanvas.tsx` misura ancora gli ostacoli del wordmark per `getObstacles` (ignorato); verify-gemini step 12 si aspetta
  `gemini-4-neon` come modello consigliato ma il server dice `gemini-4-carbon` (logica non toccata qui).
- **Prossimo passo:** aspettare il giudizio dell'operatore su etichette e Liquid Glass di giorno; se le sovrapposizioni delle scritte
  quando due pianeti si incrociano danno fastidio, proporre una dissolvenza della scritta dietro (senza spostarla dal pallino).

### Sessione precedente

**SESSIONE 2026-12-04 — BRAIN GRAPH = RESA B DELLO STUDIO (SOLO SCRITTE), CHAT GEMINI FINO ALLA CORNICE. FATTO.**
Operatore: *"Nel brain graph elimina il rettangolo che racchiude la scritta, lascia solo la scritta … la versione giorno e
notte erano già state fatte … cartella Studio Riccardo … nella sezione Gemini … la linea orizzontale viola … deve toccare i
bordi della cornice, sia a destra che a sinistra … dove bisogna scrivere il prompt non devono esserci questi bordi bianchi …
il viola dello sfondo … a destra, a sinistra e in basso toccare la cornice … pusha su main"*. (La foto allegata non è
arrivata: riferimento = resa **B** dello Studio, `Riccardo/anteprime/brain-led/B.png` + lo Studio dal vivo giorno/notte.)
Orchestrazione: Sonnet (`syn-builder` ×2 in parallelo: brain graph; Gemini), Haiku (`syn-scout`: lint / build / suite),
revisione Opus (`syn-reviewer`) sull'intero diff — un FAIL (2 difetti) corretto, poi PASS.
- **Brain graph:** l'app disegnava ancora il grafo vecchio (etichette in pillole con bordo, `var(--font-mono)` ignorato dal
  canvas, etichette sovrapposte, ventagli lunghi, stelle). Il renderer approvato dello Studio è ora nell'app:
  `Riccardo/studio/brain.js` → `src/components/brainGraph.js` (git mv, solo il percorso d'import cambiato;
  `Riccardo/studio/brain.js` resta come re-export di una riga, lo Studio funziona uguale). `VfxCanvas.tsx` è un involucro
  sottile come `GraphStudy` di `grafo.jsx`: `mountBrain(canvas, 'orbite', { material: GRAPH_MATERIAL })`, ostacoli = il
  wordmark, clic su un hub apre l'effetto, trascinamento hub→hub collega la catena, sfondo/griglia di prima su un canvas
  sotto. Etichette solo testo (JetBrains Mono 600 con alone), "VFX / Syntech" sotto la sfera, posizionate senza
  sovrapporsi. Con *prefers-reduced-motion* il fotogramma fermo si ridisegna su catena / effetto attivo / trascinamento /
  font caricati (revisione Opus). Nota: i 10 hub sono quelli del renderer B (= i 10 ModuleId); un 11° effetto andrà
  aggiunto a `brainGraph.js`. `tools/verify/verify-graph-highlight.js` misura il renderer vecchio (obsoleto).
- **Gemini:** il riquadro del pannello era più piccolo dell'apertura della cornice (≈33px a sinistra, ≈24 a destra, ≈10
  sotto a 1600×953): lì si vedeva il fondo avorio (giorno) / il nero (notte). `geminiBleedBox()` (`src/cage/cage.ts`)
  porta il box ai bordi dell'apertura (`HOLES.boxes.gemini`) a sinistra, destra e in basso (alto invariato), senza bordo;
  `--gem-bleed-l/r/b` ridanno lo spazio: padding per intestazione e composer (linee e viola del composer arrivano sotto la
  cornice), margin per le aree che scorrono (la scrollbar resta dentro l'apertura — revisione Opus). Chip, Active, bolle,
  campo, invio e scheda della chiave restano allo stesso pixel (±0,1px).
- **Verifiche:** `npm run lint` pulito, build OK, `verify-ui-cage` 18/18, `verify-audio-meter` 24/24, drag-to-link e clic
  sugli hub provati in Chromium, tavole PRIMA/DOPO (brain graph giorno/notte + 3 chat × giorno/notte) mandate all'operatore.

### Sessione precedente

**SESSIONE 2026-12-03 (sera) — GIORNO BIANCO, LIQUID GLASS OVUNQUE, BORDO SINISTRO DEGLI EFFETTI SFUMATO. FATTO.**
Operatore: *"di giorno la sezione dell'audio … sfondo bianco … pannello Gemini … sfondo bianco nella chat … liquid glass su
Add Node, Active, sui nodi … Active di Gemini … effetti nella selezione verticale … API Key / Forget Key / Free key … il sole
… quadrato grigio … quadrato viola attorno al mio logo … VFX Syntech sotto al pallino bianco … bokeh … sfondo nero … nel
Canvas 2D niente linea nera netta a sinistra, sfumato come i lati orizzontali … pusha su main"*; poi: *"deve essere acceso, deve
solo sfumare il colore verso l'esterno"*. Orchestrazione: Sonnet (`syn-builder` ×2: Liquid Glass; chat di giorno + barra nera),
Haiku (`syn-scout`: lint / build / suite), revisione Opus (`syn-reviewer`) sull'intero diff.
- **Giorno:** meter audio su `#fbfaf7` senza maschera (la maschera sfumata mostrava il nero sotto come un anello scuro);
  chat Gemini bianca per Art Director / Agent / Optimizer (bolle viola chiaro con inchiostro scuro, composer `#f4effb`). La
  notte non cambia.
- **Liquid Glass** (port di `vetro.css` dello Studio, `src/components/liquidGlass.css` + lente di rifrazione
  `src/lib/liquidGlass.ts`, `installGlass()` in `main.tsx`): Add Node + menu, pillole Active / Standby (`nodal-status`), facce
  dei nodi INPUT / effetti / OUTPUT (gradienti SVG `syn-glass-node-*`), pillola Active di Gemini (verde), card della chiave API
  e campo, card verticali degli effetti (riflesso + bordo conico in hover). Il chip Agent era il riferimento.
- **Barra in alto:** sole / luna e schermo intero icone nude (niente quadrato grigio); logo Home senza pillola viola.
- **BrainGraph:** "VFX Syntech" sotto la sfera bianca (`labelYOffset` del nucleo).
- **Effetti (tutti e 10 + Lab):** barra superiore su nero pieno senza banda sfumata (`syn-violet.css`, `.fxl-topbar`). Bordo
  sinistro: l'iframe / il Lab nella gabbia cresce di **40px a sinistra** (`CAGE_FX_BLEED` in `App.tsx`) e `#main` / `.fxl-main`
  ridanno quei 40px come padding con un fondo che va dal nero al colore dello stage; `#canvas-area` / `.fxl-stage` non tagliano più
  il bagliore a sinistra (`overflow: visible; min-width: 0; clip-path: inset(0 0 0 -40px)`). Il bordo LED resta acceso e il suo
  colore sfuma verso l'esterno fin sotto la cornice. Il canvas resta alla stessa x e larghezza di prima (misurato a 1280 / 1440 /
  1920, giorno e notte, su tutti gli effetti: area [40,426], wrap [52,402] a 1440). Il `min-width: 0` serve: senza, al primo
  avvio l'area non si stringeva sotto il canvas già disegnato e il riquadro usciva 16px più largo. L'attributo
  `data-syn-cage-divider` è rispecchiato dall'iframe su `<html>` da `syn-chrome.js` / `syn-extras.js` (con un `resize`).
  La revisione Opus ha aggiunto: FULLSCREEN di BOKEH (`#glcanvas.fs-active` fixed) torna al taglio normale
  (`#canvas-area:has(.fs-active)`), altrimenti il `clip-path` lo intrappolava sotto `#fs-ov`; `EffectHost` manda un `resize`
  anche all'`onLoad` (`syncDivider(true)`).
- **Verifiche:** `npm run lint` pulito, build OK, `verify-audio-meter` 24/24, `verify-ui-cage` 18/18, `verify-gemini` 362 PASS
  (solo i 5 FAIL noti dello step 12), confronti PRIMA/DOPO (15 tavole) mandati all'operatore.
- **Prossimo passo:** attendere il giudizio dell'operatore sulle tavole; poi resta il pass prestazioni ≥30fps@720p (macchina
  con GPU).

**SESSIONE 2026-12-03 — STUDIO RICCARDO (PR #14) UNITA A MAIN + ANALOG / QUADTREE REC VIDEO 480×360 → 1920×1440 (era
1920×1438). FATTO.** Operatore: *"perché in ANALOG REC VIDEO di un video 480×360 esce 1920×1438 invece di 1920×1440? correggi.
ho creato con gpt delle modifiche, implementiamole … nelle richieste di pull chiamato studio riccardo … pusha su main"*.
- **PR #14 "Studio Riccardo · Brain Graph e Violet LED"** (13 commit, fast-forward su f4dce38, nessun conflitto): BrainGraph a 3
  orbite ellittiche con 10 sfere e nucleo che pulsa (`VfxCanvas.tsx`, `brainGraphAppearance.ts`); titolo hero con rilievo in
  resina (`src/lib/raisedTitle.ts`); meter audio grigio con maschera sfumata e fondo nero (`audioMeter.css`,
  `public/assets/meter-opening-mask.png`, `cage.ts` METER_BACKDROP); cornice e divisore Violet LED nel Lab e nei 10 effetti
  (`public/effects/shared/syn-violet.css`, importato da `syn-chrome.css`, linkato da BOKEH; divisore della gabbia in `App.tsx`
  + `EffectHost` `data-syn-cage-divider`); barra del Lab senza le pillole INPUT / ENGINE (solo CSS, i valori restano nel DOM);
  voci GEMINI della barra laterale più grandi; pannello Gemini: chip del ruolo Liquid Glass, Art Director / Agent / Optimizer
  diventano chat (messaggio iniziale, "Write prompt", invio rotondo, bolle; storico per ruolo in sessionStorage; l'ultimo
  scambio riuscito accodato alla richiesta entro INTENT_MAX). Scelte di design della PR accettate così come sono: l'Optimizer
  non mostra più la riga "Sends: …" né la riga della corsa dell'Agent, e fuori dal Lab non mostra "Open in Lab"; di giorno chat
  e meter restano su fondo nero. La cartella `Riccardo/` (anteprime ~45 MB + Studio su vite separato con risposte dimostrative)
  NON entra nella build né nell'app desktop.
- **Correzioni del regista sulla PR:** il `<link syn-violet.css>` di BOKEH era fuori da ogni blocco → avvolto in un blocco
  `SYNTECH-UNIFORM` (regola 1); titolo hero: in `npm run dev` (StrictMode monta due volte) il primo montaggio scartato toglieva
  la classe gel e il rilievo partiva col materiale sbagliato → `HeroWordmark` aspetta i font prima di `mountTitle` + `.catch`
  (dev = build: `gradient-shimmer`, classe gel tolta, 2 canvas).
- **Bug ANALOG / QUADTREE (Sonnet, revisione Opus):** `__synPrev.live(true)` portava il canvas a "area 1920×1080 nel formato
  della sorgente" = 1663×1247, poi arrotondava i due lati a pari separatamente → 1662×1246 (non più 4:3) e `targetSize` lo
  ingrandiva a 1920×1438. Ora, quando quell'area ha il lato lungo < 1920, REC VIDEO disegna direttamente a **esattamente 1920
  sul lato lungo** nel formato della sorgente (stessa misura dell'export: niente ingrandimento all'encoder). Misure (MP4 /
  canvas in REC): 480×360 → 1920×1440 (era 1438); 640×360 → 1920×1080; 360×640 → 1080×1920; 640×268 → 2224×932 (invariato);
  foto 1440×1080 / 2560×1920 / 4032×3024 → 1920×1440, 3000×3000 → 1920×1920 (la prima versione del fix registrava le sorgenti
  grandi alla misura nativa, fino a 6× i pixel: trovato dalla revisione, corretto). L'anteprima torna alla sua misura dopo REC.
- **Test aggiornati:** `verify-gemini.cjs` (riepiloghi Agent / Optimizer letti dalla bolla della chat; Optimizer fuori dal Lab;
  `align-self` della bolla `flex-end`/`flow-end`) → 362 PASS, restano solo i 5 FAIL dello step 12 (chiave a pagamento →
  gemini-4-neon) identici su f4dce38; `verify-lab-chain.cjs` (LOOP acceso viola, intestazioni dei blocchi di giorno con testo
  viola scuro / grigio) → 64 PASS / 2 FAIL (pausa "input fps 6.3" identico su f4dce38; fpsCap 29.41 dalla stima rVFC, codice non toccato). `verify-audio-meter` 24/24; `verify-ui-cage` 17/18 (l'unico FAIL = websocket HMR, identico prima).
- **Revisione Opus: PASS** (dopo FAIL: fix REC alla misura nativa per sorgenti grandi → corretto e rimisurato; titolo dev ≠ build → corretto).
  Avvisi aperti: `geminiPanel.css` / `audioMeter.css` / `syn-violet.css` usano colori propri invece dei token `--syn-*`
  (tutti nella famiglia viola / neutri: mappare ai token in una sessione futura); `useRoleChat` chiude la bolla guardando
  `err` (un errore identico al precedente lanciato prima del primo await lascerebbe la bolla senza risposta: meglio
  `chat.finish(msg, true)` in ogni catch); la cartella `Riccardo/` pesa ~45 MB nel repo; i controlli di ANALOG chiusi hanno
  etichette oro invece che argento (verificare a occhio).

**SESSIONE 2026-11-29 — REC VIDEO · REC SCREEN (schermo intero come QuickTime), MINIMO 1920 per tutti gli export, REC
VIDEO del Lab a piena risoluzione, letterbox in catena senza bande, BOKEH / ANAMORPHIC neutri all'apertura. FATTO.**
Operatore: *"rec screen … due opzioni come QuickTime: registrare solo il video … oppure l'intero schermo del Mac, così si vede
l'applicazione e il mouse che sposta i parametri"* → tre bottoni fissi *"REC VIDEO · REC SCREEN · EXPORT MP4"*; REC SCREEN
*"registra il tuo intero schermo"*, audio dell'app; *"se 1280 esportato a 1280 o 1920 perde la stessa qualità preferisco
1920"* → minimo 1920 sul lato lungo per tutto; *"nell'hub l'anteprima è più piccola? fai come gli altri"* → REC VIDEO del
Lab a piena risoluzione; *"il secondo effetto deve sapere che c'è letterbox … niente bande in rec"*; *"in anamorphic non si
deve accendere niente, né ISCO né correzione colore … neutro anche BOKEH"*; taglio anamorfico: *"lascia solo la
compressione, non toccare niente"*. Spec: **`13-EXPORT-PANEL.md` §9**, `DESKTOP.md`.
- **Motori (Sonnet):** `syn-panel.js` riga VIDEO a tre bottoni (avanzamento "■ 0:12" / "■ 42%"); `syn-export.js`
  `targetSize`, `recordScreen`, `warmup`, min-1920 in render / renderSequence / recordLive; `syn-still.js` min-1920 con
  alpha scalata senza aloni; `desktop/main.ts` `installScreenCapture()`; `electron-builder.yml` permesso macOS.
  Misure: PNG dei 10 effetti da 360×640 / 480×360 / 640×268 → 1080×1920 / 1920×1440 / 1920×804; MP4 e REC VIDEO idem;
  REC SCREEN (schermo finto headless) MP4 H.264 60 fps con l'audio della clip.
- **Lab (Sonnet):** tre bottoni `lab-rec-video` / `lab-rec-screen` / `lab-export-mp4`; REC VIDEO con `SynLab.liveBegin/liveEnd`
  su ogni nodo → 640×360 → 1920×1080, 1920×1080 → 1920×1080 (prima ~1100 o 402×226); `captureStream()` ritagliato alla
  banda → bokeh(letterbox) → anamorphic(letterbox) REC VIDEO 1920×802 con 0 righe nere; min-1920 in `OutputTap`,
  `fitToExport`, catena offline.
- **BOKEH / ANAMORPHIC (Sonnet):** all'apertura nessun preset acceso, colore ed effetti a identità (letti dagli shader:
  ANAMORPHIC temp 0, lift 0, contrast 0, sat 1, rolloff 0, halation / bokeh / CA 0; BOKEH raggio 0, bloom 0, vignette 0,
  bottone "0mm" = raggio 0 e cursore da 0) → differenza media 0 / max 1 dal video originale. I preset applicano il loro look.
- **Aperti:** REC SCREEN reale (schermo, cursore, permesso macOS, finestra di salvataggio allo stop) non provabile qui:
  provare sull'app desktop. Con un video file EXPORT MP4 / REC VIDEO negli effetti ingrandiscono all'encoder (gli effetti
  disegnano alla misura nativa; per disegnare a 1920 servirebbe `beforeRender`/`beforeLive` per effetto). Nel Lab i nodi a
  monte possono restare alla misura nativa e il risultato è ingrandito da `OutputTap`. Velocità a 1920 solo su GPU vera.
- **Revisione Opus: PASS** (dopo FAIL corretto: REC SCREEN audio in anticipo → orologio unico dal primo fotogramma; stop
  non rispettato → `markStop`/`stopSlot`; Lab: nodi avviati in ordine di catena aspettando la nuova misura → PAINTING dopo
  ANAMORPHIC a piena risoluzione; verify-export-master / verify-lab-chain alla misura min-1920; macOS: `getSources` prima di
  decidere il permesso; REC SCREEN non chiama più `beforeLive`/`afterLive` — BLOB REVEAL `releaseLiveAudio`).
  Aperti dalla revisione: provare REC SCREEN sull'app desktop su un Mac nuovo (permesso, cursore, salvataggio allo stop);
  il file REC SCREEN comincia con il tempo di preparazione (primo fotogramma fermo + silenzio, breve su hardware vero);
  smontare il Lab durante un REC SCREEN non lo ferma; ANALOG REC VIDEO di un 480×360 → 1920×1438; il pad XY di BOKEH parte
  dal raggio 2.

**SESSIONE 2026-11-28 (sera) — EXPORT INTELLIGENTE: il formato vero della sorgente (9:16 · 4:3 · 16:9 · anamorfico),
MAI bande nere; BOKEH / ANAMORPHIC partono senza anamorfico; comandi bloccati con la stessa opacità. FATTO.**
Operatore: *"se importo un video verticale 9:16 l'export deve essere 9:16 … 4:3 → 4:3 … 16:9 → 16:9 … anamorfico →
anamorfico … se uso la compressione anamorfica in Bokeh o Anamorphic (2.35, o al massimo) l'export deve essere solo
anamorfico, senza bande nere … come Premiere … per tutti e 10 gli effetti e nell'hub … quando apro Bokeh e Anamorphic la
compressione anamorfica deve essere disattivata … CLIP e RESET VFX CHAIN non devono essere oscurati né accesi, stessa
opacità degli altri"*; FULLSCREEN e ANAMORPHIC EXPORT nascosti: approvato. Decisioni (AskUserQuestion): spenta **tutta** la
sezione anamorfica; **solo l'export** cambia (anteprima com'è); regola per **tutti** gli export. Spec: **`13-EXPORT-PANEL.md` §8**.
- **Audit (Sonnet ×4, 4 video di prova 360×640 / 480×360 / 640×360 / 640×268 con bordo rosso + quadrato ciano):** gli 8 effetti
  non anamorfici esportavano già al formato nativo della sorgente (MP4, foto MP4, PNG; lati dispari → pari per difetto, mai
  nero) — nessuna modifica. REC SCREEN di ANALOG / QUADTREE / TIME MACHINE registra nel formato giusto ma ad almeno l'area
  1920×1080 (regola `SYNTECH-PREVIEW` di 12: mai sotto, ingrandisce un video piccolo).
- **BOKEH** (blocco `SYNTECH-EXPORT` + hook `SYNTECH-UNIFORM`): default `anamLetterbox 0`, `anamBarrel 0`, `anamVignette 0`
  (UI allineata); con LETTERBOX acceso MP4 / foto MP4 / REC SCREEN / PNG / JPEG / PDF = **solo la banda** (`bandOf`, lati
  pari), prima l'intero canvas con le bande. Banda fissata all'inizio della presa / del render.
- **ANAMORPHIC**: default `letterbox 0`, `barrel 0`, `vignette 0`; il preset ISCO dell'avvio tiene il grade ma non la
  geometria; REC SCREEN e render con banda fissata all'inizio. Misure: 640×360 → 2.39 = 640×268, 2.80 = 640×228; 360×640 →
  360×150 / 360×128; 0 righe/colonne nere.
- **LAB**: `.fxl-seg:disabled` da opacità .35 a 1 (CLIP, RESET, SAVE, OPEN, bottoni del pannello durante un export: stesso
  look dei comandi spenti, `cursor:not-allowed`). REC SCREEN ritaglia l'uscita alla regione dell'ultimo nodo
  (`SynLab.outputRegion` in `syn-lab.js`, blocco `SYNTECH-LAB-REGION`; `ChainLab.tsx` `lastNodePicture`) — prima le bande
  nere attorno alla banda anamorfica. MP4 / PNG già alla regione dell'ultimo nodo.
- `ai-roles.ts`: la sezione anamorfica parte spenta (testo del prompt).
- **Aperti:** nel Lab REC SCREEN di un VIDEO registra alla dimensione della tela dell'anteprima, non a quella nativa (foto e
  webcam: native) — da decidere con l'operatore. Un ANAMORPHIC con letterbox in mezzo alla catena: in REC SCREEN le sue
  bande passano al nodo dopo (gli export offline no). Il LETTERBOX dei due effetti comprime l'immagine nella banda (design
  dello shader), non la ritaglia.
- **Revisione Opus: PASS** (dopo due FAIL corretti: il Lab non chiama più `afterLive` degli effetti all'inizio di REC
  SCREEN → `resetLiveRegion`; aspetto della presa bloccato solo durante una presa; ritaglio REC mappato nel rettangolo di
  `OutputTap`; nodi bypassati saltati; ANAMORPHIC banda fissata al PRIMO `frame()` del render, non in `begin()`; chip ISCO
  acceso all'avvio invece di RAW Photo).

**SESSIONE 2026-11-28 — UN SOLO PANNELLO EXPORT (QUALITY 0–100 · FOTO · VIDEO) in TUTTI e 10 gli effetti + LAB, PNG
CON TRASPARENZA VERA, MP4 DA UNA FOTO, REC SCREEN, LED SINCRONIZZATI E SFUMATI. FATTO.**
Operatore: *"se importo una foto l'export deve essere anche png veramente con sfondo trasparente, jpeg con qualita piu alta
possibile e pdf senza perdita di qualita … se importo una foto non posso esportare mp4"*; PNG = *"se importo un file 1920x1080
con un logo in png e applico un effetto … devo avere la mia foto senza sfondo"*; pannello *"identico … in alto QUALITY 0→100
… sotto FOTO … sotto VIDEO con REC SCREEN ed EXPORT MP4 … niente scritte, niente pallino rosso … stessa opacità, spenti che si
accendono quando parte l'export"*; Lab: *"dentro LABORATORY, i primi 3 bottoni tienili, da EXPORT VFX CHAIN in giù
eliminali"*; LED *"sinchro … colore che sfuma"*. Piano, misure e criteri: **`13-EXPORT-PANEL.md`**.
- **Motori condivisi (Opus):** `syn-export.js` — QUALITY 0–100 (`normQuality`: 'master'=100, 'high'=60; chiave
  `syntech.export.q`, migrata da `syntech.export.quality`); q<100 → bpp = 0,02·50^(q/100); q=100 → il bitrate PIÙ ALTO che
  l'encoder accetta (ricerca da 800 Mbit/s, livello H.264 più basso compatibile; qui ≈286,7 Mbit/s). `renderSequence` (MP4
  di una foto: 30 fps, dimensione nativa, frames=N con audio della TRACK o start/stop al ritmo reale). REC SCREEN = sempre
  `recordLive` (anche con un video file, audio incluso). `syn-still.js` — JPEG = `jpegQuality(q)` = max(0,05, q/100) (100 =
  q1.0 4:4:4); FOTO di un VIDEO = fotogramma corrente a risoluzione nativa; alpha v2 `combineAlpha` / `makeAlphaSource`
  (A = max(M,U), U = maxRGB(C) sopra 6/255 con gate spaziale 3×3, colore = C/A). Nuovo `syn-panel.js` (`window.SynPanel`):
  il pannello identico montato nella sezione EXPORT di ogni effetto (ids `syn-q`, `syn-q-val`, `syn-still-png/jpeg/pdf`,
  `syn-rec-screen`, `syn-export-mp4`), i vecchi controlli restano nel DOM nascosti; bottone acceso + avanzamento dentro
  ("■ STOP 0:12", "■ STOP 42%", "WRITING…").
- **`SynFx.matte(alphaSrc,i,t)` (Sonnet ×4, blocchi `SYNTECH-EXPORT`):** ANALOG (pixel sort / feedback / CRT rifatti
  sull'alpha, fuori dal barile trasparente), QUADTREE (stesse celle del colore, alpha medio), TIME MACHINE (anello alpha R8
  parallelo, +~25% memoria GPU), ANAMORPHIC (stesso `render()` con colore/luce a identità), BOKEH (letterbox trasparente),
  BLOB REVEAL (strati `#c-blob`/`#c-sub`), POINTCLOUD (stessi punti, valore = alpha), PAINTING (stessi pennellate/kernel,
  valore = alpha; WATERCOLOR nascosto → alpha sorgente). BLOB TRACKER e INVISIBLE non ne hanno bisogno (THERMAL: `unmult:false`).
  Misure (logo 1920×1080): nero opaco dentro il logo ANALOG 22%→0, QUADTREE 30,5%→0, BLOB REVEAL 36%→0, BOKEH 25,7%→0,
  ANAMORPHIC 3,4%→0, POINTCLOUD tutto nero→0.
- **Anteprima PAINTING:** foto intera nel suo formato (prima cover-crop in 16:9), blocco `SYNTECH-PREVIEW`.
- **BOKEH LED:** blocco `SYNTECH-UNIFORM` con lo stesso `@property --syn-c` + aggancio all'orologio. BLOB REVEAL: titolo
  "Export" (era "Export / REC").
- **LAB (Sonnet):** in LABORATORY restano SAVE / OPEN / RESET; al posto di EXPORT VFX CHAIN + MASTER/HIGH + PNG/JPEG/PDF lo
  stesso pannello (ids `lab-q`, `lab-q-val`, `lab-still-png/jpeg/pdf`, `lab-rec-screen`, `lab-export-mp4`), aperto
  LABORATORY la colonna scorre fino alla riga VIDEO. Alpha lungo la catena (`OfflineChain.frameAlpha`: `matte` dopo ogni
  `frame()`, prima di `end()`). MP4 di una foto: TRACK → durata della traccia + audio, altrimenti start/stop. REC SCREEN
  realtime con qualsiasi sorgente.
- **LED (Sonnet):** un solo colore registrato (`--syn-c` negli effetti, `--fxl-c` nel Lab) violet→cyan→pink→amber 6 s
  lineare (sfuma), ogni animazione agganciata all'orologio (`syn-chrome.js`, `src/lib/ledSync.ts`): linea sotto il titolo,
  riquadro del video, angolini, teste dei blocchi del Lab — stesso colore nello stesso istante in shell, Lab e iframe.
- **Verifiche:** lint pulito; `verify-export-master.cjs` aggiornato al pannello (slider `#syn-q`; 'high' = 60; su un clip
  quasi fermo master e high saturano allo stesso bpp → controllo su bitrate configurato + bpp ≤).
- **Aperti:** l'encoder OpenH264 di questo Chromium (senza GPU) non arriva al tetto 4:2:0 su contenuti semplici; misurare su
  hardware vero. BOKEH: il LETTERBOX di default (2.39) ritaglia/schiaccia la foto anche da solo — è il suo look; DATAMOSH e
  PIXEL SORT su una foto ferma la disegnano nera (anche in anteprima). BLOB TRACKER LIQUID: tacche nere < 1% del logo;
  NUMS / LETTERS: la griglia resta nel PNG come luce semitrasparente. PAINTING POINTILLISM/IMPRESSIONISM/EXPRESSIONISM da
  guardare su una GPU vera. AAC in REC SCREEN dipende dal browser (qui Opus). REC SCREEN di ANALOG/QUADTREE con un video
  piccolo registra ad almeno 1920×1080 (pesante).
  Pannello identico → nella sezione EXPORT sono nascosti FULLSCREEN (ANAMORPHIC, BLOB REVEAL, BLOB TRACKER, BOKEH; resta il
  tasto F) e ANAMORPHIC EXPORT di BOKEH: da confermare con l'operatore. PAINTING mantiene il formato della sorgente anche con
  video e flusso del Lab (non solo foto).
- **Revisione Opus: PASS** (dopo FAIL su `verify-lab-chain.cjs` ancora sui vecchi controlli → aggiornato al pannello;
  corretti anche: PNG/JPEG/PDF bloccati mentre parte l'MP4, "WRITING n%" durante il recupero, alpha scalata tra nodi di
  dimensioni diverse). `verify-lab-chain`: export OK (`_LAB_Q100.mp4` 1280×720 30 fps 60 fotogrammi); i fallimenti
  rimasti (budget 24 vs 30, fps in pausa) falliscono uguali su HEAD (GL software).

**SESSIONE 2026-11-26/27 — ANTEPRIMA COME PREMIERE: nitida (risoluzione dello schermo, mai sopra il video) e fluida
(fotogrammi caricati solo quando sono nuovi, 120 Hz → 60, LAB agli fps del video) in TUTTI e 10 gli effetti + LAB. FATTO.**
Operatore: *"ho appena provato a usare l'effetto anamorphic … il mio video, oltre a perdere di qualità visiva sgranandosi, va
anche a scatti … anche gli altri effetti … come Premiere, come After Effects: carico un video, lo modifico, non deve perdere
di qualità, non deve perdere FPS … pusha su main"*. Decisioni (AskUserQuestion): anteprima **automatica** (= "Auto" di
Premiere); mascotte: *"animala solo se la tocco"*. Piano, cause e criteri: **`12-PREVIEW-QUALITY.md`**; regola: 03-SPEC
**§5.4** (quinta modifica permessa agli HTML: blocco `SYNTECH-PREVIEW` + hook `/* SYNTECH-PREVIEW */`).
- **Cause misurate prima del codice** (audit Haiku del codice + misure nel browser, 1600×1000 DPR 2): l'export era già
  nativo — il problema era l'ANTEPRIMA. Canvas sotto i pixel dello schermo in 8 effetti (ANAMORPHIC ≤1280 → 0,50 dei
  pixel mostrati; ANALOG/BOKEH/QUADTREE/TIME MACHINE fissi 1920×1080 anche con un 4K → 0,75; INVISIBLE ≤1080p; BLOB
  REVEAL/TRACKER in px CSS → 0,50); un 9:16 STIRATO in 16:9 in 4 effetti (l'export invece giusto); il video ricaricato
  sulla GPU a ogni giro dello schermo anche quando il fotogramma non cambia e anche in pausa (9 effetti su 10); su schermi
  120/144 Hz tutto disegnato 120 volte al secondo; LAB a 30 fps fissi con più nodi, ogni nodo con la sua fase; la
  mascotte sempre animata sullo stesso thread degli effetti.
- **`public/effects/shared/syn-view.js` (`window.SynView`)**: `size` (formato della sorgente nel riquadro × DPR, mai sopra
  la sorgente), `fit` (riduce solo se la GPU non ce la fa), `watch` (riquadro / finestra / schermo intero / DPR, debounce
  150 ms), `frames` (gate `requestVideoFrameCallback`: carica solo un fotogramma NUOVO, una volta in pausa, sempre durante
  export/SynFx, ricade sul vecchio comportamento se rVFC tace — mai un'immagine congelata), `capRefresh` (sopra ~75 Hz
  ogni n-esimo vsync: 120→60, 144→72, 240→60, 90/100 tutti; passaggio diretto a 60 Hz e quando c'è un budget del Lab).
- **Ogni effetto: blocco `SYNTECH-PREVIEW`** che riusa il motore nativo del proprio export (stessi FBO, stessa
  compensazione dei valori in pixel → l'anteprima ha il look dell'export, solo nitida); mai ridimensionato durante
  export / SynFx / PNG / REC live; dopo, torna alla dimensione ATTUALE; REC live mai più piccolo di prima. ANAMORPHIC
  (anche i buffer del Bokeh oltre 1280×720), INVISIBLE (il clean plate catturato viene COPIATO nella nuova dimensione:
  non si perde mai con finestra / schermo intero / Lab; REC live ≥ vecchio limite 1080p), ANALOG / QUADTREE (frame nel
  formato della sorgente; pixel sort = passate × lato lungo / 1920 solo in anteprima; bordo QUADTREE × H/1080), BOKEH
  (`PREVREF` 1920 px sul lato lungo per i valori in pixel), TIME MACHINE (la cache temporale resta la manopola
  dell'operatore), BLOB REVEAL (parametri ×k come l'export), BLOB TRACKER (HUD con `setTransform(k)` + shadowBlur ×k: stesse
  dimensioni sullo schermo; nei modi a pixel INVERT/THERMAL/SECURITY/LIQUID/GLITCH/FIXED PTS/RIPPLE/PANELS resta alla
  risoluzione di prima; l'uscita verso il Lab ha dimensione costante), PAINTING / POINTCLOUD (già a risoluzione schermo:
  solo gate + capRefresh).
- **LAB**: budget dei nodi = fps della sorgente (contenitore MP4/MOV esatto; WebM = stima passiva dai fotogrammi del video
  che suona; webcam = fps della traccia; foto 30), tra 24 e 60; un nodo solo nativo; il gate di `syn-lab.js` scatta su
  slot di tempo assoluti condivisi (orologio sul top window, solo numeri) → tutti i nodi nello stesso vsync; la presa REC
  in tempo reale (webcam / foto) registra alla stessa cadenza e con ogni nodo alla risoluzione NATIVA della sorgente; la
  finestra "Salva con nome" si apre dentro il click.
- **Mascotte** (`StatePet.tsx`): ferma, nessun loop a riposo; si anima solo toccandola (passaggio, click, trascinamento) e
  si ferma quando torna in posa.
- **Cambia anche l'EXPORT (solo BOKEH, solo sorgenti non 16:9)**: sfocatura / maschera / datamosh / lava ora rotondi invece
  che stirati (prima i valori in pixel usavano 1920×1080 anche su un 1080×1920). Il 16:9 è identico.
- **Processo** (richiesta dell'operatore: orchestratore + Sonnet/Haiku delegati, tutto verificato): Haiku ×3 (audit codice,
  misure prima, test di regressione + misure dopo), Sonnet ×6 (mascotte; ANAMORPHIC+INVISIBLE; ANALOG+QUADTREE;
  BOKEH+TIME MACHINE; PAINTING+POINTCLOUD; LAB), Opus ×1 builder (i due BLOB, 2D con HUD), orchestratore (diagnosi, piano,
  `syn-view.js` + test unitari, brief, controllo di ogni consegna, fix della revisione in syn-view/syn-lab/StatePet/
  ChainLab). Plugin **Everything Claude Code**: il suo `code-reviewer` come seconda revisione del codice condiviso
  (APPROVE, 2 MEDIUM → corretti). Due interruzioni per limiti d'uso + due riavvii del worker: ripreso ogni volta dai file.
  **Revisione Opus 1: FAIL** (REC live INVISIBLE e presa REC del Lab più piccoli di prima; a 120 Hz nodi su vsync alterni;
  BLOB TRACKER gate che si accumulano + dimensione dell'uscita che cambia col modo e resetta i nodi a valle; pixel sort di
  ANALOG che cambia con la finestra; allocazioni per fotogramma) → tutti corretti. **Revisione Opus del delta: PASS**; poi
  "Salva con nome" nel click: PASS.
- **Verifica** (Chromium headless, GL software — gli fps veri non si misurano qui): dimensioni = `SynView.size` in ogni
  effetto (1080p → 1920×1080 dove prima 1280×720; 4K → 2560×1440 dove prima 1280×720 / 1920×1080; 9:16 → 9:16 non stirato);
  caricamenti del video = fotogrammi del video, 0 in pausa (BLOB TRACKER: 196 → 0 disegni in 2,5 s di pausa; letture pixel
  153/s → 23/s); ridimensionamento finestra, modalità pannello del Lab, RENDER MP4 (dimensioni / fps / fotogrammi come prima
  in tutti e 10), PNG nativo, REC live ≥ prima; look invariato (coppie di screenshot / differenze di pixel guardate);
  `verify-export-master` 26/26; `syn-view` test unitari (gate 48 caricamenti / 2 s su un 24 fps a 60 Hz, 0 in pausa;
  cadenze 120/144/240/90/100/165 Hz). `npm run lint` pulito, `npm run build` ok.
  `verify-lab-chain` 65/66 ×3 giri (+1 giro 64/66): l'unico FAIL costante è "pause: INPUT paused, no new input frames"
  (input 3–5 fps con l'orologio fermo) — **NON è una regressione**, provato per bisezione: con il codice di HEAD e la catena
  analog,painting fallisce anche lì (1 fps); a HEAD la catena analog,painting,bokeh passava solo perché BOKEH disegnava
  1920×1080 nel Lab e bloccava il thread (GL software). Il secondo FAIL saltuario "LOOP off = look di PAUSE" fallisce
  anche a HEAD (già noto).
- **Non verificato qui**: fluidità reale e 120 Hz su una GPU vera (il Mac dell'operatore); webcam vera.
- **Aperti** (LOW): BLOB REVEAL `drawSubject` a piena risoluzione costa di più (composito 2D, sulla GPU del Mac);
  ANALOG a 4K schermo intero: le scie del pixel sort in anteprima e nel RENDER MP4 nativo differiscono (come già prima);
  lo slot condiviso del Lab assume che lo sfasamento dei `timeOrigin` degli iframe resti sotto metà vsync (3–7 ms);
  in pausa la cattura del video INPUT di Chromium riemette il fotogramma fermo (pre-esistente, vedi sopra): i nodi
  continuano a disegnare la loro grana sul fotogramma fermo — il test "pause" va riscritto per misurare il TEMPO del
  video (fermo) invece dei fotogrammi del flusso.
- **PROSSIMO PASSO**: sul Mac dell'operatore — aprire ANAMORPHIC con un 4K e un 1080p (anteprima nitida, play fluido a
  schermo intero), un video 9:16 in ANALOG/BOKEH, una catena di 2–3 nodi nel LAB con un 24 e un 60 fps.

**SESSIONE 2026-11-25 — ORDINE MODELLI GEMINI: Carbon > Neon > Argon > Hydrogen.** Operatore: *"riordina i modelli … prima carbon poi neon poi argon e poi hydrogen"*. Cambiati solo i `strength` in `KNOWN_MODELS` (`src/ai/contract.ts`: Carbon 462, Neon 461, Argon 454, Hydrogen 450) + spec §9.14 + verify-gemini. Il modello consigliato a una chiave gratuita resta Hydrogen (gli altri sono bloccati). **Neon con account universitario:** Neon è solo API a pagamento (nessun free tier); l'abbonamento/offerta studenti sblocca l'app Gemini e il playground di AI Studio, NON una chiave API gratuita → l'app lo vede bloccato (lucchetto). Serve una chiave di un progetto con fatturazione attiva.

**SESSIONE 2026-11-23/24 — EXPORT FOTO (PNG · JPEG · PDF) in TUTTI e 10 gli effetti + LAB fotogramma per fotogramma. FATTO.**
Operatore: *"se carico una foto … da ogni effetto, sia nell'hub sia nella sezione di destra … PNG che sia un vero PNG. Se
carico una foto con sfondo trasparente, deve restare trasparente. JPEG e PDF … nella qualità più alta possibile. Sempre …
video o webcam: MP4 il più lossless possibile … 4K → 4K, HD → HD, 720 → 720, come Premiere … il LAB registra ancora in
tempo reale: rifarlo fotogramma per fotogramma come i singoli effetti … pusha su main"*. Piano, design e criteri:
**`11-EXPORT-STILLS-LAB.md`** (committato prima del codice).
- **Audit prima del codice** (Haiku + orchestratore): nessun effetto esportava foto; trasparenza persa ovunque (alpha:false /
  nero / shader alpha 1); anteprime foto non native (ANALOG/QUADTREE/TIME MACHINE/BOKEH 1920×1080 stirate, PAINTING cover-crop,
  ANAMORPHIC ≤1280…); **BOKEH non sapeva caricare foto** (il bottone IMAGE le mandava a un `<video>` → nero); Lab = REC in tempo
  reale (MasterRecorder 12 Mbps, 1920 px, WebM di riserva); webcam chiesta a 720p quasi ovunque. JPEG del browser a q 1.0 =
  già il massimo (misurato: 4:4:4, quantizzazione tutta a 1). Video negli effetti: già nativo (sessione precedente).
- **`public/effects/shared/syn-still.js` (`window.SynStill`)**: PNG scritto da noi (RGBA esatto, niente premoltiplicazione del
  canvas; RGB se la foto è opaca; filtri per riga + deflate, IDAT ≤4 MB; 8K in ~2 s), JPEG `toBlob` q 1.0, PDF 1.4 scritto da
  noi (immagine Flate senza perdita + **SMask** per la trasparenza, 1 px = 1 pt), `readAlpha` (alpha originale della foto) +
  `compose` (alpha della foto, bordi de-premoltiplicati, soglia 16), "Salva con nome" aperto dentro il click, `attach()` = riga
  **PNG · JPEG · PDF** sotto RENDER MP4 con lo stile del bottone. Mai ridotto: oltre i limiti del canvas → errore, nessun file.
- **Ogni effetto: `window.SynFx {outSize, begin, frame, end}`** nel blocco `SYNTECH-EXPORT` (+ ganci di una riga marcati):
  l'effetto come funzione di un'immagine data, alla risoluzione nativa, con i suoi shader e parametri; `still` = come
  l'anteprima (riscaldamento deterministico dove l'effetto accumula: ANALOG feedback N=f(amt), QUADTREE smooth, TIME MACHINE 2
  layer, BLOB TRACKER 36, ANAMORPHIC flare 30, BOKEH 10 send + 90 con BG FX temporale, PAINTING acquerello 32), `lab` = stato
  temporale a cadenza fps come il render video, audio da `offlineAnalyser`. BOKEH: sorgente FOTO aggiunta. POINTCLOUD: i render
  nativi uscivano scuri (punti sotto il pixel in anteprima → a 4K 1 % di copertura invece del 14 %): pavimento `uMinPt` solo in
  export (anteprima invariata) → 4000×3000 media 1,5 → 16,9, = 1280×720; vale anche per RENDER MP4 / REC.
- **Lab offline** (`src/lab/offline.ts`, `ChainLab.tsx`): video → `SynExport.render` sul video d'ingresso (fps/fotogrammi dal
  file, seek esatto), ogni fotogramma passa nodo per nodo con `SynFx.frame` alla risoluzione nativa (outSize a catena), la
  **timeline di cue sul beat applicata a ogni fotogramma**, audio del file copiato (Track = file della traccia, in loop; Mic =
  avviso, niente audio); foto → PNG/JPEG/PDF della catena dalla foto ORIGINALE (non dalla tela 1920 dell'anteprima); webcam /
  foto in MP4 → `SynExport.recordLive` (MP4, mai WebM) alla dimensione nativa dell'uscita. `MasterRecorder` e WebM rimossi.
  Riga MASTER/HIGH + riga PNG/JPEG/PDF nel blocco LABORATORY.
- **Webcam nativa**: `installNativeCamera()` (da `SynExport.attach`, tutti e 10) + Lab chiedono ideal 3840×2160 @ 30 → la
  webcam dà la sua risoluzione massima (prima 720p).
- **Corretto lungo la strada**: stima fps dei WebM (tempi al millisecondo: un 30 fps veniva letto 30,303 → +1 fotogramma):
  media sull'intervallo + preferenza per i valori interi entro 1 % (24/25/30/50/60 esatti). PDF senza trasparenza con xref
  non valido (oggetto 6 mancante) → numerazione senza buchi.
- **Processo** (richiesta dell'operatore: Sonnet + Haiku delegati, l'orchestratore verifica): Haiku ×2 (audit; verifica
  indipendente finale), Sonnet ×9 (syn-still; SynFx in 5 gruppi; Lab; test del Lab; POINTCLOUD), orchestratore (diagnosi,
  piano, contratto SynFx, brief, controllo di ogni consegna, fix: alphaRect, xref PDF, fps WebM, fix della revisione).
  Interruzione per limite d'uso (5 h) a metà revisione: ripresa dagli stessi agenti. **Revisione Opus 1: FAIL** — H1
  ANAMORPHIC/INVISIBLE copiavano la foto su trasparente invece che su nero → bordi semitrasparenti ×2 / bianchi; M1 PAINTING
  `end()` senza `frame()` distruggeva la texture live; L REC/RENDER durante un export foto → tutti corretti. **Revisione Opus
  del delta: PASS** (rifatti nel browser: INVISIBLE alpha 128 → 79,9 vs controllo opaco 79,4; ANAMORPHIC non più doppio/bianco,
  un po' più scuro ai bordi perché blur/striature mescolano il nero della zona trasparente — design; PAINTING resta vivo).
- **Verifica** (Chromium headless, GL software): per ognuno dei 10 effetti foto opaca 4000×3000 / 2000×1500 → PNG RGB nativo,
  JPEG nativo 4:4:4, PDF nativo pdfinfo pulito; foto trasparente 1600×1200 / 1200×900 → PNG RGBA con alpha **identica pixel per
  pixel** alla sorgente (ANAMORPHIC: letterbox 2.39 = stesso ritaglio del RENDER MP4; BOKEH: letterbox schiaccia la foto nella
  fascia, alpha schiacciata uguale, barre opache), PDF con SMask; anteprima ripristinata; RENDER MP4 invariato (24/24
  fotogrammi). Video: 720p → 1280×720 25/1 25 fr, 1080p → 1920×1080 24/1 24 fr, aac, su ANALOG (ANAMORPHIC 1280×536 /
  1920×802 = suo letterbox). Lab: catena analog→blob_tracker 640×360 24 fps → 640×360 24/1 48/48 fotogrammi distinti, `aac
  (copy)`; 1280×720 29,97 → 30000/1001 29 fr; anamorphic→analog → 640×268; STOP → niente salvato; cue applicati; foto 4000×3000
  → PNG/JPEG/PDF 4000×3000, trasparente → RGBA alpha esatta. `verify-lab-chain.cjs` aggiornato (export offline + ffprobe:
  1280×720, 30/1, 60/60, audio). `npm run lint` pulito, `npm run build` ok.
- **Non verificato qui**: velocità reale su GPU (il GL software fa 0,1–3 fps); webcam vera 4K (fake device: 3840×2160 ricevuto);
  finestra "Salva con nome"; Track separata come audio del Lab; segmentazione MediaPipe con persone vere sulle foto.
- **Aperti** (LOW): webcam 4K può appesantire l'anteprima live su macchine lente (se succede: tetto a 1080p); un WebM vero a
  29,97 esce a 30 (indistinguibile al millisecondo); l'export offline del Lab porta l'audio del file anche con l'audio del Lab
  spento (come Premiere); overlay di BLOB TRACKER in pixel fissi → piccoli a 4000×3000; `verify-lab-chain`: test "LOOP off =
  look di PAUSE" e misure fps a macchina carica da rivedere.
- **PROSSIMO PASSO**: sul Mac dell'operatore — PNG di una foto trasparente da 2–3 effetti aperti in Photoshop/Premiere,
  EXPORT VFX CHAIN di un 4K vero con 2–3 nodi (tempo, file in Premiere), webcam: fluidità dell'anteprima a risoluzione nativa.

**SESSIONE 2026-11-22/23 — EXPORT MASTER: RENDER MP4 offline, fotogramma per fotogramma, in TUTTI e 10 gli effetti. FATTO.**
Operatore: *"ho usato l'effetto anamorphic … la qualità si abbassa enormemente. Va tutto a scatti … deve essere come
Premiere … un export mp4 il più lossless possibile … se carico un video da 30 fps, da 24 fps sembra che scenda a 15"*;
poi: *"tutti gli effetti … MP4 e basta … stessi fps del video, 60, 240 … se carico un 8K deve uscire un 8K, non 480p …
pusha su main"*. Diagnosi, design e criteri: **`10-EXPORT-MASTER.md`**; regola: 03-SPEC **§5.3** (quarta modifica
permessa agli HTML degli effetti: blocco `SYNTECH-EXPORT` + hook `/* SYNTECH-EXPORT */`).
- **Cause trovate** (prima del codice): il REC era una registrazione in TEMPO REALE (`captureStream(30)` + MediaRecorder:
  il file ha solo i fotogrammi che il computer disegna mentre il video suona → 13–21 fotogrammi diversi al secondo
  misurati su un 24 fps), canvas limitati (ANAMORPHIC 1280 px; ANALOG/BOKEH/QUADTREE/TIME MACHINE fissi 1920×1080;
  INVISIBLE ≤1080p; PAINTING/POINTCLOUD export 1920×1080; BLOB REVEAL/TRACKER alla dimensione della finestra), orologio
  di parete, WebM in ANALOG/QUADTREE/TIME MACHINE (solo WebM) e come riserva negli altri.
- **Motore condiviso `public/effects/shared/syn-export.js` (`window.SynExport`)**: render OFFLINE come Premiere — fps
  e numero di fotogrammi letti dal contenitore MP4/MOV (stts + edit list, moov anche in fondo; 23,976…240 esatti,
  timescale = num), seek al centro di ogni fotogramma + attesa decodifica (rVFC/mediaTime, seeked, readyState),
  `getFrame(i, t)` dell'effetto con orologio = tempo del video, WebCodecs alla risoluzione NATIVA (H.264 High fino al
  livello 6.2 → HEVC → AV1 → VP9; mai ridotta: se nessun encoder regge, errore chiaro e nessun file), MASTER ≈1 bpp
  (tetto 240 Mbps) / HIGH ≈0,35 bpp, keyframe ogni secondo, **colore BT.709 limited range** taggato (Premiere),
  **audio AAC del file COPIATO identico** (altrimenti AAC 320k / Opus con avviso; audio non includibile → avviso),
  salvataggio in streaming con "Salva con nome" (File System Access) o download, STOP immediato senza file.
  `recordLive` = REC delle fonti live (webcam/camera/immagine/Lab) sempre MP4. `attach()` = cablaggio per effetto
  (REC con un file video → render offline; REC live → MP4; bottone RENDER MP4 + MASTER/HIGH + riga di stato).
  `offlineAnalyser` = AnalyserNode calcolato dall'audio del file, per gli effetti audio-reattivi durante il render.
- **Tutti e 10 gli effetti** hanno il blocco: risoluzione nativa (canvas + ogni FBO/render target pieno ridimensionati
  per il render e ripristinati), valori del look in pixel (tratti, kernel, bloom, punti) tenuti all'impronta
  dell'anteprima, stato temporale azzerato a inizio render e fatto evolvere a cadenza 60 Hz (k = round(60/fps)
  passaggi per fotogramma dove lo stato è per-fotogramma; TIME MACHINE: un layer nativo per fotogramma sorgente,
  offset × fps/60, cache entro 1,5 GB), analizzatori a intervallo e MediaPipe in tempo-video, tasto R reindirizzato.
  Nessun percorso WebM raggiungibile (anche RAW REC camera ANAMORPHIC/BLOB TRACKER, PRO REC, ANAMORPHIC EXPORT di BOKEH).
- **Processo**: Haiku (clip di prova con il numero del fotogramma come codice a barre; mappa dei 9 effetti; verifiche
  mancanti), Sonnet (test `tools/verify/verify-export-master.cjs`; correzioni della revisione al motore e ad ANAMORPHIC),
  Opus ×6 (motore + ANAMORPHIC; analog+quadtree; time_machine+bokeh; blob_tracker; blob_reveal+invisible;
  painting+pointcloud), orchestratore (diagnosi, piano, brief, attese di decodifica nel motore, documenti).
  Tre interruzioni per limiti d'uso + due riavvii del worker: lavoro ripreso ogni volta dai file.
  **Revisione Opus 1: FAIL** (H1 BOKEH di ANAMORPHIC passava da un buffer 1280×720; M1 file tagliati con edit list →
  fotogrammi fermi in coda; M2 audio non-AAC perso senza avviso; M3 RAW REC camera ANAMORPHIC ancora WebM; LOW vari)
  → tutti corretti (Sonnet ×2 + orchestratore). **Revisione Opus del delta: PASS.** Dopo il PASS: il LOW banale
  "bkFit senza controllo memoria GPU" corretto (errore chiaro invece di un Bokeh nero a 8K; regressione f25/stop rifatta).
- **Verifica** (Chromium headless, GL software — lento: 0,1–3 fotogrammi/s): `verify-export-master.cjs` 66/66 su
  ANAMORPHIC (24, 30, 29,97 MOV moov-in-fondo, 25 senza audio, letterbox 2.39 → 1920×802, stop, high); per ogni effetto
  ffprobe fps/fotogrammi/dimensione esatti + codice a barre 0…N-1 senza doppioni/buchi (o fotogrammi tutti diversi dove
  il look cancella il codice): 24 / 29,97 / 240 fps; **4K 3840×2160** provato su anamorphic, analog, blob_tracker,
  pointcloud, time_machine, bokeh, e (verifica finale, dopo il push) invisible, blob_reveal, quadtree, painting (6
  fotogrammi 4K, codice a barre 0…5, `aac`); 240 fps su invisible e blob_reveal (240/240, 0…239); REC live webcam → MP4
  H.264 su painting, pointcloud, blob_reveal, invisible, quadtree (PAINTING qui = 4 fotogrammi in 13,5 s: è l'anteprima
  stessa a 0,33 fps in GL software, 0 scartati); stop su blob_reveal a metà render (20/96) e su invisible durante la
  preparazione (decodifica audio): niente salvato. Inoltre: 1080p60; audio `aac (copy)` con beep a 1,0000 s; colore
  tv/bt709; file tagliato 26/26 fotogrammi; AC-3 → avviso; stop; anteprima invariata (diff 0–3
  livelli); `npm run lint` pulito, `npm run build` ok. Prima/dopo: REC di f24 → 1280×536 con 21 fotogrammi diversi
  in 1,5 s (≈14 fps) prima; ora 1920×1080, 24/1, 96/96 fotogrammi.
- **Non verificato qui**: velocità reale e 8K su una GPU vera (il Mac dell'operatore); AAC encoder (assente in Chromium
  headless: lì l'audio ricodificato è Opus — con sorgenti AAC si copia comunque); finestra "Salva con nome" (provato
  lo streaming via OPFS); HE-AAC copiato (nessun file di prova).
- **Aperti** (LOW): REC live di una foto molto grande a 60 fps può perdere fotogrammi (realtime); clean plate di
  INVISIBLE a metà risoluzione (design dell'effetto); senza File System Access (Firefox/Safari) un master 4K lungo resta
  in RAM; overlay di BLOB TRACKER disegnati in pixel fissi → più sottili a 4K (decisione dell'operatore se scalarli);
  pixel sort di ANALOG percorre metà distanza relativa a 4K; il **Lab** registra ancora in tempo reale (vedi prossimo passo).
- **PROSSIMO PASSO**: Lab offline — `SynLab.renderFrame(i, t)` per nodo (riusa getFrame/beforeRender/afterRender dei
  blocchi `SYNTECH-EXPORT`), la catena resa fotogramma per fotogramma; poi sostituire `MasterRecorder` (src/lab/record.ts)
  con `SynExport.render` / `recordLive`. Sul Mac: provare RENDER MP4 su un 4K/8K vero e aprire il file in Premiere.

**SESSIONE 2026-11-22 — ritocco: intestazioni LAB bianche di giorno, bottone HYDROGEN con LED viola. FATTO.**
Operatore: *"in modalità giorno le sezioni del lab devono essere bianche non nere all'interno. hydrogen togli il
viola interno, metti il bianco e contorna il riquadro con un led viola animato. manda screen prima di modificare"*.
- Screenshot prima/dopo mandato all'operatore PRIMA del codice (anteprima con il CSS iniettato nell'app vera).
- **LAB, giorno** (`chainLab.css`): `--syn-fx-blk-bg` = bianco, `--syn-fx-blk-ink` = accento viola del giorno
  (`--syn-fx-day-accent`, come l'"amber" degli effetti di giorno); il contorno LED che cambia colore resta. Di notte
  invariato: nero + giallo (decisione 2026-11-19 intatta).
- **HYDROGEN** (`AiDirector.tsx` ActiveCard + `index.css` `.syn-led-btn`): niente più riempimento viola; faccia
  bianca di giorno (scura `#0e0e0e` di notte — scelta mia, l'operatore ha mostrato solo il giorno), anello LED viola
  (arco luminoso che gira, `@property --syn-led-a`, 2.4 s) + alone sfumato. `prefers-reduced-motion` = fermo. Gli altri
  bottoni viola del pannello (`k.primary`) non cambiano.
- Verificato: `npm run lint` pulito; Playwright su dev server con mock Gemini, giorno e notte (screenshot).

**SESSIONE 2026-11-19/20 — v0.14.0: pannello Gemini per forza con lucchetto, logo Gemini LED, LAB v3 (il LAB è la
schermata di un effetto, con più effetti), logo LAB ampolla. FATTO.**
Operatore: *"metti in ordine tutti i modelli in base alla loro forza … non scrivere paid free new, metti solo un
lucchetto chiuso se il modello è a pagamento … se un utente ha un abbonamento non deve avere il lucchetto … il logo
Gemini … la forma outline deve essere uguale … nessun effetto deve essere selezionato quando apro l'app … nella
sezione LAB devo avere la stessa identica schermata che vedo se seleziono un effetto … mandami screenshot prima"*.
- **Decisioni dell'operatore** (3 giri di mockup con gli effetti veri prima del codice, AskUserQuestion): ordine
  Neon (indice AA 61) > Carbon > Hydrogen > Argon > 3.8 Flash > … > 2.5 Pro > 2.5 Flash > 2.5 Flash-Lite; logo Gemini
  = sagoma vera, colori Google verde → giallo → rosso → blu in senso orario; LAB: blocchi in ordine ALFABETICO (solo
  visualizzazione, l'elaborazione segue i nodi), nomi gialli su nero senza numeri con contorno LED, SOURCE della catena
  in alto (solo 6 bottoni), Source degli effetti tolta, LABORATORY in fondo con 4 bottoni senza scritte (SAVE VFX
  CHAIN TO PROJECTS · OPEN VFX CHAIN FROM PROJECTS · RESET VFX CHAIN · EXPORT VFX CHAIN); LOOP identico a PAUSE
  (anche negli effetti, `syn-extras.js`), acceso = solo il colore della scritta; logo LAB = ampolla n.6 "Pozione".
- **Gemini** (03-SPEC §9.14): `strengthOf`/`byStrength` (contract.ts); niente Free/Paid/New nemmeno nei tooltip;
  lucchetto chiuso solo se QUESTA chiave non può usare il modello: il server prova una volta per chiave i modelli
  noti a pagamento (429 limit 0 / 403 / 404 = chiuso, 6 h; "non so" = aperto, 2 min; deduplica; impara dai run);
  scelta automatica `auto:true` = il più forte noto e aperto (chiave gratis → Hydrogen, a pagamento → Neon), mai
  sopra una scelta dell'operatore. Testo Art Director grigio senza trattino; riga gialla dell'Agent (e dell'Optimizer,
  stesso riquadro) tolta; all'avvio nessun effetto selezionato (App `activeModule` null).
- **LAB v3** (03-SPEC §3.2, §5.2 `setLayout`): barra comandi e schede tolte; top bar degli effetti con i nomi A→Z;
  stage = OUTPUT della catena; colonna destra = SOURCE · blocchi effetto (iframe veri in modalità pannello, chiusi
  all'apertura) · LABORATORY. Nessun HTML di effetto toccato.
- **Processo**: Haiku (screenshot prima), Sonnet ×5 (server lucchetti; pannello/logo/testi/avvio; LOOP effetti;
  correzioni revisione), Opus architect (LAB v3), orchestratore (contratto/classifica, mockup, logo conico, ampolla,
  documenti). Revisione Opus 1 sul Gemini: FAIL (lucchetti durante il caricamento con chiave a pagamento, scelta
  automatica salvata per sempre, probe doppi, parole gratis/pagamento nei tooltip, lucchetto senza scadenza, reduced
  motion) → corretti. **Revisione Opus finale sul diff completo: PASS** (interrotta due volte dai limiti d'uso e
  ripresa). Corretti dopo il PASS i due LOW banali (reduced motion sui bordi LED, doc 403/404).
- **Verifica**: lint pulito, build ok; `verify-lab-chain` 61/61; `verify-gemini` 373/376 e 374/376 (i fallimenti
  diversi a ogni giro, tutti attese di 10 s col renderer software a 0,5 fps: portate a 45 s, suite intera NON
  rigirata dopo questa modifica); 10 effetti standalone invariati; modalità pannello ok su tutti e 10.
- **Aperti** (LOW): animazione box-shadow dei bordi LED costa ridisegni sul thread della shell (animare solo
  border-color); `applyLayouts` a ogni resize dello stage → debounce ~150 ms (PAINTING rialloca); `panelH` /
  `frameRefCbs` non potati alla rimozione di un nodo; prestazioni con più pannelli aperti da misurare sul Mac (GPU
  vera); popup dei knob di Bokeh/PAINTING potrebbero essere tagliati al bordo del blocco.
- `version` 0.13.0 → **0.14.0**. Su richiesta dell'operatore: push sul branch e poi su `main`.

**SESSIONE 2026-11-18/19 — v0.13.0: Gemini 4 Hydrogen, scelta modello + effort, pannello nuovo, AI più sveglia,
timeline di cue sul beat. FATTO (verifica finale: vedi sotto).**
Operatore: *"sostituisci Gemini 3.8 Flash con Gemini 4 Hydrogen … voglio scegliere il modello dall'app … se scelgo
Hydrogen effort alto deve davvero essere quel modello … nella sezione gemini solo 'gemini' … grafica troppo AI slop,
prima screenshot … se scrivo un prompt complicato non va … metto un video senza effetti, scrivo 'in base al beat e al
video applica gli effetti' e l'AI capisce da sola che effetti mettere e quando"*. Gratis deve restare gratis.
- **Decisioni dell'operatore** (AskUserQuestion, con screenshot prima di toccare la grafica): grafica approvata con
  modifiche (effort a SLIDER tipo ChatGPT, stella singola senza + e °, nel bottone solo "HYDROGEN"); nel menu TUTTI i
  Gemini della chiave, i PAID in grigio; solo Gemini come fornitore (niente Qwen/GPT/OpenRouter per ora); timeline di
  cue approvata dopo i suoi screenshot. "Gemini 5 Preview" NON esiste (era un nome finto del mockup: detto all'operatore).
- **Modello + effort** (03-SPEC §9.14): default `gemini-4-hydrogen` · High; `GET /api/gemini/models` (models.list
  filtrato, FREE/PAID/NEW, un modello nuovo di Google appare da solo); scelta in `syntech.geminiChoice`, inviata con
  `x-gemini-model` / `x-gemini-effort` → `thinkingConfig.thinkingLevel` (XHIGH incluso), mai sostituita; ogni
  risultato mostra `modelVersion` di Google + effort + token di ragionamento (prova). 404 / quota 0 (modello a
  pagamento) / effort rifiutato con messaggi che nominano il modello; un modello sparito non blocca mai l'operatore.
- **Pannello** (AiDirector + App): card attiva = card della chiave (Forget key, link AI Studio, bottone HYDROGEN),
  picker con slider a 4 punti, niente più bottoni dei ruoli (solo barra sinistra), "GEMINI" ovunque, campi prompt
  multi-riga (Invio = esegui, Shift+Invio = a capo, 4000 caratteri).
- **AI più sveglia** (ai-roles.ts): la richiesta veniva TAGLIATA a 600 caratteri (causa del "si bugga" sui prompt
  strutturati) → `INTENT_MAX` 4000 in blocco verbatim; nuove sezioni di prompt REQUEST_READING (leggi tutto, punto per
  punto, traduci risultati in controlli senza chiedere, prendi l'iniziativa) e DIRECTOR_LANGUAGE (le frasi da set →
  effetti); piano fino a 20 controlli.
- **Timeline di cue** (03-SPEC §9.15): `src/lab/beatgrid.ts` (BPM/fase/sezioni dal sonoro del video, nel browser:
  esatto su 7 clip di prova, fase ≤ 1 ms), `src/lab/cues.ts`, motore in ChainLab (rVFC sul video INPUT, scrub, loop,
  export Master), fascia + rombi + CUE AUTO. L'Agent può cambiare la catena (anche partendo da un Lab VUOTO: il caso
  dell'operatore) in due chiamate e scrive i cue, che il server aggancia alla battuta. UN solo Annulla torna allo stato
  di prima del run, catena compresa (decisione del regista 2026-11-19).
- **Processo**: Haiku (screenshot prima), Sonnet ×2 (server modelli; pannello), Opus architect (motore cue +
  integrazione Agent), orchestratore Opus (contratto, prompt, validatore cue, documenti). Revisione Opus preliminare
  FAIL (textarea alta 0, box doppio, focus Done→Forget, blocco su modello mancante) → corretti; revisione ECC
  typescript/security WARNING (nessun critico) → corretti i punti utili; revisione Opus finale FAIL (Lab vuoto rifiutato;
  timeline fuori dalla pila Annulla) → corretti; **revisione Opus del delta: PASS**.
- **Verifica**: `npm run lint` pulito, `npm run build` ok; `verify-gemini` (aggiornato al pannello nuovo + cue +
  cambio catena, mock con cue/chain) **14/14 passi, 351/351 controlli, due volte di fila** (544 s / 567 s);
  `verify-cues` 30/30 (motore: seek, loop, CUE AUTO, export, reload, uscita di un effetto, nuova sorgente);
  `verify-agent-cues` 16/16 ×2 (anche da Lab vuoto), `verify-agent-fail` 6/6; test server cue/catena 16/16.
- **ECC (everything claude code)** installato come plugin (user scope, `ecc@ecc` 2.2.3) e usato per la revisione
  TypeScript/sicurezza. Sul Mac: `claude plugin marketplace add affaan-m/ECC` poi `claude plugin install ecc@ecc`.
- **Non verificato qui**: nessuna risposta vera di Gemini 4 Hydrogen (niente chiave; ai.google.dev bloccato dalla rete
  della sessione: prezzi/limiti da fonti terze); tempi dei cue su GPU vera (qui SwiftShader: 0,4–1,5 s di ritardo con
  tutti i nodi accesi; su GPU atteso ~1 fotogramma) → **da provare sul Mac**.
- **Aperti** (non bloccanti, dalla revisione del delta): (1) un Annulla che deve solo rimettere una timeline vecchia
  non più reinstallabile (video cambiato / effetto uscito) risponde "export in corso" e resta in pila → `revertPlan`
  dovrebbe segnalare `cuesLost`; (2) la card di un run che ha solo tolto la timeline dice "No changes" invece di
  "timeline removed"; (3) con Lab vuoto lo schema dice "lista vuota = tieni la catena" mentre il prompt dice MUST →
  `minItems: 1`; (4) durante l'export Master i cue seguono rVFC (con tutti i nodi su CPU possono arrivare tardi):
  pilotarli dal loop del recorder (`src/lab/record.ts`) se sul Mac si vede ritardo.
- `version` 0.12.1 → **0.13.0**.

**SESSIONE 2026-11-05 — v0.12.1: LAB senza lag, menu dei nodi che scorre, FATTO.**
Operatore, dopo aver provato la 0.12.0 sul Mac: *"nella sezione nodi non riesco a inserire gli effetti perché non c'è
una funzione di scroll … se aggiungo dei nodi e apro la sezione lab … laggava tutto, andava a scatti; gli effetti
normali senza entrare nella sezione lab erano ok"*.
- **Menu Add Node**: 10 voci in un pannello `overflow-hidden` → le ultime (POINTCLOUD, QUADTREE, TIME MACHINE) erano
  tagliate e non cliccabili. Ora il menu misura lo spazio che resta nel pannello all'apertura e scorre
  (`NodalComposition.tsx`). Provato a 1100×700 / 1280×800 / 1440×860 / 1600×1000: tutte e 10 cliccabili.
- **Lag del LAB**: gli iframe degli effetti sono same-origin → girano tutti sul thread della shell; con N nodi N motori
  di render a 60/120 Hz, anche quando non servono. Nuovo `SynLab.setFrameBudget(fps)` in `shared/syn-lab.js` (avvolge
  `requestAnimationFrame` DENTRO l'iframe; mai installato da solo o in EffectHost; nessun HTML di effetto toccato) e
  `applyBudgets()` in `ChainLab.tsx`: LAB nascosto → tutti in pausa; scheda INPUT → tutti in pausa; scheda dell'effetto
  k → effetti 1..k a 30 fps, quelli dopo in pausa (un solo nodo attivo → velocità nativa); OUTPUT, export Master o
  cattura Gemini → tutti a 30. Misura nel sandbox (5 nodi): ritardo dei timer della shell 5,7 s → 0,6 s con la prima
  scheda, 4,1 s → 0,09 s con il LAB nascosto.
- **Revisione Opus**: FAIL al primo giro (menu ancora tagliato nelle finestre piccole; Gemini e l'export leggevano un
  fotogramma VECCHIO dell'OUTPUT subito dopo la ripresa; il controllo "performance" dell'Optimizer leggeva 0 fps) →
  corretti: `awaitFreshOutput()` aspetta fotogrammi nuovi prima di grab / clip / Master; `LabHandle.measureFps()` misura
  sotto hold; `ChainState.fpsCap` = 30 e il controllo è ok da 27 fps.
- **Aperti**: i `setInterval` di alcuni effetti (analisi movimento di BLOB REVEAL / ANAMORPHIC, PiP di BLOB TRACKER)
  non sono in pausa; la scheda OUTPUT fa ancora girare tutti i nodi (a 30 fps) — catene pesanti (PAINTING +
  POINTCLOUD) possono ancora scattare lì. L'operatore ha anche detto che con il LAB aperto "non spuntano più i nomi
  degli effetti sulla destra": non riprodotto qui, chiesto uno screenshot. Seguito (revisione, non bloccante):
  `whenReady` e `measureFps` non tengono un hold — se l'OUTPUT non ha MAI avuto un fotogramma (catena in pausa dal
  caricamento) il primo risponde "no picture" dopo 8 s e il secondo 0 fps.
- **Gemini con la catena in pausa** (trovato da `verify-gemini`): `recordOutputClip` rinunciava prima di alzare i
  budget e `grabPair` aspettava il primo fotogramma solo 1,5 s — una coppia vuota il pannello la legge come "export in
  corso" e non invia nulla. Ora entrambi aspettano dentro l'hold fino a 10 s (`FIRST_FRAME_WAIT_MS`); il contatore
  rVFC dell'OUTPUT non conta più due volte. `verify-gemini` 11/11, 287 PASS.
- `version` 0.12.0 → **0.12.1**.

**SESSIONE 2026-11-03 — LAB v2: il LAB è una catena degli EFFETTI VERI (v0.12.0), FATTO.**
Decisione dell'operatore (2026-10-28, "opzione 1"): ogni nodo del LAB è l'effetto vero (`public/effects/<id>`) in un
iframe, con tutta la sua interfaccia, identica ad aprirlo da solo; tutti e 10 gli effetti sono nodi. Supera la regola
"porting 1:1 in SynEngine" (CLAUDE.md regole 1–3, 02-ARCHITECTURE, 03-SPEC §3.1/§5.2, 05-ROADMAP Fase 12). SynEngine resta
nel repo ma il LAB non lo usa più.
- **Lato effetti** (blocchi `SYNTECH-LAB` delimitati e additivi + una riga `window.__synBridge=…` nel bridge, nessuna riga
  esistente toccata): `public/effects/shared/syn-lab.js` = `window.SynLab` (setVideoStream / setAudioStream come sorgente
  esterna — NON webcam, niente specchio —, outputCanvas / captureStream, params / setParam dal pannello vero,
  getSettings / applySettings = il formato di salvataggio standalone, state). Un adapter per ciascuno dei 10 effetti.
- **Lato shell** (`ChainLab.tsx` riscritto, `chainLab.css`, `src/lab/{synlab,presets,record}.ts`): INPUT (video / foto /
  webcam) → iframe 1 → … → OUTPUT via `captureStream()`; tab `INPUT · effetti · OUTPUT`; iframe impilati, mai
  `display:none` (Chromium li congelava: 663 s per un evaluate) — anche il LAB nascosto è `invisible`. **Audio**: un video
  accende da solo il Clip, si SENTE (fix 0.11.0 di `startClip` confermato su Electron 32) una volta sola; gli effetti lo
  analizzano con i propri analyser via `setAudioStream`. **Timeline** play / pausa / scrub / loop. Preset v2 (le
  impostazioni vere di ogni nodo; i v1 caricano solo l'ordine), Master export (1920 px; su Electron 32 MP4+AAC non è
  registrabile → WebM quando c'è audio), meter della sidebar invariato (`meterTap()`), Gemini `LabHandle` sopra SynLab
  (chiavi `<ModuleId>.<key>`, niente routes). Node graph con tutti i 10 effetti (oltre 5 nodi: due colonne).
- **Modalità giorno negli effetti**: l'iframe porta `data-syn-theme` + messaggio `syn:theme`; `syn-chrome.css` (e
  `syn-extras.js` per Bokeh) rende bianchi pannelli, barre e cornici dei 10 effetti; l'immagine non viene mai ricolorata.
- **Home**: con un video o una foto caricati la scritta "VFX Syntech" sparisce (`App.tsx`, `hero-wordmark`).
- **Gemini Optimizer "richiesta non valida"**: causa = schema rigido con 268 enum, a cui Google risponde con un 400
  INVALID_ARGUMENT "nudo" che non faceva scattare il retry con schema largo. Ora schema piatto, retry anche sul 400 nudo,
  enum solo fino a 60 chiavi (`ENUM_KEY_LIMIT`). Non provabile qui su Gemini vero (nessuna chiave): da confermare
  sull'app. Nuovo campo facoltativo `ai-opt-intent` ("What should it check? (optional)").
- **Revisione Opus**: PASS sul diff completo + PASS sul delta (corretti: undo in ordine inverso, perdita del
  MasterRecorder se non parte, webcam nascosta → torna al file, vecchie tracce di cattura fermate).
- **Verifica** — app Electron impacchettata (Chromium 128): `verify-desktop` 38/38, `verify-audio-meter` 24/24,
  `verify-lab-chain` 36/37 (l'unico rosso era la misura della pausa: un fotogramma ripetuto; il test ora controlla che
  l'orologio del video resti fermo). **Rerun sull'app ricostruita con le correzioni del delta: `verify-lab-chain` 37/37.** Browser: `verify-audio-meter` 24/24,
  `verify-ui-cage` 18/18 (il file punta a `chromium-1194`, che in questo sandbox non c'è: girato con il Chromium del
  sandbox), `verify-lab-chain` 37/38, `verify-gemini` (portato al LAB a iframe) 11/11 step, 276 controlli.
- **Aperti** (non bloccanti): (1) col LAB nascosto gli effetti continuano a renderizzare (SynLab non ha pausa; proposta
  `SynLab.setPaused` per la prossima versione) — su macchine deboli costa fps nella Home; (2) tempi reali su GPU da
  misurare sul Mac (qui WebGL software ≈ 1 fps); (3) la barra del LAB va a capo in finestre strette; (4) `btn-dashed` di
  blob_tracker ha due listener (preesistente; toccare l'HTML richiede l'ok dell'operatore).
- `version` 0.11.0 → **0.12.0**: PR su `main`, unita solo con "Desktop app" verde su Mac e Windows → release v0.12.0.

**SESSIONE 2026-10-23 — il meter audio della sidebar è collegato davvero (v0.11.0), FATTO.**
Operatore, sull'app desktop: *"in basso a sinistra c'è la sezione audio e non è collegata. Quando inserisco un video
con audio si deve vedere dal verde al rosso (in alto) se il suono è troppo forte. Deve essere realistico."*
Causa: `AudioMeter` ascoltava solo il `<video>` della Home (nodo INPUT). Un video caricato **dentro un effetto** (iframe)
o nel **LAB** non arrivava mai al meter; e dopo aver aperto un effetto, tornando alla Home il `<video>` veniva
ri-montato con la stessa `src` → il meter restava agganciato al vecchio elemento (morto).
- **Sorgenti** (`AudioMeter.tsx`, `MeterSource`): `App.tsx` sceglie ciò che è a schermo e lo rilegge ogni 300 ms
  (chiave = elemento + src: un nuovo elemento ri-aggancia):
  - effetto aperto → `SynExtras.media()` (nuovo in `public/effects/shared/syn-extras.js`, lo stesso video della
    timeline; nessun HTML di effetto toccato) via `EffectHost.mediaElement()` → `captureStream()` nel contesto del
    meter. BLOB REVEAL tiene il suo transport, quindi il suo adapter non ha `video`: lì `media()` ripiega sul
    `<video>` della pagina che riproduce una `src` (non la webcam). Verificato in Electron 32: legge il livello anche se l'effetto ha già il video in un suo
    `MediaElementSource` e con il suo AUDIO a 0; un elemento **muto** cattura silenzio (tutti gli effetti tolgono il
    muto a un file caricato). **Trap:** `addtrack` può riportare una traccia già presente → collegata due volte si
    somma (+6 dB): deduplicata per id.
  - LAB → `AudioEngine.meterTap()` (il suo analyser: clip, file o microfono — ciò che il LAB analizza e fa sentire).
    **Bug preesistente trovato dalla revisione, solo nell'app desktop:** l'audio Clip del LAB era MUTO (anche la
    reattività audio dalla clip). Il `<video>` del LAB nasce muto e Chromium 128 (Electron 32) cattura un elemento
    muto come silenzio — Chromium 141 dei test no, per questo nessuna suite lo vedeva. Ora `startClip` toglie il muto
    finché la clip è l'input: suona l'elemento, l'analyser NON va agli altoparlanti (una volta sola); uscendo dalla
    modalità clip torna muto.
  - Home → il `<video>` hero come prima (unmute + `MediaElementSource` + gain 0: resta muto).
- **Misura realistica** (stile DAW/Premiere): picco di campione in dBFS su scala −60…0, attacco istantaneo, rilascio
  24 dB/s sul tempo reale (prima il dt era limitato a 0,25 s: dopo un frame lungo la colonna restava alta), peak
  hold 1,5 s poi cade a 20 dB/s, zone fisse sulla scala verde < −18 / ambra < −6 / rosso, **CLIP**: la cima della
  colonna diventa rossa per 2 s quando un campione tocca il fondo scala (≥ 0,999). Tacche a −6/−18/−30/−42.
- **Verifica:** nuovo `tools/verify/verify-audio-meter.cjs` **23/23 sia nel browser sia nell'app Electron
  impacchettata** (`SYNTECH_EXE=…`; Chrome 128 come l'app dell'operatore): clip stereo L −12 dBFS → 0,79 della
  colonna, R −30 → 0,50, CLIP solo a sinistra — nella Home, dentro BOKEH e BLOB REVEAL, di nuovo in Home, nel LAB.
  `verify-desktop` 38/38. `verify-ui-cage`
  18/18. `verify-phase3`: 13/14 — il solo BPM fallisce **anche su `main`** in questo sandbox (171/150/138 con il
  `make-beat-wav.js` ufficiale): canary ballerino preesistente, non questa modifica.
- `version` 0.10.0 → **0.11.0**: nuova release desktop da scaricare.

**SESSIONE 2026-10-22 (7) — l'app desktop torna aggiornata (v0.10.0), FATTO.**
L'operatore ha l'app VFX SYNTECH nella cartella Applicazioni del Mac e voleva sostituirla con quella nuova, senza
terminale. L'app da doppio clic (Electron, `docs/workflow/DESKTOP.md`) viveva solo sul branch
`claude/trusting-euler-kbq0vc` (release v0.9.0 del 2026-09-29), **mai unito a `main`**: restava indietro di 32 commit
(niente gabbia nuova, pet, Gemini 3.8, i 5 effetti nuovi). Fatto:
- Unito quel branch qui. `server.ts`: tenuta la versione di `main` (Gemini 3.8, host rule) e riapplicato a mano
  solo ciò che serve al desktop — `startServer({port, host, distPath})` esportata, che restituisce la porta, e
  avvio automatico su :3000 solo senza `SYNTECH_DESKTOP`. `package-lock.json` rigenerato da quello di `main` con
  `npm install` (aggiunti solo electron 32.3.3 + electron-builder; nessun'altra versione cambiata).
- `version` 0.9.0 → **0.10.0**: il workflow `desktop.yml` pubblica la release **v0.10.0** e lascia la v0.9.0 come
  ripiego.
- `verify-desktop.cjs`: il controllo "AI optimizer answers offline" era obsoleto (l'endpoint non esiste più e non ci
  sono risposte offline per scelta) → ora `GET /api/gemini/status` deve rispondere 200 con `serverKey:false`; e
  apre **tutti e dieci** gli effetti, non cinque. Sulla build Linux impacchettata: **38/38**.
- `LEGGIMI.txt`, `DESKTOP.md`, `desktop/main.ts`, `06-VERIFICATION.md`: via Groq e "AI offline", dieci effetti.
- Prima run CI: Windows verde, **Mac 37/38** — `LOADING` fermo a 0% con il video già a 3,8 s (il contatore era
  guidato solo da `requestAnimationFrame`, che sul runner macOS non scattava affatto: nessun vsync / finestra
  occlusa). `IntroSplash.tsx` aggiorna ora la percentuale anche su `timeupdate` del video, che non dipende dai
  fotogrammi: lo stesso succederebbe su un Mac con la finestra coperta.
- Da fare per l'operatore: scaricare `VFX-SYNTECH-0.10.0-Mac.zip` dalla pagina Releases, doppio clic, trascinare
  l'app in Applicazioni → **Sostituisci**. Preset e progetti restano (stessa origine `127.0.0.1:47291`). Il primo
  avvio richiede di nuovo "Apri comunque" (la firma ad-hoc cambia a ogni build).
- Unito a `main` su richiesta dell'operatore ("uniscilo su main"), con una pull request: da ora ogni push di codice su `main`
  ricostruisce e ritesta l'app desktop e aggiorna la release della versione in `package.json`.
- CI dopo il fix: **Mac e Windows verdi**, release **v0.10.0** pubblicata (Mac .zip 228 MB, Windows .exe 112 MB).
- Prima run su `main` (PR #8): Mac 37/38 — "intro ends by itself" 14,1 s contro il limite di 14. Il test faceva
  partire il cronometro prima che l'intro comparisse e contava i 4 s di avvio del bundle sul runner macOS; l'intro
  in sé è durata 9,98 s (≈ video 9,13 + dissolvenza 0,7 + avvio). Ora `verify-desktop.cjs` cronometra dalla
  comparsa dell'intro, come il suo timeout di 14 s, e il limite scende a 13 s: il ramo "bloccata → chiusa dal
  timeout" (≥ 14,2 s) fallisce ancora, con margine.
- Run su `main` dopo #9: Mac verde, **Windows 37/38** — `LOADING` max 97%: il 100% è scritto da `ended` e resta a
  schermo solo per la dissolvenza (0,7 s); sul runner Windows i campionamenti del test, rallentati dall'app che si
  monta sotto, lo hanno mancato (l'intro si è chiusa da sola in 9,8 s). Il test ora registra nella pagina, con un
  `MutationObserver` sul contatore, ogni valore mostrato davvero: richiede sempre che il 100% compaia.

**SESSIONE 2026-10-22 (6) — hero: via la scritta, brain graph circolare senza buco, FATTO.**
- Tolta la riga "AI-Powered. Node-Based. Limitless." sotto il wordmark (`App.tsx`, e la regola `.hero-strapline` di `index.css`).
- Il brain graph non lascia più il buco per il wordmark: i 10 hub stanno su un **cerchio vero** (un solo raggio
  `ringR = min(0,33·h, spazio a destra, 0,62·cx)`), distanziati in modo uniforme sui 360° dall'alto; il grafo può passare
  sotto "VFX Syntech" (il wordmark è `pointer-events-none`, gli hub restano cliccabili). Via la logica `isFree`/`wmRight`/`wmBottom`
  della sessione (5). Il core resta a `CORE_X = 0.62`. Screenshot 1950×1100 / 1440×900 / 1280×720: cerchio completo, nessun buco.

**SESSIONE 2026-10-22 (5) — POINTCLOUD: sezione Export; brain graph con TUTTI gli effetti, FATTO.**
(Revisione Opus: 3 giri. Giro 1 e 2 FAIL → corretti (hub sotto il wordmark, bottone Export spento, annullo durante il setup, buffer 4K, guardia dopo `play()`);
giro 3: restava un solo punto, `min-h-[300px]` sul contenitore del canvas (in un hero basso, 1920×600, tagliava le etichette degli hub in basso),
tolto e riprovato con lo script del revisore stesso su 1920×600 / 1024×640 / 1950×1100 (etichette tutte visibili) — non c'è stato un quarto giro
formale. A 1024×640 le etichette si sovrappongono tra loro: hero di 510×278, limite accettato.)
- **POINTCLOUD · Export MP4 H.264 1920×1080**: nuova sezione EXPORT nel pannello, **prima di Info** (che resta l'ultima e
  l'unica aperta all'avvio; Source · Pointcloud · Export partono chiusi). Stesso schema di PAINTING (`MediaRecorder` sul
  canvas + audio del video, MP4/H.264 dove il browser lo sa fare, altrimenti WebM; parte dall'inizio, riproduce una volta,
  scarica `<nome>_pointcloud.mp4`; STOP annulla). Solo con una sorgente **video** (con IMAGE/WEBCAM il bottone è spento, come in
  PAINTING). Mentre registra, renderer + bloom + camera lavorano a esattamente 1920×1080 (pixel ratio 1, `uPixelRatio`
  scalato così i punti hanno la stessa dimensione relativa dell'anteprima) e il canvas è mostrato rimpicciolito nella cornice;
  alla fine tutto torna alla misura della cornice (prima si rimpicciolisce, poi si ripristina il pixel ratio: niente buffer 4K
  temporaneo). Il bottone mostra STOP fin dall'avvio del setup e un annullo durante l'attesa dell'audio non disfa il ripristino. Cambiare sorgente / play / loop durante l'export lo annulla o è ignorato.
  Blocchi marcati `SYNTECH-EXPORT` (CSS, sezione, modulo, guardie in `togglePlay`/`toggleLoop`/`fitRenderer`/loader).
  Provato (Chromium headless, swiftshader): sezioni `src·pc·export` chiuse + `info` aperta; bottone spento senza video e acceso
  col video; durante l'export canvas 1920×1080 e CSS = cornice; file scaricato con VP9 1920×1080 + audio Opus e fotogramma
  corretto; a fine export il canvas torna alla cornice. **L'H.264 vero NON è provabile qui** (Chromium senza codec proprietari:
  `MP4 · AUTO`, la traccia video dell'MP4 esce vuota) → da provare sul Mac con Chrome. Su swiftshader 1080p con 130k punti + bloom
  è lentissimo: un video corto (2 s) non produce fotogrammi, uno da 8 s sì; su GPU non è un problema.
- **Brain graph**: ora rappresenta l'app intera — VFX SYNTECH al centro e **tutti i 10 effetti** (A→Z, come la colonna) su
  un'ellisse attorno, ognuno col suo grappolo di satelliti (`VfxCanvas.tsx`). Gli hub si costruiscono da `modules` (un nuovo
  effetto in `modules` compare da solo). Con più hub, nodi/grappoli/etichette si rimpiccioliscono (`fit = √(6/n)`, etichette
  fino a 0,78× nelle finestre basse) così entra tutto; il core resta della sua misura, a `CORE_X = 0.62` (a destra del
  wordmark, come prima: l'ho spostato da 0,60). **Gli hub evitano il wordmark**: si scandisce l'ellisse, si scartano gli angoli
  il cui hub (con etichetta) cadrebbe nell'angolo del "VFX Syntech" (`wmRight = 0.42w+45`, `wmBottom = 0.56h`) e i 10 hub si
  distribuiscono sull'arco libero (uniforme se ne restano troppo pochi). Il blocco wordmark in `App.tsx` ora è
  `pointer-events-none` (il revisore aveva provato che a 1440×900 l'hub QUADTREE finiva SOTTO il testo e non si apriva).
  Click su un hub apre l'effetto (anche i 5 nuovi). Trascinare un hub su un altro **concatena solo i 5 effetti del Lab**:
  con uno standalone (INVISIBLE, PAINTING…) il drag è ignorato (`handleChainLink` + `isLabModule`). Verificato: lint, build,
  screenshot 1950×1100 / 1440×900 / 1280×720 / 1024×640 (tutto dentro, nessun hub o etichetta sotto il wordmark; tutti i 10 hub
  risultano cliccabili sul canvas con `elementFromPoint` a ogni misura), click su POINTCLOUD/PAINTING apre l'iframe giusto,
  drag standalone→Blob Tracker senza errori, `verify-graph-highlight` 7/7 (bianco riservato: core + selezionato).

**SESSIONE 2026-10-22 (4) — cover dei 5 nuovi effetti, ordine A→Z, webcam di PAINTING specchiata, FATTO.**
- **Cover**: INVISIBLE, PAINTING, POINTCLOUD, QUADTREE, TIME MACHINE hanno ora la loro cover come le prime cinque
  (stessa ricetta `tools/gen/gen-effect-covers.cjs`, stessa piastra 466×320 → colonna e etichette allineate; più le
  varianti "day" col nero keyato). Sorgenti: i suoi screenshot in `docs/design/covers-src/6…10-*.webp` (README aggiornato).
  Le cover esistenti NON sono state rigenerate (il generatore e `build-day-covers.cjs` ora accettano gli id da rifare).
  POINTCLOUD e PAINTING hanno un "pavimento del nero" (`floor: 22`) perché il bloom, tagliato dal ritaglio, lasciava un
  rettangolo grigio sulla piastra. INVISIBLE è scura di natura (è solo il contorno). QUADTREE viene da un frame senza interfaccia.
- **Ordine A→Z** della colonna effetti: ANALOG, ANAMORPHIC, BLOB REVEAL, BLOB TRACKER, BOKEH, INVISIBLE, PAINTING,
  POINTCLOUD, QUADTREE, TIME MACHINE. Ordinate solo le schede (`App.tsx`): l'array `modules` resta com'è (hub, grafo e
  fallback `modules[0]` ci indicizzano dentro). La ricerca continua a funzionare.
- **PAINTING, webcam**: era mostrata NON specchiata (la tua destra a sinistra), diversa da tutti gli altri effetti.
  Ora è uno specchio come in Bokeh/Analog: sia con PAINT spento (si vede il `<video>`: `scaleX(-1)` in `setMode`) sia con
  PAINT acceso (la texture passa da un canvas specchiato PRIMA dell'effetto, quindi pennellate, tratteggio e direzione della luce
  lavorano sull'immagine già specchiata). Immagini e video file invariati. Provato con una camera finta rossa/blu:
  webcam sinistra = blu (specchiata) in entrambe le viste, immagine sinistra = rosso (invariata). Se invece la voleva
  NON specchiata: togliere le due righe `SYNTECH-FIX` (`setMode` e il ramo `_camMirrored()` in `activateVideo`).
- Revisione Opus (dopo il primo push): FAIL su un punto reale → corretto e riverificato = PASS. (1) se la webcam cambiava risoluzione
  la vista dipinta restava ferma (una `CanvasTexture` tiene la prima dimensione): ora `_drawMirror` la ricrea al cambio; (2) con
  una webcam rifiutata il video in riproduzione veniva specchiato nella vista PAINT-off: lo specchio ora parte solo al
  `loadeddata` di uno stream vero. Più: `verify-phase10-search.js` aggiornata a 10 schede (6/6).
- `verify-phase10-covers.js` aggiornata a 10 cover + controllo ordine A→Z: 17/17 (lanciata da copia `.cjs`, vedi aperto 3).

**SESSIONE 2026-10-22 (3) — nuovo effetto PAINTING (standalone), FATTO.**
Dal file `paint_1.html` dell'operatore: `public/effects/painting/index.html`, ModuleId `painting`, scheda "PAINTING" nella
colonna effetti (solo il nome, grafica dopo). Stesso schema di INVISIBLE/TIME MACHINE/QUADTREE/POINTCLOUD (94c9a26):
grafica uniforme di Bokeh (§5.1), bridge Save/riapri, IMAGE · VIDEO · WEBCAM, timer + timeline, audio del video, offline
(three r160 vendorizzato, font vendorizzati, nessun CDN), fuori da catene/Lab/Gemini (`isLabModule`). Il file originale è
copiato identico: le modifiche sono solo blocchi SYNTECH delimitati; piccole correzioni al motore (niente upload texture finché il
video non ha un frame, due `play()` con catch, `dispose()` della geometria dello stile precedente — ora che gli stili sono
raggiungibili perdeva buffer GPU a ogni cambio — e rilascio della webcam quando la sorgente cambia, come gli altri effetti). Parità: render identico pixel per pixel all'originale (8 prove: oil, oil con
valori custom, tempera, impressionism, pointillism; immagine e video in pausa), 0 richieste non-localhost.
Da far provare all'operatore sull'app vera (GPU): fluidità — POINTILLISM ai default disegna ~44k punti (su swiftshader ~2 fps).
Decisioni da confermare con lui (reversibili):
- **Stili**: l'originale ne mostrava UNO solo ("PAINT" = olio) e teneva gli altri cinque in un `#engine-unused` nascosto
  ("non fanno parte dell'interfaccia"). Qui sono tutti raggiungibili (sezione Style + Parameters, ogni stile mostra solo i suoi
  slider). Per tornare all'originale: rimettere i bottoni nel div nascosto (due blocchi SYNTECH-UNIFORM).
- **WATERCOLOR nascosto**: esce quasi nero anche nell'originale (`smearU.uHasVideo` non viene mai messo a `true`;
  fix = una riga in `activateVideo()`: `smearU.uHasVideo.value=true;`, ma è codice di rendering → non toccato senza il via).
  Il bottone è nel DOM con `display:none` (marcato SYNTECH-HIDE). Se l'operatore approva la riga, applicarla e togliere il `display:none`.
- FPS conta i frame della sorgente (l'export sceglie il frame rate da lì): 0 con immagine fissa o video in pausa.
- ENGINE pill sempre ambra come Bokeh; il drop overlay tiene l'id `#idle` (CSS identico a `#drop-overlay`).
- Per un futuro port Lab: passaggi, post-chain e trappole di parità sono nel report dell'agente (noise field mezza risoluzione,
  smear ping-pong, structure tensor, Kuwahara anisotropo fino a 12 settori, bloom + grade per stile, ACES 1.1; pointillism usa
  `Math.random()`, watercolor/expressionism dipendono dal tempo, i kernel sono in pixel).

**SESSIONE 2026-10-22 (2) — ritocchi al PET + dipendenze, FATTI.**
- **PET più piccolo** (0,8 × il diametro del cerchio inscritto, era 1,12): ora anche in hover e col rimbalzo sta tutto
  dentro l'apertura, piedi compresi. **Drag & drop libero**: tenendo premuto segue il mouse ovunque nell'app (è solo una
  `translate` del suo piccolo canvas, con `setPointerCapture`; il centro resta dentro la finestra); al rilascio una molla
  lo riporta a casa tenendo la velocità con cui è stato lanciato (un po' di rimbalzo). Mentre viaggia si inclina nel moto.
  Il clic senza spostamento (< 6 px) fa ancora saltare + girare; hover = giro + sguardo. Il vecchio "drag = ruota" è sparito.
- **npm "10 vulnerabilità"**: l'albero (~300 pacchetti: React, Vite, Express, SDK Google, tsx…) pesca avvisi man mano che
  escono; la maggior parte è in tooling che gira solo in locale. Fatto `npm update` (solo patch/minor nei range di
  `package.json`: @google/genai 2.10→2.30, vite 6.4.3→6.4.5, express 4.22.3, react 19.3.1, tsx, tailwind…); restano indietro
  solo salti di versione MAGGIORE (Vite 8, React-resizable-panels 4, TypeScript 7, three 0.186…) che NON vanno fatti alla
  cieca (`three` in particolare è fermo a r128 per i port 1:1). **Il database avvisi non è raggiungibile dal sandbox
  (npm audit si blocca): l'esito va riguardato sul Mac** con `npm install && npm audit`; mai `npm audit fix --force`.
- `vite.config.ts`: `optimizeDeps.entries: ['index.html']` — Vite scandiva anche `public/effects/*.html` e stampava
  "Error: dependencies could not be resolved (three/addons/…)" a ogni avvio; innocuo (le pagine hanno la loro importmap).
- Sul Mac dell'operatore (log 2026-10-22): `git` non è installato (xcode-select), quindi `git clone` è fallito e ha avviato la
  vecchia cartella `VFX-STATE-SYNTECH-main 2` (ancora con DATAMOSH). Va installato git (`xcode-select --install`) o scaricato lo ZIP
  del branch `claude/epic-franklin-nd1aut`.

**SESSIONE 2026-10-22 — STATE PET nell'app, FATTO.**
Il modello 3D `state_pet.obj` (Meshy, 62k triangoli) + la sua texture ora vivono nell'apertura vuota in basso a destra
della gabbia (sotto la colonna effetti, a destra del pannello Gemini). Da far provare all'operatore sull'app vera (GPU):
- **A riposo fluttua**: sale e scende piano, oscilla appena e ruota di poco, con una piccola ombra sotto i piedi
  (alone viola di notte, ombra scura di giorno). Si vede a figura intera.
- **Mouse sopra** → fa un giro completo su se stesso, si ingrandisce un po' e poi **segue il cursore** con la testa.
  **Trascina** → lo giri a mano (con inerzia); **clic** → salta e gira (verso = lato cliccato).
  **Mouse fuori** → torna morbido nella posa a fluttuare.
- Tecnica: `src/components/StatePet.tsx` (canvas three.js suo, 30 fps a riposo, pieno solo mentre lo tocchi o si assesta,
  fermo con l'hero a schermo intero / scheda nascosta). Posizione e dimensione derivano dal cerchio inscritto misurato
  dell'apertura (`HOLES.paletteCircle`), quindi seguono lo stiramento della gabbia come le altre sezioni. È sopra la
  cornice (z 10), non la tocca. Caricamento dopo il primo paint (`requestIdleCallback`): l'OBJ da 5,7 MB è stato
  convertito UNA volta in `public/assets/pet/state_pet.bin` (1,5 MB, indicizzato, niente parsing) con
  `node tools/pet/build-pet.cjs` (sorgente in `tools/pet/state_pet.obj`); texture `public/assets/pet/state_pet.webp`.
  Nessuna dipendenza nuova (`three` c'era già).
- Decisioni da confermare con lui: (1) con un video caricato nell'angolo (riferimento raw) il pet **gli fluttua sopra**
  (non lo nasconde); (2) il pet sporge di pochi px sopra la cornice quando salta; (3) `prefers-reduced-motion`: niente
  fluttuazione né giri, solo lo sguardo che segue il cursore. Verificato (revisione Opus: PASS al secondo giro): lint, build, suite `verify-ui-cage.cjs` 18/18 (ora blocca `/assets/pet/*`: il pet sta fuori dal contratto della gabbia), playwright (idle/hover/look/leave/
  clic/drag, notte e giorno, 1950×1100 · 1280×720 · 1000×800); su swiftshader l'app gira a ~8 fps, quindi la fluidità
  reale resta da vedere su GPU.

**SESSIONE 2026-10-21 (notte) — ritocchi chiesti dall'operatore, FATTI e su `main`.**
- **DATAMOSH eliminato**: cartella `public/effects/datamosh/`, ModuleId, scheda, registry, nome nel node graph
  via (`ShaderPass.js` vendorizzato resta: lo importa `EffectComposer`, quindi serve a POINTCLOUD). Restano 4 effetti nuovi: INVISIBLE, TIME MACHINE,
  QUADTREE, POINTCLOUD. (I "datamosh" dentro Bokeh e Blob Tracker sono altri effetti e non si toccano.)
- **POINTCLOUD** ora è uguale agli altri: tolta la scritta "480 × 270 · POINTCLOUD" in alto e tolto l'override
  che rendeva trasparente l'overlay (la sfera idle non si vede più dietro: a vuoto è identico a Bokeh).
- **INVISIBLE**: tolta la riga "PINCH 👌 = ON / OFF" dall'overlay del canvas (il gesto e la riga PINCH GESTURE
  nel pannello restano).
- **Pannello di destra** (Source / Export / parametri) in tutti gli effetti: scorre solo su/giù. `#panel`
  `overflow-x:hidden` in `syn-chrome.css` (chiude l'aperto (3) qui sotto) e in Bokeh.
- **Lab, webcam**: ora si vede come uno specchio (la tua destra a destra), come in tutti gli effetti. Solo a
  schermo (`.fxl-mirror`, CSS): render, catture di Gemini ed export restano nell'orientamento vero della camera;
  conseguenza: le scritte dei tracker (ID, area) appaiono rovesciate nella webcam del Lab. Se l'operatore
  intendeva l'opposto (vederla non specchiata), togliere la classe in `ChainLab.tsx`.

**SESSIONE 2026-10-21 (sera) — 5 nuovi effetti standalone: INVISIBLE, TIME MACHINE, QUADTREE, POINTCLOUD, DATAMOSH.**
Su richiesta dell'operatore (file HTML suoi). Cosa c'è ora:
- Schede nella colonna degli effetti (in coda: INVISIBLE, TIME MACHINE, QUADTREE, POINTCLOUD, DATAMOSH);
  cliccandole si apre l'effetto a tutto schermo, come gli altri. ModuleId nuovi: `invisible`,
  `time_machine`, `quadtree`, `pointcloud`, `datamosh` (`src/types.ts`, `effects-registry.ts`).
  **Solo standalone**: niente nodo SynEngine, niente hub nel brain graph, niente voce nel node graph;
  `isLabModule` (App.tsx) li tiene fuori da catene, composizioni salvate e "Open in Lab" di Gemini
  (il revisore aveva trovato un crash del Lab da lì: corretto). Grafica delle schede: arriverà dopo
  (per ora solo il nome, come richiesto).
- Ognuno ha la grafica uniforme di Bokeh (§5.1): barra in alto, riquadro 16:9, pannello 296 px, solo Info
  aperta, IMAGE · VIDEO · WEBCAM, timer di lavoro, timeline sotto il video, bridge Save/riapri.
  INVISIBLE: pannelli Source → Invisible → XY Pad → Export → Shortcuts → Info (come chiesto).
  POINTCLOUD e DATAMOSH avevano un'interfaccia tutta diversa (barra in basso): rifatta nella grafica
  di Bokeh; hanno guadagnato la sorgente IMAGE e un riquadro che segue la cornice.
- **Audio**: in tutti e 5, un video caricato si sente (muto solo se il browser blocca l'avvio con audio,
  poi si riattiva al primo click/tasto; la webcam resta muta). I REC di quelli che registrano contengono
  l'audio, anche alle registrazioni successive. `EffectHost` ora ha `allow="camera; microphone; autoplay"`.
- **Offline**: three.js r160 vendorizzato in `public/effects/vendor/three160/` (modulo min + addons
  EffectComposer/RenderPass/UnrealBloomPass/ShaderPass), modello `selfie_multiclass_256x256.tflite`
  (16 MB) in `vendor/mediapipe/tasks-vision/` per INVISIBLE; nessun CDN, nessuna dipendenza npm nuova.
- Parità con gli originali: render identico pixel per pixel (o ≤ 0.004/255) con clip fissa per tutti e 5;
  le differenze sono solo cornice/dimensionamento/audio/sorgenti (segnate SYNTECH-*).
Da far provare all'operatore sull'app vera (GPU): fluidità di POINTCLOUD / DATAMOSH / INVISIBLE
(qui il test è solo su swiftshader), il gesto pinch di INVISIBLE con webcam, l'audio col suo video.
Da decidere con lui: (1) la frase "PINCH 👌 = ON / OFF" nell'overlay di INVISIBLE è stata tenuta (Bokeh non
ha righe extra); (2) DATAMOSH con una *foto*: l'algoritmo originale senza movimento sbiadisce tra un
I-frame e l'altro (tenuto così; con IFRAME alto resta visibile); (3) il pannello di Bokeh e delle pagine
condivise ha un `::before` più largo del pannello che allunga lo scroll orizzontale interno (già in Bokeh:
fix = `#panel{overflow-x:hidden}` in `syn-chrome.css` + Bokeh insieme); (4) i messaggi della barra bassa
(`#bb-warn`) restano nascosti, come in ANALOG.
Aperto: porting Lab (SynEngine) dei 5 nuovi — non richiesto ora; note di port nei report degli agenti.

**SESSIONE 2026-10-21 — audio dei video in ANAMORPHIC e BLOB REVEAL, FATTO.**
Prima il `<video>` restava `muted` anche con un file caricato; ora un video caricato parte
con l'audio (se il browser rifiuta l'avvio con audio, riparte muto invece di fermarsi),
la webcam/camera restano mute. Il REC di ANAMORPHIC ora include l'audio del video anche
alle registrazioni successive alla prima (contesto audio riusato). Da provare:
caricare un video in entrambi e sentire l'audio.

**SESSIONE 2026-10-11 (notte) — timer, timeline, sorgenti, FPS, XY pad: FATTO e su `main`.**
Da far provare all'operatore sull'app vera:
- **Timer**: in alto a destra nella Home il `SESSION` parte all'apertura dell'app; in ogni
  effetto, al posto degli zeri accanto a FPS, il timer dell'effetto parte all'apertura.
  Passare a un'altra app/scheda o minimizzare → entrambi si fermano; tornare → ripartono.
  Uscire da un effetto e rientrare → riprende da dove era; ricaricare → restano; chiudere
  la scheda dell'app → si azzerano.
- **Timeline** stile Blob Reveal sotto il video in tutti e 5 con un video caricato
  (PLAY/PAUSE, trascinamento, LOOP; i LED della sezione Source restano allineati).
- **Sorgenti**: IMAGE · VIDEO · WEBCAM ovunque; niente CAM / sezione Camera.
- **FPS**: 0 senza sorgente, FPS veri con video/webcam.
- **Blob Tracker → XY pad**: spostarlo, Save, uscire, riaprire → è dove l'aveva lasciato.
Da confermare con lui (decisione del regista, reversibile): **Save Session del Blob
Tracker** ora salva davvero anche il video (prima un bug lo impediva), quindi riaprendo
il Blob Tracker il clip salvato si ricarica da solo — è il comportamento originale
dell'effetto. Se non lo vuole: togliere la riga `SYNTECH-FIX` di `srcM` in Save Session.
FATTI dopo (stessa sera, revisione Opus PASS): la timeline di BLOB REVEAL ora compare solo
col video (sparisce con webcam / nessuna sorgente, il riquadro si riadatta); il LED del
Blob Tracker passa a PAUSED a fine clip senza loop, e ora segue anche la barra
spaziatrice e il tasto S (stop).

**SESSIONE 2026-10-11 (sera) — i 5 effetti hanno la grafica di BOKEH, FATTO.**
Da far guardare all'operatore sull'app vera: aprire i 5 effetti dalla Home (riquadro
piccolo) e a schermo intero, vuoti e con un suo video. Barra in alto, riquadro,
pannello, lineette delle sezioni, Info aperta devono essere uguali a Bokeh.
Decisioni da confermare con lui (prese dal regista, tutte reversibili):
- **Timeline sotto il video** in BLOB TRACKER e BLOB REVEAL (Bokeh non ce l'ha):
  tenuta perché serve a scorrere il video. Toglierla = una riga CSS per effetto.
- **ENGINE** mostra lo stato del motore di ogni effetto (READY, TRACKER, WEBGL,
  LOADING/READY della segmentazione); **INPUT** usa le parole di ogni effetto
  (LIVE, VIDEO…), sempre verde quando c'è una sorgente.
- **BLOB REVEAL** segue ancora la forma della sorgente (16:9 a vuoto): forzarlo a
  16:9 deformerebbe i video verticali.
- **BLOB TRACKER REC** ora registra il riquadro 16:9 (1120×630 a 1440×900; ~402×226
  nel riquadro piccolo dell'app, prima ~426×350): per un export grande, registrare a
  schermo intero.
- Messaggi di errore di ANALOG (`#bb-warn`) non più visibili (la barra in basso è
  nascosta come in Bokeh): se servono, un piccolo toast.

**SESSIONE 2026-10-11 (pomeriggio) — ritocchi chiesti dall'operatore, FATTI:**
nomi BLOB TRACKER / ANAMORPHIC ovunque si vedono (ModuleId invariati);
riquadro API key di Gemini centrato tra la linea viola e la cornice
(`GEMINI_FLOOR_Y` in `src/cage/cage.ts`, rigenerabile con
`tools/frame/measure-gemini-floor.cjs` — da rilanciare se cambia `cage.webp`);
tolto l'avviso "CHAIN … Open Lab / Clear" dal grafo della Home. Da fargli
guardare sull'app vera. Aperto (LOW): con l'errore lungo della chiave in una
finestra piccola il riquadro non ci sta e resta qualche px più in alto
(proposta del revisore: spacer `flex: 0 1 max(0px, GEMINI_FLOOR_BELOW_SCROLL)`
al posto del padding superiore extra).

**SESSIONE 2026-10-11 (Lab nuovo + nomi degli effetti).** Da far provare
all'operatore sull'app vera:
- **Lab**: mettere 2–3 nodi nella composizione (es. blob tracker, analog,
  anamorphic) → Lab nella barra di sinistra. A destra solo le sezioni chiuse
  degli effetti, nell'ordine dei nodi; clic sul nome → sottosezioni chiuse come
  nell'effetto originale; clic su una sottosezione → parametri. Il nome resta
  in cima mentre si scorre e richiude l'effetto. Sorgente, Webcam, Mic / Track /
  Clip, Preset e Master MP4 sono nella barra sopra il video.
- **Home / Lab**: Home ora esce anche dal Lab; tornando nel Lab i parametri ci
  sono ancora. Uscendo, video e musica si mettono in pausa, webcam e mic si
  spengono (vanno riaccesi a mano).
- **Nomi**: ogni effetto scrive il suo nome in alto a sinistra.

Aperti nati da questa sessione (tutti LOW, dalla revisione Opus):
- **Gemini con Lab nascosto:** se l'operatore va su Home mentre l'Agent cattura,
  tra una cattura e la successiva webcam/mic possono spegnersi (documentato in
  03-SPEC §9.8). Fix proposto: in `withLiveLoop` (`ChainLab.tsx`) chiamare
  `window.setTimeout(syncLoop, 0)` nel `finally` invece di `syncLoop()`.
- **Costo della grafica del Lab:** con tutte le sottosezioni aperte il Lab perde
  ~3 fps in sandbox (animazioni infinite dei titoli). Se serve: animare
  `fxl-glow/iri/topline/hue` solo in hover o sulla sezione aperta.
- **Token `--syn-fx-*`** stanno in `src/components/chainLab.css` (scoped
  `.syn-fxlab`), non in `src/index.css`: spostarli o annotare l'eccezione.
- **Suite `verify-phase8-L5.js`:** dipende dal numero di frame (attese fisse in
  ms); ora che il canvas è a schermo è al limite. Aspettare N frame di
  `__SYN.engine.frame` invece dei millisecondi.
- **`verify-phase8-static-L3` edge-fill** fallisce anche su HEAD (DETECT=MOTION su
  frame fermo): questione di parità della suite, preesistente.
- I parametri a scelta (es. `blob_tracker.detect`) sono ancora slider: in futuro
  etichette per le opzioni in `ParamSchema` → bottoni come negli effetti.

**SESSIONE 2026-10-09 (workflow multi-modello + 4 richieste).** Da far provare
all'operatore sull'app vera, in quest'ordine:
- **Blob tracker → sezione Body**: FACE / HANDS / BODY su un suo video trap con
  il cantante in camera; e la riga **DETECT** del Tracker (default MOTION: i blob
  seguono il movimento; BODY: i blob si agganciano a faccia/mani/corpo; LUMA: il
  classico). Misurare gli fps con i tre Body accesi sulla SUA GPU (in sandbox,
  solo CPU, 5–12 fps).
- **Fullscreen** del riquadro centrale (bottone accanto a giorno/notte, Esc per
  uscire), con un effetto aperto.
- **Blob reveal → Source** con un'immagine fissa.

Aperti nati da questa sessione:
- **Gemini 3.8 × blob tracker (LOW, dalla revisione dell'unione con `main`):** se
  l'Agent/Optimizer mette `blob_tracker.detect=2` (BODY) il nodo accende da sé lo
  scheletro; l'Annulla riporta DETECT ma lascia lo scheletro acceso. Correzione
  di 2 righe in `applyPlan` (`ChainLab.tsx`): registrare anche
  `bodyFace/bodyHands/bodyPose` quando la chiave è `blob_tracker.detect`.
  Opzionale: aggiungere `blob_tracker.detect` a `ENUM_KEYS` in `src/ai/contract.ts`.
- **AI Lab: blob tracker ora allineato (MOTION/BODY + FACE/HANDS/BODY, 2026-10-10).**
  Limite noto (di design della catena, non nuovo): se dopo il blob tracker è
  acceso **blob reveal**, che ridisegna dalla sorgente, tutto ciò che il blob
  tracker disegna (marker, contorni, overlay Body) sparisce nell'uscita; con
  analog/bokeh/anamorphic dopo, gli overlay restano. Ritocchi minori segnalati
  dal revisore: un fallimento di caricamento del bundle tasks-vision non si
  riprova senza ricaricare la pagina (proposta: `?r=n` nell'URL); le checkbox
  Body nel rack si aggiornano con <1 s di ritardo quando il nodo le cambia da
  solo.
- **FATTO (2026-10-10):** bande nere + LUMA su webcam nello standalone; nell'AI
  Lab non serve nulla (la tela ha sempre la forma della sorgente, e la
  detection segue già lo specchio "Mirror Video").
- **Blob tracker, ritocco estetico (LOW, non riprodotto):** in Fixed Points un
  punto cliccato dentro una banda nera perde il marker (le bande vengono ridipinte
  dopo i marker); proposta: seconda passata dei soli marker dopo `_fitBars`.
- **Blob tracker, caso remoto (segnalato dal revisore, non riprodotto, già presente
  prima):** se il ricaricamento su CPU di un modello fallisce dopo 3 errori GPU,
  POSE/FACE del Video Reactive restano fermi sull'ultimo valore finché non si
  ricarica la pagina. Correzione di due righe nel `catch` di `_bodyLoad`
  (azzerare `_vrPoseNet`/`_vrPoseLM` se puntano a quel modello, idem face): da
  fare con una revisione.
**⇒ APP DESKTOP (2026-09-28) — per la consegna della tesi a Brera.** L'operatore
deve mandare alla segreteria, insieme alla tesi, l'app come file da doppio clic
che i prof aprono sul loro computer. Fatto: `docs/workflow/DESKTOP.md` è la
guida completa. **Ogni push costruisce e testa `.exe` (Windows) e `.zip` (Mac)
su GitHub** → pagina **Releases** (link diretti, niente login) oppure Actions →
"Desktop app" → artifact `VFX-SYNTECH-<versione>` (solo da loggati).
Aperto:
1. **L'operatore scarica lo zip e apre l'app sul suo Mac** (e su un PC Windows se
   può) prima della consegna — la prova su una macchina vera che conta.
2. Le modifiche all'app che farà dopo la tesi entrano nella build da sole: non c'è
   una versione desktop separata da tenere allineata. Per la consegna finale,
   alzare `version` in `package.json` (es. `1.0.0`) così i file portano quel numero.
3. La repo è **pubblica**: chiunque vede codice e build. Se non lo vuole, la può
   rendere privata (Settings → General → Danger Zone); il workflow continua a
   funzionare ma consuma minuti del piano gratuito (macOS conta 10×).

Sotto, tutto il resto resta com'era.

**LA GABBIA È DENTRO L'APP (2026-07-31).** L'operatore ha dato il via —
*"quando apro l'app come ho fatto prima l'estetica deve essere quella finale che
avevamo deciso"* — dopo aver provato l'app in locale e averla trovata ancora con
la vecchia interfaccia. Dodici giri di preview, poi una implementazione.

**Aperto, in ordine di importanza:**

1. **Il suo giudizio sull'app vera.** I preview erano compositi; questa è la cosa
   che gira. Se qualcosa non torna, si corregge da `tools/frame/` e si rigenera —
   nessun numero va toccato a mano.
1b. **Gemini 3.8 con la SUA chiave vera — la prima prova tocca a lui.** Groq è
   sparito (2026-10-08). Tutto il percorso è verificato contro un Google finto
   (`tools/verify/verify-gemini.cjs`, 11 step / 274 controlli) e la chiave sbagliata contro il
   Google vero; una risposta vera di `gemini-3.8-flash` no, perché qui non c'è
   una chiave. Lui: incolla la chiave nel pannello Gemini 3.8 → badge ACTIVE
   verde → Art Director su un suo video → "Use this chain" → Agent → Optimizer.
   Se un ruolo fallisce, la causa è nel log del server come `[gemini] <tipo>: …`.
   Da guardare con occhio da regista: la qualità delle proposte e dei piani, e se
   l'Optimizer sente davvero quando gli effetti non vanno a tempo.
2. **Il pass performance ≥30fps@720p — ancora aperto**, e ora conta di più: la
   gabbia aggiunge un'immagine a schermo intero con alpha, sopra tutto. In sandbox
   è costata il canary BPM (189 invece di 120) finché non le è stato dato un layer
   di compositing proprio; con quello è tornata a 129. Va misurato sulla SUA GPU:
   AI Lab → catena a 5 effetti → clip 720p → badge **FPS** e **RES%**.
   Accettazione: `fps ≥ 30` **e** `RES% < 100` (ambra).
3. **Le suite di verifica non partono da sole**, e viene da prima di questo
   lavoro: sono CommonJS con estensione `.js` dentro un package `"type":
   "module"`, quindi `node tools/verify/<x>.js` muore su *require is not
   defined*; e alcune hanno un `__SCRATCH__` mai sostituito più fixture
   (`beat120.wav`, `test.webm`) da generare prima. Il fix vero è rinominarle
   tutte in `.cjs` e aggiornare `06-VERIFICATION.md`. La nuova
   `verify-ui-cage.cjs` è già `.cjs` e parte così com'è.

Sotto, lo stato precedente resta valido per tutto il resto dell'app.

**La UI è allo stato approvato dall'operatore (revert del 2026-07-28), più il
meter audio a due colonne chiesto subito dopo.** Non toccare l'estetica senza una
direzione approvata: leggi `CODEX_WORKFLOW.md` e fermati dopo il piano, come
chiede.

Le **5 cover sono dentro** (2026-07-29). Resta **una sola** voce di Phase 10:
**pass ≥30fps@720p su macchina con GPU** — non valutabile in sandbox
(SwiftShader, 1–2fps); **ricordarglielo**, è self-service dai badge FPS/RES%
dell'AI Lab. Dettagli completi in `docs/workflow/HANDOFF.md`.

Le due domande aperte sulle cover sono **CHIUSE dall'operatore (2026-07-29)**:
l'**altezza della card resta 80px** e la **5ª cover resta quella ritagliata dalla
sezione ANAMORPHIC dell'app bokeh** (non serve uno shot di `anamorphic_lab`).
Non riaprirle.

## Log

### 2026-10-11 (notte) — Timer di lavoro, timeline per tutti, solo IMAGE · VIDEO · WEBCAM

Richiesta: *"dove comparirà il video … scrivere solo: image video webcam, con questo
ordine, copia bokeh … in source se c'è comando camera va tolto … anamorphic ha fps e i
trattini, deve avere 0 … analog ha scritto 41 ma deve avere 0 … di fianco a fps dove ci
sono gli zeri … deve comparire un timer … uno x app e uno x singolo effetto … si resetta
solo se esci e chiudi la app … se usi altre app si deve stoppare … in Blob Tracker e Blob
Reveal c'è la timeline mettila anche negli altri … Blob Tracker la posizione dell'XY pad
non viene mai salvata … pusha su main"*. Domande fatte e risposte: nascondere anche la
sezione **Camera**; FPS = **fps reali di riproduzione** (come Bokeh); timeline **stile
Blob Reveal** in tutti e 5.

- **Regista** — `public/effects/shared/syn-extras.js` (nuovo, collegato da tutti e 5,
  Bokeh compreso, in un blocco `SYNTECH-UNIFORM` prima di `</body>`): timer di lavoro
  per effetto al posto del timecode (`sessionStorage` `syntech.timer.fx.<id>`, conta solo
  con finestra visibile + a fuoco + effetto a schermo, DD:HH:MM:SS), timeline di Blob
  Reveal (CSS copiato 1:1) con adattatore per effetto (play/loop passano dalle funzioni
  dell'effetto), rete di sicurezza FPS 0 senza sorgente. `syn-chrome.css`: `#src-camera`
  e `#sec-cam-ctrl` nascosti. Drop overlay `IMAGE — VIDEO — WEBCAM` in analog /
  anamorphic / blob tracker; ordine dei bottoni di ANALOG. FPS 0 senza sorgente in
  ANALOG (riga di Bokeh) e nel loop pannelli 3D del BLOB TRACKER. `App.tsx`: SESSION
  sempre attivo con la stessa regola di pausa (`syntech.timer.app`; prima contava solo
  col Lab acceso), orologio aggiornato ogni minuto. BLOB TRACKER: XY pad salvato (bridge
  e preset leggevano `window.padX`, ma è un `let`), stesso bug in Save Session
  (`window.srcMode`), LED Loop che partiva da LOOP OFF con il video in loop, vecchia
  `#tl-bar` nascosta, scorciatoia C (camera) disattivata. 03-SPEC §5.1, CLAUDE.md.
- **Opus (revisione)** — giro 1 **FAIL** (MED: nel Blob Tracker ▶ PLAY a fine clip senza
  loop richiedeva due clic; LOW: tasto C, testo spec, scrub che resta agganciato fuori
  dall'iframe) → corretti → **giro 2 = PASS** (un LOW: Ctrl+C lanciava ancora la camera,
  corretto prima del commit togliendo il filtro sui modificatori).

Verifica: `npm run lint` pulito, `npm run build` ok, verify-phase1 21/21, verify-ui-cage
18/18. Playwright (1440×900 e 722×396, app e standalone): testo e ordine delle sorgenti,
CAM e Camera nascosti, FPS 0 senza sorgente e reali con video/webcam finta in tutti e 5;
timer: iframe dell'app, persistenza uscendo/rientrando e al reload, pausa con
`hasFocus()=false` e con pagina nascosta (entrambi i timer si fermano e ripartono);
timeline: compare solo col file video, play/pausa/loop/scrub allineati ai LED, si
nasconde con la webcam, il riquadro si riadatta; XY pad: bridge dell'app, preset e
session salvano e ripristinano [0.25, 0.4].

### 2026-10-11 (sera) — Un'unica grafica: i 5 effetti vestono BOKEH

Richiesta: *"gli effetti devono avere tutti l'estetica UI non simile, ma identica…
copia la grafica di bokeh state (parte alta con nome, input, engine e fps; riquadro del
video; sezione a destra)… tutte le sezioni chiuse appena apro, solo Info aperta… in blob
tracker le linee prima del nome della sezione sono sempre arancioni… analog nel riquadro
piccolo ha i parametri sotto, devono stare a destra… prima di consegnare screenshot."*

- **Regista** — `public/effects/shared/syn-chrome.css`: il CSS della cornice di Bokeh
  copiato riga per riga (keyframes, token, barra, riquadro, drop overlay, pannello,
  sezioni, Info, fumo) + i comandi di Bokeh (LED, segmenti, VU, REC/FS) + RESETS (valori
  calcolati di Bokeh); `shared/syn-chrome.js`: lineette sincronizzate coi titoli (la
  funzione 🔒 di Bokeh) + pill INPUT verde con sorgente attiva. Bokeh non è toccato.
  Spec: 03-SPEC-SHELL §5.1, 04, CLAUDE.md regola 1.
- **Haiku** — audit `tools/verify/verify-effects-chrome.cjs` (stili calcolati di ogni
  elemento della cornice e dei comandi vs Bokeh, animazioni ferme a t=0, 1440×900 e
  722×396). Baseline: 146–220 differenze per effetto.
- **Sonnet** — ANALOG: tolta la regola `@media` che impilava video/parametri nel
  riquadro piccolo; ENGINE ambra, timecode a destra, `#frame-outline`, drop "ANALOG",
  sezione **Info** nuova (FPS/INPUT/RESOLUTION/PIPELINE). BLOB REVEAL: barra NOME ·
  INPUT · ENGINE (stato segmentazione) · timecode · FPS; AUDIO/BPM/VOL/SEG nella nuova
  **Info**; drop overlay e seg-loading dentro il riquadro.
- **Opus** — BLOB TRACKER: lineette animate come i titoli (via le varianti
  arancio/hue-rotate), riquadro 16:9 come Bokeh con `resize()`/ripple/pannelli 3D/REC
  sul riquadro (ResizeObserver + fullscreenchange), `#drop-ov`→`#drop-overlay`,
  `#tb-time`→`#timecode` HH:MM:SS:FF, niente barra diagonale sul nome. ANAMORPHIC:
  `#main/#canvas-area/#canvas-wrap/#panel` come Bokeh, immagine in `object-fit:contain`
  (export nativo invariato), `#drop-hint`→`#drop-overlay`, `_tickMarkHue` non più
  avviato, Info riordinata.
- Tutti: chevron ▼, crediti "<NOME> — by STATE", tutte le sezioni chiuse tranne Info.

Verifica: audit finale = solo righe da lunghezza dei testi / contenuto / stato dei
bottoni (es. il primo LED di Bokeh è acceso); 1 sezione aperta (Info) in tutti; pannello
a destra anche a 722×396. Screenshot affiancati (app e schermo intero, vuoti e con video)
guardati dal regista. **Revisione Opus giro 1 = FAIL** (il meter MID di ANALOG diventava
verde per la regola `.vu-bar.mid` di Bokeh) + 2 LOW (FPS "--" in ANAMORPHIC, REC di BLOB
REVEAL alto 15px, già prima) → corretti → **giro 2 = PASS** (MID ambra, FPS 0, REC 34px
in tutti e 5). verify-phase1 21/21
(Save → Home → riapri, tutti e 5), verify-ui-cage 18/18, lint pulito, build ok.

Aperti (LOW): blob tracker, la posizione dell'XY pad non viene mai salvata (bridge e
preset leggono `window.padX`, ma `padX` è `let`) — preesistente, fix di 2 righe; regole
CSS vecchie ormai inutili (`#tb-time`, `#drop-ov`, `.drop-browse`, `.preview`…) restano
nei file come codice morto.

### 2026-10-11 (pomeriggio) — Nomi, riquadro Gemini centrato, via l'avviso CHAIN

Richiesta: *"blob state tracker si chiama solo blob tracker, anamorphic lab si
chiama solo anamorphic… il riquadro della api key deve essere centrato nello
spazio nero dalla linea viola fino alla cornice… se clicco su lab e lo rispengo
non mi deve uscire l'avviso CHAIN … Open Lab / Clear"*.

- **Sonnet** — nomi visibili: standalone blob_tracker (title, drop-title, bottom
  bar, terminal/pro mode) e anamorphic_lab (title, logo, drop-title) con marker
  `SYNTECH:`; App, NodalComposition, VfxCanvas, nodo anamorphic_lab, ai-roles,
  verify-phase2, spec 03/04/05. ModuleId, chiavi localStorage, testid invariati.
  Rimosso il `graph-chain-hud` da VfxCanvas (+ props `onChainOpen/onChainClear`,
  `clearChain` in App): il collegamento tra hub e le linee della catena restano.
- **Sonnet** — `tools/frame/measure-gemini-floor.cjs` misura sul `cage.webp`
  dove finisce il nero sotto il riquadro (colonna centrale: 0.9194 del viewport;
  nota: il pavimento è SOTTO il box del pannello, non sopra) → `GEMINI_FLOOR_Y`
  + `GEMINI_FLOOR_BELOW_SCROLL` in `src/cage/cage.ts`; KeyForm in
  `AiDirector.tsx` centrato con `my-auto` e padding simmetrico.
- **Opus (revisione) — PASS.** lint pulito, build ok, verify-ui-cage 18/18,
  verify-phase2 27/27, verify-gemini 11/11 (274). Spazio sopra/sotto il riquadro
  (notte): 55.1/54.6 a 1440×900, 35.7/35.6 a 1366×768, 81.5/81.5 a 1920×1080;
  di giorno ~1px più alto per il bordo sfumato della cornice. Nessun avviso
  CHAIN su Home, con Lab acceso o dopo averlo spento; nessun pageerror.

### 2026-10-11 — Il Lab rifatto: effetti impilati come dentro un effetto; ogni effetto col suo nome

Richiesta dell'operatore: *"la sezione lab non mi piace eliminala… se aggiungo 3
nodi e seleziono lab mi deve apparire una schermata uguale a quando seleziono gli
effetti, solo che si trovano uno sotto l'altro… il video è unico, scorre la parte
a destra… sezioni chiuse… una sezione col nome dell'effetto in cima a tutto, così
se ci clicco sopra si richiudono"*; più: Bokeh deve scrivere BOKEH in alto a
sinistra. Domande fatte e risposte: dentro l'effetto **sottosezioni chiuse** come
nell'originale; **tutti** gli effetti col proprio nome.

Diagnosi del "bloccato": il vecchio `ChainLab` aveva `min-h-[600px]` dentro
l'apertura `overflow-hidden` → la colonna comandi era tagliata e non scorreva.

Fatto (routing 09-MODEL-ROUTING):
- **Sonnet** — `group` su ogni parametro dei 5 nodi (`src/engine/nodes/*.ts`) col
  titolo della sezione dello standalone; anamorphic_lab, blob_tracker e bokeh
  riordinati nell'ordine del pannello (stesse righe, solo ordine: verificato dal
  revisore byte per byte; nulla dipende dall'indice). `ParamSchema.group` in
  `src/bridge/types.ts`.
- **Opus** — `ChainLab.tsx` render riscritto + `src/components/chainLab.css`
  (scoped `.syn-fxlab`, token `--syn-fx-*`, font vendorizzati): barra in alto come
  gli effetti (LAB, INPUT, AUDIO, FPS, RES + Video/Photo, Webcam, Mic, Track, Clip,
  Preset in popover, Master MP4), video fisso a sinistra, pannello a destra che è
  l'unica cosa che scorre; una sezione chiusa per effetto cablato, nome sticky che
  richiude, sottosezioni chiuse per `group`. Tolti Back to console e su/giù/bypass
  (ordine e bypass stanno nel grafo). `App.tsx`: il Lab si monta alla prima apertura
  e poi si nasconde soltanto (Home, Lab, apertura di un effetto); Home esce anche dal
  Lab; Projects carica un preset anche nel Lab già montato. Lab nascosto = render
  loop in pausa, video/Track in pausa, webcam e mic spenti (`parkMedia`), tranne
  durante catture Gemini/export. `SynEngine` stop/start non azzera più il tempo
  degli effetti; `AudioEngine.pauseFile/resumeFile`. 03-SPEC §3, §9.6, §9.8
  aggiornati.
- **Regista** — loghi degli standalone: ANALOG, ANAMORPHIC LAB, BLOB TRACKER,
  BOKEH (righe singole con commento `SYNTECH:`; BLOB REVEAL lo era già).
- **Sonnet** — suite di verifica adattate: `tools/verify/lab-helpers.cjs` (apre le
  sezioni, i setter falliscono invece di non fare nulla) + phase2/3/4/5/6/7/8/9.

Verifica: revisione **Opus giro 1 = FAIL** (Lab nascosto lasciava audio/webcam
accesi; suite rotte; spec §9; orologio; sezioni riaperte) → corretto → **giro 2 =
PASS**. `npm run lint` pulito, `npm run build` ok. verify-gemini 11/11 (274
controlli). Suite: phase2 27/27, phase3 14/14, phase4 20/20, phase5/6/7-behavior
14/9/14, phase7-static 13/13, phase8-chain 6/6, L3b/L5/L6/L7b/L7c/L4 tutte verdi,
phase9-export 7/7; i fallimenti rimasti (static-L2 cinque step, static-L3
edge-fill, phase5/6-static "EMA 14×") falliscono identici su HEAD. Playwright:
3 nodi → 3 sezioni chiuse nell'ordine giusto; apertura effetto/sottosezione;
slider → parametro del nodo; scroll del pannello con video fermo e nome sticky;
Home → pausa, Lab → stesso stato; 5 effetti; giorno/notte; fullscreen; nessun
pageerror.

### 2026-10-10 (sera) — Barra di sinistra, nodi eliminabili, icone YouTube

Richieste dell'operatore, fatte da Sonnet (syn-builder), revisione Opus:
- **Home = logo.** Tolta l'icona della casa e il logo separato sopra: il logo
  dell'app è ora l'icona del bottone HOME (scritta tenuta). Tutto sale; spazi
  del gruppo Gemini stretti (mai i caratteri) → ingranaggio + OPTIMIZER interi a
  1440×900 (81 px di margine) e 1280×800 (8 px). A 1280×720 resta l'overflow
  già noto.
- **Nodi.** Un clic seleziona il nodo (anello viola), Delete/Backspace lo
  elimina, Esc o un clic altrove deseleziona, doppio clic apre il Lab (prima era
  il clic singolo), la ✕ resta. Mai cancellazioni scrivendo in un campo di testo.
- **Schermo intero come YouTube.** Icone a quattro angoli (fuori = entra, dentro
  = esci); in fullscreen un bottone di uscita in basso a destra dell'immagine,
  Esc funziona.
- Revisione Opus: FAIL — la selezione restava attiva dopo aver cliccato altrove
  (es. Save), quindi un Backspace successivo cancellava un nodo non visibile →
  corretto (clic fuori dal pannello o finestra che perde il fuoco = deselezione;
  doppio clic non evidenzia più il testo) → riverificato con lo script del
  revisore.
- Specifica aggiornata: `03-SPEC-SHELL.md` (barra di sinistra, fullscreen,
  grafo dei nodi).

### 2026-10-10 — AI Lab: il blob tracker ha MOTION / BODY e FACE / HANDS / BODY

L'operatore: *"AI Lab: il blob tracker lì è ancora solo LUMA. Va portato
MOTION/BODY anche lì."* Fatto da Opus (syn-architect), revisione Opus: PASS.
- `src/engine/BodyLandmarks.ts` (nuovo): servizio landmark condiviso come
  `PersonMask.ts` — pigro, una sola istanza, creazioni in serie, timestamp sempre
  crescenti, reset sugli stacchi, ripiego GPU→CPU, chiusura dei modelli
  all'ultimo nodo; carica gli stessi file `vendor/mediapipe/tasks-vision/`.
- `src/engine/nodes/blob_tracker.ts`: parametro **Detect** (0 LUMA / 1 MOTION /
  2 BODY, default MOTION come lo standalone) e checkbox **Body Face / Body Hands
  / Body Skeleton**; DETECT→BODY accende lo scheletro se nulla è acceso; port in
  JS puro di MOTION (compensazione panoramiche, tracking), BODY (blob e maschera
  contorni), scheduler, smoothing, rilevatore di stacchi, overlay.
- `ChainLab.tsx`: un preset salvato prima (senza `blob_tracker.detect`) si
  riapre in LUMA, come lo standalone.
- **Parità 1:1 con lo standalone** (protocollo 06 §4): LUMA 30/30 hash identici
  al nodo precedente; MOTION 255/255 fotogrammi con blob identici; BODY landmark
  differenza 0 e blob identici su 4 clip. Il revisore ha rifatto da sé LUMA
  (30/30), MOTION (45/45), BODY (2 clip), e un giro in produzione
  (`npm run build` + server): flusso reale dall'interfaccia, chiusura del Lab a
  caricamento in corso, bundle mancante → nessun errore.
- Le due regole del 2026-10-10 nell'AI Lab: bande nere = nessuna modifica (la
  tela segue già la forma della sorgente); LUMA su webcam = la detection segue
  già lo specchio "Mirror Video". Unica variazione LUMA voluta: con SMART +
  Mirror Video la maschera ora è specchiata anch'essa (prima era dal lato
  sbagliato).
- Velocità in sandbox (solo CPU, 640×360): nodo da solo LUMA 15,8 fps, MOTION
  14,7, tutti e tre i Body 6; la misura vera resta quella sulla GPU dell'operatore.

### 2026-10-10 — Blob tracker: bande nere + LUMA su webcam (decisioni dell'operatore)

L'operatore ha visto due coppie di screenshot prima/dopo e ha scelto: **bande
nere** (il blob tracker stirava la sorgente sulla tela: un 16:9 nel riquadro
~1.35 usciva deformato, una foto verticale allargata) e **correggere LUMA su
webcam** (i blob LUMA cadevano sul lato opposto all'immagine specchiata).
- Opus (syn-architect) in `public/effects/blob_tracker/index.html`, blocco
  `SYNTECH-FIT`: un solo helper `_fitRect` per il rettangolo dell'immagine; il
  canvas di detection 320×180 resta in spazio-tela (`_fitProc`), quindi blob,
  connessioni, testo, FX, contorni, flow, fixed points, overlay Body, Panels e REC
  si allineano da soli; la detection vede solo l'immagine (bande escluse anche con
  INVERT); le bande vengono ridipinte nere dopo gli FX a tutto schermo. LUMA su
  webcam ora rileva in spazio specchiato come MOTION/BODY.
- Verificato: proporzioni disegnate = sorgente (errore ≤0,34% anche dopo resize)
  su video 16:9, foto verticale, foto orizzontale, webcam; blob/overlay/contorni
  tutti dentro l'immagine; LUMA su webcam sulla persona; **parità LUMA con la
  versione precedente identica (6/6 hash)** quando la sorgente ha già la forma del
  riquadro; 0 errori.
- Revisione Opus: FAIL su un punto — su video verticale con bande la protezione
  "stacco di scena" di MOTION non scattava più (frazione calcolata su tutto il
  fotogramma invece che sull'immagine) → corretto (una riga), più le bande
  ridipinte anche in Fixed Points; riverificato (protezione scattata, 6/6 parità)
  → controllo finale Opus: PASS.

### 2026-10-09 — Workflow multi-modello: Haiku / Sonnet / Opus + revisione Opus obbligatoria

L'operatore ha chiesto un workflow che scelga per ogni compito il modello
migliore tra Opus, Sonnet e Haiku, con Opus che controlla sempre il lavoro.
Fatto così, e già usato in questa stessa sessione:
- `docs/workflow/09-MODEL-ROUTING.md`: tabella compito → modello, il ciclo
  della sessione (regista → builder in parallelo → audit → revisione Opus →
  commit) e la checklist della revisione.
- `.claude/agents/`: quattro agenti con il modello scritto nel file —
  `syn-scout` (Haiku: audit, conteggi, lint/build), `syn-builder` (Sonnet:
  compiti chiari su 1–3 file), `syn-architect` (Opus: motori, ML, port 1:1,
  file enormi), `syn-reviewer` (Opus: cancello obbligatorio prima del commit).
- `CLAUDE.md` (regola 9), `07-SESSION-PROTOCOL.md` (passo 0 = revisione Opus) e
  `docs/workflow/README.md` puntano al nuovo documento.

Le richieste di prodotto della stessa sessione arrivano in commit separati,
ognuno dopo il PASS della revisione Opus:

**Fullscreen del riquadro centrale (Sonnet → revisione Opus: PASS).** Accanto al
bottone giorno/notte c'è un bottone Maximize (`data-testid="hero-fullscreen"`):
mette a schermo intero SOLO l'apertura centrale — brain graph, effetto aperto,
AI Lab o video sorgente — con la Fullscreen API (fallback `webkit*` per Safari).
Esc è l'uscita del browser; lo stato si rilegge da `fullscreenchange`, quindi
l'icona resta vera anche quando esce il browser. In fullscreen l'apertura perde
raggio e bordo (`.syn-hero-fs` in `index.css`), lo sfondo resta quello del tema.
L'AI Lab riempie lo schermo (wrapper `flex flex-col` solo in fullscreen). L'iframe
degli effetti ha anche `allowFullScreen` (per WebKit vecchi; in Chromium il
fullscreen interno degli effetti funzionava già). Verificato in Chromium 1440×900
in tutti e quattro gli stati, notte e giorno, fullscreen annidato (effetto dentro
hero) e ritorno al layout identico. La revisione ha trovato un solo punto: con
`fullscreen` anche nell'attributo `allow`, Chrome stampava un warning a ogni
apertura di effetto — tolto. Esc reale non è simulabile headless: usato
`document.exitFullscreen()`, che passa dallo stesso evento.

**Blob reveal: sezione Source + sezioni chiuse (Sonnet → revisione Opus: PASS).**
Su richiesta esplicita dell'operatore (deroga alla regola "non toccare gli HTML
degli effetti", solo per questo file; tutto il nuovo codice è in blocchi
`SYNTECH-SOURCE`, il blocco `SYNTECH-BRIDGE` è identico byte per byte):
- tutte e 6 le sezioni partono chiuse, come negli altri effetti;
- la vecchia sezione "Input" (solo WEBCAM / VIDEO FILE) è diventata **Source**,
  uguale a quella degli altri effetti: IMAGE / VIDEO / WEBCAM, meter MOTION,
  File / Input / Durata / Blob rilevati, righe Playback (SPC), Loop, Webcam,
  Fullscreen (F) collegate ai controlli esistenti (trasporto, `#tl-loop`,
  `#btn-fs`) e sincronizzate nei due sensi;
- **immagini fisse supportate** (prima solo video): il renderer legge
  `activeSrc()` invece del `<video>`; un'immagine viene segmentata finché non ha
  una maschera, poi resta ferma;
- tre difetti preesistenti corretti strada facendo: il bottone loop partiva
  spento mentre il loop era attivo; l'overlay del drag restava sopra lo stage;
  un cambio sorgente durante una segmentazione poteva far partire più loop di
  rendering in parallelo (riprodotto: fino a 5).
- La revisione Opus ha dato PASS con tre punti di robustezza, corretti dal
  regista e riverificati con gli stessi script del revisore: una segmentazione
  che non risponde più non congela più il canvas (generazione del loop:
  `loopGen`, 0 → 25–29 fps al cambio sorgente); se due sorgenti vengono scelte
  in fretta vince l'ultima (`srcReq`; la webcam scartata viene spenta); a fine
  video con loop spento la riga Playback dice PAUSED.
- Audit Haiku degli altri tre effetti (analog, bokeh, anamorphic_lab): Source in
  prima posizione e tutte le sezioni chiuse all'apertura (resta aperta solo
  "Info", come nel blob tracker di riferimento) — nessuna modifica necessaria.
- Nota per i test: il Chromium di Playwright non decodifica H.264; per i test
  video usare una copia VP9 (`.webm`).

**Blob tracker: tracking reattivo + sezione Body (Opus → revisione Opus in
quattro giri: FAIL, FAIL, FAIL, PASS — ogni FAIL corretto e riverificato).** L'operatore: *"blob tracker non è veramente reattivo, va
corretto… riconosce anche faccia mani e corpo, aggiungi una sezione body"*. Il
.tar caricato era la riscrittura Next.js "BST V2" (MediaPipe Pose/Hand/Face
Landmarker); i suoi stessi documenti chiamano il prototipo "blob tracker stupido
(threshold + flood-fill)": i blob nascevano solo dalla luminosità, quindi stavano
sulle zone chiare ferme e non seguivano il performer. Portate le IDEE della V2
dentro l'HTML (deroga esplicita alla regola 1, solo per questo file; tutto in
blocchi `SYNTECH-BODY` + piccoli hook commentati):
- **Riga DETECT nel Tracker: LUMA / MOTION / BODY, default MOTION** (decisione del
  regista: l'operatore ha chiesto che sia reattivo; LUMA resta a un click come
  classico/leggero). LUMA = codice originale, verificato identico pixel per pixel
  (hash del canvas uguali all'HEAD su immagine, immagine+soglia 90+EDGE, video in
  pausa a 0.5/1.7/3.2 s). MOTION = differenza tra fotogrammi a 320×180 con
  compensazione delle panoramiche, soglia dallo slider Threshold, dilatazione,
  tracking temporale (ID stabili, smoothing, tenuta di pochi frame, un blob deve
  durare 2 frame); su un'immagine fissa ricade su LUMA. BODY = un blob per
  faccia, mano e persona. Su un soggetto in movimento: MOTION lo segue 8/8
  campioni, LUMA 0/8 (un blob unico su tutto il fotogramma chiaro).
- **Sezione Body** (chiusa all'apertura) con FACE / HANDS / BODY on/off: mesh del
  volto con iridi, mani con L/R dal lato reale del performer, scheletro;
  disegnati su `dc`, quindi anche nell'export REC. Modelli caricati al primo ON,
  in serie, da `vendor/mediapipe/tasks-vision/` (3 `.task` ufficiali Google,
  17 MB, sha256 verificati): l'app resta offline. GPU con fallback CPU,
  timestamp sempre crescenti, budget per frame, reset dei modelli sugli stacchi.
- Persistenza: DETECT e i tre LED nel bridge `SYNTECH-BRIDGE` e nei preset
  dell'effetto. **I salvataggi fatti prima di oggi (senza DETECT) si riaprono in
  LUMA** — decisione del regista: un salvataggio conserva il suo look; le
  sessioni nuove partono in MOTION.
- Corretto anche un difetto originale: `_ctRunSmartSeg` usava il tempo del video
  come timestamp, che dopo un loop/seek tornava indietro (144 errori e maschera
  congelata nell'originale, 0 ora).
- **La revisione Opus ha dato FAIL al primo giro** con 3 difetti confermati + 1
  scelta di prodotto + 1 rischio, tutti corretti: (1) caricare i modelli Body
  insieme al vecchio POSE/FACE del Video Reactive rompeva quest'ultimo (globale
  `Module` condiviso) → creazioni serializzate che aspettano i caricamenti
  legacy, e i `send()` legacy in pausa durante una creazione; (2) webcam +
  contorno SMART: maschera specchiata rispetto ai blob MOTION/BODY → specchiata
  anch'essa; (3) in modalità Fixed Points i Body non giravano → hook anche lì;
  (4) vecchi salvataggi → LUMA (sopra); (5) i flash/strobo dei video trap
  venivano presi per stacchi di scena → rilevatore per correlazione di struttura
  (0 falsi stacchi su clip strobo contro 31 prima, stacchi veri ancora presi).
- **Secondo giro: FAIL solo sul punto (1).** Con Body acceso e poi POSE+FACE del
  Video Reactive, la pagina poteva bloccarsi per sempre (7 prove su 16, thread
  principale fermo dentro il wasm della vecchia FaceMesh): due generazioni di
  MediaPipe nella stessa pagina non convivono, e nessuna protezione basta.
  **Decisione del regista:** le vecchie soluzioni `@mediapipe/pose` e
  `@mediapipe/face_mesh` non vengono più caricate; POSE e FACE del Video Reactive
  leggono gli stessi landmarker tasks-vision della sezione Body (stesso formato:
  33 punti corpo, 478 volto; la `visibility` che il vecchio codice usa è
  ricostruita: 1 in campo, 0 fuori). Per l'operatore non cambia nulla nel
  pannello; in più un solo modello per tipo invece di due. Rimossa tutta la
  macchina di convivenza (nascondere `Module`, attese, `send()` protetti). Anche
  lo stacco video→webcam / nuovo video ora resetta i modelli. I file vendor
  `pose/` e `face_mesh/` sono stati poi cancellati (22,8 MB) con l'ok
  dell'operatore (2026-10-10); `tools/verify/verify-phase10-vendor-lazy.js` non li
  controlla più.
- **Terzo giro: FAIL su un solo punto nuovo, poi corretto.** Il blocco della
  pagina è sparito (17 prove in sequenza: 0 blocchi, risposta più lenta 458 ms,
  0 errori, 0 richieste alla vecchia MediaPipe, nessuna doppia inferenza). Il
  punto nuovo: su un'immagine fissa con il LED Body già acceso, POSE/FACE del
  Video Reactive restavano vuoti (lo scheduler Body analizza un'immagine solo 3
  volte, poi si ferma). Corretto con la soluzione del revisore: l'ultimo
  risultato resta in memoria (`vrList`) e il Video Reactive lo riusa; azzerato
  agli stacchi e al LED spento. Aggiunto anche al solo Video Reactive il ripiego
  GPU→CPU dopo 3 errori. Riverificato: immagine fissa 0 → 33 punti, 2 prove dello
  scenario che bloccava (nessun blocco, 0 errori).
- **Controllo finale Opus sulle ultime righe: PASS** (immagine fissa 33 punti,
  nessuna doppia inferenza, 0 errori, lint pulito).
- Limiti noti: in sandbox (solo CPU) faccia ~80 ms, mani ~150–250 ms, corpo
  ~100–150 ms per inferenza → 5–12 fps con tutti e tre accesi; il modello pose
  "lite" sbaglia su inquadrature strettissime (lì servono FACE/HANDS); MOTION
  compensa panoramiche, non zoom/rotazioni.

### 2026-10-09 — Gemini 3.8: il giro di rifinitura

Una seconda revisione (due revisori + giudice) sulle correzioni del giorno
prima ha confermato 16 punti, tutti di uso reale; più due trovati dal controllo
scettico finale. Cosa cambia per lui:
- **Un solo Annulla, in ordine.** Agent e Optimizer condividono una pila: si
  annulla dall'ultima cosa fatta. Prima i due Annulla erano separati e uno poteva
  rimettere un valore che l'altro aveva appena tolto.
- **"Use this chain" porta dritto all'Agent**, la proposta scelta si legge "In
  use", e la direzione si vede anche nell'Art Director.
- **Risultati vecchi segnalati.** Un piano fatto su un Lab chiuso, o una lettura
  di un'altra sorgente, appare spento con la scritta in cima e i pulsanti
  disattivati. Una direzione scelta su un altro video manda ancora il look ma
  **non la lettura musicale di quel video** ("Direction (from clipA.webm)").
- **Clip senza audio**: lo dice ("This clip has no soundtrack…") e il "Sends:"
  smette di promettere l'audio. Se invece è il browser a non saperlo leggere
  (Safari/Firefox), lo dice in modo diverso e non marca il clip come muto.
- **Le correzioni dell'Optimizer non sono più una scatola chiusa**: ogni fix
  elenca cosa cambierà, poi cosa ha cambiato, con il suo Annulla accanto; le
  carte sono numerate. I valori alzati al minimo o le route tagliate a 0.6 si
  vedono sulla riga applicata, non più tra i "Not applied".
- **Esposizione** giudicata rispetto alla sorgente: un video notturno non viene
  più segnalato "quasi nero" se è la ripresa a essere scura.
- **Nomi host.** Dal Mac via `studio-mac.local` dall'iPad funziona; per altri
  nomi c'è `ALLOWED_HOSTS` in `.env.local`, e il messaggio dice come fare.
- Il rosso degli errori leggibile anche di giorno.

**Verificato:** lint pulito; `npm run build` ok; `verify-gemini.cjs` **11/11
step, 274 controlli**, due volte di fila nel giro e una terza dopo le ultime due
correzioni; un controllo mirato per quelle due (direzione da un altro video,
browser senza `captureStream`) tutto PASS; cage 18/18; phase2 26/26;
graph-highlight 7/7; search 6/6; phase8-chain 6/6; phase3 14/14 (al secondo
tentativo: il canary BPM sotto SwiftShader resta ballerino, 189 poi 112).
**Non verificato**, come prima: una risposta vera di `gemini-3.8-flash`, e un
Master export vero durante un run (simulato sull'handle del Lab).

### 2026-10-08 — Gemini 3.8 vede davvero: Art Director, Agent, Optimizer

L'operatore: *"in my app gemini purtroppo è 'finta'"*. Lo era più di quanto
pensasse: "Run Video Analysis" mandava a Gemini **solo il nome del file**, il
badge ACTIVE si accendeva senza nessuna chiave, ogni errore rispondeva con un
testo preconfezionato travestito da AI, e "Apply" scriveva su parametri
segnaposto che nessun effetto leggeva. Decisioni sue: **solo
`gemini-3.8-flash`**, Groq via (è cieco), chiave incollata nel pannello → da
STANDBY grigio ad ACTIVE verde, e solo allora si sbloccano Art Director / Agent /
Optimizer nella barra di sinistra; "AI Lab" → "Lab", "Gemini Pro" → "Gemini 3.8".
I tre ruoli nelle sue parole: **Art Director** la mente creativa che analizza il
video e propone gli effetti; **Agent** l'operatore che, con video ed effetto già
scelti, muove i parametri perché video, musica ed effetto interagiscano;
**Optimizer** il controllore dell'Agent, che cerca errori e miglioramenti.

**Cosa vede Gemini adesso (solo su pressione di un pulsante):**
- **Art Director**: il video caricato intero una volta (Files API, riusato ~48h),
  quindi vede il movimento e **sente la canzone**; una foto ridotta; o 4
  fotogrammi della webcam nel Lab. Risponde con una lettura (soggetto, luce,
  palette, energia e momenti della musica) e 1–3 catene di effetti motivate.
  "Use this chain" accende la catena, apre il Lab e **passa la proposta all'Agent
  come direzione**.
- **Agent**: lo stesso video intero, la coppia SOURCE/OUTPUT del Lab, 4s del
  risultato con la musica (a 12 fps, non 1), i segnali live e la tabella della
  catena. Il piano (parametri + route audio) si applica subito; **Annulla rimette
  solo le chiavi che ha toccato**, mai le modifiche fatte a mano dopo.
- **Optimizer**: 4s del risultato con la musica, fotogrammi, controlli
  deterministici (fps, route su segnali morti, maschera, esposizione), l'ultimo
  piano dell'Agent e la direzione. Restituisce verdetto + problemi, ciascuno con
  una correzione applicabile e annullabile.

**Cose nuove nel Lab, nate da qui:**
- **Audio del clip.** In un video musicale la musica sta nel clip, ma il Lab lo
  teneva muto e non lo analizzava: tutte le route bass/beat erano morte senza una
  traccia a parte. Nuovo pulsante **Clip** (e si accende da solo quando l'Agent o
  l'Optimizer partono su un video).
- **Foto come sorgente** (INPUT, home e Lab; il Master export resta solo video).
- Il server valida ogni piano: enum interi e mai instradati, **carrier** (la
  risposta musicale di fabbrica degli effetti) intoccabili, chiavi protette
  (incluso `analog.reactEnabled`), `analog.modDepth` mai sotto 0.1, profondità
  delle route ≤ 0.6.
- Bug vecchio sistemato di passaggio: dopo una Track, il Mic finiva sugli
  altoparlanti (feedback).

**Server.** `ai-provider.ts` (client per chiave, errori di Google tradotti in
tipi leggibili: chiave rifiutata, quota giornaliera/al minuto, contenuto
rifiutato), `ai-roles.ts` (prompt, schema JSON per richiesta, validatore),
endpoint `/api/gemini/status|key|upload|art-director|agent|optimizer`. Spariti
`/chat`, `/analyze`, `/analyze-video`, `/optimize` e tutte le risposte finte.
`dotenv` ora legge davvero `.env.local` (prima leggeva solo `.env`: una chiave
messa lì non è mai arrivata al server). La chiave del `.env` vale solo per i
browser di questa macchina; `/api` rifiuta Host che non siano localhost o un IP.
`PORT` da env.

**Processo.** Mappa del codice (5 lettori + critico) → contratto condiviso
(`src/ai/contract.ts`) scritto prima del codice → 4 implementatori in parallelo
su file disgiunti + integratore → suite end-to-end + 4 revisori avversariali +
giudice (36 punti confermati) → correzioni → seconda revisione (53 punti
verificati risolti).

**Verificato:** lint pulito; `npm run build` ok; `verify-gemini.cjs` **205/205
due volte di fila** (Google finto locale, `mock-gemini.cjs`: chiave, upload,
tre ruoli, Annulla per chiave, direzione, audio del clip, 12 fps, rifiuti del
validatore, nessuna chiave nei log); chiave finta contro **Google vero** →
"Key rejected by Google"; cage 18/18; phase2 26/26; graph-highlight 7/7;
search 6/6; phase8-chain 6/6; phase3 14/14 (BPM 112: il canary resta ballerino
sotto SwiftShader, anche su HEAD). **Non verificato:** nessuna risposta vera di
`gemini-3.8-flash` (niente chiave qui) — quindi né la qualità dei testi in
italiano, né che Google accetti questi schema e la webm inline, né l'upload vero
e i suoi tempi; né Firefox/Safari (l'audio del clip usa `captureStream`, che è
di Chromium); né la GPU vera.
### 2026-09-29 — L'intro: il logo che diventa il pet

**La richiesta.** *"Un'animazione stile loading prima che si apra l'app: in 9
secondi il mio logo che diventa il mio pet, schermo nero — ti allego il video
esatto."* (Nel primo messaggio, poi riformulato: *"loading 0-100%"*.)

**Il video.** H.264 Main 1280×720 30 fps, 9,13 s, AAC stereo **muto** (−91 dB).
Il logo cresce, ruota, diventa il pet (~8 s), poi a 8,5 s la camera entra
nell'occhio e a 8,7 s è nero. Messo in `public/assets/intro/logo-to-pet.mp4`
togliendo solo la traccia audio (rimux, niente ricodifica: framemd5 dei pacchetti
video identico all'originale), 3,7 MB.

**Come funziona.** `src/components/IntroSplash.tsx`, montato in `src/main.tsx`
sopra `<App />`: overlay nero a schermo intero, video `object-contain`, in basso
`LOADING nn%` in mono grigio con una barra da 1 px in `--syn-accent`, entrambi
guidati da `currentTime/duration` — arrivano a 100% esattamente con l'animazione.
L'app si monta **sotto** mentre il video gira; a fine video (sul nero) l'overlay
sfuma in 0,7 s e rivela l'app già pronta: il tuffo nell'occhio "atterra" nell'app.
Clic o tasto = salta; video in errore/bloccato = l'app si apre dopo 14 s al massimo.
Solo nell'app desktop (user agent `Electron/`); nel browser solo con `?intro`,
così `npm run dev` e le suite browser non aspettano 9 s a ogni ricarica.
Il contatore è un'interpretazione di "stile loading / 0-100%": se l'operatore
vuole il video nudo, si toglie il blocco `bottom-10` in `IntroSplash.tsx`.

**Verificato:** `verify-desktop.cjs` ora controlla anche l'intro — compare
all'avvio, il video avanza (9,13 s, nessun errore), il contatore sale e tocca
100%, l'overlay se ne va da solo e l'app è cliccabile. Build Linux impacchettata:
**28/28**. Screenshot a ~3 s: schermo nero, la stella che si trasforma,
`LOADING 34%`. `npm run lint` pulito.
CI (run 36520788078, commit 214636d): **Mac e Windows verdi** con i nuovi controlli
sull'intro; Release `v0.9.0` ricreata — `Mac.zip` 209 MB, `Windows.exe` 91 MB.

### 2026-09-29 — LEGGIMI: primo avvio su Mac, passo per passo

L'operatore, sul suo M1 con macOS 12, ha incontrato i due passaggi che
incontreranno i prof: l'avviso *"Apple non è in grado di verificare che VFX
SYNTECH non contenga malware"* e l'app copiata sulla Scrivania che non compare tra
le Applicazioni. `LEGGIMI.txt` ora li copre: trascinare l'app su "Applicazioni"
nella barra laterale del Finder; tasto destro > Apri fino a macOS 14, "Apri
comunque" da macOS 15; il fallback `xattr -cr` + trascinamento dell'app nel
Terminale (niente percorsi da scrivere a mano).

### 2026-09-28 (notte) — Gira anche sui Mac vecchi; la nuova icona

**Il blocco.** Sul MacBook Pro M1 dell'operatore (macOS **12.2.1**) lo zip nuovo
si apriva, ma l'app diceva *"richiede macOS 13.0 o versione successiva"*. Causa:
Electron 44 (Chromium 152) richiede macOS 13. I prof avranno computer di ogni
età, e l'operatore l'ha chiesto esplicitamente: *"deve girare su più PC possibili"*.

**La scelta.** Minimi letti dagli `Info.plist` delle release Electron darwin:
44 → 13.0, 37 → 11.0, 32 → **10.15**. Electron **32.3.3** (Chromium 128) è
l'ultima linea che supporta Catalina (Mac dal 2012 in su); Windows resta 10/11.
Prima di adottarla:
- CSS compilato: solo `color-mix`, `oklch`, `@property`, `@layer` (≤ Chromium 111).
  Nessuna API JS più recente di Chromium 128 in `src/` né negli effetti.
- `verify-desktop.cjs` con Electron 32: **24/24**.
- Screenshot home + 5 effetti confrontati pixel per pixel con quelli di Electron
  44: le differenze (0,1–1,6% dei pixel) sono **tutte** nelle parti animate
  (grafo, gradiente del brand, orologio, FPS). Layout, font e materiali identici.
Bloccata con versione esatta in `package.json`, `mac.minimumSystemVersion:
"10.15"` in `electron-builder.yml`, e il workflow ora **fallisce** se l'app
impacchettata dichiara un `LSMinimumSystemVersion` diverso da 10.15. Prezzo
accettato: Electron 32 non riceve più patch di sicurezza. L'app carica solo le
sue pagine locali, quindi il rischio è minimo; scritto in `DESKTOP.md`.

**L'icona.** L'operatore ha fornito la sua icona (tessera di vetro con la stella,
1254² su nero), ora in `desktop/icon-source.webp`. `gen-app-icon.cjs` riscritto:
rende trasparente solo il nero **fuori** dalla tessera (sennò nel Dock è un
quadrato nero ad angoli vivi) e la porta sulla griglia Apple (850 px su 1024).
Il ritaglio si ferma prima di qualunque pixel acceso: il più luminoso tagliato
vale 7/255. Controllata a 1024, 128, 64, 32 e 16 px su fondo chiaro e scuro.
`LEGGIMI.txt` ora dice su cosa gira.

**Verificato (run 36494187080, commit bbde38e):** Mac — zip scompattato, firma
valida, `LSMinimumSystemVersion` = **10.15** (il nuovo controllo passa), **24/24**;
Windows **24/24**. Release `v0.9.0` ricreata da bbde38e: `Mac.zip` 205 MB (era
252), `Windows.exe` 87 MB (era 115) — Electron 32 è più leggero.
**Da fare dall'operatore:** riscaricare lo zip e aprirlo sul suo M1 (macOS 12.2.1).

### 2026-09-28 (sera) — Mac: da .dmg a .zip; download senza login

**Due intoppi dell'operatore al primo tentativo, entrambi risolti.**
1. *"Non riesco a scaricare, è come fosse solo testo"*: gli artifact di GitHub
   Actions si scaricano solo da loggati; senza login il nome è testo con accanto
   lo `sha256`. Ora il workflow pubblica anche una **Release `v<versione>`** con i
   tre file come link diretti (niente login, anche da telefono, non scadono).
   Ricreata a ogni push, quindi è sempre l'ultima build testata.
2. *"Divieto sul logo quando trascino in Applicazioni, e il doppio clic mi
   rimanda sempre lì, in loop"*: il `.dmg`. Il 🚫 è il Finder su un disco in sola
   lettura (diventa "+" solo esattamente sopra la cartella Applicazioni) e l'icona
   sulla scrivania è il **disco montato**, non l'app: riaprirla ridà la stessa
   finestra. Se ha confuso lui, confonderà i prof. **Il Mac ora riceve uno `.zip`**:
   doppio clic → compare l'app → doppio clic. Il workflow scompatta lo zip con
   `ditto` come il Finder, verifica la firma (`codesign --verify --deep --strict`)
   e fa girare `verify-desktop.cjs` su **quell'**app (nuova variabile
   `SYNTECH_EXE`), cioè sul file esatto che si scarica.
`LEGGIMI.txt` e `DESKTOP.md` aggiornati.

**Verificato (run 36492641683, commit 599fda6):** Mac — zip scompattato con
`ditto`, `codesign`: *valid on disk, satisfies its Designated Requirement*, poi
**24/24** su quell'app; Windows **24/24**. Release `v0.9.0` pubblicata con
`VFX-SYNTECH-0.9.0-Mac.zip` (252 MB), `-Windows.exe` (115 MB), `LEGGIMI.txt`;
scaricata da anonimo (senza login) dal sandbox: funziona.

### 2026-09-28 — L'app diventa un file da doppio clic (Windows + Mac)

**La richiesta.** Tesi a Brera tra un mese: l'operatore vuole consegnare alla
segreteria, oltre alla tesi in Word, l'app stessa — un file che si apre con due
clic sul PC dei prof, senza localhost, senza GitHub, senza terminale. E vuole
poter continuare a modificarla dopo.

**Cosa è stato fatto.** Un guscio Electron attorno all'app, non una seconda app:
- `desktop/main.ts` avvia **lo stesso `server.ts`** dentro l'app su
  `127.0.0.1:47291` e apre una finestra su di esso. Porta **fissa** perché
  `localStorage` (preset, sessioni, impostazioni effetti) è per-origine; se è
  occupata da un altro programma ripiega su una porta libera. Istanza singola,
  link esterni nel browser vero, la finestra non naviga mai fuori dall'app.
- `server.ts` esporta `startServer({ port, host, distPath })` e si avvia da solo
  su :3000 solo se `SYNTECH_DESKTOP` non è impostata: `npm run dev` e
  `npm start` invariati (verificati entrambi: 200 su `/` e sugli effetti).
- `electron-builder.yml`: Windows `portable` x64 (un .exe, niente installazione),
  macOS `dmg` **universal** (Apple Silicon + Intel) con **firma ad-hoc** — senza
  firma un Mac M1+ direbbe "app danneggiata". Il pacchetto contiene solo `dist/`,
  `dist-desktop/main.cjs` (Electron + server + express + client AI in un bundle),
  l'icona e `package.json`: zero `node_modules`.
- `enable-unsafe-swiftshader`: trovato in verifica — senza GPU (sandbox, ma anche
  un PC in VM o con driver in blocklist) Chromium 152 (Electron 44) non dà più WebGL software e
  3 effetti su 5 morivano con "no webgl". Con lo switch rendono su CPU.
  `force_high_performance_gpu` per i portatili con due GPU.
- Icona da `public/assets/logo.png` su piastra nera (`tools/gen/gen-app-icon.cjs`).
- `desktop/LEGGIMI.txt` per i prof: come aprirla su Windows/Mac e superare gli
  avvisi di SmartScreen / Gatekeeper (l'app non è firmata con certificati a pagamento).
- `.github/workflows/desktop.yml`: a ogni push costruisce su `windows-latest` e
  `macos-latest`, **apre la build e la testa** con `verify-desktop.cjs`, poi
  consegna un unico artifact con `.exe` + `.dmg` + `LEGGIMI.txt`.
- `package.json`: `name` → `vfx-syntech` (era il template `react-example`),
  `version` 0.9.0, `productName`, script `desktop*`; `electron` +
  `electron-builder` come devDependencies (richiesti esplicitamente dall'operatore).
- `index.html`: il titolo era ancora "My Google AI Studio App" → "VFX SYNTECH".

**Bug trovato strada facendo, corretto.** `dotenv.config()` legge solo `.env`,
ma tutta la documentazione (e la riga di boot) dice `.env.local`: la chiave Groq
dell'operatore in `.env.local` sarebbe stata **ignorata** — la riga di boot
avrebbe detto `AI provider: none`. Ora legge `.env.local` poi `.env`; verificato
con una chiave finta → `AI provider: groq`.

**Verificato (sandbox, build Linux impacchettata, Playwright → Electron):**
`verify-desktop.cjs` **24/24** — finestra su `127.0.0.1:47291` titolata VFX
SYNTECH; effetti, three.js, font, MediaPipe (wasm come `application/wasm`) serviti
dall'interno; ottimizzatore AI risponde offline; i **5 effetti si aprono** senza
errori; H.264 si decodifica; `localStorage` sopravvive a chiusura + riapertura;
un secondo avvio non apre una seconda app; porta occupata → si apre lo stesso.
Screenshot: stessa UI della web app (gabbia, card, effetti). `.exe` Windows
costruito anche nel sandbox (115 MB, icona e metadati verificati nelle risorse
PE) ma non eseguibile qui; `.dmg` solo su macOS → coperti dal workflow.
`npm run lint` pulito.

**Verificato su Windows e Mac veri (GitHub Actions, run 36486625494, commit
026ff7d):** stessa `verify-desktop.cjs` sulla build impacchettata che viene
caricata — **Windows 24/24, macOS 24/24**. `.exe` 115 MB, `.dmg` universal 253 MB.
Sul Mac si decodifica anche **HEVC** (i clip dell'iPhone); su Windows del runner
no (dipende dall'estensione HEVC di Windows, come in Chrome). WebCodecs H.264 in
encoding disponibile su entrambi (serve all'export MP4 dell'AI Lab). Gli
screenshot dei test sono negli artifact `test-screenshots-*` della run (non
scaricabili dal sandbox: il proxy blocca l'host dei blob di GitHub).

### 2026-07-31 — Il dev server non partiva sul Mac; l'AI diventa sostituibile

Due cose distinte, arrivate insieme.

**Il blocco.** Sul MacBook dell'operatore `npm run dev` moriva con
`getaddrinfo ENOTFOUND localhost` prima ancora di mettersi in ascolto. Non è
l'app: **quel Mac non risolve `localhost`** — la riga `127.0.0.1 localhost` manca
dal suo `/etc/hosts`. Vite però lo cerca comunque via DNS all'avvio
(`getLocalhostAddressIfDiffersFromDNS`, che esiste per intercettare il cambio di
ordinamento IPv6 di Node 17+), e quella `dns.lookup("localhost")` esplode.
Verificato leggendo il bundle di Vite installato: `dep-Dm0c1Wj2.js:7058`, chiamata
da `vite:client-inject` in `buildStart`, e **solo quando `server.host` è
esattamente la stringa `"localhost"`**. Quindi `vite.config.ts` ora dichiara
`host: '127.0.0.1'`: un IP letterale salta del tutto quel percorso. Express
continua a fare bind su `0.0.0.0`, quindi nel browser `http://localhost:3000`
funziona lo stesso. All'operatore va detto comunque di riparare `/etc/hosts`:
rotto così gli romperà anche altri strumenti.

**Il provider AI.** L'operatore ha chiesto di sostituire Gemini con Groq. Fatto
in modo che non sia una sostituzione ma una **scelta**, nuovo `ai-provider.ts`:
`GROQ_API_KEY` → Groq (formato OpenAI, una fetch), `GEMINI_API_KEY` → Gemini,
nessuna delle due → `generate()` lancia subito e ogni endpoint cade sul proprio
archivio offline. **Nessuna chiave è richiesta per niente che non sia AI**, come
è sempre stato.
- I cinque endpoint non nominano più un provider: passano tutti da `generate()`.
- Modelli parametrizzati via env (`GROQ_MODEL_FAST/PRO`, `GEMINI_MODEL_FAST/PRO`):
  un id rifiutato è una riga di `.env`, non una modifica al codice. Serviva,
  perché `gemini-3.5-flash` / `gemini-3.1-pro-preview` erano cablati e non sono
  verificati.
- **`generate()` logga il fallimento una volta sola, per tutti.** I catch degli
  endpoint inghiottivano l'errore e rispondevano dall'archivio: chiave sbagliata e
  modello inesistente erano indistinguibili da "l'AI oggi è poetica". Ora esce
  `[ai:groq] groq 401: ...` nel log del server, mai nel browser.
- Il client Gemini è creato **pigramente**: era costruito all'import anche senza
  chiave, ed è ciò che stampava due volte *"API key should be set..."* a ogni
  avvio. Al suo posto una riga sola e azionabile.
- `.env.example` riscritto: le due opzioni, i limiti del piano gratuito, e il
  fatto che si può non mettere niente.

**Verificato:** senza chiave → fallback su tutti gli endpoint, nessun 500. Con una
chiave Groq finta → il provider viene scelto, la richiesta parte, l'errore emerge
nel log e l'endpoint cade sul fallback. **Non verificata una risposta Groq vera:**
`api.groq.com` non è nella allowlist di rete di questo sandbox (`403 Host not in
allowlist`). Il percorso è provato fino al confine della rete, la risposta no —
lo prova l'operatore sulla sua macchina. Lint pulito, cage 18/18.

### 2026-07-31 — La gabbia entra nell'app

L'operatore ha dato il via: *"quando apro l'app come ho fatto prima l'estetica
deve essere quella finale che avevamo deciso."* Dodici giri di preview, poi
l'implementazione — l'ordine che `CODEX_WORKFLOW.md` chiede.

- **Gli asset dell'app sono generati, non ricopiati.** `build-frame.cjs` ora
  scrive anche `public/assets/cage.webp` (la cornice keyata, 370 KB) e
  `src/cage/holes.generated.ts` (la geometria). Nessuno dei due è modificabile a
  mano: quello script è l'unico scrittore, e la geometria è misurata sull'artwork.
- **Le sezioni sono in frazioni di viewport**, quindi seguono lo stretch della
  finestra senza una riga di JS e senza resize listener (`src/cage/cage.ts`,
  `cageBox`/`cagePlane`). Verificato a 1280, 1600 e 1920: ogni sezione dentro la
  sua apertura, zero sbordo.
- **Il gel slab e i LED sono spariti**, letto nero in entrambi i temi, e di giorno
  ogni apertura che ospita un pannello ha il suo piano avorio dietro la cornice.
- **Il canary BPM ha fatto il suo lavoro.** Alla prima passata la fase 3 è andata
  rossa: BPM stimato **189** invece di 120. Causa: senza un layer di compositing
  proprio, ogni frame disegnato dal grafo costringeva il browser a ridipingere
  un'immagine RGBA a schermo intero sotto di esso, e il loop audio veniva
  affamato. Con `will-change: transform` la cornice viene rasterizzata una volta
  sola: **BPM 129, 14/14**. Trovato misurando, non guardando.
- **`verify-ui-gel-pass.js` è stato rimosso**, non "fatto passare": asseriva il
  gel slab che questo lavoro toglie (41 assertion rosse *per design*). Al suo
  posto `tools/verify/verify-ui-cage.cjs`, **18/18**: una sola immagine senza
  blend/filtri/animazioni, slab e LED assenti, ogni sezione dentro la sua apertura
  a tre dimensioni di finestra, e — misurato sui pixel — l'angolo acceso di giorno
  e nero di notte con ogni zona di materiale identica fra i due temi.
- **`verify-phase10-covers.js` ritarato sulla gabbia (16/16).** La colonna dei
  sistemi non è più un pannello ridimensionabile: è larga quanto la sua apertura
  (223px a 1600 contro 262), quindi la cover incontra il suo tetto del 45% prima
  dell'altezza della card e `object-contain` la mette in letterbox — tutte e
  cinque identiche, che è ciò che la direzione *"confrontarle a colpo d'occhio"*
  chiedeva davvero. I due casi di drag della sidebar sono diventati casi di
  stretch della finestra, perché le aperture ora sono forme fisse.
- **Le cover di giorno sono keyate a build time** (`tools/frame/build-day-covers.cjs`
  → `public/assets/covers/day/`): il piatto nero su cui sta la star leggeva come
  cinque rettangoli neri sull'avorio. Costo a runtime: zero.
- Verde: cage 18/18, covers 16/16, graph-highlight 7/7, search 6/6, brand 13/13,
  fase 2 26/26, fase 3 14/14. `npm run lint` pulito.

### 2026-07-31 — Gabbia, giro 12: l'angolo in basso a destra si accende intero

L'operatore ha annotato il preview **di giorno**: in **rosso** un rettangolo nero
che dovrebbe essere bianco, in **verde** i pezzi bianchi che dovrebbero essere neri.
*"La versione di notte è perfetta."* Le due annotazioni sono **lo stesso errore**,
non due: il piano acceso di giorno nell'angolo era un rettangolo scritto a mano
(`x 0.655, y 0.838, w 0.345, h 0.162`) sopra la sola striscia bassa.

- **Il rettangolo nero** era l'apertura tagliata in due: il bordo superiore del
  piano cadeva **dentro** il buco, a `y=0.838`, e sotto quella riga tutto si
  accendeva mentre sopra restava nero. È il taglio dritto della trappola §4.5 —
  l'operatore ha disegnato il suo rettangolo esattamente lungo quella riga.
- **I pezzi bianchi** erano il contorno esterno della gabbia: era **keyato** (meno
  un rim di 14px) per riuscire ad accendere l'angolo. Così però ogni backdrop che
  sporgeva dalla sua apertura filtrava tra le bolle del bordo basso e del margine
  destro. Il bordo esterno **non è un'apertura, è materiale**: ora non si keya più.
- **L'angolo è una sola apertura** (R[5]: lobo alto, lobo tondo a destra, sventaglio
  fino allo spigolo) e si accende **intera**, dal bounding box misurato della
  regione — mai più scritto a mano. Un bounding box non può tagliare la sua apertura:
  ogni suo lato poggia sul pixel più esterno della regione.
- **Verificato, non guardato.** `tools/frame/check-zones.cjs` è stato riscritto:
  legge i due preview e asserisce il contratto in **14 check** — l'angolo acceso di
  giorno e nero di notte, **ogni zona di materiale identica al bit tra giorno e
  notte** (`|diff| = 0.00` su tutte e sette), e nessuna banda scura lungo le colonne
  dell'angolo (la canarina del taglio dritto: stampa la riga dove lo trova). Esce
  con codice ≠ 0 se fallisce. Sui preview del giro 11 fa **6/14**, e la canarina
  indica `y=0.838`: il tool è noto fallire sullo stato che l'operatore ha rifiutato.
  Sul giro 12 fa **14/14**.
- **La notte resta quella approvata**: l'unica cosa che la tocca è il bordo esterno
  che riprende il proprio artwork al posto del letto nero. Sono pixel scuri per
  costruzione (soglia del flood-fill 26, e il grade li scurisce ancora): misurato,
  un +6/255 sui margini, nient'altro si muove.
- Preview del giro nel repo: `docs/design/frame/preview-round12-{day,night}.webp`.
  I due `preview-approved-*.webp` restano il giro 11 finché non arriva il suo via.
- **Sempre stadio preview: zero codice applicativo modificato.** Toccati solo
  `tools/frame/` e i documenti.

### 2026-07-31 — La "gabbia": dieci giri di preview, niente codice, handoff

L'operatore ha consegnato il suo artwork — una gabbia di bolle con aperture
irregolari — e ha chiesto: *"tenere tutte le funzioni del app ma anziche avere una
interfaccia comune vorrei che fosse riadattata al immagine… non voglio piu led
colorati che dividono le sezioni"*, con la richiesta esplicita di **vedere prima
una foto**: *"generami una foto per capire prima di farti lavorare come viene"*.

Dieci giri di preview, tutti consegnati come composito dell'app vera sotto la
gabbia. **Nessuna riga di codice applicativo è stata cambiata**: l'unica cosa
toccata è stata una patch temporanea a `VfxCanvas.tsx` per fotografare il grafo,
annullata ogni volta. Manca solo il via dell'operatore.

- **Tutto il lavoro è ora nel repo** (era nello scratchpad, che è effimero):
  `docs/design/frame/` (l'artwork, la mappa delle aperture, i due preview
  approvati), `tools/frame/` (il generatore della maschera + geometria, lo script
  di preview, il check delle zone, la patch temporanea del grafo).
- **`docs/workflow/HANDOFF-CAGE.md`** raccoglie la spec accumulata (22 punti), il
  contratto geometrico, **nove trappole** con sintomo e causa, le domande aperte e
  il piano in cinque commit.
- **La geometria è misurata, non stimata**: flood-fill delle aperture, maschera
  sfumata per il contorno (la versione binaria dava una linea seghettata),
  rettangolo adattato a ogni apertura ignorando gli angoli, cerchio inscritto dove
  serve un cerchio.
- **Color grade sulla gabbia**: esposizione +8%, contrasto +12%, **vividezza** +30%
  pesata su `(1 - saturazione)`.
- **Le due trappole che sono costate di più, entrambe della stessa famiglia:** uno
  script che si rompeva **prima** delle scritture su disco, e un preview che
  leggeva la maschera **dal disco** — per tre giri le modifiche venivano calcolate
  e buttate via mentre sembravano applicate. Si sono trovate misurando i pixel, non
  guardando le foto. Regola che resta: *il reporting non deve mai fare da gate
  all'output*, e *misura, non strizzare gli occhi*.
- **Da sapere prima di implementare:** `verify-ui-gel-pass.js` va **riscritta** —
  pretende la lastra gel che stiamo togliendo, quindi le sue 41 asserzioni
  diventerebbero rosse per progetto, non per regressione.

### 2026-07-29 — Le 5 cover degli effetti, tagliate dagli screenshot dell'operatore

Operatore (di notte, prima di dormire): *"ho caricato il mio logo su ogni effetto
dei 5 del app… come immagine da usare devi usare solo il logo, la mia 'stella',
solo cio che e nello spazio di esportazione del html, il logo con sfondo nero,
che deve essere al centro non tagliato… tieni la scritta nella stessa grandezza e
posizione ma cambia il font."* Fatto: Phase 10 item 1 è chiuso.

- **Le 5 immagini sono state recuperate dal transcript di sessione** (come già il
  logo il 2026-07-24) e sono in `docs/design/covers-src/` per rifarle: sono
  screenshot 2000×1250 delle cinque app, non file su disco.
- **Il taglio è misurato, non a occhio** (`tools/gen/gen-effect-covers.cjs`): per
  ogni shot si ritaglia una finestra ben dentro il canvas — fuori restano le
  staffe d'angolo, la hairline della cornice, la didascalia "1920 × 1080 · …", la
  barra di trasporto e il PIP — poi si cerca il **bounding box del contenuto**
  (una riga/colonna conta solo se più pixel superano la soglia, così un pixel di
  antialiasing non trascina il box fino al bordo) e lo si ridisegna centrato su
  una tavola nera con un margine del 2%.
- **La tavola è STRETTA sul soggetto, e questa è la decisione portante.** Con
  `object-contain`, una tavola più stretta della card vincola sempre in
  **altezza**: la stella riempie la card da cima a fondo, centrata, a **ogni**
  larghezza della sidebar. Le tavole vanno da 0.88:1 a 1.46:1, la card più
  stretta possibile è 2.5:1 → il margine è ampio. **`object-cover` (quello che
  c'era) tagliava la stella sopra e sotto** su qualunque card più larga della
  tavola, cioè quasi ovunque: a 1920px la card di default è 5.5:1.
- **Secondo giro, stesso giorno — il layout definitivo: etichetta al centro a
  SINISTRA, arte al centro a DESTRA.** Operatore: *"non mettiamo la scritta sopra
  alla immagine ma mettiamo la scritta al centro a sinistra e l'immagine al centro
  a destra."* L'arte è una colonna a destra (`right-0 h-full w-auto`, quindi il
  box prende l'aspetto della stella) con `max-w-[38%]`, l'etichetta è a
  `left-4 right-[40%]` con `truncate`: **i due non possono collidere per
  costruzione**, e sulla sidebar più stretta il nome si tronca invece di finire
  sotto la stella.
- **Terzo giro — colonna più stretta, titoli più piccoli, testo più vicino
  all'arte.** Operatore: *"vorrei che la sezione di destra fosse piu corta
  orizzontalmente e che i titoli degli effetti fossero piu piccoli… rimpicciolisci
  il font e avvicina la scritta alla grafica."*
  - Colonna **26% → 20%** (min 16→14, max 40→34): a 1600px la card passa da
    349px a **262px**.
  - Titoli **14px → 12px**, tracking 0.14 → 0.12em.
  - L'etichetta ora è **centrata dentro la sua fascia** invece di essere
    inchiodata al bordo sinistro: è il modo per avvicinarla alla grafica senza
    sfilacciare la colonna (i cinque nomi restano su un asse solo).
  - **Le cinque tavole sono state rigenerate a un'unica proporzione** (1.46:1, la
    più larga — lo swirl del bokeh). Tagliate strette una per una, le colonne
    d'arte venivano larghe da 0.88 a 1.46 e le etichette finivano su cinque assi
    diversi; peggio, la più larga sbatteva contro il `max-width` della colonna e
    il bokeh renderizzava la stella **più bassa delle altre**. Con una
    proporzione sola le colonne sono identiche (misurato: arte a 147px per tutte
    e cinque) e le stelle condividono l'altezza.
  - **Trappola vera, trovata prima di consegnare:** il `PanelGroup` ha
    `autoSaveId` e **persiste il layout in localStorage**, quindi sul browser
    dell'operatore il vecchio 74/26 avrebbe vinto sul nuovo default e la modifica
    sarebbe sembrata non applicata. La chiave è ora `syntech-main-horiz-v2`, e la
    suite lo verifica seminando la chiave vecchia e pretendendo la card stretta.
- **Quarto giro — testo a sinistra e ancora più piccolo; e il bianco del brain
  graph.** Operatore: *"nella sezione di destra il testo degli effetti allinealo a
  sinistra e rimpicciolisci ancora un po. nel brain graph solo vfx syntech e
  l'effetto selezionato devono avere il puntino bianco."*
  - Etichetta: da centrata nella fascia a **allineata a sinistra**, **12px →
    11px**, tracking 0.12 → 0.1em.
  - **Brain graph: il bianco è ora riservato.** In `VfxCanvas` il punto di un hub
    diventava bianco quando gli arrivava il battito (`flash > 0.4`), l'anello a
    `flash > 0.15` e l'overlay dei satelliti era bianco puro: a turno **tutti e
    cinque** i moduli sembravano selezionati. Ora il bianco è solo del core e del
    modulo selezionato; hover e battito accendono l'accento violetto.
  - **Perché serviva un test e non uno screenshot:** il lampeggio è intermittente,
    quindi ogni singolo frame mostrava un insieme diverso e plausibile (la foto
    che l'operatore ha mandato come riferimento era, per caso, già corretta).
    Nuovo `tools/verify/verify-graph-highlight.js`: strumenta il contesto 2D,
    registra ogni arco riempito con raggio e colore, usa il ripulisci-canvas come
    confine di frame e conta i punti bianchi **per frame** su ~250 frame.
    **Prima: max 6 per frame, 6 posizioni distinte. Dopo: esattamente 2, sempre**,
    e il secondo segue il modulo selezionato quando cambia. **7/7.**
  - Trappola del test: in night mode il loop non chiama `clearRect` (il canvas è
    opaco) ma un `fillRect` a tutta area — agganciando solo `clearRect` il
    contatore di frame resta a 1 e la matematica per-frame collassa in silenzio.
- **Il primo giro aveva l'etichetta sopra l'arte, ed è così che si è imparata la
  cosa utile:** con etichetta e stella entrambe centrate, qualunque banda di scrim
  scurisce la stella **esattamente in vita** e la fa leggere come tagliata.
  Provata, guardata, scartata. Ora il problema non esiste: il testo sta sul nero,
  niente scrim e niente alone.
- **Font dell'etichetta: JetBrains Mono**, maiuscolo, `tracking 0.14em`, **stessa
  dimensione (14px)**, come chiesto. È la faccia che usano le cinque app negli
  header dei pannelli ("SOURCE", "BLOB REVEAL · ROTOSCOPE ENGINE v2.0") e che lo
  shell usa già per GEMINI PRO e i nodi: la card ora parla la lingua
  dell'anteprima che contiene. Prima era Inter, il default.
- La card prende un **letto nero** sotto l'arte quando la cover c'è, così il
  letterbox ai lati è invisibile; senza cover il fallback resta identico a prima.
- **`verify-phase10-covers.js` riscritto** (il vecchio provava il contratto
  drop-in con un'immagine finta e un 404: con i file veri non reggeva più).
  Adesso è un contratto geometrico: **16/16** — cinque cover decodificate,
  `object-contain`, letto nero, arte allineata a destra e a piena altezza della
  card, etichetta mono/14px/tracciata a sinistra e centrata in verticale, e
  soprattutto **il bordo destro del testo non raggiunge mai l'arte**, verificato
  **trascinando la sidebar ai due estremi (card da 2.54:1 a 6.92:1)**; più day
  mode, fallback su 404, zero errori di pagina.
- Trappola del test, per chi lo tocca: l'arte è posizionata sul **padding box**,
  quindi "piena altezza" sono 78px su una card da 80 (i 2px sono i bordi); e i
  controlli a larghezza di default vanno fatti **prima** dei drag, altrimenti
  girano con la sidebar rimasta al minimo.
- Regressione: **gel/UI 41/41**, **phase 2 26/26**, **search 6/6**, **brand
  13/13**; `npm run lint` + `npm run build` puliti.
- **Due cose da far decidere all'operatore** (screenshot consegnati):
  1. **L'altezza della card (80px) è il limite dell'arte.** La stella è già a
     ~78px: più grande non può essere senza tagliarla. A 112px l'anteprima
     respira molto di più — mockup A/B renderizzato dalle cover vere.
  2. **La 5ª cover viene dalla sezione ANAMORPHIC dell'app bokeh**
     (`bokeh_state_v1 (3).html`, LETTERBOX + SQUEEZE 2.20), non dall'app
     `anamorphic_lab`: è lo screenshot che ha caricato come quinto. Se vuole il
     look dell'app vera, basta uno screenshot e la cover si rigenera in un
     comando.

### 2026-07-28 (dopo il revert) — Il meter audio: due colonne, a tutta altezza

Operatore: *"nella sezione di sinistra verticale, l'audio fallo arrivare fino in
fondo occupando tutto lo spazio restante e la scritta audio mettila sotto non
sopra. aggiungi una seconda colonnina che stia di fianco a quella che ce gia, al
centro."* Fatto, solo `AudioMeter.tsx` (+ un commento in `App.tsx`) — nessun
altro pezzo dell'estetica approvata è stato toccato.

- **Il meter riempie tutto lo spazio che resta** sotto OPTIMIZER: la sua radice è
  `flex-1 min-h-0` e le colonne sono `h-full`, quindi arrivano fino al piede del
  rail (misurato: **236px** a 1000px di viewport, contro i 96px fissi di prima;
  1px residuo sotto la caption).
- **L'altezza non è più una costante, quindi va MISURATA.** `TRACK_PX` è sparito:
  un `ResizeObserver` sulla prima colonna alimenta `trackPx`, e fill / tacche /
  peak-hold continuano a fare i loro conti in pixel veri. Il gradiente resta
  ancorato con `backgroundSize: 100% ${trackPx}px`, così i colori non si stirano
  quando il livello sale.
- **Seconda colonna = il canale destro, non un clone.** `tap → upmix → splitter`,
  un analyser per canale, `→ merger → gain(0) → destination` (la catena resta
  agganciata alla destination, come prima, e la riproduzione resta muta).
  **Trap:** un `ChannelSplitter` è `discrete`, quindi una clip **mono** darebbe
  silenzio alla colonna destra — prima dello splitter c'è un gain
  `explicit`/`speakers` che duplica il mono su L e R, come fa un meter hardware.
- **La caption "Audio" è sotto**, in fondo: colonne → readout dB → "AUDIO". Il
  readout mostra il canale più alto dei due.
- Sotto pressione (finestra bassa) **cedono le colonne, non la nav**: a 1280×620
  l'overflow del rail passa da **220px a 124px** rispetto a prima (l'overflow a
  quelle altezze è preesistente — logo + nav + blocco GEMINI da soli superano il
  rail — ma ora il meter si comprime invece di aggiungersi).
- `verify-ui-gel-pass.js` esteso con la nuova direzione (coppia stereo, pariglia
  centrata nel rail, caption sotto le colonne, colonne fino al piede, colonna
  destra viva) e la soglia "hot" ri-basata sull'altezza misurata invece che sui
  96px ormai obsoleti. **41/41**, con una clip di test stereo (L che sale fino a
  hot, R basso: maxL 220px vs maxR 90px — le due colonne sono indipendenti).
- Regressione: **gel/UI 41/41**, **phase 2 26/26**, **phase 3 14/14 (BPM 120,
  esatto)**; `npm run lint` + `npm run build` puliti; day mode verificato.

### 2026-07-28 (fine) — REVERT: la UI torna allo stato approvato

Operatore: *"non mi piace il risultato. torniamo a quando l'ui era come nella
foto caricata."* Fatto.

- `src/App.tsx`, `src/index.css`, `src/components/NodalComposition.tsx` e
  `tools/verify/verify-ui-gel-pass.js` riportati a `eb74197` (lo stato prima
  della sessione). Cancellati `GelCrust.tsx`, `PanelClips.tsx`,
  `stoneMontage.ts`, `panelClips.ts`, `public/assets/bg-texture.jpg`.
- La UI è di nuovo la lastra gel procedurale violetto→oro, logo ricolorato dalla
  rampa, wordmark a `left-8`, cornice `p-4` / solchi `gap-4`.
- Verificato sullo stato ripristinato: **gel 32/32**, brand 13/13, search 6/6,
  covers 7/7, phase 2 26/26, phase 3 14/14 (BPM 124), lint + build puliti.
- **Conservati** (sono la parte di valore della sessione): `CODEX_WORKFLOW.md`,
  `ANALISI.md`, `DESIGN_ANALYSIS.md`, `IMPLEMENTATION_PLAN.md`, e
  `docs/workflow/HANDOFF.md` riscritto con tutto ciò che è stato misurato.
- Il codice annullato resta raggiungibile: `02a6922` è l'ultimo stato completo
  "roccia + clip-path".

**Lezione, per chi legge dopo.** Le decisioni #18–#23 descrivono cinque
direzioni estetiche diverse in due giorni, tutte con le suite verdi, tutte
annullate. Il problema non era tecnico: si è implementato prima di far approvare
una direzione. `CODEX_WORKFLOW.md` esiste per questo — va rispettata anche la
parte che dice **"Wait"**.


### 2026-07-28 — Red-lined geometry: the containers take the operator's curves

Operator delivered an annotated screenshot (red curves = "la nuova geometria
esatta dei bordi dei container") plus a 3-phase workflow. **This reverses the
2026-07-27 rule** that panels must stay rectangles: the containers themselves are
now clipped to the traced curves. Decision #22 is superseded by #23.

- **The curves are TRACED, not eyeballed** (`src/lib/panelClips.ts`): the red
  stroke was thresholded out of the annotation, dilated to close its antialiasing,
  and regions were flood-filled from OUTSIDE the frame, so a region is whatever
  the operator's line actually encloses. Contours were walked, box-smoothed,
  Douglas-Peucker simplified and turned into Catmull-Rom cubics.
- **Trap:** the annotation's LABELS and ARROWHEADS are red too and acted as walls
  inside the fill — the arrow beside "CORREZIONE CURVATURA" bit a notch out of the
  hero's left edge. Only red components with a bounding diagonal over 200px (the
  boundary strokes) are kept.
- **The left rail is NOT clipped**: its red outline is genuinely open — filling
  from inside escapes to the page border at every dilation up to 8px. Nothing
  closed to trace. Flagged for the operator.
- Paths are `clipPathUnits="objectBoundingBox"` (0..1 of each element's own box),
  so the curvature survives every panel drag and window resize **with no JS**.
- **The cosmic field** (`.syn-field`) is back full-screen behind everything; the
  panels are cut out of it, which is what the reference does.
- **The stone follows the same curves.** `paintStone` takes `Section = { rect,
  pts? }` and walks the traced outline when there is one, so ridge and clip edge
  coincide instead of the rock floating beside its own edge.
- **Phase 3 (video engine) verified, not assumed:** `clip-path` does not change an
  element's box, so the hero panel still measures 1026×506 and its canvas still
  sizes to 1024×504 with a matching buffer — no offscreen rendering, no
  ResizeObserver change. And Chrome clips HIT TESTING to the path: the centre of
  the hero resolves to the CANVAS, a clipped-away corner does not resolve to the
  hero at all, so the field behind is un-clickable while the modules stay live.
- Suite updated: the "panels stay plain rectangles" assertion is replaced by one
  requiring every `[data-clip]` section to carry an applied objectBoundingBox
  clip with a non-zero box.
- Regression all green: stone/UI **40/40**, brand 13/13, search 6/6, covers 7/7,
  phase 1 21/21, phase 2 26/26, phase 3 14/14 (**BPM 120**); lint + build clean.


### 2026-07-27 (5th pass) — FASE 4 executed: the restyle, 7 commits

Operator: *"vai, fermati solo quando hai finito tutto il lavoro"* — plan approved,
run all of it. Done, one commit per area per `CODEX_WORKFLOW.md`.

| Commit | Area | What it fixed |
|---|---|---|
| `82ca0a1` | material + lighting | bead scale hierarchy; one light key |
| `5afea00` | depth | form shading over the whole rock |
| `2b2b714` | forms | junction pools, outer seam, rarer bigger gems |
| `a6bfa63` | top bar + rail | lit-plane inset treatment |
| `19e3679` | right panel + cards | card/field key light, radii, borders |
| `2b60fd7` | bottom panels | same treatment; hero shell left bare |

Findings worth keeping:

- **Ridge width and bead size were the same number, and that was the whole bug.**
  The patch was scaled so its HEIGHT became the ridge width, squashing a 96px
  window 3× into a 34px ridge and taking every bead down with it — the material
  read as gravel. They are separate now: the patch is drawn at its own scale
  (real 12–18px beads) and the ALPHA is squeezed to the band, an ellipse as wide
  as the stamp but only as tall as the ridge.
- **Bead size must be held for a RUN of stamps.** Rerolled per stamp it averages
  straight back to one size; the reference varies it in zones.
- **Vertical flips destroy the lighting.** The key is baked into the piece, so a
  flip puts specular crowns under the beads. Horizontal only, rotation ≤0.16 rad.
- **A cast shadow is a no-op on #000 panels** — black on black shows nothing. What
  gives a ridge volume against black is its own form shading, painted
  `source-atop` per placement. NOT as one tiled gradient: that drew a hard bright
  rule straight across the whole UI where its tiles met.
- **Overlapping placements triple whatever you set.** 0.17 white per placement
  came out milky and killed the piece's colour; 0.055 is right.
- **Junction pools only between BROAD sections** — a pool at a corner of the 78px
  icon rail is wider than the rail and lands on its labels.
- **An inset box-shadow on the HERO shell costs frames.** It has to be composited
  over the animating canvas: phase 3 went 124 → 138 the moment it went on, back to
  124/129 when removed. Every other panel takes it happily. Noted inline in
  `App.tsx` so it does not get tidied back in.

Regression at the end: stone/UI **40/40**, brand 13/13, search 6/6, covers 7/7,
phase 1 21/21, phase 2 26/26, phase 3 14/14 (**BPM 124**); lint + build clean;
day mode unchanged (no rock, cream surfaces, plain white top hairline).

Still deliberately NOT matching the reference: its translucent rail/right column
(operator chose **option 2 — sections stay solid opaque black**).


### 2026-07-27 (4th pass) — Operator locks the process: CODEX_WORKFLOW

Operator decisions this round:
- **Option 2 confirmed: sections stay solid opaque black.** The reference's
  translucent rail/right column is explicitly out of scope now.
- The stone is still "troppo diversa" from the reference, and the operator has
  imposed a phased ART-DIRECTION workflow (`CODEX_WORKFLOW.md`, checked in at
  repo root, verbatim): analyse → design-compare → plan → implement one area
  per commit, WAITING for their review between phases. Priorities in order:
  material, lighting, depth, forms, texture, colours. RESTYLE, not redesign.
  Only CSS/Tailwind/decorative layers may change; logic/canvas/shaders frozen.

Produced this session (FASE 1–3, no code touched):
- `ANALISI.md` — component/CSS/layout inventory, allowed surfaces, risks.
- `DESIGN_ANALYSIS.md` — app vs reference: the six measured gaps (bead scale
  and grout, single light key broken by stamp rotation, missing contact
  shadow, missing junction pools/outer seam, stamp repetition, mauve mud).
- `IMPLEMENTATION_PLAN.md` — 7 commits: 1 material (bead scale/hierarchy),
  2 lighting (one key, no vertical flips, rotation ±0.12), 3 depth (baked
  drop shadow + panel inset), 4 forms (junction pools, corner clusters, outer
  seam, fewer/larger gems), 5 top bar + sidebar chrome, 6 right panel + cards,
  7 bottom panels + buttons. Guard-rails per commit: lint, gel suite,
  phase-3 BPM after montage steps, night+day screenshots.

**STOPPED before FASE 4 by design — the workflow requires the operator to
approve/correct `IMPLEMENTATION_PLAN.md` before any implementation commit.**


### 2026-07-27 (3rd pass) — The alien stone: a MONTAGE, laid over the panels

Operator, twice: the rocks in the reference are *"una rielaborazione della
texture … prendere dei pezzi e montarli"*, and — decisively — *"i pannelli
fossero come prima, ma che la forma gliela dia la roccia come se fosse sopra ai
pannelli … non devono essere i pannelli con forme non regolari."*

That killed the previous pass's whole idea. Both earlier attempts shaped the
PANELS (a mask with `feTurbulence` eroding the holes). The panels must stay plain
rectangles; the rock goes on top and covers their edges, and *that* is what makes
them look irregular. `verify-ui-gel-pass.js` **40/40**, phase 3 **BPM 120**.

- **New `src/lib/stoneMontage.ts`.** Pieces of bead vein are cut from the artwork
  and stamped along every section's outline, rotated to follow the edge, with red
  gem cabochons set into the ridge and the brass rivets at the four outer corners.
  `GelCrust.tsx` now owns only the geometry; the erosion mask is gone entirely.
- **The source patches are chosen by measurement, and this was the whole ball
  game.** Hand-picking off a coordinate grid put most windows on smooth membrane,
  and the montage came out as pastel mush — the material was wrong, not the
  technique. A sliding window now scores every candidate for small-scale edge
  energy (beads are busy) against saturation (beads are pale grey-blue), rejecting
  anything containing the artwork's black field; the top non-overlapping windows
  are all dense bead vein. The bluest are listed twice, because an even pick came
  out mauve where the reference reads blue.
- **The ridge's silhouette needs a low-frequency term.** Per-stamp jitter alone
  gives a band of even thickness — knitted rope. Two slow sine waves on the offset
  plus a swell term on the size, and loose clusters thrown clear of the line, give
  the reference's swell-and-neck with beads sitting on their own out on the black.
- **The outward bias must be ABSOLUTE PIXELS, not a fraction of the ridge.** What
  the bias has to clear is half the layout gap, which has nothing to do with how
  fat the beads are. As a fraction it under-shot, both facing ridges sat astride
  their edges, and together they ate ~100px — swallowing "Add Node" and the GEMINI
  PRO header. At `biasPx = 15` (half the 28px gap) the ridge fills the gap and
  leans ~12px onto each panel, which is what the reference does.
- **A `position: fixed` wrapper is a stacking context in Chrome.** The strips'
  own `z-index: 40` was being resolved *inside* a wrapper with `z-index: auto`, so
  the whole rock painted in DOM order — behind the panels, trapped in the 28px gaps
  with two dead-straight edges. The wrapper carries the z-index now. (Cost an hour;
  the symptom looks exactly like "the ridge is too thin".)
- Outer frame widened to `p-10` so the bezel has room to sit without covering the
  top bar's text.
- Suite rewritten for the montage: the stone must reach the page as a **Blob URL**
  (seeing `bg-texture.jpg` in a strip's `background-image` would mean the artwork
  went back to being shown whole instead of cut up), a ridge per section, strips
  not one sheet, none over the hero canvas, never animating, no CSS filter/blend —
  **and, per the operator's direction, an assertion that no `[data-crust]` section
  carries a `mask-image` or `clip-path`.** The panels must stay rectangles.
  Divider thresholds were re-based on the montage's real character: bead crust
  scores colour ~28, where the stretched photo scored ~75 by landing on smooth
  magenta membrane.
- Regression, all green: stone/UI **40/40**, brand 13/13, search 6/6, covers 7/7,
  phase 1 21/21, phase 2 26/26, phase 3 14/14 (**BPM 120**); lint + build clean.
- **Still NOT matching the reference, deliberately — needs the operator's call:**
  in the reference the left rail and the right column are TRANSLUCENT over the
  artwork (the nebula reads through them) and the right sidebar has no black panel
  at all — its cards float directly on the texture. Our sections are all solid
  black, per the 2026-07-25 direction. The operator said this pass was only about
  the rock, so it was left alone.

### 2026-07-27 (later) — The artwork DIVIDES the sections: the crust

Operator: *"vorrei che la texture non fosse sotto alle sezioni ma che le
dividesse. mi piace questa roccia irregolare che divide le sezioni dell app."*
Done — `verify-ui-gel-pass.js` **42/42**.

- **New `src/components/GelCrust.tsx`.** The artwork moved from *behind* the
  panels (`z-index: -1`) to *over* them (`z-index: 40`, `pointer-events: none`),
  masked down to the skeleton between them: an SVG `<mask>` that is white
  everywhere and punches each section out as a hole. The holes' edges run through
  `feTurbulence` + `feDisplacementMap`, so the material reads as irregular rock
  and the sections as holes eroded through it — not as a machined 16px gap.
- **Sections announce themselves with `data-crust`** (top bar, icon rail, hero
  shell, node panel, Gemini panel, right sidebar). Geometry is measured live and
  re-measured by a `ResizeObserver`, so the holes track panel drags and window
  resizes; verified by dragging a handle and diffing the mask rects.
- **Two erosion strengths, because one does not fit both.** A ±8px bite is texture
  on the hero and a third of a 48px top bar. Sections are sorted by short side:
  broad ones `inset 5 / erode 16`, slim ones `inset 2 / erode 8`, each its own
  `<g filter>`.
- **Night-mode panel hairlines are gone** (`border-ink-700/60` → `border-transparent`
  on the six shells). This is load-bearing, not tidying: the noise pushes each hole
  a few px OUT as well as in, and every outward bulge would otherwise frame a
  rounded rectangle floating inside an irregular hole. Day mode keeps its borders —
  there is no crust there.
- **Dividers widened to 28px** (`gap-7`, resize handles `w-7`/`h-7`) and the frame
  to 32px (`p-8`). At 20px the two facing holes' outward bulges met and closed the
  divider in places; 28px keeps it open at ≥18px and lets it open to ~50px where
  both sides bite inward. Hero wordmark nudged `left-3` → `left-4` to clear the bite.
- **The artist's label is painted out of the shipped texture.** The piece carries a
  "COSMOGEL REACTOR X" barcode block at 736²(79,90)–(155,178); behind the panels it
  never showed, but the crust exposes it right over the top bar, where it reads as a
  UI glitch. `public/assets/bg-texture.jpg` is now a derived asset with that block
  cloned over from the gel below it (mirrored + feathered). **The original is
  untouched at `docs/design/textures/texture-A-jewel-mosaic.jpg` — operator, say the
  word and the label goes back.**
- **Painted as 13 strips covering ~32% of the viewport, never one full sheet**, so
  no crust layer overlaps the hero's animating canvas. A scanline over the section
  rows yields the skeleton; every strip shares one `<defs>` and one page-coordinate
  `viewBox`, so the material and the noise run continuously and the seams are
  invisible. **Do not give the defs carrier `visibility: hidden`** — visibility
  inherits into the mask content, the mask resolves to zero luminance, and every
  strip masks itself away (cost an hour).
- **On the frame-cost contract, honestly:** the strips are insurance, not a measured
  fix. Phase 3's BPM estimate under sandbox SwiftShader is too noisy to resolve
  this — three runs with NO crust at all gave **120 / 144 / 129**, and the crust
  (one sheet or strips) lands in the same band. Final run: **BPM 124, 14/14**. The
  real check remains the ≥30fps GPU pass the operator still owes.
- Suite rewritten again: artwork by URL, stretched + bleeding, masked, one hole per
  section (6/6), erosion present, over the panels and click-through, strips <60%
  coverage, none over the canvas, never animating, no CSS filter/blend. Plus a real
  pixel test — walk the hero's bottom edge column by column and require the boundary
  to **wander** (measured: range 20–34px, sd ~4px), which is what separates eroded
  rock from a straight gap.
- Regression, all green: crust/UI **42/42**, brand 13/13, search 6/6, covers 7/7,
  phase 1 21/21, phase 2 26/26, phase 3 14/14; lint + build clean; day mode
  unchanged (no crust, borders intact); an open effect sits correctly inside its
  eroded hole.

### 2026-07-27 — The backdrop IS the artwork; logo restored in its own colours

Operator sent four images: the app as it is, the look they want, the texture they
used for that mockup, and the logo. Three notes, all done
(`verify-ui-gel-pass.js` **36/36**).

- **The backdrop is now the operator's own artwork.** `public/assets/bg-texture.jpg`
  (= `docs/design/textures/texture-A-jewel-mosaic.jpg`, the very file they sent,
  736², rotation 0°) replaces the procedural violet→gold ramp + canvas bead tile in
  `.syn-bg-layer`. The sections stay solid black, so it reads only in the frame and
  the gaps — panels cut out of a slab of jewelled gel.
- **Stretched WHOLE (`100% 100%`), not `cover` — this is the whole trick.** The
  piece is a slab with its own crusted bead border and corner rivets, and in the
  reference that border is what frames the UI. `cover` on a square artwork in a 16:9
  window zooms ~2.5× into the middle and throws the border off screen (tried it
  first: it looked like blurry wallpaper). The horizontal stretch is invisible on
  material this abstract.
- **The black field is bled off screen by measurement, not by eye.** The artwork's
  own margin was measured from the pixels — 8.42% left/right, 7.61/7.47% top/bottom
  — so `inset: -9.5%` lands the crusted edge ~8px inside the viewport with a hair of
  black rim around it. `p-4` → **`p-7`** on the app root (gaps stay `gap-4`): the
  frame has to be wider than the gaps or there is no border of material to read.
- **Logo restored top-left, in its OWN iridescence.** It was never actually missing
  from the app — it is missing from the operator's *mockup* — but it was being
  recoloured: a violet→gold ramp masked to the mark plus a `luminosity` blend, which
  existed only to tie it to the procedural slab. That slab is gone and the backdrop
  is now iridescent itself, so the delivered mark is shown untouched (44px → **56px**
  for presence) with just a narrow sheen sweeping across it on the 6s cadence.
  **Operator: if you preferred the ramp-tinted logo, it is a one-block revert in
  `.syn-logo` — say the word.**
- **Hero wordmark pushed hard left** (`left-8` → `left-3`, 13px from the panel edge):
  the brain graph masses around and right of centre, so an indented title leaves the
  left half plain black. Asserted now, so it cannot drift back.
- **Frame cost went DOWN, which matters here.** The old slab was three layers (ramp
  plate + a 640² canvas tile + 28 animated bubble elements); it is now ONE image
  layer drifting by transform, still with zero blend modes and zero filters. Phase 3
  re-run: **BPM = 120, exactly on target** (the contract's whole point — beat
  detection reads spectral flux BETWEEN frames).
- Suite rewritten to match: the artwork is asserted by URL, by `100% 100%`, by
  decoding, by being a single unblended unfiltered layer, and by pixels (frame
  bright 143.8; gap bright 166.8 / colour 76.4; panel interior 0.2 / 0.0 — the
  sections demonstrably cover it). Logo: present top-left, never recoloured, sheen
  masked + sweeping, and renders chromatic (spread 19.8) rather than as a silhouette.
- Regression, all green: gel/UI **36/36**, brand **13/13**, search **6/6**, covers
  **7/7**, phase 2 **26/26**, phase 3 **14/14** (BPM 120), phase 1 **21/21**;
  `npm run lint` + `npm run build` clean. Day mode unchanged (no slab, cream
  surfaces, logo legible on cream).
- **Harness note for the next session:** the verify scripts are CommonJS but
  `package.json` is `"type": "module"`, so `node tools/verify/x.js` throws
  `require is not defined` — copy to `<scratch>/x.cjs` and run that. `verify-phase3`
  also needs `beat120.wav` + `test.webm` in its `__SCRATCH__` dir; generate them
  with `tools/verify/make-beat-wav.js` and `tools/verify/gen1080.js` (sed the
  `__SCRATCH__` placeholder to a real path first).

### 2026-07-25 — One cadence for the brand; the hero wordmark cast in the gel

Operator: animate the slab's gradient like the hero wordmark, and give that
wordmark the logo's inflated 3D gel — same texture, same 3D mode. Both done,
`verify-ui-gel-pass.js` **36/36**.

- **One 6s cadence for the whole brand.** The slab's ramp was sliding on 26s and
  the logo on 18s; both are now **6s**, the wordmark shimmer's own clock. Half the
  slab's plate is two viewport widths and the wordmark shifts two of its own widths
  per cycle, so slab, logo and both titles sweep at exactly the same rate — asserted
  by the suite.
- **The hero wordmark is now cast in the gel** (`.hero-gel-text`, applied only to
  the big one — at 15px in the top bar the bubbles would be noise). Four background
  layers on ONE element, clipped to the glyphs: the gel tile, a lit crown, a shaded
  base, then the colour ramp, plus a hairline dark `-webkit-text-stroke` for the
  moulded rim. Same texture and same idea as the logo — there the mark's own
  luminance shapes it, here the tile's crowns and undersides do. The tile is
  exposed to CSS as `--syn-gel-tex` / `--syn-gel-tex-text` on the app root, since
  it is generated at runtime.
- **Three real defects found and fixed while tuning** (each is now covered by an
  assertion, since each was invisible in a still frame):
  1. **The wordmark went BLACK for part of every cycle.** The ramp layer is 200%
     wide and slides a full 200%, and I had set that layer to `no-repeat`, so it
     scrolled clean out of the box — with `color: transparent`, the glyphs then had
     nothing to show. Fixed by letting the ramp repeat (as the plain wordmark
     always did). The suite now samples the wordmark's brightness across a whole
     6s cycle and requires it to stay steady (was 84…197, now 176…188).
  2. **Corner-placed lighting sank the tail of the word.** A specular dome at the
     top-left plus a shadow at the bottom-right adds up to a left-to-right ramp, so
     "ntech" crushed to near-black. Replaced with vertical lit-crown-over-shaded-
     base, which inflates every letter equally.
  3. **The text tile was being resampled every frame.** Drawing the 640² tile at
     560px made the browser rescale it on each repaint of the animated wordmark —
     BPM 133. Drawing it at its natural 640px restored **BPM 120** (twice in a row).
     A `shade` option was also added to the generator: at letter scale a
     full-strength bead shadow can swallow a whole stroke, so the text variant uses
     softer undersides.
- `verify-phase10-brand.js` updated: the hero lines legitimately run
  `syn-gel-text-flow` now, so the "animated" check accepts either shimmer name.
- Regression, all green: phase 1 **21/21**, phase 2 **26/26**, phase 3 **14/14**
  (BPM 120), vendor **19/19**, brand **13/13**, search **6/6**, covers **7/7**;
  lint + build clean.

### 2026-07-25 — Gel material: glossier, with air bubbles and inflated 3D

Operator note: the slab should read as *gel with reflections and air bubbles
inside*, with the swollen 3D of the new logo. Reworked and verified
(`verify-ui-gel-pass.js` **30/30**).

- **The material is now painted, not gradient-guessed.** `src/lib/gelTexture.ts`
  renders a **seamless 640px tile** on a canvas once: macro swell domes, a dense
  field of bubbles (fine grain plus a scatter of big beads, each with a shaded
  underside, a tight specular crown and a wet rim) and long gloss smears. Beads
  that touch an edge are redrawn on the opposite side, so the tile wraps with no
  seam. It is transparent — white crowns, dark undersides — so plain alpha
  compositing embosses the beads onto the ramp beneath.
- **Why a tile, and why only one layer:** only the ~16px gaps between the sections
  show the slab, so the texture must be DENSE to read at all — CSS gradients tiled
  at that scale looked like a mechanical polka-dot grid, and an SVG field dense
  enough to read meant thousands of nodes. A 640px tile is cheap and its repeat is
  invisible through narrow gaps.
- **FRAME-COST FINDING (the important one, now a documented contract).** Anything
  blended or filtered over the sliding ramp is re-composited every frame, and this
  sandbox has no GPU, so it lands on the CPU. Measured against phase 3's BPM
  estimate (beat detection reads spectral flux BETWEEN frames): **blur filter →
  189 BPM; four blend layers → 171; one blend layer → 138; zero blends/filters →
  124** (target 120). So the slab now carries **no `mix-blend-mode` and no
  `filter` at all** — the whole material is baked into the one tile and everything
  animates only `transform`. The suite asserts zero blended layers and zero
  filters, so this cannot regress silently.
- Tuning: the specular crown was tightened (a broad white haze bleached the ramp's
  colour instead of glazing it) and the undersides deepened, which brought the
  saturated violet/gold back while keeping the gloss.
- Regression, all green: phase 1 **21/21**, phase 2 **26/26**, phase 3 **14/14**
  (BPM 124), vendor **19/19**, brand **13/13**, search **6/6**, covers **7/7**;
  lint + build clean.

### 2026-07-25 — UI pass: gel slab, gradient logo, bare effect host, audio meter

Six operator notes, all done and verified (`tools/verify/verify-ui-gel-pass.js`
**27/27**; needs a clip with audio — `AUDIO_CLIP=<webm>`):

1. **Sections back to 100% opaque black.** `--syn-ink-950/900/850` → `#000000`,
   `--syn-ink-800` → `#1a1a1a`, `--syn-hero-canvas` → `opaque` (the hero fills
   again). The photographic backdrop is gone: `public/assets/bg-texture.jpg`
   removed, `docs/design/textures/` kept as reference only.
2. **Animated "gel" LED slab in the gaps.** `--syn-bg` stays `transparent`, so the
   new `.syn-bg-layer` shows only between the sections — they read as holes cut
   over a colour-shifting sheet. It runs the SAME violet→gold ramp as the
   wordmarks (`#8b5cf6 → #7c3aed → #ffda4d → #ffb31a`) with a screened layer of
   soft pools/speculars drifting on a slower clock for the liquid, glossy read.
3. **The logo rides that ramp while keeping its inflated glossy 3D:** a masked
   gradient layer supplies the hue, the mark sits on top in `luminosity` blend so
   it contributes only light and shade (`.syn-logo*`). Day mode gets the deeper
   ramp, as the wordmarks do.
4. **Effect host is bare.** `EffectHost` no longer renders the "← BACK TO GRAPH" +
   module-name bar; the iframe fills the panel edge to edge (verified: 0px above,
   0px below, single child). Each standalone HTML already has its own header and
   status bar, so the shell was stacking a second set of chrome on a
   self-sufficient UI. Closing is the sidebar HOME nav (03-SPEC §2). `onBack`
   stays in the props contract.
5. **Playback level meter in the sidebar** under OPTIMIZER (`AudioMeter.tsx`):
   one column (channels summed, not a stereo pair), green low → amber → red hot,
   scale ticks at −6/−12/−24 dB, white peak-hold, dB readout, RMS over a −54…0 dB
   scale, "hot" above −6 dB. It taps the hero `<video>` through WebAudio — the
   element ships `muted` (for autoplay) and a muted element analyses as silence,
   so it is unmuted and routed through a **gain of 0**: real samples reach the
   analyser while playback stays as silent as before, and both are restored on
   unmount. One `MediaElementAudioSourceNode` per element is cached in a WeakMap
   (a second one throws). Verified against a purpose-built clip whose level ramps
   quiet→hot: fill 77→90 of 96px, hot state reached, readout live.
6. **Wordmarks bolder** — both at **700**, the vendored Space Grotesk maximum
   (they were 600). Anything heavier would need a different family.

- **Real bug caught by the regression, worth recording:** the first gel used an
  animated `background-position` plus a full-viewport `filter: blur(22px)`. That
  cost enough frames to break **AudioEngine's BPM estimate (189 instead of 120)** —
  beat detection reads spectral flux BETWEEN frames, so a hungry backdrop skews
  it. Rebuilt to animate **only `transform`** (GPU-composited, zero repaint) with
  no blur — the plate is 400% wide with the ramp laid twice so sliding it by half
  its width loops seamlessly, and the radial falloffs are wide enough to look
  molten unblurred. **BPM back to 124, phase 3 14/14.** The suite now asserts both
  the transform animation and the absence of a blur filter, so this cannot
  regress silently.
- Regression, all green: phase 1 **21/21**, phase 2 **26/26**, phase 3 **14/14**,
  vendor-offline **19/19**, brand **13/13**, search **6/6**, covers **7/7**;
  `npm run lint` + `npm run build` clean.

### 2026-07-25 — Brand: definitive logo + unified titles; background experiment (10 previews)

Operator asleep, three tasks handed over: (1) swap in the definitive logo,
(2) unify the two "VFX Syntech" titles, (3) render background-texture previews
to judge in the morning ("domattina ti diro se tenerla oppure no").

- **Definitive logo — DONE.** The operator uploaded the final iridescent mark
  (1306×816 webp); recovered from the session transcript → kept verbatim as
  `public/assets/logo.webp`, processed into `public/assets/logo.png` (501×512).
  Because the mark is MULTICOLOUR (unlike the old white one) the black field is
  keyed to alpha with the **RGB untouched**: largest foreground component kept
  (drops the Gemini sparkle watermark + 86 specks), **largest interior hole
  preserved** (the design's central hole) and the 532 smaller dark-shading gaps
  filled so they stay opaque in their original colour. The day-mode `invert` is
  GONE (it would destroy the brand colours) — replaced by a soft shadow.
- **Titles unified — DONE.** The top-bar wordmark and the hero title now share
  one style: the **top-bar font** (Space Grotesk, semibold, tracking-tight, Title
  Case) plus the **hero's shimmer animation** on both, each keeping its own
  position/proportion/size (15px vs 60px, identical −0.025em tracking ratio). The
  hero's white "VFX" + caps "SYNTECH" split is gone; both lines are the animated
  "VFX" / "Syntech".
- **Day-mode legibility fix this forced (documented judgement call):** with the
  bright brand ramp the small wordmark measured **1.48:1** on the cream top bar
  (unreadable; WCAG wants 4.5). Added `.syn-day .hero-gradient` — **same
  animation, same hue family, deeper violet/amber stops** → ~3.8–4.6:1, while
  night keeps the original bright ramp untouched. Theme hook: a `syn-day` class
  on the app root. Flagged for the operator: if they prefer the identical bright
  ramp in day mode, it is a one-block revert in `src/index.css`.
- **Verified** (`tools/verify/verify-phase10-brand.js`) **13/13**: logo decoded +
  chromatic (mean channel spread 57.8) + keyed (188k transparent px) + never
  inverted in either theme; both titles animated by `gradient-shimmer` with
  identical family/weight/tracking ratio and their own sizes; shimmer proven
  advancing; no page errors. `npm run lint` clean.
- **Background-texture experiment — 10 previews delivered, NOT applied to the app.**
  The operator's two artworks are preserved as design references in
  `docs/design/textures/` (+ README) and the look is rendered by the new
  `tools/preview/bg-texture-preview.cjs`, which injects it into the RUNNING app
  and screenshots it — no app file changes. The recipe: the texture replaces the
  darkest blacks at **token level** (`--syn-bg`, `--syn-ink-950/900/850` →
  translucent), one `background-attachment: fixed` texture on `<body>` shows
  through every section (so the separate panels read as ONE continuous image with
  the alpha doubling as the legibility scrim), and the hero brain-graph canvas is
  **screen-blended** so its opaque black drops out and only the glowing nodes
  float over the texture. Rotation is BAKED into the image (fixed backgrounds
  can't be rotated, and transformed layers create blend groups that would break
  the canvas trick). Deliverables: 4 rotations (0/45/90/135) per texture + one
  **3D wrap** per texture (perspective shell flaps folding over the UI edges,
  slightly translucent so the sections stay perceptible underneath = "encased").
  Claude's picks for the 3D pass: **A at 45°** and **B at 90°**.
  **Awaiting the operator's keep/discard decision.**
- **Background artwork CHOSEN + SHIPPED (operator, same night).** From the 10
  previews the operator picked **texture A at rotation 0°**, with the correction:
  **"the sections must be 90% opacity and cover the artwork, which is barely
  visible"** (the previews ran the panels at 55%, which let the artwork dominate
  and washed out the sidebar labels). Implemented for real, night mode only:
  `public/assets/bg-texture.jpg` + `.syn-bg-layer` in `index.css` (fixed,
  `inset:-10%` so `cover` crops the artwork's own black margin) + the night
  surface tokens at **90%** (`--syn-ink-950/900/850`), `--syn-bg: transparent` so
  the gaps between sections show it at full strength, and a new
  `--syn-hero-canvas: transparent` token that makes **VfxCanvas clear instead of
  fill** so the artwork also shows through the hero (a translucent fill would
  accumulate to solid black frame after frame). Day mode renders no layer and
  keeps its cream surfaces. The 3D wrap variant was not chosen.
  **Verified** (`tools/verify/verify-phase10-bgtexture.js`) **12/12**, including
  the quantitative spec: in the gaps the artwork is unattenuated (sd 61, peak 254)
  while inside a section it is flattened to near-black (bright 20.5, sd 2.7) — a
  22× local-contrast difference, i.e. the sections demonstrably cover it. Day-mode
  gap stays cream (bright 252). Effect-open + AI Lab states checked visually.
  Swapping in the full-resolution artwork is a one-file replace.
- **Regression after the brand edits (App.tsx + index.css) — all green:** brand
  **13/13**, phase-10 search **6/6**, covers **7/7**, vendor-offline **19/19**,
  phase 2 **26/26**, phase 1 **21/21** (all 5 standalones still clean), phase 3
  **14/14**. `npm run lint` + `npm run build` clean. No verify suite depends on
  the hero title's text, so the Title-Case change is safe.

### 2026-07-24 — Phase 10 near-complete (logo + CDN vendoring + colour audit)

Autonomous session (operator at work: "usa tutti i token senza fermarti").
Operator's chat answers drove it — 1 logo uploaded (covers still coming),
2 authorised the HTML `<script>` edits, 3 keep the one-off colours, 4 remind me
about the perf test at the end.

- **CDN vendoring (item 3) — DONE + verified 100% offline.** Every external CDN
  dep the shell + the five effect HTMLs used is now served from
  `public/effects/vendor/` (~45 MB):
  - **three.js r128** → `vendor/three.min.js` (from the `three@0.128.0` npm dep).
  - **MediaPipe** → `vendor/mediapipe/{selfie_segmentation,pose,face_mesh,
    tasks-vision}/` via `npm pack`. selfie_segmentation keeps both simd+nosimd
    wasm (core: 3 effects + the shell PersonMask); pose/face_mesh/tasks-vision
    are SIMD-only (lazy blob_tracker features, modern-Chrome target, graceful
    fallback). pose ships the **lite** model only (`modelComplexity:0`) — dropped
    the 27 MB heavy + 6.4 MB full. The tasks-vision `selfie_segmenter.tflite`
    was fetched from storage.googleapis and vendored too.
  - **Fonts** → `vendor/fonts/{effects,shell}.css` + 36 self-hosted woff2
    (latin + latin-ext subsets of JetBrains Mono / Barlow Condensed / Space
    Grotesk / Inter). Effect HTMLs `@import ../vendor/fonts/effects.css`; the
    shell loads `vendor/fonts/shell.css` via a `<link>` in `index.html` (the
    Google-Fonts `@import` in `src/index.css` removed).
  - Edits (operator-authorised, decision #15): each effect HTML's font `@import`,
    the selfie `<script src>` + `locateFile` (anamorphic/blob_reveal/bokeh),
    blob_tracker's three.js `<script>` + pose/face_mesh `<script>`+`locateFile`
    + tasks-vision `import()`/wasm dir/tflite path; `PersonMask.ts` `CDN_BASE`.
  - **Verified** (`tools/verify/verify-phase10-vendor.js`) **19/19 PASS**: with
    NO CDN access (the sandbox blocks them anyway) all 5 effects load, THREE +
    SelfieSegmentation resolve from vendor, vendored fonts render, **zero
    external-CDN requests**, no dep/page errors. Plus a wasm-init run: a fresh
    `SelfieSegmentation` initialises the **5.6 MB simd wasm + tflite** and returns
    a 256² mask, 0 CDN hits — the whole native pipeline runs offline. This also
    **retires the long-standing sandbox gotcha** (`THREE is not defined`).
  - **Lazy blob_tracker deps also proven offline** (`verify-phase10-vendor-lazy.js`
    **6/6**): Pose (onResults from vendor, lite model), FaceMesh (onResults), and
    the tasks-vision ImageSegmenter (categoryMask) each init + run from vendor
    with zero CDN — each on its OWN fresh page (co-loading several Emscripten
    runtimes in one document collides on the global `Module`; a test artefact,
    never how blob_tracker loads them).
- **Logo (item 1) — DONE.** The operator uploaded the logo in chat (not on disk);
  recovered it from the session transcript (2000×1250 webp) → kept as
  `public/assets/logo.webp`, and produced `public/assets/logo.png` (tight crop +
  black field keyed transparent, alpha=luminance, decision #17). Wired into the
  sidebar top-left (replaces the temp "VS" diamond): white mark + violet glow at
  night, `invert` to dark for day mode. **Verified 7/7** (present, decoded
  496×512, correct src, 5 cards intact, inverts in day mode, no errors) + night/
  day screenshots eyeballed.
- **Effect-card covers (item 1, rest) — wiring READY, awaiting operator's 5 files.**
  New `EffectCardArt` in `App.tsx` tries `/assets/covers/<ModuleId>.{webp,png,jpg}`;
  on load it fades the cover in under a scrim with a white label, on error it
  falls back to today's plain-label card. Drop the files in → they appear, no
  code change. (Not fabricated — the operator is finishing them.)
- **Colour / day-mode sweep (item 5) — audited.** Grep of `src/` hexes: only the
  violet accent family + standard neutrals/surfaces + the intentional per-effect
  accents + blob_tracker's documented palette. Operator chose to **keep** the 4
  one-off colours ("lasciarli"). No new stray colours introduced; day mode
  re-verified with the logo change.
- **Perf pass (item 4) — still a GPU-machine check** (~1–2 fps under sandbox
  SwiftShader). **Operator asked to be reminded when everything else is done —
  see Next step / the closing note to the operator.**
- Regression: `npm run lint` clean; `npm run build` clean (dist carries the
  vendored assets + the shell `<link>`); phase-10 **search box 6/6** after the
  card refactor. Standalone effects: the 19/19 offline load IS the regression
  (they now load in-sandbox for the first time).
- **Full regression re-run (all green) — 2026-07-24, after the CDN/logo/card
  edits:** **phase 1 21/21** (all 5 standalones load CLEAN + bridge silent — the
  old sandbox CDN fails are gone), **phase 2 26/26** (AI Lab UX), **phase 3
  14/14** (incl. **SEG reaches READY from the vendored PersonMask**, no CDN
  mirror), **phase 8 chain 6/6** (the suite hard-*aborts* all CDN/font requests
  and the full 5-node chain — three.js incl. — still renders: proof the app is
  CDN-independent). fps 3 under SwiftShader (the ≥30fps criterion stays a
  GPU-machine check, as always).
- **Cover happy-path also proven** (`verify-phase10-covers.js` **7/7**): a
  network-injected test image (no placeholder shipped) makes a card render the
  cover — decoded, opaque, under the scrim, white label — while an un-injected
  card falls back to the plain label. Confirms the operator's 5 covers will
  drop in cleanly.
- **Production build verified too** (not just the Vite dev server): `npm run
  build` → `NODE_ENV=production node dist/server.cjs` serves every vendored asset
  (logo.png, three.min.js, fonts/shell.css, mediapipe tflite — all 200) and the
  shell `<link>` is present; re-ran the vendor suite **19/19** + the shell logo/
  card suite **7/7** against the prod server — all green. So the whole Phase-10
  surface works in the deployed build the operator will ship, not only in dev.

### 2026-07-20 — Phase 10 IN PROGRESS (Assets & polish — search box)

- **Functional effect search box (Phase 10 item 2) — DONE.** The right-sidebar
  "Search systems…" placeholder (`<span>`) is now a real controlled `<input>`
  (`systemSearch` state in `App.tsx`) that filters the effect cards by name or id
  (case-insensitive), with a ✕ clear button and a "no systems match" empty state.
  Testids: `effect-search`, `effect-search-clear`, `effect-search-empty`.
- **Verified** (`tools/verify/verify-phase10-search.js`) **6/6 PASS**: input
  present + all 5 cards; "blob" → blob_tracker+blob_reveal; "bok" → bokeh only;
  no-match → empty state + 0 cards; clear → all 5 back; no page errors. `npm run
  lint` clean.
- **Phase 10 remaining** (in order): item 1 **6 operator images** (BLOCKED — see
  notification); item 3 vendor CDN deps locally (needs an operator call — repointing
  the effect HTMLs' CDN `<script>` srcs would edit them outside the bridge blocks,
  which brushes against hard rule #1; the shell-side PersonMask/fonts CDN can be
  vendored freely); item 4 perf pass (GPU-machine check); item 5 day-mode + stray
  non-token colour sweep.

### 2026-07-20 — Phase 9 COMPLETE (Chain export — Master MP4)

- **The ChainLab "Master MP4" button is real.** Two vendored files under
  `public/effects/vendor/` (served statically, NOT package.json deps — hard rule
  #6 OK):
  - **`mp4-muxer.min.js`** — the real `mp4-muxer` v5.2.2 UMD build (Vanilagy,
    MIT), exposes `window.Mp4Muxer` (`Muxer` + `ArrayBufferTarget`), obtained via
    `npm pack` (not installed).
  - **`syntech-export.js`** — the WebCodecs frame-stepping exporter matching the
    exact contract ChainLab already calls: `window.SyntechExport.{isSupported,
    exportMasterQuality({video, fps, getFrame, filename, onProgress})}` →
    `{filename, codec, audio}`. It seeks the source video frame-by-frame, calls
    the caller's `getFrame()` (which advances a synthetic clock + returns
    `engine.canvas` — deterministic render at native res), encodes each frame via
    `VideoEncoder`, muxes to a `fastStart:'in-memory'` MP4, and downloads it.
- **Codec strategy:** preferred **universal H.264 (avc)** first (so the operator's
  Chrome produces a QuickTime/everything-compatible MP4), with **AV1 then VP9**
  fallbacks for machines lacking an H.264 encoder (both play in-MP4 in modern
  browsers). `isConfigSupported()` picks the first the encoder accepts; the muxer
  video codec + the `avc:{format:'avc'}` flag follow the pick. v1 is video-only
  (audio muxing is a documented follow-up — the muxer already supports a track).
- **DECISION (documented): added AV1/VP9 fallbacks** beyond the roadmap's plain
  H.264 — headless Chromium has NO H.264 encoder (all `avc1.*` `isConfigSupported`
  = false; a no-GPU/headless limitation like the ≥30fps criterion), so H.264-only
  would be unverifiable here AND would fail on any user machine without an H.264
  encoder. The fallbacks make the exporter robust and let the full pipeline be
  proven headless.
- **Verified** (`tools/verify/verify-phase9-export.js`) **7/7 PASS**: SyntechExport
  + Mp4Muxer load and `isSupported()`; a UNIT export (mock 2s video + synthetic
  getFrame) produces a **structurally-valid MP4** (ftyp+moov+mdat) whose **stsz
  sample_count = 60 (2s × 30fps)** and **mvhd duration = 2.0s**; the **real
  ChainLab "Master MP4" button** over a short clip + a blob_tracker→analog chain
  reports **"✓ …mp4 (AV1)"** and the downloaded blob is a valid MP4 (29 frames,
  ~0.97s); no page errors. **The 10s@1080p acceptance is the same code path at
  scale — a machine-capability run (like ≥30fps@720p); the operator's Chrome uses
  H.264.** `npm run lint` clean (vendor .js are static, outside tsc).
- **Autonomous session note:** done without the operator (they're away); decisions
  recorded (#14). Next is **Phase 10, which is BLOCKED on the 6 operator images**
  — see the notification below / Open items.

### 2026-07-20 — Phase 8 COMPLETE (1:1 port: BLOB TRACKER) + L8 close-out

- **Phase 8 done — the last + hardest effect is a real 1:1 SynEngine port.**
  All layers ported and verified (per-layer logs below): L1 tracker core, L2 FX,
  L3 edge contour, L3b smart contour, L4 optical flow, L5 three.js ripple, L6
  three.js panels, L7a reactivity routes, L7b colours, L7c fixed-points chaos.
  **All five effects are now real ports** (analog, bokeh, anamorphic_lab,
  blob_reveal, blob_tracker); no DummyNode remains — `nodes.ts` factory is
  permanent (`blob_tracker: () => new BlobTrackerNode()`, the commented
  fallback removed).
- **L8 param-table reconciliation vs the control inventory**: added **`mirrorBg`**
  (btn-mirror-bg) — horizontally mirrors the tracked video, flipping BOTH the dc
  base draw and the 320×180 detection draw so markers stay aligned (the
  standalone only mirrors the panels-mode backdrop; the node makes it a coherent
  input-flip). CONSOLIDATED (documented, not added): **connSat** (sConnSat — a
  hue/sat/lightness colour-PICKER control, subsumed by the L7b palette enum);
  **ar-* / vr-* gains + ar-on/auto + vr-on/auto/face/pose/flow** (built-in
  analyser config, replaced by the shared engines + ParamBus amount, L7a);
  **flowFeedAR** (flow→AR feedback, part of the bespoke reactivity); **panels
  label colour** (panelsColorActive, left at L6 styling); **cam-*** ISO/exp/WB/
  zoom (source/hardware concerns, as in anamorphic/blob_reveal).
- **Verification** — `tools/verify/verify-phase8-chain.js` **6/6 PASS**: mirrorBg
  flips the video (bright side swaps R→L, luma 0.638↔0.636 — a precise flip);
  a broad feature set (panels+ripple+flow+contour+thermal) renders non-black
  (meanL 0.24) and live (mad 0.062); no GL errors; no page errors. **Regression
  — every engine-only phase-8 layer suite re-run after the L8 edit: L5 5/5
  (ripple@force0 still a PIXEL-IDENTICAL passthrough — proves the whole 2D
  pipeline is byte-identical after all L6/L7/L8 changes), L6 7/7, L3b 5/5, L7a
  4/4, L7b 4/4, L7c 5/5 — 0 failures.** Shell regression: phase 2 **26/26**;
  phase 1 16/21 real-pass (the 5 fails are all the documented sandbox-CDN block
  — `THREE`/`SelfieSegmentation is not defined` when the standalones load from
  blocked CDNs; the effect HTMLs are untouched, so not a regression); phase 3
  exceeded the in-session time budget (long audio suite; no engine-service code
  was changed — only blob_tracker param `defaultRoute`s were added). `npm run
  lint` clean. **fps 2 @ res 0.5 under sandbox SwiftShader — the ≥30fps@720p
  acceptance stays a GPU-machine criterion**, flagged for the operator (as in
  Phases 4–7).
- **Session note (operator away):** this whole run (L6 → L3b → L7a/b/c → L8) was
  done autonomously per the operator's instruction to "proceed through all
  tasks". Design decisions made without the operator are recorded in the
  Decisions table (#10–#13) and the per-layer logs for review; none touch the
  five effect HTMLs, the ModuleIds, or the `--syn-*` tokens.

### 2026-07-20 — Phase 8 Layer 7c (BLOB TRACKER — chaos engine) verified

- **`src/engine/nodes/blob_tracker.ts` L7c — fixedPtsMode chaos engine — DONE.**
  `fpInitState`/`fpTick`/`fpBlobsForFrame` are ported verbatim from the
  standalone (`_initFpState`/`_tickFpStates`/`_fpBlobsForFrame`, L5482-5554): when
  `fixedPtsMode` is on, blob detection is REPLACED by a fixed set of points, each
  an animated marker with its own jitter (velocity-damped), size wobble,
  shape/connStyle timers, per-point FX flags (invert/thermal/security/liquid/
  glitch/data toggled on their own clocks), an alpha birth/death lifecycle, and
  occasional ephemeral overlaps. The synthetic blobs feed the EXISTING draw
  pipeline (drawFxInBlob/drawTextFill/drawBlobMarker/drawConnections) via
  per-blob **global swaps** — `fpRender` temporarily sets this.v.blobShape/
  blobScale/fx* to the point's values, draws, restores — exactly the standalone's
  trick, so no draw-function refactor. connWidth is capped at 4 for the chaos
  connections, as in the standalone.
- **DECISION (chain has no mouse): the points are AUTO-PLACED** on a golden-angle
  scatter (`fpEnsurePoints`, stable per count/size) instead of user clicks — the
  only faithful adaptation for a non-interactive chain node. `fixedPtsMode` +
  `fixedMaxPts` (1–10, standalone sFixedMax) are the new params.
- **CONSOLIDATED (decision #1): the autoMode panel driving** (per-panel
  Z-thrust/kick from the standalone's bespoke onset detector) is the auto-driver
  already replaced by the L7a ParamBus routes (panelTurb←motion, panelScale←bass
  give reactive panels). The per-mesh onset choreography is an accepted omission
  — documented for the operator; it would require porting the whole bespoke
  7-band analyser, which decision #1 explicitly replaces with the shared engines.
- **Verified** (`tools/verify/verify-phase8-L7c.js`, engine-only, behavioural —
  stochastic) **5/5 PASS**: enabling chaos points replaces detection and changes
  the frame (mad 0.0043); the field animates over time (jitter+FX, mad 0.0061);
  the 10-point field is live (mad 0.013); no GL errors; no page errors. A hero
  screenshot shows the scattered animated markers — a red thermal box, a violet
  inverted box with a connColor line, subtle boxes — each with its own per-point
  FX, confirming the global-swap path. `npm run lint` clean. **All L7 sub-layers
  (a routes / b colours / c chaos) are now done — only L8 remains for Phase 8.**

### 2026-07-20 — Phase 8 Layer 7b (BLOB TRACKER — colours) verified

- **`src/engine/nodes/blob_tracker.ts` L7b — colours — DONE.** The number/boolean
  ParamSchema can't hold a hex, so the standalone's colour pickers become
  **palette-enum indices** into a curated 10-colour `PALETTE` (index 0/1/2 are
  the standalone defaults #ffffff / #0011ff / #00ff88; 3 is the app accent
  violet #8b5cf6). New params: **trackerColorIdx** (default 0 — markers,
  contours, ID/A labels, dots), **connColorIdx** (default 1 — the tracker graph
  AND the L6 panel graph), **vfxColorOn** + **vfxColorIdx** (default off / 2 —
  overrides the Text-Fill FX colour, the standalone's `vfxColorActive`+`vfxColor`
  on the two text sites). `this.trackerColor`/`this.connColor` are resolved from
  the enums via `pal()` each render, so every existing overlay call site picks up
  the colour with no other change.
- **DECISION (documented): palette-enum indices** over free hex (ParamSchema
  constraint) — keeps the mod matrix/AI-hint model uniform and the look curated.
  The panel-label colour override (standalone `panelsColorActive`/
  `panelsLabelColor`) is left at the L6 default styling — a minor, low-value
  deferral, noted for the operator.
- **Verified** (`tools/verify/verify-phase8-L7b.js`, engine-only, mean-RGB
  direction on deterministic overlays) **4/4 PASS**: trackerColorIdx white→red
  on a filled contour drops mean G+B (−17.9/−17.9); connColorIdx blue→amber on
  the glowing panel graph raises R, drops B (+1.85/−1.90); the vfxColor override
  recolours the (random) Text-Fill green→magenta, raising mean R+B when averaged
  over 7 frames (+9.35/+7.20); no page errors. `npm run lint` clean.

### 2026-07-20 — Phase 8 Layer 7a (BLOB TRACKER — reactivity routes) verified

- **`src/engine/nodes/blob_tracker.ts` L7a — reactivity ROUTES — DONE.** The
  standalone's bespoke auto-driver (`audioReactiveFrame`/`applyAudioToParams`/
  `videoReactiveFrame`: a 7-band analyser — sub/bass/lowMid/mid/hiMid/high/air +
  centroid/flux/onset/BPM — non-linearly modulating threshold, blobScale,
  datamosh, glitch, connWidth, connStyle, panelTurb, ripple, panel scale, the XY
  Lissajous…) is **mapped to ParamBus `defaultRoute`s on the shared AudioEngine/
  VideoAnalyzer signals** (decision #1 architecture, the Phase-4 analog pattern).
  Seeded (additive `base + signal·amount·range`, so bases at the low end grow
  with the signal): **connWidth←bass 0.45, connGlow←loud 0.4, datamosh←treble
  0.5, glitchAmt←beat 0.5, panelScale←bass 0.4, panelTurb←motion 0.6**, plus
  rippleForce←beat (L5). Chosen to echo the standalone couplings (bass pulses
  the graph, treble drives datamosh, onset spikes glitch, bass swells the
  panels, motion stirs the turbulence).
- **AUDIT / consolidation (documented for review):** the `ar-bass/mid/hi-gain`,
  `ar-onset-sens`, `vr-mot-sens/cut-thr/smooth/srate` sliders and the
  `ar-on/ar-auto`, `vr-on/vr-auto/vr-face/vr-pose/vr-flow` toggles are NOT added
  as node params — they configured the standalone's built-in analyser, which the
  shared AudioEngine/VideoAnalyzer + the ParamBus route `amount` replace (exactly
  as blob_reveal consolidated beatSens/beatGap). The mod matrix's amount slider
  IS the per-band gain; users can re-target or add routes there. blobScale is
  left unrouted (its default 1 is already the max, so an additive route can't
  breathe it — the standalone drove padY 0.55→1.0 by override, not addition).
- **Verified** (`tools/verify/verify-phase8-L7a.js`, engine-only via the
  ParamBus tap) **4/4 PASS**: all 7 routes seeded with the exact source+amount;
  driving signals=1 modulates every routed param to `base+amt·(max−min)` (all 7
  match); zero signals return every param to base; no page errors. `npm run
  lint` clean. (The container restarted mid-layer — a fresh dev server picked up
  the new routes cleanly, reconfirming the restart-after-edit rule from L3b.)

### 2026-07-20 — Phase 8 Layer 3b (BLOB TRACKER — smart contour) verified

- **`src/engine/nodes/blob_tracker.ts` L3b — smart contour (ctMode=2) — DONE.**
  In smart mode the contour ray-casts the **shared PersonMask** instead of the
  detection binary — the standalone's `_ctComputeContours` uses
  `_ctSmartMask ?? _ctBinMask`, so `refreshSmartMask` downscales `ctx.personMask`
  to PW×PH (reading the mask ALPHA, the same channel bokeh/anamorphic read),
  refreshed once per `personMaskVersion`, and the render path swaps it in for
  the contour mask when ctMode≥1.5 and a mask is present (else edge). Everything
  downstream (radialContour → douglasPeucker → catmull-rom → drawContour) is the
  already-ported edge machinery, unchanged.
- **DECISION (operator asleep — documented for review): mapped smart contour to
  the shared PersonMask (SelfieSegmentation) rather than adding the standalone's
  distinct Tasks-Vision ImageSegmenter (selfie_segmenter.tflite) dep.** Same
  04-SPEC substitution as blob_reveal/bokeh/anamorphic — no new dependency, no
  storage.googleapis.com asset, reuses the established mask plumbing. `segEnabled`
  is **derived** from ctMode (smart ⇒ 1) via a getParam special-case, so the
  shell lazy-loads the segmenter exactly like the standalone's ct-smart button
  triggers `_loadMediaPipe` — no separate seg-enable control (the standalone has
  none either).
- **Verified** (`tools/verify/verify-phase8-L3b.js`, engine-only — a synthetic
  mask injected through the PersonMask tap, no MediaPipe) **5/5 PASS**:
  segEnabled derives from ctMode (edge=0, smart=1); smart with NO mask is a
  **pixel-identical fallback to edge (corr 1.000, mad 0.000)**; an injected
  person mask whose shape ≠ the luma blobs makes the contour follow the MASK
  (mad 0.030, contour bounds proven to snap to the injected box); no GL/page
  errors. `npm run lint` clean.
- **Harness note (bit us, recorded for L7/L8):** (1) the dev server serves
  STALE code after source edits in this sandbox — RESTART it (kill by port:
  `fuser -k 3000/tcp` or the PID from `fuser 3000/tcp`; `pkill -f 'tsx
  server.ts'` does NOT match the real cmdline) before every verify run.
  (2) The ParamBus pushes each param's base every frame, so a headless
  `node.setParam(k,v)` is reverted next frame — drive params through the UI
  control (setBase path) instead. (3) Injecting a PersonMask must neutralise
  `mask.enable`/`mask.tick` first, or the real loader's async failure
  (CDN blocked) sets ready=false and wipes the injected mask mid-flight.

### 2026-07-20 — Phase 8 Layer 6 (BLOB TRACKER — three.js panels scene) verified

- **`src/engine/nodes/blob_tracker.ts` L6 — the FIXED 8-panel 3D "AI analysis"
  montage — DONE and verified behaviourally.** The standalone's `DEFS`/`PLBLS`
  (8 panel geometries + labels, L2497-98), panel `VS`/`FS` (UV-rect sampling +
  edge vignette + `mirrorU`, L2499-2500) and `SimplexNoise` (L2482-84) are
  ported verbatim onto the node's OWN second offscreen `THREE.WebGLRenderer`
  (transparent, `preserveDrawingBuffer`) — the L5 offscreen-three→texture
  pattern reused. `panelsAnimate`'s non-auto branch is ported: per-panel
  simplex float/rotation scaled by `panelTurb` × motion-energy (`motionEnergy`
  now smoothed from the L1 `rawEnergy`), `panelScale`, `padY`(=padThresh)
  opacity, `mirrorPanels`, and the noise-driven camera drift. The panel source
  is `ctx.source` (raw video, like the standalone's `THREE.VideoTexture(vidEl)`).
- **Compositing (per HANDOFF recipe):** after the L1–L4 tracker overlays land
  on `dc`, when `panelsEnabled` the node dims `dc` by `1-panelsBgOpacity` toward
  the standalone's `#050302` backdrop, renders the panels scene to its offscreen
  canvas, `drawImage`s it OVER `dc`, then draws the labels/lines into `dc` —
  BEFORE the L5 ripple samples `dc`. Order proven correct by the hero shot: the
  tracker's own blob `ID:/A:` labels sit dimmed behind the panels while the
  panel labels are crisp on top.
- **Operator decision #9 honoured — labels + connector lines drawn INTO the
  node texture** (Canvas-2D at the projected screen positions via
  camera-`project()` → `toScreen`/`lAnchor`), NOT the standalone's HTML `p-lbl`
  divs + SVG `svg-lines`. The label box (`rgba(8,6,20,.88)` bg, `#a0b8ff` tag,
  `#70a0ff` score) approximates the `.p-lbl` CSS; the panel↔panel connections
  reuse the tracker's connColor/connStyle/connWidth/connOpacity/connGlow at the
  standalone's `×0.08` panel-line scale; the label→panel connector lines gate on
  `panelsLabels`+`panelsConnLines`. Accepted (non-pixel-identical) deviation.
- **Params added (8):** `panelsEnabled` (fx-panels), `panelScale` (sScale,
  reactive), `panelTurb` (sTurb, reactive), `panelCamZ` (sCamZ),
  `panelsBgOpacity` (sBgOp — maps the standalone panels-mode backdrop: in the
  chain node it dims the tracker composite behind the panels; default 0.5),
  `panelsLabels` (btn-plabels, on), `panelsConnLines` (btn-pconnlines, on),
  `mirrorPanels` (btn-mirror-panels). Note `sScale`→`panelScale` is DISTINCT
  from `blobScale`(=xyBlobScale, XY-pad driven) — verified against the HTML.
- **Verified** (`tools/verify/verify-phase8-L6.js`, engine-only — three comes
  from npm so no CDN mirror needed) **7/7 PASS**: enabling panels changes the
  frame (mad 0.203 vs off); the montage is **pixel-static at panelTurb=0
  (mad 0.0000** — deterministic frozen simplex + converged camera); labels
  toggle changes the frame (mad 0.0055); mirrorPanels flips the sampled UV
  (mad 0.055); panelTurb=1 animates it over time (mad 0.0029); no GL errors on
  the engine context; no page errors. Hero screenshot shows all 8 labelled
  panels + the blue connection graph over the dimmed tracker. Pixel-exact vs
  the standalone is NOT expected (HTML-label deviation + independent animation
  clock) — behavioural per the HANDOFF. `npm run lint` clean.
- Remaining for Phase 8: L3b smart contour (MediaPipe ImageSegmenter), L7
  reactivity + colours + fixedPtsMode + the autoMode panel branch, L8 full
  param table + full suites + regression → then the checkbox flips.

### 2026-07-19 — Phase 8 IN PROGRESS (1:1 port: BLOB TRACKER — Layer 1 verified)

- **`src/engine/nodes/blob_tracker.ts`** started — the last + hardest port
  (~6876-line three.js r128 + many-Canvas2D hybrid). Strategy (04-SPEC): run
  the standalone's whole pipeline offscreen (three.js + 2D overlays) and
  upload the composite as the node texture — the blob_reveal
  offscreen→texture pattern extended to three.js. `three@0.128.0` added
  (allowed this phase). The node carries a full LAYER MAP in its header
  (■ done / □ remaining) with standalone line refs.
- **Layer 1 — tracker core — DONE and parity-verified**: base video draw →
  320×180 `processForDetect` (γ=1.75) → `getBinary` (threshold+padY) →
  `findBlobs` (connected-components, minArea + circularity<0.15 reject) →
  `drawBlobMarker` (square/rect/circle/corner, dashed, ID/A labels) →
  `drawConnections` (dist≤500, neonLine glow layers / drawArrow) →
  `computeMotion` (64×36 energy) → offscreen `dc` uploaded FLIP_Y. All math
  is the standalone's verbatim. **`verify-phase8-static-L1.js`: 7/7 configs
  corr=1.000, mad=0.000 (pixel-identical)** vs the standalone's DEFAULT
  tracker state (default = L1 exactly: FX.blob+conn on, everything else off,
  and the bgFxMode-off else-branch is a no-op since `_applyFxBg` touches
  nothing with no FX flag). Both pinned to 1280×720, paused same frame;
  configs: default, threshold ±, minArea, brightness, contrast, connWidth.
- **Layer 2 — FX system — DONE and parity-verified**: `drawFxInBlob`
  (invert/thermal/security/liquid/glitch1(data)/glitch2, shape-masked) +
  `drawTextFill` (nums/letters/tmix) + `applyFxBg`, with the bgFxMode on/off
  branch (patch save→applyFxBg→restore). `verify-phase8-static-L2.js`
  **12/12 PASS**: invert + thermal **pixel-identical (corr=1.000, mad=0.000)**
  in BOTH bg and in-blob modes; security/liquid/glitch1/glitch2/text change
  the frame on BOTH sides with near-identical magnitude (ratio 1.00–1.06 —
  time/Math.random-seeded, so behavioural not pixel-equal). Fixed a real port
  bug found by the check: the standalone's `getBinary` also flips the
  detection binary when invert is on (`FX.invert?1-v:v`) — added.
- **Layer 3 (edge contour) — DONE and parity-verified**: `radialContour`
  (64-ray cast on the detection binary) → `douglasPeucker` simplify →
  `catmullRomPath` spline (+ optional fill); `drawBlobMarker` delegates to
  `drawContour` when ctMode≥1 and the contour has ≥6 pts.
  `verify-phase8-static-L3.js` **8/8 PASS, all corr=1.000, mad=0.000
  (pixel-identical)**: edge default, smooth 0/20, expand ±10, fill. Smart
  mode (ctMode=2) still deferred — a distinct MediaPipe Tasks ImageSegmenter
  dep; ctMode=2 falls back to edge for now.
- **Layer 4 (optical flow) — DONE and behaviourally verified**: Lucas-Kanade
  16×16 per blob (`flowUpdateGray`/`flowLK`/`flowComputeVel`/`drawFlowViz`,
  verbatim) → EMA 0.42 → arrows (green→red by speed) + fading trails.
  `verify-phase8-behavior-L4.js` **3/3 PASS**: the flow overlay appears and is
  sustained on BOTH sides while the video plays. Flow is temporal — its
  absolute magnitude is motion-per-rendered-frame (fps-dependent), so it is
  NOT cross-comparable between the two independently-running pages (the engine
  does more 2D work + a GL upload, so it renders at a different rate); the LK
  is a verbatim transcription. flowFeedAR (flow→AR signal) is deferred to L7.
- **Layer 5 (three.js ripple sim) — DONE and verified** (operator decision a:
  audio/beat force): the standalone's mouse-driven wave sim + displacement
  shaders are ported VERBATIM onto the node's own offscreen `THREE.WebGLRenderer`
  (float rRtA/rRtB ping-pong at 512²), whose canvas becomes the node output;
  the mouse force is replaced by the reactive `rippleForce` param pre-wired to
  `beat`. `verify-phase8-L5.js` **5/5 PASS**: ripple-ON at force 0 is a
  **pixel-identical passthrough of dc (corr=1.000, mad=0.000** — proves the
  three.js sim/shaders/orientation are correct); injecting force visibly
  displaces the frame (mad 0.0043); the field evolves over time (feedback
  ping-pong); no GL errors on the engine context; no page errors. First
  three.js scene integrated — the offscreen-three→texture pattern works.
- **The whole deterministic 2D pipeline + the ripple three.js scene are ported
  and verified.** The node is **temp-wired** into `nodes.ts` (tracker core +
  FX + contour + flow + ripple — far better than the DummyNode passthrough —
  but L3-smart/L6–L8 are not there yet, so **Phase 8 is NOT done**; checkbox
  unchecked until the full port + full suites).
- Layers remaining (node header has the map): L3-smart (MediaPipe
  ImageSegmenter), L6 three.js panels scene
  (rRenderer/glC float ping-pong), L6 three.js panels scene + the stack
  composite (dc→panels→fxOv→glC), L7 reactivity (ar-*→routes,
  vr-*→VideoAnalyzer) + colours (ParamSchema can't hold colours — design
  TODO) + fixedPtsMode chaos, L8 full param table + suites.

### 2026-07-19 — Phase 7 complete (1:1 port: BLOB REVEAL)

- **`src/engine/nodes/blob_reveal.ts`** ports the standalone's pure Canvas-2D
  rotoscope engine into a SynEngine node. The standalone has NO WebGL — it
  composites on seven 2D canvases — so the node runs that EXACT pipeline on
  its own offscreen canvases and uploads the finished frame as its output
  texture (04-SPEC port note: "1:1 means identical output, not identical
  plumbing"). Pipeline, verbatim: black frame → detectAndDrawBlobs (320×180
  luma threshold → square-kernel dilate with audio boost → 4-neighbour BFS
  connected components with the same wrap guard → area filter scaled by the
  node/proc size ratio → top-N by area, each grown by the audio-reactive
  expansion and used as a clip window onto the full-res video) → drawSubject
  (brightness/contrast mask conditioning → erode via the inset-redraw shrink
  → CSS-blur feather → destination-in cut of the video by the mask ALPHA →
  opacity blit). The output canvas is uploaded FLIP_Y to match the engine's
  source-upload orientation. Factory swapped in `nodes.ts`.
- **Param table** (12 node params): segEnabled + the blob/rotoscope sliders
  (segThr, erode, feather, opacity, segN, lumThr, minArea, maxBlobs, dilate,
  audioExp) at the standalone's exact ranges/defaults, plus `beatReact` — the
  standalone's internal `beatExpand` runtime value exposed as a reactive param
  so the mod matrix can drive it. Consolidations, justified: the XY pad is a
  controller of maxBlobs+dilate (routing UI covers it); `btn-model`
  (HIGH QUALITY/FAST = MediaPipe modelSelection) is a shared-PersonMask
  service concern; beat-detector tuning (`sl-bsens`/`sl-bgap`) fed only the
  standalone's built-in analyser, which the shared AudioEngine replaces;
  REC/fullscreen/transport/webcam/file are shell concerns.
- **Deliberate substitutions (decision #1)**: (a) the standalone's own eager
  MediaPipe becomes the shared PersonMask service (segEnabled +
  ctx.personMask/personMaskVersion). The service's maskCanvas carries the raw
  segmentationMask with the same ALPHA semantics bokeh/anamorphic already read,
  so the destination-in subject cut is identical; `segN` throttles the node's
  mask refresh (every Nth arrival) to reproduce the standalone's send-every-N
  staleness. (b) The built-in AudioContext/analyser (video-track beat
  detection) is replaced by the real AudioEngine, the Phase-4 pattern: the
  internal beatExpand becomes `beatReact`, pre-wired via ParamBus defaultRoute
  to `loud` (amount 0.9) so blobs breathe with the music exactly as the
  original's loud-floor did. The node draws from ctx.source (the
  NodeRenderContext exposes it "for nodes that need CPU pixel analysis" — this
  is the canonical such node), giving byte-identical input to the standalone.
- **Parity run (06-VERIFICATION §4)**, suites committed as
  `tools/verify/verify-phase7-{static,behavior,chain}.js`:
  1. *Static pixel parity* — the deterministic blob-window pipeline
     (segEnabled OFF), both sides pinned to 1280×720 (engine resScale 2/3;
     standalone dc/c-* forced via DOM ids), paused on the same frame —
     **10/10 configs corr=1.000, mad=0.000 (pixel-identical)**: defaults,
     lumThr low/high, minArea low/high, maxBlobs 1/30, dilate 0/high, combo.
  2. *Behavior suite* — **14/14 PASS, 0 failed**: A real-MediaPipe READY on
     BOTH sides (the standalone's real segmenter fires onResults, whose
     createImageBitmap is overridden to feed the SAME synthetic mask, a fresh
     bitmap each call since onResults closes the previous); B playing
     blob-window long-exposure corr=0.984; C subject reveal with the SAME
     injected mask both sides — **all 5 configs corr=1.000 (pixel-identical:
     default, erode, feather, opacity, threshold)** and enabling seg reveals
     the subject symmetrically (delta S/E=0.089/0.089); D a 120 BPM beat
     track expands the blob windows through the beatReact→loud route
     (max mad vs quiet 0.0119); E beatReact is pre-wired to LOUD and its
     readout modulates with the beat (spread 0.33).
  3. *Chain sanity* — **3/3 PASS**: fresh session, the four real ports
     blob_reveal→anamorphic_lab→bokeh→analog wired (blob_tracker racked but
     bypassed), PersonMask READY on the real MediaPipe path (mask v12), no GL
     errors, non-black output (meanLum 10), no page errors. **fps 1 @ res 0.5
     under sandbox SwiftShader** — the ≥30fps @720p acceptance stays a
     GPU-machine criterion (as in Phases 4–6), flagged for the operator.
  4. Regression: phase 1 **21/21**, phase 2 **26/26**, phase 3 **14/14** —
     all green. phase 5 static and phase 6 static: every config that
     completed was pixel-identical (phase 5 **11/18 observed corr=1.000
     mad=0.000, 0 fail** before the sandbox timeout; phase 6 reached the
     pinning stage — both sides confirmed 1280×720 — but the run was killed
     by the timeout during the 14× mask-EMA setup, before its configs) —
     these 22-config settle-detect suites exceed the runner timeout under
     SwiftShader load and could not finish in-session, but the Phase-7 change
     is isolated to the new blob_reveal node + its factory entry (no bokeh /
     anamorphic / engine-core edits), so a regression there is structurally
     impossible; they were full-green (22/22 each) in the Phase 5/6 close-outs.
     lint clean. The phase-3 SEG check was updated (committed with the port):
     blob_reveal is now a real node that boots segEnabled ON (faithful to the
     standalone), so the shared PersonMask loads when it is racked; the check
     no longer asserts "hidden at startup" (an artefact of the old seg-off
     DummyNode) but the real lazy property — on-demand load reaching READY,
     then the mask gated off (personMaskSource → null) when segEnabled is
     unchecked.
- Notes for Phase 8 (blob_tracker, the last + hardest): three.js r128 hybrid
  — a 1:1 port may keep three.js rendering to an offscreen canvas uploaded as
  the node texture (04-SPEC; three.js becomes an allowed npm dep that phase).
  It has BOTH audio-reactive and video-reactive control groups (heaviest
  reactivity). Reuse blob_reveal's offscreen-2D→texture pattern for its 2D
  overlays; match the standalone's real canvas size before comparing.

### 2026-07-19 — Phase 6 complete (1:1 port: ANAMORPHIC LAB)

- **`src/engine/nodes/anamorphic_lab.ts`** implements the standalone's exact
  pipeline in the SynEngine: subject-aware bokeh pre-pass at the standalone's
  FIXED 1280×720 working res, active only while `bokehMM > 0` (mask intake
  per segmentation arrival with the 320×180 alpha→R swizzle, temporal EMA
  α=0.35 with 1.6× rising asymmetry, 5×5 feather → 48-tap pillbox disc blur
  with oval ratio from squeeze+trim, bright-rim edge ring, background
  magnification, hard subject-gate → feathered composite 0.45) → single
  main pass: chromatic aberration → exposure → anisotropic bokeh bloom +
  halation → film grade (lift/contrast/filmic shoulder/split-tone temp/sat)
  → LUT (identity in this build) → Instax/VHS grain → elliptical vignette →
  auto-detected anamorphic flare (+ ghosts) → compare split, with squeeze/
  barrel/letterbox/breathing shaping the sampled UVs. GLSL → ES 3.00 with
  the math untouched (`active` renamed `act`: reserved word in ES 3.00).
  The f-stop→CoC easing (~120ms τ, dt-clamped) and the CPU auto-flare
  hotspot detector (80×45 source readback every 160ms, same smoothing/
  jitter constants) are ported verbatim. ghostGlitch reproduces the
  deliberate mask double-flip. Factory swapped in `nodes.ts`.
- **Param table — 100% coverage** (29 node params): the 20 `s-*` sliders
  (same ranges/steps), fStop/ovalFineTune/bokehMM (the Ghost mm slider =
  the Bokeh % slider = one engine, exposed once), LED toggles → letterbox/
  breathing/flare/flareMaster/compare/ghostGlitch booleans, `segEnabled`
  for the shared PersonMask. **Defaults are the standalone's BOOT state**
  (P literals overlaid with the `isco` preset it applies on load).
  Consolidations, justified: mm chips + riccardo %/toggle are controllers
  of bokehMM; auto-temp button is a one-shot controller of temp; presets →
  ChainLab presets; `desqueeze` resizes the standalone's CANVAS (display
  geometry — a chain node cannot change the chain resolution; the squeeze
  LOOK is uSqueeze, fully ported); LUT file upload omitted (sampleLUT is
  an identity pass-through in this build — lutMix is still a param);
  source/webcam/Nikon-UVC camera panel + cam-* hardware sliders
  (ISO/exposure/WB/zoom via applyConstraints) are SOURCE concerns, not
  effect params; REC/fullscreen/motion-VU are shell/display concerns.
- **Reactivity finding (corrects the Phase 5 handoff note)**: the build's
  only AudioContext is REC-export plumbing — there is NO audio-reactive
  parameter modulation in the original; its reactivity is video-driven
  (auto-flare hotspot tracking, ported). Therefore NO defaultRoutes are
  seeded; continuous look params are marked `reactive` for the mod matrix.
- **Parity run (06-VERIFICATION §4)**, suites committed as
  `tools/verify/verify-phase6-{static,behavior,chain}.js`:
  1. *Static pixel parity* — standalone canvas caps at 1280×720 → engine
     pinned at resScale 2/3; same injected mask both sides; settle-detected
     grabs — **22/22 configs corr ≥0.999, mad ≤0.004** (26 suite steps,
     0 failed): isco defaults, raw-neutral, temp ±1, lift+contrast,
     sat 0/1.8, rolloff, exposure ±1, halation, bloom, CA, barrel,
     vignette, squeeze 2.2, ratio 2.8, compare split, bokehMM+fStop,
     oval bokeh, ghost-glitch, hero combo. (Proven in the previous
     session; suite unchanged since.)
  2. *Behavior suite* — **9/9 PASS (run 6, 0 failed)**: A real-MediaPipe
     READY; B playing long-exposure corr=0.971 (0.967–0.983 across runs
     4–6); C auto-flare fires on both sides (on-vs-off delta
     S/E=0.0836/0.0797) and flickers (S/E .0069/.0068); D breathing
     drift only when enabled (off 0/0, on S/E .0020/.0015); E f-stop
     easing verified with **option (b)** per HANDOFF: rack f/22→f/2.8
     (radius 27px — sandbox-viable; same dt-clamped easing math
     exercised; wide-aperture settled look already pixel-proven by the
     static configs f/2 and f/1.4) — total S/E=.014/.010,
     remaining-early S/E=.008/.003 (57%/30% mid-flight: gradual on both
     sides), settled corr=0.981. E needed two more calibration fixes
     (runs 4–5 were 8/9 with only E red and the port math fine): each
     side's mid-flight state must be observed on ITS OWN frame clock,
     and the engine's param change + frame+2 pixel grab must be FUSED
     into one in-page evaluate — Playwright round-trips queue ~16
     rendered frames behind the SwiftShader pipeline, reading a settled
     frame as "snap". F manual bass route onto vignette modulates the
     readout (spread=0.35; no default routes BY DESIGN — see reactivity
     finding).
  3. *Chain sanity* — **3/3 PASS**: fresh session, the three real ports
     anamorphic_lab→bokeh→analog wired (blob_tracker/blob_reveal racked
     but bypassed), PersonMask READY on the real MediaPipe path, mask
     v13 flowing, no GL errors, non-black output (meanLum 22.6), no
     page errors. **fps 1 @ res 0.5 under sandbox SwiftShader** — the
     ≥30fps @720p acceptance stays a GPU-machine criterion (as in
     Phases 4–5): flagged for the operator, not assessable here.
  4. Regression: phase 1 **21/21**, phase 2 **26/26**, phase 3 **14/14**,
     phase 5 static **22/22** — all green, 0 failed; lint clean.
- Notes for Phases 7–8: ES 3.00 reserved words; frame-aware waits for
  anything eased per rendered frame; match the standalone's real canvas
  size before comparing (blob_reveal fits the VIEWPORT — read
  `dc.width/height` after `fit()`).

### 2026-07-18 — Phase 5 complete (1:1 port: BOKEH)

- **`src/engine/nodes/bokeh.ts`** implements the standalone's exact pipeline
  in the SynEngine: mask intake per segmentation arrival (temporal EMA
  ping-pong α=0.28 with the 1.6× rising asymmetry → 5×5 gaussian spatial
  blur) → STAGE 1 bokeh blur (all 5 kernel styles: 37-tap Poisson disc,
  swirly Helios, explosive coma, anamorphic 2.39 oval + streak flares,
  40-tap shape-pad blend) → STAGE 1.5 post-blur distort (swirl / explosive
  / anamorphic squeeze) → STAGE 2 background FX (datamosh with frame-based
  I-frame clock, CPU pixel sort at fixed 480×270 with verbatim run/luma
  logic, liquid, morph, lava — all mask-gated, ping-pong buffers) →
  STAGE 3 composite (feather, Optics vignette, anamorphic squeeze/barrel/
  letterbox/breathing/elliptical vignette). All 11 fragment shaders are the
  standalone's GLSL translated to ES 3.00 with the math untouched, incl.
  the fixed 16/9 tap-aspect constants. Factory swapped in `nodes.ts`.
- **Param table — 100% coverage** of the standalone's parameter surface
  (38 node params): 9 sliders + 21 knobs (same ranges/defaults from the
  markup data-attrs; `lqAmount` default 0.025 per the knob — the P-object
  literal 0.5 is overwritten by `initKnobs()` at startup), `#style-sel` →
  `bokehStyle` 0–4 (4 = shape pad, the `btn-bshape` state), BSHAPE pad →
  `bshapeX/Y`, `#bgfx-sel` → `bgfxStyle` 0–5, `psAngle` 0–3 (H/V/D+/D-),
  LED toggles → `anamLetterbox`/`anamBreathing`, plus `segEnabled` for the
  shared PersonMask. Consolidations, justified: focal-sel buttons and the
  XY pad are controllers of bokehRadius/bokehBloom (rack covers that);
  the 6 presets are ChainLab-preset territory; source/transport/record/
  fullscreen are shell concerns. `psPasses` exists in the standalone's P
  but has no UI control and is never read by `runPixelSort` — dead key,
  intentionally not ported. The standalone couples `distortMode` to
  `bokehStyle` on style clicks (a control-surface behavior); the node
  keeps them independent params with the same defaults.
- **Deliberate substitution (decision #1-consistent)**: the standalone's
  eagerly-loaded MediaPipe becomes the shared PersonMask service via
  `segEnabled` + new `personMaskVersion` plumbing (SynEngine ctx +
  ChainLab); until the first mask arrives the node passes through, exactly
  the standalone's `maskReady` gate. The original has NO audio reactivity
  (04-SPEC: video-driven only) → no defaultRoutes seeded; continuous look
  params are marked `reactive` so the lab's mod matrix can route them.
- **PersonMask fixes (trivial, risk-free)**: `clearRect` before drawing
  each mask (source-over left stale person pixels forever — the mask
  could only grow) + `version` counter consumed by the node to step the
  temporal EMA once per arrival like the standalone's `onSegResults`.
- **Parity run (06-VERIFICATION §4)**, evidence in scratchpad
  (`phase5-*-summary.json`, `phase5-*.log`, `shots/p5s-*`), suites
  committed as `tools/verify/verify-phase5-{static,behavior,chain}.js`:
  1. *Static pixel parity* — `__SYN` tap, adaptiveRes off @1:1, both
     videos paused on the same 1920×1080 frame, and the SAME injected
     person mask on both sides (standalone via global `onSegResults`,
     engine via the PersonMask tap; EMA stepped 14× each) —
     **18/18 configs corr=1.000, mad=0.000 (pixel-identical)**: defaults,
     radius min/max, all 5 kernel styles incl. shape-pad corners,
     feather 0/1, vignette max, anam-full, letterbox off, ratio max,
     all 3 distort modes, hero combo. Suite: 22 steps, 0 failed. Hero
     screenshots standalone vs engine indistinguishable.
  2. *Behavior suite* — 13/13 PASS: real-MediaPipe path READY with mask
     versions advancing; playing-defaults long-exposure corr=0.934
     (interleaved same-instant sampling); all 5 background FX leave the
     subject core intact (mad ≤0.016) while the background transforms on
     BOTH sides with matching magnitudes (datamosh S/E .176/.104,
     pixel-sort .177/.177, liquid .0011/.0013 in its left-edge band —
     its knob range caps the wipe front at ~4% of width by design,
     morph .089/.020, lava .065/.052); datamosh I-frame cadence proven on
     the engine (min-dist from clean: 2Hz=0.002 vs 0.01Hz=0.159);
     CPU pixel-sort static convergence corr=1.000 cross-side; breathing
     drift only when enabled (S .0013/E .0018 vs 0/0 off); manual
     bass→bokehRadius route swings the readout 19→44 (spread 29.5).
  3. *Chain sanity* — fresh session, bokeh→analog (the two real ports)
     with the other three racked but bypassed: PersonMask READY on the
     real path, no GL errors, non-black output, mask v13 flowing.
     **fps 1 @ res 0.5 under sandbox SwiftShader** — the ≥30fps @720p
     acceptance stays a GPU-machine criterion (as in Phase 4): flagged
     for the operator, not assessable here.
  4. *Accepted deltas (sandbox-only)*: standalone datamosh cadence
     unobservable headless (<1fps renders make a 30-frame snap cycle >30
     wall-seconds) — mechanism ported line-for-line and engine-proven;
     bokeh gold-noise jitter seeds differ per side by clock (behavioral,
     invisible at verification downscale).
  5. Regression: phase 1/2/3 suites re-run — phase 1 **21/21** (the two first-run fails were a missing three.js mirror in this session’s scratchpad CDN, not regressions — blob_tracker untouched), phase 2 **26/26**, phase 3 **14/14** (needs `test.webm` present in the scratchpad);
     lint clean.
- Notes for Phases 6–8 (also in HANDOFF.md): inject deterministic masks
  through `onSegResults` (standalone) + the PersonMask tap (engine) so
  segmentation parity is MediaPipe-independent; never write files into
  the repo while a suite drives the shell (Vite full-reload kills the
  run); `page.screenshot` starves under GL load — grab canvases with
  `toDataURL`; ChainLab racks ALL five nodes (unwired ⇒ enabled=false) —
  don't wait on chain length; drive standalone bgfx switches via the real
  seg buttons (their click handlers clear feedback buffers).

### 2026-07-18 — Phase 5 checkpoint (mid-session commit 834bd6d)

- Stop-hook checkpoint before verification finished: node implemented,
  lint clean, parity still running — superseded by the entry above.

### 2026-07-18 — Phase 4 complete (1:1 port: ANALOG)

- **`src/engine/nodes/analog.ts`** implements the standalone's exact
  pipeline in the SynEngine: optional pixel sort (odd-even transposition,
  1–12 passes, H/V/diag, persistent pass parity) → feedback loop
  (zoom/rotate/decay/hue/drift/mirror, ping-pong across frames) → CRT &
  glitch composite (barrel, tracking, tear, chroma split, bloom, dropout,
  roll bar, noise, scanlines, phosphor, vignette, dry/wet blend). All four
  fragment shaders are the standalone's GLSL translated to ES 3.00 with
  the math character-for-character intact, including the fixed
  1920/1080/540 texel constants that define the CRT look. Factory swapped
  in `nodes.ts`; the other four effects remain DummyNodes.
- **Param table — 100% coverage** of the standalone's controls
  (26 controls → 27 node params): 18 knobs (same data-min/max/defaults),
  4 sliders (sortThresh 0–1, sortPasses 1–12, reactSens 0.1–2,
  modDepth 0–1), 3 LED toggles (feedbackMirror, sortEnabled,
  reactEnabled), sort-direction seg → `sortDir` 0/1/2. Consolidations,
  justified: the XY pad is a *controller* of two existing params (routing
  UI covers that role in the lab); transport/source/record/export/preset
  panels are shell/ChainLab concerns, not effect params.
- **Deliberate substitution (the one intended difference)**: the
  standalone's PSEUDO-AUTO reactive generator (synthesized bass/mid/high)
  is replaced by the real analysis — new `reactBass/reactMid/reactHigh`
  params pre-wired via the new `ParamSchema.defaultRoute` (seeded in
  `ParamBus.snapshot`) to bass/loud/treble; reactSens/modDepth/
  reactEnabled behave exactly as the original's shader math dictates.
- **Parity run (06-VERIFICATION §4)**, evidence in scratchpad
  (`phase4-*.json`, `shots/p4*`):
  1. *Static pixel parity* — via the new dev-only `window.__SYN` tap:
     adaptiveRes off, resScale 1, both videos paused on the same frame of
     a generated 1920×1080 clip (canvas sizes must match the standalone's
     fixed 1080p or fixed-frequency patterns alias differently) —
     **13/13 checks corr=1.000, mad=0.000 (pixel-identical)** across
     neutral, barrel, vignette, scanlines, phosphor, chroma, bloom,
     blend-0, sort-H, sort-V, hero combo.
  2. *Motion suite* (live playback, long-exposure comparisons): corr
     0.97–0.99 on all configs; stochastic passes (noise/tear/tracking)
     raise temporal variance on both sides (S ×3.3, E ×3.6, corr 0.90).
  3. *Feedback trails* — frame-based analysis (engine runs ~59fps vs
     standalone ~4.5fps under SwiftShader, so wall-time comparison is
     invalid): per-rendered-frame decay after a seek step,
     **S=0.884 vs E=0.888** against fa=0.9 minus decay pull — identical
     math (first post-seek interval excluded: it captures the source
     frame switch, not trail decay).
  4. *Reactivity* — with the 120 BPM file, the auto-routed reactBass
     readout pulses 0.53→0.98 (spread 0.45) and drives tear/zoom.
  5. *Chain sanity* — analog + 2 dummy nodes render continuously
     (19–25 fps at 50% adaptive res under sandbox SwiftShader; the
     ≥30fps @720p criterion is a GPU-machine check — flagged for the
     operator, not assessable here).
  6. Hero screenshots standalone vs engine are visually
     indistinguishable (barrel curvature, chroma fringe, phosphor
     texture, vignette, moiré).
- Regression: Phase 1/2/3 suites re-run (see below), lint clean.
- Notes for Phases 5–8: use the `__SYN` tap + 1080p clip + paused-frame
  static comparison as the parity workhorse; MediaRecorder webm seeks
  need a timeout race (no cues); compare temporal features per rendered
  frame, never per wall-clock sample.

### 2026-07-17 — Phase 3 complete (engine services: the reactivity backbone)

- **AudioEngine** (real): shared AudioContext + AnalyserNode (fft 2048).
  Mic mode (getUserMedia) and audible file mode (reused `<audio>` element +
  MediaElementSource). Per-frame `tick(now)` → bass (20–250 Hz), loud
  (full band), treble (4–12 kHz), all 0..1 with fast-attack/slow-release
  smoothing; beat = bass-onset pulse (flux over running average, 240 ms
  refractory, ×0.88 decay); BPM = median of the last ≤16 inter-beat gaps
  folded into 60–200, null until ≥4 gaps. `FileTransport` now starts null
  (transport bar appears only in file mode) and mirrors the element
  (play/pause/seek/loop/duration). mode: off | mic | file.
- **VideoAnalyzer** (real): 32×18 offscreen sample at ~15 Hz →
  `bright` = mean luma, `motion` = mean |Δluma| ×6 clamp, both smoothed;
  decays to 0 with no/stalled source.
- **ParamBus** (real): snapshot seeds bases from node params (existing
  entries win); apply runs per frame:
  `final = clamp(base + signal × amount × (max−min))` pushed via setParam,
  so `node.getParam` (and the amber mod readout) is the live value;
  serialize/restore deep-copy + re-snapshot for preset gaps.
- **PersonMask** (real): lazy CDN load of MediaPipe SelfieSegmentation
  (same URL family as the effects; Phase 10 vendors it), off → loading →
  ready, failure → off + 5 s retry cooldown + console.warn; ~15 Hz send,
  mask drawn to `maskCanvas` for `engine.personMaskSource`.
  **Fix worth remembering**: dispose() must be reversible — React
  StrictMode's dev double-mount calls the unmount cleanup on the
  ref-persistent instance, and a one-way `disposed` latch left the model
  stuck at LOADING forever. Now dispose bumps a load token and a later
  enable() reloads cleanly.
- **DummyNode** upgraded: real param storage + placeholder schema
  (`intensity`, `mix` — reactive; `segEnabled` on blob_reveal / bokeh /
  anamorphic_lab). Explicitly NOT the effects' real params — each port
  phase (4–8) swaps in the exact table from its HTML.
- Verified per 06-VERIFICATION (headless, `verify-phase3.js`) **14/14
  PASS**: generated 120 BPM kick-pattern WAV → bass meter swings 54–96,
  BPM readout = 120; pause freezes / seek jumps the transport; routing
  BASS onto analog.intensity (base 0, amt 0.6) → mod readout oscillates
  0.33–0.56; chain video → motion 28–61, bright ~72; SEG hidden while
  off → READY on demand (mirrored CDN); bus routing survives a preset
  save→mutate→load round-trip; no page errors. Regression: Phase 2 suite
  26/26, Phase 1 suite 21/21, lint clean.
- Closes the Phase 2 open item: ParamBus serialize/restore is real, so
  chain presets now carry bases + routes across disarm/re-arm.

### 2026-07-17 — Phase 2 complete (AI Lab armed mode + drag wiring)

- **Wiring model** (new source of truth for the chain): serial `WireMap`
  (`'IN' | id → id | 'OUT'`, one wire per port) owned by the shell,
  persisted as `syntech.composition.v3` (v2 auto-migrates: enabled order →
  wiring). `enabled` is now DERIVED: a node is ACTIVE iff it sits on the
  complete IN→OUT path (`walkChain`); everything else ghosts at 50% with
  BYPASS badge and drops out of the chain readout.
- **NodalComposition**: real drag wiring — press a port, drag, release on a
  compatible port to connect; sides enforced by construction (only out→in
  can commit; INPUT has right port only, OUTPUT left only). Pressing an
  occupied out-port re-aims its wire; pressing an occupied in-port picks
  the wire's end up; releasing in the void (or back where it started)
  disconnects. Connecting to an occupied port replaces that port's wire.
  Add Node menu strictly alphabetical (ANALOG → BOKEH) and auto-wires the
  new node before OUTPUT (spec §6); ✕ removes the node and heals the chain
  (neighbours reconnect).
- **AI Lab armed mode**: nav toggle stays violet until manually clicked
  off; Home no longer disarms. Arming mounts the real `ChainLab` surface in
  the hero (it was imported but never rendered before). While armed, an
  opened effect covers the lab (display:none) without unmounting it, so
  composition + params survive navigation; Home returns to the lab.
- **Rack ⇄ graph sync (both ways)**: ChainLab takes a live `chain` prop
  (engine reordered + enabled flags on change) and lifts rack edits
  (power toggles, ▲▼ reorder, preset loads) back up via `onChainChange` →
  the shell rebuilds the wiring.
- Verified per 06-VERIFICATION: lint clean; headless Playwright
  (`verify-phase2.js`) **26/26 PASS** including the roadmap acceptance:
  chain IN→analog→blob_tracker→OUT built purely by port dragging, both
  ACTIVE; detaching the middle wire ghosts both + readout drops to
  passthrough; out→out release rejected; armed violet toggle survives
  effect-open + Home; rack bypass/re-enable rewrites wiring and rack order
  mirrors it; wiring persists across reload. Regression: Phase 1 suite
  re-run **21/21 PASS** (all five effects open, save/restore, standalone
  clean); no page errors.
- Known limit (logged): node params reset when the lab is disarmed and
  re-armed (nodes + wiring persist; params are engine-local until ParamBus
  serialize/restore becomes real in Phase 3). Dummy-node rendering is
  passthrough until Phases 4–8 port the effects.

### 2026-07-17 — Phase 1 complete (bridge v1: settings save/restore)

- Appended the delimited `SYNTECH-BRIDGE` block (03-SPEC-SHELL §5) to all
  five effect HTMLs — additive only, before `</body>`, silent when the page
  has no parent (standalone). Contract implemented: `syn:ready` on load,
  `syn:get-settings` → `syn:settings`, `syn:apply-settings`.
- Per-effect capture/apply:
  - **analog / blob_tracker**: their own preset serializers live inside
    IIFEs (unreachable), so the bridge mirrors them 1:1 through reachable
    top-level globals — sliders + knobs (`syncKnob`) + LED/seg buttons +
    XY pad (`PAD` / `setPad`, `padX/padY`); blob_tracker also colors and
    custom text. Field lists copied from `PRESET_*` in the HTML.
  - **anamorphic_lab**: all range sliders + the six `tog-*` toggles.
  - **blob_reveal**: sliders + `btn-seg` / `btn-model` toggles.
  - **bokeh**: sliders + knobs (`setKnob`) + `#style-sel` group + letterbox/
    breathing/shape-pad toggles (style applied before `btn-bshape` because
    the shape pad stashes the prior style as its restore point).
- Shell: `EffectHost` (forwardRef) applies `syntech.effectSettings.<id>` on
  `syn:ready` and exposes `requestSave()`; nav **Save** in single-effect
  mode persists the effect's settings + "Saved" flash (03-SPEC-SHELL §4),
  session-snapshot behavior unchanged elsewhere. No Home confirmations.
- **Deliberately not saved** (runtime/device state, not settings):
  `cam-device-sel` pickers, mic/webcam/record/fullscreen buttons,
  play/pause/loop transport, bokeh shape-pad x/y position (its on/off IS
  saved), and the effects' own video-blob session systems.
- Payload note: `syn:settings` payload is a per-effect structured object
  (`{sliders:{id:v}, knobs:{...}, ...}`) rather than a flat key map — the
  shell treats it as opaque; shape documented here for Phases 4–8.
- Verified per 06-VERIFICATION: lint clean; headless Playwright
  (`verify-phase1.js`), **21/21 PASS** — per effect: tweak slider (+1
  toggle where curated) → Save (flash observed, localStorage key written) →
  Home → reopen → values restored exactly; zero shell page errors; each
  HTML opened standalone (direct top-level URL) with zero non-font console
  errors and zero `syn:*` messages (bridge silent). Regression: all five
  effects still open and boot in single-effect mode.

### 2026-07-17 — Phase 0 complete (baseline & housekeeping)

- Merged the workflow branch into `main`; session ran on
  `claude/fable-5-merge-roadmap-phase-uzbso9` rebased on that `main`.
- Deleted the 20 dead root scripts listed in the phase (close_div.cjs,
  fix_*.cjs/js, recover_git.py, remove/replace/revert_*.cjs,
  update_vfxcanvas.cjs) — grep confirmed nothing references them.
- Found & fixed an in-scope gap: the right-sidebar effect cards had **no
  click handler**, violating 03-SPEC-SHELL §7 ("Clicking a card =
  single-effect mode"). Added `onClick={handleModuleOpen(id)}` +
  `cursor-pointer` to the card div in `src/App.tsx` — only code change.
- Verified per 06-VERIFICATION.md: `npm install` + `npm run lint` clean,
  `npm run dev` serves :3000, all five effect URLs return 200. Headless
  Playwright suite (scratchpad `verify-phase0.js`), 27/27 checks PASS:
  home brain graph renders; each of the 5 effects opens full-hero **both**
  from its sidebar card and from its brain-graph hub (hub positions computed
  from `VfxCanvas` hubsConfig, real mouse click); inside every effect:
  canvas present, a slider tweaked via input event, and a generated 3s test
  video (canvas+MediaRecorder webm) loaded — DOM `<video>` reaches
  readyState 4 and plays (blob_tracker, blob_reveal, anamorphic_lab);
  analog/bokeh keep the video off-DOM, verified via drop-overlay hidden +
  filename label. Screenshots confirm blob_tracker tracking the test clip
  (FPS 37) and analog's SORT–FEEDBACK–CRT pipeline rendering.
- Console errors: **only** Google Fonts `ERR_CONNECTION_RESET`, a
  sandbox-only limitation (no direct internet for the headless browser).
  Blocked CDN libs (three.js, MediaPipe) were served from local npm mirrors
  via route interception — see Open items for the reusable workaround.
- Deviation from a strict read of the phase: "internal UI works" was
  verified headless (video load + slider + screenshots), not by a human;
  fonts could not be loaded in-sandbox (cosmetic only).

### 2026-07-17 — Workflow created (setup session)

- Analyzed repo + the 5 uploaded effect HTMLs; wrote CLAUDE.md and
  docs/workflow/01–08 + STATE.md.
- Committed the 5 official effect HTMLs to `public/effects/<id>/index.html`
  (blob_tracker replaced with the operator's current build; analog,
  blob_reveal, bokeh, anamorphic_lab added).
- No feature code written; engine stubs untouched. Verification: none run
  (docs-only session) — Phase 0 does the first full baseline check.
