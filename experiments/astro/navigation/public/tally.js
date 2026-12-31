// Each lesson owns its controls. The number input works without this module.
export function mountTally() {
  const count = document.querySelector('#tally');
  const add = document.querySelector('.counter button');
  const status = document.querySelector('.counter [role=status]');
  function increment() {
    count.stepUp();
    status.textContent = 'Tally ' + count.value;
  }
  add.addEventListener('click', increment);
  add.hidden = false;
  document.dispatchEvent(new Event('tally:mount'));
  return () => {
    add.removeEventListener('click', increment);
    document.dispatchEvent(new Event('tally:dispose'));
  };
}
