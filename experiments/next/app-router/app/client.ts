import 'client-only';

export function observePanel(panel: string) {
  const announce = (state: string) => {
    window.dispatchEvent(new CustomEvent('station-panel', { detail: { panel, state } }));
  };
  announce('mounted');
  return () => announce('removed');
}
