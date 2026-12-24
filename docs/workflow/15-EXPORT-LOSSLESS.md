# 15 — EXPORT SENZA PERDITA VISIBILE (il codificatore H.264 dell'app)

> Richiesta dell'operatore, 2026-12-22: *"Quando uso l'app e importo un video, l'export perde molta qualità.
> Vorrei che fosse come in Premiere PRO, che importo un video e lo esporto senza che perda qualità … voglio che
> continui ad esportare in MP4, non in sequenze di PNG. Deve essere il più possibile senza perdita di qualità."*
> Estende `10-EXPORT-MASTER.md` (motore MP4) e `13-EXPORT-PANEL.md` (cursore QUALITY).

## 1. Dove si perdeva la qualità (misurato, prima del codice)

Prova: clip vero 1080p / 4K → effetto con tutto a zero → EXPORT MP4 a QUALITY 100 → confronto fotogramma per
fotogramma con l'originale. PSNR in dB: più alto = più uguale; sopra ~48 dB la differenza non si vede nemmeno
ingrandendo, sotto ~42 si vedono blocchi e grana impastata.

| Passaggio | Linux | Windows vero | Mac Apple Silicon vero |
|---|---|---|---|
| Colori attraverso l'app (grafico a toppe) | errore 0,25 / 255 | uguale | uguale |
| Disegno dell'effetto, prima del codificatore | 52,9 – 67 dB | 55,5 – 67 dB | — |
| **Codificatore H.264 del browser** (richiesti 287 Mbps) | **37,5 – 42 dB** | **38,1 – 42,1 dB** | **38,1 – 42,1 dB** |
| File finale contro originale | 39,1 – 43,0 dB | 39,1 – 43,1 dB | export in errore sulla macchina di prova |

- **La perdita è tutta nel codificatore del browser.** Decide lui la qualità e si ferma a ~38-42 dB: 40, 100 o
  287 Mbps danno la stessa immagine. Modo "quantizer", HEVC e hardware non sono disponibili dove serve.
- **I colori si ammorbidivano un poco a ogni export** (U/V 46-51 dB): vedi §2.2. Era nascosto dalla perdita più grande.
- Il disegno è pulito in 8 effetti su 10 (audit: BLOB TRACKER, ANALOG, BLOB REVEAL, BOKEH, INVISIBLE, TIME MACHINE,
  QUADTREE, ANAMORPHIC ≥ 52,9 dB). POINTCLOUD e PAINTING ridisegnano l'immagine: non hanno una posizione "neutra".
- Sui Mac di GitHub l'encoder hardware risponde "supportato" e poi non parte: l'export falliva.

## 2. La soluzione: SYN-H264, il codificatore dell'app

Il browser fissa il bitrate e lascia variare la qualità. SYN-H264 fa il contrario, come ProRes e XAVC: **la
qualità è fissa, il peso del file segue** quello che c'è nell'immagine. Stesso risultato su ogni computer.

- Scritto per questo progetto dalle specifiche ITU-T H.264: `tools/h264/syn-h264.c` → WebAssembly SIMD
  (`tools/h264/build.sh`). Nessuna libreria esterna, nessuna dipendenza nuova. Il codice è nostro; sul formato H.264 esistono
  però dei brevetti (consorzio Via LA): **condizioni da verificare prima di vendere l'app**.
- H.264 High 8 bit 4:2:0, un fotogramma chiave al secondo + fotogrammi P: si apre in Premiere, Resolve, QuickTime,
  browser, telefoni. BT.709 limited come prima; audio copiato identico come prima.
- Il fotogramma è diviso in fasce orizzontali, una per Web Worker: usa tutti i core senza bloccare l'interfaccia.
- `public/effects/shared/syn-h264.js` (`window.SynH264`) + `syn-h264.wasm`; lo usa solo `syn-export.js`, quindi vale
  da subito per i 10 effetti, il Lab, l'app desktop (anche quelle già installate: arriva con l'aggiornamento) e l'MCP.

### 2.1 QUALITY

| QUALITY | Codificatore | Risultato |
|---|---|---|
| **100** | SYN-H264, quantizzatore 10 | file finale contro originale 49-52 dB: indistinguibile. 1080p24: 80-200 Mbps (≈ ProRes 422 HQ), 4K24: 450-520 Mbps |
| 80 – 99 | SYN-H264, quantizzatore 20 → 10 | 41-50 dB, file via via più leggeri (90 ≈ metà di 100, 80 ≈ un quarto) |
| 0 – 79 | quello del browser, a bitrate | come prima: file leggeri |

- **Freno** per i casi estremi (rumore a tutto schermo, 4K60 con grana): la media si assesta sotto
  max(300 Mbps, min(600 Mbps, 3,5 bit per pixel)). 600 Mbps è il massimo delle cineprese H.264 (XAVC Intra 4K60):
  oltre, il file andrebbe a scatti in riproduzione. Il quantizzatore sale a passi, quindi un clip breve di rumore puro può
  superarla (misurato: 554 Mbps nei primi 2 s con limite 300); la grana vera sta sotto (139 Mbps in 1080p, 531 in 4K).
- **Riserva**: senza WebAssembly SIMD / Worker / passaggio colore GPU si usa il codificatore del browser e il
  messaggio finale lo dice ("fallback"). Lo stesso sopra il 4K (più di 9,4 milioni di pixel, o 4K oltre 60 fps): lì l'H.264
  non si apre più in QuickTime e nei telefoni, e il browser usa l'HEVC come prima.
- REC SCREEN e REC VIDEO restano sul codificatore del browser: sono in tempo reale, un'altra cosa.
- **MCP**: la qualità predefinita passa da 90 a 80. Misurato in 1080p24: 19-60 Mbps a 42-44 dB, dove il 90 di prima dava
  34 Mbps a 38,5 dB: peso simile, immagine migliore. 100 resta la scelta per la consegna.

### 2.2 I colori

Nei video il colore è registrato a metà risoluzione (4:2:0). La scheda grafica lo sfuma per ingrandirlo; all'export l'app
rifaceva la metà con una semplice media, che non è l'operazione inversa: a ogni passaggio i colori si ammorbidivano. Ora
il passaggio colore (`YUV_FS` in `syn-export.js`) fa **l'inverso esatto**, e ritrova i campioni dell'originale (54-67 dB).

- Solo dove è certo: ogni campione si calcola in quattro modi indipendenti; se non sono d'accordo (grafica disegnata
  dagli effetti, bordi netti) resta la media, senza aloni colorati. Unica eccezione: disegni di 2 pixel allineati alla griglia del
  colore, dove i quattro modi sbagliano insieme; lì l'alone attorno cresce un poco, ma la linea stessa è due volte più precisa.
- Solo se l'immagine è stata davvero sfumata così: alcuni percorsi (canvas 2D di BLOB TRACKER e BLOB REVEAL, decodifica
  software) ripetono il campione, e lì la media è già esatta. Lo decide l'immagine stessa, nei primi fotogrammi
  (`chromaVotes`); il risultato è in `__synExportLast.chroma` (`exact` / `average`).

### 2.3 File grandi, disco pieno, file reimportati

Senza finestra "Salva con nome" il file era costruito in un unico blocco di memoria (limite ~2 GB). Ora i pezzi vanno
in Blob, che il browser sposta su disco; l'indice va in testa, così il video parte subito anche dal web. Provato un file
4K da 4,6 GB: si apre e si decodifica fino all'ultimo fotogramma.

- **Disco pieno**: l'export si ferma subito e lo dice (`the disk is full — nothing was saved`). Prima arrivava fino in fondo e poi dava
  un errore incomprensibile.
- **Esportare, reimportare, esportare di nuovo** (un secondo effetto): la seconda generazione resta a 50,7 dB dalla prima, con tutti i
  fotogrammi al loro posto. Il file ora conta almeno 1000 tick per fotogramma (prima 1 agli fps interi): con uno solo Chromium,
  spostandosi in un video a 25 o 50 fps, mostrava a volte il fotogramma dopo.

## 3. Workflow (chi fa cosa)

| Passo | Chi | Stato |
|---|---|---|
| Diagnosi su Linux, Windows e Mac veri | orchestratore | fatto |
| Audit del disegno dei 9 effetti restanti | Sonnet | fatto |
| Codificatore C → WASM + prova bit per bit | orchestratore | fatto |
| Test rosso: `verify-export-fidelity.cjs`; test del codificatore `verify-h264.cjs` | Sonnet `syn-builder` | fatto |
| `syn-h264.js` (worker) + innesto in `syn-export.js` | orchestratore | fatto |
| Testi di QUALITY (10, 13, CLAUDE.md, MCP) | Sonnet `syn-builder` | fatto |
| Controllo di fedeltà nell'app impacchettata (`desktop-fidelity.cjs` in `verify-desktop.cjs`) | Sonnet `syn-builder` | fatto; gira su Mac e Windows a ogni push |
| Prova su Mac e Windows veri, decodificatore di Apple (§4.1) | GitHub Actions | fatto; gira a ogni push |
| Revisione completa | Opus `syn-reviewer` | fatta, prima di ogni commit |
| STATE.md, pulizia della diagnostica, push su `main` (GitHub ne ricava la Release) | orchestratore | fatto |

## 4. Criteri di accettazione

1. Ogni flusso del codificatore, letto da ffmpeg, è **identico bit per bit** all'immagine che il codificatore ha
   ricostruito: tutte le dimensioni, qualità, fasce e movimenti di `verify-h264.cjs`. Lo stesso con il **decodificatore di Apple**
   (QuickTime, Final Cut, Premiere su Mac): `verify-h264.cjs --apple`, che GitHub esegue su un Mac a ogni push.
2. Export neutro a QUALITY 100 contro originale, clip con grana da cinepresa: **Y ≥ 48 dB, U e V ≥ 45 dB, SSIM ≥ 0,995**
   (prima 39,8 dB e 0,939): `verify-export-fidelity.cjs`.
3. Stessa dimensione, stessi fps, stesso numero di fotogrammi, stessi tag colore, audio copiato: `verify-export-master.cjs` verde.
4. Stesso controllo di fedeltà nell'app desktop impacchettata su **Mac e Windows veri** (GitHub Actions).
5. L'export dura come prima dove il tempo lo decide il disegno dell'effetto (ANAMORPHIC 1080p: 0,92-0,96 fps con entrambi i
   codificatori su Linux senza scheda grafica). Il codificatore da solo usa il processore: su 4 core 14 fps in 1080p e 4 in 4K,
   contro 23 e 6 di quello del browser. STOP non salva nulla. QUALITY sotto 80 come prima; se il codificatore del
   browser muore prima della prima immagine, l'export passa a quello dell'app (con avviso).

### 4.1 Risultati (2026-12-22): Windows e Mac sulle macchine di GitHub, Linux nell'ambiente di sviluppo

App desktop impacchettata, clip 1080p con grana, QUALITY 100, contro l'originale (il peggiore dei 3 fotogrammi confrontati su 12):

| | Minimo | Linux | Windows | Mac (Apple M1) |
|---|---|---|---|---|
| Luce | 46 dB | 48,87 | 48,87 | 48,86 |
| Colore | 42 dB | 45,76 | 45,76 | 46,83 |
| Controlli dell'app superati | 40 | 40 | 40 | 40 |

- **Decodificatore di Apple** (VideoToolbox, macOS 15 e 26; nella diagnosi su M1 usava l'hardware): 220 flussi, più 1080p a 23,98 fps e
  4K a 60 fps, **identici bit per bit**; il file esportato dall'app si apre intero.
- **Attenzione a chi legge i video con `AVAssetReader`:** se gli si chiedono fotogrammi `420v`, il lettore di Apple ricalcola il colore
  (visto da 320×180 al 4K, non a 176×144). Lo fa anche con i file di x264, e dichiarare la posizione del colore non cambia nulla (provate:
  a sinistra e, sui nostri file, al centro): non è una perdita del file. Per questo il controllo interroga il decodificatore.
