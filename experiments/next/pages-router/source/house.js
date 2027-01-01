import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

// Each run of a data function adds one line to `runs`. The driver reads and edits these files.
// It can also hold each run with the file `hold`. The file `started` says that a run began.
export async function house(who) {
  writeFileSync('started', who);
  while (existsSync('hold')) await delay(10);
  appendFileSync('runs', who + '\n');
  const text = readFileSync('house.json', 'utf8');
  if (text.includes('"closed"')) throw new Error('private-house');
  return JSON.parse(text);
}
