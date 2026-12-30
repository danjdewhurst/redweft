import { flushSync } from 'react-dom';
import { createRoot, hydrateRoot } from 'react-dom/client';

export function reactWidget(view) {
  return (root, props, signal, mode) => {
    const element = view(props);
    if (mode === 'only') {
      // The island restores focus as mount returns. Only force a synchronous
      // commit if this replacement would remove a focused fallback.
      const focused = root.contains(document.activeElement);
      root.replaceChildren();
      const app = createRoot(root);
      if (focused) flushSync(() => app.render(element));
      else app.render(element);
      return () => app.unmount();
    }
    const app = hydrateRoot(root, element);
    return () => app.unmount();
  };
}
