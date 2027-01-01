import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { level, note, save } from '../../work';

async function set() {
  'use server';
  save('2');
  after(() => { note('start action ' + level()); throw Error('Bell rope broken'); });
  redirect('/page/ok/');
}

export default function Desk() {
  return <form action={set}><button>Ring twice</button></form>;
}
