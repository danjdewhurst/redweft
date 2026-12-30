// This shell is also used on a lightweight opening-hours page.
const events = ['redweft:after-swap', 'redweft:modal-open'];
const widget = path => attempt => import(attempt ? path + '?retry=' + attempt : path);
async function enter() {
  if (!document.querySelector('[data-redweft-island]')) return;
  for (const event of events) document.removeEventListener(event, enter);
  const { watchIslands } = await import('./islands.js');
  watchIslands(new Map([
    ['react', widget('./react.js')],
    ['vue', widget('./vue.js')],
    ['svelte', widget('./svelte.js')],
  ]));
}
for (const event of events) document.addEventListener(event, enter);
enter();
