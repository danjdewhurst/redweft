import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

// Both servers keep these files in the current directory.
export const note = line => appendFileSync('events', line + '\n');
export const level = () => readFileSync('level', 'utf8');
export const save = text => writeFileSync('level', text);

// One piece of work. It takes long enough to see whether a reader waits for it.
export async function job(name, ms = 400) {
  note('start ' + name);
  await delay(ms);
  note('done ' + name);
}
