'use client';

import { useEffect, useState, useTransition, version } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

export default function Controls() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    document.documentElement.dataset.clientReact = version;
    setReady(true);
  }, []);

  // Prepare just one public print on keyboard intent. Count the cost separately.
  return (
    <>
      <header>
        <strong>Tidemark Press</strong>
        <label>Notes <input autoComplete="off" /></label>
      </header>
      <nav aria-label="Print room">
        <Link prefetch={false} href="/ebb/" onFocus={() => router.prefetch('/ebb/')}>Ebb</Link>
        <Link prefetch={false} href="/flood/">Flood</Link>
        <Link prefetch={false} href="/desk/">Desk</Link>
        <Link prefetch={false} href="/tray/">Tray</Link>
        <button hidden={!ready} aria-busy={pending} onClick={() => start(() => router.refresh())}>Refresh</button>
      </nav>
    </>
  );
}
