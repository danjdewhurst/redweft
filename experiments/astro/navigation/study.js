import { mountTally } from '/tally.js';

document.dispatchEvent(new Event('study:boot'));
let dispose = mountTally();
document.addEventListener('redweft:before-swap', () => dispose());
document.addEventListener('redweft:after-swap', () => {
  dispose = mountTally();
  document.querySelector('#route').textContent = document.title;
});
