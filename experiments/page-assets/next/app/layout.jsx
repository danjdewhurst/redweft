import '../assets/base.css';
import '../assets/theme.css';

export const metadata = { title: 'Field guide' };

export default function Layout({ children }) {
  return <html lang="en"><body><main>
    <header><strong>Alder &amp; Reed</strong><a href="/atlas/archive/">Archive</a></header>
    <div className="line">{children}</div>
  </main></body></html>;
}
