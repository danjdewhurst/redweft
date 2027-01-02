// Damage each page of the Blood build. The audit must find it and name it.
const style = text => `document.head.insertAdjacentHTML('beforeend', '<style>${text}</style>')`;
const all = (selector, change) => `document.querySelectorAll('${selector}').forEach(node => node.${change})`;
export const damages = {
  '--contrast': { change: style('h1 { color: #a9b5b0 !important }'), problem: /^contrast / },
  '--ring': { change: style(':focus-visible { outline: none !important }'), problem: /^no focus ring on / },
  '--hidden': { change: all('h1', `setAttribute('aria-hidden', 'true')`), problem: /^(headings |text differs from the tree)$/ },
  '--heading': { change: all('h1', `setAttribute('aria-level', '3')`), problem: /^headings 3$/ },
  '--landmark': { change: all('header', `setAttribute('role', 'presentation')`), problem: /^0 banner landmarks$/ },
  // The label of the title goes completely. As plain text in a disabled group it would be a second damage.
  '--name': {
    change: all('header label', 'replaceWith(...node.childNodes)') + ';' + all('fieldset label', 'remove()'),
    problem: /^textbox without a name$/,
  },
  '--reach': { change: all('a', `setAttribute('tabindex', '-1')`), problem: /^(Tab reaches \d+ of \d+ controls|Keyboard focus never came back to the first stop)$/ },
  '--reflow': { change: style('h1 { width: 1400px }'), problem: /^scrolls sideways$/ },
};
