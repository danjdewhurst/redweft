import { type ReactNode, version } from 'react';
import Link from 'next/link';
import './log.css';

export const metadata = { title: 'Estuary log', icons: { icon: 'data:,' } };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-server-react={version}>
      <body>
        <header><Link href="/">Estuary log</Link><span>North inlet</span></header>
        <main>{children}</main>
      </body>
    </html>
  );
}
