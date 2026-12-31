// A script-free POST follows the server's 303. The enhanced form waits for
// that same successful write before invalidating this document's visits.
function enhance() {
  const button = document.querySelector('nav button');
  const notes = document.querySelector('header input');
  function invalidate() {
    document.dispatchEvent(new Event('redweft:invalidate'));
  }
  function refresh() {
    button.setAttribute('aria-busy', 'true');
    document.dispatchEvent(new Event('redweft:refresh'));
  }
  function clearAccount() {
    invalidate();
    notes.value = '';
    notes.disabled = true;
    document.body.inert = true;
    document.querySelector('main').replaceChildren();
  }
  button.hidden = false;
  button.addEventListener('click', refresh);
  document.addEventListener('redweft:after-swap', () => {
    notes.disabled = false;
    document.body.inert = false;
    button.setAttribute('aria-busy', 'false');
  });
  document.addEventListener('submit', async event => {
    const form = event.target;
    if (!form.matches('main form[method=post]')) return;
    event.preventDefault();
    const action = form.action;
    if (form.hasAttribute('data-session')) {
      clearAccount();
      // Back or Forward can still start a new visit while the POST is pending.
      document.addEventListener('redweft:before-swap', invalidate);
    }
    try {
      const reply = await fetch(action, {
        method: 'POST', mode: 'same-origin', redirect: 'manual', signal: AbortSignal.timeout(10_000),
      });
      if (reply.type !== 'opaqueredirect') return location.reload();
      if (form.hasAttribute('data-session')) document.removeEventListener('redweft:before-swap', invalidate);
      refresh();
    } catch {
      // Resolve an uncertain write with a read. Never repeat the POST.
      location.reload();
    }
  });
  addEventListener('pagehide', () => {
    document.removeEventListener('redweft:before-swap', invalidate);
    clearAccount();
  });
  addEventListener('pageshow', event => { if (event.persisted) refresh(); });
}

if (window.navigation?.currentEntry && window.AbortSignal?.timeout && AbortSignal.any) enhance();
