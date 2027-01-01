import { after } from 'next/server';
import { job, note } from '../../../work';

export const maxDuration = 1;

export async function GET(request, { params }) {
  const { mode } = await params;
  if (mode === 'failing') {
    after(() => { note('start failing'); throw Error('Bell rope broken'); });
    after(() => job('next'));
  } else if (mode === 'two') {
    after(() => job('first'));
    after(() => job('second', 100));
  } else after(() => job(mode, mode === 'long' ? 2500 : 400));
  if (mode === 'broken') throw Error('Bell tower closed');
  return Response.json({ mode });
}
