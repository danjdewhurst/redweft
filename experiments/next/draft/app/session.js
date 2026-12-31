import { readFileSync } from 'node:fs';
import { cookies } from 'next/headers';

// One synthetic editor. Only the harness can advance time or change roles.
// Neither an active Draft Mode cookie nor a submitted role grants access.
export async function editor() {
  const login = (await cookies()).get('fixture')?.value;
  if (!login) return false;
  try { return login === readFileSync('session', 'utf8'); }
  catch { return false; }
}

export function access() {
  try {
    const { allowed, now, expires } = JSON.parse(readFileSync('access.json', 'utf8'));
    if (allowed === true && Number.isSafeInteger(now) && now >= 0 &&
        Number.isSafeInteger(expires) && now < expires) return { now, expires };
  } catch {}
  return null;
}

export async function canRead() {
  if (!await editor()) return false;
  const current = access();
  if (!current) return false;
  try {
    const grant = JSON.parse(readFileSync('grant.json', 'utf8'));
    return current.now >= grant.now && current.now < grant.expires;
  } catch { return false; }
}
