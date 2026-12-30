// These four entries share ink.js. If an evaluation failed, new entries
// must also use the retry URL for that dependency, including deferred ones.
let generation = 0;
const sheets = path => attempt => {
  generation = Math.max(attempt, generation);
  return widget(path)(generation);
};
startIslands(new Map([
  ['ink', sheets('./ink.js')],
  ['idle', sheets('./idle.js')],
  ['media', sheets('./media.js')],
  ['visible', sheets('./visible.js')],
  ['proof', widget('./proof.js')],
]));
