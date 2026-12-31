// The Astro and Blood pages use the same small browser module.
export function show({ paper, inks }) {
  document.getElementById('paper').textContent = paper + ' · ' + inks + ' inks';
  const link = document.getElementById('stock');
  link.hidden = true;
  const button = document.querySelector('button');
  button.hidden = false;
  button.addEventListener('click', async () => {
    const result = document.querySelector('output');
    try {
      const response = await fetch(link.href);
      if (!response.ok) throw Error();
      result.textContent = (await response.json()).available ? 'In stock' : 'Sold out';
    } catch {
      result.textContent = 'Unavailable';
    }
  });
}
