import { connection } from 'next/server';
import { group, snapshot } from '../links.mjs';

export default async function Page() {
  if (group) await connection();
  return <>
    <header>Canal log <span>Lock 07</span></header>
    <h1>Reed Lock</h1>
    {snapshot ? <>
      <p>The opening record shows the gate at the start of the day. {group && 'Check the live reading for its current position.'}</p>
      <nav>
        {group && <a href={group + '/7'}>Live reading</a>}
        <a href={snapshot}>Opening record</a>
      </nav>
    </> : <p>Records retired.</p>}
  </>;
}
