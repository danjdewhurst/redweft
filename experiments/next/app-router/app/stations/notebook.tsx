'use client';

import { useEffect, useState, version } from 'react';
import { useRouter } from 'next/navigation';
import { observePanel } from '../client';

export default function Notebook() {
  const router = useRouter();
  const [note, setNote] = useState('');
  useEffect(() => observePanel('notebook'), []);
  return (
    <section aria-label="Notebook" data-client-react={version}>
      <label>Field notes<input value={note} onChange={event => setNote(event.target.value)} /></label>
      <button type="button" onClick={() => router.refresh()}>Refresh</button>
    </section>
  );
}
