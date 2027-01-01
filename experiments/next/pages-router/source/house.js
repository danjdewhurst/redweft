import { appendFileSync, readFileSync } from 'node:fs';

// Each run of a data function adds one line to `runs`. The driver reads and edits these files.
export function house(who) {
  appendFileSync('runs', who + '\n');
  const text = readFileSync('house.json', 'utf8');
  if (text.includes('"closed"')) throw new Error('private-house');
  return JSON.parse(text);
}
