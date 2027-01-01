// Change the address and the text below it. Ask the server for nothing.
addEventListener('click', event => {
  const link = event.target.closest('a[data-shallow]');
  if (!link || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  // Redweft's router follows a replaced address. So add an entry for this page, then change its address.
  history.pushState(null, '', location.href);
  history.replaceState(null, '', link.href);
  show();
}, true);
const show = () => {
  const day = document.querySelector('[data-day]');
  if (day) day.textContent = new URL(location.href).searchParams.get('day') ?? 'nothing';
};
addEventListener('popstate', show);
