import { watchScripts } from './loader.js';

const mark = detail => dispatchEvent(new CustomEvent('lights', { detail }));

function events(id, ready) {
  return {
    onLoad: () => mark('load:' + id),
    onError: () => mark('error:' + id),
    onReady(node, signal) {
      mark('ready:' + id);
      ready?.(node, signal);
    },
  };
}

const handlers = new Map();
for (const id of ['base', 'key']) handlers.set(id, { onError: () => mark('error:' + id) });
for (const id of ['notes', 'lens', 'idle']) handlers.set(id, events(id));
for (const id of ['seal', 'seal-north', 'seal-south']) {
  handlers.set(id, { ...events(id), inline: () => mark('run:' + id) });
}
for (const id of ['north', 'south']) {
  handlers.set(id, events(id, (node, signal) => {
    if (typeof window.lights?.[id] !== 'function') return;
    const button = node.closest('main').querySelector('button');
    button.addEventListener('click', () => window.lights[id](button), { signal });
    button.hidden = false;
  }));
}
await watchScripts(handlers);
await import('./navigation.js');
mark('navigation');
