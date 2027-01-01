'use client';

import { useActionState, useEffect, useOptimistic, useRef, useState, version } from 'react';
import { useFormStatus } from 'react-dom';

const notices = {
  saved: 'Title saved.',
  unchanged: 'This title is already saved.',
  denied: 'Only editors can change this title.',
  conflict: 'Another editor changed the title. Copy your draft before you review the saved title.',
  uncertain: 'No reply. Check the saved title before retrying.',
};

function Controls({ expected, draft, setDraft, result }) {
  const { pending } = useFormStatus();
  const invalid = !pending && result === 'invalid';
  const controls = useRef(null);
  useEffect(() => {
    // A result can arrive before React re-enables the fieldset.
    if (!pending && result && document.activeElement === document.body) {
      controls.current.querySelector(result === 'invalid' ? '#title' : 'button').focus();
    }
  }, [pending, result]);
  return (
    <>
      <fieldset ref={controls} aria-busy={pending} disabled={pending}>
        <input type="hidden" name="expected-title" value={expected} />
        <label htmlFor="title">Issue title</label>
        <input id="title" name="title" value={draft} onChange={event => setDraft(event.target.value)}
          aria-invalid={invalid} aria-describedby="title-error" autoFocus={invalid} />
        <p id="title-error" role="alert">{invalid && 'Use 1 to 160 UTF-8 bytes after trimming spaces.'}</p>
        <button type="submit" aria-describedby="status" autoFocus={!!result && !invalid}>Save title</button>
      </fieldset>
      <p id="status" role="status" data-result={pending ? 'pending' : result}>
        {pending ? 'Saving…' : notices[result]}
      </p>
    </>
  );
}

export default function Editor({ title, saveAction }) {
  // Keep the bound Server Action for document submissions. Once mounted,
  // a client action can show the draft and handle a lost response.
  const [documentResult, submit] = useActionState(saveAction, null, '/');
  const [state, setState] = useState(documentResult ?? { title, draft: title, expected: title });
  const [draft, setDraft] = useState(state.draft);
  const [preview, show] = useOptimistic(state.title);
  const [ready, setReady] = useState(false);
  const saving = useRef(false);
  useEffect(() => setReady(true), []);
  function guard(event) {
    if (saving.current || event.currentTarget.querySelector('fieldset').disabled) event.preventDefault();
    else saving.current = true;
  }
  async function enhance(data) {
    show(data.get('title'));
    try {
      const response = await saveAction(null, data);
      setState(response);
      setDraft(response.draft);
    } catch {
      setState({ ...state, draft, result: 'uncertain' });
    } finally {
      saving.current = false;
    }
  }
  return (
    <>
      <form id="edit" action={ready ? enhance : submit} onSubmit={ready ? guard : undefined}
        data-ready={ready ? version : undefined}>
        <p className="number">Issue #1 · Open</p>
        <h1>{preview}</h1>
        <Controls expected={state.expected} draft={draft} setDraft={setDraft} result={state.result} />
      </form>
      <nav><a href="/">Review saved title</a><a href="/issues/">All issues</a></nav>
    </>
  );
}
