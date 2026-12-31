import { version } from 'react';

export const metadata = { title: 'Quay Press', icons: { icon: 'data:,' } };

export default function Layout({ children }) {
  return <html lang="en" data-server-react={version}>
    <head><link rel="stylesheet" href="/proof.css" /></head>
    <body><main>{children}</main></body>
  </html>;
}
