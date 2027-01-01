import { connection } from 'next/server';
import { updateTag } from 'next/cache';
import { current, edit } from './store';
import Editor from './editor';

async function save(previous, form) {
  'use server';
  // Neither the action state nor the fields establish permission.
  const [expected, draft] = ['expected-title', 'title'].map(name => {
    const values = form instanceof FormData ? form.getAll(name) : [];
    return values.length === 1 && typeof values[0] === 'string' ? values[0] : null;
  });
  const result = edit(expected, draft);
  if (result === 'saved') updateTag('issues');
  const title = current();
  const accepted = result === 'saved' || result === 'unchanged';
  return { result, title, draft: accepted ? title : draft ?? '', expected: accepted ? title : expected ?? '' };
}

export default async function Page() {
  await connection();
  return <Editor title={current()} saveAction={save} />;
}
