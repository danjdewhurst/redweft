// Only trusted entries can choose a fresh URL after a failed import.
const widget = path => attempt => import(attempt ? path + '?retry=' + attempt : path);
const events = ['redweft:after-swap', 'redweft:modal-open'];
const registry = new Map([
  ['ink', widget('./ink.js')],
  ['idle', widget('./idle.js')],
  ['media', widget('./media.js')],
  ['visible', widget('./visible.js')],
  ['proof', widget('./proof.js')],
]);

// Proof notes shares the navigation shell. A visit that starts there
// needs the island runtime only after arriving on the order page.
async function enter() {
  if (!document.querySelector('[data-redweft-island]')) return;
  for (const event of events) document.removeEventListener(event, enter);
  const { watchIslands } = await import('./islands.js');
  watchIslands(registry);
}
for (const event of events) document.addEventListener(event, enter);
enter();
