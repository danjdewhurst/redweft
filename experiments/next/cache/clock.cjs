// Test process only. Shift the time base used by the pinned memory handler
// and use-cache wrapper. Real elapsed time still advances between jumps.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const file = join(__dirname, 'offset');
const origin = performance.timeOrigin;
Object.defineProperty(performance, 'timeOrigin', {
  get: () => origin + Number(readFileSync(file, 'utf8')),
});
