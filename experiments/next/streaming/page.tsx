import Link from 'next/link';

export default function Catalogue() {
  return (
    <>
      <h1>Print catalogue</h1>
      <nav><Link href="/series/" prefetch={false}>Open series</Link></nav>
    </>
  );
}
