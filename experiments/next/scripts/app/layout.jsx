import Script from 'next/script';
import { Notes } from './station';

export const metadata = { title: 'Harbour lights', icons: { icon: 'data:,' } };

export default function Layout({ children }) {
  return (
    <html lang="en">
      <head><link rel="stylesheet" href="/guide.css" /></head>
      <body>
        <Script id="base" src="/signals/base.js" strategy="beforeInteractive" />
        <Script id="key" src="/signals/key.js" strategy="beforeInteractive" />
        <Script id="worker" src="/signals/worker.js" strategy="worker" />
        <header>
          <strong>Harbour lights</strong>
          <label>Notes <input autoComplete="off" /></label>
          <Notes />
        </header>
        {children}
      </body>
    </html>
  );
}
