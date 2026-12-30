import { createApp, createSSRApp } from 'vue';

export function vueWidget(view) {
  return (root, props, signal, mode) => {
    const factory = mode === 'only' ? createApp : createSSRApp;
    const app = factory({ render: () => view(props) });
    app.mount(root);
    return () => app.unmount();
  };
}
