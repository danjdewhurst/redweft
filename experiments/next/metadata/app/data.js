import prints from './prints.json';

export const origin = 'https://light.test';
export const description = 'Two views of a coastline, printed by hand in a small studio by the sea.';
export const pathFor = print => '/prints/' + print.slug + '/';
export const cardFor = print => pathFor(print) +
  (process.env.STUDIES_EXPORT === '1' ? 'opengraph-image' : 'opengraph-image/card.png');
export const find = slug => prints.find(print => print.slug === slug);
export const links = path => ({ canonical: path, languages: { 'en-GB': path } });
export { prints };
