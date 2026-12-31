import { Journal, metadataFor } from '../journal';

export async function generateMetadata({ params }) {
  return metadataFor((await params).lang, '/');
}

export default async function Guide({ params }) {
  return <Journal lang={(await params).lang} />;
}
