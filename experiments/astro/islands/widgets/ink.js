export function mount(root, { ink, label, sheets }, signal) {
  const form = root.querySelector('form');
  if (form.dataset.ink !== ink || form.querySelector('span').textContent !== label) {
    throw new Error('Unexpected ink');
  }
  const count = form.querySelector('output');
  form.addEventListener('submit', event => {
    event.preventDefault();
    count.value = String(++sheets);
  }, { signal });
  form.dataset.live = ink;
  document.dispatchEvent(new CustomEvent('ink:mount', { detail: ink }));
  return () => document.dispatchEvent(new CustomEvent('ink:dispose', { detail: ink }));
}
