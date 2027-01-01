import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import Frame from '../../Frame';
import Seal from '../../Seal';
import { notes } from '../../notes.mjs';

export default async function Page({ params }) {
  await connection();
  const { id } = await params, note = (await notes()).find(row => row.id === id);
  if (!note) notFound();
  return <Frame title={note.title}><Seal /><p>{note.body}</p></Frame>;
}
