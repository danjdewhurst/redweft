// A script-free POST follows the server's 303. The enhanced form waits for
// that same successful write before invalidating this document's visits.
function enhance() {
  const button = document.querySelector('nav button');
  const notes = document.querySelector('header input');
  let lastWrite = 0;
  function refresh() {
    button.setAttribute('aria-busy', 'true');
    document.dispatchEvent(new Event('redweft:refresh'));
  }
  function clearAccount() {
    document.dispatchEvent(new Event('redweft:suspend'));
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
    const write = ++lastWrite;
    const action = form.action;
    if (form.hasAttribute('data-session')) clearAccount();
    try {
      const reply = await fetch(action, {
        method: 'POST', mode: 'same-origin', redirect: 'manual', signal: AbortSignal.timeout(10_000),
      });
      // An earlier caption edit must not resume a later account switch.
      if (write !== lastWrite) return;
      if (reply.type !== 'opaqueredirect') return location.reload();
      refresh();
    } catch {
      // Resolve an uncertain write with a read. Never repeat the POST.
      if (write === lastWrite) location.reload();
    }
  });
  addEventListener('pagehide', () => {
    lastWrite++;
    clearAccount();
  });
  addEventListener('pageshow', event => { if (event.persisted) refresh(); });
}

if (window.navigation?.currentEntry && window.AbortSignal?.timeout && AbortSignal.any) enhance();
