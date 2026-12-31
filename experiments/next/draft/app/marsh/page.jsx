import { readFileSync } from 'node:fs';
import { draftMode } from 'next/headers';
import { canRead } from '../session';
import View from '../view';
import published from '../../published.json';

export default async function Note() {
  if ((await draftMode()).isEnabled && await canRead()) {
    const proof = JSON.parse(readFileSync('proof.json', 'utf8'));
    return <View note={proof} preview />;
  }
  return <View note={published} />;
}
