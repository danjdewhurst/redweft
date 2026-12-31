import React from 'react';

export const metadata = { title: 'Reed Lock · Canal log' };
export default function Layout({ children }) {
  return <html lang="en" data-react={React.version}>
    <head><link rel="stylesheet" href="/lock.css" /></head>
    <body><main>{children}</main></body>
  </html>;
}
