export function mount(root, { ink, label }, signal) {
  const form = document.createElement('form');
  const title = document.createElement('span');
  const button = document.createElement('button');
  form.action = '/guide/';
  form.dataset.ink = ink;
  form.dataset.live = ink;
  title.textContent = label;
  button.setAttribute('aria-pressed', 'false');
  button.textContent = 'Add';
  form.addEventListener('submit', event => {
    event.preventDefault();
    const selected = button.getAttribute('aria-pressed') === 'false';
    button.setAttribute('aria-pressed', String(selected));
    button.textContent = selected ? 'Added' : 'Add';
  }, { signal });
  form.append(title, button);
  root.replaceChildren(form);
  document.dispatchEvent(new CustomEvent('ink:mount', { detail: ink }));
  return () => document.dispatchEvent(new CustomEvent('ink:dispose', { detail: ink }));
}
