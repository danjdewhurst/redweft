import { version } from 'react';
import './desk.css';

export const metadata = { title: 'Issue desk', icons: { icon: 'data:,' } };

export default function Layout({ children }) {
  return (
    <html lang="en" data-server-react={version}>
      <body>
        <header><strong>Issue desk</strong><span>Fieldwork</span></header>
        <main>{children}</main>
      </body>
    </html>
  );
}
