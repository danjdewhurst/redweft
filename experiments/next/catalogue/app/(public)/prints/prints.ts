export const prints = [
  { slug: 'ebb', title: 'Ebb tide' },
  { slug: 'flood', title: 'Flood tide' },
];

export function path(slug: string) {
  return `/prints/${slug}/`;
}
