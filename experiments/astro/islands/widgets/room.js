const registry = new Map([
  ['ink', () => import('./ink.js')],
  ['idle', () => import('./idle.js')],
  ['media', () => import('./media.js')],
  ['visible', () => import('./visible.js')],
  ['proof', () => import('./proof.js')],
]);

// Proof notes shares the navigation shell. A visit that starts there
// needs the island runtime only after arriving on the order page.
async function enter() {
  if (!document.querySelector('[data-redweft-island]')) return;
  document.removeEventListener('redweft:after-swap', enter);
  const { watchIslands } = await import('./islands.js');
  watchIslands(registry);
}
document.addEventListener('redweft:after-swap', enter);
enter();
