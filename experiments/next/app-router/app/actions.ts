'use server';

import { updateTag } from 'next/cache';
import { redirect } from 'next/navigation';
import type { Result } from './shared';
import { rename } from './store';

export async function save(slug: string, revision: number, title: string): Promise<Result> {
  const result = rename(slug, revision, title);
  if (result === 'saved' || result === 'unchanged') updateTag('stations');
  return result;
}

export async function submit(slug: string, revision: number, previous: Result | null, form: FormData) {
  const title = form instanceof FormData ? form.get('title') : null;
  const result = await save(slug, revision, typeof title === 'string' ? title : '');
  if (result === 'saved' || result === 'unchanged') redirect('/stations/' + slug + '?saved=1');
  return result;
}
