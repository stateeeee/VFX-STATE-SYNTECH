/*
 * Registro automatico: ogni file "NN-nome.js" in questa cartella che esporta
 * `default defineVariant({...})` entra nella galleria, in ordine di numero.
 * Nessun file da modificare a mano quando si aggiunge una variante.
 */
const modules = import.meta.glob('./[0-9][0-9]*.js', { eager: true });

export const VARIANTS = Object.keys(modules)
  .sort()
  .map((path) => {
    const variant = modules[path].default;
    const number = path.match(/\.\/(\d+)/)[1];
    return { ...variant, number, file: path.slice(2) };
  })
  .filter((variant) => typeof variant.mount === 'function');
