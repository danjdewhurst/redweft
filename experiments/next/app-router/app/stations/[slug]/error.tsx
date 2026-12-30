'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export default function GaugeError({ reset }: { reset: () => void }) {
  const path = usePathname();
  return (
    <div role="alert">
      <h1>Station unavailable</h1>
      <button type="button" onClick={reset}>Try again</button>
      <Link href={path}>Reopen station</Link>
    </div>
  );
}
