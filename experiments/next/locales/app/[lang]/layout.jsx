import { version } from 'react';
import { notFound } from 'next/navigation';
import { languages } from '../../languages';

export const generateStaticParams = () => languages.map(lang => ({ lang }));
export const metadata = { icons: { icon: 'data:,' } };

export default async function Layout({ children, params }) {
  const { lang } = await params;
  if (!languages.includes(lang)) notFound();
  return <html lang={lang} data-react={version}>
    <head><link rel="stylesheet" href="/journal.css" /></head>
    <body>{children}</body>
  </html>;
}
