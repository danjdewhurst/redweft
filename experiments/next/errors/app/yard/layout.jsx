import { connection } from 'next/server';
import { fail } from '../../facts';

export default async function Layout({ children }) {
  await connection();
  fail('broken');
  return <section aria-label="Yard">{children}</section>;
}
