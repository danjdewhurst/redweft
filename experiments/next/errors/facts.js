import { existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

// Both servers read these files in the current directory at each render.
export const is = name => existsSync(name);
export function fail(name) {
  if (is(name)) throw Error('private-' + name);
}
export async function until(name) {
  while (!is(name)) await delay(10);
}
