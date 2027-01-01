import { connection } from 'next/server';
import Frame from './Frame';
import Seal from './Seal';
import { notes } from './notes.mjs';

export default async function Page() {
  await connection();
  return <Frame title="Kiln notes">
    <Seal />
    {(await notes()).map(note => <p key={note.id}><a href={`/notes/${note.id}/`}>{note.title}</a></p>)}
    <nav><a href="/visit/">Visit the studio</a> <a href="/desk/?shift=late">Open desk</a></nav>
  </Frame>;
}
