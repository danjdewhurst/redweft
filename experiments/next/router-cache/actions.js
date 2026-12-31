// A script-free POST follows the server's 303. The enhanced form reads
// the current account after the write settles, even if the reply was lost.
function enhance() {
  const button = document.querySelector('nav button');
  const notes = document.querySelector('header input');
  let changingAccount = false;
  let away = false;
  function refresh(preserveVisit = false) {
    if (changingAccount || away) return;
    button.setAttribute('aria-busy', 'true');
    document.dispatchEvent(new CustomEvent('redweft:refresh', { detail: { preserveVisit } }));
  }
  function clearAccount() {
    document.dispatchEvent(new Event('redweft:suspend'));
    notes.value = '';
    notes.disabled = true;
    document.body.inert = true;
    document.querySelector('main').replaceChildren();
  }
  button.hidden = false;
  button.addEventListener('click', () => refresh());
  document.addEventListener('redweft:after-swap', () => {
    notes.disabled = false;
    document.body.inert = false;
    button.setAttribute('aria-busy', 'false');
  });
  document.addEventListener('submit', async event => {
    const form = event.target;
    if (!form.matches('main form[method=post]')) return;
    event.preventDefault();
    if (changingAccount || away) return;
    const action = form.action;
    const session = form.hasAttribute('data-session');
    if (session) {
      changingAccount = true;
      clearAccount();
    }
    try {
      await fetch(action, {
        method: 'POST', mode: 'same-origin', redirect: 'manual', signal: AbortSignal.timeout(10_000),
      });
    } catch {
      // Never repeat an uncertain POST.
    }
    // A late edit must invalidate any newer read, but cannot resume a
    // pending account switch. Its eventual read will include that edit.
    if (session) changingAccount = false;
    refresh(!session);
  });
  addEventListener('pagehide', () => {
    away = true;
    clearAccount();
  });
  addEventListener('pageshow', event => {
    away = false;
    if (event.persisted) refresh();
  });
}

if (window.navigation?.currentEntry && window.AbortSignal?.timeout && AbortSignal.any) enhance();
