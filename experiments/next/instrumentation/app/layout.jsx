import './gauge.css';

export const metadata = { title: 'Bell Weir' };

export default function Layout({ children }) {
  return <html lang="en"><head><link rel="icon" href="data:," /></head><body>
    <main><header>Bell Weir <span>Gauge 07</span></header>{children}</main>
  </body></html>;
}
