import { find, ports } from '../../../ports.js';
import Table from '../../../table.jsx';

export const dynamicParams = false;
export const generateStaticParams = () => ports.map(({ id }) => ({ id }));
export const generateMetadata = async ({ params }) => ({ title: find((await params).id).name });

export default async ({ params }) => {
  const port = find((await params).id);
  return <Table port={port} tides={port.tides} />;
};
