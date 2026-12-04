/*
 * Solo per il server brain-varianti: sostituisce mountBrain nell'app vera.
 * ?brain=<id> sceglie la variante; senza parametro resta l'originale B.
 * In basso a destra compare un piccolo selettore per cambiare al volo.
 */
import { mountBrain as original } from '../src/components/brainGraph.js';
import { VARIANTS } from './varianti/index.js';

const params = new URLSearchParams(location.search);
const chosen = VARIANTS.find((v) => v.id === params.get('brain'));

export function mountBrain(canvas, variant, options) {
  return chosen ? chosen.mount(canvas, options) : original(canvas, variant, options);
}

function picker() {
  if (document.getElementById('brain-varianti-picker')) return;
  const box = document.createElement('div');
  box.id = 'brain-varianti-picker';
  box.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:99999;display:flex;gap:6px;align-items:center;'
    + 'padding:6px 8px;border-radius:999px;background:rgba(13,11,18,.92);border:1px solid rgba(139,92,246,.5);'
    + 'font:12px "JetBrains Mono",monospace;color:#e9e2f5';
  const select = document.createElement('select');
  select.style.cssText = 'background:transparent;color:inherit;border:0;font:inherit;max-width:240px';
  for (const v of VARIANTS) {
    const o = document.createElement('option');
    o.value = v.id;
    o.textContent = `${v.number} · ${v.name}`;
    o.style.color = '#000';
    if (v === chosen || (!chosen && v.id === 'originale-b')) o.selected = true;
    select.append(o);
  }
  const go = (delta) => {
    const i = (select.selectedIndex + delta + VARIANTS.length) % VARIANTS.length;
    params.set('brain', VARIANTS[i].id);
    location.search = params.toString();
  };
  select.addEventListener('change', () => go(0));
  const button = (text, delta) => {
    const b = document.createElement('button');
    b.textContent = text;
    b.style.cssText = 'background:none;border:0;color:inherit;cursor:pointer;font:inherit;padding:0 4px';
    b.addEventListener('click', () => go(delta));
    return b;
  };
  const gallery = document.createElement('a');
  gallery.href = `/brain-varianti/${chosen ? `#${chosen.id}` : ''}`;
  gallery.textContent = 'galleria';
  gallery.style.cssText = 'color:#b488f8;margin-left:4px';
  box.append(button('←', -1), select, button('→', 1), gallery);
  document.body.append(box);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', picker);
else picker();
