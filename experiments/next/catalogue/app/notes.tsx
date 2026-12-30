'use client';

import { useEffect, useRef, version } from 'react';
import { version as domVersion } from 'react-dom';

export default function Notes() {
  const notes = useRef<HTMLInputElement>(null);
  // Wait for hydration before exercising Link. The App Router can bundle
  // a different React runtime from the versions installed by npm.
  useEffect(() => {
    notes.current!.dataset.clientReact = version;
    notes.current!.dataset.clientDom = domVersion;
  }, []);
  return <label>Notes <input ref={notes} type="text" autoComplete="off" /></label>;
}
