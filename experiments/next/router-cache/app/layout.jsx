import { version } from 'react';
import Controls from './controls';
import './studies.css';
import './studio.css';

export const metadata = { title: 'Print room · Tidemark Press', icons: { icon: 'data:,' } };

export default function Layout({ children }) {
  return (
    <html lang="en" data-server-react={version}>
      <body>
        <Controls />
        {children}
      </body>
    </html>
  );
}
