// Run this before the server starts. Astro: node required.mjs && node dist/server/entry.mjs
// It stops the start if a required setting is missing or wrong. Never print a
// value, because a wrong one can still be a secret.
const { PRESS_FEED, PRESS_STOCK = 'false' } = process.env;
const problem = !PRESS_FEED ? 'PRESS_FEED is missing'
  : !PRESS_FEED.startsWith('press-') ? 'PRESS_FEED must start with press-'
    : !['true', 'false', ''].includes(PRESS_STOCK) ? 'PRESS_STOCK must be true or false' : '';
if (problem) {
  console.error(problem);
  process.exitCode = 1;
}
