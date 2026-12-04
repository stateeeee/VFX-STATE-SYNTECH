/*
 * Server delle varianti del brain graph (tutto resta in questa cartella).
 *   npx --no-install vite --config brain-varianti/vite.config.mjs
 *   → http://127.0.0.1:5298/brain-varianti/   galleria
 *   → http://127.0.0.1:5298/?brain=<id>        l'APP VERA con quella variante nell'hero
 * Nessun file dell'app viene modificato: solo per questo server, l'import di
 * "./brainGraph.js" fatto da VfxCanvas.tsx viene girato su app-switch.js.
 */
import { fileURLToPath } from 'node:url';
import { mergeConfig } from 'vite';
import base from '../vite.config.ts';

const switcher = fileURLToPath(new URL('./app-switch.js', import.meta.url));

export default mergeConfig(base(), {
  // hmr spento: le pagine non si ricaricano da sole mentre si scrivono le varianti (ogni nuovo caricamento legge i file aggiornati)
  server: { host: '127.0.0.1', port: 5298, strictPort: true, hmr: false },
  cacheDir: 'node_modules/.vite-brain-varianti',
  plugins: [{
    name: 'brain-varianti',
    enforce: 'pre',
    resolveId(id, importer) {
      if (id === './brainGraph.js' && importer?.replace(/\\/g, '/').endsWith('/src/components/VfxCanvas.tsx')) return switcher;
    },
    configureServer(server) {
      // Questo server non ha Gemini: il pannello resta semplicemente "senza chiave".
      server.middlewares.use('/api/gemini', (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (req.url === '/status') return res.end(JSON.stringify({ serverKey: false }));
        res.statusCode = 503;
        res.end(JSON.stringify({ error: 'server_error', message: 'brain-varianti: anteprima senza Gemini' }));
      });
    },
  }],
});
