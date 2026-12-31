import Image from './card';
import { find } from '../../data';

export { generateImageMetadata } from './card';

// Cache the rendered bytes. Reading the SVG on this static image route
// outside a cache scope raises DYNAMIC_SERVER_USAGE in this configuration.
async function png(slug) {
  'use cache';
  const response = await Image({ params: { slug } });
  return new Uint8Array(await response.arrayBuffer());
}

export default async function CachedImage({ params }) {
  const { slug } = await params;
  if (!find(slug)) return new Response(null, { status: 404 });
  return new Response(await png(slug), { headers: { 'Content-Type': 'image/png' } });
}
