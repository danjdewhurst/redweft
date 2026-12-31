import { version } from 'react';
import { RecheckHistory } from './link';
import './studies.css';
import './press.css';

export const metadata = { title: 'Field notes · Tidemark Press', icons: { icon: 'data:,' } };

export default function Layout({ children }) {
  return (
    <html lang="en" data-server-react={version}>
      <body>
        {process.env.STUDIES_EXPORT !== '1' && <RecheckHistory />}
        <header><strong>Tidemark Press</strong><span>Estuary series</span></header>
        <main>{children}</main>
      </body>
    </html>
  );
}
