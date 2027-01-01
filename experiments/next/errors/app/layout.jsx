import Link from 'next/link';
import { fail } from '../facts';
import './book.css';

export const metadata = { title: 'Mooring book', icons: { icon: 'data:,' } };

export default function Layout({ children }) {
  fail('root-broken');
  return <html lang="en"><body>
    <header><strong>Mooring book</strong><label>Notes <input autoComplete="off" /></label></header>
    <nav aria-label="Book">{[['/', 'Start'], ['/berths/7/', 'Berth 7'], ['/berths/12/', 'Berth 12'], ['/berths/99/', 'Berth 99'], ['/yard/', 'Yard'], ['/tides/', 'Tides'], ['/nowhere/', 'Nowhere']]
      .map(([href, text]) => <Link key={href} href={href} prefetch={false}>{text}</Link>)}</nav>
    <main>{children}</main>
  </body></html>;
}
