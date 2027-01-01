import Head from 'next/head';
import { house } from '../../house.js';

// Nothing is built. The first request waits for the page.
export default function Walk({ name }) {
  return <><Head><title>{name}</title></Head><h1>{name}</h1></>;
}

export const getStaticPaths = () => ({ paths: [], fallback: 'blocking' });
export async function getStaticProps({ params }) {
  const name = (await house('walk ' + params.walk)).walks[params.walk];
  return name ? { props: { name }, revalidate: 60 } : { notFound: true, revalidate: 60 };
}
