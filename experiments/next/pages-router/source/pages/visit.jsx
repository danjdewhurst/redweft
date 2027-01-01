import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { house } from '../house.js';

export default function Visit({ day }) {
  const { query } = useRouter();
  return <><Head><title>Visit</title></Head><h1>Visit on {day}</h1><p>The address says {query.day ?? 'nothing'}</p>
    <Link href="/visit/?day=sunday" shallow prefetch={false}>Sunday, shallow</Link> <Link href="/visit/?day=sunday" prefetch={false}>Sunday</Link></>;
}

export async function getServerSideProps({ query }) {
  await house('visit');
  if (query.day === 'monday') return { redirect: { destination: '/visit/?day=friday', permanent: false } };
  if (query.day === 'never') return { notFound: true };
  return { props: { day: String(query.day ?? 'any day') } };
}
