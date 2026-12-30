'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
import { observePanel } from '../../client';
import { edition, type Result, type Station } from '../../shared';

type Props = {
  station: Station;
  submitAction: (previous: Result | null, form: FormData) => Promise<Result>;
  saveAction: (slug: string, revision: number, title: string) => Promise<Result>;
};

const messages: Record<Result, string> = {
  saved: 'Record saved.',
  unchanged: 'This title is already saved.',
  forbidden: 'Only editors can rename stations.',
  invalid: 'Enter a single line of 1 to 64 characters for the station title.',
  conflict: 'The station changed. Refresh and check the title before saving.',
};

export default function Editor({ station, submitAction, saveAction }: Props) {
  const { slug, title, revision } = station;
  const [draft, setDraft] = useState(title);
  const [outcome, setOutcome] = useState<Result | null>(null);
  const [result, action, submitting] = useActionState(submitAction, null, '/stations/' + slug);
  const [saving, start] = useTransition();
  const pending = submitting || saving;
  const status = outcome ?? result;
  useEffect(() => observePanel(slug), [slug]);
  return (
    <form action={action} aria-busy={pending} onSubmit={() => setOutcome(null)}>
      <p>{edition(revision)}</p>
      <label>Station title<input name="title" value={draft} onChange={event => setDraft(event.target.value)} /></label>
      <div>
        <button disabled={pending}>Save and reopen</button>
        <button type="button" disabled={pending}
          onClick={() => start(async () => setOutcome(await saveAction(slug, revision, draft)))}>
          Save in place
        </button>
      </div>
      <output data-result={status ?? undefined}>{pending ? 'Saving…' : status && messages[status]}</output>
    </form>
  );
}
