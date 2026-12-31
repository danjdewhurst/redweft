import { version } from 'react';

export const metadata = { title: 'Print routing', icons: { icon: 'data:,' } };

export default function Layout({ children }) {
  return <html lang="en" data-react={version}><body>{children}</body></html>;
}
