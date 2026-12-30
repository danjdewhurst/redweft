export function announce(code) {
  const send = type => document.dispatchEvent(new CustomEvent('studio:' + type, { detail: code }));
  send('mount');
  return () => send('dispose');
}
