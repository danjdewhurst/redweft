import Link from 'next/link';

export default function Open() {
  return <main><div aria-hidden="true" /><h1>Mill Street</h1><p>A two-colour print workshop</p>
    <Link prefetch={false} href="/gate/rewrite/?colour=green">Visit the press room</Link>
  </main>;
}
