import { hydrate, mount, unmount } from 'svelte';

export function svelteWidget(component) {
  return (root, props, signal, mode) => {
    if (mode === 'only') root.replaceChildren();
    const start = mode === 'only' ? mount : hydrate;
    const app = start(component, { target: root, props });
    return () => { void unmount(app); };
  };
}
