import { register } from './lib/shared.js';
import leaf from './leaf.svg?url';
if (typeof window !== 'undefined') {
  window.fieldGuide.icon = leaf.src ?? leaf;
  window.fieldGuide.iconType = typeof leaf;
}
register('note');
