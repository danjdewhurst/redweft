// A script-free POST follows the server's 303. The enhanced form waits for
// that same successful write before invalidating this document's visits.
function enhance() {
  const button = document.querySelector('nav button');
  function refresh() {
    button.setAttribute('aria-busy', 'true');
    document.dispatchEvent(new Event('redweft:refresh'));
  }
  function clearAccount() {
    document.querySelector('header input').value = '';
    document.querySelector('main').replaceChildren();
  }
  button.hidden = false;
  button.addEventListener('click', refresh);
  document.addEventListener('redweft:after-swap', () => button.setAttribute('aria-busy', 'false'));
  document.addEventListener('submit', async event => {
    const form = event.target;
    if (!form.matches('main form[method=post]')) return;
    event.preventDefault();
    const action = form.action;
    if (form.hasAttribute('data-session')) clearAccount();
    try {
      const reply = await fetch(action, { method: 'POST', mode: 'same-origin', redirect: 'manual' });
      if (reply.type !== 'opaqueredirect') return location.reload();
      refresh();
    } catch {
      // Resolve an uncertain write with a read. Never repeat the POST.
      location.reload();
    }
  });
  addEventListener('pagehide', clearAccount);
  addEventListener('pageshow', event => { if (event.persisted) refresh(); });
}

if (window.navigation?.currentEntry && window.AbortSignal?.timeout && AbortSignal.any) enhance();
