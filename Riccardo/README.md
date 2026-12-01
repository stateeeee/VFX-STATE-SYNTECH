# VFX Syntech · Studio di Riccardo

## Brain Graph e Violet LED

La homepage usa la resa **B** e il ciclo originale della scritta VFX Syntech. Nel pannello centrale, il titolo ha di nuovo il rilievo 3D in resina coordinato con il gradiente animato del marchio. Il BrainGraph è stato ingrandito ulteriormente mantenendo le dieci sfere su tre ellissi incrociate, alla stessa velocità costante. Il movimento si ripete ogni 15,2 secondi. Ogni 3,8 secondi il nucleo bianco si contrae e si espande con un passaggio morbido e un alone viola. Un impulso bianco per nodo viaggia in linea retta e svanisce all’arrivo. Le mini-sfere ruotano con una cadenza regolare e le etichette scorrono quando cambiano posizione. Lo sfondo dell’audio è nero. I bordi delle due barre stereo sfumano in trasparenza per unirsi al fondo; finitura grigia, colori dei livelli e clipping restano leggibili.

[Guarda un ciclo completo del BrainGraph · 15,2 secondi](anteprime/brain-led/brain-graph-loop.mp4) · [Apri lo Studio interattivo](http://127.0.0.1:5199/Riccardo/)

| Sezione | Screenshot |
| --- | --- |
| Homepage | [BrainGraph B con tre orbite ellittiche](anteprime/brain-led/B.png) |
| Audio | [Meter stereo con maschera sfumata e sorgente audio](anteprime/brain-led/meter-audio.png) |
| Lab | [Anamorphic con divisore LED e Source aperto](anteprime/brain-led/lab-anamorphic.png) |
| Effetti | [Analog con divisore LED dalla colonna destra](anteprime/brain-led/analog-dal-pannello-destro.png) · [Parametri CRT aperti](anteprime/brain-led/analog-parametri-crt.png) |
| Gemini | [Inserimento della chiave API](anteprime/brain-led/gemini-key.png) · [Selezione del modello](anteprime/brain-led/gemini-modelli.png) · [Modello scelto](anteprime/brain-led/gemini-modello-scelto.png) |
| Chat dei ruoli | [Art Director](anteprime/brain-led/gemini-art-director.png) · [Agent](anteprime/brain-led/gemini-agent.png) · [Optimizer](anteprime/brain-led/gemini-optimizer.png) · [Prompt inviato all’Optimizer](anteprime/brain-led/gemini-optimizer-conversazione.png) · [Conversazione con Art Director](anteprime/brain-led/gemini-conversazione.png) |

Le barre del Lab e dei dieci effetti mostrano il nome, il timecode e gli FPS. Il LED orizzontale raggiunge il contorno della cornice su entrambi i lati. L’angolo in alto a sinistra del canvas è libero dalla scritta della risoluzione.

Le tre chat si aprono con un messaggio introduttivo e conservano conversazioni separate nella sessione del browser. Lo sfondo della chat è nero. Le risposte Gemini hanno una bolla viola scuro; i prompt inviati compaiono a destra in una bolla viola chiaro. Il campo «Write prompt», il pulsante lilla con la freccia e il chip del ruolo nell’intestazione Gemini hanno una finitura Liquid Glass abbinata al pulsante Active, con riflesso sottile che non copre il testo. La scheda della chiave API è stata alzata di 4 px. Nella barra laterale, i ruoli Gemini usano la stessa misura di icone e testi di Home, Save, Projects e Lab, mantenendo il contenuto nel pannello. Il pulsante e il tasto Invio mandano il messaggio. Maiusc+Invio va a capo. Quando la sorgente e il Lab restano gli stessi, la richiesta può includere un estratto dell’ultimo scambio riuscito. L’Optimizer non mostra più il suggerimento «Open in Lab» sotto la risposta. Lo Studio usa un catalogo e risposte locali dimostrative. Le schermate usano immagini del repository e una traccia audio di prova.

## Passaggio alla prossima chat

Copia il testo seguente e aggiungi le tue richieste subito dopo.

> Continua il lavoro su `stateeeee/VFX-STATE-SYNTECH` dalla [PR #14 in bozza](https://github.com/stateeeee/VFX-STATE-SYNTECH/pull/14), branch `riccardo/liquid-glass`. Verifica l’HEAD remoto della PR prima di iniziare. Usa questo branch per le anteprime e lascia il merge su `main` alla mia approvazione esplicita.
>
> La cartella `Riccardo` contiene screenshot, video e lo Studio interattivo. L’anteprima approvata come base è B, con animazione originale della scritta VFX Syntech e il rilievo 3D in resina nel pannello centrale, dieci sfere a velocità costante su tre orbite ellittiche incrociate in un ciclo di 15,2 secondi e impulsi bianchi in linea retta verso i nodi in movimento. Il nucleo pulsa ogni 3,8 secondi emettendo un alone viola durante l’espansione. Il meter ha una finitura grigia, una maschera sfumata ricavata dalla cornice e conserva i colori dei livelli. Il Lab e i dieci effetti hanno cornici Violet LED e le barre mostrano nome, timecode e FPS, con un divisore LED che tocca la cornice su entrambi i lati. Gemini e Active sono allineati con Add Node e Standby. Art Director, Agent e Optimizer hanno chat separate con bolle e pulsante Liquid Glass abbinato ad Active, campo «Write prompt», messaggio iniziale e storico di sessione; il chip del ruolo non copre il testo e la barra laterale mantiene la stessa scala tipografica dei controlli principali.
>
> I file principali sono `src/components/VfxCanvas.tsx`, `src/components/brainGraphAppearance.ts`, `Riccardo/studio/brain.js`, `src/components/AudioMeter.tsx`, `src/components/audioMeter.css`, `src/components/AiDirector.tsx`, `src/components/geminiPanel.css`, `src/lib/raisedTitle.ts` e `public/effects/shared/syn-violet.css`. Avvia lo Studio con `npx --no-install vite --config Riccardo/studio/vite.config.mjs`. Le risposte Gemini nello Studio sono dimostrative. Verifica le nuove modifiche con `npm run lint`, `npm run build` e Chromium, e aggiorna la stessa PR con gli artefatti pertinenti.
>
> Le mie prossime modifiche sono qui sotto.

## Studio precedente

[Apri la proposta completa di notte](anteprime/01-selezione-notte.png) · [Aprila di giorno](anteprime/00-giorno.png)

[![VFX Syntech, proposta notturna](anteprime/01-selezione-notte.png)](anteprime/01-selezione-notte.png)

L’anteprima precedente abbina il grafo **Orbite** al titolo **Resina** e conserva la cornice originale. Orbite è leggermente più grande e spostato verso destra. I dieci effetti hanno sfere viola illuminate da un’unica direzione. La sfera centrale è bianca e la dicitura VFX Syntech è centrata sotto di essa. Il titolo riprende i colori del marchio nella barra superiore, con il ciclo originale di sei secondi.

## Confronti a grandezza intera

Ogni link apre un PNG da 2048 × 1190. I tre confronti di ciascuna famiglia partono dalla stessa [base notte con i quattro pannelli in vetro](verifica/base-notte.png). La proposta completa in alto combina le due preferenze di Riccardo.

| Cornice | BrainGraph | Titolo |
| --- | --- | --- |
| [1 · Argento](anteprime/cornice-1-argento.png) · rilievi più incisi | [1 · Pianeti](anteprime/grafo-1-pianeti.png) · meteoriti viola e impulsi radiali | [1 · Lacca](anteprime/titolo-1-lacca.png) · riflesso stretto e ombra laterale |
| [2 · Ambra](anteprime/cornice-2-ambra.png) · alte luci più calde | [2 · Sfera](anteprime/grafo-2-sfera.png) · rete in prospettiva che ruota sull’asse X | [2 · Resina](anteprime/titolo-2-resina.png) · superficie convessa e colori della barra |
| [3 · Petrolio](anteprime/cornice-3-petrolio.png) · ciano più profondo | [3 · Orbite](anteprime/grafo-3-orbite.png) · tre traiettorie attorno al nucleo e undici sfere illuminate | [3 · Cromo](anteprime/titolo-3-cromo.png) · riflessi di studio più contrastati |

## Provare il movimento

Dalla radice del repository, con le dipendenze del progetto installate, avvia il server dedicato.

```sh
npx --no-install vite --config Riccardo/studio/vite.config.mjs
```

[Apri lo studio locale](http://127.0.0.1:5199/Riccardo/) · [Studio precedente](http://127.0.0.1:5199/Riccardo/?studio=precedente) · [Tema giorno](http://127.0.0.1:5199/Riccardo/?tema=giorno) · [Rete sferica](http://127.0.0.1:5199/Riccardo/?confronto&grafo=sfera) · [Gemini in standby](http://127.0.0.1:5199/Riccardo/?stato=standby)

Passa il mouse su una tessera effetti per far scorrere il riflesso lungo il perimetro. Spostalo sui satelliti per vedere la risposta elastica. Un clic su un hub apre l’effetto e un trascinamento fra due hub modifica il cablaggio del prototipo. La porta dedicata mantiene i dati della prova su un’origine distinta. Gemini Active usa una credenziale dimostrativa e risposte locali. I livelli audio delle foto sono due valori campione. Nel prototipo interattivo i meter leggono la sorgente.

## Consegna per Claude

Il lavoro è partito dal commit `f4dce385`. Il percorso seguito è stato confronto degli asset e delle aperture, prova giorno, studio delle singole varianti, verifica delle interazioni e confronto dei pixel. Lo studio importa i componenti del progetto. Il suo entry point è [index.html](index.html), servito dalla [configurazione Vite dedicata](studio/vite.config.mjs).

- [Superfici in vetro](studio/vetro.css) e [materiali SVG](studio/vetro.js) riguardano le tessere degli effetti, Gemini, i nodi, i due meter e il LED accanto a System Online. Il simbolo Gemini a quattro colori è una copia dell’icona di prodotto [distribuita da Google](https://www.gstatic.com/lamda/images/gemini_sparkle_4g_512_lt_f94943af3be039176192d.png).
- [Gradazioni della cornice](studio/cornice.css) agisce sull’immagine della cornice. Per l’integrazione, Claude può esportare la gradazione scelta nello stesso formato conservando il canale alpha.
- [Renderer del grafo](studio/brain.js) e [collegamento alla homepage](studio/grafo.jsx) gestiscono proiezione, puntatore, selezione e cablaggio. [Materiale del titolo](studio/titolo.js) calcola luce e ombra sui glifi del font già presente.

La decisione sull’integrazione nell’app resta a Riccardo e Claude.

## Riprodurre il controllo visivo

Con il server dedicato attivo, la [cattura](verifica/cattura.cjs) richiede Playwright, pngjs e Chromium. Puoi impostare `CHROMIUM_PATH` per usare un browser già installato. Il comando stampa il percorso temporaneo dei fotogrammi grezzi e delle maschere. Il [controllo dei PNG](verifica/pixel.py) usa Pillow e NumPy.

```sh
node Riccardo/verifica/cattura.cjs
python Riccardo/verifica/pixel.py /percorso/temporaneo/stampato
```

Giorno e selezione notte sono catture complete del browser. Per i nove confronti, la zona che cambia proviene dalla rispettiva cattura e i pixel esterni dal fotogramma comune. La maschera della cornice segue la sua trasparenza. Nel confronto dei grafi sono protetti anche i glifi opachi del titolo. Questo permette di valutare differenze piccole anche con il grafo, il timer e i riflessi normalmente in movimento.
