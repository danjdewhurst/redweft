import Link from 'next/link';
import './drawer.css';

export const metadata = { title: { default: 'Seed drawer', template: '%s · Seed drawer' }, icons: { icon: 'data:,' } };

export default function Layout({ children }) {
  return <html lang="en"><body>
    <header><strong>Seed drawer</strong><label>Notes <input autoComplete="off" /></label></header>
    <nav aria-label="Drawer"><Link href="/" prefetch={false}>Start</Link> <Link href="/seeds/" prefetch={false}>All seeds</Link> <Link href="/seeds/poppy/" prefetch={false}>Seed of the week</Link></nav>
    {children}
  </body></html>;
}
