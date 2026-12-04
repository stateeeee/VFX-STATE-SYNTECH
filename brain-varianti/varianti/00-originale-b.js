/* 00 · Il brain graph ATTUALE dell'app (resa B), come riferimento per il confronto. */
import { GRAPH_MATERIAL } from '../../src/components/brainGraphAppearance';
import { mountBrain } from '../../src/components/brainGraph.js';

export default {
  id: 'originale-b',
  name: 'Originale B (attuale)',
  description: "Quello che c'è oggi nell'app: dieci sfere su tre orbite ellittiche, ciclo 15,2 s, nucleo che pulsa ogni 3,8 s. Riferimento per il confronto.",
  tags: ['riferimento', 'orbite'],
  mount: (canvas, options = {}) => mountBrain(canvas, 'orbite', { ...options, material: GRAPH_MATERIAL }),
};
