import Link from 'next/link';
import '../house.css';

export default function App({ Component, pageProps }) {
  return <>
    <header><strong>Fern house</strong><label>Notes <input autoComplete="off" /></label></header>
    <nav>
      <Link href="/" prefetch={false}>Start</Link> <Link href="/beds/north/" prefetch={false}>North bed</Link>
      {' '}<Link href="/visit/?day=friday" prefetch={false}>Visit</Link>
    </nav>
    <main><Component {...pageProps} /></main>
  </>;
}
