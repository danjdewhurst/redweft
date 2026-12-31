'use client';

export default function loader({ src, width, quality }) {
  const name = src.endsWith('/terns.png') ? 'terns' : 'coast';
  return '/plates/' + name + '-' + width + '-' + quality + '.webp';
}
