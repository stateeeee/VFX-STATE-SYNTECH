# Brain Graph · varianti da scegliere

Cartella **temporanea** di prova. Contiene tante animazioni alternative del brain graph dell'homepage.
Niente qui dentro tocca l'app: quando hai scelto la tua, si porta nell'app quella sola e **questa
cartella si elimina tutta**.

## Guardarle

Dalla radice del repository (dipendenze già installate con `npm install`):

```bash
npx --no-install vite --config brain-varianti/vite.config.mjs
```

- **Galleria** → <http://127.0.0.1:5298/brain-varianti/>
  tutte le varianti animate in tessere; clic = vista grande come nell'hero (con la scritta VFX Syntech,
  il mouse, il clic sugli hub e il trascinamento hub→hub che crea la catena).
  ★ segna le preferite (restano salvate nel browser), "★ Preferiti" mostra solo quelle.
  Tasti nella vista grande: ← → cambia variante · D giorno/notte · C catena demo · F preferito · Esc chiude.
- **Nell'app vera** → <http://127.0.0.1:5298/?brain=neuroni> (o qualsiasi id): l'app completa, con la
  variante al posto del grafo attuale. In basso a destra c'è un selettore per passare da una all'altra.
  Senza `?brain=` resta il grafo attuale (B).

`anteprime/` contiene i fogli riassuntivi (tutte le varianti in una immagine, notte e giorno).

## Come è fatta

| File | Cosa fa |
|---|---|
| `kit.js` | Tutto quello che le varianti hanno in comune, identico al grafo attuale: canvas e DPR, loop, *reduced motion*, etichette senza sovrapposizioni che evitano il wordmark, catena e trascinamento, sfere viola del materiale B, nucleo che pulsa con la scritta VFX Syntech, `hitTest`. Più strumenti: tavolozza viola giorno/notte, 3D (rotate/project), rumore, groove trap sintetico a 140 BPM. |
| `varianti/NN-nome.js` | Una variante per file. Entra in galleria da sola (registro automatico in `varianti/index.js`). |
| `varianti/00-originale-b.js` | Il grafo di oggi, per confronto. |
| `index.html` · `galleria.js` · `galleria.css` | La galleria. |
| `vite.config.mjs` · `app-switch.js` | Il server di prova e lo scambio del grafo nell'app (solo per questo server). |

## Portare nell'app quella scelta (lavoro per Claude, dopo la scelta)

Ogni variante restituisce lo stesso oggetto di `mountBrain()` (`draw`, `hitTest`, `destroy`) e riceve le
stesse opzioni, quindi in `src/components/VfxCanvas.tsx` cambia una sola chiamata. I passi:

1. copiare in `src/components/` il file della variante scelta + le parti di `kit.js` che usa
   (o tutto `kit.js` rinominato, es. `brainKit.js`);
2. in `VfxCanvas.tsx` sostituire `mountBrain(surface, 'orbite', {...})` con `variante.mount(surface, {...})`;
3. `npm run lint`, `npm run build`, prova nel browser (clic sugli hub, trascinamento, giorno/notte,
   *reduced motion*), revisione Opus;
4. **eliminare la cartella `brain-varianti/`** e aggiornare `docs/workflow/STATE.md`.
