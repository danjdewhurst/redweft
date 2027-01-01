import { notFound } from 'next/navigation';
import { find, forecast } from '../../../ports.js';
import Table from '../../../table.jsx';

export const generateMetadata = async ({ params }) => ({ title: find((await params).id)?.name });

export default async ({ params, searchParams }) => {
  const result = forecast((await params).id, (await searchParams).day);
  if (!result) notFound();
  return <Table {...result} />;
};
