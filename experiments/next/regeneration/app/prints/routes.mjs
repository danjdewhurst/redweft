// Independent copies of the Ebb fixture keep each experiment on a cold route.
export const prints = ['ebb', 'solo', 'path', 'tag', 'failure', 'crash', 'proof', 'outage'];
export function routes() {
  return prints.map(slug => ({ slug }));
}
