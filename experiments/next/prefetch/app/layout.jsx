import { version } from 'react';

export const metadata = { title: 'Wick Ferry', icons: { icon: 'data:,' } };

export default function Layout({ children }) {
  return <html lang="en" data-react={version}><head><link rel="stylesheet" href="/departures.css" /></head>
    <body><main><header>Wick Ferry</header>{children}</main></body></html>;
}
