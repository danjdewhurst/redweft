import { prints } from '../../data';

export function generateStaticParams() {
  return prints.map(({ slug }) => ({ slug }));
}

export default function Layout({ children }) {
  return children;
}
