import { type ReactNode, version } from 'react';
import Notes from './notes';
import './studies.css';

export const metadata = {
  title: 'Tidal studies · Tidemark Press',
  icons: { icon: 'data:,' },
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-server-react={version}>
      <body>
        <header>
          <strong>Tidemark Press</strong>
          <Notes />
        </header>
        <main aria-label="Tidal studies">{children}</main>
      </body>
    </html>
  );
}
