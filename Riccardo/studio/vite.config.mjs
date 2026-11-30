import { fileURLToPath } from 'node:url';
import { mergeConfig } from 'vite';
import base from '../../vite.config.ts';
import { GEMINI_MODEL_DEFAULT, KNOWN_MODELS } from '../../src/ai/contract.ts';

const previewGraph = fileURLToPath(new URL('./grafo.jsx', import.meta.url));
const model = GEMINI_MODEL_DEFAULT;
const models = KNOWN_MODELS.map(row => ({
  ...row, description: row.note, inputTokenLimit: null,
  known: true, locked: row.free === 'no', listed: false,
}));

// Studio responses let reviewers try the full chat without an upstream key.
const chatResponses = {
  '/art-director': {
    read: {
      subject: 'Studio sample', setting: 'Dark background', mood: 'Atmospheric',
      palette: ['violet', 'silver', 'black'], motion: 'Still image', music: null,
    },
    proposals: [{
      title: 'Violet optics', chain: ['anamorphic_lab'],
      why: 'Studio demo: try a subtle lens stretch to keep the subject and its silhouette legible.',
      audioIdea: 'Link the light accents to the strongest beat.',
    }],
  },
  '/agent': {
    plan: { summary: 'Studio demo: I reviewed the chain. Try keeping the current effect and adjusting one control at a time.', params: [], routes: [] },
    dropped: [],
  },
  '/optimizer': {
    verdict: 'improve',
    summary: 'Studio demo: the subject is readable. Compare the outer highlights before increasing the intensity.',
    issues: [], dropped: [],
  },
};

export default mergeConfig(base(), {
  server: { host: '127.0.0.1', port: 5199, strictPort: true },
  cacheDir: 'node_modules/.vite-riccardo',
  plugins: [{
    name: 'riccardo-review',
    enforce: 'pre',
    resolveId(id, importer) {
      if (id === './components/VfxCanvas' && importer?.endsWith('/src/App.tsx')) return previewGraph;
      if (id === 'virtual:riccardo-studio') return '\0' + id;
    },
    load(id) {
      if (id === '\0virtual:riccardo-studio') return 'export default true';
    },
    configureServer(server) {
      // The review server has no upstream Gemini connection.
      server.middlewares.use('/api/gemini', (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        if (req.url === '/status') return res.end(JSON.stringify({ serverKey: false, model }));
        if (req.url === '/key') {
          const active = req.headers['x-gemini-key'] === 'Demo-Riccardo-QX0w';
          return res.end(JSON.stringify(active
            ? { active: true, model, source: 'browser' }
            : { active: false, error: 'invalid_key', message: 'Visual review fixture' }));
        }
        if (req.url === '/models') return res.end(JSON.stringify({ models, recommended: model, source: 'catalog' }));
        if (req.method === 'POST' && req.headers['x-gemini-key'] === 'Demo-Riccardo-QX0w'
          && Object.hasOwn(chatResponses, req.url)) {
          req.resume();
          return res.end(JSON.stringify(chatResponses[req.url]));
        }
        res.statusCode = 503;
        res.end(JSON.stringify({ error: 'server_error', message: 'Visual review only' }));
      });
    },
  }],
});
