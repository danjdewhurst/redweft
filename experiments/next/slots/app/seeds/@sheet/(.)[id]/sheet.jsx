'use client';
import { useRouter } from 'next/navigation';
import { useLayoutEffect, useRef } from 'react';

// The dialog gives the focus back when it closes, also when Back removes it.
export function Sheet({ children }) {
  const ref = useRef(null), router = useRouter();
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} aria-label="Seed" onClose={() => router.back()}>{children}<button onClick={() => ref.current.close()}>Close</button></dialog>;
}
