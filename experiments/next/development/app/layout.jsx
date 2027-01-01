import './yard.css';

export const metadata = { title: 'Clay Yard', icons: { icon: 'data:,' } };

export default function Layout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}
