import Head from 'next/head';
import { useRouter } from 'next/router';
import { house } from '../../house.js';

// One path is built. Another one gets a loading page first.
export default function Fern({ name }) {
  if (useRouter().isFallback) return <h1>Looking for the fern</h1>;
  return <><Head><title>{name}</title></Head><h1>{name}</h1></>;
}

export const getStaticPaths = () => ({ paths: [{ params: { fern: 'royal' } }], fallback: true });
export async function getStaticProps({ params }) {
  const name = (await house('fern ' + params.fern)).ferns[params.fern];
  return name ? { props: { name }, revalidate: 2 } : { notFound: true, revalidate: 2 };
}
