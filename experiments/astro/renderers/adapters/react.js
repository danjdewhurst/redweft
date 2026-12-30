import { createRoot, hydrateRoot } from 'react-dom/client';

export function reactWidget(view) {
  return (root, props, signal, mode) => {
    const element = view(props);
    if (mode === 'only') {
      root.replaceChildren();
      const app = createRoot(root);
      app.render(element);
      return () => app.unmount();
    }
    const app = hydrateRoot(root, element);
    return () => app.unmount();
  };
}
