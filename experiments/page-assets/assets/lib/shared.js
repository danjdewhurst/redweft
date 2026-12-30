import { edition } from './edition.js';

if (typeof window !== 'undefined') {
  window.fieldGuide ??= { loads: 0, entries: [] };
  window.fieldGuide.loads++;
}

export function register(name) {
  if (typeof window !== 'undefined') window.fieldGuide.entries.push(name + '/' + edition);
}
