import { readFile, readdir } from 'node:fs/promises';

// Read the notes on each request. Next.js does not know that these files matter.
export async function notes() {
  const files = (await readdir('notes')).filter(name => name.endsWith('.md'));
  const rows = await Promise.all(files.map(async name => {
    const [, head, body] = (await readFile('notes/' + name, 'utf8')).split(/^---$/m);
    const field = key => head.match(new RegExp(`^${key}: (.*)$`, 'm'))?.[1];
    if (!['true', 'false'].includes(field('draft'))) throw new Error(`notes/${name}  Use true or false for 'draft'.`);
    return { id: field('id'), title: field('title'), draft: field('draft') === 'true', body: body.trim() };
  }));
  return rows.filter(row => !row.draft);
}
