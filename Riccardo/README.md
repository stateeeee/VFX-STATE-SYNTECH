# VFX Syntech · Studio di Riccardo

## Brain Graph e Violet LED

Le tre schermate mostrano la stessa homepage allo stesso istante del battito. Cambiano l'opacità e l'intensità delle ombre delle undici sfere.

| Opzione | Sfere degli effetti | Nucleo | Screenshot |
| --- | ---: | ---: | --- |
| A · Più piena | 91% | 94% | [Apri A](anteprime/brain-led/A.png) |
| B · Intermedia | 79% | 86% | [Apri B](anteprime/brain-led/B.png) |
| C · Più trasparente | 66% | 76% | [Apri C](anteprime/brain-led/C.png) |

[Registrazione della homepage · opzione B · 5 secondi](anteprime/brain-led/brain-graph-5s.mp4)

Il nucleo è circa un quarto più grande delle sfere degli effetti a riposo. A ogni doppio battito, il LED viola si accende per un istante e i segnali raggiungono i dieci effetti lungo i collegamenti di Orbite.

Per provare l'interazione, avvia il server dello Studio descritto più sotto. [Apri A](http://127.0.0.1:5199/Riccardo/?brain=a) · [Apri B](http://127.0.0.1:5199/Riccardo/?brain=b) · [Apri C](http://127.0.0.1:5199/Riccardo/?brain=c)

L'app nel branch si apre con B. Il parametro `?brain=a` o `?brain=c` permette di verificare anche le altre opzioni nella homepage dell'app. I due riferimenti HTML guidano il doppio bordo viola del canvas, il divisore animato e l'indicatore di apertura delle sezioni nel Lab e in tutti e dieci gli effetti.

## Studio precedente

[Apri la proposta completa di notte](anteprime/01-selezione-notte.png) · [Aprila di giorno](anteprime/00-giorno.png)

[![VFX Syntech, proposta notturna](anteprime/01-selezione-notte.png)](anteprime/01-selezione-notte.png)

La vista principale abbina il grafo **Orbite** al titolo **Resina** e conserva la cornice originale. Orbite è leggermente più grande e spostato verso destra. I dieci effetti hanno sfere viola illuminate da un’unica direzione. La sfera centrale è bianca e la dicitura VFX Syntech è centrata sotto di essa. Il titolo riprende i colori del marchio nella barra superiore, con il ciclo originale di sei secondi.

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

[Apri lo studio locale](http://127.0.0.1:5199/Riccardo/) · [Tema giorno](http://127.0.0.1:5199/Riccardo/?tema=giorno) · [Rete sferica](http://127.0.0.1:5199/Riccardo/?confronto&grafo=sfera) · [Gemini in standby](http://127.0.0.1:5199/Riccardo/?stato=standby)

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
