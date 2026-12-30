import { watchIslands } from './islands.js';

watchIslands(new Map([
  ['react', () => import('./react.js')],
  ['vue', () => import('./vue.js')],
  ['svelte', () => import('./svelte.js')],
]));
