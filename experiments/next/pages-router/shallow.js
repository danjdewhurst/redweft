// Change the address and the text below it. Ask the server for nothing.
addEventListener('click', event => {
  const link = event.target.closest('a[data-shallow]');
  if (!link || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  history.pushState(null, '', link.href);
  show();
}, true);
const show = () => {
  const day = document.querySelector('[data-day]');
  if (day) day.textContent = new URL(location.href).searchParams.get('day') ?? 'nothing';
};
addEventListener('popstate', show);
