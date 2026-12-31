import { readFile } from 'node:fs/promises';

export default async function Page() {
  const title = await readFile('app/prints/ebb/page.md', 'utf8');
  return <main><h1>{title.trim()}</h1><a href="/studio/prints/ebb/">Open original</a></main>;
}
