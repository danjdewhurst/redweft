import { version } from 'react';
import Link from 'next/link';
import { description, origin } from './data';
import './index.css';

export const metadata = {
  metadataBase: new URL(origin),
  title: { default: 'Light Index', template: '%s · Light Index' },
  description,
};

export default function Layout({ children }) {
  return <html lang="en-GB" data-server-react={version}><body>
    <header><Link href="/">Light Index</Link><Link href="/prints/">Collection</Link></header>
    <main>{children}</main>
  </body></html>;
}
