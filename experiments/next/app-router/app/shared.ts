export type Station = { slug: string; title: string; revision: number };
export type Result = 'saved' | 'unchanged' | 'invalid' | 'forbidden' | 'conflict';

export function edition(revision: number) {
  return 'Station record · ' + revision;
}
