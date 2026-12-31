window.lights.paint = (button, glow) => {
  const main = button.closest('main');
  main.style.setProperty('--glow', glow);
  button.setAttribute('aria-pressed', String(main.classList.toggle('night')));
};
dispatchEvent(new CustomEvent('lights', { detail: 'run:key' }));
