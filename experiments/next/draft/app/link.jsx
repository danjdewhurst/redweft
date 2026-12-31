'use client';

import Link from 'next/link';
import { useEffect, version } from 'react';

export function RecheckHistory() {
  useEffect(() => {
    document.documentElement.dataset.clientReact = version;
    // The home page can restore a private Flight result on Forward. Keep
    // this listener in the shared layout even after leaving the article.
    const hide = () => { document.documentElement.hidden = true; };
    const reload = event => {
      if (event.type === 'pageshow' && !event.persisted) return;
      event.stopImmediatePropagation();
      hide();
      location.reload();
    };
    addEventListener('pagehide', hide);
    addEventListener('pageshow', reload);
    addEventListener('popstate', reload, true);
    return () => {
      removeEventListener('pagehide', hide);
      removeEventListener('pageshow', reload);
      removeEventListener('popstate', reload, true);
    };
  }, []);
  return null;
}

export default function Visit({ href, children, preview = false }) {
  if (preview) return <a href={href}>{children}</a>;
  return <Link href={href} prefetch={false}>{children}</Link>;
}
