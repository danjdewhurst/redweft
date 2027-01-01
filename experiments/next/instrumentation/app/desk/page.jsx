import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

async function publish(form) {
  'use server';
  // Synthetic access only. The submitted fields cannot grant this role.
  if ((await headers()).get('x-test-access') !== 'keeper') redirect('/desk/?denied');
  if (form.get('change') === 'fail') throw Error('Gauge write unavailable');
  if (form.get('change') !== 'raise' || !form.get('note')) redirect('/desk/?invalid');
  if (readFileSync('reading', 'utf8') !== '140') {
    writeFileSync('reading', '140');
    appendFileSync('writes', '1');
    revalidatePath('/reading/7/');
  }
  redirect('/reading/7/');
}

export default async function Desk() {
  if ((await headers()).has('x-test-failure')) throw Error('Gauge desk unavailable');
  return <>
    <h1>Gauge desk</h1>
    <p>Current reading</p>
    <output>{readFileSync('reading', 'utf8') + ' cm'}</output>
    <form action={publish}>
      <input type="hidden" name="note" value="checked" />
      <button name="change" value="raise">Publish 140 cm</button>
    </form>
    <a href="/reading/7/">See published level</a>
  </>;
}
