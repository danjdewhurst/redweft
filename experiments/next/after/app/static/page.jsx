import { after } from 'next/server';
import { job } from '../../work';

export const revalidate = 4;

export default function Static() {
  after(() => job('static', 10));
  return <h1>Bell times</h1>;
}
