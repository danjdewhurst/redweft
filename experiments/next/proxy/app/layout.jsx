import { version } from 'react';

export const metadata = { title: 'Mill Street · Press room', icons: { icon: 'data:,' } };

export default function Layout({ children }) {
  return <html lang="en" data-react={version}><head><link rel="stylesheet" href="/press.css" /></head><body>{children}</body></html>;
}
