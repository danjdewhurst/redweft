// Both pages use the same controls. Only the transport differs.
/** @typedef {{ expected: string, caption: string, featured: boolean }} Edit */
/** @typedef {{ slug: string, revision: string, caption: string, featured: boolean }} Saved */
/** @param {(input: Edit) => Promise<{data: Saved} | {error: string, field?: string, conflict?: boolean}>} save */
export function connect(save) {
  const form = document.forms[0];
  const caption = /** @type {HTMLInputElement} */ (form.elements.namedItem('caption'));
  const featured = /** @type {HTMLInputElement} */ (form.elements.namedItem('featured'));
  const expected = /** @type {HTMLInputElement} */ (form.elements.namedItem('expected'));
  const controls = form.querySelector('fieldset');
  const button = form.querySelector('button');
  const alert = document.querySelector('[role=alert]');
  const status = document.querySelector('[role=status]');
  const recovery = document.getElementById('recovery');
  if (!controls || !button || !alert || !status || !recovery) return;

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (controls.disabled) return;
    controls.disabled = true;
    form.setAttribute('aria-busy', 'true');
    caption.setAttribute('aria-invalid', 'false');
    alert.textContent = '';
    recovery.hidden = true;
    status.textContent = 'Saving…';
    try {
      const result = await save({ expected: expected.value, caption: caption.value, featured: featured.checked });
      if ('data' in result) {
        const saved = result.data;
        expected.value = saved.revision;
        caption.value = saved.caption;
        featured.checked = saved.featured;
        status.textContent = 'Saved “' + saved.caption + '” · ' + (saved.featured ? 'Featured' : 'Standard');
      } else if (result.field === 'caption') {
        caption.setAttribute('aria-invalid', 'true');
        alert.textContent = result.error;
        status.textContent = '';
      } else {
        status.textContent = result.error;
        recovery.hidden = !result.conflict;
      }
    } catch {
      status.textContent = 'No reply. Retry the same edit.';
    } finally {
      controls.disabled = false;
      form.removeAttribute('aria-busy');
      (alert.textContent ? caption : button).focus();
    }
  });
}

const endpoint = document.forms[0].dataset.save;
if (endpoint) connect(async input => {
  const response = await fetch(endpoint, {
    method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
  // Size and origin checks can fail before the JSON handler runs.
  if (!response.ok && !response.headers.get('content-type')?.includes('json')) {
    return { error: 'Could not save the label (HTTP ' + response.status + ').' };
  }
  const body = await response.json();
  return response.ok ? { data: body } : { error: body.message, field: body.field, conflict: response.status === 409 };
});
