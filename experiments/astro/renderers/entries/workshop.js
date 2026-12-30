// The shared entry defers all three renderers on the opening-hours page.
startIslands(new Map([
  ['react', widget('./react.js')],
  ['vue', widget('./vue.js')],
  ['svelte', widget('./svelte.js')],
]));
