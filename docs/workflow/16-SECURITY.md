# 16 — SICUREZZA: controllo completo, correzioni, protezione anti-clonazione

> Operatore, 2026-12-23: *"Controllo sicurezza app … scoprissi tutti i bug tutti i problemi tutte le fragilità … L'applicazione
> deve essere pronta per essere pubblicata. Al grande pubblico. Non me la devono clonare. Deve essere a prova di hacker."*

## 1. Cosa si difende, e da chi

| Bene | Chi lo attacca | Come ci arriva |
|---|---|---|
| Il computer di chi usa l'app | chi buca la pagina degli aggiornamenti, un sito aperto nel browser, chi sta sulla stessa Wi-Fi | aggiornamento falso, server locale, server di sviluppo, file video/preset costruiti apposta |
| Webcam, microfono, schermo | una pagina che riesce a entrare nella finestra dell'app | link, redirect, iframe |
| La chiave Gemini dell'utente | siti web, altri programmi, log | richieste al server locale, messaggi d'errore |
| Il codice (effetti, shader, prompt AI) | concorrenti, chi vuole rivenderla | repo pubblico, file dentro l'app, DevTools, server locale |
| Il server MCP a pagamento | chiunque su internet | login, upload, code di lavoro, AI manipolata |
| La filiera (GitHub, npm) | pacchetti compromessi, token rubati | dipendenze, GitHub Actions |

**Limite dichiarato:** nessun programma che gira sul computer del cliente è impossibile da copiare. L'obiettivo è che copiarlo costi più
che rifarlo, che non basti un comando, e che una copia sia riconoscibile e perseguibile.

## 2. Il giro di lavoro

| Fase | Cosa | Chi | Finita quando |
|---|---|---|---|
| F0 | Piano e modello di minaccia | regista | questo documento |
| F1 | Audit in sola lettura, in parallelo, una zona per agente | Opus: server/AI, MCP, export · Sonnet: shell, effetti, errori silenziosi, licenze | un rapporto per zona, ogni voce con file:riga e scenario |
| F2 | Verifica difensiva: ogni protezione viene provata su copie locali | regista + Opus | ogni prova ha un esito scritto e resta come test (§6) |
| F3 | Registro: doppioni e falsi positivi tolti, priorità | regista | §4 compilato |
| F4 | Correzioni, file divisi tra gli agenti | Opus: updater, desktop · Sonnet: server, shell, effetti, CI | ogni voce CRITICA/ALTA chiusa con una prova |
| F5 | Protezione anti-clonazione | Opus + regista | §5 |
| F6 | Regressione + suite di sicurezza permanente | Sonnet + regista | tutte verdi, anche in CI |
| F7 | Revisione Opus → STATE.md → `main` → build vere su Mac e Windows | `syn-reviewer` + regista | PASS e workflow verdi |

Regole: gli HTML degli effetti in `public/effects/` restano la verità sull'aspetto (CLAUDE.md, regola 1): la protezione lavora sulla
copia in `dist/`. Nessuna dipendenza nuova. Nessuna funzione cambia per l'utente, salvo dove scritto qui.

## 3. Le difese, zona per zona

- **App desktop.** Electron 43 (riceve correzioni). La finestra mostra solo le pagine dell'app e concede solo webcam, microfono,
  schermo, salvataggio file, schermo intero, copia e schermo sempre acceso durante un export. Il server interno risponde solo a quella finestra: a ogni avvio nasce un codice
  segreto, chi non ce l'ha riceve 403. Le porte di servizio di Electron sono chiuse (`electronFuses`).
- **Aggiornamenti.** Firmati (Ed25519), ricontrollati file per file a ogni avvio, scartati da soli se non funzionano (`DESKTOP.md`).
- **Server web** (`npm start`). Ascolta solo su questo computer finché `HOST` non dice altro. Politica delle pagine (CSP): si carica e si
  invia solo verso l'app stessa. Limiti su peso, struttura e numero delle richieste. Il codice del server e i prompt stanno in
  `dist-server/`, fuori dalla cartella pubblica.
- **Chiave Gemini.** Quella incollata va solo a Google, passando dal server locale. Quella del server non si presta a nessuno in
  produzione, salvo `GEMINI_KEY_LOCAL=1`. Nei messaggi d'errore viene coperta.
  Resta salvata **in chiaro sul computer di chi la incolla** finché non la dimentica dal pannello, come fanno quasi tutti i programmi: chi
  usa quel computer con lo stesso utente può leggerla. Su un computer condiviso va dimenticata a fine lavoro.
- **Effetti e Lab.** Accettano messaggi solo dalla pagina dell'app; dati salvati rovinati non bloccano l'avvio; ogni file che non si
  apre lo dice; uscire durante un export chiede conferma.
- **MCP remoto.** Accesso con codice, limiti per cliente su spazio, tempo e memoria (`mcp/SECURITY.md`).
- **Filiera.** Versioni bloccate, `npm ci --ignore-scripts`, GitHub Actions fissate al commit e con il permesso minimo; la chiave della
  firma la vede un solo passaggio, in una macchina che non installa niente.

## 4. Registro dei difetti

Trovati leggendo tutto il codice, zona per zona, prima di toccarlo. Gravità: **C** critica, **A** alta, **M** media, **B** bassa.
Stato: ✅ corretto e provato · ◐ corretto in parte · ⏸ aspetta l'operatore · – lasciato com'è, con il motivo.

### App desktop, aggiornamenti, filiera (DESK)

| ID | Gr. | Che cosa poteva succedere | Stato |
|---|---|---|---|
| DESK-01 | C | Aggiornamenti non firmati: chi entrava nell'account o nella pagina delle Release faceva girare il suo codice sui computer di tutti i clienti | ✅ firma Ed25519 |
| DESK-02 | A | Electron 32 non riceve più correzioni: un video costruito apposta poteva sfruttare falle note di Chromium | ✅ Electron 43 (macOS 12+) |
| DESK-03 | A | Il server interno rispondeva a qualsiasi programma o pagina web dello stesso computer: codice scaricabile, chiave Gemini utilizzabile | ✅ codice segreto a ogni avvio |
| DESK-04 | A | Permessi (webcam, schermo) decisi guardando solo l'inizio dell'indirizzo: `http://127.0.0.1:47291.altrosito.com` passava per l'app | ✅ confronto vero dell'origine |
| DESK-05 | A | Strumenti per sviluppatori nel menu e pacchetto apribile con un comando: il codice intero in due minuti | ✅ §5 |
| DESK-06 | M | Porte di servizio di Electron aperte: un altro programma poteva usare l'app, e i suoi permessi, come se fosse lei | ✅ `electronFuses` |
| DESK-07 | M | Un aggiornamento con la pagina rotta non veniva riconosciuto; un errore di un attimo invece lo scartava per sempre | ✅ l'aggiornamento deve dimostrare di funzionare |
| DESK-08 | M | I riquadri degli effetti potevano navigare fuori dall'app | ✅ bloccato |
| DESK-09 | M | Se la pagina andava in crash (memoria, driver video) la finestra restava nera senza una parola | ✅ dice cosa è successo e riapre |
| DESK-10 | M | 16 falle note nelle librerie (tra cui il server di sviluppo di Vite) e librerie mai usate | ✅ nessuna falla nota in ciò che si distribuisce; 6 avvisi medi restano negli strumenti che impacchettano l'app (`minimatch`), che leggono solo file nostri |
| DESK-11 | M | GitHub Actions con permesso di scrittura per tutti i passaggi, richiamate per etichetta (un'etichetta si può spostare) | ✅ permesso minimo, commit fissi |
| DESK-12 | B | Al primo avvio partiva da solo un download da Google (dizionario ortografico) | ✅ spento |
| DESK-13 | B | A ogni push la Release veniva cancellata e rifatta: per qualche istante nessun aggiornamento era disponibile | ✅ si rinnova sul posto |
| DESK-14 | B | Prima apertura lenta su Mac (5-8 s in più): le mappe del vetro venivano rilette dalla scheda grafica mentre macOS prepara gli shader | ✅ restano sul processore, immagini identiche |
| DESK-15 | A | Un file lasciato da un altro programma accanto a un aggiornamento firmato veniva eseguito dentro l'app | ✅ l'app non cerca più moduli sul disco; la build si ferma se succede |
| DESK-16 | M | Un aggiornamento difettoso su un disco che non si può scrivere faceva chiudere e riaprire l'app all'infinito | ✅ torna al codice originale comunque |
| DESK-17 | M | Un aggiornamento con il server bloccato lasciava l'app accesa senza finestra | ✅ dopo un minuto apre il codice originale |
| DESK-18 | M | Windows: un secondo doppio clic, o "Riavvia ora", poteva cancellare file dell'app aperta | ✅ una cartella per ogni avvio, provato in `verify-portable.cjs` |
| DESK-19 | B | Il controllo "nessuna chiave nel repo" saltava i push di soli documenti | ✅ `keys.yml`, a ogni push |
| SIL-02 | M | Un aggiornamento scartato perché non funzionava spariva in silenzio, e "Controlla aggiornamenti" rispondeva "sei aggiornato" | ✅ lo dice e porta alla pagina dei download |
| SIL-03 | M | Se un altro programma occupa la porta dell'app, preset e progetti sembravano persi | ✅ lo spiega prima di cominciare |
| SIL-07 | B | "Controlla aggiornamenti" muto durante uno scaricamento; disco pieno scambiato per un problema di rete | ✅ |
| SUP-05, 06 | M | Gli aggiornamenti non portavano le note di licenza delle librerie, e niente controllava che fossero complete | ✅ viaggiano con l'app, controllate in `security.yml` |
| REPO-01 | C | Repo pubblico: tutti i sorgenti con le note e la storia si scaricano con un clic | ⏸ §7, punto 3 |

### Server web e Gemini (SRV)

| ID | Gr. | Che cosa poteva succedere | Stato |
|---|---|---|---|
| SRV-01 | A | Il server pubblicava il proprio codice e i prompt dell'AI (`/server.cjs`) | ✅ fuori da `dist/` |
| SRV-02 | A | Dietro un normale nginx ogni visitatore spendeva la chiave Gemini del proprietario | ✅ |
| SRV-03 | M | Una richiesta da 40 KB bloccava il server per secondi | ✅ |
| SRV-04 | M | `npm start` avviava il server di sviluppo | ✅ |
| SRV-05 | M | La chiave incollata poteva essere mandata a un indirizzo che non è di Google | ✅ |
| SRV-06 | M | Una chiave inventata bastava per riempire il disco | ✅ |
| SRV-07 | M | Un attimo di rete assente buttava via un caricamento finito | ✅ |
| SRV-08 | M | Con 4 o più effetti l'Agent poteva togliere effetti che nessuno aveva chiesto di togliere | ✅ |
| SRV-09…18 | B | Caricamenti che non finivano mai, ricerche di testo lentissime, chiavi nuove non coperte nei messaggi, consigli sbagliati, porta di sviluppo aperta alla rete | ✅ |

### Interfaccia, Lab, pannello Gemini (UI, LAB)

| ID | Gr. | Che cosa poteva succedere | Stato |
|---|---|---|---|
| UI-01 | A | Il misuratore audio ridisegnava tutta l'app 57 volte al secondo nel Lab | ✅ 1 volta |
| UI-02 | M | Passando da un effetto all'altro le impostazioni dell'uno finivano nell'altro | ✅ |
| UI-03 | M | Nel Lab il tasto Save rispondeva "Saved" ma teneva solo il tema: le regolazioni dei pannelli andavano perse | ✅ |
| UI-04 | M | Un errore in un punto qualsiasi lasciava lo schermo nero | ✅ schermata che spiega e riapre |
| SIL-05 | M | Home: una foto HEIC o un video ProRes/HEVC lasciavano lo sfondo nero, con il nome del file come se fosse aperto | ✅ |
| UI-05…10 | B | Messaggi di salvataggio falsi, tasti nella guida MCP, file trascinati nel posto sbagliato che chiudevano l'app, codice morto | ✅ (UI-09 negli effetti) |
| LAB-01 | A | Cambiando sorgente durante un export usciva un file misto, con "fatto" | ✅ |
| LAB-02 | A | Le impostazioni di un effetto si perdevano togliendolo dalla catena, anche se lo toglieva l'Agent; Annulla non le riportava | ✅ |
| LAB-03 | A | Catene salvate distrutte o mai scritte, con un messaggio di successo | ✅ |
| LAB-04 | M | Una risposta dell'Agent nata su un video veniva applicata a un altro | ✅ |
| LAB-05 | M | Annulla restava bloccato e dava la colpa all'export | ✅ |
| LAB-06 | M | Webcam o microfono staccati: nessun avviso | ✅ |
| LAB-07 | M | Aprire una catena salvata cambiava l'aspetto a metà export | ✅ |
| LAB-08 | M | Togliere un effetto durante l'export non era previsto | ✅ |
| LAB-09…12 | B | Musica illeggibile, sorgente che non si apre, video senza durata, tracce della chiave dopo "Forget" | ✅ |
| SIL-08 | M | Dopo un riavvio della scheda video un effetto nel Lab chiedeva di essere ricaricato, ma il comando non c'era | ✅ dice cosa fare |
| SIL-09 | B | Una timeline dell'Agent non agganciata alla musica non lo diceva | ✅ |

### Export (EXP)

| ID | Gr. | Che cosa poteva succedere | Stato |
|---|---|---|---|
| EXP-01 | A | La fine del video veniva tagliata, con un "✓" | ✅ |
| EXP-02 | A | Fotogrammi al secondo sbagliati con i file di OBS e di alcuni telefoni | ✅ |
| EXP-03 | A | Se la scheda video si riavvia, il resto del file è nero o fermo, con un "✓" | ✅ |
| EXP-04 | A | Registrazioni dal vivo: l'errore si scopriva allo STOP e tutto era perso | ✅ si ferma subito e lo dice; tiene il già registrato se si blocca l'encoder, non se il disco è pieno (Chrome rifiuta tutto dopo il primo errore) |
| EXP-05 | M | Un clic su HOME, o chiudere la finestra, uccideva l'export senza chiedere | ✅ |
| EXP-06 | M | Il computer si addormentava durante un export lungo | ✅ |
| EXP-07 | M | Nel browser, una scheda nascosta esporta circa un fotogramma al secondo | ✅ |
| EXP-08, 09, 12 | M | Audio: canali persi nel surround, suono che parte tardi spostato all'inizio, suono mancante senza avviso | ✅ |
| EXP-10, 11, 13 | M | Oltre 2 GB nessuna reazione alla musica; file da un fotogramma; fotogrammi sbagliati contati ma mai detti | ✅ |
| EXP-14…25 | B | 30 fps invece di 60 in REC, contatore in anticipo, file vuoti dopo un annullo, nomi giapponesi o accentati, un vecchio esportatore mai usato | ✅ |
| EXP-26 | B | Con un disco o un computer molto lento la foto PNG si arrendeva dopo 3 secondi | ✅ |

### Effetti (BT, QT/TM, FXA, FXB)

| ID | Gr. | Che cosa poteva succedere | Stato |
|---|---|---|---|
| BT-01 | A | Blob Tracker: scrivendo nel generatore di testo partivano le scorciatoie (webcam, REC) e lo spazio non funzionava | ✅ |
| BT-02 | A | Blob Tracker: il microfono usciva dalle casse (fischio) | ✅ |
| FXA-01, 02, 10 | A/M | Bokeh: dopo una foto o la webcam il video restava muto e non ripartiva, o ripartiva da solo di nascosto | ✅ |
| FXA-03, 04, 06, 07 | A/M | Analog: rinomina dei preset mai salvata, Canc cancellava il preset, valori sovrascritti all'apertura, video della sessione sbagliato | ✅ |
| FXB-01, 03…06 | A/M | Quadtree e Time Machine: gli stessi difetti di preset e sessioni | ✅ |
| FXB-02 | A | Blob Reveal: spento l'audio, il microfono restava acceso | ✅ |
| FXA-05 | M | Bokeh: l'effetto LIQUID non faceva niente | ✅ |
| FXA-31 | A | Bokeh e Blob Reveal: una foto o un video aperti mentre il rilevatore della persona si avviava facevano chiudere tutta la pagina (Bokeh nel Lab: una volta su due) | ✅ |
| SIL-01, 04 | M | Analog: un video HEVC suonava su un quadro nero; Blob Reveal: microfono negato ma scritto "ACTIVE" | ✅ |
| SIL-06 | B | Con lo spazio del browser pieno: "PRESET SAVED" anche se non era salvato (Quadtree, Time Machine), o nessun messaggio (Analog, Blob Tracker) | ✅ |
| BT-22 | M | Blob Tracker: svuotando il nome di un preset per riscriverlo, il preset veniva cancellato | ✅ si cancella solo dal menu del tasto destro |
| BT-23 | M | Blob Tracker chiedeva la webcam ogni volta che si collegava un dispositivo, anche le cuffie | ✅ |
| BT-03…21, FXA-08…30, FXB-07…22 (tolti quelli scritti a parte) | M/B | File che non si aprono senza un messaggio, scorciatoie che rubavano Ctrl+R e Ctrl+S, webcam accesa due volte, impostazioni non salvate, testi in italiano dentro un'app in inglese | ✅ |
| FXB-17, FXA-29, BT-19, UI-09 | B | Gli effetti accettavano comandi da qualsiasi pagina che li contenesse | ✅ |
| FXB-20, FXA-28 | B | Dopo un riavvio della scheda video l'immagine restava nera senza spiegazioni | ✅ |
| FXA-26, FXB-16 | B | Il pad di Bokeh e di Blob Reveal ritocca due valori | – fa parte del carattere originale dell'effetto |

### MCP

| ID | Gr. | Che cosa poteva succedere | Stato |
|---|---|---|---|
| MCP-01, 02 | C/A | L'installazione sul computer del cliente consegna i sorgenti degli effetti | ◐ ai clienti solo l'indirizzo remoto; pacchetto e immagine Docker protetti; finché il repo è pubblico resta aperto (§7) |
| MCP-03 | A | Claude Code non riusciva a entrare nel server remoto | ✅ |
| MCP-04, 05 | A | File piccoli costruiti apposta riempivano la memoria del server | ✅ |
| MCP-06…16 | M | Un cliente poteva rallentare o bloccare gli altri; codici revocati ancora validi per i file; accesso chiuso a tutti da sei indirizzi; installazioni locali senza correzioni | ✅ |
| MCP-17…25 | B | Revoche perse, filigrana mancante in due strumenti, crediti non restituiti, versioni non bloccate | ✅ |
| SIL-11 | B | Con il disco pieno al primo avvio dopo l'aggiornamento, i preset salvati sparivano dall'elenco | ✅ si riprova all'avvio dopo |

## 5. Protezione anti-clonazione

Quattro strati, dal più forte al più debole:

1. **Quello che non esce mai.** Prompt dell'AI e server web restano sul server (versione web), i sorgenti con le note restano nel repo.
   Vale solo se **il repo è privato**: oggi è pubblico, ed è il buco più grande che resta. I passi sono in `DESKTOP.md`, "Rendere privato il codice".
2. **La legge.** `LICENSE` (italiano e inglese): l'app si usa, non si copia, non si rivende, non si smonta. Una riga di copyright sta in
   testa a ogni file nostro distribuito. Prima di vendere conviene farla leggere a un avvocato.
3. **Il codice distribuito è illeggibile a colpo d'occhio.** `tools/build/protect.mjs` lavora sulla copia in `dist/`: toglie i
   commenti (anche dentro gli shader), accorcia i nomi interni, compatta tutto. `public/effects/` non cambia. `verify-protected.cjs` controlla che i dieci
   effetti disegnino le stesse identiche immagini.
4. **Nell'app desktop il codice è sigillato.** `tools/build/seal.mjs` mette tutte le nostre pagine in un unico file cifrato, `app.bin`, con
   una chiave nuova a ogni build; niente strumenti per sviluppatori, niente debugger. Chi apre il pacchetto trova librerie di altri,
   font e immagini. È un lucchetto alla porta, non una cassaforte: la chiave è dentro il programma, perché il programma deve aprirlo.

**Cosa resta possibile:** un esperto, con giorni di lavoro, può leggere il codice dalla memoria del programma; chiunque può guardare
l'app e rifarne una simile da zero. Nessuna tecnica lo impedisce. La **versione web pubblica** è la più esposta: il codice protetto arriva
comunque nel browser di chi visita. Per questo la strada consigliata è vendere l'app desktop e l'MCP **remoto**, che non consegna codice.

**Riconoscere una copia:** chi copia il codice si porta dietro stringhe che non hanno altra ragione di esistere: `SYN-H264`,
`syntech.effectSettings`, `window.SynLab`, `SYNPACK2`, `SYNSEAL1`, la riga di copyright, i nomi dei controlli degli effetti.

## 6. Controlli permanenti

| Quando | Cosa | Dove |
|---|---|---|
| ogni push, anche di soli documenti | nessuna chiave nel repo | `keys.yml` |
| ogni push e ogni lunedì | falle note nelle librerie, pacchetti autentici | `security.yml` |
| ogni push | protezioni del server una per una; codice protetto = stesse immagini | `verify-server-security.cjs`, `verify-protected.cjs` |
| ogni push, su Mac e Windows veri | app completa, aggiornamenti falsi o rotti rifiutati, app chiusa vista da fuori | `verify-desktop.cjs`, `verify-update.cjs`, `verify-sealed.cjs`, `verify-portable.cjs` (Windows) |
| a mano, dopo modifiche a quelle zone | correzioni di questo registro | `tools/verify/verify-fixes-*.cjs` |
| ogni push che tocca `mcp/` | test e sicurezza dell'MCP | `mcp.yml` |

Regole per chi aggiunge codice:
- Testo che arriva da fuori (nomi di file, preset, risposte dell'AI, messaggi) mai in `innerHTML`: `textContent`.
- Ogni nuova rotta `/api` passa dai controlli già in `server.ts`; niente codice del server, prompt o chiavi in `dist/`.
- Un file che non si apre, un permesso negato o un export fallito lo dicono sempre a chi usa l'app.
- Rilevatore della persona (MediaPipe): nessun fotogramma prima che `initialize()` sia finito, e un solo avvio alla volta (FXA-31).
- Una libreria o una Action nuova: versione bloccata, licenza compatibile con un'app chiusa in vendita, voce in `THIRD_PARTY_NOTICES.txt`
  (`node tools/build/notices.mjs`).

## 7. Cosa può fare solo l'operatore

1. Incollare la chiave della firma in GitHub (`DESKTOP.md`, "La firma").
2. **Verifica in due passaggi** sull'account GitHub e sull'email collegata. È la porta principale: chi entra nell'account può
   pubblicare un aggiornamento firmato, e tutte le app installate lo accetterebbero.
3. Rendere privato il codice, quando decide di far uscire l'app e dopo aver creato il repo dei download (`DESKTOP.md`, "Rendere
   privato il codice"). Lo fa lui: Claude non tocca la visibilità del repo.
4. Prima di vendere: certificato Apple (99 $ l'anno) e Windows per togliere gli avvisi alla prima apertura; un parere su licenza e
   brevetti H.264; decidere se serve un codice di attivazione (oggi l'app desktop non ne ha: chi ha il file la usa).
5. Tenere nota, per ogni immagine, video e modello 3D dell'app, di chi l'ha fatto, con quale programma e quale abbonamento.
6. Vendere l'MCP solo come server remoto.
