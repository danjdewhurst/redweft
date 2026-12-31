'use client';

import Link from 'next/link';
import { useEffect, useState, version } from 'react';

// A static guide only learns the query at hydration. Report that point to
// the keyboard test so it can distinguish Link from a document navigation.
export function Language({ lang, href, children }) {
  const [search, setSearch] = useState(null);
  useEffect(() => { setSearch(location.search); }, [href]);
  const target = search === null ? href : href.split('?')[0] + search;
  return <Link data-react={search === null ? undefined : version} lang={lang} hrefLang={lang} href={target}>{children}</Link>;
}
