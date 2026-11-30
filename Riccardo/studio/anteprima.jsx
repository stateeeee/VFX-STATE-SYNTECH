// Only this entry runs the visual study. The dedicated Vite config supplies this module.
import 'virtual:riccardo-studio';
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from '../../src/App';
import { startLedSync } from '../../src/lib/ledSync';
import '../../src/index.css';
import './vetro.css';
import './cornice.css';
import { installGlass } from './vetro.js';
import { mountTitle } from './titolo.js';

const query = new URLSearchParams(location.search);
const variants = {
  cornice: ['argento', 'ambra', 'petrolio'],
  grafo: ['pianeti', 'sfera', 'orbite'],
  titolo: ['lacca', 'resina', 'cromo'],
};
function select(family, value) {
  const data = document.documentElement.dataset;
  if (variants[family].includes(value)) data[family] = value;
  else delete data[family];
}
const priorStudy = query.get('studio') === 'precedente';
const selected = query.has('confronto') ? {} : { grafo: 'orbite', titolo: priorStudy ? 'resina' : undefined };
if (!priorStudy && !query.has('confronto')) document.documentElement.dataset.brainMotion = 'true';
Object.keys(variants).forEach(family => select(family, query.get(family) ?? selected[family]));

// Sample composition and demo credential live only on the separate review origin.
if (!localStorage.getItem('syntech.composition.v3')) {
  localStorage.setItem('syntech.composition.v3', JSON.stringify({
    nodes: ['analog'], wires: { IN: 'analog', analog: 'OUT' },
  }));
}
if (query.get('stato') === 'standby') localStorage.removeItem('syntech.geminiKey');
else localStorage.setItem('syntech.geminiKey', 'Demo-Riccardo-QX0w');
localStorage.setItem('syntech.session', JSON.stringify({ isDayMode: query.get('tema') === 'giorno' }));

startLedSync();
const removeGlass = installGlass(document);
const root = createRoot(document.getElementById('root'));
root.render(<App />);

// Reapply the title material when a return from the Lab or an effect remounts the hero.
let currentTitle, currentVariant, material, revision = 0;
async function syncTitle() {
  const element = document.querySelector('[data-testid="hero-wordmark"]');
  const variant = document.documentElement.dataset.titolo;
  if (element === currentTitle && variant === currentVariant) return;
  const job = ++revision;
  material?.destroy();
  currentTitle = element;
  currentVariant = variant;
  material = undefined;
  if (element && variant) {
    const next = await mountTitle(element, variant);
    if (job === revision) material = next;
    else next.destroy();
  }
}
const changes = new MutationObserver(syncTitle);
changes.observe(document.getElementById('root'), { childList: true, subtree: true });
changes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-titolo'] });
syncTitle();
if (import.meta.hot) import.meta.hot.dispose(() => {
  changes.disconnect();
  revision++;
  material?.destroy();
  removeGlass();
  root.unmount();
});
