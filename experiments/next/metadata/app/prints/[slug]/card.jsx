import { readFile } from 'node:fs/promises';
import { ImageResponse } from 'next/og';
import { find } from '../../data';

export const size = { width: 1200, height: 630 };

export async function generateImageMetadata({ params }) {
  const print = find((await params).slug);
  return print ? [{ id: 'card.png', alt: print.alt, size, contentType: 'image/png' }] : [];
}

export default async function Image({ params }) {
  const print = find((await params).slug);
  if (!print) return new Response(null, { status: 404 });
  if (typeof print.ink !== 'string' || !/^[a-f0-9]{6}$/i.test(print.ink)) throw Error('Invalid print ink');
  const source = await readFile(print.evening ? 'art/blue.svg' : 'art/amber.svg', 'utf8');
  const svg = Buffer.from(source.replaceAll('currentColor', '#' + print.ink));
  return new ImageResponse(<img width={size.width} height={size.height}
    src={'data:image/svg+xml;base64,' + svg.toString('base64')} />, size);
}
