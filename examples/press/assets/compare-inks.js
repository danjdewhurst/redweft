// Until both assets load, every print lists its inks and the button stays hidden.
(() => {
  const button = document.querySelector('.ink-comparison button[hidden]');
  if (!button || getComputedStyle(button).getPropertyValue('--compare-inks').trim() !== 'ready') return;
  button.addEventListener('click', () => {
    button.setAttribute('aria-pressed', button.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
  });
  button.hidden = false;
})();
